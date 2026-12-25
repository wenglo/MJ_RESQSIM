// What makes skin look like skin: painted colour and relief of hands and faces, and light that shines through a little.
// Hands lie flat on their picture (tools/figures puts every vertex on it), faces are rolled off around the head.
import * as THREE from 'three';
import { canvasTexture, mat, seeded } from './materials';

type G = CanvasRenderingContext2D;
type P2 = [number, number];
const { abs, sin, cos, PI, hypot, atan2 } = Math;
const line = (g: G, pts: P2[], w: number, c: string) => { g.strokeStyle = c; g.lineWidth = w; g.lineCap = g.lineJoin = 'round'; g.beginPath(); g.moveTo(...pts[0]); for (let i = 1; i < pts.length - 1; i++) g.quadraticCurveTo(...pts[i], (pts[i][0] + pts[i + 1][0]) / 2, (pts[i][1] + pts[i + 1][1]) / 2); g.lineTo(...pts[pts.length - 1]); g.stroke(); };
const glow = (g: G, x: number, y: number, rx: number, ry: number, c: string, turn = 0) => { g.save(); g.translate(x, y); g.rotate(turn); g.scale(rx, ry); const f = g.createRadialGradient(0, 0, 0, 0, 0, 1); f.addColorStop(0, `rgba(${c})`); f.addColorStop(1, `rgba(${c.replace(/[\d.]+$/, '0')})`); g.fillStyle = f; g.fillRect(-1, -1, 2, 2); g.restore(); };
/** a soft line: many thin ones on top of each other */
const crease = (g: G, pts: P2[], w: number, rgb: string, a: number) => { for (const k of [2.6, 1.7, 1]) line(g, pts, w * k, `rgba(${rgb},${a / 3})`); };

// ───────────── hands ─────────────
/** joints of the left hand on its flat map: thumb first, each [base, middle, end, tip] as (along, across) in units of 10 cm */
export type HandMap = P2[][];
const W = 2048, H = 1024, UNIT = 500, THUMB = 620;
/** Place on the picture, in pixels; region: 3 back, 4 palm, 5 and 6 the same of the thumb */
export function onHand(region: number, along: number, across: number): P2 {
  return region < 5 ? [(region === 3 ? 370 : 1110) + across * UNIT, 995 - (along + 0.05) * UNIT] : [1764 + across * THUMB, (region === 5 ? 495 : 1007) - (along - 0.3) * THUMB];
}
export const handUv = (region: number, along: number, across: number): P2 => { const [x, y] = onHand(region, along, across); return [x / W, 1 - y / H]; };

interface Finger { region: number; at: P2[]; k: number }
function fingers(map: HandMap, palm: boolean): Finger[] { return map.map((q, i) => { const region = (i ? 3 : 5) + (palm ? 1 : 0); return { region, at: q.map(([a, b]) => onHand(region, a, b)), k: i ? UNIT : THUMB }; }); }
/** runs draw with the origin at one joint, y towards the wrist, 1 = 10 cm */
function local(g: G, f: Finger, joint: number, draw: () => void) { const [a, b] = joint ? [f.at[joint - 1], f.at[joint]] : [f.at[0], f.at[1]], o = f.at[joint]; g.save(); g.translate(...o); g.rotate(atan2(b[1] - a[1], b[0] - a[0]) + PI / 2); g.scale(f.k, f.k); draw(); g.restore(); }
const HALF = [0.118, 0.092, 0.095, 0.088, 0.078]; // half widths of the fingers
function nail(g: G, i: number, paint: (path: () => void, w: number, l: number) => void) {
  const w = HALF[i] * 0.66, l = w * (i ? 2.15 : 1.75);
  g.save(); g.translate(0, 0.022); paint(() => { g.beginPath(); g.moveTo(-w * 0.94, l * 0.78); g.quadraticCurveTo(-w * 1.06, l * 0.3, -w * 0.92, l * 0.1); g.quadraticCurveTo(0, -l * 0.12, w * 0.92, l * 0.1); g.quadraticCurveTo(w * 1.06, l * 0.3, w * 0.94, l * 0.78); g.quadraticCurveTo(w * 0.7, l * 1.02, 0, l * 1.02); g.quadraticCurveTo(-w * 0.7, l * 1.02, -w * 0.94, l * 0.78); }, w, l); g.restore();
}
const wrist = (across: number) => onHand(3, -0.05, across);

export const handColour = (map: HandMap, skin: string, blush: string) => canvasTexture(W, H, (g) => {
  const r = seeded(31), red = new THREE.Color(blush).getStyle().replace(/rgb\(|\)/g, '');
  g.fillStyle = skin; g.fillRect(0, 0, W, H);
  for (let i = 0; i < 900; i++) glow(g, r() * W, r() * H, 10 + r() * 34, 10 + r() * 34, r() > 0.5 ? `${red},.10` : r() > 0.5 ? '255,226,196,.10' : '120,84,70,.05');
  const back = fingers(map, false), palm = fingers(map, true);
  g.fillStyle = `rgba(${red},.10)`; g.fillRect(740, 0, 740, H); g.fillRect(1480, 512, 568, 512);
  // back: redder knuckles, blue veins, nails
  back.forEach((f, i) => {
    if (i) local(g, f, 0, () => glow(g, 0, 0, 0.12, 0.12, `${red},.34`));
    for (const j of i ? [1, 2] : [1]) if (i || j < 2) local(g, f, i ? j : 2, () => { glow(g, 0, 0, HALF[i] * 1.2, 0.085, `${red},.36`); for (let k = -2; k <= 2; k++) crease(g, [[-HALF[i] * 0.72, k * 0.017 + 0.006 * sin(k * 5)], [0, k * 0.022], [HALF[i] * 0.72, k * 0.017]], 0.0035, '112,58,44', 0.20 - abs(k) * 0.03); });
    local(g, f, 3, () => { glow(g, 0, 0.06, HALF[i] * 1.2, 0.13, `${red},.30`); nail(g, i, (path, w, l) => {
      g.save(); path(); g.shadowColor = 'rgba(110,50,40,.75)'; g.shadowBlur = 5; g.fillStyle = '#dba291'; g.fill(); g.restore(); g.save(); path(); g.clip();
      const c = g.createLinearGradient(0, l, 0, 0); c.addColorStop(0, '#e2b6a6'); c.addColorStop(0.35, '#dea592'); c.addColorStop(0.86, '#e0a898'); c.addColorStop(0.93, '#ead9ca'); c.addColorStop(1, '#efe5d9'); g.fillStyle = c; g.fillRect(-w * 1.2, -l * 0.2, w * 2.4, l * 1.3);
      glow(g, 0, l * 1.02, w * 0.62, l * 0.26, '244,222,212,.75'); g.restore(); path(); g.lineWidth = 0.006; g.strokeStyle = 'rgba(128,66,52,.55)'; g.stroke(); }); });
  });
  for (const [k, s] of [[1, 0.2], [2, 0.02], [3, -0.16], [4, -0.3]] as const) { const a = map[k][0], b = map[Math.min(4, k + 1)][0], from = onHand(3, (a[0] + b[0]) / 2 + 0.02, (a[1] + b[1]) / 2), [wx, wy] = wrist(s * 0.7); crease(g, [from, [from[0] + 14 * cos(k * 3), from[1] + 110], [(from[0] + wx) / 2 + 26 * sin(k * 2), (from[1] + wy) / 2], [wx, wy]], 9, '104,104,116', 0.05); }
  // palm: rosy pads, creases
  palm.forEach((f, i) => {
    local(g, f, 3, () => glow(g, 0, 0.1, HALF[i] * 1.25, 0.16, `${red},.48`));
    for (const j of i ? [0, 1, 2] : [1, 2]) local(g, f, j, () => { const y = j ? 0 : -0.17; for (const d of j === 1 ? [-0.012, 0.014] : [0]) crease(g, [[-HALF[i], y + d], [0, y + d + 0.012], [HALF[i], y + d]], 0.006, '128,58,46', 0.42); });
    if (i) local(g, f, 0, () => glow(g, 0, 0.02, 0.13, 0.13, `${red},.32`));
  });
  { const [x, y] = onHand(4, 0.36, 0.26); glow(g, x, y, 120, 170, `${red},.30`, -0.5); const [x2, y2] = onHand(4, 0.36, -0.3); glow(g, x2, y2, 90, 170, `${red},.26`); }
  for (const p of PALM) crease(g, p.map(([a, b]) => onHand(4, a, b)), 4, '132,62,48', 0.42);
  for (let i = 0; i < 9000; i++) { g.fillStyle = r() > 0.5 ? 'rgba(255,240,225,.10)' : 'rgba(120,60,45,.09)'; g.fillRect(r() * W, r() * H, 1 + r() * 1.6, 1 + r() * 1.6); }
}, true);
/** the three big lines of the palm: heart, head, life */
const PALM: P2[][] = [[[0.74, -0.46], [0.78, -0.2], [0.86, 0.02], [0.96, 0.14]], [[0.7, 0.4], [0.66, 0.14], [0.52, -0.16], [0.42, -0.34]], [[0.72, 0.4], [0.62, 0.16], [0.34, 0.03], [0.06, 0.05]]];

let relief: THREE.CanvasTexture | null = null;
/** the relief is the same for everybody */
export const handRelief = (map: HandMap) => (relief ??= canvasTexture(W, H, (g) => {
  const r = seeded(33); g.fillStyle = '#808080'; g.fillRect(0, 0, W, H);
  for (let i = 0; i < 26000; i++) { const x = r() * W, y = r() * H, a = r() * PI; g.strokeStyle = r() > 0.4 ? 'rgba(0,0,0,.13)' : 'rgba(255,255,255,.10)'; g.lineWidth = 1; g.beginPath(); g.moveTo(x, y); g.lineTo(x + cos(a) * 6, y + sin(a) * 6); g.stroke(); }
  const back = fingers(map, false), palm = fingers(map, true);
  for (let i = 1; i < 5; i++) { const [x, y] = back[i].at[0], [wx, wy] = wrist([0, 0.13, 0.04, -0.06, -0.15][i]); for (const w of [44, 30, 18]) line(g, [[x, y + 24], [(x * 2 + wx) / 3, (y * 2 + wy) / 3], [wx, wy]], w, 'rgba(255,255,255,.075)'); } // tendons
  back.forEach((f, i) => {
    for (const j of i ? [1, 2] : [2]) local(g, f, j, () => { for (let k = -3; k <= 3; k++) { const n = j === 1 ? 1 : 0.8, y = k * 0.0175 * n; crease(g, [[-HALF[i] * 0.8, y * 0.7], [-HALF[i] * 0.3, y * 1.35], [HALF[i] * 0.3, y * 1.35], [HALF[i] * 0.8, y * 0.7]], 0.006, '0,0,0', 0.62 - abs(k) * 0.11); } });
    if (i) local(g, f, 0, () => { for (let k = -2; k <= 2; k++) crease(g, [[-0.07, k * 0.025], [0, k * 0.032 + 0.006], [0.07, k * 0.025]], 0.007, '0,0,0', 0.2); });
    local(g, f, 3, () => nail(g, i, (path, w, l) => { path(); g.lineWidth = 0.022; g.strokeStyle = 'rgba(0,0,0,.6)'; g.stroke(); path(); g.fillStyle = '#a8a8a8'; g.fill(); crease(g, [[-w * 0.9, l * 1.03], [0, l * 1.16], [w * 0.9, l * 1.03]], 0.012, '255,255,255', 0.4); }));
  });
  palm.forEach((f, i) => { for (const j of i ? [0, 1, 2] : [1, 2]) local(g, f, j, () => { const y = j ? 0 : -0.17; for (const d of j === 1 ? [-0.012, 0.014] : [0]) crease(g, [[-HALF[i], y + d], [0, y + d + 0.012], [HALF[i], y + d]], 0.011, '0,0,0', 0.8); }); });
  for (const p of PALM) crease(g, p.map(([a, b]) => onHand(4, a, b)), 7, '0,0,0', 0.85);
}));

// ───────────── face ─────────────
export const FACE_W = 2048, FACE_H = 1024;
/** rolled off around the head: u = 0.5 at the nose, v = 0 … 1 from the chest to the crown */
export const faceUv = (x: number, y: number, z: number): P2 => [atan2(x, z - 0.35) / (2 * PI) + 0.5, (y - 6.3) / 3.3];
export interface FaceMarks { eyes: { at: [number, number, number]; r: number }[]; marks: Record<'tip' | 'nasion' | 'sub' | 'mouth' | 'corner' | 'chin' | 'ear' | 'wing', [number, number, number]> }
export interface Features { /** 0 … 1 */ lines: number; stubble: number; beard: string; /** x, y in distances of the pupils from the middle of the eyes, size */ moles: [number, number, number][] }
type Num = ArrayLike<number>;

/** Colour (multiplies the tone of the skin) and relief of a face; pos, nor, faces = the refined skin */
export function facePictures({ eyes, marks: M }: FaceMarks, look: Features, pos: Num, nor: Num, faces: Num) {
  const px = (x: number, y: number, z: number): P2 => { const [u, v] = faceUv(x, y, z); return [u * FACE_W, (1 - v) * FACE_H]; }, front: number[] = [];
  for (let i = 0; i < pos.length; i += 3) if (pos[i + 1] > 6.6 && pos[i + 2] > 0.5 && nor[i + 2] > 0.05 && !(abs(pos[i]) < M.corner[0] + 0.05 && abs(pos[i + 1] - M.mouth[1]) < 0.2 && pos[i + 2] < M.corner[2] - 0.06)) front.push(i); // not the inside of the mouth
  const on = (x: number, y: number): P2 => { let best = 1e9, z = 1.4; for (const i of front) { const d = (pos[i] - x) ** 2 + (pos[i + 1] - y) ** 2; if (d < best) { best = d; z = pos[i + 2]; } } return px(x, y, z); };
  const eye = eyes[0].at, D = eye[0] * 2, y0 = eye[1], both = (pts: P2[]) => [1, -1].map((q) => pts.map(([x, y]) => on(q * x * D, y0 + y * D))), cx = M.corner[0] / D, my = (M.mouth[1] - y0) / D, wy = (M.wing[1] - y0) / D, wx = abs(M.wing[0]) / D;
  // [line, width in pixels, strength of the relief, strength of the colour]
  const folds: [P2[], number, number, number][] = [], old = 0.25 + 0.75 * look.lines;
  const add = (pts: P2[], w: number, a: number, c: number) => { for (const l of both(pts)) folds.push([l, w, a, c]); };
  add([[0.29, 0.02], [0.36, 0.115], [0.5, 0.155], [0.64, 0.115], [0.72, 0.03]], 4, 0.55 * old, 0.42 * old); // fold of the upper lid
  add([[0.3, -0.07], [0.4, -0.155], [0.53, -0.185], [0.68, -0.12]], 5, 0.2, 0.08); add([[0.27, -0.1], [0.33, -0.21], [0.42, -0.27]], 7, 0.15, 0.06); // under the eye
  for (const [a, b] of [[0.05, 0.1], [0, 0.01], [-0.05, -0.08]]) add([[0.78, a], [0.86, (a + b) / 2], [0.93, b]], 2.5, 0.3 * look.lines, 0.14 * look.lines);
  add([[wx + 0.03, wy + 0.06], [wx + 0.12, wy - 0.06], [cx + 0.10, my + 0.13], [cx + 0.13, my + 0.01]], 12, 0.26 * old, 0.08 * old); add([[cx + 0.01, my], [cx + 0.05, my - 0.04]], 5, 0.5 * old, 0.3 * old);
  add([[0.07, 0.2], [0.055, 0.3]], 4, 0.25 * look.lines, 0.1);
  for (const [y, w, bow] of [[0.63, 0.62, 0.03], [0.78, 0.7, 0.04], [0.94, 0.5, 0.03]]) folds.push([[-w, -w * 0.6, -w * 0.2, w * 0.2, w * 0.6, w].map((x) => on(x * D, y0 + (y + bow * cos((x / w) * 2.6)) * D)), 3.5, 0.26 * look.lines, 0.05 * look.lines]);
  folds.push([[on(-0.13 * D, M.chin[1] + 0.28), on(0, M.chin[1] + 0.31), on(0.13 * D, M.chin[1] + 0.28)], 10, 0.3, 0.12]);
  const r = seeded(41), n = faces.length / 4, spot = (): [number, number, number] => { const f = Math.floor(r() * n) * 4, a = r(), b = r(), w = [(1 - a) * (1 - b), a * (1 - b), a * b, (1 - a) * b]; return [0, 1, 2].map((c) => w.reduce((s, q, k) => s + q * pos[faces[f + k] * 3 + c], 0)) as [number, number, number]; };
  const dots: [P2, number][] = [], soft = (a: number, b: number, v: number) => { const t = Math.min(1, Math.max(0, (v - a) / (b - a))); return t * t * (3 - 2 * t); };
  if (look.stubble) for (let i = 0; i < 90000; i++) {
    const [x, y, z] = spot(), side = abs(x); if (y > M.tip[1] + 0.1 || y < M.chin[1] - 0.35 || z < 0.3) continue;
    let d = soft(M.sub[1] - 0.02, M.mouth[1] - 0.04, y); d = Math.max(d, 0.8 * soft(0.42, 0.62, side) * soft(M.tip[1] + 0.05, M.mouth[1], y)) * soft(M.chin[1] - 0.2, M.chin[1] + 0.06, y) * soft(0.3, 0.6, z);
    if (hypot(x / (cx * D + 0.05), (y - M.mouth[1] + 0.01) / 0.11) < 1) d = 0; if (r() < d) dots.push([px(x, y, z), 0.6 + r() * 0.8]);
  }
  const colour = canvasTexture(FACE_W, FACE_H, (g) => {
    g.fillStyle = '#fff'; g.fillRect(0, 0, FACE_W, FACE_H);
    for (let i = 0; i < 1500; i++) glow(g, r() * FACE_W, r() * FACE_H, 8 + r() * 30, 8 + r() * 30, r() > 0.45 ? '214,120,100,.10' : r() > 0.5 ? '150,110,84,.06' : '255,240,214,.10');
    for (const [l, w, , c] of folds) crease(g, l, w, '120,52,38', c);
    g.fillStyle = look.beard; for (const [[x, y], s] of dots) { g.globalAlpha = 0.12 + 0.24 * r(); g.fillRect(x, y, s, s * 1.7); } g.globalAlpha = 1;
    for (let i = 0; i < 16000; i++) { g.fillStyle = r() > 0.35 ? 'rgba(140,66,48,.10)' : 'rgba(255,250,240,.12)'; g.fillRect(r() * FACE_W, r() * FACE_H, 1 + r(), 1 + r()); }
    for (const [x, y, s] of look.moles) { const [a, b] = on(x * D, y0 + y * D); glow(g, a, b, s * 1.6, s * 1.6, '96,48,34,.75'); }
  }, true);
  const relief = canvasTexture(FACE_W, FACE_H, (g) => {
    g.fillStyle = '#8c8c8c'; g.fillRect(0, 0, FACE_W, FACE_H);
    for (let i = 0; i < 1100; i++) { const c = r() > 0.5 ? '255,255,255' : '0,0,0', q = 6 + r() * 20; glow(g, r() * FACE_W, r() * FACE_H, q, q, `${c},.055`); }
    for (let i = 0; i < 42000; i++) { g.fillStyle = `rgba(0,0,0,${0.06 + r() * 0.16})`; g.beginPath(); g.ellipse(r() * FACE_W, r() * FACE_H, 0.7 + r() * 0.8, 0.7 + r() * 0.8, 0, 0, 7); g.fill(); }
    for (let i = -11; i <= 11; i++) { const x = (i / 11.5) * cx * D; crease(g, [on(x, M.mouth[1] + 0.055), on(x * 1.03, M.mouth[1] - 0.01), on(x * 1.05, M.mouth[1] - 0.085)], 1.6, '0,0,0', 0.3); }
    for (const [l, w, a] of folds) crease(g, l, w, '0,0,0', a);
  });
  return { colour, relief };
}

/** the line of Three.js that is replaced; a test watches that it still exists */
export const DIFFUSE = 'reflectedLight.directDiffuse += irradiance * diffuseBRDF * ( 1.0 - F );';
/** Skin lets light in: red reaches furthest around the edge of a shadow, so that it is never grey */
export function skinMaterial() {
  const m = mat.skin(); m.color.set(0xffffff); m.roughness = 0.56; m.clearcoat = 0; m.sheen = 0; m.specularIntensity = 0.6;
  m.onBeforeCompile = (q) => {
    q.fragmentShader = q.fragmentShader.replace('#include <lights_physical_pars_fragment>', THREE.ShaderChunk.lights_physical_pars_fragment.replace(DIFFUSE, `vec3 around = vec3( 0.32, 0.11, 0.06 );
      reflectedLight.directDiffuse += clamp( ( dot( geometryNormal, directLight.direction ) + around ) / ( 1.0 + around ), 0.0, 1.0 ) * directLight.color * diffuseBRDF * ( 1.0 - F );`));
  };
  m.customProgramCacheKey = () => 'skin'; return m;
}
