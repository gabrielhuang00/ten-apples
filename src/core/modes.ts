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
      return { ...CLASSIC, timeLimitMs: 120_000, seed: dailyNumber(date) - 1, generator: BOARD_SOURCE };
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
/** Random seed for practice modes that never lands on today's daily board. */
function practiceSeed(): number {
  const s = randomSeed();
  return s % BOARD_COUNT === (dailyNumber() - 1) % BOARD_COUNT ? s + 1 : s;
}

export function todayKey(d = new Date()): string {
  const p = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`;
}

/** Days since launch — used for "#42" in the share card. */
export function dailyNumber(date = todayKey(), launch = "2026-12-21"): number {
  const ms = Date.parse(date) - Date.parse(launch);
  return Math.max(1, Math.floor(ms / 86_400_000) + 1);
}
