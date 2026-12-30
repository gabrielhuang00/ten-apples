import "./styles.css";
import { App } from "./ui/app";
import { installDeck } from "./ui/deck";
import { ping } from "./net/api";
import { getPlayer } from "./net/identity";

installDeck();

function boot() {
  // Owner flag for the usage counter: open fruitbox.dev/#owner once on each of your own devices.
  if (location.hash === "#owner" || location.hash === "#notowner") {
    try { location.hash === "#owner" ? localStorage.setItem("ag.owner", "1") : localStorage.removeItem("ag.owner"); } catch { /* storage off */ }
    history.replaceState(null, "", location.pathname + location.search);
  }
  new App();
  ping("visit", "", getPlayer().id);
}
boot();
