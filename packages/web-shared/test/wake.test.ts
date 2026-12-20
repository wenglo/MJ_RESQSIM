// Bildschirm wach halten (Monitor und Instruktor auf dem iPad): Sperre bei Geste und nach Rückkehr erneut anfordern
import { describe, expect, it } from 'vitest';
import { keepScreenAwake } from '../src/wake';

function fakeDoc() {
  const ls = new Map<string, (() => void)[]>();
  const doc = {
    visibilityState: 'visible' as DocumentVisibilityState,
    addEventListener: (t: string, f: () => void) => { ls.set(t, [...(ls.get(t) ?? []), f]); },
    fire: (t: string) => { for (const f of ls.get(t) ?? []) f(); },
  };
  return doc;
}
function fakeLock(fail = false) {
  let releaseCb: (() => void) | null = null;
  const api = {
    n: 0,
    async request() {
      api.n++;
      if (fail) throw new Error('NotAllowedError');
      return { release: async () => {}, addEventListener: (_: 'release', f: () => void) => { releaseCb = f; } };
    },
    drop: () => releaseCb?.(),
  };
  return api;
}
const flush = () => new Promise((r) => setTimeout(r, 0));

describe('Bildschirm wach halten', () => {
  it('fordert an, hält, fordert nach Freigabe (Hintergrund) beim Zurückkehren erneut an', async () => {
    const doc = fakeDoc(), wl = fakeLock();
    const held = keepScreenAwake(doc as never, { wakeLock: wl });
    await flush();
    expect(held()).toBe(true);
    doc.fire('pointerdown'); await flush();
    expect(wl.n).toBe(1); // gehalten: kein zweites Anfordern bei jedem Antippen
    wl.drop(); doc.visibilityState = 'hidden'; doc.fire('visibilitychange'); await flush();
    expect(held()).toBe(false);
    doc.visibilityState = 'visible'; doc.fire('visibilitychange'); await flush();
    expect(held()).toBe(true);
    expect(wl.n).toBe(2);
  });
  it('ohne Geste abgelehnt: beim nächsten Antippen neuer Versuch; ohne API (http) kein Fehler', async () => {
    const doc = fakeDoc(), wl = fakeLock(true);
    const held = keepScreenAwake(doc as never, { wakeLock: wl });
    await flush();
    expect(held()).toBe(false);
    doc.fire('pointerdown'); await flush();
    expect(wl.n).toBe(2);
    const none = keepScreenAwake(fakeDoc() as never, {});
    await flush();
    expect(none()).toBe(false);
  });
});
