import { cleanName, type PlayerInfo } from "./protocol";

/**
 * Lightweight identity until real accounts exist: a random, unguessable id
 * kept on this device, plus a display name. The id is never shown to other
 * players, so nobody can post scores as you without access to your browser.
 */
const KEY = "ag.player.v1";

export function getPlayer(): PlayerInfo & { named: boolean } {
  try {
    const raw = localStorage.getItem(KEY);
    if (raw) { const p = JSON.parse(raw); if (p.id && p.id.length >= 16) return { id: p.id, name: cleanName(p.name), named: !!p.named }; }
  } catch { /* ignore */ }
  const id = Array.from(crypto.getRandomValues(new Uint8Array(16)), (b) => b.toString(16).padStart(2, "0")).join("");
  const p = { id, name: "Player", named: false };
  try { localStorage.setItem(KEY, JSON.stringify(p)); } catch { /* ignore */ }
  return p;
}

export function setName(name: string): PlayerInfo {
  const p = getPlayer();
  const next = { id: p.id, name: cleanName(name), named: true };
  try { localStorage.setItem(KEY, JSON.stringify(next)); } catch { /* ignore */ }
  return next;
}
