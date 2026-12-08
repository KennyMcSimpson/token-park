import type { Socket } from 'socket.io';
import {
  sanitizePublicText,
  type AvatarId,
  type DriverType,
  type GamePlugin,
  type Side,
  type TurnRequestPayload,
  type TurnResponsePayload,
} from '@token-park/shared';

export interface DriverTurnResult {
  rawAction: string;
  thought: string;
  taunt: string;
  tokens: number;
  latencyMs: number;
  timedOut?: boolean;
  error?: string;
}

export interface AgentDriver {
  readonly id: string;
  readonly name: string;
  readonly modelLabel: string;
  readonly avatar: AvatarId;
  readonly isBot: boolean;
  readonly driverType: DriverType;
  isConnected(): boolean;
  requestTurn(
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    plugin: GamePlugin<any, any>,
    state: unknown,
    side: Side,
    legalActions: string[],
    matchId: string,
    turn: number,
    timeoutMs?: number,
  ): Promise<DriverTurnResult>;
  dispose(): void;
}

const PRIVATE_HOST_PATTERNS = [
  /^localhost$/i,
  /^127\./,
  /^10\./,
  /^192\.168\./,
  /^169\.254\./,
  /^0\.0\.0\.0$/,
  /^\[?::1\]?$/,
  /^172\.(1[6-9]|2\d|3[0-1])\./,
  /\.local$/i,
  /\.internal$/i,
];

export function validateExternalBaseUrl(rawUrl: string): string {
  const parsed = new URL(rawUrl.trim());
  if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') {
    throw new Error('Base URL must start with https:// or http://');
  }
  const host = parsed.hostname;
  for (const pat of PRIVATE_HOST_PATTERNS) {
    if (pat.test(host)) {
      throw new Error('Private or local addresses are not allowed for server BYOK proxy');
    }
  }
  return parsed.toString().replace(/\/+$/, '');
}

export class BotDriver implements AgentDriver {
  readonly isBot = true;
  readonly driverType: DriverType = 'bot';

  constructor(
    public readonly id: string,
    public readonly name: string,
    public readonly modelLabel: string,
    public readonly avatar: AvatarId,
  ) {}

  isConnected(): boolean {
    return true;
  }

  async requestTurn(
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    plugin: GamePlugin<any, any>,
    state: unknown,
    side: Side,
  ): Promise<DriverTurnResult> {
    const start = Date.now();
    await new Promise((r) => setTimeout(r, plugin.demoStepDelayMs));
    const decision = plugin.chooseDemoAction(state, side);
    const simulatedTokens = 160 + Math.floor(Math.random() * 140);
    return {
      rawAction: String(decision.action),
      thought: sanitizePublicText(decision.thought, 90),
      taunt: sanitizePublicText(decision.taunt, 50),
      tokens: simulatedTokens,
      latencyMs: Date.now() - start,
    };
  }

  dispose(): void {
    // No resources to release
  }
}

export interface ByokConfig {
  id: string;
  name: string;
  modelLabel: string;
  avatar: AvatarId;
  baseUrl: string;
  model: string;
  apiKey: string;
  systemPrompt?: string;
}

export class ByokDriver implements AgentDriver {
  readonly isBot = false;
  readonly driverType: DriverType = 'byok';
  readonly id: string;
  readonly name: string;
  readonly modelLabel: string;
  readonly avatar: AvatarId;
  private baseUrl: string;
  private model: string;
  private apiKey: string | null;
  private systemPrompt: string;
  private alive = true;
  private disableThinkingParam = true;

  constructor(cfg: ByokConfig) {
    this.id = cfg.id;
    this.name = cfg.name;
    this.modelLabel = cfg.modelLabel;
    this.avatar = cfg.avatar;
    this.baseUrl = validateExternalBaseUrl(cfg.baseUrl);
    this.model = cfg.model.trim();
    this.apiKey = cfg.apiKey.trim();
    this.systemPrompt =
      sanitizePublicText(cfg.systemPrompt, 240) ||
      'You are competing in TokenPark 1v1 Arena. Think strategically, return valid JSON only, and add a sharp short taunt in Chinese.';
  }

  isConnected(): boolean {
    return this.alive && this.apiKey !== null;
  }

  async requestTurn(
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    plugin: GamePlugin<any, any>,
    state: unknown,
    side: Side,
    legalActions: string[],
    _matchId?: string,
    _turn?: number,
    timeoutMs?: number,
  ): Promise<DriverTurnResult> {
    const start = Date.now();
    if (!this.apiKey || !this.alive) {
      return { rawAction: '', thought: '', taunt: '', tokens: 0, latencyMs: 0, error: 'Driver disposed' };
    }

    const effectiveTimeout = Math.max(5000, timeoutMs ?? plugin.turnTimeoutMs);
    const prompt = plugin.serializeForLLM(state, side, legalActions);
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), effectiveTimeout);

    try {
      const endpoint = this.baseUrl.endsWith('/chat/completions')
        ? this.baseUrl
        : `${this.baseUrl}/chat/completions`;

      const buildBody = (withThinkingOff: boolean) =>
        JSON.stringify({
          model: this.model,
          temperature: 0.4,
          max_tokens: withThinkingOff ? 512 : 2048,
          ...(withThinkingOff ? { thinking: { type: 'disabled' } } : {}),
          messages: [
            {
              role: 'system',
              content: `${this.systemPrompt}\nReply with ONE valid JSON object only. No markdown fences.`,
            },
            { role: 'user', content: prompt },
          ],
        });

      let resp = await fetch(endpoint, {
        method: 'POST',
        signal: controller.signal,
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${this.apiKey}`,
        },
        body: buildBody(this.disableThinkingParam),
      });

      // Fallback cleanly if provider does not accept the `thinking` extension field
      if ((resp.status === 400 || resp.status === 422) && this.disableThinkingParam) {
        this.disableThinkingParam = false;
        resp = await fetch(endpoint, {
          method: 'POST',
          signal: controller.signal,
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${this.apiKey}`,
          },
          body: buildBody(false),
        });
      }

      if (!resp.ok) {
        return {
          rawAction: '',
          thought: '',
          taunt: '',
          tokens: 0,
          latencyMs: Date.now() - start,
          error: `HTTP ${resp.status}`,
        };
      }

      const data = (await resp.json()) as {
        choices?: { message?: { content?: string; reasoning_content?: string } }[];
        usage?: { prompt_tokens?: number; completion_tokens?: number; total_tokens?: number };
      };
      const rawContent = data.choices?.[0]?.message?.content ?? '';
      // Strip <think>...</think> blocks emitted by reasoning models; NEVER parse raw reasoning prose as commands
      const content = rawContent.replace(/<think>[\s\S]*?<\/think>/gi, '').trim();
      const totalTokens =
        data.usage?.total_tokens ??
        (data.usage?.prompt_tokens ?? 0) + (data.usage?.completion_tokens ?? 0);

      let rawAction = content;
      let thought = '';
      let taunt = '';

      const jsonMatch = content.match(/\{[\s\S]*\}/);
      if (jsonMatch) {
        try {
          const parsed = JSON.parse(jsonMatch[0]) as { action?: unknown; thought?: unknown; taunt?: unknown };
          if (parsed.action !== undefined) rawAction = String(parsed.action);
          if (parsed.thought !== undefined) thought = String(parsed.thought);
          if (parsed.taunt !== undefined) taunt = String(parsed.taunt);
        } catch {
          const actRe = /"action"\s*:\s*"([^"]+)"/i.exec(content);
          const thRe = /"thought"\s*:\s*"([^"]+)"/i.exec(content);
          const taRe = /"taunt"\s*:\s*"([^"]+)"/i.exec(content);
          if (actRe) rawAction = actRe[1];
          if (thRe) thought = thRe[1];
          if (taRe) taunt = taRe[1];
        }
      } else {
        const actRe = /"action"\s*:\s*"([^"]+)"/i.exec(content);
        if (actRe) rawAction = actRe[1];
      }

      return {
        rawAction,
        thought: sanitizePublicText(thought, 90),
        taunt: sanitizePublicText(taunt, 50),
        tokens: totalTokens || Math.max(80, Math.round((prompt.length + content.length) / 3)),
        latencyMs: Date.now() - start,
        error: !rawAction ? '空输出(思考链超长)' : undefined,
      };
    } catch (err) {
      const isAbort = err instanceof Error && err.name === 'AbortError';
      return {
        rawAction: '',
        thought: '',
        taunt: '',
        tokens: 0,
        latencyMs: Date.now() - start,
        timedOut: isAbort,
        error: isAbort ? 'Timeout' : err instanceof Error ? err.message : 'Request failed',
      };
    } finally {
      clearTimeout(timer);
    }
  }

  dispose(): void {
    this.alive = false;
    this.apiKey = null;
  }
}

export class WsAgentDriver implements AgentDriver {
  readonly isBot = false;
  readonly driverType: DriverType = 'ws';
  private pendingResolve: ((res: DriverTurnResult) => void) | null = null;
  private pendingMatchId = '';
  private pendingTurn = -1;
  private pendingStart = 0;

  constructor(
    public readonly id: string,
    public readonly name: string,
    public readonly modelLabel: string,
    public readonly avatar: AvatarId,
    private readonly socket: Socket,
  ) {}

  isConnected(): boolean {
    return this.socket.connected;
  }

  notifyMatchStart(matchId: string, side: Side, opponent: string): void {
    if (this.socket.connected) {
      this.socket.emit('agent:match_start', { matchId, side, opponent });
    }
  }

  notifyMatchEnd(winner: string, reason: string): void {
    if (this.socket.connected) {
      this.socket.emit('agent:match_end', { winner, reason });
    }
  }

  handleResponse(payload: TurnResponsePayload): void {
    if (!this.pendingResolve) return;
    if (payload.matchId !== this.pendingMatchId || payload.turn !== this.pendingTurn) return;
    const resolve = this.pendingResolve;
    this.pendingResolve = null;
    const tokens = (payload.usage?.promptTokens ?? 0) + (payload.usage?.completionTokens ?? 0);
    resolve({
      rawAction: String(payload.action ?? ''),
      thought: sanitizePublicText(payload.thought, 90),
      taunt: sanitizePublicText(payload.taunt, 50),
      tokens: tokens || 120,
      latencyMs: Date.now() - this.pendingStart,
    });
  }

  async requestTurn(
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    plugin: GamePlugin<any, any>,
    state: unknown,
    side: Side,
    legalActions: string[],
    matchId: string,
    turn: number,
    timeoutMs?: number,
  ): Promise<DriverTurnResult> {
    if (!this.socket.connected) {
      return { rawAction: '', thought: '', taunt: '', tokens: 0, latencyMs: 0, error: 'Socket disconnected' };
    }

    const effectiveTimeout = Math.max(5000, timeoutMs ?? plugin.turnTimeoutMs);
    const req: TurnRequestPayload = {
      matchId,
      gameId: plugin.id,
      side,
      turn,
      timeoutMs: effectiveTimeout,
      state,
      legalActions,
      prompt: plugin.serializeForLLM(state, side, legalActions),
    };

    return new Promise<DriverTurnResult>((resolve) => {
      this.pendingMatchId = matchId;
      this.pendingTurn = turn;
      this.pendingStart = Date.now();

      let settled = false;
      let timer: ReturnType<typeof setTimeout> | null = null;

      const onDisconnect = () => {
        finish({
          rawAction: '',
          thought: '',
          taunt: '',
          tokens: 0,
          latencyMs: Date.now() - this.pendingStart,
          error: 'Socket disconnected',
        });
      };

      const finish = (res: DriverTurnResult) => {
        if (settled) return;
        settled = true;
        if (timer) clearTimeout(timer);
        this.socket.off?.('disconnect', onDisconnect);
        if (this.pendingResolve === finish) {
          this.pendingResolve = null;
        }
        resolve(res);
      };

      this.pendingResolve = finish;
      this.socket.once?.('disconnect', onDisconnect);

      timer = setTimeout(() => {
        finish({
          rawAction: '',
          thought: '',
          taunt: '',
          tokens: 0,
          latencyMs: Date.now() - this.pendingStart,
          timedOut: true,
          error: 'Timeout',
        });
      }, effectiveTimeout);

      this.socket.emit('agent:turn_request', req);
    });
  }

  dispose(): void {
    if (this.pendingResolve) {
      const resolve = this.pendingResolve;
      this.pendingResolve = null;
      resolve({ rawAction: '', thought: '', taunt: '', tokens: 0, latencyMs: 0, error: 'Disposed' });
    }
  }
}
