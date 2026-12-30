// The statistics quoted on /numbers, /strategy and /faq. Run: npx tsx bench/stats.ts
import { MODES, PRACTICE_START } from "../src/core/modes";
import { createGame } from "../src/core/engine";
import { bestRandom, greedy, moves } from "./solver";

const N = 3000, SOLVED = 600;
const t0 = performance.now();
const boards = Array.from({ length: N }, (_, i) => createGame(MODES.zen.build({ seed: PRACTICE_START + i })).cells.join(""));
console.log(`${((performance.now() - t0) / N).toFixed(2)} ms per board; distinct ${new Set(boards).size}/${N}`);

const digits = new Array(10).fill(0), sizes = new Array(11).fill(0), opening: number[] = [];
let tens = 0, across = 0;
for (const b of boards) {
  const cells = Int8Array.from(b, Number), ms = moves(cells);
  cells.forEach((d) => digits[d]++);
  if (cells.reduce((p, d) => p + d, 0) % 10 === 0) tens++;
  opening.push(ms.length);
  for (const [r0, c0, r1, c1] of ms) { const n = (r1 - r0 + 1) * (c1 - c0 + 1); sizes[n]++; if (n === 2 && r0 === r1) across++; }
}
const pct = (a: number, b: number) => (100 * a / b).toFixed(1) + "%";
const total = sizes.reduce((p, q) => p + q, 0), avg = (a: number[]) => (a.reduce((p, q) => p + q, 0) / a.length).toFixed(1);
const range = (a: number[]) => `avg ${avg(a)}, min ${Math.min(...a)}, max ${Math.max(...a)}`;
console.log("digits 1-9:", digits.slice(1).map((d) => pct(d, N * 170)).join(" "));
console.log("totals that are a multiple of 10:", tens);
console.log("opening moves:", range(opening));
console.log("box sizes 2,3,4,5,6+:", [2, 3, 4, 5].map((n) => pct(sizes[n], total)).join(" "), pct(sizes.slice(6).reduce((p, q) => p + q, 0), total));
console.log("pairs side by side:", pct(across, sizes[2]));
const g = boards.slice(0, SOLVED).map(greedy), b30 = boards.slice(0, SOLVED).map((b) => bestRandom(b, 30));
console.log("first-move strategy:", range(g));
console.log("best of 30:", range(b30), "| 150+:", pct(b30.filter((x) => x >= 150).length, SOLVED), "| perfect:", b30.filter((x) => x === 170).length, `of ${SOLVED}`);
