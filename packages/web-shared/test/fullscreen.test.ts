// Vollbild am Tablet: beim Loslassen anfordern (Geste), nicht doppelt, nach Verlassen wieder
import { describe, expect, it } from 'vitest';
import { blockZoom, fullscreenOnTouch } from '../src/fullscreen';

function fakeDoc(api: 'std' | 'webkit' | 'none') {
  const ls = new Map<string, ((e?: unknown) => void)[]>();
  const doc = {
    n: 0,
    fullscreenElement: null as Element | null,
    attrs: new Set<string>(),
    body: { toggleAttribute: (n: string, on: boolean) => { if (on) doc.attrs.add(n); else doc.attrs.delete(n); } },
    documentElement: {} as Record<string, unknown>,
    addEventListener: (t: string, f: (e?: unknown) => void) => { ls.set(t, [...(ls.get(t) ?? []), f]); },
    fire: (t: string, e: unknown = { pointerType: 'touch' }) => { for (const f of ls.get(t) ?? []) f(e); },
    types: () => [...ls.keys()],
  };
  const go = () => { doc.n++; doc.fullscreenElement = {} as Element; };
  if (api === 'std') doc.documentElement.requestFullscreen = async () => go();
  if (api === 'webkit') doc.documentElement.webkitRequestFullscreen = () => go();
  return doc;
}

describe('Vollbild beim Antippen', () => {
  it('fordert erst beim Loslassen an, einmal, und nach dem Verlassen erneut', () => {
    const doc = fakeDoc('std');
    expect(fullscreenOnTouch(doc as never)).toBe(true);
    expect(doc.types()).not.toContain('pointerdown'); // keine Geste nach Spezifikation
    doc.fire('touchend'); doc.fire('pointerup');
    expect(doc.n).toBe(1);
    doc.fire('fullscreenchange');
    expect(doc.attrs.has('data-fs')).toBe(true); // Seite hält ✕ und Statusleiste frei
    doc.fullscreenElement = null; // Nutzer hat das Vollbild verlassen
    doc.fire('fullscreenchange');
    expect(doc.attrs.has('data-fs')).toBe(false);
    doc.fire('touchend');
    expect(doc.n).toBe(2);
  });
  it('mouse click on a laptop: no fullscreen (the page would lay out anew under the cursor); finger and pen: yes', () => {
    const doc = fakeDoc('std');
    fullscreenOnTouch(doc as never);
    doc.fire('pointerup', { pointerType: 'mouse' });
    expect(doc.n).toBe(0);
    doc.fire('pointerup', { pointerType: 'pen' });
    expect(doc.n).toBe(1);
  });
  it('nutzt die WebKit-Variante und tut ohne Unterstützung nichts', () => {
    const wk = fakeDoc('webkit');
    expect(fullscreenOnTouch(wk as never)).toBe(true);
    wk.fire('pointerup');
    expect(wk.n).toBe(1);
    const none = fakeDoc('none');
    expect(fullscreenOnTouch(none as never)).toBe(false);
    expect(none.types()).toEqual([]);
  });
  it('Zoom-Sperre: Pinch (gesture*, zwei Finger) abgefangen, Wischen mit einem Finger nicht', () => {
    const ls = new Map<string, (e: unknown) => void>();
    blockZoom({ addEventListener: (t: string, f: (e: unknown) => void) => { ls.set(t, f); } } as never);
    const ev = (touches = 0) => { let stopped = false; return { touches: { length: touches }, preventDefault: () => { stopped = true; }, get stopped() { return stopped; } }; };
    const g = ev(); ls.get('gesturestart')!(g); expect(g.stopped).toBe(true);
    const two = ev(2); ls.get('touchmove')!(two); expect(two.stopped).toBe(true);
    const one = ev(1); ls.get('touchmove')!(one); expect(one.stopped).toBe(false);
  });
});
