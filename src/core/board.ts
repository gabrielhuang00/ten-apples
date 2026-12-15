import { mulberry32, randInt, type Rng } from "./rng";
import type { GameConfig } from "./types";
import { BOARD_COUNT } from "./boardMeta";

/**
 * Board generators are pluggable. Add new ones here and reference them by id
 * in GameConfig.generator — nothing else in the game needs to change.
 */
export function generateBoard(config: GameConfig): number[] {
  const rng = mulberry32(config.seed);
  switch (config.generator) {
    case "library":
      return libraryBoard(config);
    case "random":
      return randomBoard(config, rng);
    case "solvable":
    default: {
      const cells = solvableBoard(config, rng);
      return config.scramble ? scramble(cells, config, rng) : cells;
    }
  }
}

/**
 * Difficulty knob. Solvable boards are generous (every planted group stays
 * cleanly findable), so we re-roll a fraction of the cells.
 *   scramble 0    -> perfect clear guaranteed
 *   scramble ~0.1 -> noticeably harder
 *   scramble 1    -> roughly the classic random board
 * The board total is kept a multiple of the target, like the original.
 */
function scramble(cells: number[], { target, scramble: amount = 0 }: GameConfig, rng: Rng): number[] {
  const out = cells.slice();
  const n = out.length;
  const k = Math.round(n * Math.min(1, Math.max(0, amount)));
  const idx = Array.from({ length: n }, (_, i) => i);
  shuffle(idx, rng);
  for (let i = 0; i < k; i++) out[idx[i]] = randInt(rng, 1, 9);
  // Restore total % target === 0 by nudging values down.
  let rem = out.reduce((a, b) => a + b, 0) % target;
  for (let i = 0; rem > 0 && i < n * 4; i++) {
    const j = idx[i % n];
    const dec = Math.min(rem, out[j] - 1);
    out[j] -= dec;
    rem -= dec;
  }
  return out;
}

/**
 * Where library boards come from. The server and the single-file preview
 * install the whole library (fullLibrary.ts); the deployed game installs a
 * store that fetches boards in chunks on demand (boardStore.ts). Either way,
 * a board must be loaded before a game on it is created.
 */
export interface BoardSource { get(index: number): string | null; }
let source: BoardSource = { get: () => null };
export function setBoardSource(s: BoardSource) { source = s; }

/** Is this config's board available right now? */
export function boardLoaded(config: GameConfig): boolean {
  return config.generator !== "library" || source.get(boardIndex(config)) !== null;
}

/** Library index a config refers to. */
export function boardIndex(config: GameConfig): number { return (config.seed >>> 0) % BOARD_COUNT; }

/** MVP: boards come from a curated library; the seed picks the board. Always 17x10. */
export function libraryBoard(config: GameConfig): number[] {
  if (config.rows * config.cols !== 170) throw new Error("library boards are 17x10");
  const b = source.get(boardIndex(config));
  if (!b) throw new Error(`board ${boardIndex(config)} isn't loaded yet`);
  return Array.from(b, Number);
}

/** Classic: uniform 1..9, total adjusted to a multiple of the target. */
function randomBoard({ rows, cols, target }: GameConfig, rng: Rng): number[] {
  const n = rows * cols;
  const cells = Array.from({ length: n }, () => randInt(rng, 1, 9));
  let rem = cells.reduce((a, b) => a + b, 0) % target;
  for (let i = 0; rem > 0 && i < n * 4; i++) {
    const k = Math.floor(rng() * n);
    const dec = Math.min(rem, cells[k] - 1);
    cells[k] -= dec;
    rem -= dec;
  }
  return cells;
}

/**
 * Builds the board backwards from a full clear, so a perfect game exists.
 *
 * In forward play, clearing rectangle R at step t counts every apple still
 * present inside R. Working in reverse, we therefore place each new group
 * inside a rectangle that contains NO already-placed apples (those are the
 * ones cleared later, i.e. still present at step t).
 *
 * Small groups (2–3 apples) in small rectangles keep the digit mix close to
 * the classic feel. If a few cells can't be covered we retry with a new
 * sub-seed; after several tries any leftovers are filled as an "unfinishable"
 * remainder, so generation always terminates.
 */
function solvableBoard(config: GameConfig, rng: Rng): number[] {
  const best = { cells: [] as number[], leftovers: Infinity };
  for (let attempt = 0; attempt < 12; attempt++) {
    const res = tryBuild(config, rng);
    if (res.leftovers < best.leftovers) {
      best.cells = res.cells;
      best.leftovers = res.leftovers;
    }
    if (res.leftovers === 0) break;
  }
  // Fill any remaining gaps so the board is complete.
  return best.cells.map((v) => (v === 0 ? randInt(rng, 1, 9) : v));
}

function tryBuild({ rows, cols, target }: GameConfig, rng: Rng) {
  const n = rows * cols;
  const cells = new Array<number>(n).fill(0);
  const idx = (r: number, c: number) => r * cols + c;

  let empties = n;
  let stuck = 0;
  while (empties > 0 && stuck < 4000) {
    // Pick a random empty anchor cell and grow a small rectangle of empties.
    const anchor = pickEmpty(cells, rng);
    const ar = Math.floor(anchor / cols), ac = anchor % cols;
    // Larger spans spread groups apart, making the board harder to read.
    const h = randInt(rng, 1, 4), w = randInt(rng, 1, 5);
    const r0 = Math.max(0, ar - randInt(rng, 0, h - 1));
    const c0 = Math.max(0, ac - randInt(rng, 0, w - 1));
    const r1 = Math.min(rows - 1, r0 + h - 1);
    const c1 = Math.min(cols - 1, c0 + w - 1);

    const free: number[] = [];
    let blocked = false;
    for (let r = r0; r <= r1 && !blocked; r++)
      for (let c = c0; c <= c1; c++) {
        const k = idx(r, c);
        if (cells[k] !== 0) { blocked = true; break; }
        free.push(k);
      }
    if (blocked || free.length < 2) { stuck++; continue; }

    // Choose 2–4 of the free cells for this group (rest stay empty and will
    // be filled by groups cleared *earlier* in forward play).
    shuffle(free, rng);
    const size = Math.min(free.length, weightedSize(rng));
    const group = free.slice(0, size);
    const values = splitSum(target, size, rng);
    if (!values) { stuck++; continue; }
    group.forEach((k, i) => (cells[k] = values[i]));
    empties -= size;
    stuck = 0;
  }
  return { cells, leftovers: empties };
}

function weightedSize(rng: Rng): number {
  const x = rng();
  return x < 0.62 ? 2 : x < 0.92 ? 3 : 4; // pairs dominate, like real play
}

/** Split `total` into `parts` integers each in 1..9, or null if impossible. */
function splitSum(total: number, parts: number, rng: Rng): number[] | null {
  if (parts < 1 || total < parts || total > parts * 9) return null;
  // Pick each value uniformly from the range that still leaves a valid
  // remainder, then shuffle — keeps digits spread across 1..9 like classic.
  const out: number[] = [];
  let rem = total;
  for (let left = parts; left > 1; left--) {
    const lo = Math.max(1, rem - 9 * (left - 1));
    const hi = Math.min(9, rem - (left - 1));
    const v = randInt(rng, lo, hi);
    out.push(v);
    rem -= v;
  }
  out.push(rem);
  shuffle(out, rng);
  return out;
}

function pickEmpty(cells: number[], rng: Rng): number {
  const start = Math.floor(rng() * cells.length);
  for (let i = 0; i < cells.length; i++) {
    const k = (start + i) % cells.length;
    if (cells[k] === 0) return k;
  }
  return 0;
}

function shuffle<T>(a: T[], rng: Rng) {
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
}
