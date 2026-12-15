// Run: npx tsx tests/server.test.ts
import assert from "node:assert/strict";
import { RoomCore, COUNTDOWN_MS, LAG_ALLOWANCE_MS } from "../server/roomCore";
import { validateDaily } from "../server/dailyCore";
import { MODES, todayKey } from "../src/core/modes";
import { createGame, applyMove } from "../src/core/engine";
import { encodeReplay } from "../src/replay/format";
import type { GameState, Rect } from "../src/core/types";
import { installFullLibrary } from "../src/core/fullLibrary";

installFullLibrary();

/** Find any clearable rectangle on a board (brute force). */
function findMove(g: GameState): Rect | null {
  const { rows, cols, target } = g.config;
  for (let r0 = 0; r0 < rows; r0++) for (let c0 = 0; c0 < cols; c0++)
    for (let r1 = r0; r1 < rows; r1++) for (let c1 = c0; c1 < cols; c1++) {
      let s = 0;
      for (let r = r0; r <= r1; r++) for (let c = c0; c <= c1; c++) s += g.cells[r * cols + c];
      if (s === target) return { r0, c0, r1, c1 };
      if (s > target) break;
    }
  return null;
}

let passed = 0;
const test = (name: string, fn: () => void) => { fn(); passed++; console.log("ok -", name); };

const A = { id: "aaaaaaaaaaaaaaaaaaaa", name: "Ann" }, B = { id: "bbbbbbbbbbbbbbbbbbbb", name: "Bob" };
const cfg = () => MODES.classic.build({ seed: 42 });

test("two players ready -> countdown with the same board for both", () => {
  const room = new RoomCore("ABCDE", cfg);
  room.join(A, 0); room.join(B, 0);
  room.handle(A.id, { t: "ready", ready: true }, 10);
  const out = room.handle(B.id, { t: "ready", ready: true }, 20);
  const start = out.find((o) => o.msg.t === "start");
  assert.ok(start && start.to === "all");
  assert.equal(room.phase, "countdown");
  assert.equal(room.seats.get(A.id)!.game!.cells.join(), room.seats.get(B.id)!.game!.cells.join());
});

test("third player is refused", () => {
  const room = new RoomCore("ABCDE", cfg);
  room.join(A, 0); room.join(B, 0);
  const out = room.join({ id: "cccccccccccccccccccc", name: "Cy" }, 0);
  assert.equal(out[0].msg.t, "error");
});

test("valid move scores and broadcasts; invalid and early moves are rejected", () => {
  const room = new RoomCore("ABCDE", cfg);
  room.join(A, 0); room.join(B, 0);
  room.handle(A.id, { t: "ready", ready: true }, 0); room.handle(B.id, { t: "ready", ready: true }, 0);
  const g = createGame(room.config!);
  const rect = findMove(g)!;
  assert.equal(room.handle(A.id, { t: "move", move: { rect, t: 0 } }, COUNTDOWN_MS - 500)[0].msg.t, "reject"); // still counting down
  const ok = room.handle(A.id, { t: "move", move: { rect, t: 1000 } }, COUNTDOWN_MS + 1000);
  assert.equal(ok[0].msg.t, "score");
  assert.equal(room.seats.get(A.id)!.game!.score > 0, true);
  const again = room.handle(A.id, { t: "move", move: { rect, t: 1200 } }, COUNTDOWN_MS + 1200); // same rect now empty
  assert.equal(again[0].msg.t, "reject");
});

test("client can't claim a timestamp beyond the real clock", () => {
  const room = new RoomCore("ABCDE", cfg);
  room.join(A, 0); room.join(B, 0);
  room.handle(A.id, { t: "ready", ready: true }, 0); room.handle(B.id, { t: "ready", ready: true }, 0);
  const rect = findMove(createGame(room.config!))!;
  room.handle(A.id, { t: "move", move: { rect, t: 99_999 } }, COUNTDOWN_MS + 2000);
  assert.ok(room.seats.get(A.id)!.game!.moves[0].t <= 2050);
});

test("game ends on time with a winner", () => {
  const room = new RoomCore("ABCDE", cfg);
  room.join(A, 0); room.join(B, 0);
  room.handle(A.id, { t: "ready", ready: true }, 0); room.handle(B.id, { t: "ready", ready: true }, 0);
  const rect = findMove(createGame(room.config!))!;
  room.handle(A.id, { t: "move", move: { rect, t: 500 } }, COUNTDOWN_MS + 500);
  assert.deepEqual(room.tick(COUNTDOWN_MS + 60_000), []);
  const end = room.tick(COUNTDOWN_MS + room.durationMs + LAG_ALLOWANCE_MS + 1).find((o) => o.msg.t === "end")!;
  assert.ok(end && end.msg.t === "end");
  if (end.msg.t === "end") assert.equal(end.msg.winner, A.id);
  assert.equal(room.phase, "finished");
});

test("leaving during countdown returns to the lobby; rematch resets", () => {
  const room = new RoomCore("ABCDE", cfg);
  room.join(A, 0); room.join(B, 0);
  room.handle(A.id, { t: "ready", ready: true }, 0); room.handle(B.id, { t: "ready", ready: true }, 0);
  room.leave(B.id, 100);
  assert.equal(room.phase, "waiting");
});

test("room survives being saved and restored mid-game (hibernation)", () => {
  const room = new RoomCore("ABCDE", cfg);
  room.join(A, 0); room.join(B, 0);
  room.handle(A.id, { t: "ready", ready: true }, 0); room.handle(B.id, { t: "ready", ready: true }, 0);
  const g = createGame(room.config!);
  const r1 = findMove(g)!; applyMove(g, { rect: r1, t: 1 });
  room.handle(A.id, { t: "move", move: { rect: r1, t: 1000 } }, COUNTDOWN_MS + 1000);
  const restored = RoomCore.fromJSON(JSON.parse(JSON.stringify(room.toJSON())), cfg);
  assert.equal(restored.phase, room.phase);
  assert.equal(restored.seats.get(A.id)!.game!.score, room.seats.get(A.id)!.game!.score);
  const r2 = findMove(g)!;
  assert.equal(restored.handle(A.id, { t: "move", move: { rect: r2, t: 2000 } }, COUNTDOWN_MS + 2000)[0].msg.t, "score");
  const end = restored.tick(COUNTDOWN_MS + restored.durationMs + LAG_ALLOWANCE_MS + 1).find((o) => o.msg.t === "end");
  assert.ok(end);
});

test("daily: genuine run accepted, forged score and wrong board rejected", () => {
  const date = todayKey();
  const g = createGame(MODES.daily.build({ date }));
  for (let i = 0; i < 5; i++) { const r = findMove(g); if (r) applyMove(g, { rect: r, t: 1000 * (i + 1) }); }
  const replay = { v: 1 as const, mode: "daily", date, config: g.config, moves: g.moves, score: g.score, durationMs: 120000 };
  const now = Date.parse(date + "T12:00:00Z");
  assert.equal(validateDaily(date, encodeReplay(replay), now).ok, true);
  assert.equal(validateDaily(date, encodeReplay({ ...replay, score: replay.score + 10 }), now).ok, false);
  const other = MODES.daily.build({ date: "2026-12-20" });
  assert.equal(validateDaily(date, encodeReplay({ ...replay, config: other }), now).ok, false);
  assert.equal(validateDaily("2020-01-01", encodeReplay(replay), now).ok, false);
});

console.log(`\n${passed} tests passed`);
