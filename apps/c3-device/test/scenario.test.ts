/**
 * Szenariotraining: mitgelieferte Szenarien medizinisch widerspruchsfrei, Prüfung, Speicher/Import, Auslöser,
 * Checkliste und ein kompletter Ablauf gegen das echte Gerätemodell.
 */
import { describe, expect, it } from 'vitest';
import { normalizePatient, Simulator, type PatientState } from '@resqsim/sim-core';
import { applyCommand, snapshot, tickTrend, type Command } from '../src/control';
import { EventStore, full, perfused } from '../src/instructorModel';
import { protocolPages } from '../src/debrief';
import {
  autoDone, BUILTIN, checkScenario, copyScenario, emptyScenario, exportScenarios, importScenarios, loadScenarios, obsFrom, phaseShockOutcome,
  sanitizeScenario, saveScenarios, ScenarioRun, triggerProgress, triggerText, type Obs, type Scenario,
} from '../src/scenarioModel';

let T = 0;
const tick = (sim: Simulator, ms: number, step = 50) => { const end = T + ms; for (; T < end; T += step) { sim.tick(T); tickTrend(sim.device, T); } sim.tick(T); };
const press = (sim: Simulator, c: string, holdMs = 100) => {
  sim.feed({ kind: 'down', control: c as never, t: T, source: 'test' }); tick(sim, holdMs);
  sim.feed({ kind: 'up', control: c as never, t: T, source: 'test' }); tick(sim, 100);
};
function boot() {
  T = 0;
  const sim = new Simulator();
  press(sim, 'POWER', 150); tick(sim, 6500, 100);
  return sim;
}
const cmd = (sim: Simulator, c: Command) => applyCommand(sim.device, c, T);
const obs = (over: Partial<Obs> = {}): Obs => ({
  now: 0, patient: full({}), sensors: { ecg4: false, ecg6: false, spo2: false, co2: false, padsContact: false }, pacer: { on: false, ma: 0 }, events: [], ...over,
});
const ev = (type: string, at: number, k?: string) => ({ key: `${type}${at}${k}`, at, type, text: type, level: 'therapy' as const, ...(k ? { k } : {}) });

describe('Mitgelieferte Szenarien', () => {
  for (const sc of BUILTIN) {
    it(`${sc.name}: ohne Fehler und ohne medizinische Warnung`, () => {
      expect(checkScenario(sc)).toEqual([]);
      expect(sc.briefing.length).toBeGreaterThan(20);
      expect(sc.phases[0].reset).toBe(true);
      // jede Phase hat einen Ausgang oder ist die letzte
      for (const ph of sc.phases) expect(ph.next.length, ph.name).toBeGreaterThan(0);
      expect(sc.phases.some((p) => p.next.some((t) => t.to === 'end'))).toBe(true);
    });
    it(`${sc.name}: jede Phase übernimmt das Gerät exakt, auf jedem Weg`, () => {
      // alle Kanten des Ablaufs: Zielzustand aus dem Zustand der Vorphase
      const run = new ScenarioRun(sc, 0);
      const first = run.target(full({}), sc.phases[0]);
      const states = new Map<string, PatientState>([[sc.phases[0].id, first]]);
      for (let i = 0; i < sc.phases.length; i++) {
        for (const ph of sc.phases) {
          const from = states.get(ph.id);
          if (!from) continue;
          for (const t of ph.next) {
            const to = sc.phases.find((x) => x.id === t.to);
            if (!to || states.has(to.id)) continue;
            // im Stillstand drückt das Team in der Regel bereits
            const cur = !perfused(from) ? { ...from, cpr: true, rr: from.rr || 10 } : from;
            states.set(to.id, run.target(cur, to));
          }
        }
      }
      expect(states.size).toBe(sc.phases.length);
      for (const [id, st] of states) {
        expect(normalizePatient(st), id).toEqual(st);
        const sim = boot();
        cmd(sim, { t: 'trend', p: st, durS: 0 });
        for (const k of Object.keys(st) as (keyof PatientState)[]) expect(sim.device.physio.state[k], `${id}.${k}`).toEqual(st[k]);
      }
    });
  }
  it('Kennungen eindeutig', () => {
    expect(new Set(BUILTIN.map((s) => s.id)).size).toBe(BUILTIN.length);
  });
});

describe('Prüfung eigener Szenarien', () => {
  const base = (): Scenario => ({ ...emptyScenario(), name: 'Test' });
  it('Formfehler verhindern das Speichern', () => {
    const sc = base();
    expect(checkScenario(sc).filter((i) => i.level === 'error')).toEqual([]);
    sc.name = ' ';
    sc.phases[0].next.push({ kind: 'manual', to: 'gibtsnicht' }, { kind: 'time', to: 'end' });
    const e = checkScenario(sc).filter((i) => i.level === 'error').map((i) => i.text);
    expect(e).toEqual(expect.arrayContaining(['Name fehlt', expect.stringContaining('ohne gültige Zielphase'), expect.stringContaining('Zeitauslöser ohne Zeit')]));
  });
  it('medizinische Warnungen: Frequenz außerhalb des Rhythmus, Atmung im Stillstand, Schock bei Asystolie, Kardioversion ohne Puls', () => {
    const sc = base();
    sc.phases = [
      { id: 'a', name: 'A', p: { rhythm: 'AVB3', hr: 90 }, durS: 0, note: '', checks: [], next: [{ kind: 'manual', to: 'b' }] },
      { id: 'b', name: 'B', p: { rhythm: 'ASY', pulse: false, rr: 12, etco2: 35 }, durS: 0, note: '', checks: [], next: [{ kind: 'shock', to: 'c' }] },
      { id: 'c', name: 'C', p: { rhythm: 'VF', pulse: false, rr: 0 }, durS: 0, note: '', checks: [], next: [{ kind: 'syncShock', to: 'end' }] },
      { id: 'd', name: 'D', p: { sys: 45, dia: 40 }, durS: 0, note: '', checks: [], next: [] },
    ];
    const w = checkScenario(sc).map((i) => i.text).join('\n');
    expect(w).toMatch(/HF 90 bei AV-Block III°.* nicht möglich – Gerät setzt 50/);
    expect(w).toContain('Kreislaufstillstand mit Atemfrequenz 12');
    expect(w).toContain('etCO₂ 35 im Stillstand');
    expect(w).toContain('Asystolie ohne Puls ist nicht schockbar');
    expect(w).toContain('synchronisierte Kardioversion ohne Puls');
    expect(w).toContain('Blutdruckamplitude 10'); // Gerät hält dia ≤ sys − 10
    expect(w).toContain('D: von keiner Phase aus erreichbar');
  });
});

describe('Speicher und Austausch', () => {
  it('eigene Szenarien speichern/laden; mitgelieferte werden nicht gespeichert', () => {
    const own = copyScenario(BUILTIN[0], 'Mein VF');
    expect(own.builtin).toBeUndefined();
    expect(own.id).not.toBe(BUILTIN[0].id);
    const back = loadScenarios(saveScenarios([BUILTIN[1], own]));
    expect(back).toEqual([own]);
    expect(loadScenarios('kaputt')).toEqual([]);
  });
  it('Export/Import über Datei, fremde Daten werden bereinigt', () => {
    const l = importScenarios(exportScenarios([BUILTIN[0], BUILTIN[2]]));
    expect(l.map((s) => s.name)).toEqual([BUILTIN[0].name, BUILTIN[2].name]);
    expect(l[0].phases).toEqual(BUILTIN[0].phases);
    expect(importScenarios('{')).toEqual([]);
    const evil = sanitizeScenario({
      name: 'x'.repeat(500), phases: [{ id: 'a', name: 'A', p: { hr: 'viel', spo2: 90, rhythm: 'BOGUS', unknownKey: 1, sys: Infinity }, durS: 99999, checks: [{ text: 'ok', auto: 'hack' }, {}], next: [{ kind: 'nuke', to: 'a' }, { kind: 'time', to: 'end', s: 1e9 }] }],
    })!;
    expect(evil.name.length).toBe(80);
    expect(evil.phases[0].p).toEqual({ spo2: 90 });
    expect(evil.phases[0].durS).toBe(600);
    expect(evil.phases[0].checks).toEqual([{ text: 'ok' }]);
    expect(evil.phases[0].next).toEqual([{ kind: 'time', to: 'end', s: 3600 }]);
    expect(sanitizeScenario({ phases: [] })).toBeNull();
    expect(sanitizeScenario(null)).toBeNull();
  });
});

describe('Auslöser und Checkliste', () => {
  it('Zählung ab Beginn der Phase; Schocks synchron/asynchron getrennt', () => {
    const o = obs({ now: 10_000, events: [ev('defi.shock', 500, 'async'), ev('defi.shock', 2000, 'sync'), ev('defi.shock', 3000, 'async')] });
    expect(triggerProgress({ kind: 'shock', to: 'x' }, o, 1000)).toEqual([2, 1]);
    expect(triggerProgress({ kind: 'shock', to: 'x', n: 3 }, o, 0)).toEqual([3, 3]);
    expect(triggerProgress({ kind: 'syncShock', to: 'x' }, o, 1000)).toEqual([1, 1]);
    expect(triggerProgress({ kind: 'asyncShock', to: 'x' }, o, 2500)).toEqual([1, 1]);
    expect(triggerProgress({ kind: 'time', to: 'x', s: 30 }, o, 0)).toEqual([10_000, 30_000]);
    expect(triggerProgress({ kind: 'event', ev: 'Adrenalin', to: 'x' }, obs({ events: [ev('device.event', 5, 'Intubation')] }), 0)).toEqual([0, 1]);
    expect(triggerProgress({ kind: 'capture', to: 'x' }, obs({ pacer: { on: true, ma: 70 } }), 0)).toEqual([1, 1]);
    expect(triggerProgress({ kind: 'capture', to: 'x' }, obs({ pacer: { on: true, ma: 50 } }), 0)).toEqual([0, 1]);
    expect(triggerText({ kind: 'time', to: 'x', s: 240 })).toBe('nach 4:00 min');
    expect(triggerText({ kind: 'shock', to: 'x', n: 2 })).toBe('nach 2 Schocks');
  });
  it('automatische Maßnahmen', () => {
    const o = obs({ sensors: { ecg4: true, ecg6: false, spo2: false, co2: true, padsContact: true }, events: [ev('device.event', 100, 'Adrenalin'), ev('rekg.start', 50)] });
    expect(autoDone({ text: '', auto: 'ecg' }, o, 0)).toBe(true);
    expect(autoDone({ text: '', auto: 'spo2' }, o, 0)).toBe(false);
    expect(autoDone({ text: '', auto: 'event', ev: 'Adrenalin' }, o, 0)).toBe(true);
    expect(autoDone({ text: '', auto: 'event', ev: 'Adrenalin' }, o, 200)).toBe(false);
    expect(autoDone({ text: '', auto: 'rekg' }, o, 0)).toBe(true);
    expect(autoDone({ text: '' }, o, 0)).toBe(false);
  });
  it('Gerätereaktion auf den Schock nur, wenn eindeutig', () => {
    const vf = BUILTIN.find((s) => s.id === 'b-vf')!;
    expect(phaseShockOutcome(vf, vf.phases[1])).toEqual({ rhythm: 'VF', pulse: false });
    expect(phaseShockOutcome(vf, vf.phases[4])).toEqual({ rhythm: 'ST', pulse: true });
    expect(phaseShockOutcome(vf, vf.phases[0])).toBeNull();
    const vt = BUILTIN.find((s) => s.id === 'b-vt')!;
    expect(phaseShockOutcome(vt, vt.phases[0])).toBeNull(); // synchron → SR, asynchron → VF: der Instruktor entscheidet
  });
  it('Ablauf: Phasen, Häkchen, Auswertung, Sicherung', () => {
    const sc = BUILTIN.find((s) => s.id === 'b-avb3')!;
    const r = new ScenarioRun(sc, 1000);
    expect(r.phase.id).toBe('p1');
    expect(r.observe(obs({ now: 2000, sensors: { ecg4: true, ecg6: false, spo2: true, co2: false, padsContact: false } }))).toBeNull();
    expect(Object.keys(r.st.checks)).toEqual(['p1#0', 'p1#1']);
    r.toggle(4, 3000); // Atropin von Hand
    r.toggle(1, 3100); // versehentlich – wieder weg
    expect(Object.keys(r.st.checks).sort()).toEqual(['p1#0', 'p1#4']);
    const t = r.observe(obs({ now: 245_000 }));
    expect(t).toMatchObject({ kind: 'time', to: 'p2' });
    r.goto(t!.to, 245_000, triggerText(t!));
    expect(r.phase.id).toBe('p2');
    const t2 = r.observe(obs({ now: 300_000, patient: full({ pacingThresholdMa: 70 }), pacer: { on: true, ma: 80 } }));
    expect(t2).toMatchObject({ kind: 'capture', to: 'p3' });
    expect(r.st.checks['p2#2']?.auto).toBe(true);
    r.goto('p3', 300_000, 'Capture');
    r.goto('end', 400_000, 'Instruktor');
    expect(r.ended).toBe(true);
    expect(r.observe(obs({ now: 500_000 }))).toBeNull();
    const s = r.summary();
    expect(s[0]).toBe('0:00–4:04  Phase 1: AV-Block III°');
    expect(s).toContain('   [x] 0:01  EKG-Kabel (Gerät)');
    expect(s).toContain('   [ ]       NIBD');
    expect(s[s.length - 1]).toBe('6:39  Szenario beendet');
    expect(r.score()[1]).toBe(sc.phases.reduce((n, p) => n + p.checks.length, 0));
    const copy = new ScenarioRun(sc, 0, JSON.parse(JSON.stringify(r.st)));
    expect(copy.summary()).toEqual(s);
  });
});

describe('Kompletter Ablauf am Gerät: Kammerflimmern (ALS)', () => {
  it('Kollaps, 4 Schocks, Adrenalin, ROSC – Gerät und Ablauf stimmen überein', () => {
    const sc = BUILTIN.find((s) => s.id === 'b-vf')!;
    const sim = boot();
    const d = sim.device;
    const store = new EventStore();
    const run = new ScenarioRun(sc, snapshot(d, T).now);
    const apply = () => {
      const ph = run.phase;
      cmd(sim, { t: 'shockOutcome', v: phaseShockOutcome(sc, ph) });
      cmd(sim, { t: 'trend', p: run.target(d.physio.state, ph), durS: ph.durS });
    };
    // Szenariostart: Sensoren ab, Phase 1
    cmd(sim, { t: 'reset' });
    cmd(sim, { t: 'sensors', p: { ecg4: false, spo2: false, co2: false } });
    apply();
    const step = (ms: number) => {
      tick(sim, ms, 100);
      const s = snapshot(d, T);
      store.merge(s.events);
      const t = run.observe(obsFrom(s, store.list(), s.now));
      if (t) { run.goto(t.to, s.now, triggerText(t)); if (!run.ended) apply(); }
      return s;
    };
    step(1000);
    expect(d.physio.state).toMatchObject({ rhythm: 'SR', stElevationMv: 0.25 });
    cmd(sim, { t: 'sensors', p: { ecg4: true, spo2: true } });
    step(1000);
    expect(run.st.checks['p1#0']).toBeDefined();
    expect(run.st.checks['p1#1']).toBeDefined();
    // Kollaps (Instruktor: Weiter)
    run.goto('p2', snapshot(d, T).now, 'Kollaps auslösen'); apply();
    step(1000);
    expect(d.physio.state).toMatchObject({ rhythm: 'VF', pulse: false, cpr: false, rr: 0 });
    // Team: HLW, Pads, CO₂
    cmd(sim, { t: 'trend', p: { cpr: true, rr: 10 }, durS: 0 });
    cmd(sim, { t: 'sensors', p: { padsContact: true, co2: true } });
    step(60_000); // Auswaschen des CO₂ aus der Kreislaufphase
    expect(d.physio.etco2()).toBeGreaterThanOrEqual(10);
    expect(d.physio.etco2()).toBeLessThanOrEqual(20);
    // vier Schocks über den AED
    for (let n = 1; n <= 4; n++) {
      const phaseBefore = run.phase.id;
      // Rhythmusanalyse: HLW pausiert (sonst Artefakt, GAN Anhang H)
      cmd(sim, { t: 'trend', p: { cpr: false }, durS: 0 });
      if (d.s.mode !== 'aed') { press(sim, 'AED'); step(500); }
      if (d.s.defi.phase !== 'analysing') press(sim, 'ANALYSE');
      step(12_000);
      expect(d.s.defi.phase, `Schock ${n} bereit`).toBe('ready');
      if (n === 4) d.log.add(T, 'device.event', { kind: 'Adrenalin' }); // Team dokumentiert Adrenalin vor dem 4. Schock
      press(sim, 'SHOCK', 300);
      step(1000);
      expect(d.s.defi.shocks).toBe(n);
      expect(run.phase.id, `nach Schock ${n}`).not.toBe(phaseBefore);
      if (n < 4) {
        expect(d.physio.state).toMatchObject({ rhythm: 'VF', pulse: false, rr: 10 }); // Beatmung bleibt
        cmd(sim, { t: 'trend', p: { cpr: true }, durS: 0 }); // HLW sofort weiter
        step(110_000); // 2 min Zyklus
      }
    }
    // ROSC
    expect(run.phase.name).toBe('ROSC');
    expect(d.physio.state).toMatchObject({ rhythm: 'ST', pulse: true, sys: 96, dia: 58, cpr: false, stElevationMv: 0.25 });
    expect(run.st.checks['p5#0']?.auto).toBe(true); // Adrenalin über die Ereignis-Taste erkannt
    step(20_000);
    const s = snapshot(d, T);
    expect(s.display.hf).toBeGreaterThan(95);
    expect(s.display.etco2).toBeGreaterThan(35);
    run.goto('end', snapshot(d, T).now, 'Instruktor');
    const sum = run.summary().join('\n');
    expect(sum).toContain('Phase 6: ROSC');
    expect(sum).toContain('[x]');
  });
});

describe('Protokoll mit Szenario-Auswertung', () => {
  it('Auswertung vor dem Verlauf, mit Seitenumbruch, alle Texte auf der Seite', () => {
    const sc = BUILTIN.find((x) => x.id === 'b-vf')!;
    const r = new ScenarioRun(sc, 0);
    for (const ph of sc.phases.slice(1)) r.goto(ph.id, 60_000 * (sc.phases.indexOf(ph)), 'Test');
    r.goto('end', 600_000, 'Test');
    const summary = [...r.summary(), ...r.summary(), ...r.summary()];
    const rows = Array.from({ length: 80 }, (_, i) => ({ scen: `${i}:00`, time: '10:00:00', text: `Eintrag ${i}`, level: 'info' as const }));
    const pages = protocolPages(rows, { title: 'Übungsprotokoll', at: new Date(2026, 11, 11), lines: ['Szenario: Test'], summary });
    expect(pages.length).toBeGreaterThan(2);
    const texts = pages.flatMap((p) => p.texts.map((t) => t.s));
    expect(texts).toContain('Szenario-Auswertung');
    expect(texts).toContain('Verlauf');
    expect(texts.indexOf('Szenario-Auswertung')).toBeLessThan(texts.indexOf('Verlauf'));
    expect(texts.filter((t) => t === 'Ereignis').length).toBeGreaterThanOrEqual(1);
    for (const p of pages) for (const t of p.texts) { expect(t.y).toBeGreaterThan(0); expect(t.y).toBeLessThanOrEqual(291); }
    expect(texts.some((t) => t.includes('[ ]'))).toBe(true);
  });
});

describe('Einsatzmeldung und Briefing', () => {
  it('jedes mitgelieferte Szenario hat eine vollständige Alarmkarte', () => {
    for (const sc of BUILTIN) {
      expect(sc.dispatch, sc.id).toBeDefined();
      for (const k of ['keyword', 'location', 'patient', 'units'] as const) expect(sc.dispatch![k].trim().length, `${sc.id}.${k}`).toBeGreaterThan(2);
      expect(sc.briefing.length, sc.id).toBeGreaterThan(20);
    }
  });
  it('Alarmkarte und Teilnehmer-Briefing überstehen Speichern und Import', () => {
    const sc = { ...copyScenario(BUILTIN[0], 'Eigenes'), team: 'Sie sind ein NEF-Team.' };
    const back = loadScenarios(saveScenarios([sc]))[0];
    expect(back.dispatch).toEqual(BUILTIN[0].dispatch);
    expect(back.team).toBe('Sie sind ein NEF-Team.');
    expect(importScenarios(exportScenarios([sc]))[0].dispatch?.keyword).toBe(BUILTIN[0].dispatch!.keyword);
  });
  it('fremde Daten: Felder begrenzt, Unsinn verworfen, ältere Szenarien ohne Alarmkarte gültig', () => {
    const base = { phases: [{ id: 'p1', name: 'A', p: {}, checks: [], next: [] }] };
    const a = sanitizeScenario({ ...base, dispatch: { keyword: 'x'.repeat(500), location: 7, patient: null, units: ['RTW'] }, team: 42 })!;
    expect(a.dispatch!.keyword.length).toBe(120);
    expect(a.dispatch!.location).toBe('');
    expect(a.dispatch!.units).toBe('');
    expect(a.team).toBeUndefined();
    expect(sanitizeScenario({ ...base, dispatch: 'Alarm' })!.dispatch).toBeUndefined();
    expect(sanitizeScenario({ ...base, dispatch: { keyword: '', location: '', patient: '', units: '' } })!.dispatch).toBeUndefined();
    expect(sanitizeScenario(base)!.dispatch).toBeUndefined();
  });
});
