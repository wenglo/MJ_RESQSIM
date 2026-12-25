// Jakob and Markus in the new uniform of the Red Cross Salzburg (yellow jacket, red trousers).
// The bodies come from tools/figures (MakeHuman base mesh, CC0), shaped after measures taken from two photos and dressed in simulated
// cloth; skin, eyes and the pattern of the uniform are painted here. No photo is part of the page.
// ANNAHME: first name on the dark chest label, black shoes, white shirt.
import * as THREE from 'three';
import { airy, box, group, mesh, tube, V } from './shapes';
import { canvasTexture, mat, seeded, weave } from './materials';
import { createActor, type Act, type Face } from './acting';
import { cap, ell, smax, smin, surface, type Field } from './sculpt';
import { coarse, covered, fromDataUrl, normalsOf, pickRows, readFigure, refine, siblings, skeletonOf, skinned, split, weightsFor, type FigureFile } from './figure';

const { abs, max, min, PI, hypot, exp } = Math;
const clamp = (v: number) => min(1, max(0, v)), soft = (a: number, b: number, v: number) => { const t = clamp((v - a) / (b - a)); return t * t * (3 - 2 * t); };
const bump = (d: number, w: number) => exp(-((d / w) ** 2));
const YELLOW = '#d6dc10', RED = '#c40d12', DARK_RED = '#a30b10', SILVER = '#c3c8cc', INK = '#17181a';
const files = import.meta.glob<string>('./people/*.bin', { eager: true, query: '?inline', import: 'default' });

// ───────────── looks: colours read off the photos ─────────────
interface Look { hair: [string, string]; brow: string; beard: string; glasses: boolean; smile: number; lids: number; skin: string; blush: string; lips: string; iris: [string, string]; stubble: number; shade: string; blushing: number }
const LOOKS = {
  jakob: { hair: ['#1a110b', '#4a3323'], brow: '#6b4d38', beard: '#8a6850', glasses: true, smile: 0.2, lids: -0.3, skin: '#d99e84', blush: '#cc6d58', lips: '#c4695c', iris: ['#4c6a69', '#1f3233'], stubble: 1, shade: '#7d5a46', blushing: 0.5 },
  markus: { hair: ['#241c16', '#6c5a4a'], brow: '#3d2d22', beard: '#33241a', glasses: false, smile: 0.2, lids: -0.3, skin: '#dca188', blush: '#d4735f', lips: '#bd5f59', iris: ['#54361f', '#23150a'], stubble: 0.12, shade: '#7a5844', blushing: 0.62 },
} satisfies Record<string, Look>;
export type Who = keyof typeof LOOKS;
export const FACE: readonly Face[] = ['open', 'wide', 'round', 'press', 'part', 'smile', 'blink', 'brows', 'squint'];

function eyeTexture([light, dark]: [string, string]) { // iris 11.7 mm on a ball of 24 mm; seen from the pole (v = 1)
  return canvasTexture(1024, 512, (g) => {
    const r = seeded(11), W = 1024, H = 512, at = (deg: number) => (deg / 180) * H, I = at(29.5), P = at(11);
    g.fillStyle = '#d9d2cb'; g.fillRect(0, 0, W, H);
    const pink = g.createLinearGradient(0, I, 0, at(80)); pink.addColorStop(0, 'rgba(190,120,105,0)'); pink.addColorStop(1, 'rgba(190,105,90,.4)'); g.fillStyle = pink; g.fillRect(0, I, W, H);
    for (let i = 0; i < 70; i++) { let x = r() * W, y = at(85); g.strokeStyle = `rgba(170,50,40,${0.05 + r() * 0.1})`; g.lineWidth = 0.6 + r(); g.beginPath(); g.moveTo(x, y); while (y > I + 25 + r() * 40) { x += (r() - 0.5) * 14; y -= 10; g.lineTo(x, y); } g.stroke(); }
    const iris = g.createLinearGradient(0, 0, 0, I); iris.addColorStop(0, dark); iris.addColorStop(0.42, light); iris.addColorStop(0.75, light); iris.addColorStop(0.93, dark); iris.addColorStop(1, '#1d1a18'); g.fillStyle = iris; g.fillRect(0, 0, W, I);
    for (let i = 0; i < 520; i++) { const x = r() * W, a = P + r() * 14, b = I * (0.6 + r() * 0.34); g.strokeStyle = r() > 0.5 ? 'rgba(255,240,210,.16)' : 'rgba(10,8,6,.22)'; g.lineWidth = 1 + r() * 2; g.beginPath(); g.moveTo(x, a); g.lineTo(x + (r() - 0.5) * 12, b); g.stroke(); }
    const rim = g.createLinearGradient(0, I - 6, 0, I + 7); rim.addColorStop(0, 'rgba(25,20,18,.9)'); rim.addColorStop(1, 'rgba(25,20,18,0)'); g.fillStyle = rim; g.fillRect(0, I - 6, W, 13);
    g.fillStyle = '#050404'; g.fillRect(0, 0, W, P);
  }, true);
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
  for (const c of [0.33, 0.67, 0.17, 0.83]) seam(g, [[c * W, y(0.29)], [(c + (c > 0.5 ? -0.008 : 0.008)) * W, y(0.6)], [c * W, y(0.86)]], 3);
  // zips: middle, two at the chest, two pockets
  seam(g, [[W / 2, y(0)], [W / 2, y(1)]], 13, INK); seam(g, [[W / 2, y(0)], [W / 2, y(1)]], 3, '#5b5e63');
  for (const q of [-1, 1]) { seam(g, [[W / 2 + q * 62, y(0.56)], [W / 2 + q * 62, y(0.77)]], 11, INK); seam(g, [[W / 2 + q * 305, y(0.13)], [W / 2 + q * 270, y(0.4)]], 11, INK); }
  for (const [x, v] of [[W / 2 - 62, 0.755], [W / 2 + 62, 0.755], [W / 2 - 271, 0.385], [W / 2 + 271, 0.385], [W / 2, 0.955]]) { g.fillStyle = '#8d9196'; g.fillRect(x - 5, y(v), 10, 13); g.fillStyle = '#101113'; g.fillRect(x - 6, y(v) + 12, 12, 26); } // sliders with a pull tab
  badge(g, W / 2 - 182, y(0.72), 170, 58); // the wearer's right
  g.fillStyle = INK; g.fillRect(W / 2 + 98, y(0.72) - 27, 170, 54); g.fillStyle = '#e4e6e8'; g.font = '700 36px "Instrument Sans Variable", sans-serif'; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText(name.toUpperCase(), W / 2 + 183, y(0.72) + 2, 156);
  // back: red cross in a reflecting circle (the picture is cut there)
  for (const x of [0, W]) { g.fillStyle = SILVER; g.beginPath(); g.ellipse(x, y(0.66), 118, 108, 0, 0, 7); g.fill(); g.strokeStyle = '#8b9094'; g.lineWidth = 3; g.stroke(); cross(g, x, y(0.66), 74); }
});
/** v = 0 at the shoulder; out = middle of the outer side */
const sleevePicture = (out: number, pocket: boolean) => clothPicture(1024, 1024, (g, rect) => {
  rect(0, 0, 1, 1, YELLOW); rect(0, 0.93, 1, 0.07, RED); rect(0, 0.71, 1, 0.07, SILVER); rect(0, 0.83, 1, 0.07, SILVER);
  const put = (v: number, draw: () => void) => { g.save(); g.translate(out * 1024, 1024 - v * 1024); g.scale(1, -1); draw(); g.restore(); }; // v runs downwards here
  if (pocket) put(0.36, () => { g.fillStyle = '#d9de12'; g.fillRect(-125, -105, 250, 210); g.strokeStyle = 'rgba(70,72,0,.55)'; g.lineWidth = 4; g.strokeRect(-125, -105, 250, 210); g.fillStyle = INK; g.fillRect(-105, -88, 14, 170); badge(g, 20, 20, 160, 110); g.fillStyle = '#1d6b3a'; g.fillRect(-40, -100, 26, 50); g.fillRect(0, -100, 26, 50); });
  else put(0.32, () => badge(g, 0, 0, 170, 120));
});
/** u = around one leg, 0.5 = front, more = outside; v = 0 at the ankle, 1 at the waist */
const trouserPicture = () => clothPicture(2048, 2048, (g, rect) => {
  const S = 2048, y = (v: number) => S - v * S, line = 'rgba(90,0,4,.75)', r = seeded(4);
  rect(0, 0, 1, 1, RED);
  rect(0, 0.41, 0.2, 0.5, '#b20d12'); rect(0.8, 0.41, 0.2, 0.5, '#b20d12'); // stronger cloth behind
  // knee
  g.fillStyle = DARK_RED; g.beginPath(); g.roundRect(0.27 * S, y(0.475), 0.46 * S, 0.19 * S, 60); g.fill(); g.strokeStyle = line; g.lineWidth = 5; g.stroke();
  for (const v of [0.33, 0.38, 0.43]) for (const x of [0.29, 0.6]) seam(g, [[x * S, y(v)], [(x + 0.11) * S, y(v - 0.004)]], 5, line);
  // lower leg from above: silver, yellow, silver, yellow; red corner inside at the hem
  rect(0, 0, 1, 0.27, YELLOW); rect(0, 0.222, 1, 0.048, SILVER); rect(0, 0.135, 1, 0.04, SILVER);
  g.fillStyle = DARK_RED; g.beginPath(); g.moveTo(0.12 * S, y(0)); g.lineTo(0.12 * S, y(0.05)); g.lineTo(0.18 * S, y(0.075)); g.lineTo(0.36 * S, y(0.075)); g.lineTo(0.36 * S, y(0)); g.fill();
  for (const v of [0.222, 0.27, 0.135, 0.175]) seam(g, [[0, y(v)], [S, y(v)]], 3, 'rgba(60,60,60,.45)');
  seam(g, [[0.98 * S, y(1)], [0.98 * S, y(0)]], 4, line); seam(g, [[0.72 * S, y(0.95)], [0.74 * S, y(0)]], 4, 'rgba(90,0,4,.4)');
  // cargo pocket at the outside of the thigh: flap with a zip, badge and dark strip
  const px = 0.62 * S, pw = 0.25 * S, top = y(0.68), ph = 0.165 * S;
  g.fillStyle = '#ba0c11'; g.fillRect(px, top, pw, ph); g.strokeStyle = line; g.lineWidth = 6; g.strokeRect(px, top, pw, ph); g.setLineDash([10, 7]); g.lineWidth = 2.5; g.strokeRect(px + 12, top + 12, pw - 24, ph - 24); g.setLineDash([]);
  seam(g, [[px + 40, top + 52], [px + pw - 60, top + 52]], 13, INK); seam(g, [[px + 60, top + 90], [px + pw - 60, top + 90], [px + pw - 60, top + 170], [px + 60, top + 170], [px + 60, top + 90]], 4, line);
  badge(g, px + pw * 0.52, top + ph * 0.68, 210, 84); g.fillStyle = INK; g.fillRect(px + pw * 0.52 - 105, top + ph * 0.84, 210, 34);
  for (let i = 0; i < 5000; i++) { g.fillStyle = r() > 0.5 ? 'rgba(255,255,255,.018)' : 'rgba(0,0,0,.03)'; g.fillRect(r() * S, r() * S, 3, 30 * r()); }
});
const fabric = (map: THREE.Texture) => { const m = mat.cloth(0xd2d2d2); m.map = map; m.sheen = 0.25; m.sheenRoughness = 0.6; m.sheenColor.set(0x777777); m.roughness = 0.78; m.bumpMap = weave; m.bumpScale = 0.15; return m; };
/** The red yoke follows the shoulder over trunk and sleeve; yoke = distance from its edge (> 0 inside), with two rows of stitching */
function withYoke(m: THREE.MeshPhysicalMaterial) {
  m.onBeforeCompile = (q) => {
    q.vertexShader = q.vertexShader.replace('#include <common>', '#include <common>\nattribute float yoke; varying float vYoke;').replace('#include <begin_vertex>', '#include <begin_vertex>\nvYoke = yoke;');
    q.fragmentShader = q.fragmentShader.replace('#include <common>', '#include <common>\nvarying float vYoke;').replace('#include <map_fragment>', `#include <map_fragment>
      { float w = fwidth(vYoke) + 0.002; diffuseColor.rgb = mix(diffuseColor.rgb, vec3(${new THREE.Color(RED).toArray().map((v) => (v * 0.65).toFixed(4)).join(',')}), smoothstep(-w, w, vYoke));
        float s = min(abs(vYoke), min(abs(vYoke - 0.05), abs(vYoke - 0.22))); diffuseColor.rgb *= 1.0 - 0.45 * (1.0 - smoothstep(0.006, 0.006 + w, s)); }`);
  };
  m.customProgramCacheKey = () => 'yoke'; return m;
}

/** the trousers were made to fall on this shape (boots() in tools/figures/clothes.py) */
export const shoe: Field = (x, y, z) => { let d = smin(ell(x, y, z, 0, 0.17, 0.42, 0.25, 0.24, 0.4), ell(x, y, z, 0, 0.24, -0.02, 0.22, 0.32, 0.32), 0.22); d = smin(d, cap(x, y, z, [0, 0.3, -0.04], [0, 0.6, -0.06], 0.2), 0.12); return smax(d, 0.07 - y, 0.03); };
const sole: Field = (x, y, z) => smax(smin(hypot(x / 0.27, (z - 0.45) / 0.42) - 1, hypot(x / 0.235, (z + 0.02) / 0.34) - 1, 0.5) * 0.23, abs(y - 0.055) - 0.05, 0.03);


export interface Person {
  id: Who; name: string; root: THREE.Group; head: THREE.Vector3; face: Record<Face, number>; rig: ReturnType<typeof skeletonOf>;
  update(act: Act): void;
  /** share of the hair that is drawn: less from far away */
  detail(share: number): void;
}
/** figure units → scene: 1.76 m become 7.5 units, the scale of a figure beside the set */
export const SIZE = 0.43;

function person(id: Who, name: string, seed: number): Person {
  const look = LOOKS[id], file = readFigure(fromDataUrl(files[`./people/${id}.bin`])), { meta } = file, rig = skeletonOf(meta), { skeleton, by, rest } = rig;
  const root = group(), fig = group(); fig.scale.setScalar(SIZE); fig.position.y = (-meta.foot[0] + 0.22) * SIZE; root.add(fig); fig.add(skeleton.bones[0]);
  const { skin, morphs, deltas } = skinOf(file, look); const parts: THREE.SkinnedMesh[] = [];
  for (const [g, m] of skin) { const o = skinned(g, m, skeleton); fig.add(o); if (g.morphAttributes.position) { o.updateMorphTargets(); parts.push(o); } }
  // clothes
  const add = (g: THREE.BufferGeometry, m: THREE.Material) => fig.add(skinned(g, m, skeleton));
  const jacket = garment(file, 'jacket', 4), pics = [jacketPicture(name), sleevePicture(0.5, true), sleevePicture(0.5, false)];
  pics.forEach((p, i) => add(jacket(i), withYoke(fabric(p))));
  add(garment(file, 'trousers', 2)(0), fabric(trouserPicture()));
  add(garment(file, 'collar', 0)(0), mat.cloth(0xc40d12));
  const linen = mat.cloth(0xe2e1de); linen.bumpScale = 0.08;
  add(garment(file, 'shirt', 0)(0), linen); add(garment(file, 'shirtcollar', 0)(0), linen);
  // hair moves with the head, brows, lashes and beard with the face
  const hair = hairOf(file, look, seed, rest.head, deltas); by.head.add(...hair.head);
  { const o = skinned(hair.face, hair.material, skeleton); o.castShadow = false; o.updateMorphTargets(); fig.add(o); parts.push(o); }
  if (look.glasses) by.head.add(glasses(file, rest.head));
  // eyes
  const white = new THREE.MeshPhysicalMaterial({ map: eyeTexture(look.iris as [string, string]), roughness: 0.55, specularIntensity: 0.4, clearcoat: 0.28, clearcoatRoughness: 0.05 }); // wetter eyes mirror the bright studio panels and look blind from afar
  const eyes = meta.eyes.map(({ at, r }) => { const b = mesh(new THREE.SphereGeometry(r * 0.985, 40, 32), white), o = group(b); b.rotation.x = PI / 2; o.position.set(...at).sub(rest.head); by.head.add(o); return o; });
  // shoes
  for (const q of [-1, 1]) {
    const foot = group(mesh(surface(shoe, 0.045, [-0.4, 0, -0.5], [0.8, 1, 1.5]), mat.color(0x17181b, 0.6)), mesh(surface(sole, 0.03, [-0.36, -0.06, -0.48], [0.72, 0.24, 1.44]), mat.rubber()), ...[0, 1, 2, 3].map((i) => box(0.2 - i * 0.01, 0.02, 0.026, 0.008, mat.color(0x55585d, 0.7), V(0, 0.4 - i * 0.012 + (i < 2 ? 0.02 : 0), 0.24 + i * 0.09), [0.4, 0, 0])));
    foot.position.set(q * meta.foot[1] * SIZE, 0, (meta.foot[2] - 0.2) * SIZE); foot.rotation.y = q * 0.2; root.add(foot);
  }
  // moving cloth is slow to hit: two plain bodies take the clicks
  const touch = new THREE.MeshBasicMaterial({ colorWrite: false, depthWrite: false, transparent: true });
  for (const [y, h, w, d] of [[5.1, 5.4, 1.15, 0.62], [1.5, 3, 0.85, 0.55]]) { const o = airy(mesh(new THREE.CylinderGeometry(1, 1, h, 16), touch, V(0, y, 0.1))); o.scale.set(w, 1, d); o.userData.pick = true; root.add(o); }
  const face = Object.fromEntries(FACE.map((k) => [k, 0])) as Record<Face, number>;
  const actor = createActor({ by, rest, fig, eyes, face, smile: look.smile, seed, blinkRest: look.lids }), strands = hair.head[1].geometry, all = strands.index!.count, both: { g: THREE.BufferGeometry; near: THREE.BufferAttribute; far: THREE.BufferAttribute }[] = []; let close = true;
  fig.traverse((o) => { const g = (o as THREE.Mesh).geometry as THREE.BufferGeometry | undefined; if (g?.userData.far) both.push({ g, near: g.index!, far: g.userData.far as THREE.BufferAttribute }); });
  return {
    id, name, root, head: V(0, 7.95, 0), face, rig,
    detail(share) { const near = share > 0.3; if (near !== close) { close = near; for (const { g, near: n, far } of both) g.setIndex(near ? n : far); hair.face.setDrawRange(0, near ? Infinity : hair.sparse); } strands.setDrawRange(0, Math.floor((all * share) / 6) * 6); },
    update(act) { actor.update(act); for (const p of parts) morphs.forEach((k, i) => { p.morphTargetInfluences![i] = face[k]; }); },
  };
}
/** Skin (what is inside trousers and shoes is left out), teeth and tongue: refined once, coloured by the place on the face */
function skinOf(file: FigureFile, look: Look) {
  const quads = file.get('skin.quads'), base = file.get('skin.pos'), n = base.length / 3, step = refine(quads, n), pos = step.apply(base, 3, true), kind = file.get('skin.kind'), hidden = covered(file), M = file.meta.marks;
  const nor = normalsOf(pos, step.faces), { bone, weight } = weightsFor(file, 'skin', step), lip = step.apply(Float32Array.from(file.get('skin.lip'), (v) => v / 255), 1, false), eyes = file.meta.eyes;
  const deltas = FACE.map((k) => { const d = new Float32Array(n * 3), i = file.get(`face.${k}.i`), v = file.get(`face.${k}.d`); for (let q = 0; q < i.length; q++) for (let c = 0; c < 3; c++) d[i[q] * 3 + c] = v[q * 3 + c]; return step.apply(d, 3, true); });
  const turned = deltas.map((d) => { const p = pos.map((v, i) => v + d[i]), m = normalsOf(p, step.faces); return m.map((v, i) => v - nor[i]); });
  const under = step.apply(Float32Array.from(file.get('skin.hair'), (v) => v / 255), 1, false), root = new THREE.Color(look.hair[0]);
  const col = new Float32Array(step.count * 3), c = new THREE.Color(), tone = new THREE.Color(look.skin), blush = new THREE.Color(look.blush), red = new THREE.Color(look.lips), dark = new THREE.Color(look.shade);
  for (let i = 0; i < step.count; i++) {
    const x = abs(pos[i * 3]), y = pos[i * 3 + 1], z = pos[i * 3 + 2]; c.copy(tone);
    if (y > M.chin[1] - 1.5 && x < 1.4) {
      const front = soft(0.3, 0.9, z);
      const cheek = bump(hypot((x - M.corner[0] * 1.75) / 0.24, (y - M.sub[1] - 0.06) / 0.17), 1) * front, nose = bump(hypot(x / 0.15, (y - M.tip[1]) / 0.12), 1) * soft(M.tip[2] - 0.3, M.tip[2] - 0.05, z), ear = soft(M.ear[0] - 0.16, M.ear[0], x) * soft(1.0, 0.8, z);
      c.lerp(blush, look.blushing * clamp(cheek * 0.62 + nose * 0.6 + ear * 0.75 + 0.18 * bump(hypot(x / 0.3, (y - M.chin[1] - 0.1) / 0.12), 1) * front));
      c.lerp(dark, look.stubble * 0.17 * soft(M.sub[1] + 0.02, M.mouth[1] - 0.05, y) * soft(M.chin[1] - 0.45, M.chin[1] - 0.1, y) * soft(0.25, 0.6, z) * (1 - lip[i]));
      for (const e of eyes) { const d = hypot(pos[i * 3] - e.at[0], (y - e.at[1] + 0.03) * 1.25); c.lerp(blush, 0.26 * bump(d - 0.13, 0.07) * front); c.lerp(dark, 0.12 * bump(d - 0.2, 0.08) * front * soft(e.at[1] + 0.05, e.at[1] - 0.1, y)); }
      c.lerp(red, lip[i] * 0.9);
    } else if (y < 4.6) c.lerp(blush, 0.16);
    if (under[i] > 0.01) c.lerp(root, 0.72 * under[i]);
    c.toArray(col, i * 3);
  }
  const uvAt = (_: number, v: number): [number, number] => { const x = pos[v * 3], y = pos[v * 3 + 1], z = pos[v * 3 + 2]; return y > 5 ? [Math.atan2(x, z - 0.35) / (2 * PI) + 0.5, (y - 6.3) / 3.3] : [x * 0.12, -0.5 + z * 0.1 + y * 0.07]; };
  const mats = [0xffffff, 0xcfc8ba, 0xa8504a].map((c, i) => { const m = skinMaterial(); if (i) { m.color.set(c); m.roughness = 0.35; m.clearcoat = 0.4; } return m; });
  const skin = mats.map((m, k): [THREE.BufferGeometry, THREE.Material] => {
    const own: number[] = [], origin: number[] = []; for (let f = 0; f < step.faces.length / 4; f++) if (kind[f >> 2] === k && !hidden[step.faces[f * 4]]) { own.push(...step.faces.subarray(f * 4, f * 4 + 4)); origin.push(f >> 2); }
    const { from, uv, tri, corners } = split(own, uvAt, true), g = new THREE.BufferGeometry(), put = (a: string, v: Num, d: number) => g.setAttribute(a, new THREE.BufferAttribute(pickRows(v, from, d), d));
    put('position', pos, 3); put('normal', nor, 3); put('color', k ? col.map(() => 1) : col, 3); g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2)); g.setIndex(tri); g.userData.far = new THREE.Uint32BufferAttribute(coarse(corners, tri, siblings(origin)), 1);
    g.setAttribute('skinIndex', new THREE.BufferAttribute(Uint8Array.from(pickRows(bone, from, 4)), 4)); put('skinWeight', weight, 4);
    g.morphTargetsRelative = true; g.morphAttributes.position = deltas.map((d) => new THREE.BufferAttribute(pickRows(d, from, 3), 3)); g.morphAttributes.normal = turned.map((d) => new THREE.BufferAttribute(pickRows(d, from, 3), 3));
    return [g, m];
  });
  return { skin, morphs: FACE, deltas };
}
type Num = ArrayLike<number>;
/** pores and fine unevenness, drawn once for both */
const pores = (() => { let t: THREE.CanvasTexture | null = null; return () => (t ??= canvasTexture(1024, 1024, (g) => {
  const r = seeded(21); g.fillStyle = '#909090'; g.fillRect(0, 0, 1024, 1024);
  for (let i = 0; i < 900; i++) { const x = r() * 1024, y = r() * 1024, q = 12 + r() * 40, f = g.createRadialGradient(x, y, 0, x, y, q), c = r() > 0.5 ? '255,255,255' : '0,0,0'; f.addColorStop(0, `rgba(${c},.05)`); f.addColorStop(1, `rgba(${c},0)`); g.fillStyle = f; g.fillRect(x - q, y - q, q * 2, q * 2); }
  for (let i = 0; i < 26000; i++) { g.fillStyle = `rgba(0,0,0,${0.08 + r() * 0.2})`; g.beginPath(); g.ellipse(r() * 1024, r() * 1024, 0.8 + r() * 1.3, 0.8 + r(), r() * 3, 0, 7); g.fill(); }
})); })();
function skinMaterial() { const m = mat.skin(); const t = pores().clone(); t.wrapS = t.wrapT = THREE.RepeatWrapping; t.repeat.set(3, 2); m.color.set(0xffffff); m.vertexColors = true; m.bumpMap = t; m.bumpScale = 0.55; m.roughness = 0.58; m.clearcoat = 0.08; return m; }

/** columns = pattern coordinates per vertex: 4 = trunk and sleeve (region per face), 2 = one region, 0 = plain cloth */
function garment(file: FigureFile, name: string, columns: 0 | 2 | 4) {
  const quads = file.get(`${name}.quads`), pos = file.get(`${name}.pos`), nor = normalsOf(pos, quads), { bone, weight } = weightsFor(file, name), uvs = columns ? file.get(`${name}.uv`) : null, part = columns === 4 ? file.get(`${name}.part`) : null;
  return (region: number) => {
    const own: number[] = [], origin: number[] = [], M = quads.length / 16; for (let f = 0; f < quads.length / 4; f++) if (!part || part[f] === region) { for (let k = 0; k < 4; k++) own.push(quads[f * 4 + k]); origin.push(f % M); }
    const o = region ? 2 : 0, { from, uv, tri, corners } = split(own, (_, v) => (uvs ? [uvs[v * columns + o], uvs[v * columns + o + 1]] : [(pos[v * 3] + pos[v * 3 + 2]) * 0.6, pos[v * 3 + 1] * 0.6]), !!uvs), g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(pickRows(pos, from, 3), 3)); g.setAttribute('normal', new THREE.BufferAttribute(pickRows(nor, from, 3), 3)); g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2)); g.setIndex(tri);
    if (!name.endsWith('collar')) g.userData.far = new THREE.Uint32BufferAttribute(coarse(corners, tri, siblings(origin)), 1); // collars are not refined
    if (part) g.setAttribute('yoke', new THREE.BufferAttribute(pickRows(file.get(`${name}.yoke`), from, 1), 1));
    g.setAttribute('skinIndex', new THREE.BufferAttribute(Uint8Array.from(pickRows(bone, from, 4)), 4)); g.setAttribute('skinWeight', new THREE.BufferAttribute(pickRows(weight, from, 4), 4));
    return g;
  };
}
/** Strands as narrow ribbons. width = [root, middle, tip]; colours run from the root to the tip and differ from strand to strand */
function ribbons(pts: Num, k: number, width: [number, number, number], dark: THREE.Color, light: THREE.Color, r: () => number, centre: THREE.Vector3, vary: number, copies = 1) {
  if (copies > 1) { // more hair than the file holds: neighbours of each strand, moved a little
    const more = new Float32Array(pts.length * copies);
    for (let s = 0; s < pts.length / 3 / k; s++) for (let c = 0; c < copies; c++) { const d = [0, 1, 2].map(() => (c ? (r() - 0.5) * 0.075 : 0)); for (let i = 0; i < k * 3; i++) more[(s * copies + c) * k * 3 + i] = pts[s * k * 3 + i] + d[i % 3] * (0.6 + 0.6 * Math.floor(i / 3) / k); }
    pts = more;
  }
  const n = pts.length / 3 / k, pos = new Float32Array(n * k * 6), nor = new Float32Array(n * k * 6), col = new Float32Array(n * k * 6), idx = new Uint32Array(n * (k - 1) * 6), p = V(), t = V(), o = V(), side = V(), c = new THREE.Color(), rnd = V(); let q = 0;
  for (let s = 0; s < n; s++) {
    const tone = 1 + (r() - 0.5) * vary, mixed = r() * 0.5; rnd.set(r() - 0.5, r() - 0.5, r() - 0.5).multiplyScalar(1.3);
    for (let i = 0; i < k; i++) {
      const at = (s * k + i) * 3, a = (s * k + max(0, i - 1)) * 3, b = (s * k + min(k - 1, i + 1)) * 3, u = i / (k - 1), w = u < 0.5 ? width[0] + (width[1] - width[0]) * u * 2 : width[1] + (width[2] - width[1]) * (u * 2 - 1);
      p.set(pts[at], pts[at + 1], pts[at + 2]); t.set(pts[b] - pts[a], pts[b + 1] - pts[a + 1], pts[b + 2] - pts[a + 2]).normalize(); o.copy(p).sub(centre).normalize().add(rnd);
      side.crossVectors(t, o).normalize().multiplyScalar(w / 2); o.copy(p).sub(centre).normalize(); o.addScaledVector(t, -o.dot(t) * 0.75).addScaledVector(rnd, 0.25).normalize(); c.copy(dark).lerp(light, clamp(u * 0.7 + mixed - 0.05)).multiplyScalar(tone);
      const v = (s * k + i) * 2; for (const g of [0, 1]) { const j = (v + g) * 3, f = g ? 1 : -1; pos[j] = p.x + side.x * f; pos[j + 1] = p.y + side.y * f; pos[j + 2] = p.z + side.z * f; o.toArray(nor, j); c.toArray(col, j); }
      if (i) { idx[q++] = v - 2; idx[q++] = v - 1; idx[q++] = v + 1; idx[q++] = v - 2; idx[q++] = v + 1; idx[q++] = v; }
    }
  }
  return { pos, nor, col, idx };
}
/** twice as many points along each strand, on a curve through the given ones */
function smoother(pts: Num, k: number) {
  const n = pts.length / 3 / k, K = k * 2 - 1, out = new Float32Array(n * K * 3);
  for (let s = 0; s < n; s++) for (let i = 0; i < K; i++) for (let c = 0; c < 3; c++) {
    const at = (q: number) => pts[(s * k + min(k - 1, max(0, q))) * 3 + c], j = i >> 1;
    out[(s * K + i) * 3 + c] = i % 2 ? (9 * (at(j) + at(j + 1)) - at(j - 1) - at(j + 2)) / 16 : at(j);
  }
  return out;
}
function hairOf(file: FigureFile, look: Look, seed: number, head: THREE.Vector3, deltas: Float32Array[]) {
  const r = seeded(seed + 90), [dark, light] = look.hair.map((h) => new THREE.Color(h)), M = file.meta.marks, centre = V(0, M.ear[1] + 0.25, 0.25), points = (n: string) => file.meta.arrays[n].k!;
  const material = new THREE.MeshPhysicalMaterial({ vertexColors: true, roughness: 0.66, side: THREE.DoubleSide, envMapIntensity: 0.4, specularIntensity: 0.3 });
  const geo = (g: ReturnType<typeof ribbons>) => { const o = new THREE.BufferGeometry(); o.setAttribute('position', new THREE.BufferAttribute(g.pos, 3)); o.setAttribute('normal', new THREE.BufferAttribute(g.nor, 3)); o.setAttribute('color', new THREE.BufferAttribute(g.col, 3)); o.setIndex(new THREE.BufferAttribute(g.idx, 1)); return o; };
  const curls = points('hair.scalp') > 7, own = file.get('hair.scalp'), k0 = points('hair.scalp'), [pts, k] = curls ? [smoother(own, k0), k0 * 2 - 1] : [own, k0], scalp = mesh(geo(ribbons(pts, k, curls ? [0.0085, 0.0095, 0.005] : [0.009, 0.0115, 0.003], dark, light, r, centre, 0.45, curls ? 2 : 4)), material);
  const quads = file.get('cap.quads'), cp = Float32Array.from(file.get('cap.pos')), cg = new THREE.BufferGeometry(), tri: number[] = [];
  for (let f = 0; f < quads.length; f += 4) tri.push(quads[f], quads[f + 1], quads[f + 2], quads[f], quads[f + 2], quads[f + 3]);
  cg.setAttribute('position', new THREE.BufferAttribute(cp, 3)); cg.setAttribute('normal', new THREE.BufferAttribute(normalsOf(cp, quads), 3)); cg.setIndex(tri);
  const cap = mesh(cg, new THREE.MeshStandardMaterial({ color: dark.clone().multiplyScalar(0.8), roughness: 0.95 })); scalp.castShadow = false; scalp.userData.air = true; for (const o of [scalp, cap]) { o.position.copy(head).negate(); o.raycast = () => {}; }
  // everything on the face in one mesh
  const brow = new THREE.Color(look.brow), beard = new THREE.Color(look.beard), lash = new THREE.Color('#1c130e'), kinds: [string, [number, number, number], THREE.Color, number][] = [['brow', [0.006, 0.0065, 0.002], brow, 0.4], ['lash', [0.006, 0.004, 0.0015], lash, 0.1], ['beard', [0.0075, 0.009, 0.003], beard, 0.7], ['stubble', [0.0036, 0.0036, 0.003], beard, 0.4]];
  const all = kinds.filter(([n]) => file.has(`hair.${n}`)).map(([n, w, c, v]) => { const k = points(`hair.${n}`); return { k, root: file.get(`hair.${n}.root`), g: ribbons(file.get(`hair.${n}`), k, w, c.clone().multiplyScalar(0.75), c.clone().multiplyScalar(1.2), r, centre, v) }; });
  const count = all.reduce((a, q) => a + q.g.pos.length, 0), join = (n: 'pos' | 'nor' | 'col') => { const o = new Float32Array(count); let at = 0; for (const q of all) { o.set(q.g[n], at); at += q.g[n].length; } return o; };
  const idx: number[] = [], from: number[] = []; for (const q of all) { const at = from.length; for (const i of q.g.idx) idx.push(at + i); for (const v of q.root) for (let i = 0; i < q.k * 2; i++) from.push(v); }
  const face = new THREE.BufferGeometry(), V4 = from.length, si = new Uint8Array(V4 * 4), sw = new Float32Array(V4 * 4), bone = file.meta.bones.findIndex(([n]) => n === 'head'); for (let i = 0; i < V4; i++) { si[i * 4] = bone; sw[i * 4] = 1; }
  face.setAttribute('position', new THREE.BufferAttribute(join('pos'), 3)); face.setAttribute('normal', new THREE.BufferAttribute(join('nor'), 3)); face.setAttribute('color', new THREE.BufferAttribute(join('col'), 3)); face.setIndex(idx);
  face.setAttribute('skinIndex', new THREE.BufferAttribute(si, 4)); face.setAttribute('skinWeight', new THREE.BufferAttribute(sw, 4));
  face.morphTargetsRelative = true; face.morphAttributes.position = deltas.map((d) => new THREE.BufferAttribute(pickRows(d, from, 3), 3));
  const sparse = all.slice(0, all.findIndex((q) => q.k === 2) < 0 ? undefined : -1).reduce((a, q) => a + q.g.idx.length, 0); // without the stubble
  return { head: [cap, scalp], face, material, sparse };
}
/** Round thin glasses; sizes from the photo in relation to the distance of the pupils */
function glasses(file: FigureFile, head: THREE.Vector3) {
  const [l, r] = file.meta.eyes, d = l.at[0] - r.at[0], R = d * 0.405, cx = d * 0.565, y = l.at[1] - d * 0.10, M = file.meta.marks, z = max(l.at[2] + l.r + 0.12, M.nasion[2] + 0.02), rim = new THREE.MeshPhysicalMaterial({ color: 0x14110f, roughness: 0.32, clearcoat: 0.7 });
  const lens = new THREE.MeshPhysicalMaterial({ color: 0xffffff, roughness: 0.03, transparent: true, opacity: 0.05, clearcoat: 0.25, depthWrite: false }), g = group();
  for (const q of [1, -1]) {
    const side = group(mesh(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(Array.from({ length: 40 }, (_, i) => { const a = (i / 40) * PI * 2, k = R * (1 + 0.045 * max(0, Math.sin(a)) * abs(Math.cos(a)) * 2); return V(Math.cos(a) * k, Math.sin(a) * k, 0); }), true), 96, 0.0155, 10, true), rim), box(0.075, 0.05, 0.04, 0.012, rim, V(q * (R + 0.022), R * 0.24, -0.012))), glass = mesh(new THREE.SphereGeometry(R * 4, 24, 12, 0, PI * 2, 0, Math.asin(0.247)), lens, V(0, 0, -R * 3.9), [PI / 2, 0, 0]); glass.castShadow = false; side.add(glass);
    side.position.set(q * cx, y, z); side.rotation.set(-0.06, q * 0.09, 0); g.add(side);
    const ear = V(q * (M.ear[0] - 0.05), M.ear[1] + 0.13, M.ear[2] + 0.02), hinge = V(q * (cx + R * 0.99), y + R * 0.22, z - 0.05);
    g.add(tube([hinge, V(q * (cx + R + 0.06), y + R * 0.24, z - 0.12), V(q * max(cx + R + 0.06, M.ear[0] - 0.05), (hinge.y + ear.y) / 2 + 0.02, (z + ear.z) / 2), ear, V(ear.x * 0.98, ear.y - 0.14, ear.z - 0.13)], 0.014, rim));
  }
  const b = cx - R; g.add(tube([V(-b - 0.012, y + R * 0.30, z), V(-b * 0.55, y + R * 0.47, z + 0.025), V(b * 0.55, y + R * 0.47, z + 0.025), V(b + 0.012, y + R * 0.30, z)], 0.016, rim));
  g.position.copy(head).negate(); g.traverse((o) => { o.raycast = () => {}; }); return g;
}
export const buildPeople = (): Person[] => [person('jakob', 'Jakob', 1), person('markus', 'Markus', 5)];
