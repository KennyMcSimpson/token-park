import type { BotDecision, GamePlugin, Side, StepResult } from '@token-park/shared';

export const XIANGQI_ROWS = 10;
export const XIANGQI_COLS = 9;
const FILES = 'abcdefghi';

export interface XiangqiState {
  board: string[][]; // '' empty; UPPER = red (bottom, rows 5..9); lower = blue (top, rows 0..4)
  activeSide: Side;
  moveCount: number;
  lastMove: { from: [number, number]; to: [number, number]; piece: string; captured: string } | null;
  inCheck: Side | null;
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
  const opp: Side = side === 'red' ? 'blue' : 'red';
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
  maxTurns: 140,
  turnTimeoutMs: 25000,
  demoStepDelayMs: 1300,

  initState(): XiangqiState {
    return {
      board: initialBoard(),
      activeSide: 'red',
      moveCount: 0,
      lastMove: null,
      inCheck: null,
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
    const indexed = legalActions
      .slice(0, 60)
      .map((code, idx) => {
        const parsed = parseMoveCode(code)!;
        const piece = state.board[parsed[0]][parsed[1]];
        const cap = state.board[parsed[2]][parsed[3]];
        return `${idx}:${code}(${PIECE_CN[piece] ?? piece}${cap ? 'x' + (PIECE_CN[cap] ?? cap) : ''})`;
      })
      .join(', ');

    return [
      `Game: Chinese Chess (Xiangqi). UPPER=RED (bottom), lower=BLUE (top).`,
      `You are: ${side.toUpperCase()}. In check: ${state.inCheck ?? 'none'}.`,
      header,
      ...lines.slice(0, 5),
      `  --- Chu River / Han Border ---`,
      ...lines.slice(5),
      `Legal moves (pick a code like h2e2 or index number): ${indexed}`,
      `Reply strictly in JSON: {"action":"h2e2","thought":"brief reasoning","taunt":"short trash talk"}`,
    ].join('\n');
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
    const parsed = parseMoveCode(action);
    if (!parsed) throw new Error(`Invalid Xiangqi move: ${action}`);
    const [r1, c1, r2, c2] = parsed;

    const legal = getAllLegalMoves(state.board, side);
    if (!legal.includes(action.toLowerCase())) {
      throw new Error(`Illegal Xiangqi move ${action} for ${side}`);
    }

    const piece = state.board[r1][c1];
    const captured = state.board[r2][c2];
    const nextBoard = applyRawMove(state.board, r1, c1, r2, c2);
    const nextSide: Side = side === 'red' ? 'blue' : 'red';
    const oppCheck = isInCheck(nextBoard, nextSide);
    const oppMoves = getAllLegalMoves(nextBoard, nextSide);
    const moveCount = state.moveCount + 1;

    let winner: Side | 'draw' | null = null;
    let winReason: string | undefined;

    if (captured.toLowerCase() === 'k') {
      winner = side;
      winReason = '斩将夺帅';
    } else if (oppMoves.length === 0) {
      winner = side;
      winReason = oppCheck ? '绝杀将死' : '困毙获胜';
    } else if (moveCount >= 140) {
      const evalRed = evaluateBoard(nextBoard, 'red');
      if (evalRed >= 250) {
        winner = 'red';
        winReason = '超时子力占优胜';
      } else if (evalRed <= -250) {
        winner = 'blue';
        winReason = '超时子力占优胜';
      } else {
        winner = 'draw';
        winReason = '长局均势和棋';
      }
    }

    const nextState: XiangqiState = {
      board: nextBoard,
      activeSide: nextSide,
      moveCount,
      lastMove: { from: [r1, c1], to: [r2, c2], piece, captured },
      inCheck: oppCheck ? nextSide : null,
    };

    return {
      nextState,
      winner,
      winReason,
      events: [
        {
          type: captured ? 'capture' : oppCheck ? 'check' : 'move',
          side,
          payload: {
            code: action,
            piece: PIECE_CN[piece] ?? piece,
            captured: captured ? PIECE_CN[captured] ?? captured : null,
            check: oppCheck,
          },
        },
      ],
    };
  },

  chooseDemoAction(state: XiangqiState, side: Side): BotDecision<string> {
    const legal = getAllLegalMoves(state.board, side);
    if (legal.length === 0) {
      return { action: '', thought: '无子可动。', taunt: '认输了。' };
    }
    const opp: Side = side === 'red' ? 'blue' : 'red';
    let bestCode = legal[0];
    let bestScore = -Infinity;
    let bestMeta = { captured: '', check: false, piece: '' };

    for (const code of legal) {
      const [r1, c1, r2, c2] = parseMoveCode(code)!;
      const piece = state.board[r1][c1];
      const captured = state.board[r2][c2];
      const next = applyRawMove(state.board, r1, c1, r2, c2);
      let sc = evaluateBoard(next, side);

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
