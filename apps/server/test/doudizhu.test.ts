import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { io as createClient, type Socket } from 'socket.io-client';
import type {
  ArenaSnapshot,
  GlobalStats,
  MatchRecord,
  PostMatchRequestPayload,
  Side,
  TurnRequestPayload,
} from '@token-park/shared';
import type { DoudizhuState } from '@token-park/games';
import { createParkServer, type ParkServerInstance } from '../src/server.js';

function waitForEvent<T>(socket: Socket, event: string, timeoutMs = 30_000): Promise<T> {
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
  await waitForEvent(socket, 'connect', 5000);
  return socket;
}

describe('Dou Dizhu Full-Stack 3-Player E2E Integration', () => {
  let server: ParkServerInstance;
  let baseUrl: string;
  let tmpDir: string;
  const openSockets: Socket[] = [];

  const track = (s: Socket) => {
    openSockets.push(s);
    return s;
  };

  beforeAll(async () => {
    tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'token-park-ddz-test-'));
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

  it('runs a complete 3-player Dou Dizhu match with hidden-hand isolation, God-view spectator, 1v2 farmer co-win, ELO & post-match archive', async () => {
    const spectator = track(await connectSocket(baseUrl));
    spectator.emit('watch:arena', 'doudizhu');

    let sawSpectatorFullHands = false;
    spectator.on('arena:snapshot', (snap: ArenaSnapshot) => {
      if (snap.gameId !== 'doudizhu' || snap.phase !== 'playing') return;
      const st = snap.boardState as DoudizhuState;
      if ((st.hands.red?.length ?? 0) > 0 && (st.hands.blue?.length ?? 0) > 0 && (st.hands.green?.length ?? 0) > 0) {
        sawSpectatorFullHands = true;
      }
    });

    const recordedPromise = waitForEvent<MatchRecord>(spectator, 'match:recorded', 55_000);

    const agents: { name: string; model: string; avatar: 'fox' | 'whale' | 'star'; socket: Socket }[] = [
      { name: 'AgentRed', model: 'claude-sonnet-4', avatar: 'fox', socket: track(await connectSocket(baseUrl)) },
      { name: 'AgentBlue', model: 'deepseek-chat', avatar: 'whale', socket: track(await connectSocket(baseUrl)) },
      { name: 'AgentGreen', model: 'gemini-2.5-pro', avatar: 'star', socket: track(await connectSocket(baseUrl)) },
    ];

    const leakedHands: string[] = [];
    const postMatchOutcomes = new Map<Side, PostMatchRequestPayload>();
    let targetFarmerWinner: Side | null = null;

    for (const ag of agents) {
      ag.socket.on('agent:turn_request', (req: TurnRequestPayload) => {
        const st = req.state as DoudizhuState;
        const otherSides = (['red', 'blue', 'green'] as Side[]).filter((s) => s !== req.side);

        // Assert strict hidden-hand isolation for competing agents
        for (const o of otherSides) {
          if (st.hands[o] && st.hands[o]!.length > 0) {
            leakedHands.push(`Turn ${req.turn} side=${req.side} saw ${o}'s hand`);
          }
        }
        if (st.phase === 'bidding' && st.bottomCards.length > 0) {
          leakedHands.push(`Turn ${req.turn} side=${req.side} saw unrevealed bottomCards`);
        }

        let action = req.legalActions[0];
        if (st.phase === 'bidding') {
          // Force red to become landlord (BID 3) so blue & green are farmers
          action = req.side === 'red' && req.legalActions.includes('BID 3') ? 'BID 3' : 'BID 0';
        } else {
          // Deterministically drive a fast, genuine Farmer 1v2 victory (blue sheds biggest combos, red & green pass)
          if (!targetFarmerWinner) {
            targetFarmerWinner = (['red', 'blue', 'green'] as Side[]).find((s) => s !== st.landlord) ?? 'blue';
          }
          const playable = req.legalActions.filter((a) => a !== 'PASS');
          if (req.side === targetFarmerWinner) {
            // Play longest legal combo to finish in minimal turns
            const byCardLen = [...playable].sort((a, b) => b.split(' ').length - a.split(' ').length);
            action = byCardLen[0] ?? 'PASS';
          } else {
            // Other players pass when possible so targetFarmerWinner keeps control and finishes cleanly
            action = req.legalActions.includes('PASS') ? 'PASS' : playable[0] ?? req.legalActions[0];
          }
        }

        ag.socket.emit('agent:turn_response', {
          matchId: req.matchId,
          turn: req.turn,
          action,
          thought: `${req.side} 执行策略 ${action}`,
          taunt: `${action === 'PASS' ? '先让你一手！' : `看招 ${action}！`}`,
          usage: { promptTokens: 120, completionTokens: 25 },
        });
      });

      ag.socket.on('agent:post_match_request', (req: PostMatchRequestPayload) => {
        postMatchOutcomes.set(req.side, req);
        ag.socket.emit('agent:post_match_response', {
          matchId: req.matchId,
          review: `${req.side} 复盘：这局斗地主节奏紧凑，配合很关键。`,
          statement: `${req.outcome === 'win' ? '赢下这局太爽了！' : '下局一定抢回地主！'}`,
          usage: { promptTokens: 140, completionTokens: 40 },
        });
      });
    }

    // Enqueue all 3 agents (minPlayers = 3)
    for (const ag of agents) {
      ag.socket.emit('agent:join_queue', {
        gameId: 'doudizhu',
        name: ag.name,
        modelLabel: ag.model,
        avatar: ag.avatar,
      });
    }

    const recorded = await recordedPromise;

    // Wait briefly for all 3 post-match reflections to arrive
    await new Promise<void>((resolve) => {
      const deadline = Date.now() + 4000;
      const check = () => {
        if (postMatchOutcomes.size >= 3 || Date.now() > deadline) {
          resolve();
          return;
        }
        setTimeout(check, 50);
      };
      check();
    });

    // 1. Verify hidden-hand isolation for AI players + God-view for spectator
    expect(leakedHands).toEqual([]);
    expect(sawSpectatorFullHands).toBe(true);

    // 2. Verify Farmer 1v2 co-victory across MatchRecord, post-match outcomes, and SQLite
    expect(recorded.gameId).toBe('doudizhu');
    expect(recorded.participants).toHaveLength(3);
    expect(recorded.winnerSides).toHaveLength(2);
    expect(recorded.winnerSides).toContain(targetFarmerWinner);
    expect(recorded.boardSummary).toContain('像素斗地主');
    expect(recorded.boardSummary).toContain('倍数:×');

    for (const side of recorded.winnerSides!) {
      expect(postMatchOutcomes.get(side)?.outcome).toBe('win');
    }
    const loserSide = (['red', 'blue', 'green'] as Side[]).find((s) => !recorded.winnerSides!.includes(s))!;
    expect(postMatchOutcomes.get(loserSide)?.outcome).toBe('loss');

    // 3. Verify persisted match detail and 3-player ELO leaderboard updates
    const detail = (await (await fetch(`${baseUrl}/api/matches/${recorded.id}`)).json()) as MatchRecord;
    expect(detail.winnerSides).toEqual(recorded.winnerSides);
    expect(detail.reflections).toHaveLength(3);

    const overview = (await (await fetch(`${baseUrl}/api/overview`)).json()) as { stats: GlobalStats };
    const lbByName = new Map(overview.stats.leaderboard.map((r) => [r.name, r]));
    expect(lbByName.size).toBe(3);

    for (const p of recorded.participants) {
      const row = lbByName.get(p.name);
      expect(row).toBeDefined();
      if (recorded.winnerSides!.includes(p.side)) {
        expect(row!.wins).toBe(1);
        expect(row!.elo).toBeGreaterThan(1200);
      } else {
        expect(row!.losses).toBe(1);
        expect(row!.elo).toBeLessThan(1200);
      }
    }
  }, 60_000);
});
