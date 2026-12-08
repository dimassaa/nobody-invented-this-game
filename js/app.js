import {
  initGame, cloneState, applyAction, actionText, coord,
} from './game.js';
import { drawBoard } from './render.js';

const $ = (sel) => document.querySelector(sel);
const els = {
  seed: $('#seed'),
  run: $('#run'),
  download: $('#download'),
  meta: $('#meta-line'),
  rank: $('#game-rank'),
  name: $('#game-name'),
  formula: $('#game-formula'),
  badge: $('#filter-badge'),
  board: $('#board'),
  prev: $('#prev'),
  play: $('#play'),
  next: $('#next'),
  scrub: $('#scrub'),
  ply: $('#ply-label'),
  gameTabs: $('#game-tabs'),
  result: $('#result-line'),
  quick: $('#quick'),
  tabs: $('#tabs'),
  panel: $('#panel'),
  finalists: $('#finalists'),
  overlay: $('#overlay'),
  overlayKicker: $('#overlay-kicker'),
  overlayTitle: $('#overlay-title'),
  overlayNote: $('#overlay-note'),
  progressBar: $('#progress-bar'),
  overlayRun: $('#overlay-run'),
};

const state = {
  result: null,
  current: null,
  tab: 'rules',
  gameIndex: 0,
  step: 0,
  replay: null,
  timer: null,
  worker: null,
};

const PHASES = {
  generate: [0, 0.18, 'Генерирую правила'],
  smoke: [0.18, 0.34, 'Быстрый прогон партий'],
  screen: [0.34, 0.58, 'Отсеиваю кандидатов'],
  deep: [0.58, 0.72, 'Глубокий прогон'],
  evolve: [0.72, 0.86, 'Коэволюция политик'],
  mutate: [0.86, 0.91, 'Мутации правил'],
  final: [0.91, 0.995, 'Финальная проверка'],
  done: [1, 1, 'Готово'],
};

const WEIGHT_LABELS = {
  mat: 'материал',
  goal: 'цель',
  mob: 'мобильность',
  center: 'центр',
  safety: 'безопасность',
};

const BREAKDOWN_LABELS = {
  skill: 'Скилл',
  balance: 'Баланс',
  length: 'Длина',
  tension: 'Напряжение',
  decisiveness: 'Без ничьих',
  richness: 'Богатство',
};

const TAG_LABELS = {
  step: 'шаг', slide: 'скольжение',
  replace: 'замена', custodian: 'клещи', jump: 'прыжок', none: 'без взятий',
  reach: 'гонка', line: 'линия', zone: 'зона', eliminate: 'зачистка',
  placement: 'выставление', 'movement-only': 'только движение',
  diagonals: 'диагонали', orthogonal: 'ортогонали',
};

const esc = (value) => String(value ?? '')
  .replaceAll('&', '&amp;')
  .replaceAll('<', '&lt;')
  .replaceAll('>', '&gt;')
  .replaceAll('"', '&quot;');

const pct = (x, digits = 0) => (x == null || Number.isNaN(x) ? '—' : `${(x * 100).toFixed(digits)}%`);
const num = (x, digits = 1) => (x == null || Number.isNaN(x) ? '—' : Number(x).toFixed(digits));
const duration = (ms) => `${(ms / 1000).toFixed(1)} с`;

function fitCanvas() {
  const rect = els.board.getBoundingClientRect();
  const dpr = Math.min(2, window.devicePixelRatio || 1);
  const w = Math.max(1, rect.width);
  const h = Math.max(1, rect.height);
  els.board.width = Math.round(w * dpr);
  els.board.height = Math.round(h * dpr);
  const ctx = els.board.getContext('2d');
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  return { ctx, w, h };
}

function top5() {
  if (!state.result) return [];
  return [state.result.winner, ...(state.result.finalists || [])].filter(Boolean);
}

function applyResult(result) {
  state.result = result;
  state.current = result.winner;
  state.tab = 'rules';
  state.gameIndex = 0;
  state.step = 0;
  state.replay = null;
  els.seed.value = result.meta.seed;
  renderMeta();
  renderAll();
}

function renderMeta() {
  const r = state.result;
  if (!r) return;
  const p = r.population;
  const bits = [
    `сид <b>${r.meta.seed}</b>`,
    `сгенерировано <b>${p.generated}</b>`,
    `сыграно партий <b>${p.gamesPlayed ?? '—'}</b>`,
    `прошли фильтры <b>${p.passed}</b>`,
    `финалистов <b>${(r.winner ? 1 : 0) + (r.finalists?.length || 0)}</b>`,
    `<b>${duration(r.meta.elapsedMs)}</b>`,
  ];
  if (r.meta.calibrated) bits.push('<b>калибровка порогов</b>');
  els.meta.innerHTML = bits.join(' · ');
}

function renderAll() {
  if (!state.current) return;
  renderHeader();
  renderTabs();
  renderPanel();
  buildReplay();
  renderReplay();
  renderFinalists();
  renderQuick();
}

function renderHeader() {
  const c = state.current;
  els.rank.textContent = c.rank === 1 ? 'победитель' : `финалист · место ${c.rank}`;
  els.name.textContent = c.name;
  els.formula.textContent = c.rules.formula;
  const ok = c.filters.ok;
  els.badge.className = `badge${ok ? '' : ' fail'}`;
  els.badge.textContent = ok ? 'прошла фильтры' : 'вне фильтров';
  els.badge.title = ok ? 'Все жёсткие пороги выполнены' : (c.filters.reasons || []).join('; ');
}

function renderTabs() {
  for (const tab of els.tabs.querySelectorAll('.tab')) {
    const active = tab.dataset.tab === state.tab;
    tab.classList.toggle('active', active);
    tab.setAttribute('aria-selected', String(active));
  }
}

function renderPanel() {
  const c = state.current;
  if (!c) return;
  if (state.tab === 'rules') els.panel.innerHTML = rulesHtml(c);
  else if (state.tab === 'why') els.panel.innerHTML = whyHtml(c);
  else if (state.tab === 'strategy') els.panel.innerHTML = strategyHtml(c);
  else els.panel.innerHTML = populationHtml();
}

function rulesHtml(c) {
  const r = c.rules;
  const rows = [
    ['Доска', r.board],
    ['Старт', r.start],
    ['Ход', r.move],
    ['Взятие', r.capture],
    ['Выставление', r.placement],
    ['Цель', r.goal],
    ['Конец', r.end],
  ];
  const chips = (r.tags || []).map((t) => `<span class="chip">${esc(TAG_LABELS[t] || t)}</span>`).join('');
  return `
    <div class="rule-block"><h5>Формула</h5><p>${esc(r.formula)}</p></div>
    ${rows.map(([k, v]) => `<div class="rule-block"><h5>${esc(k)}</h5><p>${esc(v)}</p></div>`).join('')}
    <div class="chips">${chips}</div>
  `;
}

function whyHtml(c) {
  const s = c.stats;
  const t = c.filters.thresholds;
  const checks = [
    ['Терминация', `${pct(s.termRate)} ≥ ${pct(t.termRate)}`, s.termRate >= t.termRate],
    ['Ничьи', `${pct(s.drawRate)} ≤ ${pct(t.drawRate)}`, s.drawRate <= t.drawRate],
    ['Первый ход', `${pct(s.firstWinRate)} в [${pct(t.firstWinLow)}, ${pct(t.firstWinHigh)}]`,
      s.firstWinRate >= t.firstWinLow && s.firstWinRate <= t.firstWinHigh],
    ['Перевес места', `${pct(s.maxSeatRate)} ≤ ${pct(t.maxSeat)}`, s.maxSeatRate <= t.maxSeat],
    ['Greedy vs random', `${pct(s.greedyRate)} ≥ ${pct(t.greedyRate)}`, s.greedyRate >= t.greedyRate],
    ['Negamax-2 vs greedy', s.negamaxRate == null ? 'не проверялся' : `${pct(s.negamaxRate)} ≥ ${pct(t.negamaxRate)}`,
      s.negamaxRate == null ? null : s.negamaxRate >= t.negamaxRate],
    ['Ветвление', `${num(s.branchMedian, 0)} в [${t.branchLow}, ${t.branchHigh}]`,
      s.branchMedian >= t.branchLow && s.branchMedian <= t.branchHigh],
  ];
  const checksHtml = checks.map(([label, value, ok]) => `
    <div class="check ${ok === null ? '' : ok ? 'ok' : 'no'}">
      <span class="mark">${ok === null ? '·' : ok ? '✓' : '✕'}</span>
      <span><b>${label}</b> · ${value}</span>
    </div>`).join('');
  const bars = Object.entries(c.breakdown).map(([k, v]) => barRow(BREAKDOWN_LABELS[k] || k, v)).join('');
  return `
    <div class="score-head">
      <div><div class="score-big">${c.score.toFixed(3)}</div><div class="score-sub">композитный скор · 0…1</div></div>
      <div class="score-sub">n=${s.games} партий<br>${num(s.meanLen, 1)} полуходов в среднем</div>
    </div>
    ${bars}
    <h4>Жёсткие пороги</h4>
    <div class="check-list">${checksHtml}</div>
    ${c.filters.calibrated ? '<p class="muted">Пороги калиброваны: ни один финалист не прошёл исходные; скилл-порог снижен на 5 п.п., полоса мест расширена. Это помечено в метаданных.</p>' : ''}
    <h4>Что это значит</h4>
    <p>Скор — не «качество игры» и не доказательство веселья. Это сумма измеримых сигналов: бот с целью обыгрывает случайного, глубина 2 обыгрывает жадного, места сбалансированы, партии не вырождаются в ничьи и не заканчиваются за 8 полуходов.</p>
    <p class="muted">Напряжение: ${pct(s.tension)} · разнообразие первых ходов: ${pct(s.openingDiversity)}. ${s.openingDiversity === 0 ? 'Герой всегда выбирал один и тот же первый ход; это не доказывает, что других планов нет, но указывает на доминирующее открытие.' : 'Все выводы — статистические, с указанным n.'}</p>
  `;
}

function barRow(label, value, alt = false) {
  const v = Math.max(0, Math.min(1, value ?? 0));
  return `<div class="bar-row"><span>${esc(label)}</span><span class="bar-track"><i class="bar-fill ${alt ? 'alt' : ''}" style="width:${(v * 100).toFixed(1)}%"></i></span><span class="bar-num">${v.toFixed(2)}</span></div>`;
}

function strategyHtml(c) {
  const s = c.strategy;
  const weights = Object.entries(s.weights).sort((a, b) => b[1] - a[1]);
  const maxW = Math.max(...weights.map(([, v]) => v), 1e-6);
  const weightRows = weights.map(([k, v]) => `
    <div class="bar-row"><span>${WEIGHT_LABELS[k] || k}</span>
      <span class="bar-track"><i class="bar-fill alt" style="width:${(v / maxW * 100).toFixed(1)}%"></i></span>
      <span class="bar-num">${v.toFixed(2)}</span></div>`).join('');
  const matchupRows = s.matchups.map((m) => `
    <tr><td>${esc(m.label)}</td><td class="rate">${pct(m.rate)}</td><td>${m.n}</td></tr>`).join('');
  const seat = s.seat;
  const decisive = seat.p0Wins + seat.p1Wins;
  const p0 = decisive ? seat.p0Wins / decisive : 0.5;
  const cats = s.hero.categories;
  const catRows = [
    ['Тихие ходы', cats.quiet],
    ['Взятия', cats.capture],
    ['Выставления', cats.place],
  ].map(([label, v]) => `<tr><td>${label}</td><td class="rate">${v.wins}</td><td>${v.losses}</td></tr>`).join('');
  const heat = heatmapHtml(c);
  const tips = s.tips.length
    ? s.tips.map((t) => `<div class="tip">${esc(t)}</div>`).join('')
    : '<div class="tip none">Устойчивых статистических выводов нет: выборка мала или политики не расходятся.</div>';
  return `
    <h4>Стиль эволюционной политики</h4>
    <p><b>${esc(s.weightLabel)}</b> · веса нормированы; базовая политика: цель 0.60, материал 0.24.</p>
    ${weightRows}
    <h4>Кто кого обыгрывает</h4>
    <table class="matrix"><thead><tr><th>Матч</th><th>Победы</th><th>n</th></tr></thead><tbody>${matchupRows}</tbody></table>
    <h4>Баланс мест</h4>
    <div class="seat-bar"><i class="p1" style="width:${(p0 * 100).toFixed(1)}%"></i><i class="p2" style="width:${((1 - p0) * 100).toFixed(1)}%"></i></div>
    <div class="seat-legend"><span>1-е: ${seat.p0Wins}</span><span>ничьи: ${seat.draws}</span><span>2-е: ${seat.p1Wins}</span></div>
    <h4>Первые ходы</h4>
    ${heat}
    <h4>Действия в победах и поражениях</h4>
    <table class="matrix"><thead><tr><th>Тип</th><th>В победах</th><th>В поражениях</th></tr></thead><tbody>${catRows}</tbody></table>
    <h4>Выводы</h4>
    <div class="tips">${tips}</div>
    <p class="muted" style="margin-top:10px">Это корреляции из партий, не доказательства. «Эволюция» — короткая коэволюция политик (2 поколения), а не обучение с подкреплением.</p>
  `;
}

function heatmapHtml(c) {
  const n = c.params.size;
  const first = c.strategy.firstMoves || {};
  const cells = [];
  for (let r = 0; r < n; r++) {
    for (let col = 0; col < n; col++) {
      const key = coord(r * n + col, n);
      const d = first[key];
      if (d && d.n) {
        const rate = d.wins / d.n;
        cells.push(`<div class="heat-cell has" title="${key}: ${d.wins}/${d.n}" style="background:rgba(95,208,223,${(0.12 + rate * 0.55).toFixed(2)});border-color:rgba(95,208,223,${(0.2 + rate * 0.5).toFixed(2)})"></div>`);
      } else {
        cells.push(`<div class="heat-cell" title="${key}: нет данных"></div>`);
      }
    }
  }
  const hasData = Object.keys(first).length > 0;
  return `<div class="heatmap" style="grid-template-columns:repeat(${n},1fr)">${cells.join('')}</div>
    <div class="heat-legend">${hasData ? 'чем ярче, тем выше доля побед при первом ходе в клетку; наведите для n' : 'первый ход эволюции не зафиксирован'}</div>`;
}

function populationHtml() {
  const r = state.result;
  const p = r.population;
  const funnel = [
    ['сгенерировано', p.generated],
    ['скрин', p.screened],
    ['глубокий прогон', p.deep],
    ['коэволюция', p.evolved],
    ['мутации правил', p.mutated],
    ['финал', p.final],
    ['прошли фильтры', p.passed],
  ];
  const reasons = Object.entries(p.filterReasons || {}).sort((a, b) => b[1] - a[1]);
  const maxReason = Math.max(1, ...reasons.map(([, v]) => v));
  const reasonRows = reasons.map(([k, v]) => `
    <div class="bar-row"><span>${esc(k)}</span><span class="bar-track"><i class="bar-fill" style="width:${(v / maxReason * 100).toFixed(1)}%"></i></span><span class="bar-num">${v}</span></div>`).join('');
  const rejects = Object.entries(p.rejections || {}).map(([k, v]) => `<div class="funnel-row"><span>${esc(k)}</span><b>${v}</b></div>`).join('');
  const family = p.family;
  const goals = { reach: 'гонка', line: 'линия', zone: 'зона', eliminate: 'зачистка' };
  const caps = { none: 'без взятий', replace: 'замена', custodian: 'клещи', jump: 'прыжок' };
  const famRows = family ? [
    ...Object.entries(family.goal).sort((a, b) => b[1] - a[1]).map(([k, v]) => `<div class="funnel-row"><span>цель · ${goals[k] || k}</span><b>${v}</b></div>`),
    ...Object.entries(family.capture).sort((a, b) => b[1] - a[1]).map(([k, v]) => `<div class="funnel-row"><span>взятие · ${caps[k] || k}</span><b>${v}</b></div>`),
    ...Object.entries(family.placement).map(([k, v]) => `<div class="funnel-row"><span>${k}</span><b>${v}</b></div>`),
  ].join('') : '';
  const hist = (arr, alt) => `<div class="hist ${alt ? 'alt' : ''}">${(arr || []).map((v) => {
    const max = Math.max(1, ...(arr || []));
    return `<i style="height:${Math.max(2, (v / max) * 100)}%"></i>`;
  }).join('')}</div>`;
  const thresholds = r.meta.thresholds;
  return `
    <h4>Воронка</h4>
    <div class="funnel">${funnel.map(([k, v]) => `<div class="funnel-row"><span>${k}</span><b>${v}</b></div>`).join('')}</div>
    <p class="muted">${r.meta.elapsedMs ? duration(r.meta.elapsedMs) : ''} · ${p.attempts} попыток сэмплинга · ${p.gamesPlayed ?? '—'} партий · дедуп и мгновенные победы отсеяны до партий.</p>
    <h4>Почему отсеяны финалисты</h4>
    ${reasonRows || '<p class="muted">Все финалисты прошли пороги.</p>'}
    ${famRows ? `<h4>Семейства финала (${p.final})</h4><div class="funnel">${famRows}</div>` : ''}
    <h4>Отсев при генерации</h4>
    <div class="funnel">${rejects}</div>
    <h4>Распределение скора (скрин)</h4>
    ${hist(p.scoreHistogram, false)}
    <div class="seat-legend"><span>${num(p.scoreRange?.[0], 3)}</span><span>${num(p.scoreRange?.[1], 3)}</span></div>
    <h4>Распределение длины (глубокий прогон)</h4>
    ${hist(p.lengthHistogram, true)}
    <h4>Пороги</h4>
    <table class="matrix"><tbody>
      <tr><td>терминация</td><td class="rate">${pct(thresholds.termRate)}</td></tr>
      <tr><td>ничьи</td><td class="rate">${pct(thresholds.drawRate)}</td></tr>
      <tr><td>первый ход</td><td class="rate">${pct(thresholds.firstWinLow)}–${pct(thresholds.firstWinHigh)}</td></tr>
      <tr><td>greedy vs random</td><td class="rate">${pct(thresholds.greedyRate)}</td></tr>
      <tr><td>negamax vs greedy</td><td class="rate">${pct(thresholds.negamaxRate)}</td></tr>
      <tr><td>ветвление</td><td class="rate">${thresholds.branchLow}–${thresholds.branchHigh}</td></tr>
    </tbody></table>
    ${r.meta.calibrated ? '<p class="muted">Пороги калиброваны после первого прохода; исходные значения выше.</p>' : '<p class="muted">Калибровка не потребовалась.</p>'}
  `;
}

function renderQuick() {
  const s = state.current.stats;
  const items = [
    ['длина', `${num(s.meanLen, 1)}`, 'полуходов'],
    ['ветвление', `${num(s.branchMedian, 0)}`, 'медиана'],
    ['первый ход', pct(s.firstWinRate), 'побед'],
    ['жадный × случайный', pct(s.greedyRate), ''],
    ['negamax × жадный', pct(s.negamaxRate), ''],
    ['напряжение', pct(s.tension), ''],
  ];
  els.quick.innerHTML = items.map(([k, v, sub]) => `
    <div class="stat"><div class="k">${k}</div><div class="v">${v}${sub ? ` <small>${sub}</small>` : ''}</div></div>`).join('');
}

function buildReplay() {
  const c = state.current;
  const games = c.replays || [];
  if (!games.length) {
    state.replay = null;
    state.step = 0;
    return;
  }
  state.gameIndex = Math.max(0, Math.min(state.gameIndex, games.length - 1));
  const game = games[state.gameIndex];
  const st = initGame(c.params);
  const states = [cloneState(st)];
  for (const code of game.actions) {
    applyAction(st, c.params, code);
    states.push(cloneState(st));
  }
  state.step = Math.max(0, Math.min(state.step, states.length - 1));
  state.replay = { game, states };
}

function renderReplay() {
  const c = state.current;
  if (!c) return;
  const r = state.replay;
  const { ctx, w, h } = fitCanvas();
  if (!r) {
    drawBoard(ctx, w, h, c.params, initGame(c.params), {});
    els.scrub.max = '0';
    els.scrub.value = '0';
    els.ply.textContent = '0 / 0';
    els.result.textContent = 'Реплеев нет';
    els.gameTabs.innerHTML = '';
    return;
  }
  const max = r.states.length - 1;
  state.step = Math.max(0, Math.min(state.step, max));
  const st = r.states[state.step];
  const lastAction = state.step > 0 ? r.game.actions[state.step - 1] : null;
  const lastMover = state.step > 0 ? r.states[state.step - 1].turn : null;
  drawBoard(ctx, w, h, c.params, st, { lastAction, lastMover });
  els.scrub.max = String(max);
  els.scrub.value = String(state.step);
  els.ply.textContent = `${state.step} / ${max}`;
  renderGameTabs();
  renderResultLine();
}

function renderGameTabs() {
  const games = state.current?.replays || [];
  if (games.length < 2) {
    els.gameTabs.innerHTML = '';
    return;
  }
  els.gameTabs.innerHTML = games.map((g, i) => `
    <button class="game-tab ${i === state.gameIndex ? 'active' : ''}" data-game="${i}" title="${esc(g.label)}">${esc(g.label)}</button>`).join('');
}

function renderResultLine() {
  const r = state.replay;
  if (!r) return;
  const g = r.game;
  const max = r.states.length - 1;
  const name = state.current.name;
  const resultText = g.winner === 0
    ? 'ничья'
    : g.winner === 1 ? 'победа янтаря' : 'победа бирюзы';
  if (state.step === 0) {
    els.result.innerHTML = `<b>${esc(g.label)}</b> · старт · ${esc(name)}`;
    return;
  }
  const cap = g.caps[state.step - 1] || 0;
  const desc = actionText(g.actions[state.step - 1], state.current.params.size);
  const suffix = cap > 0 ? ` · взятие${cap > 1 ? ` ×${cap}` : ''}` : '';
  const end = state.step === max ? ` · <b>${resultText}</b>` : '';
  els.result.innerHTML = `<b>${esc(g.label)}</b> · ${esc(desc)}${suffix}${end}`;
}

function setStep(n) {
  if (!state.replay) return;
  state.step = Math.max(0, Math.min(state.replay.states.length - 1, n));
  renderReplay();
}

function stopPlay() {
  if (state.timer) {
    clearInterval(state.timer);
    state.timer = null;
  }
  els.play.textContent = '▶';
  els.play.setAttribute('aria-label', 'Проиграть');
}

function togglePlay() {
  if (!state.replay) return;
  if (state.timer) {
    stopPlay();
    return;
  }
  if (state.step >= state.replay.states.length - 1) state.step = 0;
  els.play.textContent = '❚❚';
  els.play.setAttribute('aria-label', 'Пауза');
  state.timer = setInterval(() => {
    if (state.step >= state.replay.states.length - 1) {
      stopPlay();
      return;
    }
    setStep(state.step + 1);
  }, 420);
}

function renderFinalists() {
  const list = top5();
  els.finalists.innerHTML = list.map((c) => `
    <button class="finalist ${c.rank === 1 ? 'winner' : ''} ${c.id === state.current.id ? 'active' : ''}" data-id="${esc(c.id)}">
      <span class="rank">${c.rank === 1 ? 'победитель' : `место ${c.rank}`}</span>
      <span class="name">${esc(c.name)}</span>
      <span class="f">${esc(c.rules.formula)}</span>
      <span class="bottom"><span class="sc">${c.score.toFixed(3)}</span><span class="${c.filters.ok ? '' : 'fail'}">${c.filters.ok ? 'фильтры ✓' : 'вне фильтров'}</span></span>
    </button>`).join('');
}

function selectCandidate(c) {
  if (!c || !state.result) return;
  if (state.current?.id === c.id) return;
  state.current = c;
  state.gameIndex = 0;
  state.step = 0;
  stopPlay();
  renderAll();
  document.querySelector('.board-card')?.scrollIntoView({ behavior: 'smooth', block: 'start' });
}

function showOverlay(title, kicker = 'поиск') {
  els.overlayKicker.textContent = kicker;
  els.overlayTitle.textContent = title;
  els.overlay.classList.remove('hidden');
  els.progressBar.parentElement.style.display = '';
  els.overlayRun.classList.add('hidden');
  els.progressBar.style.width = '0%';
}

function hideOverlay() {
  els.overlay.classList.add('hidden');
}

function updateProgress(p) {
  const [base, span, label] = PHASES[p.phase] || [0, 1, p.phase];
  const frac = p.total ? Math.min(1, p.done / p.total) : 0;
  const overall = p.phase === 'done' ? 1 : base + span * frac;
  els.progressBar.style.width = `${(overall * 100).toFixed(1)}%`;
  els.overlayTitle.textContent = label;
  const parts = [];
  if (p.total) parts.push(`${p.done}/${p.total}`);
  if (p.note) parts.push(p.note);
  if (p.elapsedMs) parts.push(duration(p.elapsedMs));
  els.overlayNote.textContent = parts.join(' · ') || 'работаю…';
}

function startRun(forceSeed) {
  const seed = Number(forceSeed || els.seed.value) || 1;
  stopPlay();
  showOverlay('Генерирую правила…');
  els.overlayNote.textContent = 'сэмплирую параметры, боты играют, фильтр отсеивает скуку';
  if (state.worker) {
    state.worker.terminate();
    state.worker = null;
  }
  try {
    state.worker = new Worker(new URL('../worker.js', import.meta.url), { type: 'module' });
  } catch (error) {
    showError(`Не удалось запустить Worker: ${error.message}`);
    return;
  }
  state.worker.onmessage = (event) => {
    const msg = event.data;
    if (msg.type === 'progress') {
      updateProgress(msg.progress);
    } else if (msg.type === 'result') {
      state.worker?.terminate();
      state.worker = null;
      applyResult(msg.result);
      hideOverlay();
    } else if (msg.type === 'error') {
      showError(msg.message, msg.stack);
    }
  };
  state.worker.onerror = (event) => {
    showError(event.message || 'Ошибка Worker');
  };
  state.worker.postMessage({ seed });
}

function showError(message, stack) {
  stopPlay();
  els.overlay.classList.remove('hidden');
  els.overlayKicker.textContent = 'ошибка';
  els.overlayTitle.textContent = 'Прогон не удался';
  els.progressBar.parentElement.style.display = 'none';
  els.overlayNote.textContent = message || 'неизвестная ошибка';
  els.overlayRun.classList.remove('hidden');
  els.overlayRun.textContent = 'Повторить';
  if (stack) console.error(stack);
}

function bootEmpty(error) {
  els.meta.textContent = 'Нет data/result.json — запустите прогон или откройте страницу через локальный сервер.';
  els.overlay.classList.remove('hidden');
  els.overlayKicker.textContent = 'нет данных';
  els.overlayTitle.textContent = 'Сначала прогон';
  els.progressBar.parentElement.style.display = 'none';
  els.overlayNote.textContent = `${error?.message || error} · python3 -m http.server 8080 → localhost:8080`;
  els.overlayRun.classList.remove('hidden');
}

async function boot() {
  try {
    const res = await fetch('data/result.json', { cache: 'no-store' });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const result = await res.json();
    applyResult(result);
  } catch (error) {
    bootEmpty(error);
  }
}

// Events.
els.tabs.addEventListener('click', (event) => {
  const btn = event.target.closest('.tab');
  if (!btn) return;
  state.tab = btn.dataset.tab;
  renderTabs();
  renderPanel();
});

els.finalists.addEventListener('click', (event) => {
  const btn = event.target.closest('.finalist');
  if (!btn) return;
  const card = top5().find((c) => c.id === btn.dataset.id);
  selectCandidate(card);
});

els.gameTabs.addEventListener('click', (event) => {
  const btn = event.target.closest('.game-tab');
  if (!btn) return;
  state.gameIndex = Number(btn.dataset.game);
  state.step = 0;
  stopPlay();
  buildReplay();
  renderReplay();
});

els.prev.addEventListener('click', () => { stopPlay(); setStep(state.step - 1); });
els.next.addEventListener('click', () => { stopPlay(); setStep(state.step + 1); });
els.play.addEventListener('click', togglePlay);
els.scrub.addEventListener('input', (event) => { stopPlay(); setStep(Number(event.target.value)); });
els.run.addEventListener('click', () => startRun());
els.overlayRun.addEventListener('click', () => startRun());
els.download.addEventListener('click', () => {
  if (!state.result) return;
  const blob = new Blob([JSON.stringify(state.result, null, 2)], { type: 'application/json' });
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = `game-foundry-seed-${state.result.meta.seed}.json`;
  a.click();
  URL.revokeObjectURL(a.href);
});

document.addEventListener('keydown', (event) => {
  if (event.target.matches('input, textarea, select')) return;
  if (!state.result || els.overlay.classList.contains('hidden') === false) return;
  if (event.key === 'ArrowLeft') { event.preventDefault(); stopPlay(); setStep(state.step - 1); }
  if (event.key === 'ArrowRight') { event.preventDefault(); stopPlay(); setStep(state.step + 1); }
  if (event.key === ' ') {
    const tag = document.activeElement?.tagName;
    if (tag === 'BUTTON') return;
    event.preventDefault();
    togglePlay();
  }
});

let resizeRaf = 0;
window.addEventListener('resize', () => {
  cancelAnimationFrame(resizeRaf);
  resizeRaf = requestAnimationFrame(() => {
    if (state.replay) renderReplay();
  });
});

boot();
