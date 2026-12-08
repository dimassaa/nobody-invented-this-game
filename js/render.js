import { decodeAction } from './game.js';

const C = {
  plate: '#0a0e13',
  plateEdge: 'rgba(255,255,255,0.10)',
  grid: 'rgba(255,255,255,0.075)',
  gridStrong: 'rgba(255,255,255,0.14)',
  p1: '#f0b45a',
  p2: '#5fd0df',
  p1dim: 'rgba(240,180,90,0.05)',
  p2dim: 'rgba(95,208,223,0.05)',
  zone: 'rgba(185,162,255,0.07)',
  zoneEdge: 'rgba(185,162,255,0.28)',
  label: 'rgba(150,163,177,0.80)',
};

function roundRect(ctx, x, y, w, h, r) {
  const rr = Math.min(r, w / 2, h / 2);
  ctx.beginPath();
  ctx.moveTo(x + rr, y);
  ctx.arcTo(x + w, y, x + w, y + h, rr);
  ctx.arcTo(x + w, y + h, x, y + h, rr);
  ctx.arcTo(x, y + h, x, y, rr);
  ctx.arcTo(x, y, x + w, y, rr);
  ctx.closePath();
}

export function drawBoard(ctx, w, h, p, st, opts = {}) {
  const n = p.size;
  ctx.clearRect(0, 0, w, h);
  const pad = Math.min(w, h) * 0.062;
  const side = Math.min(w, h) - pad * 2;
  const cell = side / n;
  const x0 = (w - side) / 2;
  const y0 = (h - side) / 2;

  // Plate.
  ctx.save();
  ctx.shadowColor = 'rgba(0,0,0,0.45)';
  ctx.shadowBlur = 24;
  ctx.shadowOffsetY = 10;
  roundRect(ctx, x0 - 9, y0 - 9, side + 18, side + 18, 16);
  ctx.fillStyle = C.plate;
  ctx.fill();
  ctx.restore();
  roundRect(ctx, x0 - 9, y0 - 9, side + 18, side + 18, 16);
  ctx.strokeStyle = C.plateEdge;
  ctx.lineWidth = 1;
  ctx.stroke();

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
    ctx.strokeStyle = 'rgba(240,180,90,0.55)';
    ctx.beginPath();
    ctx.moveTo(x0 + 2, y0 + side - 1);
    ctx.lineTo(x0 + side - 2, y0 + side - 1);
    ctx.stroke();
    ctx.strokeStyle = 'rgba(95,208,223,0.55)';
    ctx.beginPath();
    ctx.moveTo(x0 + 2, y0 + 1);
    ctx.lineTo(x0 + side - 2, y0 + 1);
    ctx.stroke();
    ctx.restore();
  }

  // Cells and grid.
  for (let r = 0; r < n; r++) {
    for (let c = 0; c < n; c++) {
      if ((r + c) % 2 === 0) {
        ctx.fillStyle = 'rgba(255,255,255,0.012)';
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
  ctx.font = `600 ${fs}px ui-monospace, SFMono-Regular, Menlo, monospace`;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  for (let c = 0; c < n; c++) {
    ctx.fillText(String.fromCharCode(97 + c), x0 + c * cell + cell / 2, y0 + side + pad * 0.55);
  }
  ctx.textAlign = 'right';
  for (let r = 0; r < n; r++) {
    ctx.fillText(String(r + 1), x0 - pad * 0.35, y0 + r * cell + cell / 2);
  }

  // Last move: path under pieces.
  const last = opts.lastAction;
  if (last) {
    const a = decodeAction(last);
    const mover = opts.lastMover ?? 0;
    const color = mover === 0 ? C.p1 : C.p2;
    ctx.save();
    ctx.strokeStyle = color;
    ctx.globalAlpha = 0.55;
    ctx.lineWidth = Math.max(1.5, cell * 0.045);
    ctx.setLineDash([Math.max(3, cell * 0.12), Math.max(3, cell * 0.1)]);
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

  // Pieces.
  const rad = cell * 0.31;
  for (let i = 0; i < st.cells.length; i++) {
    const v = st.cells[i];
    if (!v) continue;
    const cx = x0 + (i % n) * cell + cell / 2;
    const cy = y0 + Math.floor(i / n) * cell + cell / 2;
    ctx.save();
    if (v === 1) {
      ctx.shadowColor = 'rgba(240,180,90,0.55)';
      ctx.shadowBlur = cell * 0.28;
      ctx.fillStyle = C.p1;
      ctx.beginPath();
      ctx.arc(cx, cy, rad, 0, Math.PI * 2);
      ctx.fill();
      ctx.shadowBlur = 0;
      ctx.fillStyle = 'rgba(20,14,4,0.55)';
      ctx.beginPath();
      ctx.arc(cx, cy, rad * 0.28, 0, Math.PI * 2);
      ctx.fill();
    } else {
      ctx.shadowColor = 'rgba(95,208,223,0.5)';
      ctx.shadowBlur = cell * 0.26;
      ctx.strokeStyle = C.p2;
      ctx.lineWidth = Math.max(2, cell * 0.09);
      ctx.beginPath();
      ctx.arc(cx, cy, rad, 0, Math.PI * 2);
      ctx.stroke();
      ctx.shadowBlur = 0;
      ctx.fillStyle = C.p2;
      ctx.save();
      ctx.translate(cx, cy);
      ctx.rotate(Math.PI / 4);
      const s = rad * 0.42;
      ctx.fillRect(-s / 2, -s / 2, s, s);
      ctx.restore();
    }
    ctx.restore();
  }

  // Last-move destination ring on top.
  if (last) {
    const a = decodeAction(last);
    const mover = opts.lastMover ?? 0;
    const color = mover === 0 ? C.p1 : C.p2;
    const tx = x0 + (a.to % n) * cell + cell / 2;
    const ty = y0 + Math.floor(a.to / n) * cell + cell / 2;
    ctx.save();
    ctx.strokeStyle = color;
    ctx.globalAlpha = 0.95;
    ctx.lineWidth = Math.max(1.5, cell * 0.04);
    ctx.beginPath();
    ctx.arc(tx, ty, cell * 0.43, 0, Math.PI * 2);
    ctx.stroke();
    ctx.restore();
  }
}
