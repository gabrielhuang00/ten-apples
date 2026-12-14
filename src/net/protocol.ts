import type { GameConfig, Move } from "../core/types";

/**
 * Messages between the game client and the multiplayer server (1v1 rooms).
 * Shared by both sides so they can't drift apart.
 */
export interface PlayerInfo { id: string; name: string; }
export interface PublicPlayer { id: string; name: string; score: number; ready: boolean; connected: boolean; }
export type RoomPhase = "waiting" | "countdown" | "playing" | "finished";

export type ClientMsg =
  | { t: "hello"; player: PlayerInfo }          // first message after connecting
  | { t: "ready"; ready: boolean }
  | { t: "move"; move: Move }                   // an accepted clear on the client
  | { t: "ping"; at: number };

export type ServerMsg =
  | { t: "room"; code: string; phase: RoomPhase; players: PublicPlayer[]; you: string }
  | { t: "start"; config: GameConfig; startsIn: number; durationMs: number }  // startsIn: ms until the clock starts
  | { t: "score"; id: string; score: number }
  | { t: "end"; results: { id: string; name: string; score: number }[]; winner: string | null; reason: "time" | "cleared" | "forfeit" }
  | { t: "reject"; reason: string }             // a move the server didn't accept
  | { t: "error"; message: string }
  | { t: "pong"; at: number; server: number };

/** Room codes: 5 characters, no look-alikes (0/O, 1/I/L). */
export const CODE_ALPHABET = "ABCDEFGHJKMNPQRSTUVWXYZ23456789";
export function isRoomCode(s: string): boolean {
  return /^[A-Z2-9]{5}$/.test(s) && [...s].every((ch) => CODE_ALPHABET.includes(ch));
}

/** Names shown to other players: trimmed, 1–16 printable characters. */
export function cleanName(raw: string): string {
  const s = String(raw ?? "").replace(/[\u0000-\u001f\u007f<>]/g, "").replace(/\s+/g, " ").trim().slice(0, 16);
  return s || "Player";
}

// ---- Daily leaderboard REST shapes ----
export interface LeaderboardEntry { rank: number; name: string; score: number; timeMs: number; replayId: string; you?: boolean; }
export interface LeaderboardResponse { date: string; entries: LeaderboardEntry[]; you?: LeaderboardEntry; total: number; }
export interface SubmitResponse { ok: boolean; rank?: number; total?: number; error?: string; }
