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
