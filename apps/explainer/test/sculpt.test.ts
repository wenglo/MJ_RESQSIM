// The sculpted manikin: closed surfaces, although the grid is only evaluated close to the surface
import { describe, expect, it } from 'vitest';
import { bodyGeometry, hair, jacket, lining, panel, zipLines } from '../src/sculpt';

describe('manikin', () => {
  it.each([['skin', 0.055, undefined], ['jacket', 0.075, jacket], ['lining', 0.06, lining], ['panel', 0.075, panel], ['hair', 0.06, hair]] as const)('%s has no holes', (_, step, field) => {
    const g = bodyGeometry(step, field), idx = g.index!.array, edges = new Map<string, number>();
    for (let i = 0; i < idx.length; i += 3) for (const [a, b] of [[0, 1], [1, 2], [2, 0]]) {
      const p = idx[i + a], q = idx[i + b], back = `${q},${p}`;
      if (edges.get(back)) edges.set(back, edges.get(back)! - 1); else edges.set(`${p},${q}`, (edges.get(`${p},${q}`) ?? 0) + 1);
    }
    expect(g.attributes.position.count).toBeGreaterThan(500);
    const at = g.attributes.position, open = [...edges].filter(([, n]) => n).map(([e]) => { const i = Number(e.split(',')[0]); return [at.getX(i), at.getY(i), at.getZ(i)].map((v) => v.toFixed(2)).join(' '); });
    expect(open).toEqual([]); // every edge is met by its neighbour in the other direction
    expect([...g.attributes.normal.array].every(Number.isFinite)).toBe(true);
  });
  it('has a zip that runs smoothly along the jacket', () => {
    for (const line of zipLines()) for (let i = 1; i < line.length; i++) expect(line[i].distanceTo(line[i - 1])).toBeLessThan(0.45);
  });
});
