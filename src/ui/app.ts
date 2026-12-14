import { applyMove, createGame, hasAnyMove, isOver, rectSum } from "../core/engine";
import { MODES, dailyNumber, todayKey, type ModeDef } from "../core/modes";
import type { GameState, Rect } from "../core/types";
import { CanvasRenderer } from "../render/canvasRenderer";
import { attachDrag } from "../input/dragInput";
import { SKINS, canUseSkin, getSkin } from "../skins/registry";
import type { Skin } from "../skins/types";
import { LocalEntitlements } from "../commerce/entitlements";
import { CATALOG, DevPaymentProvider, type PaymentProvider } from "../commerce/catalog";
import { AdService } from "../ads/adService";
import { Feedback } from "./feedback";
import { Stats } from "./stats";
import { GAME_NAME, OVERSHOOT, SNAP_TOLERANCE } from "../config";
import { OvershootTracker } from "../input/overshoot";
import { profileFor, startPointerDetection } from "../input/device";
import { chooseSelection } from "../input/snap";

const $ = <T extends HTMLElement = HTMLElement>(sel: string) => document.querySelector(sel) as T;

export class App {
  private ent = new LocalEntitlements();
  private payments: PaymentProvider = new DevPaymentProvider(this.ent);
  private ads = new AdService(this.ent);
  private fx = new Feedback();
  private skin: Skin;
  private renderer: CanvasRenderer;

  private mode: ModeDef = MODES.classic;
  private state: GameState | null = null;
  private startPerf = 0;
  private drag: { x0: number; y0: number; x1: number; y1: number } | null = null;
  private sel: { rect: Rect | null; sum: number; snapped?: boolean } = { rect: null, sum: 0 };
  private snapTol = 0;
  private overshoot = new OvershootTracker(OVERSHOOT.touch);
  private lastPt: { x: number; y: number } | null = null;
  private streak = 0;
  private lastClearT = -1e9;
  private raf = 0;
  private lastTickSec = -1;

  constructor() {
    let saved = "orchard";
    try { saved = localStorage.getItem("ag.skin") ?? saved; } catch { /* ignore */ }
    const s = getSkin(saved);
    this.skin = canUseSkin(s, this.ent) ? s : SKINS[0];
    this.renderer = new CanvasRenderer($<HTMLCanvasElement>("#board"), this.skin);
    this.applySkinCss();
    this.ent.onChange(() => { this.renderMenu(); this.renderShop(); });
    this.bind();
    this.renderMenu();
    this.show("menu");
  }

  // ---------- screens ----------
  private show(id: "menu" | "game" | "results") {
    for (const s of ["menu", "game", "results"]) $(`#${s}`).hidden = s !== id;
  }

  private bind() {
    startPointerDetection();
    document.title = GAME_NAME;
    $("#title").textContent = GAME_NAME;
    $("#btn-quit").onclick = () => this.endGame(true);
    $("#btn-finish").onclick = () => this.endGame(false);
    $("#btn-again").onclick = () => { this.ads.show("between_rounds"); this.start(this.mode); };
    $("#btn-menu").onclick = () => { this.renderMenu(); this.show("menu"); };
    $("#btn-shop").onclick = () => this.openShop();
    $("#btn-shop-close").onclick = () => ($("#shop").hidden = true);
    $("#btn-share").onclick = () => this.share();
    const mute = $("#btn-mute");
    const setMuteLabel = () => (mute.textContent = this.fx.muted ? "Sound off" : "Sound on");
    setMuteLabel();
    mute.onclick = () => { this.fx.setMuted(!this.fx.muted); setMuteLabel(); };

    const canvas = $<HTMLCanvasElement>("#board");
    attachDrag(canvas, {
      onStart: (x, y, type) => {
        this.fx.unlock();
        if (!this.playing()) return;
        const profile = profileFor(type);
        this.snapTol = SNAP_TOLERANCE[profile] ?? 0;
        this.overshoot = new OvershootTracker(OVERSHOOT[profile] ?? OVERSHOOT.mouse);
        this.drag = { x0: x, y0: y, x1: x, y1: y };
        this.lastPt = { x, y };
        this.updateSel();
      },
      onMove: (x, y) => { if (this.drag) this.moveTo(x, y); },
      onEnd: (x, y) => { if (!this.drag) return; this.moveTo(x, y); this.commit(); },
      onCancel: () => { this.drag = null; this.sel = { rect: null, sum: 0 }; this.overshoot.reset(); },
    });
    window.addEventListener("resize", () => this.state && this.renderer.resize(this.state));
    document.addEventListener("visibilitychange", () => {
      // Untimed games only: nothing to do. Timed games keep running (fair for daily).
    });
  }

  private renderMenu() {
    const today = todayKey();
    const done = Stats.daily(today);
    const list = $("#modes");
    list.innerHTML = "";
    for (const m of Object.values(MODES)) {
      const b = document.createElement("button");
      b.className = "mode";
      let sub = m.blurb;
      if (m.id === "daily" && done) sub = `Done today: ${done.score}/${done.total}. Tap to see result.`;
      else if (Stats.best(m.id) > 0) sub += ` Best: ${Stats.best(m.id)}`;
      b.innerHTML = `<span class="mode-name">${m.name}${m.id === "daily" ? ` <span class="tag">#${dailyNumber(today)}</span>` : ""}</span><span class="mode-sub">${sub}</span>`;
      b.onclick = () => {
        this.fx.unlock();
        if (m.id === "daily" && done) return this.showDailyResult(done.score, done.total);
        this.start(m);
      };
      list.appendChild(b);
    }
    const skins = $("#skins");
    skins.innerHTML = "";
    for (const s of SKINS) {
      const owned = canUseSkin(s, this.ent);
      const b = document.createElement("button");
      b.className = "skin" + (s.id === this.skin.id ? " active" : "") + (owned ? "" : " locked");
      b.style.setProperty("--sw-bg", s.colors.board);
      b.style.setProperty("--sw-fruit", s.colors.fruit);
      b.innerHTML = `<span class="sw"><i></i></span><span>${s.name}${owned ? "" : " 🔒"}</span>`;
      b.onclick = () => (owned ? this.setSkin(s) : this.openShop());
      skins.appendChild(b);
    }
    $("#ad-free-note").hidden = this.ads.enabled;
  }

  private setSkin(s: Skin) {
    this.skin = s;
    this.renderer.skin = s;
    try { localStorage.setItem("ag.skin", s.id); } catch { /* ignore */ }
    this.applySkinCss();
    this.renderMenu();
  }

  private applySkinCss() {
    const r = document.documentElement.style;
    const c = this.skin.colors;
    r.setProperty("--bg", c.background);
    r.setProperty("--panel", c.board);
    r.setProperty("--border", c.boardBorder);
    r.setProperty("--text", c.text);
    r.setProperty("--muted", c.textMuted);
    r.setProperty("--accent", c.accent);
    r.setProperty("--danger", c.danger);
    r.setProperty("--fruit", c.fruit);
    r.setProperty("--font", this.skin.font);
    document.querySelector('meta[name="theme-color"]')?.setAttribute("content", c.background);
  }

  // ---------- shop ----------
  private openShop() { this.renderShop(); $("#shop").hidden = false; }

  private renderShop() {
    const list = $("#products");
    list.innerHTML = "";
    for (const p of CATALOG) {
      const owned = p.grants.every((g) => this.ent.has(g));
      const row = document.createElement("div");
      row.className = "product";
      row.innerHTML = `<div><div class="mode-name">${p.name}</div><div class="mode-sub">${p.description}</div></div>`;
      const btn = document.createElement("button");
      btn.className = "primary";
      btn.textContent = owned ? "Owned" : p.priceDisplay;
      btn.disabled = owned;
      btn.onclick = async () => {
        const r = await this.payments.purchase(p);
        if (r === "completed") {
          const skinGrant = p.grants.find((g) => g.startsWith("skin:"));
          if (skinGrant) this.setSkin(getSkin(skinGrant.slice(5)));
        }
      };
      row.appendChild(btn);
      list.appendChild(row);
    }
  }

  // ---------- gameplay ----------
  private start(mode: ModeDef) {
    this.mode = mode;
    this.state = createGame(mode.build());
    this.streak = 0;
    this.lastTickSec = -1;
    this.drag = null;
    this.sel = { rect: null, sum: 0 };
    $("#hud-mode").textContent = mode.id === "daily" ? `Daily #${dailyNumber()}` : mode.name;
    $("#hud-best").textContent = Stats.best(mode.id) ? `Best ${Stats.best(mode.id)}` : "";
    $("#btn-finish").hidden = mode.build().timeLimitMs !== null;
    $("#timer").hidden = mode.build().timeLimitMs === null;
    this.show("game");
    this.renderer.resize(this.state);
    this.startPerf = performance.now();
    this.state.startedAt = Date.now();
    cancelAnimationFrame(this.raf);
    const loop = () => { this.frame(); if (this.state && this.state.endedAt === null) this.raf = requestAnimationFrame(loop); };
    this.raf = requestAnimationFrame(loop);
  }

  private now() { return performance.now() - this.startPerf; }
  private playing() { return !!this.state && !isOver(this.state, this.now()); }

  /**
   * Fast flicks can jump past a valid 10 between two pointer events, so we
   * also sample points in between (every half cell) for overshoot tracking.
   */
  private moveTo(x: number, y: number) {
    const d = this.drag!;
    const p = this.lastPt ?? { x, y };
    const step = this.renderer.layout.cell * 0.5;
    const n = Math.min(24, Math.ceil(Math.hypot(x - p.x, y - p.y) / step));
    for (let i = 1; i < n; i++) {
      d.x1 = p.x + ((x - p.x) * i) / n;
      d.y1 = p.y + ((y - p.y) * i) / n;
      this.updateSel();
    }
    d.x1 = x; d.y1 = y;
    this.lastPt = { x, y };
    this.updateSel();
  }

  private updateSel() {
    if (!this.state || !this.drag) return;
    const d = this.drag;
    this.sel = chooseSelection(this.state, this.renderer.snapCandidates(d.x0, d.y0, d.x1, d.y1, this.snapTol));
    this.overshoot.observe(this.sel, this.state.config.target, d.x1, d.y1, performance.now());
  }

  /** What would clear if released now: the selection, or a rescued overshoot. */
  private effectiveSel(): { rect: Rect | null; sum: number; snapped?: boolean } {
    if (!this.state || !this.drag) return this.sel;
    const target = this.state.config.target;
    const r = this.overshoot.rescue(this.sel, target, this.drag.x1, this.drag.y1, performance.now(), this.renderer.layout.cell);
    return r ? { rect: r, sum: target, snapped: true } : this.sel;
  }

  private commit() {
    const s = this.state;
    const rect = this.effectiveSel().rect;
    this.overshoot.reset();
    this.drag = null;
    this.sel = { rect: null, sum: 0 };
    if (!s || !rect) return;
    const t = Math.round(this.now());
    const before = s.cells.slice();
    const res = applyMove(s, { rect, t });
    if (res.ok) {
      this.streak = t - this.lastClearT < 2500 ? this.streak + 1 : 0;
      this.lastClearT = t;
      this.renderer.addPops(res.cleared, res.cleared.map((k) => before[k]), performance.now());
      this.fx.clear(res.cleared.length, this.streak);
      $("#hud-score").textContent = String(s.score);
      if (s.endedAt !== null) return this.endGame(false); // perfect clear
      if (s.config.timeLimitMs === null && !hasAnyMove(s)) return this.endGame(false);
    } else if (res.sum > 0) {
      this.renderer.invalid(performance.now());
      this.fx.miss();
    }
  }

  private frame() {
    const s = this.state;
    if (!s) return;
    const t = this.now();
    const limit = s.config.timeLimitMs;
    if (limit !== null) {
      const left = Math.max(0, limit - t);
      const bar = $("#timer-fill");
      bar.style.transform = `scaleX(${left / limit})`;
      bar.classList.toggle("low", left < 10_000);
      const sec = Math.ceil(left / 1000);
      $("#hud-time").textContent = `${Math.floor(sec / 60)}:${String(sec % 60).padStart(2, "0")}`;
      if (left < 5_000 && sec !== this.lastTickSec) { this.lastTickSec = sec; this.fx.tick(); }
      if (left <= 0) return this.endGame(false);
    } else {
      $("#hud-time").textContent = "∞";
    }
    $("#hud-score").textContent = String(s.score);
    this.renderer.draw(s, this.drag, this.effectiveSel(), performance.now());
  }

  private endGame(quit: boolean) {
    const s = this.state;
    if (!s) return;
    cancelAnimationFrame(this.raf);
    if (s.endedAt === null) s.endedAt = Math.round(this.now());
    this.drag = null;
    if (quit) { this.renderMenu(); this.show("menu"); return; }
    this.fx.end();
    const total = s.cells.length;
    const isBest = Stats.record(this.mode.id, s.score);
    if (this.mode.id === "daily") {
      Stats.saveDaily({ date: todayKey(), score: s.score, total, timeMs: s.endedAt, moves: s.moves });
      // TODO(backend): POST {config.seed, moves} -> server replays with engine.replay() and ranks it.
    }
    this.showResults(s.score, total, isBest);
  }

  private showResults(score: number, total: number, isBest: boolean) {
    $("#res-mode").textContent = this.mode.id === "daily" ? `Daily #${dailyNumber()}` : this.mode.name;
    $("#res-score").textContent = String(score);
    $("#res-total").textContent = `/ ${total}`;
    $("#res-best").hidden = !isBest;
    $("#res-perfect").hidden = score !== total;
    $("#btn-share").hidden = false;
    $("#btn-again").hidden = this.mode.id === "daily";
    this.show("results");
    this.ads.show("results_banner", $("#ad-results"));
  }

  private showDailyResult(score: number, total: number) {
    this.mode = MODES.daily;
    this.showResults(score, total, false);
  }

  private async share() {
    const total = this.state?.cells.length ?? 170;
    const score = Number($("#res-score").textContent);
    const filled = Math.round((score / total) * 10);
    const bar = "🍎".repeat(filled) + "▫️".repeat(10 - filled);
    const head = this.mode.id === "daily" ? `${GAME_NAME} Daily #${dailyNumber()}` : `${GAME_NAME} · ${this.mode.name}`;
    const text = `${head}\n${bar}\n${score}/${total}${score === total ? " PERFECT" : ""}\n${location.origin === "null" ? "" : location.origin}`;
    if (navigator.share) {
      try { await navigator.share({ text }); return; }
      catch (e) { if ((e as Error)?.name === "AbortError") return; /* blocked: fall through */ }
    }
    try { await navigator.clipboard.writeText(text); this.toast("Copied to clipboard"); }
    catch { this.toast("Couldn't copy result"); }
  }

  private toast(msg: string) {
    const t = $("#toast");
    t.textContent = msg;
    t.hidden = false;
    setTimeout(() => (t.hidden = true), 1600);
  }
}
