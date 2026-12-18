// Breite Anordnung für Tablets quer: füllt die iPad-Breite, Drucker und Tasten bleiben sichtbar und überlappen nicht
import { describe, expect, it } from 'vitest';
import { FRONT_ASPECT, frontLayout, SCREEN } from '../src/front';

const inside = (v: { x: number; y: number; w: number; h: number }, r: { x: number; y: number; w: number; h: number }) =>
  r.x >= v.x && r.y >= v.y && r.x + r.w <= v.x + v.w && r.y + r.h <= v.y + v.h;

describe('Front: breite Anordnung (iPad quer)', () => {
  it('ist fast so breit wie das iPad (1180 × 820 / 796) und deutlich größer als die Original-Front', () => {
    expect(FRONT_ASPECT.wide).toBeGreaterThan(1.35);
    expect(FRONT_ASPECT.wide).toBeLessThan(1180 / 796 + 0.01);
    // Bildpunkte je Einheit bei 1180 × 820: mindestens 15 % größer als die Original-Front
    const px = (v: { w: number; h: number }) => Math.min(1180 / v.w, 820 / v.h);
    expect(px(frontLayout(true).view) / px(frontLayout(false).view)).toBeGreaterThan(1.15);
  });
  it('alle Tasten, Display, Druckerschacht und etwas austretendes Papier liegen im Ausschnitt, ohne Überlappung', () => {
    for (const wide of [false, true]) {
      const L = frontLayout(wide);
      for (const k of L.keys) expect(inside(L.view, k), `${k.id} (wide=${wide})`).toBe(true);
      expect(inside(L.view, SCREEN)).toBe(true);
      const P = L.printer;
      expect(inside(L.view, { x: P.x, y: P.y, w: P.w, h: P.h + 25 }), `Drucker (wide=${wide})`).toBe(true);
      const softBottom = Math.max(...L.keys.filter((k) => k.id.startsWith('SK')).map((k) => k.y + k.h));
      expect(P.y).toBeGreaterThan(softBottom);
      const pk = L.keys.find((k) => k.id === 'PRINT')!;
      expect(pk.x).toBeGreaterThan(P.x + P.w); // Drucken-Taste rechts neben dem Schacht
    }
    expect(frontLayout(true).logo).toBe(false);
    expect(frontLayout(false).logo).toBe(true);
  });
});
