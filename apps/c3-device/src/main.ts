import { ControlId, DEFAULT_PATIENT, InputSource, RHYTHMS, RhythmId, Simulator } from '@resqsim/sim-core';
import { FONTS } from './assets/fonts';
import { AudioEngine } from './audio';
import { buildFront, displayRect } from './front';
import { ScreenRenderer } from './render';

const sim = new Simulator();
const dev = sim.device;
const audio = new AudioEngine();
const now = () => performance.now();

const svg = document.getElementById('front') as unknown as SVGSVGElement;
const screen = document.getElementById('screen') as HTMLCanvasElement;
const renderer = new ScreenRenderer(screen, () => dev);
let displayOnly = new URLSearchParams(location.search).get('variant') === '2';

// ───────── Schriften (DejaVu, eingebettet → offline und auf allen Geräten gleich) ─────────
async function loadFonts() {
  for (const f of FONTS) {
    const bin = Uint8Array.from(atob(f.data), (c) => c.charCodeAt(0));
    const face = new FontFace(f.family, bin, { weight: f.weight });
    await face.load();
    (document.fonts as unknown as { add(f: FontFace): void }).add(face);
  }
}

// ───────── Front und Displayposition ─────────
function layout() {
  buildFront(svg, displayOnly);
  requestAnimationFrame(() => {
    const r = displayRect(svg, displayOnly);
    const st = { left: `${r.left}px`, top: `${r.top}px`, width: `${r.width}px`, height: `${r.height}px` };
    Object.assign(screen.style, st);
    const ov = document.getElementById('refOverlay');
    if (ov) Object.assign(ov.style, st);
  });
  bindFront();
}
window.addEventListener('resize', layout);

const down = (control: ControlId, source: InputSource) => { audio.unlock(); sim.feed({ kind: 'down', control, t: now(), source }); };
const up = (control: ControlId, source: InputSource) => sim.feed({ kind: 'up', control, t: now(), source });
let rot = 0;
function rotate(delta: number, source: InputSource) {
  audio.unlock();
  sim.feed({ kind: 'rotate', delta, t: now(), source });
  rot += delta * 15;
  svg.querySelector('#wheelDot')?.setAttribute('transform', `rotate(${rot} 261 131)`);
}

function bindFront() {
  svg.querySelectorAll<SVGGElement>('.key').forEach((g) => {
    const c = g.dataset.control as ControlId;
    if (c === 'ENC') return;
    g.addEventListener('pointerdown', (e) => {
      e.preventDefault();
      g.setPointerCapture(e.pointerId);
      g.classList.add('down');
      down(c, e.pointerType === 'touch' ? 'touch' : 'mouse');
    });
    const release = (e: PointerEvent) => {
      if (!g.classList.contains('down')) return;
      g.classList.remove('down');
      up(c, e.pointerType === 'touch' ? 'touch' : 'mouse');
    };
    g.addEventListener('pointerup', release);
    g.addEventListener('pointercancel', release);
  });
  const wheel = svg.querySelector('#wheel') as SVGGElement | null;
  if (!wheel) return;
  let acc = 0;
  wheel.addEventListener('wheel', (e) => {
    e.preventDefault();
    acc += e.deltaY;
    while (Math.abs(acc) >= 60) { const d = Math.sign(acc); acc -= d * 60; rotate(d, 'mouse'); }
  }, { passive: false });
  // Touch/Maus: kreisförmig um den Mittelpunkt ziehen = drehen; Tippen ohne Drehen = drücken
  let lastAng: number | null = null;
  let moved = false;
  const center = () => {
    const r = wheel.getBoundingClientRect();
    return { x: r.left + r.width / 2, y: r.top + r.height / 2 };
  };
  wheel.addEventListener('pointerdown', (e) => {
    e.preventDefault();
    wheel.setPointerCapture(e.pointerId);
    const c = center();
    lastAng = Math.atan2(e.clientY - c.y, e.clientX - c.x);
    moved = false;
  });
  wheel.addEventListener('pointermove', (e) => {
    if (lastAng === null) return;
    const c = center();
    const a = Math.atan2(e.clientY - c.y, e.clientX - c.x);
    let da = a - lastAng;
    if (da > Math.PI) da -= 2 * Math.PI;
    if (da < -Math.PI) da += 2 * Math.PI;
    const step = Math.PI / 10; // 20 Rasten/Umdrehung (ANNAHME, V-ENC-01)
    if (Math.abs(da) >= step) { rotate(Math.sign(da), e.pointerType === 'touch' ? 'touch' : 'mouse'); lastAng = a; moved = true; }
  });
  wheel.addEventListener('pointerup', (e) => {
    if (!moved && lastAng !== null) {
      const src: InputSource = e.pointerType === 'touch' ? 'touch' : 'mouse';
      down('ENC', src);
      up('ENC', src);
    }
    lastAng = null;
  });
}

// ───────── Tastatur (Entwicklung) ─────────
const KEYMAP: Record<string, ControlId> = {
  o: 'POWER', x: 'ALARM', v: 'EVENT', a: 'AED', n: 'ANALYSE', u: 'MANUAL', l: 'CHARGE', s: 'SHOCK',
  m: 'MONITOR', p: 'PACER', e: 'EINSATZ', d: 'PRINT', backspace: 'BACK', h: 'HOME', escape: 'HOME', enter: 'ENC', ' ': 'ENC',
  '1': 'SK1', '2': 'SK2', '3': 'SK3', '4': 'SK4', '5': 'SK5', '6': 'SK6', '7': 'SK7',
};
window.addEventListener('keydown', (e) => {
  const tag = (e.target as HTMLElement).tagName;
  if (tag === 'INPUT' || tag === 'SELECT') return;
  const k = e.key.toLowerCase();
  if (k === 'arrowright' || k === 'arrowdown') { e.preventDefault(); return rotate(1, 'keyboard'); }
  if (k === 'arrowleft' || k === 'arrowup') { e.preventDefault(); return rotate(-1, 'keyboard'); }
  const c = KEYMAP[k];
  if (c) { e.preventDefault(); down(c, 'keyboard'); }
});
window.addEventListener('keyup', (e) => {
  const c = KEYMAP[e.key.toLowerCase()];
  if (c) up(c, 'keyboard');
});

// ───────── Instruktor-/Testoberfläche (getrennt von der Geräteoberfläche) ─────────
const devEl = document.getElementById('dev')!;
function h<K extends keyof HTMLElementTagNameMap>(tag: K, attrs: Record<string, string> = {}, ...kids: (Node | string)[]) {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs)) el.setAttribute(k, v);
  el.append(...kids);
  return el;
}
function section(title: string) {
  const s = h('details', { open: '' }, h('summary', {}, title));
  devEl.appendChild(s);
  return s;
}
function slider(parent: HTMLElement, label: string, min: number, max: number, step: number, get: () => number, set: (v: number) => void) {
  const inp = h('input', { type: 'range', min: String(min), max: String(max), step: String(step), value: String(get()) }) as HTMLInputElement;
  const out = h('output', {}, String(get()));
  inp.addEventListener('input', () => { set(Number(inp.value)); out.textContent = inp.value; });
  parent.appendChild(h('label', {}, h('span', {}, label), inp, out));
  return () => { inp.value = String(get()); out.textContent = String(get()); };
}
function check(parent: HTMLElement, label: string, get: () => boolean, set: (v: boolean) => void) {
  const inp = h('input', { type: 'checkbox' }) as HTMLInputElement;
  inp.checked = get();
  inp.addEventListener('change', () => set(inp.checked));
  parent.appendChild(h('label', { class: 'chk' }, inp, label));
  return () => { inp.checked = get(); };
}
function select(parent: HTMLElement, label: string, opts: [string, string][], get: () => string, set: (v: string) => void) {
  const sel = h('select') as HTMLSelectElement;
  for (const [v, t] of opts) sel.appendChild(h('option', { value: v }, t));
  sel.value = get();
  sel.addEventListener('change', () => set(sel.value));
  parent.appendChild(h('label', {}, h('span', {}, label), sel));
  return () => { sel.value = get(); };
}

const refreshers: (() => void)[] = [];
const P = dev.physio;
const setP = (p: Partial<typeof P.state>) => P.set(p, now() / 1000);

const pat = section('Patient (Szenario)');
refreshers.push(select(pat, 'Rhythmus', RHYTHMS.map((r) => [r.id, r.label]), () => P.state.rhythm, (v) => { setP({ rhythm: v as RhythmId }); refreshAll(); }));
refreshers.push(check(pat, 'Puls tastbar (aus = PEA bei organisiertem Rhythmus)', () => P.state.pulse, (v) => setP({ pulse: v })));
refreshers.push(slider(pat, 'Frequenz', 20, 250, 1, () => P.state.hr, (v) => setP({ hr: v })));
refreshers.push(slider(pat, 'VF-Amplitude mV', 0.05, 1.2, 0.05, () => P.state.vfAmplitudeMv, (v) => setP({ vfAmplitudeMv: v })));
refreshers.push(slider(pat, 'VES/min', 0, 20, 1, () => P.state.pvcPerMin, (v) => setP({ pvcPerMin: v })));
refreshers.push(slider(pat, 'ST-Hebung mV', 0, 0.4, 0.05, () => P.state.stElevationMv, (v) => setP({ stElevationMv: v })));
refreshers.push(slider(pat, 'SpO2 %', 50, 100, 1, () => P.state.spo2, (v) => setP({ spo2: v })));
refreshers.push(slider(pat, 'Perfusion PI', 0.2, 10, 0.1, () => P.state.perfusionIndex, (v) => setP({ perfusionIndex: v })));
refreshers.push(slider(pat, 'etCO2 mmHg', 0, 80, 1, () => P.state.etco2, (v) => setP({ etco2: v })));
refreshers.push(slider(pat, 'AF 1/min', 0, 40, 1, () => P.state.rr, (v) => setP({ rr: v })));
refreshers.push(slider(pat, 'RR sys', 40, 260, 1, () => P.state.sys, (v) => setP({ sys: v })));
refreshers.push(slider(pat, 'RR dia', 20, 150, 1, () => P.state.dia, (v) => setP({ dia: v })));
refreshers.push(slider(pat, 'Temp °C', 30, 42, 0.1, () => P.state.temp1, (v) => setP({ temp1: v, temp2: v - 0.2 })));
refreshers.push(slider(pat, 'Muskelartefakt', 0, 1, 0.1, () => P.state.muscleArtifact, (v) => setP({ muscleArtifact: v })));
refreshers.push(slider(pat, 'Bewegungsartefakt', 0, 1, 0.1, () => P.state.motionArtifact, (v) => setP({ motionArtifact: v })));
refreshers.push(check(pat, 'Thoraxkompressionen (CPR)', () => P.state.cpr, (v) => setP({ cpr: v })));
refreshers.push(slider(pat, 'Pacing-Schwelle mA', 10, 150, 5, () => P.state.pacingThresholdMa, (v) => setP({ pacingThresholdMa: v })));
refreshers.push(check(pat, 'Mechanische Capture', () => P.state.pacingMechanicalCapture, (v) => setP({ pacingMechanicalCapture: v })));
const outcomes: [string, string][] = [['', 'unverändert'], ['SR|1', 'Sinusrhythmus mit Puls'], ['SR|0', 'Sinusrhythmus ohne Puls (PEA)'], ['ASY|0', 'Asystolie'], ['VF|0', 'Kammerflimmern']];
refreshers.push(select(pat, 'Nach Schock', outcomes, () => (dev.shockOutcome ? `${dev.shockOutcome.rhythm}|${dev.shockOutcome.pulse ? 1 : 0}` : ''), (v) => {
  dev.shockOutcome = v ? { rhythm: v.split('|')[0] as RhythmId, pulse: v.split('|')[1] === '1' } : null;
}));
pat.appendChild(h('button', {}, 'Patient zurücksetzen'));
pat.lastElementChild!.addEventListener('click', () => { P.set({ ...DEFAULT_PATIENT }, now() / 1000); refreshAll(); });

const sen = section('Sensoren / Kabel');
const S = dev.monitor;
const setS = (p: Partial<typeof S.sensors>) => S.setSensors(p, now() / 1000);
refreshers.push(check(sen, 'EKG 4-polig', () => S.sensors.ecg4, (v) => setS({ ecg4: v })));
refreshers.push(check(sen, 'Elektrode RA lose', () => S.sensors.electrodesOff.includes('RA'), (v) => setS({ electrodesOff: v ? ['RA'] : [] })));
refreshers.push(check(sen, 'EKG 6-polig (V1–V6)', () => S.sensors.ecg6, (v) => setS({ ecg6: v })));
refreshers.push(select(sen, 'Therapieelektroden', [['none', 'keine'], ['corpatch', 'corPatch'], ['paddles', 'Schockpaddles']], () => S.sensors.pads, (v) => setS({ pads: v as 'none' })));
refreshers.push(check(sen, 'Pad-Hautkontakt OK', () => S.sensors.padsContact, (v) => setS({ padsContact: v })));
refreshers.push(check(sen, 'SpO2-Sensor', () => S.sensors.spo2, (v) => setS({ spo2: v })));
refreshers.push(check(sen, 'CO2-Sensor', () => S.sensors.co2, (v) => setS({ co2: v })));
refreshers.push(check(sen, 'NIBD-Manschette', () => S.sensors.nibdCuff, (v) => setS({ nibdCuff: v })));
refreshers.push(check(sen, 'Temperatur T1/T2', () => S.sensors.temp1, (v) => setS({ temp1: v, temp2: v })));

const mod = section('Module / Gerät');
const M = () => dev.s.modules;
refreshers.push(select(mod, 'P-Box', [['ir', 'mechanisch (IR)'], ['radio', 'Funk'], ['none', 'keine Verbindung']], () => M().pbox, (v) => dev.setModules({ pbox: v as 'ir' }, now())));
refreshers.push(select(mod, 'Defibrillator', [['ir', 'mechanisch (IR)'], ['radio', 'Funk'], ['none', 'keine Verbindung']], () => M().defi, (v) => dev.setModules({ defi: v as 'ir' }, now())));
refreshers.push(slider(mod, 'Akku Monitor %', 0, 100, 1, () => M().batt.mon, (v) => { M().batt.mon = v; }));
refreshers.push(slider(mod, 'Akku Defi %', 0, 100, 1, () => M().batt.defi, (v) => { M().batt.defi = v; }));
refreshers.push(check(mod, 'Netzbetrieb', () => M().mains, (v) => { M().mains = v; }));
refreshers.push(check(mod, 'Druckerpapier vorhanden', () => dev.s.printer.paper, (v) => { dev.s.printer.paper = v; }));
refreshers.push(check(mod, 'Ton an', () => audio.enabled, (v) => { audio.enabled = v; }));
refreshers.push(select(mod, 'Darstellung', [['1', 'Variante 1 – virtuelle Front'], ['2', 'Variante 2 – nur Display']], () => (displayOnly ? '2' : '1'), (v) => { displayOnly = v === '2'; layout(); }));

const ref = section('Referenzvergleich');
ref.appendChild(h('p', { class: 'note' }, 'Original-Screenshot (640×480, z. B. aus der GAN) laden und halbtransparent über das Display legen.'));
const file = h('input', { type: 'file', accept: 'image/*' }) as HTMLInputElement;
const overlayImg = h('img', { id: 'refOverlay' }) as HTMLImageElement;
document.getElementById('deviceWrap')!.appendChild(overlayImg);
file.addEventListener('change', () => { const f = file.files?.[0]; if (f) overlayImg.src = URL.createObjectURL(f); });
ref.appendChild(file);
slider(ref, 'Deckkraft', 0, 1, 0.05, () => 0.5, (v) => { overlayImg.style.opacity = String(v); });
ref.appendChild(h('button', {}, 'Display als PNG speichern'));
ref.lastElementChild!.addEventListener('click', () => {
  const a = h('a', { download: `c3sim-${Date.now()}.png`, href: screen.toDataURL('image/png') });
  a.click();
});

const keys = section('Tastatur');
keys.appendChild(h('table', {}, ...[['O', 'Ein/Aus (≥ 8 s Notaus)'], ['A / N', 'AED / Analyse'], ['U / L / S', 'Manuell / Laden / Schock (halten)'], ['M / P', 'Monitor (lang: Farben) / Pacer'], ['X / V', 'Alarm (lang: Alarm AUS) / Ereignis (lang: Liste)'], ['E / D', 'Einsatz (lang: Übersicht) / Drucken (lang: Screenshot)'], ['← → / Mausrad', 'Drehrad drehen'], ['Enter / Leertaste', 'Drehrad drücken'], ['Backspace / H', 'Zurück / Home (lang: Sperre)'], ['1 … 7', 'Softkeys']].map(([k, d]) => h('tr', {}, h('td', {}, h('kbd', {}, k)), h('td', {}, d)))));

const prn = section('Virtueller Drucker');
const prnList = h('div', { class: 'log' });
prn.appendChild(prnList);
const logSec = section('Ereignisprotokoll');
const logEl = h('div', { class: 'log' });
logSec.appendChild(logEl);
dev.log.onEvent((e) => {
  const line = h('div', {}, `${(e.t / 1000).toFixed(1).padStart(7)}s  ${e.type}${e.data ? ' ' + JSON.stringify(e.data) : ''}`);
  logEl.prepend(line);
  while (logEl.childElementCount > 300) logEl.lastElementChild!.remove();
  if (e.type === 'print') {
    prnList.prepend(h('div', {}, `${new Date().toLocaleTimeString()}  ${String(e.data?.kind)}  ${String(e.data?.detail ?? '')}`));
  }
});
function refreshAll() { refreshers.forEach((r) => r()); }

// ───────── Hauptschleife ─────────
let lastLed = '';
function frame() {
  const t = now();
  sim.tick(t);
  for (const c of dev.cues.splice(0)) audio.play(c);
  renderer.draw(t);
  // Drehrad-Alarmleuchte und Status-LED (GAN S. 30, Tab. A-12)
  const top = dev.alarms.topActive();
  let led = 'none';
  if (top && dev.s.power === 'on') {
    const hz = top.priority === 'high' ? 2 : top.priority === 'medium' ? 0.5 : 0;
    const on = hz === 0 || (t / 1000 * hz) % 1 < 0.4;
    led = on ? (top.priority === 'high' ? '#ff1010' : top.priority === 'medium' ? '#ffd000' : '#30e0e0') : 'none';
  }
  if (led !== lastLed) {
    lastLed = led;
    const ring = svg.querySelector('#wheelRing');
    ring?.setAttribute('fill', led === 'none' ? '#222' : led);
  }
  svg.querySelector('#ledState')?.setAttribute('fill', dev.s.power !== 'off' ? '#2bd14a' : '#333');
  svg.querySelector('#ledPower')?.setAttribute('fill', dev.s.modules.mains ? '#2bd14a' : '#333');
  requestAnimationFrame(frame);
}

(window as unknown as { __sim: Simulator }).__sim = sim; // für automatisierte Tests
loadFonts().finally(() => {
  layout();
  requestAnimationFrame(frame);
});
