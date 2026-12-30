import { mulberry32, randomSeed } from "../core/rng";
import { PRACTICE_START, PRACTICE_COUNT, setPracticePicker } from "../core/modes";

/**
 * Practice boards without repeats: each device gets its own shuffled order
 * of every practice board and works through it. Only a seed and a position
 * are stored; the order is recomputed from the seed. When the deck runs out
 * (or the number of boards changes), it reshuffles.
 */
const KEY = "ag.deck.v1";
interface Deck { seed: number; pos: number; size: number; }

function order(seed: number, size: number): Uint16Array {
  const a = new Uint16Array(size);
  for (let i = 0; i < size; i++) a[i] = i;
  const rng = mulberry32(seed);
  for (let i = size - 1; i > 0; i--) { const j = Math.floor(rng() * (i + 1)); const t = a[i]; a[i] = a[j]; a[j] = t; }
  return a;
}

export function installDeck() {
  let cached: { seed: number; size: number; perm: Uint16Array } | null = null;
  setPracticePicker(() => {
    let d: Deck | null = null;
    try { d = JSON.parse(localStorage.getItem(KEY) ?? "null"); } catch { /* ignore */ }
    if (!d || d.size !== PRACTICE_COUNT || d.pos >= d.size) d = { seed: randomSeed(), pos: 0, size: PRACTICE_COUNT };
    if (!cached || cached.seed !== d.seed || cached.size !== d.size) cached = { seed: d.seed, size: d.size, perm: order(d.seed, d.size) };
    const idx = PRACTICE_START + cached.perm[d.pos];
    d.pos++;
    try { localStorage.setItem(KEY, JSON.stringify(d)); } catch { /* storage unavailable: still works, just random-ish */ }
    return idx;
  });
}
