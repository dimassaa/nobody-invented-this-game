import test from 'node:test';
import assert from 'node:assert/strict';
import { runPipeline } from '../js/search.js';

test('pipeline is deterministic for a fixed seed', () => {
  const opts = {
    seed: 21,
    generated: 30,
    screenTop: 6,
    deepTop: 2,
    evolveTop: 1,
    mutateTop: 1,
    childrenPerRule: 1,
    finalTop: 1,
    finalSeeds: 2,
    screenSeeds: 1,
    deepSeeds: 2,
  };
  const a = runPipeline(opts);
  const b = runPipeline(opts);
  assert.equal(a.winner.name, b.winner.name);
  assert.deepEqual(a.winner.params, b.winner.params);
  assert.equal(a.winner.score, b.winner.score);
  assert.equal(a.population.gamesPlayed, b.population.gamesPlayed);
});

test('pipeline produces a winner, stats, family counts and replays', () => {
  const result = runPipeline({
    seed: 13,
    generated: 40,
    screenTop: 8,
    deepTop: 3,
    evolveTop: 2,
    mutateTop: 1,
    childrenPerRule: 1,
    finalTop: 2,
    finalSeeds: 2,
    screenSeeds: 1,
    deepSeeds: 2,
  });
  assert.ok(result.winner, 'must have a winner');
  assert.ok(result.winner.score >= 0 && result.winner.score <= 1);
  assert.ok(result.winner.rules.formula.length > 0);
  assert.ok(result.winner.replays.length >= 1);
  assert.ok(result.winner.replays[0].actions.length > 0);
  assert.ok(result.winner.strategy.matchups.length === 4);
  assert.ok(result.population.gamesPlayed > 0);
  assert.ok(result.population.family);
  assert.ok(Object.keys(result.population.family.goal).length > 0);
  assert.ok(result.finalists.length <= 4);
  assert.equal(typeof result.meta.calibrated, 'boolean');
  for (const f of result.finalists) {
    assert.ok(f.score >= 0 && f.score <= 1);
    assert.ok(Array.isArray(f.filters.reasons));
  }
});
