import { MODES } from "../src/core/modes";
import { decodeReplay, type Replay } from "../src/replay/format";

/**
 * Validates a daily-board submission. The client sends its replay code; the
 * server re-runs it with the shared engine (decodeReplay verifies the score)
 * and checks it was played on the real board for that date with the real
 * time limit. A forged score or a different board is rejected.
 */
export function validateDaily(date: string, code: string, nowMs: number): { ok: true; replay: Replay } | { ok: false; error: string } {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) return { ok: false, error: "bad date" };
  // Players are in every timezone, so accept dates within a day of UTC today.
  const day = Date.parse(date + "T00:00:00Z");
  if (!Number.isFinite(day) || Math.abs(day - Date.UTC(new Date(nowMs).getUTCFullYear(), new Date(nowMs).getUTCMonth(), new Date(nowMs).getUTCDate())) > 1.5 * 86_400_000)
    return { ok: false, error: "that daily board isn't open" };
  if (typeof code !== "string" || code.length > 20_000) return { ok: false, error: "bad replay" };
  const r = decodeReplay(code);
  if (!r) return { ok: false, error: "replay failed verification" };
  const expected = MODES.daily.build({ date });
  const c = r.config;
  if (r.mode !== "daily" || r.date !== date) return { ok: false, error: "not a daily replay for this date" };
  if (c.seed !== expected.seed || c.generator !== expected.generator || c.rows !== expected.rows || c.cols !== expected.cols ||
      c.target !== expected.target || c.timeLimitMs !== expected.timeLimitMs) return { ok: false, error: "wrong board" };
  if (r.moves.some((m) => m.t > (expected.timeLimitMs ?? Infinity))) return { ok: false, error: "moves after time ran out" };
  return { ok: true, replay: r };
}
