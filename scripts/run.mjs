import { mkdir, writeFile } from 'node:fs/promises';
import { runPipeline } from '../js/search.js';

const seed = Number(process.argv[2] || 1) >>> 0;
let last = 0;
const t0 = Date.now();
const result = await runPipeline({
  seed,
  onProgress: (p) => {
    const now = Date.now();
    if (now - last < 400 && p.phase !== 'done') return;
    last = now;
    const total = p.total ? ` ${p.done}/${p.total}` : '';
    process.stderr.write(`[${((now - t0) / 1000).toFixed(1)}s] ${p.phase}${total}${p.note ? ` — ${p.note}` : ''}\n`);
  },
});
await mkdir(new URL('../data/', import.meta.url), { recursive: true });
await writeFile(new URL('../data/result.json', import.meta.url), JSON.stringify(result));
console.log(JSON.stringify({
  seed,
  winner: result.winner?.name,
  formula: result.winner?.rules.formula,
  score: result.winner?.score,
  passed: result.winner?.filters.ok,
  calibrated: result.meta.calibrated,
  elapsedMs: result.meta.elapsedMs,
  population: result.population,
  finalists: result.finalists.map((f) => `${f.rank}. ${f.name} (${f.score.toFixed(3)})`),
}, null, 2));
