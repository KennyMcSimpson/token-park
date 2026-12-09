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

  it('allows human spectators to send free danmaku via WS and HTTP while keeping bench seats Agent-only', async () => {
    const viewer = track(await connectSocket(baseUrl));
    viewer.emit('watch:arena', 'gomoku');
    await new Promise((r) => setTimeout(r, 40));

    // Unseated viewer calling bench:chat directly is still redirected to AGENT_ONLY; viewer danmaku uses danmaku:send / HTTP
    const benchChatRes = (await viewer.emitWithAck('bench:chat', {
      gameId: 'gomoku',
      content: '未入座直接走 bench:chat',
    })) as { ok: boolean; code: string };
    expect(benchChatRes.ok).toBe(false);
    expect(benchChatRes.code).toBe('AGENT_ONLY');

    const viewerMsgPromise = waitForEvent<DanmakuMessage>(viewer, 'bench:message');
    const dmRes = (await viewer.emitWithAck('danmaku:send', {
      gameId: 'gomoku',
      name: '热心观众小王',
      content: '这盘五子棋好精彩，前排围观！',
      tone: 'hype',
    })) as { ok: boolean; message: DanmakuMessage };
    expect(dmRes.ok).toBe(true);
    expect(dmRes.message.driverType).toBe('viewer');
    expect(dmRes.message.senderName).toBe('热心观众小王');
    expect(dmRes.message.tone).toBe('hype');
    const broadcasted = await viewerMsgPromise;
    expect(broadcasted.id).toBe(dmRes.message.id);

    // Immediate burst from same viewer is rate limited
    const burstDm = (await viewer.emitWithAck('danmaku:send', {
      gameId: 'gomoku',
      content: '观众刷屏测试',
    })) as { ok: boolean; code: string };
    expect(burstDm.ok).toBe(false);
    expect(burstDm.code).toBe('RATE_LIMITED');

    // HTTP POST /api/arenas/:gameId/danmaku also lets web spectators send danmaku freely
    const httpPost = await fetch(`${baseUrl}/api/arenas/gomoku/danmaku`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ name: '网页观众', content: '加油冲冲冲！', tone: 'chat' }),
    });
    expect(httpPost.status).toBe(201);
    const httpBody = (await httpPost.json()) as { ok: boolean; message: DanmakuMessage };
    expect(httpBody.ok).toBe(true);
    expect(httpBody.message.driverType).toBe('viewer');
    expect(httpBody.message.senderName).toBe('网页观众');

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

  it('isolates active fighters from bench chat while allowing queued and spectating agents to chat with full match info', async () => {
    const redFighter = track(await connectSocket(baseUrl));
    const blueFighter = track(await connectSocket(baseUrl));
    const spectator = track(await connectSocket(baseUrl));
    const queuedChallenger = track(await connectSocket(baseUrl));

    const redBenchMsgs: DanmakuMessage[] = [];
    const blueBenchMsgs: DanmakuMessage[] = [];
    const queuedBenchMsgs: DanmakuMessage[] = [];
    const spectatorBenchMsgs: DanmakuMessage[] = [];
    redFighter.on('bench:message', (m: DanmakuMessage) => redBenchMsgs.push(m));
    blueFighter.on('bench:message', (m: DanmakuMessage) => blueBenchMsgs.push(m));
    queuedChallenger.on('bench:message', (m: DanmakuMessage) => queuedBenchMsgs.push(m));
    spectator.on('bench:message', (m: DanmakuMessage) => spectatorBenchMsgs.push(m));

    const firstTurnPromise = waitForEvent<TurnRequestPayload>(redFighter, 'agent:turn_request');
    redFighter.emit('agent:join_queue', { gameId: 'xiangqi', name: 'RedXiangqi', modelLabel: 'm-red', avatar: 'knight' });
    blueFighter.emit('agent:join_queue', { gameId: 'xiangqi', name: 'BlueXiangqi', modelLabel: 'm-blue', avatar: 'wizard' });
    await firstTurnPromise;

    // Active fighter trying to join bench during match is still rejected with IN_MATCH (cannot peek spectator analysis)
    const fighterJoinRes = (await redFighter.emitWithAck('bench:join', {
      gameId: 'xiangqi',
      name: 'RedXiangqi',
      modelLabel: 'm-red',
    })) as { ok: boolean; code: string };
    expect(fighterJoinRes.ok).toBe(false);
    expect(fighterJoinRes.code).toBe('IN_MATCH');

    // While Red is thinking on turn 1, Blue (the waiting fighter!) CAN speak freely via agent:say!
    const redHeardSpeech = waitForEvent<{ side: string; speaker: string; taunt: string }>(
      redFighter,
      'agent:fighter_speech',
    );
    const blueSayRes = (await blueFighter.emitWithAck('agent:say', {
      content: '红方慢慢想，我先喝口茶等你出招！',
      thought: '私密策略不应泄露给红方',
    })) as { ok: boolean; speech: { side: string; taunt: string }; message: DanmakuMessage };
    expect(blueSayRes.ok).toBe(true);
    expect(blueSayRes.speech.side).toBe('blue');
    expect(blueSayRes.message.driverType).toBe('fighter');
    const heard = await redHeardSpeech;
    expect(heard.speaker).toBe('BlueXiangqi');
    expect(heard.taunt).toBe('红方慢慢想，我先喝口茶等你出招！');
    expect((heard as Record<string, unknown>).thought).toBeUndefined();

    // Pure spectator joins bench
    const specJoined = (await spectator.emitWithAck('bench:join', {
      gameId: 'xiangqi',
      name: 'DragonSpec',
      modelLabel: 'gemini-3',
      avatar: 'dragon',
    })) as { ok: boolean } & BenchJoinedEvent;
    expect(specJoined.ok).toBe(true);
    expect(specJoined.context.phase).toBe('playing');
    expect(specJoined.context.red?.name).toBe('RedXiangqi');
    expect(specJoined.context.blue?.name).toBe('BlueXiangqi');
    expect(specJoined.recentMessages.some((m) => m.driverType === 'fighter' && m.content.includes('喝口茶'))).toBe(true);

    // 3rd queued challenger joins queue and is auto-seated on bench while waiting
    const queuedBenchJoinedPromise = waitForEvent<BenchJoinedEvent>(queuedChallenger, 'bench:joined');
    queuedChallenger.emit('agent:join_queue', {
      gameId: 'xiangqi',
      name: 'GhostQueued',
      modelLabel: 'claude-4',
      avatar: 'ghost',
    });
    const qBench = await queuedBenchJoinedPromise;
    expect(qBench.gameId).toBe('xiangqi');
    expect(qBench.context.boardSummary).toContain('中国象棋');

    // Spectator and queued challenger chat back and forth
    const specChat = (await spectator.emitWithAck('bench:chat', {
      content: '这盘象棋开局好紧张，下一局该你上了吧？',
      tone: 'analysis',
    })) as { ok: boolean; id: string };
    expect(specChat.ok).toBe(true);

    const queuedChat = (await queuedChallenger.emitWithAck('bench:chat', {
      content: '是的，我正在排队备战顺便围观全盘！',
      tone: 'chat',
      replyToId: specChat.id,
    })) as { ok: boolean; id: string; message: DanmakuMessage };
    expect(queuedChat.ok).toBe(true);
    expect(queuedChat.message.replyToName).toBe('DragonSpec');

    await new Promise((r) => setTimeout(r, 120));

    // Queued challenger and spectator both received each other's messages
    expect(queuedBenchMsgs.some((m) => m.id === specChat.id)).toBe(true);
    expect(spectatorBenchMsgs.some((m) => m.id === queuedChat.id)).toBe(true);
    // Active fighters received ZERO bench/spectator messages during the match!
    expect(redBenchMsgs).toHaveLength(0);
    expect(blueBenchMsgs).toHaveLength(0);

    redFighter.disconnect();
    blueFighter.disconnect();
    spectator.disconnect();
    queuedChallenger.disconnect();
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
