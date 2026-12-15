import { replay as replayEngine } from "../core/engine";
import type { GameConfig, GeneratorId, Move } from "../core/types";

/**
 * A replay is just the game's config + its accepted moves. Because the engine
 * is deterministic, that is enough to rebuild every frame of a run. The same
 * object is what a leaderboard server will store and verify (via replay()).
 */
export interface Replay {
  v: 1;
  mode: string;          // mode id, e.g. "daily"
  config: GameConfig;
  moves: Move[];
  score: number;
  durationMs: number;    // when the run ended
  date?: string;         // daily date key, if a daily
  player?: string;       // display name (leaderboards, later)
}

/** Rebuild the run through the engine and check the claimed score matches. */
export function verifyReplay(r: Replay): boolean {
  return replayEngine(r.config, r.moves).score === r.score;
}

// ---- Compact encoding (for URLs and network) ----------------------------
// Moves are flattened to [dt, dragMs, r0, c0, r1, c1, ...] with times
// delta-encoded, then the whole thing is JSON + base64url.

const GENS: GeneratorId[] = ["library", "solvable", "random"];

export function encodeReplay(r: Replay): string {
  const c = r.config;
  const flat: number[] = [];
  let prev = 0;
  for (const m of r.moves) {
    flat.push(m.t - prev, m.s !== undefined ? m.t - m.s : -1, m.rect.r0, m.rect.c0, m.rect.r1, m.rect.c1);
    prev = m.t;
  }
  const packed = {
    v: 1, m: r.mode, d: r.date, p: r.player, s: r.score, e: r.durationMs,
    c: [c.rows, c.cols, c.target, c.timeLimitMs ?? -1, c.seed, GENS.indexOf(c.generator), c.scramble ?? 0],
    mv: flat,
  };
  return toBase64Url(JSON.stringify(packed));
}

/** Decode and verify (needs the board loaded: always true on the server). */
export function decodeReplay(code: string): Replay | null {
  const r = parseReplay(code);
  try { return r && verifyReplay(r) ? r : null; } catch { return null; }
}

/** Decode only. In the browser: parseReplay -> ensureBoard(r.config) -> verifyReplay(r). */
export function parseReplay(code: string): Replay | null {
  try {
    const p = JSON.parse(fromBase64Url(code));
    if (p.v !== 1 || !Array.isArray(p.c) || !Array.isArray(p.mv) || p.mv.length % 6 !== 0) return null;
    const [rows, cols, target, limit, seed, gen, scramble] = p.c;
    const config: GameConfig = {
      rows, cols, target, timeLimitMs: limit < 0 ? null : limit, seed,
      generator: GENS[gen] ?? "library", ...(scramble ? { scramble } : {}),
    };
    const moves: Move[] = [];
    let t = 0;
    for (let i = 0; i < p.mv.length; i += 6) {
      const [dt, drag, r0, c0, r1, c1] = p.mv.slice(i, i + 6);
      t += dt;
      moves.push({ t, ...(drag >= 0 ? { s: t - drag } : {}), rect: { r0, c0, r1, c1 } });
    }
    return { v: 1, mode: String(p.m), config, moves, score: p.s, durationMs: p.e, date: p.d, player: p.p };
  } catch {
    return null;
  }
}

function toBase64Url(s: string): string {
  const bytes = new TextEncoder().encode(s);
  let bin = "";
  bytes.forEach((b) => (bin += String.fromCharCode(b)));
  return btoa(bin).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}
function fromBase64Url(s: string): string {
  const bin = atob(s.replace(/-/g, "+").replace(/_/g, "/"));
  return new TextDecoder().decode(Uint8Array.from(bin, (ch) => ch.charCodeAt(0)));
}
