// Jakob and Markus: the files from tools/figures and what the page makes of them; mouth, arms
import { readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it, vi } from 'vitest';
import * as THREE from 'three';
import { createActor, elbow, HANDS, loudAt, mouthAt, sounds } from '../src/acting';
import { coarse, covered, normalsOf, readFigure, refine, siblings, skeletonOf, split, weightsFor } from '../src/figure';
import type { Track } from '../src/narration';

vi.mock('../src/materials', () => ({ mat: {}, canvasTexture: () => null, weave: null, seeded: () => () => 0 })); // no canvas in Node
vi.mock('../src/people/jakob.bin?inline', () => ({ default: '' })); vi.mock('../src/people/markus.bin?inline', () => ({ default: '' }));
const { shoe, SIZE } = await import('../src/people'), { DIFFUSE, onHand } = await import('../src/complexion');

const path = (who: string) => join(import.meta.dirname, `../src/people/${who}.bin`), load = (who: string) => readFigure(new Uint8Array(readFileSync(path(who))));
const track = (id: string) => JSON.parse(readFileSync(join(import.meta.dirname, `../voice/${id}.json`), 'utf8')) as Track;
const GARMENTS = ['jacket', 'trousers', 'shirt', 'collar', 'shirtcollar'];

describe.each(['jakob', 'markus'])('figure of %s', (who) => {
  const f = load(who);
  it('is small enough for the page', () => expect(statSync(path(who)).size).toBeLessThan(1_500_000));
  it.each(['skin', ...GARMENTS])('%s: faces, weights and places are sound', (name) => {
    const pos = f.get(`${name}.pos`), quads = f.get(`${name}.quads`), n = pos.length / 3, { bone, weight } = weightsFor(f, name);
    expect(Math.max(...quads)).toBeLessThan(n); expect(quads.length % 4).toBe(0);
    for (const v of pos) { expect(Number.isFinite(v)).toBe(true); expect(Math.abs(v)).toBeLessThan(11); }
    for (let i = 0; i < n; i++) { const s = weight[i * 4] + weight[i * 4 + 1] + weight[i * 4 + 2] + weight[i * 4 + 3]; expect(s).toBeCloseTo(1, 1); }
    expect(Math.max(...bone)).toBeLessThan(f.meta.bones.length);
  });
  it.each(['jacket', 'trousers'])('%s has no spikes and faces outwards', (name) => {
    const pos = f.get(`${name}.pos`), quads = f.get(`${name}.quads`), nor = normalsOf(pos, quads); let long = 0, out = 0;
    for (let i = 0; i < quads.length; i++) { const a = quads[i] * 3, b = quads[i % 4 === 3 ? i - 3 : i + 1] * 3; long = Math.max(long, Math.hypot(pos[a] - pos[b], pos[a + 1] - pos[b + 1], pos[a + 2] - pos[b + 2])); }
    for (let i = 0; i < pos.length; i += 3) if (pos[i + 2] > 1 && Math.abs(pos[i]) < 1 && nor[i + 2] > 0) out++; else if (pos[i + 2] > 1 && Math.abs(pos[i]) < 1) out--;
    expect(long).toBeLessThan(0.9); expect(out).toBeGreaterThan(100);
  });
  it('closes the eyes and opens the mouth', () => {
    const n = f.get('skin.pos').length / 3;
    for (const k of ['open', 'wide', 'round', 'press', 'part', 'smile', 'blink', 'brows', 'squint']) { const i = f.get(`face.${k}.i`); expect(i.length, k).toBeGreaterThan(20); expect(Math.max(...i)).toBeLessThan(n); expect(f.get(`face.${k}.d`).length).toBe(i.length * 3); }
    expect(Math.min(...f.get('face.open.d'))).toBeLessThan(-0.1);
  });
  it('the tongue goes down with the jaw instead of hiding the upper teeth', () => {
    const kind = f.get('skin.kind'), quads = f.get('skin.quads'), i = f.get('face.open.i'), d = f.get('face.open.d'), down = new Map(Array.from(i, (v, k) => [v, d[k * 3 + 1]]));
    const mean = (k: number) => { const v = new Set<number>(); for (let q = 0; q < quads.length; q++) if (kind[q >> 2] === k) v.add(quads[q]); return [...v].reduce((s, q) => s + (down.get(q) ?? 0), 0) / v.size; };
    expect(mean(2)).toBeLessThan(-0.08);
  });
  it('every finger has its place on the picture of the hand', () => {
    const uv = f.get('hand.uv'), kind = f.get('skin.kind'), quads = f.get('skin.quads'), row = new Map(Array.from(f.get('hand.i'), (v, k) => [v, k]));
    expect(f.meta.hand.map((q) => q.length)).toEqual([4, 4, 4, 4, 4]);
    const box: [number, number, number, number][] = [[0, 740, 0, 1024], [740, 1480, 0, 1024], [1480, 2048, 0, 512], [1480, 2048, 512, 1024]]; // back, palm, thumb twice
    for (let q = 0; q < quads.length; q++) { const k = kind[q >> 2]; if (k < 3) continue; const r = row.get(quads[q])!, o = k > 4 ? 2 : 0, [x, y] = onHand(k, uv[r * 4 + o], uv[r * 4 + o + 1]), [a, b, c, e] = box[k - 3]; expect(x >= a && x <= b && y >= c && y <= e, `${k}: ${x} ${y}`).toBe(true); }
  });
  it('has hair, brows and lashes; only Jakob a moustache', () => { for (const k of ['scalp', 'brow', 'lash']) expect(f.get(`hair.${k}`).length).toBeGreaterThan(1000); expect(f.has('hair.beard')).toBe(who === 'jakob'); });
  it('trousers rest on the shoes instead of cutting into them, with an even hem', () => { // the toe stuck out of the shoe and the hem looked torn
    const pos = f.get('trousers.pos'), [ground, fx, fz] = f.meta.foot; let worst = 1, low = 0;
    for (let i = 0; i < pos.length; i += 3) {
      if (pos[i + 1] > ground + 1.8) continue; low++;
      const q = Math.sign(pos[i]), x = (pos[i] - q * fx) * SIZE, y = (pos[i + 1] - ground + 0.22) * SIZE, z = (pos[i + 2] - fz + 0.2) * SIZE, c = Math.cos(0.2 * q), s = Math.sin(0.2 * q);
      worst = Math.min(worst, shoe(c * x - s * z, y, s * x + c * z));
    }
    expect(low).toBeGreaterThan(200); expect(worst).toBeGreaterThan(-0.012);
  });
  it('leaves out the skin of legs and feet, but never of the hands', () => {
    const out = covered(f), pos = f.get('skin.pos'), { bone, weight } = weightsFor(f, 'skin'); let feet = 0;
    for (let i = 0; i < out.length; i++) {
      let hand = 0; for (let k = 0; k < 4; k++) if (/^(hand|twist|f\d)/.test(f.meta.bones[bone[i * 4 + k]][0])) hand += weight[i * 4 + k];
      if (hand > 0.2) expect(out[i]).toBe(0); if (pos[i * 3 + 1] < f.meta.foot[0] + 1.5) { feet++; expect(out[i]).toBe(1); }
    }
    expect(feet).toBeGreaterThan(500);
  });
  it('bends its fingers into the palm and not backwards or sideways', () => { // they were stretched over the back of the hand
    const { skeleton, by, rest } = skeletonOf(f.meta), fig = new THREE.Group(), face = {} as Parameters<typeof createActor>[0]['face']; fig.add(skeleton.bones[0]); for (const k of ['open', 'wide', 'round', 'press', 'part', 'smile', 'blink', 'brows', 'squint'] as const) face[k] = 0;
    const actor = createActor({ by, rest, fig, eyes: [], face, smile: 0, seed: 1, blinkRest: 0 }); actor.update({ time: 0, dt: 0.1, voice: null, look: new THREE.Vector3(0, 8, 20), part: null, calm: true }); fig.updateMatrixWorld(true);
    for (const arm of actor.arms) {
      const at = (n: string) => by[n + arm.s].getWorldPosition(new THREE.Vector3()), palm = arm.palm.clone().applyQuaternion(by[`hand${arm.s}`].getWorldQuaternion(new THREE.Quaternion())), along = at('f31').sub(at('hand')).normalize(), aside = new THREE.Vector3().crossVectors(along, palm).normalize();
      for (const i of [2, 3, 4, 5]) { const a = at(`f${i}2`).sub(at(`f${i}1`)).normalize(), b = at(`f${i}3`).sub(at(`f${i}2`)).normalize(); expect(b.dot(palm)).toBeGreaterThan(a.dot(palm) + 0.15); expect(Math.abs(b.dot(aside))).toBeLessThan(0.3); }
    }
  });
  it('stands upright with both arms on the right side', () => { const { rest } = skeletonOf(f.meta); expect(rest.head.y).toBeGreaterThan(rest.hips.y); expect(rest.handL.x).toBeGreaterThan(1); expect(rest.handR.x).toBeLessThan(-1); });
});

it('Three.js still has the line of light that skin replaces', () => expect(THREE.ShaderChunk.lights_physical_pars_fragment).toContain(DIFFUSE));

describe('surfaces', () => {
  // a cube
  const quads = [0, 1, 2, 3, 7, 6, 5, 4, 0, 4, 5, 1, 1, 5, 6, 2, 2, 6, 7, 3, 3, 7, 4, 0], pos = [-1, -1, 1, 1, -1, 1, 1, 1, 1, -1, 1, 1, -1, -1, -1, 1, -1, -1, 1, 1, -1, -1, 1, -1];
  it('refining rounds a cube, keeps it closed and facing outwards', () => {
    const s = refine(quads, 8), p = s.apply(pos, 3, true), n = normalsOf(p, s.faces), sides = new Map<string, number>();
    expect(s.count).toBe(26); expect(s.faces.length).toBe(24 * 4);
    for (let i = 0; i < p.length; i += 3) { expect(p[i] * n[i] + p[i + 1] * n[i + 1] + p[i + 2] * n[i + 2]).toBeGreaterThan(0); expect(Math.hypot(p[i], p[i + 1], p[i + 2])).toBeLessThan(1.2); }
    for (let f = 0; f < 24; f++) for (let k = 0; k < 4; k++) { const a = s.faces[f * 4 + k], b = s.faces[f * 4 + ((k + 1) % 4)], key = a < b ? `${a},${b}` : `${b},${a}`; sides.set(key, (sides.get(key) ?? 0) + 1); }
    expect([...sides.values()].every((v) => v === 2)).toBe(true);
  });
  it('the coarse surface for the distance uses the corners of the fine one', () => {
    const s = refine(quads, 8), { from, tri, corners } = split(s.faces, () => [0, 0], false), far = coarse(corners, tri, siblings(Array.from({ length: 24 }, (_, f) => f >> 2)));
    expect(far.length).toBe(6 * 6); expect(new Set(far.map((i) => from[i]))).toEqual(new Set([0, 1, 2, 3, 4, 5, 6, 7]));
  });
  it('a seam in the pattern doubles the vertices there', () => { const { from, uv } = split([0, 1, 2, 3], (_, v) => [v < 2 ? 0.98 : 0.02, 0], true); expect(from).toEqual([0, 1, 2, 3]); expect(uv[4]).toBeCloseTo(1.02); });
});

describe('speaking', () => {
  it('knows open, round and closed sounds', () => {
    const [m, a] = sounds('Ma'), [u] = sounds('u'); expect(m[4]).toBe(1); expect(a[1]).toBe(1); expect(u[3]).toBe(1);
    expect(sounds('Ei').map((q) => q[1])).toEqual([1, 0.32]); expect(sounds('…')).toHaveLength(1);
  });
  it.each(['patient', 'monitor', 'core', 'audience'])('mouth follows the recording of %s and rests between the sentences', (id) => {
    const t = track(id); let most = 0; expect(Math.abs(t.loud.length * 0.04 - t.duration)).toBeLessThan(0.2);
    for (const s of t.sentences) for (const [, a, b] of s.words) { const m = mouthAt(t, (a + b) / 2); most = Math.max(most, m.open); for (const v of Object.values(m)) { expect(v).toBeGreaterThanOrEqual(0); expect(v).toBeLessThanOrEqual(1); } }
    expect(most).toBeGreaterThan(0.6);
    for (let i = 1; i < t.sentences.length; i++) expect(mouthAt(t, (t.sentences[i - 1].end + t.sentences[i].start) / 2)).toEqual({ open: 0, wide: 0, round: 0, press: 0 });
    expect(loudAt(t, -1)).toBe(0); expect(loudAt(t, t.duration + 5)).toBe(0);
  });
});

describe('arms', () => {
  it.each(Object.entries(HANDS))('%s: the elbow fits both lengths', (_, h) => {
    const s = new THREE.Vector3(1.9, 5.8, 0.2), a = 2.5, b = 2.4, at = h.at.clone().multiplyScalar(a + b).add(s), r = elbow(s, at, a, b, new THREE.Vector3(0.62, -0.75, -0.42));
    expect(r.elbow.distanceTo(s)).toBeCloseTo(a, 4); expect(r.elbow.distanceTo(r.hand)).toBeCloseTo(b, 4); expect(r.normal.length()).toBeCloseTo(1);
  });
  it('a hand out of reach stops at arm\'s length', () => { const s = new THREE.Vector3(), r = elbow(s, new THREE.Vector3(20, 0, 0), 2.5, 2.4, new THREE.Vector3(0, -1, 0)); expect(r.hand.x).toBeLessThan(4.9); });
});
