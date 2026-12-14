import type { Replay } from "./format";

/**
 * Where replays come from. Today: this device. Later: the leaderboard server
 * (e.g. GET /replays/:id) implements the same interface, so the replay
 * screen doesn't care where a run came from.
 */
export interface ReplaySource {
  get(id: string): Promise<Replay | null>;
}

const KEY = "ag.replays.v1";
interface Data { last: Record<string, Replay>; best: Record<string, Replay>; }

function load(): Data {
  try { const raw = localStorage.getItem(KEY); if (raw) return JSON.parse(raw); } catch { /* ignore */ }
  return { last: {}, best: {} };
}
function save(d: Data) {
  try { localStorage.setItem(KEY, JSON.stringify(d)); } catch { /* storage full or unavailable */ }
}

/** Keeps the latest and best run per mode (and per daily date) on this device. */
export const LocalReplays: ReplaySource & {
  record(r: Replay): void;
  key(r: Pick<Replay, "mode" | "date">): string;
} = {
  key: (r) => (r.mode === "daily" && r.date ? `daily:${r.date}` : r.mode),
  record(r) {
    const d = load();
    const k = this.key(r);
    d.last[k] = r;
    if (!d.best[k] || r.score > d.best[k].score) d.best[k] = r;
    // Keep only the most recent 14 daily replays.
    const dailies = Object.keys(d.best).filter((x) => x.startsWith("daily:")).sort();
    for (const old of dailies.slice(0, Math.max(0, dailies.length - 14))) { delete d.best[old]; delete d.last[old]; }
    save(d);
  },
  async get(id) {
    const [kind, k] = id.split("/"); // "last/classic", "best/daily:2026-12-14"
    const d = load();
    return (kind === "best" ? d.best[k] : d.last[k]) ?? null;
  },
};
