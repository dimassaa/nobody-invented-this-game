/**
 * Generic engine for a family of abstract 2-player games on a square grid.
 * Rules are a parameter object; all evaluation reads the goal from those parameters.
 */

export const MAX_PLY = 200;
export const DRAW = 0;

const DIRS4 = [[-1, 0], [1, 0], [0, -1], [0, 1]];
const DIRS8 = [[-1, 0], [1, 0], [0, -1], [0, 1], [-1, -1], [-1, 1], [1, -1], [1, 1]];

const DERIVED = new WeakMap();

function orderCenterOut(n) {
  const mid = (n - 1) / 2;
  return [...Array(n).keys()].sort((a, b) => Math.abs(a - mid) - Math.abs(b - mid) || a - b);
}

function buildStart(p) {
  const n = p.size;
  const k = p.pieces;
  const cells = [];
  if (p.start === 'back') {
    const cols = orderCenterOut(n);
    outer:
    for (const c of cols) {
      for (let r = 0; r < 2; r++) {
        cells.push(r * n + c);
        if (cells.length === k) break outer;
      }
    }
  } else if (p.start === 'corners') {
    const corner = [[0, 0], [0, 1], [1, 0], [1, 1]];
    corner.sort((a, b) => (a[0] + a[1]) - (b[0] + b[1]) || a[0] - b[0]);
    for (let i = 0; i < k; i++) cells.push(corner[i][0] * n + corner[i][1]);
  } else {
    for (let i = 0; i < k; i++) cells.push(i * n + i);
  }
  const mirrored = cells.map((idx) => n * n - 1 - idx);
  return [cells, mirrored];
}

export function centerZone(n) {
  const span = n % 2 ? 3 : 2;
  const lo = n % 2 ? Math.floor(n / 2) - 1 : n / 2 - 1;
  const out = [];
  for (let r = lo; r < lo + span; r++) {
    for (let c = lo; c < lo + span; c++) out.push(r * n + c);
  }
  return out;
}

function buildLines(n, dirs) {
  const lines = [];
  for (let r = 0; r < n; r++) {
    const line = [];
    for (let c = 0; c < n; c++) line.push(r * n + c);
    if (line.length >= 2) lines.push(line);
  }
  for (let c = 0; c < n; c++) {
    const line = [];
    for (let r = 0; r < n; r++) line.push(r * n + c);
    if (line.length >= 2) lines.push(line);
  }
  if (dirs === 8) {
    for (let c = 0; c < n - 1; c++) {
      const line = [];
      for (let r = 0; r < n && c + (r) < n; r++) line.push(r * n + (c + r));
      if (line.length >= 2) lines.push(line);
    }
    for (let r = 1; r < n - 1; r++) {
      const line = [];
      for (let k = 0; r + k < n; k++) line.push((r + k) * n + k);
      if (line.length >= 2) lines.push(line);
    }
    for (let c = 1; c < n; c++) {
      const line = [];
      for (let r = 0; r < n && c - r >= 0; r++) line.push(r * n + (c - r));
      if (line.length >= 2) lines.push(line);
    }
    for (let r = 1; r < n - 1; r++) {
      const line = [];
      for (let k = 0; r + k < n; k++) line.push((r + k) * n + (n - 1 - k));
      if (line.length >= 2) lines.push(line);
    }
  }
  return lines;
}

export function getDerived(p) {
  let d = DERIVED.get(p);
  if (d) return d;
  const n = p.size;
  const dirs = p.dirs === 8 ? DIRS8 : DIRS4;
  const start = buildStart(p);
  const zone = p.goal === 'zone' ? centerZone(n) : [];
  const lines = buildLines(n, p.dirs);
  const byCell = Array.from({ length: n * n }, () => []);
  for (const line of lines) for (const idx of line) byCell[idx].push(line);
  const centrality = new Float32Array(n * n);
  const mid = (n - 1) / 2;
  for (let r = 0; r < n; r++) {
    for (let c = 0; c < n; c++) {
      centrality[r * n + c] = 1 - Math.max(Math.abs(r - mid), Math.abs(c - mid)) / (mid || 1);
    }
  }
  const half = Math.floor(n / 2);
  d = {
    n,
    dirs,
    start,
    zone,
    lines,
    byCell,
    centrality,
    lineK: p.lineK || 3,
    zoneK: p.zoneK || 2,
    halfRows: [[0, half - 1], [n - half, n - 1]],
  };
  DERIVED.set(p, d);
  return d;
}

export function initGame(p) {
  const d = getDerived(p);
  const cells = new Int8Array(d.n * d.n);
  for (const idx of d.start[0]) cells[idx] = 1;
  for (const idx of d.start[1]) cells[idx] = 2;
  let c0 = 0;
  let c1 = 0;
  for (let i = 0; i < cells.length; i++) {
    if (cells[i] === 1) c0++;
    else if (cells[i] === 2) c1++;
  }
  return {
    cells,
    turn: 0,
    ply: 0,
    placementsLeft: [p.placements, p.placements],
    counts: [c0, c1],
    winner: -1,
  };
}

export function cloneState(st) {
  return {
    cells: st.cells.slice(),
    turn: st.turn,
    ply: st.ply,
    placementsLeft: st.placementsLeft.slice(),
    counts: st.counts.slice(),
    winner: st.winner,
  };
}

export function decodeAction(code) {
  if (code >= 20000) return { t: 2, from: -1, to: code - 20000 };
  if (code >= 10000) {
    const x = code - 10000;
    return { t: 1, from: Math.floor(x / 100), to: x % 100 };
  }
  return { t: 0, from: Math.floor(code / 100), to: code % 100 };
}

export function legalActions(st, p) {
  const d = getDerived(p);
  const n = d.n;
  const cells = st.cells;
  const me = st.turn;
  const val = me + 1;
  const opp = 3 - val;
  const out = [];
  for (let i = 0; i < cells.length; i++) {
    if (cells[i] !== val) continue;
    const r = Math.floor(i / n);
    const c = i % n;
    for (const [dr, dc] of d.dirs) {
      if (p.move === 'slide') {
        let rr = r + dr;
        let cc = c + dc;
        while (rr >= 0 && rr < n && cc >= 0 && cc < n) {
          const j = rr * n + cc;
          const o = cells[j];
          if (o === 0) out.push(i * 100 + j);
          else {
            if (o === opp && p.capture === 'replace') out.push(i * 100 + j);
            break;
          }
          rr += dr;
          cc += dc;
        }
      } else {
        const rr = r + dr;
        const cc = c + dc;
        if (rr < 0 || rr >= n || cc < 0 || cc >= n) continue;
        const j = rr * n + cc;
        const o = cells[j];
        if (o === 0) out.push(i * 100 + j);
        else if (o === opp) {
          if (p.capture === 'replace') out.push(i * 100 + j);
          else if (p.capture === 'jump') {
            const br = rr + dr;
            const bc = cc + dc;
            if (br >= 0 && br < n && bc >= 0 && bc < n && cells[br * n + bc] === 0) {
              out.push(10000 + i * 100 + br * n + bc);
            }
          }
        }
      }
    }
  }
  if (st.placementsLeft[me] > 0) {
    const half = d.halfRows[me];
    for (let i = 0; i < cells.length; i++) {
      if (cells[i] !== 0) continue;
      if (p.placeZone !== 'any') {
        const r = Math.floor(i / n);
        if (r < half[0] || r > half[1]) continue;
      }
      out.push(20000 + i);
    }
  }
  return out;
}

function flanks(st, p, idx, val) {
  const d = getDerived(p);
  const n = d.n;
  const opp = 3 - val;
  const r = Math.floor(idx / n);
  const c = idx % n;
  const hits = [];
  for (const [dr, dc] of d.dirs) {
    const r1 = r + dr;
    const c1 = c + dc;
    const r2 = r + 2 * dr;
    const c2 = c + 2 * dc;
    if (r2 < 0 || r2 >= n || c2 < 0 || c2 >= n) continue;
    const i1 = r1 * n + c1;
    const i2 = r2 * n + c2;
    if (st.cells[i1] === opp && st.cells[i2] === val) hits.push(i1);
  }
  return hits;
}

/** Mutates state. Returns an undo record. Goal completion is checked here; stalemate is not. */
export function applyAction(st, p, code) {
  const d = getDerived(p);
  const n = d.n;
  const cells = st.cells;
  const me = st.turn;
  const val = me + 1;
  const opp = 3 - val;
  const undo = {
    code,
    caps: [],
    counts: [st.counts[0], st.counts[1]],
    placements: [st.placementsLeft[0], st.placementsLeft[1]],
    turn: st.turn,
    ply: st.ply,
    winner: st.winner,
  };
  let to;
  if (code >= 20000) {
    to = code - 20000;
    cells[to] = val;
    st.counts[me]++;
    st.placementsLeft[me]--;
  } else {
    const jump = code >= 10000;
    const x = jump ? code - 10000 : code;
    const from = Math.floor(x / 100);
    to = x % 100;
    const occupant = cells[to];
    cells[from] = 0;
    if (occupant === opp) {
      undo.caps.push([to, occupant]);
      st.counts[1 - me]--;
    }
    cells[to] = val;
    if (jump) {
      const fr = Math.floor(from / n);
      const fc = from % n;
      const tr = Math.floor(to / n);
      const tc = to % n;
      const mid = ((fr + tr) / 2) * n + (fc + tc) / 2;
      if (cells[mid] === opp) {
        undo.caps.push([mid, opp]);
        cells[mid] = 0;
        st.counts[1 - me]--;
      }
    } else if (p.capture === 'custodian') {
      for (const idx of flanks(st, p, to, val)) {
        if (cells[idx] === opp) {
          undo.caps.push([idx, opp]);
          cells[idx] = 0;
          st.counts[1 - me]--;
        }
      }
    }
  }
  st.ply++;
  if (st.counts[1 - me] === 0 || goalReachedAfter(st, p, me, to)) {
    st.winner = val;
  } else if (st.ply >= MAX_PLY) {
    st.winner = DRAW;
  }
  st.turn = 1 - me;
  return undo;
}

export function undoAction(st, p, undo) {
  const { code } = undo;
  const cells = st.cells;
  const val = undo.turn + 1;
  if (code >= 20000) {
    cells[code - 20000] = 0;
  } else {
    const jump = code >= 10000;
    const x = jump ? code - 10000 : code;
    const from = Math.floor(x / 100);
    const to = x % 100;
    cells[to] = 0;
    cells[from] = val;
    for (const [idx, v] of undo.caps) cells[idx] = v;
  }
  st.counts[0] = undo.counts[0];
  st.counts[1] = undo.counts[1];
  st.placementsLeft[0] = undo.placements[0];
  st.placementsLeft[1] = undo.placements[1];
  st.turn = undo.turn;
  st.ply = undo.ply;
  st.winner = undo.winner;
}

function countZone(st, p, pl) {
  const d = getDerived(p);
  let n = 0;
  for (const idx of d.zone) if (st.cells[idx] === pl + 1) n++;
  return n;
}

export function longestRun(st, p, pl) {
  const d = getDerived(p);
  const val = pl + 1;
  let best = 0;
  for (const line of d.lines) {
    let run = 0;
    for (const idx of line) {
      if (st.cells[idx] === val) {
        run++;
        if (run > best) best = run;
      } else run = 0;
    }
    if (best >= d.lineK) return best;
  }
  return best;
}

function lineReachedAt(st, p, pl, to) {
  const d = getDerived(p);
  const val = pl + 1;
  for (const line of d.byCell[to]) {
    let run = 0;
    for (const idx of line) {
      if (st.cells[idx] === val) {
        run++;
        if (run >= d.lineK) return true;
      } else run = 0;
    }
  }
  return false;
}

/** Full check; used for the initial position. */
export function goalReached(st, p, pl) {
  if (st.counts[1 - pl] === 0) return true;
  card: {
    if (p.goal === 'reach') {
      const far = pl === 0 ? p.size - 1 : 0;
      const start = far * p.size;
      for (let i = start; i < start + p.size; i++) if (st.cells[i] === pl + 1) return true;
      break card;
    }
    if (p.goal === 'line') return longestRun(st, p, pl) >= getDerived(p).lineK;
    if (p.goal === 'zone') return countZone(st, p, pl) >= getDerived(p).zoneK;
  }
  return false;
}

/** Only lines through `to` can newly complete a line goal. */
export function goalReachedAfter(st, p, pl, to) {
  if (st.counts[1 - pl] === 0) return true;
  if (p.goal === 'line') return lineReachedAt(st, p, pl, to);
  if (p.goal === 'reach') {
    const far = pl === 0 ? p.size - 1 : 0;
    return Math.floor(to / p.size) === far;
  }
  if (p.goal === 'zone') return countZone(st, p, pl) >= getDerived(p).zoneK;
  return false;
}

export function goalProgress(st, p, pl) {
  const d = getDerived(p);
  if (st.counts[pl] === 0) return 0;
  if (p.goal === 'reach') {
    let best = 0;
    for (let i = 0; i < st.cells.length; i++) {
      if (st.cells[i] !== pl + 1) continue;
      const r = Math.floor(i / d.n);
      const adv = pl === 0 ? r / (d.n - 1) : (d.n - 1 - r) / (d.n - 1);
      if (adv > best) best = adv;
    }
    return Math.min(1, best);
  }
  if (p.goal === 'line') return Math.min(1, longestRun(st, p, pl) / d.lineK);
  if (p.goal === 'zone') return Math.min(1, countZone(st, p, pl) / d.zoneK);
  return Math.min(1, 1 - st.counts[1 - pl] / Math.max(1, p.pieces));
}

function centralitySum(st, d, pl) {
  let s = 0;
  for (let i = 0; i < st.cells.length; i++) if (st.cells[i] === pl + 1) s += d.centrality[i];
  return s;
}

function pseudoMobility(st, p, pl) {
  const d = getDerived(p);
  const n = d.n;
  const cells = st.cells;
  const val = pl + 1;
  const opp = 3 - val;
  let m = 0;
  for (let i = 0; i < cells.length; i++) {
    if (cells[i] !== val) continue;
    const r = Math.floor(i / n);
    const c = i % n;
    for (const [dr, dc] of d.dirs) {
      if (p.move === 'slide') {
        let rr = r + dr;
        let cc = c + dc;
        while (rr >= 0 && rr < n && cc >= 0 && cc < n) {
          const o = cells[rr * n + cc];
          if (o === 0) m++;
          else {
            if (o === opp && p.capture === 'replace') m++;
            break;
          }
          rr += dr;
          cc += dc;
        }
      } else {
        const rr = r + dr;
        const cc = c + dc;
        if (rr < 0 || rr >= n || cc < 0 || cc >= n) continue;
        const o = cells[rr * n + cc];
        if (o === 0) m++;
        else if (o === opp && p.capture === 'replace') m++;
        else if (o === opp && p.capture === 'jump') {
          const br = rr + dr;
          const bc = cc + dc;
          if (br >= 0 && br < n && bc >= 0 && bc < n && cells[br * n + bc] === 0) m++;
        }
      }
    }
  }
  if (st.placementsLeft[pl] > 0) m += 2;
  return m;
}

function exposed(st, p, pl) {
  const n = p.size;
  const cells = st.cells;
  let count = 0;
  for (let i = 0; i < cells.length; i++) {
    if (cells[i] !== pl + 1) continue;
    const r = Math.floor(i / n);
    const c = i % n;
    let hit = false;
    for (const [dr, dc] of DIRS8) {
      const rr = r + dr;
      const cc = c + dc;
      if (rr < 0 || rr >= n || cc < 0 || cc >= n) continue;
      if (cells[rr * n + cc] === 3 - (pl + 1)) { hit = true; break; }
    }
    if (hit) count++;
  }
  return count;
}

export function evalState(st, p, pl, w) {
  const me = pl;
  const op = 1 - pl;
  const mat = (st.counts[me] - st.counts[op]) / p.pieces;
  const goal = goalProgress(st, p, me) - goalProgress(st, p, op);
  const mob = (pseudoMobility(st, p, me) - pseudoMobility(st, p, op)) / 20;
  const d = getDerived(p);
  const cen = (centralitySum(st, d, me) - centralitySum(st, d, op)) / p.pieces;
  const safety = (exposed(st, p, op) - exposed(st, p, me)) / p.pieces;
  return w.mat * mat + w.goal * goal + w.mob * mob + w.center * cen + w.safety * safety;
}

export function coord(idx, n) {
  const r = Math.floor(idx / n);
  const c = idx % n;
  return String.fromCharCode(97 + c) + (r + 1);
}

export function actionText(code, n) {
  const a = decodeAction(code);
  if (a.t === 2) return `${coord(a.to, n)} · выставление`;
  if (a.t === 1) return `${coord(a.from, n)} → ${coord(a.to, n)} · прыжок`;
  return `${coord(a.from, n)} → ${coord(a.to, n)}`;
}

/** Reject starts that are already won or blocked. */
export function playableStart(p) {
  const st = initGame(p);
  if (goalReached(st, p, 0) || goalReached(st, p, 1)) return { ok: false, reason: 'instant-goal' };
  if (legalActions(st, p).length === 0) return { ok: false, reason: 'no-start-moves' };
  return { ok: true, state: st };
}
