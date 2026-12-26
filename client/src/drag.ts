import type { PointerEvent as Down } from 'react';

const HOLD = 350;
let held = false;
let dragged = false;
export const wasDrag = () => dragged;

document.addEventListener('touchstart', () => (held = false), { capture: true, passive: true });
document.addEventListener('touchmove', (e) => held && e.cancelable && e.preventDefault(), { passive: false });
document.addEventListener('touchend', (e) => {
  if (held && e.cancelable) e.preventDefault();
  held = false;
}, { passive: false });
document.addEventListener('touchcancel', () => (held = false));
document.addEventListener('contextmenu', (e) => held && e.preventDefault());

export function startDrag(e: Down, on: { move: (x: number, y: number) => void; end: (moved: boolean) => void }): () => void {
  const { clientX: x0, clientY: y0, pointerId } = e;
  const touch = e.pointerType === 'touch';
  let live = false;
  let moved = false;
  held = dragged = false;
  const lift = () => {
    live = dragged = true;
    held = touch;
    document.body.classList.add('dragging');
    on.move(x0, y0);
  };
  const timer = touch ? setTimeout(lift, HOLD) : undefined;
  const stop = (ok: boolean) => {
    clearTimeout(timer);
    document.body.classList.remove('dragging');
    removeEventListener('pointermove', move);
    removeEventListener('pointerup', up);
    removeEventListener('pointercancel', cancel);
    removeEventListener('keydown', key);
    setTimeout(() => (dragged = false), 0);
    on.end(ok && moved);
  };
  const move = (m: PointerEvent) => {
    if (m.pointerId !== pointerId) return;
    const far = Math.hypot(m.clientX - x0, m.clientY - y0) >= (touch ? 10 : 5);
    if (!live && !far) return;
    if (!live && touch) return stop(false);
    if (!live) lift();
    moved ||= far;
    on.move(m.clientX, m.clientY);
  };
  const up = (u: PointerEvent) => u.pointerId === pointerId && stop(true);
  const cancel = (c: PointerEvent) => c.pointerId === pointerId && stop(false);
  const key = (k: KeyboardEvent) => k.key === 'Escape' && stop(false);
  addEventListener('pointermove', move);
  addEventListener('pointerup', up);
  addEventListener('pointercancel', cancel);
  addEventListener('keydown', key);
  return () => stop(false);
}
