import { cellsInRect, rectSum } from "../core/engine";
import { CanvasRenderer } from "../render/canvasRenderer";
import type { Skin } from "../skins/types";
import { encodeReplay, type Replay } from "../replay/format";
import { ReplayPlayer } from "../replay/player";
import type { Feedback } from "./feedback";
import { shareOrCopy } from "./share";

const $ = <T extends HTMLElement = HTMLElement>(sel: string) => document.querySelector(sel) as T;
const SPEEDS = [1, 2, 4, 0.5];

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

  constructor(skin: Skin, private fx: Feedback, private toast: (m: string) => void) {
    this.renderer = new CanvasRenderer($<HTMLCanvasElement>("#replay-board"), skin);
    $("#rp-exit").onclick = () => this.close();
    $("#rp-play").onclick = () => this.toggle();
    $("#rp-restart").onclick = () => { this.seek(0); this.setPlaying(true); };
    $("#rp-speed").onclick = () => {
      this.speed = SPEEDS[(SPEEDS.indexOf(this.speed) + 1) % SPEEDS.length];
      $("#rp-speed").textContent = `${this.speed}×`;
    };
    const scrub = $<HTMLInputElement>("#rp-scrub");
    scrub.oninput = () => { this.setPlaying(false); this.seek(Number(scrub.value)); };
    $("#rp-link").onclick = () => this.copyLink();
    window.addEventListener("resize", () => this.player && this.renderer.resize(this.player.frame().state));
  }

  setSkin(skin: Skin) { this.renderer.skin = skin; }

  open(replay: Replay, title: string, onExit: () => void) {
    this.onExit = onExit;
    this.player = new ReplayPlayer(replay);
    $("#rp-title").textContent = replay.player ? `${title} · ${replay.player}` : title;
    $("#rp-total").textContent = `/${replay.config.rows * replay.config.cols}`;
    const scrub = $<HTMLInputElement>("#rp-scrub");
    scrub.max = String(replay.durationMs);
    this.speed = 1; $("#rp-speed").textContent = "1×";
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
    if (!this.player) return;
    if (!this.playing && this.player.t >= this.player.duration) this.seek(0);
    this.setPlaying(!this.playing);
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
    if (this.playing) {
      const before = p.frame().state.cells.slice();
      const just = p.seek(p.t + dt);
      for (const m of just) {
        // Effects for each clear that just happened
        const st = { ...p.frame().state, cells: before };
        const cleared = cellsInRect(st, m.rect);
        this.renderer.addPops(cleared, cleared.map((k) => before[k]), now);
        this.renderer.addFloat(`+${cleared.length}`, cleared, p.replay.config.cols, now, cleared.length >= 4);
        this.fx.clear(cleared.length, 0);
        for (const k of cleared) before[k] = 0;
      }
      if (p.t >= p.duration) this.setPlaying(false);
      this.updateHud();
    }
    const f = p.frame();
    let drag = null, sel: { rect: import("../core/types").Rect | null; sum: number; snapped?: boolean } = { rect: null, sum: 0 };
    if (f.active) {
      // Grow the box from its top-left cell to full size, like a drag.
      const full = this.renderer.rectToPixels(f.active.rect);
      const c = this.renderer.layout.cell;
      const k = 1 - Math.pow(1 - f.active.progress, 2);
      drag = { x0: full.x0 + c * 0.15, y0: full.y0 + c * 0.15, x1: full.x0 + c * 0.6 + (full.x1 - c * 0.15 - (full.x0 + c * 0.6)) * k, y1: full.y0 + c * 0.6 + (full.y1 - c * 0.15 - (full.y0 + c * 0.6)) * k };
      const r = this.renderer.toLogicalRect(drag.x0, drag.y0, drag.x1, drag.y1);
      sel = { rect: r, sum: r ? rectSum(f.state, r) : 0 };
    }
    this.renderer.draw(f.state, drag, sel, now);
  }

  private updateHud() {
    const p = this.player!;
    $("#rp-score").textContent = String(p.frame().state.score);
    $<HTMLInputElement>("#rp-scrub").value = String(Math.round(p.t));
    $("#rp-time").textContent = `${fmt(p.t)} / ${fmt(p.duration)}`;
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
