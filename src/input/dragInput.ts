/**
 * Pointer-based drag input (mouse, touch and pen through one API).
 * Emits pixel coordinates relative to the canvas; the renderer converts them
 * to board cells (clamping anything outside the board to its edge).
 *
 * Built to survive drags that leave the board, the page or the window:
 *  - Releases are heard on window as well as the canvas, so a release
 *    outside the board still ends the drag.
 *  - Losing pointer capture does NOT end the drag. Browsers drop capture as
 *    soon as a pointer leaves the viewport (a finger sliding off the side of
 *    a phone screen, a mouse leaving the pane) while the button/finger is
 *    still down. Ending the drag there made it "freeze": the box vanished
 *    and moving back onto the board did nothing. This hit the left and
 *    right edges in particular because the board touches the screen sides.
 *    Window listeners keep receiving that pointer's moves and its release.
 *  - The drag ends on a real release, a system cancel (`pointercancel`),
 *    a move with no buttons pressed (the release happened somewhere we
 *    couldn't hear it), window blur, or the page being hidden. It's then
 *    committed at its last known position, so a valid 10 still counts.
 *  - A fresh press always replaces a stale drag.
 */
export interface DragHandlers {
  onStart(x: number, y: number, pointerType: string): void;
  onMove(x: number, y: number): void;
  onEnd(x: number, y: number): void;
  onCancel(): void;
}

export function attachDrag(el: HTMLElement, h: DragHandlers): () => void {
  let active: { id: number; type: string } | null = null;
  let last: readonly [number, number] = [0, 0];

  const pos = (e: PointerEvent) => {
    const r = el.getBoundingClientRect();
    return [e.clientX - r.left, e.clientY - r.top] as const;
  };

  const finish = (at?: readonly [number, number]) => {
    if (!active) return;
    const id = active.id;
    active = null;
    try { if (el.hasPointerCapture?.(id)) el.releasePointerCapture(id); } catch { /* ignore */ }
    h.onEnd(...(at ?? last));
  };

  const down = (e: PointerEvent) => {
    if (e.pointerType === "mouse" && e.button !== 0) return; // left button only
    if (active) {
      // A second finger during a real touch drag: ignore it.
      if (active.type === "touch" && e.pointerType === "touch" && !e.isPrimary) return;
      // Otherwise the previous drag lost its release somewhere: end it first.
      finish();
    }
    active = { id: e.pointerId, type: e.pointerType };
    recapture = false;
    last = pos(e);
    try { el.setPointerCapture(e.pointerId); } catch { /* synthetic or already-released pointer */ }
    e.preventDefault();
    h.onStart(...last, e.pointerType);
  };

  const move = (e: PointerEvent) => {
    if (!active || e.pointerId !== active.id) return;
    // Mouse/pen moving with no button held = we missed the release (e.g. it
    // happened outside the window). End the drag where it last was.
    if (e.pointerType !== "touch" && e.buttons === 0) return finish();
    e.preventDefault();
    if (recapture) { try { el.setPointerCapture(e.pointerId); recapture = false; } catch { /* still outside */ } }
    last = pos(e);
    h.onMove(...last);
  };
  const up = (e: PointerEvent) => {
    if (!active || e.pointerId !== active.id) return;
    finish(pos(e));
  };

  // System cancel: keep what the player had selected and commit it.
  const cancel = (e: PointerEvent) => { if (active && e.pointerId === active.id) finish(); };
  // Capture lost while still pressed (pointer left the viewport): keep the drag
  // going; window listeners still get its moves and release. Try to re-capture
  // once it's back over the page.
  const lost = (e: PointerEvent) => { if (active && e.pointerId === active.id) recapture = true; };
  let recapture = false;
  const blur = () => finish();
  const hidden = () => { if (document.visibilityState === "hidden") finish(); };

  el.addEventListener("pointerdown", down);
  el.addEventListener("lostpointercapture", lost);
  // Window-level listeners catch events even when capture isn't working.
  window.addEventListener("pointermove", move, { passive: false });
  window.addEventListener("pointerup", up);
  window.addEventListener("pointercancel", cancel);
  window.addEventListener("blur", blur);
  document.addEventListener("visibilitychange", hidden);
  return () => {
    el.removeEventListener("pointerdown", down);
    el.removeEventListener("lostpointercapture", lost);
    window.removeEventListener("pointermove", move);
    window.removeEventListener("pointerup", up);
    window.removeEventListener("pointercancel", cancel);
    window.removeEventListener("blur", blur);
    document.removeEventListener("visibilitychange", hidden);
  };
}
