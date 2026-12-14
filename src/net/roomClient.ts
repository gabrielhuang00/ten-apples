import type { ClientMsg, PlayerInfo, ServerMsg } from "./protocol";
import { wsUrl } from "./api";

/**
 * Client side of a 1v1 room. Reconnects automatically (same player id, so
 * the server gives back the same seat) and estimates the server clock offset
 * from ping/pong, so both players' countdowns line up.
 */
export class RoomClient {
  private ws: WebSocket | null = null;
  private closed = false;
  private retries = 0;
  private pingTimer = 0;
  offset = 0; // serverTime ≈ Date.now() + offset
  onMessage: (m: ServerMsg) => void = () => {};
  onStatus: (s: "connecting" | "open" | "lost") => void = () => {};

  constructor(readonly code: string, private player: PlayerInfo) {}

  connect() {
    this.closed = false;
    this.onStatus("connecting");
    const ws = new WebSocket(wsUrl(`/api/room/${this.code}/ws`));
    this.ws = ws;
    ws.onopen = () => {
      this.retries = 0;
      this.onStatus("open");
      this.send({ t: "hello", player: this.player });
      this.ping();
      clearInterval(this.pingTimer);
      this.pingTimer = window.setInterval(() => this.ping(), 5000);
    };
    ws.onmessage = (ev) => {
      let m: ServerMsg;
      try { m = JSON.parse(ev.data); } catch { return; }
      if (m.t === "pong") { const rtt = Date.now() - m.at; this.offset = m.server + rtt / 2 - Date.now(); return; }
      this.onMessage(m);
    };
    ws.onclose = (ev) => {
      clearInterval(this.pingTimer);
      if (this.closed || ev.code === 4001) return; // we left, or the room refused us
      this.onStatus("lost");
      const delay = Math.min(5000, 500 * 2 ** this.retries++);
      setTimeout(() => !this.closed && this.connect(), delay);
    };
  }

  send(m: ClientMsg) {
    if (this.ws?.readyState === WebSocket.OPEN) this.ws.send(JSON.stringify(m));
  }

  private ping() { this.send({ t: "ping", at: Date.now() }); }

  close() {
    this.closed = true;
    clearInterval(this.pingTimer);
    try { this.ws?.close(1000, "bye"); } catch { /* ignore */ }
  }
}

/** Joins the quick-match queue; resolves with a room code once paired. */
export function quickMatch(onWaiting: () => void): { promise: Promise<string>; cancel: () => void } {
  let ws: WebSocket | null = null;
  let cancelled = false;
  const promise = new Promise<string>((resolve, reject) => {
    ws = new WebSocket(wsUrl(`/api/quick/ws`));
    ws.onmessage = (ev) => {
      try {
        const m = JSON.parse(ev.data);
        if (m.t === "matched") resolve(m.code);
        if (m.t === "waiting") onWaiting();
      } catch { /* ignore */ }
    };
    ws.onclose = () => { if (!cancelled) reject(new Error("closed")); };
    ws.onerror = () => reject(new Error("connection failed"));
  });
  return { promise, cancel: () => { cancelled = true; try { ws?.close(); } catch { /* ignore */ } } };
}
