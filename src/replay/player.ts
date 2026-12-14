import { applyMove, cellsInRect, createGame } from "../core/engine";
import type { GameState, Move, Rect } from "../core/types";
import type { Replay } from "./format";

/** How long a box takes to "draw" before a clear, if the drag start wasn't recorded. */
const DEFAULT_DRAG_MS = 350;

export interface ReplayFrame {
  state: GameState;
  /** The box being drawn right now (if any), with 0..1 progress toward its final size. */
  active: { rect: Rect; progress: number } | null;
}

/**
 * Pure timeline over a replay. Seeking backwards rebuilds from the start
 * (cheap: a game is under ~100 moves); playing forward applies moves
 * incrementally and reports which ones just happened, for effects.
 */
export class ReplayPlayer {
  private state: GameState;
  private applied = 0; // moves applied so far
  t = 0;

  constructor(readonly replay: Replay) {
    this.state = createGame(replay.config);
  }

  get duration(): number { return this.replay.durationMs; }

  /** How many clears have happened at the current playhead. */
  get movesApplied(): number { return this.applied; }
  get moveCount(): number { return this.replay.moves.length; }

  /** Playhead time at which exactly `n` clears have happened (0 = start). */
  timeOfMove(n: number): number {
    if (n <= 0) return 0;
    return this.replay.moves[Math.min(n, this.replay.moves.length) - 1].t;
  }

  /** Move the playhead. Returns the moves that were applied on the way (empty when seeking back). */
  seek(t: number): Move[] {
    t = Math.max(0, Math.min(this.duration, t));
    const just: Move[] = [];
    if (t < this.t) { this.state = createGame(this.replay.config); this.applied = 0; }
    const moves = this.replay.moves;
    while (this.applied < moves.length && moves[this.applied].t <= t) {
      const m = moves[this.applied++];
      applyMove(this.state, m);
      just.push(m);
    }
    const back = t < this.t;
    this.t = t;
    return back ? [] : just;
  }

  frame(): ReplayFrame {
    const next = this.replay.moves[this.applied];
    let active: ReplayFrame["active"] = null;
    if (next) {
      const start = next.s ?? next.t - DEFAULT_DRAG_MS;
      if (this.t >= start) active = { rect: next.rect, progress: Math.min(1, (this.t - start) / Math.max(1, next.t - start)) };
    }
    return { state: this.state, active };
  }

  /** Cells a move cleared, given the state just before it (for pop effects). */
  static clearedBy(before: GameState, m: Move): number[] { return cellsInRect(before, m.rect); }
}
