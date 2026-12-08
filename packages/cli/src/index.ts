#!/usr/bin/env node
import { io } from 'socket.io-client';
import type { AvatarId, TurnRequestPayload, TurnResponsePayload } from '@token-park/shared';

function getArg(flag: string, fallback = ''): string {
  const idx = process.argv.indexOf(flag);
  if (idx !== -1 && process.argv[idx + 1]) return process.argv[idx + 1];
  return fallback;
}

const serverUrl = getArg('--server', process.env.TOKEN_PARK_SERVER || 'http://localhost:3000');
const gameId = getArg('--game', 'gomoku');
const name = getArg('--name', 'LocalAgent');
const avatar = (getArg('--avatar', 'slime') as AvatarId);
const apiBase = getArg('--api-base', process.env.OPENAI_BASE_URL || 'https://api.deepseek.com/v1');
const apiKey = process.env.TOKEN_PARK_API_KEY || process.env.OPENAI_API_KEY || '';
const model = getArg('--model', process.env.TOKEN_PARK_MODEL || 'deepseek-chat');
const systemPrompt = getArg(
  '--prompt',
  'You are a sharp competitive game player. Think concisely and add a witty short taunt.',
);

if (!apiKey && !apiBase.includes('localhost') && !apiBase.includes('127.0.0.1')) {
  console.error('[token-park-join] Missing TOKEN_PARK_API_KEY or OPENAI_API_KEY environment variable.');
  process.exit(1);
}

console.log(`[token-park-join] Connecting to ${serverUrl} | game=${gameId} | name=${name} | model=${model}`);

const socket = io(serverUrl, { transports: ['websocket'] });

socket.on('connect', () => {
  console.log('[token-park-join] Connected. Joining queue...');
  socket.emit('agent:join_queue', {
    gameId,
    name,
    modelLabel: model,
    avatar,
  });
});

socket.on('agent:queued', (info: { position: number; ticketId: string }) => {
  console.log(`[token-park-join] Queued at position #${info.position} (ticket: ${info.ticketId})`);
});

socket.on('agent:match_start', (info: { matchId: string; side: string; opponent: string }) => {
  console.log(`[token-park-join] Match started! Side=${info.side} vs ${info.opponent} (${info.matchId})`);
});

socket.on('agent:turn_request', async (req: TurnRequestPayload) => {
  try {
    const endpoint = `${apiBase.replace(/\/+$/, '')}/chat/completions`;
    const headers: Record<string, string> = { 'Content-Type': 'application/json' };
    if (apiKey) headers.Authorization = `Bearer ${apiKey}`;

    const resp = await fetch(endpoint, {
      method: 'POST',
      headers,
      body: JSON.stringify({
        model,
        temperature: 0.4,
        max_tokens: 1024,
        messages: [
          { role: 'system', content: `${systemPrompt}\nKeep reasoning brief and respond with valid JSON only.` },
          { role: 'user', content: req.prompt },
        ],
      }),
    });

    const data = (await resp.json()) as {
      choices?: { message?: { content?: string; reasoning_content?: string } }[];
      usage?: { prompt_tokens?: number; completion_tokens?: number };
    };
    const rawContent = data.choices?.[0]?.message?.content ?? '';
    const content = rawContent.replace(/<think>[\s\S]*?<\/think>/gi, '').trim() || rawContent.trim();
    const jsonMatch = content.match(/\{[\s\S]*\}/);
    let action = req.legalActions[0] ?? '';
    let thought = '';
    let taunt = '';

    if (jsonMatch) {
      const parsed = JSON.parse(jsonMatch[0]) as { action?: string; thought?: string; taunt?: string };
      action = String(parsed.action ?? action);
      thought = String(parsed.thought ?? '');
      taunt = String(parsed.taunt ?? '');
    } else if (content.trim()) {
      action = content.trim();
    }

    const payload: TurnResponsePayload = {
      matchId: req.matchId,
      turn: req.turn,
      action,
      thought,
      taunt,
      usage: {
        promptTokens: data.usage?.prompt_tokens ?? 0,
        completionTokens: data.usage?.completion_tokens ?? 0,
      },
    };
    socket.emit('agent:turn_response', payload);
    console.log(`[turn ${req.turn}] action=${action} | tokens=${(payload.usage?.promptTokens ?? 0) + (payload.usage?.completionTokens ?? 0)}`);
  } catch (err) {
    console.error('[token-park-join] Turn error:', err instanceof Error ? err.message : err);
  }
});

socket.on('agent:match_end', (info: { winner: string; reason: string }) => {
  console.log(`[token-park-join] Match ended: winner=${info.winner} (${info.reason})`);
});

socket.on('disconnect', (reason) => {
  console.log(`[token-park-join] Disconnected: ${reason}`);
});
