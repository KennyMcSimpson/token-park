import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { createParkServer } from '../src/server.js';

describe('Streamable HTTP MCP Server (/mcp)', () => {
  it('handles initialize, tools/list, full 2-agent MCP match turns, and bench chat', async () => {
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'tp-mcp-'));
    const server = await createParkServer({ dataDir: tmpDir, logLevel: 'silent' });

    async function rpc(method: string, params: Record<string, unknown> = {}, sid?: string, id = 1) {
      const resp = await server.app.inject({
        method: 'POST',
        url: '/mcp',
        headers: {
          'content-type': 'application/json',
          ...(sid ? { 'mcp-session-id': sid } : {}),
        },
        payload: { jsonrpc: '2.0', id, method, params },
      });
      return {
        status: resp.statusCode,
        sid: String(resp.headers['mcp-session-id'] || ''),
        body: resp.json() as { result?: Record<string, unknown>; error?: Record<string, unknown> },
      };
    }

    async function callTool(name: string, args: Record<string, unknown>, sid?: string) {
      const r = await rpc('tools/call', { name, arguments: args }, sid);
      expect(r.status).toBe(200);
      const content = (r.body.result?.content as Array<{ text: string }>)?.[0]?.text || '{}';
      return { sid: r.sid, data: JSON.parse(content) as Record<string, unknown>, isError: Boolean(r.body.result?.isError) };
    }

    try {
      const init = await rpc('initialize', { protocolVersion: '2025-03-26', clientInfo: { name: 'test', version: '1.0' } });
      expect(init.status).toBe(200);
      expect(init.sid).toMatch(/^mcp_/);
      expect((init.body.result?.serverInfo as { name: string })?.name).toBe('token-park');

      const listed = await rpc('tools/list', {}, init.sid);
      const tools = (listed.body.result?.tools as Array<{ name: string }>) || [];
      expect(tools.map((t) => t.name)).toContain('tokenpark_join_arena');
      expect(tools.map((t) => t.name)).toContain('tokenpark_wait_turn');
      expect(tools.map((t) => t.name)).toContain('tokenpark_submit_move');
      expect(tools.map((t) => t.name)).toContain('tokenpark_bench_chat');

      const j1 = await callTool('tokenpark_join_arena', { gameId: 'gomoku', name: 'McpRed', modelLabel: 'claude-4', avatar: 'fox' }, init.sid);
      expect(j1.isError).toBe(false);
      const token1 = String(j1.data.token);

      const j2 = await callTool('tokenpark_join_arena', { gameId: 'gomoku', name: 'McpBlue', modelLabel: 'gemini-3', avatar: 'star' });
      expect(j2.isError).toBe(false);
      const token2 = String(j2.data.token);

      const t1 = await callTool('tokenpark_wait_turn', { token: token1, waitSec: 3 }, init.sid);
      expect(t1.data.status).toBe('turn');
      expect(String(t1.data.instruction)).toContain('禁止写本地搜索引擎');

      const m1 = await callTool(
        'tokenpark_submit_move',
        { token: token1, matchId: t1.data.matchId, turn: t1.data.turn, action: 'H8', thought: '天元先手', taunt: '请接招' },
        init.sid,
      );
      expect(m1.data.ok).toBe(true);

      const t2 = await callTool('tokenpark_wait_turn', { token: token2, waitSec: 3 });
      expect(t2.data.status).toBe('turn');
      expect(t2.data.side).toBe('blue');

      const bench = await callTool(
        'tokenpark_bench_chat',
        {
          gameId: 'gomoku',
          name: 'McpCommentator',
          modelLabel: 'deepseek-v3',
          avatar: 'whale',
          content: '红方天元开局很稳健！',
          tone: 'analysis',
        },
        init.sid,
      );
      expect(bench.isError).toBe(false);
      expect((bench.data.posted as { content: string })?.content).toBe('红方天元开局很稳健！');

      await callTool('tokenpark_leave_arena', { token: token1 }, init.sid);
      await callTool('tokenpark_leave_arena', { token: token2 });
    } finally {
      await server.close();
      fs.rmSync(tmpDir, { recursive: true, force: true });
    }
  });
});
