// Shared, serialisable types. Keep these free of DOM/browser APIs so the
// same engine can run on the server (score verification, multiplayer).

export interface GameConfig {
  rows: number;
  cols: number;
  target: number;            // sum required to clear (10 in classic)
  timeLimitMs: number | null; // null = untimed ("zen")
  seed: number;
  generator: GeneratorId;
  /** 0..1, solvable generator only. 0 = perfect clear guaranteed. See board.ts. */
  scramble?: number;
}

/** "library" is retired: it only appears in replays recorded before our own generator. */
export type GeneratorId = "orchard" | "library" | "solvable" | "random";

export interface Rect {
  r0: number; c0: number; // inclusive
  r1: number; c1: number; // inclusive
}

/** A single attempted clear, timestamped relative to game start. */
export interface Move {
  rect: Rect;
  t: number;  // ms since start, when the clear happened (pointer released)
  s?: number; // ms since start, when that drag began (optional; replays animate the box from s to t)
}

export interface GameState {
  config: GameConfig;
  cells: number[]; // row-major; 0 = empty (cleared), 1..9 = apple value
  score: number;   // apples cleared
  moves: Move[];   // accepted moves only — this is the replayable log
  startedAt: number | null;
  endedAt: number | null;
}

export interface MoveResult {
  ok: boolean;
  cleared: number[]; // cell indices removed
  sum: number;
}
