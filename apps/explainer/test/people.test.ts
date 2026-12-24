// Jakob and Markus: closed, smooth surfaces and clothes that face outwards
import { describe, expect, it, vi } from 'vitest';
import * as THREE from 'three';

vi.mock('../src/materials', () => ({ mat: {}, canvasTexture: () => null, weave: null, seeded: () => () => 0 })); // no canvas in Node
const { browField, FACES, hairField, headField, loft, moustache } = await import('../src/people');
const { surface } = await import('../src/sculpt');

function faults(g: THREE.BufferGeometry, step: number) {
  const idx = g.index!.array, at = g.attributes.position, edges = new Map<string, number>(), p = new THREE.Vector3(), q = new THREE.Vector3(); const long: string[] = [];
  for (let i = 0; i < idx.length; i += 3) for (const [a, b] of [[0, 1], [1, 2], [2, 0]]) {
    const m = idx[i + a], n = idx[i + b], back = `${n},${m}`;
    if (edges.get(back)) edges.set(back, edges.get(back)! - 1); else edges.set(`${m},${n}`, (edges.get(`${m},${n}`) ?? 0) + 1);
    p.fromBufferAttribute(at, m); if (p.distanceTo(q.fromBufferAttribute(at, n)) > step * 3.2) long.push(p.toArray().map((v) => v.toFixed(2)).join(' '));
  }
  return { open: [...edges].filter(([, n]) => n).length, long: long.slice(0, 8), n: long.length };
}
const none = { open: 0, long: [], n: 0 };

describe('figures of Jakob and Markus', () => {
  it.each(['jakob', 'markus'] as const)('head of %s has no holes and no spikes', (who) => {
    const g = surface(headField(FACES[who]), 0.036, [-1, -1.85, -1.1], [2, 3, 2.2]);
    expect(g.attributes.position.count).toBeGreaterThan(3000); expect(faults(g, 0.036)).toEqual(none);
  });
  it.each(['jakob', 'markus'] as const)('hair of %s has no holes and no spikes', (who) => {
    expect(faults(surface(hairField(who), 0.036, [-1.1, -0.75, -1.25], [2.2, 2.3, 2.3]), 0.036)).toEqual(none);
  });
  it('eyebrows have no holes and no spikes', () => { for (const f of Object.values(FACES)) expect(faults(surface(browField(f, 1), 0.022, [-0.55, 0.1, 0.3], [1.1, 0.26, 0.56]), 0.022)).toEqual(none); });
  it('moustache has no holes and no spikes', () => { expect(faults(surface(moustache, 0.024, [-0.42, -0.68, 0.45], [0.84, 0.38, 0.48]), 0.024)).toEqual(none); });
  it.each([['upwards', 0, 2], ['downwards', 2, 0]])('clothes drawn %s face outwards', (_, from, to) => {
    const ring = (y: number) => ({ c: new THREE.Vector3(0, y, 0), rx: 1, rz: 0.7 }), g = loft([ring(from), ring(1), ring(to)], 24, 8), p = g.attributes.position, n = g.attributes.normal, uv = g.attributes.uv;
    for (let i = 0; i < p.count; i++) { expect(p.getX(i) * n.getX(i) + p.getZ(i) * n.getZ(i)).toBeGreaterThan(0); if (Math.abs(uv.getX(i) - 0.5) < 1e-6) expect(p.getZ(i)).toBeCloseTo(0.7); }
  });
});
