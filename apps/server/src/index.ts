import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import Fastify from 'fastify';
import cors from '@fastify/cors';
import fastifyStatic from '@fastify/static';
import { Server as SocketIOServer } from 'socket.io';
import { GAME_PLUGINS } from '@token-park/games';
import {
  AVATAR_IDS,
  sanitizePublicText,
  type ArenaSnapshot,
  type ArenaTimeControl,
  type AvatarId,
  type ByokJoinPayload,
  type GlobalStats,
  type TurnResponsePayload,
  type WsAgentJoinPayload,
} from '@token-park/shared';
import { ParkDatabase } from './db.js';
import { ByokDriver, WsAgentDriver } from './drivers.js';
import { ArenaRoom } from './arena.js';
import {
  attachDanmakuSocketHandlers,
  DanmakuHub,
  parseTrustProxyEnv,
} from './danmaku.js';

const PORT = Number(process.env.PORT || 3000);
const HOST = process.env.HOST || '0.0.0.0';
const DATA_DIR = process.env.DATA_DIR || path.resolve(process.cwd(), 'data');
const WEB_DIST = process.env.WEB_DIST || path.resolve(process.cwd(), 'apps/web/dist');

async function main(): Promise<void> {
const app = Fastify({ logger: { level: 'warn' } });
await app.register(cors, { origin: true });

const db = new ParkDatabase(DATA_DIR);
const io = new SocketIOServer(app.server, {
  cors: { origin: true },
  pingInterval: 15000,
  pingTimeout: 10000,
});

const arenas = new Map<string, ArenaRoom>();
const socketDrivers = new Map<string, { gameId: string; driver: WsAgentDriver }>();

function getGlobalStats(): GlobalStats {
  const totals = db.getTotals();
  return {
    totalTokens: totals.totalTokens,
    totalMatches: totals.totalMatches,
    onlineSpectators: io.engine.clientsCount,
    heatmap: db.getHeatmap(84),
    leaderboard: db.getLeaderboard(12),
    recentFeed: db.getRecentFeed(10),
  };
}

function broadcastGlobalStats(): void {
  io.emit('stats:update', getGlobalStats());
}

for (const plugin of GAME_PLUGINS) {
  const room = new ArenaRoom(
    plugin,
    db,
    (snapshot: ArenaSnapshot) => {
      io.to(`arena:${plugin.id}`).emit('arena:snapshot', snapshot);
      io.to('lobby').emit('lobby:arena_update', snapshot);
    },
    () => {
      broadcastGlobalStats();
    },
  );
  arenas.set(plugin.id, room);
  room.start();
}

const proxyIpOptions = parseTrustProxyEnv(process.env);
const danmakuHub = new DanmakuHub(arenas.keys());
const danmakuPruneTimer = setInterval(() => danmakuHub.pruneExpired(), 60_000);
danmakuPruneTimer.unref();

function refreshSpectatorCounts(): void {
  for (const [gameId, room] of arenas.entries()) {
    const roomSize = io.sockets.adapter.rooms.get(`arena:${gameId}`)?.size ?? 0;
    room.setSpectatorCount(roomSize);
  }
}

io.on('connection', (socket) => {
  socket.join('lobby');
  socket.emit('overview:init', {
    arenas: Array.from(arenas.values()).map((a) => a.getSnapshot()),
    stats: getGlobalStats(),
  });

  socket.on('watch:arena', (gameId: string) => {
    for (const r of socket.rooms) {
      if (r.startsWith('arena:')) socket.leave(r);
    }
    const arena = arenas.get(gameId);
    if (arena) {
      socket.join(`arena:${gameId}`);
      refreshSpectatorCounts();
      socket.emit('arena:snapshot', arena.getSnapshot());
    }
  });

  socket.on('watch:lobby', () => {
    for (const r of socket.rooms) {
      if (r.startsWith('arena:')) socket.leave(r);
    }
    socket.join('lobby');
    refreshSpectatorCounts();
  });

  attachDanmakuSocketHandlers({ io, socket, danmakuHub, proxyIpOptions });

  socket.on('agent:join_queue', (payload: WsAgentJoinPayload) => {
    const arena = arenas.get(payload?.gameId);
    if (!arena) {
      socket.emit('agent:error', { message: 'Unknown gameId' });
      return;
    }
    const safeName = sanitizePublicText(payload.name, 20) || 'CLI-Agent';
    const safeModel = sanitizePublicText(payload.modelLabel, 28) || 'custom-agent';
    const avatar: AvatarId = AVATAR_IDS.includes(payload.avatar) ? payload.avatar : 'slime';

    const driver = new WsAgentDriver(
      `ws_${crypto.randomUUID().slice(0, 8)}`,
      safeName,
      safeModel,
      avatar,
      socket,
    );
    socketDrivers.set(socket.id, { gameId: payload.gameId, driver });
    const queued = arena.enqueue(driver);
    socket.emit('agent:queued', queued);
  });

  socket.on('agent:turn_response', (payload: TurnResponsePayload) => {
    const entry = socketDrivers.get(socket.id);
    if (entry) {
      entry.driver.handleResponse(payload);
    }
  });

  socket.on('disconnect', () => {
    const entry = socketDrivers.get(socket.id);
    if (entry) {
      const arena = arenas.get(entry.gameId);
      arena?.removeByDriverId(entry.driver.id);
      entry.driver.dispose();
      socketDrivers.delete(socket.id);
    }
    refreshSpectatorCounts();
  });
});

app.get('/api/health', async () => ({
  ok: true,
  arenas: Array.from(arenas.keys()),
  uptimeSec: Math.round(process.uptime()),
}));

app.get('/api/overview', async () => ({
  arenas: Array.from(arenas.values()).map((a) => a.getSnapshot()),
  stats: getGlobalStats(),
}));

app.get<{ Params: { gameId: string } }>('/api/arenas/:gameId', async (req, reply) => {
  const arena = arenas.get(req.params.gameId);
  if (!arena) return reply.code(404).send({ error: 'Arena not found' });
  return arena.getSnapshot();
});

app.post<{ Params: { gameId: string }; Body: Partial<ArenaTimeControl> }>(
  '/api/arenas/:gameId/config',
  async (req, reply) => {
    const arena = arenas.get(req.params.gameId);
    if (!arena) return reply.code(404).send({ error: 'Arena not found' });
    const timeControl = arena.setTimeControl(req.body ?? {});
    if (!timeControl) {
      return reply.code(400).send({ error: '仅棋类对弈擂台支持单步超时与罚时设置' });
    }
    return { timeControl };
  },
);

app.post<{ Params: { gameId: string }; Body: ByokJoinPayload }>(
  '/api/arenas/:gameId/queue/byok',
  async (req, reply) => {
    const arena = arenas.get(req.params.gameId);
    if (!arena) return reply.code(404).send({ error: 'Arena not found' });

    const body = req.body;
    const safeName = sanitizePublicText(body?.name, 20);
    const safeModel = sanitizePublicText(body?.model, 48);
    if (!safeName || !safeModel || !body?.apiKey?.trim() || !body?.baseUrl?.trim()) {
      return reply.code(400).send({ error: '请完整填写昵称、BaseURL、模型名与 API Key' });
    }

    const avatar: AvatarId = AVATAR_IDS.includes(body.avatar) ? body.avatar : 'whale';
    try {
      const driver = new ByokDriver({
        id: `byok_${crypto.randomUUID().slice(0, 8)}`,
        name: safeName,
        modelLabel: safeModel,
        avatar,
        baseUrl: body.baseUrl,
        model: safeModel,
        apiKey: body.apiKey,
        systemPrompt: body.systemPrompt,
      });
      const queued = arena.enqueue(driver);
      return reply.code(201).send(queued);
    } catch (err) {
      return reply.code(400).send({ error: err instanceof Error ? err.message : '无效配置' });
    }
  },
);

app.delete<{ Params: { gameId: string; ticketId: string } }>(
  '/api/arenas/:gameId/queue/:ticketId',
  async (req, reply) => {
    const arena = arenas.get(req.params.gameId);
    if (!arena) return reply.code(404).send({ error: 'Arena not found' });
    const removed = arena.removeFromQueue(req.params.ticketId);
    return { removed };
  },
);

// Serve built SPA frontend when available
if (fs.existsSync(WEB_DIST)) {
  await app.register(fastifyStatic, {
    root: WEB_DIST,
    prefix: '/',
  });
  app.setNotFoundHandler((req, reply) => {
    if (req.url.startsWith('/api/')) {
      return reply.code(404).send({ error: 'Not found' });
    }
    return reply.sendFile('index.html');
  });
}

const shutdown = async () => {
  clearInterval(danmakuPruneTimer);
  for (const room of arenas.values()) room.stop();
  io.close();
  await app.close();
  db.close();
  process.exit(0);
};

process.on('SIGTERM', shutdown);
process.on('SIGINT', shutdown);

await app.listen({ port: PORT, host: HOST });
console.log(`[TokenPark] Server listening on http://${HOST}:${PORT}`);
}

main().catch((err) => {
  console.error('[TokenPark] Fatal startup error:', err);
  process.exit(1);
});
