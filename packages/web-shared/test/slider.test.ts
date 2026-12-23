import { describe, expect, it } from 'vitest';
import { valueAt } from '../src/slider';

describe('Schieberegler unter dem Finger', () => {
  const r = { min: 0, max: 7, step: 1 };
  it('Enden und Mitte: der Griff bleibt innerhalb der Schiene', () => {
    expect(valueAt(100, 100, 390, 40, r)).toBe(0);
    expect(valueAt(120, 100, 390, 40, r)).toBe(0);
    expect(valueAt(470, 100, 390, 40, r)).toBe(7);
    expect(valueAt(9999, 100, 390, 40, r)).toBe(7);
    expect(valueAt(120 + 350 * (3 / 7), 100, 390, 40, r)).toBe(3);
  });
  it('kleine Schritte ohne Rundungsreste, Minimum ungleich 0', () => {
    expect(valueAt(50 + 20 + 100 * 0.3, 50, 140, 40, { min: 0, max: 1, step: 0.1 })).toBe(0.3);
    expect(valueAt(70, 50, 140, 40, { min: 20, max: 200, step: 5 })).toBe(20);
  });
});
