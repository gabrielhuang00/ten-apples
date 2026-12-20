import "./styles.css";
import { App } from "./ui/app";
import { installDeck } from "./ui/deck";
import { installBoardStore } from "./core/boardStore";
import { ping } from "./net/api";
import { getPlayer } from "./net/identity";

installDeck();

async function boot() {
  if (import.meta.env.MODE === "single") {
    // Single-file preview: no server to fetch board files from, so bundle them all.
    const { installFullLibrary } = await import("./core/fullLibrary");
    installFullLibrary();
  } else {
    installBoardStore();
  }
  // Owner flag for the usage counter: open fruitbox.dev/#owner once on each of your own devices.
  if (location.hash === "#owner" || location.hash === "#notowner") {
    try { location.hash === "#owner" ? localStorage.setItem("ag.owner", "1") : localStorage.removeItem("ag.owner"); } catch { /* storage off */ }
    history.replaceState(null, "", location.pathname + location.search);
  }
  new App();
  ping("visit", "", getPlayer().id);
}
void boot();
