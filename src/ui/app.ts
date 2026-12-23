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
import { AdSenseNetwork } from "../ads/adsense";
import { Feedback, MAX_STREAK } from "./feedback";
import { Stats } from "./stats";
import { Music } from "./music";
import { shareOrCopy } from "./share";
import { Online } from "./online";
import { Api, ping, serverAvailable } from "../net/api";
import { getPlayer } from "../net/identity";
import { encodeReplay } from "../replay/format";
import type { GameConfig } from "../core/types";
import type { LeaderboardResponse, ServerMsg } from "../net/protocol";
import { ReplayScreen } from "./replayScreen";
import { LocalReplays } from "../replay/store";
import { parseReplay, verifyReplay, type Replay } from "../replay/format";
import { ensureBoard, prefetchBoard } from "../core/boardStore";
import { GAME_NAME, OVERSHOOT, SNAP_TOLERANCE } from "../config";
import { OvershootTracker } from "../input/overshoot";
import { profileFor, startPointerDetection } from "../input/device";
import { chooseSelection } from "../input/snap";

/** Crates (skins) + shop UI. Off for now: monetization is ads only. The skin/entitlement code stays in place. */
const SHOP_ENABLED = false;

const $ = <T extends HTMLElement = HTMLElement>(sel: string) => document.querySelector(sel) as T;

export class App {
  private ent = new LocalEntitlements();
  private payments: PaymentProvider = new DevPaymentProvider(this.ent);
  private ads = new AdService(this.ent, new AdSenseNetwork());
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
  /** A replay of today's daily after the official run: fun, but it never counts. */
  private practice = false;
  private dragStartT = 0;
  private replays!: ReplayScreen;
  private online!: Online;
  private versus: { oppName: string; me: number; opp: number; result: Extract<ServerMsg, { t: "end" }> | null; myId: string } | null = null;

  constructor() {
    let saved = "orchard";
    try { saved = localStorage.getItem("ag.skin") ?? saved; } catch { /* ignore */ }
    const s = getSkin(saved);
    // While the shop is hidden (ads-only monetization), everyone plays on the default crate.
    this.skin = SHOP_ENABLED && canUseSkin(s, this.ent) ? s : SKINS[0];
    this.renderer = new CanvasRenderer($<HTMLCanvasElement>("#board"), this.skin);
    this.applySkinCss();
    this.ent.onChange(() => { this.renderMenu(); this.renderShop(); });
    this.replays = new ReplayScreen(this.skin, this.fx, (m) => this.toast(m));
    this.online = new Online({
      show: (sc) => this.show(sc),
      toast: (m) => this.toast(m),
      startOnlineGame: (c, ms, n) => this.startOnline(c, ms, n),
      onlineScore: (me, opp) => this.onlineScore(me, opp),
      onlineEnd: (m, id) => this.onlineEnd(m, id),
      backToMenu: () => { this.versus = null; this.renderMenu(); this.show("menu"); },
    });
    void this.online.init();
    this.bind();
    this.spawnLeaves();
    this.renderMenu();
    this.show("menu");
    prefetchBoard(MODES.daily.build()); // today's board, so "Play" starts instantly
    // Shared replay link? (#replay=<code>)
    const m = location.hash.match(/^#replay=(.+)$/);
    if (m) {
      history.replaceState(null, "", location.pathname + location.search);
      void this.loadReplay(m[1], null).then((r) => r ? this.openReplay(r) : this.toast("That replay link looks broken"));
      return;
    }
    let seen = false;
    try { seen = localStorage.getItem("ag.seenHow") === "1"; } catch { /* ignore */ }
    if (!seen) this.openInfo("how");
  }

  // ---------- screens ----------
  private show(id: "menu" | "game" | "results" | "replay" | "lobby") {
    if (id !== "results") this.ads.hide("results_banner");
    for (const s of ["menu", "game", "results", "replay", "lobby"]) $(`#${s}`).hidden = s !== id;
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
    $("#btn-quit").onclick = () => { if (this.versus) { this.versus = null; this.online.leave(); } this.endGame(true); };
    $("#btn-finish").onclick = () => this.endGame(false);
    $("#btn-again").onclick = () => {
      this.ads.show("between_rounds");
      if (this.mode.id === "daily") return this.startDailyPractice();
      this.start(this.mode);
    };
    $("#btn-done-again").onclick = () => this.startDailyPractice();
    $("#btn-next-classic").onclick = () => { this.ads.show("between_rounds"); void this.start(MODES.classic); };
    $("#btn-lb-all").onclick = () => this.openLeaderboard();
    // Tapping the score on the result card opens the full result screen.
    $(".done-score").onclick = () => { const d = Stats.daily(todayKey()); if (d) this.showDailyResult(d.score, d.total); };
    $("#btn-menu").onclick = () => { if (this.online.inRoom) this.online.leave(); else { this.renderMenu(); this.show("menu"); } };
    $("#btn-rematch").onclick = () => this.online.rematch();
    $("#btn-leaderboard").onclick = () => this.openLeaderboard();
    $("#btn-done-board").onclick = () => this.openLeaderboard();
    $("#btn-board-close").onclick = () => ($("#boardbox").hidden = true);
    $("#boardbox").addEventListener("click", (e) => { if (e.target === $("#boardbox")) $("#boardbox").hidden = true; });
    $("#btn-shop").onclick = () => this.openShop();
    $("#btn-shop-close").onclick = () => ($("#shop").hidden = true);
    document.querySelectorAll<HTMLElement>("[data-info]").forEach((b) => (b.onclick = (e) => { e.preventDefault(); this.openInfo(b.dataset.info!); }));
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
    // Keep the home leaderboard fresh while someone sits on the menu.
    setInterval(() => { if (!$("#menu").hidden && !document.hidden) void this.loadHomeLeaderboard(); }, 60_000);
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
    cta.hidden = !!done; // once played, the result card below takes its place
    $("#cta-label").textContent = done ? "See today's result" : "Play today's board";
    $("#cta-sub").textContent = done ? "" : "2 minutes · same board for everyone · one try";
    $("#daily-done").hidden = !done;
    if (done) {
      $("#done-score").textContent = String(done.score);
      $("#done-tier").textContent = tierFor(done.score, done.total);
      this.renderCountdown();
      void serverAvailable().then((ok) => {
        const b = $("#btn-done-board");
        b.hidden = !ok;
        if (!ok) return;
        b.textContent = "Leaderboard";
        Api.dailyTop(today, getPlayer().id).then((d) => { if (d.you) b.textContent = `#${d.you.rank} of ${d.total} · Leaderboard`; }).catch(() => {});
      });
    }

    void this.loadHomeLeaderboard();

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
  private async startDailyPractice() {
    await this.start(MODES.daily, undefined, 0, true);
    $("#hud-mode").textContent = `Daily #${dailyNumber()} · practice`;
  }

  private async start(mode: ModeDef, config?: GameConfig, startsIn = 0, practice = false) {
    const cfg = config ?? mode.build();
    const startAt = performance.now() + startsIn; // keep online countdowns in sync even if loading takes a moment
    try { await ensureBoard(cfg); }
    catch { this.toast("Couldn't load that board. Check your connection and try again."); return; }
    startsIn = Math.max(0, startAt - performance.now());
    ping("start", mode.id === "daily" && practice ? "daily-practice" : (this.versus ? "versus" : mode.id), getPlayer().id);
    this.mode = mode;
    this.practice = practice;
    if (!config) this.versus = null;
    this.state = createGame(cfg);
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
    this.startPerf = performance.now() + startsIn; // online games start after a synced countdown
    this.state.startedAt = Date.now() + startsIn;
    $("#versus").hidden = !this.versus;
    $("#countdown").hidden = true;
    if (this.versus) { $("#vs-opp-name").textContent = this.versus.oppName; this.paintVersus(); }
    cancelAnimationFrame(this.raf);
    const loop = () => { this.frame(); if (this.state && this.state.endedAt === null) this.raf = requestAnimationFrame(loop); };
    this.raf = requestAnimationFrame(loop);
  }

  private now() { return performance.now() - this.startPerf; }
  private playing() { return !!this.state && this.now() >= 0 && !isOver(this.state, this.now()); }

  // ---------- online 1v1 ----------
  private startOnline(config: GameConfig, startsIn: number, oppName: string) {
    this.versus = { oppName, me: 0, opp: 0, result: null, myId: getPlayer().id };
    this.start(ONLINE_MODE, config, Math.max(0, startsIn));
  }

  private onlineScore(me: number | null, opp: number | null) {
    if (!this.versus) return;
    if (me !== null) this.versus.me = me;
    if (opp !== null) this.versus.opp = opp;
    this.paintVersus();
  }

  private paintVersus() {
    const v = this.versus!, total = this.state?.cells.length ?? 170;
    const mine = Math.max(v.me, this.state?.score ?? 0);
    $("#vs-you").style.width = `${(mine / total) * 100}%`;
    $("#vs-opp").style.width = `${(v.opp / total) * 100}%`;
    $("#vs-you-n").textContent = String(mine);
    $("#vs-opp-n").textContent = String(v.opp);
  }

  private onlineEnd(msg: Extract<ServerMsg, { t: "end" }>, myId: string) {
    if (!this.versus) return;
    this.versus.result = msg;
    this.versus.myId = myId;
    if (this.state && this.state.endedAt === null) this.endGame(false);
    else this.showResults(this.state?.score ?? 0, this.state?.cells.length ?? 170, false);
  }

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
      if (this.streak === MAX_STREAK) { this.fx.onFire(); this.renderer.setFire(nowP, 4000); this.combo("On fire!"); }
      else if (this.streak > MAX_STREAK) this.renderer.setFire(nowP, 3000); // keep it burning while the streak lasts
      if (res.cleared.length >= 5) this.combo(`${res.cleared.length}-apple clear!`);
      else if (this.streak >= 2 && this.streak % 2 === 0 && this.streak < MAX_STREAK) this.combo(`Combo ×${this.streak + 1}`);
      $("#hud-score").textContent = String(s.score);
      if (this.versus) {
        this.online.room?.send({ t: "move", move: s.moves[s.moves.length - 1] });
        this.paintVersus();
        if (s.endedAt !== null) return; // perfect clear: the server announces the result
      }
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
    const cd = $("#countdown");
    if (t < 0) {
      const n = String(Math.ceil(-t / 1000));
      if (cd.hidden || cd.textContent !== n) { cd.hidden = false; cd.innerHTML = `<span>${n}</span>`; this.fx.tick(); }
    } else if (!cd.hidden) { cd.hidden = true; this.combo("Go!"); }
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
      if (left <= 0 && !this.versus) return this.endGame(false);
      if (left <= 0 && this.versus && !this.versus.result && $("#combo").textContent !== "Time! Waiting for result…") this.combo("Time! Waiting for result…");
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
    const counts = !this.versus && !this.practice; // practice runs of the daily never count
    const isBest = counts ? Stats.record(this.mode.id, s.score) : false;
    this.lastReplay = {
      v: 1, mode: this.mode.id, config: s.config, moves: s.moves.slice(), score: s.score, durationMs: s.endedAt,
      ...(this.mode.id === "daily" ? { date: todayKey() } : {}),
    };
    if (!this.practice) LocalReplays.record(this.lastReplay);
    if (this.mode.id === "daily" && !this.practice) {
      Stats.saveDaily({ date: todayKey(), score: s.score, total, timeMs: s.endedAt, moves: s.moves });
      void this.submitDaily(this.lastReplay);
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
    $("#res-preview").hidden = !!this.versus;
    const v = this.versus?.result ? this.versus : null;
    const official = daily ? Stats.daily(todayKey()) : null;
    // What to do next comes first. After a daily (official or practice): a fresh Classic board,
    // or the same board again with nothing at stake. After Classic/Zen: just go again.
    $("#res-next-up").hidden = !!this.versus;
    $("#btn-next-classic").hidden = !daily;
    $("#btn-again").className = daily ? "cta small alt" : "cta small";
    $("#btn-again").textContent = daily ? (this.practice ? "Practice this board again" : "Practice this board") : "Play again";
    $("#res-next-label").textContent = daily ? "Keep playing" : "One more?";
    $("#res-next-note").hidden = !daily;
    $("#res-next-note").textContent = "Practice runs don't change your score or streak.";
    $("#btn-rematch").hidden = !v;
    $("#btn-leaderboard").hidden = !daily;
    $("#res-rank").hidden = !daily || !$("#res-rank").textContent;
    $("#res-versus").hidden = !v;
    if (v?.result) {
      const r = v.result;
      $("#res-mode").textContent = `1v1 vs ${v.oppName}`;
      $("#res-tier").textContent = r.winner === null ? "It's a draw" : r.winner === v.myId ? "You win!" : "You lost";
      $("#res-versus").innerHTML = "";
      for (const p of r.results) {
        const row = document.createElement("div");
        if (p.id === r.winner) row.className = "win";
        const n = document.createElement("span"); n.textContent = p.id === v.myId ? `${p.name} (you)` : p.name;
        const sc = document.createElement("b"); sc.textContent = String(p.score);
        row.append(n, sc);
        $("#res-versus").appendChild(row);
      }
      if (r.reason === "cleared") $("#res-prev").textContent = "Board cleared!";
    }
    $("#btn-watch").hidden = !this.lastReplay || this.lastReplay.moves.length === 0;
    $("#res-next").textContent = daily ? `${this.renderCountdown()}.` : "";
    if (this.practice) {
      $("#res-mode").textContent = `Daily #${dailyNumber()} · practice`;
      $("#res-prev").textContent = official ? `Practice only. Your official score is ${official.score}.` : "Practice only.";
      $("#res-rank").hidden = true;
      $("#res-preview").hidden = true;
      $("#btn-share").hidden = true;
    } else {
      $("#btn-share").hidden = false;
    }
    $("#btn-share").textContent = daily && !this.practice ? "Share result" : "Share";
    $("#btn-share").className = daily ? "pill accent" : "pill"; // only the daily result is worth pushing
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
    this.practice = false;
    this.versus = null;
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

  /** Decode a replay code, load its board, then verify it with the engine. */
  private async loadReplay(code: string, player: string | null): Promise<Replay | null> {
    const r = parseReplay(code);
    if (!r) return null;
    try { await ensureBoard(r.config); } catch { return null; }
    try { if (!verifyReplay(r)) return null; } catch { return null; }
    return player ? { ...r, player } : r;
  }

  private async openReplay(r: Replay, back: () => void = () => { this.renderMenu(); this.show("menu"); }) {
    try { await ensureBoard(r.config); } catch { this.toast("Couldn't load that board"); return; }
    const title = r.mode === "daily" ? `Daily #${r.date ? dailyNumber(r.date) : ""}` : (MODES[r.mode]?.name ?? "Replay");
    this.show("replay");
    this.replays.open(r, title, back);
  }

  /** Send today's run to the leaderboard (asks for a name the first time; skipping posts as "Player"). */
  private async submitDaily(r: Replay) {
    $("#res-rank").textContent = ""; $("#res-rank").hidden = true;
    if (!(await serverAvailable())) return;
    const send = async () => {
      try {
        const res = await Api.submitDaily(r.date!, getPlayer(), encodeReplay(r));
        if (res.ok && res.rank) {
          $("#res-rank").textContent = `You're #${res.rank} of ${res.total} today`;
          if (!$("#results").hidden && this.mode.id === "daily") $("#res-rank").hidden = false;
        }
      } catch { /* offline: the result is still saved on this device */ }
    };
    if (getPlayer().named) return send();
    this.online.askName(() => void send(), true);
  }

  /** Top scores for today, always on the home screen. Hidden when there's no server (previews). */
  private async loadHomeLeaderboard() {
    const date = todayKey();
    const sec = $("#home-lb");
    if (!(await serverAvailable())) { sec.hidden = true; return; }
    sec.hidden = false;
    $("#lb-title").textContent = `Daily #${dailyNumber(date)} top scores`;
    const list = $("#lb-list");
    if (!list.children.length) $("#lb-status").textContent = "Loading…";
    try {
      const data = await Api.dailyTop(date, getPlayer().id);
      if (date !== todayKey()) return; // day rolled over mid-request
      const locked = !Stats.daily(date);
      $("#lb-status").textContent = !data.total ? "No runs yet today. Be the first!"
        : locked ? "Replays unlock after you play today's board." : "";
      $("#btn-lb-all").hidden = data.total <= 5;
      this.renderBoardRows(list, data, date, { limit: 5, locked });
    } catch {
      if (!list.children.length) $("#lb-status").textContent = "Couldn't load today's scores.";
    }
  }

  /** Leaderboard rows (rank, name, score, time, Watch). Replays stay locked until you've played today's
   * board yourself, so nobody can study the top run before their one official try. */
  private renderBoardRows(list: HTMLElement, data: LeaderboardResponse, date: string, opts: { limit?: number; locked: boolean }) {
    list.innerHTML = "";
    const rows = data.entries.slice(0, opts.limit ?? data.entries.length);
    if (data.you && !rows.some((e) => e.you)) rows.push(data.you);
    for (const e of rows) {
      const li = document.createElement("li");
      if (e.you) li.className = "you";
      li.innerHTML = `<span class="rk">${e.rank}</span><span class="nm"></span><span class="sc">${e.score}</span><span class="tm">${fmtTime(Math.min(e.timeMs, MODES.daily.build().timeLimitMs ?? e.timeMs))}</span>`;
      (li.querySelector(".nm") as HTMLElement).textContent = e.you ? `${e.name} (you)` : e.name;
      const watch = document.createElement("button");
      if (opts.locked) {
        watch.className = "pill locked";
        watch.innerHTML = ICON_LOCK;
        watch.setAttribute("aria-label", "Play today's board to unlock replays");
        watch.title = "Play today's board to unlock replays";
        watch.onclick = () => this.toast("Play today's board first to unlock replays");
      } else {
        watch.className = "pill"; watch.textContent = "Watch";
        watch.onclick = async () => {
          try {
            const { name, replay } = await Api.dailyReplay(date, e.replayId);
            const r = await this.loadReplay(replay, name);
            if (!r) return this.toast("That replay couldn't be verified");
            $("#boardbox").hidden = true;
            void this.openReplay(r, () => { this.renderMenu(); this.show("menu"); });
          } catch { this.toast("Couldn't load that replay"); }
        };
      }
      li.appendChild(watch);
      list.appendChild(li);
    }
  }

  private async openLeaderboard() {
    const date = todayKey();
    $("#boardbox").hidden = false;
    $("#board-title").textContent = `Daily #${dailyNumber(date)} leaderboard`;
    $("#board-status").textContent = "Loading…";
    $("#board-list").innerHTML = "";
    try {
      const data = await Api.dailyTop(date, getPlayer().id);
      const locked = !Stats.daily(date);
      $("#board-status").textContent = !data.total ? "No runs yet today. Be the first!"
        : `${data.total} player${data.total === 1 ? "" : "s"} today` + (locked ? " · replays unlock after you play" : "");
      this.renderBoardRows($("#board-list"), data, date, { locked });
    } catch {
      $("#board-status").textContent = "Couldn't load the leaderboard. Check your connection.";
    }
  }

  private openInfo(page: string) {
    $("#info").hidden = false;
    document.querySelectorAll<HTMLElement>("#info [data-page]").forEach((p) => (p.hidden = p.dataset.page !== page));
    document.querySelectorAll<HTMLElement>("#info [data-tab]").forEach((t) => t.setAttribute("aria-selected", String(t.dataset.tab === page)));
  }

  private async share(score: number, total: number, mode: ModeDef) {
    const text = shareText(score, total, mode, false);
    const url = location.protocol.startsWith("http") ? location.origin : undefined;
    const out = await shareOrCopy(text, { url });
    if (out === "copied") this.toast("Result copied. Paste it anywhere!");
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

function fmtTime(ms: number): string {
  const t = Math.max(0, Math.round(ms / 1000));
  return `${Math.floor(t / 60)}:${String(t % 60).padStart(2, "0")}`;
}

const ICON_LOCK = `<svg viewBox="0 0 24 24" fill="none"><rect x="5" y="11" width="14" height="10" rx="2.5" fill="currentColor"/><path d="M8 11V8a4 4 0 0 1 8 0v3" stroke="currentColor" stroke-width="2.4"/></svg>`;
const ICON_MUSIC = `<svg viewBox="0 0 24 24" fill="none"><path d="M9 18V6l10-2v12" stroke="currentColor" stroke-width="2.2" stroke-linejoin="round"/><circle cx="6.5" cy="18" r="2.6" fill="currentColor"/><circle cx="16.5" cy="16" r="2.6" fill="currentColor"/></svg>`;
const ICON_SOUND_ON = `<svg viewBox="0 0 24 24" fill="none"><path d="M4 9h4l5-4v14l-5-4H4z" fill="currentColor"/><path d="M16 8.5a5 5 0 010 7M18.5 6a8.5 8.5 0 010 12" stroke="currentColor" stroke-width="2" stroke-linecap="round"/></svg>`;
const ICON_SOUND_OFF = `<svg viewBox="0 0 24 24" fill="none"><path d="M4 9h4l5-4v14l-5-4H4z" fill="currentColor"/><path d="M16.5 9.5l5 5M21.5 9.5l-5 5" stroke="currentColor" stroke-width="2" stroke-linecap="round"/></svg>`;

const MODE_LOOK: Record<string, { icon: string; tag: string }> = {
  classic: { tag: "2:00", icon: `<svg viewBox="0 0 24 24" fill="none"><circle cx="12" cy="13" r="8" stroke="currentColor" stroke-width="2.4"/><path d="M12 9v4l3 2M9 2h6" stroke="currentColor" stroke-width="2.4" stroke-linecap="round"/></svg>` },
  zen: { tag: "∞", icon: `<svg viewBox="0 0 24 24" fill="none"><path d="M5 19C5 10 11 5 20 4c-1 9-6 15-15 15z" fill="currentColor"/><path d="M5 19l8-8" stroke="var(--card)" stroke-width="1.8" stroke-linecap="round"/></svg>` },
};

/** Pseudo-mode for 1v1 games (its config comes from the server). */
const ONLINE_MODE: ModeDef = { id: "online", name: "1v1", blurb: "", ranked: true, build: () => MODES.classic.build() };
