// Generates computer-played replays for marketing videos. Practice boards only (seed >= PRACTICE_START),
// so nothing here ever shows a daily board.
//   npx tsx marketing/bot.mts solve <seed> [runs]      -> best run found, as a Zen replay
//   npx tsx marketing/bot.mts puzzle <seed> <apples>    -> one-move replay revealing the unique N-apple box
//   npx tsx marketing/bot.mts board <seed>              -> the board's numbers and an empty replay to photograph it
import { createGame, applyMove, replay } from "../src/core/engine";
import { BOARD_SOURCE, PRACTICE_START } from "../src/core/modes";
import { encodeReplay } from "../src/replay/format";
import type { GameConfig, Move, Rect } from "../src/core/types";
const R = 10, C = 17;
const cfg = (seed: number): GameConfig => ({ rows: R, cols: C, target: 10, timeLimitMs: null, seed, generator: BOARD_SOURCE });

function boxes(cells: number[]): { rect: Rect; n: number }[] {
  const out: { rect: Rect; n: number }[] = [];
  for (let r0 = 0; r0 < R; r0++) for (let c0 = 0; c0 < C; c0++) for (let r1 = r0; r1 < R; r1++) {
    let sum = 0, n = 0;
    for (let c1 = c0; c1 < C; c1++) {
      for (let r = r0; r <= r1; r++) { const v = cells[r * C + c1]; sum += v; if (v) n++; }
      if (sum > 10) break;
      if (sum === 10) {
        // tight: every edge row/col of the rect holds an apple (avoids duplicate empty-margin boxes)
        const has = (rr0: number, cc0: number, rr1: number, cc1: number) => { for (let r = rr0; r <= rr1; r++) for (let c = cc0; c <= cc1; c++) if (cells[r * C + c]) return true; return false; };
        if (has(r0, c0, r0, c1) && has(r1, c0, r1, c1) && has(r0, c0, r1, c0) && has(r0, c1, r1, c1)) out.push({ rect: { r0, c0, r1, c1 }, n });
      }
    }
  }
  return out;
}

function rng(seed: number) { let a = seed >>> 0; return () => ((a = (a * 1664525 + 1013904223) >>> 0) / 2 ** 32); }

const [cmd, seedArg, extra] = process.argv.slice(2);
const seed = Number(seedArg);
if (!(seed >= PRACTICE_START)) throw new Error(`use a practice board: seed ${PRACTICE_START} or higher`);

if (cmd === "solve") {
  const runs = Number(extra ?? 200);
  let best: Rect[] = [], bestScore = -1;
  for (let i = 0; i < runs && bestScore < 170; i++) {
    const rnd = rng(seed * 7919 + i);
    const s = createGame(cfg(seed)); const seq: Rect[] = [];
    for (;;) {
      const bs = boxes(s.cells); if (!bs.length) break;
      bs.sort((x, y) => x.n - y.n || (x.rect.r1 - x.rect.r0 + x.rect.c1 - x.rect.c0) - (y.rect.r1 - y.rect.r0 + y.rect.c1 - y.rect.c0));
      const pick = bs[Math.floor(rnd() ** 2 * bs.length)];
      applyMove(s, { rect: pick.rect, t: 0 }); seq.push(pick.rect);
    }
    if (s.score > bestScore) { bestScore = s.score; best = seq; }
  }
  // Satisfying pace: ~420ms per clear with a little variation; the box is drawn over 260ms.
  const r = rng(seed); let t = 900; const moves: Move[] = [];
  for (const rect of best) { t += 360 + Math.floor(r() * 120); moves.push({ rect, t, s: t - 260 }); }
  const st = replay(cfg(seed), moves);
  if (st.score !== bestScore) throw new Error("replay mismatch");
  const end = t + 1500;
  console.log(JSON.stringify({ seed, score: st.score, clears: moves.length, durationMs: end,
    code: encodeReplay({ v: 1, mode: "zen", config: cfg(seed), moves, score: st.score, durationMs: end }) }));
} else if (cmd === "puzzle") {
  const want = Number(extra ?? 5);
  const s = createGame(cfg(seed));
  const hits = boxes(s.cells).filter((b) => b.n === want);
  if (hits.length !== 1) { console.log(JSON.stringify({ seed, ok: false, count: hits.length })); process.exit(0); }
  const reveal = 9000, moves: Move[] = [{ rect: hits[0].rect, t: reveal, s: reveal - 1800 }];
  const st = replay(cfg(seed), moves);
  console.log(JSON.stringify({ seed, ok: true, apples: want, rect: hits[0].rect, score: st.score,
    code: encodeReplay({ v: 1, mode: "zen", config: cfg(seed), moves, score: st.score, durationMs: reveal + 3000 }) }));
} else if (cmd === "board") {
  console.log(JSON.stringify({ seed, cells: createGame(cfg(seed)).cells,
    code: encodeReplay({ v: 1, mode: "zen", config: cfg(seed), moves: [], score: 0, durationMs: 1000 }) }));
} else throw new Error("usage: solve|puzzle|board");
