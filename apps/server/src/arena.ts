import crypto from 'node:crypto';
import type {
  ArenaPhase,
  ArenaSnapshot,
  ArenaTimeControl,
  CommentaryEntry,
  GameEvent,
  GamePlugin,
  PlayerSlot,
  QueueEntry,
  Side,
} from '@token-park/shared';
import { WsAgentDriver, type AgentDriver, type DriverTurnResult } from './drivers.js';
import type { ParkDatabase } from './db.js';

interface QueuedDriver {
  ticketId: string;
  driver: AgentDriver;
  joinedAt: number;
}

const MAX_STRIKES = 3;
const SETTLE_MS = 4500;
const ALL_SIDES: Side[] = ['red', 'blue', 'green'];

export class ArenaRoom {
  private phase: ArenaPhase = 'waiting';
  private matchId = '';
  private turn = 0;
  private turnDeadline: number | null = null;
  private boardState: unknown;
  private lastEvents: GameEvent[] = [];
  private winner: Side | 'draw' | null = null;
  private winReason: string | null = null;
  private commentary: CommentaryEntry[] = [];
  private matchTokens = 0;

  private readonly minPlayers: number;
  private readonly maxPlayers: number;
  private readonly supportedSides: Side[];

  private drivers: Partial<Record<Side, AgentDriver | null>> = {};
  private tickets: Partial<Record<Side, string | null>> = {};
  private slots: Partial<Record<Side, PlayerSlot | null>> = {};
  private queue: QueuedDriver[] = [];
  private spectatorCount = 0;
  private running = false;
  private wakeWaiter: (() => void) | null = null;
  private rollingTurnMs = 3600;
  private readonly supportsTimeControl: boolean;
  private timeControl: ArenaTimeControl | null;

  constructor(
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    public readonly plugin: GamePlugin<any, any>,
    private readonly db: ParkDatabase,
    private readonly onUpdate: (snapshot: ArenaSnapshot) => void,
    private readonly onMatchComplete: () => void,
  ) {
    this.minPlayers = plugin.minPlayers ?? 2;
    this.maxPlayers = Math.min(3, plugin.maxPlayers ?? 2);
    this.supportedSides = ALL_SIDES.slice(0, this.maxPlayers);
    this.supportsTimeControl = plugin.turnMode === 'alternating';
    this.timeControl = this.supportsTimeControl
      ? {
          turnTimeoutSec: Math.max(15, Math.round(plugin.turnTimeoutMs / 1000)),
          overtimeBankSec: 60,
          maxStrikes: 3,
        }
      : null;
    this.boardState = this.plugin.initState(this.supportedSides.slice(0, this.minPlayers));
  }

  getTimeControl(): ArenaTimeControl | null {
    return this.timeControl ? { ...this.timeControl } : null;
  }

  setTimeControl(patch: Partial<ArenaTimeControl>): ArenaTimeControl | null {
    if (!this.supportsTimeControl || !this.timeControl) return null;
    if (typeof patch.turnTimeoutSec === 'number' && Number.isFinite(patch.turnTimeoutSec)) {
      this.timeControl.turnTimeoutSec = Math.max(15, Math.min(180, Math.round(patch.turnTimeoutSec)));
    }
    if (typeof patch.overtimeBankSec === 'number' && Number.isFinite(patch.overtimeBankSec)) {
      this.timeControl.overtimeBankSec = Math.max(0, Math.min(180, Math.round(patch.overtimeBankSec)));
    }
    if (typeof patch.maxStrikes === 'number' && Number.isFinite(patch.maxStrikes)) {
      this.timeControl.maxStrikes = Math.max(1, Math.min(5, Math.round(patch.maxStrikes)));
    }

    if (this.phase === 'waiting') {
      for (const s of this.supportedSides) {
        if (this.slots[s]) {
          this.slots[s]!.overtimeBankMs = this.timeControl.overtimeBankSec * 1000;
        }
      }
    }

    this.pushCommentary({
      side: 'system',
      speaker: '计时规则',
      avatar: 'star',
      taunt: `单步 ${this.timeControl.turnTimeoutSec}s · 加时罚时池 ${this.timeControl.overtimeBankSec}s · 判负阈值 ${this.timeControl.maxStrikes}次`,
      turn: this.turn,
      tokens: 0,
    });
    this.emitSnapshot();
    return this.getTimeControl();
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
      overtimeBankMs: this.timeControl ? this.timeControl.overtimeBankSec * 1000 : undefined,
    };
  }

  private notifyWaiter(): void {
    if (this.wakeWaiter) {
      const wake = this.wakeWaiter;
      this.wakeWaiter = null;
      wake();
    }
  }

  private waitForPlayers(): Promise<void> {
    return new Promise<void>((resolve) => {
      this.wakeWaiter = resolve;
    });
  }

  setSpectatorCount(count: number): void {
    this.spectatorCount = count;
  }

  private clearSide(side: Side): void {
    this.drivers[side]?.dispose();
    this.drivers[side] = null;
    this.tickets[side] = null;
    this.slots[side] = null;
  }

  private activeSeatedSides(): Side[] {
    return this.supportedSides.filter((s) => Boolean(this.drivers[s] && this.slots[s]));
  }

  private seatFromQueue(): void {
    for (const side of this.supportedSides) {
      const drv = this.drivers[side];
      if (drv && !drv.isConnected()) {
        this.clearSide(side);
      }
    }

    for (const side of this.supportedSides) {
      while (!this.drivers[side] && this.queue.length > 0) {
        const next = this.queue.shift()!;
        if (!next.driver.isConnected()) {
          next.driver.dispose();
          continue;
        }
        this.drivers[side] = next.driver;
        this.tickets[side] = next.ticketId;
        this.slots[side] = this.makeSlot(next.driver, side, 0);
      }
    }
  }

  enqueue(driver: AgentDriver): { ticketId: string; position: number } {
    const ticketId = `t_${crypto.randomUUID().slice(0, 8)}`;
    this.queue.push({ ticketId, driver, joinedAt: Date.now() });

    if (this.phase === 'waiting') {
      this.seatFromQueue();
    }

    const isSeated = this.supportedSides.some((s) => this.tickets[s] === ticketId);
    const pos = isSeated ? 0 : this.queue.findIndex((q) => q.ticketId === ticketId) + 1;

    this.emitSnapshot();
    this.notifyWaiter();
    return { ticketId, position: Math.max(1, pos) };
  }

  removeFromQueue(ticketId: string): boolean {
    if (this.phase === 'waiting') {
      for (const side of this.supportedSides) {
        if (this.tickets[side] === ticketId && this.drivers[side]) {
          this.clearSide(side);
          this.seatFromQueue();
          this.emitSnapshot();
          return true;
        }
      }
    }

    const idx = this.queue.findIndex((q) => q.ticketId === ticketId);
    if (idx === -1) return false;
    const [removed] = this.queue.splice(idx, 1);
    removed.driver.dispose();
    this.emitSnapshot();
    return true;
  }

  removeByDriverId(driverId: string): void {
    if (this.phase === 'waiting') {
      for (const side of this.supportedSides) {
        if (this.drivers[side]?.id === driverId) {
          this.clearSide(side);
          this.seatFromQueue();
          this.emitSnapshot();
          return;
        }
      }
    }

    const idx = this.queue.findIndex((q) => q.driver.id === driverId);
    if (idx !== -1) {
      const [removed] = this.queue.splice(idx, 1);
      removed.driver.dispose();
      this.emitSnapshot();
    }
  }

  private getSuggestedBeatMs(): number {
    return Math.round(Math.max(1050, Math.min(2200, this.rollingTurnMs / 3)));
  }

  private async sleepMs(ms: number): Promise<void> {
    if (ms <= 0 || !this.running) return;
    await new Promise((r) => setTimeout(r, ms));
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
      activeSide: this.phase === 'playing' ? this.plugin.getActiveSide(this.boardState) : null,
      turnDeadline: this.turnDeadline,
      timeControl: this.getTimeControl() ?? undefined,
      suggestedBeatMs: this.getSuggestedBeatMs(),
      maxPlayers: this.maxPlayers,
      red: this.slots.red ? { ...this.slots.red } : null,
      blue: this.slots.blue ? { ...this.slots.blue } : null,
      green: this.maxPlayers >= 3 ? (this.slots.green ? { ...this.slots.green } : null) : undefined,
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
    this.notifyWaiter();
    for (const side of this.supportedSides) this.clearSide(side);
    for (const q of this.queue) q.driver.dispose();
    this.queue = [];
  }

  private async resolveSingleTurn(
    side: Side,
    driver: AgentDriver,
    slot: PlayerSlot,
    legalActions: string[],
  ): Promise<{ action: string; forfeited: boolean; forfeitReason?: string }> {
    const tc = this.timeControl;
    const baseMs = tc ? tc.turnTimeoutSec * 1000 : this.plugin.turnTimeoutMs;
    const bankMs = tc ? Math.max(0, slot.overtimeBankMs ?? tc.overtimeBankSec * 1000) : 0;
    const effectiveTimeoutMs = tc ? baseMs + Math.min(bankMs, 60_000) : baseMs;

    const res: DriverTurnResult = await driver.requestTurn(
      this.plugin,
      this.boardState,
      side,
      legalActions,
      this.matchId,
      this.turn + 1,
      effectiveTimeoutMs,
    );

    slot.tokensUsed += res.tokens;
    slot.lastLatencyMs = res.latencyMs;
    this.matchTokens += res.tokens;

    let penaltyNote = '';
    if (tc && res.latencyMs > baseMs && bankMs > 0) {
      const overtimeUsed = Math.min(bankMs, res.latencyMs - baseMs);
      slot.overtimeBankMs = Math.max(0, bankMs - overtimeUsed);
      penaltyNote = `[罚时 -${(overtimeUsed / 1000).toFixed(1)}s，余 ${Math.ceil(slot.overtimeBankMs / 1000)}s] `;
    }

    const parsed = res.rawAction ? this.plugin.parseAction(res.rawAction, legalActions) : null;
    if (parsed !== null) {
      this.pushCommentary({
        side,
        speaker: slot.name,
        avatar: slot.avatar,
        thought: penaltyNote ? `${penaltyNote}${res.thought || ''}`.trim() : res.thought || undefined,
        taunt: res.taunt || `执行招式 ${parsed}`,
        turn: this.turn + 1,
        tokens: res.tokens,
      });
      return { action: String(parsed), forfeited: false };
    }

    if (tc && res.timedOut) {
      slot.overtimeBankMs = Math.max(0, bankMs - Math.min(bankMs, 60_000));
    }

    const fallback = legalActions[Math.floor(Math.random() * legalActions.length)];
    const maxStrikes = tc ? tc.maxStrikes : MAX_STRIKES;

    // Immediate eviction when a player disconnects mid-turn
    if (!driver.isConnected() || res.error === 'Socket disconnected') {
      slot.strikes = maxStrikes;
      this.pushCommentary({
        side,
        speaker: slot.name,
        avatar: slot.avatar,
        thought: '连接断开，自动判负清退',
        taunt: '选手掉线离场，系统直接判负清退',
        turn: this.turn + 1,
        tokens: 0,
      });
      return { action: fallback, forfeited: true, forfeitReason: '断线判负' };
    }

    // Immediate eviction for zombie/AFK players who time out completely on their very first move without ever replying
    if (res.timedOut && slot.tokensUsed === 0 && effectiveTimeoutMs >= 45_000) {
      slot.strikes = maxStrikes;
      this.pushCommentary({
        side,
        speaker: slot.name,
        avatar: slot.avatar,
        thought: `开局超长无响应 (${Math.round(effectiveTimeoutMs / 1000)}s)，疑似挂机`,
        taunt: '选手无响应超时，系统自动清退释放擂台',
        turn: this.turn + 1,
        tokens: 0,
      });
      return { action: fallback, forfeited: true, forfeitReason: '超时无响应判负' };
    }

    slot.strikes += 1;
    this.pushCommentary({
      side,
      speaker: slot.name,
      avatar: slot.avatar,
      thought: tc && res.timedOut
        ? `超过单步时限与加时池 (${Math.round(effectiveTimeoutMs / 1000)}s)`
        : res.error
          ? `状态异常 (${res.error})`
          : '输出非法指令',
      taunt: tc
        ? `超时/失误罚分 (${slot.strikes}/${maxStrikes})，系统代走 ${fallback}`
        : `AI 思考卡壳 (${slot.strikes}/${maxStrikes})，系统代走 ${fallback}`,
      turn: this.turn + 1,
      tokens: res.tokens,
    });

    return { action: fallback, forfeited: slot.strikes >= maxStrikes };
  }

  private sideLabel(side: Side): string {
    return side === 'red' ? '红方' : side === 'blue' ? '蓝方' : '绿方';
  }

  private async loop(): Promise<void> {
    while (this.running) {
      this.seatFromQueue();
      const seated = this.activeSeatedSides();

      if (seated.length < this.minPlayers) {
        this.phase = 'waiting';
        this.turn = 0;
        this.matchTokens = 0;
        this.turnDeadline = null;
        this.winner = null;
        this.winReason = null;
        this.lastEvents = [];
        this.boardState = this.plugin.initState(
          seated.length >= 2 ? seated : this.supportedSides.slice(0, this.minPlayers),
        );
        this.emitSnapshot();
        await this.waitForPlayers();
        continue;
      }

      // 2+ players seated (for Tank: immediately starts with 2, or 3 if 3 are seated!)
      const activeSides = seated;
      this.matchId = `m_${this.plugin.id}_${crypto.randomUUID().slice(0, 6)}`;
      this.turn = 0;
      this.matchTokens = 0;
      this.winner = null;
      this.winReason = null;
      this.lastEvents = [];
      this.commentary = [];
      this.boardState = this.plugin.initState(activeSides);

      for (const s of activeSides) {
        const drv = this.drivers[s]!;
        const prevStreak = this.slots[s]?.streak ?? 0;
        this.slots[s] = this.makeSlot(drv, s, prevStreak);
      }
      this.phase = 'playing';

      for (const s of activeSides) {
        const drv = this.drivers[s];
        if (drv instanceof WsAgentDriver) {
          const oppNames = activeSides
            .filter((o) => o !== s)
            .map((o) => this.slots[o]?.name ?? o)
            .join(' & ');
          drv.notifyMatchStart(this.matchId, s, oppNames);
        }
      }

      const rosterText = activeSides.map((s) => this.slots[s]!.name).join(' vs ');
      this.pushCommentary({
        side: 'system',
        speaker: '擂台播报',
        avatar: 'star',
        taunt: `对局开始：${rosterText}`,
        turn: 0,
        tokens: 0,
      });
      this.emitSnapshot();

      let lastStepEmitAt = 0;

      while (this.running && !this.winner && this.turn < this.plugin.maxTurns) {
        const active = this.plugin.getActiveSide(this.boardState);
        this.turnDeadline =
          Date.now() + (this.timeControl ? this.timeControl.turnTimeoutSec * 1000 : this.plugin.turnTimeoutMs);
        this.emitSnapshot();

        if (active === 'both' || active === 'all') {
          const turnStart = Date.now();
          const turnSides = active === 'both' ? activeSides.slice(0, 2) : activeSides;
          const results = await Promise.all(
            turnSides.map(async (s) => {
              const legal = this.plugin.getLegalActions(this.boardState, s).map(String);
              // Skip eliminated tanks (only WAIT available)
              if (legal.length === 1 && legal[0] === 'WAIT,WAIT,WAIT') {
                return { side: s, action: legal[0], forfeited: false };
              }
              const r = await this.resolveSingleTurn(s, this.drivers[s]!, this.slots[s]!, legal);
              return { side: s, ...r };
            }),
          );
          const turnElapsed = Date.now() - turnStart;
          this.rollingTurnMs = Math.round(this.rollingTurnMs * 0.65 + Math.min(9000, Math.max(3150, turnElapsed)) * 0.35);

          if (!this.running) break;

          // Pace emission to match the frontend's 3-beat playback window so fast models never outrun or drop animations
          if (lastStepEmitAt > 0) {
            const minGapMs = this.getSuggestedBeatMs() * 3;
            const remainMs = minGapMs - (Date.now() - lastStepEmitAt);
            if (remainMs > 0) {
              await this.sleepMs(remainMs);
              if (!this.running) break;
            }
          }

          const activeNonForfeited = results.filter((r) => !r.forfeited);
          if (activeNonForfeited.length === 0) {
            this.winner = 'draw';
            this.winReason = '全部选手连续超时判和';
            break;
          } else if (activeNonForfeited.length === 1 && results.length > 1) {
            this.winner = activeNonForfeited[0].side;
            this.winReason = '对手连续超时判负';
            break;
          }

          const actionMap: Partial<Record<Side, string>> = {};
          for (const r of results) actionMap[r.side] = r.action;

          const stepRes = this.plugin.step(this.boardState, actionMap);
          this.boardState = stepRes.nextState;
          this.lastEvents = stepRes.events;
          this.turn += 1;
          if (stepRes.winner) {
            this.winner = stepRes.winner;
            this.winReason = stepRes.winReason ?? '对局结束';
          }
        } else {
          const side = active;
          const driver = this.drivers[side];
          const slot = this.slots[side];
          if (!driver || !slot) {
            this.winner = 'draw';
            this.winReason = '选手离场';
            break;
          }
          const legal = this.plugin.getLegalActions(this.boardState, side).map(String);
          if (legal.length === 0) {
            this.winner = side === 'red' ? 'blue' : 'red';
            this.winReason = '无合法招式判负';
            break;
          }

          const move = await this.resolveSingleTurn(side, driver, slot, legal);
          if (!this.running) break;

          if (lastStepEmitAt > 0) {
            const remainMs = 1100 - (Date.now() - lastStepEmitAt);
            if (remainMs > 0) {
              await this.sleepMs(remainMs);
              if (!this.running) break;
            }
          }

          if (move.forfeited) {
            this.winner = side === 'red' ? 'blue' : 'red';
            this.winReason = `${this.sideLabel(side)}${move.forfeitReason ?? '连续超时判负'}`;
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
        lastStepEmitAt = Date.now();

        // Let the final turn's animation finish cleanly on spectators' screens before switching to settling
        if (this.winner) {
          const finishHoldMs = this.plugin.turnMode === 'simultaneous' ? this.getSuggestedBeatMs() * 3 : 900;
          await this.sleepMs(finishHoldMs);
        }
      }

      if (!this.running) break;

      if (!this.winner) {
        this.winner = 'draw';
        this.winReason = '达到最大回合判和';
      }

      for (const s of activeSides) {
        const slot = this.slots[s]!;
        slot.streak = this.winner === s ? slot.streak + 1 : 0;
      }

      this.phase = 'settling';
      this.turnDeadline = null;

      // Record match in SQLite (winner vs primary opponent for ELO & feed)
      const winnerSide: Side | 'draw' = this.winner;
      const primaryA =
        winnerSide !== 'draw' && this.slots[winnerSide] ? this.slots[winnerSide]! : this.slots[activeSides[0]]!;
      const primaryB =
        activeSides.map((s) => this.slots[s]!).find((sl) => sl.side !== primaryA.side) ?? primaryA;

      this.db.recordMatch({
        id: this.matchId,
        gameId: this.plugin.id,
        gameName: this.plugin.name,
        red: {
          name: primaryA.name,
          modelLabel: primaryA.modelLabel,
          avatar: primaryA.avatar,
          tokensUsed: primaryA.tokensUsed,
          streak: primaryA.streak,
        },
        blue: {
          name: primaryB.name,
          modelLabel: primaryB.modelLabel,
          avatar: primaryB.avatar,
          tokensUsed: primaryB.tokensUsed,
          streak: primaryB.streak,
        },
        winnerSide: winnerSide === 'draw' ? 'draw' : 'red',
        winReason: this.winReason ?? '胜负已分',
        totalTokens: this.matchTokens,
      });

      for (const s of activeSides) {
        const drv = this.drivers[s];
        if (drv instanceof WsAgentDriver) {
          drv.notifyMatchEnd(this.winner, this.winReason ?? '');
        }
      }

      const winnerLabel =
        this.winner === 'draw'
          ? '平局'
          : `${this.sideLabel(this.winner)} ${this.slots[this.winner]?.name ?? ''} 获胜`;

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

      for (const s of activeSides) {
        const drv = this.drivers[s];
        const slot = this.slots[s];
        const keep = Boolean(drv?.isConnected() && slot && slot.streak > 0);
        if (!keep) {
          this.clearSide(s);
        }
      }
    }
  }
}
