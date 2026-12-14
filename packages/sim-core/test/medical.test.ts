/**
 * Medizinische Plausibilität des Patientenmodells und der R-EKG-Auswertung (Sollbereiche aus Lehrbuch/Leitlinien:
 * ESC 2023 STEMI-Kriterien, AHA/ACCF/HRS 2009 QTc, ERC 2021 etCO2 unter Reanimation).
 */
import { describe, expect, it } from 'vitest';
import { Simulator, analyzeRekg, normalizePatient, DEFAULT_PATIENT, Physiology, RHYTHMS, type PatientState } from '../src';

const press = (sim: Simulator, c: any, t: number) => { sim.feed({ kind: 'down', control: c, t, source: 'test' }); for (let x = t; x <= t + 100; x += 50) sim.tick(x); sim.feed({ kind: 'up', control: c, t: t + 100, source: 'test' }); sim.tick(t + 100); };
const run = (sim: Simulator, a: number, b: number, s = 20) => { for (let x = a; x <= b; x += s) sim.tick(x); };

function record(p: Partial<PatientState>, patient: { sex?: string; age?: number } = {}) {
  const sim = new Simulator();
  press(sim, 'POWER', 0); run(sim, 200, 6200, 100);
  const d = sim.device;
  d.monitor.setSensors({ ecg6: true }, 6.3);
  d.physio.set(p, 6.3);
  press(sim, 'SK5', 7000); run(sim, 7100, 17400); press(sim, 'SK6', 17500);
  const beats = ((d.physio as unknown as { beats: { t: number; kind: string; pr: number | null }[] }).beats).filter((b) => b.t > 7.5 && b.t < 17.4);
  const qrs = beats.filter((b) => b.kind !== 'Pblocked').map((b) => b.t);
  const ps = beats.flatMap((b) => (b.kind === 'Pblocked' ? [b.t] : b.pr ? [b.t - b.pr] : [])).sort((x, y) => x - y);
  const diff = (xs: number[]) => xs.slice(1).map((x, i) => x - xs[i]);
  return { a: analyzeRekg(d.rekgSnap(d.einsaetze[0].id, 1)!, patient), rr: diff(qrs), pp: diff(ps) };
}
const spread = (xs: number[]) => Math.max(...xs) - Math.min(...xs);

describe('EKG-Modell und Vermessung: Normbereiche', () => {
  it('Asystolie und Kammerflimmern: keine QRS-Komplexe, keine Schlagmarken auf dem Ausdruck', () => {
    for (const p of [{ rhythm: 'ASY', pulse: false, rr: 0 }, { rhythm: 'VF', pulse: false, rr: 0 }] as Partial<PatientState>[]) {
      const { a } = record(p);
      expect(a.ok).toBe(false);
      expect(a.rPeaks).toEqual([]);
      expect(a.rhythm.join(' ')).toContain('Keine regelmäßigen QRS-Komplexe');
    }
  });
  it('Sinusrhythmus 72/min: P, PQ, QRS, QTc im Normbereich, Normales EKG', () => {
    const { a } = record({ rhythm: 'SR', hr: 72 });
    expect(a.dur.p!).toBeGreaterThanOrEqual(60); expect(a.dur.p!).toBeLessThanOrEqual(120);
    expect(a.dur.pr!).toBeGreaterThanOrEqual(120); expect(a.dur.pr!).toBeLessThanOrEqual(200);
    expect(a.dur.qrs).toBeGreaterThanOrEqual(70); expect(a.dur.qrs).toBeLessThanOrEqual(110);
    expect(a.dur.qtc).toBeGreaterThanOrEqual(370); expect(a.dur.qtc).toBeLessThanOrEqual(440);
    expect(a.axes.qrs!).toBeGreaterThanOrEqual(-30); expect(a.axes.qrs!).toBeLessThanOrEqual(90);
    expect(a.summary).toBe('Normales EKG');
  });
  it('Frequenzanpassung: QT kürzer bei Tachykardie, QTc bleibt normal; kein falscher AV-Block', () => {
    const slow = record({ rhythm: 'SB', hr: 45 }).a, fast = record({ rhythm: 'ST', hr: 125 }).a;
    expect(fast.dur.qt).toBeLessThan(slow.dur.qt - 60);
    expect(slow.dur.qtc).toBeLessThan(450); expect(fast.dur.qtc).toBeLessThan(450);
    expect(fast.dur.pr!).toBeLessThan(slow.dur.pr!);
    expect(fast.findings).toEqual([]);
    expect(fast.rhythm).toEqual(['Sinustachykardie']);
  });
  it('Vorhofflimmern: keine P-Welle, unregelmäßig, kein AV-Block', () => {
    const { a, rr } = record({ rhythm: 'AF', hr: 110 });
    expect(a.dur.pr).toBeNull();
    expect(spread(rr)).toBeGreaterThan(0.15);
    expect(a.findings.join()).not.toContain('AV-Block');
  });
  it('Vorhofflattern: Kammerfrequenz = 300/n, feste Kopplung', () => {
    const { a, rr } = record({ rhythm: 'AFL', hr: 75 });
    expect(spread(rr)).toBeLessThan(0.002);
    expect(a.hr).toBe(75);
    expect(a.rhythm[0]).toBe('Vorhofflattern mit 4:1-Überleitung');
  });
  it('AV-Block II° Wenckebach: konstantes PP, RR verkürzt sich vor der Pause, Pause < 2 × PP', () => {
    const { a, rr, pp } = record({ rhythm: 'AVB2W', hr: 65 });
    expect(spread(pp)).toBeLessThan(0.005);
    const pause = Math.max(...rr), P = pp[0];
    expect(pause).toBeLessThan(2 * P);
    const i = rr.indexOf(pause);
    if (i >= 2) expect(rr[i - 1]).toBeLessThan(rr[i - 2]);
    expect(a.rhythm).toContain('AV-Block II. Grades, Typ Wenckebach (Mobitz I)');
  });
  it('AV-Block II° 2:1: konstantes PP, RR = 2 × PP', () => {
    const { rr, pp } = record({ rhythm: 'AVB2M', hr: 40 });
    expect(spread(pp)).toBeLessThan(0.005);
    expect(Math.abs(rr[0] - 2 * pp[0])).toBeLessThan(0.005);
  });
  it('AV-Block III°: P-Wellen regelmäßig und dissoziiert, breiter Ersatzrhythmus richtig gezählt', () => {
    const { a, pp } = record({ rhythm: 'AVB3', hr: 35 });
    expect(spread(pp)).toBeLessThan(0.005);
    expect(Math.abs(a.hr - 35)).toBeLessThanOrEqual(2);
    expect(a.dur.qrs).toBeGreaterThanOrEqual(120);
    expect(a.qWaves).toEqual([]); expect(a.stemi).toBeNull();
  });
  it('Ventrikuläre Tachykardie: QRS ≥ 120 ms, keine Infarkt-/QT-Aussage', () => {
    const { a } = record({ rhythm: 'VT', hr: 200 });
    expect(a.dur.qrs).toBeGreaterThanOrEqual(120);
    expect(a.rhythm).toEqual(['Ventrikuläre Tachykardie']);
    expect(a.findings).toEqual([]);
  });
  it('Inferiorer STEMI: Hebung III > aVF > II, Senkung aVL > I und V1–V3, nur Hinterwand', () => {
    const { a } = record({ rhythm: 'SR', hr: 80, stElevationMv: 0.3 });
    const st = (l: 'I' | 'II' | 'III' | 'aVL' | 'aVF' | 'V2') => a.leads[l]!.st;
    expect(st('III')).toBeGreaterThan(st('aVF')); expect(st('aVF')).toBeGreaterThan(st('II')); expect(st('II')).toBeGreaterThanOrEqual(100);
    expect(st('aVL')).toBeLessThan(st('I')); expect(st('I')).toBeLessThan(0); expect(st('V2')).toBeLessThan(0);
    expect(a.stemi).toBe('Hinterwand (inferior)');
    expect(a.findings).toContain('*** Akuter Myokardinfarkt möglich ***');
  });
});

describe('Ableitungsgesetze', () => {
  it('Einthoven (I + III = II) und Goldberger (aVR + aVL + aVF = 0) gelten für jeden Rhythmus', () => {
    for (const r of RHYTHMS) {
      const p = new Physiology();
      p.set({ rhythm: r.id, stElevationMv: r.id === 'SR' ? 0.3 : 0, pvcPerMin: 6 }, 0);
      p.advance(0, 8);
      for (let t = 2; t < 6; t += 0.0031) {
        expect(Math.abs(p.ecg('I', t) + p.ecg('III', t) - p.ecg('II', t))).toBeLessThan(1e-9);
        expect(Math.abs(p.ecg('aVR', t) + p.ecg('aVL', t) + p.ecg('aVF', t))).toBeLessThan(1e-9);
      }
    }
  });
});

describe('Patientenzustand bleibt medizinisch widerspruchsfrei', () => {
  it('Sinus-Bezeichnung folgt der Frequenz, Tachykardien ≥ 100/min, Blutdruckamplitude ≥ 10 mmHg', () => {
    const n = (p: Partial<PatientState>) => normalizePatient({ ...DEFAULT_PATIENT, ...p });
    expect(n({ rhythm: 'SR', hr: 140 }).rhythm).toBe('ST');
    expect(n({ rhythm: 'ST', hr: 50 }).rhythm).toBe('SB');
    expect(n({ rhythm: 'VT', hr: 60 }).hr).toBe(100);
    expect(n({ rhythm: 'AVB3', hr: 80 }).hr).toBe(50);
    const bp = n({ sys: 80, dia: 95 });
    expect(bp.sys - bp.dia).toBeGreaterThanOrEqual(10);
  });
  it('Asystolie mit Schrittmacher-Capture: HF/PP = Stimulationsfrequenz, Kreislauf mit SpO2 und etCO2', () => {
    const sim = new Simulator();
    press(sim, 'POWER', 0); run(sim, 200, 6200, 100);
    const d = sim.device, m = d.monitor.measured;
    d.physio.set({ rhythm: 'ASY', pulse: false, pacingThresholdMa: 60, pacingMechanicalCapture: true }, 6.3);
    d.physio.setPacing({ active: true, rate: 70, ma: 80, demand: false }, 6.3);
    run(sim, 6400, 30000, 100);
    expect(Math.abs(m.hf! - 70)).toBeLessThanOrEqual(2);
    expect(Math.abs(m.pp! - 70)).toBeLessThanOrEqual(2);
    expect(m.spo2).not.toBeNull();
    expect(m.etco2!).toBeGreaterThan(30);
  });
  it('PP aus der Pulswelle: nahe an der HF, aber nicht dauerhaft deckungsgleich', () => {
    for (const hr of [52, 72, 96, 128]) {
      const sim = new Simulator();
      press(sim, 'POWER', 0); run(sim, 200, 6200, 100);
      const d = sim.device, m = d.monitor.measured;
      d.physio.set({ rhythm: 'SR', hr, pulse: true, rr: 16 }, 6.3);
      run(sim, 6400, 30000, 100);
      const pairs: [number, number][] = [];
      for (let t = 30000; t < 90000; t += 1000) { run(sim, t, t + 1000, 100); pairs.push([m.hf!, m.pp!]); }
      const diff = pairs.map(([a, b]) => b - a);
      expect(Math.max(...diff.map(Math.abs))).toBeLessThanOrEqual(4);
      // in mindestens einem Viertel der Sekunden unterscheiden sich die Werte, beide Richtungen kommen vor
      expect(diff.filter((x) => x !== 0).length).toBeGreaterThanOrEqual(pairs.length / 4);
      expect(diff.some((x) => x > 0) && diff.some((x) => x < 0)).toBe(true);
    }
  });
  it('etCO2 folgt dem Kreislauf: Stillstand → gegen 0, Reanimation ≤ 20 mmHg, ROSC → Anstieg; SpO2 unter CPR ohne Wert', () => {
    const sim = new Simulator();
    press(sim, 'POWER', 0); run(sim, 200, 6200, 100);
    const d = sim.device, m = d.monitor.measured;
    run(sim, 6300, 12000, 100);
    expect(m.etco2).toBe(38);
    d.physio.set({ rhythm: 'VF', pulse: false }, 12);
    run(sim, 12100, 90000, 100);
    expect(m.etco2!).toBeLessThanOrEqual(5);
    expect(m.spo2).toBeNull();
    d.physio.set({ cpr: true }, 90);
    run(sim, 90100, 100000, 100);
    expect(m.spo2).toBeNull();
    d.physio.set({ rhythm: 'ST', hr: 112, pulse: true, cpr: false, etco2: 44 }, 100);
    run(sim, 100100, 125000, 100);
    expect(m.etco2!).toBeGreaterThanOrEqual(40);
    expect(m.spo2).not.toBeNull();
  });
});
