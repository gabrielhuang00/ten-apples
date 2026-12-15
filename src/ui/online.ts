import type { GameConfig } from "../core/types";
import { Api, serverAvailable } from "../net/api";
import { getPlayer, setName } from "../net/identity";
import { isRoomCode, type PublicPlayer, type ServerMsg } from "../net/protocol";
import { RoomClient, quickMatch } from "../net/roomClient";
import { shareOrCopy } from "./share";
import { GAME_NAME } from "../config";

const $ = <T extends HTMLElement = HTMLElement>(sel: string) => document.querySelector(sel) as T;

/** What the online controller needs from the main app. */
export interface OnlineHost {
  show(screen: "menu" | "lobby"): void;
  toast(msg: string): void;
  startOnlineGame(config: GameConfig, startsIn: number, opponentName: string): void;
  onlineScore(meScore: number | null, oppScore: number | null): void;
  onlineEnd(msg: Extract<ServerMsg, { t: "end" }>, myId: string): void;
  backToMenu(): void;
}

/**
 * Lobby, matchmaking and room traffic for 1v1 games. The game itself still
 * runs in the main app with the shared engine; this class only moves
 * messages and keeps the lobby screen up to date.
 */
export class Online {
  room: RoomClient | null = null;
  private players: PublicPlayer[] = [];
  private me = getPlayer().id;
  private phase = "waiting";
  private cancelQueue: (() => void) | null = null;
  private pendingName: ((ok: boolean) => void) | null = null;

  constructor(private host: OnlineHost) {
    $("#btn-quick").onclick = () => this.withName(() => this.quick());
    $("#btn-friend").onclick = () => this.withName(() => this.createFriendRoom());
    $<HTMLFormElement>("#join-form").onsubmit = (e) => {
      e.preventDefault();
      const code = $<HTMLInputElement>("#join-code").value.trim().toUpperCase();
      if (!isRoomCode(code)) return this.host.toast("Room codes are 5 letters/numbers");
      this.withName(() => this.join(code, "Play a friend"));
    };
    $("#btn-name").onclick = () => this.askName(() => {});
    $<HTMLFormElement>("#name-form").onsubmit = (e) => {
      e.preventDefault();
      setName($<HTMLInputElement>("#name-input").value);
      $("#namebox").hidden = true;
      this.paintName();
      const cb = this.pendingName; this.pendingName = null; cb?.(true);
    };
    $("#btn-ready").onclick = () => {
      const meReady = this.players.find((p) => p.id === this.me)?.ready ?? false;
      this.room?.send({ t: "ready", ready: !meReady });
    };
    $("#btn-lobby-leave").onclick = () => this.leave();
    $("#btn-invite").onclick = () => {
      if (!this.room) return;
      const url = `${location.origin}/?room=${this.room.code}`;
      shareOrCopy(`Race me in ${GAME_NAME}! Room ${this.room.code}`, { url }).then((o) => o === "copied" && this.host.toast("Invite link copied"));
    };
    this.paintName();
  }

  /** Show the online section only when the real server answers. */
  async init() {
    if (!(await serverAvailable())) return;
    $("#online").hidden = false;
    const code = new URLSearchParams(location.search).get("room")?.toUpperCase();
    if (code && isRoomCode(code)) {
      history.replaceState(null, "", location.pathname);
      this.withName(() => this.join(code, "Invited game"));
    }
  }

  private paintName() {
    const p = getPlayer();
    $("#btn-name").textContent = p.named ? `Playing as ${p.name}` : "Set your name";
  }

  /** Ask for a display name once, then continue. */
  withName(then: () => void) {
    if (getPlayer().named) return then();
    this.askName(then);
  }
  askName(then: () => void, allowSkip = false) {
    const p = getPlayer();
    $<HTMLInputElement>("#name-input").value = p.named ? p.name : "";
    $("#namebox").hidden = false;
    $<HTMLInputElement>("#name-input").focus();
    this.pendingName = (ok) => ok && then();
    const box = $("#namebox");
    box.onclick = (e) => {
      if (e.target !== box) return;
      box.hidden = true;
      const cb = this.pendingName; this.pendingName = null;
      if (allowSkip) cb?.(true);
    };
  }

  private async createFriendRoom() {
    try {
      const { code } = await Api.newRoom();
      this.join(code, "Play a friend");
    } catch { this.host.toast("Couldn't create a room. Try again."); }
  }

  private quick() {
    this.showLobby("Quick match", null);
    $("#lobby-status").textContent = "Finding an opponent…";
    const q = quickMatch(() => ($("#lobby-status").textContent = "Waiting for another player…"));
    this.cancelQueue = q.cancel;
    q.promise.then((code) => { this.cancelQueue = null; this.join(code, "Quick match", true); })
      .catch(() => { if (this.cancelQueue) { this.cancelQueue = null; this.host.toast("Matchmaking failed. Try again."); this.leave(); } });
  }

  join(code: string, kind: string, autoReady = false) {
    this.room?.close();
    this.players = [];
    this.phase = "waiting";
    const room = new RoomClient(code, getPlayer());
    this.room = room;
    this.showLobby(kind, kind === "Quick match" ? null : code);
    room.onStatus = (s) => {
      if (s === "connecting") $("#lobby-status").textContent = "Connecting…";
      if (s === "lost") $("#lobby-status").textContent = "Connection lost. Reconnecting…";
    };
    let readied = false;
    room.onMessage = (m) => {
      if (m.t === "room") {
        this.players = m.players; this.phase = m.phase; this.me = m.you;
        this.paintLobby();
        if (autoReady && !readied && m.players.length === 2) { readied = true; room.send({ t: "ready", ready: true }); }
      } else if (m.t === "start") {
        const opp = this.players.find((p) => p.id !== this.me);
        // Align our countdown with the server clock.
        this.host.startOnlineGame(m.config, m.startsIn, opp?.name ?? "Opponent");
      } else if (m.t === "score") {
        this.host.onlineScore(m.id === this.me ? m.score : null, m.id !== this.me ? m.score : null);
      } else if (m.t === "end") {
        this.host.onlineEnd(m, this.me);
      } else if (m.t === "error") {
        this.host.toast(m.message);
        this.leave();
      }
    };
    room.connect();
  }

  private showLobby(kind: string, code: string | null) {
    $("#lobby-kind").textContent = kind;
    $("#lobby-title").textContent = code ? "Waiting room" : "Quick match";
    $("#lobby-code-wrap").hidden = !code;
    $("#lobby-code").textContent = code ?? "";
    $("#lobby-players").innerHTML = "";
    $("#btn-ready").hidden = true;
    this.host.show("lobby");
  }

  private paintLobby() {
    const list = $("#lobby-players");
    list.innerHTML = "";
    for (const p of this.players) {
      const li = document.createElement("li");
      const name = document.createElement("span");
      name.textContent = p.id === this.me ? `${p.name} (you)` : p.name;
      const st = document.createElement("span");
      st.className = "state" + (p.ready ? " ready" : "");
      st.textContent = !p.connected ? "Reconnecting…" : p.ready ? "Ready" : "Not ready";
      li.append(name, st);
      list.appendChild(li);
    }
    const two = this.players.length === 2;
    const meReady = this.players.find((p) => p.id === this.me)?.ready ?? false;
    $("#btn-ready").hidden = !two || this.phase !== "waiting";
    $("#btn-ready").textContent = meReady ? "Not ready" : "I'm ready";
    $("#lobby-status").textContent = !two ? "Waiting for your opponent to join…" : this.phase === "waiting" ? (meReady ? "Waiting for them to get ready…" : "Both here. Ready up!") : "";
  }

  /** After a game: ask for a rematch (readies up in the same room). */
  rematch() {
    if (!this.room) return;
    this.host.show("lobby");
    this.room.send({ t: "ready", ready: true });
  }

  leave() {
    this.cancelQueue?.(); this.cancelQueue = null;
    this.room?.close(); this.room = null;
    this.host.backToMenu();
  }

  get inRoom() { return !!this.room; }
}
