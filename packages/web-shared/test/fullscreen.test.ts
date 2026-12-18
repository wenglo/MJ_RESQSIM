// Vollbild am Tablet: beim Loslassen anfordern (Geste), nicht doppelt, nach Verlassen wieder
import { describe, expect, it } from 'vitest';
import { fullscreenOnTouch } from '../src/fullscreen';

function fakeDoc(api: 'std' | 'webkit' | 'none') {
  const ls = new Map<string, (() => void)[]>();
  const doc = {
    n: 0,
    fullscreenElement: null as Element | null,
    documentElement: {} as Record<string, unknown>,
    addEventListener: (t: string, f: () => void) => { ls.set(t, [...(ls.get(t) ?? []), f]); },
    fire: (t: string) => { for (const f of ls.get(t) ?? []) f(); },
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
    doc.fullscreenElement = null; // Nutzer hat das Vollbild verlassen
    doc.fire('touchend');
    expect(doc.n).toBe(2);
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
});
