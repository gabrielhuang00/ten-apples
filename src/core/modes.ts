import { randomSeed } from "./rng";
import { BOARD_COUNT } from "./boardLibrary";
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

/**
 * Where boards come from, for every mode. "library" = curated MVP boards.
 * Switch to "solvable" (or a future generator) here; nothing else changes.
 */
export const BOARD_SOURCE: GameConfig["generator"] = "library";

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
      return { ...CLASSIC, timeLimitMs: 120_000, seed: (dailyNumber(date) - 1) % DAILY_POOL, generator: BOARD_SOURCE };
    },
  },
  blitz: {
    id: "blitz",
    name: "Blitz",
    blurb: "60 seconds. Pure speed.",
    ranked: true,
    build: (o) => ({ ...CLASSIC, timeLimitMs: 60_000, seed: o?.seed ?? practiceSeed(), generator: BOARD_SOURCE }),
  },
  zen: {
    id: "zen",
    name: "Zen",
    blurb: "No clock. Take your time.",
    ranked: false, // untimed scores aren't comparable
    build: (o) => ({ ...CLASSIC, timeLimitMs: null, seed: o?.seed ?? practiceSeed(), generator: BOARD_SOURCE }),
  },
};

/** Local-date key, e.g. "2026-12-14". Swap for a server-provided date later. */
/**
 * The library is split in two so practice can never spoil a daily board:
 *   [0, DAILY_POOL)            daily boards, one per day in order
 *   [DAILY_POOL, BOARD_COUNT)  practice boards (Classic, Blitz, Zen, 1v1)
 * After DAILY_POOL days the daily sequence wraps (or moves to a generator).
 */
export const DAILY_POOL = 365;
export const PRACTICE_COUNT = Math.max(1, BOARD_COUNT - DAILY_POOL);

/**
 * How practice boards are chosen. Default: random. The browser swaps in a
 * per-device shuffled deck (ui/deck.ts) so a player doesn't see a repeat
 * until they've played every practice board.
 */
let pickPractice: () => number = () => DAILY_POOL + (randomSeed() % PRACTICE_COUNT);
export function setPracticePicker(fn: () => number) { pickPractice = fn; }
function practiceSeed(): number { return pickPractice(); }

export function todayKey(d = new Date()): string {
  const p = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`;
}

/** Days since launch — used for "#42" in the share card. */
export function dailyNumber(date = todayKey(), launch = "2026-12-14"): number {
  const ms = Date.parse(date) - Date.parse(launch);
  return Math.max(1, Math.floor(ms / 86_400_000) + 1);
}
