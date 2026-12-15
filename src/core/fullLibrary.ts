import { BOARDS } from "./boardLibrary";
import { BOARD_COUNT, BOARD_LEN } from "./boardMeta";
import { setBoardSource } from "./board";

/** Make every board available synchronously (server, tests, single-file preview). */
export function installFullLibrary() {
  setBoardSource({ get: (i) => (i >= 0 && i < BOARD_COUNT ? BOARDS.slice(i * BOARD_LEN, (i + 1) * BOARD_LEN) : null) });
}
