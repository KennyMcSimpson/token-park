import crypto from 'node:crypto';
import type {
  ArenaPhase,
  ArenaSnapshot,
  AvatarId,
  CommentaryEntry,
  GameEvent,
  GamePlugin,
  PlayerSlot,
  QueueEntry,
  Side,
} from '@token-park/shared';
import { BotDriver, WsAgentDriver, type AgentDriver, type DriverTurnResult } from './drivers.js';
import type { ParkDatabase } from './db.js';

interface QueuedDriver {
  ticketId: string;
  driver: AgentDriver;
  joinedAt: number;
}

const DEMO_PERSONAS: { name: string; modelLabel: string; avatar: AvatarId }[] = [
  { name: 'DeepSeek-V3', modelLabel: 'deepseek-chat', avatar: 'whale' },
  { name: 'Claude-Sonnet', modelLabel: 'claude-sonnet', avatar: 'fox' },
  { name: 'GPT-5', modelLabel: 'gpt-5', avatar: 'bot' },
  { name: 'Gemini-Pro', modelLabel: 'gemini-pro', avatar: 'star' },
  { name: 'Doubao-Pro', modelLabel: 'doubao-pro', avatar: 'bean' },
  { name: 'Kimi-K2', modelLabel: 'kimi-k2', avatar: 'slime' },
];

const MAX_STREAK = 3;
const MAX_STRIKES = 3;
const SETTLE_MS = 4200;

export class ArenaRoom {
  private phase: ArenaPhase = 'idle_demo';
  private matchId = '';
  private turn = 0;
  private turnDeadline: number | null = null;
  private boardState: unknown;
  private lastEvents: GameEvent[] = [];
  private winner: Side | 'draw' | null = null;
  private winReason: string | null = null;
  private commentary: CommentaryEntry[] = [];
  private matchTokens = 0;

  private redDriver: AgentDriver;
  private blueDriver: AgentDriver;
  private redSlot: PlayerSlot;
  private blueSlot: PlayerSlot;
  private queue: QueuedDriver[] = [];
  private spectatorCount = 0;
  private running = false;
  private abortDemoMatch = false;
  private demoCursor = 0;

  constructor(
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    public readonly plugin: GamePlugin<any, any>,
    private readonly db: ParkDatabase,
    private readonly onUpdate: (snapshot: ArenaSnapshot) => void,
    private readonly onMatchComplete: () => void,
  ) {
    this.demoCursor = Math.floor(Math.random() * DEMO_PERSONAS.length);
    this.redDriver = this.spawnDemoBot();
    this.blueDriver = this.spawnDemoBot(this.redDriver.name);
    this.redSlot = this.makeSlot(this.redDriver, 'red', 0);
    this.blueSlot = this.makeSlot(this.blueDriver, 'blue', 0);
    this.boardState = this.plugin.initState();
  }

  private spawnDemoBot(excludeName?: string): BotDriver {
    for (let i = 0; i < DEMO_PERSONAS.length; i++) {
      const p = DEMO_PERSONAS[(this.demoCursor + i) % DEMO_PERSONAS.length];
      if (p.name !== excludeName) {
        this.demoCursor = (this.demoCursor + i + 1) % DEMO_PERSONAS.length;
        return new BotDriver(`bot_${crypto.randomUUID().slice(0, 6)}`, p.name, p.modelLabel, p.avatar);
      }
    }
    const p = DEMO_PERSONAS[0];
    return new BotDriver(`bot_${crypto.randomUUID().slice(0, 6)}`, p.name, p.modelLabel, p.avatar);
  }

  private makeSlot(driver: AgentDriver, side: Side, streak: number): PlayerSlot {
    return {
      id: driver.id,
      name: driver.name,
      modelLabel: driver.modelLabel,
      avatar: driver.avatar,
      side,
      isBot: driver.isBot,
      driverType: driver.driverType,
      streak,
      tokensUsed: 0,
      lastLatencyMs: 0,
      strikes: 0,
    };
  }

  setSpectatorCount(count: number): void {
    this.spectatorCount = count;
  }

  enqueue(driver: AgentDriver): { ticketId: string; position: number } {
    const ticketId = `t_${crypto.randomUUID().slice(0, 8)}`;
    this.queue.push({ ticketId, driver, joinedAt: Date.now() });

    // If currently in an NPC-only exhibition match, interrupt it so real challengers play immediately
    if (this.phase === 'idle_demo' && this.redDriver.isBot && this.blueDriver.isBot) {
      this.abortDemoMatch = true;
    }

    this.emitSnapshot();
    return { ticketId, position: this.queue.length };
  }

  removeFromQueue(ticketId: string): boolean {
    const idx = this.queue.findIndex((q) => q.ticketId === ticketId);
    if (idx === -1) return false;
    const [removed] = this.queue.splice(idx, 1);
    removed.driver.dispose();
    this.emitSnapshot();
    return true;
  }

  removeByDriverId(driverId: string): void {
    const idx = this.queue.findIndex((q) => q.driver.id === driverId);
    if (idx !== -1) {
      const [removed] = this.queue.splice(idx, 1);
      removed.driver.dispose();
      this.emitSnapshot();
    }
  }

  getSnapshot(): ArenaSnapshot {
    const queueView: QueueEntry[] = this.queue.map((q) => ({
      ticketId: q.ticketId,
      name: q.driver.name,
      modelLabel: q.driver.modelLabel,
      avatar: q.driver.avatar,
      driverType: q.driver.driverType,
      joinedAt: q.joinedAt,
    }));

    return {
      gameId: this.plugin.id,
      name: this.plugin.name,
      shortName: this.plugin.shortName,
      turnMode: this.plugin.turnMode,
      phase: this.phase,
      matchId: this.matchId,
      turn: this.turn,
      maxTurns: this.plugin.maxTurns,
      activeSide:
        this.phase === 'playing' || this.phase === 'idle_demo'
          ? this.plugin.getActiveSide(this.boardState)
          : null,
      turnDeadline: this.turnDeadline,
      red: { ...this.redSlot },
      blue: { ...this.blueSlot },
      queue: queueView,
      spectatorCount: this.spectatorCount,
      matchTokens: this.matchTokens,
      boardState: this.boardState,
      lastEvents: this.lastEvents,
      winner: this.winner,
      winReason: this.winReason,
      commentary: this.commentary.slice(-10),
    };
  }

  private emitSnapshot(): void {
    this.onUpdate(this.getSnapshot());
  }

  private pushCommentary(entry: Omit<CommentaryEntry, 'id' | 'timestamp' | 'gameId'>): void {
    this.commentary.push({
      ...entry,
      id: `c_${crypto.randomUUID().slice(0, 8)}`,
      gameId: this.plugin.id,
      timestamp: Date.now(),
    });
    if (this.commentary.length > 24) {
      this.commentary = this.commentary.slice(-24);
    }
  }

  start(): void {
    if (this.running) return;
    this.running = true;
    void this.loop();
  }

  stop(): void {
    this.running = false;
    this.abortDemoMatch = true;
    this.redDriver.dispose();
    this.blueDriver.dispose();
    for (const q of this.queue) q.driver.dispose();
    this.queue = [];
  }

  private dequeueNext(): AgentDriver | null {
    while (this.queue.length > 0) {
      const next = this.queue.shift()!;
      if (next.driver.isConnected()) return next.driver;
      next.driver.dispose();
    }
    return null;
  }

  private prepareMatch(): void {
    this.abortDemoMatch = false;
    this.matchId = `m_${this.plugin.id}_${crypto.randomUUID().slice(0, 6)}`;
    this.turn = 0;
    this.matchTokens = 0;
    this.winner = null;
    this.winReason = null;
    this.lastEvents = [];
    this.commentary = [];
    this.boardState = this.plugin.initState();

    // Determine who stays (King of the Hill, max 3 consecutive wins)
    const keepRed =
      this.redDriver &&
      !this.redDriver.isBot &&
      this.redDriver.isConnected() &&
      this.redSlot.streak > 0 &&
      this.redSlot.streak < MAX_STREAK;
    const keepBlue =
      this.blueDriver &&
      !this.blueDriver.isBot &&
      this.blueDriver.isConnected() &&
      this.blueSlot.streak > 0 &&
      this.blueSlot.streak < MAX_STREAK;

    if (!keepRed) {
      this.redDriver?.dispose();
      const next = this.dequeueNext();
      this.redDriver = next ?? this.spawnDemoBot(keepBlue ? this.blueDriver.name : undefined);
      this.redSlot = this.makeSlot(this.redDriver, 'red', 0);
    } else {
      this.redSlot = this.makeSlot(this.redDriver, 'red', this.redSlot.streak);
    }

    if (!keepBlue) {
      this.blueDriver?.dispose();
      const next = this.dequeueNext();
      this.blueDriver = next ?? this.spawnDemoBot(this.redDriver.name);
      this.blueSlot = this.makeSlot(this.blueDriver, 'blue', 0);
    } else {
      this.blueSlot = this.makeSlot(this.blueDriver, 'blue', this.blueSlot.streak);
    }

    const isExhibition = this.redDriver.isBot && this.blueDriver.isBot;
    this.phase = isExhibition ? 'idle_demo' : 'playing';

    if (this.redDriver instanceof WsAgentDriver) {
      this.redDriver.notifyMatchStart(this.matchId, 'red', this.blueDriver.name);
    }
    if (this.blueDriver instanceof WsAgentDriver) {
      this.blueDriver.notifyMatchStart(this.matchId, 'blue', this.redDriver.name);
    }

    this.pushCommentary({
      side: 'system',
      speaker: '擂台播报',
      avatar: 'star',
      taunt: isExhibition
        ? `表演赛开打：${this.redSlot.name} 对阵 ${this.blueSlot.name}`
        : `正赛登台：${this.redSlot.name} vs ${this.blueSlot.name}`,
      turn: 0,
      tokens: 0,
    });
    this.emitSnapshot();
  }

  private async resolveSingleTurn(
    side: Side,
    driver: AgentDriver,
    slot: PlayerSlot,
    legalActions: string[],
  ): Promise<{ action: string; forfeited: boolean }> {
    const res: DriverTurnResult = await driver.requestTurn(
      this.plugin,
      this.boardState,
      side,
      legalActions,
      this.matchId,
      this.turn + 1,
    );

    slot.tokensUsed += res.tokens;
    slot.lastLatencyMs = res.latencyMs;
    this.matchTokens += res.tokens;

    const parsed = res.rawAction ? this.plugin.parseAction(res.rawAction, legalActions) : null;
    if (parsed !== null) {
      this.pushCommentary({
        side,
        speaker: slot.name,
        avatar: slot.avatar,
        thought: res.thought || undefined,
        taunt: res.taunt || `执行招式 ${parsed}`,
        turn: this.turn + 1,
        tokens: res.tokens,
      });
      return { action: String(parsed), forfeited: false };
    }

    // Invalid or timed out -> strike & fallback random legal move
    slot.strikes += 1;
    const fallback = legalActions[Math.floor(Math.random() * legalActions.length)];
    this.pushCommentary({
      side,
      speaker: slot.name,
      avatar: slot.avatar,
      thought: res.error ? `状态异常 (${res.error})` : '输出非法指令',
      taunt: `AI 思考卡壳 (${slot.strikes}/${MAX_STRIKES})，系统代走 ${fallback}`,
      turn: this.turn + 1,
      tokens: res.tokens,
    });

    return { action: fallback, forfeited: slot.strikes >= MAX_STRIKES };
  }

  private async loop(): Promise<void> {
    while (this.running) {
      this.prepareMatch();

      while (this.running && !this.winner && !this.abortDemoMatch && this.turn < this.plugin.maxTurns) {
        const active = this.plugin.getActiveSide(this.boardState);
        this.turnDeadline = Date.now() + this.plugin.turnTimeoutMs;
        this.emitSnapshot();

        if (active === 'both') {
          const redLegal = this.plugin.getLegalActions(this.boardState, 'red').map(String);
          const blueLegal = this.plugin.getLegalActions(this.boardState, 'blue').map(String);
          const [redMove, blueMove] = await Promise.all([
            this.resolveSingleTurn('red', this.redDriver, this.redSlot, redLegal),
            this.resolveSingleTurn('blue', this.blueDriver, this.blueSlot, blueLegal),
          ]);

          if (this.abortDemoMatch || !this.running) break;

          if (redMove.forfeited && blueMove.forfeited) {
            this.winner = 'draw';
            this.winReason = '双方连续超时判和';
            break;
          } else if (redMove.forfeited) {
            this.winner = 'blue';
            this.winReason = '红方连续超时判负';
            break;
          } else if (blueMove.forfeited) {
            this.winner = 'red';
            this.winReason = '蓝方连续超时判负';
            break;
          }

          const stepRes = this.plugin.step(this.boardState, {
            red: redMove.action,
            blue: blueMove.action,
          });
          this.boardState = stepRes.nextState;
          this.lastEvents = stepRes.events;
          this.turn += 1;
          if (stepRes.winner) {
            this.winner = stepRes.winner;
            this.winReason = stepRes.winReason ?? '对局结束';
          }
        } else {
          const side = active;
          const driver = side === 'red' ? this.redDriver : this.blueDriver;
          const slot = side === 'red' ? this.redSlot : this.blueSlot;
          const legal = this.plugin.getLegalActions(this.boardState, side).map(String);

          if (legal.length === 0) {
            this.winner = side === 'red' ? 'blue' : 'red';
            this.winReason = '无合法招式判负';
            break;
          }

          const move = await this.resolveSingleTurn(side, driver, slot, legal);
          if (this.abortDemoMatch || !this.running) break;

          if (move.forfeited) {
            this.winner = side === 'red' ? 'blue' : 'red';
            this.winReason = `${side === 'red' ? '红方' : '蓝方'}连续超时判负`;
            break;
          }

          const stepRes = this.plugin.step(this.boardState, { [side]: move.action });
          this.boardState = stepRes.nextState;
          this.lastEvents = stepRes.events;
          this.turn += 1;
          if (stepRes.winner) {
            this.winner = stepRes.winner;
            this.winReason = stepRes.winReason ?? '对局结束';
          }
        }

        this.emitSnapshot();
      }

      if (!this.running) break;

      if (this.abortDemoMatch) {
        // Real challenger interrupted demo; start real match immediately
        this.redSlot.streak = 0;
        this.blueSlot.streak = 0;
        continue;
      }

      if (!this.winner) {
        this.winner = 'draw';
        this.winReason = '达到最大回合判和';
      }

      // Update streaks & settle
      if (this.winner === 'red') {
        this.redSlot.streak += 1;
        this.blueSlot.streak = 0;
      } else if (this.winner === 'blue') {
        this.blueSlot.streak += 1;
        this.redSlot.streak = 0;
      } else {
        this.redSlot.streak = 0;
        this.blueSlot.streak = 0;
      }

      this.phase = 'settling';
      this.turnDeadline = null;

      this.db.recordMatch({
        id: this.matchId,
        gameId: this.plugin.id,
        gameName: this.plugin.name,
        red: {
          name: this.redSlot.name,
          modelLabel: this.redSlot.modelLabel,
          avatar: this.redSlot.avatar,
          tokensUsed: this.redSlot.tokensUsed,
          streak: this.redSlot.streak,
        },
        blue: {
          name: this.blueSlot.name,
          modelLabel: this.blueSlot.modelLabel,
          avatar: this.blueSlot.avatar,
          tokensUsed: this.blueSlot.tokensUsed,
          streak: this.blueSlot.streak,
        },
        winnerSide: this.winner,
        winReason: this.winReason ?? '胜负已分',
        totalTokens: this.matchTokens,
      });

      if (this.redDriver instanceof WsAgentDriver) {
        this.redDriver.notifyMatchEnd(this.winner, this.winReason ?? '');
      }
      if (this.blueDriver instanceof WsAgentDriver) {
        this.blueDriver.notifyMatchEnd(this.winner, this.winReason ?? '');
      }

      const winnerLabel =
        this.winner === 'draw'
          ? '平局'
          : this.winner === 'red'
            ? `红方 ${this.redSlot.name} 获胜`
            : `蓝方 ${this.blueSlot.name} 获胜`;

      this.pushCommentary({
        side: 'system',
        speaker: '擂台结算',
        avatar: 'star',
        taunt: `${winnerLabel}（${this.winReason}），共消耗 ${this.matchTokens} Tokens`,
        turn: this.turn,
        tokens: 0,
      });

      this.emitSnapshot();
      this.onMatchComplete();

      await new Promise((r) => setTimeout(r, SETTLE_MS));
    }
  }
}
