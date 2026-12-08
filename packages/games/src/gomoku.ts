import type { BotDecision, GamePlugin, Side, StepResult } from '@token-park/shared';

export const GOMOKU_SIZE = 15;
const COLS = 'ABCDEFGHIJKLMNO';

export interface GomokuState {
  size: number;
  board: number[][]; // 0 = empty, 1 = red, 2 = blue
  activeSide: Side;
  moveCount: number;
  lastMove: [number, number] | null;
  winningLine: [number, number][] | null;
}

function coordToLabel(r: number, c: number): string {
  return `${COLS[c]}${GOMOKU_SIZE - r}`;
}

function labelToCoord(label: string): [number, number] | null {
  const clean = label.trim().toUpperCase();
  const match = /^([A-O])(1[0-5]|[1-9])$/.exec(clean);
  if (match) {
    const c = COLS.indexOf(match[1]);
    const r = GOMOKU_SIZE - Number(match[2]);
    if (r >= 0 && r < GOMOKU_SIZE && c >= 0 && c < GOMOKU_SIZE) return [r, c];
  }
  const pair = /^(\d{1,2})\s*[,:\s]\s*(\d{1,2})$/.exec(clean);
  if (pair) {
    const r = Number(pair[1]);
    const c = Number(pair[2]);
    if (r >= 0 && r < GOMOKU_SIZE && c >= 0 && c < GOMOKU_SIZE) return [r, c];
  }
  return null;
}

function checkWin(board: number[][], r: number, c: number, stone: number): [number, number][] | null {
  const dirs: [number, number][] = [
    [0, 1],
    [1, 0],
    [1, 1],
    [1, -1],
  ];
  for (const [dr, dc] of dirs) {
    const line: [number, number][] = [[r, c]];
    for (let step = 1; step < 5; step++) {
      const nr = r + dr * step;
      const nc = c + dc * step;
      if (nr < 0 || nr >= GOMOKU_SIZE || nc < 0 || nc >= GOMOKU_SIZE || board[nr][nc] !== stone) break;
      line.push([nr, nc]);
    }
    for (let step = 1; step < 5; step++) {
      const nr = r - dr * step;
      const nc = c - dc * step;
      if (nr < 0 || nr >= GOMOKU_SIZE || nc < 0 || nc >= GOMOKU_SIZE || board[nr][nc] !== stone) break;
      line.unshift([nr, nc]);
    }
    if (line.length >= 5) return line;
  }
  return null;
}

function scoreLine(board: number[][], r: number, c: number, stone: number): number {
  const dirs: [number, number][] = [
    [0, 1],
    [1, 0],
    [1, 1],
    [1, -1],
  ];
  let total = 0;
  for (const [dr, dc] of dirs) {
    let count = 1;
    let openEnds = 0;
    for (let sign of [1, -1]) {
      let step = 1;
      while (true) {
        const nr = r + dr * step * sign;
        const nc = c + dc * step * sign;
        if (nr < 0 || nr >= GOMOKU_SIZE || nc < 0 || nc >= GOMOKU_SIZE) break;
        if (board[nr][nc] === stone) {
          count++;
          step++;
        } else {
          if (board[nr][nc] === 0) openEnds++;
          break;
        }
      }
    }
    if (count >= 5) total += 100000;
    else if (count === 4 && openEnds === 2) total += 15000;
    else if (count === 4 && openEnds === 1) total += 3000;
    else if (count === 3 && openEnds === 2) total += 1800;
    else if (count === 3 && openEnds === 1) total += 260;
    else if (count === 2 && openEnds === 2) total += 140;
    else if (count === 2 && openEnds === 1) total += 30;
    else total += 5;
  }
  return total;
}

const GOMOKU_TAUNTS = [
  '天元既定，四面楚歌。',
  '这步棋你打算怎么拆？',
  '落子无悔，稳稳拿捏。',
  '别光看局部，大局已定。',
  '先手在握，步步紧逼。',
  '这一手妙不妙？',
];

export const gomokuPlugin: GamePlugin<GomokuState, string> = {
  id: 'gomoku',
  name: '像素五子棋',
  shortName: '五子棋',
  turnMode: 'alternating',
  maxTurns: 180,
  turnTimeoutMs: 60000,
  demoStepDelayMs: 1200,

  initState(): GomokuState {
    return {
      size: GOMOKU_SIZE,
      board: Array.from({ length: GOMOKU_SIZE }, () => Array<number>(GOMOKU_SIZE).fill(0)),
      activeSide: 'red',
      moveCount: 0,
      lastMove: null,
      winningLine: null,
    };
  },

  getActiveSide(state: GomokuState): Side {
    return state.activeSide;
  },

  getLegalActions(state: GomokuState): string[] {
    const moves: string[] = [];
    for (let r = 0; r < state.size; r++) {
      for (let c = 0; c < state.size; c++) {
        if (state.board[r][c] === 0) moves.push(coordToLabel(r, c));
      }
    }
    return moves;
  },

  serializeForLLM(state: GomokuState, side: Side): string {
    const header = '   ' + COLS.split('').join(' ');
    const rows = state.board.map((row, r) => {
      const rowNum = String(GOMOKU_SIZE - r).padStart(2, ' ');
      const cells = row.map((cell) => (cell === 0 ? '.' : cell === 1 ? 'R' : 'B')).join(' ');
      return `${rowNum} ${cells}`;
    });
    const last = state.lastMove ? coordToLabel(state.lastMove[0], state.lastMove[1]) : 'None';
    return [
      `Game: Gomoku (15x15). Five in a row wins.`,
      `You are: ${side.toUpperCase()} (${side === 'red' ? 'R' : 'B'}). Last move: ${last}.`,
      header,
      ...rows,
      `Reply strictly in JSON: {"action":"H8","thought":"brief reasoning","taunt":"short trash talk"}`,
    ].join('\n');
  },

  parseAction(raw: string, legalActions: string[]): string | null {
    const legalSet = new Set(legalActions);
    const trimmed = raw.trim().toUpperCase();
    if (legalSet.has(trimmed)) return trimmed;
    const coord = labelToCoord(trimmed);
    if (coord) {
      const lbl = coordToLabel(coord[0], coord[1]);
      if (legalSet.has(lbl)) return lbl;
    }
    const tokenMatch = trimmed.match(/\b([A-O](?:1[0-5]|[1-9]))\b/);
    if (tokenMatch && legalSet.has(tokenMatch[1])) return tokenMatch[1];
    return null;
  },

  step(state: GomokuState, actions: Partial<Record<Side, string>>): StepResult<GomokuState> {
    const side = state.activeSide;
    const action = actions[side];
    if (!action) {
      throw new Error(`Missing action for ${side}`);
    }
    const coord = labelToCoord(action);
    if (!coord) throw new Error(`Invalid Gomoku coordinate: ${action}`);
    const [r, c] = coord;
    if (state.board[r][c] !== 0) throw new Error(`Cell already occupied: ${action}`);

    const nextBoard = state.board.map((row) => [...row]);
    const stone = side === 'red' ? 1 : 2;
    nextBoard[r][c] = stone;

    const winningLine = checkWin(nextBoard, r, c, stone);
    const moveCount = state.moveCount + 1;
    const isBoardFull = moveCount >= GOMOKU_SIZE * GOMOKU_SIZE;
    const nextSide: Side = side === 'red' ? 'blue' : 'red';

    const nextState: GomokuState = {
      size: state.size,
      board: nextBoard,
      activeSide: nextSide,
      moveCount,
      lastMove: [r, c],
      winningLine,
    };

    return {
      nextState,
      winner: winningLine ? side : isBoardFull ? 'draw' : null,
      winReason: winningLine ? '五子连珠' : isBoardFull ? '棋盘下满和棋' : undefined,
      events: [{ type: 'place_stone', side, payload: { r, c, label: action, win: Boolean(winningLine) } }],
    };
  },

  chooseDemoAction(state: GomokuState, side: Side): BotDecision<string> {
    if (state.moveCount === 0) {
      return {
        action: 'H8',
        thought: '先占天元中心点，辐射四方。',
        taunt: '先手落天元，请赐教。',
      };
    }
    const myStone = side === 'red' ? 1 : 2;
    const oppStone = side === 'red' ? 2 : 1;

    const candidates: { r: number; c: number; score: number }[] = [];
    for (let r = 0; r < GOMOKU_SIZE; r++) {
      for (let c = 0; c < GOMOKU_SIZE; c++) {
        if (state.board[r][c] !== 0) continue;
        let near = false;
        for (let dr = -2; dr <= 2 && !near; dr++) {
          for (let dc = -2; dc <= 2 && !near; dc++) {
            const nr = r + dr;
            const nc = c + dc;
            if (nr >= 0 && nr < GOMOKU_SIZE && nc >= 0 && nc < GOMOKU_SIZE && state.board[nr][nc] !== 0) {
              near = true;
            }
          }
        }
        if (!near) continue;
        const atk = scoreLine(state.board, r, c, myStone);
        const def = scoreLine(state.board, r, c, oppStone) * 0.94;
        const centerBias = 14 - (Math.abs(r - 7) + Math.abs(c - 7));
        const jitter = Math.random() * 18;
        candidates.push({ r, c, score: atk + def + centerBias + jitter });
      }
    }

    candidates.sort((a, b) => b.score - a.score);
    const best = candidates[0] ?? { r: 7, c: 7, score: 0 };
    const label = coordToLabel(best.r, best.c);

    let thought = `评估落点 ${label}，兼顾进攻与防守。`;
    if (best.score >= 90000) thought = `落子 ${label} 直接形成五连绝杀！`;
    else if (best.score >= 12000) thought = `封堵或制造活四关键点 ${label}。`;

    const taunt =
      best.score >= 90000
        ? '将军！五子连珠收官！'
        : GOMOKU_TAUNTS[state.moveCount % GOMOKU_TAUNTS.length];

    return { action: label, thought, taunt };
  },
};
