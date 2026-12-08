import { pick, randInt, shuffle } from './rng.js';

/** The whole rule universe: an abstract 2-player perfect-information game on a square grid. */

export const CAPTURE_WORDS = {
  none: 'без взятий',
  replace: 'замена',
  custodian: 'клещи',
  jump: 'прыжок',
};

export const GOAL_WORDS = {
  reach: 'гонка',
  line: 'линия',
  zone: 'зона',
  eliminate: 'зачистка',
};

const GOALS = ['reach', 'line', 'zone', 'eliminate'];
const CAPTURES = ['none', 'replace', 'replace', 'custodian', 'jump'];
const STARTS = ['back', 'back', 'corners', 'diagonal'];

export function sampleParams(rng) {
  for (let attempt = 0; attempt < 50; attempt++) {
    const size = pick(rng, [5, 6, 7]);
    const p = {
      size,
      dirs: pick(rng, [4, 4, 8]),
      move: pick(rng, ['step', 'step', 'slide']),
      capture: pick(rng, CAPTURES),
      goal: pick(rng, GOALS),
      start: pick(rng, STARTS),
      pieces: randInt(rng, 3, 6),
      placements: pick(rng, [0, 0, 0, 0, 1, 1, 2]),
      placeZone: pick(rng, ['ownHalf', 'ownHalf', 'any']),
      lineK: 0,
      zoneK: 0,
    };
    if (p.capture === 'jump') p.move = 'step';
    if (p.goal === 'line') p.lineK = pick(rng, size >= 6 ? [3, 4, 4] : [3, 4]);
    if (p.goal === 'zone') p.zoneK = randInt(rng, 2, 3);
    if (p.goal === 'eliminate' && p.capture === 'none') p.capture = 'replace';
    if (p.start === 'diagonal') p.pieces = Math.min(p.pieces, size - 1);
    if (p.start === 'corners') p.pieces = Math.min(p.pieces, 4);
    if (p.start === 'diagonal' && p.pieces > Math.floor((size - 1) / 2)) p.start = pick(rng, ['back', 'corners']);
    if (p.start === 'diagonal' && p.goal === 'line') p.start = pick(rng, ['back', 'corners']);
    if (p.placements === 0) p.placeZone = 'ownHalf';
    if (validateParams(p).ok) return p;
  }
  return null;
}

/** Structural validity only. Start-position termination is checked by the engine. */
export function validateParams(p) {
  if (!p || typeof p !== 'object') return { ok: false, reason: 'not an object' };
  if (![5, 6, 7].includes(p.size)) return { ok: false, reason: 'size' };
  if (![4, 8].includes(p.dirs)) return { ok: false, reason: 'dirs' };
  if (!['step', 'slide'].includes(p.move)) return { ok: false, reason: 'move' };
  if (!['none', 'replace', 'custodian', 'jump'].includes(p.capture)) return { ok: false, reason: 'capture' };
  if (!GOALS.includes(p.goal)) return { ok: false, reason: 'goal' };
  if (!['back', 'corners', 'diagonal'].includes(p.start)) return { ok: false, reason: 'start' };
  if (!Number.isInteger(p.pieces) || p.pieces < 3 || p.pieces > 6) return { ok: false, reason: 'pieces' };
  if (!Number.isInteger(p.placements) || p.placements < 0 || p.placements > 2) return { ok: false, reason: 'placements' };
  if (!['ownHalf', 'any'].includes(p.placeZone)) return { ok: false, reason: 'placeZone' };
  if (p.capture === 'jump' && p.move !== 'step') return { ok: false, reason: 'jump needs step' };
  if (p.goal === 'eliminate' && p.capture === 'none') return { ok: false, reason: 'eliminate needs capture' };
  if (p.goal === 'line') {
    if (![3, 4].includes(p.lineK) || p.lineK > p.size) return { ok: false, reason: 'lineK' };
    if (p.lineK > p.pieces + p.placements) return { ok: false, reason: 'line unreachable' };
  }
  if (p.goal === 'zone') {
    const n = p.size;
    const lo = n % 2 ? Math.floor(n / 2) - 1 : n / 2 - 1;
    const span = n % 2 ? 3 : 2;
    const zoneCells = span * span;
    if (![2, 3].includes(p.zoneK) || p.zoneK > zoneCells) return { ok: false, reason: 'zoneK' };
    if (lo < 0 || lo + span > n) return { ok: false, reason: 'zone' };
    if (p.zoneK > p.pieces + p.placements) return { ok: false, reason: 'zone unreachable' };
  }
  if (p.start === 'corners' && p.pieces > 4) return { ok: false, reason: 'corner pieces' };
  if (p.start === 'diagonal' && p.pieces > Math.floor((p.size - 1) / 2)) return { ok: false, reason: 'diagonal pieces' };
  if (p.start === 'back' && p.pieces > 2 * p.size) return { ok: false, reason: 'back pieces' };
  return { ok: true };
}

export function paramsKey(p) {
  return [
    p.size, p.dirs, p.move, p.capture, p.goal, p.start, p.pieces,
    p.placements, p.placeZone, p.lineK, p.zoneK,
  ].join('|');
}

export function mutateParams(parent, rng) {
  for (let attempt = 0; attempt < 40; attempt++) {
    const p = { ...parent };
    const keys = shuffle(rng, ['size', 'dirs', 'move', 'capture', 'goal', 'start', 'pieces', 'placements', 'placeZone']);
    const count = rng() < 0.65 ? 1 : 2;
    for (let i = 0; i < count; i++) {
      const k = keys[i];
      switch (k) {
        case 'size': p.size = pick(rng, [5, 6, 7]); break;
        case 'dirs': p.dirs = pick(rng, [4, 8]); break;
        case 'move': p.move = pick(rng, ['step', 'slide']); break;
        case 'capture': p.capture = pick(rng, CAPTURES); break;
        case 'goal': p.goal = pick(rng, GOALS); break;
        case 'start': p.start = pick(rng, STARTS); break;
        case 'pieces': p.pieces = randInt(rng, 3, 6); break;
        case 'placements': p.placements = pick(rng, [0, 0, 1, 1, 2]); break;
        case 'placeZone': p.placeZone = pick(rng, ['ownHalf', 'any']); break;
      }
    }
    // Re-derive dependent fields.
    if (p.capture === 'jump') p.move = 'step';
    if (p.goal === 'line') {
      p.lineK = pick(rng, p.size >= 6 ? [3, 4, 4] : [3, 4]);
      p.zoneK = 0;
    } else if (p.goal === 'zone') {
      p.zoneK = randInt(rng, 2, 3);
      p.lineK = 0;
    } else {
      p.lineK = 0;
      p.zoneK = 0;
    }
    if (p.goal === 'eliminate' && p.capture === 'none') p.capture = 'replace';
    if (p.start === 'diagonal') p.pieces = Math.min(p.pieces, p.size - 1);
    if (p.start === 'corners') p.pieces = Math.min(p.pieces, 4);
    if (p.start === 'diagonal' && p.pieces > Math.floor((p.size - 1) / 2)) p.start = pick(rng, ['back', 'corners']);
    if (p.start === 'diagonal' && p.goal === 'line') p.start = pick(rng, ['back', 'corners']);
    if (p.placements === 0) p.placeZone = 'ownHalf';
    if (validateParams(p).ok) return p;
  }
  return null;
}

export function describeParams(p) {
  const n = p.size;
  const stones = (k) => (k >= 2 && k <= 4 ? 'камня' : 'камней');
  const dirs = p.dirs === 8 ? 'восьми направлениям' : 'четырём направлениям';
  const board = `Поле ${n}×${n}. Ходы по ${dirs}.`;
  const start = {
    back: `У каждого ${p.pieces} ${stones(p.pieces)}: два ряда у своего края, ближе к центру.`,
    corners: `У каждого ${p.pieces} ${stones(p.pieces)} в своём углу.`,
    diagonal: `У каждого ${p.pieces} ${stones(p.pieces)} по диагонали от своего угла.`,
  }[p.start];
  const move = p.move === 'slide'
    ? 'Камень скользит по прямой на любое расстояние, пока путь свободен.'
    : 'Камень шагает на соседнюю клетку.';
  const capture = {
    none: 'Взятий нет: камни только блокируют друг друга.',
    replace: 'Войдя на клетку противника, вы снимаете его камень.',
    custodian: 'Если после хода вражеский камень зажат между вашим ходившим камнем и другим вашим камнем по прямой, он снимается.',
    jump: 'Можно прыгать через соседний вражеский камень на пустую клетку за ним; прыжок снимает этот камень.',
  }[p.capture];
  const placement = p.placements === 0
    ? 'Выставление камней недоступно.'
    : `Вместо хода можно ${p.placements === 1 ? 'один раз' : 'два раза'} за партию выставить новый камень ${p.placeZone === 'any' ? 'на любую пустую клетку' : 'в своей половине'}.`;
  const goal = {
    reach: 'Победа: провести свой камень в дальний ряд.',
    line: `Победа: выстроить ${p.lineK} своих ${stones(p.lineK)} в непрерывную линию${p.dirs === 8 ? ' по вертикали, горизонтали или диагонали' : ' по вертикали или горизонтали'}.`,
    zone: `Победа: собрать ${p.zoneK} своих ${stones(p.zoneK)} в центральном квадрате.`,
    eliminate: 'Победа: снять все камни противника.',
  }[p.goal];
  const end = `${p.goal === 'eliminate' ? '' : 'Если у противника не осталось камней, вы побеждаете досрочно. '}Если у игрока нет ходов, он проигрывает. Если за 200 полуходов никто не победил — ничья.`;
  const formula = [
    `${n}×${n}`,
    p.move === 'slide' ? 'скольжение' : 'шаг',
    CAPTURE_WORDS[p.capture],
    p.goal === 'line' ? `линия ${p.lineK}` : p.goal === 'zone' ? `зона ${p.zoneK}` : GOAL_WORDS[p.goal],
  ].join(' · ');
  return {
    formula,
    board, start, move, capture, placement, goal, end,
    tags: [
      p.move === 'slide' ? 'slide' : 'step',
      p.capture,
      p.goal,
      p.placements ? 'placement' : 'movement-only',
      p.dirs === 8 ? 'diagonals' : 'orthogonal',
    ],
  };
}
