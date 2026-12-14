/**
 * Browsers report both mice and trackpads as pointerType "mouse", so we
 * infer which one from scroll (wheel) events, which differ a lot:
 *  - Trackpad: a stream of small, often fractional deltas, frequently with
 *    sideways (deltaX) movement, and momentum scrolling.
 *  - Mouse wheel: chunky steps (usually ~100–120px, or deltaMode = lines),
 *    almost never sideways.
 *
 * Until we've seen any scrolling we fall back on the platform: on a Mac the
 * pointer is usually a trackpad, so we assume that (being slightly too
 * forgiving with a real mouse costs little; punishing a trackpad costs a lot).
 * The result is remembered per device.
 */
export type PointerProfile = "touch" | "pen" | "trackpad" | "mouse";

const KEY = "ag.pointerKind";
let detected: "trackpad" | "mouse" | null = null;
let trackpadVotes = 0, mouseVotes = 0;

try {
  const v = localStorage.getItem(KEY);
  if (v === "trackpad" || v === "mouse") detected = v;
} catch { /* ignore */ }

export function startPointerDetection() {
  window.addEventListener("wheel", (e) => {
    const looksTrackpad =
      e.deltaMode === 0 &&
      (Math.abs(e.deltaX) > 0 || !Number.isInteger(e.deltaY) || Math.abs(e.deltaY) < 40);
    const looksMouse = e.deltaMode !== 0 || (Math.abs(e.deltaY) >= 90 && e.deltaX === 0 && Number.isInteger(e.deltaY));
    if (looksTrackpad) trackpadVotes++;
    else if (looksMouse) mouseVotes++;
    const total = trackpadVotes + mouseVotes;
    if (total >= 6) {
      const next = trackpadVotes >= mouseVotes ? "trackpad" : "mouse";
      if (next !== detected) {
        detected = next;
        try { localStorage.setItem(KEY, next); } catch { /* ignore */ }
      }
    }
  }, { passive: true });
}

function isMac(): boolean {
  const p = (navigator as any).userAgentData?.platform ?? navigator.platform ?? "";
  return /mac/i.test(p);
}

/** Map a PointerEvent.pointerType to the forgiveness profile to use. */
export function profileFor(pointerType: string): PointerProfile {
  if (pointerType === "touch") return "touch";
  if (pointerType === "pen") return "pen";
  if (detected) return detected;
  return isMac() ? "trackpad" : "mouse";
}
