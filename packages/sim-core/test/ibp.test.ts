/**
 * Invasive Blutdruckmessung P1–P4 (GAN Kap. 6.9): Druckkurven physiologisch, Nullkalibrierung, „NON CAL“,
 * Alarme wörtlich nach GAN Tab. 11-1, Grenzwerte nach Tab. A-6 / 7-13.
 */
import { describe, expect, it } from 'vitest';
import { Physiology, Simulator, ctxRows, LIMIT_RANGES } from '../src';

const press = (sim: Simulator, c: any, t: number) => { sim.feed({ kind: 'down', control: c, t, source: 'test' }); for (let x = t; x <= t + 100; x += 50) sim.tick(x); sim.feed({ kind: 'up', control: c, t: t + 100, source: 'test' }); sim.tick(t + 100); };
const run = (sim: Simulator, a: number, b: number, s = 100) => { for (let x = a; x <= b; x += s) sim.tick(x); };
function boot() {
  const sim = new Simulator();
  press(sim, 'POWER', 0); run(sim, 200, 6200);
  return sim;
}
const texts = (sim: Simulator) => sim.device.alarms.list().filter((a) => a.active).map((a) => a.text);
const stats = (f: (t: number) => number, t0: number, dur = 6, dt = 0.002) => {
  let mx = -Infinity, mn = Infinity, sum = 0, n = 0;
  for (let t = t0; t < t0 + dur; t += dt, n++) { const v = f(t); mx = Math.max(mx, v); mn = Math.min(mn, v); sum += v; }
  return { max: mx, min: mn, mean: sum / n };
};

describe('Druckkurven (Physiologie)', () => {
  it('arterielle Kurve: Maximum = systolisch, Minimum = diastolisch, MAD physiologisch (≈ dia + 1/3 Amplitude)', () => {
    for (const hr of [50, 72, 110, 150]) {
      const sim = boot();
      const p = sim.device.physio;
      p.set({ rhythm: 'SR', hr, sys: 120, dia: 80 }, 6.3);
      run(sim, 6300, 30000);
      const s = stats((t) => p.art(t), 22);
      expect(s.max).toBeGreaterThan(117); expect(s.max).toBeLessThan(123);
      expect(s.min).toBeGreaterThan(77); expect(s.min).toBeLessThan(83);
      expect(s.mean).toBeGreaterThan(88); expect(s.mean).toBeLessThan(102);
    }
  });
  it('Kreislaufstillstand: Druck fällt auf den mittleren Füllungsdruck; HLW erzeugt Druckspitzen 60–90 mmHg', () => {
    const p = new Physiology();
    p.set({ rhythm: 'VF', pulse: false, sys: 0, dia: 0 } as any, 0);
    const still = stats((t) => p.art(t), 20, 4);
    expect(still.max - still.min).toBeLessThan(0.5);
    expect(still.mean).toBeGreaterThan(8); expect(still.mean).toBeLessThan(18);
    p.set({ cpr: true, cprRate: 110 }, 24);
    const cpr = stats((t) => p.art(t), 30, 4);
    expect(cpr.max).toBeGreaterThan(60); expect(cpr.max).toBeLessThan(90);
    expect(cpr.min).toBeLessThan(20);
  });
  it('ZVD: Mittel ≈ eingestellter Wert; Kanonen-a-Wellen beim AV-Block III°, keine a-Welle bei Vorhofflimmern', () => {
    const amp = (rhythm: string, hr: number) => {
      const sim = boot();
      const p = sim.device.physio;
      p.set({ rhythm: rhythm as any, hr, cvp: 8, rr: 0 }, 6.3);
      run(sim, 6300, 32000);
      return stats((t) => p.cvp(t), 22, 8);
    };
    const sr = amp('SR', 72), avb = amp('AVB3', 40), af = amp('AF', 72);
    expect(sr.mean).toBeGreaterThan(6.5); expect(sr.mean).toBeLessThan(10);
    expect(avb.max - avb.min).toBeGreaterThan(sr.max - sr.min + 3);
    expect(af.max - af.min).toBeLessThan(sr.max - sr.min);
  });
});

describe('IBD am Gerät', () => {
  it('ohne Kalibrierung „NON CAL“: kein Messwert, keine Kurve, kein Alarm (GAN S. 151)', () => {
    const sim = boot();
    const d = sim.device;
    d.physio.set({ sys: 60, dia: 35 }, 6.3);
    d.monitor.setSensors({ ibp: ['art', 'none', 'none', 'none'] }, 6.3);
    run(sim, 6300, 20000);
    expect(d.monitor.ibpStatus(1)).toBe('noncal');
    expect(d.monitor.measured.ibp[0]).toBeNull();
    expect(d.monitor.ibp(1, 20)).toBeNull();
    expect(texts(sim).some((x) => x.startsWith('P1'))).toBe(false);
  });
  it('Kalibrierung über Hauptmenü IBD → Kalibrierung P1 dauert ca. 5 s, danach Werte sys/dia (MAD)', () => {
    const sim = boot();
    const d = sim.device;
    d.physio.set({ rhythm: 'SR', hr: 72, sys: 124, dia: 78 }, 6.3);
    d.monitor.setSensors({ ibp: ['art', 'none', 'none', 'none'] }, 6.3);
    (d as any).openSubmenu('IBD', 'Kalibrierung P1', 6400);
    run(sim, 6400, 9000);
    expect(d.monitor.ibpStatus(1)).toBe('cal');
    run(sim, 9000, 16000);
    expect(d.monitor.ibpStatus(1)).toBe('ok');
    const v = d.monitor.measured.ibp[0]!;
    expect(Math.abs(v.sys - 124)).toBeLessThanOrEqual(3);
    expect(Math.abs(v.dia - 78)).toBeLessThanOrEqual(3);
    expect(v.mean).toBeGreaterThan(v.dia); expect(v.mean).toBeLessThan(v.sys);
    expect(d.monitor.trend.at(-1)?.ibp?.[0]).not.toBeNull();
  });
  it('Grenzwerte nach GAN Tab. A-6 und „P(X) < [ZAHL] mmHg“ mit hoher Priorität', () => {
    const sim = boot();
    const d = sim.device;
    expect(d.alarms.limits.P1sys).toMatchObject({ low: 80, high: 180 });
    expect(d.alarms.limits.P4dia).toMatchObject({ low: 50, high: 100 });
    expect(LIMIT_RANGES.P1sys).toMatchObject({ low: [-50, 200], high: [0, 300] });
    d.monitor.setSensors({ ibp: ['art', 'none', 'none', 'none'] }, 6.3);
    d.monitor.ibpCalibrate(1, 6.3);
    run(sim, 6300, 12000);
    d.physio.set({ sys: 70, dia: 40 }, 12);
    run(sim, 12000, 22000);
    const a = d.alarms.list().filter((x) => x.active && x.text === 'P1 < 80 mmHg');
    expect(a).toHaveLength(1);
    expect(a[0].priority).toBe('high');
    expect(texts(sim)).toContain('P1 < 50 mmHg');
  });
  it('Transducer gelöst → „IBD-P1-Sensor lose“; Kalibrieren ohne Kabel → „IBD-P2-Kabel lose“; Fehler → „IBD-Kalibrierfehler“', () => {
    const sim = boot();
    const d = sim.device;
    d.monitor.setSensors({ ibp: ['art', 'none', 'cvp', 'none'] }, 6.3);
    d.monitor.ibpCalibrate(1, 6.3);
    d.monitor.ibpCalibrate(2, 6.3);
    run(sim, 6300, 12000);
    expect(texts(sim)).toContain('IBD-P2-Kabel lose');
    d.monitor.setSensors({ ibp: ['none', 'none', 'cvp', 'none'] }, 12);
    run(sim, 12000, 19000);
    expect(texts(sim)).toContain('IBD-P1-Sensor lose');
    const rec = d.alarms.list().find((x) => x.text === 'IBD-P1-Sensor lose')!;
    expect(rec.short).toBe('P1-Sensor lose');
    // P3 war nie kalibriert: kein Sensor-lose-Alarm
    d.monitor.setSensors({ ibp: ['none', 'none', 'none', 'none'] }, 19);
    run(sim, 19000, 26000);
    expect(texts(sim)).not.toContain('IBD-P3-Sensor lose');
    d.monitor.setSensors({ ibp: ['none', 'none', 'none', 'art'], ibpCalFail: true }, 26);
    d.monitor.ibpCalibrate(4, 26);
    run(sim, 26000, 32000);
    expect(texts(sim)).toContain('IBD-Kalibrierfehler');
    expect(d.monitor.ibpStatus(4)).toBe('noncal');
  });
  it('Transducer 10 cm über dem Referenzpunkt misst ≈ 7 mmHg zu niedrig (hydrostatisch)', () => {
    const sim = boot();
    const d = sim.device;
    d.physio.set({ cvp: 8 }, 6.3);
    d.monitor.setSensors({ ibp: ['cvp', 'none', 'none', 'none'] }, 6.3);
    d.monitor.ibpCalibrate(1, 6.3);
    run(sim, 6300, 14000);
    const ok = d.monitor.measured.ibp[0]!.mean;
    d.monitor.setSensors({ ibpHeightCm: [10, 0, 0, 0] }, 14);
    run(sim, 14000, 20000);
    expect(ok - d.monitor.measured.ibp[0]!.mean).toBeGreaterThanOrEqual(6);
    expect(ok - d.monitor.measured.ibp[0]!.mean).toBeLessThanOrEqual(9);
  });
  it('Kontextmenü wie GAN Bild 6-37: P1, Messort, Alarm AUS, Auto. Grenzen, Kalibrierung', () => {
    const sim = boot();
    const d = sim.device;
    const rows = ctxRows({ kind: 'param', id: 'P1' }, d.cfg, d.alarms, ['AP', 'VP', 'IBD', 'ICP']).map((r) => r.label);
    expect(rows).toEqual(['P1', 'AP', 'Alarm AUS', 'Auto.  Grenzen', 'Kalibrierung']);
  });
  it('Alarm AUS wird wieder aktiv, wenn das Parameterfeld aus der Ansicht entfernt wird (GAN S. 174)', () => {
    const sim = boot();
    const d = sim.device;
    d.alarms.setParamAlarm(['P1sys', 'P1dia'], false); // P1 nicht angezeigt
    d.alarms.setParamAlarm(['HF'], false); // HF angezeigt
    run(sim, 6300, 7000);
    expect(d.alarms.limits.P1sys.on).toBe(true);
    expect(d.alarms.limits.P1dia.on).toBe(true);
    expect(d.alarms.limits.HF.on).toBe(false);
  });
});
