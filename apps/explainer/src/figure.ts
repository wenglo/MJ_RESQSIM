// Reads a figure made by tools/figures/build.py: skin with face morphs, garments and hair on one skeleton.
// Units in the file: 1 = 10 cm, face towards +z, the wearer's left is +x. All bones rest without rotation.
import * as THREE from 'three';

export interface Meta {
  bones: [string, number, number, number, number][];
  eyes: { at: [number, number, number]; r: number }[];
  marks: Record<'tip' | 'nasion' | 'sub' | 'mouth' | 'corner' | 'chin' | 'ear' | 'wing', [number, number, number]>;
  foot: number[];
  /** joints of the left hand on its flat map (see complexion.ts) */
  hand: [number, number][][];
  arrays: Record<string, { at: number; n: number; t: 'int8' | 'uint8' | 'int16' | 'uint16'; s?: number; k?: number }>;
}
export interface FigureFile { meta: Meta; get(name: string): ArrayLike<number> & Iterable<number>; has(name: string): boolean }

export function readFigure(bytes: Uint8Array): FigureFile {
  const buf = bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) as ArrayBuffer, n = new DataView(buf).getUint32(0, true), base = n + 4;
  const meta = JSON.parse(new TextDecoder().decode(new Uint8Array(buf, 4, n))) as Meta;
  const kinds = { int8: Int8Array, uint8: Uint8Array, int16: Int16Array, uint16: Uint16Array };
  return {
    meta, has: (k) => k in meta.arrays,
    get(k) {
      const a = meta.arrays[k]; if (!a) throw new Error(`no ${k} in the figure`);
      const raw = new kinds[a.t](buf, base + a.at, a.n); if (!a.s) return raw;
      const out = new Float32Array(a.n); for (let i = 0; i < a.n; i++) out[i] = raw[i] * a.s; return out;
    },
  };
}
export function fromDataUrl(url: string) {
  const s = atob(url.slice(url.indexOf(',') + 1)), b = new Uint8Array(s.length);
  for (let i = 0; i < s.length; i++) b[i] = s.charCodeAt(i);
  return b;
}

type Num = ArrayLike<number>;
/** One step of Catmull-Clark on quads. The rule only depends on the faces, so that it also refines morphs, weights and colours. */
export function refine(quads: Num, n: number) {
  const m = quads.length / 4, edge = new Map<number, number>(), ea: number[] = [], eb: number[] = [], sides: number[] = [], own = new Uint32Array(m * 4);
  for (let f = 0; f < m; f++) for (let k = 0; k < 4; k++) {
    const a = quads[f * 4 + k], b = quads[f * 4 + ((k + 1) % 4)], key = a < b ? a * 65536 + b : b * 65536 + a; let e = edge.get(key);
    if (e === undefined) { e = ea.length; edge.set(key, e); ea.push(a); eb.push(b); sides.push(0); }
    sides[e]++; own[f * 4 + k] = e;
  }
  const E = ea.length, count = n + m + E, faces = new Uint32Array(m * 16), val = new Float32Array(n), fval = new Float32Array(n), rim = new Uint8Array(n);
  for (let e = 0; e < E; e++) { val[ea[e]]++; val[eb[e]]++; if (sides[e] === 1) rim[ea[e]] = rim[eb[e]] = 1; }
  for (let i = 0; i < quads.length; i++) fval[quads[i]]++;
  for (let f = 0, o = 0; f < m; f++) for (let k = 0; k < 4; k++) { faces[o++] = quads[f * 4 + k]; faces[o++] = n + m + own[f * 4 + k]; faces[o++] = n + f; faces[o++] = n + m + own[f * 4 + ((k + 3) % 4)]; }
  return {
    faces, count,
    /** smooth = surface rule (positions, morphs), otherwise plain averages (colours, weights) */
    apply(v: Num, d: number, smooth: boolean) {
      const out = new Float32Array(count * d), q = new Float32Array(n), r = new Float32Array(n), g = new Float32Array(n);
      for (let c = 0; c < d; c++) {
        q.fill(0); r.fill(0); g.fill(0); const fsum = new Float32Array(E);
        for (let f = 0; f < m; f++) { let s = 0; for (let k = 0; k < 4; k++) s += v[quads[f * 4 + k] * d + c]; s /= 4; out[(n + f) * d + c] = s; for (let k = 0; k < 4; k++) { q[quads[f * 4 + k]] += s; fsum[own[f * 4 + k]] += s; } }
        for (let e = 0; e < E; e++) { const mid = (v[ea[e] * d + c] + v[eb[e] * d + c]) / 2; r[ea[e]] += mid; r[eb[e]] += mid; if (sides[e] === 1) { g[ea[e]] += mid; g[eb[e]] += mid; } out[(n + m + e) * d + c] = smooth && sides[e] > 1 ? (mid * 2 + fsum[e]) / 4 : mid; }
        for (let i = 0; i < n; i++) { const p = v[i * d + c]; out[i * d + c] = !smooth || !val[i] ? p : rim[i] ? (g[i] / 2 + p) / 2 : (q[i] / fval[i] + (2 * r[i]) / val[i] + (val[i] - 3) * p) / val[i]; }
      }
      return out;
    },
  };
}
export function normalsOf(pos: Num, quads: Num) {
  const n = new Float32Array(pos.length);
  for (let f = 0; f < quads.length; f += 4) {
    const a = quads[f] * 3, b = quads[f + 1] * 3, c = quads[f + 2] * 3, d = quads[f + 3] * 3;
    const ux = pos[c] - pos[a], uy = pos[c + 1] - pos[a + 1], uz = pos[c + 2] - pos[a + 2], vx = pos[d] - pos[b], vy = pos[d + 1] - pos[b + 1], vz = pos[d + 2] - pos[b + 2];
    const x = uy * vz - uz * vy, y = uz * vx - ux * vz, z = ux * vy - uy * vx;
    for (let k = 0; k < 4; k++) { const i = quads[f + k] * 3; n[i] += x; n[i + 1] += y; n[i + 2] += z; }
  }
  for (let i = 0; i < n.length; i += 3) { const l = Math.hypot(n[i], n[i + 1], n[i + 2]) || 1; n[i] /= l; n[i + 1] /= l; n[i + 2] /= l; }
  return n;
}
/** Splits vertices where the pattern has a seam: uv(face, vertex) may give one vertex several places. Returns the vertex list and the triangles. */
export function split(quads: Num, uvAt: (face: number, v: number) => [number, number], wrap: boolean) {
  const seen = new Map<number, number>(), from: number[] = [], uv: number[] = [], tri: number[] = [], corners: number[] = [];
  for (let f = 0; f < quads.length / 4; f++) {
    let first = 0; const id: number[] = [];
    for (let k = 0; k < 4; k++) {
      const v = quads[f * 4 + k], place = uvAt(f, v), b = place[1]; let a = place[0]; if (!k) first = a; else if (wrap) a -= Math.round(a - first);
      const key = (v * 32768 + Math.round((a + 2) * 4096)) * 32768 + Math.round((b + 2) * 4096); let i = seen.get(key);
      if (i === undefined) { i = from.length; seen.set(key, i); from.push(v); uv.push(a, b); }
      id.push(i);
    }
    tri.push(id[0], id[1], id[2], id[0], id[2], id[3]); corners.push(id[0]);
  }
  return { from, uv, tri, corners };
}
export const pickRows = (v: Num, from: number[], d: number) => { const out = new Float32Array(from.length * d); from.forEach((s, i) => { for (let c = 0; c < d; c++) out[i * d + c] = v[s * d + c]; }); return out; };

/** The same surface for far away: a refined mesh still holds the corners of the mesh it came from. groups = the four faces of each original one, wherever they lie in the list */
export function coarse(corners: number[], tri: number[], groups: Iterable<number[]>) {
  const out: number[] = [];
  for (const g of groups) if (g.length === 4) { const [a, b, c, d] = g.map((f) => corners[f]); out.push(a, b, c, a, c, d); } else for (const f of g) out.push(...tri.slice(f * 6, f * 6 + 6));
  return out;
}
/** Collects faces that came from the same original face, in the order of its corners */
export function siblings(origin: number[]) { const m = new Map<number, number[]>(); origin.forEach((o, f) => { const g = m.get(o); if (g) g.push(f); else m.set(o, [f]); }); return m.values(); }

/** The skeleton as Three.js bones; `bone.name` as in the file, `rest` = joint positions in the figure's own space */
export function skeletonOf(meta: Meta) {
  const rest = meta.bones.map(([, , x, y, z]) => new THREE.Vector3(x, y, z));
  const bones = meta.bones.map(([name, parent], i) => { const b = new THREE.Bone(); b.name = name; b.position.copy(rest[i]); if (parent >= 0) b.position.sub(rest[parent]); return b; });
  meta.bones.forEach(([, parent], i) => { if (parent >= 0) bones[parent].add(bones[i]); });
  bones[0].updateMatrixWorld(true);
  const by = Object.fromEntries(bones.map((b) => [b.name, b])), at = Object.fromEntries(meta.bones.map(([name], i) => [name, rest[i]]));
  return { skeleton: new THREE.Skeleton(bones), by, rest: at };
}
/** Skin that is always inside trousers and shoes (1 per vertex): below the hips, hanging on them. Hands reach as low, but have their own bones. */
export function covered(file: FigureFile) {
  const pos = file.get('skin.pos'), bone = file.get('skin.bone'), weight = file.get('skin.weight'), hips = file.meta.bones.findIndex(([n]) => n === 'hips');
  return Uint8Array.from({ length: pos.length / 3 }, (_, i) => { let w = 0; for (let k = 0; k < 4; k++) if (bone[i * 4 + k] === hips) w += weight[i * 4 + k]; return pos[i * 3 + 1] < 0 && w > 230 ? 1 : 0; });
}

/** Bone weights: 4 per vertex; refined ones are averages of 4 × 4, of which the strongest 4 stay */
export function weightsFor(file: FigureFile, name: string, step?: ReturnType<typeof refine>) {
  const bone = file.get(`${name}.bone`), weight = file.get(`${name}.weight`), n = bone.length / 4, B = file.meta.bones.length;
  if (!step) return { bone: Uint8Array.from(bone), weight: Float32Array.from(weight, (w) => w / 255) };
  const dense = new Float32Array(n * B); for (let i = 0; i < n * 4; i++) dense[(i >> 2) * B + bone[i]] += weight[i] / 255;
  const all = step.apply(dense, B, false), ob = new Uint8Array(step.count * 4), ow = new Float32Array(step.count * 4);
  for (let i = 0; i < step.count; i++) {
    let sum = 0;
    for (let k = 0; k < 4; k++) { let best = 0, at = 0; for (let b = 0; b < B; b++) if (all[i * B + b] > best) { best = all[i * B + b]; at = b; } if (best) all[i * B + at] = 0; ob[i * 4 + k] = at; ow[i * 4 + k] = best; sum += best; }
    for (let k = 0; k < 4; k++) ow[i * 4 + k] /= sum || 1;
  }
  return { bone: ob, weight: ow };
}
export function skinned(g: THREE.BufferGeometry, m: THREE.Material, s: THREE.Skeleton) {
  const o = new THREE.SkinnedMesh(g, m); o.castShadow = o.receiveShadow = true; o.frustumCulled = false; o.raycast = () => {};
  o.bind(s, new THREE.Matrix4()); return o;
}
