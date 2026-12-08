import { randomUUID } from 'node:crypto';
import { isIPv4, isIPv6 } from 'node:net';
import {
  DANMAKU_DEFAULT_NICKNAME,
  DANMAKU_HISTORY_LIMIT,
  DANMAKU_MAX_NICKNAME_LENGTH,
  DANMAKU_MAX_TEXT_LENGTH,
  isDanmakuColor,
  isDanmakuMode,
  sanitizeDanmakuText,
  type DanmakuColor,
  type DanmakuHistoryPayload,
  type DanmakuMessage,
  type DanmakuMode,
  type DanmakuSendAck,
} from '@token-park/shared';

export const MAX_RAW_TEXT_LENGTH = 512;
export const MAX_RAW_NICKNAME_LENGTH = 128;

export interface ResolveClientIpOptions {
  trustProxy?: boolean | 'auto';
  trustedProxyHops?: number;
}

export interface DanmakuSubmitContext {
  socketId: string;
  ip: string;
  inArenaRoom: boolean;
  payload: unknown;
}

export interface DanmakuHubOptions {
  historyLimit?: number;
  socketCooldownMs?: number;
  socketWindowMs?: number;
  socketWindowMax?: number;
  duplicateCooldownMs?: number;
  ipWindowMs?: number;
  ipWindowMax?: number;
  arenaWindowMs?: number;
  arenaWindowMax?: number;
  rejectWindowMs?: number;
  rejectWindowMax?: number;
  clock?: () => number;
}

export interface DanmakuBroadcaster {
  to(room: string): {
    emit(event: string, ...args: unknown[]): unknown;
  };
}

export interface DanmakuSocketLike {
  id: string;
  rooms: ReadonlySet<string>;
  handshake: {
    address?: string;
    headers?: Record<string, string | string[] | undefined>;
  };
  join(room: string): unknown;
  leave(room: string): unknown;
  emit(event: string, ...args: unknown[]): unknown;
  on(event: string, listener: (...args: unknown[]) => void): unknown;
}

export interface AttachDanmakuHandlersOptions {
  io: DanmakuBroadcaster;
  socket: DanmakuSocketLike;
  danmakuHub: DanmakuHub;
  proxyIpOptions?: ResolveClientIpOptions;
}

interface SocketLimiterState {
  lastSentAt: number;
  lastTextNormalized: string;
  timestamps: number[];
}

const DEFAULT_SOCKET_COOLDOWN_MS = 1_500;
const DEFAULT_SOCKET_WINDOW_MS = 15_000;
const DEFAULT_SOCKET_WINDOW_MAX = 5;
const DEFAULT_DUPLICATE_COOLDOWN_MS = 8_000;
const DEFAULT_IP_WINDOW_MS = 15_000;
const DEFAULT_IP_WINDOW_MAX = 15;
const DEFAULT_ARENA_WINDOW_MS = 5_000;
const DEFAULT_ARENA_WINDOW_MAX = 30;
const DEFAULT_REJECT_WINDOW_MS = 10_000;
const DEFAULT_REJECT_WINDOW_MAX = 12;
const MIN_RETRY_AFTER_MS = 100;
const LAZY_PRUNE_THRESHOLD = 500;

function formatRetryAfterMs(remainingMs: number): number {
  return Math.max(MIN_RETRY_AFTER_MS, Math.ceil(remainingMs));
}

function filterActiveTimestamps(
  timestamps: readonly number[] | undefined,
  now: number,
  windowMs: number,
): number[] {
  if (!timestamps || timestamps.length === 0 || windowMs <= 0) {
    return [];
  }
  const active: number[] = [];
  for (let i = 0; i < timestamps.length; i += 1) {
    const ts = timestamps[i];
    if (ts <= now && now - ts < windowMs) {
      active.push(ts);
    }
  }
  return active;
}

function getOldestTimestamp(timestamps: readonly number[], fallback: number): number {
  if (timestamps.length === 0) return fallback;
  let oldest = timestamps[0];
  for (let i = 1; i < timestamps.length; i += 1) {
    if (timestamps[i] < oldest) {
      oldest = timestamps[i];
    }
  }
  return oldest;
}

function normalizeNonNegativeInt(value: number | undefined, fallback: number): number {
  if (typeof value !== 'number' || !Number.isFinite(value)) return fallback;
  return Math.max(0, Math.floor(value));
}

export function normalizeIp(ip: string | undefined): string {
  if (typeof ip !== 'string') return 'unknown';
  let value = ip.trim();
  if (!value) return 'unknown';

  const bracketed = /^\[([^\]]*)\](?::\d+)?$/.exec(value);
  if (bracketed) {
    value = bracketed[1].trim();
  }
  if (!value) return 'unknown';

  const v4WithPort = /^(\d{1,3}(?:\.\d{1,3}){3}):\d{1,5}$/.exec(value);
  if (v4WithPort && isIPv4(v4WithPort[1])) {
    return v4WithPort[1];
  }

  const v4Mapped = /^(?:::ffff:|(?:0{1,4}:){5}ffff:)(\d{1,3}(?:\.\d{1,3}){3})$/i.exec(value);
  if (v4Mapped && isIPv4(v4Mapped[1])) {
    return v4Mapped[1];
  }

  if (value.includes(':')) {
    const zoneIndex = value.indexOf('%');
    if (zoneIndex > 0) {
      const withoutZone = value.slice(0, zoneIndex);
      if (isIPv6(withoutZone)) {
        value = withoutZone;
      }
    }
    const lower = value.toLowerCase();
    if (/^(?:0{1,4}:){7}0{0,3}1$/.test(lower)) {
      return '::1';
    }
    return lower;
  }

  return value;
}

export function isLoopbackIp(ip: string): boolean {
  const normalized = normalizeIp(ip);
  if (normalized === '127.0.0.1' || normalized === '::1') {
    return true;
  }
  return isIPv4(normalized) && normalized.startsWith('127.');
}

export function isPrivateOrLoopbackIp(ip: string): boolean {
  const normalized = normalizeIp(ip);
  if (isLoopbackIp(normalized)) {
    return true;
  }

  if (isIPv4(normalized)) {
    const parts = normalized.split('.');
    const first = Number(parts[0]);
    const second = Number(parts[1]);
    if (first === 10) return true;
    if (first === 192 && second === 168) return true;
    if (first === 172 && second >= 16 && second <= 31) return true;
    return false;
  }

  if (isIPv6(normalized)) {
    const firstHextet = normalized.split(':')[0];
    if (firstHextet.length > 0 && /^[0-9a-f]{1,4}$/.test(firstHextet)) {
      const value = Number.parseInt(firstHextet, 16);
      if ((value & 0xfe00) === 0xfc00) return true; // fc00::/7
      if ((value & 0xffc0) === 0xfe80) return true; // fe80::/10
    }
  }

  return false;
}

function getHeaderFirstValue(
  headers: Record<string, string | string[] | undefined> | undefined,
  lowerName: string,
): string | undefined {
  if (!headers) return undefined;
  let raw = headers[lowerName];
  if (raw === undefined) {
    for (const [key, val] of Object.entries(headers)) {
      if (key.toLowerCase() === lowerName) {
        raw = val;
        break;
      }
    }
  }
  if (typeof raw === 'string') return raw;
  if (Array.isArray(raw) && typeof raw[0] === 'string') return raw[0];
  return undefined;
}

export function parseTrustProxyEnv(
  env: Record<string, string | undefined>,
): ResolveClientIpOptions {
  const rawTrust = env.TRUST_PROXY?.trim().toLowerCase();
  const rawHops = env.TRUST_PROXY_HOPS?.trim();
  const explicitHops =
    rawHops && /^[1-9]\d*$/.test(rawHops) ? Number.parseInt(rawHops, 10) : undefined;

  if (!rawTrust || rawTrust === 'auto') {
    return explicitHops !== undefined
      ? { trustProxy: 'auto', trustedProxyHops: explicitHops }
      : { trustProxy: 'auto' };
  }

  if (rawTrust === '0' || rawTrust === 'false') {
    return { trustProxy: false };
  }

  if (rawTrust === '1' || rawTrust === 'true') {
    return explicitHops !== undefined
      ? { trustProxy: true, trustedProxyHops: explicitHops }
      : { trustProxy: true };
  }

  if (/^[1-9]\d*$/.test(rawTrust)) {
    return {
      trustProxy: true,
      trustedProxyHops: explicitHops ?? Number.parseInt(rawTrust, 10),
    };
  }

  return explicitHops !== undefined
    ? { trustProxy: 'auto', trustedProxyHops: explicitHops }
    : { trustProxy: 'auto' };
}

export function resolveClientIp(
  socket: {
    handshake: {
      address?: string;
      headers?: Record<string, string | string[] | undefined>;
    };
  },
  options?: ResolveClientIpOptions,
): string {
  const peerIp = normalizeIp(socket?.handshake?.address);

  const shouldTrustHeaders =
    options?.trustProxy === false
      ? false
      : options?.trustProxy === true
        ? true
        : isLoopbackIp(peerIp);

  if (shouldTrustHeaders) {
    const rawHops = options?.trustedProxyHops;
    const hops =
      typeof rawHops === 'number' && Number.isFinite(rawHops)
        ? Math.max(1, Math.floor(rawHops))
        : 1;
    const headers = socket?.handshake?.headers;

    const rawXff = getHeaderFirstValue(headers, 'x-forwarded-for');
    if (rawXff) {
      const parts = rawXff
        .split(',')
        .map((part) => part.trim())
        .filter((part) => part.length > 0);
      if (parts.length > 0) {
        const candidate = normalizeIp(parts[Math.max(0, parts.length - hops)]);
        if (candidate !== 'unknown') {
          return candidate;
        }
      }
    }

    const rawRealIp = getHeaderFirstValue(headers, 'x-real-ip');
    if (rawRealIp) {
      const candidate = normalizeIp(rawRealIp);
      if (candidate !== 'unknown') {
        return candidate;
      }
    }
  }

  return peerIp;
}

export class DanmakuHub {
  private readonly validGameIds: Set<string>;
  private readonly historyLimit: number;
  private readonly socketCooldownMs: number;
  private readonly socketWindowMs: number;
  private readonly socketWindowMax: number;
  private readonly duplicateCooldownMs: number;
  private readonly ipWindowMs: number;
  private readonly ipWindowMax: number;
  private readonly arenaWindowMs: number;
  private readonly arenaWindowMax: number;
  private readonly rejectWindowMs: number;
  private readonly rejectWindowMax: number;
  private readonly clock: () => number;

  private readonly history = new Map<string, DanmakuMessage[]>();
  private readonly socketState = new Map<string, SocketLimiterState>();
  private readonly ipBuckets = new Map<string, number[]>();
  private readonly arenaBuckets = new Map<string, number[]>();
  private readonly rejectBuckets = new Map<string, number[]>();

  constructor(validGameIds: Iterable<string>, options?: DanmakuHubOptions) {
    this.validGameIds = new Set(validGameIds);
    this.historyLimit = normalizeNonNegativeInt(options?.historyLimit, DANMAKU_HISTORY_LIMIT);
    this.socketCooldownMs = normalizeNonNegativeInt(
      options?.socketCooldownMs,
      DEFAULT_SOCKET_COOLDOWN_MS,
    );
    this.socketWindowMs = normalizeNonNegativeInt(
      options?.socketWindowMs,
      DEFAULT_SOCKET_WINDOW_MS,
    );
    this.socketWindowMax = normalizeNonNegativeInt(
      options?.socketWindowMax,
      DEFAULT_SOCKET_WINDOW_MAX,
    );
    this.duplicateCooldownMs = normalizeNonNegativeInt(
      options?.duplicateCooldownMs,
      DEFAULT_DUPLICATE_COOLDOWN_MS,
    );
    this.ipWindowMs = normalizeNonNegativeInt(options?.ipWindowMs, DEFAULT_IP_WINDOW_MS);
    this.ipWindowMax = normalizeNonNegativeInt(options?.ipWindowMax, DEFAULT_IP_WINDOW_MAX);
    this.arenaWindowMs = normalizeNonNegativeInt(options?.arenaWindowMs, DEFAULT_ARENA_WINDOW_MS);
    this.arenaWindowMax = normalizeNonNegativeInt(
      options?.arenaWindowMax,
      DEFAULT_ARENA_WINDOW_MAX,
    );
    this.rejectWindowMs = normalizeNonNegativeInt(
      options?.rejectWindowMs,
      DEFAULT_REJECT_WINDOW_MS,
    );
    this.rejectWindowMax = normalizeNonNegativeInt(
      options?.rejectWindowMax,
      DEFAULT_REJECT_WINDOW_MAX,
    );
    this.clock = options?.clock ?? (() => Date.now());
  }

  hasArena(gameId: string): boolean {
    return this.validGameIds.has(gameId);
  }

  submit(ctx: DanmakuSubmitContext): DanmakuSendAck {
    const socketId = typeof ctx.socketId === 'string' ? ctx.socketId.trim() : '';
    if (!socketId) {
      return { ok: false, error: '弹幕参数格式错误' };
    }

    const now = this.clock();

    // 0. Per-socket rejected-submission guard (runs BEFORE payload inspection or regex sanitization)
    if (this.rejectWindowMs > 0 && this.rejectWindowMax > 0) {
      const activeRejectTs = filterActiveTimestamps(
        this.rejectBuckets.get(socketId),
        now,
        this.rejectWindowMs,
      );
      if (activeRejectTs.length >= this.rejectWindowMax) {
        const oldest = getOldestTimestamp(activeRejectTs, now);
        const remaining = this.rejectWindowMs - (now - oldest);
        return {
          ok: false,
          error: '操作过于频繁，请稍后再试',
          retryAfterMs: formatRetryAfterMs(remaining),
        };
      }
    }

    const payload = ctx.payload;
    if (typeof payload !== 'object' || payload === null || Array.isArray(payload)) {
      this.recordRejection(socketId, now);
      return { ok: false, error: '弹幕参数格式错误' };
    }

    const raw = payload as Record<string, unknown>;
    const gameId = raw.gameId;
    if (typeof gameId !== 'string' || !this.validGameIds.has(gameId)) {
      this.recordRejection(socketId, now);
      return { ok: false, error: '无效的擂台房间' };
    }

    if (!ctx.inArenaRoom) {
      this.recordRejection(socketId, now);
      return { ok: false, error: '请先进入该擂台再发送弹幕' };
    }

    // Hard raw string length caps BEFORE regex/sanitization
    if (typeof raw.text !== 'string') {
      this.recordRejection(socketId, now);
      return { ok: false, error: '弹幕内容不能为空' };
    }
    if (raw.text.length > MAX_RAW_TEXT_LENGTH) {
      this.recordRejection(socketId, now);
      return { ok: false, error: '弹幕内容过长' };
    }
    if (
      raw.nickname !== undefined &&
      typeof raw.nickname === 'string' &&
      raw.nickname.length > MAX_RAW_NICKNAME_LENGTH
    ) {
      this.recordRejection(socketId, now);
      return { ok: false, error: '昵称过长' };
    }

    const text = sanitizeDanmakuText(raw.text, DANMAKU_MAX_TEXT_LENGTH);
    if (!text) {
      this.recordRejection(socketId, now);
      return { ok: false, error: '弹幕内容不能为空' };
    }

    const normalizedText = text.toLowerCase();
    const existingSocket = this.socketState.get(socketId);

    // 1. Per-socket cooldown
    if (
      existingSocket &&
      now >= existingSocket.lastSentAt &&
      now - existingSocket.lastSentAt < this.socketCooldownMs
    ) {
      const remaining = this.socketCooldownMs - (now - existingSocket.lastSentAt);
      return {
        ok: false,
        error: '发送太快，请稍候再发',
        retryAfterMs: formatRetryAfterMs(remaining),
      };
    }

    // 2. Per-socket duplicate text guard (case-insensitive)
    if (
      existingSocket &&
      existingSocket.lastTextNormalized === normalizedText &&
      now >= existingSocket.lastSentAt &&
      now - existingSocket.lastSentAt < this.duplicateCooldownMs
    ) {
      const remaining = this.duplicateCooldownMs - (now - existingSocket.lastSentAt);
      return {
        ok: false,
        error: '请勿重复刷屏',
        retryAfterMs: formatRetryAfterMs(remaining),
      };
    }

    // 3. Per-socket sliding window
    const activeSocketTs = filterActiveTimestamps(
      existingSocket?.timestamps,
      now,
      this.socketWindowMs,
    );
    if (activeSocketTs.length >= this.socketWindowMax) {
      const oldest = getOldestTimestamp(activeSocketTs, now);
      const remaining = this.socketWindowMs - (now - oldest);
      return {
        ok: false,
        error: '弹幕频率过高，请稍后再试',
        retryAfterMs: formatRetryAfterMs(remaining),
      };
    }

    // 4. Per-IP sliding window
    const ipKey = normalizeIp(ctx.ip);
    const activeIpTs = filterActiveTimestamps(this.ipBuckets.get(ipKey), now, this.ipWindowMs);
    if (activeIpTs.length >= this.ipWindowMax) {
      const oldest = getOldestTimestamp(activeIpTs, now);
      const remaining = this.ipWindowMs - (now - oldest);
      return {
        ok: false,
        error: '当前网络发送过于频繁，请稍后再试',
        retryAfterMs: formatRetryAfterMs(remaining),
      };
    }

    // 5. Per-arena global burst throttle
    const activeArenaTs = filterActiveTimestamps(
      this.arenaBuckets.get(gameId),
      now,
      this.arenaWindowMs,
    );
    if (activeArenaTs.length >= this.arenaWindowMax) {
      const oldest = getOldestTimestamp(activeArenaTs, now);
      const remaining = this.arenaWindowMs - (now - oldest);
      return {
        ok: false,
        error: '擂台弹幕太火爆啦，请稍后再试',
        retryAfterMs: formatRetryAfterMs(remaining),
      };
    }

    // Accepted: sanitize nickname and normalize options only after all rate-limit checks pass
    const nickname =
      sanitizeDanmakuText(raw.nickname, DANMAKU_MAX_NICKNAME_LENGTH) || DANMAKU_DEFAULT_NICKNAME;
    const color: DanmakuColor = isDanmakuColor(raw.color) ? raw.color : 'white';
    const mode: DanmakuMode = isDanmakuMode(raw.mode) ? raw.mode : 'scroll';

    activeSocketTs.push(now);
    this.socketState.set(socketId, {
      lastSentAt: now,
      lastTextNormalized: normalizedText,
      timestamps: activeSocketTs,
    });

    activeIpTs.push(now);
    this.ipBuckets.set(ipKey, activeIpTs);

    activeArenaTs.push(now);
    this.arenaBuckets.set(gameId, activeArenaTs);

    const message: DanmakuMessage = {
      id: `dm_${randomUUID().replace(/-/g, '').slice(0, 12)}`,
      gameId,
      text,
      nickname,
      color,
      mode,
      timestamp: now,
    };

    if (this.historyLimit > 0) {
      let roomHistory = this.history.get(gameId);
      if (!roomHistory) {
        roomHistory = [];
        this.history.set(gameId, roomHistory);
      }
      roomHistory.push(message);
      if (roomHistory.length > this.historyLimit) {
        roomHistory.splice(0, roomHistory.length - this.historyLimit);
      }
    }

    if (this.ipBuckets.size > LAZY_PRUNE_THRESHOLD) {
      this.pruneIpBuckets(now);
    }
    if (this.socketState.size > LAZY_PRUNE_THRESHOLD) {
      this.pruneSocketStates(now);
    }
    if (this.rejectBuckets.size > LAZY_PRUNE_THRESHOLD) {
      this.pruneRejectBuckets(now);
    }

    return { ok: true, message };
  }

  getHistory(gameId: string): DanmakuMessage[] {
    const list = this.history.get(gameId);
    return list ? list.slice() : [];
  }

  handleDisconnect(socketId: string): void {
    this.socketState.delete(socketId);
    this.rejectBuckets.delete(socketId);
  }

  pruneExpired(now = this.clock()): void {
    this.pruneIpBuckets(now);
    this.pruneArenaBuckets(now);
    this.pruneSocketStates(now);
    this.pruneRejectBuckets(now);
  }

  private recordRejection(socketId: string, now: number): void {
    if (this.rejectWindowMs <= 0 || this.rejectWindowMax <= 0) {
      return;
    }
    const active = filterActiveTimestamps(
      this.rejectBuckets.get(socketId),
      now,
      this.rejectWindowMs,
    );
    active.push(now);
    this.rejectBuckets.set(socketId, active);
    if (this.rejectBuckets.size > LAZY_PRUNE_THRESHOLD) {
      this.pruneRejectBuckets(now);
    }
  }

  private pruneIpBuckets(now: number): void {
    for (const [ip, timestamps] of this.ipBuckets.entries()) {
      const active = filterActiveTimestamps(timestamps, now, this.ipWindowMs);
      if (active.length === 0) {
        this.ipBuckets.delete(ip);
      } else {
        this.ipBuckets.set(ip, active);
      }
    }
  }

  private pruneArenaBuckets(now: number): void {
    for (const [gameId, timestamps] of this.arenaBuckets.entries()) {
      const active = filterActiveTimestamps(timestamps, now, this.arenaWindowMs);
      if (active.length === 0) {
        this.arenaBuckets.delete(gameId);
      } else {
        this.arenaBuckets.set(gameId, active);
      }
    }
  }

  private pruneSocketStates(now: number): void {
    const retentionMs = Math.max(
      this.socketCooldownMs,
      this.duplicateCooldownMs,
      this.socketWindowMs,
    );
    for (const [socketId, state] of this.socketState.entries()) {
      const active = filterActiveTimestamps(state.timestamps, now, this.socketWindowMs);
      const cooldownsExpired = now < state.lastSentAt || now - state.lastSentAt >= retentionMs;
      if (active.length === 0 && cooldownsExpired) {
        this.socketState.delete(socketId);
      } else if (active.length !== state.timestamps.length) {
        state.timestamps = active;
      }
    }
  }

  private pruneRejectBuckets(now: number): void {
    for (const [socketId, timestamps] of this.rejectBuckets.entries()) {
      const active = filterActiveTimestamps(timestamps, now, this.rejectWindowMs);
      if (active.length === 0) {
        this.rejectBuckets.delete(socketId);
      } else {
        this.rejectBuckets.set(socketId, active);
      }
    }
  }
}

export function attachDanmakuSocketHandlers(options: AttachDanmakuHandlersOptions): void {
  const { io, socket, danmakuHub, proxyIpOptions } = options;

  socket.on('watch:arena', (rawGameId: unknown) => {
    const gameId = typeof rawGameId === 'string' ? rawGameId : '';
    const isValid = gameId.length > 0 && danmakuHub.hasArena(gameId);
    const targetRoom = isValid ? `arena:${gameId}` : null;

    for (const room of Array.from(socket.rooms)) {
      if (room.startsWith('arena:') && room !== targetRoom) {
        socket.leave(room);
      }
    }

    if (isValid && targetRoom) {
      if (!socket.rooms.has(targetRoom)) {
        socket.join(targetRoom);
      }
      const historyPayload: DanmakuHistoryPayload = {
        gameId,
        items: danmakuHub.getHistory(gameId),
      };
      socket.emit('danmaku:history', historyPayload);
    }
  });

  socket.on('danmaku:send', (payload: unknown, ack?: unknown) => {
    const sendAck = (res: DanmakuSendAck): void => {
      if (typeof ack === 'function') {
        try {
          (ack as (response: DanmakuSendAck) => void)(res);
        } catch {
          // Ignore malformed/throwing ack callbacks so they never disrupt server flow or broadcast
        }
      }
    };

    let result: DanmakuSendAck;
    try {
      const gameId =
        payload && typeof payload === 'object' && !Array.isArray(payload)
          ? (payload as Record<string, unknown>).gameId
          : undefined;
      const inArenaRoom = typeof gameId === 'string' && socket.rooms.has(`arena:${gameId}`);
      result = danmakuHub.submit({
        socketId: socket.id,
        ip: resolveClientIp(socket, proxyIpOptions),
        inArenaRoom,
        payload,
      });
    } catch {
      sendAck({ ok: false, error: '发送失败，请重试' });
      return;
    }

    // Always invoke ack strictly BEFORE broadcasting danmaku:new
    sendAck(result);

    if (result.ok && result.message) {
      try {
        io.to(`arena:${result.message.gameId}`).emit('danmaku:new', result.message);
      } catch {
        // Ignore broadcast errors after ack was already sent
      }
    }
  });

  socket.on('disconnect', () => {
    danmakuHub.handleDisconnect(socket.id);
  });
}
