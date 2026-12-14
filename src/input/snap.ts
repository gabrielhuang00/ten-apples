import { cellsInRect, rectSum } from "../core/engine";
import type { GameState, Rect } from "../core/types";

/**
 * Gentle snapping. Rules, in order:
 *  1. If what the user actually dragged sums to the target, use it. Always.
 *  2. Otherwise, among near-miss candidates (edges nudged by under the
 *     tolerance) that DO sum to the target, take the one closest to the
 *     finger — but only if it's a clear winner. If two different candidates
 *     are equally close, we can't tell what was meant, so don't snap.
 *  3. Else show the raw selection (and its wrong sum) as normal.
 */
export function chooseSelection(state: GameState, candidates: { rect: Rect; cost: number }[]): { rect: Rect | null; sum: number; snapped: boolean } {
  const target = state.config.target;
  const base = candidates.find((c) => c.cost === 0);
  const baseSum = base ? rectSum(state, base.rect) : 0;
  if (base && baseSum === target) return { rect: base.rect, sum: baseSum, snapped: false };

  // Candidates that clear the same apples count as one option.
  const byApples = new Map<string, { rect: Rect; cost: number }>();
  for (const c of candidates) {
    if (c.cost === 0 || rectSum(state, c.rect) !== target) continue;
    const key = cellsInRect(state, c.rect).join(",");
    const prev = byApples.get(key);
    if (!prev || c.cost < prev.cost) byApples.set(key, c);
  }
  const hits = [...byApples.values()].sort((a, b) => a.cost - b.cost);
  if (hits.length && (hits.length === 1 || hits[1].cost - hits[0].cost > 0.08)) {
    return { rect: hits[0].rect, sum: target, snapped: true };
  }
  return { rect: base?.rect ?? null, sum: baseSum, snapped: false };
}
