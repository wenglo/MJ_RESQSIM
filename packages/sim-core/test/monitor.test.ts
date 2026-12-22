/**
 * Monitor-Messfunktionen gegen GAN V4.3 (Kap. 6, Anhang Technische Daten): Mess- und Anzeigebereiche,
 * Herzfrequenzbestimmung, Mittelung, Bereitschaftszeiten, NIBD-Ablauf, Trend, Auto Kurve.
 */
import { describe, expect, it } from 'vitest';
import { Simulator, DISPLAY_RANGE, NIBD_RANGE, IBP_SCALES, NIBD_INTERVALS, dialogById } from '../src';

const press = (sim: Simulator, c: any, t: number) => { sim.feed({ kind: 'down', control: c, t, source: 'test' }); for (let x = t; x <= t + 100; x += 50) sim.tick(x); sim.feed({ kind: 'up', control: c, t: t + 100, source: 'test' }); sim.tick(t + 100); };
const run = (sim: Simulator, a: number, b: number, s = 100) => { for (let x = a; x <= b; x += s) sim.tick(x); };
function boot() {
  const sim = new Simulator();
  press(sim, 'POWER', 0); run(sim, 200, 6200);
  return sim;
}
const texts = (sim: Simulator) => sim.device.alarms.list().filter((a) => a.active).map((a) => a.text);

describe('Herzfrequenz (GAN Anhang: 18–300/min, Mittel aus 6 von 9 RR-Intervallen)', () => {
  it('Sinusrhythmus: angezeigte HF = eingestellte HF', () => {
    for (const hr of [40, 72, 130, 180]) {
      const sim = boot();
      sim.device.physio.set({ rhythm: 'SR', hr }, 6.3);
      run(sim, 6300, 25000);
      expect(Math.abs(sim.device.monitor.measured.hf! - hr)).toBeLessThanOrEqual(1);
      expect(sim.device.monitor.measured.hfSource).toBe('EKG');
    }
  });
  it('einzelne VES verfälschen die HF kaum (Extremintervalle werden verworfen)', () => {
    const sim = boot();
    sim.device.physio.set({ rhythm: 'SR', hr: 72, pvcPerMin: 6 }, 6.3);
    const seen: number[] = [];
    for (let x = 20000; x <= 60000; x += 500) { run(sim, x - 400, x); seen.push(sim.device.monitor.measured.hf!); }
    for (const v of seen) expect(Math.abs(v - 72)).toBeLessThanOrEqual(6);
  });
  it('Asystolie: HF fällt innerhalb weniger Sekunden auf 0', () => {
    const sim = boot();
    sim.device.physio.set({ rhythm: 'SR', hr: 72 }, 6.3);
    run(sim, 6300, 20000);
    sim.device.physio.set({ rhythm: 'ASY', pulse: false } as any, 20);
    run(sim, 20000, 26000);
    expect(sim.device.monitor.measured.hf).toBe(0);
  });
  it('Anzeigebereich laut Anhang', () => {
    expect(DISPLAY_RANGE.hf).toEqual([18, 300]);
    expect(DISPLAY_RANGE.pp).toEqual([25, 240]);
    expect(DISPLAY_RANGE.etco2).toEqual([1, 100]);
    expect(DISPLAY_RANGE.af).toEqual([3, 150]);
    expect(DISPLAY_RANGE.cpr).toEqual([70, 150]);
  });
  it('ohne EKG: HF aus der Pulsoximetrie (PP); ohne beides „--“', () => {
    const sim = boot();
    const d = sim.device;
    d.physio.set({ rhythm: 'SR', hr: 88 }, 6.3);
    d.monitor.setSensors({ ecg4: false }, 6.3);
    run(sim, 6300, 25000);
    expect(d.monitor.measured.hfSource).toBe('PP');
    expect(Math.abs(d.monitor.measured.hf! - 88)).toBeLessThanOrEqual(1);
    d.monitor.setSensors({ spo2: false }, 25);
    run(sim, 25000, 27000);
    expect(d.monitor.measured.hf).toBeNull();
  });
});

describe('Pulsoximetrie', () => {
  it('SpO2 wird gemittelt (8 s): Abfall erscheint verzögert, dann vollständig', () => {
    const sim = boot();
    const d = sim.device;
    run(sim, 6300, 20000);
    d.physio.set({ spo2: 80 }, 20);
    run(sim, 20000, 22000);
    expect(d.monitor.measured.spo2!).toBeGreaterThan(88);
    run(sim, 22000, 60000);
    expect(d.monitor.measured.spo2).toBe(80);
  });
  it('nach dem Anlegen erst nach Einschwingzeit ein Wert; ohne Kreislauf kein Wert', () => {
    const sim = boot();
    const d = sim.device;
    d.monitor.setSensors({ spo2: false }, 6.3);
    run(sim, 6300, 10000);
    d.monitor.setSensors({ spo2: true }, 10);
    run(sim, 10000, 13000);
    expect(d.monitor.measured.spo2).toBeNull();
    run(sim, 13000, 20000);
    expect(d.monitor.measured.spo2).not.toBeNull();
    d.physio.set({ rhythm: 'VF', pulse: false } as any, 20);
    run(sim, 20000, 23000);
    expect(d.monitor.measured.spo2).toBeNull();
    expect(d.monitor.measured.pp).toBeNull();
  });
  it('Plethamplitude wächst mit dem Perfusionsindex', () => {
    const sim = boot();
    const d = sim.device;
    const amp = (pi: number, t0: number) => {
      d.physio.set({ perfusionIndex: pi }, t0);
      run(sim, t0 * 1000, t0 * 1000 + 5000);
      let mx = -Infinity, mn = Infinity;
      for (let t = t0 + 2; t < t0 + 5; t += 0.01) { const v = d.monitor.pleth(t)!; mx = Math.max(mx, v); mn = Math.min(mn, v); }
      return mx - mn;
    };
    expect(amp(5, 10)).toBeGreaterThan(amp(0.5, 20) * 1.5);
  });
});

describe('Kapnografie (GAN Anhang: Bereitschaft ca. 5 s, etCO2 1–100 mmHg, AF 3–150/min)', () => {
  it('Werte erst nach der Bereitschaftszeit', () => {
    const sim = boot();
    const d = sim.device;
    d.monitor.setSensors({ co2: false }, 6.3);
    run(sim, 6300, 8000);
    d.monitor.setSensors({ co2: true }, 8);
    run(sim, 8000, 12500);
    expect(d.monitor.measured.etco2).toBeNull();
    run(sim, 12500, 14000);
    expect(d.monitor.measured.etco2).not.toBeNull();
  });
  it('außerhalb des Anzeigebereichs „--“', () => {
    const sim = boot();
    const d = sim.device;
    d.physio.set({ rr: 2 }, 6.3);
    run(sim, 6300, 15000);
    expect(d.monitor.measured.af).toBeNull();
    d.physio.set({ rr: 14, etco2: 120 }, 15);
    run(sim, 15000, 40000);
    expect(d.monitor.measured.af).toBe(14);
    expect(d.monitor.measured.etco2).toBeNull();
  });
  it('CO2-Apnoe erst nach 20 s ohne Atemzug (ANNAHME)', () => {
    const sim = boot();
    sim.device.physio.set({ rr: 0 }, 6.3);
    run(sim, 6300, 24000);
    expect(texts(sim)).not.toContain('CO2-Apnoe');
    run(sim, 24000, 28000);
    expect(texts(sim)).toContain('CO2-Apnoe');
  });
});

describe('CPR-Sensor', () => {
  it('Kompressionsfrequenz nur im Messbereich 70–150/min', () => {
    const sim = boot();
    const d = sim.device;
    d.monitor.setSensors({ cprSensor: true }, 6.3);
    d.physio.set({ cpr: true, cprRate: 110 }, 6.3);
    expect(d.monitor.cprRate()).toBe(110);
    d.physio.set({ cprRate: 160 }, 7);
    expect(d.monitor.cprRate()).toBeNull();
    d.physio.set({ cprRate: 60 }, 8);
    expect(d.monitor.cprRate()).toBeNull();
  });
});

describe('NIBD (GAN Kap. 6.8, Anhang)', () => {
  const measure = (sim: Simulator, t0: number, t1 = t0 + 80000) => {
    const d = sim.device;
    d.monitor.setSensors({ nibdCuff: true }, t0 / 1000);
    expect(d.monitor.nibdStart(t0 / 1000)).toBe(true);
    for (let x = t0; x <= t1 && (x === t0 || d.monitor.nibd.phase !== 'idle'); x += 100) sim.tick(x);
    return d.monitor.nibd;
  };
  it('Messung liefert eingestellte Werte, MAD = dia + 1/3 Amplitude, Initialdruck passt sich an (sys + 30)', () => {
    const sim = boot();
    sim.device.physio.set({ sys: 132, dia: 84 }, 6.3);
    const n = measure(sim, 7000);
    expect(n.error).toBeNull();
    expect(n.last).toMatchObject({ sys: 132, dia: 84, map: 100 });
    expect(n.initial).toBe(160);
  });
  it('Aufpumpen auf den Initialdruck 160 mmHg dauert ≈ 13 s wie am Gerät (Aufnahme NIBD.m4a: Pumpe 13,2 s)', () => {
    const sim = boot();
    const d = sim.device;
    d.monitor.setSensors({ nibdCuff: true }, 7);
    expect(d.monitor.nibd.initial).toBe(160);
    d.monitor.nibdStart(7);
    let x = 7000;
    while (d.monitor.nibd.phase === 'inflating' && x < 40000) sim.tick((x += 100));
    expect((x - 7000) / 1000).toBeGreaterThan(12.5);
    expect((x - 7000) / 1000).toBeLessThan(14);
  });
  it('systolisch über dem Aufpumpdruck: einmal nachpumpen, dann messen', () => {
    const sim = boot();
    sim.device.physio.set({ sys: 190, dia: 100 }, 6.3);
    let maxCuff = 0;
    const d = sim.device;
    d.monitor.setSensors({ nibdCuff: true }, 7);
    d.monitor.nibdStart(7);
    const phases: string[] = [];
    for (let x = 7000; x < 100000 && (x === 7000 || d.monitor.nibd.phase !== 'idle'); x += 100) {
      sim.tick(x); maxCuff = Math.max(maxCuff, d.monitor.nibd.cuff);
      if (phases.at(-1) !== d.monitor.nibd.phase) phases.push(d.monitor.nibd.phase);
    }
    // erneutes Aufpumpen (Pumpton läuft in der Phase „inflating“) um 50 mmHg über den Initialdruck 160
    expect(phases).toEqual(['inflating', 'deflating', 'inflating', 'deflating', 'idle']);
    expect(maxCuff).toBe(210);
    expect(d.monitor.nibd.last).toMatchObject({ sys: 190, dia: 100 });
  });
  it('Werte außerhalb des Messbereichs der Patientengruppe: „NIBD außerhalb Meßbereich“', () => {
    expect(NIBD_RANGE['Erw.'].sys).toEqual([40, 260]);
    expect(NIBD_RANGE.Kind.sys).toEqual([40, 160]);
    expect(NIBD_RANGE.Neonat.map).toEqual([26, 110]);
    const sim = boot();
    sim.device.physio.set({ sys: 270, dia: 120 }, 6.3);
    const n = measure(sim, 7000);
    expect(n.last).toBeNull();
    expect(n.error).toBe('NIBD außerhalb Meßbereich');
    run(sim, 7000 + 81000, 7000 + 90000);
    expect(texts(sim)).toContain('NIBD außerhalb Meßbereich');
    const sim2 = boot();
    sim2.device.monitor.nibd.mode = 'Kind';
    sim2.device.monitor.nibd.initial = 120;
    sim2.device.physio.set({ sys: 165, dia: 90 }, 6.3);
    expect(measure(sim2, 7000).error).toBe('NIBD außerhalb Meßbereich');
  });
  it('Intervallmessung: nächste Messung nach dem eingestellten Intervall; Verlauf höchstens 5 Messungen', () => {
    const sim = boot();
    const d = sim.device;
    d.monitor.nibdSetAuto(true);
    d.monitor.nibd.intervalMin = 1;
    const n = measure(sim, 7000);
    const end = n.last!.t;
    expect(n.nextAt).toBeCloseTo(end + 60, 5);
    for (let x = 7000; x < 7000 + 6 * 75000; x += 200) sim.tick(x + 81000);
    expect(d.monitor.nibd.history.length).toBe(5);
  });
  it('„NIBD aufpumpen unmöglich“ erlischt, sobald die Manschette angelegt wird', () => {
    const sim = boot();
    const d = sim.device;
    d.monitor.setSensors({ nibdCuff: false }, 6.3);
    expect(d.monitor.nibdStart(6.3)).toBe(false);
    run(sim, 6300, 8000);
    expect(texts(sim)).toContain('NIBD aufpumpen unmöglich');
    expect(d.alarms.topActive()?.text).toBe('NIBD aufpumpen unmöglich');
    d.monitor.setSensors({ nibdCuff: true }, 8);
    run(sim, 8000, 9000);
    expect(texts(sim)).not.toContain('NIBD aufpumpen unmöglich');
    expect(d.alarms.topActive()).toBeNull();
    expect(d.monitor.nibdStart(14)).toBe(true);
  });
  it('Intervallmessung ohne Manschette: ein Fehler je Intervall, kein Dauerversuch', () => {
    const sim = boot();
    const d = sim.device;
    d.monitor.nibdSetAuto(true);
    d.monitor.nibd.intervalMin = 1;
    measure(sim, 7000);
    d.monitor.setSensors({ nibdCuff: false }, 60);
    let errs = 0;
    const prev = d.monitor.onNibd!;
    d.monitor.onNibd = (r, e) => { if (e) errs++; prev(r, e); };
    run(sim, 60000, 130000);
    expect(errs).toBe(1);
    expect(d.monitor.nibd.nextAt!).toBeGreaterThan(130);
  });
  it('Feld bleibt in Alarmfarbe, solange die Grenze verletzt ist – auch nach Bestätigung; Alarm AUS beendet es (GAN S. 29)', () => {
    const sim = boot();
    const d = sim.device;
    d.physio.set({ sys: 186, dia: 102 }, 6.3);
    measure(sim, 7000);
    const t1 = 7000 + 40000;
    run(sim, t1, t1 + 7000);
    expect(d.alarms.violated('NIBDdia')).toBe(true);
    d.alarms.acknowledgeTop();
    run(sim, t1 + 7000, t1 + 8000);
    expect(d.alarms.violated('NIBDdia')).toBe(true);
    d.alarms.setParamAlarm(['NIBDsys', 'NIBDdia'], false);
    run(sim, t1 + 8000, t1 + 9000);
    expect(d.alarms.violated('NIBDdia')).toBe(false);
  });
  it('Konfiguration: Intervalle 1, 2, 3, 5, 10, 15, 30, 60 min (GAN Anhang)', () => {
    expect(NIBD_INTERVALS).toEqual(['1 min', '2 min', '3 min', '5 min', '10 min', '15 min', '30 min', '60 min']);
    const f = dialogById('NIBD.Einstellungen')!.tabs.flatMap((x) => x.groups).flatMap((g) => g.fields).find((x) => x.id === 'interval')!;
    expect(f.kind).toMatchObject({ k: 'enum', options: NIBD_INTERVALS });
  });
});

describe('Trend', () => {
  it('Raster 5 s mit allen Messwerten; Reset leert Trend, NIBD und IBD-Kalibrierung', () => {
    const sim = boot();
    const d = sim.device;
    d.monitor.setSensors({ temp1: true, ibp: ['art', 'none', 'none', 'none'] }, 6.3);
    d.monitor.ibpCalibrate(1, 6.3);
    run(sim, 6300, 40000);
    const tr = d.monitor.trend;
    for (let i = 1; i < tr.length; i++) expect(tr[i].t - tr[i - 1].t).toBeGreaterThanOrEqual(5);
    const last = tr.at(-1)!;
    expect(last.hf).not.toBeNull();
    expect(last.spo2).not.toBeNull();
    expect(last.t1).not.toBeNull();
    expect(last.ibp?.[0]).not.toBeNull();
    d.monitor.reset();
    expect(d.monitor.trend).toHaveLength(0);
    expect(d.monitor.ibpStatus(1)).toBe('noncal');
  });
});

describe('IBD-Skalen (GAN Tab. 7-10)', () => {
  it('Auswahl Auto, 0–30 … 0–300 und symmetrische Bereiche bis ±50', () => {
    expect(IBP_SCALES).toEqual(['Auto', '0 - 30', '0 - 60', '0 - 120', '0 - 180', '0 - 300', '-10 - 10', '-20 - 20', '-30 - 30', '-40 - 40', '-50 - 50']);
    const f = dialogById('IBD.Einstellungen')!.tabs[0].groups.flatMap((g) => g.fields).find((x) => x.id === 'scale1')!;
    expect(f.kind).toMatchObject({ k: 'enum', options: IBP_SCALES });
  });
});

describe('Auto Kurve (GAN S. 168–171)', () => {
  it('beim Einschalten bleibt die konfigurierte Ansicht (Standard: EKG, Pleth)', () => {
    const sim = boot();
    run(sim, 6300, 20000);
    expect(sim.device.view().curves).toEqual(['II/DE', 'Pleth']);
  });
  it('IBD-Kurve erscheint nach Anschluss und Kalibrierung', () => {
    const sim = boot();
    const d = sim.device;
    d.monitor.setSensors({ ibp: ['art', 'none', 'none', 'none'] }, 6.3);
    run(sim, 6300, 8000);
    expect(d.view().curves).not.toContain('P1');
    d.monitor.ibpCalibrate(1, 8);
    run(sim, 8000, 14000);
    expect(d.view().curves).toContain('P1');
    expect(d.view().curves).toContain('II/DE');
  });
  it('ersetzt eine Kurve ohne Signal; mit „Auto Kurve“ aus oder negativer Skala keine Änderung', () => {
    const sim = boot();
    const d = sim.device;
    d.monitor.setSensors({ spo2: false }, 6.3);
    run(sim, 6300, 8000);
    d.monitor.setSensors({ ibp: ['art', 'cvp', 'none', 'none'] }, 8);
    d.cfg.set('IBD.Einstellungen.auto2', false);
    d.monitor.ibpCalibrate(1, 8);
    d.monitor.ibpCalibrate(2, 8);
    run(sim, 8000, 14000);
    expect(d.view().curves).toEqual(['II/DE', 'P1']); // Pleth ohne Sensor wurde ersetzt
    const sim2 = boot();
    sim2.device.cfg.set('IBD.Einstellungen.scale1', '-20 - 20');
    sim2.device.monitor.setSensors({ ibp: ['art', 'none', 'none', 'none'] }, 6.3);
    sim2.device.monitor.ibpCalibrate(1, 6.3);
    run(sim2, 6300, 13000);
    expect(sim2.device.view().curves).not.toContain('P1');
  });
  it('Pleth erscheint wieder, wenn der Sensor im Betrieb angeschlossen wird und Werte liefert', () => {
    const sim = boot();
    const d = sim.device;
    const v = d.view();
    d.dialogs.applyView({ ...v, curves: ['II/DE', 'CO2'] });
    d.monitor.setSensors({ spo2: false }, 6.3);
    run(sim, 6300, 8000);
    d.monitor.setSensors({ spo2: true }, 8);
    run(sim, 8000, 20000);
    expect(d.view().curves).toEqual(['II/DE', 'CO2', 'Pleth']);
  });
});

describe('Review-Korrekturen Alarme', () => {
  it('„Oxi-Sensor lose“/„CO2-Sensor lose“ nur, wenn der Sensor vorher angeschlossen war', () => {
    const sim = boot();
    const d = sim.device;
    d.monitor.setSensors({ spo2: false, co2: false }, 6.3);
    d.monitor.reset(); // Einsatzbeginn ohne SpO2/CO2
    run(sim, 6300, 15000);
    expect(texts(sim)).not.toContain('Oxi-Sensor lose');
    expect(texts(sim)).not.toContain('CO2-Sensor lose');
    d.monitor.setSensors({ spo2: true, co2: true }, 15);
    run(sim, 15000, 20000);
    d.monitor.setSensors({ spo2: false, co2: false }, 20);
    run(sim, 20000, 27000);
    expect(texts(sim)).toContain('Oxi-Sensor lose');
    expect(texts(sim)).toContain('CO2-Sensor lose');
  });
  it('CO2-Feld nicht in Alarmfarbe, nur weil der CO2-Sensor lose ist', () => {
    const sim = boot();
    const d = sim.device;
    run(sim, 6300, 12000);
    d.monitor.setSensors({ co2: false }, 12);
    run(sim, 12000, 20000);
    expect(texts(sim)).toContain('CO2-Sensor lose');
    expect(d.alarms.violated('CO2')).toBe(false);
  });
  it('HF-Kontextmenü: „VT/VF-Alarm AUS“ schaltet den VT/VF-Alarm ab (GAN S. 114)', () => {
    const sim = boot();
    const d = sim.device;
    const rows = d.ctxRowsFor({ k: 'ctx', target: 'param:HF', idx: 0, editing: false } as any);
    expect(rows.map((r) => r.label)).toEqual(['HF', 'Alarm AUS', 'VT/VF-Alarm AUS', 'Auto.  Grenzen']);
    const o = { k: 'ctx', target: 'param:HF', idx: 2, editing: false } as any;
    d.s.overlay = o;
    d.dialogs.ctxPress(o, 7000);
    expect(d.cfg.get('Alarme.Einstellungen.vtvf')).toBe(false);
    d.physio.set({ rhythm: 'VF', pulse: false } as any, 7);
    run(sim, 7000, 15000);
    expect(texts(sim)).not.toContain('VT/VF möglich');
  });
  it('„Kein EKG-Kabel (Schrittm.)“ nur ohne EKG über das 4-pol. Kabel, nicht bei einer losen Elektrode', () => {
    const sim = boot();
    const d = sim.device;
    d.monitor.setSensors({ padsContact: true }, 6.3);
    (d as any).setMode('pacer', 6300);
    d.s.overlay = null;
    d.s.pacer.mode = 'DEMAND'; d.s.pacer.intensityMa = 60;
    d.monitor.setSensors({ electrodesOff: ['R'] }, 6.3);
    run(sim, 6300, 9000);
    expect(texts(sim)).not.toContain('Kein EKG-Kabel (Schrittm.)');
    d.monitor.setSensors({ ecg4: false }, 9);
    run(sim, 9000, 10000);
    expect(texts(sim)).toContain('Kein EKG-Kabel (Schrittm.)');
  });
});

describe('CPR-Kurven synchron', () => {
  it('Kompressionstiefe 5–6 cm; Druckspitze der IBD-Kurve fällt mit der tiefsten Kompression zusammen', () => {
    const sim = boot();
    const d = sim.device;
    d.monitor.setSensors({ cprSensor: true }, 6.3);
    d.physio.set({ rhythm: 'VF', pulse: false, cpr: true, cprRate: 110 } as any, 6.3);
    run(sim, 6300, 10000);
    let maxDepth = 0, tDepth = 0, maxP = 0, tP = 0;
    for (let t = 10; t < 10 + 60 / 110; t += 0.002) {
      const dep = d.monitor.cprDepth(t)!, p = d.physio.art(t);
      if (dep > maxDepth) { maxDepth = dep; tDepth = t; }
      if (p > maxP) { maxP = p; tP = t; }
    }
    expect(maxDepth).toBeGreaterThanOrEqual(5); expect(maxDepth).toBeLessThanOrEqual(6);
    expect(Math.abs(tDepth - tP)).toBeLessThan(0.01);
  });
});

describe('Langzeit-EKG: ganzer Einsatz abrufbar', () => {
  it('EKG von vor 2 min ist noch vorhanden (früher nach 12 s Nulllinie)', () => {
    const sim = boot();
    const d = sim.device;
    run(sim, 7000, 130000);
    const span = (t0: number) => {
      let mn = 9, mx = -9;
      for (let t = t0; t < t0 + 3; t += 0.004) { const v = d.monitor.ecg('II', t) ?? 0; mn = Math.min(mn, v); mx = Math.max(mx, v); }
      return mx - mn;
    };
    const now = span(125);
    expect(now).toBeGreaterThan(0.8);
    expect(span(10)).toBeCloseTo(now, 0);
    expect(span(60)).toBeCloseTo(now, 0);
  });
  it('vergangene Abschnitte zeigen den damals eingestellten Rhythmus (SR → VF → ASY), nicht den aktuellen', () => {
    const sim = boot();
    const d = sim.device;
    run(sim, 7000, 40000); // Sinusrhythmus bis 40 s
    d.physio.set({ rhythm: 'VF' }, 40);
    run(sim, 40000, 80000);
    d.physio.set({ rhythm: 'ASY' }, 80);
    run(sim, 80000, 120000);
    // Kennzahlen je Abschnitt: Spannweite und Anteil Zeit nahe der Grundlinie (SR: lange isoelektrische Strecken)
    const stats = (t0: number) => {
      let mn = 9, mx = -9, flat = 0, n = 0;
      for (let t = t0; t < t0 + 4; t += 0.004, n++) {
        const v = d.monitor.ecg('II', t) ?? 0;
        mn = Math.min(mn, v); mx = Math.max(mx, v);
        if (Math.abs(v) < 0.05) flat++;
      }
      return { span: mx - mn, flat: flat / n };
    };
    const sr = stats(20), vf = stats(60), asy = stats(100);
    expect(sr.span).toBeGreaterThan(0.8); // R-Zacken
    expect(sr.flat).toBeGreaterThan(0.3);
    expect(vf.flat).toBeLessThan(sr.flat * 0.75); // Flimmern: deutlich weniger Grundlinie als SR
    expect(vf.span).toBeGreaterThan(0.2);
    expect(asy.span).toBeLessThan(0.15); // Asystolie
    // und der Zustand selbst
    expect(d.physio.stateAt(20).rhythm).toBe('SR');
    expect(d.physio.stateAt(60).rhythm).toBe('VF');
    expect(d.physio.stateAt(100).rhythm).toBe('ASY');
    expect(d.physio.stateAt(5).rhythm).toBe('SR'); // vor der ersten Änderung: Ausgangszustand
  });
  it('CPR-Artefakte erscheinen im LZ-EKG nur in dem Abschnitt, in dem reanimiert wurde', () => {
    const sim = boot();
    const d = sim.device;
    d.physio.set({ rhythm: 'ASY' }, 7);
    run(sim, 7000, 30000);
    d.physio.set({ cpr: true }, 30);
    run(sim, 30000, 60000);
    d.physio.set({ cpr: false }, 60);
    run(sim, 60000, 80000);
    const span = (t0: number) => { let mn = 9, mx = -9; for (let t = t0; t < t0 + 3; t += 0.004) { const v = d.monitor.ecg('II', t) ?? 0; mn = Math.min(mn, v); mx = Math.max(mx, v); } return mx - mn; };
    expect(span(15)).toBeLessThan(0.15);
    expect(span(45)).toBeGreaterThan(0.2);
    expect(span(70)).toBeLessThan(0.15);
  });
});
