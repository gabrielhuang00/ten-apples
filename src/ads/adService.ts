import type { Entitlements } from "../commerce/entitlements";

/**
 * Every ad placement goes through here, by named slot. One entitlement check
 * (`ads:removed`) disables all of them. Never show ads during active play.
 */
export type AdSlot =
  | "results_banner"   // under the results card
  | "between_rounds"   // interstitial before "play again" (cap frequency!)
  | "menu_banner";

export interface AdNetwork {
  /** Render/fill the slot inside `container`. Resolve when done or failed. */
  show(slot: AdSlot, container: HTMLElement | null): Promise<void>;
  hide(slot: AdSlot): void;
}

/** Placeholder network — swap for AdinPlay / Google Ad Manager / etc. */
export class NoopAdNetwork implements AdNetwork {
  async show() {}
  hide() {}
}

export class AdService {
  private lastInterstitial = 0;
  constructor(
    private ent: Entitlements,
    private network: AdNetwork = new NoopAdNetwork(),
    private interstitialCooldownMs = 3 * 60_000,
  ) {}

  get enabled(): boolean {
    return !this.ent.has("ads:removed");
  }

  async show(slot: AdSlot, container: HTMLElement | null = null): Promise<void> {
    if (!this.enabled) return;
    if (slot === "between_rounds") {
      const now = Date.now();
      if (now - this.lastInterstitial < this.interstitialCooldownMs) return;
      this.lastInterstitial = now;
    }
    try { await this.network.show(slot, container); } catch { /* never block the game on ads */ }
  }

  hide(slot: AdSlot) { this.network.hide(slot); }
}
