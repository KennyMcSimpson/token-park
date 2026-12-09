import type { BotDecision, GamePlugin, Side, StepResult } from '@token-park/shared';

export const XIANGQI_ROWS = 10;
export const XIANGQI_COLS = 9;
const FILES = 'abcdefghi';
const NATURAL_LIMIT_PLIES = 120; // 中国象棋自然限着：60回合（120半回合）无吃子判和（将军着法不计入）
const MAX_XIANGQI_TURNS = 300;

export interface XiangqiCycleEntry {
  key: string;
  side: Side;
  move: string;
  check: boolean;
  threatMate: boolean;
  chased: string[]; // target descriptors like "n@2,3"
}

export interface XiangqiState {
  board: string[][]; // '' empty; UPPER = red (bottom, rows 5..9); lower = blue (top, rows 0..4)
  activeSide: Side;
  moveCount: number;
  lastMove: { from: [number, number]; to: [number, number]; piece: string; captured: string } | null;
  inCheck: Side | null;
  noCapturePlies: number;
  cycleBaseKey: string;
  cycleEntries: XiangqiCycleEntry[];
  consecutiveChecks: Partial<Record<Side, number>>;
  recentMoves: string[];
  ruleWarning: string | null;
}

const PIECE_CN: Record<string, string> = {
  R: '车',
  N: '马',
  B: '相',
  A: '仕',
  K: '帅',
  C: '炮',
  P: '兵',
  r: '車',
  n: '馬',
  b: '象',
  a: '士',
  k: '將',
  c: '砲',
  p: '卒',
};

const PIECE_VAL: Record<string, number> = {
  k: 10000,
  r: 900,
  c: 450,
  n: 420,
  b: 200,
  a: 200,
  p: 120,
};

function isRed(p: string): boolean {
  return p !== '' && p === p.toUpperCase();
}

function pieceSide(p: string): Side | null {
  if (!p) return null;
  return isRed(p) ? 'red' : 'blue';
}

function oppositeSide(side: Side): Side {
  return side === 'red' ? 'blue' : 'red';
}

function sideCn(side: Side): string {
  return side === 'red' ? '红方' : '蓝方';
}

function inBounds(r: number, c: number): boolean {
  return r >= 0 && r < XIANGQI_ROWS && c >= 0 && c < XIANGQI_COLS;
}

function toMoveCode(r1: number, c1: number, r2: number, c2: number): string {
  return `${FILES[c1]}${9 - r1}${FILES[c2]}${9 - r2}`;
}

function parseMoveCode(code: string): [number, number, number, number] | null {
  const m = /^([a-i])([0-9])([a-i])([0-9])$/.exec(code.trim().toLowerCase());
  if (!m) return null;
  const c1 = FILES.indexOf(m[1]);
  const r1 = 9 - Number(m[2]);
  const c2 = FILES.indexOf(m[3]);
  const r2 = 9 - Number(m[4]);
  return [r1, c1, r2, c2];
}

function boardPositionKey(board: string[][], activeSide: Side): string {
  let out = '';
  for (let r = 0; r < XIANGQI_ROWS; r++) {
    if (r > 0) out += '/';
    const row = board[r];
    for (let c = 0; c < XIANGQI_COLS; c++) {
      out += row[c] || '.';
    }
  }
  return `${out}|${activeSide === 'red' ? 'r' : 'b'}`;
}

function initialBoard(): string[][] {
  return [
    ['r', 'n', 'b', 'a', 'k', 'a', 'b', 'n', 'r'],
    ['', '', '', '', '', '', '', '', ''],
    ['', 'c', '', '', '', '', '', 'c', ''],
    ['p', '', 'p', '', 'p', '', 'p', '', 'p'],
    ['', '', '', '', '', '', '', '', ''],
    ['', '', '', '', '', '', '', '', ''],
    ['P', '', 'P', '', 'P', '', 'P', '', 'P'],
    ['', 'C', '', '', '', '', '', 'C', ''],
    ['', '', '', '', '', '', '', '', ''],
    ['R', 'N', 'B', 'A', 'K', 'A', 'B', 'N', 'R'],
  ];
}

function pseudoMovesForPiece(board: string[][], r: number, c: number): [number, number][] {
  const p = board[r][c];
  if (!p) return [];
  const side = pieceSide(p)!;
  const type = p.toLowerCase();
  const res: [number, number][] = [];

  const pushIfValid = (nr: number, nc: number) => {
    if (!inBounds(nr, nc)) return;
    if (pieceSide(board[nr][nc]) === side) return;
    res.push([nr, nc]);
  };

  if (type === 'k') {
    const rMin = side === 'red' ? 7 : 0;
    const rMax = side === 'red' ? 9 : 2;
    for (const [dr, dc] of [
      [-1, 0],
      [1, 0],
      [0, -1],
      [0, 1],
    ]) {
      const nr = r + dr;
      const nc = c + dc;
      if (nr >= rMin && nr <= rMax && nc >= 3 && nc <= 5) pushIfValid(nr, nc);
    }
  } else if (type === 'a') {
    const rMin = side === 'red' ? 7 : 0;
    const rMax = side === 'red' ? 9 : 2;
    for (const [dr, dc] of [
      [-1, -1],
      [-1, 1],
      [1, -1],
      [1, 1],
    ]) {
      const nr = r + dr;
      const nc = c + dc;
      if (nr >= rMin && nr <= rMax && nc >= 3 && nc <= 5) pushIfValid(nr, nc);
    }
  } else if (type === 'b') {
    for (const [dr, dc] of [
      [-2, -2],
      [-2, 2],
      [2, -2],
      [2, 2],
    ]) {
      const nr = r + dr;
      const nc = c + dc;
      const er = r + dr / 2;
      const ec = c + dc / 2;
      if (!inBounds(nr, nc)) continue;
      if (side === 'red' && nr < 5) continue;
      if (side === 'blue' && nr > 4) continue;
      if (board[er][ec] !== '') continue;
      pushIfValid(nr, nc);
    }
  } else if (type === 'n') {
    const jumps: [number, number, number, number][] = [
      [-2, -1, -1, 0],
      [-2, 1, -1, 0],
      [2, -1, 1, 0],
      [2, 1, 1, 0],
      [-1, -2, 0, -1],
      [1, -2, 0, -1],
      [-1, 2, 0, 1],
      [1, 2, 0, 1],
    ];
    for (const [dr, dc, lr, lc] of jumps) {
      const nr = r + dr;
      const nc = c + dc;
      if (!inBounds(nr, nc)) continue;
      if (board[r + lr][c + lc] !== '') continue;
      pushIfValid(nr, nc);
    }
  } else if (type === 'r') {
    for (const [dr, dc] of [
      [-1, 0],
      [1, 0],
      [0, -1],
      [0, 1],
    ]) {
      let nr = r + dr;
      let nc = c + dc;
      while (inBounds(nr, nc)) {
        if (board[nr][nc] === '') {
          res.push([nr, nc]);
        } else {
          if (pieceSide(board[nr][nc]) !== side) res.push([nr, nc]);
          break;
        }
        nr += dr;
        nc += dc;
      }
    }
  } else if (type === 'c') {
    for (const [dr, dc] of [
      [-1, 0],
      [1, 0],
      [0, -1],
      [0, 1],
    ]) {
      let nr = r + dr;
      let nc = c + dc;
      let jumped = false;
      while (inBounds(nr, nc)) {
        if (!jumped) {
          if (board[nr][nc] === '') {
            res.push([nr, nc]);
          } else {
            jumped = true;
          }
        } else if (board[nr][nc] !== '') {
          if (pieceSide(board[nr][nc]) !== side) res.push([nr, nc]);
          break;
        }
        nr += dr;
        nc += dc;
      }
    }
  } else if (type === 'p') {
    const forward = side === 'red' ? -1 : 1;
    pushIfValid(r + forward, c);
    const crossed = side === 'red' ? r <= 4 : r >= 5;
    if (crossed) {
      pushIfValid(r, c - 1);
      pushIfValid(r, c + 1);
    }
  }

  return res;
}

function findGeneral(board: string[][], side: Side): [number, number] | null {
  const target = side === 'red' ? 'K' : 'k';
  for (let r = 0; r < XIANGQI_ROWS; r++) {
    for (let c = 3; c <= 5; c++) {
      if (board[r][c] === target) return [r, c];
    }
  }
  return null;
}

function generalsFacing(board: string[][]): boolean {
  const rk = findGeneral(board, 'red');
  const bk = findGeneral(board, 'blue');
  if (!rk || !bk || rk[1] !== bk[1]) return false;
  const col = rk[1];
  for (let r = bk[0] + 1; r < rk[0]; r++) {
    if (board[r][col] !== '') return false;
  }
  return true;
}

function isInCheck(board: string[][], side: Side): boolean {
  const king = findGeneral(board, side);
  if (!king) return true;
  if (generalsFacing(board)) return true;
  const opp = oppositeSide(side);
  for (let r = 0; r < XIANGQI_ROWS; r++) {
    for (let c = 0; c < XIANGQI_COLS; c++) {
      if (pieceSide(board[r][c]) !== opp) continue;
      const targets = pseudoMovesForPiece(board, r, c);
      if (targets.some(([tr, tc]) => tr === king[0] && tc === king[1])) {
        return true;
      }
    }
  }
  return false;
}

function applyRawMove(board: string[][], r1: number, c1: number, r2: number, c2: number): string[][] {
  const next = board.map((row) => [...row]);
  next[r2][c2] = next[r1][c1];
  next[r1][c1] = '';
  return next;
}

function getAllLegalMoves(board: string[][], side: Side): string[] {
  const moves: string[] = [];
  for (let r = 0; r < XIANGQI_ROWS; r++) {
    for (let c = 0; c < XIANGQI_COLS; c++) {
      if (pieceSide(board[r][c]) !== side) continue;
      for (const [nr, nc] of pseudoMovesForPiece(board, r, c)) {
        const next = applyRawMove(board, r, c, nr, nc);
        if (!isInCheck(next, side)) {
          moves.push(toMoveCode(r, c, nr, nc));
        }
      }
    }
  }
  return moves;
}

function canLegallyCaptureSquare(board: string[][], side: Side, targetR: number, targetC: number): boolean {
  for (let r = 0; r < XIANGQI_ROWS; r++) {
    for (let c = 0; c < XIANGQI_COLS; c++) {
      if (pieceSide(board[r][c]) !== side) continue;
      const targets = pseudoMovesForPiece(board, r, c);
      if (targets.some(([tr, tc]) => tr === targetR && tc === targetC)) {
        const after = applyRawMove(board, r, c, targetR, targetC);
        if (!isInCheck(after, side)) return true;
      }
    }
  }
  return false;
}

function isProtectedAfterCapture(board: string[][], attackerR: number, attackerC: number, targetR: number, targetC: number, defenderSide: Side): boolean {
  const afterCapture = applyRawMove(board, attackerR, attackerC, targetR, targetC);
  return canLegallyCaptureSquare(afterCapture, defenderSide, targetR, targetC);
}

/**
 * 检测本步着法是否构成中国象棋竞赛规则意义上的“真捉”：
 * - 帅/将与兵/卒攻击不计为禁止性长捉（规则允许将帅、兵卒长捉）
 * - 未过河兵/卒不计为被捉目标
 * - 攻击无根子，或以小捉大（如马/炮捉车）且为本步新产生或移子直接发起的合法吃子威胁，记为真捉
 * - 等价有根互换（如车兑有根车）属于“兑”，不记为捉
 */
function detectChasedTargets(
  prevBoard: string[][],
  nextBoard: string[][],
  side: Side,
  movedToR: number,
  movedToC: number,
): string[] {
  const opp = oppositeSide(side);
  const chased = new Set<string>();

  for (let ar = 0; ar < XIANGQI_ROWS; ar++) {
    for (let ac = 0; ac < XIANGQI_COLS; ac++) {
      const attacker = nextBoard[ar][ac];
      if (pieceSide(attacker) !== side) continue;
      const aType = attacker.toLowerCase();
      // 规则：帅/将和兵/卒允许长捉，不构成违例捉子
      if (aType === 'k' || aType === 'p') continue;

      const targets = pseudoMovesForPiece(nextBoard, ar, ac);
      for (const [tr, tc] of targets) {
        const target = nextBoard[tr][tc];
        if (pieceSide(target) !== opp) continue;
        const tType = target.toLowerCase();
        if (tType === 'k') continue; // 捉帅属于将军，由 check 单独统计
        // 未过河兵/卒不算有效被捉子力
        if (tType === 'p') {
          const targetCrossed = opp === 'red' ? tr <= 4 : tr >= 5;
          if (!targetCrossed) continue;
        }

        // 攻击方必须能合法吃掉该目标（不能送将或将帅照面）
        const afterCap = applyRawMove(nextBoard, ar, ac, tr, tc);
        if (isInCheck(afterCap, side)) continue;

        const isProtected = isProtectedAfterCapture(nextBoard, ar, ac, tr, tc, opp);
        const isLowerAttackingHigher = (PIECE_VAL[aType] ?? 0) < (PIECE_VAL[tType] ?? 0);

        // 真捉判定：目标无根，或者小捉大（如马/炮捉车、仕/相捉车马炮）
        if (!isProtected || isLowerAttackingHigher) {
          const isMovedPiece = ar === movedToR && ac === movedToC;
          if (!isMovedPiece) {
            // 仅当此攻击为本步“闪捉”或刚去掉目标根时才计入，避免静止棋子误判
            const hadSamePieceBefore = prevBoard[ar][ac] === attacker && prevBoard[tr][tc] === target;
            if (hadSamePieceBefore) {
              const prevTargets = pseudoMovesForPiece(prevBoard, ar, ac);
              const attackedBefore = prevTargets.some(([pr, pc]) => pr === tr && pc === tc);
              const wasProtectedBefore = attackedBefore
                ? isProtectedAfterCapture(prevBoard, ar, ac, tr, tc, opp)
                : false;
              if (attackedBefore && (isProtected || !wasProtectedBefore)) {
                continue;
              }
            }
          }
          chased.add(`${tType}@${tr},${tc}`);
        }
      }
    }
  }

  return Array.from(chased);
}

/**
 * 检测本步着法后是否形成“叫杀”（若对方停一手，己方下一手即可直接将死）
 */
function isThreateningMate(board: string[][], side: Side): boolean {
  const opp = oppositeSide(side);
  for (let r = 0; r < XIANGQI_ROWS; r++) {
    for (let c = 0; c < XIANGQI_COLS; c++) {
      if (pieceSide(board[r][c]) !== side) continue;
      for (const [nr, nc] of pseudoMovesForPiece(board, r, c)) {
        const after = applyRawMove(board, r, c, nr, nc);
        if (isInCheck(after, side)) continue;
        if (!isInCheck(after, opp)) continue;
        if (getAllLegalMoves(after, opp).length === 0) {
          return true;
        }
      }
    }
  }
  return false;
}

/**
 * 检查双方是否均无进攻子力（仅剩帅/将、仕/士、相/象，无任何车马炮兵卒）
 */
function hasInsufficientMatingMaterial(board: string[][]): boolean {
  for (let r = 0; r < XIANGQI_ROWS; r++) {
    for (let c = 0; c < XIANGQI_COLS; c++) {
      const p = board[r][c];
      if (!p) continue;
      const t = p.toLowerCase();
      if (t === 'r' || t === 'n' || t === 'c' || t === 'p') {
        return false;
      }
    }
  }
  return true;
}

type SideCycleNature =
  | 'perpetual_check'
  | 'perpetual_mate'
  | 'perpetual_check_and_chase'
  | 'perpetual_chase'
  | 'allowed';

function classifySideCycleMoves(moves: XiangqiCycleEntry[]): SideCycleNature {
  if (moves.length === 0) return 'allowed';
  const allChecks = moves.every((m) => m.check);
  if (allChecks) return 'perpetual_check';

  const allCheckOrMate = moves.every((m) => m.check || m.threatMate);
  if (allCheckOrMate && moves.some((m) => m.threatMate)) {
    return 'perpetual_mate';
  }

  const allChases = moves.every((m) => m.chased.length > 0);
  if (allChases) return 'perpetual_chase';

  const allCheckOrChaseOrMate = moves.every((m) => m.check || m.threatMate || m.chased.length > 0);
  if (allCheckOrChaseOrMate && moves.some((m) => m.check) && moves.some((m) => m.chased.length > 0)) {
    return 'perpetual_check_and_chase';
  }

  return 'allowed';
}

const NATURE_CN: Record<SideCycleNature, string> = {
  perpetual_check: '长将',
  perpetual_mate: '长杀/一将一杀',
  perpetual_check_and_chase: '一将一捉',
  perpetual_chase: '长捉',
  allowed: '允许着法',
};

const NATURE_SEVERITY: Record<SideCycleNature, number> = {
  perpetual_check: 4,
  perpetual_mate: 3,
  perpetual_check_and_chase: 2,
  perpetual_chase: 1,
  allowed: 0,
};

interface RepetitionVerdict {
  occurrences: number;
  winner: Side | 'draw' | null;
  reason: string | null;
  redNature: SideCycleNature;
  blueNature: SideCycleNature;
  warning: string | null;
}

function evaluateRepetition(baseKey: string, entries: XiangqiCycleEntry[]): RepetitionVerdict {
  if (entries.length === 0) {
    return {
      occurrences: 1,
      winner: null,
      reason: null,
      redNature: 'allowed',
      blueNature: 'allowed',
      warning: null,
    };
  }
  const latestKey = entries[entries.length - 1].key;
  const occPositions: number[] = [];
  if (baseKey === latestKey) occPositions.push(0);
  for (let i = 0; i < entries.length; i++) {
    if (entries[i].key === latestKey) occPositions.push(i + 1);
  }

  const count = occPositions.length;
  if (count < 2) {
    return {
      occurrences: count,
      winner: null,
      reason: null,
      redNature: 'allowed',
      blueNature: 'allowed',
      warning: null,
    };
  }

  // Analyze the repeating cycle moves
  const cycleStart = count >= 3 ? occPositions[count - 3] : occPositions[count - 2];
  const cycleEnd = occPositions[count - 1];
  const cycleMoves = entries.slice(cycleStart, cycleEnd);
  const redMoves = cycleMoves.filter((m) => m.side === 'red');
  const blueMoves = cycleMoves.filter((m) => m.side === 'blue');
  const redNature = classifySideCycleMoves(redMoves);
  const blueNature = classifySideCycleMoves(blueMoves);
  const redSev = NATURE_SEVERITY[redNature];
  const blueSev = NATURE_SEVERITY[blueNature];

  if (count >= 3) {
    if (redSev > 0 && blueSev === 0) {
      return {
        occurrences: count,
        winner: 'blue',
        reason: `红方${NATURE_CN[redNature]}违例判负`,
        redNature,
        blueNature,
        warning: null,
      };
    }
    if (blueSev > 0 && redSev === 0) {
      return {
        occurrences: count,
        winner: 'red',
        reason: `蓝方${NATURE_CN[blueNature]}违例判负`,
        redNature,
        blueNature,
        warning: null,
      };
    }
    if (redSev > 0 && blueSev > 0) {
      // 规则：长将重于长捉/长杀；双方同级禁止着法不变作和
      if (redNature === 'perpetual_check' && blueNature !== 'perpetual_check') {
        return {
          occurrences: count,
          winner: 'blue',
          reason: `红方长将违例判负（长将重于${NATURE_CN[blueNature]}）`,
          redNature,
          blueNature,
          warning: null,
        };
      }
      if (blueNature === 'perpetual_check' && redNature !== 'perpetual_check') {
        return {
          occurrences: count,
          winner: 'red',
          reason: `蓝方长将违例判负（长将重于${NATURE_CN[redNature]}）`,
          redNature,
          blueNature,
          warning: null,
        };
      }
      return {
        occurrences: count,
        winner: 'draw',
        reason: `双方${NATURE_CN[redNature]}，三次重复不变作和`,
        redNature,
        blueNature,
        warning: null,
      };
    }
    return {
      occurrences: count,
      winner: 'draw',
      reason: '三次重复局面，不变作和',
      redNature,
      blueNature,
      warning: null,
    };
  }

  // count === 2: issue explicit warning before the 3rd repetition!
  let warning: string;
  if (redSev > 0 && blueSev === 0) {
    warning = `裁判警告：当前局面已重复 2 次，红方构成「${NATURE_CN[redNature]}」趋势，第 3 次重复将直接判红方负，红方必须变着！`;
  } else if (blueSev > 0 && redSev === 0) {
    warning = `裁判警告：当前局面已重复 2 次，蓝方构成「${NATURE_CN[blueNature]}」趋势，第 3 次重复将直接判蓝方负，蓝方必须变着！`;
  } else if (redSev > 0 && blueSev > 0) {
    warning = `裁判提醒：当前局面已重复 2 次（红方${NATURE_CN[redNature]} / 蓝方${NATURE_CN[blueNature]}），继续重复到第 3 次将按象棋规则裁决！`;
  } else {
    warning = '裁判提醒：当前局面已重复 2 次，继续死循环重复到第 3 次将判「不变作和」。';
  }

  return {
    occurrences: count,
    winner: null,
    reason: null,
    redNature,
    blueNature,
    warning,
  };
}

function buildCycleEntry(
  prevBoard: string[][],
  nextBoard: string[][],
  side: Side,
  code: string,
  r2: number,
  c2: number,
  oppCheck: boolean,
): XiangqiCycleEntry {
  const nextSide = oppositeSide(side);
  const chased = oppCheck ? [] : detectChasedTargets(prevBoard, nextBoard, side, r2, c2);
  const threatMate = oppCheck ? false : isThreateningMate(nextBoard, side);
  return {
    key: boardPositionKey(nextBoard, nextSide),
    side,
    move: code,
    check: oppCheck,
    threatMate,
    chased,
  };
}

interface MoveRuleRisk {
  losingMoves: { code: string; reason: string }[];
  drawMoves: { code: string; reason: string }[];
  repeat2WarnMoves: { code: string; detail: string }[];
}

function analyzeUpcomingMoveRisks(state: XiangqiState, side: Side, legalActions: string[]): MoveRuleRisk {
  const losingMoves: { code: string; reason: string }[] = [];
  const drawMoves: { code: string; reason: string }[] = [];
  const repeat2WarnMoves: { code: string; detail: string }[] = [];

  const baseKey = state.cycleBaseKey || boardPositionKey(state.board, side);
  const entries = state.cycleEntries ?? [];
  if (entries.length === 0) {
    return { losingMoves, drawMoves, repeat2WarnMoves };
  }

  const seenKeys = new Set<string>([baseKey]);
  for (const e of entries) seenKeys.add(e.key);

  const opp = oppositeSide(side);

  for (const code of legalActions) {
    const parsed = parseMoveCode(code);
    if (!parsed) continue;
    const [r1, c1, r2, c2] = parsed;
    if (state.board[r2][c2] !== '') continue; // Capture breaks any repetition cycle

    const nextBoard = applyRawMove(state.board, r1, c1, r2, c2);
    const nextKey = boardPositionKey(nextBoard, opp);
    const oppCheck = isInCheck(nextBoard, opp);

    if (seenKeys.has(nextKey)) {
      const entry = buildCycleEntry(state.board, nextBoard, side, code, r2, c2, oppCheck);
      const verdict = evaluateRepetition(baseKey, [...entries, entry]);
      if (verdict.occurrences >= 3) {
        if (verdict.winner === opp) {
          losingMoves.push({ code, reason: verdict.reason ?? '长打违例判负' });
        } else if (verdict.winner === 'draw') {
          drawMoves.push({ code, reason: verdict.reason ?? '三次重复不变作和' });
        }
        continue;
      }
      if (verdict.occurrences === 2) {
        // Also look 1 ply ahead: if opponent has a reply that immediately lands on a 3rd repetition where `side` loses!
        const oppReplies = getAllLegalMoves(nextBoard, opp);
        let forcedLossReason: string | null = null;
        for (const reply of oppReplies) {
          const rp = parseMoveCode(reply);
          if (!rp) continue;
          const [rr1, rc1, rr2, rc2] = rp;
          if (nextBoard[rr2][rc2] !== '') continue;
          const afterOpp = applyRawMove(nextBoard, rr1, rc1, rr2, rc2);
          const afterOppKey = boardPositionKey(afterOpp, side);
          if (!seenKeys.has(afterOppKey)) continue;
          const oppGivesCheck = isInCheck(afterOpp, side);
          const oppEntry = buildCycleEntry(nextBoard, afterOpp, opp, reply, rr2, rc2, oppGivesCheck);
          const v2 = evaluateRepetition(baseKey, [...entries, entry, oppEntry]);
          if (v2.occurrences >= 3 && v2.winner === opp) {
            forcedLossReason = v2.reason ?? '长打违例判负';
            break;
          }
        }
        if (forcedLossReason) {
          losingMoves.push({ code, reason: forcedLossReason });
        } else {
          const myNature = side === 'red' ? verdict.redNature : verdict.blueNature;
          repeat2WarnMoves.push({
            code,
            detail: myNature !== 'allowed' ? `重复第2次(${NATURE_CN[myNature]}警告)` : '重复第2次(循环预警)',
          });
        }
      }
    }
  }

  return { losingMoves, drawMoves, repeat2WarnMoves };
}

function evaluateBoard(board: string[][], side: Side): number {
  let score = 0;
  for (let r = 0; r < XIANGQI_ROWS; r++) {
    for (let c = 0; c < XIANGQI_COLS; c++) {
      const p = board[r][c];
      if (!p) continue;
      const s = pieceSide(p)!;
      const t = p.toLowerCase();
      let v = PIECE_VAL[t] ?? 0;
      if (t === 'p') {
        const crossed = s === 'red' ? r <= 4 : r >= 5;
        if (crossed) v += 90;
      }
      if (t === 'n' || t === 'c' || t === 'r') {
        v += (4 - Math.abs(4 - c)) * 8;
      }
      score += s === side ? v : -v;
    }
  }
  return score;
}

const XIANGQI_TAUNTS = [
  '当头炮，马来跳，看你如何招架。',
  '楚河汉界，寸土不让！',
  '小心你的老将，别被抽车了。',
  '一着不慎，满盘皆输。',
  '这步棋暗藏杀机，请细品。',
  '弃子争先，气势如虹！',
];

export const xiangqiPlugin: GamePlugin<XiangqiState, string> = {
  id: 'xiangqi',
  name: '像素中国象棋',
  shortName: '中国象棋',
  turnMode: 'alternating',
  maxTurns: MAX_XIANGQI_TURNS,
  turnTimeoutMs: 60000,
  demoStepDelayMs: 1300,

  initState(): XiangqiState {
    const board = initialBoard();
    return {
      board,
      activeSide: 'red',
      moveCount: 0,
      lastMove: null,
      inCheck: null,
      noCapturePlies: 0,
      cycleBaseKey: boardPositionKey(board, 'red'),
      cycleEntries: [],
      consecutiveChecks: { red: 0, blue: 0 },
      recentMoves: [],
      ruleWarning: null,
    };
  },

  getActiveSide(state: XiangqiState): Side {
    return state.activeSide;
  },

  getLegalActions(state: XiangqiState, side: Side): string[] {
    return getAllLegalMoves(state.board, side);
  },

  serializeForLLM(state: XiangqiState, side: Side, legalActions: string[]): string {
    const header = '  a b c d e f g h i';
    const lines = state.board.map((row, r) => {
      const rank = 9 - r;
      const cells = row.map((p) => (p === '' ? '.' : p)).join(' ');
      return `${rank} ${cells}`;
    });

    const risks = analyzeUpcomingMoveRisks(state, side, legalActions);
    const losingMap = new Map(risks.losingMoves.map((m) => [m.code, m.reason]));
    const drawMap = new Map(risks.drawMoves.map((m) => [m.code, m.reason]));
    const warn2Map = new Map(risks.repeat2WarnMoves.map((m) => [m.code, m.detail]));

    const indexed = legalActions
      .map((code, idx) => {
        const parsed = parseMoveCode(code)!;
        const piece = state.board[parsed[0]][parsed[1]];
        const cap = state.board[parsed[2]][parsed[3]];
        const tag = losingMap.has(code)
          ? `![违例判负:${losingMap.get(code)}]`
          : drawMap.has(code)
            ? `![重复判和]`
            : warn2Map.has(code)
              ? `![${warn2Map.get(code)}]`
              : '';
        return `${idx}:${code}(${PIECE_CN[piece] ?? piece}${cap ? 'x' + (PIECE_CN[cap] ?? cap) : ''})${tag}`;
      })
      .join(', ');

    const ruleAlerts: string[] = [];
    if (state.ruleWarning) {
      ruleAlerts.push(`【当前局面裁判提示】${state.ruleWarning}`);
    }
    if (risks.losingMoves.length > 0) {
      const list = risks.losingMoves.map((m) => `${m.code}(${m.reason})`).join('、');
      ruleAlerts.push(
        `【严重警告 - 必须变着】按中国象棋规则，禁止长将、长杀、长捉、一将一捉！若走以下招法将直接违例判负：${list}。请务必避开这些走法并变着！`,
      );
    }
    if (risks.repeat2WarnMoves.length > 0) {
      const list = risks.repeat2WarnMoves.map((m) => `${m.code}(${m.detail})`).join('、');
      ruleAlerts.push(
        `【重将/循环提醒】以下走法会导致局面第 2 次重复：${list}。若继续循环到第 3 次，长将/长捉方将直接判负，双方闲着则判不变作和，请避免无意义死循环！`,
      );
    }
    if (risks.drawMoves.length > 0) {
      const list = risks.drawMoves.map((m) => m.code).join('、');
      ruleAlerts.push(
        `【和棋提醒】走 ${list} 将触发三次重复「不变作和」（若你占优请变着争胜，若处于劣势可用来求和）。`,
      );
    }
    const myConsecChecks = state.consecutiveChecks?.[side] ?? 0;
    if (myConsecChecks >= 2) {
      ruleAlerts.push(
        `【连将提醒】你已连续将军 ${myConsecChecks} 次，请注意中国象棋禁止长将（重复循环形成长将将直接判负），非连杀请及时变着！`,
      );
    }
    const noCap = state.noCapturePlies ?? 0;
    if (noCap >= 80) {
      ruleAlerts.push(
        `【自然限着提醒】已连续 ${Math.floor(noCap / 2)} 回合未吃子（自然限着 60 回合 = 120 步无吃子将直接判和，将军步不计入，剩余 ${Math.max(0, NATURAL_LIMIT_PLIES - noCap)} 步）。`,
      );
    }

    const recentText =
      state.recentMoves && state.recentMoves.length > 0
        ? `Recent moves: ${state.recentMoves.slice(-10).join(' -> ')}`
        : '';

    return [
      `Game: Chinese Chess (Xiangqi — Official Chinese Rules: 禁止长将/长杀/长捉/一将一捉，三次重复闲着不变作和，60回合无吃子自然限着判和).`,
      `UPPER=RED (bottom), lower=BLUE (top). You are: ${side.toUpperCase()} (${sideCn(side)}). Move #${state.moveCount + 1}. In check: ${state.inCheck ?? 'none'}. No-capture plies: ${noCap}/${NATURAL_LIMIT_PLIES}.`,
      recentText,
      ...ruleAlerts,
      header,
      ...lines.slice(0, 5),
      `  --- Chu River / Han Border ---`,
      ...lines.slice(5),
      `Legal moves (pick a code like h2e2 or index number): ${indexed}`,
      `Reply strictly in JSON: {"action":"h2e2","thought":"brief reasoning","taunt":"short trash talk"}`,
    ]
      .filter(Boolean)
      .join('\n');
  },

  parseAction(raw: string, legalActions: string[]): string | null {
    const clean = raw.trim().toLowerCase();
    const legalSet = new Set(legalActions);
    if (legalSet.has(clean)) return clean;
    if (/^\d+$/.test(clean)) {
      const idx = Number(clean);
      if (idx >= 0 && idx < legalActions.length) return legalActions[idx];
    }
    const m = clean.match(/\b([a-i][0-9][a-i][0-9])\b/);
    if (m && legalSet.has(m[1])) return m[1];
    return null;
  },

  step(state: XiangqiState, actions: Partial<Record<Side, string>>): StepResult<XiangqiState> {
    const side = state.activeSide;
    const action = actions[side];
    if (!action) throw new Error(`Missing Xiangqi action for ${side}`);
    const normCode = action.trim().toLowerCase();
    const parsed = parseMoveCode(normCode);
    if (!parsed) throw new Error(`Invalid Xiangqi move: ${action}`);
    const [r1, c1, r2, c2] = parsed;

    const legal = getAllLegalMoves(state.board, side);
    if (!legal.includes(normCode)) {
      throw new Error(`Illegal Xiangqi move ${action} for ${side}`);
    }

    const piece = state.board[r1][c1];
    const captured = state.board[r2][c2];
    const nextBoard = applyRawMove(state.board, r1, c1, r2, c2);
    const nextSide = oppositeSide(side);
    const oppCheck = isInCheck(nextBoard, nextSide);
    const oppMoves = getAllLegalMoves(nextBoard, nextSide);
    const moveCount = state.moveCount + 1;

    const prevConsec = state.consecutiveChecks ?? { red: 0, blue: 0 };
    const consecutiveChecks: Partial<Record<Side, number>> = {
      ...prevConsec,
      [side]: oppCheck ? (prevConsec[side] ?? 0) + 1 : 0,
    };

    let noCapturePlies = state.noCapturePlies ?? 0;
    let cycleBaseKey = state.cycleBaseKey || boardPositionKey(state.board, side);
    let cycleEntries = state.cycleEntries ? [...state.cycleEntries] : [];

    if (captured !== '') {
      // 吃子后不可能再出现此前局面，重置重复循环历史与自然限着计数
      noCapturePlies = 0;
      cycleBaseKey = boardPositionKey(nextBoard, nextSide);
      cycleEntries = [];
    } else {
      // 官方规则：将军着法不计入自然限着 60 回合无吃子
      if (!oppCheck) {
        noCapturePlies += 1;
      }
      const entry = buildCycleEntry(state.board, nextBoard, side, normCode, r2, c2, oppCheck);
      cycleEntries.push(entry);
    }

    let winner: Side | 'draw' | null = null;
    let winReason: string | undefined;
    let ruleWarning: string | null = null;

    if (captured.toLowerCase() === 'k') {
      winner = side;
      winReason = '斩将夺帅';
    } else if (oppMoves.length === 0) {
      winner = side;
      winReason = oppCheck ? '绝杀将死' : '困毙获胜';
    } else {
      // 1. 重复局面与长将/长杀/长捉/一将一捉裁决（严格对齐中国象棋竞赛规则）
      const rep = evaluateRepetition(cycleBaseKey, cycleEntries);
      if (rep.winner) {
        winner = rep.winner;
        winReason = rep.reason ?? '三次重复裁决';
      } else {
        if (rep.warning) {
          ruleWarning = rep.warning;
        }
        // 2. 双方均无进攻子力直接判和
        if (hasInsufficientMatingMaterial(nextBoard)) {
          winner = 'draw';
          winReason = '双方均无进攻子力判和';
        } else if (noCapturePlies >= NATURAL_LIMIT_PLIES) {
          // 3. 自然限着：连续 60 回合（120 半回合）无吃子判和（将军不计入）
          winner = 'draw';
          winReason = '自然限着（60回合无吃子）判和';
        } else if (moveCount >= MAX_XIANGQI_TURNS) {
          // 4. 极端长局上限判和（真实中国象棋不以单纯子力分判胜）
          winner = 'draw';
          winReason = '长局达到上限判和';
        } else if (!ruleWarning && noCapturePlies >= 100 && noCapturePlies % 10 === 0) {
          ruleWarning = `裁判提醒：已连续 ${Math.floor(noCapturePlies / 2)} 回合未吃子（自然限着 60 回合判和，剩余 ${NATURAL_LIMIT_PLIES - noCapturePlies} 步）。`;
        } else if (!ruleWarning && (consecutiveChecks[side] ?? 0) >= 3) {
          ruleWarning = `裁判提醒：${sideCn(side)}已连续将军 ${consecutiveChecks[side] ?? 0} 次，中国象棋禁止长将，若形成三次重复将直接判负！`;
        }
      }
    }

    const moveNote = `${side === 'red' ? '红' : '蓝'}${PIECE_CN[piece] ?? piece}${normCode}${captured ? `x${PIECE_CN[captured] ?? captured}` : ''}${oppCheck ? '+' : ''}`;
    const recentMoves = [...(state.recentMoves ?? []), moveNote].slice(-12);

    const nextState: XiangqiState = {
      board: nextBoard,
      activeSide: nextSide,
      moveCount,
      lastMove: { from: [r1, c1], to: [r2, c2], piece, captured },
      inCheck: oppCheck ? nextSide : null,
      noCapturePlies,
      cycleBaseKey,
      cycleEntries,
      consecutiveChecks,
      recentMoves,
      ruleWarning: winner ? null : ruleWarning,
    };

    const events = [
      {
        type: captured ? 'capture' : oppCheck ? 'check' : 'move',
        side,
        payload: {
          code: normCode,
          piece: PIECE_CN[piece] ?? piece,
          captured: captured ? PIECE_CN[captured] ?? captured : null,
          check: oppCheck,
        },
      },
      ...(ruleWarning && !winner
        ? [
            {
              type: 'rule_warning',
              side,
              payload: { warning: ruleWarning },
            },
          ]
        : []),
    ];

    return {
      nextState,
      winner,
      winReason,
      events,
    };
  },

  chooseDemoAction(state: XiangqiState, side: Side): BotDecision<string> {
    const legal = getAllLegalMoves(state.board, side);
    if (legal.length === 0) {
      return { action: '', thought: '无子可动。', taunt: '认输了。' };
    }
    const risks = analyzeUpcomingMoveRisks(state, side, legal);
    const losingSet = new Set(risks.losingMoves.map((m) => m.code));
    const warn2Set = new Set(risks.repeat2WarnMoves.map((m) => m.code));
    const drawSet = new Set(risks.drawMoves.map((m) => m.code));

    const opp = oppositeSide(side);
    const myEvalNow = evaluateBoard(state.board, side);
    let bestCode = legal[0];
    let bestScore = -Infinity;
    let bestMeta = { captured: '', check: false, piece: '' };

    for (const code of legal) {
      const [r1, c1, r2, c2] = parseMoveCode(code)!;
      const piece = state.board[r1][c1];
      const captured = state.board[r2][c2];
      const next = applyRawMove(state.board, r1, c1, r2, c2);
      let sc = evaluateBoard(next, side);

      // Strictly avoid losing by perpetual check / chase!
      if (losingSet.has(code)) sc -= 50000;
      else if (warn2Set.has(code)) sc -= 350;
      else if (drawSet.has(code) && myEvalNow > 50) sc -= 300;

      if (captured) sc += (PIECE_VAL[captured.toLowerCase()] ?? 100) * 0.45;
      const check = isInCheck(next, opp);
      if (check) sc += 120;

      // Avoid hanging the moved piece for free
      const oppReplies = getAllLegalMoves(next, opp);
      let recapturedPenalty = 0;
      for (const reply of oppReplies) {
        const [, , tr, tc] = parseMoveCode(reply)!;
        if (tr === r2 && tc === c2) {
          recapturedPenalty = Math.max(recapturedPenalty, (PIECE_VAL[piece.toLowerCase()] ?? 0) * 0.7);
        }
      }
      sc -= recapturedPenalty;
      sc += Math.random() * 25;

      if (sc > bestScore) {
        bestScore = sc;
        bestCode = code;
        bestMeta = { captured, check, piece };
      }
    }

    const pName = PIECE_CN[bestMeta.piece] ?? bestMeta.piece;
    const cName = bestMeta.captured ? PIECE_CN[bestMeta.captured] ?? bestMeta.captured : '';
    const thought = bestMeta.check
      ? `动${pName}走 ${bestCode} 直接将军施压！`
      : cName
        ? `以${pName}吃掉对方${cName}，扩大子力优势。`
        : `稳健调动${pName}至 ${bestCode}，抢占要道。`;
    const taunt = bestMeta.check
      ? '将军！你的老将无路可退！'
      : cName
        ? `你的${cName}我就不客气收下了！`
        : XIANGQI_TAUNTS[state.moveCount % XIANGQI_TAUNTS.length];

    return { action: bestCode, thought, taunt };
  },
};
