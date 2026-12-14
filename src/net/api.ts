import type { LeaderboardResponse, SubmitResponse } from "./protocol";
import type { PlayerInfo } from "./protocol";

/** Online features need the real server; previews (file://, sandboxed frames) run offline. */
let available: Promise<boolean> | null = null;
export function serverAvailable(): Promise<boolean> {
  if (!available) {
    available = location.protocol.startsWith("http")
      ? fetch("/api/health", { cache: "no-store" }).then((r) => r.ok).catch(() => false)
      : Promise.resolve(false);
  }
  return available;
}

async function call<T>(path: string, init?: RequestInit): Promise<T> {
  const r = await fetch(path, { ...init, headers: { "content-type": "application/json", ...(init?.headers ?? {}) } });
  const data = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error((data as { error?: string }).error ?? `HTTP ${r.status}`);
  return data as T;
}

export const Api = {
  submitDaily: (date: string, player: PlayerInfo, replay: string) =>
    call<SubmitResponse>(`/api/daily/${date}/submit`, { method: "POST", body: JSON.stringify({ player, replay }) }),
  dailyTop: (date: string, playerId: string) =>
    call<LeaderboardResponse>(`/api/daily/${date}/top?player=${encodeURIComponent(playerId)}`),
  dailyReplay: (date: string, replayId: string) =>
    call<{ name: string; replay: string }>(`/api/daily/${date}/replay/${encodeURIComponent(replayId)}`),
  newRoom: () => call<{ code: string }>(`/api/room/new`, { method: "POST" }),
};

export function wsUrl(path: string): string {
  return `${location.protocol === "https:" ? "wss" : "ws"}://${location.host}${path}`;
}
