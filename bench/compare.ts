import { readFileSync } from "fs";
import { greedy, bestRandom, initialMoves } from "./solver";
import { createGame } from "../src/core/engine";
import { MODES } from "../src/core/modes";
import { installFullLibrary } from "../src/core/fullLibrary";
installFullLibrary();
const theirs = readFileSync(new URL("./fruitbox_boards.txt", import.meta.url), "utf8").split(/\s+/).filter(Boolean);
const ours = (scramble: number) => Array.from({ length: 100 }, (_, i) => createGame({ ...MODES.zen.build({ seed: 5000 + i }), scramble }).cells.join(""));
const stats = (name: string, boards: string[]) => {
  const g = boards.map(greedy), m = boards.map(initialMoves), b = boards.map((x) => bestRandom(x, 60));
  const avg = (a: number[]) => (a.reduce((p, q) => p + q, 0) / a.length).toFixed(1);
  const hist = new Array(10).fill(0); boards.forEach((x) => [...x].forEach((d) => hist[+d]++));
  console.log(`${name.padEnd(22)} greedy ${avg(g)}  movesAtStart ${avg(m)}  best-of-60 ${avg(b)}  perfect-found ${b.filter((x) => x === 170).length}/${boards.length}  digits% ${hist.slice(1).map((x) => Math.round(x / boards.length / 1.7)).join(" ")}`);
};
stats("fruitboxgame.com", theirs);
stats("ours (no scramble)", ours(0));
stats("ours (scramble 0.15)", ours(0.15));
