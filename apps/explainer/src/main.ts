import '@fontsource-variable/instrument-sans/wght.css';
import './style.css';
import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { buildFurniture, buildParts, type Pose } from './parts';
import { frontPicture, loadDeviceFonts } from './device';
import { loadInstructorPages } from './screens';
import { createStage } from './stage';
import { Narrator, sceneAt, SCRIPT, sentenceAt, track, wordsBegun } from './narration';
import { ease } from './screens';
import { airy, V } from './shapes';
import { apart } from './labels';
import { mat } from './materials';
import type { Act } from './acting';
import { buildPeople } from './people';
import { LIGHT } from './light';

const $ = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;
const calm = matchMedia('(prefers-reduced-motion: reduce)').matches;
await Promise.all([loadDeviceFonts(), loadInstructorPages()]);
await Promise.race([document.fonts.load('600 40px "Instrument Sans Variable"'), new Promise((r) => setTimeout(r, 1500))]);

const canvas = $<HTMLCanvasElement>('stage');
let stage: ReturnType<typeof createStage>;
try { stage = createStage(canvas); } catch (e) { $('loading').textContent = 'Diese Ansicht braucht WebGL. Bitte einen aktuellen Browser mit Grafikbeschleunigung verwenden.'; throw e; }
const { scene, camera, renderer, composer } = stage;
const { parts, patient, setStills } = buildParts(await frontPicture());
const furniture = buildFurniture();
scene.add(furniture, ...parts.map((p) => p.root));
const people = buildPeople(), PLACE = { jakob: { home: V(-9.4, 0, 0.2), far: V(-9.2, 0, 5.6), ry: 0.42 }, markus: { home: V(10.9, 0, 0.8), far: V(12.9, 0, 2.4), ry: -0.42 } }; // beside the set, so that they hide no part
const PLACE_NARROW = { jakob: { home: V(-8.8, 0, 13.5), far: V(-5.9, 0, 17), ry: 0.2 }, markus: { home: V(0.8, 0, 14.5), far: V(4.0, 0, 17), ry: -0.3 } }, SMALL = 0.68; // upright: far in front and so below the set, there is no room at the sides
scene.add(...people.map((p) => p.root));
const nar = new Narrator();

// ───────────── fading: every part has its own materials ─────────────
type Fade = { m: THREE.Material; base: number; clear: boolean };
function materialsOf(root: THREE.Object3D): Fade[] {
  const seen = new Map<THREE.Material, Fade>();
  root.traverse((o) => { const m = (o as THREE.Mesh).material as THREE.Material | undefined; if (m && LIGHT) m.forceSinglePass = true; // otherwise both sides of clear surfaces are drawn one after the other, and the material prepared again each time
    if (m && !seen.has(m)) seen.set(m, { m, base: (m.userData.base as number | undefined) ?? m.opacity, clear: m.transparent }); });
  return [...seen.values()];
}
function applyFade(root: THREE.Object3D, list: Fade[], a: number) {
  root.visible = a > 0.004;
  if (!root.visible) return;
  for (const { m, base, clear } of list) {
    const own = (m.userData.a as number | undefined) ?? 1, tr = clear || a < 0.996;
    m.opacity = base * a * own;
    m.visible = m.opacity > 0.003;
    if (m.transparent !== tr) { m.transparent = tr; m.needsUpdate = true; }
  }
}
const state = { explode: 0, want: 0, focus: null as string | null, who: null as string | null, intro: true };
/** Phones: what is only a few pixels large casts no shadow; the smallest (returned) are drawn only when their part is in focus */
function spare(root: THREE.Object3D) {
  const tiny: THREE.Object3D[] = []; root.updateMatrixWorld(true);
  root.traverse((o) => { const m = o as THREE.Mesh; if (!m.isMesh || (m as THREE.InstancedMesh).isInstancedMesh) return; m.geometry.computeBoundingSphere(); const r = m.geometry.boundingSphere!.radius * m.matrixWorld.getMaxScaleOnAxis(); if (r < 0.35) m.castShadow = false; if (r < 0.08) tiny.push(m); });
  return tiny;
}
const items = parts.map((part) => {
  part.root.traverse((o) => { o.userData.part = part.id; });
  return { part, fades: materialsOf(part.root), f: 0, a: 1, e: 0, tiny: LIGHT ? spare(part.root) : [] };
});
const furnitureFades = materialsOf(furniture);
for (const p of people) p.root.traverse((o) => { o.userData.part = p.id; });
const crew = people.map((p) => ({ p, fades: materialsOf(p.root), a: 1, at: 'home' as 'home' | 'stage', since: 0, lit: 1 }));
const speakerOf = (id: string | null) => SCRIPT.find((s) => s.id === id)?.by ?? null;
const byId = (id: string) => items.find((i) => i.part.id === id)!;

// ───────────── data paths between the exploded parts ─────────────
const links = ['monitor', 'instructor', 'laptop', 'camera', 'audio', 'audience'].map((id, i) => {
  const line = airy(new THREE.Line(new THREE.BufferGeometry().setAttribute('position', new THREE.BufferAttribute(new Float32Array(49 * 3), 3)), new THREE.LineBasicMaterial({ color: 0x8d99a8, transparent: true, fog: false })));
  line.frustumCulled = false;
  const dots = [0, 1].map(() => airy(new THREE.Mesh(new THREE.SphereGeometry(0.06, 12, 8), mat.air({ color: 0xffa56b, toneMapped: false }))));
  scene.add(line, ...dots);
  return { id, line, dots, i };
});
const curve = new THREE.QuadraticBezierCurve3();
function drawLinks(t: number, a: number) {
  const from = byId('router').part.root;
  for (const { id, line, dots, i } of links) {
    line.visible = a > 0.01; for (const d of dots) d.visible = line.visible;
    if (!line.visible) continue;
    curve.v0.copy(from.position).y += 0.4; curve.v2.copy(byId(id).part.root.position); if (id === 'camera') curve.v2.y += 5.2; if (id === 'audio') curve.v2.y += 0.6;
    curve.v1.lerpVectors(curve.v0, curve.v2, 0.5); curve.v1.y -= 1.2; curve.v1.z -= 2.2;
    const at = line.geometry.attributes.position as THREE.BufferAttribute, p = new THREE.Vector3();
    for (let k = 0; k <= 48; k++) { curve.getPoint(k / 48, p); at.setXYZ(k, p.x, p.y, p.z); } at.needsUpdate = true;
    (line.material as THREE.LineBasicMaterial).opacity = a * 0.32;
    dots.forEach((d, k) => { let q = (t * 0.16 + k / 2 + i * 0.17) % 1; if (k) q = 1 - q; curve.getPoint(q, d.position); d.material.opacity = a * Math.sin(q * Math.PI) * 0.9; });
  }
}

// ───────────── camera ─────────────
const fog = scene.fog as THREE.Fog;
const orbit = new OrbitControls(camera, canvas);
orbit.enableDamping = true; orbit.dampingFactor = 0.07; orbit.enablePan = false; orbit.rotateSpeed = 0.7; orbit.zoomSpeed = 0.8;
orbit.maxPolarAngle = Math.PI * 0.53;
let free = false; // the viewer has taken over the camera
const goal = { p: V(), t: V() }, look = { x: 0, y: 0 };
orbit.addEventListener('start', () => { free = true; $('hint').classList.add('gone'); });
// three layouts, the same limits as in style.css: text at the side; upright (narrow): text below; phone on its side (low): text at the side, list above
const low = () => innerHeight <= 500, narrow = () => innerWidth < 900 && !low();
/** Measured once per layout: reading it in every frame would make the browser arrange the page again each time */
let panelLeft = 0, wide = new Map<string, number>(); const measure = () => { panelLeft = $('panel').offsetLeft; wide = new Map([...labels].map(([id, l]) => [id, (l.lastElementChild as HTMLElement).offsetWidth])); };
/** free strip between the list and the text, and how much smaller everything has to be there than on a large screen */
const strip = () => { const left = low() ? 16 : 190, width = panelLeft - left; return { left, width, fit: Math.max(1, (0.98 * innerHeight) / width) * (low() ? 1.18 : 1) }; };
function wish() {
  const it = state.focus ? byId(state.focus) : null, who = people.find((p) => p.id === state.who), asp = camera.aspect;
  if (it) {
    const fit = narrow() ? Math.max(1, 1.02 / asp) * 1.24 : strip().fit;
    goal.t.set(0, 2.75, 0); goal.p.copy(it.part.view.dir).normalize().multiplyScalar(it.part.view.dist * fit * 1.5 * (narrow() ? 1.42 : 1.55)).add(goal.t);
  } else if (who) { // close to one of the two, seen from the front
    who.root.updateMatrixWorld(); goal.t.copy(who.root.localToWorld(V(0, 4.9, 0))); const a = who.root.rotation.y * 0.7;
    goal.p.set(Math.sin(a), 0.1, Math.cos(a)).normalize().multiplyScalar(14 * Math.max(1, 0.75 / asp)).add(goal.t);
  } else {
    const e = ease(state.explode * 1.6), fit = Math.max(1, (narrow() ? 1.12 : 1.95) / asp) * (low() ? 1.4 : 1);
    goal.t.set(narrow() ? 0.2 : -0.35, 3.1 + 3.0 * e, -0.6 * e);
    goal.p.set(-0.3 + 0.22 * e, 0.3 - 0.1 * e, 1).normalize().multiplyScalar((31 + 7 * e) * fit).add(goal.t);
  }
  orbit.minDistance = it || who ? 4 : 9; orbit.maxDistance = Math.max(60, goal.p.distanceTo(goal.t) * 1.5);
}
function moveCamera(dt: number) {
  wish();
  if (!free) { const k = 1 - Math.exp(-dt * (state.intro ? 2.2 : 3.2)); camera.position.lerp(goal.p, k); orbit.target.lerp(goal.t, k); }
  orbit.update();
  const far = camera.position.distanceTo(orbit.target); fog.near = far + 5; fog.far = far + 52; // the studio stays clear from any distance
  // keep the part in the clear area beside (or above) the text
  const on = state.focus ? 1 : 0, k = 1 - Math.exp(-dt * 4), w = innerWidth, h = innerHeight;
  const { left, width } = strip(), clear = left + width * 0.685; // between the list and the text: the speaker at the left, the part beside
  look.x += (on * (narrow() ? -w * 0.2 : w / 2 - clear) - (on || narrow() || low() ? 0 : Math.max(0, 1440 - w) * 0.22) - look.x) * k; look.y += ((narrow() ? h * (on ? 0.22 : 0.095) : low() ? -h * 0.05 : on ? 0 : 26) - look.y) * k;
  camera.setViewOffset(w, h, look.x, look.y, w, h);
}

// ───────────── Jakob and Markus ─────────────
const aim = V(), upward = V(), across = V(), front = V(), basis = new THREE.Matrix4();
/** The speaker keeps his place in the picture, left of the part, however the part is turned: x, y = place of the head (0 … 1 from the upper left), tall = pixels per unit */
function beside(root: THREE.Object3D, x: number, y: number, tall: number) {
  camera.updateMatrixWorld(); camera.matrixWorld.extractBasis(across, upward, front); let d = innerHeight / (2 * Math.tan((camera.fov * Math.PI) / 360) * tall);
  // as far away, and as large, as it takes to stand on the floor
  aim.set(x * 2 - 1, 1 - (y + (7.1 * tall) / innerHeight) * 2, 0.5).unproject(camera).sub(camera.position); const floor = aim.y < -1e-3 ? (camera.position.y / -aim.y) * -aim.dot(front) : 99, size = Math.min(2.4, Math.max(0.45, floor / d)); d *= size; root.scale.setScalar(size);
  aim.set(x * 2 - 1, 1 - y * 2, 0.5).unproject(camera).sub(camera.position); aim.multiplyScalar(d / -aim.dot(front)).add(camera.position);
  upward.multiplyScalar(0.85).add(now3.set(0, 0.15, 0)).normalize(); front.copy(camera.position).sub(aim).normalize(); across.crossVectors(upward, front).normalize(); front.crossVectors(across, upward);
  root.quaternion.setFromRotationMatrix(basis.makeBasis(across, upward, front)); root.rotateY(0.3); // a little towards the part
  root.position.copy(aim).addScaledVector(upward, -7.1 * size);
}
function movePeople(dt: number, e: number) {
  let lamps = false;
  const by = speakerOf(state.focus);
  for (const c of crew) {
    const { p, fades } = c, want = state.focus ? (p.id === by ? 'stage' : 'gone') : 'home';
    // fade out, change the place, fade in
    if (c.at !== want) { c.a = damp(c.a, 0, 1 - Math.exp(-dt * 12)); if (c.a < 0.03) { c.a = 0; if (want !== 'gone') { c.at = want; c.since = 0; } } }
    else { c.a = damp(c.a, 1, 1 - Math.exp(-dt * 5)); if (c.a > 0.995) c.a = 1; }
    c.since += dt; let voice: Act['voice'] = null, part: THREE.Vector3 | null = null;
    if (c.at === 'home') { const at = (narrow() ? PLACE_NARROW : PLACE)[p.id]; p.root.position.lerpVectors(at.home, at.far, ease(e)); p.root.rotation.set(0, at.ry, 0); p.root.scale.setScalar(narrow() ? SMALL : 1); }
    else if (state.focus && want === 'stage') {
      const s = strip(), tall = Math.min(62, innerHeight * 0.073, innerWidth * 0.108);
      if (narrow()) beside(p.root, Math.max(0.17, (tall * 1.5) / innerWidth), 0.165, tall); else beside(p.root, (s.left + s.width * 0.16) / innerWidth, low() ? 0.27 : 0.185, (innerHeight * 0.107) / s.fit);
      part = byId(state.focus).part.root.getWorldPosition(V()); const tr = track(state.focus), t = nar.time, i = sentenceAt(tr.sentences, t), { u } = sceneAt(state.focus, t);
      voice = { track: tr, t, playing: nar.playing, sentence: i, since: u, scene: 0 };
    }
    applyFade(p.root, fades, c.a); if (!p.root.visible) continue;
    // near the lamp a figure would be glaring: as bright as beside the set
    p.root.updateMatrixWorld(); const face = now3.set(0, 6.4, 0.5).applyMatrix4(p.root.matrixWorld), got = stage.lit(face), need = 5.2, own = Math.max(need - got, need * 0.55); c.lit = damp(c.lit, c.at === 'stage' ? need / (got + own) : 1, c.since < 0.1 ? 1 : 0.1);
    if (c.at === 'stage') { const { follow } = stage, k = p.root.scale.x; follow.target.position.copy(face); follow.target.position.y -= 1.2 * k; follow.position.copy(p.root.localToWorld(V(-3.4, 11, 9))); follow.intensity = own * follow.position.distanceToSquared(face) * c.a; follow.target.updateMatrixWorld(); lamps = true; }
    for (const { m } of fades) { const q = m as THREE.MeshStandardMaterial; if (q.color) { q.userData.tone ??= q.color.clone(); q.color.copy(q.userData.tone as THREE.Color).multiplyScalar(c.lit); } }
    p.detail(c.at === 'stage' ? (LIGHT ? 0.5 : narrow() ? 0.45 : 0.8) : Math.min(1, Math.max(LIGHT ? 0.05 : 0.08, (15 / camera.position.distanceTo(p.root.position)) ** 3)));
    p.update({ time, dt, voice, look: camera.position, part, calm });
  }
  if (!lamps) stage.follow.intensity = 0;
}

// ───────────── interface ─────────────
const list = $('parts'), marks = $('marks');
const tabs = new Map<string, HTMLButtonElement>(), labels = new Map<string, HTMLButtonElement>();
for (const s of SCRIPT) {
  const b = document.createElement('button'); b.type = 'button'; b.textContent = s.name; b.dataset.part = s.id; b.onclick = () => focus(s.id); list.append(b); tabs.set(s.id, b);
  const l = document.createElement('button'); l.type = 'button'; l.dataset.mark = s.id; l.tabIndex = -1; l.setAttribute('aria-hidden', 'true'); l.innerHTML = '<i></i><span></span>'; l.querySelector('span')!.textContent = s.name; l.onclick = () => focus(s.id); marks.append(l); labels.set(s.id, l);
  for (const el of [b, l]) { el.onpointerenter = () => { hover = s.id; }; el.onpointerleave = () => { hover = null; }; }
}
for (const p of people) {
  const l = document.createElement('button'); l.type = 'button'; l.dataset.mark = p.id; l.setAttribute('aria-label', `${p.name} aus der Nähe`); l.innerHTML = '<i></i><span></span>'; l.querySelector('span')!.textContent = p.name; l.onclick = () => meet(p.id); marks.append(l); labels.set(p.id, l);
  l.onpointerenter = () => { hover = p.id; }; l.onpointerleave = () => { hover = null; };
}
let hover: string | null = null, words: HTMLElement[] = [], lines: HTMLElement[] = [], shownLine = -1;
const slider = $<HTMLInputElement>('explode');

/** goes close to Jakob or Markus; the same one again, or null, leads back */
function meet(id: string | null) { state.who = state.who === id ? null : id; free = false; if (id) { state.intro = false; $('hint').classList.add('gone'); } }
function focus(id: string) {
  if (state.focus === id) return;
  state.intro = false; state.who = null; state.focus = id; free = false; hover = null;
  const s = SCRIPT.find((q) => q.id === id)!, tr = track(id);
  $('name').textContent = s.name; $('claim').textContent = s.claim; $('by').textContent = `${people.find((p) => p.id === s.by)!.name} erklärt`;
  const box = $('script'); box.replaceChildren(); words = []; lines = []; shownLine = -1;
  s.text.forEach((_, i) => {
    const p = document.createElement('p');
    p.onclick = () => { nar.seek(tr.sentences[i].start); nar.play(); };
    for (const [w] of tr.sentences[i].words) { const e = document.createElement('span'); e.textContent = w; p.append(e, ' '); words.push(e); }
    box.append(p); lines.push(p);
  });
  box.scrollTop = 0;
  for (const [k, b] of tabs) { if (k === id) b.setAttribute('aria-current', 'true'); else b.removeAttribute('aria-current'); }
  tabs.get(id)!.scrollIntoView({ block: 'nearest', inline: 'center', behavior: calm ? 'auto' : 'smooth' });
  document.body.classList.add('focus'); $('panel').inert = false; $('mixer').inert = true;
  nar.open(id);
}
function back() {
  if (!state.focus) return;
  const id = state.focus; state.focus = null; free = false; nar.close();
  document.body.classList.remove('focus'); $('panel').inert = true; $('mixer').inert = false;
  for (const b of tabs.values()) b.removeAttribute('aria-current');
  tabs.get(id)!.focus({ preventScroll: true });
}
function syncText() {
  if (!state.focus) return;
  const s = track(state.focus).sentences, t = nar.time, n = nar.ended ? words.length : wordsBegun(s, t), line = nar.ended ? -1 : sentenceAt(s, t);
  words.forEach((w, i) => { const c = i < n - 1 || nar.ended ? 'said' : i === n - 1 ? 'now' : ''; if (w.className !== c) w.className = c; });
  lines.forEach((l, i) => l.classList.toggle('on', i === line));
  if (line !== shownLine && line >= 0) {
    shownLine = line; const box = $('script'), l = lines[line];
    if (box.scrollHeight > box.clientHeight + 4) box.scrollTo({ top: l.offsetTop - box.offsetTop - 12, behavior: calm ? 'auto' : 'smooth' });
  }
  $('bar').style.transform = `scaleX(${nar.ended ? 1 : Math.min(1, t / nar.duration)})`;
}
nar.onChange = () => {
  $('play').dataset.icon = nar.playing ? 'pause' : 'play'; $('playText').textContent = nar.playing ? 'Pause' : 'Weiter';
  $('mute').dataset.icon = nar.muted ? 'muted' : 'sound'; $('muteText').textContent = nar.muted ? 'Ton an' : 'Stumm'; $('mute').setAttribute('aria-pressed', String(nar.muted));
  $('note').textContent = nar.noSound ? 'Der Ton ließ sich nicht laden. Der Text läuft ohne Stimme weiter.' : '';
};
const toggle = () => (nar.playing ? nar.pause() : nar.play());
$('play').onclick = toggle; $('replay').onclick = () => nar.replay(); $('mute').onclick = () => { nar.muted = !nar.muted; }; $('back').onclick = back;
slider.oninput = () => { if (state.who) meet(null); state.intro = false; state.want = Number(slider.value) / 100; };
$('apart').onclick = () => { if (state.who) meet(null); state.intro = false; state.want = 1; };
$('together').onclick = () => { if (state.who) meet(null); state.intro = false; state.want = 0; };
addEventListener('keydown', (e) => {
  if (e.ctrlKey || e.metaKey || e.altKey) return;
  const at = SCRIPT.findIndex((s) => s.id === state.focus);
  if (e.key === 'Escape') { if (state.who) meet(null); else back(); }
  else if (state.focus && e.key === ' ' && !(e.target instanceof HTMLButtonElement)) { e.preventDefault(); toggle(); }
  else if (state.focus && e.key.toLowerCase() === 'r') nar.replay();
  else if (state.focus && e.key.toLowerCase() === 'm') nar.muted = !nar.muted;
  else if (state.focus && (e.key === 'ArrowRight' || e.key === 'ArrowLeft')) focus(SCRIPT[(at + (e.key === 'ArrowRight' ? 1 : -1) + SCRIPT.length) % SCRIPT.length].id);
});

// ───────────── picking ─────────────
const ray = new THREE.Raycaster(), mouse = new THREE.Vector2();
function pick(x: number, y: number): string | null {
  const r = canvas.getBoundingClientRect(); mouse.set(((x - r.left) / r.width) * 2 - 1, -((y - r.top) / r.height) * 2 + 1);
  ray.setFromCamera(mouse, camera);
  const solid = (o: THREE.Object3D) => { if (o.userData.air && !o.userData.pick) return false; for (let q: THREE.Object3D | null = o; q; q = q.parent) if (!q.visible) return false; return true; };
  const hit = ray.intersectObjects([...items.map((i) => i.part.root), ...people.map((p) => p.root)].filter((r) => r.visible), true).find((h) => solid(h.object));
  return (hit?.object.userData.part as string | undefined) ?? null;
}
/** A tap just beside a thin or turning edge still counts: look around the point, wider for fingers */
function pickNear(x: number, y: number, r: number) {
  for (const q of [0, r / 2, r]) for (let a = 0; a < (q ? 8 : 1); a++) { const id = pick(x + Math.cos((a * Math.PI) / 4) * q, y + Math.sin((a * Math.PI) / 4) * q); if (id) return id; }
  return null;
}
let down: [number, number] | null = null;
canvas.addEventListener('pointerdown', (e) => { down = e.isPrimary ? [e.clientX, e.clientY] : null; });
canvas.addEventListener('pointerup', (e) => { if (down && !state.focus && Math.hypot(e.clientX - down[0], e.clientY - down[1]) < 7) { const id = pickNear(e.clientX, e.clientY, e.pointerType === 'mouse' ? 8 : 18); if (people.some((p) => p.id === id)) meet(id); else if (id) focus(id); else if (state.who) meet(null); } down = null; });
canvas.addEventListener('pointermove', (e) => { if (e.pointerType === 'mouse' && !e.buttons && !state.focus) { hover = pick(e.clientX, e.clientY); canvas.style.cursor = hover ? 'pointer' : 'grab'; } else if (state.focus) canvas.style.cursor = 'grab'; });
canvas.addEventListener('pointerleave', () => { hover = null; });

// ───────────── one frame ─────────────
const pose = { p: V(), ry: 0, rx: 0, s: 1 }, damp = (a: number, b: number, k: number) => a + (b - a) * k;
function mix(a: Pose, b: Pose, k: number) { pose.p.lerpVectors(a.p, b.p, k); pose.ry = damp(a.ry ?? 0, b.ry ?? 0, k); pose.s = damp(a.s ?? 1, b.s ?? 1, k); }
const now3 = V(), order = ['audience', 'laptop', 'instructor', 'router', 'audio', 'monitor', 'camera', 'patient', 'core'];
let time = 0;
function step(dt: number) {
  const talk = state.focus ? nar.stage : { stage: 0, u: 0 }, held = state.focus !== null && !nar.playing && !nar.ended, adt = held ? 0 : dt;
  nar.tick(dt); time += adt; patient.step(adt);
  // the slider leads directly; its two buttons and the opening move glide
  // same speed at every frame rate: slow computers used to see the opening in slow motion
  state.explode = Math.abs(state.want - state.explode) < 0.0005 ? state.want : damp(state.explode, state.want, 1 - Math.exp(-dt * (state.intro ? 1.15 : 5)));
  if (document.activeElement !== slider || state.intro) slider.value = String(Math.round(state.explode * 100));
  slider.style.setProperty('--v', `${state.explode * 100}%`);
  const e = state.explode, any = state.focus !== null;
  for (const it of items) {
    const { part } = it, me = state.focus === part.id, n = order.indexOf(part.id);
    it.f = damp(it.f, me ? 1 : 0, 1 - Math.exp(-dt * 3.6)); if (Math.abs(it.f - (me ? 1 : 0)) < 0.001) it.f = me ? 1 : 0;
    it.a = damp(it.a, any && !me ? 0 : 1, 1 - Math.exp(-dt * (any && !me ? 8 : 4)));  if (Math.abs(it.a - (any && !me ? 0 : 1)) < 0.004) it.a = any && !me ? 0 : 1;
    it.e = ease(e * 1.5 - n * 0.055); // one after the other
    mix(part.home, part.far, it.e);
    const f = ease(it.f); now3.copy(pose.p); const ry = pose.ry, s = pose.s;
    mix(part.home, part.near, 1);
    part.root.position.lerpVectors(now3, part.near.p, f); part.root.rotation.y = damp(ry, part.near.ry ?? 0, f); part.root.scale.setScalar(damp(s, part.near.s ?? 1, f)); // no growing on hover: thin pieces would slip away from under the pointer
    const stageNo = me ? talk.stage : 0;
    const open = part.apart[Math.min(stageNo, part.apart.length - 1)] ?? 0, want = damp(ease(e * 1.35 - 0.35) * 0.85, open, f);
    for (const q of part.pieces) { q.k = damp(q.k, want, 1 - Math.exp(-dt * 3.4)); q.o.position.copy(q.base).addScaledVector(q.ex, q.k); }
    if (it.a > 0.004) part.update({ t: time, dt: adt, stage: stageNo, u: me ? talk.u : time, focus: me ? f : 0, explode: e });
    for (const o of it.tiny) o.layers.mask = it.f > 0 ? 1 : 0;
    applyFade(part.root, it.fades, it.a * (part.id === 'core' ? Math.max(f, ease(it.e * 2.2)) : 1));
  }
  const f = any ? 0 : 1; furnitureAlpha = damp(furnitureAlpha, f, 1 - Math.exp(-dt * 6)); applyFade(furniture, furnitureFades, furnitureAlpha * (1 - ease(e * 1.8 - 0.25)));
  linkAlpha = damp(linkAlpha, any ? 0 : 1, 1 - Math.exp(-dt * 6)); drawLinks(time, linkAlpha * ease(e * 3 - 2));
  moveCamera(dt); movePeople(dt, e); syncText(); drawMarks();
}
let furnitureAlpha = 1, linkAlpha = 1;
function drawMarks() {
  camera.updateMatrixWorld();
  const e = state.explode, w = innerWidth, h = innerHeight, shown: { l: HTMLElement; x: number; y: number; half: number }[] = [];
  for (const { part, e: own } of items) {
    const l = labels.get(part.id)!, on = !state.focus && ((e > 0.72 && own > 0.8) || (hover === part.id && (part.id !== 'core' || own > 0.5)));
    l.classList.toggle('on', on); l.classList.toggle('hot', hover === part.id);
    if (state.focus) continue;
    now3.copy(part.label); let top = 0; if (part.id !== 'patient') for (const q of part.pieces) top = Math.max(top, q.ex.y * q.k); now3.y += top;
    part.root.updateMatrixWorld(); part.root.localToWorld(now3).project(camera);
    const x = ((now3.x + 1) / 2) * w, y = ((1 - now3.y) / 2) * h; l.style.transform = `translate(${x}px,${y}px)`; if (on) shown.push({ l, x, y, half: wide.get(part.id)! / 2 });
  }
  for (const p of people) {
    const l = labels.get(p.id)!; l.classList.toggle('on', !state.focus); l.classList.toggle('hot', hover === p.id); if (state.focus) continue;
    p.root.updateMatrixWorld(); p.root.localToWorld(now3.copy(p.head)).project(camera); const x = ((now3.x + 1) / 2) * w, y = ((1 - now3.y) / 2) * h; l.style.transform = `translate(${x}px,${y}px)`; shown.push({ l, x, y, half: wide.get(p.id)! / 2 });
  }
  // a name that would cover another one moves up above it
  const lifts = apart(shown); shown.forEach(({ l }, i) => l.style.setProperty('--up', `${lifts[i]}px`));
}

const arrange = () => { stage.resize(); measure(); }; arrange(); addEventListener('resize', arrange);
// the video tiles on laptop and screen show the real set
wish(); camera.position.copy(goal.p).multiplyScalar(1.12); orbit.target.copy(goal.t); step(0.001);
// Prepare the shaders for the composer's target, solid and fading. Otherwise the picture stands still for a second when the first part is opened.
renderer.setRenderTarget(composer.readBuffer); renderer.compile(scene, camera);
{
  const solid = [...items, ...crew, { fades: furnitureFades }].flatMap((i) => i.fades).filter((f) => !f.m.transparent), fade = (on: boolean) => { for (const { m } of solid) { m.transparent = on; m.needsUpdate = true; } };
  fade(true); renderer.compile(scene, camera);
  for (const p of people) p.detail(1); renderer.render(scene, camera); // really drawn once: some drivers finish a shader only then
  fade(false);
}
renderer.setRenderTarget(null);
/** The driver finishes a prepared shader only when it is first used. One each frame as soon as it is ready, so that opening a part does not wait for all of them. */
const unused = [...renderer.info.programs!] as unknown as { isReady(): boolean; getUniforms(): unknown }[];
function useShader() { const i = unused.findIndex((p) => p.isReady()); if (i >= 0) unused.splice(i, 1)[0].getUniforms(); }
byId('camera').part.root.visible = false; for (const p of people) p.root.visible = false; // on a phone one of them stands where the photo is taken from
setStills([stage.photo(V(7.4, 6.6, 6.6), V(-0.4, 2.0, 0.6)), stage.photo(V(-5.2, 8.0, 9.4), V(-0.4, 1.9, 0.9)), stage.photo(V(-1.4, 5.0, 4.6), V(0, 3.6, -1.2))]);
let last = performance.now(), frames = 0, manual = false;
function loop(ms: number) {
  requestAnimationFrame(loop);
  if (manual) return;
  const dt = Math.min(0.1, Math.max(0, (ms - last) / 1000)); last = ms; step(dt); if (unused.length) useShader(); stage.shadows(items.some((i) => i.f > 0) || Math.abs(state.want - state.explode) > 0.002 || furnitureAlpha < 0.99 && furnitureAlpha > 0.01 || frames % 4 === 0, frames); composer.render(); if (frames++ > 30 && !document.hidden) stage.pace(dt);
  if (frames === 2) { document.body.classList.add('ready'); setTimeout(() => { if (state.intro) state.want = 1; }, calm ? 300 : 1900); }
}
requestAnimationFrame(loop);

// for the browser test
/** the canvas behind the display of a part */
function display(id: string) {
  let c: HTMLCanvasElement | undefined;
  byId(id).part.root.traverse((o) => { const m = (o as THREE.Mesh).material as THREE.MeshPhysicalMaterial | undefined; if (m?.emissiveMap?.image instanceof HTMLCanvasElement) c ??= m.emissiveMap.image; });
  return c;
}
Object.assign(window, { __explainer: { state, nar, focus, meet, back, pick, people: people.map((p) => p.id), figures: people, crew: () => Object.fromEntries(crew.map((c) => [c.p.id, c.at === 'stage' ? c.a : 0])), home: () => Object.fromEntries(crew.map((c) => [c.p.id, c.at === 'home' ? c.a : 0])), parts: SCRIPT.map((s) => s.id), track, camera, orbit, get frames() { return frames; }, get level() { return stage.level; }, light: LIGHT, info: renderer.info, display, alpha: () => Object.fromEntries(items.map((i) => [i.part.id, i.a])), hold: (m: boolean) => { manual = m; last = performance.now(); } } });
