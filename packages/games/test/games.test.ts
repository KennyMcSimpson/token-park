import { describe, expect, it } from 'vitest';
import { gomokuPlugin, xiangqiPlugin, kofPlugin, tankPlugin } from '../src/index.js';

describe('Gomoku Plugin', () => {
  it('detects 5-in-a-row win cleanly', () => {
    let state = gomokuPlugin.initState();
    const redMoves = ['H8', 'I8', 'J8', 'K8', 'L8'];
    const blueMoves = ['H9', 'I9', 'J9', 'K9'];
    let winner = null;
    for (let i = 0; i < 5; i++) {
      const r1 = gomokuPlugin.step(state, { red: redMoves[i] });
      state = r1.nextState;
      if (r1.winner) {
        winner = r1.winner;
        break;
      }
      const r2 = gomokuPlugin.step(state, { blue: blueMoves[i] });
      state = r2.nextState;
    }
    expect(winner).toBe('red');
    expect(state.winningLine?.length).toBe(5);
  });

  it('parses flexible coordinate formats', () => {
    const state = gomokuPlugin.initState();
    const legal = gomokuPlugin.getLegalActions(state, 'red');
    expect(gomokuPlugin.parseAction('h8', legal)).toBe('H8');
    expect(gomokuPlugin.parseAction('I choose K10!', legal)).toBe('K10');
  });
});

describe('Xiangqi Plugin', () => {
  it('generates standard 44 opening moves for Red', () => {
    const state = xiangqiPlugin.initState();
    const legal = xiangqiPlugin.getLegalActions(state, 'red');
    expect(legal.length).toBe(44);
    expect(legal).toContain('h2e2'); // 炮二平五
    expect(legal).toContain('h0g2'); // 马二进三
  });

  it('plays valid multi-turn demo sequence without illegal moves', () => {
    let state = xiangqiPlugin.initState();
    for (let i = 0; i < 20; i++) {
      const side = xiangqiPlugin.getActiveSide(state);
      const decision = xiangqiPlugin.chooseDemoAction(state, side);
      const res = xiangqiPlugin.step(state, { [side]: decision.action });
      state = res.nextState;
      if (res.winner) break;
    }
    expect(state.moveCount).toBeGreaterThan(0);
  });
});

describe('KOF Plugin (3-Beat Combos)', () => {
  it('executes 3-beat combo plans, counter, throw, and clash', () => {
    let state = kofPlugin.initState();
    state.red.pos = 4;
    state.blue.pos = 5;
    const res1 = kofPlugin.step(state, { red: 'LIGHT,THROW,GUARD', blue: 'GUARD,GUARD,GUARD' });
    expect(res1.nextState.lastBeats.length).toBe(3);
    expect(res1.nextState.red.hp).toBe(90); // Beat 0 light countered (-10)
    expect(res1.nextState.blue.hp).toBe(84); // Beat 1 throw breaks guard (-16)

    const clashState = kofPlugin.initState();
    const res2 = kofPlugin.step(clashState, { red: 'FIREBALL,GUARD,GUARD', blue: 'FIREBALL,GUARD,GUARD' });
    expect(res2.nextState.lastBeats[0].callout).toBe('CLASH!');
  });

  it('runs demo bot until KO or turn limit', () => {
    let state = kofPlugin.initState();
    let winner = null;
    for (let i = 0; i < 18; i++) {
      const red = kofPlugin.chooseDemoAction(state, 'red');
      const blue = kofPlugin.chooseDemoAction(state, 'blue');
      const res = kofPlugin.step(state, { red: red.action, blue: blue.action });
      state = res.nextState;
      if (res.winner) {
        winner = res.winner;
        break;
      }
    }
    expect(winner).not.toBeNull();
  });
});

describe('Tank Battle Plugin (1v1 & 1v1v1)', () => {
  it('supports both 2-player and 3-player FFA starts', () => {
    const s2 = tankPlugin.initState(['red', 'blue']);
    expect(s2.activeSides).toEqual(['red', 'blue']);
    expect(s2.tanks.green).toBeUndefined();

    const s3 = tankPlugin.initState(['red', 'blue', 'green']);
    expect(s3.activeSides).toEqual(['red', 'blue', 'green']);
    expect(s3.tanks.green?.alive).toBe(true);
  });

  it('destroys brick walls and damages enemy tanks over 3-beat plans', () => {
    const state = tankPlugin.initState(['red', 'blue', 'green']);
    // Clear line of fire between red and blue on randomized map
    for (let c = 4; c <= 7; c++) state.board[7][c] = 0;
    state.tanks.red!.r = 7;
    state.tanks.red!.c = 4;
    state.tanks.red!.dir = 'RIGHT';
    state.tanks.blue!.r = 7;
    state.tanks.blue!.c = 7;
    const res = tankPlugin.step(state, {
      red: 'FIRE,WAIT,WAIT',
      blue: 'WAIT,WAIT,WAIT',
      green: 'WAIT,WAIT,WAIT',
    });
    expect(res.nextState.tanks.blue!.hp).toBe(2);
    expect(res.nextState.lastBeats.length).toBe(3);
  });

  it('generates randomized maps with clear spawn zones', () => {
    const m1 = JSON.stringify(tankPlugin.initState(['red', 'blue', 'green']).board);
    const m2 = JSON.stringify(tankPlugin.initState(['red', 'blue', 'green']).board);
    const m3 = JSON.stringify(tankPlugin.initState(['red', 'blue', 'green']).board);
    expect(new Set([m1, m2, m3]).size).toBeGreaterThan(1);
  });
});
