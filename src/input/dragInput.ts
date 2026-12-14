/**
 * Pointer-based drag input (mouse, touch and pen through one API).
 * Emits pixel coordinates relative to the canvas; the renderer converts them
 * to board cells (clamping anything outside the board to its edge).
 *
 * Robust to drags that leave the board or the window. The old version
 * listened only on the canvas and ignored every new press while a drag was
 * "active", so a single missed release froze the box for the rest of the
 * game. Releases go missing when:
 *   - the mouse is released outside the browser window (pointer capture
 *     isn't honoured everywhere, so `pointerup` never reaches the canvas);
 *   - pointer capture is lost (`lostpointercapture`), e.g. a pen leaves
 *     hover range or the OS steals the pointer;
 *   - the system cancels the pointer (`pointercancel`): Windows Ink gestures,
 *     palm rejection, a touch turning into a scroll.
 * Fixes: listen on window as well as the canvas, finish the drag on lost
 * capture / cancel / window blur, detect a release we never saw (a move
 * with no buttons pressed), and let a fresh press replace a stale drag.
 * A drag that ends any of these ways is still committed at its last known
 * position, so a valid 10 still counts.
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
    last = pos(e);
    h.onMove(...last);
  };

  const up = (e: PointerEvent) => {
    if (!active || e.pointerId !== active.id) return;
    finish(pos(e));
  };

  // Cancel / lost capture: keep what the player had selected and commit it.
  const lost = (e: PointerEvent) => { if (active && e.pointerId === active.id) finish(); };
  const blur = () => finish();
  const hidden = () => { if (document.visibilityState === "hidden") finish(); };

  el.addEventListener("pointerdown", down);
  el.addEventListener("lostpointercapture", lost);
  // Window-level listeners catch events even when capture isn't working.
  window.addEventListener("pointermove", move, { passive: false });
  window.addEventListener("pointerup", up);
  window.addEventListener("pointercancel", lost);
  window.addEventListener("blur", blur);
  document.addEventListener("visibilitychange", hidden);
  return () => {
    el.removeEventListener("pointerdown", down);
    el.removeEventListener("lostpointercapture", lost);
    window.removeEventListener("pointermove", move);
    window.removeEventListener("pointerup", up);
    window.removeEventListener("pointercancel", lost);
    window.removeEventListener("blur", blur);
    document.removeEventListener("visibilitychange", hidden);
  };
}
