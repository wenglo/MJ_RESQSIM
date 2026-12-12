/**
 * Störsignale und technische Alarme: physikalisch widerspruchsfrei (Einthoven), frequenzabhängig gefiltert,
 * Alarmtexte und Prioritäten wörtlich nach GAN Tab. 11-1.
 */
import { describe, expect, it } from 'vitest';
import { Simulator, analyzeRekg } from '../src';

const press = (sim: Simulator, c: any, t: number) => { sim.feed({ kind: 'down', control: c, t, source: 'test' }); for (let x = t; x <= t + 100; x += 50) sim.tick(x); sim.feed({ kind: 'up', control: c, t: t + 100, source: 'test' }); sim.tick(t + 100); };
const run = (sim: Simulator, a: number, b: number, s = 100) => { for (let x = a; x <= b; x += s) sim.tick(x); };
function boot() {
  const sim = new Simulator();
  press(sim, 'POWER', 0); run(sim, 200, 6200);
  return sim;
}
const texts = (sim: Simulator) => sim.device.alarms.list().filter((a) => a.active).map((a) => a.text);
const rms = (f: (t: number) => number, t0: number, n = 3000, dt = 0.001) => {
  let s = 0;
  for (let i = 0; i < n; i++) s += f(t0 + i * dt) ** 2;
  return Math.sqrt(s / n);
};

describe('EKG-Artefakte', () => {
  it('lose R-Elektrode: I, II, aVR, V-Ableitungen fallen aus, III bleibt (Einthoven)', () => {
    const sim = boot();
    const m = sim.device.monitor;
    m.setSensors({ ecg6: true, electrodesOff: ['R'] }, 6.3);
    expect(m.leadAvailable('III')).toBe(true);
    for (const l of ['I', 'II', 'aVR', 'aVL', 'aVF', 'V1', 'V6'] as const) expect(m.leadAvailable(l)).toBe(false);
    m.setSensors({ electrodesOff: ['V3'] }, 6.4);
    expect(m.leadAvailable('V3')).toBe(false);
    expect(m.leadAvailable('V2')).toBe(true);
    expect(m.leadAvailable('II')).toBe(true);
  });
  it('Störungen gehorchen dem Einthoven-Gesetz I + III = II (Zittern, Bewegung, schlechter Kontakt)', () => {
    const sim = boot();
    const d = sim.device;
    d.physio.set({ muscleArtifact: 1, motionArtifact: 0.8 }, 6.3);
    d.monitor.setSensors({ electrodesPoor: ['F', 'L'] }, 6.3);
    run(sim, 6300, 8000);
    for (let k = 0; k < 50; k++) {
      const t = 7 + k * 0.0137;
      const I = d.monitor.ecg('I', t)!, II = d.monitor.ecg('II', t)!, III = d.monitor.ecg('III', t)!;
      expect(Math.abs(I + III - II)).toBeLessThan(1e-5);
    }
  });
  it('Muskelzittern: im Monitoring (20-Hz-Filter) deutlich kleiner als im Diagnose-EKG (150 Hz)', () => {
    const sim = boot();
    const d = sim.device;
    d.physio.set({ rhythm: 'ASY', pulse: false, muscleArtifact: 1 }, 6.3);
    run(sim, 6300, 7000);
    const mon = rms((t) => d.monitor.ecg('I', t)!, 7);
    const diag = rms((t) => d.monitor.ecg('I', t, true)!, 7);
    expect(diag).toBeGreaterThan(2.5 * mon);
    expect(diag).toBeGreaterThan(0.05);
    expect(mon).toBeLessThan(0.1);
  });
  it('50-Hz-Brumm bei schlechtem Elektrodenkontakt nur, wenn der Netzfilter nicht auf 50 Hz steht', () => {
    const sim = boot();
    const d = sim.device;
    d.physio.set({ rhythm: 'ASY', pulse: false }, 6.3);
    d.monitor.setSensors({ electrodesPoor: ['F'] }, 6.3);
    run(sim, 6300, 7000);
    // 50-Hz-Anteil durch Korrelation mit Sinus/Kosinus
    const hum = () => {
      let c = 0, s = 0;
      for (let i = 0; i < 2000; i++) { const t = 7 + i / 2000; const v = d.monitor.ecg('II', t, true)!; c += v * Math.cos(2 * Math.PI * 50 * t); s += v * Math.sin(2 * Math.PI * 50 * t); }
      return (2 * Math.hypot(c, s)) / 2000;
    };
    const ok = hum();
    d.cfg.set('System.Einstellungen.mains', '60 Hz');
    run(sim, 7100, 7300);
    const wrong = hum();
    expect(wrong).toBeGreaterThan(0.1);
    expect(ok).toBeLessThan(0.02);
  });
  it('CPR-Artefakt in den Therapieelektroden 1–3 mV Spitze-Spitze mit Kompressionsfrequenz', () => {
    const sim = boot();
    const d = sim.device;
    d.monitor.setSensors({ padsContact: true }, 6.3);
    d.physio.set({ rhythm: 'ASY', pulse: false, cpr: true, cprRate: 110 }, 6.3);
    run(sim, 6300, 7000);
    let lo = Infinity, hi = -Infinity, cross = 0, prev = 0;
    for (let i = 0; i < 6000; i++) {
      const v = d.monitor.ecg('DE', 7 + i / 1000)!;
      lo = Math.min(lo, v); hi = Math.max(hi, v);
      if (prev < 0 && v >= 0) cross++;
      prev = v;
    }
    expect(hi - lo).toBeGreaterThan(1);
    expect(hi - lo).toBeLessThan(3);
    expect(Math.abs((cross / 6) * 60 - 110)).toBeLessThan(12);
  });
  it('Atemwegsobstruktion: Kapnogramm ohne Plateau, CO2 steigt bis zum Exspirationsende', () => {
    const sim = boot();
    const p = sim.device.physio;
    p.set({ co2Obstruction: true, rr: 12, etco2: 40 }, 6.3);
    const period = 5;
    const at = (x: number) => p.co2(period * 100 + x * period);
    expect(at(0.55)).toBeLessThan(0.75 * at(0.85));
    for (let x = 0.5; x < 0.85; x += 0.05) expect(at(x + 0.05)).toBeGreaterThan(at(x));
  });
});

describe('R-EKG trotz Störungen', () => {
  it('starkes Muskelzittern: Frequenz richtig, keine falschen Befunde, Rauschen ausgewiesen', () => {
    const sim = boot();
    const d = sim.device;
    d.monitor.setSensors({ ecg6: true }, 6.3);
    d.physio.set({ rhythm: 'SR', hr: 72, muscleArtifact: 1 }, 6.3);
    press(sim, 'SK5', 7000); run(sim, 7100, 17400, 20); press(sim, 'SK6', 17500);
    const a = analyzeRekg(d.rekgSnap(d.einsaetze[0].id, 1)!, {});
    expect(a.hr).toBe(72);
    expect(a.rhythm).toEqual(['Sinusrhythmus']);
    expect(a.findings).toEqual([]);
    expect(a.dur.qrs).toBeLessThan(110);
    expect(a.noiseUv).toBeGreaterThan(60);
  });
});

describe('Technische Alarme nach GAN Tab. 11-1', () => {
  it('lose Elektroden: „EKG-Elektr. R lose“ nach 30 s, bei mehreren „EKG-Elektroden lose“ (mittlere Priorität)', () => {
    const sim = boot();
    const d = sim.device;
    d.monitor.setSensors({ electrodesOff: ['R'] }, 6.3);
    run(sim, 6300, 20000);
    expect(texts(sim)).not.toContain('EKG-Elektr. R lose');
    run(sim, 20100, 38000);
    const a = d.alarms.list().find((x) => x.text === 'EKG-Elektr. R lose')!;
    expect(a.priority).toBe('medium');
    expect(a.short).toBe('Elektr. R lose');
    d.monitor.setSensors({ electrodesOff: ['R', 'F'] }, 38);
    run(sim, 38100, 70000);
    expect(texts(sim)).toContain('EKG-Elektroden lose');
  });
  it('gezogene Kabel und Sensoren: 4-pol. EKG-Kabel, Temperatursonde, CPR-Sensor', () => {
    const sim = boot();
    const d = sim.device;
    d.monitor.setSensors({ temp1: true, cprSensor: true }, 6.3);
    run(sim, 6300, 8000);
    expect(texts(sim).join()).not.toMatch(/Kabel lose|Sensor lose \(|T1-Sensor/);
    d.monitor.setSensors({ ecg4: false, temp1: false, cprSensor: false }, 8);
    run(sim, 8100, 45000);
    const t = texts(sim);
    expect(t).toContain('EKG-Kabel lose (4-pol.)');
    expect(t).toContain('T1-Sensor lose');
    expect(t).toContain('CPR-Sensor lose');
    expect(t).not.toContain('T2-Sensor lose');
  });
  it('Temperatur: Messbereich 12–50 °C, darunter „--,-“ und „T1-Sensor lose“', () => {
    const sim = boot();
    const d = sim.device;
    d.monitor.setSensors({ temp1: true }, 6.3);
    d.physio.set({ temp1: 33.2 }, 6.3);
    run(sim, 6300, 8000);
    expect(d.monitor.measured.t1).toBe(33.2);
    d.physio.set({ temp1: 10 }, 8);
    run(sim, 8100, 45000);
    expect(d.monitor.measured.t1).toBeNull();
    expect(texts(sim)).toContain('T1-Sensor lose');
    expect(d.monitor.trend[d.monitor.trend.length - 1].t1).toBeNull();
  });
  it('Oximetrie: Umgebungslicht → „Oxi: Interferenz“ ohne Werte; niedrige Perfusion → „Oxi: niedrige Perfusion“', () => {
    const sim = boot();
    const d = sim.device;
    d.monitor.setSensors({ spo2Light: true }, 6.3);
    run(sim, 6300, 14000);
    expect(texts(sim)).toContain('Oxi: Interferenz');
    expect(d.monitor.measured.spo2).toBeNull();
    d.monitor.setSensors({ spo2Light: false }, 14);
    d.physio.set({ perfusionIndex: 0.2 }, 14);
    run(sim, 14100, 50000);
    expect(texts(sim)).toContain('Oxi: niedrige Perfusion');
    expect(d.monitor.measured.spo2).not.toBeNull();
  });
  it('Alarm AUS am Parameter bestätigt den aktiven Alarm (GAN S. 28); NIBD sys und dia gemeinsam', () => {
    const sim = boot();
    const d = sim.device;
    d.physio.set({ rhythm: 'ST', hr: 150 }, 6.3);
    run(sim, 6300, 20000);
    expect(texts(sim)).toContain('HF > 140/min');
    d.alarms.setParamAlarm(['HF'], false);
    expect(d.alarms.list().map((a) => a.text)).not.toContain('HF > 140/min');
    d.alarms.setParamAlarm(['NIBDsys', 'NIBDdia'], false);
    expect(d.alarms.limits.NIBDdia.on).toBe(false);
  });
  it('NIBD bei Bewegung: „NIBD-Signal gestört“ als technischer Patientenalarm statt Messwert', () => {
    const sim = boot();
    const d = sim.device;
    d.monitor.setSensors({ nibdCuff: true }, 6.3);
    d.physio.set({ motionArtifact: 0.8 }, 6.3);
    d.monitor.nibdStart(6.4);
    run(sim, 6400, 40000);
    expect(d.monitor.nibd.last).toBeNull();
    const a = d.alarms.list().find((x) => x.text === 'NIBD-Signal gestört')!;
    expect(a.type).toBe('techPatient');
    expect(a.short).toBe('NIBD-Signal gest.');
  });
});
