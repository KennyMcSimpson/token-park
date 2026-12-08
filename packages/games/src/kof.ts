import type { BotDecision, GamePlugin, Side, StepResult } from '@token-park/shared';

export type KofAction =
  | 'DASH'
  | 'ROLL'
  | 'LIGHT'
  | 'HEAVY'
  | 'THROW'
  | 'GUARD'
  | 'FIREBALL'
  | 'SUPER';

export const KOF_ALL_ACTIONS: KofAction[] = [
  'DASH',
  'ROLL',
  'LIGHT',
  'HEAVY',
  'THROW',
  'GUARD',
  'FIREBALL',
  'SUPER',
];

export const KOF_ACTION_CN: Record<KofAction, string> = {
  DASH: '疾步前冲',
  ROLL: 'AB紧急回避',
  LIGHT: '轻拳连打',
  HEAVY: '重脚强袭',
  THROW: '近身投技',
  GUARD: '立防架招',
  FIREBALL: '暗拂波',
  SUPER: '超必杀奥义',
};

export interface FighterState {
  pos: number; // 0..8
  prevPos: number;
  hp: number; // 0..100
  prevHp: number;
  rage: number; // 0..3
  guardGauge: number; // 0..3 (0 triggers GUARD CRUSH)
  lastAction: KofAction | null;
  lastDamageTaken: number;
  combo: number;
  statusTag: string | null; // COUNTER | GUARD CRUSH | CLASH | DODGE | THROW | SUPER
}

export interface KofRoundSummary {
  turn: number;
  redAction: KofAction;
  blueAction: KofAction;
  redDmgDealt: number;
  blueDmgDealt: number;
  callout: string | null;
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
  name: '像素拳皇擂台',
  shortName: '简化拳皇',
  turnMode: 'simultaneous',
  maxTurns: 30,
  turnTimeoutMs: 25000,
  demoStepDelayMs: 1800,

  initState(): KofState {
    return {
      stageWidth: 9,
      turn: 0,
      red: {
        pos: 2,
        prevPos: 2,
        hp: 100,
        prevHp: 100,
        rage: 0,
        guardGauge: 3,
        lastAction: null,
        lastDamageTaken: 0,
        combo: 0,
        statusTag: null,
      },
      blue: {
        pos: 6,
        prevPos: 6,
        hp: 100,
        prevHp: 100,
        rage: 0,
        guardGauge: 3,
        lastAction: null,
        lastDamageTaken: 0,
        combo: 0,
        statusTag: null,
      },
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
      `Game: KOF Pixel 1v1 (Simultaneous Turn Arcade Fighter). Stage 0..8: [${stage}]`,
      `Round: ${state.turn + 1}/30 | Distance: ${dist}`,
      `YOU (${side.toUpperCase()}): pos=${me.pos}, HP=${me.hp}/100, Power=${me.rage}/3, Guard=${me.guardGauge}/3, last=${me.lastAction ?? 'none'}`,
      `OPP (${oppSide.toUpperCase()}): pos=${opp.pos}, HP=${opp.hp}/100, Power=${opp.rage}/3, Guard=${opp.guardGauge}/3, last=${opp.lastAction ?? 'none'}`,
      `Move List:`,
      `- DASH: dash 2 tiles closer (+1 Power).`,
      `- ROLL (AB Dodge): evades FIREBALL & HEAVY cleanly, rolls 1 tile closer; vulnerable to THROW.`,
      `- LIGHT (A): range<=1, fastest startup (interrupts HEAVY & THROW), 12 dmg (+1 Power). Countered by GUARD.`,
      `- HEAVY (C): range<=2, 22 dmg + knockback; drains opponent Guard (-1), triggers GUARD CRUSH (+10 bonus) at 0.`,
      `- THROW: range<=1, breaks GUARD and catches ROLL for 20 dmg + throw knockback. Beaten by LIGHT.`,
      `- GUARD (D): blocks LIGHT (counters for 12 dmg +1 Power) & FIREBALL. Broken by THROW or Guard=0.`,
      `- FIREBALL: range 2..8, 16 dmg (+1 Power). Cancels in CLASH vs opponent FIREBALL. Evaded by ROLL.`,
      `- SUPER (MAX, costs 2 Power): range<=3, 38 dmg (22 chip vs GUARD) + knockback 2.`,
      `Legal actions: ${legalActions.join(', ')}`,
      `Reply strictly in JSON: {"action":"LIGHT","thought":"mind-game read","taunt":"short arcade taunt"}`,
    ].join('\n');
  },

  parseAction(raw: string, legalActions: KofAction[]): KofAction | null {
    const clean = raw.trim().toUpperCase();
    // Backward-compatible aliases
    const aliasMap: Record<string, KofAction> = {
      ADVANCE: 'DASH',
      RETREAT: 'ROLL',
      JAB: 'LIGHT',
      DODGE: 'ROLL',
      GRAB: 'THROW',
    };
    if (aliasMap[clean] && legalActions.includes(aliasMap[clean])) return aliasMap[clean];

    for (const a of legalActions) {
      if (clean === a || clean.includes(a)) return a;
    }
    const cnMap: Record<string, KofAction> = {
      前冲: 'DASH',
      前进: 'DASH',
      回避: 'ROLL',
      翻滚: 'ROLL',
      闪避: 'ROLL',
      轻拳: 'LIGHT',
      重击: 'HEAVY',
      重脚: 'HEAVY',
      重踢: 'HEAVY',
      投技: 'THROW',
      抓投: 'THROW',
      防御: 'GUARD',
      立防: 'GUARD',
      防反: 'GUARD',
      波动拳: 'FIREBALL',
      暗拂: 'FIREBALL',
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

    const red: FighterState = {
      ...state.red,
      prevPos: state.red.pos,
      prevHp: state.red.hp,
      lastAction: redAct,
      lastDamageTaken: 0,
      statusTag: null,
    };
    const blue: FighterState = {
      ...state.blue,
      prevPos: state.blue.pos,
      prevHp: state.blue.hp,
      lastAction: blueAct,
      lastDamageTaken: 0,
      statusTag: null,
    };

    if (redAct === 'SUPER' && red.rage >= 2) red.rage -= 2;
    if (blueAct === 'SUPER' && blue.rage >= 2) blue.rage -= 2;

    const events: { type: string; side?: Side; payload?: Record<string, unknown> }[] = [];
    const notes: string[] = [];
    let callout: string | null = null;

    // 1. Movement phase
    const applyMove = (mover: FighterState, other: FighterState, act: KofAction, dir: 1 | -1) => {
      if (act === 'DASH') {
        const target = mover.pos + dir * 2;
        mover.pos =
          dir === 1
            ? clamp(Math.min(target, other.pos - 1), 0, state.stageWidth - 1)
            : clamp(Math.max(target, other.pos + 1), 0, state.stageWidth - 1);
        mover.rage = clamp(mover.rage + 1, 0, 3);
      } else if (act === 'ROLL') {
        // AB Roll: close 1 tile if far, or roll back 1 tile if already point-blank
        const curDist = Math.abs(mover.pos - other.pos);
        const stepDir = curDist <= 1 ? -dir : dir;
        const target = mover.pos + stepDir * 1;
        if (target !== other.pos) {
          mover.pos = clamp(target, 0, state.stageWidth - 1);
        }
      }
    };

    applyMove(red, blue, redAct, 1);
    applyMove(blue, red, blueAct, -1);

    const dist = Math.abs(red.pos - blue.pos);

    // 2. Simultaneous Clash checks (same offensive move cancels in sparks!)
    const isFireballClash = redAct === 'FIREBALL' && blueAct === 'FIREBALL' && dist >= 2;
    const isMeleeClash =
      ((redAct === 'LIGHT' && blueAct === 'LIGHT' && dist <= 1) ||
        (redAct === 'HEAVY' && blueAct === 'HEAVY' && dist <= 2));

    let redDealt = 0;
    let blueDealt = 0;
    let redKnock = 0;
    let blueKnock = 0;

    if (isFireballClash || isMeleeClash) {
      callout = 'CLASH!';
      red.statusTag = 'CLASH';
      blue.statusTag = 'CLASH';
      red.rage = clamp(red.rage + 1, 0, 3);
      blue.rage = clamp(blue.rage + 1, 0, 3);
      redKnock = 1;
      blueKnock = 1;
      notes.push(isFireballClash ? '双波对撞相杀' : '双招拼刀相杀');
      events.push({ type: 'clash' });
    } else {
      const resolveAttack = (
        atkSide: Side,
        atkAct: KofAction,
        defAct: KofAction,
        attacker: FighterState,
        defender: FighterState,
      ): { dmg: number; knock: number; selfDmg: number } => {
        const atkLabel = atkSide === 'red' ? '红方' : '蓝方';
        const defLabel = atkSide === 'red' ? '蓝方' : '红方';

        if (atkAct === 'LIGHT') {
          if (dist > 1) return { dmg: 0, knock: 0, selfDmg: 0 };
          if (defAct === 'GUARD') {
            defender.rage = clamp(defender.rage + 1, 0, 3);
            defender.statusTag = 'COUNTER';
            callout = callout ?? 'COUNTER!';
            notes.push(`${defLabel}精准防反`);
            events.push({ type: 'counter', side: atkSide === 'red' ? 'blue' : 'red' });
            return { dmg: 0, knock: 0, selfDmg: 12 };
          }
          attacker.rage = clamp(attacker.rage + 1, 0, 3);
          if (defAct === 'HEAVY' || defAct === 'THROW') {
            attacker.statusTag = 'COUNTER';
            callout = callout ?? 'COUNTER!';
            notes.push(`${atkLabel}轻拳抢招打断`);
            return { dmg: 15, knock: 0, selfDmg: 0 };
          }
          return { dmg: 12, knock: 0, selfDmg: 0 };
        }

        if (atkAct === 'HEAVY') {
          if (dist > 2) return { dmg: 0, knock: 0, selfDmg: 0 };
          if (defAct === 'ROLL') {
            defender.statusTag = 'DODGE';
            notes.push(`${defLabel}翻滚躲过重击`);
            return { dmg: 0, knock: 0, selfDmg: 0 };
          }
          if (dist <= 1 && defAct === 'LIGHT') {
            return { dmg: 0, knock: 0, selfDmg: 0 };
          }
          if (defAct === 'GUARD') {
            defender.guardGauge = clamp(defender.guardGauge - 1, 0, 3);
            if (defender.guardGauge === 0) {
              defender.guardGauge = 3;
              defender.statusTag = 'GUARD CRUSH';
              callout = 'GUARD CRUSH!';
              notes.push(`${atkLabel}重击破防崩解`);
              events.push({ type: 'guard_break', side: atkSide });
              return { dmg: 26, knock: 1, selfDmg: 0 };
            }
            notes.push(`${atkLabel}重击削防`);
            return { dmg: 8, knock: 1, selfDmg: 0 };
          }
          return { dmg: 22, knock: 1, selfDmg: 0 };
        }

        if (atkAct === 'THROW') {
          if (dist > 1) return { dmg: 0, knock: 0, selfDmg: 0 };
          if (defAct === 'LIGHT') return { dmg: 0, knock: 0, selfDmg: 0 };
          attacker.statusTag = 'THROW';
          callout = callout ?? 'THROW!';
          notes.push(
            defAct === 'GUARD'
              ? `${atkLabel}投技破防摔飞`
              : defAct === 'ROLL'
                ? `${atkLabel}精准抓翻滚`
                : `${atkLabel}近身投技命中`,
          );
          events.push({ type: 'throw', side: atkSide });
          return { dmg: 20, knock: 2, selfDmg: 0 };
        }

        if (atkAct === 'FIREBALL') {
          events.push({ type: 'fireball', side: atkSide });
          if (dist < 2) return { dmg: 0, knock: 0, selfDmg: 0 };
          if (defAct === 'ROLL') {
            defender.statusTag = 'DODGE';
            notes.push(`${defLabel}AB翻滚穿波`);
            return { dmg: 0, knock: 0, selfDmg: 0 };
          }
          if (defAct === 'GUARD') {
            notes.push(`${defLabel}稳稳挡下暗拂波`);
            return { dmg: 3, knock: 0, selfDmg: 0 };
          }
          attacker.rage = clamp(attacker.rage + 1, 0, 3);
          return { dmg: 16, knock: 0, selfDmg: 0 };
        }

        if (atkAct === 'SUPER') {
          events.push({ type: 'super', side: atkSide });
          attacker.statusTag = 'SUPER';
          callout = 'MAX SUPER!';
          if (dist > 3) return { dmg: 0, knock: 0, selfDmg: 0 };
          if (defAct === 'GUARD') {
            defender.guardGauge = clamp(defender.guardGauge - 2, 0, 3);
            notes.push(`${atkLabel}超必杀贯防爆发`);
            return { dmg: 22, knock: 2, selfDmg: 0 };
          }
          notes.push(`${atkLabel}超必杀奥义全中`);
          return { dmg: 38, knock: 2, selfDmg: 0 };
        }

        return { dmg: 0, knock: 0, selfDmg: 0 };
      };

      const rRes = resolveAttack('red', redAct, blueAct, red, blue);
      const bRes = resolveAttack('blue', blueAct, redAct, blue, red);

      redDealt = rRes.dmg + bRes.selfDmg;
      blueDealt = bRes.dmg + rRes.selfDmg;
      redKnock = rRes.knock;
      blueKnock = bRes.knock;
    }

    // Regenerate 1 guard gauge on calm non-guard turns if not broken
    if (redAct !== 'GUARD' && red.guardGauge < 3 && blueDealt === 0) red.guardGauge += 1;
    if (blueAct !== 'GUARD' && blue.guardGauge < 3 && redDealt === 0) blue.guardGauge += 1;

    blue.hp = clamp(blue.hp - redDealt, 0, 100);
    red.hp = clamp(red.hp - blueDealt, 0, 100);
    blue.lastDamageTaken = redDealt;
    red.lastDamageTaken = blueDealt;

    red.combo = redDealt > 0 ? red.combo + 1 : 0;
    blue.combo = blueDealt > 0 ? blue.combo + 1 : 0;

    if (redKnock > 0) blue.pos = clamp(blue.pos + redKnock, 0, state.stageWidth - 1);
    if (blueKnock > 0) red.pos = clamp(red.pos - blueKnock, 0, state.stageWidth - 1);
    if (red.pos >= blue.pos) {
      red.pos = clamp(blue.pos - 1, 0, state.stageWidth - 2);
    }

    if (redDealt > 0) events.push({ type: 'hit', side: 'blue', payload: { dmg: redDealt } });
    if (blueDealt > 0) events.push({ type: 'hit', side: 'red', payload: { dmg: blueDealt } });

    const nextTurn = state.turn + 1;
    let winner: Side | 'draw' | null = null;
    let winReason: string | undefined;

    if (red.hp <= 0 && blue.hp <= 0) {
      winner = 'draw';
      callout = 'DOUBLE K.O.';
      winReason = '双杀 K.O. 平局';
    } else if (blue.hp <= 0) {
      winner = 'red';
      callout = redAct === 'SUPER' ? 'MAX K.O.!' : 'K.O.!';
      winReason = redAct === 'SUPER' ? '超必杀 K.O.' : 'K.O. 完胜';
    } else if (red.hp <= 0) {
      winner = 'blue';
      callout = blueAct === 'SUPER' ? 'MAX K.O.!' : 'K.O.!';
      winReason = blueAct === 'SUPER' ? '超必杀 K.O.' : 'K.O. 完胜';
    } else if (nextTurn >= 30) {
      callout = 'TIME OVER';
      if (red.hp > blue.hp) {
        winner = 'red';
        winReason = '时间耗尽血量判定胜';
      } else if (blue.hp > red.hp) {
        winner = 'blue';
        winReason = '时间耗尽血量判定胜';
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
        callout,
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
      thought = `能量满格且身位 ${dist} 格，直接交超必杀奥义！`;
      taunt = '接我这招！MAX 超必杀奥义！';
    } else if (dist >= 4) {
      if (roll < 0.5) {
        action = 'FIREBALL';
        thought = `远距 ${dist} 格，先发暗拂波试探血线。`;
        taunt = '吃我一发暗拂波！';
      } else {
        action = 'DASH';
        thought = '疾步前冲拉近立回，顺手攒一颗气珠。';
        taunt = '别缩在版边，正面迎战！';
      }
    } else if (dist >= 2) {
      if (opp.lastAction === 'FIREBALL' && roll < 0.45) {
        action = 'ROLL';
        thought = '预判对手续波，AB 翻滚无敌穿波近身！';
        taunt = '翻滚穿波，看你往哪逃！';
      } else if (roll < 0.35) {
        action = 'DASH';
        thought = '疾步贴脸进入近身择！';
        taunt = '贴身压制开始！';
      } else if (roll < 0.68) {
        action = 'HEAVY';
        thought = '两格极限距离重脚强袭压防！';
        taunt = '挡得住我这记重脚吗？';
      } else {
        action = 'FIREBALL';
        thought = '中距离波动拳牵制。';
        taunt = '暗拂压制！';
      }
    } else {
      if (opp.lastAction === 'GUARD' && roll < 0.55) {
        action = 'THROW';
        thought = '对手龟缩立防，直接近身投技破防！';
        taunt = '防得再死也吃我一记投技！';
      } else if (roll < 0.36) {
        action = 'LIGHT';
        thought = '贴脸抢最快轻拳，打断对方重击与投技！';
        taunt = '起手太慢了！';
      } else if (roll < 0.62) {
        action = 'HEAVY';
        thought = '贴脸搏命重脚削防！';
        taunt = '接招吧！';
      } else if (roll < 0.82) {
        action = 'GUARD';
        thought = '读对手抢轻拳，立防赌精准防反！';
        taunt = '看穿你的出招了！';
      } else {
        action = 'THROW';
        thought = '近身择投技偷袭！';
        taunt = '吃我一记过肩摔！';
      }
    }

    return { action, thought, taunt };
  },
};
