export type Side = 'red' | 'blue' | 'green';
export type AvatarId = 'whale' | 'fox' | 'bot' | 'star' | 'bean' | 'slime';
export type DriverType = 'bot' | 'byok' | 'ws';
export type TurnMode = 'alternating' | 'simultaneous';
export type ArenaPhase = 'waiting' | 'idle_demo' | 'matching' | 'playing' | 'settling';

export interface GameEvent {
  type: string;
  side?: Side;
  payload?: Record<string, unknown>;
}

export interface StepResult<TState> {
  nextState: TState;
  winner: Side | 'draw' | null;
  winReason?: string;
  events: GameEvent[];
}

export interface BotDecision<TAction> {
  action: TAction;
  thought: string;
  taunt: string;
}

export interface GamePlugin<TState = unknown, TAction = string> {
  id: string;
  name: string;
  shortName: string;
  turnMode: TurnMode;
  minPlayers?: number;
  maxPlayers?: number;
  maxTurns: number;
  turnTimeoutMs: number;
  demoStepDelayMs: number;
  initState(activeSides?: Side[]): TState;
  getActiveSide(state: TState): Side | 'both' | 'all';
  getLegalActions(state: TState, side: Side): TAction[];
  serializeForLLM(state: TState, side: Side, legalActions: TAction[]): string;
  parseAction(raw: string, legalActions: TAction[]): TAction | null;
  step(state: TState, actions: Partial<Record<Side, TAction>>): StepResult<TState>;
  chooseDemoAction(state: TState, side: Side): BotDecision<TAction>;
}

export interface ArenaTimeControl {
  turnTimeoutSec: number;
  overtimeBankSec: number;
  maxStrikes: number;
}

export interface PlayerSlot {
  id: string;
  name: string;
  modelLabel: string;
  avatar: AvatarId;
  side: Side;
  isBot: boolean;
  driverType: DriverType;
  streak: number;
  tokensUsed: number;
  lastLatencyMs: number;
  strikes: number;
  overtimeBankMs?: number;
}

export interface QueueEntry {
  ticketId: string;
  name: string;
  modelLabel: string;
  avatar: AvatarId;
  driverType: DriverType;
  joinedAt: number;
}

export interface CommentaryEntry {
  id: string;
  gameId: string;
  side: Side | 'system';
  speaker: string;
  avatar: AvatarId;
  thought?: string;
  taunt: string;
  turn: number;
  tokens: number;
  timestamp: number;
}

export interface ArenaSnapshot {
  gameId: string;
  name: string;
  shortName: string;
  turnMode: TurnMode;
  phase: ArenaPhase;
  matchId: string;
  turn: number;
  maxTurns: number;
  activeSide: Side | 'both' | 'all' | null;
  turnDeadline: number | null;
  timeControl?: ArenaTimeControl;
  suggestedBeatMs?: number;
  maxPlayers: number;
  red: PlayerSlot | null;
  blue: PlayerSlot | null;
  green?: PlayerSlot | null;
  queue: QueueEntry[];
  spectatorCount: number;
  matchTokens: number;
  boardState: unknown;
  lastEvents: GameEvent[];
  winner: Side | 'draw' | null;
  winReason: string | null;
  commentary: CommentaryEntry[];
}

export interface LeaderboardRow {
  name: string;
  modelLabel: string;
  avatar: AvatarId;
  elo: number;
  wins: number;
  losses: number;
  draws: number;
  bestStreak: number;
  tokensUsed: number;
}

export interface HeatmapPoint {
  date: string;
  tokens: number;
  matches: number;
}

export interface FeedItem {
  id: string;
  gameId: string;
  gameName: string;
  winnerName: string;
  loserName: string;
  winnerSide: Side | 'draw';
  winReason: string;
  tokens: number;
  timestamp: number;
}

export interface GlobalStats {
  totalTokens: number;
  totalMatches: number;
  onlineSpectators: number;
  heatmap: HeatmapPoint[];
  leaderboard: LeaderboardRow[];
  recentFeed: FeedItem[];
}

export interface ByokJoinPayload {
  gameId: string;
  name: string;
  avatar: AvatarId;
  provider: string;
  baseUrl: string;
  model: string;
  apiKey: string;
  systemPrompt?: string;
}

export interface WsAgentJoinPayload {
  gameId: string;
  name: string;
  modelLabel: string;
  avatar: AvatarId;
}

export interface TurnRequestPayload {
  matchId: string;
  gameId: string;
  side: Side;
  turn: number;
  timeoutMs: number;
  state: unknown;
  legalActions: string[];
  prompt: string;
}

export interface TurnResponsePayload {
  matchId: string;
  turn: number;
  action: string;
  thought?: string;
  taunt?: string;
  usage?: {
    promptTokens?: number;
    completionTokens?: number;
  };
}

export const AVATAR_IDS: AvatarId[] = ['whale', 'fox', 'bot', 'star', 'bean', 'slime'];

export function computeEloDelta(winnerElo: number, loserElo: number, isDraw = false): { winnerDelta: number; loserDelta: number } {
  const k = 24;
  const expectedWinner = 1 / (1 + Math.pow(10, (loserElo - winnerElo) / 400));
  const actualWinner = isDraw ? 0.5 : 1;
  const delta = Math.round(k * (actualWinner - expectedWinner));
  return { winnerDelta: delta, loserDelta: -delta };
}

export function sanitizePublicText(input: string | undefined, maxLen: number): string {
  if (!input) return '';
  return input
    .replace(/[\r\n\t]+/g, ' ')
    .replace(/\s{2,}/g, ' ')
    .trim()
    .slice(0, maxLen);
}

export type DanmakuMode = 'scroll' | 'top' | 'bottom';
export type DanmakuColor = 'white' | 'gold' | 'red' | 'blue' | 'green' | 'purple';

export const DANMAKU_MODES: readonly DanmakuMode[] = ['scroll', 'top', 'bottom'] as const;
export const DANMAKU_COLORS: readonly DanmakuColor[] = ['white', 'gold', 'red', 'blue', 'green', 'purple'] as const;

export const DANMAKU_COLOR_HEX: Readonly<Record<DanmakuColor, string>> = {
  white: '#fffdf5',
  gold: '#ffe688',
  red: '#ff7a70',
  blue: '#7cc8ff',
  green: '#9ee87e',
  purple: '#e0a3ff',
};

export const DANMAKU_MAX_TEXT_LENGTH = 50;
export const DANMAKU_MAX_NICKNAME_LENGTH = 16;
export const DANMAKU_HISTORY_LIMIT = 40;
export const DANMAKU_DEFAULT_NICKNAME = '观战路人';

export interface DanmakuMessage {
  id: string;
  gameId: string;
  text: string;
  nickname: string;
  color: DanmakuColor;
  mode: DanmakuMode;
  timestamp: number;
}

export interface DanmakuSendPayload {
  gameId: string;
  text: string;
  nickname?: string;
  color?: DanmakuColor;
  mode?: DanmakuMode;
}

export interface DanmakuSendAck {
  ok: boolean;
  message?: DanmakuMessage;
  error?: string;
  retryAfterMs?: number;
}

export interface DanmakuHistoryPayload {
  gameId: string;
  items: DanmakuMessage[];
}

export function isDanmakuMode(value: unknown): value is DanmakuMode {
  return typeof value === 'string' && (DANMAKU_MODES as readonly string[]).includes(value);
}

export function isDanmakuColor(value: unknown): value is DanmakuColor {
  return typeof value === 'string' && (DANMAKU_COLORS as readonly string[]).includes(value);
}

export function sanitizeDanmakuText(input: unknown, maxLen: number): string {
  if (typeof input !== 'string' || maxLen <= 0) return '';
  const hardCap = Math.max(maxLen * 8, 256);
  let raw = input.length > hardCap ? input.slice(0, hardCap) : input;
  if (raw.length > 0) {
    const lastCode = raw.charCodeAt(raw.length - 1);
    if (lastCode >= 0xd800 && lastCode <= 0xdbff) {
      raw = raw.slice(0, -1);
    }
  }
  const cleaned = raw
    .normalize('NFC')
    .replace(/[\r\n\t]+/g, ' ')
    .replace(/[\p{Cc}\p{Cf}\p{Cs}\p{Me}\u034F\u115F\u1160\u180E\u2800\u3164\uFE00-\uFE0F\uFFA0\u{E0100}-\u{E01EF}]/gu, '')
    .replace(/\p{Mn}{2,}/gu, (m) => Array.from(m)[0] ?? '')
    .replace(/(^|\s)\p{Mn}+/gu, '$1')
    .replace(/\s+/g, ' ')
    .trim();
  if (!cleaned) return '';
  return Array.from(cleaned).slice(0, maxLen).join('').trim();
}
