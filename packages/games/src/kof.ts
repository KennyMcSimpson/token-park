import type { BotDecision, GamePlugin, Side, StepResult } from '@token-park/shared';

export type KofMove =
  | 'DASH'
  | 'ROLL'
  | 'LIGHT'
  | 'HEAVY'
  | 'THROW'
  | 'GUARD'
  | 'FIREBALL'
  | 'SUPER';

export const KOF_ALL_MOVES: KofMove[] = [
  'DASH',
  'ROLL',
  'LIGHT',
  'HEAVY',
  'THROW',
  'GUARD',
  'FIREBALL',
  'SUPER',
];

export const KOF_ACTION_CN: Record<KofMove, string> = {
  DASH: '疾步前冲',
  ROLL: 'AB翻滚',
  LIGHT: '轻拳连打',
  HEAVY: '重脚强袭',
  THROW: '近身投技',
  GUARD: '立防架招',
  FIREBALL: '暗拂波',
  SUPER: 'MAX超必杀',
};

export interface FighterState {
  pos: number; // 0..8
  prevPos: number;
  hp: number; // 0..100
  prevHp: number;
  rage: number; // 0..3
  guardGauge: number; // 0..3
  lastAction: KofMove | null;
  lastDamageTaken: number;
  combo: number;
  statusTag: string | null;
}

export interface KofBeatFrame {
  beatIndex: number; // 0, 1, 2
  redAction: KofMove;
  blueAction: KofMove;
  red: FighterState;
  blue: FighterState;
  redDmgDealt: number;
  blueDmgDealt: number;
  callout: string | null;
  headline: string;
}

export interface KofRoundSummary {
  turn: number;
  redAction: KofMove;
  blueAction: KofMove;
  redPlan: KofMove[];
  bluePlan: KofMove[];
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
  lastBeats: KofBeatFrame[];
  lastSummary: KofRoundSummary | null;
}

function clamp(val: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, val));
}

function parseSingleMove(token: string): KofMove | null {
  const clean = token.trim().toUpperCase();
  const alias: Record<string, KofMove> = {
    ADVANCE: 'DASH',
    RETREAT: 'ROLL',
    JAB: 'LIGHT',
    DODGE: 'ROLL',
    GRAB: 'THROW',
  };
  if (alias[clean]) return alias[clean];
  for (const m of KOF_ALL_MOVES) {
    if (clean === m || clean.includes(m)) return m;
  }
  const cn: Record<string, KofMove> = {
    前冲: 'DASH',
    翻滚: 'ROLL',
    回避: 'ROLL',
    轻拳: 'LIGHT',
    重脚: 'HEAVY',
    重击: 'HEAVY',
    投技: 'THROW',
    防御: 'GUARD',
    波动: 'FIREBALL',
    暗拂: 'FIREBALL',
    必杀: 'SUPER',
  };
  for (const [k, v] of Object.entries(cn)) {
    if (token.includes(k)) return v;
  }
  return null;
}

function parseComboPlan(raw: string): KofMove[] {
  const parts = raw
    .replace(/[\[\]"']/g, '')
    .split(/[,|>\s/+→]+/)
    .map((s) => parseSingleMove(s))
    .filter((m): m is KofMove => m !== null);
  if (parts.length === 0) return [];
  const plan = parts.slice(0, 3);
  while (plan.length < 3) {
    // Auto-complete short plans into crisp 3-beat arcade flow
    const prev = plan[plan.length - 1];
    if (prev === 'DASH') plan.push('LIGHT');
    else if (prev === 'LIGHT') plan.push('HEAVY');
    else if (prev === 'FIREBALL') plan.push('GUARD');
    else plan.push('GUARD');
  }
  return plan;
}

function resolveOneBeat(
  stageWidth: number,
  prevRed: FighterState,
  prevBlue: FighterState,
  rawRedAct: KofMove,
  rawBlueAct: KofMove,
  beatIndex: number,
): KofBeatFrame {
  const redAct: KofMove = rawRedAct === 'SUPER' && prevRed.rage < 2 ? 'HEAVY' : rawRedAct;
  const blueAct: KofMove = rawBlueAct === 'SUPER' && prevBlue.rage < 2 ? 'HEAVY' : rawBlueAct;

  const red: FighterState = {
    ...prevRed,
    prevPos: prevRed.pos,
    prevHp: prevRed.hp,
    lastAction: redAct,
    lastDamageTaken: 0,
    statusTag: null,
  };
  const blue: FighterState = {
    ...prevBlue,
    prevPos: prevBlue.pos,
    prevHp: prevBlue.hp,
    lastAction: blueAct,
    lastDamageTaken: 0,
    statusTag: null,
  };

  if (redAct === 'SUPER') red.rage -= 2;
  if (blueAct === 'SUPER') blue.rage -= 2;

  const notes: string[] = [];
  let callout: string | null = null;

  const applyMove = (mover: FighterState, other: FighterState, act: KofMove, dir: 1 | -1) => {
    if (act === 'DASH') {
      const target = mover.pos + dir * 2;
      mover.pos =
        dir === 1
          ? clamp(Math.min(target, other.pos - 1), 0, stageWidth - 1)
          : clamp(Math.max(target, other.pos + 1), 0, stageWidth - 1);
      mover.rage = clamp(mover.rage + 1, 0, 3);
    } else if (act === 'ROLL') {
      const curDist = Math.abs(mover.pos - other.pos);
      const stepDir = curDist <= 1 ? -dir : dir;
      const target = mover.pos + stepDir;
      if (target !== other.pos) mover.pos = clamp(target, 0, stageWidth - 1);
    }
  };

  applyMove(red, blue, redAct, 1);
  applyMove(blue, red, blueAct, -1);

  const dist = Math.abs(red.pos - blue.pos);
  const isFireballClash = redAct === 'FIREBALL' && blueAct === 'FIREBALL' && dist >= 2;
  const isMeleeClash =
    (redAct === 'LIGHT' && blueAct === 'LIGHT' && dist <= 1) ||
    (redAct === 'HEAVY' && blueAct === 'HEAVY' && dist <= 2);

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
  } else {
    const resolveAttack = (
      atkSide: 'red' | 'blue',
      atkAct: KofMove,
      defAct: KofMove,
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
          return { dmg: 0, knock: 0, selfDmg: 10 };
        }
        attacker.rage = clamp(attacker.rage + 1, 0, 3);
        if (defAct === 'HEAVY' || defAct === 'THROW') {
          attacker.statusTag = 'COUNTER';
          callout = callout ?? 'COUNTER!';
          notes.push(`${atkLabel}轻拳抢招`);
          return { dmg: 12, knock: 0, selfDmg: 0 };
        }
        return { dmg: 9, knock: 0, selfDmg: 0 };
      }

      if (atkAct === 'HEAVY') {
        if (dist > 2) return { dmg: 0, knock: 0, selfDmg: 0 };
        if (defAct === 'ROLL') {
          defender.statusTag = 'DODGE';
          notes.push(`${defLabel}翻滚闪避`);
          return { dmg: 0, knock: 0, selfDmg: 0 };
        }
        if (dist <= 1 && defAct === 'LIGHT') return { dmg: 0, knock: 0, selfDmg: 0 };
        if (defAct === 'GUARD') {
          defender.guardGauge = clamp(defender.guardGauge - 1, 0, 3);
          if (defender.guardGauge === 0) {
            defender.guardGauge = 3;
            defender.statusTag = 'GUARD CRUSH';
            callout = 'GUARD CRUSH!';
            notes.push(`${atkLabel}破防崩解`);
            return { dmg: 20, knock: 1, selfDmg: 0 };
          }
          notes.push(`${atkLabel}重击削防`);
          return { dmg: 6, knock: 1, selfDmg: 0 };
        }
        return { dmg: 17, knock: 1, selfDmg: 0 };
      }

      if (atkAct === 'THROW') {
        if (dist > 1 || defAct === 'LIGHT') return { dmg: 0, knock: 0, selfDmg: 0 };
        attacker.statusTag = 'THROW';
        callout = callout ?? 'THROW!';
        notes.push(defAct === 'GUARD' ? `${atkLabel}投技破防` : `${atkLabel}过肩摔命中`);
        return { dmg: 16, knock: 2, selfDmg: 0 };
      }

      if (atkAct === 'FIREBALL') {
        if (dist < 2) return { dmg: 0, knock: 0, selfDmg: 0 };
        if (defAct === 'ROLL') {
          defender.statusTag = 'DODGE';
          notes.push(`${defLabel}翻滚穿波`);
          return { dmg: 0, knock: 0, selfDmg: 0 };
        }
        if (defAct === 'GUARD') {
          notes.push(`${defLabel}格挡暗拂`);
          return { dmg: 3, knock: 0, selfDmg: 0 };
        }
        attacker.rage = clamp(attacker.rage + 1, 0, 3);
        return { dmg: 12, knock: 0, selfDmg: 0 };
      }

      if (atkAct === 'SUPER') {
        attacker.statusTag = 'SUPER';
        callout = 'MAX SUPER!';
        if (dist > 3) return { dmg: 0, knock: 0, selfDmg: 0 };
        if (defAct === 'GUARD') {
          defender.guardGauge = clamp(defender.guardGauge - 2, 0, 3);
          notes.push(`${atkLabel}超必杀贯防`);
          return { dmg: 18, knock: 2, selfDmg: 0 };
        }
        notes.push(`${atkLabel}超必杀爆发`);
        return { dmg: 30, knock: 2, selfDmg: 0 };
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

  if (redAct !== 'GUARD' && red.guardGauge < 3 && blueDealt === 0) red.guardGauge += 1;
  if (blueAct !== 'GUARD' && blue.guardGauge < 3 && redDealt === 0) blue.guardGauge += 1;

  blue.hp = clamp(blue.hp - redDealt, 0, 100);
  red.hp = clamp(red.hp - blueDealt, 0, 100);
  blue.lastDamageTaken = redDealt;
  red.lastDamageTaken = blueDealt;

  red.combo = redDealt > 0 ? red.combo + 1 : 0;
  blue.combo = blueDealt > 0 ? blue.combo + 1 : 0;

  if (redKnock > 0) blue.pos = clamp(blue.pos + redKnock, 0, stageWidth - 1);
  if (blueKnock > 0) red.pos = clamp(red.pos - blueKnock, 0, stageWidth - 1);
  if (red.pos >= blue.pos) red.pos = clamp(blue.pos - 1, 0, stageWidth - 2);

  if (red.hp <= 0 && blue.hp <= 0) callout = 'DOUBLE K.O.';
  else if (red.hp <= 0 || blue.hp <= 0) callout = redAct === 'SUPER' || blueAct === 'SUPER' ? 'MAX K.O.!' : 'K.O.!';

  return {
    beatIndex,
    redAction: redAct,
    blueAction: blueAct,
    red,
    blue,
    redDmgDealt: redDealt,
    blueDmgDealt: blueDealt,
    callout,
    headline: notes.length > 0 ? notes.join(' / ') : `${KOF_ACTION_CN[redAct]} vs ${KOF_ACTION_CN[blueAct]}`,
  };
}

export const kofPlugin: GamePlugin<KofState, string> = {
  id: 'kof',
  name: '像素拳皇 97',
  shortName: '简化拳皇',
  turnMode: 'simultaneous',
  minPlayers: 2,
  maxPlayers: 2,
  maxTurns: 18,
  turnTimeoutMs: 25000,
  demoStepDelayMs: 2400,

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
      lastBeats: [],
      lastSummary: null,
    };
  },

  getActiveSide(): 'both' {
    return 'both';
  },

  getLegalActions(state: KofState, side: Side): string[] {
    const f = side === 'red' ? state.red : state.blue;
    const base = f.rage >= 2 ? KOF_ALL_MOVES : KOF_ALL_MOVES.filter((m) => m !== 'SUPER');
    return base;
  },

  serializeForLLM(state: KofState, side: Side): string {
    const me = side === 'red' ? state.red : state.blue;
    const opp = side === 'red' ? state.blue : state.red;
    const dist = Math.abs(state.red.pos - state.blue.pos);
    const stage = Array.from({ length: state.stageWidth }, (_, i) =>
      i === state.red.pos ? 'R' : i === state.blue.pos ? 'B' : '.',
    ).join(' ');

    return [
      `Game: KOF 97 Pixel 1v1 (3-Beat Combo Turn!). Stage 0..8: [${stage}]`,
      `Turn: ${state.turn + 1}/18 | Distance: ${dist}`,
      `YOU (${side.toUpperCase()}): pos=${me.pos}, HP=${me.hp}/100, Power=${me.rage}/3, Guard=${me.guardGauge}/3, last=${me.lastAction ?? 'none'}`,
      `OPP: pos=${opp.pos}, HP=${opp.hp}/100, Power=${opp.rage}/3, Guard=${opp.guardGauge}/3, last=${opp.lastAction ?? 'none'}`,
      `Moves: DASH(+2 closer,+1Pow), ROLL(evades FIREBALL/HEAVY), LIGHT(rng<=1,fast,beats HEAVY/THROW), HEAVY(rng<=2,breaks GUARD), THROW(rng<=1,beats GUARD/ROLL), GUARD(counters LIGHT), FIREBALL(rng 2..8,+1Pow), SUPER(cost 2Pow,rng<=3,30dmg).`,
      `Submit a 3-BEAT COMBO string separated by commas, e.g. "DASH,LIGHT,HEAVY" or "FIREBALL,ROLL,THROW" or "DASH,LIGHT,SUPER".`,
      `Reply strictly in JSON: {"action":"DASH,LIGHT,HEAVY","thought":"brief combo plan","taunt":"short Chinese taunt"}`,
    ].join('\n');
  },

  parseAction(raw: string): string | null {
    const plan = parseComboPlan(raw);
    if (plan.length === 0) return null;
    return plan.join(',');
  },

  step(state: KofState, actions: Partial<Record<Side, string>>): StepResult<KofState> {
    const redPlan = parseComboPlan(actions.red ?? 'DASH,LIGHT,GUARD');
    const bluePlan = parseComboPlan(actions.blue ?? 'DASH,LIGHT,GUARD');

    let curRed = state.red;
    let curBlue = state.blue;
    const beats: KofBeatFrame[] = [];
    let totalRedDmg = 0;
    let totalBlueDmg = 0;

    for (let i = 0; i < 3; i++) {
      const frame = resolveOneBeat(
        state.stageWidth,
        curRed,
        curBlue,
        redPlan[i] ?? 'GUARD',
        bluePlan[i] ?? 'GUARD',
        i,
      );
      beats.push(frame);
      curRed = frame.red;
      curBlue = frame.blue;
      totalRedDmg += frame.redDmgDealt;
      totalBlueDmg += frame.blueDmgDealt;
      if (curRed.hp <= 0 || curBlue.hp <= 0) break;
    }

    const lastBeat = beats[beats.length - 1];
    const nextTurn = state.turn + 1;
    let winner: Side | 'draw' | null = null;
    let winReason: string | undefined;

    if (curRed.hp <= 0 && curBlue.hp <= 0) {
      winner = 'draw';
      winReason = '双杀 K.O. 平局';
    } else if (curBlue.hp <= 0) {
      winner = 'red';
      winReason = lastBeat.redAction === 'SUPER' ? '超必杀 K.O.' : '连段 K.O. 完胜';
    } else if (curRed.hp <= 0) {
      winner = 'blue';
      winReason = lastBeat.blueAction === 'SUPER' ? '超必杀 K.O.' : '连段 K.O. 完胜';
    } else if (nextTurn >= 18) {
      if (curRed.hp > curBlue.hp) {
        winner = 'red';
        winReason = '时间耗尽血量判定胜';
      } else if (curBlue.hp > curRed.hp) {
        winner = 'blue';
        winReason = '时间耗尽血量判定胜';
      } else {
        winner = 'draw';
        winReason = '血量持平判和';
      }
    }

    const nextState: KofState = {
      stageWidth: state.stageWidth,
      turn: nextTurn,
      red: curRed,
      blue: curBlue,
      lastBeats: beats,
      lastSummary: {
        turn: nextTurn,
        redAction: lastBeat.redAction,
        blueAction: lastBeat.blueAction,
        redPlan,
        bluePlan,
        redDmgDealt: totalRedDmg,
        blueDmgDealt: totalBlueDmg,
        callout: lastBeat.callout,
        headline: lastBeat.headline,
      },
    };

    return {
      nextState,
      winner,
      winReason,
      events: beats.map((b) => ({
        type: b.callout ? b.callout.toLowerCase() : 'beat',
        payload: { beat: b.beatIndex, red: b.redAction, blue: b.blueAction },
      })),
    };
  },

  chooseDemoAction(state: KofState, side: Side): BotDecision<string> {
    const me = side === 'red' ? state.red : state.blue;
    const dist = Math.abs(state.red.pos - state.blue.pos);
    let plan: KofMove[];
    if (me.rage >= 2 && dist <= 3) plan = ['LIGHT', 'SUPER', 'GUARD'];
    else if (dist >= 4) plan = ['DASH', 'FIREBALL', 'ROLL'];
    else if (dist >= 2) plan = ['DASH', 'LIGHT', 'HEAVY'];
    else plan = ['LIGHT', 'THROW', 'HEAVY'];

    return {
      action: plan.join(','),
      thought: `三连段战术：${plan.map((m) => KOF_ACTION_CN[m]).join(' → ')}`,
      taunt: '接我一套三连段！',
    };
  },
};
