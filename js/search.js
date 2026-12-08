import { sampleParams, mutateParams, paramsKey, describeParams } from './schema.js';
import { playableStart, decodeAction, coord } from './game.js';
import { mulberry32, hashInt, clamp } from './rng.js';
import {
  DEFAULT_WEIGHTS, playGame, runMatchup, matchupStats, seatStats, tensionOf,
  evolvePolicies, weightLabel, actionCategory,
} from './bots.js';
import {
  THRESHOLDS, calibrateThresholds, passesFilters, scoreStats, histogram, makeTips,
} from './scoring.js';
import { makeName } from './names.js';

export const PIPELINE_DEFAULTS = {
  generated: 2600,
  screenTop: 360,
  deepTop: 48,
  evolveTop: 24,
  mutateTop: 6,
  childrenPerRule: 2,
  finalTop: 8,
  finalists: 5,
  screenSeeds: 4,
  deepSeeds: 8,
  finalSeeds: 10,
};

const seeds = (n, offset = 0) => Array.from({ length: n }, (_, i) => offset + i);
const greedy = (w = DEFAULT_WEIGHTS) => ({ type: 'greedy', weights: w });
const random = { type: 'random' };
const negamax = (w = DEFAULT_WEIGHTS) => ({ type: 'negamax', weights: w, depth: 2 });

function mean(xs) {
  return xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : 0;
}

function median(xs) {
  if (!xs.length) return 0;
  const s = xs.slice().sort((a, b) => a - b);
  return s[Math.floor(s.length / 2)];
}

function lengthComponent(len) {
  return len < 20 ? clamp((len - 10) / 10, 0, 1) : len <= 140 ? 1 : Math.exp(-Math.pow((len - 140) / 50, 2));
}

function branchComponent(b) {
  return b < 3 ? 0 : b > 30 ? clamp(1 - (b - 30) / 40, 0, 0.5) : clamp((b - 3) / 10, 0, 1);
}

function basicStats(games, seatGames) {
  const seat = seatStats(seatGames);
  const draws = games.filter((g) => g.winner === 0).length;
  const branches = [];
  for (const g of games) for (const b of g.branches) branches.push(b);
  return {
    games: games.length,
    nSeat: seatGames.length,
    termRate: games.length ? 1 - draws / games.length : 0,
    drawRate: games.length ? draws / games.length : 1,
    meanLen: mean(games.map((g) => g.plies)),
    medLen: median(games.map((g) => g.plies)),
    branchMedian: median(branches),
    branchMean: mean(branches),
    firstWinRate: seat.firstWinRate,
    maxSeatRate: seat.maxSeatRate,
    p0Wins: seat.p0Wins,
    p1Wins: seat.p1Wins,
    seatDraws: seat.draws,
  };
}

function shannon(counts) {
  const total = counts.reduce((a, b) => a + b, 0);
  if (!total) return 0;
  let h = 0;
  for (const c of counts) {
    if (!c) continue;
    const p = c / total;
    h -= p * Math.log2(p);
  }
  return h;
}

function firstMoveTargets(games) {
  const counts = new Map();
  for (const g of games) {
    if (g.aSeat !== 0 || !g.actions.length) continue;
    const { to } = decodeAction(g.actions[0]);
    counts.set(to, (counts.get(to) || 0) + 1);
  }
  return counts;
}

function firstMoveDiversity(p, games) {
  const counts = firstMoveTargets(games);
  const total = [...counts.values()].reduce((a, b) => a + b, 0);
  if (!total) return 0.5;
  const denom = Math.log2(Math.max(2, Math.min(8, total, p.size * p.size)));
  return clamp(shannon([...counts.values()]) / denom, 0, 1);
}

function firstMovesHeat(p, games) {
  const out = {};
  for (const g of games) {
    if (g.aSeat !== 0 || !g.actions.length) continue;
    const { to } = decodeAction(g.actions[0]);
    const key = coord(to, p.size);
    if (!out[key]) out[key] = { n: 0, wins: 0 };
    out[key].n++;
    if (g.winner === 1) out[key].wins++;
  }
  return out;
}

function heroAggregate(games) {
  const out = {
    winGames: 0, lossGames: 0, drawGames: 0,
    winCaps: 0, lossCaps: 0, winPlaces: 0, lossPlaces: 0,
    categories: {
      quiet: { wins: 0, losses: 0 },
      capture: { wins: 0, losses: 0 },
      place: { wins: 0, losses: 0 },
    },
  };
  for (const g of games) {
    if (g.winner === 0) {
      out.drawGames++;
      continue;
    }
    const heroP0 = g.aSeat === 0;
    const won = (g.winner === 1) === heroP0;
    let caps = 0;
    let places = 0;
    for (let i = 0; i < g.actions.length; i++) {
      const cat = actionCategory(g.actions[i], g.caps[i]);
      out.categories[cat][won ? 'wins' : 'losses']++;
      caps += g.caps[i];
      places += g.places[i];
    }
    if (won) {
      out.winGames++;
      out.winCaps += caps;
      out.winPlaces += places;
    } else {
      out.lossGames++;
      out.lossCaps += caps;
      out.lossPlaces += places;
    }
  }
  return out;
}

function replayFrom(g, label) {
  return {
    label,
    seed: g.seed,
    aSeat: g.aSeat,
    winner: g.winner,
    plies: g.plies,
    actions: g.actions,
    caps: g.caps,
    places: g.places,
  };
}

function pickReplays(games) {
  const out = [];
  const add = (source, seat, label) => {
    const g = source.find((x) => x.aSeat === seat);
    if (g && !out.some((r) => r.seed === g.seed && r.aSeat === g.aSeat)) out.push(replayFrom(g, label));
  };
  add(games.er, 0, 'Эволюция × случайный · 1-е место');
  add(games.er, 1, 'Случайный × эволюция · 2-е место');
  add(games.eg, 1, 'Эволюция × жадный');
  add(games.gg, 0, 'Жадный × жадный');
  return out;
}

function makeStrategy(p, weights, parts) {
  const seat = seatStats([...parts.gg, ...parts.ee]);
  const erRate = matchupStats(parts.er).aRate;
  const egRate = matchupStats(parts.eg).aRate;
  const negRate = matchupStats(parts.neg).aRate;
  const grRate = matchupStats(parts.gr).aRate;
  const hero = heroAggregate([...parts.er, ...parts.eg, ...parts.ee]);
  const firstMoves = firstMovesHeat(p, [...parts.er, ...parts.eg, ...parts.ee]);
  const matchups = [
    { label: 'Эволюция против случайного', rate: erRate, n: parts.er.length },
    { label: 'Эволюция против жадного', rate: egRate, n: parts.eg.length },
    { label: 'Жадный против случайного', rate: grRate, n: parts.gr.length },
    { label: 'Negamax-2 против жадного', rate: negRate, n: parts.neg.length },
  ];
  const tips = makeTips({
    weights,
    defaults: DEFAULT_WEIGHTS,
    hero,
    firstMoves,
    seat: { firstWinRate: seat.firstWinRate, decisive: seat.p0Wins + seat.p1Wins },
    flags: {
      greedyRate: grRate,
      negamaxRate: negRate,
      evolvedVsGreedy: egRate,
      evolvedGames: parts.eg.length,
      greedyGames: parts.gr.length,
      negamaxGames: parts.neg.length,
    },
  });
  return {
    weights,
    weightLabel: weightLabel(weights),
    matchups,
    seat: {
      p0Wins: seat.p0Wins,
      p1Wins: seat.p1Wins,
      draws: seat.draws,
      n: seat.games,
      firstWinRate: seat.firstWinRate,
    },
    hero,
    firstMoves,
    openingDiversity: firstMoveDiversity(p, [...parts.er, ...parts.eg, ...parts.ee]),
    tips,
  };
}

function evaluateBase(p, seedCount) {
  const gr = runMatchup(p, greedy(), random, seeds(seedCount, 10), { trace: true });
  const gg = runMatchup(p, greedy(), greedy(), seeds(seedCount, 50), { trace: true });
  const all = [...gr, ...gg];
  const stats = basicStats(all, gg);
  stats.greedyRate = matchupStats(gr).aRate;
  stats.evolvedRate = null;
  stats.evolvedVsGreedy = null;
  stats.negamaxRate = null;
  stats.openingDiversity = firstMoveDiversity(p, gg);
  stats.tension = tensionOf(all);
  return { stats, games: { gr, gg } };
}

function evaluateCompact(p, weights) {
  const evo = greedy(weights);
  const er = runMatchup(p, evo, random, seeds(4, 1101), { trace: true });
  const eg = runMatchup(p, evo, greedy(), seeds(4, 1201), { trace: true });
  const ee = runMatchup(p, evo, evo, seeds(2, 1301), { trace: true });
  const gg = runMatchup(p, greedy(), greedy(), seeds(2, 1401));
  const all = [...er, ...eg, ...ee, ...gg];
  const stats = basicStats(all, [...gg, ...ee]);
  stats.greedyRate = null;
  stats.evolvedRate = matchupStats(er).aRate;
  stats.evolvedVsGreedy = matchupStats(eg).aRate;
  stats.openingDiversity = firstMoveDiversity(p, [...er, ...eg, ...ee]);
  stats.tension = tensionOf([...er, ...eg, ...ee]);
  return { stats, games: { gr: [], gg, er, eg, ee, neg: [] }, weights };
}

function evaluateFinal(p, weights, seedCount) {
  const evo = greedy(weights);
  const gr = runMatchup(p, greedy(), random, seeds(seedCount, 2101), { trace: true });
  const gg = runMatchup(p, greedy(), greedy(), seeds(seedCount, 2201), { trace: true });
  const er = runMatchup(p, evo, random, seeds(seedCount, 2301), { trace: true });
  const eg = runMatchup(p, evo, greedy(), seeds(seedCount, 2401), { trace: true });
  const ee = runMatchup(p, evo, evo, seeds(Math.max(3, Math.floor(seedCount / 2)), 2501), { trace: true });
  const neg = runMatchup(p, negamax(), greedy(), seeds(6, 2601));
  const all = [...gr, ...gg, ...er, ...eg, ...ee, ...neg];
  const seat = [...gg, ...ee];
  const stats = basicStats(all, seat);
  stats.greedyRate = matchupStats(gr).aRate;
  stats.evolvedRate = matchupStats(er).aRate;
  stats.evolvedVsGreedy = matchupStats(eg).aRate;
  stats.negamaxRate = matchupStats(neg).aRate;
  stats.openingDiversity = firstMoveDiversity(p, [...er, ...eg, ...ee]);
  stats.tension = tensionOf([...gr, ...gg, ...er, ...eg, ...ee]);
  const games = { gr, gg, er, eg, ee, neg };
  return { stats, games, weights };
}

export function runPipeline(opts = {}) {
  const t0 = Date.now();
  const o = { ...PIPELINE_DEFAULTS, ...opts };
  const seed = (o.seed ?? 1) >>> 0;
  const rng = mulberry32(seed || 1);
  const report = o.onProgress || (() => {});
  const progress = (phase, done, total, note) => report({
    phase, done, total, note, elapsedMs: Date.now() - t0,
  });

  const candidates = [];
  const seen = new Set();
  const rejections = { sample: 0, duplicate: 0, instantGoal: 0, noStartMoves: 0 };
  let attempts = 0;
  let gamesPlayed = 0;
  const countGames = (set) => Object.values(set).reduce((acc, games) => acc + games.length, 0);
  while (candidates.length < o.generated && attempts < o.generated * 12) {
    attempts++;
    const p = sampleParams(rng);
    if (!p) { rejections.sample++; continue; }
    const key = paramsKey(p);
    if (seen.has(key)) { rejections.duplicate++; continue; }
    const play = playableStart(p);
    if (!play.ok) {
      if (play.reason === 'instant-goal') rejections.instantGoal++;
      else rejections.noStartMoves++;
      continue;
    }
    seen.add(key);
    candidates.push(p);
    if (candidates.length % 200 === 0) progress('generate', candidates.length, o.generated, `${attempts} попыток`);
  }
  progress('generate', candidates.length, o.generated, `${attempts} попыток`);

  const smoked = [];
  for (let i = 0; i < candidates.length; i++) {
    const p = candidates[i];
    const gr = runMatchup(p, greedy(), random, [0]);
    gamesPlayed += gr.length;
    const st = basicStats(gr, gr);
    const smoke = 0.5 * (1 - st.drawRate) + 0.25 * lengthComponent(st.meanLen) + 0.25 * branchComponent(st.branchMedian);
    smoked.push({ params: p, seedScore: smoke, stats: st });
    if (i % 50 === 0) progress('smoke', i, candidates.length);
  }
  smoked.sort((a, b) => b.seedScore - a.seedScore);
  const preScreen = smoked.slice(0, o.screenTop);
  progress('smoke', candidates.length, candidates.length, `${preScreen.length} в скрин`);

  const screened = [];
  for (let i = 0; i < preScreen.length; i++) {
    const p = preScreen[i].params;
    const { stats, games } = evaluateBase(p, o.screenSeeds);
    gamesPlayed += countGames(games);
    const { score, breakdown } = scoreStats(stats);
    screened.push({ params: p, stats, score, breakdown });
    if (i % 20 === 0) progress('screen', i, preScreen.length);
  }
  screened.sort((a, b) => b.score - a.score);
  const deepPool = screened.slice(0, o.deepTop);
  progress('screen', preScreen.length, preScreen.length, `${deepPool.length} в глубокий прогон`);

  const deep = [];
  for (let i = 0; i < deepPool.length; i++) {
    const { params } = deepPool[i];
    const { stats, games } = evaluateBase(params, o.deepSeeds);
    gamesPlayed += countGames(games);
    const { score, breakdown } = scoreStats(stats);
    deep.push({ params, stats, score, breakdown, weights: DEFAULT_WEIGHTS });
    if (i % 4 === 0) progress('deep', i, deepPool.length);
  }
  deep.sort((a, b) => b.score - a.score);
  const evolvePool = deep.slice(0, o.evolveTop);
  progress('deep', deepPool.length, deepPool.length, `${evolvePool.length} на коэволюцию`);

  const evolved = [];
  for (let i = 0; i < evolvePool.length; i++) {
    const p = evolvePool[i].params;
    const ev = evolvePolicies(p, rng, { gens: 2, popSize: 4, seeds: 1 });
    gamesPlayed += ev.evaluated;
    const { stats, games, weights } = evaluateCompact(p, ev.weights);
    gamesPlayed += countGames(games);
    const combined = { ...evolvePool[i].stats, ...stats, greedyRate: evolvePool[i].stats.greedyRate };
    const { score, breakdown } = scoreStats(combined);
    evolved.push({ params: p, weights, stats: combined, games, score, breakdown, parentId: null, generation: 0 });
    if (i % 2 === 0) progress('evolve', i, evolvePool.length, `поколение ${ev.generation ?? 2}`);
  }
  evolved.sort((a, b) => b.score - a.score);
  progress('evolve', evolvePool.length, evolvePool.length);

  const children = [];
  const mutatedParents = evolved.slice(0, o.mutateTop);
  for (const parent of mutatedParents) {
    for (let c = 0; c < o.childrenPerRule; c++) {
      let child = null;
      for (let attempt = 0; attempt < 6; attempt++) {
        const m = mutateParams(parent.params, rng);
        if (!m) continue;
        const key = paramsKey(m);
        if (seen.has(key)) continue;
        const play = playableStart(m);
        if (!play.ok) continue;
        child = m;
        seen.add(key);
        break;
      }
      if (!child) continue;
      const { stats, games } = evaluateCompact(child, parent.weights);
      gamesPlayed += countGames(games);
      stats.greedyRate = parent.stats.greedyRate;
      const { score, breakdown } = scoreStats(stats);
      children.push({
        params: child,
        weights: parent.weights,
        stats,
        games,
        score,
        breakdown,
        parentId: paramsKey(parent.params),
        generation: 1,
      });
    }
  }
  progress('mutate', children.length, o.mutateTop * o.childrenPerRule);

  const merged = [...evolved, ...children].sort((a, b) => b.score - a.score);
  const finalPool = merged.slice(0, o.finalTop);
  const finals = [];
  for (let i = 0; i < finalPool.length; i++) {
    const entry = finalPool[i];
    const { stats, games } = evaluateFinal(entry.params, entry.weights, o.finalSeeds);
    gamesPlayed += countGames(games);
    const { score, breakdown } = scoreStats(stats);
    finals.push({ ...entry, stats, games, score, breakdown });
    progress('final', i, finalPool.length);
  }

  let thresholds = { ...THRESHOLDS };
  let filterResults = finals.map((f) => passesFilters(f.stats, thresholds));
  let calibrated = false;
  if (!filterResults.some((x) => x.ok)) {
    thresholds = calibrateThresholds(thresholds, 0.05);
    filterResults = finals.map((f) => passesFilters(f.stats, thresholds));
    calibrated = true;
  }
  finals.forEach((f, i) => {
    f.filters = { ...filterResults[i], thresholds, calibrated };
  });
  finals.sort((a, b) => (Number(b.filters.ok) - Number(a.filters.ok)) || (b.score - a.score));

  const usedNames = new Set();
  const named = finals.map((f, i) => {
    let salt = seed + i * 137;
    let name = makeName(f.params, salt);
    let guard = 0;
    while (usedNames.has(name) && guard < 20) {
      salt = seed + i * 137 + (guard + 1) * 7919;
      name = makeName(f.params, salt);
      guard++;
    }
    usedNames.add(name);
    const strategy = makeStrategy(f.params, f.weights, f.games);
    return {
      id: hashInt(paramsKey(f.params)).toString(36),
      rank: i + 1,
      name,
      params: f.params,
      rules: describeParams(f.params),
      weights: f.weights,
      weightLabel: weightLabel(f.weights),
      stats: f.stats,
      score: f.score,
      breakdown: f.breakdown,
      filters: f.filters,
      replays: i === 0 ? pickReplays(f.games) : pickReplays(f.games).slice(0, 2),
      strategy,
      parentId: f.parentId,
      generation: f.generation,
    };
  });

  const winner = named[0] ?? null;
  const finalists = named.slice(1, o.finalists);

  const filterReasons = {};
  for (const f of finals) {
    for (const r of f.filters.reasons) filterReasons[r] = (filterReasons[r] || 0) + 1;
  }
  const family = { goal: {}, capture: {}, placement: {} };
  for (const f of finals) {
    family.goal[f.params.goal] = (family.goal[f.params.goal] || 0) + 1;
    family.capture[f.params.capture] = (family.capture[f.params.capture] || 0) + 1;
    const pkey = f.params.placements ? 'с выставлением' : 'без выставления';
    family.placement[pkey] = (family.placement[pkey] || 0) + 1;
  }

  const result = {
    meta: {
      title: 'Игра, которую никто не придумывал',
      seed,
      createdAt: new Date().toISOString(),
      elapsedMs: Date.now() - t0,
      options: {
        generated: o.generated, screenTop: o.screenTop, deepTop: o.deepTop,
        evolveTop: o.evolveTop, finalTop: o.finalTop, finalSeeds: o.finalSeeds,
      },
      thresholds,
      calibrated,
      engine: 'grid-2p-deterministic-v1',
    },
    population: {
      attempts,
      generated: candidates.length,
      smokeTested: candidates.length,
      screened: screened.length,
      deep: deep.length,
      evolved: evolved.length,
      mutated: children.length,
      final: finals.length,
      passed: finals.filter((f) => f.filters.ok).length,
      gamesPlayed,
      rejections,
      filterReasons,
      family,
      scoreHistogram: histogram(screened.map((s) => s.score), 12),
      lengthHistogram: histogram(deep.map((d) => d.stats.meanLen), 12),
      scoreRange: screened.length
        ? [Math.min(...screened.map((s) => s.score)), Math.max(...screened.map((s) => s.score))]
        : [0, 0],
    },
    winner,
    finalists,
  };
  progress('done', 1, 1, winner ? winner.name : 'нет победителя');
  return result;
}
