/**
 * Instruktor-App (Tablet/Handy): steuert die Gerätesimulation über den lokalen Relay.
 *
 * Bedienkonzept:
 *  - Links: Szenario-Zustände (Vorlagen + eigene). Antippen lädt den Zustand als Entwurf.
 *  - Mitte: Vitalparameter als Kacheln mit Drehregler; Änderungen werden zuerst als Entwurf gesammelt (gelb markiert).
 *  - Unten: „Senden“ übernimmt den Entwurf mit der eingestellten Übergangszeit (Sofort … 2 min).
 *  - Rechts: Ereignisse vom Gerät (Schocks, Analysen, Alarme), Sensoren/Kabel, Gerät/Module, Reanimation (sofort).
 * Sensoren, Module und Reanimations-Schnellwahl wirken sofort, weil sie Handlungen am Patienten/Gerät entsprechen.
 */
import { DEFAULT_PATIENT, Physiology, RHYTHMS, rhythmDef } from '@resqsim/sim-core';
import type { PatientState, RhythmId } from '@resqsim/sim-core';
import { Command, connect, DeviceEvent, Snapshot } from './control';
import { paperPdf } from './pdf';

type P = PatientState;
type NumKey = { [K in keyof P]: P[K] extends number ? K : never }[keyof P];

// ───────────────────────── Hilfen ─────────────────────────
const h = <K extends keyof HTMLElementTagNameMap>(tag: K, attrs: Record<string, string> = {}, ...kids: (Node | string)[]) => {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs)) el.setAttribute(k, v);
  el.append(...kids);
  return el;
};
const svgEl = <K extends keyof SVGElementTagNameMap>(tag: K, attrs: Record<string, string | number>) => {
  const el = document.createElementNS('http://www.w3.org/2000/svg', tag);
  for (const [k, v] of Object.entries(attrs)) el.setAttribute(k, String(v));
  return el;
};
const btn = (label: string | Node, cls: string, on: () => void, title = '') => {
  const b = h('button', { class: cls, type: 'button', ...(title ? { title } : {}) }, label);
  b.addEventListener('click', on);
  return b;
};

/** Wertebereiche und Darstellung der einstellbaren Zahlenwerte */
const SPEC: Partial<Record<NumKey, { min: number; max: number; step: number; label: string; unit: string; dec?: number }>> = {
  hr: { min: 20, max: 250, step: 1, label: 'HF', unit: '/min' },
  spo2: { min: 50, max: 100, step: 1, label: 'SpO₂', unit: '%' },
  etco2: { min: 0, max: 80, step: 1, label: 'etCO₂', unit: 'mmHg' },
  rr: { min: 0, max: 50, step: 1, label: 'AF', unit: '/min' },
  sys: { min: 40, max: 260, step: 1, label: 'RR sys', unit: 'mmHg' },
  dia: { min: 20, max: 160, step: 1, label: 'RR dia', unit: 'mmHg' },
  temp1: { min: 20, max: 42, step: 0.1, label: 'Temperatur', unit: '°C', dec: 1 },
  perfusionIndex: { min: 0.1, max: 10, step: 0.1, label: 'Perfusionsindex', unit: '%', dec: 1 },
  vfAmplitudeMv: { min: 0.05, max: 1.2, step: 0.05, label: 'VF-Amplitude', unit: 'mV', dec: 2 },
  pvcPerMin: { min: 0, max: 20, step: 1, label: 'VES', unit: '/min' },
  stElevationMv: { min: 0, max: 0.4, step: 0.05, label: 'ST-Hebung (inferior)', unit: 'mV', dec: 2 },
  muscleArtifact: { min: 0, max: 1, step: 0.1, label: 'Muskelzittern (Kälte, Anspannung)', unit: '', dec: 1 },
  motionArtifact: { min: 0, max: 1, step: 0.1, label: 'Bewegung / Transport', unit: '', dec: 1 },
  cprRate: { min: 80, max: 140, step: 5, label: 'HLW-Frequenz', unit: '/min' },
  cvp: { min: -5, max: 30, step: 1, label: 'ZVD (mittel)', unit: 'mmHg' },
  icp: { min: 0, max: 60, step: 1, label: 'Hirndruck ICP (mittel)', unit: 'mmHg' },
  pacingThresholdMa: { min: 10, max: 150, step: 5, label: 'Pacing-Schwelle', unit: 'mA' },
};
const fmt = (k: NumKey, v: number) => (SPEC[k]?.dec ? v.toFixed(SPEC[k]!.dec).replace('.', ',') : String(Math.round(v)));
const clamp = (k: NumKey, v: number) => {
  const s = SPEC[k]!;
  const q = Math.round(v / s.step) * s.step;
  return Math.min(s.max, Math.max(s.min, Math.round(q * 100) / 100));
};

// ───────────────────────── Vorlagen ─────────────────────────
interface Preset { name: string; note?: string; p: Partial<P>; user?: boolean }
const noPulse: Partial<P> = { pulse: false, rr: 0, cpr: false };
const PRESETS: Preset[] = [
  { name: 'Ausgangszustand', note: 'stabil', p: {} },
  { name: 'Sinustachykardie', p: { rhythm: 'ST', hr: 132, sys: 104, dia: 64, spo2: 93, rr: 24, etco2: 31 } },
  { name: 'Hypoxie', p: { rhythm: 'ST', hr: 116, spo2: 82, rr: 30, etco2: 29, perfusionIndex: 1.2 } },
  { name: 'Bradykardie AV-Block III°', p: { rhythm: 'AVB3', hr: 32, sys: 74, dia: 42, spo2: 90, etco2: 33, perfusionIndex: 0.9 } },
  { name: 'Vorhofflimmern, tachykard', p: { rhythm: 'AF', hr: 148, sys: 98, dia: 66, spo2: 94 } },
  { name: 'SVT', p: { rhythm: 'SVT', hr: 192, sys: 92, dia: 60, spo2: 95 } },
  { name: 'Inferiorer STEMI', p: { rhythm: 'SR', hr: 88, stElevationMv: 0.3, sys: 142, dia: 90, spo2: 94, pvcPerMin: 4 } },
  { name: 'VT mit Puls', p: { rhythm: 'VT', hr: 178, sys: 84, dia: 50, spo2: 91, perfusionIndex: 0.8 } },
  { name: 'Pulslose VT', note: 'schockbar', p: { rhythm: 'VT', hr: 205, ...noPulse, etco2: 15 } },
  { name: 'Kammerflimmern', note: 'schockbar', p: { rhythm: 'VF', vfAmplitudeMv: 0.5, ...noPulse, etco2: 12 } },
  { name: 'Feines Kammerflimmern', p: { rhythm: 'VF', vfAmplitudeMv: 0.1, ...noPulse, etco2: 10 } },
  { name: 'Asystolie', p: { rhythm: 'ASY', ...noPulse, etco2: 8 } },
  { name: 'PEA', note: 'nicht schockbar', p: { rhythm: 'SR', hr: 54, ...noPulse, etco2: 10 } },
  { name: 'ROSC', p: { rhythm: 'ST', hr: 112, pulse: true, sys: 94, dia: 58, spo2: 92, etco2: 44, rr: 12, cpr: false } },
];
const full = (p: Partial<P>): P => ({ ...DEFAULT_PATIENT, ...p });
const STORE = 'resqsim.instructor.states';
const loadUser = (): Preset[] => { try { return (JSON.parse(localStorage.getItem(STORE) ?? '[]') as Preset[]).map((x) => ({ ...x, user: true })); } catch { return []; } };
const saveUser = (l: Preset[]) => localStorage.setItem(STORE, JSON.stringify(l.map(({ name, p }) => ({ name, p }))));

// ───────────────────────── Kurven-Vorschaubilder ─────────────────────────
type Wave = 'ecg' | 'pleth' | 'co2' | 'art';
const waveCache = new Map<string, string>();
function waveImage(kind: Wave, st: P, w = 300, hgt = 110): string {
  const key = `${kind}|${st.rhythm}|${st.hr}|${st.pulse}|${st.vfAmplitudeMv}|${st.pvcPerMin}|${st.stElevationMv}|${st.rr}|${st.etco2}|${st.co2Obstruction}|${st.cpr}|${w}`;
  const hit = waveCache.get(key);
  if (hit) return hit;
  const ph = new Physiology();
  ph.set({ ...st, muscleArtifact: 0, motionArtifact: 0 }, 0);
  const span = kind === 'co2' ? 12 : 3.2;
  ph.advance(0, span + 4);
  const c = document.createElement('canvas');
  c.width = w; c.height = hgt;
  const x = c.getContext('2d')!;
  x.fillStyle = '#141414';
  x.fillRect(0, 0, w, hgt);
  x.strokeStyle = kind === 'ecg' ? '#3ccf5e' : kind === 'pleth' ? '#e8d27a' : kind === 'art' ? '#ff6b6b' : '#e9e9e9';
  x.lineWidth = 2;
  x.lineJoin = 'round';
  x.beginPath();
  const organized = rhythmDef(st.rhythm).organized;
  for (let i = 0; i <= w; i++) {
    const t = 1 + (i / w) * span;
    let v: number;
    let y: number;
    if (kind === 'ecg') { v = ph.ecg('II', t); y = hgt * 0.62 - v * hgt * 0.32; }
    else if (kind === 'pleth') { v = st.pulse && organized ? ph.pleth(t) : 0; y = hgt * 0.85 - v * hgt * 0.6; }
    else if (kind === 'art') { v = st.pulse && organized ? ph.art(t) : 0; y = hgt * 0.85 - (v / 180) * hgt * 0.7; }
    else { v = ph.co2(t); y = hgt * 0.85 - (v / 60) * hgt * 0.7; }
    if (i === 0) x.moveTo(i, y); else x.lineTo(i, y);
  }
  x.stroke();
  const url = c.toDataURL();
  waveCache.set(key, url);
  return url;
}

// ───────────────────────── Zustand ─────────────────────────
let snap: Snapshot | null = null;
let deviceSeen = 0;
let draft: Partial<P> = {};
let transitionS = 0;
let selected: string | null = null; // geladene, noch nicht gesendete Vorlage
let active = 'Ausgangszustand';
let users = loadUser();
type FeedItem = Omit<DeviceEvent, 'level'> & { level: DeviceEvent['level'] | 'marker' };
const markers: FeedItem[] = [];
let clock = { running: false, startedAt: 0, acc: 0 };
const refreshers: (() => void)[] = [];
const refresh = () => refreshers.forEach((r) => r());

const base = (): P => snap?.patient ?? DEFAULT_PATIENT;
const val = <K extends keyof P>(k: K): P[K] => (k in draft ? (draft[k] as P[K]) : base()[k]);
const pending = (k: keyof P) => k in draft;
function setDraft<K extends keyof P>(k: K, v: P[K]) {
  if (base()[k] === v) delete draft[k]; else draft[k] = v;
  if (k === 'temp1') { const t2 = Math.round(((v as number) - 0.2) * 10) / 10; if (base().temp2 === t2) delete draft.temp2; else draft.temp2 = t2; }
  refresh();
}
const current = (): P => ({ ...base(), ...draft });

/** Ausdrucke des Geräts als Dokumente (neuester zuerst) */
/** paperMm: Papierbreite des Streifens (Bildhöhe) – Maßstab für die PDF */
type PrintDoc = { id: string; title: string; kind: string; at: number; image: string; paperMm?: number };
let docs: PrintDoc[] = [];
let docsSeen = 0;
const link = connect('instructor', (m) => {
  const msg = m as { snapshot?: Snapshot; printout?: PrintDoc; printouts?: PrintDoc[] };
  const incoming = msg.printouts ?? (msg.printout ? [msg.printout] : []);
  if (incoming.length) {
    for (const d of incoming) if (!docs.some((x) => x.id === d.id)) docs.push(d);
    docs.sort((a, b) => b.at - a.at);
    refresh();
  }
  if (!msg.snapshot) return;
  snap = msg.snapshot;
  deviceSeen = Date.now();
  // Entwurf bereinigen: bereits erreichte Werte sind kein Entwurf mehr
  for (const k of Object.keys(draft) as (keyof P)[]) if (snap.patient[k] === draft[k]) delete draft[k];
  refresh();
}, () => refresh());
const send = (c: Command) => link.send({ cmd: c });
const online = () => deviceSeen > 0 && Date.now() - deviceSeen < 3000;

function commit() {
  if (!Object.keys(draft).length || !online()) return;
  send({ t: 'trend', p: { ...draft }, durS: transitionS });
  if (selected) active = selected;
  selected = null;
  draft = {};
  refresh();
}
function now(p: Partial<P>, name?: string) {
  send({ t: 'trend', p, durS: 0 });
  for (const k of Object.keys(p) as (keyof P)[]) delete draft[k];
  if (name) active = name;
  refresh();
}
function loadPreset(pr: Preset) {
  const target = full(pr.p);
  const b = base();
  draft = {};
  for (const k of Object.keys(target) as (keyof P)[]) if (target[k] !== b[k]) (draft as Record<string, unknown>)[k] = target[k];
  selected = pr.name;
  refresh();
}

// ───────────────────────── Kopfleiste ─────────────────────────
const top = h('header', { id: 'top' });
const scenarioName = h('b');
const devPill = h('div', { class: 'pill', id: 'devPill' });
const connDot = h('i', { class: 'dot' });
const connText = h('span', { id: 'connText' });
const drawerBtn = btn('☰ Szenarien', '', () => document.body.classList.toggle('drawer'), 'Szenario-Zustände einblenden');
drawerBtn.id = 'drawerBtn';
top.append(
  drawerBtn,
  h('div', { class: 'brand' }, h('i', {}, 'R'), 'MJ_RESQSIM', h('small', {}, 'Instruktor · corpuls3-Simulation')),
  h('div', { class: 'pill', id: 'scenarioPill' }, h('span', {}, 'ⓘ'), h('span', {}, 'Zustand:'), scenarioName),
  h('div', { class: 'spacer' }),
  devPill,
  h('div', { class: 'pill' }, connDot, connText),
);
refreshers.push(() => {
  scenarioName.textContent = selected ? `${active}  →  ${selected} (Entwurf)` : active;
  const ok = online();
  connDot.className = `dot ${ok ? 'ok' : 'bad'}`;
  connText.textContent = ok ? 'Gerät verbunden' : deviceSeen ? 'Gerät nicht erreichbar' : 'warte auf Gerät …';
  devPill.innerHTML = '';
  if (!snap) { devPill.append('Monitor: –'); return; }
  const d = snap.display;
  const mode = d.power === 'off' ? 'AUS' : { monitor: 'Monitor', aed: 'AED', manual: 'Manuell', pacer: 'Pacer' }[d.mode] ?? d.mode;
  devPill.append(h('span', {}, '🖥'), h('b', {}, mode));
  if (d.power !== 'off') devPill.append(h('span', {}, `HF ${d.hf ?? '--'} · SpO₂ ${d.spo2 ?? '--'}`));
  if (d.alarm) devPill.append(h('span', { class: 'alarm' }, `⚠ ${d.alarm}`));
});

// ───────────────────────── Links: Szenario-Zustände ─────────────────────────
const left = h('aside', { id: 'left' });
const editBtn = btn('✎', 'iconBtn', () => { left.classList.toggle('editing'); editBtn.classList.toggle('on'); }, 'Eigene Zustände bearbeiten');
const cardsEl = h('div', { class: 'cards' });
const addBtn = btn('＋ Aktuellen Zustand speichern', 'addCard', () => {
  const name = prompt('Name für den Zustand:', `Zustand ${users.length + 1}`);
  if (!name) return;
  const c = current();
  const p: Partial<P> = {};
  for (const k of Object.keys(c) as (keyof P)[]) if (c[k] !== DEFAULT_PATIENT[k]) (p as Record<string, unknown>)[k] = c[k];
  users.push({ name, p, user: true });
  saveUser(users);
  buildCards();
});
left.append(h('div', { class: 'colHead' }, h('span', {}, 'Szenario-Zustände'), editBtn), cardsEl, addBtn);

function vitRow(st: P) {
  const org = rhythmDef(st.rhythm).organized;
  const hr = st.rhythm === 'VF' || st.rhythm === 'ASY' ? '–' : String(st.hr);
  const pulse = st.pulse && org;
  return h('div', { class: 'vit' },
    'HF', h('b', {}, hr), h('i'), 'etCO₂', h('b', {}, String(st.etco2)),
    'RR', h('b', {}, pulse ? `${st.sys}/${st.dia}` : '–'), h('i'), 'AF', h('b', {}, String(st.rr)),
    'SpO₂', h('b', {}, pulse ? String(st.spo2) : '–'), h('i'), 'Temp', h('b', {}, st.temp1.toFixed(1).replace('.', ',')),
  );
}
const cardEls: { name: string; el: HTMLElement }[] = [];
function buildCards() {
  cardsEl.innerHTML = '';
  cardEls.length = 0;
  for (const pr of [...PRESETS, ...users]) {
    const st = full(pr.p);
    const el = h('div', { class: `card${pr.user ? ' user' : ''}` },
      h('h3', {}, pr.name, pr.note ? h('small', {}, pr.note) : ''),
      h('img', { src: waveImage('ecg', st, 270, 54), alt: '' }),
      vitRow(st),
    );
    if (pr.user) {
      el.appendChild(btn('✕', 'del', () => { users = users.filter((u) => u !== pr); saveUser(users); buildCards(); }, 'Löschen'));
    }
    el.addEventListener('click', (e) => { if ((e.target as HTMLElement).classList.contains('del')) return; loadPreset(pr); afterPick(); });
    cardEls.push({ name: pr.name, el });
    cardsEl.appendChild(el);
  }
  refresh();
}
refreshers.push(() => {
  for (const c of cardEls) { c.el.classList.toggle('active', c.name === active); c.el.classList.toggle('sel', c.name === selected); }
});

// ───────────────────────── Mitte: Vitalparameter ─────────────────────────
const main = h('main', { id: 'main' });
const tabBar = h('div', { class: 'tabs' });
const pages: Record<string, HTMLElement> = {};
const tabBtns: Record<string, HTMLButtonElement> = {};
const setTab = (t: string) => { for (const [k, p] of Object.entries(pages)) p.hidden = k !== t; for (const [k, b] of Object.entries(tabBtns)) b.classList.toggle('on', k === t); };
for (const [id, label] of [['vital', 'Vitalparameter'], ['ext', 'Erweitert']] as const) {
  tabBtns[id] = btn(label, '', () => setTab(id)) as HTMLButtonElement;
  tabBar.appendChild(tabBtns[id]);
}
const resetBtn = btn('↺ Patient zurücksetzen', 'chip', () => loadPreset(PRESETS[0]));
tabBar.append(h('div', { class: 'spacer' }), resetBtn);
main.appendChild(tabBar);

/**
 * Drehregler (270°) mit Kurvenbild in der Mitte.
 * Mit `lo` zwei Griffe auf einer gemeinsamen Skala (Blutdruck: dia … sys); der Finger greift den näheren Griff.
 */
function dial(k: NumKey, wave: () => string, enabled: () => boolean = () => true, lo?: NumKey) {
  const s = SPEC[k]!;
  const sl = lo ? SPEC[lo]! : s;
  const min = Math.min(s.min, sl.min), max = Math.max(s.max, sl.max);
  const GAP = 5; // Mindestabstand sys – dia
  const svg = svgEl('svg', { viewBox: '0 0 200 200', class: 'dial' });
  const R = 84, A0 = 135, SW = 270;
  const pt = (deg: number, r = R) => [100 + r * Math.cos((deg * Math.PI) / 180), 100 + r * Math.sin((deg * Math.PI) / 180)];
  const arc = (a: number, b: number) => { const [x1, y1] = pt(a); const [x2, y2] = pt(b); return `M${x1} ${y1} A${R} ${R} 0 ${b - a > 180 ? 1 : 0} 1 ${x2} ${y2}`; };
  svg.append(
    svgEl('circle', { cx: 100, cy: 100, r: 97, fill: '#fafafa' }),
    svgEl('path', { d: arc(A0, A0 + SW), fill: 'none', stroke: '#e1e3e6', 'stroke-width': 20 }),
  );
  const fill = svgEl('path', { fill: 'none', stroke: 'rgba(214,40,58,.18)', 'stroke-width': 20 });
  const mark = svgEl('path', { fill: 'none', stroke: '#d6283a', 'stroke-width': 22 });
  const mark2 = svgEl('path', { fill: 'none', stroke: '#8f1622', 'stroke-width': 22 });
  const cur = svgEl('circle', { r: 5, fill: '#6b7178' }); // aktueller Gerätewert
  const cur2 = svgEl('circle', { r: 5, fill: '#6b7178' });
  const clip = svgEl('clipPath', { id: `c_${k}` });
  clip.appendChild(svgEl('circle', { cx: 100, cy: 100, r: 62 }));
  const img = svgEl('image', { x: 38, y: 70, width: 124, height: 60, preserveAspectRatio: 'none', 'clip-path': `url(#c_${k})` });
  svg.append(fill, mark, cur, clip, svgEl('circle', { cx: 100, cy: 100, r: 62, fill: '#141414' }), img);
  if (lo) svg.append(mark2, cur2);
  const ang = (v: number) => A0 + SW * Math.max(0, Math.min(1, (v - min) / (max - min)));
  const thumb = (el: SVGElement, a: number) => el.setAttribute('d', arc(Math.max(A0, a - 9), Math.min(A0 + SW, a + 9)));
  const dot = (el: SVGElement, key: NumKey) => {
    const [cx, cy] = pt(ang(base()[key] as number));
    el.setAttribute('cx', String(cx)); el.setAttribute('cy', String(cy));
    el.style.display = pending(key) ? '' : 'none';
  };
  refreshers.push(() => {
    const a = ang(val(k) as number);
    const a0 = lo ? ang(val(lo) as number) : A0;
    fill.setAttribute('d', arc(a0, Math.max(a0 + 0.5, a)));
    thumb(mark, a);
    dot(cur, k);
    if (lo) { thumb(mark2, a0); dot(cur2, lo); }
    const url = wave();
    if (img.getAttribute('href') !== url) img.setAttribute('href', url);
  });
  let drag: NumKey | null = null;
  const valueAt = (e: PointerEvent) => {
    const r = svg.getBoundingClientRect();
    const deg = (Math.atan2(e.clientY - (r.top + r.height / 2), e.clientX - (r.left + r.width / 2)) * 180) / Math.PI;
    let rel = (deg - A0 + 720) % 360;
    if (rel > SW) rel = rel > SW + (360 - SW) / 2 ? 0 : SW;
    return min + (rel / SW) * (max - min);
  };
  const apply = (key: NumKey, v: number) => {
    if (lo && key === k) v = Math.max(v, (val(lo) as number) + GAP);
    if (lo && key === lo) v = Math.min(v, (val(k) as number) - GAP);
    setDraft(key, clamp(key, v) as P[typeof key]);
  };
  svg.addEventListener('pointerdown', (e) => {
    if (!enabled()) return;
    const v = valueAt(e);
    drag = !lo ? k : Math.abs(v - (val(k) as number)) <= Math.abs(v - (val(lo) as number)) ? k : lo;
    svg.setPointerCapture(e.pointerId);
    apply(drag, v);
  });
  svg.addEventListener('pointermove', (e) => { if (drag) apply(drag, valueAt(e)); });
  svg.addEventListener('pointerup', () => { drag = null; });
  svg.addEventListener('pointercancel', () => { drag = null; });
  return svg;
}
function stepper(k: NumKey, label = '', enabled: () => boolean = () => true) {
  const s = SPEC[k]!;
  const step = (d: number) => { if (enabled()) setDraft(k, clamp(k, (val(k) as number) + d * s.step) as P[typeof k]); };
  const minus = btn('−', '', () => step(-1)), plus = btn('+', '', () => step(1));
  // gedrückt halten = schnell verstellen
  for (const [b, d] of [[minus, -1], [plus, 1]] as const) {
    let timer = 0;
    b.addEventListener('pointerdown', () => { timer = window.setTimeout(function rep() { step(d); timer = window.setTimeout(rep, 70); }, 450); });
    for (const ev of ['pointerup', 'pointerleave', 'pointercancel']) b.addEventListener(ev, () => clearTimeout(timer));
  }
  return h('div', { class: 'steps' }, minus, h('span', {}, label), plus);
}
function valueEl(k: NumKey, cls = 'val', show: (v: number) => string = (v) => fmt(k, v)) {
  const el = h('div', { class: cls });
  refreshers.push(() => { el.textContent = show(val(k) as number); el.classList.toggle('pend', pending(k)); });
  return el;
}
function nowEl(keys: NumKey[], show: (b: P) => string) {
  const el = h('div', { class: 'now' });
  refreshers.push(() => { el.textContent = keys.some((k) => pending(k)) ? `aktuell ${show(base())}` : ''; });
  return el;
}
function eye(get: (s: Snapshot) => boolean, cmd: (on: boolean) => Command, title: string) {
  const b = btn('👁', 'sq eye', () => { if (snap) send(cmd(!get(snap))); }, title);
  refreshers.push(() => b.classList.toggle('off', !(snap && get(snap))));
  return b;
}

const hasRate = () => !['VF', 'ASY'].includes(val('rhythm'));
const perfused = () => val('pulse') && rhythmDef(val('rhythm')).organized;

// HF / Rhythmus
const rhythmLabel = h('span');
const rhythmBtn = btn(rhythmLabel, 'rhythmBtn', () => openRhythms(), 'Rhythmus wählen');
rhythmBtn.prepend('♥');
const pulseChip = btn('', 'chip', () => setDraft('pulse', !val('pulse')), 'Puls tastbar / PEA');
refreshers.push(() => {
  rhythmLabel.textContent = rhythmDef(val('rhythm')).label + ' ▾';
  rhythmBtn.style.boxShadow = pending('rhythm') ? 'inset 0 0 0 2px var(--amber)' : '';
  const org = rhythmDef(val('rhythm')).organized;
  pulseChip.textContent = !org ? 'kein Puls' : val('pulse') ? 'Puls tastbar' : 'ohne Puls (PEA)';
  pulseChip.className = `chip ${!org ? '' : val('pulse') ? 'on' : 'warn'}`;
  pulseChip.style.boxShadow = pending('pulse') ? 'inset 0 0 0 2px var(--amber)' : '';
});
const hfTile = h('section', { class: 'tile' },
  h('div', { class: 'head' }, h('div', { class: 'ttl' }, 'HF', h('small', {}, '/min')), h('div', { class: 'vals' }, valueEl('hr', 'val', (v) => (hasRate() ? String(v) : '–')), nowEl(['hr'], (b) => String(b.hr)))),
  h('div', { style: 'display:flex;gap:6px;flex-wrap:wrap;margin-top:6px' }, rhythmBtn, pulseChip),
  h('div', { class: 'dialRow' }, dial('hr', () => waveImage('ecg', current()), hasRate),
    h('div', { class: 'side' }, btn('⇄', 'sq', () => openRhythms(), 'Rhythmus'), eye((s) => s.sensors.ecg4, (on) => ({ t: 'sensors', p: { ecg4: on } }), 'EKG-Kabel angeschlossen'))),
  stepper('hr', '', hasRate),
);
refreshers.push(() => hfTile.classList.toggle('off', !hasRate()));

// Blutdruck
const bpTile = h('section', { class: 'tile' },
  h('div', { class: 'head' }, h('div', { class: 'ttl' }, 'Blutdruck', h('small', {}, 'mmHg (NIBD)')),
    h('div', { class: 'vals' }, valueEl('sys'), valueEl('dia', 'val sub'), nowEl(['sys', 'dia'], (b) => `${b.sys}/${b.dia}`))),
  h('div', { class: 'dialRow' }, dial('sys', () => waveImage('art', current()), () => true, 'dia'), h('div', { class: 'side' }, eye((s) => s.sensors.nibdCuff, (on) => ({ t: 'sensors', p: { nibdCuff: on } }), 'NIBD-Manschette angelegt'))),
  stepper('sys', 'sys'), stepper('dia', 'dia'),
);
// SpO2
const spTile = h('section', { class: 'tile' },
  h('div', { class: 'head' }, h('div', { class: 'ttl' }, 'SpO₂', h('small', {}, '%')), h('div', { class: 'vals' }, valueEl('spo2'), nowEl(['spo2'], (b) => String(b.spo2)))),
  h('div', { class: 'dialRow' }, dial('spo2', () => waveImage('pleth', current())), h('div', { class: 'side' }, eye((s) => s.sensors.spo2, (on) => ({ t: 'sensors', p: { spo2: on } }), 'SpO₂-Sensor angelegt'))),
  stepper('spo2'),
);
refreshers.push(() => { spTile.classList.toggle('off', !perfused()); bpTile.classList.toggle('off', !perfused()); });
// etCO2 / AF
const co2Tile = h('section', { class: 'tile' },
  h('div', { class: 'head' }, h('div', { class: 'ttl' }, 'etCO₂ / AF', h('small', {}, 'mmHg · /min')),
    h('div', { class: 'vals' }, valueEl('etco2'), valueEl('rr', 'val sub'), nowEl(['etco2', 'rr'], (b) => `${b.etco2} · ${b.rr}`))),
  h('div', { class: 'dialRow' }, dial('etco2', () => waveImage('co2', current())), h('div', { class: 'side' }, eye((s) => s.sensors.co2, (on) => ({ t: 'sensors', p: { co2: on } }), 'CO₂-Sensor angeschlossen'))),
  stepper('etco2', 'etCO₂'), stepper('rr', 'AF'),
);

function miniTile(k: NumKey, title: string, show?: () => boolean) {
  const t = h('section', { class: 'tile mini' },
    h('div', { class: 'head' }, h('div', { class: 'ttl', style: 'font-size:15px' }, title, h('small', {}, SPEC[k]!.unit)), h('div', { class: 'vals' }, valueEl(k))),
    stepper(k),
  );
  if (show) refreshers.push(() => { t.style.display = show() ? '' : 'none'; });
  return t;
}
pages.vital = h('div', {},
  h('div', { class: 'grid2' }, hfTile, bpTile, spTile, co2Tile),
  h('div', { class: 'grid4' },
    miniTile('temp1', 'Temperatur'),
    miniTile('perfusionIndex', 'Perfusion'),
    miniTile('vfAmplitudeMv', 'VF-Amplitude', () => val('rhythm') === 'VF'),
    miniTile('pvcPerMin', 'VES', () => val('rhythm') !== 'VF' && val('rhythm') !== 'ASY'),
    miniTile('stElevationMv', 'ST-Hebung'),
  ),
);

// Erweitert
function slideRow(parent: HTMLElement, k: NumKey) {
  const s = SPEC[k]!;
  const inp = h('input', { type: 'range', min: String(s.min), max: String(s.max), step: String(s.step) }) as HTMLInputElement;
  const out = h('output');
  inp.addEventListener('input', () => setDraft(k, clamp(k, Number(inp.value)) as P[typeof k]));
  parent.appendChild(h('div', { class: 'row' }, h('span', {}, `${s.label}${s.unit ? ` (${s.unit})` : ''}`), inp, out));
  refreshers.push(() => { const v = val(k) as number; if (document.activeElement !== inp) inp.value = String(v); out.textContent = fmt(k, v); out.classList.toggle('pend', pending(k)); });
}
function boolRow(parent: HTMLElement, label: string, k: 'pacingMechanicalCapture' | 'implantedPacer' | 'cpr' | 'pulse' | 'co2Obstruction') {
  const inp = h('input', { type: 'checkbox' }) as HTMLInputElement;
  inp.addEventListener('change', () => setDraft(k, inp.checked));
  parent.appendChild(h('label', { class: 'sw' }, label, inp));
  refreshers.push(() => { inp.checked = val(k); });
}
const ext = h('div', {});
ext.appendChild(h('div', { class: 'sectionTitle' }, 'EKG'));
const r1 = h('div', { class: 'rows' });
for (const k of ['vfAmplitudeMv', 'pvcPerMin', 'stElevationMv', 'muscleArtifact', 'motionArtifact'] as NumKey[]) slideRow(r1, k);
ext.appendChild(r1);
ext.appendChild(h('div', { class: 'sectionTitle' }, 'Kreislauf / Reanimation'));
const r2 = h('div', { class: 'rows' });
for (const k of ['perfusionIndex', 'cprRate'] as NumKey[]) slideRow(r2, k);
ext.appendChild(r2);
boolRow(ext, 'Atemwegsobstruktion (Kapnogramm ohne Plateau)', 'co2Obstruction');
ext.appendChild(h('div', { class: 'sectionTitle' }, 'Invasive Drücke (arteriell = RR sys/dia)'));
const rIbp = h('div', { class: 'rows' });
for (const k of ['cvp', 'icp'] as NumKey[]) slideRow(rIbp, k);
ext.appendChild(rIbp);
ext.appendChild(h('div', { class: 'sectionTitle' }, 'Schrittmacher'));
const r3 = h('div', { class: 'rows' });
slideRow(r3, 'pacingThresholdMa');
ext.appendChild(r3);
boolRow(ext, 'Mechanische Capture (Puls bei Stimulation)', 'pacingMechanicalCapture');
boolRow(ext, 'Implantierter Schrittmacher', 'implantedPacer');
ext.appendChild(h('div', { class: 'sectionTitle' }, 'Reaktion auf Schock (sofort wirksam)'));
const outSel = h('select') as HTMLSelectElement;
for (const [v, t] of [['', 'unverändert'], ['SR|1', 'Sinusrhythmus mit Puls (ROSC)'], ['SR|0', 'Sinusrhythmus ohne Puls (PEA)'], ['ASY|0', 'Asystolie'], ['VF|0', 'Kammerflimmern']]) outSel.appendChild(h('option', { value: v }, t));
outSel.addEventListener('change', () => send({ t: 'shockOutcome', v: outSel.value ? { rhythm: outSel.value.split('|')[0] as RhythmId, pulse: outSel.value.split('|')[1] === '1' } : null }));
ext.appendChild(h('div', { class: 'rows' }, h('div', { class: 'row' }, h('span', {}, 'Nach Schock'), outSel)));
refreshers.push(() => { if (snap && document.activeElement !== outSel) outSel.value = snap.shockOutcome ? `${snap.shockOutcome.rhythm}|${snap.shockOutcome.pulse ? 1 : 0}` : ''; });
pages.ext = ext;
main.append(pages.vital, pages.ext);

// ───────────────────────── Rechts: Ereignisse / Sensoren / Gerät / Reanimation ─────────────────────────
const right = h('aside', { id: 'right' });
const rTabs = h('div', { class: 'tabs' });
const rBody = h('div', { id: 'rightBody' });
const rPages: Record<string, HTMLElement> = {};
const rBtns: Record<string, HTMLButtonElement> = {};
const setRTab = (t: string) => { for (const [k, p] of Object.entries(rPages)) p.hidden = k !== t; for (const [k, b] of Object.entries(rBtns)) b.classList.toggle('on', k === t); };
for (const [id, label] of [['ev', 'Ereignisse'], ['sen', 'Sensoren'], ['dev', 'Gerät'], ['pr', 'Ausdrucke']] as const) { rBtns[id] = btn(label, '', () => { setRTab(id); if (id === 'pr') { docsSeen = docs.length; refresh(); } }) as HTMLButtonElement; rTabs.appendChild(rBtns[id]); }
const docBadge = h('span', { class: 'badge' });
rBtns.pr.appendChild(docBadge);

// Ausdrucke: jeder abgerissene Ausdruck des Geräts als Dokument (ansehen, herunterladen)
const docList = h('div', { class: 'feed docs' });
rPages.pr = docList;
let docKey = '';
refreshers.push(() => {
  if (!rPages.pr.hidden) docsSeen = docs.length;
  const n = docs.length - docsSeen;
  docBadge.textContent = n > 0 ? String(n) : '';
  docBadge.style.display = n > 0 ? '' : 'none';
  const key = docs.map((d) => d.id).join('|');
  if (key === docKey) return;
  docKey = key;
  docList.innerHTML = '';
  if (!docs.length) { docList.appendChild(h('div', { class: 'empty' }, 'Noch keine Ausdrucke. Protokoll, Schockprotokoll, R-EKG, Echtzeitausdruck und Screenshots des Geräts erscheinen hier als Dokumente.')); return; }
  for (const d of docs) {
    const row = btn('', 'ev doc', () => openDoc(d));
    row.append(h('time', {}, new Date(d.at).toLocaleTimeString('de-AT')), h('span', {}, h('b', {}, d.title), h('img', { src: d.image, alt: '' })));
    docList.appendChild(row);
  }
});

// Ereignisse
const feed = h('div', { class: 'feed' });
rPages.ev = feed;
let feedKey = '';
refreshers.push(() => {
  const list: FeedItem[] = [...(snap?.events ?? []), ...markers].sort((a, b) => b.at - a.at).slice(0, 80);
  const key = list.map((e) => `${e.at}${e.text}`).join('|');
  if (key === feedKey) return;
  feedKey = key;
  feed.innerHTML = '';
  if (!list.length) { feed.appendChild(h('div', { class: 'empty' }, 'Noch keine Ereignisse. Schocks, Analysen, Alarme und Moduswechsel am Gerät erscheinen hier.')); return; }
  for (const e of list) feed.appendChild(h('div', { class: `ev ${e.level}` }, h('time', {}, new Date(e.at).toLocaleTimeString('de-AT')), h('span', {}, e.text)));
});

// Sensoren
const sw = (parent: HTMLElement, label: string, get: (s: Snapshot) => boolean, cmd: (v: boolean) => Command) => {
  const inp = h('input', { type: 'checkbox' }) as HTMLInputElement;
  inp.addEventListener('change', () => send(cmd(inp.checked)));
  parent.appendChild(h('label', { class: 'sw' }, label, inp));
  refreshers.push(() => { if (snap) inp.checked = get(snap); inp.disabled = !snap; });
};
const seg = (parent: HTMLElement, label: string, opts: [string, string][], get: (s: Snapshot) => string, cmd: (v: string) => Command) => {
  parent.appendChild(h('div', { class: 'segLabel' }, label));
  const box = h('div', { class: 'seg' });
  const bs = opts.map(([v, t]) => { const b = btn(t, '', () => send(cmd(v))); box.appendChild(b); return [v, b] as const; });
  parent.appendChild(box);
  refreshers.push(() => { const cur = snap ? get(snap) : ''; for (const [v, b] of bs) b.classList.toggle('on', v === cur); });
};
const sen = h('div', {});
seg(sen, 'Therapieelektroden', [['none', 'keine'], ['corpatch', 'Klebe-Pads'], ['paddles', 'Paddles']], (s) => s.sensors.pads, (v) => ({ t: 'sensors', p: { pads: v as 'none' } }));
sw(sen, 'Pads angelegt (Hautkontakt)', (s) => s.sensors.padsContact, (v) => ({ t: 'sensors', p: { padsContact: v } }));
sw(sen, 'EKG-Kabel 4-polig', (s) => s.sensors.ecg4, (v) => ({ t: 'sensors', p: { ecg4: v } }));
sw(sen, 'EKG-Kabel 6-polig (V1–V6)', (s) => s.sensors.ecg6, (v) => ({ t: 'sensors', p: { ecg6: v } }));
// Elektroden einzeln: Antippen wechselt gut → schlechter Hautkontakt → lose (IEC-Farben des 4-pol. Kabels)
sen.appendChild(h('div', { class: 'segLabel' }, 'EKG-Elektroden (antippen: gut → schlechter Kontakt → lose)'));
const elGrid = h('div', { class: 'elGrid' });
const EL_COLOR: Record<string, string> = { R: '#d93025', L: '#e8b400', F: '#1e8e3e', N: '#202124' };
for (const e of ['R', 'L', 'F', 'N', 'V1', 'V2', 'V3', 'V4', 'V5', 'V6']) {
  const b = btn(e, 'el', () => {
    if (!snap) return;
    const off = snap.sensors.electrodesOff.filter((x) => x !== e), poor = snap.sensors.electrodesPoor.filter((x) => x !== e);
    const st = snap.sensors.electrodesOff.includes(e) ? 2 : snap.sensors.electrodesPoor.includes(e) ? 1 : 0;
    if (st === 0) poor.push(e); else if (st === 1) off.push(e);
    send({ t: 'sensors', p: { electrodesOff: off, electrodesPoor: poor } });
  }, 'Elektrode ' + e);
  if (EL_COLOR[e]) b.style.setProperty('--dot', EL_COLOR[e]);
  elGrid.appendChild(b);
  refreshers.push(() => {
    const st = !snap ? 0 : snap.sensors.electrodesOff.includes(e) ? 2 : snap.sensors.electrodesPoor.includes(e) ? 1 : 0;
    b.className = `el ${['', 'poor', 'off'][st]}${EL_COLOR[e] ? ' limb' : ''}`;
    b.title = `Elektrode ${e}: ${['gut', 'schlechter Hautkontakt', 'lose'][st]}`;
    (b as HTMLButtonElement).disabled = !snap || (e.startsWith('V') ? !snap.sensors.ecg6 : !snap.sensors.ecg4);
  });
}
sen.appendChild(elGrid);
sw(sen, 'SpO₂-Sensor', (s) => s.sensors.spo2, (v) => ({ t: 'sensors', p: { spo2: v } }));
sw(sen, 'SpO₂: starkes Umgebungslicht', (s) => s.sensors.spo2Light, (v) => ({ t: 'sensors', p: { spo2Light: v } }));
sw(sen, 'CO₂-Sensor', (s) => s.sensors.co2, (v) => ({ t: 'sensors', p: { co2: v } }));
sw(sen, 'NIBD-Manschette angelegt', (s) => s.sensors.nibdCuff, (v) => ({ t: 'sensors', p: { nibdCuff: v } }));
sw(sen, 'Temperatursonde T1', (s) => s.sensors.temp1, (v) => ({ t: 'sensors', p: { temp1: v } }));
sw(sen, 'Temperatursonde T2', (s) => s.sensors.temp2, (v) => ({ t: 'sensors', p: { temp2: v } }));
sw(sen, 'CPR-Sensor', (s) => s.sensors.cprSensor, (v) => ({ t: 'sensors', p: { cprSensor: v } }));
// IBD: Transducer je Kanal und Höhe des Zweiwegeventils über dem Referenzpunkt (GAN S. 151)
sen.appendChild(h('div', { class: 'segLabel' }, 'IBD-Transducer (Messort · Höhe über Referenzpunkt)'));
const IBP_SITES: [string, string][] = [['none', '–'], ['art', 'arteriell'], ['cvp', 'ZVK'], ['icp', 'ICP']];
const HEIGHTS = [-20, -10, 0, 10, 20];
for (const ch of [1, 2, 3, 4]) {
  const box = h('div', { class: 'seg ibpRow' }, h('span', { class: 'ibpCh' }, `P${ch}`));
  const bs = IBP_SITES.map(([v, t]) => {
    const b = btn(t, '', () => { if (!snap) return; const ibp = [...snap.sensors.ibp]; ibp[ch - 1] = v as 'none'; send({ t: 'sensors', p: { ibp } }); });
    box.appendChild(b);
    return [v, b] as const;
  });
  const sel = h('select', { title: `Transducer P${ch}: Höhe über Referenzpunkt (1 cm ≙ 0,74 mmHg)` }, ...HEIGHTS.map((cm) => h('option', { value: String(cm) }, `${cm > 0 ? '+' : ''}${cm} cm`))) as HTMLSelectElement;
  sel.addEventListener('change', () => { if (!snap) return; const hc = [...snap.sensors.ibpHeightCm]; hc[ch - 1] = Number(sel.value); send({ t: 'sensors', p: { ibpHeightCm: hc } }); });
  box.appendChild(sel);
  sen.appendChild(box);
  refreshers.push(() => {
    const cur = snap ? snap.sensors.ibp[ch - 1] : '';
    for (const [v, b] of bs) b.classList.toggle('on', v === cur);
    if (snap && document.activeElement !== sel) sel.value = String(snap.sensors.ibpHeightCm[ch - 1] ?? 0);
    sel.disabled = !snap || cur === 'none';
  });
}
sw(sen, 'IBD: nächste Nullkalibrierung schlägt fehl', (s) => s.sensors.ibpCalFail, (v) => ({ t: 'sensors', p: { ibpCalFail: v } }));
rPages.sen = sen;

// Gerät
const devp = h('div', {});
const links: [string, string][] = [['ir', 'gesteckt'], ['radio', 'Funk'], ['none', 'getrennt']];
seg(devp, 'Patientenbox', links, (s) => s.modules.pbox, (v) => ({ t: 'modules', p: { pbox: v as 'ir' } }));
seg(devp, 'Defibrillator-Modul', links, (s) => s.modules.defi, (v) => ({ t: 'modules', p: { defi: v as 'ir' } }));
sw(devp, 'Netzbetrieb', (s) => s.modules.mains, (v) => ({ t: 'modules', p: { mains: v } }));
sw(devp, 'Druckerpapier eingelegt', (s) => s.paper, (v) => ({ t: 'paper', v }));
seg(devp, 'R-EKG-Interpretation (Lizenz)', [['glasgow', 'Glasgow Full Scale'], ['hes', 'HES Pro']], (s) => s.interp ?? 'glasgow', (v) => ({ t: 'interp', v: v as 'glasgow' }));
const batt = (label: string, k: 'mon' | 'defi') => {
  const inp = h('input', { type: 'range', min: '0', max: '100', step: '1' }) as HTMLInputElement;
  const out = h('output');
  inp.addEventListener('input', () => { out.textContent = `${inp.value} %`; send({ t: 'battery', k, v: Number(inp.value) }); });
  devp.appendChild(h('div', { class: 'rows', style: 'margin-bottom:6px' }, h('div', { class: 'row' }, h('span', {}, label), inp, out)));
  refreshers.push(() => { if (!snap || document.activeElement === inp) return; inp.value = String(snap.modules.batt[k]); out.textContent = `${snap.modules.batt[k]} %`; });
};
batt('Akku Monitor', 'mon');
batt('Akku Defi', 'defi');
rPages.dev = devp;
rBody.append(rPages.ev, rPages.sen, rPages.dev, rPages.pr);

// Reanimation (sofort)
const cprBox = h('div', { class: 'cpr' });
const cprBtns = h('div', { class: 'cprBtns' });
const round = (label: string, sub: string, on: () => void, hot?: () => boolean) => {
  const b = btn('', 'round', on);
  b.append(h('i', {}, label), sub);
  if (hot) refreshers.push(() => b.classList.toggle('hot', hot()));
  cprBtns.appendChild(b);
};
round('HLW', 'Kompression', () => now({ cpr: !base().cpr }), () => base().cpr);
round('VF', 'Kammerflimmern', () => now(full(PRESETS[9].p), PRESETS[9].name));
round('pVT', 'pulslose VT', () => now(full(PRESETS[8].p), PRESETS[8].name));
round('ASY', 'Asystolie', () => now(full(PRESETS[11].p), PRESETS[11].name));
round('PEA', 'PEA', () => now(full(PRESETS[12].p), PRESETS[12].name));
round('ROSC', 'ROSC', () => now(full(PRESETS[13].p), PRESETS[13].name));
const cprOpen = { v: true };
const cprToggle = btn('⌃', 'iconBtn', () => { cprOpen.v = !cprOpen.v; cprBtns.hidden = !cprOpen.v; cprToggle.textContent = cprOpen.v ? '⌃' : '⌄'; });
cprBox.append(h('div', { class: 'colHead' }, h('span', {}, 'Reanimation · wirkt sofort'), cprToggle), cprBtns);
right.append(rTabs, rBody, cprBox);

// ───────────────────────── Fußleiste ─────────────────────────
const bottom = h('footer', { id: 'bottom' });
const clockB = h('b', {}, '00:00:00');
const clockBtn = h('button', { class: 'clock btn', type: 'button', title: 'Szenariozeit starten/stoppen' }, h('small', {}, 'Szenariozeit ▶'), clockB);
clockBtn.addEventListener('click', () => {
  if (clock.running) { clock.acc += Date.now() - clock.startedAt; clock.running = false; }
  else { clock.startedAt = Date.now(); clock.running = true; }
  refresh();
});
const elapsed = () => clock.acc + (clock.running ? Date.now() - clock.startedAt : 0);
const hms = (ms: number) => { const s = Math.floor(ms / 1000); return [Math.floor(s / 3600), Math.floor(s / 60) % 60, s % 60].map((n) => String(n).padStart(2, '0')).join(':'); };
const alarmB = h('b', {}, '–');
const alarmBox = h('div', { class: 'alarmBox' }, h('small', {}, 'Alarm am Gerät'), alarmB);
const markerBtn = btn('', 'btn', () => {
  const n = markers.length + 1;
  markers.push({ at: Date.now(), type: 'marker', text: `Marker ${n}${clock.running || clock.acc ? ` · ${hms(elapsed())}` : ''}`, level: 'marker' });
  setRTab('ev');
  refresh();
}, 'Zeitmarke setzen');
markerBtn.id = 'markerBtn';
markerBtn.append(h('i', {}, '⚑'), 'Marker');
const transIn = h('input', { type: 'range', min: '0', max: '7', step: '1', value: '0' }) as HTMLInputElement;
const STEPS = [0, 5, 10, 20, 30, 60, 90, 120];
const transLbl = h('b', {}, 'Sofort');
transIn.addEventListener('input', () => { transitionS = STEPS[Number(transIn.value)]; transLbl.textContent = transitionS ? (transitionS < 60 ? `${transitionS} s` : `${transitionS / 60} min`.replace('.5', ',5')) : 'Sofort'; });
const trans = h('div', { class: 'trans' }, h('small', {}, 'Übergang'), transIn, transLbl);
const discard = btn('', 'btn', () => { draft = {}; selected = null; refresh(); }, 'Entwurf verwerfen') as HTMLButtonElement;
discard.id = 'discard';
discard.append(h('i', {}, '✕'), 'Verwerfen');
const sendBtn = btn('', 'btn', commit, 'Entwurf an das Gerät senden') as HTMLButtonElement;
sendBtn.id = 'send';
const sendBadge = h('span', { class: 'badge' });
const sendBar = h('div', { class: 'bar' });
const sendLbl = h('span', {}, 'Senden');
sendBtn.append(h('i', {}, '➤'), sendLbl, sendBadge, sendBar);
bottom.append(clockBtn, alarmBox, markerBtn, trans, discard, sendBtn);
refreshers.push(() => {
  clockB.textContent = hms(elapsed());
  (clockBtn.firstChild as HTMLElement).textContent = clock.running ? 'Szenariozeit ■' : 'Szenariozeit ▶';
  alarmB.textContent = snap?.display.alarm ?? '–';
  const n = Object.keys(draft).filter((k) => k !== 'temp2').length;
  sendBtn.disabled = !n || !online();
  discard.disabled = !n;
  sendBadge.textContent = n ? String(n) : '';
  sendBadge.style.display = n ? '' : 'none';
  const tr = snap?.trend;
  sendBar.style.width = tr ? `${100 * (1 - tr.remainingS / Math.max(0.1, tr.durS))}%` : '0';
  sendLbl.textContent = tr && !n ? `Übergang ${Math.ceil(tr.remainingS)} s` : 'Senden';
});

// ───────────────────────── Rhythmus-Auswahl ─────────────────────────
const sheet = h('div', { id: 'sheet', hidden: '' });
const sheetGrid = h('div', { class: 'rgrid' });
sheet.appendChild(h('div', { class: 'box' }, h('h2', {}, h('span', {}, 'Rhythmus wählen'), btn('✕', 'iconBtn', () => { sheet.hidden = true; })), sheetGrid));
sheet.addEventListener('click', (e) => { if (e.target === sheet) sheet.hidden = true; });
function openRhythms() {
  sheetGrid.innerHTML = '';
  for (const r of RHYTHMS) {
    const st = full({ rhythm: r.id, hr: r.defaultHr });
    const c = btn('', `rcard${val('rhythm') === r.id ? ' on' : ''}`, () => {
      setDraft('rhythm', r.id);
      if (r.defaultHr) setDraft('hr', r.defaultHr);
      sheet.hidden = true;
    });
    c.append(h('img', { src: waveImage('ecg', st, 300, 58), alt: '' }), h('b', {}, r.label), h('small', {}, r.defaultHr ? `Standard ${r.defaultHr}/min` : r.organized ? '' : 'ungeordnet · kein Puls'));
    sheetGrid.appendChild(c);
  }
  sheet.hidden = false;
}

// ───────────────────────── Ausdruck-Ansicht ─────────────────────────
const docSheet = h('div', { id: 'docSheet', hidden: '' });
const docTitle = h('span');
const docBody = h('div', { class: 'docBody' });
// Herunterladen als PDF (A4, Originalgröße 1:1), erzeugt beim Antippen
const docSave = h('button', { class: 'btn' }, 'Herunterladen (PDF)') as HTMLButtonElement;
let docCurrent: PrintDoc | null = null;
docSave.addEventListener('click', async () => {
  const d = docCurrent;
  if (!d || docSave.disabled) return;
  docSave.disabled = true;
  docSave.textContent = 'PDF wird erstellt …';
  try {
    const t = new Date(d.at);
    const blob = await paperPdf(d.image, { title: d.title, at: t, paperMm: d.paperMm ?? 106 });
    const stamp = `${t.getFullYear()}${String(t.getMonth() + 1).padStart(2, '0')}${String(t.getDate()).padStart(2, '0')}-${t.toTimeString().slice(0, 8).replace(/:/g, '')}`;
    const url = URL.createObjectURL(blob);
    const a = h('a', { href: url, download: `corpuls3-${d.kind.replace(/[^\wäöüÄÖÜ-]+/g, '_')}-${stamp}.pdf` }) as HTMLAnchorElement;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 60_000);
  } catch (e) {
    console.error('PDF-Erstellung fehlgeschlagen', e);
    alert(`PDF konnte nicht erstellt werden: ${(e as Error).message}`);
  } finally {
    docSave.disabled = false;
    docSave.textContent = 'Herunterladen (PDF)';
  }
});
docSheet.appendChild(h('div', { class: 'box' }, h('h2', {}, docTitle, docSave, btn('✕', 'iconBtn', () => { docSheet.hidden = true; })), docBody));
docSheet.addEventListener('click', (e) => { if (e.target === docSheet) docSheet.hidden = true; });
function openDoc(d: PrintDoc) {
  const t = new Date(d.at);
  docTitle.textContent = `${d.title} · ${t.toLocaleDateString('de-AT')} ${t.toLocaleTimeString('de-AT')}`;
  docBody.innerHTML = '';
  docBody.appendChild(h('img', { src: d.image, alt: d.title }));
  docCurrent = d;
  docSheet.hidden = false;
}

// ───────────────────────── Start ─────────────────────────
// ───────────────────────── iPhone/iPad: Navigation, Seitenleiste, Bildschirm wach ─────────────────────────
/** iPhone: eine Ansicht zur Zeit (Szenarien · Patient · Gerät), per CSS über body[data-view] */
const nav = h('nav', { id: 'nav' });
const navBtns: Record<string, HTMLButtonElement> = {};
function showView(v: 'left' | 'main' | 'right') {
  document.body.dataset.view = v;
  for (const [k, b] of Object.entries(navBtns)) b.classList.toggle('on', k === v);
}
for (const [id, label] of [['left', 'Szenarien'], ['main', 'Patient'], ['right', 'Gerät']] as const) {
  navBtns[id] = btn(label, '', () => showView(id)) as HTMLButtonElement;
  nav.appendChild(navBtns[id]);
}
const navBadge = h('span', { class: 'badge' });
navBtns.main.appendChild(navBadge);
refreshers.push(() => {
  const n = Object.keys(draft).filter((k) => k !== 'temp2').length;
  navBadge.textContent = n ? String(n) : '';
  navBadge.style.display = n ? '' : 'none';
});
/**
 * Kompakte Ansicht (Reiter Szenarien · Patient · Gerät) auf allen Touch-Geräten – auch iPad, selbst wenn Safari
 * die Desktop-Website anfordert – und in schmalen Fenstern. Erzwingen: ?layout=compact bzw. ?layout=desktop
 */
const layoutParam = new URLSearchParams(location.search).get('layout');
const compactQuery = matchMedia('(pointer: coarse), (max-width: 699px), (max-height: 500px)');
const applyLayout = () => document.body.classList.toggle('compact', layoutParam === 'compact' || (layoutParam !== 'desktop' && (compactQuery.matches || navigator.maxTouchPoints > 1)));
compactQuery.addEventListener('change', applyLayout);
applyLayout();
const phone = () => document.body.classList.contains('compact');
/** nach Auswahl eines Zustands: Seitenleiste schließen bzw. auf dem iPhone den Entwurf zeigen */
function afterPick() {
  document.body.classList.remove('drawer');
  if (phone()) showView('main');
}
const scrim = h('div', { id: 'scrim' });
scrim.addEventListener('click', () => document.body.classList.remove('drawer'));
showView('main');

/** Bildschirm während der Übung nicht abdunkeln (Screen Wake Lock, iOS ab 16.4) */
type WakeLock = { request: (t: 'screen') => Promise<{ release: () => Promise<void> }> };
let wakeHeld = false;
const keepAwake = async () => {
  const wl = (navigator as unknown as { wakeLock?: WakeLock }).wakeLock;
  if (!wl || wakeHeld || document.visibilityState !== 'visible') return;
  try {
    const lock = await wl.request('screen');
    wakeHeld = true;
    (lock as unknown as EventTarget).addEventListener?.('release', () => { wakeHeld = false; });
  } catch { /* nicht erlaubt (z. B. Energiesparmodus) */ }
};
document.addEventListener('pointerdown', () => void keepAwake(), { passive: true });
document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') { wakeHeld = false; void keepAwake(); } });

document.body.append(top, nav, left, main, right, bottom, sheet, docSheet, scrim);
setTab('vital');
setRTab('ev');
buildCards();
setInterval(refresh, 1000);
