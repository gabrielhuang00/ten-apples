import { cellsInRect, rectSum } from "../core/engine";
import { CanvasRenderer } from "../render/canvasRenderer";
import type { Skin } from "../skins/types";
import { encodeReplay, type Replay } from "../replay/format";
import { ReplayPlayer } from "../replay/player";
import type { Feedback } from "./feedback";
import { shareOrCopy } from "./share";

const $ = <T extends HTMLElement = HTMLElement>(sel: string) => document.querySelector(sel) as T;
const SPEEDS = [1, 2, 4, 0.5];
const STEP_MS = 420;   // "By clear" mode: how long each box takes to draw
const PAUSE_MS = 450;  // ...and the pause after each clear when auto-playing

/**
 * Replay viewer: plays a recorded run back on its own canvas, with
 * play/pause, scrubbing and speed. Works the same for your own runs and,
 * later, for leaderboard runs fetched from the server.
 */
export class ReplayScreen {
  private renderer: CanvasRenderer;
  private player: ReplayPlayer | null = null;
  private playing = false;
  private speed = 1;
  private raf = 0;
  private lastFrame = 0;
  private onExit: () => void = () => {};
  /** "time": real pace, as played. "moves": one clear at a time at a steady pace. */
  private mode: "time" | "moves" = "time";
  private step: { move: import("../core/types").Move; t0: number } | null = null;
  private nextAutoAt = 0;

  constructor(skin: Skin, private fx: Feedback, private toast: (m: string) => void) {
    this.renderer = new CanvasRenderer($<HTMLCanvasElement>("#replay-board"), skin);
    $("#rp-exit").onclick = () => this.close();
    $("#rp-play").onclick = () => this.toggle();
    $("#rp-restart").onclick = () => { this.step = null; this.seek(0); this.setPlaying(true); };
    $("#rp-prev").onclick = () => this.prev();
    $("#rp-next").onclick = () => this.next();
    $("#rp-mode-time").onclick = () => this.setMode("time");
    $("#rp-mode-moves").onclick = () => this.setMode("moves");
    document.addEventListener("keydown", (e) => {
      if ($("#replay").hidden || !this.player) return;
      if (e.key === "ArrowRight") { e.preventDefault(); this.next(); }
      else if (e.key === "ArrowLeft") { e.preventDefault(); this.prev(); }
      else if (e.key === " ") { e.preventDefault(); this.toggle(); }
    });
    $("#rp-speed").onclick = () => {
      this.speed = SPEEDS[(SPEEDS.indexOf(this.speed) + 1) % SPEEDS.length];
      $("#rp-speed").textContent = `${this.speed}×`;
    };
    const scrub = $<HTMLInputElement>("#rp-scrub");
    scrub.oninput = () => {
      this.setPlaying(false);
      this.step = null;
      const v = Number(scrub.value);
      this.seek(this.mode === "moves" ? this.player!.timeOfMove(v) : v);
    };
    $("#rp-link").onclick = () => this.copyLink();
    window.addEventListener("resize", () => this.player && this.renderer.resize(this.player.frame().state));
  }

  setSkin(skin: Skin) { this.renderer.skin = skin; }

  open(replay: Replay, title: string, onExit: () => void) {
    this.onExit = onExit;
    this.player = new ReplayPlayer(replay);
    $("#rp-title").textContent = replay.player ? `${title} · ${replay.player}` : title;
    $("#rp-total").textContent = `/${replay.config.rows * replay.config.cols}`;
    this.speed = 1; $("#rp-speed").textContent = "1×";
    this.step = null;
    this.setMode(this.mode);
    this.renderer.resize(this.player.frame().state);
    this.seek(0);
    this.setPlaying(true);
    cancelAnimationFrame(this.raf);
    this.lastFrame = performance.now();
    const loop = () => { this.tick(); this.raf = requestAnimationFrame(loop); };
    this.raf = requestAnimationFrame(loop);
  }

  close() {
    cancelAnimationFrame(this.raf);
    this.setPlaying(false);
    this.player = null;
    this.onExit();
  }

  private toggle() {
    const p = this.player;
    if (!p) return;
    const atEnd = this.mode === "moves" ? p.movesApplied >= p.moveCount : p.t >= p.duration;
    if (!this.playing && atEnd) { this.step = null; this.seek(0); }
    this.nextAutoAt = 0;
    this.setPlaying(!this.playing);
  }

  private setMode(m: "time" | "moves") {
    this.mode = m;
    this.step = null;
    $("#rp-mode-time").setAttribute("aria-checked", String(m === "time"));
    $("#rp-mode-moves").setAttribute("aria-checked", String(m === "moves"));
    const scrub = $<HTMLInputElement>("#rp-scrub");
    if (this.player) {
      scrub.max = String(m === "moves" ? this.player.moveCount : this.player.duration);
      scrub.step = m === "moves" ? "1" : "10";
      // In "By clear" mode the playhead always sits exactly on a clear.
      if (m === "moves") this.seek(this.player.timeOfMove(this.player.movesApplied));
      this.updateHud();
    }
  }

  /** Jump forward one clear (animated in "By clear" mode). */
  private next() {
    const p = this.player;
    if (!p || p.movesApplied >= p.moveCount) return;
    if (this.mode === "moves") {
      if (this.step) return this.finishStep(performance.now()); // finish the one in progress
      this.step = { move: p.replay.moves[p.movesApplied], t0: performance.now() };
    } else {
      this.applyUpTo(p.timeOfMove(p.movesApplied + 1), performance.now());
    }
  }

  /** Jump back one clear (instant). */
  private prev() {
    const p = this.player;
    if (!p) return;
    const target = this.step ? p.movesApplied : p.movesApplied - 1;
    this.step = null;
    this.seek(p.timeOfMove(Math.max(0, target)));
    this.nextAutoAt = performance.now() + PAUSE_MS / this.speed;
  }

  private finishStep(now: number) {
    if (!this.step) return;
    const m = this.step.move;
    this.step = null;
    this.applyUpTo(m.t, now);
    this.nextAutoAt = now + PAUSE_MS / this.speed;
  }

  /** Move the playhead forward to t, with pops and sounds for each clear on the way. */
  private applyUpTo(t: number, now: number) {
    const p = this.player!;
    const before = p.frame().state.cells.slice();
    const just = p.seek(t);
    for (const m of just) {
      const st = { ...p.frame().state, cells: before };
      const cleared = cellsInRect(st, m.rect);
      this.renderer.addPops(cleared, cleared.map((k) => before[k]), now);
      this.renderer.addFloat(`+${cleared.length}`, cleared, p.replay.config.cols, now, cleared.length >= 4);
      this.fx.clear(cleared.length, 0);
      for (const k of cleared) before[k] = 0;
    }
    this.updateHud();
  }

  private setPlaying(p: boolean) {
    this.playing = p;
    const b = $("#rp-play");
    b.innerHTML = p ? ICON_PAUSE : ICON_PLAY;
    b.setAttribute("aria-label", p ? "Pause" : "Play");
  }

  private seek(t: number) {
    if (!this.player) return;
    this.player.seek(t);
    this.updateHud();
  }

  private tick() {
    const p = this.player;
    if (!p) return;
    const now = performance.now();
    const dt = Math.min(100, now - this.lastFrame) * this.speed;
    this.lastFrame = now;
    if (this.mode === "time" && this.playing) {
      this.applyUpTo(p.t + dt, now);
      if (p.t >= p.duration) this.setPlaying(false);
    }
    if (this.mode === "moves") {
      if (this.step && now - this.step.t0 >= STEP_MS / this.speed) this.finishStep(now);
      else if (!this.step && this.playing && now >= this.nextAutoAt) {
        if (p.movesApplied < p.moveCount) this.step = { move: p.replay.moves[p.movesApplied], t0: now };
        else this.setPlaying(false);
      }
    }
    const f = p.frame();
    const active = this.mode === "moves"
      ? (this.step ? { rect: this.step.move.rect, progress: Math.min(1, (now - this.step.t0) / (STEP_MS / this.speed)) } : null)
      : f.active;
    let drag = null, sel: { rect: import("../core/types").Rect | null; sum: number; snapped?: boolean } = { rect: null, sum: 0 };
    if (active) {
      // Grow the box from its top-left cell to full size, like a drag.
      const full = this.renderer.rectToPixels(active.rect);
      const c = this.renderer.layout.cell;
      const k = 1 - Math.pow(1 - active.progress, 2);
      drag = { x0: full.x0 + c * 0.15, y0: full.y0 + c * 0.15, x1: full.x0 + c * 0.6 + (full.x1 - c * 0.15 - (full.x0 + c * 0.6)) * k, y1: full.y0 + c * 0.6 + (full.y1 - c * 0.15 - (full.y0 + c * 0.6)) * k };
      const r = this.renderer.toLogicalRect(drag.x0, drag.y0, drag.x1, drag.y1);
      sel = { rect: r, sum: r ? rectSum(f.state, r) : 0 };
    }
    this.renderer.draw(f.state, drag, sel, now);
  }

  private updateHud() {
    const p = this.player!;
    $("#rp-score").textContent = String(p.frame().state.score);
    if (this.mode === "moves") {
      $<HTMLInputElement>("#rp-scrub").value = String(p.movesApplied);
      $("#rp-time").textContent = `Clear ${p.movesApplied} of ${p.moveCount}`;
    } else {
      $<HTMLInputElement>("#rp-scrub").value = String(Math.round(p.t));
      $("#rp-time").textContent = `${fmt(p.t)} / ${fmt(p.duration)}`;
    }
  }

  private async copyLink() {
    if (!this.player) return;
    const base = location.protocol.startsWith("http") ? `${location.origin}${location.pathname}` : "";
    const url = `${base}#replay=${encodeReplay(this.player.replay)}`;
    const out = await shareOrCopy(url, { preferCopy: true });
    if (out === "copied") this.toast("Replay link copied");
  }
}

const fmt = (ms: number) => { const s = Math.floor(ms / 1000); return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`; };
const ICON_PLAY = `<svg viewBox="0 0 24 24"><path d="M8 5v14l11-7z" fill="currentColor"/></svg>`;
const ICON_PAUSE = `<svg viewBox="0 0 24 24"><path d="M7 5h4v14H7zM13 5h4v14h-4z" fill="currentColor"/></svg>`;
