import { describe, expect, it } from 'vitest';
import { gomokuPlugin, xiangqiPlugin, kofPlugin } from '../src/index.js';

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

describe('KOF Plugin', () => {
  it('resolves guard counter against light, throw guard-break, and clash', () => {
    let state = kofPlugin.initState();
    state.red.pos = 4;
    state.blue.pos = 5;
    const res1 = kofPlugin.step(state, { red: 'LIGHT', blue: 'GUARD' });
    expect(res1.nextState.red.hp).toBe(88);
    expect(res1.nextState.blue.hp).toBe(100);

    const res2 = kofPlugin.step(res1.nextState, { red: 'THROW', blue: 'GUARD' });
    expect(res2.nextState.blue.hp).toBe(80);

    // Fireball clash at distance >= 2
    const clashState = kofPlugin.initState();
    const res3 = kofPlugin.step(clashState, { red: 'FIREBALL', blue: 'FIREBALL' });
    expect(res3.nextState.red.hp).toBe(100);
    expect(res3.nextState.blue.hp).toBe(100);
    expect(res3.nextState.lastSummary?.callout).toBe('CLASH!');
  });

  it('runs demo bot until KO or turn limit', () => {
    let state = kofPlugin.initState();
    let winner = null;
    for (let i = 0; i < 30; i++) {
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
