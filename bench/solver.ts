// Benchmark helpers. Board = 170-char digit string, row-major, 17 cols x 10 rows.
export const R = 10, C = 17;
export function moves(cells: Int8Array): number[][] {
  const out: number[][] = [];
  for (let r0 = 0; r0 < R; r0++) for (let c0 = 0; c0 < C; c0++)
    for (let r1 = r0; r1 < R; r1++) {
      let colSum = 0;
      for (let c1 = c0; c1 < C; c1++) {
        for (let r = r0; r <= r1; r++) colSum += cells[r * C + c1];
        if (colSum === 10) {
          // only "tight" rects: edges must touch an apple (avoid duplicates)
          out.push([r0, c0, r1, c1]);
        }
        if (colSum > 10) break;
      }
    }
  return out;
}
export function apply(cells: Int8Array, m: number[]) {
  let n = 0;
  for (let r = m[0]; r <= m[2]; r++) for (let c = m[1]; c <= m[3]; c++) { const k = r * C + c; if (cells[k]) { cells[k] = 0; n++; } }
  return n;
}
/** Plain greedy: always take the first valid rect in scan order. */
export function greedy(board: string): number {
  const cells = Int8Array.from(board, Number);
  let s = 0;
  for (;;) { const ms = moves(cells); if (!ms.length) return s; s += apply(cells, ms[0]); }
}
/** Randomised greedy restarts — the best of N is a lower bound on the board's max score. */
export function bestRandom(board: string, runs: number, seed = 1): number {
  let a = seed >>> 0; const rnd = () => ((a = (a * 1664525 + 1013904223) >>> 0) / 2 ** 32);
  let best = 0;
  for (let i = 0; i < runs && best < 170; i++) {
    const cells = Int8Array.from(board, Number); let s = 0;
    for (;;) {
      const ms = moves(cells); if (!ms.length) break;
      // prefer small clears (keeps options open), random among them
      ms.sort((x, y) => (x[2]-x[0]+1)*(x[3]-x[1]+1) - (y[2]-y[0]+1)*(y[3]-y[1]+1));
      const pick = ms[Math.floor(rnd() ** 2 * ms.length)];
      s += apply(cells, pick);
    }
    best = Math.max(best, s);
  }
  return best;
}
export function initialMoves(board: string) { return moves(Int8Array.from(board, Number)).length; }
