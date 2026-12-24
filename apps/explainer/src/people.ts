// Jakob and Markus as stylised figures in the new uniform of the Red Cross Salzburg (yellow jacket, red trousers).
// Faces modelled after photos, uniform after the manufacturer's drawings; no photo is part of the page.
// ANNAHME: first name on the dark chest label, black shoes, white shirt.
// Built facing +z with the feet at y = 0, about 7.5 units tall; the wearer's left is +x.
import * as THREE from 'three';
import { box, cyl, group, mesh, tube, V } from './shapes';
import { canvasTexture, mat, seeded, weave } from './materials';
import { cap, ell, smax, smin, surface, type Field } from './sculpt';

const { abs, sin, cos, max, min, PI, hypot } = Math;
const clamp = (v: number) => min(1, max(0, v)), soft = (a: number, b: number, v: number) => { const t = clamp((v - a) / (b - a)); return t * t * (3 - 2 * t); };
const YELLOW = '#d6dc10', RED = '#c40d12', DARK_RED = '#a30b10', SILVER = '#c3c8cc', INK = '#17181a';

// ───────────── heads: 2 units from the chin to the top, face towards +z ─────────────
interface Face { width: number; jaw: number; chin: number; ear: number; nose: number; lip: number; skin: number; lips: number; hair: number; brow: number; iris: string; stubble: number }
export const FACES = {
  jakob: { width: 1, jaw: 1.02, chin: 1, ear: 1.06, nose: 1.05, lip: 0.9, skin: 0xdca486, lips: 0xc0705f, hair: 0x24160f, brow: 0x4a3020, iris: '#5d8a85', stubble: 0.24 },
  markus: { width: 0.94, jaw: 0.9, chin: 0.92, ear: 1.1, nose: 0.94, lip: 1.12, skin: 0xdda98a, lips: 0xc4766b, hair: 0x4e3d31, brow: 0x35261c, iris: '#5b3d26', stubble: 0.04 },
} satisfies Record<string, Face>;
export type Who = keyof typeof FACES;

const EYE = { x: 0.275, y: 0.02, z: 0.5, r: 0.15 };
function skull(x: number, y: number, z: number, f: Face) {
  const d = ell(x, y, z, 0, 0.3, -0.1, 0.72 * f.width, 0.7, 0.84);
  return smin(d, ell(x, y, z, 0, -0.18, 0.12, 0.6 * f.width, 0.72, 0.6), 0.3);
}
export const headField = (f: Face): Field => (xx, y, z) => {
  const x = abs(xx);
  let d = skull(x, y, z, f);
  if (y > -0.6 && (d > 0.5 || d < -0.3)) return d > 0 ? d - 0.35 : d; // no feature reaches here: saves most of the time
  d = smin(d, cap(x, y, z, [0.45 * f.jaw, -0.42, -0.02], [0.14 * f.jaw, -0.84, 0.44], 0.14, 0.13), 0.26); // jaw
  d = smin(d, ell(x, y, z, 0, -0.86, 0.52, 0.19 * f.chin, 0.14, 0.14), 0.16); // chin
  d = smin(d, cap(x, y, z, [0.1, 0.2, 0.64], [0.42 * f.width, 0.19, 0.47], 0.07, 0.07), 0.16); // brow
  d = smin(d, ell(x, y, z, 0.38 * f.width, -0.24, 0.46, 0.17, 0.15, 0.14), 0.2); // cheek bone
  d = smax(d, -ell(x, y, z, EYE.x, EYE.y, 0.72, 0.17, 0.115, 0.16), 0.09); // eye socket
  let n = cap(x, y, z, [0, 0.1, 0.68], [0, -0.25, 0.86 * (0.5 + f.nose / 2)], 0.062, 0.095 * f.nose); // nose
  n = smin(n, ell(x, y, z, 0.095 * f.nose, -0.28, 0.75, 0.068, 0.06, 0.08), 0.06);
  d = smin(d, n, 0.1);
  d = smin(d, cap(x, y, z, [0, -0.505, 0.715], [0.2, -0.485, 0.62], 0.04 * f.lip, 0.016), 0.05); // lips
  d = smin(d, cap(x, y, z, [0, -0.585, 0.7], [0.18, -0.54, 0.62], 0.05 * f.lip, 0.018), 0.05);
  d = smin(d, cap(x, y, z, [0, -0.5, -0.12], [0, -1.38, -0.2], 0.4, 0.4), 0.2); // neck
  let ear = ell(x, y, z, 0.73 * f.width + 0.03 * f.ear, -0.03, -0.06, 0.1 * f.ear, 0.27 * f.ear, 0.16);
  ear = smax(ear, -ell(x, y, z, 0.8 * f.width + 0.05 * f.ear, 0.0, 0.0, 0.07, 0.17, 0.09), 0.05);
  return smin(d, ear, 0.07);
};
/** lower edge of the hair at each depth: high on the forehead, sideburn in front of the ear, nape */
const hairline = (x: number, z: number) => {
  const front = 0.64 - 0.55 * max(0, abs(x) - 0.42), side = -0.02, nape = -0.55;
  return z > 0.1 ? side + (front - side) * soft(0.1, 0.36, z) : nape + (side - nape) * soft(-0.46, -0.18, z);
};
export const hairField = (who: Who): Field => (x, y, z) => {
  const f = FACES[who], d = skull(x, y, z, f), top = soft(0.45, 0.85, y), line = (hairline(x, z) - y) * 0.4;
  if (d > 0.6) return d - 0.3;
  if (who === 'markus') { // tight curls on top, short at the sides
    const c = sin(x * 20 + sin(y * 9) * 1.3) * sin(y * 20 + sin(z * 8) * 1.4) * sin(z * 20 + sin(x * 9) * 1.2);
    return max(d - 0.05 - 0.17 * top - (0.012 + 0.05 * top) * c, line - 0.03 * c) * 0.75;
  }
  // combed from his right to his left with volume at the front; strands follow the sweep
  const lift = 0.2 * top * (0.75 + 0.35 * soft(-0.3, 0.6, z)) * (0.85 + 0.25 * soft(-0.6, 0.5, x));
  const strand = sin(x * 30 - y * 13 + z * 15 + 1.5 * sin(z * 4)) * (0.004 + 0.011 * top);
  return max(d - 0.045 - lift - strand, line - strand) * 0.85;
};
/** Moustache of Jakob: full below the nose, the ends hang beside the mouth */
export const moustache: Field = (xx, y, z) => {
  const x = abs(xx), s = 0.009 * sin(x * 70 + y * 26);
  let d = cap(x, y, z, [0.03, -0.42, 0.75], [0.2, -0.455, 0.68], 0.062, 0.058);
  d = smin(d, cap(x, y, z, [0.2, -0.455, 0.68], [0.315, -0.56, 0.56], 0.056, 0.028), 0.05);
  return (d - s) * 0.85;
};
/** Eyebrows lie on the skin wherever the face puts it */
export const browField = (f: Face, bold: number): Field => {
  const head = headField(f);
  return (xx, y, z) => {
    const x = abs(xx), hairs = 0.006 * sin(x * 75 + y * 45), arch = max(smin(cap(x, y, 0, [0.12, 0.2, 0], [0.3, 0.255, 0], 0.036 * bold), cap(x, y, 0, [0.3, 0.255, 0], [0.45, 0.19, 0], 0.03 * bold, 0.012), 0.02) - hairs, 0.35 - z);
    return (arch > 0.05 ? arch : max(arch, head(x, y, z) - 0.026 - hairs)) * 0.8;
  };
};

function eyeTexture(iris: string) { // on a sphere: the pupil sits at the pole
  return canvasTexture(64, 256, (g) => {
    const bands: [number, string][] = [[0, '#050505'], [0.062, iris], [0.128, '#1b1d1c'], [0.142, '#d9d5cf'], [1, '#d9d5cf']];
    bands.slice(0, -1).forEach(([a, c], i) => { g.fillStyle = c; g.fillRect(0, a * 256, 64, (bands[i + 1][0] - a) * 256 + 1); });
  }, true);
}
function buildHead(who: Who) {
  const f = FACES[who], root = group(), skin = mat.skin(); skin.color.set(0xffffff); skin.vertexColors = true; skin.clearcoat = 0.05;
  const g = surface(headField(f), 0.036, [-1, -1.85, -1.1], [2, 3, 2.2]), at = g.attributes.position, col = new Float32Array(at.count * 3);
  const base = new THREE.Color(f.skin), lips = new THREE.Color(f.lips), flush = new THREE.Color(0xc9705a), dark = new THREE.Color(0x57443a), shade = new THREE.Color(0x3a1a16), c = new THREE.Color();
  for (let i = 0; i < at.count; i++) {
    const x = abs(at.getX(i)), y = at.getY(i), z = at.getZ(i); c.copy(base);
    c.lerp(flush, 0.3 * Math.exp(-(((x - 0.36) / 0.16) ** 2) - ((y + 0.26) / 0.13) ** 2) * soft(0.2, 0.4, z) + 0.22 * Math.exp(-((x / 0.12) ** 2) - ((y + 0.25) / 0.1) ** 2) * soft(0.6, 0.75, z) + 0.28 * soft(0.68, 0.78, x));
    c.lerp(dark, f.stubble * soft(-0.32, -0.6, y) * soft(-0.1, 0.1, z) * soft(-1.02, -0.86, y)); // beard shadow
    const lip = min(cap(x, y, z, [0, -0.51, 0.74], [0.215, -0.497, 0.62], 0.042 * f.lip, 0.008), cap(x, y, z, [0, -0.59, 0.74], [0.19, -0.53, 0.62], 0.05 * f.lip, 0.01));
    c.lerp(lips, 0.85 * soft(0.034, -0.012, lip));
    c.lerp(shade, 0.75 * soft(0.03, 0.008, cap(x, y, z, [0, -0.548, 0.75], [0.25, -0.488, 0.6], 0.004)) + 0.7 * soft(0.045, 0.015, hypot(x - 0.055, y + 0.35, z - 0.79))); // mouth and nostrils
    c.toArray(col, i * 3);
  }
  g.setAttribute('color', new THREE.BufferAttribute(col, 3)); root.add(mesh(g, skin));
  const fur = (hex: number) => mat.color(hex, 0.62), hair = fur(f.hair);
  root.add(mesh(surface(hairField(who), who === 'markus' ? 0.034 : 0.036, [-1.1, -0.75, -1.25], [2.2, 2.3, 2.3]), hair));
  root.add(mesh(surface(browField(f, who === 'jakob' ? 0.9 : 1), 0.022, [-0.55, 0.1, 0.3], [1.1, 0.26, 0.56]), fur(f.brow)));
  if (who === 'jakob') root.add(mesh(surface(moustache, 0.024, [-0.42, -0.68, 0.45], [0.84, 0.38, 0.48]), fur(0x76512f)));
  // eyes with lids that can close
  const white = new THREE.MeshPhysicalMaterial({ map: eyeTexture(f.iris), roughness: 0.18, clearcoat: 1, clearcoatRoughness: 0.05 }), lidM = mat.skin(); lidM.color.set(f.skin).multiplyScalar(0.93);
  const lids: THREE.Mesh[] = [];
  for (const q of [-1, 1]) {
    const p = V(q * EYE.x, EYE.y, EYE.z), dome = new THREE.SphereGeometry(EYE.r + 0.014, 32, 16, 0, PI * 2, 0, PI / 2);
    const ball = group(mesh(new THREE.SphereGeometry(EYE.r, 32, 32), white, V(), [PI / 2, 0, 0])); ball.position.copy(p); ball.rotation.y = q * 0.05;
    const upper = mesh(dome, lidM, p), lower = mesh(dome, lidM, p, [PI + 0.26, 0, 0]); upper.rotation.x = LID_OPEN; lids.push(upper);
    root.add(ball, upper, lower);
  }
  if (who === 'jakob') { // round dark glasses
    const frame = mat.color(0x14161a, 0.3), R = 0.225; frame.clearcoat = 0.8;
    for (const q of [-1, 1]) {
      const ring = mesh(new THREE.TorusGeometry(R, 0.017, 12, 56), frame, V(q * 0.283, -0.005, 0.79), [0, q * 0.14, 0]), pane = mesh(new THREE.CircleGeometry(R, 40), mat.glass(), ring.position.clone(), [0, q * 0.14, 0]);
      pane.castShadow = false; pane.userData.air = true;
      root.add(ring, pane, tube([V(q * 0.5, 0.06, 0.765), V(q * 0.6, 0.075, 0.68), V(q * 0.72, 0.09, 0.3), V(q * 0.76, 0.1, -0.05), V(q * 0.74, 0.0, -0.2)], 0.017, frame));
    }
    root.add(tube([V(-0.068, 0.05, 0.82), V(0, 0.075, 0.845), V(0.068, 0.05, 0.82)], 0.017, frame));
  }
  return { root, lids };
}
/** angle of the upper lid: 0 looks half closed, negative opens */
const LID_OPEN = -0.12, LID_SHUT = 0.62;

// ───────────── clothes: rings along a line, the picture of the cloth runs around them ─────────────
interface Ring { c: THREE.Vector3; rx: number; rz: number }
/** u runs once around the body (0.5 = front), v from the first ring to the last; folds = depth of the creases at v */
export function loft(rings: Ring[], around = 56, steps = 72, folds: (v: number, a: number) => number = () => 0, square = 2) {
  const line = new THREE.CatmullRomCurve3(rings.map((r) => r.c), false, 'centripetal'), n = rings.length - 1;
  const size = (k: 'rx' | 'rz', v: number) => { const q = v * n, i = min(n - 1, Math.floor(q)), t = q - i, p = (j: number) => rings[min(n, max(0, j))][k], [a, b, c, d] = [p(i - 1), p(i), p(i + 1), p(i + 2)]; return 0.5 * (2 * b + (c - a) * t + (2 * a - 5 * b + 4 * c - d) * t * t + (3 * b - a - 3 * c + d) * t ** 3); };
  const pos: number[] = [], uv: number[] = [], idx: number[] = [], c = V(), up = V(), side = V(), front = V();
  const lens = [0]; { const q = V(), o = V(); line.getPoint(0, o); for (let j = 1; j <= steps; j++) { line.getPoint(j / steps, q); lens.push(lens[j - 1] + q.distanceTo(o)); o.copy(q); } }
  for (let j = 0; j <= steps; j++) {
    const v = j / steps, rx = max(0.001, size('rx', v)), rz = max(0.001, size('rz', v)); line.getPoint(v, c); line.getTangent(v, up);
    if (up.y < 0) up.negate(); side.crossVectors(up, V(0, 0, 1)).normalize(); front.crossVectors(side, up).normalize();
    for (let i = 0; i <= around; i++) {
      const a = (i / around - 0.5) * PI * 2, s = sin(a), k = cos(a), q = 1 / (abs(s) ** square + abs(k) ** square) ** (1 / square), r = q * (1 + folds(lens[j] / lens[steps], a));
      pos.push(c.x + (side.x * s * rx + front.x * k * rz) * r, c.y + (side.y * s * rx + front.y * k * rz) * r, c.z + (side.z * s * rx + front.z * k * rz) * r); uv.push(i / around, lens[j] / lens[steps]);
    }
  }
  const m = around + 1, down = rings[0].c.y > rings[n].c.y;
  for (let j = 0; j < steps; j++) for (let i = 0; i < around; i++) { const a = j * m + i, b = a + 1, d = a + m, e = d + 1; if (down) idx.push(a, d, b, b, d, e); else idx.push(a, b, d, b, e, d); }
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2)); g.setIndex(idx); g.computeVertexNormals();
  const nor = g.attributes.normal, w = V(); // the picture ends at the back: no visible seam there
  for (let j = 0; j <= steps; j++) { const a = j * m, b = a + around; w.set(nor.getX(a) + nor.getX(b), nor.getY(a) + nor.getY(b), nor.getZ(a) + nor.getZ(b)).normalize(); nor.setXYZ(a, w.x, w.y, w.z); nor.setXYZ(b, w.x, w.y, w.z); }
  return g;
}
type G = CanvasRenderingContext2D;
/** u, v = 0 … 1 from the lower left corner */
function clothPicture(w: number, h: number, paint: (g: G, rect: (u: number, v: number, du: number, dv: number, c: string) => void) => void) {
  const t = canvasTexture(w, h, (g) => paint(g, (u, v, du, dv, c) => { g.fillStyle = c; g.fillRect(u * w, h - (v + dv) * h, du * w, dv * h); }), true); t.wrapT = THREE.ClampToEdgeWrapping; return t;
}
function cross(g: G, x: number, y: number, r: number) { g.fillStyle = '#d40f14'; g.fillRect(x - r / 3, y - r, (r * 2) / 3, r * 2); g.fillRect(x - r, y - r / 3, r * 2, (r * 2) / 3); }
/** white badge of the Austrian Red Cross */
function badge(g: G, x: number, y: number, w: number, h: number) {
  g.fillStyle = '#eceae6'; g.fillRect(x - w / 2, y - h / 2, w, h); cross(g, x, y - h * 0.12, h * 0.24);
  g.fillStyle = '#33353a'; g.font = `600 ${h * 0.15}px "Instrument Sans Variable", sans-serif`; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText('ÖSTERR. ROTES KREUZ', x, y + h * 0.34, w * 0.9);
}
function seam(g: G, pts: [number, number][], w: number, c = 'rgba(70,72,0,.4)') { g.strokeStyle = c; g.lineWidth = w; g.lineCap = 'round'; g.beginPath(); pts.forEach(([x, y], i) => g[i ? 'lineTo' : 'moveTo'](x, y)); g.stroke(); }

const jacketPicture = (name: string) => clothPicture(2048, 1024, (g, rect) => {
  const W = 2048, H = 1024, y = (v: number) => H - v * H;
  rect(0, 0, 1, 1, YELLOW); rect(0, 0, 1, 0.09, RED);
  for (const c of [0.5, 0, 1]) { // front and back between the side panels
    const a = c - 0.135, b = 0.27;
    rect(a, 0.09, b, 0.2, RED); rect(a, 0.28, b, 0.075, RED);
    g.save(); g.beginPath(); g.rect(a * W, y(0.355), b * W, 0.075 * H); g.clip(); g.fillStyle = YELLOW;
    for (let x = a * W - 100; x < (a + b) * W + 40; x += 68) { g.beginPath(); g.moveTo(x, y(0.28)); g.lineTo(x + 30, y(0.28)); g.lineTo(x + 78, y(0.355)); g.lineTo(x + 48, y(0.355)); g.fill(); } g.restore();
  }
  rect(0, 0.085, 1, 0.06, SILVER); rect(0, 0.215, 1, 0.06, SILVER);
  // red yoke on the shoulders
  g.fillStyle = RED;
  for (const c of [0.25, 0.75]) { g.beginPath(); g.moveTo((c - 0.135) * W, y(1)); g.lineTo((c - 0.115) * W, y(0.9)); g.lineTo((c - 0.08) * W, y(0.865)); g.lineTo((c + 0.08) * W, y(0.865)); g.lineTo((c + 0.115) * W, y(0.9)); g.lineTo((c + 0.135) * W, y(1)); g.fill(); }
  for (const c of [0.33, 0.67, 0.17, 0.83]) seam(g, [[c * W, y(0.29)], [(c + (c > 0.5 ? -0.008 : 0.008)) * W, y(0.6)], [c * W, y(0.86)]], 3);
  // zips: middle, two at the chest, two pockets
  seam(g, [[W / 2, y(0)], [W / 2, y(1)]], 13, INK); seam(g, [[W / 2, y(0)], [W / 2, y(1)]], 3, '#5b5e63');
  for (const q of [-1, 1]) { seam(g, [[W / 2 + q * 62, y(0.56)], [W / 2 + q * 62, y(0.77)]], 11, INK); seam(g, [[W / 2 + q * 305, y(0.13)], [W / 2 + q * 270, y(0.4)]], 11, INK); }
  badge(g, W / 2 - 182, y(0.72), 170, 58); // the wearer's right
  g.fillStyle = INK; g.fillRect(W / 2 + 98, y(0.72) - 27, 170, 54); g.fillStyle = '#e4e6e8'; g.font = '700 36px "Instrument Sans Variable", sans-serif'; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText(name.toUpperCase(), W / 2 + 183, y(0.72) + 2, 156);
  // back: red cross in a reflecting circle (the picture is cut there)
  for (const x of [0, W]) { g.fillStyle = SILVER; g.beginPath(); g.ellipse(x, y(0.66), 118, 108, 0, 0, 7); g.fill(); g.strokeStyle = '#8b9094'; g.lineWidth = 3; g.stroke(); cross(g, x, y(0.66), 74); }
});
/** v = 0 at the shoulder; out = middle of the outer side */
const sleevePicture = (out: number, pocket: boolean) => clothPicture(1024, 1024, (g, rect) => {
  rect(0, 0, 1, 1, YELLOW); rect(0, 0, 1, 0.13, RED); rect(0, 0.93, 1, 0.07, RED); rect(0, 0.71, 1, 0.07, SILVER); rect(0, 0.83, 1, 0.07, SILVER);
  const put = (v: number, draw: () => void) => { g.save(); g.translate(out * 1024, 1024 - v * 1024); g.scale(1, -1); draw(); g.restore(); }; // v runs downwards here
  if (pocket) put(0.36, () => { g.fillStyle = '#d9de12'; g.fillRect(-125, -105, 250, 210); g.strokeStyle = 'rgba(70,72,0,.55)'; g.lineWidth = 4; g.strokeRect(-125, -105, 250, 210); g.fillStyle = INK; g.fillRect(-105, -88, 14, 170); badge(g, 20, 20, 160, 110); g.fillStyle = '#1d6b3a'; g.fillRect(-40, -100, 26, 50); g.fillRect(0, -100, 26, 50); });
  else put(0.32, () => badge(g, 0, 0, 170, 120));
});
const trouserPicture = () => clothPicture(1024, 1024, (g, rect) => { // v = 0 at the hip
  rect(0, 0, 1, 1, RED);
  g.fillStyle = DARK_RED; g.beginPath(); g.roundRect(256, 1024 - 0.72 * 1024, 512, 0.23 * 1024, 40); g.fill(); g.strokeStyle = '#7d070b'; g.lineWidth = 4; g.stroke(); // knee
  for (const v of [0.55, 0.62, 0.67]) for (const x of [285, 640]) seam(g, [[x, 1024 - v * 1024], [x + 100, 1024 - v * 1024 + 8]], 4, '#7d070b');
  rect(0, 0.735, 1, 0.265, YELLOW); rect(0, 0.735, 1, 0.045, SILVER); rect(0, 0.83, 1, 0.035, SILVER);
});
const fabric = (map: THREE.Texture) => { const m = mat.cloth(0xc9c9c9); m.map = map; m.sheen = 0; m.roughness = 0.8; m.bumpMap = weave; m.bumpScale = 0.15; return m; };

// ───────────── hands and shoes ─────────────
/** Hand hanging down from the wrist at the origin, palm towards -x; open = flat, otherwise relaxed */
const handField = (open: boolean): Field => (x, y, z) => {
  let d = cap(x, y, z, [0, 0.12, 0], [0, -0.1, 0], 0.13, 0.12); // wrist
  d = smin(d, ell(x, y, z, 0, -0.27, 0, 0.085, 0.2, 0.17), 0.1);
  for (let i = 0; i < 4; i++) {
    const q = 0.125 - i * 0.083, l = [0.27, 0.31, 0.29, 0.22][i], bend = open ? 0.03 : 0.1 + i * 0.012, k: number[] = [-0.01, -0.4, q], m = [-bend * 0.5, -0.4 - l * 0.55, q * (open ? 1.12 : 0.95)], e = [-bend * (open ? 1 : 1.75), -0.4 - l * (open ? 1.05 : 0.92), q * (open ? 1.2 : 0.9)];
    d = smin(d, min(cap(x, y, z, k, m, 0.046, 0.042), cap(x, y, z, m, e, 0.042, 0.034)), 0.028);
  }
  const t = open ? [-0.05, -0.42, 0.3] : [-0.09, -0.46, 0.2];
  return smin(d, min(cap(x, y, z, [-0.02, -0.16, 0.11], [-0.05, -0.31, t[2] - 0.03], 0.058, 0.05), cap(x, y, z, [-0.05, -0.31, t[2] - 0.03], t, 0.05, 0.038)), 0.05);
};
const shoe: Field = (x, y, z) => { let d = smin(ell(x, y, z, 0, 0.17, 0.42, 0.25, 0.24, 0.4), ell(x, y, z, 0, 0.24, -0.02, 0.22, 0.32, 0.32), 0.22); d = smin(d, cap(x, y, z, [0, 0.3, -0.04], [0, 0.6, -0.06], 0.2), 0.12); return smax(d, 0.07 - y, 0.03); };
const sole: Field = (x, y, z) => smax(smin(hypot(x / 0.27, (z - 0.45) / 0.42) - 1, hypot(x / 0.235, (z + 0.02) / 0.34) - 1, 0.5) * 0.23, abs(y - 0.055) - 0.05, 0.03);

export interface Person { id: Who; name: string; root: THREE.Group; head: THREE.Vector3; update(t: number): void }
interface Arm { elbow: [number, number, number]; wrist: [number, number, number]; open?: boolean }

function person(id: Who, name: string, arms: { left: Arm; right: Arm }, seed: number): Person {
  const root = group(), upper = group(), f = FACES[id], skin = mat.skin(); skin.color.set(f.skin);
  const ring = (x: number, y: number, z: number, rx: number, rz = rx): Ring => ({ c: V(x, y, z), rx, rz });
  // jacket
  const cloth = fabric(jacketPicture(name));
  upper.add(mesh(loft([ring(0, 3.16, 0, 0.8, 0.55), ring(0, 3.45, 0, 0.83, 0.58), ring(0, 4.0, 0, 0.82, 0.57), ring(0, 4.55, 0.01, 0.85, 0.59), ring(0, 5.05, 0.03, 0.95, 0.63), ring(0, 5.5, 0.01, 1.0, 0.6), ring(0, 5.82, -0.03, 0.88, 0.52), ring(0, 6.02, -0.06, 0.66, 0.45), ring(0, 6.14, -0.07, 0.44, 0.4)], 96, 96,
    (v, a) => (0.012 * sin(v * 34 + 2.2 * sin(a * 2 + seed)) + 0.008 * sin(a * 7 + v * 9)) * (1 - soft(0.75, 0.95, v)) * soft(0.1, 0.4, abs(a)), 2.5), cloth));
  upper.add(mesh(loft([ring(0, 3.17, 0, 0.79, 0.54), ring(0, 3.18, 0, 0.4, 0.3), ring(0, 3.19, 0, 0.01)], 48, 8, undefined, 2.5), mat.color(0x26282b, 0.9)));
  // collar: stands up, open at the front with the white shirt behind it
  const red = mat.cloth(0xc40d12), G = 0.34, wall = (r: number, y0: number, y1: number, out: number) => {
    const g = new THREE.CylinderGeometry(r + out, r, y1 - y0, 56, 6, true, G, PI * 2 - G * 2), p = g.attributes.position; // starts at +z
    for (let i = 0; i < p.count; i++) { const k = (p.getY(i) + (y1 - y0) / 2) / (y1 - y0), a = Math.atan2(p.getX(i), p.getZ(i)); p.setY(i, y0 + k * (y1 - y0) * (1 - 0.3 * Math.exp(-((a / 0.75) ** 2))) - 0.1 * cos(a)); }
    g.computeVertexNormals(); return mesh(g, red, V(0, 0, -0.06));
  };
  upper.add(wall(0.45, 6.0, 6.56, 0.07), wall(0.41, 6.0, 6.55, 0.06), mesh(new THREE.CylinderGeometry(0.33, 0.4, 0.34, 48), mat.color(0xd9d9d6, 0.8), V(0, 6.14, -0.03)));
  { const p = V(), pts: THREE.Vector3[] = []; for (let i = 0; i <= 40; i++) { const a = G + (i / 40) * (PI * 2 - G * 2); p.set(sin(a) * 0.495, 6.56 - 0.168 * Math.exp(-(((a > PI ? a - PI * 2 : a) / 0.75) ** 2)) - 0.1 * cos(a), cos(a) * 0.495 - 0.06); pts.push(p.clone()); } upper.add(tube(pts, 0.032, red)); }
  // arms: q = 1 the wearer's left
  for (const q of [-1, 1]) {
    const arm = q > 0 ? arms.left : arms.right, S = V(q * 0.86, 5.62, -0.02), E = V(q * arm.elbow[0], arm.elbow[1], arm.elbow[2]), W = V(q * arm.wrist[0], arm.wrist[1], arm.wrist[2]);
    const at = (a: THREE.Vector3, b: THREE.Vector3, t: number, r: number, rz = r): Ring => ({ c: a.clone().lerp(b, t), rx: r, rz });
    const sleeve = [at(S, E, -0.2, 0.05), at(S, E, -0.12, 0.27), at(S, E, 0.08, 0.36), at(S, E, 0.5, 0.32), at(S, E, 0.92, 0.275), at(E, W, 0.18, 0.27), at(E, W, 0.6, 0.235), at(E, W, 0.95, 0.205), at(E, W, 1.0, 0.13)];
    upper.add(mesh(loft(sleeve, 40, 80, (v, a) => 0.035 * sin(v * 46 + 1.5 * sin(a + seed)) * Math.exp(-(((v - 0.52) / 0.16) ** 2)) + 0.018 * sin(v * 30 + a * 2) * soft(0.15, 0.3, v)), fabric(sleevePicture(q > 0 ? 0.75 : 0.25, q > 0))));
    const hand = mesh(surface(handField(!!arm.open), 0.026, [-0.3, -0.85, -0.3], [0.6, 1.15, 0.75]), skin), hold = group(hand); hold.position.copy(W); hand.scale.set(q * 1.05, 1.05, 1.05);
    hold.quaternion.setFromUnitVectors(V(0, -1, 0), W.clone().sub(E).normalize()); if (arm.open) hand.rotation.y = q * -1.5; else hold.quaternion.slerp(new THREE.Quaternion(), 0.45);
    upper.add(hold);
  }
  // trousers, cargo pockets, shoes
  const legs = fabric(trouserPicture()), redM = mat.color(0xc40d12, 0.85), black = mat.black();
  root.add(mesh(loft([ring(0, 3.2, 0, 0.6, 0.45), ring(0, 3.3, 0, 0.72, 0.5), ring(0, 3.6, 0, 0.72, 0.5)], 48, 10), redM));
  for (const q of [-1, 1]) {
    root.add(mesh(loft([ring(q * 0.36, 3.5, 0, 0.36, 0.42), ring(q * 0.37, 3.0, 0, 0.4, 0.45), ring(q * 0.4, 2.4, 0.03, 0.36, 0.4), ring(q * 0.42, 1.75, 0.05, 0.31, 0.34), ring(q * 0.44, 1.0, -0.01, 0.31, 0.33), ring(q * 0.45, 0.5, -0.03, 0.32, 0.35), ring(q * 0.45, 0.24, -0.02, 0.32, 0.36)], 48, 80,
      (v, a) => 0.022 * sin(v * 52 + 1.8 * sin(a * 1.5 + seed + q)) * (0.4 + Math.exp(-(((v - 0.58) / 0.12) ** 2)) + soft(0.88, 1, v))), legs));
    const pocket = group(box(0.13, 0.66, 0.5, 0.05, redM), box(0.03, 0.16, 0.47, 0.01, mat.color(0xa30b10, 0.85), V(q * 0.065, 0.23, 0)), box(0.02, 0.025, 0.4, 0.008, black, V(q * 0.085, 0.13, 0)), cyl(0.018, 0.018, 0.2, black, V(q * 0.09, 0.1, q * 0.17), undefined, 12));
    if (q > 0) { const m = fabric(canvasTexture(256, 160, (g) => badge(g, 128, 80, 256, 160), true)); pocket.add(mesh(new THREE.PlaneGeometry(0.34, 0.2), m, V(0.069, -0.1, 0), [0, PI / 2, 0])); }
    pocket.position.set(q * 0.79, 2.42, 0.04); pocket.rotation.z = q * -0.05; root.add(pocket);
    const foot = group(mesh(surface(shoe, 0.045, [-0.4, 0, -0.5], [0.8, 1, 1.5]), mat.color(0x17181b, 0.6)), mesh(surface(sole, 0.03, [-0.36, -0.06, -0.48], [0.72, 0.24, 1.44]), mat.rubber()), ...[0, 1, 2, 3].map((i) => box(0.2 - i * 0.01, 0.02, 0.026, 0.008, mat.color(0x55585d, 0.7), V(0, 0.4 - i * 0.012 + (i < 2 ? 0.02 : 0), 0.24 + i * 0.09), [0.4, 0, 0])));
    foot.position.x = q * 0.46; foot.rotation.y = q * 0.2; root.add(foot);
  }
  const h = buildHead(id), neck = group(h.root); neck.position.set(0, 6.92, 0); h.root.scale.set(0.595, 0.655, 0.62); upper.add(neck); root.add(upper);
  const r = seeded(seed), blinks = Array.from({ length: 12 }, (_, i) => i * 3.6 + r() * 2.2);
  return {
    id, name, root, head: V(0, 7.75, 0),
    update(t) {
      upper.position.y = 0.012 * sin(t * 1.5 + seed);
      neck.rotation.set(0.02 * sin(t * 0.7 + seed), 0.13 * sin(t * 0.31 + seed * 2), 0.015 * sin(t * 0.43 + seed));
      const q = (t + seed) % 43.2, shut = max(0, ...blinks.map((b) => 1 - abs(q - b - 0.09) / 0.09)); for (const l of h.lids) l.rotation.x = LID_OPEN + (LID_SHUT - LID_OPEN) * shut;
    },
  };
}
export const buildPeople = (): Person[] => [
  person('jakob', 'Jakob', { left: { elbow: [1.3, 4.72, 0.12], wrist: [1.95, 4.98, 0.78], open: true }, right: { elbow: [1.2, 4.66, -0.1], wrist: [1.2, 3.82, 0.16] } }, 1),
  person('markus', 'Markus', { left: { elbow: [1.2, 4.66, -0.1], wrist: [1.18, 3.82, 0.18] }, right: { elbow: [1.3, 4.72, 0.12], wrist: [1.95, 4.98, 0.78], open: true } }, 5),
];
