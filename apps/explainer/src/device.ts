// The real simulated device behind the 3D model: simulation core, display renderer and front of apps/monitor.
import { rate } from './light';
import * as THREE from 'three';
import { Simulator, type ControlId } from '../../../packages/sim-core/src';
import { ScreenRenderer } from '../../monitor/src/render';
import { buildFront, setLights, WHEEL, WIDE } from '../../monitor/src/front';
import type { MirroredState } from './screens';
import { FONTS } from '../../monitor/src/assets/fonts';

/** One patient and one device for all displays, on their own clock */
export class Patient {
  readonly sim = new Simulator();
  readonly canvas = document.createElement('canvas');
  readonly texture: THREE.CanvasTexture;
  private view?: ScreenRenderer;
  private lastDraw = -1;
  t = 0;
  constructor() {
    const dev = this.sim.device;
    this.press('POWER'); this.run(7);
    for (const k of ['Oximetrie', 'CO2']) dev.cfg.set(`${k}.Einstellungen.autoCurve`, false); // cables come and go in show(): the view stays as it is
    dev.s.unlocked.manDefi = true;
    this.phys.set({ rhythm: 'SR', hr: 72, pulse: true, sys: 128, dia: 82, spo2: 97, rr: 14 }, this.t);
    dev.monitor.setSensors({ pads: 'corpatch', padsContact: true, nibdCuff: true, ecg4: true, spo2: true, co2: true }, this.t);
    this.run(3); dev.monitor.nibdStart(this.t); this.run(45); // blood pressure measured once
    const view = this.view = new ScreenRenderer(this.canvas, () => dev); view.setScale(2);
    for (let i = 0; i < 240; i++) { this.step(1 / 30); view.draw(this.t * 1000); }
    this.texture = new THREE.CanvasTexture(this.canvas);
    this.texture.colorSpace = THREE.SRGBColorSpace; this.texture.anisotropy = 8;
  }
  get phys() { return this.sim.device.physio; }
  step(dt: number) { this.t += dt; this.sim.tick(this.t * 1000); }
  /** lets time pass at once; one picture a second, because the curves stand still when they miss more than half a screen */
  run(seconds: number) { for (let i = 1; i <= seconds * 20; i++) { this.step(0.05); if (i % 20 === 0) this.view?.draw(this.t * 1000); } }
  down(control: ControlId) { this.sim.feed({ kind: 'down', control, t: this.t * 1000, source: 'test' }); }
  up(control: ControlId) { this.sim.feed({ kind: 'up', control, t: this.t * 1000, source: 'test' }); }
  press(control: ControlId) { this.down(control); this.step(0.1); this.up(control); this.step(0.01); }
  turn(delta: number) { this.sim.feed({ kind: 'rotate', delta, t: this.t * 1000, source: 'test' }); }
  /** redraws the display at most fps times a second; mark = [x, y, w, h] in display pixels gets a frame */
  draw(fps: number, mark?: number[]) {
    if (this.t >= this.lastDraw && this.t - this.lastDraw < 1 / rate(fps)) return;
    const view = this.view!; this.lastDraw = this.t; view.draw(this.t * 1000);
    if (mark) { const g = view.ctx; g.strokeStyle = '#ec7430'; g.lineWidth = 4; g.beginPath(); g.roundRect(mark[0], mark[1], mark[2], mark[3], 6); g.stroke(); }
    this.texture.needsUpdate = true;
  }
  /** brings patient and cables into one of the states of the mirrored monitor; the short run lets values and alarms settle */
  show(state: MirroredState) {
    const all = state === 'normal', ecg4 = state !== 'nothing attached', { monitor, alarms } = this.sim.device;
    monitor.setSensors({ pads: all ? 'corpatch' : 'none', padsContact: all, ecg4, spo2: all, co2: all }, this.t);
    this.phys.set(state === 'VF' ? { rhythm: 'VF', pulse: false, rr: 0, etco2: 14 }
      : state === 'ROSC' ? { rhythm: 'ST', hr: 108, pulse: true, sys: 96, dia: 58, spo2: 93, rr: 12, etco2: 42, stElevationMv: 0.25 }
        : { rhythm: 'SR', hr: 72, pulse: true, sys: 128, dia: 82, spo2: 97, rr: 14, etco2: 38, stElevationMv: 0 }, this.t);
    this.run(state === 'VF' ? 6 : 12);
    if (all) alarms.reset();
  }
  value(kind: 'ecg' | 'pleth' | 'co2', t: number) {
    return kind === 'ecg' ? this.phys.ecg('II', t) / 1.3 : kind === 'pleth' ? this.phys.pleth(t) / 1.2 : this.phys.co2(t) / 50;
  }
}

export async function loadDeviceFonts() {
  await Promise.all(FONTS.map(async (f) => { const face = new FontFace(f.family, Uint8Array.from(atob(f.data), (c) => c.charCodeAt(0)), { weight: f.weight }); (document.fonts as unknown as { add(f: FontFace): void }).add(await face.load()); }));
}

/** What the iPad of the device shows, in the units of front.ts: the wide layout of apps/monitor on 2360 × 1640 pixels */
export const FACE = { x: WIDE.view.x + WIDE.view.w / 2 - (WIDE.view.h * 59) / 82, y: WIDE.view.y, w: (WIDE.view.h * 59) / 41, h: WIDE.view.h };
/** The whole front as the app draws it, without logos; the dimple of the wheel is a picture of its own because it turns */
export async function frontPicture() {
  const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  buildFront(svg, { displayOnly: false, face: true, labels: 'de', wide: true });
  setLights(svg, { mains: null, state: 'green', wheel: null });
  svg.querySelectorAll('image').forEach((e) => e.remove());
  svg.querySelectorAll('text').forEach((t) => { if (t.textContent === '3') t.remove(); });
  const paint = async (x: number, y: number, w: number, h: number, px: number) => {
    svg.setAttribute('viewBox', `${x} ${y} ${w} ${h}`); svg.setAttribute('width', String(px)); svg.setAttribute('height', String(Math.round((px * h) / w)));
    const img = new Image(); img.src = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(new XMLSerializer().serializeToString(svg))}`; await img.decode();
    const c = document.createElement('canvas'); c.width = img.width; c.height = img.height; c.getContext('2d')!.drawImage(img, 0, 0, c.width, c.height);
    return c;
  };
  const { cx, cy, dimple: d } = WHEEL, dimple = await paint(cx + d.dx - d.r, cy + d.dy - d.r, d.r * 2, d.r * 2, 128);
  svg.querySelector('#wheelDot')!.remove();
  return { front: await paint(FACE.x, FACE.y, FACE.w, FACE.h, 2048), dimple };
}
export type FrontPicture = Awaited<ReturnType<typeof frontPicture>>;
