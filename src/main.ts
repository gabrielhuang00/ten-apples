import "./styles.css";
import { App } from "./ui/app";
import { installDeck } from "./ui/deck";
import { installBoardStore } from "./core/boardStore";

installDeck();

async function boot() {
  if (import.meta.env.MODE === "single") {
    // Single-file preview: no server to fetch board files from, so bundle them all.
    const { installFullLibrary } = await import("./core/fullLibrary");
    installFullLibrary();
  } else {
    installBoardStore();
  }
  new App();
}
void boot();
