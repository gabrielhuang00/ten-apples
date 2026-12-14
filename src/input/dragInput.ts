/**
 * Pointer-based drag input (mouse, touch and pen through one API).
 * Emits pixel coordinates relative to the canvas; the renderer converts them
 * to board cells. Keeps input independent of rendering and game rules.
 */
export interface DragHandlers {
  onStart(x: number, y: number, pointerType: string): void;
  onMove(x: number, y: number): void;
  onEnd(x: number, y: number): void;
  onCancel(): void;
}

export function attachDrag(el: HTMLElement, h: DragHandlers): () => void {
  let active: number | null = null;
  const pos = (e: PointerEvent) => {
    const r = el.getBoundingClientRect();
    return [e.clientX - r.left, e.clientY - r.top] as const;
  };
  const down = (e: PointerEvent) => {
    if (active !== null) return;
    active = e.pointerId;
    try { el.setPointerCapture(e.pointerId); } catch { /* synthetic or already-released pointer */ }
    e.preventDefault();
    h.onStart(...pos(e), e.pointerType);
  };
  const move = (e: PointerEvent) => {
    if (e.pointerId !== active) return;
    e.preventDefault();
    h.onMove(...pos(e));
  };
  const up = (e: PointerEvent) => {
    if (e.pointerId !== active) return;
    active = null;
    h.onEnd(...pos(e));
  };
  const cancel = (e: PointerEvent) => {
    if (e.pointerId !== active) return;
    active = null;
    h.onCancel();
  };
  el.addEventListener("pointerdown", down);
  el.addEventListener("pointermove", move);
  el.addEventListener("pointerup", up);
  el.addEventListener("pointercancel", cancel);
  return () => {
    el.removeEventListener("pointerdown", down);
    el.removeEventListener("pointermove", move);
    el.removeEventListener("pointerup", up);
    el.removeEventListener("pointercancel", cancel);
  };
}
