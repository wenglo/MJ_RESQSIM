// The manikin: a signed distance field, turned into a smooth mesh (surface nets).
// Lies on its back: head towards -x, face towards +y, its right side towards +z.
import * as THREE from 'three';

const { hypot, min, max, abs } = Math;
export const smin = (a: number, b: number, k: number) => { const h = max(k - abs(a - b), 0) / k; return min(a, b) - h * h * k * 0.25; };
export const smax = (a: number, b: number, k: number) => -smin(-a, -b, k);
export function ell(x: number, y: number, z: number, cx: number, cy: number, cz: number, rx: number, ry: number, rz: number) {
  const px = x - cx, py = y - cy, pz = z - cz;
  const a = hypot(px / rx, py / ry, pz / rz), b = hypot(px / (rx * rx), py / (ry * ry), pz / (rz * rz));
  return b < 1e-6 ? -min(rx, ry, rz) : (a * (a - 1)) / b;
}
export function cap(x: number, y: number, z: number, a: number[], b: number[], r1: number, r2 = r1) {
  const bx = b[0] - a[0], by = b[1] - a[1], bz = b[2] - a[2], px = x - a[0], py = y - a[1], pz = z - a[2];
  const h = min(1, max(0, (px * bx + py * by + pz * bz) / (bx * bx + by * by + bz * bz)));
  return hypot(px - bx * h, py - by * h, pz - bz * h) - (r1 + (r2 - r1) * h);
}

export const WAIST = 3.05;
function torso(x: number, y: number, z: number) {
  let d = ell(x, y, z, 0.15, 1.0, 0, 2.35, 1.08, 1.66);
  d = smin(d, ell(x, y, z, 2.3, 0.92, 0, 2.3, 0.88, 1.5), 0.9);
  d = smin(d, cap(x, y, z, [-1.2, 0.98, 0], [-1.12, 0.92, 1.3], 0.62, 0.58), 0.7); // shoulders
  d = smin(d, ell(x, y, z, -0.95, 0.88, 1.56, 0.68, 0.66, 0.44), 0.35);
  d = smin(d, cap(x, y, z, [-2.35, 0.92, 0.1], [-1.35, 1.02, 0.85], 0.4, 0.45), 0.5); // trapezius
  d = smin(d, ell(x, y, z, -0.38, 1.66, 0.78, 0.88, 0.44, 0.82), 0.32); // chest muscle
  d = smin(d, cap(x, y, z, [-1.22, 1.72, 0.16], [-1.34, 1.5, 1.35], 0.1, 0.09), 0.26); // collar bone
  d = smax(d, -cap(x, y, z, [-0.95, 2.26, 0], [0.45, 2.36, 0], 0.2), 0.35); // breast bone
  d = smax(d, -cap(x, y, z, [0.95, 2.16, 0], [2.6, 2.02, 0], 0.17), 0.4); // midline of the belly
  d = smax(d, -ell(x, y, z, 1.95, 1.83, 0, 0.12, 0.16, 0.09), 0.12); // navel
  return smax(d, x - WAIST, 0.12);
}
function head(x: number, y: number, z: number) {
  let d = ell(x, y, z, -3.72, 1.02, 0, 1.0, 0.98, 0.8);
  d = smin(d, ell(x, y, z, -3.22, 1.36, 0, 0.62, 0.64, 0.56), 0.35); // face
  d = smin(d, cap(x, y, z, [-3.0, 1.0, 0.5], [-2.68, 1.62, 0.12], 0.2, 0.2), 0.32); // jaw
  d = smin(d, ell(x, y, z, -2.72, 1.75, 0, 0.17, 0.2, 0.2), 0.2); // chin
  d = smin(d, cap(x, y, z, [-3.83, 1.79, 0.08], [-3.76, 1.66, 0.46], 0.13, 0.12), 0.24); // brow
  d = smin(d, ell(x, y, z, -3.36, 1.62, 0.4, 0.2, 0.2, 0.17), 0.26); // cheek bone
  d = smax(d, -ell(x, y, z, -3.6, 1.97, 0.3, 0.13, 0.2, 0.18), 0.16); // eye socket
  d = smin(d, ell(x, y, z, -3.6, 1.7, 0.3, 0.12, 0.135, 0.165), 0.06); // closed lid
  d = smin(d, cap(x, y, z, [-3.7, 1.86, 0], [-3.32, 2.13, 0], 0.075, 0.105), 0.14); // nose
  d = smin(d, ell(x, y, z, -3.29, 2.0, 0.11, 0.085, 0.09, 0.075), 0.07);
  d = smin(d, cap(x, y, z, [-3.09, 1.955, 0], [-3.05, 1.87, 0.2], 0.055, 0.03), 0.09); // lips
  d = smin(d, cap(x, y, z, [-2.94, 1.95, 0], [-3.0, 1.87, 0.19], 0.06, 0.03), 0.08);
  d = smax(d, -cap(x, y, z, [-3.015, 2.0, 0], [-3.02, 1.92, 0.17], 0.022), 0.04); // mouth
  let ear = ell(x, y, z, -3.55, 1.02, 0.83, 0.27, 0.17, 0.1);
  ear = smax(ear, -ell(x, y, z, -3.55, 1.05, 0.93, 0.15, 0.08, 0.09), 0.06);
  return smin(d, ear, 0.08);
}
/** beyond these only the head or only the torso counts */
const HEAD = -2.5, CHEST = -1.7;
/** Distance to the body; symmetric about z = 0 */
export function body(x: number, y: number, zz: number) {
  const z = abs(zz);
  let d = x > CHEST ? torso(x, y, z) : x < HEAD ? head(x, y, z) : min(torso(x, y, z), head(x, y, z));
  if (x > -4 && x < -0.5) {
    let n = cap(x, y, z, [-3.1, 0.9, 0], [-1.3, 0.95, 0], 0.46, 0.56); // neck
    n = smin(n, cap(x, y, z, [-3.2, 1.0, 0.55], [-1.35, 1.52, 0.12], 0.12, 0.1), 0.2);
    d = smin(d, n, 0.3);
  }
  return max(d, 0.02 - y);
}
/** Height of the body surface seen from above */
export function topY(x: number, z: number) {
  let y = 2.9;
  for (let i = 0; i < 60; i++) { const d = body(x, y, z); if (d < 0.004) break; y -= d * 0.8; if (y < 0) return 0; }
  return y;
}
export type Field = (x: number, y: number, z: number) => number;
function normalAt(x: number, y: number, z: number, out: THREE.Vector3, body: Field = skin) {
  const e = 0.012; // four samples at the corners of a tetrahedron
  const a = body(x + e, y - e, z - e), b = body(x - e, y - e, z + e), c = body(x - e, y + e, z - e), d = body(x + e, y + e, z + e);
  return out.set(a - b - c + d, c + d - a - b, b + d - a - c).normalize();
}

const skin: Field = (x, y, z) => body(x, y, z);
export const bodyGeometry = (step = 0.055, body: Field = skin) => surface(body, step, [-4.95, -0.08, -2.75], [8.2, 2.6, 5.5], [HEAD, CHEST]);
/** Smooth closed mesh of a field inside a box (corner and size); seams = x at which the field may jump */
export function surface(body: Field, step: number, [x0, y0, z0]: number[], size: number[], seams: number[] = []) {
  const [nx, ny, nz] = size.map((q) => Math.ceil(q / step));
  const f = new Float32Array(nx * ny * nz), id = (i: number, j: number, k: number) => i + nx * (j + ny * k);
  for (let k = 0; k < nz; k++) for (let j = 0; j < ny; j++) for (let i = 0; i < nx;) {
    const d = body(x0 + i * step, y0 + j * step, z0 + k * step), side = d < 0 ? -1 : 1;
    const seam = seams.find((q) => x0 + i * step <= q) ?? Infinity; // the field jumps there
    // far from the surface the next samples cannot reach it: fill in the least possible distance instead of evaluating
    for (let q = 0, free = max(1, Math.floor((abs(d) * 0.4) / step)); q < free && i < nx && (!q || x0 + i * step <= seam); q++, i++) f[id(i, j, k)] = d - side * q * step;
  }
  const vert = new Int32Array(nx * ny * nz).fill(-1), pos: number[] = [], idx: number[] = [];
  const C = [[0, 0, 0], [1, 0, 0], [0, 1, 0], [1, 1, 0], [0, 0, 1], [1, 0, 1], [0, 1, 1], [1, 1, 1]];
  const E = [[0, 1], [2, 3], [4, 5], [6, 7], [0, 2], [1, 3], [4, 6], [5, 7], [0, 4], [1, 5], [2, 6], [3, 7]];
  for (let k = 0; k < nz - 1; k++) for (let j = 0; j < ny - 1; j++) for (let i = 0; i < nx - 1; i++) {
    if (min(abs(f[id(i, j, k)]), abs(f[id(i + 1, j, k)]), abs(f[id(i, j, k + 1)])) > step * 3.5) continue; // no surface in this cell
    const v = C.map(([a, b, c]) => f[id(i + a, j + b, k + c)]);
    const inside = v.filter((q) => q < 0).length;
    if (!inside || inside === 8) continue;
    let sx = 0, sy = 0, sz = 0, n = 0;
    for (const [a, b] of E) if (v[a] < 0 !== v[b] < 0) {
      const t = v[a] / (v[a] - v[b]);
      sx += C[a][0] + t * (C[b][0] - C[a][0]); sy += C[a][1] + t * (C[b][1] - C[a][1]); sz += C[a][2] + t * (C[b][2] - C[a][2]); n++;
    }
    vert[id(i, j, k)] = pos.length / 3;
    pos.push(x0 + (i + sx / n) * step, y0 + (j + sy / n) * step, z0 + (k + sz / n) * step);
  }
  const quad = (a: number, b: number, c: number, d: number, flip: boolean) => { if (min(a, b, c, d) >= 0) idx.push(...(flip ? [a, c, b, a, d, c] : [a, b, c, a, c, d])); };
  for (let k = 1; k < nz - 1; k++) for (let j = 1; j < ny - 1; j++) for (let i = 1; i < nx - 1; i++) {
    const s = f[id(i, j, k)] < 0;
    if (s !== f[id(i + 1, j, k)] < 0) quad(vert[id(i, j - 1, k - 1)], vert[id(i, j, k - 1)], vert[id(i, j, k)], vert[id(i, j - 1, k)], !s);
    if (s !== f[id(i, j + 1, k)] < 0) quad(vert[id(i - 1, j, k - 1)], vert[id(i - 1, j, k)], vert[id(i, j, k)], vert[id(i, j, k - 1)], !s);
    if (s !== f[id(i, j, k + 1)] < 0) quad(vert[id(i - 1, j - 1, k)], vert[id(i, j - 1, k)], vert[id(i, j, k)], vert[id(i - 1, j, k)], !s);
  }
  // pull the vertices onto the exact surface and take the normals from the field: smooth even with a coarse grid
  const nor = new Float32Array(pos.length), uv = new Float32Array((pos.length / 3) * 2), n = new THREE.Vector3();
  for (let i = 0; i < pos.length; i += 3) {
    for (let r = 0; r < 2; r++) { normalAt(pos[i], pos[i + 1], pos[i + 2], n, body); const d = body(pos[i], pos[i + 1], pos[i + 2]) * 0.8; pos[i] -= n.x * d; pos[i + 1] -= n.y * d; pos[i + 2] -= n.z * d; }
    normalAt(pos[i], pos[i + 1], pos[i + 2], n, body); n.toArray(nor, i);
    uv[(i / 3) * 2] = pos[i] * 1.5; uv[(i / 3) * 2 + 1] = pos[i + 2] * 1.5;
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('normal', new THREE.BufferAttribute(nor, 3));
  g.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
  g.setIndex(idx);
  return g;
}

/** Moulded hair: a cap on the head behind the hair line, with soft strands */
export const hair: Field = (x, y, z) => x > -2.9 ? 1 : max(body(x, y, z) - 0.045 - 0.012 * Math.sin(z * 24 + x * 7), (y - 1.72 + 1.32 * (x + 4.15)) * 0.6);
// Training jacket after the manufacturer's photo: grey with a magenta collar and zip, dark blue panels at the flanks.
// Zipped open down to the belly, so that the pads stick to the skin. Patient's left is -z.
/** half of the opening as an angle around the long axis of the body, at each x; negative = closed */
const OPEN = { right: [[-2.3, 0.6], [-1.75, 0.82], [-1.2, 1.18], [0.05, 1.18], [0.55, 0.66], [1.8, 0.6], [2.3, -0.2]], left: [[-2.3, 0.6], [-1.75, 0.82], [-1.2, 0.95], [-0.1, 0.9], [0.42, 1.62], [1.66, 1.62], [1.95, 0.62], [2.3, -0.2]] };
function opening(x: number, z: number) {
  const k = z < 0 ? OPEN.left : OPEN.right;
  if (x <= k[0][0]) return k[0][1];
  for (let i = 1; i < k.length; i++) if (x < k[i][0]) { const t = (x - k[i - 1][0]) / (k[i][0] - k[i - 1][0]); return k[i - 1][1] + (k[i][1] - k[i - 1][1]) * t * t * (3 - 2 * t); }
  return k[k.length - 1][1];
}
/** how far a point is inside the opening (> 0) or under the cloth (< 0) */
const gap = (x: number, y: number, z: number) => (opening(x, z) - Math.atan2(abs(z), y - 1)) * hypot(z, y - 1) * 0.6;
const NECK = -2.25;
/** thickness of the cloth: folds, and a collar that stands away from the neck */
const cloth = (x: number, z: number) => 0.085 + 0.2 * min(1, max(0, (-1.6 - x) / 0.5)) + 0.02 * Math.sin(x * 4.6 + z * 2.1 + Math.sin(z * 2.7 + x)) + 0.008 * Math.sin(x * 9 - z * 5);
export const jacket: Field = (x, y, z) => max(body(x, y, z) - cloth(x, z), gap(x, y, z), NECK - x, x - WAIST - 0.07, 0.01 - y);
/** magenta lining of the collar */
export const lining: Field = (x, y, z) => max(body(x, y, z) - cloth(x, z) + 0.05, gap(x, y, z) - 0.03, x + 1.7, NECK - 0.07 - x, 0.01 - y);
/** Course of the zip on the jacket: along both edges of the opening, and closed over the belly */
export function zipLines(): THREE.Vector3[][] {
  const at = (x: number, a: number, z: number) => { // from outside towards the long axis of the body
    let r = 2.4; const s = Math.sign(z) * Math.sin(a), c = Math.cos(a);
    for (let i = 0; i < 80; i++) { const d = body(x, 1 + c * r, s * r) - cloth(x, s * r) - 0.01; if (d < 0.003) break; r -= d * 0.7; }
    return new THREE.Vector3(x, 1 + c * r, s * r);
  };
  const edge = (z: number) => { const p: THREE.Vector3[] = []; for (let x = NECK; x < 2.6; x += 0.03) { const a = opening(x, z); if (a < 0.03) break; p.push(at(x, a, z)); } return p; };
  const belly: THREE.Vector3[] = []; for (let x = 2.22; x <= WAIST + 0.05; x += 0.1) belly.push(at(x, 0, 1));
  return [[...edge(1), belly[0]], [...edge(-1), belly[0]], belly];
}
/** dark blue panels at the flanks */
export const panel: Field = (x, y, z) => max(body(x, y, z) - cloth(x, z) - 0.012, gap(x, y, z), (0.92 - Math.atan2(abs(z), y - 1)) * 0.6, (0.75 + 0.35 * (y - 1) - x) * 0.8, x - WAIST - 0.082, 0.01 - y);
/** Height of the surface seen from above, on the jacket where it covers the skin */
export function clothY(x: number, z: number) { const y = topY(x, z); return x > NECK && x < WAIST && gap(x, y, z) < 0.08 ? y + cloth(x, z) + 0.04 : y; }

/** A patch with rounded corners that follows the skin (electrodes, pads) */
export function drape(cx: number, cz: number, w: number, h: number, angle: number, lift: number, round = 0.25, tilt = 0) {
  // seen from above, or from the side: tilt = angle around the long axis of the body
  const up = [Math.cos(tilt), Math.sin(tilt)], along = [-up[1], up[0]];
  const n = 26, pos: number[] = [], idx: number[] = [], c = Math.cos(angle), s = Math.sin(angle), nv = new THREE.Vector3();
  for (let layer = 0; layer < 2; layer++) for (let j = 0; j <= n; j++) for (let i = 0; i <= n; i++) {
    let u = (i / n) * 2 - 1, v = (j / n) * 2 - 1;
    const q = max(abs(u), abs(v)), l = hypot(u, v) || 1, squeeze = 1 - round * (1 - q / l) * 1.4; // square → rounded square
    u *= squeeze; v *= squeeze;
    const x = cx + (u * w * c - v * h * s) / 2, side = (tilt ? 0 : cz) + (u * w * s + v * h * c) / 2;
    let far = 2.9;
    const at = (r: number) => [(tilt ? 1.0 : 0) + up[0] * r + along[0] * side, up[1] * r + along[1] * side];
    for (let q = 0; q < 60; q++) { const [yy, zz] = at(far), d = body(x, yy, zz); if (d < 0.004) break; far -= d * 0.8; }
    const [y, z] = at(far);
    normalAt(x, y, z, nv);
    const edge = q > 0.93 ? 0.35 : 1, o = layer ? 0.002 : lift * edge;
    pos.push(x + nv.x * o, y + nv.y * o, z + nv.z * o);
  }
  const m = n + 1;
  for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) { const a = j * m + i; idx.push(a, a + m, a + 1, a + 1, a + m, a + m + 1); }
  const rim: number[] = [];
  for (let i = 0; i < n; i++) rim.push(i); for (let j = 0; j < n; j++) rim.push(j * m + n);
  for (let i = n; i > 0; i--) rim.push(n * m + i); for (let j = n; j > 0; j--) rim.push(j * m);
  rim.forEach((a, i) => { const b = rim[(i + 1) % rim.length], o = m * m; idx.push(a, b, a + o, b, b + o, a + o); });
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setIndex(idx); g.computeVertexNormals();
  return g;
}
