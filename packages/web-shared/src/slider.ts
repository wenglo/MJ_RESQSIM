/**
 * Sliders for fingers (iPad Safari). A native range input leaves the swipe to the browser until it has recognised its knob:
 * in fullscreen Safari then drags the whole page away as a window. Here the slider takes the touch from the first contact on
 * (touchstart cancelled) and follows the finger itself; „input“ and „change“ are sent as usual.
 * The strip at the very bottom of the screen belongs to iPadOS (swipe up = switch app) and cannot be claimed by a page:
 * sliders must keep clear of it, see docs/UI_INSTRUKTOR.md.
 */
export interface Range { min: number; max: number; step: number }

/** value under the finger: the knob's middle travels from half a knob inside the left end to half a knob inside the right end */
export function valueAt(x: number, left: number, width: number, knob: number, r: Range): number {
  const f = Math.min(1, Math.max(0, (x - left - knob / 2) / Math.max(1, width - knob)));
  const v = r.min + Math.round((f * (r.max - r.min)) / r.step) * r.step;
  return Number(Math.min(r.max, v).toFixed(6));
}

const NEAR = 34; // px from the middle of the knob that count as a grip

/** sliders inside a list that scrolls only react near their knob (else scrolling would change values); [data-grab=all] everywhere */
export function touchSliders(doc: Document = document) {
  doc.addEventListener('touchstart', (e) => {
    const inp = e.target as HTMLInputElement;
    if (!(inp instanceof HTMLInputElement) || inp.type !== 'range' || inp.disabled || e.touches.length > 1) return;
    const r: Range = { min: Number(inp.min), max: Number(inp.max), step: Number(inp.step) || 1 };
    const box = inp.getBoundingClientRect(), knob = parseFloat(getComputedStyle(inp).getPropertyValue('--thumb')) || 36;
    const x0 = e.touches[0].clientX, id = e.touches[0].identifier;
    const at = box.left + knob / 2 + ((Number(inp.value) - r.min) / (r.max - r.min || 1)) * (box.width - knob);
    if (inp.dataset.grab !== 'all' && Math.abs(x0 - at) > NEAR) return;
    e.preventDefault();
    const before = inp.value;
    const set = (x: number) => {
      const v = String(valueAt(x, box.left, box.width, knob, r));
      if (v === inp.value) return;
      inp.value = v;
      inp.dispatchEvent(new Event('input', { bubbles: true }));
    };
    // gripped beside the middle of the knob: it keeps that distance and does not jump
    const off = Math.abs(x0 - at) <= NEAR ? x0 - at : 0;
    set(x0 - off);
    const move = (m: TouchEvent) => { const t = Array.from(m.touches).find((k) => k.identifier === id); m.preventDefault(); if (t) set(t.clientX - off); };
    const end = (u: TouchEvent) => {
      if (Array.from(u.touches).some((k) => k.identifier === id)) return;
      inp.removeEventListener('touchmove', move); inp.removeEventListener('touchend', end); inp.removeEventListener('touchcancel', end);
      if (inp.value !== before) inp.dispatchEvent(new Event('change', { bubbles: true }));
    };
    inp.addEventListener('touchmove', move, { passive: false });
    inp.addEventListener('touchend', end); inp.addEventListener('touchcancel', end);
  }, { passive: false });
}
