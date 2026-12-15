import type { GameState, Rect } from "../core/types";
import type { Skin } from "../skins/types";

/**
 * Canvas renderer. Reads colours/shapes from the active Skin only.
 *
 * Portrait screens get the board rotated (17×10 becomes 10 wide × 17 tall) so
 * apples stay big on phones. Rotation is purely visual: the engine always
 * works in logical rows/cols, and `toLogicalRect` maps drags back.
 */
interface Pop { k: number; v: number; t0: number; }
interface Float { text: string; x: number; y: number; t0: number; big: boolean; }

export interface Layout {
  transposed: boolean;
  dispRows: number; dispCols: number;
  cell: number; ox: number; oy: number; // board origin in CSS px
  w: number; h: number;
}

export class CanvasRenderer {
  private ctx: CanvasRenderingContext2D;
  private dpr = 1;
  layout!: Layout;
  private pops: Pop[] = [];
  private floats: Float[] = [];
  private fire = { from: 0, until: 0 };
  private embers: { x: number; y: number; vx: number; vy: number; t0: number; life: number; r: number }[] = [];
  private shake = { t0: 0 };
  private measured: [number, number] = [-1, -1]; // canvas client size at the last resize()

  constructor(private canvas: HTMLCanvasElement, public skin: Skin) {
    this.ctx = canvas.getContext("2d")!;
  }

  resize(state: GameState) {
    const rect = this.canvas.getBoundingClientRect();
    this.measured = [this.canvas.clientWidth, this.canvas.clientHeight];
    this.dpr = Math.min(window.devicePixelRatio || 1, 3);
    this.canvas.width = Math.round(rect.width * this.dpr);
    this.canvas.height = Math.round(rect.height * this.dpr);
    const { rows, cols } = state.config;
    const transposed = rect.height > rect.width * 1.05;
    const dispRows = transposed ? cols : rows;
    const dispCols = transposed ? rows : cols;
    const pad = this.skin.frameStyle === "crate" ? 18 : 10; // room for the frame
    const cell = Math.floor(Math.min((rect.width - pad * 2) / dispCols, (rect.height - pad * 2) / dispRows));
    const bw = cell * dispCols, bh = cell * dispRows;
    this.layout = {
      transposed, dispRows, dispCols, cell,
      ox: Math.floor((rect.width - bw) / 2), oy: Math.floor((rect.height - bh) / 2),
      w: rect.width, h: rect.height,
    };
  }

  /** Display (row, col) -> logical cell index. */
  private logicalIndex(dr: number, dc: number, cols: number): number {
    return this.layout.transposed ? dc * cols + dr : dr * cols + dc;
  }

  /** Pixel drag rectangle -> logical Rect of cells whose CENTRES are inside. */
  /**
   * Points past the board's edge count as being on the edge row/column, so a
   * drag that overshoots the board (or leaves the window) still selects up to
   * the edge instead of selecting nothing.
   */
  clampToBoard(x: number, y: number): [number, number] {
    const L = this.layout, h = L.cell / 2;
    return [
      Math.min(Math.max(x, L.ox + h), L.ox + L.dispCols * L.cell - h),
      Math.min(Math.max(y, L.oy + h), L.oy + L.dispRows * L.cell - h),
    ];
  }

  toLogicalRect(x0: number, y0: number, x1: number, y1: number): Rect | null {
    const L = this.layout;
    [x0, y0] = this.clampToBoard(x0, y0);
    [x1, y1] = this.clampToBoard(x1, y1);
    const [xa, xb] = [Math.min(x0, x1), Math.max(x0, x1)];
    const [ya, yb] = [Math.min(y0, y1), Math.max(y0, y1)];
    const c0 = Math.max(0, Math.ceil((xa - L.ox) / L.cell - 0.5));
    const c1 = Math.min(L.dispCols - 1, Math.floor((xb - L.ox) / L.cell - 0.5));
    const r0 = Math.max(0, Math.ceil((ya - L.oy) / L.cell - 0.5));
    const r1 = Math.min(L.dispRows - 1, Math.floor((yb - L.oy) / L.cell - 0.5));
    if (c0 > c1 || r0 > r1) return null;
    return L.transposed ? { r0: c0, c0: r0, r1: c1, c1: r1 } : { r0, c0, r1, c1 };
  }

  /**
   * Near-miss candidates for snapping. For each edge of the drag rectangle,
   * if it lies within `tolCells` of the line where the next row/column would
   * be included (or excluded), that alternative is offered with a cost equal
   * to how far the finger was from it. Max two edges adjusted at once.
   * Returned rects are logical; cost 0 = exactly what the user dragged.
   */
  snapCandidates(x0: number, y0: number, x1: number, y1: number, tolCells: number): { rect: Rect; cost: number }[] {
    const L = this.layout;
    [x0, y0] = this.clampToBoard(x0, y0);
    [x1, y1] = this.clampToBoard(x1, y1);
    const fx = (x: number) => (x - L.ox) / L.cell - 0.5; // position in "centre" units
    const fy = (y: number) => (y - L.oy) / L.cell - 0.5;
    const lo = (v: number) => Math.ceil(v);   // first centre at/after edge
    const hi = (v: number) => Math.floor(v);  // last centre at/before edge
    const xa = fx(Math.min(x0, x1)), xb = fx(Math.max(x0, x1));
    const ya = fy(Math.min(y0, y1)), yb = fy(Math.max(y0, y1));

    // Options per edge: [index, cost]
    const opts = (v: number, base: number, isLow: boolean): [number, number][] => {
      const out: [number, number][] = [[base, 0]];
      if (tolCells <= 0) return out;
      // Expand outward by one: the centre just outside the edge.
      const outIdx = isLow ? base - 1 : base + 1;
      const dOut = Math.abs(v - outIdx);
      if (dOut <= tolCells) out.push([outIdx, dOut]);
      // Shrink inward by one: exclude the centre just inside the edge.
      const inIdx = isLow ? base + 1 : base - 1;
      const dIn = Math.abs(v - base);
      if (dIn <= tolCells) out.push([inIdx, dIn]);
      return out;
    };
    const C0 = opts(xa, lo(xa), true), C1 = opts(xb, hi(xb), false);
    const R0 = opts(ya, lo(ya), true), R1 = opts(yb, hi(yb), false);

    const res: { rect: Rect; cost: number }[] = [];
    for (const [c0, k1] of C0) for (const [c1, k2] of C1) for (const [r0, k3] of R0) for (const [r1, k4] of R1) {
      const changed = (c0 !== C0[0][0] ? 1 : 0) + (c1 !== C1[0][0] ? 1 : 0) + (r0 !== R0[0][0] ? 1 : 0) + (r1 !== R1[0][0] ? 1 : 0);
      if (changed > 2) continue;
      const cc0 = Math.max(0, c0), cc1 = Math.min(L.dispCols - 1, c1);
      const rr0 = Math.max(0, r0), rr1 = Math.min(L.dispRows - 1, r1);
      if (cc0 > cc1 || rr0 > rr1) continue;
      const rect = L.transposed ? { r0: cc0, c0: rr0, r1: cc1, c1: rr1 } : { r0: rr0, c0: cc0, r1: rr1, c1: cc1 };
      res.push({ rect, cost: k1 + k2 + k3 + k4 });
    }
    return res;
  }

  /** Pixel box (CSS px) covering a logical rect's cells, in the current display orientation. */
  rectToPixels(rect: Rect): { x0: number; y0: number; x1: number; y1: number } {
    const L = this.layout;
    const [dr0, dc0, dr1, dc1] = L.transposed ? [rect.c0, rect.r0, rect.c1, rect.r1] : [rect.r0, rect.c0, rect.r1, rect.c1];
    return { x0: L.ox + dc0 * L.cell, y0: L.oy + dr0 * L.cell, x1: L.ox + (dc1 + 1) * L.cell, y1: L.oy + (dr1 + 1) * L.cell };
  }

  addPops(indices: number[], values: number[], now: number) {
    indices.forEach((k, i) => this.pops.push({ k, v: values[i], t0: now }));
  }

  invalid(now: number) { this.shake.t0 = now; }

  /** Light the board up for `ms` (extends an existing fire without restarting its fade-in). */
  setFire(now: number, ms: number) {
    if (now > this.fire.until) this.fire.from = now;
    this.fire.until = Math.max(this.fire.until, now + ms);
  }

  /** Floating "+n" text above the centre of the cleared apples. */
  addFloat(text: string, indices: number[], cols: number, now: number, big = false) {
    if (!indices.length) return;
    let sx = 0, sy = 0;
    for (const k of indices) { const d = this.displayOf(k, cols); sx += d.dc; sy += d.dr; }
    const L = this.layout;
    this.floats.push({ text, big, t0: now, x: L.ox + (sx / indices.length + 0.5) * L.cell, y: L.oy + (sy / indices.length + 0.5) * L.cell });
  }

  draw(state: GameState, drag: { x0: number; y0: number; x1: number; y1: number } | null, sel: { rect: Rect | null; sum: number; snapped?: boolean }, now: number) {
    // The canvas can change size without a window resize: a web font finishing
    // loading (taller score bar), the 1v1 score bars appearing, the mobile
    // address bar collapsing. Re-measure whenever its on-screen size differs
    // from the layout, or drags would map to the wrong apples (worst at the
    // bottom of the board, furthest from the top edge).
    if (this.canvas.clientWidth !== this.measured[0] || this.canvas.clientHeight !== this.measured[1]) this.resize(state);
    const { ctx, skin } = this;
    const L = this.layout;
    const C = skin.colors;
    const { cols, target } = state.config;
    ctx.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);
    ctx.clearRect(0, 0, L.w, L.h);

    // Board
    const bw = L.cell * L.dispCols, bh = L.cell * L.dispRows;
    const shakeDt = now - this.shake.t0;
    const sx = shakeDt < 180 ? Math.sin(shakeDt / 18) * 4 * (1 - shakeDt / 180) : 0;
    ctx.save();
    ctx.translate(sx, 0);
    this.drawFire(bw, bh, now); // behind the frame: a warm glow
    this.drawFrame(bw, bh);

    // Which logical cells are currently selected?
    const selected = new Set<number>();
    if (sel.rect) {
      for (let r = sel.rect.r0; r <= sel.rect.r1; r++)
        for (let c = sel.rect.c0; c <= sel.rect.c1; c++) selected.add(r * cols + c);
    }

    const rad = L.cell * skin.fruit.radiusRatio;
    ctx.textAlign = "center"; ctx.textBaseline = "middle";
    for (let dr = 0; dr < L.dispRows; dr++)
      for (let dc = 0; dc < L.dispCols; dc++) {
        const k = this.logicalIndex(dr, dc, cols);
        const v = state.cells[k];
        if (v === 0) continue;
        const cx = L.ox + (dc + 0.5) * L.cell, cy = L.oy + (dr + 0.5) * L.cell;
        const lift = selected.has(k) ? 1.08 : 1;
        this.drawFruit(cx, cy, rad * lift, v);
      }

    // Cleared apples: pop up and fade
    this.pops = this.pops.filter((p) => now - p.t0 < 420);
    for (const p of this.pops) {
      const t = (now - p.t0) / 420;
      const { dr, dc } = this.displayOf(p.k, cols);
      const cx = L.ox + (dc + 0.5) * L.cell, cy = L.oy + (dr + 0.5) * L.cell - t * L.cell * 0.6;
      ctx.globalAlpha = 1 - t;
      this.drawFruit(cx, cy, rad * (1 + t * 0.35), p.v);
      ctx.globalAlpha = 1;
    }

    // Snapped selection: dashed outline around the apples that WILL clear,
    // so the user sees the correction before lifting their finger.
    if (drag && sel.snapped && sel.rect) {
      const a = this.displayOf(sel.rect.r0 * cols + sel.rect.c0, cols);
      const b = this.displayOf(sel.rect.r1 * cols + sel.rect.c1, cols);
      const x = L.ox + Math.min(a.dc, b.dc) * L.cell + 2, y = L.oy + Math.min(a.dr, b.dr) * L.cell + 2;
      const w = (Math.abs(b.dc - a.dc) + 1) * L.cell - 4, h = (Math.abs(b.dr - a.dr) + 1) * L.cell - 4;
      roundRect(ctx, x, y, w, h, 8);
      ctx.setLineDash([6, 4]);
      ctx.lineWidth = 2; ctx.strokeStyle = C.selectionValid; ctx.stroke();
      ctx.setLineDash([]);
    }

    // Floating "+n" score texts
    this.floats = this.floats.filter((f) => now - f.t0 < 750);
    for (const f of this.floats) {
      const t = (now - f.t0) / 750;
      ctx.globalAlpha = t < 0.7 ? 1 : 1 - (t - 0.7) / 0.3;
      ctx.font = `400 ${Math.round(L.cell * (f.big ? 0.75 : 0.55))}px "Lilita One", ${skin.font}`;
      ctx.lineWidth = 4; ctx.strokeStyle = "rgba(0,0,0,0.35)";
      const y = f.y - L.cell * 0.3 - t * L.cell * 0.9;
      ctx.strokeText(f.text, f.x, y);
      ctx.fillStyle = C.gold; ctx.fillText(f.text, f.x, y);
      ctx.globalAlpha = 1;
    }

    // Drag rectangle + live sum
    if (drag) {
      const valid = sel.sum === target;
      const x = Math.min(drag.x0, drag.x1), y = Math.min(drag.y0, drag.y1);
      const w = Math.abs(drag.x1 - drag.x0), h = Math.abs(drag.y1 - drag.y0);
      roundRect(ctx, x, y, w, h, 6);
      ctx.fillStyle = valid ? C.selectionValidFill : C.selectionFill; ctx.fill();
      ctx.lineWidth = 2; ctx.strokeStyle = valid ? C.selectionValid : C.selection; ctx.stroke();
      if (sel.sum > 0) {
        const label = String(sel.sum);
        ctx.font = `400 ${Math.round(L.cell * 0.46)}px "Lilita One", ${skin.font}`;
        const tw = ctx.measureText(label).width + 14, th = L.cell * 0.55;
        const lx = Math.min(Math.max(x + w / 2, tw / 2), L.w - tw / 2);
        const ly = Math.max(y - th / 2 - 6, th / 2);
        roundRect(ctx, lx - tw / 2, ly - th / 2, tw, th, th / 2);
        ctx.fillStyle = valid ? C.selectionValid : sel.sum > target ? C.danger : C.selection; ctx.fill();
        ctx.fillStyle = "#fff"; ctx.fillText(label, lx, ly + 1);
      }
    }
    ctx.restore();
  }

  /**
   * "On fire": a soft flickering glow around the crate plus a few embers
   * drifting up from its edges. Deliberately understated so the board stays
   * clean and readable; it fades in over 0.25 s and out over the last 0.8 s.
   */
  private drawFire(bw: number, bh: number, now: number) {
    const { ctx } = this;
    const L = this.layout, color = this.skin.colors.fire;
    const on = now < this.fire.until;
    if (!on && this.embers.length === 0) return;
    const k = on ? Math.min(1, (now - this.fire.from) / 250, (this.fire.until - now) / 800) : 0;
    const pad = this.skin.frameStyle === "crate" ? 14 : 8;
    const x = L.ox - pad, y = L.oy - pad, w = bw + pad * 2, h = bh + pad * 2;
    if (k > 0) {
      const flicker = 0.75 + 0.25 * Math.sin(now / 70) * Math.sin(now / 113);
      ctx.save();
      ctx.shadowColor = color;
      ctx.shadowBlur = 40 * k * flicker;
      ctx.strokeStyle = color;
      ctx.globalAlpha = 0.9 * k;
      ctx.lineWidth = 5;
      roundRect(ctx, x, y, w, h, 16);
      ctx.stroke();
      ctx.stroke(); // second pass: a stronger halo outside the frame
      ctx.restore();
      // Spawn a few embers along the top and sides.
      if (Math.random() < 0.55 * k && this.embers.length < 28) {
        const side = Math.random();
        const ex = side < 0.5 ? x + Math.random() * w : (side < 0.75 ? x : x + w);
        const ey = side < 0.5 ? y : y + Math.random() * h;
        this.embers.push({ x: ex, y: ey, vx: (Math.random() - 0.5) * 0.02, vy: -0.03 - Math.random() * 0.04, t0: now, life: 700 + Math.random() * 600, r: 1.5 + Math.random() * 1.8 });
      }
    }
    this.embers = this.embers.filter((e) => now - e.t0 < e.life);
    ctx.save();
    ctx.fillStyle = color;
    for (const e of this.embers) {
      const t = now - e.t0, a = 1 - t / e.life;
      ctx.globalAlpha = 0.8 * a;
      ctx.beginPath();
      ctx.arc(e.x + e.vx * t, e.y + e.vy * t, e.r * (0.6 + 0.4 * a), 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.restore();
  }

  /** Board surface + frame. "crate" draws wooden planks around a light slatted floor. */
  private drawFrame(bw: number, bh: number) {
    const { ctx, skin } = this;
    const L = this.layout, C = skin.colors;
    if (skin.frameStyle === "crate") {
      const fw = 14;
      // Outer wood
      roundRect(ctx, L.ox - fw, L.oy - fw, bw + fw * 2, bh + fw * 2, 16);
      ctx.fillStyle = C.frame; ctx.fill();
      ctx.lineWidth = 2; ctx.strokeStyle = C.frameDark; ctx.stroke();
      // Plank seams on the frame
      ctx.strokeStyle = C.frameDark; ctx.globalAlpha = 0.45; ctx.lineWidth = 1.5;
      ctx.beginPath();
      ctx.moveTo(L.ox - fw + 4, L.oy - fw / 2); ctx.lineTo(L.ox + bw + fw - 4, L.oy - fw / 2);
      ctx.moveTo(L.ox - fw + 4, L.oy + bh + fw / 2); ctx.lineTo(L.ox + bw + fw - 4, L.oy + bh + fw / 2);
      ctx.stroke();
      ctx.globalAlpha = 1;
      // Inner floor
      roundRect(ctx, L.ox - 3, L.oy - 3, bw + 6, bh + 6, 8);
      ctx.fillStyle = C.board; ctx.fill();
      // Floor slats (along the long side)
      ctx.strokeStyle = C.boardBorder; ctx.lineWidth = 1;
      ctx.beginPath();
      const horizontal = bw >= bh;
      const slats = horizontal ? L.dispRows : L.dispCols;
      for (let i = 1; i < slats; i++) {
        if (horizontal) { const y = L.oy + i * L.cell; ctx.moveTo(L.ox, y); ctx.lineTo(L.ox + bw, y); }
        else { const x = L.ox + i * L.cell; ctx.moveTo(x, L.oy); ctx.lineTo(x, L.oy + bh); }
      }
      ctx.globalAlpha = 0.6; ctx.stroke(); ctx.globalAlpha = 1;
      // Corner nails
      ctx.fillStyle = C.frameDark;
      for (const [x, y] of [[L.ox - fw / 2, L.oy - fw / 2], [L.ox + bw + fw / 2, L.oy - fw / 2], [L.ox - fw / 2, L.oy + bh + fw / 2], [L.ox + bw + fw / 2, L.oy + bh + fw / 2]]) {
        ctx.beginPath(); ctx.arc(x, y, 2.2, 0, Math.PI * 2); ctx.fill();
      }
    } else {
      roundRect(ctx, L.ox - 8, L.oy - 8, bw + 16, bh + 16, 16);
      ctx.fillStyle = C.board; ctx.fill();
      ctx.strokeStyle = C.boardBorder; ctx.lineWidth = 2; ctx.stroke();
    }
  }

  private displayOf(k: number, cols: number) {
    const r = Math.floor(k / cols), c = k % cols;
    return this.layout.transposed ? { dr: c, dc: r } : { dr: r, dc: c };
  }

  private drawFruit(cx: number, cy: number, r: number, v: number) {
    const { ctx, skin } = this;
    const C = skin.colors;
    ctx.fillStyle = C.fruit;
    ctx.beginPath();
    if (skin.fruit.shape === "square") {
      roundRect(ctx, cx - r, cy - r, r * 2, r * 2, r * 0.3);
    } else if (skin.fruit.shape === "apple") {
      // Slightly wider-than-tall body with a notch at the top.
      ctx.ellipse(cx, cy + r * 0.04, r * 1.0, r * 0.94, 0, 0, Math.PI * 2);
    } else {
      ctx.arc(cx, cy, r, 0, Math.PI * 2);
    }
    ctx.fill();
    if (skin.fruit.shape === "apple") {
      ctx.strokeStyle = C.stem; ctx.lineWidth = Math.max(1.5, r * 0.12); ctx.lineCap = "round";
      ctx.beginPath(); ctx.moveTo(cx, cy - r * 0.78); ctx.quadraticCurveTo(cx + r * 0.02, cy - r * 1.05, cx + r * 0.16, cy - r * 1.12); ctx.stroke();
      ctx.fillStyle = C.fruitLeaf;
      ctx.beginPath();
      ctx.ellipse(cx + r * 0.28, cy - r * 0.9, r * 0.32, r * 0.14, -0.5, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.fillStyle = C.fruitHighlight;
    ctx.beginPath();
    ctx.ellipse(cx - r * 0.38, cy - r * 0.35, r * 0.22, r * 0.14, -0.7, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = C.fruitText;
    ctx.font = `400 ${Math.round(r * 1.1)}px "Lilita One", ${skin.font}`;
    ctx.fillText(String(v), cx, cy + r * 0.1);
  }
}

function roundRect(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, r: number) {
  const rr = Math.min(r, w / 2, h / 2);
  ctx.beginPath();
  ctx.moveTo(x + rr, y);
  ctx.arcTo(x + w, y, x + w, y + h, rr);
  ctx.arcTo(x + w, y + h, x, y + h, rr);
  ctx.arcTo(x, y + h, x, y, rr);
  ctx.arcTo(x, y, x + w, y, rr);
  ctx.closePath();
}
