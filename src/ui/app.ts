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
import { Music } from "./music";
import { ReplayScreen } from "./replayScreen";
import { LocalReplays } from "../replay/store";
import { decodeReplay, type Replay } from "../replay/format";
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
  private music = new Music();
  private lastResult = { score: 0, total: 170 };
  private lastReplay: Replay | null = null;
  private dragStartT = 0;
  private replays!: ReplayScreen;

  constructor() {
    let saved = "orchard";
    try { saved = localStorage.getItem("ag.skin") ?? saved; } catch { /* ignore */ }
    const s = getSkin(saved);
    this.skin = canUseSkin(s, this.ent) ? s : SKINS[0];
    this.renderer = new CanvasRenderer($<HTMLCanvasElement>("#board"), this.skin);
    this.applySkinCss();
    this.ent.onChange(() => { this.renderMenu(); this.renderShop(); });
    this.replays = new ReplayScreen(this.skin, this.fx, (m) => this.toast(m));
    this.bind();
    this.spawnLeaves();
    this.renderMenu();
    this.show("menu");
    // Shared replay link? (#replay=<code>)
    const m = location.hash.match(/^#replay=(.+)$/);
    if (m) {
      const r = decodeReplay(m[1]);
      history.replaceState(null, "", location.pathname + location.search);
      if (r) { this.openReplay(r); return; }
      this.toast("That replay link looks broken");
    }
    let seen = false;
    try { seen = localStorage.getItem("ag.seenHow") === "1"; } catch { /* ignore */ }
    if (!seen) this.openInfo("how");
  }

  // ---------- screens ----------
  private show(id: "menu" | "game" | "results" | "replay") {
    for (const s of ["menu", "game", "results", "replay"]) $(`#${s}`).hidden = s !== id;
    this.music.setMood(id === "game" ? "game" : "menu");
    window.scrollTo(0, 0);
  }

  /** First tap anywhere unlocks audio (browser autoplay rules). */
  private unlockAudio() {
    const ac = this.fx.unlock();
    this.music.unlock(ac);
  }

  private bind() {
    startPointerDetection();
    document.title = GAME_NAME;
    $("#title").textContent = GAME_NAME;
    document.addEventListener("pointerdown", () => this.unlockAudio(), { once: false, passive: true });

    $("#btn-daily").onclick = () => {
      const done = Stats.daily(todayKey());
      if (done) return this.showDailyResult(done.score, done.total);
      this.start(MODES.daily);
    };
    $("#btn-done-share").onclick = () => {
      const done = Stats.daily(todayKey());
      if (done) this.share(done.score, done.total, MODES.daily);
    };
    $("#btn-quit").onclick = () => this.endGame(true);
    $("#btn-finish").onclick = () => this.endGame(false);
    $("#btn-again").onclick = () => { this.ads.show("between_rounds"); this.start(this.mode); };
    $("#btn-menu").onclick = () => { this.renderMenu(); this.show("menu"); };
    $("#btn-shop").onclick = () => this.openShop();
    $("#btn-shop-close").onclick = () => ($("#shop").hidden = true);
    document.querySelectorAll<HTMLElement>("[data-info]").forEach((b) => (b.onclick = () => this.openInfo(b.dataset.info!)));
    document.querySelectorAll<HTMLElement>("#info [data-tab]").forEach((b) => (b.onclick = () => this.openInfo(b.dataset.tab!)));
    const closeInfo = () => { $("#info").hidden = true; try { localStorage.setItem("ag.seenHow", "1"); } catch { /* ignore */ } };
    $("#btn-info-close").onclick = closeInfo;
    document.querySelectorAll<HTMLElement>("#info [data-close]").forEach((b) => (b.onclick = closeInfo));
    $("#info").addEventListener("click", (e) => { if (e.target === $("#info")) closeInfo(); });
    $("#shop").addEventListener("click", (e) => { if (e.target === $("#shop")) $("#shop").hidden = true; });
    document.addEventListener("keydown", (e) => { if (e.key === "Escape") { closeInfo(); $("#shop").hidden = true; } });
    $("#btn-watch").onclick = () => this.lastReplay && this.openReplay(this.lastReplay, () => this.show("results"));
    $("#btn-done-replay").onclick = () => { const r = this.todaysDailyReplay(); if (r) this.openReplay(r); };
    $("#btn-share").onclick = () => this.share(this.lastResult.score, this.lastResult.total, this.mode);

    const music = $("#btn-music"), sound = $("#btn-sound");
    const paint = () => {
      music.innerHTML = ICON_MUSIC; music.classList.toggle("off", !this.music.enabled);
      music.setAttribute("aria-pressed", String(this.music.enabled));
      sound.innerHTML = this.fx.muted ? ICON_SOUND_OFF : ICON_SOUND_ON; sound.classList.toggle("off", this.fx.muted);
      sound.setAttribute("aria-pressed", String(!this.fx.muted));
    };
    paint();
    music.onclick = () => { this.unlockAudio(); this.music.setEnabled(!this.music.enabled); paint(); };
    sound.onclick = () => { this.fx.setMuted(!this.fx.muted); paint(); };

    const canvas = $<HTMLCanvasElement>("#board");
    attachDrag(canvas, {
      onStart: (x, y, type) => {
        this.unlockAudio();
        if (!this.playing()) return;
        const profile = profileFor(type);
        this.snapTol = SNAP_TOLERANCE[profile] ?? 0;
        this.overshoot = new OvershootTracker(OVERSHOOT[profile] ?? OVERSHOOT.mouse);
        this.drag = { x0: x, y0: y, x1: x, y1: y };
        this.dragStartT = Math.round(this.now());
        this.lastPt = { x, y };
        this.updateSel();
      },
      onMove: (x, y) => { if (this.drag) this.moveTo(x, y); },
      onEnd: (x, y) => { if (!this.drag) return; this.moveTo(x, y); this.commit(); },
      onCancel: () => { this.drag = null; this.sel = { rect: null, sum: 0 }; this.overshoot.reset(); },
    });
    window.addEventListener("resize", () => this.state && this.renderer.resize(this.state));
    setInterval(() => { if (!$("#menu").hidden) this.renderCountdown(); }, 30_000);
  }

  private spawnLeaves() {
    const box = $("#leaves");
    box.innerHTML = Array.from({ length: 9 }, (_, i) => {
      const left = (i * 11 + Math.random() * 8).toFixed(1);
      const dur = (14 + Math.random() * 10).toFixed(1);
      const delay = (-Math.random() * 20).toFixed(1);
      const dx = Math.round(Math.random() * 160 - 80);
      const rot = Math.round(Math.random() * 720 - 360);
      return `<i style="left:${left}%;animation-duration:${dur}s;animation-delay:${delay}s;--dx:${dx}px;--rot:${rot}deg"></i>`;
    }).join("");
  }

  private renderMenu() {
    const today = todayKey();
    const done = Stats.daily(today);
    const n = dailyNumber(today);
    const dateText = new Date(today + "T12:00:00").toLocaleDateString(undefined, { month: "short", day: "numeric" });
    $("#date-stamp").textContent = `Daily #${n} · ${dateText}`;

    // Main call to action: today's board, or today's result if already played
    const cta = $("#btn-daily");
    cta.classList.toggle("played", !!done);
    $("#cta-label").textContent = done ? "See today's result" : "Play today's board";
    $("#cta-sub").textContent = done ? "" : "2 minutes · same board for everyone · one try";
    $("#daily-done").hidden = !done;
    if (done) {
      $("#done-score").textContent = String(done.score);
      $("#done-tier").textContent = tierFor(done.score, done.total);
      this.renderCountdown();
    }

    const streak = Stats.streak(today);
    const sEl = $("#stat-streak");
    sEl.textContent = String(streak);
    sEl.classList.toggle("hot", streak >= 2);
    const best = Stats.bestDaily();
    $("#stat-best").textContent = best === null ? "–" : String(best);
    $("#stat-played").textContent = String(Stats.played());

    // Secondary modes
    $("#modes").innerHTML = "";
    for (const m of Object.values(MODES)) {
      if (m.id === "daily") continue;
      const b = document.createElement("button");
      b.className = "mode";
      const best = Stats.best(m.id);
      const look = MODE_LOOK[m.id] ?? MODE_LOOK.classic;
      b.innerHTML = `<span class="label"><span class="mode-icon">${look.icon}</span><span class="mode-name"></span><span class="mode-sub"></span>${best ? `<span class="mode-best">Best ${best}</span>` : ""}</span><span class="mode-tag">${look.tag}</span>`;
      (b.querySelector(".mode-name") as HTMLElement).textContent = m.name;
      (b.querySelector(".mode-sub") as HTMLElement).textContent = m.blurb;
      b.onclick = () => this.start(m);
      $("#modes").appendChild(b);
    }

    // Skins
    const skins = $("#skins");
    skins.innerHTML = "";
    for (const s of SKINS) {
      const owned = canUseSkin(s, this.ent);
      const b = document.createElement("button");
      b.className = "skin" + (s.id === this.skin.id ? " active" : "");
      b.style.setProperty("--sw-bg", s.colors.board);
      b.style.setProperty("--sw-fruit", s.colors.fruit);
      b.style.setProperty("--sw-frame", s.colors.frame);
      b.innerHTML = `<span class="sw"><i></i></span><span>${s.name}</span>${owned ? "" : `<span class="lock">Unlock</span>`}`;
      b.onclick = () => (owned ? this.setSkin(s) : this.openShop());
      skins.appendChild(b);
    }
    $("#ad-free-note").hidden = this.ads.enabled;
  }

  private renderCountdown() {
    const now = new Date();
    const next = new Date(now); next.setHours(24, 0, 0, 0);
    const mins = Math.max(0, Math.round((next.getTime() - now.getTime()) / 60000));
    const text = `Next board in ${Math.floor(mins / 60)}h ${mins % 60}m`;
    $("#next-daily").textContent = text;
    return text;
  }

  private setSkin(s: Skin) {
    this.skin = s;
    this.renderer.skin = s;
    this.replays.setSkin(s);
    try { localStorage.setItem("ag.skin", s.id); } catch { /* ignore */ }
    this.applySkinCss();
    this.renderMenu();
  }

  private applySkinCss() {
    const r = document.documentElement.style;
    const c = this.skin.colors;
    const vars: Record<string, string> = {
      "--bg": c.background, "--bg-deep": c.fieldDeep, "--text": c.text, "--muted": c.textMuted,
      "--card": c.card, "--card-text": c.cardText, "--card-muted": c.cardMuted,
      "--cta": c.cta, "--cta-text": c.ctaText, "--gold": c.gold, "--danger": c.danger,
      "--fruit": c.fruit, "--leaf": c.fruitLeaf, "--stem": c.stem, "--frame": c.frame, "--frame-dark": c.frameDark,
      "--font": this.skin.font,
    };
    for (const [k, v] of Object.entries(vars)) r.setProperty(k, v);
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
      row.innerHTML = `<div><div class="mode-name"></div><div class="mode-sub"></div></div>`;
      (row.querySelector(".mode-name") as HTMLElement).textContent = p.name;
      (row.querySelector(".mode-sub") as HTMLElement).textContent = p.description;
      const btn = document.createElement("button");
      btn.className = "pill";
      btn.textContent = owned ? "Owned" : p.priceDisplay;
      btn.disabled = owned;
      btn.onclick = async () => {
        const r = await this.payments.purchase(p);
        if (r === "completed") {
          const skinGrant = p.grants.find((g) => g.startsWith("skin:"));
          if (skinGrant) this.setSkin(getSkin(skinGrant.slice(5)));
          this.toast("Unlocked. Enjoy!");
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
    const timed = this.state.config.timeLimitMs !== null;
    $("#btn-finish").hidden = timed;
    $("#timer").hidden = !timed;
    $(".hud-time").classList.remove("low");
    $("#hud-score").textContent = "0";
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
    const res = applyMove(s, { rect, t, s: Math.min(this.dragStartT, t) });
    if (res.ok) {
      this.streak = t - this.lastClearT < 2500 ? this.streak + 1 : 0;
      this.lastClearT = t;
      const nowP = performance.now();
      this.renderer.addPops(res.cleared, res.cleared.map((k) => before[k]), nowP);
      this.renderer.addFloat(`+${res.cleared.length}`, res.cleared, s.config.cols, nowP, res.cleared.length >= 4);
      this.fx.clear(res.cleared.length, this.streak);
      if (res.cleared.length >= 5) this.combo(`${res.cleared.length}-apple clear!`);
      else if (this.streak >= 2 && this.streak % 2 === 0) this.combo(`Combo ×${this.streak + 1}`);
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
      $(".hud-time").classList.toggle("low", left < 10_000);
      this.music.setIntensity(left < 20_000 ? 1 - left / 20_000 : 0);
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
    const prevBest = Stats.best(this.mode.id);
    const isBest = Stats.record(this.mode.id, s.score);
    this.lastReplay = {
      v: 1, mode: this.mode.id, config: s.config, moves: s.moves.slice(), score: s.score, durationMs: s.endedAt,
      ...(this.mode.id === "daily" ? { date: todayKey() } : {}),
    };
    LocalReplays.record(this.lastReplay);
    if (this.mode.id === "daily") {
      Stats.saveDaily({ date: todayKey(), score: s.score, total, timeMs: s.endedAt, moves: s.moves });
      // TODO(backend): POST {config.seed, moves} -> server replays with engine.replay() and ranks it.
    }
    this.showResults(s.score, total, isBest, prevBest);
  }

  private showResults(score: number, total: number, isBest: boolean, prevBest = 0) {
    this.lastResult = { score, total };
    const daily = this.mode.id === "daily";
    $("#res-mode").textContent = daily ? `Daily #${dailyNumber()}` : this.mode.name;
    $("#res-tier").textContent = tierFor(score, total);
    $("#res-total").textContent = `/${total}`;
    $("#res-perfect").hidden = score !== total;
    $("#res-best").hidden = !isBest || score === total;
    $("#res-prev").textContent = isBest && prevBest > 0 ? `Previous best ${prevBest}` : (!isBest && Stats.best(this.mode.id) ? `Best ${Stats.best(this.mode.id)}` : "");
    $("#res-preview").textContent = shareText(score, total, this.mode, false);
    $("#btn-again").hidden = daily;
    $("#btn-watch").hidden = !this.lastReplay || this.lastReplay.moves.length === 0;
    $("#res-next").textContent = daily ? `${this.renderCountdown()}. Come back tomorrow.` : "";
    this.show("results");
    // Count up the score and fill the meter
    const el = $("#res-score"), meter = $("#res-meter");
    meter.style.width = "0";
    requestAnimationFrame(() => (meter.style.width = `${(score / total) * 100}%`));
    const t0 = performance.now(), dur = 900;
    const step = () => {
      const k = Math.min(1, (performance.now() - t0) / dur);
      el.textContent = String(Math.round(score * (1 - Math.pow(1 - k, 3))));
      if (k < 1) requestAnimationFrame(step);
    };
    step();
    this.ads.show("results_banner", $("#ad-results"));
  }

  private showDailyResult(score: number, total: number) {
    this.mode = MODES.daily;
    this.lastReplay = this.todaysDailyReplay();
    this.showResults(score, total, false);
  }

  /** Today's daily run, rebuilt from the saved result (works for runs saved before replays existed). */
  private todaysDailyReplay(): Replay | null {
    const today = todayKey();
    const d = Stats.daily(today);
    if (!d) return null;
    return { v: 1, mode: "daily", date: today, config: MODES.daily.build({ date: today }), moves: d.moves, score: d.score, durationMs: d.timeMs };
  }

  private openReplay(r: Replay, back: () => void = () => { this.renderMenu(); this.show("menu"); }) {
    const title = r.mode === "daily" ? `Daily #${r.date ? dailyNumber(r.date) : ""}` : (MODES[r.mode]?.name ?? "Replay");
    this.show("replay");
    this.replays.open(r, title, back);
  }

  private openInfo(page: string) {
    $("#info").hidden = false;
    document.querySelectorAll<HTMLElement>("#info [data-page]").forEach((p) => (p.hidden = p.dataset.page !== page));
    document.querySelectorAll<HTMLElement>("#info [data-tab]").forEach((t) => t.setAttribute("aria-selected", String(t.dataset.tab === page)));
  }

  private async share(score: number, total: number, mode: ModeDef) {
    const text = shareText(score, total, mode, true);
    if (navigator.share) {
      try { await navigator.share({ text }); return; }
      catch (e) { if ((e as Error)?.name === "AbortError") return; /* blocked: fall through */ }
    }
    try { await navigator.clipboard.writeText(text); this.toast("Result copied. Paste it anywhere!"); }
    catch { this.toast("Couldn't copy result"); }
  }

  private combo(text: string) {
    const c = $("#combo");
    c.textContent = text;
    c.classList.remove("show");
    void c.offsetWidth; // restart animation
    c.classList.add("show");
  }

  private toast(msg: string) {
    const t = $("#toast");
    t.textContent = msg;
    t.hidden = false;
    setTimeout(() => (t.hidden = true), 1600);
  }
}

const TIERS: [number, string][] = [
  [170, "Perfect crate!"], [160, "Golden bough"], [140, "Master grower"], [120, "Orchard keeper"],
  [90, "Harvester"], [60, "Apple picker"], [0, "Windfall"],
];
function tierFor(score: number, total: number): string {
  const s = Math.round((score / total) * 170);
  return TIERS.find(([min]) => s >= min)![1];
}

function shareText(score: number, total: number, mode: ModeDef, withLink: boolean): string {
  const filled = Math.round((score / total) * 10);
  const bar = "🍎".repeat(filled) + "⬜".repeat(10 - filled);
  const head = mode.id === "daily" ? `${GAME_NAME} #${dailyNumber()}` : `${GAME_NAME} · ${mode.name}`;
  const link = withLink && location.protocol.startsWith("http") ? `\n${location.host}` : "";
  return `${head}: ${score}/${total}\n${bar}\n${tierFor(score, total)}${link}`;
}

const ICON_MUSIC = `<svg viewBox="0 0 24 24" fill="none"><path d="M9 18V6l10-2v12" stroke="currentColor" stroke-width="2.2" stroke-linejoin="round"/><circle cx="6.5" cy="18" r="2.6" fill="currentColor"/><circle cx="16.5" cy="16" r="2.6" fill="currentColor"/></svg>`;
const ICON_SOUND_ON = `<svg viewBox="0 0 24 24" fill="none"><path d="M4 9h4l5-4v14l-5-4H4z" fill="currentColor"/><path d="M16 8.5a5 5 0 010 7M18.5 6a8.5 8.5 0 010 12" stroke="currentColor" stroke-width="2" stroke-linecap="round"/></svg>`;
const ICON_SOUND_OFF = `<svg viewBox="0 0 24 24" fill="none"><path d="M4 9h4l5-4v14l-5-4H4z" fill="currentColor"/><path d="M16.5 9.5l5 5M21.5 9.5l-5 5" stroke="currentColor" stroke-width="2" stroke-linecap="round"/></svg>`;

const MODE_LOOK: Record<string, { icon: string; tag: string }> = {
  classic: { tag: "2:00", icon: `<svg viewBox="0 0 24 24" fill="none"><circle cx="12" cy="13" r="8" stroke="currentColor" stroke-width="2.4"/><path d="M12 9v4l3 2M9 2h6" stroke="currentColor" stroke-width="2.4" stroke-linecap="round"/></svg>` },
  blitz: { tag: "1:00", icon: `<svg viewBox="0 0 24 24"><path d="M13 2L4 14h7l-1 8 9-12h-7z" fill="currentColor"/></svg>` },
  zen: { tag: "∞", icon: `<svg viewBox="0 0 24 24" fill="none"><path d="M5 19C5 10 11 5 20 4c-1 9-6 15-15 15z" fill="currentColor"/><path d="M5 19l8-8" stroke="var(--card)" stroke-width="1.8" stroke-linecap="round"/></svg>` },
};
