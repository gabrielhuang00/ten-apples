/**
 * Entitlements are the ONLY thing the game checks to unlock features.
 * Code asks `has("ads:removed")` — never "did they buy product X".
 * That lets you bundle, re-price and run promos without touching game code.
 *
 * Known entitlement ids (convention: "<area>:<thing>"):
 *   ads:removed        — never show ads
 *   skin:<skinId>      — may equip that skin
 */
export interface Entitlements {
  has(id: string): boolean;
  all(): string[];
  /** Subscribe to changes (e.g. purchase completes, user signs in). */
  onChange(fn: () => void): () => void;
}

export interface MutableEntitlements extends Entitlements {
  grant(ids: string[]): void;
  replaceAll(ids: string[]): void;
}

/**
 * Local implementation, for development and logged-out play.
 * Production: replace with a store that loads from your backend (e.g. a
 * Supabase `entitlements` table written by a Stripe webhook) and caches here.
 * The server is the source of truth; local storage is only a cache.
 */
export class LocalEntitlements implements MutableEntitlements {
  private set = new Set<string>();
  private listeners = new Set<() => void>();
  constructor(private storageKey = "ag.entitlements") {
    try {
      const raw = localStorage.getItem(storageKey);
      if (raw) (JSON.parse(raw) as string[]).forEach((x) => this.set.add(x));
    } catch { /* storage unavailable — start empty */ }
  }
  has(id: string) { return this.set.has(id); }
  all() { return [...this.set]; }
  grant(ids: string[]) { ids.forEach((x) => this.set.add(x)); this.persist(); }
  replaceAll(ids: string[]) { this.set = new Set(ids); this.persist(); }
  onChange(fn: () => void) { this.listeners.add(fn); return () => this.listeners.delete(fn); }
  private persist() {
    try { localStorage.setItem(this.storageKey, JSON.stringify(this.all())); } catch { /* ignore */ }
    this.listeners.forEach((f) => f());
  }
}
