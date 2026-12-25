// The nine parts of the training room. Each part knows three poses (assembled, exploded, in focus), its separate pieces
// and what moves while its narration is spoken: `stage` is the index of the current sentence, `u` the seconds within it.
import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import { ALARM_LED, type ControlId } from '../../../packages/sim-core/src';
import { frontLayout, MM_PER_U, SCREEN, SHOCK, WHEEL } from '../../monitor/src/front';
import { airy, box, cyl, fuse, group, lathe, mesh, poly, slab, tube, V } from './shapes';
import { FACE, Patient, type FrontPicture } from './device';
import spots from './instructor/spots.json';
import { C, ease, instructorPage, instructorScreen, mirroredState, type MirroredState, SENT_AT, laptopScreen, audienceScreen, plate, Screen, text, type AudienceView, type LaptopView } from './screens';
import { mat, seeded } from './materials';
import { said } from './narration';
import { bodyGeometry, clothY, drape, hair, jacket, lining, panel, topY, WAIST, zipLines } from './sculpt';

export interface Pose { p: THREE.Vector3; ry?: number; rx?: number; s?: number }
export interface Frame { t: number; dt: number; stage: number; u: number; focus: number; explode: number }
export interface Piece { o: THREE.Object3D; base: THREE.Vector3; ex: THREE.Vector3; k: number }
export interface Part {
  id: string; root: THREE.Group; home: Pose; far: Pose; near: Pose;
  /** where the label sits, in the part's own space */
  label: THREE.Vector3;
  /** view in focus: direction and distance of the camera */
  view: { dir: THREE.Vector3; dist: number };
  pieces: Piece[];
  /** how far the pieces are apart at each sentence (0 … 1) */
  apart: number[];
  update(f: Frame): void;
}

const piece = (o: THREE.Object3D, x: number, y: number, z: number): Piece => ({ o, base: o.position.clone(), ex: V(x, y, z), k: 0 });
const HALF = Math.PI / 2;

/** floating read-out next to a part */
function readout(w: number, h: number, paint: (g: CanvasRenderingContext2D, w: number, h: number) => void, scale = 200) {
  const screen = new Screen(Math.round(w * scale), Math.round(h * scale), (g, cw, ch) => { g.clearRect(0, 0, cw, ch); paint(g, cw, ch); });
  const m = mat.air({ map: screen.texture, side: THREE.FrontSide, toneMapped: false });
  const o = airy(new THREE.Mesh(new THREE.PlaneGeometry(w, h), m));
  o.renderOrder = 5;
  return { screen, o, show: (a: number) => { m.userData.a = a; } };
}
const glassPlate = (g: CanvasRenderingContext2D, w: number, h: number) => plate(g, 3, 3, w - 6, h - 6, 36, 'rgba(24,26,30,.86)', 'rgba(255,255,255,.2)', 3);

// ───────────── patient ─────────────
function patient(): Part {
  const root = group();
  const LIE = 0.16, mattress = mesh(slab(9.2, 5.0, 0.16, 0.7, 0.05), mat.color(0x6d7277, 0.85), V(-0.7, 0.08, 0), [-HALF, 0, 0]);
  const lying = mesh(bodyGeometry(), mat.skin());
  const cut = mesh(new THREE.CylinderGeometry(1, 1, 0.12, 64), mat.graphite(), V(WAIST + 0.02, 0.9, 0), [0, 0, HALF]); cut.scale.set(0.8, 1, 1.42);
  const worn = group(mesh(bodyGeometry(0.075, jacket), mat.cloth(0x9fa6ab)), mesh(bodyGeometry(0.06, lining), mat.cloth(0x9c1f5c)), ...zipLines().map((l) => tube(l, 0.042, mat.cloth(0x9c1f5c))), mesh(bodyGeometry(0.075, panel), mat.cloth(0x1b2436)), mesh(bodyGeometry(0.06, hair), mat.hair()));
  const torso = group(lying, cut, worn); torso.position.y = LIE;
  const pads = group(), dots = group(), wires = group();
  const padAt: [number, number, number, number][] = [[-0.55, 0.95, 0.35, 0], [1.05, -1.2, -0.12, -1.0]];
  for (const [x, z, a, tilt] of padAt) { pads.add(mesh(drape(x, z, 1.35, 0.95, a, 0.035, 0.3, tilt), mat.white())); pads.add(mesh(drape(x, z, 1.05, 0.66, a, 0.055, 0.3, tilt), mat.color(0xd06a2c, 0.6))); }
  const end = (z: number) => V(3.3, 0.12, z);
  const lead = (x: number, z: number, m: THREE.Material, r: number, e: THREE.Vector3) => {
    const y = topY(x, z), side = Math.sign(z) * 0.25;
    const over = (px: number, pz: number) => V(px, clothY(px, pz) + 0.07 + r, pz), low = z * 0.6;
    const path = [V(x, y + 0.09, z), ...(x < 1.8 ? [over(x + 0.4, z + side * 0.4), over(x + 1.0, z + side * (Math.abs(z) > 1.4 ? -1 : 0.6))] : [over(2.6, z * 0.9)])];
    if (x < 1.5) path.push(over(2.45, low * 1.1));
    return tube([...path, over(2.86, low), V(3.3, 1.45, low * 0.8), V(3.42, 0.7, e.z + (low - e.z) * 0.3), V(3.42, 0.16, e.z)], r, m);
  };
  // chest electrodes in the IEC colours: right arm red, left arm yellow, left leg green, right leg black
  const el: [number, number, number][] = [[-1.42, 0.5, 0xc22d26], [-1.42, -0.5, 0xe0b92c], [1.72, -0.34, 0x2f8f4e], [1.72, 0.34, 0x17181a]];
  el.forEach(([x, z, c], i) => {
    const y = topY(x, z);
    dots.add(mesh(drape(x, z, 0.44, 0.44, 0, 0.02, 0.7), mat.white()), cyl(0.09, 0.11, 0.1, mat.color(c, 0.4), V(x, y + 0.06, z)));
    wires.add(lead(x, z, mat.color(c === 0x17181a ? 0x2a2c30 : c, 0.55), 0.028, end(-0.45 + i * 0.09)));
  });
  for (const [x, z] of padAt) wires.add(lead(x + 0.35, z, mat.rubber(), 0.045, end(0.35 + (z > 0 ? 0.12 : 0))));
  const plug = (z: number, m: THREE.Material) => group(box(0.62, 0.24, 0.42, 0.07, m, V(3.55, 0.12, z)), box(0.2, 0.14, 0.3, 0.03, mat.darkMetal(), V(3.93, 0.12, z)));
  wires.add(plug(-0.3, mat.graphite()), plug(0.42, mat.color(0xd06a2c, 0.5)));
  fuse(wires); fuse(dots);
  for (const o of [pads, dots, wires]) o.position.y = LIE;
  // light that runs over the body while the simulation "gives" it values
  const M = 60, waveG = new THREE.PlaneGeometry(1, 1, 1, M), wave = airy(mesh(waveG, mat.air({ color: 0x8df0b4, toneMapped: false }))); wave.frustumCulled = false;
  const tag = readout(3.1, 0.95, (g, w, h) => { glassPlate(g, w, h); text(g, 'Messwert am Körper', 40, 74, 34, C.dim); text(g, 'keiner', 40, 146, 60, C.ink, 650); });
  tag.o.position.set(2.5, 4.9, 0);
  root.add(mattress, torso, pads, dots, wires, wave, tag.o);
  return {
    id: 'patient', root, label: V(-3.7, 3.35, 0),
    home: { p: V(-0.2, 0.3, 2.35), ry: Math.PI }, far: { p: V(-0.2, 0.35, 4.6), ry: Math.PI }, near: { p: V(-0.3, 0.5, 0), ry: Math.PI + 0.35, s: 0.88 },
    view: { dir: V(-0.1, 0.62, 1), dist: 12.5 },
    pieces: [piece(mattress, 0, -0.12, 0), piece(torso, 0, 0.55, 0), piece(dots, 0, 1.15, 0), piece(pads, 0, 1.45, 0), piece(wires, 0, 1.0, 0)],
    apart: [0, 0.15, 1, 0.5, 0],
    update(f) {
      tag.o.rotation.y = -root.rotation.y; tag.screen.draw(0, 1); tag.show(f.focus * (f.stage === 2 ? ease(f.u) : 0));
      const m = wave.material as THREE.MeshBasicMaterial, q = (f.u * 0.42) % 1;
      m.userData.a = f.focus * (f.stage === 3 ? Math.sin(q * Math.PI) * 0.85 : 0);
      if (m.userData.a > 0.01) { // a line of light that follows the skin
        const at = waveG.attributes.position as THREE.BufferAttribute, x = -4.3 + q * 7.2;
        for (let i = 0; i <= M; i++) { const z = (i / M - 0.5) * 4.6, y = clothY(x, z) + (LIE + 0.55 * 0.5) + 0.07; at.setXYZ(i * 2, x - 0.025, y, z); at.setXYZ(i * 2 + 1, x + 0.025, y, z); }
        at.needsUpdate = true;
      }
      pads.children.forEach((p, i) => { p.position.y = f.focus * (f.stage === 4 ? 0.7 * (1 - ease(f.u * 0.7 - 1.2 - (i >> 1) * 0.5)) : 0); });
    },
  };
}

// ───────────── patient monitor: an iPad shows the whole front, the printed housing only goes around it ─────────────
const MM = MM_PER_U / 100; // units of front.ts → 10 cm
const outline = (p: [number, number, number][]) => p.map(([x, y, r]): [number, number, number] => [(x - 566) * MM, (585.4 - y) * MM, r * MM]);
/** lit area of the iPad, 227 × 158 mm, and a point of the drawn front on it */
const LIT = { w: 2.27, h: 1.578 }, PX = LIT.h / FACE.h;
const on = (x: number, y: number, z: number) => V((x - FACE.x - FACE.w / 2) * PX, (FACE.y + FACE.h / 2 - y) * PX, z);
/** One side of the accessory bag: black tarpaulin in three sections with two zips around it and a reflective band; side = 1 right, -1 left */
function bag(side: number) {
  const D = 1.12, H = 2.1, o = group(), at = (x: number, w: number, dd: number, dh: number, m: THREE.Material, r = 0.2, y = 0, bevel = 0.03) => o.add(mesh(slab(D + dd, H + dh, w, r, bevel), m, V(side * x, y, 0), [0, HALF, 0]));
  at(0.13, 0.26, -0.06, -0.06, mat.tarp()); at(0.365, 0.19, 0, 0, mat.tarp()); at(0.62, 0.3, -0.02, -0.03, mat.tarp(), 0.24, 0, 0.08);
  for (const x of [0.265, 0.465]) { at(x, 0.03, 0.03, 0.03, mat.graphite(), 0.21, 0, 0.008); at(x - 0.022, 0.014, 0.05, 0.05, mat.rubber(), 0.22, 0, 0.005); at(x + 0.022, 0.014, 0.05, 0.05, mat.rubber(), 0.22, 0, 0.005); }
  at(0.365, 0.15, 0.012, 0.42 - H, mat.reflex(), 0.02, -0.16, 0.004); at(0.6, 0.2, -0.006, 0.42 - H, mat.reflex(), 0.02, -0.16, 0.004); // the band goes around the front
  o.add(box(0.012, 0.42, D - 0.22, 0.004, mat.reflex(), V(side * 0.772, -0.16, 0)));
  // sliders with their cords at the front
  [[0.265, -0.2], [0.465, -0.05]].forEach(([x, y]) => o.add(box(0.05, 0.08, 0.04, 0.01, mat.darkMetal(), V(side * x, y, D / 2 + 0.035)), box(0.045, 0.2, 0.03, 0.014, mat.rubber(), V(side * x, y - 0.14, D / 2 + 0.05), [0.1, 0, side * 0.06])));
  // flap that holds the bag at the housing
  o.add(box(0.3, 1.3, 0.05, 0.02, mat.tarp(), V(side * -0.02, 0, -0.42)));
  return fuse(o);
}
function monitor(p: Patient, picture: FrontPicture): Part {
  const root = group(), s = SCREEN;
  // printed frame around the iPad
  const hole = [[-1, 1], [1, 1], [1, -1], [-1, -1]].map(([x, y]): [number, number, number] => [x * (LIT.w / 2 + 0.012), y * (LIT.h / 2 + 0.012), 0.05]);
  const front = group(mesh(poly(outline([[-98, 1130, 40], [-98, 45, 40], [-36, 0, 40], [214, -72, 20], [240, 76, 20], [892, 76, 20], [918, -72, 20], [1168, 0, 40], [1230, 45, 40], [1230, 1130, 40], [900, 1184, 20], [232, 1184, 20]]), 0.1, 0.02, [hole]), mat.offwhite()));
  // latches of the handle
  for (const x of [452, 680]) front.add(box(0.4, 0.13, 0.16, 0.02, mat.offwhite(), V((x - 566) * MM, (585.4 - 60) * MM, -0.1)));
  fuse(front);
  // iPad, 248.6 × 179.5 × 7 mm: keys, wheel and display are all picture
  const still = (c: HTMLCanvasElement) => { const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 16; return t; };
  const lit = (t: THREE.Texture) => { const m = mat.screen(t); m.emissiveIntensity = 0.6; return m; };
  const flat = (o: THREE.Mesh) => { o.castShadow = false; return o; };
  const Z = 0.0415, tablet = group(mesh(slab(2.486, 1.795, 0.07, 0.17, 0.02), mat.aluminium()), mesh(slab(2.44, 1.75, 0.012, 0.15, 0.004), mat.gloss(), V(0, 0, 0.034)),
    flat(mesh(new THREE.PlaneGeometry(LIT.w, LIT.h), lit(still(picture.front)), V(0, 0, Z))), flat(mesh(new THREE.PlaneGeometry(s.w * PX, s.h * PX), lit(p.texture), on(s.x + s.w / 2, s.y + s.h / 2, Z + 0.002))));
  const knob = group(flat(mesh(new THREE.CircleGeometry(WHEEL.dimple.r * PX, 32), lit(still(picture.dimple)), V(WHEEL.dimple.dx * PX, -WHEEL.dimple.dy * PX, 0)))); knob.position.copy(on(WHEEL.cx, WHEEL.cy, Z + 0.002)); tablet.add(knob);
  // the light of the wheel in the colour of the alarm, the shade of a pressed key and the mark of the finger
  const film = (g: THREE.BufferGeometry, color: number) => { const o = airy(new THREE.Mesh(g, mat.air({ color, toneMapped: false }))); o.material.userData.a = 0; tablet.add(o); return o; };
  const glow = film(new THREE.CircleGeometry(WHEEL.bezel * PX, 48), 0xffffff), shade = film(new THREE.PlaneGeometry(1, 1), 0x000000), ring = film(new THREE.RingGeometry(0.1, 0.118, 40), 0xff7a2c);
  glow.position.copy(on(WHEEL.cx, WHEEL.cy, Z + 0.003));
  const keyAt = (id: ControlId): [THREE.Vector3, number, number] => {
    if (id === 'ENC') return [on(WHEEL.cx, WHEEL.cy, 0), 0, 0]; if (id === 'SHOCK') return [on(SHOCK.cx, SHOCK.cy, 0), 0, 0];
    const k = frontLayout(true).keys.find((q) => q.id === id)!; return [on(k.x + k.w / 2, k.y + k.h / 2, 0), k.w * PX, k.h * PX];
  };
  tablet.position.z = -0.12;
  // dark bumper with handle and feet, white shell behind; ANNAHME: shape of the back (only the front is measured)
  const back = group(mesh(poly(outline([[-196, 1128, 30], [-202, -20, 130], [150, -205, 420], [566, -240, 420], [982, -205, 420], [1334, -20, 130], [1328, 1128, 30], [1248, 1136, 10], [1240, 1245, 24], [896, 1245, 24], [884, 1190, 10], [248, 1190, 10], [236, 1245, 24], [-108, 1245, 24], [-116, 1136, 10]]), 0.58, 0.05,
    [outline([[222, 62, 20], [228, -58, 40], [566, -112, 420], [904, -58, 40], [910, 62, 20]]), outline([[-84, 130, 60], [1216, 130, 60], [1216, 1050, 60], [-84, 1050, 60]])], 16), mat.bumper(), V(0, 0, -0.06)));
  back.add(mesh(poly(outline([[-90, 1120, 30], [-90, 90, 60], [1222, 90, 60], [1222, 1120, 30]]), 0.16, 0.03), mat.offwhite(), V(0, 0, -0.56)));
  const base = group(box(2.5, 0.6, 0.5, 0.05, mat.offwhite(), V(0, -0.82, -0.94)), box(0.62, 0.62, 0.52, 0.06, mat.bumper(), V(-0.98, -0.99, -0.93)), box(0.62, 0.62, 0.52, 0.06, mat.bumper(), V(0.98, -0.99, -0.93)), box(0.9, 0.12, 0.02, 0.01, mat.darkMetal(), V(0, -0.8, -1.195)));
  for (let i = 0; i < 6; i++) base.add(box(0.05, 0.05, 0.012, 0.005, mat.gold(), V(-0.3 + i * 0.12, -0.8, -1.206)));
  fuse(back); fuse(base);
  const bags = [-1, 1].map((q) => { const o = bag(q); o.position.set(q * 1.53, -0.16, -0.62); return o; });
  const note = readout(1.5, 0.3, (g, w, h) => { glassPlate(g, w, h); text(g, 'Simuliert: kein Strom', w / 2, h / 2 + 10, 25, C.ink, 600, 'center'); }); note.o.position.set(0, 1.86, 0.1); root.add(note.o);
  root.add(front, tablet, back, base, ...bags);
  let last = -1, todo: [number, () => void][] = [], held: ControlId | null = null, from = 0, angle = 0, want = 0, seen = 0;
  const down = (id: ControlId) => { held = id; p.down(id); }, up = () => { if (held) p.up(held); held = null; }, turn = (n: number) => { p.turn(n); want -= (n * Math.PI) / 8; };
  const tap = (at: number, id: ControlId): [number, () => void][] => [[at, () => down(id)], [at + 0.3, up]];
  const calm = () => { up(); p.sim.device.s.overlay = null; if (p.sim.device.s.mode !== 'monitor') p.press('MONITOR'); p.phys.set({ rhythm: 'SR', hr: 72, pulse: true, sys: 128, dia: 82, spo2: 97, rr: 14, etco2: 38 }, p.t); };
  const turned = said('monitor', 3, 'Drehrad'), spo2 = said('monitor', 2, 'Sauerstoffsättigung'), nibd = said('monitor', 2, 'Blutdruck'), alarm = said('monitor', 2, 'Verlässt');
  const demo = (): [number, () => void][] => [...tap(0.2, 'ENC'), ...[[0.2, 1], [0.6, 1], [1.0, 1], [1.5, -1]].map(([at, n]): [number, () => void] => [turned + at, () => turn(n)]), ...tap(turned + 2.3, 'BACK')];
  return {
    id: 'monitor', root, label: V(0, 1.75, 0),
    home: { p: V(0, 3.73, -1.2) }, far: { p: V(0.1, 5.2, 0.6), ry: -0.5, s: 1.15 }, near: { p: V(0, 2.65, 0), ry: -0.3, s: 1.36 },
    view: { dir: V(0.05, 0.16, 1), dist: 10.5 },
    pieces: [piece(front, 0, 0, 0.95), piece(tablet, 0, 0, 0.35), piece(back, 0, 0, -0.65), piece(base, 0, 0, -1.25), piece(bags[0], -0.22, 0, -0.5), piece(bags[1], 0.22, 0, -0.5)],
    apart: [0, 1, 0, 0, 0],
    update(f) {
      const live = f.focus > 0.5, stage = live ? f.stage : -1;
      if (stage !== last || f.u < seen - 0.3) { // a new sentence, or the same one again
        if (last >= 2) calm(); last = stage; from = 0;
        todo = stage === 2 ? [[alarm, () => { p.phys.set({ rhythm: 'ST', hr: 156 }, p.t); p.run(6); }]] : stage === 3 ? demo() : stage === 4 ? [...tap(said('monitor', 4, 'simuliert'), 'SHOCK')] : [];
        if (stage === 4) { p.phys.set({ rhythm: 'VF', pulse: false }, p.t); p.sim.device.shockOutcome = { rhythm: 'SR', pulse: true }; p.run(1); p.press('MANUAL'); p.run(1.5); p.press('CHARGE'); p.run(7); }
      }
      seen = f.u;
      if (stage === 3 && f.u - from > 4.4) { from += 4.4; todo = demo(); }
      while (todo.length && f.u - from >= todo[0][0]) todo.shift()![1]();
      angle += (want - angle) * Math.min(1, f.dt * 14); knob.rotation.z = angle;
      const touched = held ?? (Math.abs(want - angle) > 0.02 ? 'ENC' : null), key = touched && keyAt(touched);
      ring.material.userData.a = key ? f.focus : 0; shade.material.userData.a = held && key && key[1] ? 0.4 : 0;
      if (key) { ring.position.copy(key[0]).setZ(Z + 0.006); ring.scale.setScalar(touched === 'ENC' ? 2.15 : 1); if (key[1]) { shade.position.copy(key[0]).setZ(Z + 0.004); shade.scale.set(key[1], key[2], 1); } }
      // light in the wheel exactly as on the device
      const top = p.sim.device.alarms.topActive(), l = top && ALARM_LED[top.priority], lamp = l && (p.t * 1000) % l.periodMs < l.onMs;
      if (lamp) glow.material.color.set(l.color); glow.material.userData.a = lamp ? 0.5 : 0;
      note.screen.draw(0, 1); note.show(f.focus * (f.stage === 4 ? ease(f.u * 1.5 - 1.6) : 0));
      const mark = stage === 2 && f.u < alarm ? [[3, 28, 634, 128], [162, 295, 157, 164], [482, 295, 155, 164]][f.u < spo2 ? 0 : f.u < nibd ? 1 : 2] : undefined;
      p.draw(f.focus > 0 ? 30 : 15, mark);
    },
  };
}

// ───────────── simulation core ─────────────
function core(p: Patient): Part {
  const root = group();
  const cube = mesh(slab(1.7, 1.7, 1.7, 0.2, 0.12), mat.glass()); cube.castShadow = false; cube.userData.air = true; cube.userData.pick = true;
  const edge = airy(new THREE.LineSegments(new THREE.EdgesGeometry(new THREE.BoxGeometry(1.62, 1.62, 1.62)), new THREE.LineBasicMaterial({ color: 0x9fb6c8, transparent: true })));
  edge.material.userData.base = 0.35;
  // grid of points = state of the patient; each heart beat runs through it
  const n = 9, pts = new Float32Array(n ** 3 * 3), col = new Float32Array(n ** 3 * 3);
  let q = 0; for (let x = 0; x < n; x++) for (let y = 0; y < n; y++) for (let z = 0; z < n; z++) { pts[q++] = (x / (n - 1) - 0.5) * 1.25; pts[q++] = (y / (n - 1) - 0.5) * 1.25; pts[q++] = (z / (n - 1) - 0.5) * 1.25; }
  const pg = new THREE.BufferGeometry(); pg.setAttribute('position', new THREE.BufferAttribute(pts, 3)); pg.setAttribute('color', new THREE.BufferAttribute(col, 3));
  const dot = document.createElement('canvas'); dot.width = dot.height = 64; const dg = dot.getContext('2d')!; const gr = dg.createRadialGradient(32, 32, 0, 32, 32, 32); gr.addColorStop(0, '#fff'); gr.addColorStop(0.35, 'rgba(255,255,255,.75)'); gr.addColorStop(1, 'rgba(255,255,255,0)'); dg.fillStyle = gr; dg.fillRect(0, 0, 64, 64);
  const cloud = airy(new THREE.Points(pg, new THREE.PointsMaterial({ size: 0.12, map: new THREE.CanvasTexture(dot), vertexColors: true, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, fog: false })));
  const heart = airy(mesh(new THREE.SphereGeometry(0.17, 32, 24), mat.light(0xff9a5c, 2.2)));
  // clock hand around the cube
  const dial = group(); for (let i = 0; i < 60; i++) { const a = (i / 60) * Math.PI * 2; dial.add(mesh(new THREE.BoxGeometry(i % 5 ? 0.012 : 0.022, i % 5 ? 0.06 : 0.12, 0.012), mat.air({ color: 0xd9dcdf }), V(Math.sin(a) * 1.5, Math.cos(a) * 1.5, 0), [0, 0, -a])); }
  const hand = airy(mesh(new THREE.BoxGeometry(0.03, 0.26, 0.02), mat.air({ color: 0xff9a5c }))); dial.add(hand); airy(dial);
  // curves that leave the cube
  const N = 260, ribbon = (color: number, y: number) => {
    const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.BufferAttribute(new Float32Array(N * 6), 3));
    const idx: number[] = []; for (let i = 0; i < N - 1; i++) idx.push(i * 2, i * 2 + 1, i * 2 + 2, i * 2 + 1, i * 2 + 3, i * 2 + 2); g.setIndex(idx);
    const o = airy(new THREE.Mesh(g, mat.air({ color, toneMapped: false }))); o.position.set(0.9, y, 0); o.frustumCulled = false; return o;
  };
  const curves = (['ecg', 'pleth', 'co2'] as const).map((kind, i) => ({ kind, o: ribbon([0x5fe08a, 0x62d3f5, 0xf3d774][i], 0.5 - i * 0.62) }));
  const twin = readout(3.6, 1.9, (g, w, h) => {
    glassPlate(g, w, h); text(g, 'Lauf 1 und Lauf 2', 44, 74, 36, C.dim);
    [0, 1].forEach((k) => { g.beginPath(); const len = Math.min(1, state.u * 0.4); for (let i = 0; i <= 300 * len; i++) { const x = 44 + (i / 300) * (w - 88), y = 178 + k * 120 - p.phys.ecg('II', 10 + (i / 300) * 3.2) * 58; g[i ? 'lineTo' : 'moveTo'](x, y); } g.strokeStyle = k ? C.accent : C.ecg; g.lineWidth = 5; g.lineJoin = 'round'; g.stroke(); });
    if (state.u > 2.6) text(g, 'identisch', w - 44, 74, 36, C.ok, 650, 'right');
  });
  const log = readout(3.6, 1.9, (g, w, h) => {
    glassPlate(g, w, h); ['00:12  Monitor ein', '01:05  Elektroden angelegt', '01:48  Blutdruck gemessen', '02:31  Rhythmus geändert'].forEach((s, i) => { g.globalAlpha = ease(state.u * 1.3 - i * 0.7); text(g, s, 44, 92 + i * 78, 38, C.ink, 520); });
  });
  for (const r of [twin, log]) { r.o.position.set(2.75, 0, 0.2); r.o.scale.setScalar(0.86); }
  const state = { u: 0 };
  root.add(cube, edge, cloud, heart, dial, twin.o, log.o, ...curves.map((c) => c.o));
  return {
    id: 'core', root, label: V(0, 1.25, 0),
    home: { p: V(0, 3.82, -1.62), s: 0.3 }, far: { p: V(4.0, 8.3, -0.4), ry: 0.5, s: 1.1 }, near: { p: V(-1.75, 2.9, 0), ry: 0, s: 1.22 },
    view: { dir: V(0.12, 0.14, 1), dist: 11 },
    pieces: [], apart: [0, 0, 0, 0, 0, 0],
    update(f) {
      state.u = f.u;
      const beat = p.phys.lastQrs(p.t), since = beat ? p.t - beat.t : 9, pulse = Math.exp(-since * 5);
      cube.rotation.y = edge.rotation.y = cloud.rotation.y = f.t * 0.22; cube.rotation.x = edge.rotation.x = cloud.rotation.x = 0.35 + Math.sin(f.t * 0.3) * 0.08;
      heart.scale.setScalar(0.8 + pulse * 0.7);
      for (let i = 0; i < pts.length; i += 3) {
        const r = Math.hypot(pts[i], pts[i + 1], pts[i + 2]), w = Math.exp(-(((r - since * 1.9) / 0.16) ** 2)), breath = 0.12 + 0.1 * Math.sin(f.t * 1.47 + pts[i + 1] * 3);
        col[i] = breath * 1.6 + w * 2.6; col[i + 1] = breath * 2.1 + w * 1.4; col[i + 2] = breath * 2.8 + w * 0.7;
      }
      pg.attributes.color.needsUpdate = true;
      const clock = f.focus * (f.stage === 2 ? 1 : 0.0), a = Math.floor(p.t * 1) * (Math.PI / 30) + ease((p.t % 1) * 6) * (Math.PI / 30);
      dial.children.forEach((c) => { ((c as THREE.Mesh).material as THREE.Material).userData.a = clock * (c === hand ? 1 : 0.65); });
      hand.position.set(Math.sin(a) * 1.5, Math.cos(a) * 1.5, 0.02); hand.rotation.z = -a;
      curves.forEach(({ kind, o }, i) => {
        const show = f.focus * (f.stage === 3 ? ease(f.u * 1.2 - i * 0.5) : f.stage === 0 ? 0.0 : 0);
        o.material.userData.a = show; if (show < 0.01) return;
        const at = o.geometry.attributes.position as THREE.BufferAttribute;
        // written from left to right like on a monitor, so that the shape of the curve stays true
        const L = 3.9, S = 0.9, now = p.t / S, head = now % L, start = now - head;
        let px = 0, py = 0;
        for (let k = 0; k < N; k++) {
          const x = (k / (N - 1)) * L, gap = x > head && x < head + 0.16, y = p.value(kind, (start + x - (x > head ? L : 0)) * S) * 0.42, dx = x - px, dy = y - py, l = Math.hypot(dx, dy) || 1, h = gap ? 0 : 0.014;
          at.setXYZ(k * 2, x - (dy / l) * h, y + (dx / l) * h, 0); at.setXYZ(k * 2 + 1, x + (dy / l) * h, y - (dx / l) * h, 0); px = x; py = y;
        }
        at.needsUpdate = true;
      });
      twin.show(f.focus * (f.stage === 4 ? ease(f.u * 1.5) : 0)); log.show(f.focus * (f.stage === 5 ? ease(f.u * 1.5) : 0));
      if (f.stage === 4) twin.screen.draw(f.t, 24); if (f.stage === 5) log.screen.draw(f.t, 24);
    },
  };
}

// ───────────── tablet of the instructor ─────────────
function instructor(p: Patient): Part {
  const root = group(), v = { stage: 0, u: 0 }, scr = instructorScreen(v, p); let sent = false, shown: MirroredState = 'normal';
  const display = mat.screen(scr.texture); display.emissiveIntensity = 0.58; // bright pages: small dark letters must survive the tone curve
  const glass = group(mesh(slab(2.45, 1.76, 0.03, 0.15, 0.01), mat.gloss()), mesh(new THREE.PlaneGeometry(2.27, 1.58), display, V(0, 0, 0.02)));
  const board = group(mesh(slab(1.1, 1.3, 0.03, 0.05, 0.01), mat.pcb(), V(-0.55, 0.05, 0)), mesh(slab(1.05, 1.5, 0.04, 0.06, 0.01), mat.graphite(), V(0.6, 0, 0)));
  for (const [x, y, s] of [[-0.75, 0.35, 0.34], [-0.3, 0.3, 0.26], [-0.7, -0.2, 0.22], [-0.3, -0.25, 0.3]]) board.add(mesh(slab(s, s, 0.02, 0.02, 0.004), mat.chip(), V(x, y, 0.02)));
  const back = mesh(slab(2.486, 1.795, 0.07, 0.17, 0.025), mat.aluminium());
  glass.position.z = 0.07; board.position.z = 0.015; back.position.z = -0.03; fuse(board);
  const lean = group(glass, board, back); lean.rotation.x = -0.32; lean.position.y = 1.12;
  const stand = group(lathe([[0, 0], [0.86, 0], [0.88, 0.02], [0.88, 0.07], [0.84, 0.1], [0, 0.1]], mat.aluminium()), box(0.32, 1.15, 0.07, 0.03, mat.aluminium(), V(0, 0.55, -0.32), [-0.2, 0, 0]));
  const lip = box(1.4, 0.07, 0.26, 0.03, mat.aluminium(), V(0, 0.24, 0.24)); stand.add(lip);
  root.add(lean, stand);
  const sendRing = airy(mesh(new THREE.RingGeometry(0.09, 0.12, 40), mat.air({ color: 0xec7430 }), V((spots.send[0] + spots.send[2] / 2 - 0.5) * 2.27, (0.5 - spots.send[1] - spots.send[3] / 2) * 1.58, 0.04))); glass.add(sendRing);
  // the value that travels to the monitor
  const spark = airy(mesh(new THREE.SphereGeometry(0.07, 20, 16), mat.air({ color: 0xffa56b, toneMapped: false }))); root.add(spark);
  return {
    id: 'instructor', root, label: V(0, 2.35, 0),
    home: { p: V(3.05, 2.42, -1.35), ry: -0.2 }, far: { p: V(5.9, 4.6, 1.0), ry: -0.3, s: 1.15 }, near: { p: V(0, 0.55, 0), ry: 0.16, s: 2.5 },
    view: { dir: V(0, 0.24, 1), dist: 10.5 },
    pieces: [piece(glass, 0, 0, 0.75), piece(board, 0, 0, 0.32), piece(back, 0, 0, -0.1), piece(stand, 0, -0.35, 0)],
    apart: [0.55, 0, 0, 0, 0],
    update(f) {
      v.stage = f.focus > 0.5 ? f.stage : 1; v.u = f.focus > 0.5 ? f.u : 0;
      const state = mirroredState(instructorPage(v)); if (state !== shown) { shown = state; p.show(state); }
      const fps = f.focus > 0.5 ? 30 : 4; p.draw(fps); scr.draw(f.t, fps); // the monitor itself is hidden now and does not redraw its display
      const s = f.focus > 0.5 && f.stage === 2 ? f.u - SENT_AT + 0.4 : -1;
      if (s > 0.4 !== sent) { sent = s > 0.4; p.phys.set({ hr: sent ? 110 : 72 }, p.t); } // the mirrored monitor follows
      sendRing.material.userData.a = f.focus * (s > 0 && s < 0.5 ? 1 : 0);
      const q = ease((s - 0.4) / 1.6); spark.material.userData.a = f.focus * (s > 0.4 && q < 1 ? 1 - q * 0.6 : 0);
      spark.position.set(0.85 + q * 1.1, 0.6 + q * 2.3, 0.45);
    },
  };
}

// ───────────── router ─────────────
function router(): Part {
  const root = group(), flat = (o: THREE.Mesh, y: number, tilt = 0) => { o.rotation.x = -HALF + tilt; o.position.y = y; return o; };
  const lid = group(flat(mesh(poly([[-1.24, -0.6, 0.03], [1.24, -0.6, 0.03], [1.16, 0.6, 0.03], [-1.16, 0.6, 0.03]], 0.08, 0.02), mat.black()), 0.3));
  for (let i = 0; i < 17; i++) lid.add(box(2.32, 0.02, 0.022, 0.006, mat.graphite(), V(0, 0.305, -0.56 + i * 0.045))); // fine ribs between the panels
  const facet = (p: [number, number, number][], m: THREE.Material, y: number) => lid.add(flat(mesh(poly(p, 0.07, 0.014), m), y));
  facet([[-1.27, -0.64, 0.03], [1.27, -0.64, 0.03], [0.09, -0.02, 0.03], [0.09, 0.12, 0.02], [-0.09, 0.12, 0.02], [-0.09, -0.02, 0.03]], mat.satin(), 0.352);
  for (const q of [-1, 1]) { const m = (p: [number, number, number][]) => (q > 0 ? p : p.map(([x, y, r]): [number, number, number] => [-x, y, r]).reverse());
    facet(m([[1.29, -0.6, 0.03], [1.23, -0.08, 0.03], [0.12, 0.0, 0.03]]), mat.gloss(), 0.372); facet(m([[0.11, 0.03, 0.02], [1.2, 0.14, 0.03], [1.14, 0.56, 0.03], [0.11, 0.3, 0.02]]), mat.gloss(), 0.372); }
  const leds = Array.from({ length: 6 }, (_, i) => mesh(new RoundedBoxGeometry(0.022, 0.03, 0.02, 1, 0.004), mat.light(0x9fe04a, 2.0), V(-0.3 + i * 0.12, 0.335, 0.645))); leds.forEach((l) => lid.add(airy(l)));
  const tray = group(flat(mesh(poly([[-1.29, -0.66, 0.05], [1.29, -0.66, 0.05], [1.2, 0.66, 0.05], [-1.2, 0.66, 0.05]], 0.25, 0.05), mat.black()), 0.29));
  // back: power, reset, WPS/Wi-Fi, WAN, four LAN sockets
  tray.add(cyl(0.05, 0.05, 0.03, mat.darkMetal(), V(1.02, 0.16, -0.665), [HALF, 0, 0], 20), box(0.09, 0.09, 0.03, 0.01, mat.graphite(), V(0.86, 0.16, -0.665)), box(0.07, 0.07, 0.03, 0.01, mat.graphite(), V(0.7, 0.16, -0.665)));
  for (let i = 0; i < 5; i++) { const x = 0.42 - i * 0.24; tray.add(box(0.17, 0.14, 0.03, 0.008, i ? mat.color(0xb98a1e, 0.5) : mat.color(0x2c5f9e, 0.5), V(x, 0.16, -0.66)), box(0.12, 0.09, 0.035, 0.004, mat.black(), V(x, 0.16, -0.662))); }
  const pcb = group(mesh(slab(2.2, 1.1, 0.04, 0.05, 0.01), mat.pcb(), V(0, 0.2, 0), [-HALF, 0, 0]));
  const r = seeded(5);
  for (const [x, z, s] of [[-0.2, 0, 0.36], [0.5, -0.1, 0.28], [-0.75, 0.15, 0.24]]) pcb.add(box(s, 0.05, s, 0.012, mat.steel(), V(x, 0.24, z)));
  for (let i = 0; i < 46; i++) pcb.add(box(0.05, 0.03, 0.03, 0.006, r() > 0.5 ? mat.gold() : mat.chip(), V((r() - 0.5) * 2, 0.23, (r() - 0.5) * 0.95), [0, r() > 0.5 ? HALF : 0, 0]));
  const antennas = group(...[-1.05, -0.62, 0.62, 1.05].map((x) => group(cyl(0.07, 0.07, 0.16, mat.black(), V(x, 0.24, -0.7), [0, 0, HALF], 24), mesh(poly([[-0.065, 0, 0.01], [0.065, 0, 0.01], [0.062, 1.72, 0.01], [-0.062, 1.72, 0.01]], 0.07, 0.022), mat.satin(), V(x, 0.2, -0.68), [-0.05, 0, x * 0.035]))));
  fuse(tray); fuse(pcb); fuse(antennas); fuse(lid);
  // the cameras get power and data from a small switch (ANNAHME: model unknown, neutral housing)
  const sw = group(box(1.0, 0.26, 0.98, 0.03, mat.darkMetal(), V(0, 0.15, 0)));
  for (let i = 0; i < 5; i++) sw.add(box(0.14, 0.12, 0.02, 0.006, mat.black(), V(-0.34 + i * 0.17, 0.14, 0.488)), airy(mesh(new THREE.SphereGeometry(0.012, 8, 6), mat.light(0x9fe04a, 1.8), V(-0.34 + i * 0.17, 0.235, 0.49))));
  fuse(sw); const cord = tube([V(-0.6, 0.16, -0.7), V(-0.75, 0.1, -0.95), V(-1.3, 0.04, -0.8), V(-1.55, 0.04, 0.2), V(-1.62, 0.1, 0.75), V(-1.9, 0.14, 0.72), V(-2.04, 0.14, 0.5)], 0.028, mat.color(0x3d6c9c, 0.5));
  const swTag = readout(1.1, 0.3, (g, w, h) => { plate(g, 3, 3, w - 6, h - 6, 28, 'rgba(24,26,30,.9)', 'rgba(255,255,255,.28)', 3); text(g, 'PoE-Switch', w / 2, h / 2 + 10, 30, C.ink, 600, 'center'); }); swTag.o.position.set(-2.1, 0.62, 0.3); swTag.o.scale.setScalar(0.7);
  root.add(tray, pcb, lid, antennas, sw, cord, swTag.o);
  const waves = Array.from({ length: 4 }, () => airy(mesh(new THREE.TorusGeometry(1, 0.008, 8, 128), mat.air({ color: 0x9fd0ff }), V(0, 1.2, 0), [HALF, 0, 0]))); root.add(...waves);
  const peers = [['Monitor', 0, 2.75], ['Tablet', 1.95, 1.2], ['Laptop', -1.5, 2.4], ['Ton', 1.5, 2.4], ['Kamera', -2.55, 1.35]].map(([name, x, y], i) => {
    const t = readout(1.15, 0.42, (g, w, h) => { plate(g, 3, 3, w - 6, h - 6, 38, 'rgba(24,26,30,.9)', state.cut && !i ? C.bad : 'rgba(255,255,255,.28)', 4); text(g, name as string, w / 2, h / 2 + 12, 36, C.ink, 600, 'center'); });
    t.o.position.set(x as number, y as number, 0.3); root.add(t.o);
    const a = name === 'Kamera' ? V(-2.1, 0.3, 0) : V(0, 0.75, 0), line = airy(new THREE.Line(new THREE.BufferGeometry().setFromPoints([a, t.o.position]), new THREE.LineBasicMaterial({ color: 0xaebccb, transparent: true, fog: false }))); root.add(line);
    const dots = [0, 1, 2].map(() => airy(mesh(new THREE.SphereGeometry(0.035, 14, 10), mat.air({ color: 0xffa56b, toneMapped: false })))); root.add(...dots);
    return { t, line, dots, a };
  });
  const state = { cut: false };
  return {
    id: 'router', root, label: V(0, 2.1, -0.7),
    home: { p: V(-6.45, 2.42, -1.85), ry: 0.3, s: 0.8 }, far: { p: V(-8.7, 6.8, -1.2), ry: 0.45 }, near: { p: V(0.35, 1.0, 0), ry: 0.0, s: 1.38 },
    view: { dir: V(0.12, 0.52, 1), dist: 11 },
    pieces: [piece(tray, 0, -0.3, 0), piece(pcb, 0, 0.1, 0), piece(lid, 0, 0.6, 0), piece(antennas, 0, 0.25, -0.35)],
    apart: [0, 0, 0, 0, 0],
    update(f) {
      const beside = Math.max(f.focus, ease(f.explode * 2)); sw.position.set(-2.1 * beside, 0, -1.15 * (1 - beside)); swTag.screen.draw(0, 1); swTag.show(f.focus); cord.visible = beside > 0.98;
      state.cut = f.stage === 3 && f.u > 0.4;
      leds.forEach((l, i) => { (l.material as THREE.MeshStandardMaterial).emissiveIntensity = Math.sin(f.t * (3 + i * 1.7) + i) > -0.3 ? 2.4 : 0.3; });
      waves.forEach((w, i) => { const q = (f.t * 0.3 + i / 4) % 1; w.scale.setScalar(0.4 + q * 1.9); w.material.userData.a = f.focus * (1 - q) * (f.stage === 1 ? 0.75 : 0.18); });
      const back = f.stage === 4 ? ease(f.u - 0.6) : state.cut ? 0 : 1;
      peers.forEach(({ t, line, dots, a }, i) => {
        const show = f.focus * (f.stage === 0 ? ease(f.u * 1.2 - 0.3 - i * 0.35) : 1), link = i ? 1 : back;
        t.show(show); t.screen.draw(f.t, 4); line.material.userData.a = show * link * 0.5;
        dots.forEach((d, k) => { let q = (f.t * 0.4 + k / 3) % 1; if (k === 1) q = 1 - q; d.position.lerpVectors(a, t.o.position, q); d.material.userData.a = show * link * Math.sin(q * Math.PI); });
      });
    },
  };
}

// ───────────── laptop ─────────────
function laptop(p: Patient, v: LaptopView): Part {
  const root = group(), scr = laptopScreen(v, p);
  const W = 3.65, D = 2.62, body = mat.satin(), kx = -0.36; // the pad and the stick sit below the letters, left of the middle
  const deck = group(mesh(slab(W, D, 0.09, 0.1, 0.025), body, V(0, 0.17, 0), [-HALF, 0, 0]), mesh(slab(1.15, 0.676, 0.012, 0.04, 0.003), mat.black(), V(kx, 0.217, 0.84), [-HALF, 0, 0]));
  // six rows: function keys, digits, letters …; four columns of the number pad on the right
  const cells: [number, number, number, number][] = [];
  [Array(14).fill(1), [...Array(13).fill(1), 1.75], [1.5, ...Array(12).fill(1), 1.25], [1.75, ...Array(11).fill(1), 2], [1.2, ...Array(11).fill(1), 2.55], [1, 1, 1, 1, 5.2, 1, 1, 1, 1, 1, 1.55]].forEach((row: number[], r) => {
    const sum = row.reduce((q, v) => q + v, 0); let x = -1.7; for (const v of row) { const w = (v / sum) * 2.62; cells.push([x + w / 2, r, w - 0.024, r ? 0.158 : 0.11]); x += w; }
    for (let c = 0; c < 4; c++) if (!(r === 5 && c === 3)) cells.push([1.08 + c * 0.187, r, 0.163, r ? 0.158 : 0.11]);
  });
  const keyMat = mat.color(0x17181a, 0.55), keyset = group();
  for (const [x, r, w, h] of cells) keyset.add(mesh(slab(w, h, 0.03, 0.025, 0.008), keyMat, V(x, 0.224, -0.86 + r * 0.182 + (r ? 0 : 0.02)), [-HALF, 0, 0]));
  const red = mat.color(0xb3151c, 0.7);
  keyset.add(cyl(0.036, 0.034, 0.05, red, V(kx - 0.02, 0.245, -0.41), undefined, 20)); // pointing stick between G, H and B
  for (const [i, w] of [[-1, 0.42], [0, 0.26], [1, 0.42]]) keyset.add(box(w, 0.02, 0.11, 0.008, keyMat, V(kx + i * 0.35, 0.222, 0.4)), ...(i ? [box(w * 0.9, 0.004, 0.012, 0.001, red, V(kx + i * 0.35, 0.233, 0.445))] : []));
  fuse(keyset); keyset.traverse((o) => { o.castShadow = false; }); deck.add(keyset);
  const inner = group(mesh(slab(3.2, 0.95, 0.03, 0.05, 0.008), mat.pcb(), V(0, 0.1, -0.5), [-HALF, 0, 0]), mesh(slab(2.9, 0.8, 0.05, 0.05, 0.012), mat.graphite(), V(0, 0.1, 0.6), [-HALF, 0, 0]));
  const fans = [-1.1, 1.1].map((x) => { const f = group(cyl(0.3, 0.3, 0.05, mat.black())); for (let i = 0; i < 11; i++) { const b = box(0.02, 0.06, 0.26, 0.005, mat.darkMetal()); b.position.set(Math.sin((i / 11) * 6.283) * 0.16, 0.02, Math.cos((i / 11) * 6.283) * 0.16); b.rotation.y = (i / 11) * 6.283 + 0.5; f.add(b); } f.position.set(x, 0.14, -0.5); inner.add(f); return f; });
  for (const [x, s] of [[-0.2, 0.36], [0.35, 0.28]]) inner.add(box(s, 0.05, s, 0.012, mat.chip(), V(x, 0.14, -0.5)));
  const base = group(mesh(slab(W, D, 0.08, 0.1, 0.025), body, V(0, 0.09, 0), [-HALF, 0, 0]));
  for (const z of [-0.95, 0.95]) base.add(box(2.6, 0.05, 0.12, 0.02, mat.rubber(), V(0, 0.035, z)));
  const port = (x: number, z: number, w: number, m: THREE.Material) => box(0.02, 0.035, w, 0.006, m, V(x, 0.12, z));
  base.add(port(-W / 2, -0.75, 0.12, mat.darkMetal()), port(-W / 2, -0.5, 0.12, mat.darkMetal()), port(-W / 2, -0.2, 0.17, mat.darkMetal()), port(W / 2, 0.1, 0.16, mat.darkMetal()), port(W / 2, -0.2, 0.09, mat.darkMetal())); fuse(base);
  const lid = group(mesh(slab(W, 2.52, 0.07, 0.1, 0.025), body, V(0, 1.26, -0.035)), mesh(slab(W - 0.05, 2.46, 0.015, 0.09, 0.004), mat.black(), V(0, 1.26, 0.004)), box(0.5, 0.05, 0.03, 0.01, body, V(0, 2.51, 0.0)), cyl(0.018, 0.018, 0.006, mat.lens(), V(0, 2.44, 0.014), [HALF, 0, 0], 20), mesh(new THREE.PlaneGeometry(3.45, 2.156), mat.screen(scr.texture), V(0, 1.31, 0.014)), ...[-1.35, 1.35].map((x) => cyl(0.05, 0.05, 0.42, body, V(x, 0.0, -0.02), [0, 0, HALF], 24)));
  lid.position.set(0, 0.2, -1.25); lid.rotation.x = -0.24;
  fuse(lid); fans.forEach((f) => fuse(f));
  root.add(base, inner, deck, lid);
  return {
    id: 'laptop', root, label: V(0, 2.95, -1.4),
    home: { p: V(-3.5, 2.42, -1.35), ry: 0.16 }, far: { p: V(-5.6, 4.1, 1.2), ry: 0.36 }, near: { p: V(0, 0.75, 0), ry: 0.32, s: 1.5 },
    view: { dir: V(0, 0.38, 1), dist: 11 },
    pieces: [piece(base, 0, -0.35, 0), piece(inner, 0, 0.1, 0), piece(deck, 0, 0.55, 0), piece(lid, 0, 1.0, -0.15)],
    apart: [0.75, 0, 0, 0, 0],
    update(f) { v.stage = f.focus > 0.5 ? f.stage : 1; v.u = f.focus > 0.5 ? f.u : f.t % 60; fans.forEach((x) => { x.rotation.y -= f.dt * 9; }); scr.draw(f.t, f.focus > 0.5 ? 30 : 8); },
  };
}

// ───────────── camera ─────────────
/** the shift disappears when the narrator says so */
const MATCHED = said('camera', 3, 'gleicht');
function camera(p: Patient): Part {
  const root = group(), tripod = group(), headG = group();
  const legs = 3; for (let i = 0; i < legs; i++) { const a = (i / legs) * 6.283 + 0.52, f = V(Math.sin(a) * 1.35, 0.05, Math.cos(a) * 1.35), top = V(Math.sin(a) * 0.14, 3.5, Math.cos(a) * 0.14); tripod.add(tube([top, top.clone().lerp(f, 0.5)], 0.075, mat.darkMetal()), tube([top.clone().lerp(f, 0.45), f], 0.052, mat.aluminium()), box(0.16, 0.1, 0.24, 0.04, mat.rubber(), f, [0, a, 0])); }
  tripod.add(cyl(0.2, 0.24, 0.35, mat.graphite(), V(0, 3.5, 0)), cyl(0.07, 0.07, 1.0, mat.aluminium(), V(0, 4.1, 0)), cyl(0.26, 0.26, 0.08, mat.graphite(), V(0, 4.6, 0)));
  const yoke = group(cyl(0.3, 0.32, 0.09, mat.offwhite(), V(0, 0.05, 0)), cyl(0.1, 0.13, 0.2, mat.white(), V(0, 0.18, 0)), mesh(new THREE.SphereGeometry(0.125, 32, 20), mat.white(), V(0, 0.31, 0)));
  yoke.position.y = 4.64;
  const tilt = group(); tilt.position.y = 0.62;
  // ANNAHME: size, lens, black face, infrared and cable from the data sheet of the Annke C300; no photo was available, so the exact outline is assumed
  const r0 = 0.3; // housing: 61 mm across, long and smooth, the black face set into the front
  const barrel = group(mesh(new THREE.LatheGeometry([[r0 - 0.03, 0.62], [r0, 0.6], [r0, -0.2], [r0 - 0.004, -0.24], [r0 - 0.004, -0.255]].map(([x, y]) => new THREE.Vector2(x, y)).reverse(), 72), mat.white(), V(), [HALF, 0, 0]), box(0.2, 0.12, 0.42, 0.05, mat.white(), V(0, -0.28, -0.05)));
  barrel.children[0].traverse((o) => { ((o as THREE.Mesh).material as THREE.Material).side = THREE.DoubleSide; });
  const rear = group(lathe([[0, -0.2], [0.16, -0.2], [0.26, -0.14], [r0 - 0.004, 0]], mat.white(), V(0, 0, -0.26), [HALF, 0, 0]), cyl(0.05, 0.06, 0.1, mat.rubber(), V(0, -0.06, -0.48), [HALF, 0, 0], 24));
  const sensor = group(mesh(slab(0.42, 0.42, 0.03, 0.05, 0.008), mat.pcb()), mesh(slab(0.15, 0.1, 0.02, 0.008, 0.003), mat.lens(), V(0, 0.03, 0.02))); for (let i = 0; i < 4; i++) sensor.add(box(0.06, 0.04, 0.02, 0.006, mat.chip(), V(i % 2 ? 0.14 : -0.14, i > 1 ? 0.14 : -0.14, 0.02))); sensor.position.z = 0.0;
  const optics = group(cyl(0.11, 0.13, 0.34, mat.black(), V(0, 0.03, 0), [HALF, 0, 0]), mesh(new THREE.TorusGeometry(0.105, 0.012, 14, 48), mat.darkMetal(), V(0, 0.03, 0.17)), mesh(new THREE.SphereGeometry(0.115, 40, 20, 0, 6.2832, 0, 0.95), mat.lens(), V(0, 0.03, 0.105), [HALF, 0, 0])); optics.position.z = 0.4;
  // face: black pane with the opening for the lens, infrared emitter below
  const pane = new THREE.Shape(); pane.absarc(0, 0, r0 - 0.03, 0, Math.PI * 2, false); const eye = new THREE.Path(); eye.absarc(0, 0.03, 0.125, 0, Math.PI * 2, true); pane.holes.push(eye);
  const ring = group(mesh(new THREE.ExtrudeGeometry(pane, { depth: 0.02, bevelEnabled: false, curveSegments: 48 }), mat.gloss()), cyl(0.05, 0.05, 0.012, mat.lens(), V(0, -0.175, 0.022), [HALF, 0, 0], 32), airy(mesh(new THREE.SphereGeometry(0.02, 12, 8), mat.light(0x8a1512, 1.2), V(0, -0.175, 0.024)))); ring.position.z = 0.575;
  const coneM = mat.air({ color: 0x9cc7ff, blending: THREE.AdditiveBlending }), cone = airy(mesh(new THREE.ConeGeometry(0.62, 1.5, 64, 1, true), coneM, V(0, 0.03, 1.33), [-HALF, 0, 0]));
  // one cable for power and picture
  const cable = tube([V(0, -0.06, -0.5), V(0, -0.12, -0.72), V(0.03, -0.55, -0.62), V(0.06, -1.1, -0.34), V(0.08, -2.2, -0.36), V(0.1, -4.6, -0.7), V(0.12, -5.2, -1.5)], 0.028, mat.white()); cable.position.y = 5.26; root.add(cable);
  fuse(yoke); tilt.add(barrel, rear, sensor, optics, ring, cone); yoke.add(tilt); headG.add(yoke); fuse(tripod); fuse(sensor); fuse(optics); root.add(tripod, headG);
  const st = { stage: 0, u: 0 };
  const sync = readout(3.9, 1.95, (g, w, h) => {
    glassPlate(g, w, h);
    const lag = st.stage === 2 ? 0.42 * ease(st.u) : st.stage === 3 ? 0.42 * (1 - ease((st.u - MATCHED) * 1.1)) : 0;
    [['Monitor', C.ecg, 0], ['Kamera', C.spo2, lag]].forEach(([name, color, off], i) => {
      const y = 108 + i * 138; text(g, name as string, 40, y + 12, 34, C.ink, 600);
      g.save(); g.beginPath(); g.rect(200, 0, w - 240, h); g.clip(); g.beginPath();
      for (let k = 0; k <= 320; k++) g[k ? 'lineTo' : 'moveTo'](200 + (k / 320) * (w - 240), y + 22 - p.phys.ecg('II', p.t - 0.2 - (1 - k / 320) * 2.8 - (off as number)) * 56);
      g.strokeStyle = color as string; g.lineWidth = 5; g.lineJoin = 'round'; g.stroke(); g.restore();
    });
    text(g, lag > 0.01 ? `Versatz ${lag.toFixed(1).replace('.', ',')} s` : 'im gleichen Takt', 200, h - 40, 34, lag > 0.01 ? C.accent : C.ok, 650);
  });
  sync.o.position.set(1.22, 4.62, 0.3); sync.o.scale.setScalar(0.36); root.add(sync.o);
  const packets = Array.from({ length: 6 }, () => airy(mesh(new THREE.PlaneGeometry(0.16, 0.09), mat.air({ color: 0x9cc7ff, toneMapped: false })))); root.add(...packets);
  return {
    id: 'camera', root, label: V(0, 5.75, 0),
    home: { p: V(6.7, 0.3, 2.4), ry: -1.95 }, far: { p: V(9.2, 0.0, 2.6), ry: -1.75 }, near: { p: V(-1.6, -11.3, 0), ry: 0.6, s: 2.65 },
    view: { dir: V(0, 0.12, 1), dist: 10.5 },
    pieces: [piece(ring, 0, 0, 0.62), piece(optics, 0, 0, 0.34), piece(rear, 0, 0, -0.3)],
    apart: [0, 0.7, 0, 0, 0],
    update(f) {
      st.stage = f.stage; st.u = f.u;
      const a = f.focus * (f.stage === 0 ? 1 : 0); yoke.rotation.y = a * Math.sin(f.u * 0.9) * 0.5; tilt.rotation.x = 0.3 * (1 - f.focus) + a * (0.12 + Math.sin(f.u * 0.6) * 0.1);
      coneM.userData.a = f.focus * (f.stage === 0 ? 0.045 : 0);
      sync.show(f.focus * (f.stage === 2 ? ease(f.u * 1.5) : f.stage > 2 ? 1 : 0)); if (f.stage >= 2) sync.screen.draw(f.t, 30);
      sync.o.rotation.y = -root.rotation.y;
      packets.forEach((q, i) => { const k = (f.u * 0.4 + i / 6) % 1; q.position.set(0.3 + k * 1.6, 5.35 - k * 0.5 + Math.sin(k * 3.14) * 0.16, -0.2); q.rotation.y = -root.rotation.y; q.material.userData.a = f.focus * (f.stage === 1 ? Math.sin(k * Math.PI) : 0); });
    },
  };
}

// ───────────── sound: single-board computer, radio receiver, loudspeaker ─────────────
function audio(): Part {
  const root = group();
  const PX = -0.85, PZ = 0.72, tray = mesh(slab(0.97, 0.68, 0.12, 0.06, 0.02), mat.black(), V(PX, 0.06, PZ), [-HALF, 0, 0]);
  // board 85 × 56 mm: Ethernet, USB 3 (blue), USB 2 on the right; USB-C, two micro HDMI, headphone jack in front; 40 pins behind
  const board = mat.color(0x0f5a34, 0.45), usb = (z: number, c: number) => [box(0.175, 0.16, 0.135, 0.008, mat.steel(), V(0.355, 0.09, z)), ...[0.055, 0.125].map((y) => box(0.02, 0.018, 0.1, 0.002, mat.color(c, 0.5), V(0.438, y, z)))];
  const pi = group(mesh(slab(0.85, 0.56, 0.016, 0.03, 0.003), board, V(), [-HALF, 0, 0]), box(0.15, 0.024, 0.15, 0.006, mat.steel(), V(-0.13, 0.02, 0.0)), box(0.15, 0.014, 0.1, 0.004, mat.chip(), V(0.04, 0.015, 0.01)), box(0.07, 0.012, 0.07, 0.003, mat.chip(), V(0.2, 0.014, 0.12)), box(0.1, 0.016, 0.12, 0.004, mat.steel(), V(-0.33, 0.016, -0.12)),
    box(0.21, 0.135, 0.16, 0.008, mat.steel(), V(0.345, 0.076, -0.175)), box(0.02, 0.08, 0.11, 0.004, mat.black(), V(0.444, 0.07, -0.175)), ...usb(0.0, 0x1f5fb0), ...usb(0.175, 0x17181a),
    box(0.09, 0.032, 0.075, 0.012, mat.steel(), V(-0.313, 0.024, 0.255)), box(0.07, 0.03, 0.075, 0.006, mat.steel(), V(-0.165, 0.023, 0.255)), box(0.07, 0.03, 0.075, 0.006, mat.steel(), V(-0.03, 0.023, 0.255)), box(0.07, 0.06, 0.12, 0.006, mat.black(), V(0.11, 0.038, 0.225)), cyl(0.03, 0.03, 0.03, mat.black(), V(0.11, 0.038, 0.295), [HALF, 0, 0], 20), box(0.51, 0.025, 0.05, 0.003, mat.chip(), V(-0.1, 0.02, -0.245)));
  for (let i = 0; i < 40; i++) pi.add(cyl(0.004, 0.004, 0.06, mat.gold(), V(-0.34 + (i % 20) * 0.0254, 0.055, i < 20 ? -0.258 : -0.232), undefined, 6));
  { const r = seeded(9); for (let i = 0; i < 60; i++) pi.add(box(0.018, 0.009, 0.011, 0.002, r() > 0.6 ? mat.gold() : mat.chip(), V(-0.38 + r() * 0.6, 0.012, -0.19 + r() * 0.38))); }
  fuse(pi); pi.position.set(PX, 0.135, PZ);
  const lid = mesh(slab(0.97, 0.68, 0.05, 0.06, 0.018), mat.graphite(), V(PX, 0.34, PZ), [-HALF, 0, 0]);
  // clip-on radio microphones: two transmitters with fur wind shields, the receiver sits in a USB socket of the board
  const shellBlue = mat.color(0x1b2433, 0.35), sign = mat.light(0x52e07a, 1.4);
  const stick = (h: number, marks: number[]) => group(mesh(slab(0.19, h, 0.1, 0.07, 0.022), shellBlue), mesh(slab(0.1, h * 0.72, 0.012, 0.045, 0.003), mat.gloss(), V(0, 0, 0.05)), ...marks.map((y) => airy(mesh(new THREE.TorusGeometry(0.014, 0.004, 6, 16), sign, V(0, y * h, 0.058)))));
  const strands = 900, hairG = new THREE.ConeGeometry(0.0055, 0.1, 3), furM = mat.color(0xffffff, 0.95), m4 = new THREE.Matrix4(), rnd = seeded(3);
  const mics = [-1.12, -0.72].map((x) => {
    const fur = new THREE.InstancedMesh(hairG, furM, strands), n = V(), q = new THREE.Quaternion(), c = new THREE.Color();
    for (let i = 0; i < strands; i++) { const y = 1 - (2 * (i + 0.5)) / strands, w = Math.sqrt(1 - y * y), a = i * 2.39996; n.set(Math.cos(a) * w, y, Math.sin(a) * w); q.setFromUnitVectors(V(0, 1, 0), V(n.x + (rnd() - 0.5) * 0.7, n.y + (rnd() - 0.5) * 0.7, n.z + (rnd() - 0.5) * 0.7).normalize()); fur.setMatrixAt(i, m4.compose(n.multiplyScalar(0.115), q, V(1, 0.8 + rnd() * 0.5, 1))); const g = 0.05 + rnd() * 0.3; fur.setColorAt(i, c.setRGB(g, g, g * 1.04)); }
    fur.castShadow = true; fur.position.y = 0.36;
    const m = group(stick(0.52, [0.24, 0.09, -0.07, -0.22]), mesh(new THREE.SphereGeometry(0.11, 24, 16), mat.color(0x3b3c40, 0.95), V(0, 0.36, 0)), fur, box(0.2, 0.16, 0.035, 0.015, shellBlue, V(0, 0, -0.105)), box(0.08, 0.05, 0.06, 0.01, shellBlue, V(0, 0.06, -0.07)));
    m.position.set(x, 0.27, -0.25); return m;
  });
  const receiver = group(stick(0.45, [0.27, -0.27]), box(0.1, 0.075, 0.055, 0.02, mat.steel(), V(-0.14, 0, 0)), box(0.12, 0.15, 0.08, 0.012, mat.darkMetal(), V(-0.21, 0, 0)));
  receiver.rotation.set(-HALF, 0, 0); receiver.position.set(PX + 0.72, 0.235, PZ + 0.17); // ANNAHME: receiver plugged into the lower USB socket through the supplied adapter
  // round housing, cut off at 45°: glossy face, copper dome, black surround; knob and blue light on the right one
  const B = 0.61, cutAt = 0.36, rf = Math.sqrt(B * B - cutAt * cutAt), speakers = [0.28, 1.56].map((x, i) => {
    const tip = group(), shellM = mat.color(0x141618, 0.62), o = group(tip, lathe([[0, 0], [0.33, 0], [0.35, 0.02], [0.35, 0.05], [0, 0.05]], mat.rubber(), V(0, -B + 0.0, 0))); shellM.side = THREE.DoubleSide; tip.rotation.x = -HALF / 2; o.position.set(x, B, -0.1);
    const shell = mesh(new THREE.SphereGeometry(B, 72, 48, 0, 6.2832, Math.acos(cutAt / B), Math.PI - Math.acos(cutAt / B)), shellM, V(), [HALF, 0, 0]);
    const plateM = mat.gloss(); plateM.roughness = 0.3;
    const front = group(lathe([[0.215, -0.06], [0.23, -0.012], [0.27, 0.004], [rf - 0.03, 0.012], [rf + 0.004, 0]].reverse() as [number, number][], plateM, V(0, 0, cutAt), [HALF, 0, 0])); plateM.side = THREE.DoubleSide;
    const cone = group(mesh(new THREE.TorusGeometry(0.19, 0.03, 16, 56), mat.rubber()), lathe([[0.172, 0], [0.15, 0.03], [0.08, 0.055], [0, 0.063]], mat.copper(), V(0, 0, -0.02), [HALF, 0, 0])); cone.position.set(0, 0.05, cutAt - 0.05); front.children[0].position.y = 0.0;
    const magnet = group(cyl(0.17, 0.17, 0.12, mat.darkMetal(), V(), [HALF, 0, 0]), cyl(0.07, 0.07, 0.12, mat.copper(), V(0, 0, 0.09), [HALF, 0, 0])); magnet.position.set(0, 0.05, 0.1);
    cone.position.y = magnet.position.y = 0;
    if (i) front.add(cyl(0.055, 0.06, 0.09, mat.black(), V(0, -0.345, cutAt + 0.045), [HALF, 0, 0], 32), airy(mesh(new THREE.SphereGeometry(0.012, 12, 8), mat.light(0x3f8cff, 3), V(-0.12, -0.35, cutAt + 0.012))));
    tip.add(shell, front, cone, magnet); return { o, cone, magnet, front };
  });
  const wire = group(tube([V(PX + 0.11, 0.17, PZ + 0.3), V(PX + 0.13, 0.12, PZ + 0.45), V(PX + 0.45, 0.02, PZ + 0.35), V(-0.2, 0.02, 0.1), V(-0.3, 0.02, -0.7), V(1.2, 0.02, -0.85), V(1.52, 0.1, -0.62)], 0.018, mat.rubber()), tube([V(1.4, 0.1, -0.62), V(1.0, 0.02, -0.72), V(0.5, 0.02, -0.72), V(0.3, 0.1, -0.62)], 0.018, mat.rubber()));
  root.add(tray, pi, lid, receiver, wire, ...mics, ...speakers.map((q) => q.o));
  // network cable to the laptop
  const lan = [V(PX + 0.45, 0.2, PZ - 0.175), V(PX + 0.62, 0.18, PZ - 0.12), V(PX + 0.8, 0.04, PZ + 0.25), V(0.45, 0.03, 1.25), V(1.05, 0.03, 1.2)], lanCurve = new THREE.CatmullRomCurve3(lan, false, 'centripetal');
  root.add(tube(lan, 0.027, mat.color(0x3d6c9c, 0.5)), box(0.2, 0.09, 0.1, 0.02, mat.glassy(), V(1.15, 0.045, 1.19), [0, 0.12, 0]));
  const bits = Array.from({ length: 5 }, () => airy(mesh(new THREE.SphereGeometry(0.036, 14, 10), mat.air({ color: 0x9fd8ff, toneMapped: false })))); root.add(...bits);
  const dest = readout(0.9, 0.34, (g, w, h) => { plate(g, 3, 3, w - 6, h - 6, 30, 'rgba(24,26,30,.9)', 'rgba(255,255,255,.28)', 3); text(g, 'Laptop', w / 2, h / 2 + 12, 34, C.ink, 600, 'center'); });
  dest.o.position.set(1.1, 0.27, 1.32); dest.o.scale.setScalar(0.62); root.add(dest.o);
  const rings = Array.from({ length: 4 }, () => airy(mesh(new THREE.TorusGeometry(0.5, 0.007, 8, 96), mat.air({ color: 0xffb27f, toneMapped: false })))); root.add(...rings);
  // voices on their way from the microphones to the receiver
  const airIn = Array.from({ length: 6 }, () => airy(mesh(new THREE.SphereGeometry(0.026, 14, 10), mat.air({ color: 0x9cc7ff, toneMapped: false })))); root.add(...airIn);
  const halo = mics.map((m) => airy(mesh(new THREE.TorusGeometry(0.2, 0.005, 8, 72), mat.air({ color: 0x9cc7ff, toneMapped: false }), V(m.position.x, 0.63, m.position.z)))); root.add(...halo);
  const st = { stage: 0, u: 0 }; let lift = 0;
  const meter = readout(2.2, 1.0, (g, w, h) => {
    glassPlate(g, w, h); const mute = st.stage === 4, out = st.stage >= 3;
    text(g, mute ? 'Publikum: Raumton stumm' : out ? 'Durchsage' : 'Team', 36, 60, 30, mute ? C.accent : C.ink, 600);
    for (let i = 0; i < 34; i++) { const a = mute ? 3 : 8 + 52 * Math.abs(Math.sin(i * 0.9 + st.u * 7) * Math.sin(i * 0.23 - st.u * 2.3)); g.fillStyle = mute ? '#6b6f76' : out ? C.accent : C.spo2; g.fillRect(36 + i * ((w - 72) / 34), h - 64 - a / 2, 7, a); }
  });
  meter.o.position.set(-0.55, 2.0, -0.5); meter.o.scale.setScalar(0.72); root.add(meter.o);
  return {
    id: 'audio', root, label: V(0.5, 1.5, 0),
    home: { p: V(5.55, 2.42, -1.75), ry: -0.12 }, far: { p: V(8.5, 7.7, -1.2), ry: -0.25, s: 1.35 }, near: { p: V(-0.65, 1.2, 0), ry: 0.1, s: 2.0 },
    view: { dir: V(0, 0.32, 1), dist: 11 },
    pieces: [piece(lid, 0, 0.3, 0), piece(pi, 0, 0.06, 0), ...speakers.flatMap((q) => [piece(q.front, 0, 0, 0.5), piece(q.cone, 0, 0, 0.3), piece(q.magnet, 0, 0, 0.08)])],
    apart: [1, 0, 0, 0, 0],
    update(f) {
      st.stage = f.stage; st.u = f.u;
      const talk = f.focus * (f.stage >= 3 ? 1 : 0), level = Math.abs(Math.sin(f.u * 7) * Math.sin(f.u * 2.3));
      for (const q of speakers) q.cone.scale.z = 1 + talk * 0.35 * Math.sin(f.t * 60) * level;
      rings.forEach((r, i) => { const q = (f.u * 0.7 + i / 4) % 1; r.position.set(i % 2 ? 0.28 : 1.56, 0.9 + q * 0.6, 0.18 + q * 0.6); r.rotation.x = -HALF / 2; r.scale.setScalar(0.45 + q * 0.7); r.material.userData.a = talk * (1 - q) * 0.8; });
      dest.screen.draw(0, 1); dest.show(f.focus * (f.stage === 2 ? 1 : 0));
      bits.forEach((b, i) => { const q = (f.u * 0.45 + i / 5) % 1; lanCurve.getPoint(q, b.position); b.position.y += 0.02; b.material.userData.a = f.focus * (f.stage === 2 ? Math.min(1, Math.sin(q * Math.PI) * 3) : 0); });
      const hear = f.focus * (f.stage === 1 ? 1 : 0); lift += (hear - lift) * Math.min(1, f.dt * 4);
      mics.forEach((m, i) => { m.position.y = 0.27 + lift * 0.62; m.rotation.y = lift * (i ? -0.25 : 0.25); });
      halo.forEach((r, i) => { const q = (f.u * 0.9 + i * 0.5) % 1; r.position.y = mics[i].position.y + 0.36; r.scale.setScalar(0.9 + q); r.material.userData.a = hear * (1 - q) * 0.8; });
      airIn.forEach((d, i) => { const q = (f.u * 0.5 + i / 6) % 1, from = mics[i % 2].position; d.position.lerpVectors(from, receiver.position, q); d.position.y += Math.sin(q * Math.PI) * 0.35; d.material.userData.a = hear * Math.sin(q * Math.PI); });
      meter.show(f.focus * (f.stage === 0 ? 0 : f.stage === 1 ? ease(f.u * 1.4) : 1)); if (f.stage) meter.screen.draw(f.t, 24);
    },
  };
}

// ───────────── screen for the audience ─────────────
function audience(p: Patient, v: AudienceView): Part {
  const root = group(), scr = audienceScreen(v, p);
  const panel = group(mesh(slab(9.3, 5.32, 0.06, 0.1, 0.02), mat.black(), V(0, 0, 0)), mesh(new THREE.PlaneGeometry(9.1, 5.12), mat.screen(scr.texture), V(0, 0, 0.034)));
  const light = group(mesh(slab(9.1, 5.1, 0.04, 0.08, 0.01), mat.white())); for (let x = 0; x < 12; x++) for (let y = 0; y < 7; y++) light.add(airy(mesh(new THREE.CircleGeometry(0.06, 16), mat.light(0xfff0dc, 1.6), V(-4.1 + x * 0.745, -2.2 + y * 0.735, 0.024))));
  light.position.z = -0.08;
  const back = group(mesh(slab(9.36, 5.38, 0.16, 0.12, 0.05), mat.graphite()), mesh(slab(4.6, 2.2, 0.18, 0.2, 0.06), mat.graphite(), V(0, -0.5, -0.12))); back.position.z = -0.17;
  const stand = group(...[-2.6, 2.6].map((x) => group(box(0.2, 7.2, 0.2, 0.05, mat.darkMetal(), V(x, -3.3, -0.42)), box(0.34, 0.12, 2.3, 0.05, mat.darkMetal(), V(x, -6.86, -0.4)))), box(5.4, 0.18, 0.14, 0.04, mat.darkMetal(), V(0, -2.2, -0.42)));
  fuse(light); fuse(back); fuse(stand);
  root.add(panel, light, back, stand);
  const badge = readout(3.4, 0.8, (g, w, h) => { glassPlate(g, w, h); text(g, st.stage === 3 ? 'Nur ansehen' : 'Browser öffnen, zusehen', w / 2, h / 2 + 13, 40, C.ink, 600, 'center'); });
  badge.o.position.set(0, -3.3, 0.7); root.add(badge.o);
  const st = { stage: 0 };
  return {
    id: 'audience', root, label: V(0, 2.95, 0),
    home: { p: V(0, 7.25, -4.4) }, far: { p: V(-0.6, 10.7, -6.5) }, near: { p: V(0, 3.6, 0), ry: 0.2, s: 0.84 },
    view: { dir: V(0, 0.06, 1), dist: 11.5 },
    pieces: [piece(panel, 0, 0, 1.0), piece(light, 0, 0, 0.35), piece(back, 0, 0, -0.35), piece(stand, 0, -0.25, -0.6)],
    apart: [0.9, 0, 0, 0, 0],
    update(f) {
      v.stage = f.focus > 0.5 ? f.stage : 0; v.u = f.focus > 0.5 ? f.u : f.t; st.stage = f.stage;
      badge.show(f.focus * (f.stage === 2 || f.stage === 3 ? 1 : 0)); badge.screen.draw(f.t, 6);
      const fps = f.focus > 0.5 ? 30 : 10; p.draw(fps); scr.draw(f.t, fps); // as on the tablet: nobody else redraws the display while the monitor is hidden
    },
  };
}

export function buildParts(front: FrontPicture) {
  const p = new Patient();
  const film: LaptopView = { stage: 0, u: 0, stills: [] }, film2: AudienceView = { stage: 0, u: 0, stills: film.stills };
  const parts = [patient(), monitor(p, front), core(p), instructor(p), router(), laptop(p, film), camera(p), audio(), audience(p, film2)];
  return { parts, patient: p, setStills: (c: HTMLCanvasElement[]) => { film.stills.push(...c); } };
}

/** The furniture: floor plate and bench. Not a part of the system, fades away when the room comes apart. */
export function buildFurniture() {
  const root = group(mesh(slab(16.4, 9.6, 0.3, 0.7, 0.08), mat.graphite(), V(0, 0.15, 0.4), [-HALF, 0, 0]));
  root.add(box(15.2, 0.16, 3.0, 0.05, mat.wood(), V(0, 2.34, -1.75)));
  for (const x of [-7.2, 7.2]) root.add(box(0.14, 2.0, 2.7, 0.04, mat.darkMetal(), V(x, 1.28, -1.75)));
  root.add(box(14.4, 1.0, 0.1, 0.03, mat.black(), V(0, 1.7, -2.9)));
  return root;
}
