import { describe, expect, it } from 'vitest';
import { DEFAULT_PATIENT, Physiology, Simulator, type PatientState, type Sensors } from '../src';

/** Befehle kommen über das Netz (Instruktor-Tablet, Szenario-Dateien): das Gerät prüft selbst, was es übernimmt. */
describe('Patientenwerte von außen: Prüfung im Gerät', () => {
  const fresh = () => { const p = new Physiology(); p.set({ ...DEFAULT_PATIENT }, 0); return p; };
  const finite = (s: PatientState) => Object.entries(s).filter(([, v]) => typeof v === 'number').every(([, v]) => Number.isFinite(v as number));

  it('falscher Typ, NaN, Unendlich und unbekannte Schlüssel werden verworfen', () => {
    const p = fresh();
    p.set({ hr: 'abc', spo2: NaN, sys: Infinity, pulse: 'ja', cpr: 1, foo: 3, etco2: null } as unknown as Partial<PatientState>, 1);
    expect(finite(p.state)).toBe(true);
    expect(p.state).toMatchObject({ hr: 72, spo2: 97, sys: 128, pulse: true, cpr: false, etco2: 38 });
    expect('foo' in p.state).toBe(false);
  });

  it('Werte außerhalb des physikalisch Möglichen werden begrenzt', () => {
    const p = fresh();
    p.set({ rhythm: 'AF', hr: 5000, temp1: 300, temp2: -100, perfusionIndex: 99, muscleArtifact: 7, motionArtifact: -2, pvcPerMin: 900,
      vfAmplitudeMv: 50, stElevationMv: 9, cprRate: 5000, pacingThresholdMa: -5, etco2: 999, rr: 500, sys: 2000, dia: 1500 }, 1);
    const s = p.state;
    expect(s.hr).toBeLessThanOrEqual(300);
    expect(s.temp1).toBeLessThanOrEqual(60); // Sondentemperatur: auch außerhalb des Messbereichs 12–50 °C möglich
    expect(s.temp2).toBeGreaterThanOrEqual(-10);
    expect(s.perfusionIndex).toBeLessThanOrEqual(20);
    expect(s.muscleArtifact).toBe(1);
    expect(s.motionArtifact).toBe(0);
    expect(s.pvcPerMin).toBeLessThanOrEqual(60);
    expect(s.vfAmplitudeMv).toBeLessThanOrEqual(3);
    expect(s.stElevationMv).toBeLessThanOrEqual(1);
    expect(s.cprRate).toBeLessThanOrEqual(200);
    expect(s.pacingThresholdMa).toBeGreaterThanOrEqual(0);
    expect(s.etco2).toBeLessThanOrEqual(150);
    expect(s.rr).toBeLessThanOrEqual(80);
    expect(s.sys).toBeLessThanOrEqual(300);
  });

  it('extreme Frequenz bringt die Schlagerzeugung nicht zum Erliegen', () => {
    const p = fresh();
    p.set({ rhythm: 'AF', hr: 1e9 }, 1);
    const t0 = performance.now();
    for (let t = 1; t < 61; t += 0.25) p.advance(t);
    expect(performance.now() - t0).toBeLessThan(2000);
    const n = p.beatsBetween(30, 60).filter((b) => b.kind !== 'Pblocked').length;
    expect(n).toBeLessThanOrEqual(30 * 300 / 60 * 1.5);
  });
});

describe('Sensoren von außen: Prüfung im Gerät', () => {
  it('ungültige Sensorangaben werden verworfen, das Gerät läuft weiter', () => {
    const sim = new Simulator();
    const m = sim.device.monitor;
    m.setSensors({ electrodesOff: 'R', electrodesPoor: [1, 'X', 'L'], ibp: 'abc', ibpHeightCm: [1, NaN, 'x', 4, 5], pads: 'laser', spo2: 'ja', foo: 1 } as unknown as Partial<Sensors>, 1);
    const s = m.sensors;
    expect(s.electrodesOff).toEqual([]);
    expect(s.electrodesPoor).toEqual(['L']);
    expect(s.ibp).toEqual(['none', 'none', 'none', 'none']);
    expect(s.ibpHeightCm).toEqual([1, 0, 0, 4]);
    expect(s.pads).toBe('corpatch');
    expect(s.spo2).toBe(true);
    expect('foo' in s).toBe(false);
    expect(() => m.techState()).not.toThrow();
    m.setSensors({ ibp: ['art', 'weird', 'cvp', 'icp'], ibpHeightCm: [-500, 0, 0, 500] } as unknown as Partial<Sensors>, 2);
    expect(m.sensors.ibp).toEqual(['art', 'none', 'cvp', 'icp']);
    expect(m.sensors.ibpHeightCm).toEqual([-100, 0, 0, 100]);
  });
});
