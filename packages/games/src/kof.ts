import type { BotDecision, GamePlugin, Side, StepResult } from '@token-park/shared';

export type KofAction = 'ADVANCE' | 'RETREAT' | 'JAB' | 'HEAVY' | 'GUARD' | 'FIREBALL' | 'SUPER';

export const KOF_ALL_ACTIONS: KofAction[] = [
  'ADVANCE',
  'RETREAT',
  'JAB',
  'HEAVY',
  'GUARD',
  'FIREBALL',
  'SUPER',
];

export const KOF_ACTION_CN: Record<KofAction, string> = {
  ADVANCE: '前冲逼近',
  RETREAT: '后撤闪避',
  JAB: '疾风轻拳',
  HEAVY: '裂地重踢',
  GUARD: '铁壁防反',
  FIREBALL: '像素波动拳',
  SUPER: '终极超必杀',
};

export interface FighterState {
  pos: number; // 0..8
  hp: number; // 0..100
  rage: number; // 0..3
  lastAction: KofAction | null;
  lastDamageTaken: number;
  combo: number;
}

export interface KofRoundSummary {
  turn: number;
  redAction: KofAction;
  blueAction: KofAction;
  redDmgDealt: number;
  blueDmgDealt: number;
  headline: string;
}

export interface KofState {
  stageWidth: number;
  turn: number;
  red: FighterState;
  blue: FighterState;
  lastSummary: KofRoundSummary | null;
}

function clamp(val: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, val));
}

function legalKofActions(fighter: FighterState): KofAction[] {
  return fighter.rage >= 2
    ? KOF_ALL_ACTIONS
    : KOF_ALL_ACTIONS.filter((a) => a !== 'SUPER');
}

export const kofPlugin: GamePlugin<KofState, KofAction> = {
  id: 'kof',
  name: '像素简化拳皇',
  shortName: '简化拳皇',
  turnMode: 'simultaneous',
  maxTurns: 30,
  turnTimeoutMs: 15000,
  demoStepDelayMs: 1800,

  initState(): KofState {
    return {
      stageWidth: 9,
      turn: 0,
      red: { pos: 2, hp: 100, rage: 0, lastAction: null, lastDamageTaken: 0, combo: 0 },
      blue: { pos: 6, hp: 100, rage: 0, lastAction: null, lastDamageTaken: 0, combo: 0 },
      lastSummary: null,
    };
  },

  getActiveSide(): 'both' {
    return 'both';
  },

  getLegalActions(state: KofState, side: Side): KofAction[] {
    return legalKofActions(state[side]);
  },

  serializeForLLM(state: KofState, side: Side, legalActions: KofAction[]): string {
    const me = state[side];
    const oppSide: Side = side === 'red' ? 'blue' : 'red';
    const opp = state[oppSide];
    const dist = Math.abs(state.red.pos - state.blue.pos);

    const stage = Array.from({ length: state.stageWidth }, (_, i) => {
      if (i === state.red.pos) return 'R';
      if (i === state.blue.pos) return 'B';
      return '.';
    }).join(' ');

    return [
      `Game: Pixel KOF 1v1 (Simultaneous Turn Fighting). Stage 0..8: [${stage}]`,
      `Turn: ${state.turn + 1}/30 | Distance: ${dist}`,
      `YOU (${side.toUpperCase()}): pos=${me.pos}, HP=${me.hp}/100, Rage=${me.rage}/3, last=${me.lastAction ?? 'none'}`,
      `OPP (${oppSide.toUpperCase()}): pos=${opp.pos}, HP=${opp.hp}/100, Rage=${opp.rage}/3, last=${opp.lastAction ?? 'none'}`,
      `Rules:`,
      `- ADVANCE: move 2 closer (+1 rage). RETREAT: move 2 away.`,
      `- JAB: range<=1, fast (beats HEAVY), 14 dmg (+1 rage). Countered by GUARD.`,
      `- HEAVY: range<=2, 24 dmg + knockback, breaks GUARD (16 dmg). Interrupted by JAB at range 1.`,
      `- GUARD: blocks JAB & FIREBALL; counters JAB for 16 dmg (+1 rage). Broken by HEAVY/SUPER.`,
      `- FIREBALL: range 2..8, 16 dmg (+1 rage). Whiffs at range 1 or vs GUARD.`,
      `- SUPER (needs Rage>=2): range<=3, 36 dmg (20 through GUARD) + knockback 2.`,
      `Legal actions: ${legalActions.join(', ')}`,
      `Reply strictly in JSON: {"action":"JAB","thought":"mind-game read","taunt":"short battle cry"}`,
    ].join('\n');
  },

  parseAction(raw: string, legalActions: KofAction[]): KofAction | null {
    const clean = raw.trim().toUpperCase();
    for (const a of legalActions) {
      if (clean === a || clean.includes(a)) return a;
    }
    const cnMap: Record<string, KofAction> = {
      前冲: 'ADVANCE',
      前进: 'ADVANCE',
      后撤: 'RETREAT',
      闪避: 'RETREAT',
      轻拳: 'JAB',
      重踢: 'HEAVY',
      重击: 'HEAVY',
      防御: 'GUARD',
      防反: 'GUARD',
      波动拳: 'FIREBALL',
      必杀: 'SUPER',
      超必杀: 'SUPER',
    };
    for (const [k, v] of Object.entries(cnMap)) {
      if (raw.includes(k) && legalActions.includes(v)) return v;
    }
    return null;
  },

  step(state: KofState, actions: Partial<Record<Side, KofAction>>): StepResult<KofState> {
    const redAct: KofAction = actions.red ?? 'GUARD';
    const blueAct: KofAction = actions.blue ?? 'GUARD';

    const red: FighterState = { ...state.red, lastAction: redAct, lastDamageTaken: 0 };
    const blue: FighterState = { ...state.blue, lastAction: blueAct, lastDamageTaken: 0 };

    if (redAct === 'SUPER' && red.rage >= 2) red.rage -= 2;
    if (blueAct === 'SUPER' && blue.rage >= 2) blue.rage -= 2;

    const events: { type: string; side?: Side; payload?: Record<string, unknown> }[] = [];

    // 1. Movement phase (before attacks settle)
    const moveFighter = (mover: FighterState, other: FighterState, act: KofAction, dir: 1 | -1) => {
      if (act === 'ADVANCE') {
        const target = mover.pos + dir * 2;
        if (dir === 1) mover.pos = clamp(Math.min(target, other.pos - 1), 0, state.stageWidth - 1);
        else mover.pos = clamp(Math.max(target, other.pos + 1), 0, state.stageWidth - 1);
        mover.rage = clamp(mover.rage + 1, 0, 3);
      } else if (act === 'RETREAT') {
        mover.pos = clamp(mover.pos - dir * 2, 0, state.stageWidth - 1);
      }
    };

    moveFighter(red, blue, redAct, 1);
    moveFighter(blue, red, blueAct, -1);

    const dist = Math.abs(red.pos - blue.pos);
    let redDealt = 0;
    let blueDealt = 0;
    let redKnock = 0;
    let blueKnock = 0;
    const notes: string[] = [];

    const resolveStrike = (
      atkSide: Side,
      atkAct: KofAction,
      defAct: KofAction,
      attacker: FighterState,
      defender: FighterState,
    ): { dmg: number; knock: number; selfDmg: number } => {
      if (atkAct === 'JAB') {
        if (dist > 1) return { dmg: 0, knock: 0, selfDmg: 0 };
        if (defAct === 'GUARD') {
          defender.rage = clamp(defender.rage + 1, 0, 3);
          notes.push(`${atkSide === 'red' ? '蓝方' : '红方'}完美防反`);
          events.push({ type: 'counter', side: atkSide === 'red' ? 'blue' : 'red' });
          return { dmg: 0, knock: 0, selfDmg: 16 };
        }
        attacker.rage = clamp(attacker.rage + 1, 0, 3);
        return { dmg: 14, knock: 0, selfDmg: 0 };
      }

      if (atkAct === 'HEAVY') {
        if (dist > 2) return { dmg: 0, knock: 0, selfDmg: 0 };
        if (dist <= 1 && defAct === 'JAB') {
          notes.push(`${atkSide === 'red' ? '蓝方' : '红方'}轻拳打断重踢`);
          return { dmg: 0, knock: 0, selfDmg: 0 };
        }
        if (defAct === 'GUARD') {
          notes.push(`${atkSide === 'red' ? '红方' : '蓝方'}破防重击`);
          events.push({ type: 'guard_break', side: atkSide });
          return { dmg: 16, knock: 1, selfDmg: 0 };
        }
        return { dmg: 24, knock: 1, selfDmg: 0 };
      }

      if (atkAct === 'FIREBALL') {
        events.push({ type: 'fireball', side: atkSide });
        if (dist < 2) return { dmg: 0, knock: 0, selfDmg: 0 };
        if (defAct === 'GUARD') {
          notes.push(`${atkSide === 'red' ? '蓝方' : '红方'}格挡波动拳`);
          return { dmg: 0, knock: 0, selfDmg: 0 };
        }
        attacker.rage = clamp(attacker.rage + 1, 0, 3);
        return { dmg: 16, knock: 0, selfDmg: 0 };
      }

      if (atkAct === 'SUPER') {
        events.push({ type: 'super', side: atkSide });
        if (dist > 3) return { dmg: 0, knock: 0, selfDmg: 0 };
        if (defAct === 'GUARD') {
          notes.push(`${atkSide === 'red' ? '红方' : '蓝方'}超必杀贯防`);
          return { dmg: 20, knock: 2, selfDmg: 0 };
        }
        notes.push(`${atkSide === 'red' ? '红方' : '蓝方'}超必杀满伤命中`);
        return { dmg: 36, knock: 2, selfDmg: 0 };
      }

      return { dmg: 0, knock: 0, selfDmg: 0 };
    };

    const rRes = resolveStrike('red', redAct, blueAct, red, blue);
    const bRes = resolveStrike('blue', blueAct, redAct, blue, red);

    redDealt = rRes.dmg + bRes.selfDmg;
    blueDealt = bRes.dmg + rRes.selfDmg;
    redKnock = rRes.knock;
    blueKnock = bRes.knock;

    blue.hp = clamp(blue.hp - redDealt, 0, 100);
    red.hp = clamp(red.hp - blueDealt, 0, 100);
    blue.lastDamageTaken = redDealt;
    red.lastDamageTaken = blueDealt;

    red.combo = redDealt > 0 ? red.combo + 1 : 0;
    blue.combo = blueDealt > 0 ? blue.combo + 1 : 0;

    if (redKnock > 0) blue.pos = clamp(blue.pos + redKnock, 0, state.stageWidth - 1);
    if (blueKnock > 0) red.pos = clamp(red.pos - blueKnock, 0, state.stageWidth - 1);

    if (redDealt > 0) events.push({ type: 'hit', side: 'blue', payload: { dmg: redDealt } });
    if (blueDealt > 0) events.push({ type: 'hit', side: 'red', payload: { dmg: blueDealt } });
    if (redDealt === 0 && blueDealt === 0) events.push({ type: 'clash' });

    const nextTurn = state.turn + 1;
    let winner: Side | 'draw' | null = null;
    let winReason: string | undefined;

    if (red.hp <= 0 && blue.hp <= 0) {
      winner = 'draw';
      winReason = '双双倒地平局';
    } else if (blue.hp <= 0) {
      winner = 'red';
      winReason = redAct === 'SUPER' ? '超必杀 K.O.' : 'K.O. 完胜';
    } else if (red.hp <= 0) {
      winner = 'blue';
      winReason = blueAct === 'SUPER' ? '超必杀 K.O.' : 'K.O. 完胜';
    } else if (nextTurn >= 30) {
      if (red.hp > blue.hp) {
        winner = 'red';
        winReason = '回合耗尽血量判定胜';
      } else if (blue.hp > red.hp) {
        winner = 'blue';
        winReason = '回合耗尽血量判定胜';
      } else {
        winner = 'draw';
        winReason = '血量持平判和';
      }
    }

    const headline =
      notes.length > 0
        ? notes.join(' / ')
        : `${KOF_ACTION_CN[redAct]} vs ${KOF_ACTION_CN[blueAct]}`;

    const nextState: KofState = {
      stageWidth: state.stageWidth,
      turn: nextTurn,
      red,
      blue,
      lastSummary: {
        turn: nextTurn,
        redAction: redAct,
        blueAction: blueAct,
        redDmgDealt: redDealt,
        blueDmgDealt: blueDealt,
        headline,
      },
    };

    return { nextState, winner, winReason, events };
  },

  chooseDemoAction(state: KofState, side: Side): BotDecision<KofAction> {
    const me = state[side];
    const opp = state[side === 'red' ? 'blue' : 'red'];
    const dist = Math.abs(state.red.pos - state.blue.pos);
    const roll = Math.random();

    let action: KofAction;
    let thought: string;
    let taunt: string;

    if (me.rage >= 2 && dist <= 3 && roll < 0.72) {
      action = 'SUPER';
      thought = `怒气已满且距离 ${dist} 格，直接交超必杀斩杀！`;
      taunt = '接招吧！像素超必杀奥义！';
    } else if (dist >= 4) {
      if (roll < 0.55) {
        action = 'FIREBALL';
        thought = `中远距离 ${dist} 格，先发波动拳试探压血线。`;
        taunt = '吃我一发波动拳！';
      } else {
        action = 'ADVANCE';
        thought = '拉开太远不好终结，前冲拉近并攒一格怒气。';
        taunt = '别躲在角落，正面刚！';
      }
    } else if (dist >= 2) {
      if (opp.lastAction === 'GUARD' && roll < 0.6) {
        action = 'HEAVY';
        thought = '预判对手继续防御，重踢直接破防！';
        taunt = '龟缩防御？看我一脚踹碎！';
      } else if (roll < 0.38) {
        action = 'ADVANCE';
        thought = '前冲贴脸，准备打近身心理战。';
        taunt = '贴身压制开始！';
      } else if (roll < 0.72) {
        action = 'FIREBALL';
        thought = '保持中距离波动拳消耗。';
        taunt = '猜猜我这发波你防不防得住？';
      } else {
        action = 'HEAVY';
        thought = '两格极限距离扫堂重踢！';
        taunt = '吃我一记裂地重踢！';
      }
    } else {
      // Close range dist <= 1
      if (opp.lastAction === 'JAB' && roll < 0.42) {
        action = 'GUARD';
        thought = '对手刚打过轻拳，架盾赌一波防反！';
        taunt = '看穿你的起手了，防反伺候！';
      } else if (roll < 0.45) {
        action = 'JAB';
        thought = '近身先抢快攻轻拳，顺便打断对方重击。';
        taunt = '天下武功，唯快不破！';
      } else if (roll < 0.75) {
        action = 'HEAVY';
        thought = '贴脸搏命重踢，专打防反党！';
        taunt = '赌你不敢不防，重踢伺候！';
      } else {
        action = 'RETREAT';
        thought = '血线危险，后撤拉开身位重整节奏。';
        taunt = '先退一步，等你露出破绽！';
      }
    }

    return { action, thought, taunt };
  },
};
