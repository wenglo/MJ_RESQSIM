// The real simulated device behind the 3D model: simulation core, display renderer and front of apps/monitor.
import * as THREE from 'three';
import { Simulator, type ControlId } from '../../../packages/sim-core/src';
import { ScreenRenderer } from '../../monitor/src/render';
import { buildFront } from '../../monitor/src/front';
import { FONTS } from '../../monitor/src/assets/fonts';

/** One patient and one device for all displays, on their own clock */
export class Patient {
  readonly sim = new Simulator();
  readonly canvas = document.createElement('canvas');
  readonly texture: THREE.CanvasTexture;
  private view: ScreenRenderer;
  private lastDraw = -1;
  t = 0;
  constructor() {
    const dev = this.sim.device;
    this.press('POWER'); this.run(7);
    dev.s.unlocked.manDefi = true;
    this.phys.set({ rhythm: 'SR', hr: 72, pulse: true, sys: 128, dia: 82, spo2: 97, rr: 14 }, this.t);
    dev.monitor.setSensors({ pads: 'corpatch', padsContact: true, nibdCuff: true, ecg4: true, spo2: true, co2: true }, this.t);
    this.run(3); dev.monitor.nibdStart(this.t); this.run(45); // blood pressure measured once
    this.view = new ScreenRenderer(this.canvas, () => dev); this.view.setScale(2);
    for (let i = 0; i < 240; i++) { this.step(1 / 30); this.view.draw(this.t * 1000); }
    this.texture = new THREE.CanvasTexture(this.canvas);
    this.texture.colorSpace = THREE.SRGBColorSpace; this.texture.anisotropy = 8;
  }
  get phys() { return this.sim.device.physio; }
  step(dt: number) { this.t += dt; this.sim.tick(this.t * 1000); }
  /** lets time pass without drawing */
  run(seconds: number) { for (let i = 0; i < seconds * 20; i++) this.step(0.05); }
  down(control: ControlId) { this.sim.feed({ kind: 'down', control, t: this.t * 1000, source: 'test' }); }
  up(control: ControlId) { this.sim.feed({ kind: 'up', control, t: this.t * 1000, source: 'test' }); }
  press(control: ControlId) { this.down(control); this.step(0.1); this.up(control); this.step(0.01); }
  turn(delta: number) { this.sim.feed({ kind: 'rotate', delta, t: this.t * 1000, source: 'test' }); }
  /** redraws the display at most fps times a second; mark = [x, y, w, h] in display pixels gets a frame */
  draw(fps: number, mark?: number[]) {
    if (this.t >= this.lastDraw && this.t - this.lastDraw < 1 / fps) return;
    this.lastDraw = this.t; this.view.draw(this.t * 1000);
    if (mark) { const g = this.view.ctx; g.strokeStyle = '#ec7430'; g.lineWidth = 4; g.beginPath(); g.roundRect(mark[0], mark[1], mark[2], mark[3], 6); g.stroke(); }
    this.texture.needsUpdate = true;
  }
  value(kind: 'ecg' | 'pleth' | 'co2', t: number) {
    return kind === 'ecg' ? this.phys.ecg('II', t) / 1.3 : kind === 'pleth' ? this.phys.pleth(t) / 1.2 : this.phys.co2(t) / 50;
  }
}

export async function loadDeviceFonts() {
  await Promise.all(FONTS.map(async (f) => { const face = new FontFace(f.family, Uint8Array.from(atob(f.data), (c) => c.charCodeAt(0)), { weight: f.weight }); (document.fonts as unknown as { add(f: FontFace): void }).add(await face.load()); }));
}

/** Part of the front drawing that becomes the texture, in the units of front.ts */
export const FACE = { x: -110, y: -90, w: 1360, h: 1290 };
/** The measured front as a picture, without logos and without the wheel (that one is modelled) */
export async function frontPicture() {
  const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  buildFront(svg, { displayOnly: false, face: true, labels: 'de' });
  svg.querySelectorAll('image, #wheel').forEach((e) => e.remove());
  svg.querySelectorAll('text').forEach((t) => { if (t.textContent === '3') t.remove(); });
  svg.setAttribute('viewBox', `${FACE.x} ${FACE.y} ${FACE.w} ${FACE.h}`); svg.setAttribute('width', '2048'); svg.setAttribute('height', String(Math.round((2048 * FACE.h) / FACE.w)));
  const img = new Image(); img.src = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(new XMLSerializer().serializeToString(svg))}`; await img.decode();
  const c = document.createElement('canvas'); c.width = img.width; c.height = img.height; c.getContext('2d')!.drawImage(img, 0, 0, c.width, c.height);
  return c;
}
