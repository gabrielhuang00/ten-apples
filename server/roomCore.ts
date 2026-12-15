import { applyMove, createGame } from "../src/core/engine";
import type { GameConfig, GameState, Move } from "../src/core/types";
import { cleanName, type ClientMsg, type PlayerInfo, type PublicPlayer, type RoomPhase, type ServerMsg } from "../src/net/protocol";

/**
 * Pure 1v1 room logic: no sockets, no timers, no Cloudflare APIs. The
 * Durable Object feeds it messages and the current time, and delivers what
 * it returns. That keeps all the rules unit-testable.
 *
 * The server is authoritative: it runs its own copy of each player's game
 * with the shared engine and only counts moves the engine accepts within
 * the time limit (plus a small allowance for network lag).
 */
export const COUNTDOWN_MS = 3000;
export const LAG_ALLOWANCE_MS = 1500;

interface Seat {
  info: PlayerInfo;
  connected: boolean;
  ready: boolean;
  game: GameState | null;
}

export interface Outbox { to: string | "all"; msg: ServerMsg; }

export interface RoomSnapshot {
  code: string; phase: RoomPhase; config: GameConfig | null; startAt: number; durationMs: number;
  seats: { info: PlayerInfo; connected: boolean; ready: boolean; game: GameState | null }[];
}

export class RoomCore {
  phase: RoomPhase = "waiting";
  seats = new Map<string, Seat>();
  config: GameConfig | null = null;
  startAt = 0; // server time the clock starts
  durationMs = 120_000;

  constructor(readonly code: string, private makeConfig: () => GameConfig) {}

  // ---- Persistence: rooms sleep between messages, so their state is saved after every change ----
  toJSON(): RoomSnapshot {
    return {
      code: this.code, phase: this.phase, config: this.config, startAt: this.startAt, durationMs: this.durationMs,
      seats: [...this.seats.values()].map((s) => ({ ...s, info: { ...s.info } })),
    };
  }

  static fromJSON(snap: RoomSnapshot, makeConfig: () => GameConfig): RoomCore {
    const r = new RoomCore(snap.code, makeConfig);
    r.phase = snap.phase; r.config = snap.config; r.startAt = snap.startAt; r.durationMs = snap.durationMs;
    for (const seat of snap.seats) r.seats.set(seat.info.id, seat);
    return r;
  }

  /** A socket said hello. Returns messages to send. Max two seats; a returning id reclaims its seat. */
  join(player: PlayerInfo, now: number): Outbox[] {
    const id = String(player.id).slice(0, 64);
    const existing = this.seats.get(id);
    if (!existing && this.seats.size >= 2) return [{ to: id, msg: { t: "error", message: "This room is full." } }];
    if (!existing && this.phase !== "waiting") return [{ to: id, msg: { t: "error", message: "That game has already started." } }];
    if (existing) { existing.connected = true; existing.info.name = cleanName(player.name); }
    else this.seats.set(id, { info: { id, name: cleanName(player.name) }, connected: true, ready: false, game: null });
    const out = [this.roomMsgAll()];
    // Rejoining mid-game: resend the start so the client can resync.
    if (this.config && (this.phase === "countdown" || this.phase === "playing")) {
      out.push({ to: id, msg: { t: "start", config: this.config, startsIn: this.startAt - now, durationMs: this.durationMs } });
      for (const [pid, s] of this.seats) out.push({ to: id, msg: { t: "score", id: pid, score: s.game?.score ?? 0 } });
    }
    return out;
  }

  leave(id: string, now: number): Outbox[] {
    const s = this.seats.get(id);
    if (!s) return [];
    s.connected = false;
    if (this.phase === "waiting") { this.seats.delete(id); return [this.roomMsgAll()]; }
    if (this.phase === "countdown") {
      // Abort the countdown; back to the lobby.
      this.phase = "waiting"; this.config = null;
      for (const seat of this.seats.values()) seat.ready = false;
      return [this.roomMsgAll()];
    }
    return [this.roomMsgAll()]; // playing: they can reconnect; the clock keeps running
  }

  handle(id: string, msg: ClientMsg, now: number): Outbox[] {
    const seat = this.seats.get(id);
    if (!seat) return [];
    switch (msg.t) {
      case "ready": {
        if (this.phase === "finished") { this.reset(); }
        if (this.phase !== "waiting") return [];
        seat.ready = !!msg.ready;
        const all = [...this.seats.values()];
        if (all.length === 2 && all.every((s) => s.ready && s.connected)) return this.begin(now);
        return [this.roomMsgAll()];
      }
      case "move": return this.move(seat, msg.move, now);
      case "ping": return [{ to: id, msg: { t: "pong", at: msg.at, server: now } }];
      default: return [];
    }
  }

  private begin(now: number): Outbox[] {
    this.config = this.makeConfig();
    this.durationMs = this.config.timeLimitMs ?? 120_000;
    this.startAt = now + COUNTDOWN_MS;
    this.phase = "countdown";
    for (const s of this.seats.values()) s.game = createGame(this.config);
    return [
      this.roomMsgAll(),
      { to: "all", msg: { t: "start", config: this.config, startsIn: COUNTDOWN_MS, durationMs: this.durationMs } },
    ];
  }

  private move(seat: Seat, m: Move, now: number): Outbox[] {
    if (this.phase === "countdown" && now >= this.startAt) this.phase = "playing";
    if (this.phase !== "playing" || !seat.game) return [{ to: seat.info.id, msg: { t: "reject", reason: "not playing" } }];
    const elapsed = now - this.startAt;
    if (elapsed > this.durationMs + LAG_ALLOWANCE_MS) return [{ to: seat.info.id, msg: { t: "reject", reason: "time" } }];
    // Trust the client's timestamp for the replay, but never beyond the real clock.
    const t = Math.max(0, Math.min(Number(m?.t) || 0, elapsed + 50, this.durationMs));
    const rect = m?.rect;
    if (!rect || [rect.r0, rect.c0, rect.r1, rect.c1].some((v) => !Number.isInteger(v))) return [{ to: seat.info.id, msg: { t: "reject", reason: "bad move" } }];
    const res = applyMove(seat.game, { rect, t, ...(Number.isFinite(m.s) ? { s: Math.min(Number(m.s), t) } : {}) });
    if (!res.ok) return [{ to: seat.info.id, msg: { t: "reject", reason: "invalid" } }];
    const out: Outbox[] = [{ to: "all", msg: { t: "score", id: seat.info.id, score: seat.game.score } }];
    if (seat.game.score === seat.game.cells.length) out.push(...this.finish("cleared"));
    return out;
  }

  /** Called by the DO's alarm (and on any message) to end the game on time. */
  tick(now: number): Outbox[] {
    if (this.phase === "countdown" && now >= this.startAt) this.phase = "playing";
    if (this.phase === "playing" && now >= this.startAt + this.durationMs + LAG_ALLOWANCE_MS) return this.finish("time");
    return [];
  }

  /** When the room next needs a tick (for the alarm), or null. */
  nextDeadline(): number | null {
    if (this.phase === "countdown" || this.phase === "playing") return this.startAt + this.durationMs + LAG_ALLOWANCE_MS;
    return null;
  }

  private finish(reason: "time" | "cleared" | "forfeit"): Outbox[] {
    this.phase = "finished";
    const results = [...this.seats.values()].map((s) => ({ id: s.info.id, name: s.info.name, score: s.game?.score ?? 0 }));
    results.sort((a, b) => b.score - a.score);
    const winner = results.length === 2 && results[0].score !== results[1].score ? results[0].id : null;
    for (const s of this.seats.values()) s.ready = false;
    return [{ to: "all", msg: { t: "end", results, winner, reason } }, this.roomMsgAll()];
  }

  private reset() {
    this.phase = "waiting"; this.config = null;
    for (const s of this.seats.values()) { s.ready = false; s.game = null; }
    // Drop seats of players who left.
    for (const [id, s] of this.seats) if (!s.connected) this.seats.delete(id);
  }

  publicPlayers(): PublicPlayer[] {
    return [...this.seats.values()].map((s) => ({ id: s.info.id, name: s.info.name, score: s.game?.score ?? 0, ready: s.ready, connected: s.connected }));
  }

  private roomMsgAll(): Outbox {
    // "you" is filled in per recipient by the transport.
    return { to: "all", msg: { t: "room", code: this.code, phase: this.phase, players: this.publicPlayers(), you: "" } };
  }
}
