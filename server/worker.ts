/// <reference types="@cloudflare/workers-types" />
import { DurableObject } from "cloudflare:workers";
import { MODES } from "../src/core/modes";
import { encodeReplay } from "../src/replay/format";
import { CODE_ALPHABET, cleanName, isRoomCode, type ClientMsg, type LeaderboardEntry, type ServerMsg } from "../src/net/protocol";
import { RoomCore, type Outbox } from "./roomCore";
import { validateDaily } from "./dailyCore";

/**
 * Ten Apples server, on Cloudflare Workers.
 *   /api/room/new            -> { code }            create a private 1v1 room
 *   /api/room/:code/ws       -> WebSocket           join a room (Room Durable Object)
 *   /api/quick/ws            -> WebSocket           quick match queue (Matchmaker Durable Object)
 *   /api/daily/:date/submit  POST {player, replay}  submit a daily run (DailyBoard Durable Object)
 *   /api/daily/:date/top     GET ?player=id         leaderboard
 *   /api/daily/:date/replay/:replayId  GET          a leaderboard run's replay code
 * Everything else is the static game (ASSETS).
 */
export interface Env {
  ASSETS: Fetcher;
  ROOM: DurableObjectNamespace<Room>;
  MATCH: DurableObjectNamespace<Matchmaker>;
  DAILY: DurableObjectNamespace<DailyBoard>;
}

const json = (data: unknown, status = 200) =>
  new Response(JSON.stringify(data), { status, headers: { "content-type": "application/json", "cache-control": "no-store" } });

function newCode(): string {
  const bytes = crypto.getRandomValues(new Uint8Array(5));
  return [...bytes].map((b) => CODE_ALPHABET[b % CODE_ALPHABET.length]).join("");
}

export default {
  async fetch(req: Request, env: Env): Promise<Response> {
    const url = new URL(req.url);
    const parts = url.pathname.split("/").filter(Boolean); // ["api", ...]
    if (parts[0] !== "api") return env.ASSETS.fetch(req);
    try {
      if (parts[1] === "health") return json({ ok: true });
      if (parts[1] === "room" && parts[2] === "new" && req.method === "POST") return json({ code: newCode() });
      if (parts[1] === "room" && parts[3] === "ws") {
        const code = (parts[2] ?? "").toUpperCase();
        if (!isRoomCode(code)) return json({ error: "bad room code" }, 400);
        return env.ROOM.get(env.ROOM.idFromName(code)).fetch(req);
      }
      if (parts[1] === "quick" && parts[2] === "ws") return env.MATCH.get(env.MATCH.idFromName("global")).fetch(req);
      if (parts[1] === "daily" && parts[2]) {
        const date = parts[2];
        if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) return json({ error: "bad date" }, 400);
        return env.DAILY.get(env.DAILY.idFromName(date)).fetch(req);
      }
      return json({ error: "not found" }, 404);
    } catch (e) {
      return json({ error: "server error" }, 500);
    }
  },
} satisfies ExportedHandler<Env>;

// ---------------------------------------------------------------- Room (1v1)
/**
 * One Durable Object per room code. Uses regular (non-hibernating)
 * WebSockets so the object, and the game state in memory, stays alive for
 * as long as anyone is connected.
 */
export class Room extends DurableObject<Env> {
  private core: RoomCore | null = null;
  private sockets = new Map<WebSocket, string | null>(); // socket -> player id (after hello)

  async fetch(req: Request): Promise<Response> {
    if (req.headers.get("Upgrade") !== "websocket") return new Response("expected websocket", { status: 426 });
    const code = new URL(req.url).pathname.split("/")[3].toUpperCase();
    if (!this.core) this.core = new RoomCore(code, () => MODES.classic.build());
    const pair = new WebSocketPair();
    const ws = pair[1];
    ws.accept();
    this.sockets.set(ws, null);
    ws.addEventListener("message", (ev) => this.onMessage(ws, ev.data));
    ws.addEventListener("close", () => this.onClose(ws));
    ws.addEventListener("error", () => this.onClose(ws));
    return new Response(null, { status: 101, webSocket: pair[0] });
  }

  private deliver(out: Outbox[]) {
    for (const [ws, id] of this.sockets) {
      if (!id) continue;
      for (const o of out) {
        if (o.to !== "all" && o.to !== id) continue;
        const msg: ServerMsg = o.msg.t === "room" ? { ...o.msg, you: id } : o.msg;
        try { ws.send(JSON.stringify(msg)); } catch { /* closed */ }
      }
    }
    const d = this.core?.nextDeadline();
    if (d) void this.ctx.storage.setAlarm(d);
  }

  private onMessage(ws: WebSocket, data: string | ArrayBuffer) {
    const core = this.core!;
    let msg: ClientMsg;
    try { msg = JSON.parse(typeof data === "string" ? data : new TextDecoder().decode(data)); } catch { return; }
    const now = Date.now();
    const out: Outbox[] = [...core.tick(now)];
    if (msg.t === "hello") {
      const id = String(msg.player?.id ?? "").slice(0, 64);
      if (id.length < 16) return;
      const joined = core.join({ id, name: cleanName(msg.player?.name) }, now);
      if (joined.length === 1 && joined[0].msg.t === "error") {
        try { ws.send(JSON.stringify(joined[0].msg)); ws.close(4001, "unavailable"); } catch { /* ignore */ }
        this.sockets.delete(ws);
        return;
      }
      // Same player on a new socket (refresh / reconnect): drop the old one.
      for (const [other, oid] of this.sockets) if (other !== ws && oid === id) { this.sockets.delete(other); try { other.close(4000, "replaced"); } catch { /* ignore */ } }
      this.sockets.set(ws, id);
      out.push(...joined);
    } else {
      const id = this.sockets.get(ws);
      if (id) out.push(...core.handle(id, msg, now));
    }
    this.deliver(out);
  }

  private onClose(ws: WebSocket) {
    const id = this.sockets.get(ws);
    if (!this.sockets.delete(ws) || !id || !this.core) return;
    this.deliver(this.core.leave(id, Date.now()));
  }

  async alarm() {
    if (this.core) this.deliver(this.core.tick(Date.now()));
  }
}

// ---------------------------------------------------------- Quick match
/** Single global queue: pairs the first two waiting sockets and sends both the same new room code. */
export class Matchmaker extends DurableObject<Env> {
  async fetch(req: Request): Promise<Response> {
    if (req.headers.get("Upgrade") !== "websocket") return new Response("expected websocket", { status: 426 });
    const pair = new WebSocketPair();
    this.ctx.acceptWebSocket(pair[1]);
    this.pairUp();
    return new Response(null, { status: 101, webSocket: pair[0] });
  }

  private pairUp() {
    const waiting = this.ctx.getWebSockets().filter((ws) => ws.readyState === WebSocket.OPEN);
    while (waiting.length >= 2) {
      const a = waiting.shift()!, b = waiting.shift()!;
      const code = newCode();
      for (const ws of [a, b]) { try { ws.send(JSON.stringify({ t: "matched", code })); ws.close(1000, "matched"); } catch { /* ignore */ } }
    }
    for (const ws of waiting) { try { ws.send(JSON.stringify({ t: "waiting" })); } catch { /* ignore */ } }
  }

  async webSocketMessage() { /* clients don't need to talk to the queue */ }
  async webSocketClose() { /* nothing to clean up: closed sockets drop out of getWebSockets() */ }
}

// ---------------------------------------------------------- Daily leaderboard
/** One Durable Object per date, with its own SQLite table of verified runs. One run per player. */
export class DailyBoard extends DurableObject<Env> {
  constructor(ctx: DurableObjectState, env: Env) {
    super(ctx, env);
    ctx.storage.sql.exec(`CREATE TABLE IF NOT EXISTS runs (
      replay_id TEXT PRIMARY KEY, player_id TEXT UNIQUE NOT NULL, name TEXT NOT NULL,
      score INTEGER NOT NULL, time_ms INTEGER NOT NULL, replay TEXT NOT NULL, created INTEGER NOT NULL)`);
  }

  async fetch(req: Request): Promise<Response> {
    const url = new URL(req.url);
    const parts = url.pathname.split("/").filter(Boolean); // api daily <date> <action> [id]
    const date = parts[2], action = parts[3];
    const sql = this.ctx.storage.sql;

    if (action === "submit" && req.method === "POST") {
      let body: { player?: { id?: string; name?: string }; replay?: string };
      try { body = await req.json(); } catch { return json({ ok: false, error: "bad json" }, 400); }
      const pid = String(body.player?.id ?? "").slice(0, 64);
      if (pid.length < 16) return json({ ok: false, error: "missing player id" }, 400);
      const v = validateDaily(date, String(body.replay ?? ""), Date.now());
      if (!v.ok) return json({ ok: false, error: v.error }, 400);
      const r = v.replay;
      const replayId = crypto.randomUUID().slice(0, 12);
      // First run counts (the daily is one try). A repeat submission is ignored.
      sql.exec(`INSERT OR IGNORE INTO runs VALUES (?, ?, ?, ?, ?, ?, ?)`,
        replayId, pid, cleanName(body.player?.name ?? ""), r.score, r.durationMs, encodeReplay(r), Date.now());
      return json({ ok: true, ...this.rankOf(pid) });
    }

    if (action === "top" && req.method === "GET") {
      const pid = url.searchParams.get("player") ?? "";
      const rows = sql.exec(`SELECT replay_id, player_id, name, score, time_ms FROM runs ORDER BY score DESC, time_ms ASC, created ASC LIMIT 50`).toArray();
      const entries: LeaderboardEntry[] = rows.map((row, i) => ({
        rank: i + 1, name: String(row.name), score: Number(row.score), timeMs: Number(row.time_ms), replayId: String(row.replay_id),
        ...(row.player_id === pid ? { you: true } : {}),
      }));
      const total = Number(sql.exec(`SELECT COUNT(*) AS n FROM runs`).one().n);
      const me = pid ? this.rankOf(pid) : null;
      const mine = pid ? sql.exec(`SELECT replay_id, name, score, time_ms FROM runs WHERE player_id = ?`, pid).toArray()[0] : undefined;
      return json({
        date, entries, total,
        ...(mine && me?.rank ? { you: { rank: me.rank, name: String(mine.name), score: Number(mine.score), timeMs: Number(mine.time_ms), replayId: String(mine.replay_id), you: true } } : {}),
      });
    }

    if (action === "replay" && req.method === "GET") {
      const row = sql.exec(`SELECT name, replay FROM runs WHERE replay_id = ?`, parts[4] ?? "").toArray()[0];
      if (!row) return json({ error: "not found" }, 404);
      return json({ name: String(row.name), replay: String(row.replay) });
    }
    return json({ error: "not found" }, 404);
  }

  private rankOf(pid: string): { rank?: number; total: number } {
    const sql = this.ctx.storage.sql;
    const total = Number(sql.exec(`SELECT COUNT(*) AS n FROM runs`).one().n);
    const me = sql.exec(`SELECT score, time_ms, created FROM runs WHERE player_id = ?`, pid).toArray()[0];
    if (!me) return { total };
    const better = Number(sql.exec(
      `SELECT COUNT(*) AS n FROM runs WHERE score > ? OR (score = ? AND time_ms < ?) OR (score = ? AND time_ms = ? AND created < ?)`,
      me.score, me.score, me.time_ms, me.score, me.time_ms, me.created).one().n);
    return { rank: better + 1, total };
  }
}
