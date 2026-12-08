import test from 'node:test';
import assert from 'node:assert/strict';
import { mulberry32 } from '../js/rng.js';
import { sampleParams, validateParams, describeParams } from '../js/schema.js';
import {
  initGame, legalActions, applyAction, undoAction, playableStart, goalReached, cloneState,
  MAX_PLY, coord, decodeAction,
} from '../js/game.js';
import { playGame, DEFAULT_WEIGHTS, matchupStats, runMatchup } from '../js/bots.js';
import { scoreStats, passesFilters, THRESHOLDS } from '../js/scoring.js';

function baseParams(over = {}) {
  return {
    size: 5, dirs: 4, move: 'step', capture: 'replace', goal: 'eliminate',
    start: 'back', pieces: 3, placements: 0, placeZone: 'ownHalf', lineK: 0, zoneK: 0,
    ...over,
  };
}

function boardState(p, entries) {
  const st = initGame(p);
  st.cells.fill(0);
  st.counts = [0, 0];
  for (const [r, c, v] of entries) {
    st.cells[r * p.size + c] = v;
    st.counts[v - 1]++;
  }
  return st;
}

test('sampling produces structurally valid and playable rule sets', () => {
  const rng = mulberry32(123);
  let valid = 0;
  let playable = 0;
  for (let i = 0; i < 400; i++) {
    const p = sampleParams(rng);
    if (!p) continue;
    valid++;
    const v = validateParams(p);
    assert.equal(v.ok, true, v.reason);
    assert.ok(describeParams(p).formula.length > 0);
    if (playableStart(p).ok) playable++;
  }
  assert.ok(valid > 300, `valid=${valid}`);
  assert.ok(playable > valid * 0.6, `playable=${playable}/${valid}`);
});

test('start positions are 180-degree symmetric between players', () => {
  const rng = mulberry32(9);
  for (let i = 0; i < 60; i++) {
    const p = sampleParams(rng);
    if (!p) continue;
    const st = initGame(p);
    const n = p.size;
    for (let idx = 0; idx < st.cells.length; idx++) {
      const mirrored = n * n - 1 - idx;
      if (st.cells[idx] !== 0) {
        assert.notEqual(st.cells[mirrored], 0);
      }
    }
    assert.equal(st.counts[0], st.counts[1]);
  }
});

test('apply/undo restores the exact state', () => {
  const rng = mulberry32(77);
  for (let i = 0; i < 120; i++) {
    const p = sampleParams(rng);
    if (!p) continue;
    const play = playableStart(p);
    if (!play.ok) continue;
    const st = play.state;
    for (let step = 0; step < 25; step++) {
      const actions = legalActions(st, p);
      if (!actions.length || st.winner !== -1) break;
      const before = cloneState(st);
      const code = actions[Math.floor(rng() * actions.length)];
      const u = applyAction(st, p, code);
      undoAction(st, p, u);
      assert.deepEqual([...st.cells], [...before.cells]);
      assert.deepEqual(st.counts, before.counts);
      assert.deepEqual(st.placementsLeft, before.placementsLeft);
      assert.equal(st.turn, before.turn);
      assert.equal(st.ply, before.ply);
      assert.equal(st.winner, before.winner);
    }
  }
});

test('random and greedy games terminate and respect the cap', () => {
  const rng = mulberry32(5);
  for (let i = 0; i < 40; i++) {
    const p = sampleParams(rng);
    if (!p) continue;
    const play = playableStart(p);
    if (!play.ok) continue;
    const g = playGame(p, [{ type: 'greedy', weights: DEFAULT_WEIGHTS }, { type: 'random' }], i);
    assert.ok(g.plies <= MAX_PLY);
    assert.equal(g.actions.length, g.plies);
    assert.ok([0, 1, 2].includes(g.winner));
  }
});

test('reach, line, zone and eliminate goals are detected', () => {
  const reach = baseParams({ goal: 'reach', capture: 'none', start: 'corners' });
  let st = boardState(reach, [[4, 0, 1], [0, 0, 2]]);
  assert.equal(goalReached(st, reach, 0), true);

  const line = baseParams({ goal: 'line', lineK: 3, capture: 'none', start: 'corners' });
  st = boardState(line, [[2, 1, 1], [2, 2, 1], [2, 3, 1], [0, 0, 2]]);
  assert.equal(goalReached(st, line, 0), true);

  const zone = baseParams({ goal: 'zone', zoneK: 3, capture: 'none', start: 'corners' });
  st = boardState(zone, [[1, 1, 1], [1, 2, 1], [2, 1, 1], [0, 0, 2]]);
  assert.equal(goalReached(st, zone, 0), true);

  const elim = baseParams({ goal: 'eliminate' });
  st = boardState(elim, [[0, 0, 1]]);
  assert.equal(goalReached(st, elim, 0), true);
});

test('replace capture removes the target and undo restores it', () => {
  const p = baseParams({ capture: 'replace', goal: 'eliminate' });
  const st = boardState(p, [[0, 0, 1], [0, 1, 2], [4, 4, 2]]);
  const code = 0 * 100 + 1;
  const u = applyAction(st, p, code);
  assert.equal(st.cells[1], 1);
  assert.equal(st.counts[1], 1);
  assert.deepEqual(u.caps, [[1, 2]]);
  undoAction(st, p, u);
  assert.equal(st.cells[1], 2);
  assert.deepEqual(st.counts, [1, 2]);
});

test('jump capture removes the jumped piece', () => {
  const p = baseParams({ capture: 'jump', goal: 'eliminate' });
  const st = boardState(p, [[2, 2, 1], [2, 3, 2], [0, 0, 2]]);
  const code = 10000 + (2 * 5 + 2) * 100 + (2 * 5 + 4);
  applyAction(st, p, code);
  assert.equal(st.cells[2 * 5 + 3], 0);
  assert.equal(st.counts[1], 1);
  assert.equal(st.cells[2 * 5 + 4], 1);
});

test('custodian capture flanks and removes an enemy', () => {
  const p = baseParams({ capture: 'custodian', goal: 'eliminate' });
  const st = boardState(p, [[2, 0, 1], [2, 1, 2], [2, 3, 1], [0, 0, 2]]);
  const u = applyAction(st, p, (2 * 5 + 3) * 100 + (2 * 5 + 2));
  assert.equal(st.cells[2 * 5 + 1], 0);
  assert.equal(st.counts[1], 1);
  undoAction(st, p, u);
  assert.equal(st.cells[2 * 5 + 1], 2);
});

test('placement increments material, spends the resource, and undoes', () => {
  const p = baseParams({ placements: 1, placeZone: 'any', goal: 'zone', zoneK: 3 });
  const st = boardState(p, [[0, 0, 1], [4, 4, 2]]);
  const code = 20000 + (2 * 5 + 2);
  const u = applyAction(st, p, code);
  assert.equal(st.cells[2 * 5 + 2], 1);
  assert.equal(st.counts[0], 2);
  assert.equal(st.placementsLeft[0], 0);
  undoAction(st, p, u);
  assert.equal(st.cells[2 * 5 + 2], 0);
  assert.equal(st.placementsLeft[0], 1);
});

test('matchup and score statistics stay in range', () => {
  const p = baseParams({ goal: 'reach', capture: 'none', start: 'back', pieces: 3 });
  const games = runMatchup(p, { type: 'greedy', weights: DEFAULT_WEIGHTS }, { type: 'random' }, [1, 2, 3]);
  const m = matchupStats(games);
  assert.equal(m.games, 6);
  assert.ok(m.aRate >= 0 && m.aRate <= 1);
  const stats = {
    termRate: 1, drawRate: 0.05, firstWinRate: 0.5, maxSeatRate: 0.55,
    greedyRate: 0.7, branchMedian: 8, meanLen: 40, tension: 0.5, openingDiversity: 0.6,
  };
  const s = scoreStats(stats);
  assert.ok(s.score > 0 && s.score <= 1);
  assert.equal(passesFilters(stats, THRESHOLDS).ok, true);
  assert.equal(passesFilters({ ...stats, termRate: 0.5 }, THRESHOLDS).ok, false);
});
