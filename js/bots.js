import { mulberry32, gauss, shuffle, clamp } from './rng.js';
import {
  initGame, legalActions, applyAction, undoAction, evalState, decodeAction, MAX_PLY,
} from './game.js';

export const DEFAULT_WEIGHTS = { mat: 0.24, goal: 0.6, mob: 0.036, center: 0.048, safety: 0.072 };

export function normalizeWeights(w) {
  const sum = Object.values(w).reduce((a, b) => a + Math.max(0, b), 0) || 1;
  return Object.fromEntries(Object.entries(w).map(([k, v]) => [k, Math.max(0, v) / sum]));
}

export function mutateWeights(w, rng, scale = 0.35) {
  const out = {};
  for (const k of Object.keys(w)) {
    out[k] = Math.max(0, w[k] * (1 + gauss(rng) * scale) + gauss(rng) * 0.015);
  }
  return normalizeWeights(out);
}

const SEED_WEIGHTS = [
  DEFAULT_WEIGHTS,
  { mat: 0.1, goal: 0.8, mob: 0.02, center: 0.03, safety: 0.05 },
  { mat: 0.6, goal: 0.25, mob: 0.05, center: 0.03, safety: 0.07 },
  { mat: 0.15, goal: 0.35, mob: 0.05, center: 0.05, safety: 0.4 },
];

const INF = 1e9;

function terminalScore(st, root) {
  if (st.winner === 0) return 0;
  return st.winner === root + 1 ? INF - st.ply : -INF + st.ply;
}

function minimax(st, p, root, weights, depth, alpha, beta, rng) {
  if (st.winner !== -1) return terminalScore(st, root);
  if (depth <= 0) return evalState(st, p, root, weights);
  const me = st.turn;
  const actions = legalActions(st, p);
  if (actions.length === 0) return me === root ? -INF + st.ply : INF - st.ply;
  shuffle(rng, actions);
  const maximize = me === root;
  let best = maximize ? -INF : INF;
  for (const code of actions) {
    const u = applyAction(st, p, code);
    const score = minimax(st, p, root, weights, depth - 1, alpha, beta, rng);
    undoAction(st, p, u);
    if (maximize) {
      if (score > best) best = score;
      if (best > alpha) alpha = best;
    } else {
      if (score < best) best = score;
      if (best < beta) beta = best;
    }
    if (beta <= alpha) break;
  }
  return best;
}

export function chooseAction(st, p, policy, actions, rng) {
  if (actions.length === 1) return actions[0];
  if (policy.type === 'random') return actions[Math.floor(rng() * actions.length)];
  const me = st.turn;
  if (policy.type === 'negamax') {
    const depth = policy.depth ?? 2;
    const w = policy.weights ?? DEFAULT_WEIGHTS;
    const ordered = actions.slice();
    shuffle(rng, ordered);
    let best = -INF;
    let ties = [];
    for (const code of ordered) {
      const u = applyAction(st, p, code);
      const score = st.winner !== -1
        ? terminalScore(st, me)
        : minimax(st, p, me, w, depth - 1, -INF, INF, rng);
      undoAction(st, p, u);
      if (score > best) {
        best = score;
        ties = [code];
      } else if (score === best) ties.push(code);
    }
    return ties[Math.floor(rng() * ties.length)];
  }
  const w = policy.weights ?? DEFAULT_WEIGHTS;
  let best = -INF;
  let ties = [];
  for (const code of actions) {
    const u = applyAction(st, p, code);
    let score;
    if (st.winner !== -1) score = terminalScore(st, me);
    else score = evalState(st, p, me, w);
    undoAction(st, p, u);
    if (score > best) {
      best = score;
      ties = [code];
    } else if (score === best) ties.push(code);
  }
  return ties[Math.floor(rng() * ties.length)];
}

export function playGame(p, policies, seed, opts = {}) {
  const st = initGame(p);
  const rngs = [mulberry32(seed * 2 + 17), mulberry32(seed * 2 + 31)];
  const actions = [];
  const caps = [];
  const places = [];
  const branches = [];
  const trace = opts.trace ? [] : null;
  let stalemate = false;
  while (st.winner === -1) {
    const acts = legalActions(st, p);
    branches.push(acts.length);
    if (acts.length === 0) {
      st.winner = st.turn === 0 ? 2 : 1;
      stalemate = true;
      break;
    }
    const code = chooseAction(st, p, policies[st.turn], acts, rngs[st.turn]);
    const opp = 1 - st.turn;
    const before = st.counts[opp];
    applyAction(st, p, code);
    actions.push(code);
    caps.push(before - st.counts[opp]);
    places.push(code >= 20000 ? 1 : 0);
    if (trace) trace.push(evalState(st, p, 0, opts.traceWeights ?? DEFAULT_WEIGHTS));
  }
  return {
    winner: st.winner === -1 ? 0 : st.winner,
    plies: st.ply,
    actions,
    caps,
    places,
    branches,
    trace,
    stalemate,
  };
}

export function runMatchup(p, a, b, seeds, opts = {}) {
  const games = [];
  for (const seed of seeds) {
    const g0 = playGame(p, [a, b], seed * 2 + 1, opts);
    games.push({ ...g0, aSeat: 0, seed });
    const g1 = playGame(p, [b, a], seed * 2 + 2, opts);
    games.push({ ...g1, aSeat: 1, seed });
  }
  return games;
}

export function matchupStats(games) {
  let aWins = 0;
  let bWins = 0;
  let draws = 0;
  for (const g of games) {
    if (g.winner === 0) draws++;
    else if ((g.winner === 1) === (g.aSeat === 0)) aWins++;
    else bWins++;
  }
  const decisive = aWins + bWins;
  return { games: games.length, aWins, bWins, draws, aRate: decisive ? aWins / decisive : 0.5 };
}

export function seatStats(games) {
  let p0 = 0;
  let p1 = 0;
  let draws = 0;
  let plies = 0;
  const branches = [];
  for (const g of games) {
    if (g.winner === 0) draws++;
    else if (g.winner === 1) p0++;
    else p1++;
    plies += g.plies;
    for (const b of g.branches) branches.push(b);
  }
  const decisive = p0 + p1;
  branches.sort((a, b) => a - b);
  return {
    games: games.length,
    p0Wins: p0,
    p1Wins: p1,
    draws,
    drawRate: games.length ? draws / games.length : 1,
    firstWinRate: decisive ? p0 / decisive : 0.5,
    maxSeatRate: decisive ? Math.max(p0, p1) / decisive : 1,
    meanLen: games.length ? plies / games.length : 0,
    medLen: games.length ? games.map((g) => g.plies).sort((a, b) => a - b)[Math.floor(games.length / 2)] : 0,
    branchMedian: branches.length ? branches[Math.floor(branches.length / 2)] : 0,
    branchMean: branches.length ? branches.reduce((a, b) => a + b, 0) / branches.length : 0,
  };
}

export function tensionOf(games) {
  let total = 0;
  let n = 0;
  for (const g of games) {
    if (!g.trace || g.trace.length < 3) continue;
    let changes = 0;
    let prev = 0;
    for (const e of g.trace) {
      const s = Math.sign(e);
      if (s === 0) continue;
      if (prev !== 0 && s !== prev) changes++;
      prev = s;
    }
    const sign = g.winner === 1 ? 1 : g.winner === 2 ? -1 : 0;
    let behind = false;
    if (sign !== 0) {
      for (let i = 3; i < g.trace.length; i++) {
        if (g.trace[i] * sign < -0.08) { behind = true; break; }
      }
    }
    const final = Math.abs(g.trace[g.trace.length - 1] || 0);
    const close = 1 - clamp(final / 1.5, 0, 1);
    total += clamp(0.35 * Math.min(1, changes / 3) + 0.35 * (behind ? 1 : 0) + 0.3 * close, 0, 1);
    n++;
  }
  return n ? total / n : 0.4;
}

/** Co-evolution-lite: a small policy population competes inside one rule set. */
export function evolvePolicies(p, rng, opts = {}) {
  const gens = opts.gens ?? 2;
  const popSize = opts.popSize ?? 4;
  const trainSeeds = opts.seeds ?? 2;
  let pop = SEED_WEIGHTS.slice(0, popSize).map((w) => normalizeWeights(w));
  while (pop.length < popSize) pop.push(mutateWeights(pop[0], rng));
  const archive = new Map();
  const remember = (w) => {
    const key = Object.values(w).map((v) => v.toFixed(4)).join(',');
    if (!archive.has(key)) archive.set(key, w);
  };
  pop.forEach(remember);
  let evaluated = 0;
  for (let gen = 0; gen < gens; gen++) {
    const fitness = [];
    for (let i = 0; i < pop.length; i++) {
      let win = 0;
      let total = 0;
      for (let j = 0; j < pop.length; j++) {
        if (i === j) continue;
        const games = runMatchup(
          p,
          { type: 'greedy', weights: pop[i] },
          { type: 'greedy', weights: pop[j] },
          Array.from({ length: trainSeeds }, (_, k) => gen * 1000 + i * 100 + j * 10 + k),
        );
        const s = matchupStats(games);
        win += s.aWins + 0.5 * s.draws;
        total += games.length;
        evaluated += games.length;
      }
      for (const opp of [{ type: 'random' }, { type: 'greedy', weights: DEFAULT_WEIGHTS }]) {
        const games = runMatchup(
          p,
          { type: 'greedy', weights: pop[i] },
          opp,
          Array.from({ length: trainSeeds }, (_, k) => gen * 1000 + i * 7 + 500 + k),
        );
        const s = matchupStats(games);
        win += s.aWins + 0.5 * s.draws;
        total += games.length;
        evaluated += games.length;
      }
      fitness.push({ weights: pop[i], fitness: total ? win / total : 0 });
    }
    fitness.sort((a, b) => b.fitness - a.fitness);
    const keep = fitness.slice(0, 2);
    pop = keep.map((x) => x.weights);
    while (pop.length < popSize) {
      const parent = keep[Math.floor(rng() * keep.length)].weights;
      const child = mutateWeights(parent, rng);
      pop.push(child);
      remember(child);
    }
  }
  // Validate every distinct policy on held-out seeds; training fitness alone overfits.
  let best = null;
  for (const weights of archive.values()) {
    const vsG = runMatchup(p, { type: 'greedy', weights }, { type: 'greedy', weights: DEFAULT_WEIGHTS }, [9001, 9002, 9003]);
    const vsR = runMatchup(p, { type: 'greedy', weights }, { type: 'random' }, [9101]);
    const gRate = matchupStats(vsG).aRate;
    const rRate = matchupStats(vsR).aRate;
    const score = 0.75 * gRate + 0.25 * rRate;
    evaluated += vsG.length + vsR.length;
    if (!best || score > best.validation) {
      best = { weights, validation: score, vsGreedy: gRate, vsRandom: rRate };
    }
  }
  return { ...best, fitness: best ? best.validation : 0, evaluated };
}

export function weightLabel(w) {
  const labels = {
    mat: 'материал',
    goal: 'цель',
    mob: 'мобильность',
    center: 'центр',
    safety: 'безопасность',
  };
  const entries = Object.entries(w).sort((a, b) => b[1] - a[1]);
  return `${labels[entries[0][0]]} + ${labels[entries[1][0]]}`;
}

export function actionCategory(code, cap) {
  if (code >= 20000) return 'place';
  if (cap > 0) return 'capture';
  return 'quiet';
}

export { SEED_WEIGHTS };
