import type { Rect } from "../core/types";

/**
 * Overshoot forgiveness for fast drags.
 *
 * While dragging we remember the most recent moment the selection summed to
 * exactly the target. If the player then releases with the sum OVER the
 * target, shortly after and close to where it was valid, we clear that
 * earlier 10 instead of failing.
 *
 * Guard rails so intent isn't overwritten:
 *  - Only for overshoot (sum > target). Undershoot is the snapper's job.
 *  - Only within `windowMs` of the last valid moment AND within
 *    `maxDistCells` of where the pointer was then. A deliberate drag
 *    onward to a different group takes longer / goes further, so it's
 *    treated as a normal (invalid) selection.
 *  - The current selection must still contain the rescued rectangle.
 *  - The renderer previews the rescue live (dashed outline, "10" label),
 *    so the player sees what will clear before lifting.
 */
export interface OvershootConfig { windowMs: number; maxDistCells: number; }

interface Valid { rect: Rect; t: number; x: number; y: number; }

export class OvershootTracker {
  private last: Valid | null = null;
  constructor(private cfg: OvershootConfig) {}

  reset() { this.last = null; }

  /** Call for every sampled pointer position during a drag. */
  observe(sel: { rect: Rect | null; sum: number }, target: number, x: number, y: number, t: number) {
    if (sel.rect && sel.sum === target) this.last = { rect: sel.rect, t, x, y };
  }

  /** The rect to rescue right now, or null. Used for both preview and release. */
  rescue(sel: { rect: Rect | null; sum: number }, target: number, x: number, y: number, t: number, cellPx: number): Rect | null {
    const L = this.last;
    if (!L || !sel.rect || sel.sum <= target) return null;
    if (t - L.t > this.cfg.windowMs) return null;
    if (Math.hypot(x - L.x, y - L.y) > this.cfg.maxDistCells * cellPx) return null;
    if (!contains(sel.rect, L.rect)) return null;
    return L.rect;
  }
}

function contains(a: Rect, b: Rect) {
  return a.r0 <= b.r0 && a.c0 <= b.c0 && a.r1 >= b.r1 && a.c1 >= b.c1;
}
