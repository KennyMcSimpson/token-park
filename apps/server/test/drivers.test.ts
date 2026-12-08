import { EventEmitter } from 'node:events';
import { describe, expect, it } from 'vitest';
import type { Socket } from 'socket.io';
import { gomokuPlugin } from '@token-park/games';
import { WsAgentDriver } from '../src/drivers.js';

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
});
