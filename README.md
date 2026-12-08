# The Game Nobody Invented

**A rule foundry: 2,600 generated rule sets → self-play bots → a filter for boring games → one playable winner.**

[![License: MIT](https://img.shields.io/badge/license-MIT-2ea44f.svg)](LICENSE)
![tests](https://img.shields.io/badge/tests-12%20passing-2ea44f.svg)
![build](https://img.shields.io/badge/build-none-2ea44f.svg)
![JS](https://img.shields.io/badge/JS-vanilla-f7df1e.svg)

<img src="docs/screenshots/overview.png" alt="Game foundry interface: board, rules and winner metrics" width="920">

<sub>Seed 1 · Torn Siege · 6×6 · step · replace · elimination · 6 of 2,600 rule sets passed.</sub>

This is not a library of hand-made games. It is a foundry that invents games and tests them with bots: it generates thousands of abstract rule sets on a grid, makes bots play them against each other, and keeps only the games where decisions change the outcome.

One run: **2,600 rule sets → 17,560 games → 6 pass the filters → 1 winner**. The winner gets a name, human-readable rules, a board, a replay, and a statistical fingerprint of its strategies.

## Quick start

```bash
python3 -m http.server 8080
# open http://localhost:8080
```

ES modules and module workers do not work from `file://`, so a local HTTP server is required.

```bash
node scripts/run.mjs 1   # regenerate data/result.json for seed 1
node --test              # 12 engine, scoring and pipeline tests
```

The page reads `data/result.json`. The **Run** button replays the whole pipeline in a Web Worker in the browser; a full cycle takes about 10–15 seconds.

## The winner (seed 1)

**Torn Siege** — 6×6, step, replace, elimination; 5 stones each, two placements on any empty cell.

| Mean length | Branching | First seat | Greedy × random | Negamax-2 × greedy | Evolved × greedy |
|---:|---:|---:|---:|---:|---:|
| 26.4 plies | 23 | 50% | 100% | 100% | 90% |

- The opening placement **e5** wins **92%** of games (n=25). This is a correlation, not proof.
- The discovered style is material exchange; evolution raised the material weight from 0.24 to 0.60.
- All 8 finalists are elimination or race games; 7 of 8 use placement. The filter is genuinely biased toward decisive capture games.

<img src="docs/screenshots/replay.gif" alt="Replay: evolved policy against a random bot" width="520">

<sub>Replay: evolved policy (01) vs random bot (02), 21 plies.</sub>

## How it works

```mermaid
flowchart LR
  A["2,600 rule sets<br/>sampling + dedupe"] --> B["smoke<br/>2 games"]
  B --> C["screen<br/>16 games"]
  C --> D{"hard filters<br/>termination · balance<br/>skill · branching"}
  D -->|"48"| E["co-evolution-lite<br/>4 policies × 2 generations"]
  E --> F["rule mutations<br/>top 6 → 12 children"]
  F --> G["final<br/>~100 games per candidate"]
  G --> H["winner + top 5<br/>replays and strategies"]

  style A fill:#faf7ef,stroke:#171612,color:#171612
  style D fill:#faf7ef,stroke:#b83528,color:#171612
  style H fill:#faf7ef,stroke:#171612,color:#171612
```

1. **Sampling.** 2,600 valid parameter sets; dedupe, reject instant wins and blocked starts.
2. **Smoke.** 2 games per rule set, cheap ranking, 360 advance to the screen.
3. **Screen.** 16 games: greedy vs random and greedy vs greedy, mirrored seats.
4. **Filters + score.** Endless, drawish, lopsided and skill-free games are removed; the top 48 go deeper.
5. **Co-evolution-lite.** Inside each rule set, 4 policies compete for 2 generations (self-play + baselines), then validate on held-out seeds. The top 6 rule sets mutate; children inherit policy weights.
6. **Final.** 8 candidates, ~100 games each, negamax-2 vs greedy, thresholds, winner, top 5, replays and strategy stats.

## Rule universe

Two players, perfect information, deterministic rules, a 5×5…7×7 grid.

| Axis | Values |
|---|---|
| Board | 5×5, 6×6, 7×7; 4 or 8 directions |
| Start | two back rows, corner, diagonal |
| Movement | step to an adjacent cell, slide along a line |
| Capture | none, replacement, custodian, jump |
| Goal | race to the far row, line 3–4, zone 2–3, elimination |
| Placement | 0–2 stones per player per game: own half or any empty cell |

Rules are human-readable: the text is generated from the parameters, with no LLM. If the opponent has no stones left, you win early; if you have no legal moves, you lose; 200 plies without a winner is a draw.

## Bots and filters

| Bot | What it does | Why it exists |
|---|---|---|
| `random` | uniform legal move | lower bound: a game should not be decided by chance |
| `greedy-1ply` | goal-aware evaluation of material, mobility, center and safety | the main skill signal; weights evolve inside each rule set |
| `negamax-2` | alpha-beta to 2 plies, same evaluation | checks that depth changes the outcome |

Hard thresholds for passing:

| Metric | Threshold |
|---|---:|
| Termination | ≥ 95% |
| Draws | ≤ 15% |
| First-seat win rate | 40–60% |
| Any-seat advantage | ≤ 65% |
| Greedy vs random | ≥ 65% |
| Negamax-2 vs greedy | ≥ 60% |
| Median branching | 3–30 |

The composite score adds length in a sweet spot, tension (lead changes, comebacks, close finish), absence of draws, and opening diversity. If no finalist passes the original thresholds, one calibration pass lowers the skill bar by 5 pp and marks the result with `calibrated: true`.

## What the search found

<img src="docs/screenshots/strategy.png" alt="Strategy tab: policy weights, matchups and opening heatmap" width="920">

- **Material exchange.** Evolution raised the material weight to 0.60 against 0.24 in the baseline policy; the game rewards trades and pressure more than a straight race.
- **Early placement.** The first move e5 is a placement in the opponent's half and wins 92% of games (n=25). A potentially dominant opening, not a proven strategy.
- **Depth matters.** Negamax-2 beats greedy in 100% of games (n=12): the outcome depends on decisions, not noise.
- **Seat balance.** 15/15 at n=30: no first-seat advantage is visible in the sample.

“Strategies” are a statistical fingerprint: a matchup matrix, an opening heatmap, action frequencies in wins and losses, and automatic notes with `n`. Not a narrative and not proof.

## Honest limitations

- **Co-evolution is deliberately small:** 4 policies × 2 generations plus rule mutations. This is not reinforcement learning and not many generations.
- **The filter is biased toward elimination:** 7 of 8 finalists in seed 1 are `eliminate`, and 7 of 8 use placement. The universal evaluation and capture mechanics produce a stronger skill signal than races and lines.
- **Dominant opening:** the top three have `openingDiversity = 0`; the policy always picks the same first move. This may indicate a narrow or solved opening, not just a strong strategy.
- **Small samples:** final metrics use 20–100 games, without confidence intervals or multiple-comparison correction.
- **Not “fun”:** the score measures decision sensitivity, not human enjoyment.
- No human play against a bot, cards, dice, 3+ players, or LLM explanations.
- Rules are deterministic; repetition is not detected, and a draw only happens at the 200-ply cap.

## Stack

- Static HTML, CSS and ES modules, no build step, no framework.
- Canvas 2D for the board; CSS for the rest of the UI.
- Web Worker for search, so the interface stays responsive.
- Node.js only for the headless run and `node:test`.

The interface is currently in Russian; this README and the code comments are in English.

<details>
<summary>Mobile view</summary>
<br>
<img src="docs/screenshots/mobile.png" alt="Mobile interface" width="300">
</details>

## Project structure

```text
index.html, styles.css        UI and replay
js/app.js                     DOM, tabs, Worker, replay
js/render.js                  canvas board
js/game.js                    engine, goals, evaluation
js/schema.js                  rule space, sampling, mutations, text
js/bots.js                    random / greedy / negamax, matches, weight evolution
js/scoring.js                 metrics, thresholds, score, auto-notes
js/search.js                  search funnel and result assembly
js/names.js                   names
worker.js                     browser Worker
scripts/run.mjs               headless run
test/                         node:test: engine, scoring, pipeline
data/result.json              seed 1 result
docs/                         screenshots and social preview
```

## Tests

```bash
node --test
```

12 tests cover start symmetry, the `apply/undo` invariant, all goals, captures (replacement, jump, custodian), placement, legality and termination, metrics, pipeline determinism, and the result shape.

## License

MIT © 2026 [dimassaa](https://github.com/dimassaa). See [LICENSE](LICENSE).
