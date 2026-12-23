// The nine parts of the training room. Each part knows three poses (assembled, exploded, in focus), its separate pieces
// and what moves while its narration is spoken: `stage` is the index of the current sentence, `u` the seconds within it.
import * as THREE from 'three';
import { airy, box, cyl, fuse, group, lathe, mesh, slab, tube, V } from './shapes';
import { C, ease, instructorScreen, laptopScreen, audienceScreen, monitorScreen, Patient, plate, Screen, text, type AudienceView, type LaptopView } from './screens';
import { mat, seeded } from './materials';
import { bodyGeometry, drape, topY, WAIST } from './sculpt';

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
  const mattress = box(8.9, 0.42, 5.3, 0.16, mat.fabric(), V(-0.55, 0.21, 0));
  const lying = mesh(bodyGeometry(), mat.skin());
  const cut = mesh(new THREE.CylinderGeometry(1, 1, 0.12, 64), mat.graphite(), V(WAIST + 0.02, 0.9, 0), [0, 0, HALF]); cut.scale.set(0.8, 1, 1.42);
  const torso = group(lying, cut); torso.position.y = 0.42;
  const pads = group(), dots = group(), wires = group();
  const padAt: [number, number, number, number][] = [[-0.55, 0.95, 0.35, 0], [1.05, -1.2, -0.12, -1.0]];
  for (const [x, z, a, tilt] of padAt) { pads.add(mesh(drape(x, z, 1.35, 0.95, a, 0.035, 0.3, tilt), mat.white())); pads.add(mesh(drape(x, z, 1.05, 0.66, a, 0.055, 0.3, tilt), mat.color(0xd06a2c, 0.6))); }
  const end = (z: number) => V(3.3, 0.12, z);
  const lead = (x: number, z: number, m: THREE.Material, r: number, e: THREE.Vector3) => {
    const y = topY(x, z), side = Math.sign(z) * 0.25;
    const over = (px: number, pz: number) => V(px, topY(px, pz) + 0.07 + r, pz), low = z * 0.6;
    const path = [V(x, y + 0.09, z), ...(x < 1.8 ? [over(x + 0.4, z + side * 0.4), over(x + 1.0, z + side * (Math.abs(z) > 1.4 ? -1 : 0.6))] : [over(2.6, z * 0.9)])];
    if (x < 1.5) path.push(over(2.45, low * 1.1));
    return tube([...path, over(2.86, low), V(3.3, 1.45, low * 0.8), V(3.42, 0.7, e.z + (low - e.z) * 0.3), V(3.42, 0.16, e.z)], r, m);
  };
  // chest electrodes in the IEC colours: right arm red, left arm yellow, left leg green, right leg black
  const el: [number, number, number][] = [[-1.0, 1.62, 0xc22d26], [-1.0, -1.62, 0xe0b92c], [2.35, -0.95, 0x2f8f4e], [2.35, 0.95, 0x17181a]];
  el.forEach(([x, z, c], i) => {
    const y = topY(x, z);
    dots.add(mesh(drape(x, z, 0.44, 0.44, 0, 0.02, 0.7), mat.white()), cyl(0.09, 0.11, 0.1, mat.color(c, 0.4), V(x, y + 0.06, z)));
    wires.add(lead(x, z, mat.color(c === 0x17181a ? 0x2a2c30 : c, 0.55), 0.028, end(-0.45 + i * 0.09)));
  });
  for (const [x, z] of padAt) wires.add(lead(x + 0.35, z, mat.rubber(), 0.045, end(0.35 + (z > 0 ? 0.12 : 0))));
  const plug = (z: number, m: THREE.Material) => group(box(0.62, 0.24, 0.42, 0.07, m, V(3.55, 0.12, z)), box(0.2, 0.14, 0.3, 0.03, mat.darkMetal(), V(3.93, 0.12, z)));
  wires.add(plug(-0.3, mat.graphite()), plug(0.42, mat.color(0xd06a2c, 0.5)));
  fuse(wires); fuse(dots);
  for (const o of [pads, dots, wires]) o.position.y = 0.42;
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
        for (let i = 0; i <= M; i++) { const z = (i / M - 0.5) * 4.6, y = topY(x, z) + (0.42 + 0.55 * 0.5) + 0.05; at.setXYZ(i * 2, x - 0.025, y, z); at.setXYZ(i * 2 + 1, x + 0.025, y, z); }
        at.needsUpdate = true;
      }
      pads.children.forEach((p, i) => { p.position.y = f.focus * (f.stage === 4 ? 0.7 * (1 - ease(f.u * 0.7 - 1.2 - (i >> 1) * 0.5)) : 0); });
    },
  };
}

// ───────────── patient monitor ─────────────
function monitor(p: Patient): Part {
  const root = group(), view = { banner: '', press: -1, dial: 0, mark: -1 };
  const scr = monitorScreen(p, view);
  const front = group(mesh(slab(3.3, 2.62, 0.34, 0.26, 0.06, [[2.46, 1.74, 0.06, 0, 0.06]]), mat.shell(), V(0, 0, 0)));
  for (const x of [-1.42, 1.42]) for (const y of [-1.06, 1.06]) front.add(cyl(0.07, 0.07, 0.03, mat.darkMetal(), V(x, y, 0.175), [HALF, 0, 0]));
  front.position.z = 0.42;
  const tablet = group(mesh(slab(2.56, 1.84, 0.09, 0.12, 0.025), mat.aluminium()), mesh(slab(2.5, 1.78, 0.03, 0.1, 0.01), mat.black(), V(0, 0, 0.045)), mesh(new THREE.PlaneGeometry(2.36, 1.66), mat.screen(scr.texture), V(0, 0, 0.0625)));
  tablet.position.set(0, 0.06, 0.38);
  const shell = mat.shell(), back = group(mesh(slab(3.3, 2.62, 0.12, 0.26, 0.05), shell, V(0, 0, -0.5)), mesh(slab(3.3, 2.62, 0.74, 0.26, 0.04, [[2.9, 2.22, 0.18, 0, 0]]), shell, V(0, 0, -0.12)));
  for (let i = 0; i < 9; i++) back.add(box(0.07, 0.8, 0.04, 0.03, mat.black(), V(-0.8 + i * 0.2, 0.3, -0.565)));
  const handle = group(tube([V(-1.05, 1.24, 0), V(-1.02, 1.62, 0), V(-0.75, 1.8, 0), V(0.75, 1.8, 0), V(1.02, 1.62, 0), V(1.05, 1.24, 0)], 0.105, mat.graphite()));
  handle.position.z = -0.1;
  const feet = group(...[-1.1, 1.1].map((x) => box(0.5, 0.12, 0.8, 0.05, mat.rubber(), V(x, -1.36, -0.05))));
  back.add(feet); fuse(back); fuse(front);
  // finger tip as a ring of light
  const ring = airy(mesh(new THREE.RingGeometry(0.1, 0.13, 40), mat.air({ color: 0xffb27f }), V(0, 0, 0.09))); tablet.add(ring);
  root.add(front, tablet, back, handle);
  let last = -1, done = 0;
  return {
    id: 'monitor', root, label: V(0, 2.1, 0.2),
    home: { p: V(0, 3.82, -1.5) }, far: { p: V(0.1, 5.2, 0.6), ry: -0.62, s: 1.15 }, near: { p: V(0, 2.75, 0), ry: -0.3, s: 1.6 },
    view: { dir: V(0.05, 0.16, 1), dist: 10.5 },
    pieces: [piece(front, 0, 0, 0.95), piece(tablet, 0, 0, 0.15), piece(back, 0, 0, -1.0), piece(handle, 0, 0.45, -1.0)],
    apart: [0, 1, 0, 0, 0],
    update(f) {
      if (f.stage !== last) { last = f.stage; done = 0; view.banner = ''; view.press = -1; p.phys.set({ rhythm: 'SR', hr: 72, pulse: true }, p.t); }
      ring.material.userData.a = 0;
      view.mark = f.focus > 0.5 && f.stage === 2 ? (f.u < 1.2 ? -1 : f.u < 2.0 ? 0 : f.u < 3.2 ? 1 : 2) : -1;
      const touch = (x: number, y: number, a: number) => { ring.position.set(x, y, 0.09); ring.material.userData.a = a * f.focus; ring.scale.setScalar(1.2 - 0.3 * a); };
      if (f.focus > 0.5 && f.stage === 3) {
        const c = f.u % 3.4;
        if (c < 1.5) { const i = Math.floor(c * 2); view.press = i; touch(-0.96 + i * 0.343, -0.665, 1); }
        else { view.press = -1; view.dial += f.dt * 2.2; touch(0.88 + Math.cos(view.dial) * 0.11, -0.35 + -Math.sin(view.dial) * 0.11, 1); }
      }
      if (f.focus > 0.5 && f.stage === 4) {
        if (done === 0) { done = 1; p.phys.set({ rhythm: 'VF' }, p.t); view.banner = 'Kammerflimmern'; }
        view.press = f.u > 1.0 && f.u < 1.6 ? 11 : f.u > 2.2 && f.u < 2.8 ? 12 : -1;
        if (view.press > 0) touch(0.88, view.press === 11 ? 0.46 : 0.24, 1);
        if (done === 1 && f.u > 2.3) { done = 2; p.phys.set({ rhythm: 'ASY' }, p.t); view.banner = 'Schock simuliert, kein Strom'; }
        if (done === 2 && f.u > 4.4) { done = 3; p.phys.set({ rhythm: 'SR', hr: 88, pulse: true }, p.t); }
      }
      scr.draw(f.t, f.focus > 0 ? 30 : 15);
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
    home: { p: V(0, 3.82, -1.62), s: 0.3 }, far: { p: V(4.0, 8.3, -0.4), ry: 0.5, s: 1.1 }, near: { p: V(-2.3, 2.7, 0), ry: 0, s: 1.35 },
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
function instructor(): Part {
  const root = group(), v = { stage: 0, u: 0 }, scr = instructorScreen(v);
  const glass = group(mesh(slab(2.56, 1.84, 0.035, 0.13, 0.012), mat.black()), mesh(new THREE.PlaneGeometry(2.38, 1.66), mat.screen(scr.texture), V(0, 0, 0.02)));
  const board = group(mesh(slab(1.1, 1.3, 0.03, 0.05, 0.01), mat.pcb(), V(-0.55, 0.05, 0)), mesh(slab(1.05, 1.5, 0.04, 0.06, 0.01), mat.graphite(), V(0.6, 0, 0)));
  for (const [x, y, s] of [[-0.75, 0.35, 0.34], [-0.3, 0.3, 0.26], [-0.7, -0.2, 0.22], [-0.3, -0.25, 0.3]]) board.add(mesh(slab(s, s, 0.02, 0.02, 0.004), mat.chip(), V(x, y, 0.02)));
  const back = mesh(slab(2.6, 1.88, 0.08, 0.15, 0.03), mat.aluminium());
  glass.position.z = 0.07; board.position.z = 0.015; back.position.z = -0.03; fuse(board);
  const lean = group(glass, board, back); lean.rotation.x = -0.32; lean.position.y = 1.12;
  const stand = group(lathe([[0, 0], [0.86, 0], [0.88, 0.02], [0.88, 0.07], [0.84, 0.1], [0, 0.1]], mat.aluminium()), box(0.32, 1.15, 0.07, 0.03, mat.aluminium(), V(0, 0.55, -0.32), [-0.2, 0, 0]));
  const lip = box(1.4, 0.07, 0.26, 0.03, mat.aluminium(), V(0, 0.24, 0.24)); stand.add(lip);
  root.add(lean, stand);
  const sendRing = airy(mesh(new THREE.RingGeometry(0.09, 0.12, 40), mat.air({ color: 0xec7430 }), V(0.82, -0.68, 0.04))); glass.add(sendRing);
  // the value that travels to the monitor
  const spark = airy(mesh(new THREE.SphereGeometry(0.07, 20, 16), mat.air({ color: 0xffa56b, toneMapped: false }))); root.add(spark);
  return {
    id: 'instructor', root, label: V(0, 2.35, 0),
    home: { p: V(3.45, 2.42, -1.35), ry: -0.22 }, far: { p: V(5.9, 4.6, 1.0), ry: -0.3, s: 1.15 }, near: { p: V(0, 0.95, 0), ry: 0.3, s: 1.95 },
    view: { dir: V(0, 0.24, 1), dist: 10.5 },
    pieces: [piece(glass, 0, 0, 0.75), piece(board, 0, 0, 0.32), piece(back, 0, 0, -0.1), piece(stand, 0, -0.35, 0)],
    apart: [0.55, 0, 0, 0, 0],
    update(f) {
      v.stage = f.focus > 0.5 ? f.stage : 1; v.u = f.focus > 0.5 ? f.u : 0; scr.draw(f.t, f.focus > 0.5 ? 30 : 4);
      const s = f.stage === 2 ? f.u - 2.6 : -1;
      sendRing.material.userData.a = f.focus * (s > 0 && s < 0.5 ? 1 : 0);
      const q = ease((s - 0.4) / 1.6); spark.material.userData.a = f.focus * (s > 0.4 && q < 1 ? 1 - q * 0.6 : 0);
      spark.position.set(0.85 + q * 1.1, 0.6 + q * 2.3, 0.45);
    },
  };
}

// ───────────── router ─────────────
function router(): Part {
  const root = group();
  const lid = group(mesh(slab(2.5, 1.6, 0.12, 0.16, 0.05), mat.graphite(), V(0, 0.2, 0), [-HALF, 0, 0]));
  for (let i = 0; i < 12; i++) lid.add(box(0.05, 0.02, 0.7, 0.01, mat.black(), V(-0.55 + i * 0.1, 0.262, -0.15)));
  const leds = Array.from({ length: 5 }, (_, i) => cyl(0.024, 0.024, 0.02, mat.light(0x7ee0a2, 2.4), V(-0.4 + i * 0.2, 0.262, 0.6), undefined, 16)); leds.forEach((l) => lid.add(airy(l)));
  const tray = group(mesh(slab(2.5, 1.6, 0.22, 0.16, 0.05), mat.black(), V(0, 0.05, 0), [-HALF, 0, 0]));
  for (let i = 0; i < 5; i++) tray.add(box(0.22, 0.13, 0.04, 0.01, i ? mat.color(0xc9a13a, 0.4) : mat.color(0x3b6ea8, 0.4), V(-0.7 + i * 0.3, 0.06, -0.79)));
  const pcb = group(mesh(slab(2.2, 1.3, 0.04, 0.05, 0.01), mat.pcb(), V(0, 0.15, 0), [-HALF, 0, 0]));
  const r = seeded(5);
  for (const [x, z, s] of [[-0.2, 0, 0.36], [0.5, -0.1, 0.28], [-0.75, 0.15, 0.24]]) pcb.add(box(s, 0.06, s, 0.015, mat.chip(), V(x, 0.2, z)));
  for (let i = 0; i < 6; i++) pcb.add(box(0.025, 0.05, 0.3, 0.006, mat.aluminium(), V(-0.3 + i * 0.04, 0.205, 0)));
  for (let i = 0; i < 46; i++) pcb.add(box(0.05, 0.03, 0.03, 0.006, r() > 0.5 ? mat.gold() : mat.chip(), V((r() - 0.5) * 2, 0.185, (r() - 0.5) * 1.15), [0, r() > 0.5 ? HALF : 0, 0]));
  const antennas = group(...[-1.05, -0.36, 0.36, 1.05].map((x) => group(cyl(0.075, 0.075, 0.22, mat.graphite(), V(x, 0.2, -0.86), [0, 0, HALF], 24), box(0.14, 1.75, 0.07, 0.035, mat.graphite(), V(x, 1.1, -0.92), [-0.12, 0, x * -0.12]))));
  fuse(tray); fuse(pcb); fuse(antennas);
  root.add(tray, pcb, lid, antennas);
  const waves = Array.from({ length: 4 }, () => airy(mesh(new THREE.TorusGeometry(1, 0.008, 8, 128), mat.air({ color: 0x9fd0ff }), V(0, 1.2, 0), [HALF, 0, 0]))); root.add(...waves);
  const peers = [['Monitor', -1.85, 0.8], ['Tablet', 1.85, 0.8], ['Laptop', -1.5, 2.4], ['Kamera', 1.5, 2.4]].map(([name, x, y], i) => {
    const t = readout(1.15, 0.42, (g, w, h) => { plate(g, 3, 3, w - 6, h - 6, 38, 'rgba(24,26,30,.9)', state.cut && !i ? C.bad : 'rgba(255,255,255,.28)', 4); text(g, name as string, w / 2, h / 2 + 12, 36, C.ink, 600, 'center'); });
    t.o.position.set(x as number, y as number, 0.3); root.add(t.o);
    const a = V(0, 0.75, 0), line = airy(new THREE.Line(new THREE.BufferGeometry().setFromPoints([a, t.o.position]), new THREE.LineBasicMaterial({ color: 0xaebccb, transparent: true, fog: false }))); root.add(line);
    const dots = [0, 1, 2].map(() => airy(mesh(new THREE.SphereGeometry(0.035, 14, 10), mat.air({ color: 0xffa56b, toneMapped: false })))); root.add(...dots);
    return { t, line, dots, a };
  });
  const state = { cut: false };
  return {
    id: 'router', root, label: V(0, 2.25, -0.8),
    home: { p: V(-6.35, 2.5, -1.75), ry: 0.35, s: 0.8 }, far: { p: V(-8.7, 6.8, -1.2), ry: 0.45 }, near: { p: V(0, 1.1, 0), ry: 0.0, s: 1.4 },
    view: { dir: V(0.12, 0.3, 1), dist: 11 },
    pieces: [piece(tray, 0, -0.3, 0), piece(pcb, 0, 0.1, 0), piece(lid, 0, 0.6, 0), piece(antennas, 0, 0.25, -0.35)],
    apart: [0, 0, 0, 0, 0],
    update(f) {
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
  const deck = group(mesh(slab(3.5, 2.35, 0.09, 0.14, 0.03), mat.aluminium(), V(0, 0.17, 0), [-HALF, 0, 0]), mesh(slab(1.15, 0.7, 0.012, 0.05, 0.003), mat.darkMetal(), V(0, 0.217, 0.72), [-HALF, 0, 0]));
  const keys = new THREE.InstancedMesh(slab(0.19, 0.17, 0.035, 0.03, 0.01), mat.black(), 75), m4 = new THREE.Matrix4(), flat = new THREE.Quaternion().setFromEuler(new THREE.Euler(-HALF, 0, 0));
  for (let i = 0; i < 75; i++) keys.setMatrixAt(i, m4.compose(V(-1.47 + (i % 15) * 0.21, 0.225, -0.72 + Math.floor(i / 15) * 0.2), flat, V(1, 1, 1)));
  keys.castShadow = false; keys.receiveShadow = true; deck.add(keys);
  const inner = group(mesh(slab(3.2, 0.95, 0.03, 0.05, 0.008), mat.pcb(), V(0, 0.1, -0.5), [-HALF, 0, 0]), mesh(slab(2.9, 0.8, 0.05, 0.05, 0.012), mat.graphite(), V(0, 0.1, 0.6), [-HALF, 0, 0]));
  const fans = [-1.1, 1.1].map((x) => { const f = group(cyl(0.3, 0.3, 0.05, mat.black())); for (let i = 0; i < 11; i++) { const b = box(0.02, 0.06, 0.26, 0.005, mat.darkMetal()); b.position.set(Math.sin((i / 11) * 6.283) * 0.16, 0.02, Math.cos((i / 11) * 6.283) * 0.16); b.rotation.y = (i / 11) * 6.283 + 0.5; f.add(b); } f.position.set(x, 0.14, -0.5); inner.add(f); return f; });
  for (const [x, s] of [[-0.2, 0.36], [0.35, 0.28]]) inner.add(box(s, 0.05, s, 0.012, mat.chip(), V(x, 0.14, -0.5)));
  const base = mesh(slab(3.5, 2.35, 0.07, 0.14, 0.03), mat.aluminium(), V(0, 0.05, 0), [-HALF, 0, 0]);
  const lid = group(mesh(slab(3.5, 2.28, 0.07, 0.14, 0.025), mat.aluminium(), V(0, 1.14, -0.035)), mesh(slab(3.42, 2.2, 0.015, 0.11, 0.004), mat.black(), V(0, 1.14, 0.004)), mesh(new THREE.PlaneGeometry(3.24, 2.025), mat.screen(scr.texture), V(0, 1.16, 0.014)));
  lid.position.set(0, 0.2, -1.12); lid.rotation.x = -0.24;
  fuse(lid); fans.forEach((f) => fuse(f));
  root.add(base, inner, deck, lid);
  return {
    id: 'laptop', root, label: V(0, 2.75, -1.2),
    home: { p: V(-3.65, 2.42, -1.35), ry: 0.2 }, far: { p: V(-5.6, 4.1, 1.2), ry: 0.36 }, near: { p: V(0, 0.75, 0), ry: 0.32, s: 1.6 },
    view: { dir: V(0, 0.34, 1), dist: 11 },
    pieces: [piece(base, 0, -0.35, 0), piece(inner, 0, 0.1, 0), piece(deck, 0, 0.55, 0), piece(lid, 0, 1.0, -0.15)],
    apart: [0.75, 0, 0, 0, 0],
    update(f) { v.stage = f.focus > 0.5 ? f.stage : 1; v.u = f.focus > 0.5 ? f.u : f.t % 60; fans.forEach((x) => { x.rotation.y -= f.dt * 9; }); scr.draw(f.t, f.focus > 0.5 ? 30 : 8); },
  };
}

// ───────────── camera ─────────────
function camera(p: Patient): Part {
  const root = group(), tripod = group(), headG = group();
  const legs = 3; for (let i = 0; i < legs; i++) { const a = (i / legs) * 6.283 + 0.52, f = V(Math.sin(a) * 1.35, 0.05, Math.cos(a) * 1.35), top = V(Math.sin(a) * 0.14, 3.5, Math.cos(a) * 0.14); tripod.add(tube([top, top.clone().lerp(f, 0.5)], 0.075, mat.darkMetal()), tube([top.clone().lerp(f, 0.45), f], 0.052, mat.aluminium()), box(0.16, 0.1, 0.24, 0.04, mat.rubber(), f, [0, a, 0])); }
  tripod.add(cyl(0.2, 0.24, 0.35, mat.graphite(), V(0, 3.5, 0)), cyl(0.07, 0.07, 1.0, mat.aluminium(), V(0, 4.1, 0)), cyl(0.26, 0.26, 0.08, mat.graphite(), V(0, 4.6, 0)));
  const yoke = group(cyl(0.42, 0.46, 0.34, mat.white(), V(0, 0.17, 0)), box(0.14, 0.85, 0.42, 0.06, mat.white(), V(-0.56, 0.68, 0)), box(0.14, 0.85, 0.42, 0.06, mat.white(), V(0.56, 0.68, 0)), box(1.2, 0.12, 0.42, 0.05, mat.white(), V(0, 0.33, 0)));
  yoke.position.y = 4.64;
  const tilt = group(); tilt.position.y = 0.82;
  const barrel = group(mesh(new THREE.CylinderGeometry(0.45, 0.45, 0.95, 64, 1, true), mat.white(), V(0, 0, 0), [HALF, 0, 0]));
  const rear = group(lathe([[0, -0.12], [0.2, -0.12], [0.38, -0.07], [0.45, 0]], mat.white(), V(0, 0, -0.47), [HALF, 0, 0]));
  const sensor = group(mesh(slab(0.6, 0.6, 0.04, 0.05, 0.01), mat.pcb()), mesh(slab(0.24, 0.18, 0.03, 0.01, 0.004), mat.lens(), V(0, 0, 0.03))); for (let i = 0; i < 4; i++) sensor.add(box(0.09, 0.06, 0.03, 0.01, mat.chip(), V(i % 2 ? 0.2 : -0.2, i > 1 ? 0.2 : -0.2, 0.03)));
  sensor.position.z = -0.25;
  const optics = group(cyl(0.3, 0.3, 0.5, mat.black(), V(0, 0, 0), [HALF, 0, 0]), mesh(new THREE.TorusGeometry(0.3, 0.03, 16, 64), mat.darkMetal(), V(0, 0, 0.25)), mesh(new THREE.SphereGeometry(0.34, 48, 24, 0, 6.2832, 0, 0.92), mat.lens(), V(0, 0, 0.09), [HALF, 0, 0]));
  optics.position.z = 0.18;
  const ring = group(mesh(new THREE.TorusGeometry(0.4, 0.055, 20, 72), mat.graphite()), airy(mesh(new THREE.SphereGeometry(0.022, 12, 8), mat.light(0xff5a4f, 3), V(0.39, 0, 0.05)))); ring.position.z = 0.47;
  const coneM = mat.air({ color: 0x9cc7ff, blending: THREE.AdditiveBlending }), cone = airy(mesh(new THREE.ConeGeometry(0.95, 3.0, 64, 1, true), coneM, V(0, 0, 2.0), [-HALF, 0, 0]));
  fuse(yoke); tilt.add(barrel, rear, sensor, optics, ring, cone); yoke.add(tilt); headG.add(yoke); fuse(tripod); fuse(sensor); fuse(optics); root.add(tripod, headG);
  const st = { stage: 0, u: 0 };
  const sync = readout(3.9, 1.95, (g, w, h) => {
    glassPlate(g, w, h);
    const lag = st.stage === 2 ? 0.42 * ease(st.u) : st.stage === 3 ? 0.42 * (1 - ease(st.u * 0.55 - 0.5)) : 0;
    [['Monitor', C.ecg, 0], ['Kamera', C.spo2, lag]].forEach(([name, color, off], i) => {
      const y = 108 + i * 138; text(g, name as string, 40, y + 12, 34, C.ink, 600);
      g.save(); g.beginPath(); g.rect(200, 0, w - 240, h); g.clip(); g.beginPath();
      for (let k = 0; k <= 320; k++) g[k ? 'lineTo' : 'moveTo'](200 + (k / 320) * (w - 240), y + 22 - p.phys.ecg('II', p.t - 0.2 - (1 - k / 320) * 2.8 - (off as number)) * 56);
      g.strokeStyle = color as string; g.lineWidth = 5; g.lineJoin = 'round'; g.stroke(); g.restore();
    });
    text(g, lag > 0.01 ? `Versatz ${lag.toFixed(1).replace('.', ',')} s` : 'im gleichen Takt', 200, h - 40, 34, lag > 0.01 ? C.accent : C.ok, 650);
  });
  sync.o.position.set(2.35, 4.0, 0.6); sync.o.scale.setScalar(0.78); root.add(sync.o);
  const packets = Array.from({ length: 6 }, () => airy(mesh(new THREE.PlaneGeometry(0.34, 0.2), mat.air({ color: 0x9cc7ff, toneMapped: false })))); root.add(...packets);
  return {
    id: 'camera', root, label: V(0, 6.3, 0),
    home: { p: V(6.7, 0.3, 2.4), ry: -1.95 }, far: { p: V(9.2, 0.0, 2.6), ry: -1.75 }, near: { p: V(-1.8, -2.4, 0), ry: 0.6, s: 1.2 },
    view: { dir: V(0, 0.12, 1), dist: 10.5 },
    pieces: [piece(ring, 0, 0, 0.95), piece(optics, 0, 0, 0.6), piece(sensor, 0, 0, 0.12), piece(rear, 0, 0, -0.45), piece(yoke, 0, 0.12, 0)],
    apart: [0, 0.7, 0, 0, 0],
    update(f) {
      st.stage = f.stage; st.u = f.u;
      const a = f.focus * (f.stage === 0 ? 1 : 0); yoke.rotation.y = a * Math.sin(f.u * 0.9) * 0.5; tilt.rotation.x = 0.3 * (1 - f.focus) + a * (0.12 + Math.sin(f.u * 0.6) * 0.1);
      coneM.userData.a = f.focus * (f.stage === 0 ? 0.045 : 0);
      sync.show(f.focus * (f.stage === 2 ? ease(f.u * 1.5) : f.stage > 2 ? 1 : 0)); if (f.stage >= 2) sync.screen.draw(f.t, 30);
      sync.o.rotation.y = -root.rotation.y;
      packets.forEach((q, i) => { const k = (f.u * 0.4 + i / 6) % 1; q.position.set(0.35 + k * 3.6, 5.45 - k * 1.1 + Math.sin(k * 3.14) * 0.35, -0.3); q.rotation.y = -root.rotation.y; q.material.userData.a = f.focus * (f.stage === 1 ? Math.sin(k * Math.PI) : 0); });
    },
  };
}

// ───────────── sound: single-board computer, radio receiver, loudspeaker ─────────────
function audio(): Part {
  const root = group();
  const tray = mesh(slab(1.0, 0.7, 0.2, 0.08, 0.03, []), mat.black(), V(-0.9, 0.1, 0.35), [-HALF, 0, 0]);
  const pi = group(mesh(slab(0.88, 0.58, 0.02, 0.05, 0.004), mat.pcb(), V(0, 0, 0), [-HALF, 0, 0]), box(0.16, 0.03, 0.16, 0.008, mat.darkMetal(), V(-0.1, 0.03, 0.02)), box(0.13, 0.025, 0.1, 0.006, mat.chip(), V(0.1, 0.03, 0.03)), box(0.2, 0.14, 0.15, 0.01, mat.steel(), V(0.36, 0.08, 0.2)), box(0.2, 0.16, 0.14, 0.01, mat.steel(), V(0.36, 0.09, 0.0)), box(0.2, 0.16, 0.14, 0.01, mat.steel(), V(0.36, 0.09, -0.19)), box(0.52, 0.05, 0.05, 0.005, mat.chip(), V(-0.1, 0.035, -0.25)));
  for (let i = 0; i < 40; i++) pi.add(cyl(0.006, 0.006, 0.06, mat.gold(), V(-0.34 + (i % 20) * 0.025, 0.08, i < 20 ? -0.262 : -0.238), undefined, 6));
  fuse(pi); pi.position.set(-0.9, 0.24, 0.35);
  const lid = mesh(slab(1.0, 0.7, 0.06, 0.08, 0.02), mat.graphite(), V(-0.9, 0.44, 0.35), [-HALF, 0, 0]);
  const receiver = group(box(0.62, 0.3, 0.55, 0.06, mat.graphite(), V(0, 0.15, 0)), mesh(new THREE.PlaneGeometry(0.3, 0.12), mat.light(0x7ee0a2, 0.7), V(0.05, 0.17, 0.277)), cyl(0.018, 0.018, 1.0, mat.rubber(), V(-0.24, 0.75, -0.2), [0, 0, 0.12], 16), cyl(0.018, 0.018, 1.0, mat.rubber(), V(0.24, 0.75, -0.2), [0, 0, -0.12], 16));
  fuse(receiver); receiver.position.set(-0.95, 0, -0.55);
  const spk = group(); spk.position.set(0.55, 0.72, 0);
  const hollow = mat.black(), cover = mat.graphite(); hollow.side = cover.side = THREE.DoubleSide;
  const shell = mesh(new THREE.SphereGeometry(0.72, 64, 48, 0, 6.2832, 0.62, 2.53), cover, V(), [HALF - 0.18, 0, 0]);
  const cone = group(lathe([[0.02, -0.16], [0.14, -0.13], [0.34, 0.0], [0.36, 0.015]], hollow, V(), [HALF, 0, 0]), mesh(new THREE.TorusGeometry(0.375, 0.035, 16, 64), mat.rubber()), mesh(new THREE.SphereGeometry(0.13, 32, 16, 0, 6.2832, 0, 1.3), mat.steel(), V(0, 0, -0.19), [HALF, 0, 0]));
  cone.position.set(0, 0.105, 0.575); cone.rotation.x = -0.18;
  const magnet = group(cyl(0.24, 0.24, 0.16, mat.darkMetal(), V(0, 0, 0), [HALF, 0, 0]), cyl(0.12, 0.12, 0.16, mat.color(0xb06a3a, 0.35), V(0, 0, 0.12), [HALF, 0, 0])); magnet.position.set(0, 0.06, 0.24);
  const foot = lathe([[0, 0], [0.42, 0], [0.44, 0.03], [0.32, 0.1], [0, 0.1]], mat.rubber(), V(0, -0.72, 0));
  spk.add(shell, cone, magnet, foot);
  const wire = tube([V(-0.44, 0.3, 0.35), V(-0.2, 0.2, 0.5), V(0.05, 0.04, 0.35), V(0.35, 0.06, -0.3), V(0.5, 0.3, -0.62)], 0.022, mat.rubber());
  root.add(tray, pi, lid, receiver, spk, wire);
  // network cable to the laptop
  const lan = [V(-0.42, 0.34, 0.16), V(-0.2, 0.2, 0.3), V(-0.08, 0.05, 0.75), V(0.35, 0.03, 1.05), V(0.95, 0.03, 0.98)], lanCurve = new THREE.CatmullRomCurve3(lan, false, 'centripetal');
  root.add(tube(lan, 0.027, mat.color(0x3d6c9c, 0.5)), box(0.2, 0.09, 0.1, 0.02, mat.glassy(), V(1.05, 0.045, 0.965), [0, 0.12, 0]));
  const bits = Array.from({ length: 5 }, () => airy(mesh(new THREE.SphereGeometry(0.036, 14, 10), mat.air({ color: 0x9fd8ff, toneMapped: false })))); root.add(...bits);
  const dest = readout(0.9, 0.34, (g, w, h) => { plate(g, 3, 3, w - 6, h - 6, 30, 'rgba(24,26,30,.9)', 'rgba(255,255,255,.28)', 3); text(g, 'Laptop', w / 2, h / 2 + 12, 34, C.ink, 600, 'center'); });
  dest.o.position.set(0.92, 0.27, 1.12); dest.o.scale.setScalar(0.62); root.add(dest.o);
  const rings = Array.from({ length: 4 }, () => airy(mesh(new THREE.TorusGeometry(0.5, 0.007, 8, 96), mat.air({ color: 0xffb27f, toneMapped: false })))); root.add(...rings);
  const airIn = Array.from({ length: 3 }, () => airy(mesh(new THREE.TorusGeometry(0.4, 0.006, 8, 72), mat.air({ color: 0x9cc7ff, toneMapped: false }), V(-0.95, 1.2, -0.75)))); root.add(...airIn);
  const st = { stage: 0, u: 0 };
  const meter = readout(2.2, 1.0, (g, w, h) => {
    glassPlate(g, w, h); const mute = st.stage === 4, out = st.stage >= 3;
    text(g, mute ? 'Publikum: Raumton stumm' : out ? 'Durchsage' : 'Team', 36, 60, 30, mute ? C.accent : C.ink, 600);
    for (let i = 0; i < 34; i++) { const a = mute ? 3 : 8 + 52 * Math.abs(Math.sin(i * 0.9 + st.u * 7) * Math.sin(i * 0.23 - st.u * 2.3)); g.fillStyle = mute ? '#6b6f76' : out ? C.accent : C.spo2; g.fillRect(36 + i * ((w - 72) / 34), h - 64 - a / 2, 7, a); }
  });
  meter.o.position.set(-0.55, 1.98, -0.5); meter.o.scale.setScalar(0.72); root.add(meter.o);
  return {
    id: 'audio', root, label: V(0.1, 1.75, 0),
    home: { p: V(5.95, 2.42, -1.55), ry: -0.3 }, far: { p: V(8.3, 7.1, -1.2), ry: -0.25, s: 1.35 }, near: { p: V(0.1, 1.1, 0), ry: 0.12, s: 2.3 },
    view: { dir: V(0, 0.32, 1), dist: 11 },
    pieces: [piece(lid, 0, 0.42, 0), piece(pi, 0, 0.2, 0), piece(cone, 0, 0.08, 0.5), piece(magnet, 0, 0.04, 0.24), piece(receiver, -0.12, 0, -0.1)],
    apart: [1, 0.35, 0.35, 0, 0],
    update(f) {
      st.stage = f.stage; st.u = f.u;
      const talk = f.focus * (f.stage >= 3 ? 1 : 0), level = Math.abs(Math.sin(f.u * 7) * Math.sin(f.u * 2.3));
      cone.scale.z = 1 + talk * 0.25 * Math.sin(f.t * 60) * level;
      rings.forEach((r, i) => { const q = (f.u * 0.7 + i / 4) % 1; r.position.set(0.55, 0.83 + q * 0.18, 0.62 + q * 0.9); r.rotation.x = -0.18; r.scale.setScalar(0.7 + q * 0.7); r.material.userData.a = talk * (1 - q) * 0.8; });
      dest.screen.draw(0, 1); dest.show(f.focus * (f.stage === 2 ? 1 : 0));
      bits.forEach((b, i) => { const q = (f.u * 0.45 + i / 5) % 1; lanCurve.getPoint(q, b.position); b.position.y += 0.02; b.material.userData.a = f.focus * (f.stage === 2 ? Math.min(1, Math.sin(q * Math.PI) * 3) : 0); });
      airIn.forEach((r, i) => { const q = 1 - ((f.u * 0.6 + i / 3) % 1); r.scale.setScalar(0.3 + q * 2.2); r.material.userData.a = f.focus * (f.stage === 1 ? (1 - q) * 0.85 : 0); });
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
      badge.show(f.focus * (f.stage === 2 || f.stage === 3 ? 1 : 0)); badge.screen.draw(f.t, 6); scr.draw(f.t, f.focus > 0.5 ? 30 : 10);
    },
  };
}

export function buildParts() {
  const p = new Patient();
  const still: { stage: number; u: number; still: HTMLCanvasElement | null } = { stage: 0, u: 0, still: null }, still2 = { ...still };
  const parts = [patient(), monitor(p), core(p), instructor(), router(), laptop(p, still), camera(p), audio(), audience(p, still2)];
  return { parts, patient: p, setStill: (c: HTMLCanvasElement) => { still.still = c; still2.still = c; } };
}

/** The furniture: floor plate and bench. Not a part of the system, fades away when the room comes apart. */
export function buildFurniture() {
  const root = group(mesh(slab(16.4, 9.6, 0.3, 0.7, 0.08), mat.graphite(), V(0, 0.15, 0.4), [-HALF, 0, 0]));
  root.add(box(15.2, 0.16, 3.0, 0.05, mat.wood(), V(0, 2.34, -1.75)));
  for (const x of [-7.2, 7.2]) root.add(box(0.14, 2.0, 2.7, 0.04, mat.darkMetal(), V(x, 1.28, -1.75)));
  root.add(box(14.4, 1.0, 0.1, 0.03, mat.black(), V(0, 1.7, -2.9)));
  return root;
}
