import { decodeAction } from './game.js';

const C = {
  plate: '#faf7ef',
  plateEdge: '#171612',
  grid: 'rgba(23,22,18,0.18)',
  gridStrong: '#171612',
  p1: '#171612',
  p2: '#c93d2e',
  p1dim: 'rgba(23,22,18,0.05)',
  p2dim: 'rgba(201,61,46,0.055)',
  zone: 'rgba(201,61,46,0.07)',
  zoneEdge: 'rgba(201,61,46,0.55)',
  label: '#6f6a5f',
};

export function drawBoard(ctx, w, h, p, st, opts = {}) {
  const n = p.size;
  ctx.clearRect(0, 0, w, h);
  const pad = Math.min(w, h) * 0.062;
  const side = Math.min(w, h) - pad * 2;
  const cell = side / n;
  const x0 = (w - side) / 2;
  const y0 = (h - side) / 2;

  // Board plate: a flat printed sheet, no frame effects.
  ctx.fillStyle = C.plate;
  ctx.fillRect(x0 - 8, y0 - 8, side + 16, side + 16);
  ctx.strokeStyle = C.plateEdge;
  ctx.lineWidth = 1;
  ctx.strokeRect(x0 - 7.5, y0 - 7.5, side + 15, side + 15);

  // Home bands.
  const band = Math.min(2, n);
  ctx.fillStyle = C.p1dim;
  ctx.fillRect(x0, y0, side, cell * band);
  ctx.fillStyle = C.p2dim;
  ctx.fillRect(x0, y0 + side - cell * band, side, cell * band);

  // Goal zone.
  if (p.goal === 'zone') {
    const span = n % 2 ? 3 : 2;
    const lo = n % 2 ? Math.floor(n / 2) - 1 : n / 2 - 1;
    ctx.fillStyle = C.zone;
    ctx.fillRect(x0 + lo * cell, y0 + lo * cell, span * cell, span * cell);
    ctx.save();
    ctx.setLineDash([4, 4]);
    ctx.strokeStyle = C.zoneEdge;
    ctx.lineWidth = 1;
    ctx.strokeRect(x0 + lo * cell + 0.5, y0 + lo * cell + 0.5, span * cell - 1, span * cell - 1);
    ctx.restore();
  }

  // Far-row goal hints.
  if (p.goal === 'reach') {
    ctx.save();
    ctx.setLineDash([5, 5]);
    ctx.lineWidth = 2;
    ctx.strokeStyle = C.p1;
    ctx.beginPath();
    ctx.moveTo(x0 + 2, y0 + side - 1);
    ctx.lineTo(x0 + side - 2, y0 + side - 1);
    ctx.stroke();
    ctx.strokeStyle = C.p2;
    ctx.beginPath();
    ctx.moveTo(x0 + 2, y0 + 1);
    ctx.lineTo(x0 + side - 2, y0 + 1);
    ctx.stroke();
    ctx.restore();
  }

  // Board cells.
  for (let r = 0; r < n; r++) {
    for (let c = 0; c < n; c++) {
      if ((r + c) % 2 === 0) {
        ctx.fillStyle = 'rgba(23,22,18,0.018)';
        ctx.fillRect(x0 + c * cell, y0 + r * cell, cell, cell);
      }
    }
  }

  ctx.strokeStyle = C.grid;
  ctx.lineWidth = 1;
  for (let i = 0; i <= n; i++) {
    const x = Math.round(x0 + i * cell) + 0.5;
    const y = Math.round(y0 + i * cell) + 0.5;
    ctx.beginPath();
    ctx.moveTo(x, y0);
    ctx.lineTo(x, y0 + side);
    ctx.stroke();
    ctx.beginPath();
    ctx.moveTo(x0, y);
    ctx.lineTo(x0 + side, y);
    ctx.stroke();
  }
  ctx.strokeStyle = C.gridStrong;
  ctx.lineWidth = 1.5;
  ctx.strokeRect(x0 + 0.5, y0 + 0.5, side - 1, side - 1);

  // Coordinates.
  const fs = Math.max(9, Math.min(12, cell * 0.2));
  ctx.fillStyle = C.label;
  ctx.font = `500 ${fs}px ui-monospace, SFMono-Regular, Menlo, monospace`;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  for (let c = 0; c < n; c++) {
    ctx.fillText(String.fromCharCode(97 + c), x0 + c * cell + cell / 2, y0 + side + pad * 0.55);
  }
  ctx.textAlign = 'right';
  for (let r = 0; r < n; r++) {
    ctx.fillText(String(r + 1), x0 - pad * 0.35, y0 + r * cell + cell / 2);
  }

  // Last move path under pieces.
  const last = opts.lastAction;
  if (last) {
    const a = decodeAction(last);
    const mover = opts.lastMover ?? 0;
    const color = mover === 0 ? C.p1 : C.p2;
    ctx.save();
    ctx.strokeStyle = color;
    ctx.globalAlpha = 0.6;
    ctx.lineWidth = Math.max(1.5, cell * 0.035);
    ctx.setLineDash([Math.max(3, cell * 0.1), Math.max(3, cell * 0.09)]);
    if (a.t !== 2) {
      const fx = x0 + (a.from % n) * cell + cell / 2;
      const fy = y0 + Math.floor(a.from / n) * cell + cell / 2;
      const tx = x0 + (a.to % n) * cell + cell / 2;
      const ty = y0 + Math.floor(a.to / n) * cell + cell / 2;
      ctx.beginPath();
      ctx.moveTo(fx, fy);
      ctx.lineTo(tx, ty);
      ctx.stroke();
    }
    ctx.restore();
  }

  // Pieces: filled square vs outlined square, readable without color.
  const s = cell * 0.46;
  for (let i = 0; i < st.cells.length; i++) {
    const v = st.cells[i];
    if (!v) continue;
    const cx = x0 + (i % n) * cell + cell / 2;
    const cy = y0 + Math.floor(i / n) * cell + cell / 2;
    if (v === 1) {
      ctx.fillStyle = C.p1;
      ctx.fillRect(cx - s / 2, cy - s / 2, s, s);
    } else {
      ctx.strokeStyle = C.p2;
      ctx.lineWidth = Math.max(2, cell * 0.065);
      ctx.strokeRect(cx - s / 2, cy - s / 2, s, s);
      const t = s * 0.28;
      ctx.fillStyle = C.p2;
      ctx.fillRect(cx - t / 2, cy - t / 2, t, t);
    }
  }

  // Last-move destination marker.
  if (last) {
    const a = decodeAction(last);
    const mover = opts.lastMover ?? 0;
    const color = mover === 0 ? C.p1 : C.p2;
    const tx = x0 + (a.to % n) * cell + cell / 2;
    const ty = y0 + Math.floor(a.to / n) * cell + cell / 2;
    const r = cell * 0.41;
    ctx.strokeStyle = color;
    ctx.globalAlpha = 0.9;
    ctx.lineWidth = 1;
    ctx.setLineDash([3, 2]);
    ctx.strokeRect(tx - r, ty - r, r * 2, r * 2);
    ctx.setLineDash([]);
    ctx.globalAlpha = 1;
  }
}
