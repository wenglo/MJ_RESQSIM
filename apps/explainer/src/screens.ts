// Everything shown on displays and floating read-outs, drawn on canvases. The curves come from the real simulation core.
import * as THREE from 'three';
import { Physiology } from '../../../packages/sim-core/src/physio';

export type G = CanvasRenderingContext2D;
const FONT = '"Instrument Sans Variable", "Segoe UI", system-ui, sans-serif';
export const C = { ecg: '#5fe08a', spo2: '#62d3f5', co2: '#f3d774', nibd: '#f2f2f0', ink: '#eceae6', dim: '#a3a19c', accent: '#ff9a5c', ok: '#6fd99a', bad: '#ff6b60', panel: '#1b1d21' };

export class Screen {
  readonly g: G;
  readonly texture: THREE.CanvasTexture;
  private last = -1;
  constructor(readonly w: number, readonly h: number, private paint: (g: G, w: number, h: number) => void) {
    const c = document.createElement('canvas');
    c.width = w; c.height = h;
    this.g = c.getContext('2d', { willReadFrequently: true })!; // drawn in main memory: the upload to the texture is what costs time
    this.texture = new THREE.CanvasTexture(c);
    this.texture.colorSpace = THREE.SRGBColorSpace;
    this.texture.anisotropy = 8;
    this.texture.generateMipmaps = true;
    this.texture.minFilter = THREE.LinearMipmapLinearFilter;
  }
  /** redraws at most fps times a second */
  draw(now: number, fps = 30) {
    if (now >= this.last && now - this.last < 1 / fps) return;
    this.last = now;
    this.g.save(); this.paint(this.g, this.w, this.h); this.g.restore();
    this.texture.needsUpdate = true;
  }
}

export function text(g: G, s: string, x: number, y: number, size: number, color: string = C.ink, weight = 500, align: CanvasTextAlign = 'left') {
  g.font = `${weight} ${size}px ${FONT}`; g.fillStyle = color; g.textAlign = align; g.textBaseline = 'alphabetic'; g.fillText(s, x, y);
}
export function plate(g: G, x: number, y: number, w: number, h: number, r: number, fill: string, stroke?: string, lw = 2) {
  g.beginPath(); g.roundRect(x, y, w, h, r); g.fillStyle = fill; g.fill();
  if (stroke) { g.strokeStyle = stroke; g.lineWidth = lw; g.stroke(); }
}
const clamp = (v: number, a = 0, b = 1) => Math.min(b, Math.max(a, v));
export const ease = (v: number) => { const t = clamp(v); return t * t * (3 - 2 * t); };

/** One patient for all displays, on its own clock */
export class Patient {
  readonly phys = new Physiology();
  t = 6;
  constructor() { this.phys.advance(this.t); }
  step(dt: number) { this.t += dt; this.phys.advance(this.t); }
  value(kind: 'ecg' | 'pleth' | 'co2', t: number) {
    return kind === 'ecg' ? this.phys.ecg('II', t) / 1.3 : kind === 'pleth' ? this.phys.pleth(t) / 1.2 : this.phys.co2(t) / 50;
  }
  get hr() { return this.phys.state.rhythm === 'ASY' ? 0 : this.phys.detectedRate(this.t); }
}

/** Sweeping curve: new samples overwrite old ones behind a small gap, as on a real monitor */
export class Sweep {
  private y: Float32Array; private head = 0; private lastT: number;
  constructor(private p: Patient, private kind: 'ecg' | 'pleth' | 'co2', private n = 420, private seconds = 5.6) {
    this.y = new Float32Array(n); this.lastT = p.t - seconds; this.run();
  }
  run() {
    const dt = this.seconds / this.n;
    if (this.p.t - this.lastT > this.seconds) this.lastT = this.p.t - this.seconds;
    while (this.lastT + dt <= this.p.t) { this.lastT += dt; this.head = (this.head + 1) % this.n; this.y[this.head] = this.p.value(this.kind, this.lastT); }
  }
  draw(g: G, x: number, y: number, w: number, h: number, color: string, lw = 3) {
    this.run();
    g.strokeStyle = color; g.lineWidth = lw; g.lineJoin = 'round'; g.beginPath();
    let pen = false;
    for (let i = 0; i < this.n; i++) {
      const gap = (i - this.head + this.n) % this.n;
      if (gap > 0 && gap < this.n * 0.035) { pen = false; continue; }
      const px = x + (i / (this.n - 1)) * w, py = y + h - clamp(this.y[i], -0.4, 1.3) * h;
      if (pen) g.lineTo(px, py); else g.moveTo(px, py);
      pen = true;
    }
    g.stroke();
  }
}

// ───────────── patient monitor ─────────────
export interface MonitorView { banner: string; press: number; dial: number; mark: number }
export function monitorScreen(p: Patient, view: MonitorView) {
  const ecg = new Sweep(p, 'ecg'), pleth = new Sweep(p, 'pleth'), co2 = new Sweep(p, 'co2', 420, 11.2);
  return new Screen(1280, 900, (g) => {
    g.fillStyle = '#1a1c1f'; g.fillRect(0, 0, 1280, 900);
    // display
    plate(g, 36, 36, 916, 690, 14, '#020303', '#33363b', 3);
    g.save(); g.beginPath(); g.roundRect(38, 38, 912, 686, 12); g.clip();
    text(g, 'Erwachsen', 60, 80, 26, C.dim); text(g, 'Übung', 906, 80, 26, C.dim, 500, 'right');
    const beat = p.phys.lastQrs(p.t), on = beat && p.t - beat.t < 0.14, perf = p.phys.perfusing();
    text(g, 'II', 60, 138, 26, C.ecg, 600); ecg.draw(g, 60, 150, 840, 130, C.ecg, 4);
    text(g, 'SpO₂', 60, 330, 26, C.spo2, 600); pleth.draw(g, 60, 340, 840, 92, C.spo2, 4);
    text(g, 'CO₂', 60, 470, 26, C.co2, 600); co2.draw(g, 60, 482, 840, 62, C.co2, 4);
    const vf = p.phys.state.rhythm === 'VF', hr = p.hr;
    const cell = (x: number, label: string, v: string, unit: string, color: string) => { text(g, label, x, 612, 24, color, 600); text(g, unit, x + 8, 706, 22, C.dim); text(g, v, x, 682, 72, color, 600); };
    cell(60, on ? 'HF ♥' : 'HF', vf ? '– –' : hr === null ? '– –' : String(hr), '/min', C.ecg);
    cell(262, 'SpO₂', perf ? String(p.phys.state.spo2) : '– –', '%', C.spo2);
    cell(446, 'CO₂', String(Math.round(p.phys.etco2())), 'mmHg', C.co2);
    cell(622, 'NIBD', '128/82', 'mmHg', C.nibd);
    const box = [[50, 104, 860, 186], [50, 296, 860, 146], [606, 580, 300, 136]][view.mark];
    if (box) { g.beginPath(); g.roundRect(box[0], box[1], box[2], box[3], 14); g.strokeStyle = C.accent; g.lineWidth = 5; g.stroke(); }
    if (view.banner) { plate(g, 60, 98, 840, 58, 10, vf ? '#b3261e' : '#2b4b7c'); text(g, view.banner, 480, 138, 32, '#fff', 600, 'center'); }
    g.restore();
    // keys below and on the right, drawn on the touch surface
    const key = (x: number, y: number, w: number, h: number, label: string, color: string, hot: boolean) => {
      const grd = g.createLinearGradient(0, y, 0, y + h); grd.addColorStop(0, hot ? '#ffb587' : '#4a4e55'); grd.addColorStop(1, hot ? '#ff8a47' : '#2c2f34');
      plate(g, x, y, w, h, 14, '#0c0d0f'); g.beginPath(); g.roundRect(x + 4, y + 4, w - 8, h - 8, 11); g.fillStyle = grd; g.fill();
      text(g, label, x + w / 2, y + h / 2 + 9, 25, hot ? '#1a0d05' : color, 600, 'center');
    };
    ['Ansicht', 'Alarm', 'Druck', 'Ereignis', 'Patient'].forEach((l, i) => key(36 + i * 186, 754, 172, 110, l, C.ink, Math.floor(view.press) === i));
    key(988, 36, 256, 104, 'Analyse', '#ffd27a', view.press === 10); key(988, 152, 256, 104, 'Laden', '#ffd27a', view.press === 11); key(988, 268, 256, 104, 'Schock', '#ff8178', view.press === 12);
    // dial
    const cx = 1116, cy = 640, r = 128;
    let d = g.createRadialGradient(cx - 40, cy - 50, 20, cx, cy, r + 24); d.addColorStop(0, '#5a5e66'); d.addColorStop(1, '#17191c');
    g.beginPath(); g.arc(cx, cy, r + 20, 0, 7); g.fillStyle = '#0b0c0d'; g.fill();
    g.beginPath(); g.arc(cx, cy, r + 14, 0, 7); g.strokeStyle = vf ? C.bad : C.ok; g.lineWidth = 7; g.stroke();
    g.beginPath(); g.arc(cx, cy, r, 0, 7); g.fillStyle = d; g.fill();
    for (let i = 0; i < 32; i++) { const a = (i / 32) * Math.PI * 2 + view.dial; g.beginPath(); g.moveTo(cx + Math.cos(a) * (r - 14), cy + Math.sin(a) * (r - 14)); g.lineTo(cx + Math.cos(a) * r, cy + Math.sin(a) * r); g.strokeStyle = '#0d0e10'; g.lineWidth = 6; g.stroke(); }
    d = g.createRadialGradient(cx + 20, cy + 26, 10, cx, cy, 88); d.addColorStop(0, '#4b4f56'); d.addColorStop(1, '#2a2d32');
    g.beginPath(); g.arc(cx, cy, 86, 0, 7); g.fillStyle = d; g.fill();
    g.beginPath(); g.arc(cx + Math.cos(view.dial) * 58, cy + Math.sin(view.dial) * 58, 9, 0, 7); g.fillStyle = '#d9dbde'; g.fill();
  });
}

// ───────────── tablet of the instructor ─────────────
export interface InstructorView { stage: number; u: number }
export function instructorScreen(v: InstructorView) {
  return new Screen(1280, 900, (g) => {
    const { stage, u } = v;
    g.fillStyle = '#e9e7e2'; g.fillRect(0, 0, 1280, 900);
    g.fillStyle = '#22354f'; g.fillRect(0, 0, 1280, 92);
    ['Vitalwerte', 'Szenario', 'Nachbesprechung'].forEach((s, i) => {
      const on = (stage === 3 ? 1 : stage === 4 ? 2 : 0) === i, x = 48 + [0, 220, 410][i];
      text(g, s, x, 58, 32, on ? '#fff' : '#b6c2d3', on ? 650 : 500);
      if (on) { g.fillStyle = C.accent; g.fillRect(x, 80, g.measureText(s).width, 6); }
    });
    if (stage === 3) {
      ['Eintreffen', 'Untersuchung', 'Behandlung', 'Übergabe'].forEach((s, i) => {
        const at = ease(u * 0.8 - i * 0.9), y = 130 + i * 178, done = u * 0.8 > i + 1.2;
        plate(g, 48, y, 1184, 156, 20, '#fbfaf7', at > 0.5 && !done ? '#ec7430' : '#d6d3cc', 4);
        g.beginPath(); g.arc(124, y + 78, 34, 0, 7); g.fillStyle = done ? '#22354f' : at > 0.5 ? '#ec7430' : '#d6d3cc'; g.fill();
        text(g, done ? '✓' : String(i + 1), 124, y + 91, 36, '#fff', 700, 'center');
        text(g, s, 196, y + 91, 40, '#25282c', 600);
        plate(g, 800, y + 70, 380, 16, 8, '#dedbd4'); plate(g, 800, y + 70, Math.max(16, 380 * (done ? 1 : clamp(u * 0.8 - i - 0.2))), 16, 8, '#22354f');
      });
      return;
    }
    if (stage === 4) {
      text(g, 'Verlauf der Übung', 48, 160, 38, '#25282c', 650);
      plate(g, 48, 190, 1184, 330, 20, '#fbfaf7');
      const line = (color: string, f: (x: number) => number) => { g.beginPath(); for (let i = 0; i <= 200 * ease(u / 2.4); i++) { const x = i / 200; g[i ? 'lineTo' : 'moveTo'](80 + x * 1120, 480 - f(x) * 250); } g.strokeStyle = color; g.lineWidth = 7; g.lineJoin = 'round'; g.stroke(); };
      line('#c43c2e', (x) => 0.35 + 0.45 * Math.exp(-((x - 0.4) ** 2) / 0.02) + 0.03 * Math.sin(x * 40));
      line('#2a7fa8', (x) => 0.85 - 0.4 * Math.exp(-((x - 0.45) ** 2) / 0.03));
      ['Was ist gut gelungen?', 'Was war schwierig?', 'Was nehmen wir mit?'].forEach((s, i) => { g.globalAlpha = ease(u - 0.8 - i * 0.6); plate(g, 48, 548 + i * 112, 1184, 96, 18, '#fbfaf7'); text(g, s, 88, 608 + i * 112, 36, '#25282c', 550); });
      return;
    }
    const drift = stage === 2 ? ease(u / 1.6) : 0, sent = stage === 2 && u > 3.0;
    const vals: [string, number, string, number][] = [['Puls', 72 + Math.round(38 * drift), '/min', 0.4 + 0.2 * drift], ['Blutdruck', 128, '/ 82 mmHg', 0.55], ['Atmung', 14, '/min', 0.35], ['Sauerstoff', 97, '%', 0.95]];
    vals.forEach(([l, val, unit, f], i) => {
      const x = 48 + (i % 2) * 604, y = 122 + (i >> 1) * 318, hot = stage === 1 && Math.floor(u * 1.1) % 4 === i, draft = i === 0 && stage === 2 && !sent;
      plate(g, x, y, 580, 296, 24, draft ? '#fff0c2' : '#fbfaf7', hot ? '#ec7430' : draft ? '#d9a514' : '#d6d3cc', hot || draft ? 6 : 3);
      text(g, l, x + 36, y + 62, 34, '#565b62', 600); text(g, String(val), x + 36, y + 180, 108, '#1f2226', 650);
      text(g, unit, x + 40, y + 240, 32, '#565b62');
      const cx = x + 448, cy = y + 150, wob = hot ? 0.06 * Math.sin(u * 5) : 0;
      g.lineCap = 'round'; g.lineWidth = 20; g.beginPath(); g.arc(cx, cy, 84, 2.36, 7.07); g.strokeStyle = '#dedbd4'; g.stroke();
      g.beginPath(); g.arc(cx, cy, 84, 2.36, 2.36 + 4.71 * clamp(f + wob)); g.strokeStyle = '#ec7430'; g.stroke();
      const a = 2.36 + 4.71 * clamp(f + wob); g.beginPath(); g.arc(cx + Math.cos(a) * 84, cy + Math.sin(a) * 84, 20, 0, 7); g.fillStyle = '#22354f'; g.fill();
    });
    const active = stage === 2 && !sent;
    text(g, stage === 2 ? (sent ? 'Gesendet' : 'Entwurf: Puls 72 → 110') : 'Alles übernommen', 48, 832, 34, '#25282c', 600);
    plate(g, 932, 772, 300, 96, 22, active ? '#ec7430' : '#cfccc5'); text(g, 'Senden', 1082, 833, 38, active ? '#fff' : '#6b6a66', 650, 'center');
  });
}

// ───────────── laptop ─────────────
export interface LaptopView { stage: number; u: number; still: HTMLCanvasElement | null }
export function laptopScreen(v: LaptopView, p: Patient) {
  const ecg = new Sweep(p, 'ecg', 260, 4);
  return new Screen(1280, 800, (g, w, h) => {
    const { stage, u } = v;
    g.fillStyle = '#131518'; g.fillRect(0, 0, w, h);
    if (stage === 2) {
      text(g, 'Aufbau', 60, 90, 46, C.ink, 650);
      ['Netzwerk', 'Server', 'Monitor', 'Übungsleitung', 'Kameras', 'Mikrofone', 'Aufnahme', 'Patient'].forEach((s, i) => {
        const x = 60 + (i % 2) * 590, y = 130 + (i >> 1) * 152, ok = u > 0.5 + i * 0.42, now = !ok && u > 0.08 + i * 0.42;
        plate(g, x, y, 566, 130, 18, '#1f2226', now ? C.accent : '#2c3036', now ? 5 : 2);
        g.beginPath(); g.arc(x + 66, y + 65, 26, 0, 7); g.fillStyle = ok ? '#2f8f5b' : '#3a3e45'; g.fill();
        if (ok) text(g, '✓', x + 66, y + 77, 34, '#fff', 700, 'center');
        text(g, s, x + 120, y + 78, 36, ok ? C.ink : C.dim, 550);
      });
      return;
    }
    if (stage >= 3) {
      g.beginPath(); g.arc(82, 76, 16, 0, 7); g.fillStyle = Math.sin(u * 4) > -0.4 ? C.bad : '#5a2a28'; g.fill();
      text(g, 'Aufnahme', 116, 91, 44, C.ink, 650); text(g, `00:${String(Math.floor(12 + u) % 60).padStart(2, '0')}`, w - 60, 91, 44, C.ink, 550, 'right');
      ['Monitor', 'Kamera 1', 'Kamera 2', 'Mikrofon 1', 'Mikrofon 2'].forEach((s, i) => {
        const y = 136 + i * 126, split = stage === 4 ? ease(u * 1.2 - i * 0.25) : 1;
        g.globalAlpha = 0.35 + 0.65 * split;
        plate(g, 60, y, 1160, 108, 14, '#1f2226'); text(g, s, 88, y + 65, 32, C.ink, 550);
        g.save(); g.beginPath(); g.roundRect(330, y + 12, 870 * clamp(0.25 + u * 0.07), 84, 10); g.clip(); g.fillStyle = ['#17392a', '#273449', '#273449', '#46321f', '#46321f'][i]; g.fillRect(330, y, 870, 108);
        if (i === 0) for (let k = 0; k < 9; k++) { g.beginPath(); g.moveTo(330 + k * 100, y + 60); g.lineTo(372 + k * 100, y + 60); g.lineTo(382 + k * 100, y + 24); g.lineTo(392 + k * 100, y + 82); g.lineTo(402 + k * 100, y + 60); g.lineTo(430 + k * 100, y + 60); g.strokeStyle = C.ecg; g.lineWidth = 4; g.stroke(); }
        else if (i < 3) for (let k = 0; k < 6; k++) { if (v.still) g.drawImage(v.still, 336 + k * 148, y + 14, 142, 80); }
        else for (let k = 0; k < 120; k++) { const a = Math.abs(Math.sin(k * 1.7 + i) * Math.sin(k * 0.21 + i * 2)) * 34 + 3; g.fillStyle = C.accent; g.fillRect(334 + k * 7.2, y + 54 - a, 4, a * 2); }
        g.restore(); g.globalAlpha = 1;
      });
      return;
    }
    // server: pages go out, commands pass through
    const nodes: [string, number, number][] = [['Monitor', 220, 190], ['Übungsleitung', 1060, 190], ['Kameras', 220, 620], ['Publikum', 1060, 620]];
    nodes.forEach(([s, x, y], i) => {
      g.beginPath(); g.moveTo(640, 400); g.lineTo(x, y); g.strokeStyle = '#3a3f47'; g.lineWidth = 4; g.stroke();
      for (let k = 0; k < 3; k++) { let q = (u * 0.45 + k / 3 + i * 0.13) % 1; if (i > 1 ? i === 2 : k === 1) q = 1 - q; g.beginPath(); g.arc(640 + (x - 640) * q, 400 + (y - 400) * q, 9, 0, 7); g.fillStyle = [C.ecg, C.accent, C.spo2, C.co2][i]; g.fill(); }
      plate(g, x - 150, y - 60, 300, 120, 22, '#23272c', '#434952', 3); text(g, s, x, y + 12, 36, C.ink, 600, 'center');
    });
    plate(g, 470, 290, 340, 220, 30, '#2b3037', C.accent, 5); text(g, 'Server', 640, 360, 46, C.ink, 650, 'center'); ecg.draw(g, 510, 392, 260, 80, C.ecg, 4);
  });
}

// ───────────── screen for the audience ─────────────
export interface AudienceView { stage: number; u: number; still: HTMLCanvasElement | null }
export function audienceScreen(v: AudienceView, p: Patient) {
  const ecg = new Sweep(p, 'ecg', 420, 5), pleth = new Sweep(p, 'pleth', 420, 5);
  return new Screen(1280, 720, (g) => {
    const w = 1600, h = 900; g.scale(0.8, 0.8);
    const { stage, u, still } = v;
    g.fillStyle = '#08090a'; g.fillRect(0, 0, w, h);
    const pic = (x: number, y: number, pw: number, ph: number, zoom: number, sx = 0.5, sy = 0.5) => {
      g.save(); g.beginPath(); g.roundRect(x, y, pw, ph, 16); g.clip(); g.fillStyle = '#26282b'; g.fillRect(x, y, pw, ph);
      if (still) { const sw = still.width / zoom, sh = (sw * ph) / pw; g.drawImage(still, (still.width - sw) * sx, (still.height - sh) * sy, sw, sh, x, y, pw, ph); }
      g.restore();
    };
    const mon = (x: number, y: number, pw: number, ph: number) => {
      plate(g, x, y, pw, ph, 16, '#000', '#24272b', 3);
      const k = pw / 760; ecg.draw(g, x + 26 * k, y + ph * 0.1, pw - 52 * k, ph * 0.26, C.ecg, 5 * k); pleth.draw(g, x + 26 * k, y + ph * 0.45, pw - 52 * k, ph * 0.18, C.spo2, 5 * k);
      text(g, String(p.hr ?? '–'), x + 34 * k, y + ph * 0.92, 104 * k, C.ecg, 600); text(g, String(p.phys.state.spo2), x + 264 * k, y + ph * 0.92, 104 * k, C.spo2, 600); text(g, '128/82', x + 450 * k, y + ph * 0.92, 80 * k, C.nibd, 600);
    };
    if (stage === 4) {
      pic(28, 28, 1544, 700, 1.25 + 0.05 * u, 0.5, 0.6);
      plate(g, 28, 752, 1544, 120, 18, '#1a1c20');
      const q = (u * 0.11) % 1; plate(g, 60, 806, 1480, 12, 6, '#3a3e45'); plate(g, 60, 806, Math.max(12, 1480 * q), 12, 6, C.accent);
      [0.18, 0.42, 0.71].forEach((m) => { g.beginPath(); g.arc(60 + 1480 * m, 812, Math.abs(q - m) < 0.05 ? 20 : 13, 0, 7); g.fillStyle = '#fff'; g.fill(); });
      plate(g, 60, 60, 330, 72, 36, 'rgba(12,13,15,.78)'); text(g, '↺  Wiederholung', 225, 107, 34, '#fff', 600, 'center');
      return;
    }
    mon(28, 28, 760, 844 * 0.62); pic(812, 28, 760, 844 * 0.62, 1.15, 0.5, 0.7);
    pic(28, 576, 760, 296, 2.1, 0.78, 0.55); pic(812, 576, 760, 296, 2.4, 0.25, 0.4);
    if (stage === 1) { const b = p.phys.lastQrs(p.t), a = b ? Math.max(0, 1 - (p.t - b.t) * 3) : 0; g.globalAlpha = a; for (const x of [28, 812]) { g.beginPath(); g.roundRect(x, 28, 760, 523, 16); g.strokeStyle = C.accent; g.lineWidth = 10; g.stroke(); } g.globalAlpha = 1; }
  });
}
