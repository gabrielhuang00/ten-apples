/// <reference types="@cloudflare/workers-types" />
import { DurableObject } from "cloudflare:workers";
import { MODES } from "../src/core/modes";
import { installFullLibrary } from "../src/core/fullLibrary";
import { encodeReplay } from "../src/replay/format";
import { CODE_ALPHABET, cleanName, isRoomCode, type ClientMsg, type LeaderboardEntry, type ServerMsg } from "../src/net/protocol";
import { RoomCore, type Outbox, type RoomSnapshot } from "./roomCore";
import { validateDaily } from "./dailyCore";

/**
 * Fruitbox server, on Cloudflare Workers.
 *   /api/room/new            -> { code }            create a private 1v1 room
 *   /api/room/:code/ws       -> WebSocket           join a room (Room Durable Object)
 *   /api/quick/ws            -> WebSocket           quick match queue (Matchmaker Durable Object)
 *   /api/daily/:date/submit  POST {player, replay}  submit a daily run (DailyBoard Durable Object)
 *   /api/daily/:date/top     GET ?player=id         leaderboard
 *   /api/daily/:date/replay/:replayId  GET          a leaderboard run's replay code
 *   /api/ping                POST {pid, kind, ...}  anonymous visit / game-start counter (Stats Durable Object)
 *   /api/stats               GET ?days=14           daily totals from that counter (aggregates only)
 * Everything else is the static game (ASSETS).
 */
export interface Env {
  ASSETS: Fetcher;
  ROOM: DurableObjectNamespace<Room>;
  MATCH: DurableObjectNamespace<Matchmaker>;
  DAILY: DurableObjectNamespace<DailyBoard>;
  STATS: DurableObjectNamespace<Stats>;
}

installFullLibrary(); // the server verifies runs, so it keeps every board in memory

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
      if (parts[1] === "ping" || parts[1] === "stats") return env.STATS.get(env.STATS.idFromName("global")).fetch(req);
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
 * One Durable Object per room code, using hibernatable WebSockets: between
 * messages the object can sleep and isn't billed for that time, even with
 * both players connected. Because it may sleep (and lose memory) at any
 * moment, the room's state is saved to storage after every change and
 * reloaded when it wakes. Each socket remembers its player id in its
 * attachment, which also survives hibernation. The end-of-game timer is a
 * storage alarm, which wakes the object when it fires.
 */
export class Room extends DurableObject<Env> {
  private core: RoomCore | null = null;
  private code = "";

  constructor(ctx: DurableObjectState, env: Env) {
    super(ctx, env);
    ctx.blockConcurrencyWhile(async () => {
      const snap = await ctx.storage.get<RoomSnapshot>("room");
      if (snap) { this.core = RoomCore.fromJSON(snap, () => MODES.classic.build()); this.code = snap.code; }
    });
  }

  private getCore(code?: string): RoomCore {
    if (!this.core) this.core = new RoomCore(code || this.code, () => MODES.classic.build());
    return this.core;
  }

  async fetch(req: Request): Promise<Response> {
    if (req.headers.get("Upgrade") !== "websocket") return new Response("expected websocket", { status: 426 });
    this.code = new URL(req.url).pathname.split("/")[3].toUpperCase();
    this.getCore(this.code);
    const pair = new WebSocketPair();
    this.ctx.acceptWebSocket(pair[1]);
    pair[1].serializeAttachment({ id: null });
    return new Response(null, { status: 101, webSocket: pair[0] });
  }

  private idOf(ws: WebSocket): string | null {
    return (ws.deserializeAttachment() as { id: string | null } | null)?.id ?? null;
  }

  /** Send messages, then save state and (re)arm the end-of-game alarm. */
  private async deliver(out: Outbox[]) {
    for (const ws of this.ctx.getWebSockets()) {
      const id = this.idOf(ws);
      if (!id) continue;
      for (const o of out) {
        if (o.to !== "all" && o.to !== id) continue;
        const msg: ServerMsg = o.msg.t === "room" ? { ...o.msg, you: id } : o.msg;
        try { ws.send(JSON.stringify(msg)); } catch { /* closed */ }
      }
    }
    const core = this.core!;
    await this.ctx.storage.put("room", core.toJSON());
    const d = core.nextDeadline();
    if (d) await this.ctx.storage.setAlarm(d);
    else if (core.seats.size === 0) await this.ctx.storage.deleteAll(); // empty room: forget it
  }

  async webSocketMessage(ws: WebSocket, data: string | ArrayBuffer) {
    const core = this.getCore();
    let msg: ClientMsg;
    try { msg = JSON.parse(typeof data === "string" ? data : new TextDecoder().decode(data)); } catch { return; }
    const now = Date.now();
    if (msg.t === "ping") { try { ws.send(JSON.stringify({ t: "pong", at: msg.at, server: now })); } catch { /* ignore */ } return; } // no state change
    const out: Outbox[] = [...core.tick(now)];
    if (msg.t === "hello") {
      const id = String(msg.player?.id ?? "").slice(0, 64);
      if (id.length < 16) return;
      const joined = core.join({ id, name: cleanName(msg.player?.name) }, now);
      if (joined.length === 1 && joined[0].msg.t === "error") {
        try { ws.send(JSON.stringify(joined[0].msg)); ws.close(4001, "unavailable"); } catch { /* ignore */ }
        return;
      }
      // Same player on a new socket (refresh / reconnect): drop the old one.
      for (const other of this.ctx.getWebSockets()) {
        if (other !== ws && this.idOf(other) === id) { other.serializeAttachment({ id: null }); try { other.close(4000, "replaced"); } catch { /* ignore */ } }
      }
      ws.serializeAttachment({ id });
      out.push(...joined);
    } else {
      const id = this.idOf(ws);
      if (id) out.push(...core.handle(id, msg, now));
    }
    await this.deliver(out);
  }

  async webSocketClose(ws: WebSocket) { await this.dropSocket(ws); }
  async webSocketError(ws: WebSocket) { await this.dropSocket(ws); }

  private async dropSocket(ws: WebSocket) {
    const id = this.idOf(ws);
    ws.serializeAttachment({ id: null });
    if (!id || !this.core) return;
    // Still connected on another socket? Then nothing changed.
    if (this.ctx.getWebSockets().some((o) => o !== ws && this.idOf(o) === id)) return;
    await this.deliver(this.core.leave(id, Date.now()));
  }

  async alarm() {
    if (this.core) await this.deliver(this.core.tick(Date.now()));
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

// ---------------------------------------------------------------- Stats
/**
 * Anonymous usage counter: which random device ids visited and started games each day
 * (New York time). Ids are the same random per-browser ids the game already uses; no IPs,
 * no cookies. Devices flagged as the owner's (visit /#owner once) are counted separately
 * so "is anyone besides me playing?" has a clean answer. /api/stats returns totals only.
 */
const PING_KINDS = new Set(["visit", "start"]);
const PING_MODES = new Set(["", "classic", "daily", "daily-practice", "zen", "versus"]);
const nyDay = (t = Date.now()) =>
  new Intl.DateTimeFormat("en-CA", { timeZone: "America/New_York", year: "numeric", month: "2-digit", day: "2-digit" }).format(t);

export class Stats extends DurableObject<Env> {
  constructor(ctx: DurableObjectState, env: Env) {
    super(ctx, env);
    ctx.storage.sql.exec(`CREATE TABLE IF NOT EXISTS hits (
      day TEXT NOT NULL, pid TEXT NOT NULL, kind TEXT NOT NULL, mode TEXT NOT NULL,
      owner INTEGER NOT NULL, ref TEXT NOT NULL, n INTEGER NOT NULL, first INTEGER NOT NULL,
      PRIMARY KEY (day, pid, kind, mode))`);
  }

  async fetch(req: Request): Promise<Response> {
    const url = new URL(req.url);
    const sql = this.ctx.storage.sql;
    if (url.pathname.endsWith("/ping") && req.method === "POST") {
      const b = (await req.json().catch(() => ({}))) as { pid?: string; kind?: string; mode?: string; owner?: boolean; ref?: string };
      const pid = String(b.pid ?? ""), kind = String(b.kind ?? ""), mode = String(b.mode ?? "");
      if (!/^[a-z0-9]{8,64}$/i.test(pid) || !PING_KINDS.has(kind) || !PING_MODES.has(mode)) return json({ error: "bad ping" }, 400);
      const ref = String(b.ref ?? "").toLowerCase().replace(/[^a-z0-9.-]/g, "").slice(0, 60);
      sql.exec(
        `INSERT INTO hits (day, pid, kind, mode, owner, ref, n, first) VALUES (?, ?, ?, ?, ?, ?, 1, ?)
         ON CONFLICT (day, pid, kind, mode) DO UPDATE SET n = n + 1, owner = MAX(owner, excluded.owner)`,
        nyDay(), pid, kind, mode, b.owner ? 1 : 0, ref, Date.now(),
      );
      return json({ ok: true });
    }
    if (url.pathname.endsWith("/stats")) {
      const days = Math.min(60, Math.max(1, Number(url.searchParams.get("days")) || 14));
      const since = nyDay(Date.now() - (days - 1) * 86400_000);
      // A device counts as the owner's on every day once it has been flagged on any day.
      const owners = `(SELECT DISTINCT pid FROM hits WHERE owner = 1)`;
      const rows = sql.exec(
        `SELECT day,
           COUNT(DISTINCT CASE WHEN kind = 'visit' AND pid NOT IN ${owners} THEN pid END) AS visitors,
           COUNT(DISTINCT CASE WHEN kind = 'start' AND pid NOT IN ${owners} THEN pid END) AS players,
           SUM(CASE WHEN kind = 'start' AND pid NOT IN ${owners} THEN n ELSE 0 END) AS games,
           COUNT(DISTINCT CASE WHEN pid IN ${owners} THEN pid END) AS ownerDevices
         FROM hits WHERE day >= ? GROUP BY day ORDER BY day DESC`, since).toArray();
      const modes = sql.exec(
        `SELECT day, mode, SUM(n) AS games FROM hits WHERE kind = 'start' AND day >= ? AND pid NOT IN ${owners} GROUP BY day, mode`, since).toArray();
      const refs = sql.exec(
        `SELECT day, ref, COUNT(DISTINCT pid) AS visitors FROM hits WHERE kind = 'visit' AND ref != '' AND day >= ? AND pid NOT IN ${owners} GROUP BY day, ref`, since).toArray();
      const returning = sql.exec(
        `SELECT h.day AS day, COUNT(DISTINCT h.pid) AS n FROM hits h
         WHERE h.day >= ? AND h.pid NOT IN ${owners}
           AND EXISTS (SELECT 1 FROM hits e WHERE e.pid = h.pid AND e.day < h.day)
         GROUP BY h.day`, since).toArray();
      const out = rows.map((r) => ({
        day: r.day, visitors: r.visitors, players: r.players, games: r.games ?? 0, ownerDevices: r.ownerDevices,
        returning: Number(returning.find((x) => x.day === r.day)?.n ?? 0),
        modes: Object.fromEntries(modes.filter((m) => m.day === r.day).map((m) => [m.mode || "other", m.games])),
        referrers: Object.fromEntries(refs.filter((x) => x.day === r.day).map((x) => [x.ref, x.visitors])),
      }));
      return json({ timezone: "America/New_York", days: out });
    }
    return json({ error: "not found" }, 404);
  }
}
