import { randomSeed } from "./rng";
import type { GameConfig } from "./types";

/**
 * Game modes are just config presets. New variants (bigger boards, target 15,
 * 60-second blitz, etc.) are a new entry here — no engine changes.
 */
export interface ModeDef {
  id: string;
  name: string;
  blurb: string;
  ranked: boolean; // eligible for leaderboards
  build: (opts?: { seed?: number; date?: string }) => GameConfig;
}

const CLASSIC = { rows: 10, cols: 17, target: 10 } as const;

/** Where boards come from, for every mode (see board.ts). */
export const BOARD_SOURCE: GameConfig["generator"] = "orchard";

export const MODES: Record<string, ModeDef> = {
  classic: {
    id: "classic",
    name: "Classic",
    blurb: "2 minutes. Clear as many as you can.",
    ranked: true,
    build: (o) => ({ ...CLASSIC, timeLimitMs: 120_000, seed: o?.seed ?? practiceSeed(), generator: BOARD_SOURCE }),
  },
  daily: {
    id: "daily",
    name: "Daily Board",
    blurb: "Same board for everyone today. One shot.",
    ranked: true,
    build: (o) => {
      const date = o?.date ?? todayKey();
      return { ...CLASSIC, timeLimitMs: 120_000, seed: dailyNumber(date) - 1, generator: BOARD_SOURCE };
    },
  },
  zen: {
    id: "zen",
    name: "Zen",
    blurb: "No clock. Take your time.",
    ranked: false, // untimed scores aren't comparable
    build: (o) => ({ ...CLASSIC, timeLimitMs: null, seed: o?.seed ?? practiceSeed(), generator: BOARD_SOURCE }),
  },
};

/**
 * Seeds are split in two so practice can never spoil a daily board:
 *   [0, PRACTICE_START)                            daily boards, one per day in order
 *   [PRACTICE_START, PRACTICE_START + PRACTICE_COUNT)  practice (Classic, Zen, 1v1)
 */
export const PRACTICE_START = 100_000;
export const PRACTICE_COUNT = 10_000;

/**
 * How practice boards are chosen. Default: random. The browser swaps in a
 * per-device shuffled deck (ui/deck.ts) so a player doesn't see a repeat
 * until they've played every practice board.
 */
let pickPractice: () => number = () => PRACTICE_START + (randomSeed() % PRACTICE_COUNT);
export function setPracticePicker(fn: () => number) { pickPractice = fn; }
function practiceSeed(): number { return pickPractice(); }

/** Local-date key, e.g. "2026-12-14". */
export function todayKey(d = new Date()): string {
  const p = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`;
}

/** Days since launch — used for "#42" in the share card. */
export function dailyNumber(date = todayKey(), launch = "2026-12-14"): number {
  const ms = Date.parse(date) - Date.parse(launch);
  return Math.max(1, Math.floor(ms / 86_400_000) + 1);
}
