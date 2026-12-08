import { ControlId, DEMO_VITALS, DemoVitals, InputSource, Simulator } from '@resqsim/sim-core';
import { buildFront, displayRect } from './front';
import { ScreenRenderer } from './render';

const sim = new Simulator();
const vitals: DemoVitals = { ...DEMO_VITALS };
const now = () => performance.now();

const svg = document.getElementById('front') as unknown as SVGSVGElement;
const screen = document.getElementById('screen') as HTMLCanvasElement;
const renderer = new ScreenRenderer(screen, () => vitals);
let displayOnly = false;

// ───────── Gerätefront und Displayposition ─────────
function layout() {
  buildFront(svg, displayOnly);
  svg.style.width = displayOnly ? 'min(92vw, 760px)' : '';
  requestAnimationFrame(() => {
    const r = displayRect(svg, displayOnly);
    Object.assign(screen.style, { left: `${r.left}px`, top: `${r.top}px`, width: `${r.width}px`, height: `${r.height}px` });
  });
  bindFront();
}
window.addEventListener('resize', layout);

// ───────── Eingaben: Maus/Touch auf der Front ─────────
const down = (control: ControlId, source: InputSource) => sim.feed({ kind: 'down', control, t: now(), source });
const up = (control: ControlId, source: InputSource) => sim.feed({ kind: 'up', control, t: now(), source });

function bindFront() {
  svg.querySelectorAll<SVGGElement>('.key').forEach((g) => {
    const c = g.dataset.control as ControlId;
    if (c === 'ENC') return; // Drehrad wird unten gesondert behandelt (Drehen vs. Drücken)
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
  // Drehrad: Mausrad über dem Rad oder Wischen (vertikal) über das Rad
  const wheel = svg.querySelector('#wheel');
  if (!wheel) return;
  let acc = 0;
  wheel.addEventListener('wheel', (e) => {
    e.preventDefault();
    acc += (e as WheelEvent).deltaY;
    while (Math.abs(acc) >= 60) { const d = Math.sign(acc); acc -= d * 60; rotate(d, 'mouse'); }
  }, { passive: false });
  let lastY: number | null = null;
  let moved = false;
  wheel.addEventListener('pointerdown', (e) => {
    e.preventDefault();
    (wheel as Element).setPointerCapture((e as PointerEvent).pointerId);
    lastY = (e as PointerEvent).clientY;
    moved = false;
  });
  wheel.addEventListener('pointermove', (e) => {
    if (lastY === null) return;
    const dy = (e as PointerEvent).clientY - lastY;
    if (Math.abs(dy) >= 14) {
      rotate(dy > 0 ? 1 : -1, 'touch');
      lastY = (e as PointerEvent).clientY;
      moved = true;
    }
  });
  wheel.addEventListener('pointerup', (e) => {
    // Nur Tippen ohne Wischen gilt als Drücken des Rads
    if (!moved && lastY !== null) {
      const src: InputSource = (e as PointerEvent).pointerType === 'touch' ? 'touch' : 'mouse';
      down('ENC', src);
      up('ENC', src);
    }
    lastY = null;
  });
}
function rotate(delta: number, source: InputSource) {
  sim.feed({ kind: 'rotate', delta, t: now(), source });
  const dot = svg.querySelector('#wheelDot');
  if (dot) { rot += delta * 15; dot.setAttribute('transform', `rotate(${rot} 261 131)`); }
}
let rot = 0;

// ───────── Tastatur (Entwicklung) ─────────
const KEYMAP: Record<string, ControlId> = {
  o: 'POWER', x: 'ALARM', v: 'EVENT', a: 'AED', n: 'ANALYSE', u: 'MANUAL', l: 'CHARGE', s: 'SHOCK',
  m: 'MONITOR', p: 'PACER', e: 'EINSATZ', d: 'PRINT', backspace: 'BACK', h: 'HOME', escape: 'HOME', enter: 'ENC',
  '1': 'SK1', '2': 'SK2', '3': 'SK3', '4': 'SK4', '5': 'SK5', '6': 'SK6', '7': 'SK7',
};
window.addEventListener('keydown', (e) => {
  if ((e.target as HTMLElement).tagName === 'INPUT') return;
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

// ───────── Entwicklungsoberfläche ─────────
const vitalsEl = document.getElementById('vitals')!;
([['hr', 'HF (1/min)', 20, 220], ['spo2', 'SpO2 (%)', 50, 100], ['etco2', 'etCO2 (mmHg)', 0, 60], ['rr', 'AF (1/min)', 0, 40]] as const).forEach(([k, label, min, max]) => {
  const l = document.createElement('label');
  l.innerHTML = `<span>${label}</span><input type="range" min="${min}" max="${max}" value="${vitals[k]}"><output>${vitals[k]}</output>`;
  const inp = l.querySelector('input')!;
  const out = l.querySelector('output')!;
  inp.addEventListener('input', () => { vitals[k] = Number(inp.value); out.textContent = inp.value; });
  vitalsEl.appendChild(l);
});
(document.getElementById('variant') as HTMLSelectElement).addEventListener('change', (e) => {
  displayOnly = (e.target as HTMLSelectElement).value === '2';
  layout();
});
document.getElementById('keys')!.innerHTML =
  '<tr><td colspan=2><b>Tastatur</b> (Maus/Touch auf der Front geht auch)</td></tr>' +
  [['O', 'Ein/Aus (≥ 8 s: Notaus)'], ['A / N', 'AED / Analyse'], ['U / L', 'Manuell / Laden'], ['S (halten)', 'Schock'], ['M / P', 'Monitor (lang: invertieren) / Pacer'],
   ['X / V', 'Alarm (lang: Alarm AUS) / Ereignis'], ['E / D', 'Einsatz / Drucken'], ['← → oder Mausrad', 'Drehrad drehen'], ['Enter', 'Drehrad drücken'],
   ['Backspace / H', 'Zurück / Home'], ['1 … 7', 'Softkeys']]
    .map(([k, d]) => `<tr><td><kbd>${k}</kbd></td><td>${d}</td></tr>`).join('');
const logEl = document.getElementById('log')!;
sim.device.log.onEvent((e) => {
  const line = document.createElement('div');
  line.textContent = `${(e.t / 1000).toFixed(1).padStart(7)}s  ${e.type}${e.data ? ' ' + JSON.stringify(e.data) : ''}`;
  logEl.prepend(line);
});

// ───────── Hauptschleife: Simulation zeitbasiert, Darstellung pro Frame ─────────
function frame() {
  const t = now();
  sim.tick(t);
  const v = sim.device.view(t);
  renderer.draw(v, t);
  const ledState = svg.querySelector('#ledState');
  ledState?.setAttribute('fill', v.power === 'on' ? '#2bd14a' : '#333');
  requestAnimationFrame(frame);
}
layout();
requestAnimationFrame(frame);
