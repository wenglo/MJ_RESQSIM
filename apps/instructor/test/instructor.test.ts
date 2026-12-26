/**
 * Instruktor: Steuerprotokoll (Befehle, Zustandsmeldung), Entwurf (gleiche Regeln wie das Gerät), Vorlagen
 * (medizinisch widerspruchsfrei), Verlauf, Szenariouhr, Übungsprotokoll.
 */
import { describe, expect, it } from 'vitest';
import { DEFAULT_PATIENT, normalizePatient, RHYTHMS, rhythmDef, Simulator, type PatientState } from '@resqsim/sim-core';
import { applyCommand, describe as describeEvent, snapshot, tickTrend, type Command } from '@resqsim/web-shared/control';
import { protocolPages, wrap } from '../src/debrief';
import { alarmParams, MARKER_SUGGESTIONS, MAX_DOCS, mergeDocs,
  changeText, cprToggle, DeviceFollower, Draft, EventStore, full, hasRate, hrRange, perfused, preset, PRESETS, presetFrom, presetTarget, presetUserSave, presetUserStore, protocolRows, QUICK, ScenarioClock, SPEC,
  type NumKey,
  isDoctorCall, markerTone,
  undoPayload,
  collapseFeed,
} from '../src/instructorModel';

let T = 0;
const tick = (sim: Simulator, ms: number, step = 50) => { const end = T + ms; for (; T < end; T += step) { sim.tick(T); tickTrend(sim.device, T); } sim.tick(T); };
const press = (sim: Simulator, c: string, holdMs = 100) => {
  sim.feed({ kind: 'down', control: c as never, t: T, source: 'test' }); tick(sim, holdMs);
  sim.feed({ kind: 'up', control: c as never, t: T, source: 'test' }); tick(sim, 100);
};
function boot(on = true) {
  T = 0;
  const sim = new Simulator();
  if (on) { press(sim, 'POWER', 150); tick(sim, 6500, 100); }
  return sim;
}
const cmd = (sim: Simulator, c: Command) => applyCommand(sim.device, c, T);

describe('Steuerprotokoll: Befehle', () => {
  it('jeder Befehl wirkt auf das Gerät', () => {
    const sim = boot();
    const d = sim.device;
    cmd(sim, { t: 'patient', p: { rhythm: 'AF', hr: 120 } });
    expect(d.physio.state).toMatchObject({ rhythm: 'AF', hr: 120 });
    cmd(sim, { t: 'sensors', p: { spo2: false, ecg6: true } });
    expect(d.monitor.sensors).toMatchObject({ spo2: false, ecg6: true });
    cmd(sim, { t: 'modules', p: { pbox: 'radio', mains: false } });
    expect(d.s.modules).toMatchObject({ pbox: 'radio', mains: false });
    cmd(sim, { t: 'battery', k: 'pbox', v: 12.6 });
    expect(d.s.modules.batt.pbox).toBe(13);
    cmd(sim, { t: 'battery', k: 'mon', v: 140 });
    expect(d.s.modules.batt.mon).toBe(100);
    cmd(sim, { t: 'paper', v: false });
    expect(d.s.printer.paper).toBe(false);
    cmd(sim, { t: 'shockOutcome', v: { rhythm: 'SR', pulse: true } });
    expect(d.shockOutcome).toEqual({ rhythm: 'SR', pulse: true });
    cmd(sim, { t: 'interp', v: 'hes' });
    expect(d.licenses).toEqual({ glasgowFull: false, hesPro: true });
    cmd(sim, { t: 'links', p: { network: false, btRange: false } });
    expect(d.comms).toMatchObject({ network: false, btRange: false });
    cmd(sim, { t: 'links', p: { network: true } });
    cmd(sim, { t: 'webMessage', text: '  Schockraum bereit  ' });
    expect(d.comms.webMessages.map((m) => m.text)).toEqual(['Schockraum bereit']);
    cmd(sim, { t: 'webMessage', text: '   ' }); // leer: nichts
    expect(d.comms.webMessages).toHaveLength(1);
    cmd(sim, { t: 'mirror' }); // Sache der Geräteseite, ändert nichts
    cmd(sim, { t: 'patientReset' });
    expect(d.physio.state).toMatchObject({ rhythm: 'SR', hr: 72 });
  });
  it('new exercise: the blood pressure of the patient before is gone, also while a measurement runs', () => {
    const sim = boot(), { monitor } = sim.device;
    cmd(sim, { t: 'sensors', p: { nibdCuff: true } });
    monitor.nibdStart(T / 1000); tick(sim, 60_000);
    expect(snapshot(sim.device, T).display.nibd).not.toBeNull();
    monitor.nibdSetAuto(true); monitor.nibdStart(T / 1000); tick(sim, 2000);
    expect(monitor.nibd.phase).not.toBe('idle');
    cmd(sim, { t: 'reset' });
    expect(snapshot(sim.device, T).display).toMatchObject({ nibd: null, nibdRunning: false });
    tick(sim, 60_000);
    expect(monitor.nibd).toMatchObject({ last: null, history: [], auto: false, phase: 'idle' });
  });
  it('„Neue Übung“ setzt Patient, Sensoren, Module, Umgebung und Schockreaktion zurück – das Gerät bleibt an', () => {
    const sim = boot();
    const d = sim.device;
    cmd(sim, { t: 'patient', p: { rhythm: 'VF', pulse: false, rr: 0 } });
    cmd(sim, { t: 'sensors', p: { spo2: false, electrodesOff: ['R'], ibp: ['art', 'none', 'none', 'none'], ibpHeightCm: [10, 0, 0, 0] } });
    cmd(sim, { t: 'modules', p: { pbox: 'none', defi: 'radio', mains: true } });
    cmd(sim, { t: 'battery', k: 'defi', v: 5 });
    cmd(sim, { t: 'paper', v: false });
    cmd(sim, { t: 'shockOutcome', v: { rhythm: 'ASY', pulse: false } });
    cmd(sim, { t: 'links', p: { network: false, btRange: false } });
    cmd(sim, { t: 'trend', p: { hr: 150 }, durS: 60 });
    cmd(sim, { t: 'reset' });
    tick(sim, 2000);
    expect(d.physio.state).toEqual(normalizePatient({ ...DEFAULT_PATIENT }));
    expect(d.monitor.sensors).toMatchObject({ spo2: true, electrodesOff: [], ibp: ['none', 'none', 'none', 'none'], ibpHeightCm: [0, 0, 0, 0] });
    expect(d.s.modules).toMatchObject({ pbox: 'ir', defi: 'ir', mains: false });
    expect(d.s.modules.batt.defi).toBe(95);
    expect(d.s.printer.paper).toBe(true);
    expect(d.shockOutcome).toBeNull();
    expect(d.comms).toMatchObject({ network: true, btRange: true });
    expect(snapshot(d, T).trend).toBeNull();
    expect(d.s.power).toBe('on');
  });
  it('Übergang: Zahlenwerte laufen linear, Rhythmus sofort, Ende exakt am Ziel', () => {
    const sim = boot();
    const d = sim.device;
    cmd(sim, { t: 'trend', p: { rhythm: 'ST', hr: 140, spo2: 85, temp1: 38.4 }, durS: 20 });
    // Sinusrhythmus heißt nach der Frequenz: anfangs noch 72/min = SR, erst über 100/min Sinustachykardie
    expect(d.physio.state.rhythm).toBe('SR');
    tick(sim, 10000);
    expect(d.physio.state.hr).toBeGreaterThan(100);
    expect(d.physio.state.hr).toBeLessThan(140);
    expect(snapshot(d, T).trend?.remainingS).toBeCloseTo(10, 0);
    tick(sim, 11000);
    expect(d.physio.state).toMatchObject({ rhythm: 'ST', hr: 140, spo2: 85, temp1: 38.4 });
    expect(snapshot(d, T).trend).toBeNull();
    // Wechsel in einen anderen Rhythmus gilt sofort (Frequenz im Bereich des neuen Rhythmus)
    cmd(sim, { t: 'trend', p: { rhythm: 'VT', hr: 180 }, durS: 30 });
    expect(d.physio.state.rhythm).toBe('VT');
    expect(d.physio.state.hr).toBeGreaterThanOrEqual(100);
  });
  it('Übergang: das EKG schlägt durchgehend, die Frequenz steigt mit (keine Nulllinie)', () => {
    for (const [rhythm, from, to] of [['SR', 72, 150], ['SR', 150, 50], ['AVB3', 30, 50], ['AF', 90, 150], ['VT', 140, 200]] as const) {
      const sim = boot();
      const d = sim.device;
      cmd(sim, { t: 'trend', p: { rhythm, hr: from }, durS: 0 });
      tick(sim, 3000);
      cmd(sim, { t: 'trend', p: { hr: to }, durS: 20 });
      const t0 = T / 1000;
      tick(sim, 22000);
      const qrs = d.physio.beatsBetween(t0, T / 1000).filter((b) => b.kind !== 'Pblocked').map((b) => b.t);
      const gaps = qrs.slice(1).map((x, i) => x - qrs[i]);
      const maxRR = (60 / Math.min(from, to)) * (rhythm === 'AF' ? 1.5 : 1.1);
      // kein Schlag fällt aus: kein Intervall länger als das 1,5-Fache des vorigen (auch beim Umbenennen SR → ST bei 100/min)
      if (rhythm !== 'AF') for (let i = 1; i < gaps.length; i++) expect(gaps[i], `${rhythm} ${from}→${to} Schlag ${i}`).toBeLessThan(gaps[i - 1] * 1.5);
      expect(Math.max(...gaps), `${rhythm} ${from}→${to}`).toBeLessThan(maxRR);
      // mittlere Frequenz liegt zwischen Anfang und Ziel
      const mean = (60 * (qrs.length - 1)) / (qrs[qrs.length - 1] - qrs[0]);
      expect(mean).toBeGreaterThan(Math.min(from, to) * 0.9);
      expect(mean).toBeLessThan(Math.max(from, to) * 1.1);
      // am Ende: Zielfrequenz im EKG
      tick(sim, 10000);
      const end = d.physio.beatsBetween(T / 1000 - 8, T / 1000).filter((b) => b.kind !== 'Pblocked').map((b) => b.t);
      expect((60 * (end.length - 1)) / (end[end.length - 1] - end[0])).toBeCloseTo(to, rhythm === 'AF' ? -1.3 : -0.5);
    }
  });
  it('überlappende Übergänge: ein neuer Übergang lässt laufende anderer Werte weiterlaufen', () => {
    const sim = boot();
    const d = sim.device;
    cmd(sim, { t: 'trend', p: { hr: 132, sys: 90 }, durS: 60 });
    tick(sim, 20000);
    const hrMid = d.physio.state.hr;
    expect(hrMid).toBeGreaterThan(72);
    expect(hrMid).toBeLessThan(132);
    // zweiter Übergang nur für SpO₂ – HF und Blutdruck dürfen nicht auf halbem Weg stehen bleiben
    cmd(sim, { t: 'trend', p: { spo2: 86 }, durS: 10 });
    expect(snapshot(d, T).trend?.to).toEqual({ hr: 132, sys: 90, spo2: 86 });
    expect(snapshot(d, T).trend?.remainingS).toBeCloseTo(40, 0);
    tick(sim, 11000);
    expect(d.physio.state.spo2).toBe(86);
    expect(d.physio.state.hr).toBeGreaterThan(hrMid);
    expect(snapshot(d, T).trend?.to).toEqual({ hr: 132, sys: 90 });
    tick(sim, 30000);
    expect(d.physio.state).toMatchObject({ hr: 132, sys: 90, spo2: 86 });
    expect(snapshot(d, T).trend).toBeNull();
    // neuer Befehl für denselben Wert ersetzt dessen Übergang; sofortiger Wert beendet ihn
    cmd(sim, { t: 'trend', p: { hr: 150, spo2: 80 }, durS: 30 });
    tick(sim, 5000);
    cmd(sim, { t: 'trend', p: { hr: 100 }, durS: 0 });
    expect(d.physio.state.hr).toBe(100);
    tick(sim, 5000);
    expect(d.physio.state.hr).toBe(100);
    expect(snapshot(d, T).trend?.to).toEqual({ spo2: 80 });
  });
  it('Entwurf: gesendete Werte bleiben angezeigt, bis das Gerät sie meldet (kein Zurückspringen)', () => {
    const sim = boot();
    const d = sim.device;
    const dr = new Draft();
    const snapAt = () => { const s = snapshot(d, T); dr.setBase(s.patient, s.trend?.to ?? {}, s.now); return s; };
    snapAt();
    dr.set('hr', 120);
    expect(dr.val('hr')).toBe(120);
    const p = dr.payload();
    const s0 = snapshot(d, T); // Meldung, die vor dem Befehl unterwegs war
    dr.clear(); dr.sent(p, s0.now);
    expect(dr.val('hr')).toBe(120);
    dr.setBase(s0.patient, s0.trend?.to ?? {}, s0.now + 400); // veraltete Meldung trifft ein
    expect(dr.val('hr')).toBe(120);
    expect(dr.count()).toBe(0);
    // Übergang 30 s: Ziel wird angezeigt, der aktuelle Wert läuft im Gerät
    cmd(sim, { t: 'trend', p, durS: 30 });
    tick(sim, 10000);
    snapAt();
    expect(dr.val('hr')).toBe(120);
    expect(dr.live.hr).toBeLessThan(120);
    expect(dr.fly).toEqual({}); // vom Gerät bestätigt (Ziel des Übergangs)
    // Entwurf während des Übergangs bezieht sich auf das Ziel
    dr.set('hr', 120);
    expect(dr.count()).toBe(0);
    // Gerät übernimmt den Wert nie (z. B. getrennt): nach FLY_MS gilt wieder das Gerät
    const s1 = snapshot(d, T);
    dr.sent({ spo2: 80 }, s1.now);
    dr.setBase(s1.patient, s1.trend?.to ?? {}, s1.now + Draft.FLY_MS + 1);
    expect(dr.val('spo2')).toBe(d.physio.state.spo2);
  });
  it('fremde/fehlerhafte Befehle stören das Gerät nicht', () => {
    const sim = boot();
    const d = sim.device;
    cmd(sim, { t: 'patient', p: { rhythm: 'XYZ' as never } });
    expect(d.physio.state.rhythm).toBe('SR');
    expect(() => applyCommand(d, { t: 'unbekannt' } as never, T)).not.toThrow();
    tick(sim, 1000);
    expect(d.s.power).toBe('on');
  });
});

describe('Steuerprotokoll: Zustandsmeldung', () => {
  it('Ereignisse haben stabile Kennung und Zeit – die Liste des Instruktors springt nicht', () => {
    const sim = boot();
    const a = snapshot(sim.device, T);
    tick(sim, 3000);
    const b = snapshot(sim.device, T);
    expect(a.events.length).toBeGreaterThan(0);
    for (const e of a.events) {
      const same = b.events.find((x) => x.id === e.id);
      expect(same, e.text).toBeDefined();
      expect(same!.at).toBe(e.at);
    }
  });
  it('ausgeschaltetes Gerät meldet keine Messwerte und keine Alarme', () => {
    const sim = boot(false);
    const s = snapshot(sim.device, T);
    expect(s.display.power).toBe('off');
    expect(s.display).toMatchObject({ hf: null, spo2: null, etco2: null, alarm: null, alarms: [] });
  });
  it('eingeschaltet: Messwerte, Alarme, Kommunikation', () => {
    const sim = boot();
    const d = sim.device;
    cmd(sim, { t: 'webMessage', text: 'Hallo' });
    tick(sim, 3000);
    const s = snapshot(d, T);
    expect(s.display.hf).toBe(72);
    expect(s.comms.webMessages).toEqual([{ nr: 1, text: 'Hallo', read: false }]);
    expect(s.display.alarms.some((a) => a.text === 'webMessage Nr. 1')).toBe(true);
    expect(JSON.parse(JSON.stringify(s))).toEqual(s); // übertragbar
  });
  it('jedes für den Instruktor relevante Geräteereignis hat einen Klartext', () => {
    const relevant = ['power.on', 'power.off', 'mode.change', 'aed.analysisStart', 'aed.result', 'defi.charge', 'defi.ready', 'defi.shock', 'defi.energy',
      'defi.sync', 'defi.internalDischarge', 'scenario.shockOutcome', 'pacer.mode', 'pacer.intensity', 'pacer.rate', 'pacer.off', 'pacer.pause', 'pacer.resume',
      'metronome', 'nibd.start', 'nibd.result', 'nibd.error', 'nibd.stop', 'nibd.test', 'ibp.calibrate', 'alarm.raise', 'alarm.ack', 'alarm.suppress',
      'print', 'rekg.start', 'rekg.send', 'rekg.sent', 'rekg.sendFail', 'device.event', 'telemetry.connected', 'telemetry.failed', 'bt.connected',
      'bt.failed', 'bt.lost', 'webmessage.received', 'webmessage.opened', 'upload.done', 'upload.abort', 'comms.network', 'comms.btRange', 'cpr.test'];
    for (const t of relevant) {
      const r = describeEvent(t, { mode: 'aed', result: 'shock', energyJ: 200, n: 1, text: 'X', kind: 'Adrenalin', nr: 1, target: 'Klinik', device: 'cpr', on: true, ok: true, ch: 1, sys: 120, dia: 80, map: 93, mA: 60, rate: 70, reason: 'timeout', leads: 12, rhythm: 'SR', pulse: true });
      expect(r, t).not.toBeNull();
      expect(r!.text, t).not.toMatch(/undefined|\[object/);
    }
    expect(describeEvent('view.select', {})).toBeNull(); // Menübedienung: ohne Belang
  });
  it('Klartexte der Ereignisse eines echten Ablaufs enthalten keine Platzhalter', () => {
    const sim = boot();
    const d = sim.device;
    cmd(sim, { t: 'patient', p: { rhythm: 'VF', pulse: false, rr: 0 } });
    cmd(sim, { t: 'sensors', p: { padsContact: true } });
    press(sim, 'AED'); tick(sim, 20000, 100);
    press(sim, 'SHOCK', 300); tick(sim, 3000, 100);
    cmd(sim, { t: 'links', p: { network: false } });
    const s = snapshot(d, T);
    expect(s.events.length).toBeGreaterThan(3);
    for (const e of s.events) expect(e.text).not.toMatch(/undefined|null|\[object|NaN/);
  });
});

describe('Entwurf: gleiche Regeln wie das Gerät (medizinisch widerspruchsfrei)', () => {
  const sendAndCompare = (dr: Draft) => {
    const sim = boot();
    const d = sim.device;
    d.physio.set({ ...dr.base }, T / 1000);
    cmd(sim, { t: 'trend', p: dr.payload(), durS: 0 });
    const want = dr.current();
    for (const k of Object.keys(want) as (keyof PatientState)[]) expect(d.physio.state[k], k).toEqual(want[k]);
  };
  it('Frequenz außerhalb des Rhythmusbereichs wird begrenzt (AV-Block III° max. 50/min)', () => {
    const dr = new Draft();
    dr.set('rhythm', 'AVB3');
    expect(dr.val('hr')).toBe(rhythmDef('AVB3').defaultHr);
    dr.set('hr', 120);
    expect(dr.val('hr')).toBe(50);
    sendAndCompare(dr);
  });
  it('Sinusrhythmus heißt je nach Frequenz Sinusbradykardie/-tachykardie (wie am Monitor)', () => {
    const dr = new Draft();
    dr.set('hr', 44);
    expect(dr.val('rhythm')).toBe('SB');
    dr.set('hr', 130);
    expect(dr.val('rhythm')).toBe('ST');
    sendAndCompare(dr);
  });
  it('Blutdruck: diastolisch mindestens 10 mmHg unter systolisch', () => {
    const dr = new Draft();
    dr.set('dia', 150);
    expect(dr.val('dia')).toBe(dr.val('sys') - 10);
    dr.set('sys', 60);
    expect(dr.val('sys') - dr.val('dia')).toBeGreaterThanOrEqual(10);
    sendAndCompare(dr);
  });
  it('Temperatur T2 folgt T1 (0,2 °C darunter) und zählt nicht als eigene Änderung', () => {
    const dr = new Draft();
    dr.set('temp1', 38.5);
    expect(dr.val('temp2')).toBe(38.3);
    expect(dr.count()).toBe(1);
  });
  it('Rhythmuswechsel setzt die typische Frequenz; zurück zum Gerätezustand hebt den Entwurf auf', () => {
    const dr = new Draft();
    dr.set('rhythm', 'VT');
    expect(dr.val('hr')).toBe(200);
    dr.set('rhythm', 'SR');
    expect(dr.count()).toBe(0);
  });
  it('erreichte Werte verschwinden aus dem Entwurf (neuer Gerätezustand)', () => {
    const dr = new Draft();
    dr.set('spo2', 88);
    dr.set('etco2', 50);
    dr.setBase({ ...DEFAULT_PATIENT, spo2: 88 });
    expect(Object.keys(dr.d)).toEqual(['etco2']);
  });
  it('Senden mit Rhythmuswechsel enthält immer die Frequenz (Gerät setzt sonst die Standardfrequenz)', () => {
    const dr = new Draft();
    dr.base = { ...DEFAULT_PATIENT, hr: 72 };
    dr.set('rhythm', 'AF');
    dr.set('hr', 72);
    expect(dr.payload()).toMatchObject({ rhythm: 'AF', hr: 72 });
    sendAndCompare(dr);
  });
  it('Zufallsentwürfe: das Gerät übernimmt jeden Entwurf exakt (100 Durchläufe)', () => {
    let seed = 7;
    const rnd = () => ((seed = (seed * 1103515245 + 12345) % 2 ** 31) / 2 ** 31);
    const keys = Object.keys(SPEC) as NumKey[];
    for (let n = 0; n < 100; n++) {
      const dr = new Draft();
      for (let i = 0; i < 6; i++) {
        const r = rnd();
        if (r < 0.2) dr.set('rhythm', RHYTHMS[Math.floor(rnd() * RHYTHMS.length)].id);
        else if (r < 0.3) dr.set('pulse', rnd() < 0.5);
        else { const k = keys[Math.floor(rnd() * keys.length)]; const s = SPEC[k]!; dr.set(k, Math.round((s.min + rnd() * (s.max - s.min)) / s.step) * s.step as never); }
      }
      expect(normalizePatient(dr.current())).toEqual(dr.current());
      sendAndCompare(dr);
    }
  });
});

describe('Vorlagen: medizinisch plausibel und vom Gerät unverändert übernommen', () => {
  for (const pr of PRESETS) {
    it(pr.name, () => {
      const st = full(pr.p);
      expect(normalizePatient(st), 'widerspruchsfrei (Rhythmus/Frequenz/Blutdruck)').toEqual(st);
      const r = rhythmDef(st.rhythm);
      if (!r.organized || !st.pulse) {
        // Kreislaufstillstand: keine Spontanatmung; etCO₂ ohne HLW niedrig
        expect(st.rr, 'Atemfrequenz bei Kreislaufstillstand').toBe(0);
        expect(st.etco2).toBeLessThanOrEqual(20);
        expect(st.cpr).toBe(false);
      } else {
        expect(st.sys - st.dia).toBeGreaterThanOrEqual(15);
        expect(st.rr).toBeGreaterThan(0);
        expect(st.etco2).toBeGreaterThanOrEqual(15);
        expect(st.spo2).toBeGreaterThanOrEqual(70);
        const hr = hrRange(st.rhythm)!;
        expect(st.hr).toBeGreaterThanOrEqual(hr[0]);
        expect(st.hr).toBeLessThanOrEqual(hr[1]);
      }
      if (st.rhythm === 'VF') expect(st.vfAmplitudeMv).toBeGreaterThan(0);
      // Kältezittern nur bei leichter Hypothermie (32–35 °C), darunter erlischt es
      if (st.muscleArtifact > 0.3 && st.temp1 < 36) expect(st.temp1).toBeGreaterThanOrEqual(32);
    });
  }
  it('Namen eindeutig, Schnellwahl verweist auf vorhandene Vorlagen', () => {
    expect(new Set(PRESETS.map((p) => p.name)).size).toBe(PRESETS.length);
    for (const q of QUICK) expect(PRESETS.some((p) => p.name === q.preset), q.preset).toBe(true);
  });
  it('schockbare Vorlagen sind VF oder pulslose VT, nicht schockbare nicht', () => {
    for (const pr of PRESETS) {
      const st = full(pr.p);
      const shockable = st.rhythm === 'VF' || (st.rhythm === 'VT' && !st.pulse);
      if (pr.note === 'schockbar') expect(shockable, pr.name).toBe(true);
      if (pr.note === 'nicht schockbar') expect(shockable, pr.name).toBe(false);
    }
  });
  it('eigene Zustände: speichern/laden, fehlerhafte Speicherdaten ignoriert', () => {
    const p = presetFrom('Mein Zustand', { ...DEFAULT_PATIENT, hr: 99, spo2: 90 });
    expect(p.p).toEqual({ hr: 99, spo2: 90 });
    const back = presetUserStore(presetUserSave([p]));
    expect(back).toEqual([{ ...p, group: 'Eigene Zustände', user: true }]);
    expect(presetUserStore('kaputt')).toEqual([]);
    expect(presetUserStore('{"a":1}')).toEqual([]);
    expect(presetUserStore('[{"name":3},{"name":"x","p":{"hr":80}}]')).toHaveLength(1);
    // fremde Speicherdaten: nur bekannte Größen mit passendem Typ, gültiger Rhythmus
    const [x] = presetUserStore(JSON.stringify([{ name: 'x', p: { hr: 'schnell', spo2: 91, foo: 1, rhythm: 'XYZ', pulse: true, sys: null } }]));
    expect(x.p).toEqual({ spo2: 91, pulse: true });
    expect(presetUserStore('[{"name":"","p":{}}]')).toEqual([]);
  });
  it('hasRate/perfused', () => {
    expect(hasRate(full({ rhythm: 'VF' }))).toBe(false);
    expect(perfused(full({ rhythm: 'SR', pulse: false }))).toBe(false);
    expect(perfused(full({}))).toBe(true);
  });
});

describe('Vorlagen anwenden: Regeln wie in der Realität', () => {
  const go = (cur: PatientState, name: string) => { const pr = preset(name); return presetTarget(cur, pr.p, pr.reset); };
  it('Rhythmuswechsel im Stillstand (PEA → VF): Kompressionen und Beatmung des Teams laufen weiter', () => {
    const cur = normalizePatient({ ...full(preset('PEA').p), cpr: true, rr: 10, cprDepthCm: 4 });
    const t = go(cur, 'Kammerflimmern');
    expect(t).toMatchObject({ rhythm: 'VF', pulse: false, cpr: true, rr: 10, cprDepthCm: 4 });
  });
  it('Kollaps aus Kreislauf (SR → VF): noch keine HLW, keine Atmung', () => {
    expect(go(full({}), 'Kammerflimmern')).toMatchObject({ rhythm: 'VF', cpr: false, rr: 0 });
  });
  it('Körpertemperatur und Kältezittern springen nicht mit dem Rhythmus', () => {
    const cold = go(full({}), 'Unterkühlung mit Kältezittern');
    const t = go(cold, 'Kammerflimmern');
    expect(t.temp1).toBe(34.2);
    expect(t.muscleArtifact).toBe(0.7);
    expect(go(t, 'Ausgangszustand')).toEqual(normalizePatient(full({})));
  });
  it('Infarkt: ST-Hebung besteht über Kammerflimmern und ROSC fort', () => {
    const stemi = go(full({}), 'Inferiorer STEMI');
    const vf = go(stemi, 'Kammerflimmern');
    const rosc = go({ ...vf, cpr: true, rr: 10 }, 'ROSC');
    expect(rosc).toMatchObject({ rhythm: 'ST', pulse: true, cpr: false, stElevationMv: 0.3 });
    // aus stabilem Zustand gilt die Vorlage (keine ST-Hebung bei Hypoxie)
    expect(go(stemi, 'Hypoxie').stElevationMv).toBe(0);
  });
  it('HLW-Beginn im Stillstand: Beatmung 10/min, Monitor zeigt etCO₂ 10–20 mmHg (ERC 2021)', () => {
    const vf = go(full({}), 'Kammerflimmern');
    expect(cprToggle(vf)).toEqual({ cpr: true, rr: 10 });
    expect(cprToggle({ ...vf, cpr: true, rr: 10 })).toEqual({ cpr: false });
    expect(cprToggle(full({}))).toEqual({ cpr: true });
    const sim = boot();
    const d = sim.device;
    cmd(sim, { t: 'trend', p: vf, durS: 0 });
    tick(sim, 30000, 100);
    expect(d.physio.etco2()).toBe(0); // keine Beatmung
    cmd(sim, { t: 'trend', p: cprToggle(d.physio.state), durS: 0 });
    tick(sim, 30000, 100);
    expect(d.physio.etco2()).toBeGreaterThanOrEqual(10);
    expect(d.physio.etco2()).toBeLessThanOrEqual(20);
    // Rhythmuswechsel per Vorlage stoppt die HLW nicht
    cmd(sim, { t: 'trend', p: presetTarget(d.physio.state, preset('Asystolie').p), durS: 0 });
    tick(sim, 5000, 100);
    expect(d.physio.state).toMatchObject({ rhythm: 'ASY', cpr: true, rr: 10 });
    // ROSC: etCO₂ steigt rasch auf den eingestellten Wert
    cmd(sim, { t: 'trend', p: presetTarget(d.physio.state, preset('ROSC').p), durS: 0 });
    tick(sim, 30000, 100);
    expect(d.physio.etco2()).toBeGreaterThan(40);
  });
  it('jede Vorlage aus jedem Zustand: Ergebnis ist widerspruchsfrei', () => {
    for (const a of PRESETS) for (const b of PRESETS) {
      const cur = presetTarget(full({}), a.p, a.reset);
      const t = presetTarget(cur, b.p, b.reset);
      expect(normalizePatient(t), `${a.name} → ${b.name}`).toEqual(t);
      expect(t.rhythm).toBe(normalizePatient(full(b.p)).rhythm);
      expect(t.pulse).toBe(full(b.p).pulse);
    }
  });
});

describe('Verlauf, Szenariouhr, Protokoll', () => {
  it('Ereignisse werden zusammengeführt, ohne Doppel; Version ändert sich nur bei Neuem', () => {
    const s = new EventStore();
    const ev = [{ id: 1, at: 1000, type: 'power.on', text: 'Gerät eingeschaltet', level: 'info' as const }];
    expect(s.merge(ev)).toBe(true);
    const v = s.version;
    expect(s.merge(ev)).toBe(false);
    expect(s.version).toBe(v);
    // Neuladen der Geräteseite: gleiche Nummer, andere Zeit → neues Ereignis
    expect(s.merge([{ ...ev[0], at: 9000 }])).toBe(true);
    expect(s.size).toBe(2);
    s.marker(5000, 'Intubation');
    s.instr(6000, 'Instruktor: VF');
    expect(s.list().map((e) => e.at)).toEqual([9000, 6000, 5000, 1000]);
    expect(s.list('instr').map((e) => e.text)).toEqual(['Instruktor: VF', 'Marker 1: Intubation']);
    const r = new EventStore();
    r.restore(JSON.parse(JSON.stringify(s.dump())));
    expect(r.list()).toEqual(s.list());
    expect(r.marker(7000)).toBe(2);
    r.restore('Unsinn');
    expect(r.size).toBe(5);
    // Neue Übung: das Gerät meldet weiter sein ganzes Protokoll – Altes bleibt draußen, auch nach Neuladen
    r.clear(8000);
    expect(r.merge([{ ...ev[0], at: 7999 }, { id: 2, at: 8000, type: 'alarm.raise', text: 'Alarm', level: 'alarm' }])).toBe(true);
    expect(r.list().map((e) => e.at)).toEqual([8000]);
    const q = new EventStore();
    q.restore(JSON.parse(JSON.stringify(r.dump())));
    expect(q.merge([{ ...ev[0], at: 7999 }])).toBe(false);
  });
  it('Szenariouhr mit Pausen; Ereignisse vor dem Start ohne Szenariozeit', () => {
    const c = new ScenarioClock();
    expect(c.at(500)).toBeNull();
    c.start(1000);
    c.stop(3000);
    c.start(10_000);
    expect(c.elapsed(12_000)).toBe(4000);
    expect(c.at(2000)).toBe(1000);
    expect(c.at(5000)).toBe(2000); // in der Pause steht die Uhr
    expect(c.at(500)).toBeNull();
    c.toggle(13_000);
    expect(c.running).toBe(false);
    expect(c.elapsed(20_000)).toBe(5000);
    c.reset();
    expect(c.started).toBe(false);
  });
  it('Klartext der Eingriffe', () => {
    expect(changeText({ rhythm: 'VF', pulse: false }, 0)).toBe('Instruktor: Kammerflimmern · ohne Puls');
    expect(changeText({ hr: 120, spo2: 88 }, 30)).toBe('Instruktor: HF 120 · SpO₂ 88 % · Übergang 30 s');
    expect(changeText({}, 90, 'ROSC')).toBe('Instruktor: ROSC · Übergang 1,5 min');
    expect(changeText({ cpr: true }, 0)).toBe('Instruktor: HLW Beginn');
  });
  it('Protokoll: chronologisch, Szenariozeit, Umbruch langer Texte, Seitenumbruch', () => {
    const s = new EventStore();
    const c = new ScenarioClock();
    c.start(10_000);
    for (let i = 0; i < 120; i++) s.instr(10_000 + i * 1000, `Instruktor: Eintrag ${i} ${'lang '.repeat(i % 3 ? 2 : 30)}`);
    const rows = protocolRows(s, c);
    expect(rows[0].scen).toBe('0:00');
    expect(rows[119].scen).toBe('1:59');
    const pages = protocolPages(rows, { title: 'Übungsprotokoll', at: new Date(2026, 11, 11, 9, 0, 0), lines: ['Szenariozeit: 00:02:00'] });
    expect(pages.length).toBeGreaterThan(2);
    for (const p of pages) for (const t of p.texts) { expect(t.y).toBeLessThanOrEqual(291); expect(t.s.length).toBeLessThanOrEqual(110); }
    expect(pages[pages.length - 1].texts.some((t) => t.s === `Seite ${pages.length}/${pages.length}`)).toBe(true);
    expect(wrap('ein sehr langes Wort'.repeat(10), 20).every((l) => l.length <= 20)).toBe(true);
    expect(protocolPages([], { title: 'x', at: new Date() })[0].texts.some((t) => t.s.includes('Keine Ereignisse'))).toBe(true);
  });
});

describe('Mehrere Geräteseiten: der Instruktor folgt genau einem Gerät', () => {
  it('erstes Gerät wird gefolgt, andere verworfen; Wechsel erst, wenn es verstummt', () => {
    const f = new DeviceFollower();
    expect(f.accept('A', 0)).toBe(true);
    expect(f.accept('B', 100)).toBe(false);
    expect(f.accept('A', 500)).toBe(true);
    expect(f.accept('B', 600)).toBe(false);
    // Gerät A meldet sich nicht mehr: nach SILENT_MS übernimmt B
    expect(f.accept('B', 500 + DeviceFollower.SILENT_MS - 1)).toBe(false);
    expect(f.accept('B', 500 + DeviceFollower.SILENT_MS + 1)).toBe(true);
    expect(f.id).toBe('B');
    expect(f.accept('A', 4000)).toBe(false);
  });
  it('Bildschirm/Ausdrucke wechseln das Gerät nicht und halten es nicht am Leben; ohne Kennung immer angenommen', () => {
    const f = new DeviceFollower();
    expect(f.accept('A', 0)).toBe(true);
    expect(f.accept('A', 5000, false)).toBe(true); // Bildschirmbild von A zählt nicht als Lebenszeichen
    expect(f.accept('B', 5000, false)).toBe(false); // Bild von B wechselt nicht
    expect(f.accept('B', 5001)).toBe(true); // Zustandsmeldung von B nach Verstummen von A
    expect(f.accept(undefined, 6000)).toBe(true);
    expect(f.accept('', 6000)).toBe(true);
    expect(f.id).toBe('B');
  });
});

describe('Zustandsmeldung: laufende Übergänge', () => {
  it('Ziele, Restzeit und Gesamtdauer über alle Werte; nach dem Ende keine Meldung mehr', () => {
    const sim = boot();
    const d = sim.device;
    cmd(sim, { t: 'trend', p: { hr: 100 }, durS: 10 });
    tick(sim, 4000);
    cmd(sim, { t: 'trend', p: { spo2: 88, rhythm: 'SR' }, durS: 20 });
    const tr = snapshot(d, T).trend!;
    expect(tr.to).toEqual({ hr: 100, spo2: 88 }); // Rhythmus wirkt sofort, ist kein Übergang
    expect(tr.remainingS).toBeCloseTo(20, 0);
    expect(tr.durS).toBeCloseTo(24, 0);
    tick(sim, 7000);
    expect(snapshot(d, T).trend!.to).toEqual({ spo2: 88 });
    tick(sim, 14000);
    expect(snapshot(d, T).trend).toBeNull();
    expect(d.physio.state).toMatchObject({ hr: 100, spo2: 88 });
  });
  it('Neue Übung (reset) beendet alle Übergänge', () => {
    const sim = boot();
    const d = sim.device;
    cmd(sim, { t: 'trend', p: { hr: 150, spo2: 80, temp1: 39 }, durS: 60 });
    tick(sim, 5000);
    cmd(sim, { t: 'reset' });
    tick(sim, 3000);
    expect(snapshot(d, T).trend).toBeNull();
    expect(d.physio.state).toMatchObject({ hr: DEFAULT_PATIENT.hr, spo2: DEFAULT_PATIENT.spo2, temp1: DEFAULT_PATIENT.temp1 });
  });
});


describe('Marker-Vorschläge', () => {
  it('eindeutig, kurz genug für das Textfeld, keine Geräteereignisse doppelt', () => {
    const all = MARKER_SUGGESTIONS.flatMap((g) => g.items);
    expect(all.length).toBeGreaterThanOrEqual(20);
    expect(new Set(all).size).toBe(all.length);
    for (const t of all) expect(t.length).toBeLessThanOrEqual(60);
    // Schock und Analyse protokolliert das Gerät selbst
    expect(all.some((t) => /schock|analyse/i.test(t))).toBe(false);
  });
  it('Marker mit Vorschlag landet nummeriert im Verlauf', () => {
    const s = new EventStore();
    expect(s.marker(1000, 'Adrenalin 1 mg')).toBe(1);
    expect(s.marker(2000)).toBe(2);
    expect(s.dump().items.map((i) => i.text)).toEqual(['Marker 1: Adrenalin 1 mg', 'Marker 2']);
  });
});

describe('Ausdrucke beim Instruktor', () => {
  const img = 'data:image/jpeg;base64,AAAA';
  const doc = (i: number, extra: Record<string, unknown> = {}) => ({ id: `d${i}`, title: `Doc ${i}`, kind: 'x', at: 1000 + i, image: img, ...extra });
  it('begrenzt auf die neuesten, ohne Doppelte, neueste zuerst', () => {
    let docs = mergeDocs([], Array.from({ length: 70 }, (_, i) => doc(i)));
    expect(docs).toHaveLength(MAX_DOCS);
    expect(docs[0].id).toBe('d69');
    expect(docs.at(-1)!.id).toBe(`d${70 - MAX_DOCS}`);
    docs = mergeDocs(docs, [doc(69), doc(70)]);
    expect(docs).toHaveLength(MAX_DOCS);
    expect(docs[0].id).toBe('d70');
  });
  it('ungültige Einträge und fremde Bildadressen werden verworfen', () => {
    const docs = mergeDocs([], [null, 'x', { id: 1 }, doc(1, { at: NaN }), doc(2, { image: 'https://evil.example/p.gif' }), doc(3, { image: 'javascript:alert(1)' }), doc(4, { title: 5 }), doc(5)]);
    expect(docs.map((d) => d.id)).toEqual(['d5']);
  });
  it('unplausible Papierbreite wird verworfen (sonst hängt der PDF-Export), gültige bleibt', () => {
    const docs = mergeDocs([], [doc(1, { paperMm: -5 }), doc(2, { paperMm: 0 }), doc(3, { paperMm: NaN }), doc(4, { paperMm: 1e9 }), doc(5, { paperMm: 106 })]);
    expect(Object.fromEntries(docs.map((d) => [d.id, d.paperMm]))).toEqual({ d1: undefined, d2: undefined, d3: undefined, d4: undefined, d5: 106 });
  });
});

describe('Marker: Bewertung und Notarzt', () => {
  it('positive grün, negative rot, Maßnahmen neutral – auch mit Nummer', () => {
    expect(markerTone('Gut gemacht')).toBe('pos');
    expect(markerTone('Marker 4: Gute Teamkommunikation')).toBe('pos');
    expect(markerTone('Marker 2: HLW-Pause zu lang')).toBe('neg');
    expect(markerTone('Unklare Kommunikation')).toBe('neg');
    expect(markerTone('Marker 1: Adrenalin 1 mg')).toBe('');
    expect(markerTone('Marker 3')).toBe('');
  });
  it('Notarzt alarmiert ist ein Marker; ältere Sitzungen mit eigenem Typ zählen weiter', () => {
    const s = new EventStore();
    s.marker(5, 'Adrenalin 1 mg');
    s.marker(9, 'Notarzt alarmiert');
    expect(s.doctorCall()?.at).toBe(9);
    expect(isDoctorCall({ key: 'na|1', at: 1, text: 'Notarzt alarmiert', level: 'therapy', type: 'notarzt' })).toBe(true);
    expect(isDoctorCall({ key: 'm|1', at: 1, text: 'Marker 1: Notarzt alarmiert – verspätet', level: 'marker', type: 'marker' })).toBe(false);
  });
});

describe('Minimal UI', () => {
  it('journal: quick runs of the same value change become one row, nothing else merges', () => {
    const it = (at: number, text: string, level: 'instr' | 'therapy' = 'instr') => ({ key: `k${at}`, at, text, level, type: level === 'instr' ? 'instr' : 'defi.shock' });
    // newest first, as the journal lists them
    const list = [it(40_000, 'Instruktor: HF 130'), it(30_000, 'Instruktor: HF 125'), it(20_000, 'Instruktor: HF 120'), it(10_000, 'Schock 200 J', 'therapy'), it(5_000, 'Instruktor: HF 110')];
    const out = collapseFeed(list);
    expect(out.map((e) => e.text)).toEqual(['Instruktor: HF 120 → 125 → 130', 'Schock 200 J', 'Instruktor: HF 110']);
    expect(out[0].at).toBe(40_000); // stands where the latest change stands
    // different values (HF and SpO₂), or more than 60 s apart: separate rows
    expect(collapseFeed([it(20_000, 'Instruktor: SpO₂ 90'), it(10_000, 'Instruktor: HF 120')])).toHaveLength(2);
    expect(collapseFeed([it(200_000, 'Instruktor: HF 130'), it(10_000, 'Instruktor: HF 120')])).toHaveLength(2);
    // device events never merge
    expect(collapseFeed([it(20_000, 'Schock 200 J', 'therapy'), it(10_000, 'Schock 200 J', 'therapy')])).toHaveLength(2);
  });
  it('undo of a send: the target values before it, rhythm and rate as a pair', () => {
    const before = { ...DEFAULT_PATIENT, hr: 72, spo2: 97, rhythm: 'SR' } as typeof DEFAULT_PATIENT;
    expect(undoPayload(before, { spo2: 84 })).toEqual({ spo2: 97 });
    expect(undoPayload(before, { rhythm: 'VF', pulse: false })).toEqual({ rhythm: 'SR', hr: 72, pulse: before.pulse });
    expect(undoPayload(before, { hr: 150 })).toEqual({ hr: 72, rhythm: 'SR' });
  });
  it('values turn red only while the device alarms on them (active limit alarms)', () => {
    const a = (text: string, active = true) => ({ text, prio: 'high', active });
    expect([...alarmParams([a('HF > 120/min'), a('SpO2 < 90 %'), a('NIBD sys < 90 mmHg'), a('NIBD dia > 100 mmHg'), a('CO2 > 50 mmHg'), a('AF < 8/min'), a('T1 < 35,0 °C')])].sort())
      .toEqual(['dia', 'etco2', 'hr', 'rr', 'spo2', 'sys', 'temp1']);
    expect([...alarmParams([a('PP < 50/min')])]).toEqual(['hr']);
    // ended but not acknowledged, technical alarms, nothing: neutral
    expect(alarmParams([a('HF > 120/min', false), a('EKG-Elektrode R lose'), a('Kein NIBD-Signal')]).size).toBe(0);
    expect(alarmParams(undefined).size).toBe(0);
  });
  it('limit alarm texts of the device match the mapping', () => {
    const sim = boot();
    cmd(sim, { t: 'sensors', p: { ecg4: true, spo2: true } });
    cmd(sim, { t: 'trend', p: { hr: 170, spo2: 80 }, durS: 0 });
    tick(sim, 15000, 100);
    const al = snapshot(sim.device, T).display.alarms;
    expect([...alarmParams(al)].sort(), JSON.stringify(al)).toEqual(['hr', 'spo2']);
  });
});
