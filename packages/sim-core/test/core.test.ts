import { describe, expect, it, vi } from 'vitest';
import { buildJournal, DIALOGS, ENERGY_STEPS_J, InputEngine, Simulator, stepIntensity, TIMING, Physiology } from '../src';
import type { ControlId } from '../src';

const press = (sim: Simulator, c: ControlId, t: number, holdMs = 100) => {
  sim.feed({ kind: 'down', control: c, t, source: 'test' });
  for (let x = t; x <= t + holdMs; x += 50) sim.tick(x);
  sim.feed({ kind: 'up', control: c, t: t + holdMs, source: 'test' });
  sim.tick(t + holdMs);
};
const run = (sim: Simulator, from: number, to: number, step = 50) => { for (let x = from; x <= to; x += step) sim.tick(x); };
const rot = (sim: Simulator, d: number, t: number) => sim.feed({ kind: 'rotate', delta: d, t, source: 'test' });
/** eingeschaltet und hochgefahren (Monitor) */
const on = () => {
  const sim = new Simulator();
  press(sim, 'POWER', 0);
  run(sim, 100, 6200, 100);
  expect(sim.device.s.power).toBe('on');
  return sim;
};
/** Zugangscode „0000“ für den manuellen Defi eingeben (Softkey 1 = Ziffer 0) */
const enterCode = (sim: Simulator, t: number, code = '0000') => {
  [...code].forEach((ch, i) => {
    const d = Number(ch);
    const ov = sim.device.s.overlay;
    const page = ov?.k === 'pin' ? ov.page : 0;
    let tt = t + i * 400;
    if ((d >= 5 ? 1 : 0) !== page) { press(sim, 'SK6', tt); tt += 200; }
    press(sim, `SK${(d % 5) + 1}` as ControlId, tt);
  });
};
/** wie on(), manueller Defi schon freigeschaltet (Tests, die nicht die Code-Sperre prüfen) */
const onUnlocked = () => { const sim = on(); sim.device.s.unlocked.manDefi = true; return sim; };
const promptText = (sim: Simulator) => (sim.device.s.overlay?.k === 'prompt' ? sim.device.s.overlay.text : null);

describe('Input Engine', () => {
  it('kurzer Druck → short beim Loslassen', () => {
    const ie = new InputEngine();
    ie.feed({ kind: 'down', control: 'ALARM', t: 0, source: 'test' });
    expect(ie.tick(2999)).toEqual([]);
    expect(ie.feed({ kind: 'up', control: 'ALARM', t: 2999, source: 'test' }).map((g) => g.kind)).toEqual(['short', 'release']);
  });
  it('Langdruck ab 3 s, danach kein short', () => {
    const ie = new InputEngine();
    ie.feed({ kind: 'down', control: 'ALARM', t: 0, source: 'test' });
    expect(ie.tick(3000).map((g) => g.kind)).toEqual(['long']);
    expect(ie.feed({ kind: 'up', control: 'ALARM', t: 4000, source: 'test' }).map((g) => g.kind)).toEqual(['release']);
  });
  it('Ein/Aus ≥ 8 s → Notabschaltung', () => {
    const ie = new InputEngine();
    ie.feed({ kind: 'down', control: 'POWER', t: 0, source: 'test' });
    expect(ie.tick(8000).map((g) => g.kind)).toEqual(['veryLong']);
  });
});

describe('Ein/Aus (GAN S. 47–49)', () => {
  it('CPR-Frequenz und -Tiefe nur mit CPR-Sensor und laufenden Kompressionen', () => {
    const sim = on();
    const m = sim.device.monitor;
    sim.device.physio.set({ cpr: true, cprRate: 110 }, 7);
    expect(m.cprRate()).toBeNull();
    m.setSensors({ cprSensor: true }, 7);
    expect(m.cprRate()).toBe(110);
    expect(m.cprDepth(7.2)).not.toBeNull();
    sim.device.physio.set({ cpr: false }, 8);
    expect(m.cprRate()).toBeNull();
  });
  it('Defi-Modi zeigen die Defi-Ansicht (DEauto, CO2, CPR; HF, SpO2, CO2, AF, CPR)', () => {
    const sim = onUnlocked();
    const d = sim.device;
    d.viewDefi = { ...d.viewDefi, curves: ['II/DE', 'Pleth'] };
    press(sim, 'MANUAL', 7000);
    expect(d.view().curves).toEqual(['II/DE', 'CO2', 'CPR']);
    expect(d.view().params).toEqual(['HF', 'SpO2', 'CO2', 'AF', 'CPR']);
  });
  it('Einschalten über AED startet im AED-Modus', () => {
    const sim = new Simulator();
    press(sim, 'AED', 0);
    run(sim, 100, 4000);
    expect(sim.device.s.mode).toBe('aed');
    expect(sim.device.s.power).toBe('on');
  });
  it('Ausschalten nur nach [OK], Abfrage verschwindet nach 10 s', () => {
    const sim = on();
    press(sim, 'POWER', 7000);
    expect(promptText(sim)).toBe('System ausschalten?');
    run(sim, 7200, 7200 + TIMING.powerOffConfirmTimeoutMs.value);
    expect(sim.device.s.overlay).toBeNull();
    press(sim, 'POWER', 20000);
    press(sim, 'SK4', 20500); // OK auf der mittleren Funktionstaste
    expect(sim.device.s.power).toBe('off');
  });
  it('Herunterfahren: Ausschaltbildschirm 3 s, währenddessen kein Einschalten', () => {
    const sim = on();
    const d = sim.device;
    press(sim, 'POWER', 7000);
    press(sim, 'SK4', 7500);
    expect(d.s.power).toBe('off');
    expect(d.s.shutdownUntil).toBe(7600 + TIMING.shutdownMs.value);
    press(sim, 'POWER', 9000);
    expect(d.s.power).toBe('off');
    press(sim, 'POWER', 11_000);
    expect(d.s.power).toBe('booting');
  });
  it('Neustart setzt das Gerät wie beim ersten Hochfahren zurück, Instruktor-Vorgaben bleiben', () => {
    const sim = on();
    const d = sim.device;
    const cfg0 = d.cfg.snapshot();
    const views0 = JSON.stringify(d.views);
    d.cfg.set('Drucker.Kurven.autoOff', '10 s');
    d.alarms.limits.HF.low = 55;
    d.alarms.limits.PP.on = false;
    d.alarms.suppressedUntil = Infinity;
    d.views[0] = { ...d.views[0], name: 'Geändert' };
    d.monitor.nibd.auto = true;
    d.monitor.trend.push({ t: 1, hf: 80, spo2: 97, pp: 80, etco2: 38, af: 12, sys: 120, dia: 80, map: 93, t1: null, t2: null });
    d.physio.set({ rhythm: 'VF' }, 6.5);
    d.monitor.setSensors({ pads: 'corpatch', padsContact: true, temp1: true }, 6.5);
    d.shockOutcome = { rhythm: 'SR', pulse: true };
    d.s.patientName = 'Muster';
    d.s.modules.adhoc = true;
    d.s.modules.mains = false;
    press(sim, 'POWER', 7000);
    press(sim, 'SK4', 7500);
    expect(d.s.power).toBe('off');
    d.s.modules.batt.mon = 20; // Instruktor ändert bei ausgeschaltetem Gerät
    press(sim, 'POWER', 11_000); // nach dem Herunterfahren (3 s)
    run(sim, 11_200, 17_500, 100);
    expect(d.s.power).toBe('on');
    expect(d.cfg.snapshot()).toEqual(cfg0);
    expect(d.alarms.limits.HF.low).toBe(40);
    expect(d.alarms.limits.PP.on).toBe(true);
    expect(d.alarms.suppressedUntil).toBe(0);
    expect(JSON.stringify(d.views)).toBe(views0);
    expect(d.monitor.nibd.auto).toBe(false);
    expect(d.monitor.trend.every((x) => x.t >= 11)).toBe(true);
    expect(d.s.patientName).toBe('');
    expect(d.s.einsatzNr).toBe(2); // neuer Einsatz; der vorige bleibt in der Einsatz-Übersicht (CF-Karte)
    expect(d.einsaetze.length).toBe(2);
    expect(d.einsaetze[1].endMs).not.toBeNull();
    expect(d.s.modules.adhoc).toBe(false);
    // Instruktor-Vorgaben bleiben
    expect(d.physio.state.rhythm).toBe('VF');
    expect(d.monitor.sensors.pads).toBe('corpatch');
    expect(d.monitor.sensors.temp1).toBe(true);
    expect(d.shockOutcome).toEqual({ rhythm: 'SR', pulse: true });
    expect(d.s.modules.mains).toBe(false);
    expect(d.s.modules.batt.mon).toBe(20);
  });
});

describe('Menüs (GAN S. 50–53)', () => {
  it('Drehrad: ohne Fokus Hauptmenü, Ebene 2, Zurück, Home', () => {
    const sim = on();
    press(sim, 'ENC', 7000);
    expect(sim.device.s.overlay).toMatchObject({ k: 'mainMenu', idx: 0, sub: null });
    rot(sim, 12, 7100);
    press(sim, 'ENC', 7200);
    expect(sim.device.s.overlay).toMatchObject({ k: 'mainMenu', sub: 12 });
    press(sim, 'BACK', 7300);
    expect(sim.device.s.overlay).toMatchObject({ k: 'mainMenu', sub: null });
    press(sim, 'HOME', 7400);
    expect(sim.device.s.overlay).toBeNull();
  });
  it('Drehen markiert Parameterfeld, Drücken öffnet Kontextmenü, Alarm AUS', () => {
    const sim = on();
    rot(sim, 1, 7000);
    expect(sim.device.s.focus).toBe(0);
    rot(sim, 2, 7050); // PP
    press(sim, 'ENC', 7100);
    expect(sim.device.s.overlay).toMatchObject({ k: 'ctx', target: 'param:PP' });
    rot(sim, 1, 7200);
    press(sim, 'ENC', 7300);
    expect(sim.device.alarms.limits.PP.on).toBe(false);
  });
  it('Softkey-Liste: erneuter Druck springt weiter, Drehrad-Druck übernimmt', () => {
    const sim = on();
    const d = sim.device;
    press(sim, 'SK2', 7000); // Ansichten
    expect(d.skCtxItems('Ansichten')).toEqual(['Standard', 'Intensiv']);
    expect(d.s.overlay).toMatchObject({ k: 'skCtx', which: 'Ansichten', idx: 0 });
    press(sim, 'SK2', 7300);
    expect(d.s.overlay).toMatchObject({ k: 'skCtx', which: 'Ansichten', idx: 1 });
    press(sim, 'ENC', 7600);
    expect(d.s.overlay).toBeNull();
    expect(d.s.view).toBe(1);
  });
  it('Softkey-Liste: Auswahl wird nach 2 s ohne Bedienung übernommen', () => {
    const sim = on();
    const d = sim.device;
    press(sim, 'SK1', 7000); // QRS/PT → Liste mit Lautstärken, oben 10, unten Aus
    expect(d.skCtxItems('QRS')).toEqual(['10', '8', '6', '4', 'Aus']);
    expect(d.s.overlay).toMatchObject({ k: 'skCtx', which: 'QRS', idx: 4 });
    press(sim, 'SK1', 7500); press(sim, 'SK1', 8000); // nach oben: 4, 6
    expect(d.s.overlay).toMatchObject({ k: 'skCtx', which: 'QRS', idx: 2 });
    run(sim, 8200, 10_000);
    expect(d.s.overlay).toMatchObject({ k: 'skCtx', idx: 2 }); // noch keine 2 s seit letztem Druck
    run(sim, 10_050, 10_700);
    expect(d.s.overlay).toBeNull();
    expect(d.s.qrsVolume).toBe(6);
    press(sim, 'SK1', 11_000); // Liste öffnet auf aktueller Lautstärke
    expect(d.s.overlay).toMatchObject({ k: 'skCtx', which: 'QRS', idx: 2 });
  });
  it('Listen laufen mit dem Drehrad um: nach dem Ende wieder oben, vor dem Anfang wieder unten', () => {
    const sim = on();
    const d = sim.device;
    press(sim, 'ENC', 7000); // Hauptmenü
    expect(d.s.overlay).toMatchObject({ k: 'mainMenu', idx: 0 });
    rot(sim, -1, 7100);
    const n = (d.s.overlay as { idx: number }).idx + 1;
    expect(n).toBeGreaterThan(1);
    rot(sim, 1, 7200);
    expect(d.s.overlay).toMatchObject({ idx: 0 });
    press(sim, 'SK7', 7300); d.s.overlay = null;
    rot(sim, 1, 7400); press(sim, 'ENC', 7500); // Kontextmenü HF (4 Zeilen: HF, Alarm AUS, VT/VF-Alarm AUS, Auto. Grenzen)
    expect(d.s.overlay).toMatchObject({ k: 'ctx', idx: 0 });
    rot(sim, -1, 7600);
    expect(d.s.overlay).toMatchObject({ k: 'ctx', idx: 3 });
    rot(sim, 1, 7700);
    expect(d.s.overlay).toMatchObject({ k: 'ctx', idx: 0 });
  });
  it('Parameterfeld wechseln überspringt Parameter, die schon angezeigt werden', () => {
    const sim = on();
    const d = sim.device;
    rot(sim, 1, 7000); // Fokus auf HF
    expect(d.focusItems()[d.s.focus!]).toEqual({ kind: 'param', id: 'HF' });
    press(sim, 'ENC', 7100); // Kontextmenü HF
    press(sim, 'ENC', 7200); // Zeile „HF“ bearbeiten
    expect(d.s.overlay).toMatchObject({ k: 'ctx', idx: 0, editing: true });
    rot(sim, 1, 7300); // nächster freier Parameter: SpO2, PP, NIBD sind belegt → MAD
    expect(d.views[0].params).toEqual(['MAD', 'SpO2', 'PP', 'NIBD']);
    rot(sim, -1, 7400); // zurück: über NIBD, PP, SpO2 hinweg zu HF
    expect(d.views[0].params).toEqual(['HF', 'SpO2', 'PP', 'NIBD']);
    rot(sim, -1, 7500); // rückwärts vor HF: letzter der Liste (P4)
    expect(d.views[0].params).toEqual(['P4', 'SpO2', 'PP', 'NIBD']);
    expect(new Set(d.views[0].params).size).toBe(4);
  });
  it('Konfigurationsdialog: Grenzwert ändern, [Abbr.] verwirft, [OK] übernimmt', () => {
    const sim = on();
    press(sim, 'ENC', 7000); press(sim, 'ENC', 7100); press(sim, 'ENC', 7200); // Alarme ► Grenzen
    expect(sim.device.s.overlay).toMatchObject({ k: 'config', id: 'Alarme.Grenzen' });
    press(sim, 'ENC', 7300); rot(sim, 2, 7400); // HF unten +10
    expect(sim.device.alarms.limits.HF.low).toBe(50);
    press(sim, 'SK5', 7500); // Abbr.
    expect(sim.device.alarms.limits.HF.low).toBe(40);
  });
  it('gesperrte Felder nur für BETREIBER (Code 2-2-2-2)', () => {
    const sim = on();
    press(sim, 'ENC', 7000); rot(sim, 12, 7050); press(sim, 'ENC', 7100); rot(sim, 4, 7150); press(sim, 'ENC', 7200); // System ► Anmelden
    expect(sim.device.s.overlay).toMatchObject({ k: 'pin' });
    for (let i = 0; i < 4; i++) press(sim, 'SK3', 7300 + i * 200);
    expect(sim.device.s.user).toBe('BETREIBER');
  });
});

describe('Ansichten Mattsee', () => {
  it('Standard ist Startansicht, Intensiv mit Stoppuhr über das Drehrad', () => {
    const sim = on();
    expect(sim.device.view().name).toBe('Standard');
    sim.device.s.view = 1;
    expect(sim.device.view().layout).toBe('right');
    sim.device.s.focus = sim.device.focusItems().findIndex((f) => f.id === 'Stoppuhr');
    press(sim, 'ENC', 7000); rot(sim, 1, 7100); press(sim, 'ENC', 7200);
    expect(sim.device.s.stopwatch.running).toBe(true);
    expect(Math.round(sim.device.stopwatchMs(9200) / 1000)).toBe(2);
  });
  it('HOME bringt den Startbildschirm (Ansicht Standard, ohne Menü/Panel/Fokus)', () => {
    const sim = on();
    Object.assign(sim.device.s, { view: 1, panel: 'trendGraph', focus: 2, overlay: { k: 'skCtx', which: 'Ansichten', idx: 1, until: Infinity } });
    press(sim, 'HOME', 7000);
    expect(sim.device.s).toMatchObject({ view: 0, panel: null, focus: null, overlay: null, mode: 'monitor' });
  });
  it('HOME bleibt im Defi- und Schrittmachermodus und schließt nur Menüs', () => {
    const sim = onUnlocked();
    const d = sim.device;
    press(sim, 'MANUAL', 7000);
    run(sim, 7100, 7500);
    press(sim, 'SK1', 7600); // Metronom-Liste
    expect(d.s.overlay).toMatchObject({ k: 'skCtx', which: 'Metronom' });
    press(sim, 'HOME', 8000);
    expect(d.s).toMatchObject({ mode: 'manual', overlay: null, focus: null });
    press(sim, 'PACER', 9000);
    expect(d.s.overlay).toMatchObject({ k: 'image' }); // Elektrodenplatzierung beim ersten Start
    press(sim, 'ENC', 9100);
    press(sim, 'SK4', 9200); // Modus-Menü
    expect(d.s.pacer.modeMenu).toBe(true);
    press(sim, 'HOME', 9500);
    expect(d.s).toMatchObject({ mode: 'pacer', overlay: null });
    expect(d.s.pacer.modeMenu).toBe(false);
    expect(d.s.pacer.on).toBe(true);
  });
  it('HOME lässt eine PIN-Eingabe offen', () => {
    const sim = on();
    const d = sim.device;
    d.s.overlay = { k: 'pin', purpose: 'login', digits: [2], page: 0 };
    press(sim, 'HOME', 7000);
    expect(d.s.overlay).toMatchObject({ k: 'pin', digits: [2] });
  });
  it('HOME bricht eine offene Abfrage ab und zeigt den Startbildschirm', () => {
    const sim = on();
    press(sim, 'POWER', 7000);
    expect(promptText(sim)).toBe('System ausschalten?');
    press(sim, 'HOME', 7300);
    expect(sim.device.s).toMatchObject({ power: 'on', mode: 'monitor', overlay: null });
  });
});

describe('Kurvenkontextmenü (GAN S. 51–52)', () => {
  const openCurve = (sim: ReturnType<typeof on>, id: string, t: number) => {
    sim.device.s.focus = sim.device.focusItems().findIndex((f) => f.kind === 'curve' && f.id === id);
    press(sim, 'ENC', t);
  };
  it('erste Zeile „EKG“, Drücken + Drehen wechselt die Signalart', () => {
    const sim = on();
    openCurve(sim, 'II/DE', 7000);
    expect(sim.device.ctxList(sim.device.s.overlay as never)).toEqual(['EKG', 'Auto II/DE', '25 mm/s', 'x1', '20-Hz-Filter Aus']);
    press(sim, 'ENC', 7200); rot(sim, 1, 7300);
    expect(sim.device.view().curves[0]).toBe('CO2'); // Pleth ist schon zweite Kurve → übersprungen
    rot(sim, -1, 7400);
    expect(sim.device.view().curves[0]).toBe('II/DE');
  });
  it('zweite Zeile ändert die Ableitung', () => {
    const sim = on();
    openCurve(sim, 'II/DE', 7000);
    rot(sim, 1, 7100); press(sim, 'ENC', 7200); rot(sim, 3, 7300);
    expect(sim.device.view().curves[0]).toBe('III');
    expect(sim.device.ctxList(sim.device.s.overlay as never)[1]).toBe('III');
    press(sim, 'ENC', 7400); // Änderung beenden
    expect(sim.device.s.overlay).toMatchObject({ k: 'ctx', editing: false });
  });
});

describe('Physiologie', () => {
  it('detektierte Frequenz entspricht Zielfrequenz', () => {
    const p = new Physiology();
    p.set({ rhythm: 'SR', hr: 80 }, 0);
    p.advance(0, 20);
    expect(Math.abs((p.detectedRate(15, 8) ?? 0) - 80)).toBeLessThanOrEqual(3);
  });
  it('PEA: EKG vorhanden, aber keine Pulswelle', () => {
    const p = new Physiology();
    p.set({ rhythm: 'SR', hr: 70, pulse: false }, 0);
    p.advance(0, 10);
    expect(p.detectedRate(8, 6)).toBeGreaterThan(60);
    expect(p.detectedRate(8, 6, true)).toBe(0);
    let max = 0; for (let t = 4; t < 8; t += 0.01) max = Math.max(max, p.pleth(t));
    expect(max).toBe(0);
  });
  it('Wertänderung bei gleichem Rhythmus: Herz schlägt weiter (kein Aussetzer, auch bei Änderungen 4×/s)', () => {
    const p = new Physiology();
    p.set({ rhythm: 'SR', hr: 70 }, 0);
    for (let t = 0; t < 30; t += 0.05) {
      p.advance(t, 3);
      // Übergang: HF 70 → 130 in 20 s, 4 Werte pro Sekunde (wie der Instruktor-Übergang)
      if (Math.round(t * 100) % 25 === 0 && t <= 20) p.set({ hr: Math.round(70 + 3 * t) }, t);
    }
    const qrs = p.beatsBetween(0.5, 29).map((b) => b.t);
    const rr = qrs.slice(1).map((x, i) => x - qrs[i]);
    expect(Math.max(...rr)).toBeLessThan((60 / 70) * 1.1);
    for (let i = 1; i < rr.length; i++) expect(rr[i]).toBeLessThan(rr[i - 1] * 1.25);
    expect(p.detectedRate(29, 6)).toBeGreaterThan(120);
  });
  it('Rhythmuswechsel (z. B. Kammerflimmern) wirkt sofort, Pulsverlust ab dem nächsten Schlag', () => {
    const p = new Physiology();
    p.set({ rhythm: 'SR', hr: 70 }, 0);
    p.advance(0, 10);
    p.set({ rhythm: 'VF', pulse: false }, 5);
    expect(p.beatsBetween(5.0001, 10).filter((b) => b.kind !== 'Pblocked').length).toBe(0);
    const q = new Physiology();
    q.set({ rhythm: 'SR', hr: 70 }, 0);
    q.advance(0, 10);
    q.set({ pulse: false }, 5); // PEA: Rhythmus bleibt
    q.advance(5, 5);
    expect(q.beatsBetween(5.0001, 10).every((b) => !b.perfusing)).toBe(true);
  });
  // Übergang wie beim Instruktor: 4× pro Sekunde set(); liefert QRS-Zeiten und blockierte P-Wellen
  const ramp = (rhythm: 'AVB2W' | 'AVB2M' | 'AVB3' | 'SB' | 'IVR', hr: number, change: (t: number) => Partial<import('../src').PatientState>, until = 30) => {
    const p = new Physiology();
    p.set({ rhythm, hr }, 0);
    for (let t = 0; t < until; t += 0.05) {
      p.advance(t, 3);
      if (Math.round(t * 100) % 25 === 0 && t > 1 && t < until - 4) p.set(change(t), t);
    }
    const all = p.beatsBetween(2, until - 1);
    return { qrs: all.filter((b) => b.kind !== 'Pblocked').map((b) => b.t), blocked: all.filter((b) => b.kind === 'Pblocked').length, p };
  };
  const meanRate = (q: number[]) => (60 * (q.length - 1)) / (q[q.length - 1] - q[0]);
  it('AV-Block II° während eines Übergangs: Kammerfrequenz und blockierte P-Wellen bleiben (Blutdruck- und HF-Rampe)', () => {
    for (const rhythm of ['AVB2W', 'AVB2M'] as const) {
      const bp = ramp(rhythm, 50, (t) => ({ sys: Math.round(120 - t) }));
      expect(meanRate(bp.qrs), `${rhythm} Blutdruck-Rampe`).toBeGreaterThan(42);
      expect(meanRate(bp.qrs), `${rhythm} Blutdruck-Rampe`).toBeLessThan(58);
      expect(bp.blocked, `${rhythm} blockierte P`).toBeGreaterThan(rhythm === 'AVB2M' ? 15 : 4);
      const hr = ramp(rhythm, 40, (t) => ({ hr: Math.min(60, Math.round(40 + t)) }));
      expect(meanRate(hr.qrs), `${rhythm} HF-Rampe`).toBeGreaterThan(38);
      expect(meanRate(hr.qrs), `${rhythm} HF-Rampe`).toBeLessThan(62);
      expect(hr.blocked, `${rhythm} blockierte P (HF-Rampe)`).toBeGreaterThan(rhythm === 'AVB2M' ? 15 : 4);
    }
  });
  it('sehr langsamer Ersatzrhythmus (20/min) während eines Übergangs: keine Nulllinie', () => {
    for (const rhythm of ['AVB3', 'IVR'] as const) {
      // ungünstigster Fall: Frequenz ändert sich bei jedem Schritt (20 ↔ 21/min)
      const r = ramp(rhythm, 20, (t) => ({ hr: 20 + (Math.round(t * 4) % 2) }), 40);
      const rr = r.qrs.slice(1).map((x, i) => x - r.qrs[i]);
      expect(Math.max(...rr), rhythm).toBeLessThan(3.3);
      expect(r.qrs.length, rhythm).toBeGreaterThan(10);
    }
    // AV-Block III°: Vorhof läuft dissoziiert weiter (P-Wellen ≈ 80/min)
    const a = ramp('AVB3', 30, (t) => ({ hr: Math.round(30 + t / 2) }));
    expect(a.blocked / 27).toBeGreaterThan(1.1);
  });
  it('Schrittmacher: Wertänderungen während der Stimulation lassen keine Spikes ohne Antwort zurück', () => {
    const p = new Physiology();
    p.set({ rhythm: 'AVB3', hr: 30, pacingThresholdMa: 60, pacingMechanicalCapture: true }, 0);
    p.setPacing({ active: true, rate: 70, ma: 80, demand: false }, 0);
    for (let t = 0; t < 20; t += 0.05) {
      p.advance(t, 3);
      if (Math.round(t * 100) % 25 === 0) p.set({ spo2: 90 + (Math.round(t * 4) % 5) }, t);
    }
    const spikes = p.spikesBetween(1, 19);
    const paced = p.beatsBetween(1, 19.1).filter((b) => b.kind === 'Paced').map((b) => b.t);
    // jeder Spike mit Capture-Antwort, Spikes im Stimulationsintervall 60/70 s
    for (const s of spikes) expect(paced.some((b) => b > s && b - s < 0.06)).toBe(true);
    const iv = spikes.slice(1).map((x, i) => x - spikes[i]);
    for (const x of iv) expect(x).toBeCloseTo(60 / 70, 1);
  });
  it('schockbar nach Anhang H: VF > 0,14 mV, VT > 180/min', () => {
    const p = new Physiology();
    p.set({ rhythm: 'VF', vfAmplitudeMv: 0.5 }, 0); expect(p.shockable()).toBe(true);
    p.set({ rhythm: 'VF', vfAmplitudeMv: 0.1 }, 0); expect(p.shockable()).toBe(false);
    p.set({ rhythm: 'VT', hr: 200 }, 0); expect(p.shockable()).toBe(true);
    p.set({ rhythm: 'VT', hr: 160 }, 0); expect(p.shockable()).toBe(false);
    p.set({ rhythm: 'SR', hr: 70 }, 0); expect(p.shockable()).toBe(false);
  });
});

describe('Alarme (GAN S. 28–31, Tab. A-6)', () => {
  it('HF > 140 nach 5 s Verzögerung, hohe Priorität; im Defi-Modus keine physiologischen Alarme', () => {
    const sim = onUnlocked();
    sim.device.physio.set({ hr: 170 }, 7);
    run(sim, 7000, 18000, 100);
    const a = sim.device.alarms.list().find((x) => x.text === 'HF > 140/min');
    expect(a?.priority).toBe('high');
    press(sim, 'MANUAL', 18100);
    sim.device.monitor.setSensors({ pads: 'corpatch', padsContact: true }, 18.2);
    run(sim, 18200, 19000, 100);
    expect(sim.device.alarms.list().some((x) => x.type === 'physio')).toBe(false);
  });
  it('NIBD unter der Grenze: Alarm nach höchstens 1,5 s (GAN Tab. A-36), nicht erst nach 5 s', () => {
    const sim = on();
    run(sim, 7000, 8000, 100);
    sim.device.monitor.nibd.last = { sys: 70, dia: 40, map: 50, t: 8, quality: 1, clock: '10:00' };
    run(sim, 8000, 9000, 100);
    const nibdAlarm = () => sim.device.alarms.list().some((x) => x.type === 'physio' && x.text.startsWith('NIBD'));
    expect(nibdAlarm()).toBe(false);
    run(sim, 9000, 9700, 100);
    expect(nibdAlarm()).toBe(true);
  });
  it('Taste Alarm: 1. Druck Historie, 2. Druck bestätigt', () => {
    const sim = on();
    sim.device.monitor.setSensors({ spo2: false }, 7);
    run(sim, 7000, 13000, 100);
    expect(sim.device.alarms.list().length).toBeGreaterThan(0);
    press(sim, 'ALARM', 13100);
    expect(sim.device.s.overlay?.k).toBe('alarmHistory');
    press(sim, 'ALARM', 13300);
    expect(sim.device.alarms.topActive()).toBeNull();
    run(sim, 13400, 14000, 100);
    expect(sim.device.alarms.topActive()).toBeNull(); // bleibt bestätigt, solange Bedingung besteht
  });
  it('Drehrad drücken in der Historie quittiert den gewählten Alarm; Systemalarme sind quittierbar', () => {
    const sim = on();
    sim.device.monitor.setSensors({ spo2: false }, 7);
    sim.device.s.printer.paper = false;
    run(sim, 7000, 13000, 100);
    const list = sim.device.alarms.list();
    expect(list.some((a) => a.text === 'Papier prüfen')).toBe(true);
    press(sim, 'ALARM', 13100);
    sim.feed({ kind: 'rotate', delta: 1, t: 13200, source: 'test' });
    const chosen = sim.device.alarms.list()[1];
    press(sim, 'ENC', 13300);
    expect(chosen.acknowledged).toBe(true);
    expect(sim.device.alarms.list()).not.toContain(chosen); // quittiert: aus der Liste verschwunden
    expect(sim.device.s.overlay?.k).toBe('alarmHistory'); // ein Alarm noch offen
    press(sim, 'ALARM', 13500);
    expect(sim.device.alarms.topActive()).toBeNull();
    expect(sim.device.s.overlay).toBeNull(); // letzter Alarm quittiert: Historie schließt sich
    expect(sim.device.s.message?.text ?? '').not.toMatch(/quittiert/); // keine Meldung unten
  });
  it('Alarm lang: alle Alarme unterdrückt – kein Ton, keine Leuchte, keine Meldung unten; danach melden sie sich wieder', () => {
    const sim = on();
    sim.device.physio.set({ hr: 170 }, 7);
    sim.device.monitor.setSensors({ spo2: false }, 7);
    sim.device.s.printer.paper = false;
    run(sim, 7000, 13000, 100);
    expect(sim.device.alarms.topActive()).not.toBeNull();
    sim.feed({ kind: 'down', control: 'ALARM', t: 13100, source: 'test' });
    run(sim, 13100, 16200, 100);
    sim.feed({ kind: 'up', control: 'ALARM', t: 16200, source: 'test' });
    expect(sim.device.alarms.suppressed(16.2)).toBe(true);
    expect(sim.device.s.message?.text ?? '').not.toMatch(/Alarm (AUS|EIN)/);
    sim.device.cues.splice(0);
    run(sim, 16300, 60000, 100);
    expect(sim.device.cues.some((c) => c.k === 'alarm')).toBe(false);
    expect(sim.device.alarms.topActive()).toBeNull(); // weder physiologisch noch technisch (Papier)
    expect(sim.device.alarms.activeCount()).toBe(0);
    expect(sim.device.alarms.violated('HF')).toBe(false);
    run(sim, 60000, 140000, 200);
    expect(sim.device.alarms.suppressed(140)).toBe(false);
    expect(sim.device.alarms.topActive()?.priority).toBe('high');
  });
  it('Alarm AUS nach GAN Tab. 7-17: perm., 15–120 s in 15-s-Schritten; ohne Konfiguration keine Unterdrückung', () => {
    const f = DIALOGS.flatMap((d) => d.tabs.flatMap((t) => t.groups.flatMap((g) => g.fields))).find((x) => x.id === 'alarmOffS')!;
    expect(f.kind).toEqual({ k: 'enum', options: ['--', 'perm.', '15 s', '30 s', '45 s', '60 s', '75 s', '90 s', '105 s', '120 s'] });
    expect(f.def).toBe('120 s');
    const hold = (v: string) => {
      const sim = on();
      sim.device.cfg.set('Alarme.Einstellungen.alarmOffS', v);
      run(sim, 7000, 8000, 100);
      sim.feed({ kind: 'down', control: 'ALARM', t: 8100, source: 'test' });
      run(sim, 8100, 11200, 100);
      sim.feed({ kind: 'up', control: 'ALARM', t: 11200, source: 'test' });
      return sim.device.alarms.suppressedUntil;
    };
    // Regression: „--“ (nicht konfiguriert) unterdrückte trotzdem 120 s
    expect(hold('--')).toBe(0);
    expect(hold('perm.')).toBe(Infinity);
    const until = hold('15 s');
    expect(until).toBeGreaterThan(14);
    expect(until).toBeLessThan(28);
  });
  it('Klingel ohne Alarme: öffnet die leere Historie, nächster Druck schließt sie', () => {
    const sim = on();
    run(sim, 7000, 8000, 100);
    sim.device.alarms.list().forEach((a) => { a.acknowledged = true; });
    press(sim, 'ALARM', 8100);
    expect(sim.device.s.overlay?.k).toBe('alarmHistory');
    press(sim, 'ALARM', 8300);
    expect(sim.device.s.overlay).toBeNull();
  });
});

describe('AED (GAN S. 70–76, Anhang H)', () => {
  it('[Analyse] und [Laden] wechseln nicht den Modus – nur die Tasten AED und Manuell', () => {
    const sim = onUnlocked();
    sim.device.monitor.setSensors({ pads: 'corpatch', padsContact: true }, 7);
    press(sim, 'ANALYSE', 7000);
    expect(sim.device.s.mode).toBe('monitor');
    press(sim, 'CHARGE', 7200);
    expect(sim.device.s.mode).toBe('monitor');
    expect(sim.device.s.defi.phase).toBe('idle');
    press(sim, 'AED', 7400);
    press(sim, 'CHARGE', 7600); // [Laden] im AED-Modus: kein Wechsel nach Manuell
    expect(sim.device.s.mode).toBe('aed');
    press(sim, 'MANUAL', 7800);
    press(sim, 'ANALYSE', 8000); // [Analyse] im manuellen Modus: kein Wechsel nach AED
    expect(sim.device.s.mode).toBe('manual');
  });
  const aed = (rhythm: 'VF' | 'SR') => {
    const sim = on();
    sim.device.monitor.setSensors({ pads: 'corpatch', padsContact: true }, 7);
    sim.device.physio.set({ rhythm, pulse: rhythm === 'SR' }, 7);
    press(sim, 'AED', 7000);
    press(sim, 'ANALYSE', 8000);
    return sim;
  };
  it('VF: Schock empfohlen, Laden, Schock abgeben', () => {
    const sim = aed('VF');
    run(sim, 8100, 17500);
    expect(sim.device.s.defi.analysisResult).toBe('shock');
    expect(sim.device.s.defi.phase).toBe('ready');
    press(sim, 'SHOCK', 17600);
    expect(sim.device.s.defi.shocks).toBe(1);
  });
  it('ohne Therapieelektroden: Ansage und Meldung „Therapieelektroden lose“', () => {
    const sim = on();
    sim.device.monitor.setSensors({ pads: 'none' }, 7);
    sim.device.cues.splice(0);
    press(sim, 'AED', 7000);
    expect(sim.device.cues.some((c) => c.k === 'voice' && c.text === 'Therapieelektroden lose.')).toBe(true);
    expect(sim.device.s.message?.text).toBe('Therapieelektroden lose');
  });
  it('Ladezustand für den Hochladeton auch beim Vorladen während der Analyse', () => {
    const sim = aed('VF');
    run(sim, 8100, 12500);
    expect(sim.device.s.defi.phase).toBe('analysing');
    expect(sim.device.isCharging()).toBe(true);
  });
  it('Ladebalken läuft ab dem Vorladen während der Analyse, keine Ansage „Schock abgeben“', () => {
    const sim = aed('VF');
    sim.device.cues.splice(0);
    run(sim, 8100, 14500);
    expect(sim.device.s.defi.phase).toBe('analysing');
    const p = sim.device.chargeProgress(14500);
    expect(p).toBeGreaterThan(0.3);
    expect(p).toBeLessThan(0.7);
    run(sim, 14500, 17500);
    expect(sim.device.s.defi.phase).toBe('ready');
    expect(sim.device.chargeProgress(17500)).toBe(1);
    expect(sim.device.cues.some((c) => c.k === 'voice' && c.text === 'Schock abgeben.')).toBe(false);
  });
  it('„Drücke Analyse-Taste“ nach abgelaufenem CPR-Zyklus genau einmal', () => {
    const sim = aed('SR');
    run(sim, 8100, 17000);
    sim.device.cues.splice(0);
    run(sim, 17000, 17000 + 125_000, 16);
    const n = sim.device.cues.filter((c) => c.k === 'voice' && c.text === 'Drücke Analyse-Taste.').length;
    expect(n).toBe(1);
  });
  it('SR: Kein Schock empfohlen, Schocktaste gesperrt', () => {
    const sim = aed('SR');
    run(sim, 8100, 17000);
    expect(sim.device.s.defi.analysisResult).toBe('noShock');
    press(sim, 'SHOCK', 17100);
    expect(sim.device.s.defi.shocks).toBe(0);
  });
  it('Schock ändert den Rhythmus nur, wenn das Szenario es vorgibt', () => {
    const sim = aed('VF');
    run(sim, 8100, 17500);
    press(sim, 'SHOCK', 17600);
    expect(sim.device.physio.state.rhythm).toBe('VF');
  });
});

describe('Manuelle Defibrillation (GAN S. 77–84)', () => {
  it('Energiestufen 2,3,4,5,10…200 J', () => {
    const e = ENERGY_STEPS_J.value;
    expect(e.slice(0, 6)).toEqual([2, 3, 4, 5, 10, 15]);
    expect(e[e.length - 1]).toBe(200);
  });
  it('Zugangscode MAN. DEFI: Manuell erst nach „0000“; falscher Code bleibt im bisherigen Modus (GAN S. 180)', () => {
    const sim = on();
    press(sim, 'MANUAL', 7000);
    expect(sim.device.s.mode).toBe('monitor');
    expect(sim.device.s.overlay?.k).toBe('pin');
    expect(sim.device.softkeyLabels()).toEqual(['0', '1', '2', '3', '4', '→', 'Abbr.']);
    press(sim, 'SK6', 7200);
    expect(sim.device.softkeyLabels()).toEqual(['5', '6', '7', '8', '9', '→', 'Abbr.']);
    press(sim, 'SK6', 7300);
    enterCode(sim, 7400, '1234');
    expect(sim.device.s.mode).toBe('monitor');
    expect(sim.device.s.overlay).toBeNull();
    press(sim, 'CHARGE', 9500); // [Laden] außerhalb des manuellen Modus: kein Moduswechsel, keine Code-Abfrage
    expect(sim.device.s.mode).toBe('monitor');
    expect(sim.device.s.overlay).toBeNull();
    press(sim, 'MANUAL', 9600);
    enterCode(sim, 9700);
    expect(sim.device.s.mode).toBe('manual');
    press(sim, 'AED', 12000);
    press(sim, 'MANUAL', 12200); // bis zum Ausschalten freigeschaltet
    expect(sim.device.s.mode).toBe('manual');
  });
  it('Ein/Aus während der Code-Eingabe: Eingabe schließt, „System ausschalten?“ erscheint', () => {
    const sim = on();
    press(sim, 'MANUAL', 7000);
    expect(sim.device.s.overlay?.k).toBe('pin');
    press(sim, 'POWER', 7200);
    expect(sim.device.s.overlay?.k).toBe('prompt');
    expect((sim.device.s.overlay as { id?: string }).id).toBe('powerOff');
  });
  it('AED: [Abbr.] ohne laufenden Vorgang startet kein Tortendiagramm, nach abgebrochener Analyse schon', () => {
    const sim = on();
    sim.device.monitor.setSensors({ pads: 'corpatch', padsContact: true }, 7);
    press(sim, 'AED', 7000);
    const abbr = (t: number) => press(sim, `SK${sim.device.softkeyLabels().indexOf('Abbr.') + 1}` as ControlId, t);
    abbr(7200);
    expect(sim.device.s.defi.cprTimerStart).toBeNull();
    press(sim, 'ANALYSE', 7400);
    expect(sim.device.s.defi.phase).not.toBe('idle');
    abbr(7600);
    expect(sim.device.s.defi.phase).toBe('idle');
    expect(sim.device.s.defi.cprTimerStart).not.toBeNull(); // abgebrochen: CPR-Zyklus (GAN S. 72)
  });
  it('Einschalten über Manuell: Monitor, danach Code-Eingabe', () => {
    const sim = new Simulator();
    sim.feed({ kind: 'down', control: 'MANUAL', t: 0, source: 'test' });
    sim.feed({ kind: 'up', control: 'MANUAL', t: 100, source: 'test' });
    run(sim, 100, 4000, 100);
    expect(sim.device.s.mode).toBe('monitor');
    expect(sim.device.s.overlay?.k).toBe('pin');
    enterCode(sim, 4100);
    expect(sim.device.s.mode).toBe('manual');
  });
  it('Laden → bereit → 30 s → interne Entladung', () => {
    const sim = onUnlocked();
    sim.device.monitor.setSensors({ pads: 'corpatch', padsContact: true }, 7);
    press(sim, 'MANUAL', 7000);
    press(sim, 'CHARGE', 7200);
    run(sim, 7300, 12500);
    expect(sim.device.s.defi.phase).toBe('ready');
    run(sim, 12500, 12500 + TIMING.readyHoldMs.value + 200, 200);
    expect(sim.device.s.defi.phase).toBe('idle');
  });
  it('SYNC: Schock wird auf die nächste R-Zacke synchronisiert', () => {
    const sim = onUnlocked();
    sim.device.monitor.setSensors({ pads: 'corpatch', padsContact: true }, 7);
    press(sim, 'MANUAL', 7000);
    press(sim, 'SK2', 7100); // Sync: auto → async
    press(sim, 'SK2', 7150); // async → sync
    expect(sim.device.s.defi.sync).toBe('sync');
    press(sim, 'CHARGE', 7200);
    run(sim, 7300, 12500);
    press(sim, 'SHOCK', 12600);
    run(sim, 12650, 14000, 20);
    expect(sim.device.log.all().find((e) => e.type === 'defi.shock')?.data?.synced).toBe(true);
  });
});

describe('Schrittmacher (GAN S. 85–92)', () => {
  it('Intensität 0, dann 10 mA, dann 5-mA-Schritte bis 150 mA (GAN Tab. 3-2: minimal 10 mA)', () => {
    // Regression: vorher 1-mA-Schritte zwischen 0 und 10 mA (ANNAHME, widersprach Tab. 3-2)
    expect(stepIntensity(0, 1)).toBe(10);
    expect(stepIntensity(10, -1)).toBe(0);
    expect(stepIntensity(15, -1)).toBe(10);
    expect(stepIntensity(0, 2)).toBe(15);
    expect(stepIntensity(10, 1)).toBe(15);
    expect(stepIntensity(0, 100)).toBe(150);
  });
  it('Capture oberhalb der Schwelle erzeugt stimulierte Schläge', () => {
    const sim = on();
    sim.device.monitor.setSensors({ pads: 'corpatch', padsContact: true }, 7);
    sim.device.physio.set({ rhythm: 'AVB3', hr: 35, pacingThresholdMa: 50 }, 7);
    press(sim, 'PACER', 7000);
    press(sim, 'SK4', 7100); // Platzierungsbild OK (mittig)
    expect(sim.device.softkeyLabels()).toEqual(['', '', 'Intens.', 'Modus', 'Freq.', '', '']);
    expect(sim.device.s.pacer.adjust).toBeNull(); // „Intensität/Frequenz wählen“
    rot(sim, 3, 7150);
    expect(sim.device.s.pacer.intensityMa).toBe(0); // ohne Auswahl ändert das Drehrad nichts
    press(sim, 'SK3', 7160); // Intens.
    rot(sim, 9, 7200); // 0 → 10 mA, dann 8 × 5 = 50 mA (GAN Tab. 3-2)
    expect(sim.device.s.pacer.intensityMa).toBe(50);
    run(sim, 7300, 15000);
    const paced = sim.device.physio.beatsBetween(9, 15).filter((b) => b.kind === 'Paced');
    expect(paced.length).toBeGreaterThan(4);
  });
  it('AV-Block III° mit Capture: Vorhöfe schlagen dissoziiert weiter (P-Wellen zwischen den stimulierten Komplexen)', () => {
    const p = new Physiology();
    p.set({ rhythm: 'AVB3', hr: 35, pacingThresholdMa: 50 }, 0);
    p.setPacing({ active: true, rate: 70, ma: 80, demand: false }, 0.5);
    for (let t = 0.5; t < 20; t += 0.25) p.advance(t);
    const b = p.beatsBetween(5, 17);
    expect(b.filter((x) => x.kind === 'Paced').length).toBeGreaterThan(12);
    const pw = b.filter((x) => x.kind === 'Pblocked').map((x) => x.t);
    // Sinusknoten unverändert ≈ 80/min
    expect(pw.length).toBeGreaterThanOrEqual(14);
    for (let i = 1; i < pw.length; i++) expect(pw[i] - pw[i - 1]).toBeCloseTo(0.75, 2);
    // ohne AV-Block (Sinusbradykardie) keine zusätzlichen P-Wellen
    const q = new Physiology();
    q.set({ rhythm: 'SB', hr: 40, pacingThresholdMa: 50 }, 0);
    q.setPacing({ active: true, rate: 70, ma: 80, demand: false }, 0.5);
    for (let t = 0.5; t < 10; t += 0.25) q.advance(t);
    expect(q.beatsBetween(3, 10).some((x) => x.kind === 'Pblocked')).toBe(false);
  });
  it('während der Stimulation zeigt „II/DE auto“ das EKG über das Kabel: Spikes und breite stimulierte Komplexe', () => {
    const sim = on();
    const d = sim.device;
    d.monitor.setSensors({ pads: 'corpatch', padsContact: true, ecg4: true, electrodesOff: [] }, 7);
    d.physio.set({ rhythm: 'AVB3', hr: 35, pacingThresholdMa: 50 }, 7);
    expect(d.monitor.autoLead()).toBe('DE'); // ohne Stimulation: Therapieelektroden bevorzugt (GAN S. 71)
    press(sim, 'PACER', 7000);
    press(sim, 'SK4', 7100);
    press(sim, 'SK3', 7160);
    rot(sim, 9, 7200); // 50 mA
    run(sim, 7300, 15000);
    expect(d.monitor.autoLead()).toBe('II');
    const b = d.physio.beatsBetween(11, 15).find((x) => x.kind === 'Paced')!;
    // Spike in II sichtbar, breiter Komplex (|QRS| ≥ 0,7 mV, > 60 ms über 0,3 mV) und diskordante T-Welle
    const sp = d.physio.spikesBetween(b.t - 0.06, b.t)[0];
    expect(d.physio.ecg('II', sp)).toBeGreaterThan(1);
    const xs = Array.from({ length: 400 }, (_, i) => b.t - 0.1 + i * 0.001).filter((x) => Math.abs(x - sp) > 0.006);
    const v = xs.map((x) => d.physio.ecg('II', x));
    expect(Math.min(...v)).toBeLessThan(-0.7);
    expect(v.filter((y) => y < -0.3).length).toBeGreaterThan(60);
    expect(Math.max(...v.slice(300))).toBeGreaterThan(0.2);
    // Pause: wieder DE
    d.physio.setPacing({ active: false, rate: 70, ma: 0, demand: true }, 15);
    expect(d.monitor.autoLead()).toBe('DE');
  });
});

describe('Metronom (GAN S. 93)', () => {
  it('Erw. 30:2: 30 Kompressionen, letzte 5 höher, dann 2 Beatmungen', () => {
    const sim = on();
    sim.device.setMetronome('Erw. 30:2', 0);
    const { ticks } = sim.device.metronomeSchedule();
    expect(ticks.filter(([, k]) => k === 'comp').length).toBe(25);
    expect(ticks.filter(([, k]) => k === 'compHigh').length).toBe(5);
    expect(ticks.filter(([, k]) => k === 'ventIn').length).toBe(2);
  });
});

describe('NIBD (GAN S. 143–149)', () => {
  it('Messung liefert sys/dia/MAD und sperrt 5 s', () => {
    const sim = on();
    sim.device.physio.set({ sys: 130, dia: 80 }, 7);
    sim.device.monitor.setSensors({ nibdCuff: true }, 7); // Instruktor: Manschette angelegt
    press(sim, 'SK6', 7000); // NIBD-Oberfläche
    press(sim, 'SK6', 7200); // Start
    run(sim, 7300, 60000, 100);
    const last = sim.device.monitor.nibd.last;
    expect(last).toMatchObject({ sys: 130, dia: 80, map: 97 });
  });
  it('ohne angelegte Manschette (Standard) keine Messung', () => {
    const sim = on();
    expect(sim.device.monitor.sensors.nibdCuff).toBe(false);
    press(sim, 'SK6', 7000);
    press(sim, 'SK6', 7200);
    run(sim, 7300, 60000, 100);
    expect(sim.device.monitor.nibd.last).toBeNull();
    expect(sim.device.monitor.nibd.error).toBe('NIBD aufpumpen unmöglich');
  });
  it('Manschette während der Messung abgenommen: Abbruch', () => {
    const sim = on();
    sim.device.monitor.setSensors({ nibdCuff: true }, 7);
    press(sim, 'SK6', 7000);
    press(sim, 'SK6', 7200);
    run(sim, 7300, 9000, 100);
    expect(sim.device.monitor.nibd.phase).toBe('inflating');
    sim.device.monitor.setSensors({ nibdCuff: false }, 9);
    run(sim, 9000, 9500, 100);
    expect(sim.device.monitor.nibd.phase).toBe('idle');
    expect(sim.device.monitor.nibd.last).toBeNull();
  });
});

describe('Drucker (GAN S. 162, 204)', () => {
  it('Echtzeitausdruck: Drucken startet, erneut Drucken stoppt; AutoAus beendet nach eingestellter Zeit', () => {
    const sim = on();
    const d = sim.device;
    let t = 20_000;
    press(sim, 'PRINT', t); run(sim, t, t + 200);
    expect(d.s.printer.running).toBe(true);
    expect(d.s.printer.jobs[0].kind).toBe('Echtzeitausdruck');
    t += 2000; press(sim, 'PRINT', t); run(sim, t, t + 200);
    expect(d.s.printer.running).toBe(false);
    d.cfg.set('Drucker.Kurven.autoOff', '10 s');
    t += 2000; press(sim, 'PRINT', t); run(sim, t, t + 9_000, 100);
    expect(d.s.printer.running).toBe(true);
    run(sim, t + 9_000, t + 11_000, 100);
    expect(d.s.printer.running).toBe(false);
    expect(d.log.all().some((e) => e.type === 'print.stop' && e.data?.reason === 'autoOff')).toBe(true);
  });
});

describe('Einsatzprotokoll (Journal)', () => {
  it('nur einsatzrelevante, lesbare Einträge: AED, Analyse, Schock', () => {
    const sim = on();
    sim.device.monitor.setSensors({ pads: 'corpatch', padsContact: true }, 7);
    sim.device.physio.set({ rhythm: 'VF', pulse: false }, 7);
    press(sim, 'AED', 7000);
    press(sim, 'ANALYSE', 8000);
    run(sim, 8100, 17500);
    press(sim, 'SHOCK', 17600);
    const j = buildJournal(sim.device, 18000);
    const texts = j.entries.map((e) => e.text);
    // Bezeichnungen laut GAN Tabelle 11-15
    expect(texts).toContain('Einsatz gestartet');
    expect(texts).toContain('Defibrillator aktiviert (AED)');
    expect(texts).toContain('EKG-Analyse begonnen');
    expect(texts).toContain('EKG-Analyseergebnis: Schock empfohlen');
    expect(texts.some((x) => /^Schock \d+ J \(\d+ J\), \d+ Ohm \(AED\)$/.test(x))).toBe(true);
    expect(j.entries.map((e) => e.ecgNr)).toEqual(j.entries.map((_, i) => i + 1));
    expect(j.shocks).toBe(1);
    expect(j.analyses).toBe(1);
    expect(texts.some((x) => /key|print|=/.test(x))).toBe(false);
    expect(j.entries.every((e) => /^\d\d:\d\d:\d\d$/.test(e.time))).toBe(true);
  });
});

describe('Metronom-Liste', () => {
  it('erneuter Druck auf „Metronom“ geht die Liste von unten (Aus) nach oben (Kind kont.)', () => {
    const sim = on();
    sim.device.monitor.setSensors({ pads: 'corpatch', padsContact: true }, 7);
    press(sim, 'AED', 7000);
    sim.device.setMetronome('Aus', 7200);
    press(sim, 'SK1', 7300);
    const items = sim.device.skCtxItems('Metronom');
    const cur = () => items[(sim.device.s.overlay as { idx: number }).idx];
    expect(cur()).toBe('Aus');
    const seen: string[] = [];
    for (let i = 0; i < 6; i++) { press(sim, 'SK1', 7500 + i * 200); seen.push(cur()); }
    expect(seen).toEqual(['Erw. 30:2', 'Erw. kont.', 'Kind 30:2', 'Kind 15:2', 'Kind kont.', 'Aus']);
  });
});

describe('Alarmtöne', () => {
  it('mehrere Alarme gleichzeitig: Tonfolgen überlagern sich nicht', () => {
    const sim = on();
    sim.device.monitor.setSensors({ spo2: false, ecg: false } as never, 7);
    sim.device.s.printer.paper = false;
    sim.device.cues.splice(0);
    const at: [number, string][] = [];
    for (let x = 7000; x <= 40_000; x += 50) {
      sim.tick(x);
      for (const c of sim.device.cues.splice(0)) if (c.k === 'alarm') at.push([x, c.prio]);
    }
    expect(sim.device.alarms.list().filter((a) => a.active).length).toBeGreaterThan(1);
    const rank = { high: 3, medium: 2, low: 1, reminder: 0 } as Record<string, number>;
    for (let i = 1; i < at.length; i++) {
      if (at[i][0] - at[i - 1][0] < 3000) expect(rank[at[i][1]]).toBeGreaterThan(rank[at[i - 1][1]]);
    }
  });
});

describe('CO2-Apnoe', () => {
  it('kein Apnoe-Alarm während laufender Reanimation, sonst schon', () => {
    const sim = on();
    sim.device.physio.set({ rhythm: 'VF', pulse: false, rr: 0, cpr: true }, 7);
    run(sim, 7000, 15000, 100);
    expect(sim.device.alarms.list().some((a) => a.key === 'APNOE')).toBe(false);
    sim.device.physio.set({ cpr: false }, 15);
    // erst nach 20 s ohne Atemzug (ANNAHME, übliche Kapnometer)
    run(sim, 15000, 33000, 100);
    expect(sim.device.alarms.list().some((a) => a.key === 'APNOE')).toBe(false);
    run(sim, 33000, 37000, 100);
    expect(sim.device.alarms.list().some((a) => a.key === 'APNOE')).toBe(true);
  });
});

describe('Kabel standardmäßig gesteckt, Instruktor hakt „angelegt“ an', () => {
  it('Klebe-Pads gesteckt, aber nicht angelegt: Ansage „Therapieelektroden lose“, keine Analyse; angelegt: Analyse läuft', () => {
    const sim = on();
    expect(sim.device.monitor.sensors.pads).toBe('corpatch');
    expect(sim.device.monitor.sensors.padsContact).toBe(false);
    sim.device.cues.splice(0);
    press(sim, 'AED', 7000);
    expect(sim.device.cues.some((c) => c.k === 'voice' && c.text === 'Therapieelektroden lose.')).toBe(true);
    press(sim, 'ANALYSE', 7500);
    expect(sim.device.s.defi.phase).toBe('idle');
    expect(sim.device.s.message?.text).toBe('Therapieelektroden lose');
    sim.device.monitor.setSensors({ padsContact: true }, 8);
    press(sim, 'ANALYSE', 8000);
    expect(sim.device.s.defi.phase).toBe('analysing');
  });
});

describe('Energiefeld Manuell', () => {
  it('beim Wechsel: Energiewahl aktiv; Drehrad drücken oder Energie-Softkey bestätigt', () => {
    const sim = onUnlocked();
    press(sim, 'MANUAL', 7000);
    expect(sim.device.s.defi.energyByWheel).toBe(true);
    press(sim, 'ENC', 7200);
    expect(sim.device.s.defi.energyByWheel).toBe(false);
    press(sim, 'MANUAL', 7400); // Taste Manuell erneut: zurück zur Wahl per Drehrad
    expect(sim.device.s.defi.energyByWheel).toBe(true);
    const sk = sim.device.softkeyLabels().indexOf('100');
    press(sim, `SK${sk + 1}` as ControlId, 7800);
    expect(sim.device.energy()).toBe(100);
    expect(sim.device.s.defi.energyByWheel).toBe(false);
  });
});

describe('Energie Manuell bleibt für die Sitzung', () => {
  it('Monitor/AED und zurück: gleiche Energie, bestätigt; nach Aus/Ein wieder Voreinstellung', () => {
    const sim = onUnlocked();
    press(sim, 'MANUAL', 7000);
    rot(sim, -3, 7100);
    const e = sim.device.energy();
    expect(e).not.toBe(200);
    press(sim, 'ENC', 7200);
    press(sim, 'MONITOR', 7400);
    press(sim, 'AED', 7600);
    expect(sim.device.energy()).not.toBe(e);
    press(sim, 'MANUAL', 7800);
    expect(sim.device.energy()).toBe(e);
    expect(sim.device.s.defi.energyByWheel).toBe(false);
  });
});

describe('R-EKG (GAN 6.4.3)', () => {
  const start = (ecg6: boolean) => {
    const sim = on();
    const d = sim.device;
    d.monitor.setSensors({ ecg6 }, 7);
    press(sim, 'SK5', 7000); // R-EKG → Vorschau
    expect(d.s.panel).toBe('rekg');
    expect(d.s.rekg.state).toBe('preview');
    press(sim, 'SK6', 8000); // Start vor „Bereit für R-EKG“: ohne Wirkung
    expect(d.s.rekg.state).toBe('preview');
    run(sim, 8100, 17200, 100);
    expect(d.rekgReady(17200)).toBe(true);
    press(sim, 'SK6', 17300); // Start: EKG angehalten und gespeichert, Dialog Geschlecht/Alter
    expect(d.s.rekg.state).toBe('patient');
    expect(d.einsatzInfo(0)?.rekgs.length).toBe(1);
    press(sim, 'SK4', 17600); // OK am mittleren Softkey
    expect(d.s.rekg.state).toBe('measuring');
    run(sim, 17700, 20500, 100);
    expect(d.s.rekg.state).toBe('done');
    expect(d.s.printer.jobs.length).toBe(0); // gedruckt wird erst mit [Drucken]
    expect(d.softkeyLabels()).toEqual(['Einst.', '', 'Forts.', 'Senden', 'Drucken', 'ECGmax', 'Abbr.']);
    press(sim, 'SK5', 20600); // Drucken
    return { sim, job: d.s.printer.jobs[0] };
  };
  it('mit 4-pol. Kabel: 12 Kanäle gedruckt, V1–V6 leer', () => {
    expect(start(false).job).toMatchObject({ kind: 'R-EKG', detail: expect.stringContaining('R-EKG 1 · 12-Kanal, 2x6 (ohne V1-V6), 50 mm/s') });
  });
  it('mit 6-pol. Ergänzungskabel: 12 Kanäle; [Forts.] neue Vorschau, [Abbr.] zurück zum Monitor', () => {
    const { sim, job } = start(true);
    expect(job).toMatchObject({ kind: 'R-EKG', detail: expect.stringContaining('R-EKG 1 · 12-Kanal, 2x6, 50 mm/s') });
    const d = sim.device;
    press(sim, 'SK3', 21000); // Forts.
    expect(d.s.rekg.state).toBe('preview');
    expect(d.rekgReady(21500)).toBe(false);
    press(sim, 'SK7', 21600); // Abbr.
    expect(d.s.panel).toBe(null);
  });
  it('[Einst.] öffnet die R-EKG-Druckereinstellungen (Bild 7-10); ohne Lizenz ist HES Pro gesperrt', () => {
    const { sim } = start(true);
    const d = sim.device;
    press(sim, 'SK1', 21000); // Einst.
    const o = d.s.overlay;
    expect(o).toMatchObject({ k: 'config', id: 'Drucker.Kurven', tab: 2 });
    // Standardwerte wie in Bild 7-10
    for (const [k, v] of [['ecg12', true], ['rep', true], ['info', true], ['speed', '50 mm/s'], ['format', '2x6'], ['dur', '5 s'],
      ['view', 'klassisch'], ['copy2', false], ['glasgowTable', true], ['ecgmax', false], ['ceb', false]] as const) {
      expect(d.cfg.get(`Drucker.R-EKG.${k}`)).toBe(v);
    }
    const fields = d.configFields(o as Extract<typeof o, { k: 'config' }>);
    const hes = fields.findIndex((f) => f.key === 'Drucker.R-EKG.hesTable');
    expect(fields[hes].disabled).toBe(true);
    expect(fields.find((f) => f.key === 'Drucker.R-EKG.glasgowTable')?.disabled).toBe(false);
    (o as { field: number }).field = hes;
    press(sim, 'ENC', 21200);
    expect(d.s.message?.text).toBe('Option nicht freigeschaltet');
    expect(d.cfg.get('Drucker.R-EKG.hesTable')).toBe(true);
  });
  it('unbekannte Rhythmus-ID bringt die Simulation nicht zum Absturz', () => {
    const sim = on();
    const d = sim.device;
    d.physio.set({ rhythm: 'sinus' as never, pulse: true }, 7);
    expect(d.physio.state.rhythm).toBe('SR');
    expect(() => run(sim, 7000, 9000)).not.toThrow();
    press(sim, 'PRINT', 9100);
    expect(d.s.printer.jobs.length).toBe(1);
  });
  it('gespeichert wird das tatsächlich aufgezeichnete EKG; spätere Rhythmusänderung ändert es nicht', () => {
    const sim = on();
    const d = sim.device;
    press(sim, 'SK5', 7000);
    run(sim, 7100, 17200, 20);
    press(sim, 'SK6', 17300); // Start
    const snap = d.rekgSnap(d.einsaetze[0].id, 1)!;
    expect(snap.data[1].length).toBe(2500); // 10 s x 250 Hz, Ableitung II
    expect(snap.data[6].every((v) => Number.isNaN(v))).toBe(true); // V1 nicht angelegt
    const ts = (17300 - 3000) / 1000;
    const before = Array.from({ length: 50 }, (_, k) => d.rekgValue('II', ts + k / 100));
    d.physio.set({ rhythm: 'VF', pulse: false }, 17.4);
    run(sim, 17400, 19000, 50);
    const after = Array.from({ length: 50 }, (_, k) => d.rekgValue('II', ts + k / 100));
    expect(after).toEqual(before);
    expect(before.some((v) => v !== null)).toBe(true);
  });
  it('Verstärkung x2 … x0,25; Änderung startet die Vorschau neu', () => {
    const sim = on();
    const d = sim.device;
    press(sim, 'SK5', 7000);
    run(sim, 7100, 17500, 100);
    expect(d.rekgReady(17500)).toBe(true);
    press(sim, 'SK1', 17600); // Ampl+
    expect(d.s.rekg.amp).toBe(2);
    expect(d.rekgReady(17800)).toBe(false);
    press(sim, 'SK1', 18000);
    expect(d.s.rekg.amp).toBe(2);
    for (let k = 0; k < 4; k++) press(sim, 'SK2', 18200 + k * 200);
    expect(d.s.rekg.amp).toBe(0.25);
  });
});

describe('Langzeit-EKG (GAN 6.5.3, Bild 6-18)', () => {
  it('Softkeys, Zeitachse mit dem Rad, [LZ-EKG] umschalten, Zoom, Drucken des gezeigten Abschnitts', () => {
    const sim = on();
    const d = sim.device;
    run(sim, 7000, 100_000, 500);
    press(sim, 'SK4', 100_100); // LZ-EKG
    expect(d.s.panel).toBe('lz');
    expect(d.softkeyLabels()).toEqual(['', 'Drucken', '', 'LZ-EKG', 'Zoom+', 'Zoom-', 'Schließen']);
    expect(d.s.lz).toMatchObject({ active: true, t0: null, speed: 25 });
    rot(sim, -1, 100_300); sim.tick(100_300); // ein Kurvenfeld (6,4 s) zurück
    expect(d.s.lz.t0).toBeCloseTo(100_300 - 4 * 6400 - 6400, -2);
    rot(sim, -50, 100_400); sim.tick(100_400); // nicht vor den Einsatzbeginn
    expect(d.s.lz.t0).toBe(d.einsaetze[0].startMs);
    press(sim, 'ENC', 100_500); // Drücken öffnet bei aktivem [LZ-EKG] kein Menü
    expect(d.s.overlay).toBe(null);
    press(sim, 'SK5', 100_700); // Zoom+
    expect(d.s.lz.speed).toBe(50);
    press(sim, 'SK6', 100_900); press(sim, 'SK6', 101_100); // Zoom- x2
    expect(d.s.lz.speed).toBe(12.5);
    press(sim, 'SK2', 101_300); // Drucken
    expect(d.s.printer.jobs[0]).toMatchObject({ kind: 'LZ-EKG', detail: expect.stringContaining('12.5 mm/s') });
    press(sim, 'SK4', 101_500); // [LZ-EKG] deaktivieren → Rad wählt Parameterfelder/Kurve
    expect(d.s.lz.active).toBe(false);
    rot(sim, 1, 101_700); sim.tick(101_700);
    expect(d.s.focus).not.toBe(null);
    press(sim, 'SK7', 101_900); // Schließen
    expect(d.s.panel).toBe(null);
  });
});

describe('Tortendiagramm (CPR-Zyklus)', () => {
  it('AED, Schock empfohlen: läuft erst nach dem Schock', () => {
    const sim = on();
    sim.device.monitor.setSensors({ pads: 'corpatch', padsContact: true }, 7);
    sim.device.physio.set({ rhythm: 'VF', pulse: false }, 7);
    press(sim, 'AED', 7000);
    press(sim, 'ANALYSE', 8000);
    run(sim, 8100, 17500);
    expect(sim.device.s.defi.phase).toBe('ready');
    expect(sim.device.s.defi.cprTimerStart).toBeNull();
    press(sim, 'SHOCK', 17600);
    expect(sim.device.s.defi.cprTimerStart).not.toBeNull();
  });
  it('Manuell: Laden startet das Tortendiagramm nicht', () => {
    const sim = onUnlocked();
    sim.device.monitor.setSensors({ pads: 'corpatch', padsContact: true }, 7);
    press(sim, 'MANUAL', 7000);
    press(sim, 'CHARGE', 7200);
    run(sim, 7300, 12500);
    expect(sim.device.s.defi.phase).toBe('ready');
    expect(sim.device.s.defi.cprTimerStart).toBeNull();
  });
});

describe('Einsatz-Übersicht (GAN 8.5.2)', () => {
  it('Langdruck Einsatz öffnet die Übersicht; Einsätze mit Daten, R-EKG-Übersicht', () => {
    const sim = on();
    const d = sim.device;
    expect(d.einsaetze.length).toBe(1);
    expect(d.einsaetze[0].id).toMatch(/^\d{14}$/);
    sim.feed({ kind: 'down', control: 'EINSATZ', t: 7000, source: 'test' });
    run(sim, 7000, 10200);
    sim.feed({ kind: 'up', control: 'EINSATZ', t: 10300, source: 'test' });
    expect(d.s.overlay?.k).toBe('einsatz');
    expect(d.log.all().some((e) => e.type === 'print' && e.t >= 7000)).toBe(false); // kein Protokollausdruck
    expect(d.einsatzInfo(0)?.rekgs.length).toBe(0);
    press(sim, 'SK4', 10500); // R-EKG: keins vorhanden
    expect(d.s.overlay?.k).toBe('einsatz');
  });
});

describe('Ereignisliste: Letztes löschen (GAN Bild 8-3, Tab. 11-15)', () => {
  it('erst anwählbar, wenn ein manuelles Ereignis gespeichert ist; löscht das letzte', () => {
    const sim = on();
    const d = sim.device;
    const open = (t: number) => { sim.feed({ kind: 'down', control: 'EVENT', t, source: 'test' }); run(sim, t, t + 3200); sim.feed({ kind: 'up', control: 'EVENT', t: t + 3300, source: 'test' }); };
    open(7000);
    expect(d.s.overlay?.k).toBe('eventList');
    sim.feed({ kind: 'rotate', delta: -1, t: 10500, source: 'test' }); // rückwärts: ohne Ereignis kein „Letztes löschen“
    expect(d.s.overlay?.k === 'eventList' && d.s.overlay.idx).toBe(7);
    press(sim, 'ENC', 10600); // Glukose
    expect(d.lastManualEvent()).not.toBeNull();
    open(11000);
    sim.feed({ kind: 'rotate', delta: -1, t: 14500, source: 'test' });
    expect(d.s.overlay?.k === 'eventList' && d.s.overlay.idx).toBe(8);
    press(sim, 'ENC', 14600);
    expect(d.lastManualEvent()).toBeNull();
    expect(buildJournal(d, 15000).entries.map((e) => e.text)).toContain('Letztes Ereignis gelöscht');
  });
});

describe('Einsatz-Übersicht: Rückkehr aus Trend und LZ-EKG', () => {
  it('Zurück aus dem Trend führt in die Einsatz-Übersicht, nicht auf den Startbildschirm', () => {
    const sim = on();
    const d = sim.device;
    const openOverview = (t: number) => { sim.feed({ kind: 'down', control: 'EINSATZ', t, source: 'test' }); run(sim, t, t + 3200); sim.feed({ kind: 'up', control: 'EINSATZ', t: t + 3300, source: 'test' }); };
    openOverview(7000);
    press(sim, 'SK2', 10500); // Trend
    expect(d.s.panel).toBe('trendTable');
    press(sim, 'BACK', 10700);
    expect(d.s.panel).toBeNull();
    expect(d.s.overlay?.k).toBe('einsatz');
    press(sim, 'SK3', 10900); // LZ-EKG
    expect(d.s.panel).toBe('lz');
    press(sim, 'SK7', 11100); // Schließen
    expect(d.s.overlay?.k).toBe('einsatz');
    press(sim, 'SK7', 11300); // Übersicht schließen
    expect(d.s.overlay).toBeNull();
    press(sim, 'BACK', 11500);
    expect(d.s.overlay).toBeNull(); // kein erneuter Rücksprung
  });
});

describe('Taste Drucken während eines Ausdrucks', () => {
  it('bricht auch einen gespeicherten Ausdruck (Protokoll) ab, statt einen Echtzeitausdruck zu starten', () => {
    const sim = on();
    const d = sim.device;
    press(sim, 'EINSATZ', 7000); // Protokoll
    d.printerBusy = true; // Drucker meldet: Ausdruck läuft
    press(sim, 'PRINT', 8000);
    expect(d.log.all().some((e) => e.type === 'print.stop' && e.data?.reason === 'user')).toBe(true);
    expect(d.log.all().filter((e) => e.type === 'print' && e.data?.kind === 'Echtzeitausdruck').length).toBe(0);
    expect(d.s.printer.running).toBe(false);
  });
});

describe('Kinder-Klebeelektroden (corPatch easy Pediatric)', () => {
  // Regression: defi.child wurde nie gesetzt – „Auto Energie AED Kind“ blieb wirkungslos, Kinder bekamen 200 J (GAN S. 65, 83, Tab. A-23)
  const kid = (sim: Simulator, t: number) => sim.device.monitor.setSensors({ pads: 'corpatch', padsPed: true, padsContact: true }, t / 1000);
  it('AED: Voreinstellung Kind (50 J) statt Erwachsene (200 J)', () => {
    const sim = on();
    kid(sim, 6900);
    press(sim, 'AED', 7000);
    expect(sim.device.s.defi.child).toBe(true);
    expect(sim.device.energy()).toBe(50);
  });
  it('Manuell: Softkeys 50/100 J, Drehrad höchstens 100 J', () => {
    const sim = onUnlocked();
    kid(sim, 6900);
    press(sim, 'MANUAL', 7000);
    expect(sim.device.energy()).toBe(50);
    const keys = sim.device.softkeyLabels();
    expect(keys).toContain('50');
    expect(keys).not.toContain('200');
    rot(sim, 40, 7100);
    expect(sim.device.energy()).toBe(100);
  });
  it('Elektroden im Einsatz gewechselt: Energie folgt dem Typ, Ladung wird verworfen', () => {
    const sim = onUnlocked();
    sim.device.monitor.setSensors({ padsContact: true }, 6.9);
    press(sim, 'MANUAL', 7000);
    expect(sim.device.energy()).toBe(200);
    kid(sim, 7100);
    run(sim, 7100, 7300);
    expect(sim.device.energy()).toBe(50);
    expect(sim.device.softkeyLabels()).toContain('100');
    sim.device.monitor.setSensors({ padsPed: false }, 7.4);
    run(sim, 7400, 7600);
    expect(sim.device.energy()).toBe(200);
  });
  it('Konfiguration: Kinderenergie nur bis 100 J einstellbar (GAN Tab. 7-15)', () => {
    const fields = DIALOGS.find((d) => d.id === 'Defi.Einstellungen')!.tabs.flatMap((x) => x.groups.flatMap((g) => g.fields));
    for (const k of ['manKind', 'aedKind']) {
      const f = fields.find((x) => x.id === k)!;
      expect(f.kind.k === 'num' && f.kind.max).toBe(100);
    }
  });
});

describe('Schrittmacher ohne Stimulation', () => {
  // Regression: setPacing plante den Eigenrhythmus bei jeder Bedienung neu (auch mit 0 mA) – ein Schlag fiel aus, PP fiel auf ≈ 62/min
  it('Wechsel in den Schrittmacher und Moduswahl lassen Puls und PP unverändert', () => {
    const sim = on();
    sim.device.monitor.setSensors({ pads: 'corpatch', padsContact: true }, 6.9);
    run(sim, 7000, 8000);
    press(sim, 'PACER', 8000);
    let minPp = Infinity;
    for (let t = 8000; t <= 20000; t += 50) {
      sim.tick(t);
      if (t === 9000) press(sim, 'SK4', 9000); // Platzierungsbild schließen
      const pp = sim.device.monitor.measured.pp;
      if (t > 9000 && pp !== null) minPp = Math.min(minPp, pp);
    }
    expect(minPp).toBeGreaterThanOrEqual(69);
  });
});

describe('HF kurz nach dem Start der Simulation', () => {
  // Regression: ohne Schlaghistorie meldete die Detektion 0 (Asystolie) – im Trend stand ein HF-Wert 0 beim Einschalten
  it('kein Asystolie-Wert, solange noch kein volles Messfenster vorliegt; Asystolie danach weiter 0', () => {
    const p = new Physiology();
    p.advance(0.5);
    expect(p.detectedRate(0.5)).toBeNull();
    const sim = new Simulator();
    press(sim, 'POWER', 0);
    run(sim, 0, 9000);
    expect(sim.device.monitor.trend.every((x) => x.hf !== 0)).toBe(true);
    sim.device.physio.set({ rhythm: 'ASY', pulse: false }, 9);
    run(sim, 9000, 25000);
    expect(sim.device.monitor.measured.hf).toBe(0);
  });
});

describe('Geräteuhr', () => {
  // Regression: clockDate rechnete bei jedem Aufruf mit Date.now() – lief die Simulation schneller als die Wanduhr,
  // verschob sich die Uhrzeit vergangener Ereignisse (CPR-Beginn im Ausdruck wich um eine Minute ab)
  it('Uhrzeit eines vergangenen Zeitpunkts bleibt gleich, auch wenn Simulation und Wanduhr verschieden laufen', () => {
    const wall = vi.spyOn(Date, 'now').mockReturnValue(new Date(2026, 0, 1, 10, 0, 50).getTime());
    try {
      const sim = new Simulator();
      sim.tick(0);
      const before = sim.device.clockDate(30_000).getTime();
      run(sim, 0, 60_000, 500); // 60 s Simulation, Wanduhr steht
      expect(sim.device.clockDate(30_000).getTime()).toBe(before);
      expect(sim.device.clockStr(30_000)).toBe('10:01');
    } finally { wall.mockRestore(); }
  });
});
