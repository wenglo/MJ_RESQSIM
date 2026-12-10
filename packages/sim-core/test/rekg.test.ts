import { describe, it, expect } from 'vitest';
import { Simulator, analyzeRekg, type Lead, type PatientState } from '../src';

const press = (sim: Simulator, c: any, t: number) => { sim.feed({ kind: 'down', control: c, t, source: 'test' }); for (let x = t; x <= t + 100; x += 50) sim.tick(x); sim.feed({ kind: 'up', control: c, t: t + 100, source: 'test' }); sim.tick(t + 100); };
const run = (sim: Simulator, a: number, b: number, s = 20) => { for (let x = a; x <= b; x += s) sim.tick(x); };

/** R-EKG mit 12 Kanälen aufnehmen und auswerten */
function record(p: Partial<PatientState>) {
  const sim = new Simulator();
  press(sim, 'POWER', 0); run(sim, 200, 6200, 100);
  const d = sim.device;
  d.monitor.setSensors({ ecg6: true }, 6.3);
  d.physio.set(p, 6.3);
  press(sim, 'SK5', 7000);
  run(sim, 7100, 17400);
  press(sim, 'SK6', 17500);
  const snap = d.rekgSnap(d.einsaetze[0].id, 1)!;
  return analyzeRekg(snap);
}

describe('R-EKG-Vermessung', () => {
  it('Sinusrhythmus 72/min: plausible Zeiten, Normales EKG', () => {
    const a = record({ rhythm: 'SR', hr: 72 });
    expect(a.ok).toBe(true);
    expect(a.hr).toBeGreaterThanOrEqual(70); expect(a.hr).toBeLessThanOrEqual(74);
    expect(a.dur.qrs).toBeGreaterThan(50); expect(a.dur.qrs).toBeLessThan(120);
    expect(a.dur.pr).not.toBeNull();
    expect(a.dur.pr!).toBeGreaterThan(110); expect(a.dur.pr!).toBeLessThan(220);
    expect(a.dur.qt).toBeGreaterThan(280); expect(a.dur.qt).toBeLessThan(480);
    expect(a.rhythm).toEqual(['Sinusrhythmus']);
    expect(a.summary).toBe('Normales EKG');
    expect(Object.keys(a.leads).length).toBe(12);
    console.log(JSON.stringify({ dur: a.dur, axes: a.axes, st: a.steiltyp, cfg: (['I','II','III','aVR','aVL','aVF','V1','V2','V3','V4','V5','V6'] as Lead[]).map((l) => a.leads[l]!.config).join(' '), sok: a.sokolow }));
  });
  it('Sinustachykardie wird erkannt', () => {
    const a = record({ rhythm: 'ST', hr: 130 });
    expect(a.rhythm[0]).toBe('Sinustachykardie');
  });
  it('ST-Hebung → STEMI-Aussage', () => {
    const a = record({ rhythm: 'SR', hr: 72, stElevationMv: 0.4 } as Partial<PatientState>);
    console.log(a.stemi, a.findings, (['V1','V2','V3','V4','II','III','aVF'] as Lead[]).map((l) => a.leads[l]!.st));
    expect(a.stemi).not.toBeNull();
    expect(a.summary).toBe('Abnormales EKG');
  });
  it('Kammerflimmern: keine Vermessung', () => {
    const a = record({ rhythm: 'VF', pulse: false });
    expect(a.ok).toBe(false);
  });
});
