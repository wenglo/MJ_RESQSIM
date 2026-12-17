import { describe, expect, it } from 'vitest';
import { estimateLag, flashPattern, GridSample, holdBack, LumaSample } from '../src/av/syncCalc';

/** Helligkeit des Blinkmusters zum Zeitpunkt t (Start schwarz) */
function level(pattern: number[], t: number): number {
  let acc = 0;
  for (let i = 0; i < pattern.length; i++) {
    acc += pattern[i];
    if (t < acc) return i % 2 ? 235 : 16;
  }
  return 16;
}

/** Monitor (15 Bilder/s) und Kamera (fps, Verzögerung lag, iPad in Zelle cell, sonst Rauschen) simulieren */
function simulate(lag: number, opts: { fps?: number; cell?: number; contrast?: number; noise?: number; invertOthers?: boolean } = {}) {
  const { fps = 25, cell = 7, contrast = 0.35, noise = 6, invertOthers = false } = opts;
  const pat = flashPattern(1234, 10_000);
  let seed = 99;
  const rnd = () => { seed = (seed * 1103515245 + 12345) & 0x7fffffff; return seed / 0x7fffffff; };
  const mon: LumaSample[] = [];
  for (let t = 0; t < 10_000; t += 1000 / 15) mon.push({ t: 5000 + t + 40, v: level(pat, t) });
  const cam: GridSample[] = [];
  for (let t = 0; t < 10_000; t += 1000 / fps) {
    const src = t - lag;
    const on = src >= 0 ? level(pat, src) : 16;
    const cells = Array.from({ length: 12 }, (_, i) => {
      const base = 100 + i * 5 + (rnd() - 0.5) * noise;
      if (i === cell) return base + (on - 125) * contrast;
      return invertOthers ? base - (on - 125) * 0.05 : base; // Belichtungsautomatik dunkelt den Rest leicht ab
    });
    cam.push({ t: 5000 + t + 40, cells });
  }
  return { mon, cam };
}

describe('estimateLag', () => {
  it('findet die Verzögerung der Kamera auf ±1 Bild', () => {
    for (const lag of [0, 180, 750, 1900, 3200]) {
      const { mon, cam } = simulate(lag);
      const r = estimateLag(mon, cam)!;
      expect(r).not.toBeNull();
      expect(Math.abs(r.lagMs - lag)).toBeLessThanOrEqual(45);
      expect(r.cell).toBe(7);
    }
  });

  it('kommt mit schwachem Kontrast, Rauschen und Belichtungsautomatik zurecht', () => {
    const { mon, cam } = simulate(620, { contrast: 0.12, noise: 10, invertOthers: true, fps: 15 });
    const r = estimateLag(mon, cam)!;
    expect(Math.abs(r.lagMs - 620)).toBeLessThanOrEqual(70);
  });

  it('meldet nichts, wenn die Kamera das Blinken nicht sieht', () => {
    const { mon, cam } = simulate(500, { contrast: 0 });
    expect(estimateLag(mon, cam)).toBeNull();
  });

  it('meldet nichts, wenn der Monitor nicht geblinkt hat', () => {
    const { mon, cam } = simulate(500);
    expect(estimateLag(mon.map((s) => ({ ...s, v: 40 })), cam)).toBeNull();
  });
});

describe('holdBack', () => {
  it('die späteste Quelle gibt den Takt vor', () => {
    expect(holdBack({ monitor: 0, cam1: 800, cam2: 300, mic1: 0 })).toEqual({ monitor: 800, cam1: 0, cam2: 500, mic1: 800 });
  });
  it('Kamera schneller als der Monitor: dann wartet die Kamera', () => {
    expect(holdBack({ monitor: 0, cam1: -200 })).toEqual({ monitor: 0, cam1: 200 });
  });
  it('höchstens 4 s', () => {
    expect(holdBack({ monitor: 0, cam1: 6000 }).monitor).toBe(4000);
  });
});
