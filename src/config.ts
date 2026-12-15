// Branding lives in one place.
export const GAME_NAME = "Fruitbox";
export const SITE_URL = "https://fruitbox.dev";

/**
 * Drag forgiveness, in fractions of a cell, per input type. If a drag edge
 * lands within this distance of including/excluding one more row or column,
 * and that small change makes exactly 10, the selection snaps to it.
 * 0 = off. A mouse is precise, so it gets none; a trackpad gets a little.
 * Trackpad vs mouse is inferred in input/device.ts.
 */
export const SNAP_TOLERANCE: Record<string, number> = { touch: 0.35, pen: 0.25, trackpad: 0.22, mouse: 0 };

/**
 * Overshoot forgiveness (see input/overshoot.ts). If a drag passes through an
 * exact 10 and is released over 10 within this time and distance, the
 * earlier 10 is cleared. Touch gets more room than a precise mouse.
 */
export const OVERSHOOT: Record<string, { windowMs: number; maxDistCells: number }> = {
  touch: { windowMs: 260, maxDistCells: 1.3 },
  pen: { windowMs: 220, maxDistCells: 1.0 },
  trackpad: { windowMs: 320, maxDistCells: 1.2 }, // drags are jerky and hard to stop exactly
  mouse: { windowMs: 180, maxDistCells: 0.9 },
};
