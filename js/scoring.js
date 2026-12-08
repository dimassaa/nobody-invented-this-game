import { clamp } from './rng.js';

export const THRESHOLDS = {
  termRate: 0.95,
  firstWinLow: 0.4,
  firstWinHigh: 0.6,
  maxSeat: 0.65,
  drawRate: 0.15,
  greedyRate: 0.65,
  negamaxRate: 0.6,
  branchLow: 3,
  branchHigh: 30,
};

export function calibrateThresholds(t, step = 0.05) {
  return {
    ...t,
    firstWinLow: Math.max(0.35, t.firstWinLow - step),
    firstWinHigh: Math.min(0.65, t.firstWinHigh + step),
    maxSeat: Math.min(0.7, t.maxSeat + step),
    greedyRate: Math.max(0.5, t.greedyRate - step),
    negamaxRate: Math.max(0.5, t.negamaxRate - step),
    branchLow: Math.max(2, t.branchLow - 1),
    branchHigh: t.branchHigh + 10,
  };
}

export function passesFilters(stats, t = THRESHOLDS) {
  const reasons = [];
  if ((stats.termRate ?? 0) < t.termRate) reasons.push('не завершается');
  if ((stats.drawRate ?? 1) > t.drawRate) reasons.push('слишком много ничьих');
  if ((stats.firstWinRate ?? 0.5) < t.firstWinLow) reasons.push('перевес второго хода');
  if ((stats.firstWinRate ?? 0.5) > t.firstWinHigh) reasons.push('перевес первого хода');
  if ((stats.maxSeatRate ?? 1) > t.maxSeat) reasons.push('перевес места');
  if (stats.greedyRate != null && stats.greedyRate < t.greedyRate) reasons.push('нет разрыва скилла');
  if (stats.negamaxRate != null && stats.negamaxRate < t.negamaxRate) reasons.push('negamax не сильнее');
  const b = stats.branchMedian ?? 0;
  if (b < t.branchLow) reasons.push('слишком мало выборов');
  if (b > t.branchHigh) reasons.push('слишком большое ветвление');
  return { ok: reasons.length === 0, reasons };
}

export function scoreStats(stats) {
  const g = stats.greedyRate ?? 0.5;
  const n = stats.negamaxRate ?? g;
  const eGap = stats.evolvedVsGreedy == null
    ? 0.5
    : clamp((stats.evolvedVsGreedy - 0.5) / 0.25, 0, 1);
  const skill = 0.45 * clamp((g - 0.5) / 0.3, 0, 1)
    + 0.25 * eGap
    + 0.3 * clamp((n - 0.5) / 0.3, 0, 1);
  const balance = 1 - clamp(Math.abs((stats.firstWinRate ?? 0.5) - 0.5) * 2, 0, 1);
  const len = stats.meanLen ?? 60;
  const length = len < 20
    ? clamp((len - 10) / 10, 0, 1)
    : len <= 140
      ? 1
      : Math.exp(-Math.pow((len - 140) / 50, 2));
  const tension = clamp(stats.tension ?? 0.4, 0, 1);
  const decisiveness = 1 - clamp((stats.drawRate ?? 0) / 0.3, 0, 1);
  const b = stats.branchMedian ?? 5;
  const branchScore = b < 3 ? 0 : b > 30 ? clamp(1 - (b - 30) / 40, 0, 0.5) : clamp((b - 3) / 10, 0, 1);
  const richness = 0.7 * branchScore + 0.3 * clamp(stats.openingDiversity ?? 0.5, 0, 1);
  const breakdown = { skill, balance, length, tension, decisiveness, richness };
  const score = 0.32 * skill + 0.2 * balance + 0.14 * length + 0.16 * tension
    + 0.1 * decisiveness + 0.08 * richness;
  return { score: clamp(score, 0, 1), breakdown };
}

export function entropy(counts) {
  const total = counts.reduce((a, b) => a + b, 0);
  if (!total || counts.length < 2) return 0;
  let h = 0;
  for (const c of counts) {
    if (!c) continue;
    const p = c / total;
    h -= p * Math.log2(p);
  }
  return h / Math.log2(counts.length);
}

export function histogram(values, bins = 10) {
  if (!values.length) return [];
  const min = Math.min(...values);
  const max = Math.max(...values);
  const out = Array.from({ length: bins }, () => 0);
  if (max === min) {
    out[0] = values.length;
    return out;
  }
  for (const v of values) {
    const i = Math.min(bins - 1, Math.floor(((v - min) / (max - min)) * bins));
    out[i]++;
  }
  return out;
}

const STYLE_LABELS = {
  mat: 'материальный размен',
  goal: 'гонка за целью',
  mob: 'мобильность и темп',
  center: 'контроль центра',
  safety: 'избегание контакта',
};

/** Statistics only; wording avoids claiming proof. */
export function makeTips({ weights, defaults, hero, firstMoves, seat, flags }) {
  const tips = [];
  if (weights && defaults) {
    const ratios = Object.keys(weights).map((k) => ({ k, r: weights[k] / (defaults[k] || 1e-6) }));
    ratios.sort((a, b) => b.r - a.r);
    if (ratios[0].r > 1.25) {
      tips.push(`Эволюция усилила вес «${STYLE_LABELS[ratios[0].k]}» (${weights[ratios[0].k].toFixed(2)} против ${defaults[ratios[0].k].toFixed(2)} у базовой политики).`);
    }
  }
  if (hero && hero.winGames >= 4 && hero.lossGames >= 4) {
    const w = hero.winCaps / hero.winGames;
    const l = hero.lossCaps / hero.lossGames;
    if (l >= 0.05 && w / Math.max(1e-6, l) >= 1.25) {
      tips.push(`В победных партиях взятия случаются в ${(w / l).toFixed(1)}× чаще, чем в проигранных (${w.toFixed(2)} против ${l.toFixed(2)} на партию, n=${hero.winGames + hero.lossGames}).`);
    }
    const wp = hero.winPlaces / hero.winGames;
    const lp = hero.lossPlaces / hero.lossGames;
    if (lp >= 0.05 && wp / Math.max(1e-6, lp) >= 1.25) {
      tips.push(`Выставления чаще встречаются в победах: ${(wp / lp).toFixed(1)}× (${wp.toFixed(2)} против ${lp.toFixed(2)} на партию).`);
    }
  }
  if (firstMoves) {
    let best = null;
    for (const [cell, v] of Object.entries(firstMoves)) {
      if (v.n >= 5 && (!best || v.wins / v.n > best.rate)) best = { cell, rate: v.wins / v.n, n: v.n };
    }
    if (best && best.rate >= 0.65) {
      tips.push(`Первый ход в ${best.cell} выигрывает ${Math.round(best.rate * 100)}% партий (n=${best.n}); это корреляция, не доказательство.`);
    }
  }
  if (seat && seat.decisive >= 8 && Math.abs(seat.firstWinRate - 0.5) >= 0.08) {
    tips.push(`Первый ход даёт ${Math.round(seat.firstWinRate * 100)}% побед (n=${seat.decisive}); перевес в пределах допуска, но заметный.`);
  }
  if (flags?.negamaxRate != null && flags?.greedyRate != null && flags.negamaxRate > flags.greedyRate) {
    tips.push(`Глубина 2 усиливает игру: negamax обыгрывает жадного ${Math.round(flags.negamaxRate * 100)}% (n=${flags.negamaxGames ?? 0}), жадный против случайного — ${Math.round(flags.greedyRate * 100)}% (n=${flags.greedyGames ?? 0}).`);
  }
  if (flags?.evolvedVsGreedy != null && flags.evolvedVsGreedy >= 0.6) {
    tips.push(`Эволюционная политика обыгрывает жадную ${Math.round(flags.evolvedVsGreedy * 100)}% партий (n=${flags.evolvedGames ?? 0}): у игры есть неочевидный план, который не находит одноходовая эвристика.`);
  }
  return tips.slice(0, 4);
}
