import type { AdNetwork, AdSlot } from "./adService";

/**
 * Google AdSense. The AdSense script itself is loaded by index.html (it also
 * powers side rail ads on desktop). This class renders our own placements.
 *
 * Slot ids come from AdSense → Ads → By ad unit. A slot without an id is
 * simply skipped, so new placements can be added before their unit exists.
 */
export const ADSENSE_CLIENT = "ca-pub-4940308753521485";
const UNITS: Partial<Record<AdSlot, string>> = {
  results_banner: "6365906137", // "Gabriel" display unit, responsive
  // between_rounds: H5 Games Ads (adBreak) once enabled on the account
};

declare global { interface Window { adsbygoogle?: unknown[] } }

export class AdSenseNetwork implements AdNetwork {
  async show(slot: AdSlot, container: HTMLElement | null) {
    const unit = UNITS[slot];
    if (!unit || !container) return;
    // A fresh unit each time the screen opens (AdSense units can't be re-filled in place).
    container.innerHTML = "";
    const label = document.createElement("span");
    label.className = "ad-label";
    label.textContent = "Advertisement";
    const ins = document.createElement("ins");
    ins.className = "adsbygoogle";
    ins.style.display = "block";
    ins.dataset.adClient = ADSENSE_CLIENT;
    ins.dataset.adSlot = unit;
    ins.dataset.adFormat = "auto";
    ins.dataset.fullWidthResponsive = "true";
    container.append(label, ins);
    try { (window.adsbygoogle = window.adsbygoogle || []).push({}); }
    catch { /* script blocked (ad blocker, preview) or no fill: leave the space empty */ }
  }

  hide(slot: AdSlot) {
    if (slot === "results_banner") { const c = document.getElementById("ad-results"); if (c) c.innerHTML = ""; }
  }
}
