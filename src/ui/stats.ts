import type { Move } from "../core/types";

/**
 * Local progress (personal bests, daily results). Later: mirror to the
 * backend when signed in; keep this as the offline cache.
 */
export interface DailyResult { date: string; score: number; total: number; timeMs: number; moves: Move[]; }

const KEY = "ag.stats.v1";
interface Data { best: Record<string, number>; daily: Record<string, DailyResult>; played: number; }

function load(): Data {
  try {
    const raw = localStorage.getItem(KEY);
    if (raw) return JSON.parse(raw);
  } catch { /* ignore */ }
  return { best: {}, daily: {}, played: 0 };
}
function save(d: Data) {
  try { localStorage.setItem(KEY, JSON.stringify(d)); } catch { /* ignore */ }
}

export const Stats = {
  best(mode: string): number { return load().best[mode] ?? 0; },
  /** Returns true if this is a new personal best. */
  record(mode: string, score: number): boolean {
    const d = load();
    d.played++;
    const isBest = score > (d.best[mode] ?? 0);
    if (isBest) d.best[mode] = score;
    save(d);
    return isBest;
  },
  daily(date: string): DailyResult | null { return load().daily[date] ?? null; },
  played(): number { return load().played; },
  bestDaily(): number | null {
    const v = Object.values(load().daily).map((r) => r.score);
    return v.length ? Math.max(...v) : null;
  },
  /** Consecutive days with a daily played, ending today (or yesterday if today isn't played yet). */
  streak(today: string): number {
    const d = load().daily;
    const day = new Date(today + "T12:00:00");
    const key = (x: Date) => `${x.getFullYear()}-${String(x.getMonth() + 1).padStart(2, "0")}-${String(x.getDate()).padStart(2, "0")}`;
    if (!d[key(day)]) day.setDate(day.getDate() - 1);
    let n = 0;
    while (d[key(day)]) { n++; day.setDate(day.getDate() - 1); }
    return n;
  },
  saveDaily(r: DailyResult) { const d = load(); d.daily[r.date] = r; save(d); },
};
