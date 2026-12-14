import { generateBoard } from "./board";
import type { GameConfig, GameState, Move, MoveResult, Rect } from "./types";

/**
 * Pure game engine. No DOM, no timers, no randomness beyond the seed.
 * The client, the daily-board verifier and the multiplayer server all use
 * exactly this code, so a replayed move log always yields the same score.
 */
export function createGame(config: GameConfig): GameState {
  return {
    config,
    cells: generateBoard(config),
    score: 0,
    moves: [],
    startedAt: null,
    endedAt: null,
  };
}

export function normalizeRect(a: { r: number; c: number }, b: { r: number; c: number }): Rect {
  return {
    r0: Math.min(a.r, b.r), c0: Math.min(a.c, b.c),
    r1: Math.max(a.r, b.r), c1: Math.max(a.c, b.c),
  };
}

export function cellsInRect(state: GameState, rect: Rect): number[] {
  const { rows, cols } = state.config;
  const out: number[] = [];
  for (let r = Math.max(0, rect.r0); r <= Math.min(rows - 1, rect.r1); r++)
    for (let c = Math.max(0, rect.c0); c <= Math.min(cols - 1, rect.c1); c++) {
      const k = r * cols + c;
      if (state.cells[k] !== 0) out.push(k);
    }
  return out;
}

export function rectSum(state: GameState, rect: Rect): number {
  return cellsInRect(state, rect).reduce((s, k) => s + state.cells[k], 0);
}

/** Mutates state if the move is valid. Returns what happened. */
export function applyMove(state: GameState, move: Move): MoveResult {
  if (isOver(state, move.t)) return { ok: false, cleared: [], sum: 0 };
  const cleared = cellsInRect(state, move.rect);
  const sum = cleared.reduce((s, k) => s + state.cells[k], 0);
  if (sum !== state.config.target || cleared.length === 0) {
    return { ok: false, cleared: [], sum };
  }
  for (const k of cleared) state.cells[k] = 0;
  state.score += cleared.length;
  state.moves.push(move);
  if (state.score === state.cells.length) state.endedAt = move.t;
  return { ok: true, cleared, sum };
}

export function isOver(state: GameState, nowMs: number): boolean {
  if (state.endedAt !== null) return true;
  const limit = state.config.timeLimitMs;
  return limit !== null && nowMs >= limit;
}

/**
 * Rebuild a game from its config + move log. Used server-side to verify
 * submitted scores (daily leaderboard, ranked) — never trust client scores.
 */
export function replay(config: GameConfig, moves: Move[]): GameState {
  const s = createGame(config);
  let lastT = -1;
  for (const m of moves) {
    if (m.t < lastT) break; // timestamps must be monotonic
    lastT = m.t;
    if (!applyMove(s, m).ok) break; // any invalid move invalidates the rest
  }
  return s;
}

/** Is there any clearable rectangle left? (Used for "no moves" detection.) */
export function hasAnyMove(state: GameState): boolean {
  const { rows, cols, target } = state.config;
  // 2D prefix sums over current cells for O(1) rect sums.
  const W = cols + 1;
  const P = new Array<number>((rows + 1) * W).fill(0);
  for (let r = 0; r < rows; r++)
    for (let c = 0; c < cols; c++)
      P[(r + 1) * W + c + 1] = state.cells[r * cols + c] + P[r * W + c + 1] + P[(r + 1) * W + c] - P[r * W + c];
  const sum = (r0: number, c0: number, r1: number, c1: number) =>
    P[(r1 + 1) * W + c1 + 1] - P[r0 * W + c1 + 1] - P[(r1 + 1) * W + c0] + P[r0 * W + c0];
  for (let r0 = 0; r0 < rows; r0++)
    for (let c0 = 0; c0 < cols; c0++)
      for (let r1 = r0; r1 < rows; r1++)
        for (let c1 = c0; c1 < cols; c1++) {
          const s = sum(r0, c0, r1, c1);
          if (s === target) return true;
          if (s > target) break; // widening only increases the sum
        }
  return false;
}
