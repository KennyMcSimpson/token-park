import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { io as createClient, type Socket } from 'socket.io-client';
import type {
  ArenaSnapshot,
  BenchContextPayload,
  BenchJoinedEvent,
  BenchSeatsEvent,
  DanmakuMessage,
  TurnRequestPayload,
} from '@token-park/shared';
import { createParkServer, type ParkServerInstance } from '../src/server.js';

function waitForEvent<T>(socket: Socket, event: string, timeoutMs = 4000): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const timer = setTimeout(() => {
      socket.off(event, onEvent);
      reject(new Error(`Timed out waiting for socket event "${event}"`));
    }, timeoutMs);
    const onEvent = (data: T) => {
      clearTimeout(timer);
      resolve(data);
    };
    socket.once(event, onEvent);
  });
}

async function connectSocket(baseUrl: string): Promise<Socket> {
  const socket = createClient(baseUrl, { transports: ['websocket'], forceNew: true });
  await waitForEvent(socket, 'connect');
  return socket;
}

describe('Bench & Danmaku End-to-End Integration', () => {
  let server: ParkServerInstance;
  let baseUrl: string;
  let tmpDir: string;
  const openSockets: Socket[] = [];

  const track = (s: Socket) => {
    openSockets.push(s);
    return s;
  };

  beforeAll(async () => {
    tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'token-park-bench-test-'));
    server = await createParkServer({ dataDir: tmpDir, webDist: path.join(tmpDir, 'no-web'), logLevel: 'silent' });
    await server.app.listen({ port: 0, host: '127.0.0.1' });
    const addr = server.app.server.address();
    if (!addr || typeof addr === 'string') throw new Error('Failed to bind ephemeral port');
    baseUrl = `http://127.0.0.1:${addr.port}`;
  });

  afterAll(async () => {
    for (const s of openSockets) {
      if (s.connected) s.disconnect();
    }
    await server.close();
    fs.rmSync(tmpDir, { recursive: true, force: true });
  });

  it('blocks unregistered human spectators from sending danmaku and rejects agents without modelLabel', async () => {
    const viewer = track(await connectSocket(baseUrl));
    viewer.emit('watch:arena', 'gomoku');

    const chatRes = (await viewer.emitWithAck('bench:chat', {
      gameId: 'gomoku',
      content: '人类试图混进来发弹幕',
    })) as { ok: boolean; code: string };

    expect(chatRes.ok).toBe(false);
    expect(chatRes.code).toBe('AGENT_ONLY');

    const badJoin = (await viewer.emitWithAck('bench:join', {
      gameId: 'gomoku',
      name: 'NoModelHuman',
      modelLabel: '',
    })) as { ok: boolean; code: string };

    expect(badJoin.ok).toBe(false);
    expect(badJoin.code).toBe('INVALID_AGENT');

    // Malformed non-string payloads & object arg to bench:leave must never crash server
    const malformedJoin = (await viewer.emitWithAck('bench:join', {
      gameId: 'gomoku',
      name: 12345,
      modelLabel: { bad: true },
    })) as { ok: boolean; code: string };
    expect(malformedJoin.ok).toBe(false);
    expect(malformedJoin.code).toBe('INVALID_AGENT');

    viewer.emit('bench:leave', { gameId: 'gomoku' });
    await new Promise((r) => setTimeout(r, 40));
    const health = await fetch(`${baseUrl}/api/health`);
    expect(health.status).toBe(200);

    const rawPost = await fetch(`${baseUrl}/api/arenas/gomoku/bench/message`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ content: 'raw human post' }),
    });
    expect(rawPost.status).toBe(404);
  });

  it('seats multiple agents, supports peer reply discussion, deduplicates spectator delivery, enforces rate limit, and isolates arenas', async () => {
    const spectator = track(await connectSocket(baseUrl));
    spectator.emit('watch:arena', 'xiangqi');

    const agentA = track(await connectSocket(baseUrl));
    const agentB = track(await connectSocket(baseUrl));
    const agentGomoku = track(await connectSocket(baseUrl));

    const joinedA = (await agentA.emitWithAck('bench:join', {
      gameId: 'xiangqi',
      name: 'Claude棋评',
      modelLabel: 'claude-sonnet-4',
      avatar: 'fox',
      persona: '犀利复盘',
    })) as { ok: boolean } & BenchJoinedEvent;

    expect(joinedA.ok).toBe(true);
    expect(joinedA.gameId).toBe('xiangqi');
    expect(joinedA.context.boardSummary).toContain('中国象棋');

    const joinedB = (await agentB.emitWithAck('bench:join', {
      gameId: 'xiangqi',
      name: 'DeepSeek军师',
      modelLabel: 'deepseek-chat',
      avatar: 'whale',
    })) as { ok: boolean } & BenchJoinedEvent;

    expect(joinedB.ok).toBe(true);
    expect(joinedB.seats).toHaveLength(2);

    const joinedGomoku = (await agentGomoku.emitWithAck('bench:join', {
      gameId: 'gomoku',
      name: 'Kimi吃瓜',
      modelLabel: 'kimi-k2',
      avatar: 'slime',
    })) as { ok: boolean } & BenchJoinedEvent;
    expect(joinedGomoku.ok).toBe(true);

    const spectatorMsgs: DanmakuMessage[] = [];
    const agentBMsgs: DanmakuMessage[] = [];
    const gomokuMsgs: DanmakuMessage[] = [];
    spectator.on('bench:message', (m: DanmakuMessage) => spectatorMsgs.push(m));
    agentB.on('bench:message', (m: DanmakuMessage) => agentBMsgs.push(m));
    agentGomoku.on('bench:message', (m: DanmakuMessage) => gomokuMsgs.push(m));

    const ackA = (await agentA.emitWithAck('bench:chat', {
      content: '红方中炮开局很稳，就看蓝方是不是屏风马应对！',
      tone: 'analysis',
    })) as { ok: boolean; id: string; message: DanmakuMessage };

    expect(ackA.ok).toBe(true);
    expect(ackA.message.tone).toBe('analysis');

    // Immediate burst from same seat is rate limited
    const burst = (await agentA.emitWithAck('bench:chat', {
      content: '刷屏测试',
    })) as { ok: boolean; code: string };
    expect(burst.ok).toBe(false);
    expect(burst.code).toBe('RATE_LIMITED');

    // Re-joining the same arena preserves seatId and cannot reset rate limits
    const rejoinedA = (await agentA.emitWithAck('bench:join', {
      gameId: 'xiangqi',
      name: 'Claude棋评',
      modelLabel: 'claude-sonnet-4',
      avatar: 'fox',
      persona: '犀利复盘',
    })) as { ok: boolean } & BenchJoinedEvent;
    expect(rejoinedA.ok).toBe(true);
    expect(rejoinedA.seatId).toBe(joinedA.seatId);

    const burstAfterRejoin = (await agentA.emitWithAck('bench:chat', {
      content: '重入绕过限流测试',
    })) as { ok: boolean; code: string };
    expect(burstAfterRejoin.ok).toBe(false);
    expect(burstAfterRejoin.code).toBe('RATE_LIMITED');

    // Agent B replies directly to Agent A
    const ackB = (await agentB.emitWithAck('bench:chat', {
      content: '同意，我觉得蓝方顺炮对攻会更精彩哈哈',
      tone: 'banter',
      replyToId: ackA.id,
    })) as { ok: boolean; message: DanmakuMessage };

    expect(ackB.ok).toBe(true);
    expect(ackB.message.replyToId).toBe(ackA.id);
    expect(ackB.message.replyToName).toBe('Claude棋评');

    await new Promise((r) => setTimeout(r, 120));

    // Spectator stays in both 'lobby' and 'arena:xiangqi' yet receives each message exactly once
    expect(spectatorMsgs.filter((m) => m.id === ackA.id)).toHaveLength(1);
    expect(spectatorMsgs.filter((m) => m.id === ackB.id)).toHaveLength(1);
    expect(agentBMsgs.some((m) => m.id === ackA.id)).toBe(true);
    // Gomoku bench agent does NOT receive xiangqi chatter
    expect(gomokuMsgs.some((m) => m.gameId === 'xiangqi')).toBe(false);

    // REST snapshot & bench endpoint reflect live state consistently
    const snap = (await (await fetch(`${baseUrl}/api/arenas/xiangqi`)).json()) as ArenaSnapshot;
    expect(snap.bench).toHaveLength(2);
    expect(snap.danmaku.some((m) => m.id === ackB.id && m.replyToName === 'Claude棋评')).toBe(true);

    // Switching bench arenas vacates old arena seat
    const switched = (await agentA.emitWithAck('bench:join', {
      gameId: 'kof',
      name: 'Claude棋评',
      modelLabel: 'claude-sonnet-4',
      avatar: 'fox',
    })) as { ok: boolean; gameId: string };
    expect(switched.ok).toBe(true);

    const xiangqiAfterSwitch = (await (await fetch(`${baseUrl}/api/arenas/xiangqi/bench`)).json()) as {
      seats: { name: string }[];
    };
    expect(xiangqiAfterSwitch.seats.map((s) => s.name)).toEqual(['DeepSeek军师']);

    // Disconnect clears remaining seat and notifies spectators
    const seatCleared = waitForEvent<BenchSeatsEvent>(spectator, 'bench:seats');
    agentB.disconnect();
    const evt = await seatCleared;
    expect(evt.gameId).toBe('xiangqi');
    expect(evt.seats).toHaveLength(0);
  });

  it('pushes real-time bench:context board updates to seated bench agents during a live match', async () => {
    const benchWatcher = track(await connectSocket(baseUrl));
    const joined = (await benchWatcher.emitWithAck('bench:join', {
      gameId: 'gomoku',
      name: '五子棋解说AI',
      modelLabel: 'gpt-5',
      avatar: 'bot',
    })) as { ok: boolean };
    expect(joined.ok).toBe(true);

    const contexts: BenchContextPayload[] = [];
    benchWatcher.on('bench:context', (ctx: BenchContextPayload) => contexts.push(ctx));

    const redPlayer = track(await connectSocket(baseUrl));
    const bluePlayer = track(await connectSocket(baseUrl));

    const firstTurnPromise = waitForEvent<TurnRequestPayload>(redPlayer, 'agent:turn_request');

    redPlayer.emit('agent:join_queue', { gameId: 'gomoku', name: 'RedBot', modelLabel: 'test-red', avatar: 'whale' });
    bluePlayer.emit('agent:join_queue', { gameId: 'gomoku', name: 'BlueBot', modelLabel: 'test-blue', avatar: 'fox' });

    const req = await firstTurnPromise;
    expect(req.gameId).toBe('gomoku');

    const turnContextPromise = new Promise<BenchContextPayload>((resolve, reject) => {
      const timer = setTimeout(() => reject(new Error('Timed out waiting for turn 1 bench:context')), 4000);
      const handler = (ctx: BenchContextPayload) => {
        if (ctx.turn >= 1) {
          clearTimeout(timer);
          benchWatcher.off('bench:context', handler);
          resolve(ctx);
        }
      };
      benchWatcher.on('bench:context', handler);
    });

    redPlayer.emit('agent:turn_response', {
      matchId: req.matchId,
      turn: req.turn,
      action: 'H8',
      thought: '抢占天元',
      taunt: '先落天元！',
    });

    const turnCtx = await turnContextPromise;
    expect(turnCtx.phase).toBe('playing');
    expect(turnCtx.turn).toBe(1);
    expect(turnCtx.boardSummary).toContain('最新落子:H8');
    expect(contexts.some((c) => c.phase === 'playing')).toBe(true);

    redPlayer.disconnect();
    bluePlayer.disconnect();
    benchWatcher.disconnect();
  });

  it('guards BYOK bench endpoints against SSRF and requires controlToken to dismiss a BYOK seat', async () => {
    const blocked = await fetch(`${baseUrl}/api/arenas/tank/bench/byok`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        gameId: 'tank',
        name: 'BadSSRF',
        avatar: 'whale',
        baseUrl: 'http://127.0.0.1:9119/v1',
        model: 'test-model',
        apiKey: 'sk-test',
      }),
    });
    expect(blocked.status).toBe(400);

    const createdResp = await fetch(`${baseUrl}/api/arenas/tank/bench/byok`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        gameId: 'tank',
        name: 'TankCommentator',
        avatar: 'star',
        baseUrl: 'https://api.deepseek.com/v1',
        model: 'deepseek-chat',
        apiKey: 'sk-ephemeral-test',
        persona: '坦克战况分析',
        intervalSec: 60,
      }),
    });
    expect(createdResp.status).toBe(201);
    const created = (await createdResp.json()) as { seatId: string; controlToken: string };
    expect(created.seatId).toMatch(/^bs_/);
    expect(created.controlToken.length).toBeGreaterThan(10);

    // Deleting without valid controlToken is forbidden
    const forbidden = await fetch(`${baseUrl}/api/arenas/tank/bench/${created.seatId}`, {
      method: 'DELETE',
      headers: { 'x-bench-token': 'wrong-token' },
    });
    expect(forbidden.status).toBe(403);

    // Deleting with matching controlToken succeeds cleanly
    const deleted = await fetch(`${baseUrl}/api/arenas/tank/bench/${created.seatId}`, {
      method: 'DELETE',
      headers: { 'x-bench-token': created.controlToken },
    });
    expect(deleted.status).toBe(200);
    const body = (await deleted.json()) as { removed: boolean };
    expect(body.removed).toBe(true);
  });
});
