import { BOARD_CHUNK, BOARD_COUNT, BOARD_LEN, BOARD_VERSION } from "./boardMeta";
import { boardIndex, boardLoaded, setBoardSource } from "./board";
import type { GameConfig } from "./types";

/**
 * Browser-side board loading. Boards ship as static files of BOARD_CHUNK
 * boards each (/boards/<version>/<n>.txt, cached forever), fetched the first
 * time a board in that chunk is needed. Keeps the game download small no
 * matter how big the library gets.
 */
const chunks = new Map<number, string>();
const pending = new Map<number, Promise<void>>();

function loadChunk(n: number): Promise<void> {
  if (chunks.has(n)) return Promise.resolve();
  let p = pending.get(n);
  if (!p) {
    p = fetch(`/boards/${BOARD_VERSION}/${n}.txt`)
      .then((r) => { if (!r.ok) throw new Error(`HTTP ${r.status}`); return r.text(); })
      .then((t) => { chunks.set(n, t.trim()); })
      .finally(() => pending.delete(n));
    pending.set(n, p);
  }
  return p;
}

export function installBoardStore() {
  setBoardSource({
    get(i) {
      if (i < 0 || i >= BOARD_COUNT) return null;
      const c = chunks.get(Math.floor(i / BOARD_CHUNK));
      if (!c) return null;
      const off = (i % BOARD_CHUNK) * BOARD_LEN;
      return c.slice(off, off + BOARD_LEN);
    },
  });
}

/** Resolve once the board for this config is loaded (retries once on a network blip). */
export async function ensureBoard(config: GameConfig): Promise<void> {
  if (boardLoaded(config)) return; // already here (or the full library is installed)
  const n = Math.floor(boardIndex(config) / BOARD_CHUNK);
  try { await loadChunk(n); } catch { await loadChunk(n); }
}

/** Warm the cache in the background (e.g. today's daily board). Errors are ignored. */
export function prefetchBoard(config: GameConfig) { ensureBoard(config).catch(() => {}); }
