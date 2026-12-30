// Run: npx tsx tests/board.test.ts
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { countMoves } from "../src/core/board";
import { createGame, applyMove } from "../src/core/engine";
import { MODES, PRACTICE_COUNT, PRACTICE_START, dailyNumber } from "../src/core/modes";
import { decodeReplay, encodeReplay, parseReplay, verifyReplay } from "../src/replay/format";

const daily = (date: string) => createGame(MODES.daily.build({ date }));

// Same seed, same board, forever: past leaderboards and shared replays depend on it.
const first200 = Array.from({ length: 200 }, (_, i) => createGame(MODES.zen.build({ seed: i })).cells.join("")).join("\n");
assert.equal(createHash("sha256").update(first200).digest("hex").slice(0, 16), "751b003acf875ea8");

const seen = new Set<string>();
for (let i = 0; i < 1000; i++) {
  const g = createGame(MODES.zen.build({ seed: i }));
  assert.equal(g.cells.length, 170);
  assert.ok(g.cells.every((v) => Number.isInteger(v) && v >= 1 && v <= 9));
  assert.equal(g.cells.reduce((a, b) => a + b, 0) % 10, 0);
  const n = countMoves(g.cells, g.config);
  assert.ok(n >= 76 && n <= 104, `seed ${i}: ${n} opening moves`);
  seen.add(g.cells.join());
}
assert.equal(seen.size, 1000);

// Dailies differ day to day, don't wrap after a year, and never overlap practice.
assert.notDeepEqual(daily("2027-01-01").cells, daily("2027-01-02").cells);
assert.notDeepEqual(daily("2026-12-14").cells, daily("2027-12-14").cells);
assert.ok(dailyNumber("2099-12-31") < PRACTICE_START);
for (let i = 0; i < 200; i++) {
  const s = MODES.classic.build().seed;
  assert.ok(s >= PRACTICE_START && s < PRACTICE_START + PRACTICE_COUNT);
}

// A replay survives being shared; one from the retired library is refused, not misplayed.
const g = daily("2027-01-01");
outer: for (let r = 0; r < 10; r++) for (let c = 0; c < 16; c++)
  if (applyMove(g, { rect: { r0: r, c0: c, r1: r, c1: c + 1 }, t: 1000 }).ok) break outer;
const rep = { v: 1 as const, mode: "daily", date: "2027-01-01", config: g.config, moves: g.moves, score: g.score, durationMs: 2000 };
assert.equal(g.score, 2);
assert.equal(decodeReplay(encodeReplay(rep))?.score, 2);
const old = encodeReplay({ ...rep, config: { ...rep.config, generator: "library" } });
assert.equal(parseReplay(old)?.config.generator, "library");
assert.equal(decodeReplay(old), null);
assert.throws(() => verifyReplay(parseReplay(old)!));

console.log("board tests passed");
