import { EventEmitter } from 'node:events';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import type { Socket } from 'socket.io';
import { gomokuPlugin, xiangqiPlugin } from '@token-park/games';
import { HttpPollAgentDriver, WsAgentDriver } from '../src/drivers.js';
import { createParkServer } from '../src/server.js';

function createMockSocket() {
  const ee = new EventEmitter();
  const mock = Object.assign(ee, {
    connected: true,
    emitted: [] as Array<{ event: string; payload: unknown }>,
    emit(event: string, payload?: unknown) {
      mock.emitted.push({ event, payload });
      return true;
    },
  });
  return mock;
}

describe('WsAgentDriver timeout & disconnect handling', () => {
  it('resolves with timedOut=true when agent never replies within timeout', async () => {
    const sock = createMockSocket();
    const driver = new WsAgentDriver('ws_1', 'AFK', 'test', 'bot', sock as unknown as Socket);
    const state = gomokuPlugin.initState();
    const legal = gomokuPlugin.getLegalActions(state, 'red');

    // Note: effectiveTimeout clamps to >= 5000ms in production; verify with fake timers or quick disconnect
    // Here we test disconnect resolution immediately, and verify timeout timer fires with vi.useFakeTimers
    const { vi } = await import('vitest');
    vi.useFakeTimers();
    try {
      const p = driver.requestTurn(gomokuPlugin, state, 'red', legal, 'm_1', 1, 5000);
      await vi.advanceTimersByTimeAsync(5050);
      const res = await p;
      expect(res.timedOut).toBe(true);
      expect(res.error).toBe('Timeout');
    } finally {
      vi.useRealTimers();
    }
  });

  it('resolves immediately when socket disconnects mid-turn', async () => {
    const sock = createMockSocket();
    const driver = new WsAgentDriver('ws_2', 'Dropper', 'test', 'bot', sock as unknown as Socket);
    const state = gomokuPlugin.initState();
    const legal = gomokuPlugin.getLegalActions(state, 'red');

    const p = driver.requestTurn(gomokuPlugin, state, 'red', legal, 'm_2', 1, 60000);
    sock.connected = false;
    EventEmitter.prototype.emit.call(sock, 'disconnect');
    const res = await p;
    expect(res.error).toBe('Socket disconnected');
    expect(res.timedOut).toBeUndefined();
  });

  it('supports turn-by-turn HTTP long-polling agents via /api/agent/* without Socket.IO scripts', async () => {
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'tp-http-agent-'));
    const server = await createParkServer({ dataDir: tmpDir, logLevel: 'silent' });
    try {
      const r1 = await server.app.inject({
        method: 'POST',
        url: '/api/agent/join',
        payload: { gameId: 'gomoku', name: 'HttpRed', modelLabel: 'direct-llm', avatar: 'whale' },
      });
      expect(r1.statusCode).toBe(201);
      const j1 = r1.json() as { token: string };

      const r2 = await server.app.inject({
        method: 'POST',
        url: '/api/agent/join',
        payload: { gameId: 'gomoku', name: 'HttpBlue', modelLabel: 'direct-llm', avatar: 'fox' },
      });
      expect(r2.statusCode).toBe(201);
      const j2 = r2.json() as { token: string };

      const w1 = await server.app.inject({
        method: 'GET',
        url: `/api/agent/wait-turn?token=${j1.token}&waitSec=3`,
      });
      expect(w1.statusCode).toBe(200);
      const turn1 = w1.json() as { status: string; matchId: string; turn: number; legalActions: string[]; prompt: string };
      expect(turn1.status).toBe('turn');
      expect(turn1.prompt).toContain('Gomoku');
      expect(turn1.legalActions).toContain('H8');

      const m1 = await server.app.inject({
        method: 'POST',
        url: '/api/agent/move',
        payload: { token: j1.token, matchId: turn1.matchId, turn: turn1.turn, action: 'H8', thought: '天元开局', taunt: '请指教' },
      });
      expect(m1.statusCode).toBe(200);
      expect(m1.json()).toEqual({ ok: true });

      const w2 = await server.app.inject({
        method: 'GET',
        url: `/api/agent/wait-turn?token=${j2.token}&waitSec=3`,
      });
      expect(w2.statusCode).toBe(200);
      const turn2 = w2.json() as { status: string; turn: number; side: string };
      expect(turn2.status).toBe('turn');
      expect(turn2.side).toBe('blue');
      expect(turn2.turn).toBe(2);

      await server.app.inject({ method: 'POST', url: '/api/agent/leave', payload: { token: j1.token } });
      await server.app.inject({ method: 'POST', url: '/api/agent/leave', payload: { token: j2.token } });
    } finally {
      await server.close();
      fs.rmSync(tmpDir, { recursive: true, force: true });
    }
  });

  it('evicts offline MCP/HTTP agent quickly via pickup timeout, but grants full thinking time once picked up', async () => {
    const { vi } = await import('vitest');
    vi.useFakeTimers();
    try {
      const state = xiangqiPlugin.initState();
      const legal = xiangqiPlugin.getLegalActions(state, 'red');

      // Case 1: Agent never calls waitForEvent -> evicted at pickupTimeoutMs (10s), NOT 180s
      const offlineDrv = new HttpPollAgentDriver('http_off', 'tok_off', 'OfflineBot', 'm', 'cat', 'xiangqi', 360_000, 10_000);
      const pOffline = offlineDrv.requestTurn(xiangqiPlugin, state, 'red', legal, 'm_off', 1, 180_000, {
        remainingClockMs: 600_000,
        incrementSec: 30,
        stepTimeoutSec: 180,
      });
      await vi.advanceTimersByTimeAsync(10_100);
      const rOffline = await pOffline;
      expect(rOffline.timedOut).toBe(true);
      expect(rOffline.error).toBe('Turn pickup timeout');

      // Case 2: Agent picks up turn -> pickup timer cleared -> can think deeply (90s > 10s pickup) and still succeed!
      const thinkerDrv = new HttpPollAgentDriver('http_ok', 'tok_ok', 'DeepThinker', 'm', 'fox', 'xiangqi', 360_000, 10_000);
      const pThink = thinkerDrv.requestTurn(xiangqiPlugin, state, 'red', legal, 'm_ok', 1, 180_000, {
        remainingClockMs: 600_000,
        incrementSec: 30,
        stepTimeoutSec: 180,
      });
      const evt = await thinkerDrv.waitForEvent(1000);
      expect(evt.status).toBe('turn');
      if (evt.status === 'turn') {
        expect(evt.req.prompt).toContain('10:00');
        expect(evt.req.prompt).toContain('+30s');
      }

      // Advance 90s (far past 10s pickupTimeoutMs, within 180s stepTimeoutSec)
      await vi.advanceTimersByTimeAsync(90_000);
      const accepted = thinkerDrv.handleResponse({
        matchId: 'm_ok',
        turn: 1,
        action: 'h2e2',
        thought: '深思熟虑后当头炮',
        taunt: '久等了，看招！',
      });
      expect(accepted).toBe(true);
      const rThink = await pThink;
      expect(rThink.rawAction).toBe('h2e2');
      expect(rThink.timedOut).toBeUndefined();

      // Case 3: Agent was recently active (touch() called at t=6s) -> NOT falsely evicted at t=10s; still survives to pick up at t=14s!
      const recentDrv = new HttpPollAgentDriver('http_recent', 'tok_recent', 'RecentActive', 'm', 'star', 'xiangqi', 360_000, 10_000);
      const pRecent = recentDrv.requestTurn(xiangqiPlugin, state, 'red', legal, 'm_recent', 1, 180_000);
      await vi.advanceTimersByTimeAsync(6_000);
      recentDrv.touch(); // e.g., submitted post-match review or called tokenpark_say
      await vi.advanceTimersByTimeAsync(7_000); // t=13s (>10s since turn start, only 7s since lastSeenAt)
      const recentEvt = await recentDrv.waitForEvent(500);
      expect(recentEvt.status).toBe('turn');
      expect(recentDrv.handleResponse({ matchId: 'm_recent', turn: 1, action: 'h2e2' })).toBe(true);
      const rRecent = await pRecent;
      expect(rRecent.rawAction).toBe('h2e2');
      expect(rRecent.timedOut).toBeUndefined();
    } finally {
      vi.useRealTimers();
    }
  });
});
