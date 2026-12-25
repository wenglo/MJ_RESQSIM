// Everything shown on displays and floating read-outs, drawn on canvases. The curves come from the real simulation core.
import spots from './instructor/spots.json';
import * as THREE from 'three';
import type { Patient } from './device';
import { said } from './narration';
import { LIGHT, rate } from './light';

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
    this.texture.anisotropy = LIGHT ? 4 : 16;
    this.texture.generateMipmaps = true;
    this.texture.minFilter = THREE.LinearMipmapLinearFilter;
  }
  /** redraws at most fps times a second */
  draw(now: number, fps = 30) {
    if (now >= this.last && now - this.last < 1 / rate(fps)) return;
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

// ───────────── tablet of the instructor ─────────────
export interface InstructorView { stage: number; u: number }
/** real screens of the instructor app, taken by tools/make-screens.mjs */
const files = import.meta.glob<string>('./instructor/*.webp', { eager: true, query: '?url', import: 'default' });
const pages: Record<string, HTMLImageElement> = {};
export async function loadInstructorPages() {
  await Promise.all(Object.entries(files).map(async ([path, url]) => { const i = new Image(); i.src = url; await i.decode(); pages[path.replace(/^.*\/|\.webp$/g, '')] = i; }));
}
const tileOf = (name: string) => spots.tiles.find((t) => t.name.split(' ').includes(name))!.at;
/** when the values are named in the second sentence */
const NAMED = { bp: said('instructor', 1, 'Blutdruck'), hf: said('instructor', 1, 'Puls'), co2: said('instructor', 1, 'Atmung'), rhythm: said('instructor', 1, 'Herzrhythmus') };
const STEP = said('instructor', 3, 'Schritt');
/** which page of the app belongs to the sentence, and since when */
export function instructorPage({ stage, u }: InstructorView): string {
  const after = (steps: [number, string][]) => steps.reduce((page, [at, name]) => (u >= at ? name : page), steps[0][1]);
  if (stage === 1) return after([[0, 'vital'], [NAMED.rhythm, 'rhythm']]);
  if (stage === 2) return after([[0, 'vital'], [0.4, 'draft1'], [0.7, 'draft2'], [1.0, 'draft3'], [1.3, 'draft4'], [SENT_AT, 'sent']]);
  if (stage === 3) return after([[0, 'library'], [0.9, 'prepare'], [STEP, 'run1'], [STEP + 0.9, 'run2'], [STEP + 1.6, 'run3']]);
  if (stage === 4) return after([[0, 'debrief1'], [0.8, 'debrief2'], [1.5, 'debrief3']]);
  return 'vital';
}
/** What the mirrored monitor shows on a page: the same as in the picture around it (cables, rhythm, alarms) */
export type MirroredState = 'normal' | 'nothing attached' | 'VF' | 'ROSC';
export function mirroredState(page: string): MirroredState {
  return page === 'run1' || page === 'run2' ? 'nothing attached' : page === 'run3' ? 'VF' : page.startsWith('debrief') ? 'ROSC' : 'normal';
}
/** seconds into the third sentence at which the changed value is sent */
export const SENT_AT = said('instructor', 2, 'gesendet') + 0.2;
export function instructorScreen(v: InstructorView, p: Patient) {
  return new Screen(1475, 1025, (g, w, h) => {
    g.drawImage(pages[instructorPage(v)], 0, 0, w, h);
    // the mirrored monitor is live on every page as in the app; mirroredState() keeps the patient in step with the page
    const [x, y, mw, mh] = spots.mirror; g.drawImage(p.canvas, x * w, y * h, mw * w, mh * h);
    if (v.stage === 1 && v.u > NAMED.bp && v.u < NAMED.rhythm) { // the values in the order in which they are named
      const [x, y, tw, th] = tileOf(v.u < NAMED.hf ? 'bp' : v.u < NAMED.co2 ? 'hf' : 'co2');
      g.beginPath(); g.roundRect(x * w, y * h, tw * w, th * h, 12); g.strokeStyle = C.accent; g.lineWidth = 7; g.stroke();
    }
  });
}

// ───────────── laptop ─────────────
export interface LaptopView { stage: number; u: number; stills: HTMLCanvasElement[] }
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
        else if (i < 3) for (let k = 0; k < 6; k++) { if (v.stills[i - 1]) g.drawImage(v.stills[i - 1], 336 + k * 148, y + 14, 142, 80); }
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
export interface AudienceView { stage: number; u: number; stills: HTMLCanvasElement[] }
export function audienceScreen(v: AudienceView, p: Patient) {
  return new Screen(1280, 720, (g) => {
    const w = 1600, h = 900; g.scale(0.8, 0.8);
    const { stage, u, stills } = v;
    g.fillStyle = '#08090a'; g.fillRect(0, 0, w, h);
    // every tile shows its whole picture, as in apps/audience (object-fit: contain)
    const tile = (src: HTMLCanvasElement | undefined, x: number, y: number, pw: number, ph: number) => {
      const [dx, dy, dw, dh] = src ? contain(src.width, src.height, x, y, pw, ph) : [x, y, pw, ph];
      g.save(); g.beginPath(); g.roundRect(x, y, pw, ph, 14); g.clip(); g.fillStyle = '#000'; g.fillRect(x, y, pw, ph); if (src) g.drawImage(src, dx, dy, dw, dh); g.restore();
    };
    if (stage === 4) {
      tile(stills[1], 180, 20, 1240, 698);
      plate(g, 28, 752, 1544, 120, 18, '#1a1c20');
      const q = (u * 0.11) % 1; plate(g, 60, 806, 1480, 12, 6, '#3a3e45'); plate(g, 60, 806, Math.max(12, 1480 * q), 12, 6, C.accent);
      [0.18, 0.42, 0.71].forEach((m) => { g.beginPath(); g.arc(60 + 1480 * m, 812, Math.abs(q - m) < 0.05 ? 20 : 13, 0, 7); g.fillStyle = '#fff'; g.fill(); });
      plate(g, 210, 50, 330, 72, 36, 'rgba(12,13,15,.78)'); text(g, '↺  Wiederholung', 375, 97, 34, '#fff', 600, 'center');
      return;
    }
    const b = stage === 1 ? p.phys.lastQrs(p.t) : null, beat = b ? Math.max(0, 1 - (p.t - b.t) * 3) : 0;
    TILES.forEach(([x, y, tw, th], i) => {
      tile(i ? stills[i - 1] : p.canvas, x, y, tw, th);
      if (beat) { g.globalAlpha = beat; g.beginPath(); g.roundRect(x, y, tw, th, 14); g.strokeStyle = C.accent; g.lineWidth = 8; g.stroke(); g.globalAlpha = 1; }
    });
  });
}
/** Monitor and three cameras in two rows, all 16:9, on a screen of 1600 × 900 */
export const TILES = [0, 1, 2, 3].map((i): [number, number, number, number] => [16 + (i % 2) * 792, 9 + (i >> 1) * 445.5, 776, 436.5]);
/** largest rectangle with the shape of the source inside a tile */
export function contain(sw: number, sh: number, x: number, y: number, w: number, h: number): [number, number, number, number] {
  const k = Math.min(w / sw, h / sh); return [x + (w - sw * k) / 2, y + (h - sh * k) / 2, sw * k, sh * k];
}
