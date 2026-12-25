/**
 * Szenariotraining: mitgelieferte Szenarien medizinisch widerspruchsfrei, Prüfung, Speicher/Import, Auslöser,
 * Checkliste und ein kompletter Ablauf gegen das echte Gerätemodell.
 */
import { describe, expect, it } from 'vitest';
import { normalizePatient, Simulator, type PatientState } from '@resqsim/sim-core';
import { applyCommand, snapshot, tickTrend, type Command } from '@resqsim/web-shared/control';
import { EventStore, full, MARKER_SUGGESTIONS, perfused } from '../src/instructorModel';
import { protocolPages } from '../src/debrief';
import {
  autoDone, BUILTIN, markerFits, MARKER_LINKS, normTeam, teamText, regular as isRegular, checkScenario, checkSensors, regular, copyScenario, emptyScenario, exportScenarios, importScenarios, loadScenarios, obsFrom, phaseShockOutcome,
  expected, REARM_MS, sanitizeScenario, saveScenarios, ScenarioRun, triggerProgress, triggerText, triggerWait, nextGroups, nextText, stepLabel, sortScenarios, type Check, type Level, type Obs, type Scenario, findScenarios, OWN, RECENT,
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
  it('STEMI im Szenario → ST-Hebung im 12-Kanal-EKG des Monitors (k-int-01 zeigte vorher ein normales EKG)', () => {
    for (const sc of BUILTIN) {
      if (!/STEMI|ST-Hebung/.test(sc.info)) continue;
      const st = new ScenarioRun(sc, 0).target(full({}), sc.phases[0]);
      expect(st.stElevationMv, sc.name).toBeGreaterThanOrEqual(0.1);
    }
    expect(BUILTIN.find((s) => s.id === 'k-int-01')!.phases[0].p.stElevationMv).toBeGreaterThan(0);
  });
  it('alle Bibliotheksszenarien: Verlauf am Monitor statt nur „verzögert/versorgt“', () => {
    const lib = BUILTIN.filter((s) => s.id.startsWith('k-'));
    expect(lib.length).toBe(56);
    for (const sc of lib) {
      const id = sc.id;
      // keine Reste der dreiphasigen Fassung
      expect(sc.phases.some((p) => p.next.some((t) => t.kind === 'manual' && /Warnzeichen übersehen/.test(t.label ?? ''))), id).toBe(false);
      const kinds = new Set(sc.phases.flatMap((p) => p.next.map((t) => t.kind)));
      expect(sc.phases.length, id).toBeGreaterThanOrEqual(3);
      // Zeit oder Gerät treibt den Ablauf, nicht nur der Instruktor
      expect([...kinds].some((k) => k !== 'manual'), id).toBe(true);
      expect(sc.phases.some((p) => p.next.some((t) => t.saver === 'scenario')), id).toBe(true);
    }
    // 12-Kanal-EKG führt beim ACS in den Transport zur PCI
    expect(BUILTIN.find((s) => s.id === 'k-int-01')!.phases[0].next.some((t) => t.kind === 'rekg')).toBe(true);
  });
});

describe('Rettungsanker (Life-Saver, Szenario-Saver)', () => {
  it('jedes mitgelieferte Szenario hat beide – als Skripttext oder Auslöser; Saver-Ziele sind gültig', () => {
    for (const sc of BUILTIN) {
      for (const kind of ['life', 'scenario'] as const) {
        const txt = (kind === 'life' ? sc.script?.saverLife : sc.script?.saverScenario)?.trim();
        const trig = sc.phases.some((p) => p.next.some((t) => t.saver === kind));
        expect(!!txt || trig, `${sc.name}: ${kind}`).toBe(true);
      }
      for (const p of sc.phases) {
        // jede Phase mit Auslösern hat einen regulären Weg; Saver nur manuell
        if (p.next.length) expect(p.next.some(regular), `${sc.name} ${p.id}`).toBe(true);
        for (const t of p.next) if (t.saver) expect(t.kind).toBe('manual');
      }
      expect(checkScenario(sc).filter((i) => i.level === 'error')).toEqual([]);
    }
  });
  it('Saver übersteht Export/Import, ungültige Werte entfallen; Warnung ohne regulären Weg', () => {
    const sc = copyScenario(BUILTIN.find((s) => s.id === 'b-vf')!);
    const back = importScenarios(exportScenarios([sc]))[0];
    expect(back.phases[1].next.filter((t) => t.saver).map((t) => t.saver)).toEqual(['life', 'scenario']);
    const bad = sanitizeScenario({ ...sc, phases: [{ ...sc.phases[0], next: [{ kind: 'time', s: 60, to: 'p2', saver: 'life' }, { kind: 'manual', to: 'p2', saver: 'x' }] }, sc.phases[1]] })!;
    expect(bad.phases[0].next.map((t) => t.saver)).toEqual([undefined, undefined]);
    const only = { ...sc, phases: [{ ...sc.phases[0], next: [{ kind: 'manual' as const, to: 'p2', saver: 'scenario' as const }] }, ...sc.phases.slice(1)] };
    expect(checkScenario(only).some((i) => i.text.includes('kein regulärer Weg'))).toBe(true);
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
    expect(w).toMatch(/HF 90 bei AV-Block III°.* nicht möglich – der Monitor setzt 50/);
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
    // Notarzt: einmal je Übung – auch eine Alarmierung vor Beginn der Phase zählt
    expect(autoDone({ text: '', auto: 'na' }, o, 0)).toBe(false);
    const store = new EventStore();
    store.doctor(100);
    expect(autoDone({ text: '', auto: 'na' }, obs({ events: store.list() }), 500)).toBe(true);
    expect(store.doctorCall()?.text).toBe('Marker 1: Notarzt alarmiert');
    store.remove(store.doctorCall()!.key);
    expect(store.doctorCall()).toBeNull();
    // Asthma-Szenario: „Notarzt nachgefordert“ wird automatisch erkannt
    expect(BUILTIN.flatMap((s) => s.phases.flatMap((p) => p.checks)).filter((c) => c.text.startsWith('Notarzt nachgefordert')).every((c) => c.auto === 'na')).toBe(true);
  });
  it('Gerätereaktion auf den Schock nur, wenn eindeutig', () => {
    const vf = BUILTIN.find((s) => s.id === 'b-vf')!;
    expect(phaseShockOutcome(vf, vf.phases[1])).toEqual({ rhythm: 'VF', pulse: false });
    expect(phaseShockOutcome(vf, vf.phases[4])).toEqual({ rhythm: 'ST', pulse: true });
    expect(phaseShockOutcome(vf, vf.phases[0])).toBeNull();
    const vt = BUILTIN.find((s) => s.id === 'b-vt')!;
    expect(phaseShockOutcome(vt, vt.phases[0])).toBeNull(); // synchron → SR, asynchron → VF: der Instruktor entscheidet
  });
  it('zurückgenommene Sensor-Maßnahme: alte Momentaufnahme mit Sensor hakt nicht wieder ab', () => {
    // Regression: nach dem Zurücknehmen kam noch ein Snapshot von vor dem Befehl „Sensor ab“ – die Maßnahme war sofort wieder erledigt
    const sc = BUILTIN.find((s) => s.id === 'b-avb3')!;
    const r = new ScenarioRun(sc, 1000);
    const i = sc.phases[0].checks.findIndex((c) => c.auto === 'spo2');
    const k = r.checkKey(i);
    const withSpo2 = (now: number, spo2: boolean) => obs({ now, sensors: { ecg4: false, ecg6: false, spo2, co2: false, padsContact: false } });
    r.toggle(i, 2000);
    r.observe(withSpo2(2500, true));
    expect(r.st.checks[k]).toBeDefined();
    r.toggle(i, 3000); // zurückgenommen
    r.observe(withSpo2(3200, true)); // noch die alte Lage am Gerät
    expect(r.st.checks[k]).toBeUndefined();
    r.observe(withSpo2(3600, false)); // Sensor ist ab
    r.observe(withSpo2(9000, true)); // neu angelegt → zählt wieder
    expect(r.st.checks[k]?.auto).toBe(true);
  });
  it('Ablauf: Phasen, Häkchen, Auswertung, Sicherung', () => {
    const sc = BUILTIN.find((s) => s.id === 'b-avb3')!;
    // Team mit NKV: Venenzugang und Adrenalin i.v. werden erwartet
    const r = new ScenarioRun(sc, 1000, undefined, ['NKV']);
    expect(r.team).toEqual(['NFS', 'NKA', 'NKV']);
    expect(r.phase.id).toBe('p1');
    expect(r.observe(obs({ now: 2000, sensors: { ecg4: true, ecg6: false, spo2: true, co2: false, padsContact: false } }))).toBeNull();
    expect(Object.keys(r.st.checks)).toEqual(['p1#1', 'p1#2']);
    r.toggle(7, 3000); // Venenzugang von Hand
    r.toggle(2, 3100); // versehentlich – wieder weg
    expect(Object.keys(r.st.checks).sort()).toEqual(['p1#1', 'p1#7']);
    const t = r.observe(obs({ now: 245_000 }));
    expect(t).toMatchObject({ kind: 'time', to: 'p2' });
    r.goto(t!.to, 245_000, triggerText(t!));
    expect(r.phase.id).toBe('p2');
    // Kammerasystolie: HLW, Analyse, Adrenalin über die Ereignistaste
    r.observe(obs({ now: 250_000, patient: full({ cpr: true }), events: [ev('aed.analysisStart', 248_000), ev('device.event', 249_000, 'Adrenalin')] }));
    expect(r.st.checks['p2#1']?.auto).toBe(true);
    expect(r.st.checks['p2#2']?.auto).toBe(true);
    expect(r.st.checks['p2#4']?.auto).toBe(true);
    const t2 = r.observe(obs({ now: 425_000 }));
    expect(t2).toMatchObject({ kind: 'time', to: 'p3' });
    r.goto('p3', 425_000, triggerText(t2!));
    r.goto('end', 500_000, 'Instruktor');
    expect(r.ended).toBe(true);
    expect(r.observe(obs({ now: 600_000 }))).toBeNull();
    const s = r.summary();
    expect(s[0]).toBe('Team: RS + NFS (NKA, NKV)');
    expect(s[1]).toBe('0:00–4:04  Phase 1: AV-Block III°');
    expect(s).toContain('   [x] 0:02  Venenzugang (PVK)');
    expect(s).toContain('   [x] 0:01  EKG-Kabel (Monitor)');
    expect(s).toContain('   [ ]       NIBD');
    expect(s[s.length - 1]).toBe('8:19  Szenario beendet');
    expect(r.score()[1]).toBe(sc.phases.reduce((n, p) => n + p.checks.length, 0));
    const copy = new ScenarioRun(sc, 0, JSON.parse(JSON.stringify(r.st)));
    expect(copy.summary()).toEqual(s);
  });

});

describe('Kompletter Ablauf am Monitor: Kammerflimmern (ALS)', () => {
  it('Kollaps, 4 Schocks, Adrenalin, ROSC – Gerät und Ablauf stimmen überein', () => {
    const sc = BUILTIN.find((s) => s.id === 'b-vf')!;
    const sim = boot();
    const d = sim.device;
    const store = new EventStore();
    const run = new ScenarioRun(sc, snapshot(d, T).now, undefined, ['NKV']); // NFS mit NKV: Adrenalin i.v. wird erwartet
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
    expect(run.st.checks['p1#1']).toBeDefined();
    expect(run.st.checks['p1#2']).toBeDefined();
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
    expect(texts).toContain('Journal');
    expect(texts.indexOf('Szenario-Auswertung')).toBeLessThan(texts.indexOf('Journal'));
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
  it('Alarmkarte, Schwierigkeit und Besetzung überstehen Speichern und Import', () => {
    const sc = { ...copyScenario(BUILTIN[0], 'Eigenes'), difficulty: 'schwer' as const };
    const back = loadScenarios(saveScenarios([sc]))[0];
    expect(back.dispatch).toEqual(BUILTIN[0].dispatch);
    expect(back.difficulty).toBe('schwer');
    expect(back.crew).toEqual(['NFS', 'NKA', 'NKV']);
    expect(sanitizeScenario({ ...sc, difficulty: 'extrem' })!.difficulty).toBeUndefined();
    expect(importScenarios(exportScenarios([sc]))[0].dispatch?.keyword).toBe(BUILTIN[0].dispatch!.keyword);
  });
  it('fremde Daten: Felder begrenzt, Unsinn verworfen, ältere Szenarien ohne Alarmkarte gültig', () => {
    const base = { phases: [{ id: 'p1', name: 'A', p: {}, checks: [], next: [] }] };
    const a = sanitizeScenario({ ...base, dispatch: { keyword: 'x'.repeat(500), location: 7, patient: null, units: ['RTW'] }, team: 42 })! as Record<string, unknown> & ReturnType<typeof sanitizeScenario> & object;
    expect(a.dispatch!.keyword.length).toBe(120);
    expect(a.dispatch!.location).toBe('');
    expect(a.dispatch!.units).toBe('');
    expect(a.team).toBeUndefined(); // altes Teilnehmer-Briefing wird nicht mehr übernommen
    expect(sanitizeScenario({ ...base, dispatch: 'Alarm' })!.dispatch).toBeUndefined();
    expect(sanitizeScenario({ ...base, dispatch: { keyword: '', location: '', patient: '', units: '' } })!.dispatch).toBeUndefined();
    expect(sanitizeScenario(base)!.dispatch).toBeUndefined();
  });
});

describe('Maßnahme ↔ Sensor', () => {
  it('Pads kleben, Sensor anlegen, 12-Kanal-EKG, Kapnografie: in allen Szenarien mit dem Gerät gekoppelt', () => {
    // sonst hakt das Gerät die Maßnahme nicht ab, wenn das Team sie tatsächlich ausführt
    // „Pads geklebt, Rhythmusanalyse“: die Analyse setzt geklebte Pads voraus, sie darf die Maßnahme abhaken
    const RULES: [Check['auto'][], RegExp][] = [[['pads', 'analysis'], /^(Defi-)?Pads (geklebt|bei)/], [['padsKid'], /^Kinder-Pads/], [['rekg'], /^12-Kanal-EKG/], [['co2'], /^Kapnogra(f|ph)ie/],
      [['spo2'], /^SpO₂ (gemessen|messen)$/], [['ecg'], /^EKG-(Monitoring|Kabel)/], [['temp'], /^(Körper)?[Tt]emperatur (gemessen|kontrolliert)/]];
    for (const sc of BUILTIN) for (const p of sc.phases) for (const c of p.checks) for (const [a, re] of RULES) {
      if (re.test(c.text)) expect(a, `${sc.name} ${p.id}: ${c.text} (auto ${c.auto ?? '–'})`).toContain(c.auto);
    }
  });
  const S = { ecg4: false, ecg6: false, spo2: false, co2: false, pads: 'none', padsContact: false, nibdCuff: false } as unknown as Parameters<typeof checkSensors>[2];
  it('abhaken legt an, zurücknehmen nimmt ab; schon so: nichts', () => {
    expect(checkSensors('spo2', true, S)).toEqual({ spo2: true });
    expect(checkSensors('spo2', false, { ...S, spo2: true })).toEqual({ spo2: false });
    expect(checkSensors('spo2', true, { ...S, spo2: true })).toBeNull();
    expect(checkSensors('ecg', true, { ...S, ecg6: true })).toBeNull();
    expect(checkSensors('ecg', false, { ...S, ecg4: true })).toEqual({ ecg4: false, ecg6: false });
    expect(checkSensors('pads', true, S)).toEqual({ pads: 'corpatch', padsContact: true });
    expect(checkSensors('pads', true, { ...S, pads: 'paddles' })).toEqual({ padsContact: true });
    expect(checkSensors('padsKid', true, S)).toEqual({ pads: 'corpatch', padsPed: true, padsContact: true });
    expect(checkSensors('padsKid', true, { ...S, pads: 'corpatch', padsContact: true })).toEqual({ pads: 'corpatch', padsPed: true, padsContact: true });
    expect(checkSensors('padsKid', false, { ...S, pads: 'corpatch', padsPed: true, padsContact: true })).toEqual({ padsContact: false });
    expect(checkSensors('nibd', true, S)).toEqual({ nibdCuff: true });
    expect(checkSensors('nibd', false, { ...S, nibdCuff: true })).toBeNull();
    expect(checkSensors('shock', true, S)).toBeNull();
    expect(checkSensors(undefined, true, S)).toBeNull();
  });
  it('Gegenrichtung: angelegter Sensor hakt die Maßnahme ab', () => {
    for (const [a, k] of [['spo2', 'spo2'], ['co2', 'co2'], ['ecg', 'ecg4'], ['pads', 'padsContact']] as const) {
      const o = { now: 0, patient: {}, sensors: { ...S, [k]: true }, pacer: { on: false, ma: 0 }, events: [] } as unknown as Obs;
      expect(autoDone({ text: '', auto: a }, o, 0)).toBe(true);
    }
  });
  it('Kinder-Pads: nur Kinder-Klebeelektroden haken ab, Erwachsenen-Pads nicht', () => {
    const o = (padsPed: boolean) => ({ now: 0, patient: {}, sensors: { ...S, padsContact: true, padsPed }, pacer: { on: false, ma: 0 }, events: [] }) as unknown as Obs;
    expect(autoDone({ text: '', auto: 'padsKid' }, o(true), 0)).toBe(true);
    expect(autoDone({ text: '', auto: 'padsKid' }, o(false), 0)).toBe(false);
  });
});

describe('Kompetenzen im Team (RS, NFS, NKV, NKA, NKI, Notarzt)', () => {
  it('NFS-Kompetenzen werden nur erwartet, wenn sie mitspielen', () => {
    const sc = BUILTIN.find((s) => s.id === 'b-vf')!;
    const rs = new ScenarioRun(sc, 0);
    const nka = new ScenarioRun(sc, 0, undefined, ['NKV']);
    expect(rs.team).toEqual([]);
    expect(nka.team).toEqual(['NFS', 'NKA', 'NKV']); // NKV setzt NKA und NFS voraus
    const asa = sc.phases[0].checks.find((c) => c.text.startsWith('ASS'))!;
    expect(asa.lv).toBe('NFS');
    expect(rs.expects(asa)).toBe(false);
    expect(nka.expects(asa)).toBe(true);
    for (const r of [rs, nka]) for (const ph of sc.phases.slice(1)) r.goto(ph.id, 1000, 'Test');
    expect(rs.score()[1]).toBeLessThan(nka.score()[1]);
    expect(rs.summary().join('\n')).not.toContain('Adrenalin');
    expect(nka.summary().join('\n')).toContain('Adrenalin 1 mg i.v.');
    expect(rs.summary()[0]).toBe('Team: RS');
    expect(nka.summary()[0]).toBe('Team: RS + NFS (NKA, NKV)');
    expect(teamText(['NFS', 'NKA', 'NKV'])).toBe('RS + NFS (NKA, NKV)');
  });
  it('nicht erwartete Maßnahmen werden am Monitor nicht abgehakt', () => {
    const sc = BUILTIN.find((s) => s.id === 'b-avb3')!;
    const r = new ScenarioRun(sc, 0);
    r.goto('p2', 1000, 'Test');
    r.goto('p4', 2000, 'Test');
    r.observe(obs({ now: 5000, events: [ev('Adrenalin', 4000, 'Adrenalin')] }));
    expect(Object.keys(r.st.checks).some((k) => k.startsWith('p4#5'))).toBe(false); // Adrenalin ist NKA-Maßnahme
  });
  it('mitgelieferte Szenarien: Arzneimittel und invasive Maßnahmen tragen ihre Kompetenz', () => {
    const drug = /\b(ASS|Adrenalin|Amiodaron|Berodualin|Glucose 33|Urapidil|Flumazenil|Midazolam|Diazepam|Paracetamol|Methoxyfluran|Diphenhydramin|Elektrolytlösung|Venenzugang)\b/;
    const doctor = /\b(Atropin|Naloxon|Intubation|Analgosedierung|Thorax entlasten)\b/;
    for (const sc of BUILTIN) for (const ph of sc.phases) for (const c of ph.checks) {
      if (drug.test(c.text) && !/Keine Wiederholung|vor der AML|^Überwachung/.test(c.text)) expect(c.lv, `${sc.name}: ${c.text}`).toBeDefined();
      // Notarzt-Maßnahmen erwartet das Team nicht (es bedient das Gerät auf Anordnung)
      expect(doctor.test(c.text) && !/Notarzt|Überwachung/.test(c.text), `${sc.name}: ${c.text}`).toBe(false);
    }
  });
  it('alte Läufe ohne Team und unbekannte Werte: RS-Team', () => {
    expect(normTeam(['NKV', 'xx', 'NA', 'NKA'])).toEqual(['NFS', 'NKA', 'NKV']);
    expect(normTeam(['NKA'])).toEqual(['NFS', 'NKA']);
    expect(normTeam(['NFS', 'NKV'])).toEqual(['NFS', 'NKA', 'NKV']);
    expect(normTeam([])).toEqual([]);
    expect(normTeam(['nfs', 7, null])).toEqual([]);
    expect(normTeam(undefined)).toEqual([]);
    const sc = sanitizeScenario({ ...BUILTIN[0], crew: ['foo', 'NKV'], phases: [{ ...BUILTIN[0].phases[0], checks: [{ text: 'x', lv: 'NKV' }, { text: 'y', lv: 'Chef' }] }] })!;
    expect(sc.crew).toEqual(['NFS', 'NKA', 'NKV']);
    expect(sc.phases[0].checks).toEqual([{ text: 'x', lv: 'NKV' }, { text: 'y' }]);
  });
  it('Kinder: Patientenkategorie am Monitor hakt „Monitor auf Kind eingestellt“ ab', () => {
    const sc = BUILTIN.find((s) => s.id === 'k-paed-01')!;
    const c = sc.phases[0].checks.find((x) => x.auto === 'child')!;
    expect(c).toBeDefined();
    expect(autoDone(c, obs({ now: 1 }), 0)).toBe(false);
    expect(autoDone(c, { ...obs({ now: 1 }), child: true }, 0)).toBe(true);
    const snap = { ...snapshot(boot().device, 0) };
    expect(obsFrom(snap, [], 0).child).toBe(false);
    expect(obsFrom({ ...snap, display: { ...snap.display, patCat: 'Kind' } }, [], 0).child).toBe(true);
    expect(obsFrom({ ...snap, display: { ...snap.display, metronome: 'Kind 15:2' } }, [], 0).child).toBe(true);
  });
});

describe('Marker ↔ Maßnahme', () => {
  const mk = (text: string, at: number) => ({ key: `m${at}`, at, type: 'marker', text, level: 'marker' as const });
  it('Vorschläge hakt die passende Maßnahme ab, eigene Texte bei Übereinstimmung', () => {
    expect(markerFits('Venenzugang (PVK)', 'Marker 1: i.v.-Zugang')).toBe(true);
    expect(markerFits('Sauerstoff bis SpO₂ > 94 %', 'Marker 2: Sauerstoff')).toBe(true);
    expect(markerFits('O₂ 10–15 l/min, Reanimationsbereitschaft', 'Sauerstoff')).toBe(true);
    expect(markerFits('SpO₂ gemessen', 'Sauerstoff')).toBe(false);
    expect(markerFits('Atemweg mit SGA (Larynxtubus), Beatmung mit O₂', 'Sauerstoff')).toBe(false);
    expect(markerFits('Atemweg mit SGA (Larynxtubus), Beatmung mit O₂', 'Supraglottischer Atemweg')).toBe(true);
    expect(markerFits('Adrenalin 1 mg i.v. alle 3–5 min (AML II)', 'Adrenalin 1 mg')).toBe(true);
    expect(markerFits('Adrenalin 0,5 mg i.m. (AML II), nach 5 min einmal wiederholen', 'Adrenalin 1 mg')).toBe(false);
    expect(markerFits('Adrenalin-Autoinjektor 0,3 mg i.m. (AML I)', 'Adrenalin i.m. (Anaphylaxie)')).toBe(true);
    expect(markerFits('Keine Wiederholung von Berodualin (AML I) – assistierte Beatmung vorbereitet', 'Berodualin inhalativ')).toBe(false);
    expect(markerFits('Beckenschlinge', 'Marker 4: Beckenschlinge angelegt')).toBe(false);
    expect(markerFits('Beckenschlinge angelegt', 'Marker 4: Beckenschlinge')).toBe(true);
    expect(markerFits('Venenzugang (PVK)', 'Marker 5')).toBe(false);
    expect(markerFits('Volumen', 'Gut gemacht')).toBe(false);
  });
  it('jeder Medikamenten- und Zugangs-Vorschlag trifft mindestens eine mitgelieferte Maßnahme', () => {
    const texts = BUILTIN.flatMap((sc) => sc.phases.flatMap((p) => p.checks.map((c) => c.text)));
    const meds = MARKER_SUGGESTIONS.find((g) => g.group === 'Medikamente')!.items;
    // Amiodaron 150 mg: erst nach dem 5. Schock – kein mitgeliefertes Szenario kommt so weit
    for (const m of [...meds.filter((x) => x !== 'Amiodaron 150 mg'), 'i.v.-Zugang', 'Sauerstoff', 'Beutel-Masken-Beatmung', 'Supraglottischer Atemweg', 'Kreislaufstillstand erkannt', 'HLW-Beginn', 'Helferwechsel', 'Rhythmuskontrolle', 'ROSC erkannt']) {
      expect(texts.some((t) => markerFits(t, m)), m).toBe(true);
    }
    expect(MARKER_LINKS.length).toBeGreaterThan(20);
  });
  it('Marker im Ablauf hakt ab; von Hand zurückgenommen bleibt offen bis zum nächsten Marker', () => {
    const sc = BUILTIN.find((s) => s.id === 'b-hypo')!;
    const r = new ScenarioRun(sc, 0, undefined, ['NKV']);
    const i = sc.phases[0].checks.findIndex((c) => c.text.startsWith('Venenzugang'));
    expect(i).toBeGreaterThan(-1);
    r.observe(obs({ now: 5000, events: [mk('Marker 1: i.v.-Zugang', 4000)] }));
    expect(r.st.checks[`p1#${i}`]?.auto).toBe(true);
    r.toggle(i, 6000);
    r.observe(obs({ now: 7000, events: [mk('Marker 1: i.v.-Zugang', 4000)] }));
    expect(r.st.checks[`p1#${i}`]).toBeUndefined();
    r.observe(obs({ now: 9000, events: [mk('Marker 1: i.v.-Zugang', 4000), mk('Marker 2: i.v.-Zugang', 8000)] }));
    expect(r.st.checks[`p1#${i}`]).toBeDefined();
    // nicht erwartete Kompetenz: kein Häkchen
    const rs = new ScenarioRun(sc, 0);
    rs.observe(obs({ now: 5000, events: [mk('Marker 1: i.v.-Zugang', 4000)] }));
    expect(rs.st.checks[`p1#${i}`]).toBeUndefined();
  });
  it('Notarzt: einmal je Übung, nach Zurücknehmen erst wieder mit neuer Alarmierung', () => {
    const sc = BUILTIN.find((s) => s.id === 'b-avb3')!;
    const r = new ScenarioRun(sc, 0);
    const i = sc.phases[0].checks.findIndex((c) => c.auto === 'na');
    r.observe(obs({ now: 3000, events: [mk('Marker 1: Notarzt alarmiert', 2000)] }));
    expect(r.st.checks[`p1#${i}`]).toBeDefined();
    r.toggle(i, 4000);
    r.observe(obs({ now: 5000, events: [mk('Marker 1: Notarzt alarmiert', 2000)] }));
    expect(r.st.checks[`p1#${i}`]).toBeUndefined();
  });
});

describe('Kompetenzstufen und Arzneimittellisten', () => {
  it('Teamstufe: die höchste gewählte Kompetenz zählt mit allen darunter', () => {
    expect(normTeam(['NKV'])).toEqual(['NFS', 'NKA', 'NKV']);
    expect(normTeam(['NKA'])).toEqual(['NFS', 'NKA']);
    expect(normTeam(['NFS'])).toEqual(['NFS']);
    expect(normTeam(undefined)).toEqual([]);
    expect(teamText([])).toBe('RS');
    expect(teamText(['NFS'])).toBe('RS + NFS');
  });
  const all = BUILTIN.flatMap((sc) => sc.phases.flatMap((p) => p.checks.map((c) => ({ sc, c }))));
  const AML1 = /\b(ASS|Berodualin|Paracetamol Supp|Diazepam|Midazolam 10 mg bukkal|Adrenalin-Autoinjektor|Adrenalin 3 mg inhalativ)\b/;
  const AML2 = /\b(Adrenalin|Amiodaron|Glucose 33|Urapidil|Flumazenil|Midazolam 2 mg|Paracetamol 1 g|Methoxyfluran|Diphenhydramin|Prednisolon|Elektrolytlösung)\b/;
  it('nur Arzneimittel der Listen I und II, kein ärztliches Medikament', () => {
    for (const { sc, c } of all) {
      expect(/\b(Naloxon|Atropin|Ketamin|Morphin|Fentanyl|Furosemid|Nitro|Heparin|Analgosedierung|Intubation|Thorax entlasten)\b/.test(c.text), `${sc.name}: ${c.text}`).toBe(false);
    }
  });
  it('Arzneimittelliste I = NFS, Liste II ohne Venenzugang = NKA, i.v. und Venenzugang = NKV', () => {
    for (const { sc, c } of all) {
      const where = `${sc.name}: ${c.text}`;
      if (/Keine Wiederholung|vor der AML/.test(c.text)) continue;
      if (/Venenzugang|\bi\.v\./.test(c.text)) expect(c.lv, where).toBe('NKV');
      else if (AML1.test(c.text)) expect(c.lv, where).toBe('NFS');
      else if (AML2.test(c.text)) expect(c.lv, where).toBe('NKA');
      if (/AML I\b(?! I)/.test(c.text) && !/AML II/.test(c.text)) expect(c.lv, where).toBe('NFS');
      // RK-Checklisten S. 14/18/22/28: „assistierte Beatmung (NFS)“ beim Patienten mit Kreislauf
      if (/assistierte Beatmung/i.test(c.text)) expect(c.lv, where).toBe('NFS');
    }
    // Beutel-Masken-Beatmung beim Patienten mit Kreislauf ist assistierte Beatmung (im Stillstand: Teil der HLW, RS)
    for (const sc of BUILTIN) for (const ph of sc.phases) {
      const arrest = ph.p.pulse === false || ph.p.rhythm === 'VF' || ph.p.rhythm === 'ASY';
      for (const c of ph.checks) {
        if (!arrest && /Beutel/.test(c.text) && /beatm/i.test(c.text) && !/vorbereitet/.test(c.text)) expect(c.lv, `${sc.name} ${ph.id}: ${c.text}`).toBe('NFS');
      }
    }
  });
  it('ohne Notarzt lösbar: kein Schrittmacher, keine Kardioversion, Ende über reguläre Wege erreichbar', () => {
    for (const sc of BUILTIN) {
      for (const p of sc.phases) {
        for (const c of p.checks) expect(['pacer', 'capture', 'sync'].includes(c.auto ?? ''), `${sc.name}: ${c.text}`).toBe(false);
        for (const t of p.next) expect(['pacer', 'capture', 'syncShock'].includes(t.kind), `${sc.name} ${p.id}: ${t.kind}`).toBe(false);
      }
      // reguläre Wege (ohne Rettungsanker) führen vom Start zum Ende
      const seen = new Set<string>([sc.phases[0].id]);
      const queue = [sc.phases[0].id];
      let end = false;
      while (queue.length) {
        const id = queue.shift();
        const ph = sc.phases.find((x) => x.id === id)!;
        for (const t of ph.next.filter(isRegular)) {
          if (t.to === 'end') end = true;
          else if (!seen.has(t.to)) { seen.add(t.to); queue.push(t.to); }
        }
      }
      expect(end, sc.name).toBe(true);
    }
  });
  it('kein Team vorbelegt: ohne Auswahl nur RS-Maßnahmen, jede Stufe erwartet mehr', () => {
    for (const sc of BUILTIN) {
      const n = (t: Parameters<typeof normTeam>[0]) => sc.phases.reduce((a, p) => a + p.checks.filter((c) => !c.lv || normTeam(t).includes(c.lv)).length, 0);
      expect(n([]), sc.name).toBeGreaterThan(0);
      expect(n(['NFS'])).toBeGreaterThanOrEqual(n([]));
      expect(n(['NKA'])).toBeGreaterThanOrEqual(n(['NFS']));
      expect(n(['NKV'])).toBeGreaterThanOrEqual(n(['NKA']));
    }
  });
  it('Altersgerechte Dosis in den Kinder-Szenarien', () => {
    const t = (id: string) => BUILTIN.find((s) => s.id === id)!.phases[0].checks.map((c) => c.text).join(' | ');
    expect(t('k-paed-01')).toContain('Adrenalin 3 mg inhalativ'); // 3 Jahre
    expect(t('k-paed-02')).toContain('Paracetamol Supp. 250 mg'); // 2 Jahre
    expect(t('k-paed-02')).toContain('Diazepam 5 mg rektal');
    for (const id of ['k-paed-03', 'k-paed-06']) expect(t(id)).not.toMatch(/Venenzugang|i\.v\./); // Säuglinge: kein PVK
  });
  it('keine doppelte Gabe: je Phase und Teamstufe nur eine Alternative (AML I bzw. II) einer Wirkstoffgruppe', () => {
    // AML I S. 7 „KEINE Wiederholung der Adrenalingabe via Autoinjektor“, S. 12 „KEINE Wiederholung der Benzodiazepingabe“:
    // die AML-II-Gabe ersetzt die AML-I-Gabe, sie kommt nicht dazu
    const GROUPS: [string, RegExp][] = [['Adrenalin i.m.', /Adrenalin-Autoinjektor|Adrenalin [\d,]+ mg i\.m\./], ['Benzodiazepin', /Diazepam|Midazolam/]];
    for (const sc of BUILTIN) for (const p of sc.phases) for (const top of [[], ['NFS'], ['NKA'], ['NKV']] as Level[][]) {
      const team = normTeam(top);
      for (const [name, re] of GROUPS) {
        const n = p.checks.filter((c) => expected(c, team) && re.test(c.text)).length;
        expect(n, `${sc.name} ${p.id} [${team.join(',') || 'RS'}]: ${name}`).toBeLessThanOrEqual(1);
      }
    }
  });
  it('Obergrenze „bis“: Maßnahme entfällt, sobald eine höhere Stufe mitspielt', () => {
    const c: Check = { text: 'Adrenalin-Autoinjektor 0,3 mg i.m. (AML I)', lv: 'NFS', bis: 'NFS' };
    expect(expected(c, normTeam([]))).toBe(false);
    expect(expected(c, normTeam(['NFS']))).toBe(true);
    expect(expected(c, normTeam(['NKA']))).toBe(false);
    expect(expected({ ...c, bis: 'NKA' }, normTeam(['NKA']))).toBe(true);
    expect(expected({ ...c, bis: 'NKA' }, normTeam(['NKV']))).toBe(false);
    // bleibt beim Speichern erhalten, ungültige Werte fallen weg
    const sc = sanitizeScenario({ ...BUILTIN[0], builtin: undefined, phases: [{ ...BUILTIN[0].phases[0], checks: [c, { text: 'x', bis: 'NKZ' }] }] })!;
    expect(sc.phases[0].checks.map((x) => x.bis)).toEqual(['NFS', undefined]);
  });
  it('Altersgrenzen und Indikationen der Arzneimittellisten in allen Szenarien', () => {
    /** Alter in Jahren aus der Alarmkarte („männlich, 2 Jahre“, „weiblich, 7 Monate“, „etwa 30 Jahre“) */
    const age = (sc: (typeof BUILTIN)[number]) => {
      const p = sc.dispatch?.patient ?? '';
      const y = /(\d+)\s*Jahre/.exec(p), m = /(\d+)\s*Monate/.exec(p);
      return y ? Number(y[1]) : m ? Number(m[1]) / 12 : null;
    };
    for (const sc of BUILTIN) {
      const a = age(sc);
      expect(a, `${sc.name}: Alter auf der Alarmkarte`).not.toBeNull();
      const context = `${sc.briefing} ${sc.info} ${sc.dispatch?.keyword ?? ''}`;
      for (const p of sc.phases) for (const c of p.checks) {
        const where = `${sc.name} (${a} J.): ${c.text}`;
        // AML I S. 11: Paracetamol Supp. nur bei „Fieber mit Krampfanfall bei Kindern“ (6. LM – 8. vLJ)
        if (/Paracetamol Supp/.test(c.text)) {
          expect(/Fieber/.test(context) && /Krampf|Anfall/.test(context), where).toBe(true);
          expect(a! >= 0.5 && a! <= 8, where).toBe(true);
        }
        // AML II S. 14–23: Venenzugang und alles i.v. erst ab dem 6. vLJ
        if (/Venenzugang|i\.v\./.test(c.text)) expect(a! >= 6, where).toBe(true);
        // AML I S. 9 ASS, AML II S. 20 Urapidil, S. 22 Methoxyfluran: ab 18. vLJ
        if (/\b(ASS|Urapidil|Methoxyfluran)\b/.test(c.text)) expect(a! >= 18, where).toBe(true);
        // AML II S. 16, 19, 21–23: Erwachsenendosis (Glucose 20 g, 500 ml, Midazolam 2 mg, Paracetamol 1 g, Flumazenil 0,5 mg) ab 14. vLJ
        if (/Glucose 33 % 20 g|500 ml|Midazolam 2 mg|Paracetamol 1 g|Flumazenil 0,5 mg|Prednisolon 500 mg/.test(c.text)) expect(a! >= 14, where).toBe(true);
        // AML I S. 10: Berodualin 30 Tropfen ab 14. vLJ, 10 Tropfen 6.–14. vLJ, unter 6 kontraindiziert
        if (/Berodualin 30 Tropfen/.test(c.text)) expect(a! >= 14, where).toBe(true);
        if (/Berodualin 10 Tropfen/.test(c.text)) expect(a! >= 6 && a! <= 14, where).toBe(true);
      }
    }
  });
});

describe('Monitor → Szenario: jede Gerätehandlung hakt die passende Maßnahme ab', () => {
  const mk = (checks: Check[], team: Level[] = []) => new ScenarioRun({ ...BUILTIN[0], id: 'x', phases: [{ id: 'p1', name: 'P', durS: 0, p: {}, note: '', checks, next: [{ kind: 'manual', to: 'end', label: 'Ende' }] }] }, 0, undefined, team);
  const cases: [Check, Partial<Obs>][] = [
    [{ text: 'EKG', auto: 'ecg' }, { sensors: { ecg4: false, ecg6: true, spo2: false, co2: false, padsContact: false } }],
    [{ text: 'SpO₂', auto: 'spo2' }, { sensors: { ecg4: false, ecg6: false, spo2: true, co2: false, padsContact: false } }],
    [{ text: 'CO₂', auto: 'co2' }, { sensors: { ecg4: false, ecg6: false, spo2: false, co2: true, padsContact: false } }],
    [{ text: 'Pads', auto: 'pads' }, { sensors: { ecg4: false, ecg6: false, spo2: false, co2: false, padsContact: true } }],
    [{ text: 'Temperatur gemessen', auto: 'temp' }, { sensors: { ecg4: false, ecg6: false, spo2: false, co2: false, padsContact: false, temp: true } }],
    [{ text: 'NIBD', auto: 'nibd' }, { events: [ev('nibd.start', 10)] }],
    [{ text: 'Analyse', auto: 'analysis' }, { events: [ev('aed.analysisStart', 10)] }],
    [{ text: 'Schock', auto: 'shock' }, { events: [ev('defi.shock', 10)] }],
    [{ text: '12-Kanal', auto: 'rekg' }, { events: [ev('rekg.start', 10)] }],
    [{ text: 'O₂ gegeben', auto: 'event', ev: 'O2' }, { events: [ev('device.event', 10, 'O2')] }],
    [{ text: 'HLW', auto: 'cpr' }, { patient: full({ cpr: true }) }],
    [{ text: 'Kind', auto: 'child' }, { child: true }],
  ];
  for (const [c, o] of cases) {
    it(`${c.auto}: Gerät hakt ab, ohne Gerät nicht`, () => {
      const r = mk([c]);
      r.observe(obs({ now: 5 }));
      expect(r.st.checks['p1#0']).toBeUndefined();
      r.observe(obs({ now: 20, ...o }));
      expect(r.st.checks['p1#0']).toMatchObject({ at: 20, auto: true });
    });
  }
  it('Ereignisse vor dem Phasenbeginn zählen nicht, die falsche Ereignisart auch nicht', () => {
    const r = mk([{ text: 'O₂', auto: 'event', ev: 'O2' }, { text: 'NIBD', auto: 'nibd' }]);
    r.st.phaseAt = 100;
    r.observe(obs({ now: 200, events: [ev('device.event', 50, 'O2'), ev('nibd.start', 100), ev('device.event', 150, 'Adrenalin')] }));
    expect(r.st.checks).toEqual({});
    r.observe(obs({ now: 300, events: [ev('device.event', 250, 'O2'), ev('nibd.start', 260)] }));
    expect(Object.keys(r.st.checks).sort()).toEqual(['p1#0', 'p1#1']);
  });
  it('Gerät hakt keine Maßnahme ab, die das Team nicht darf (Kompetenz fehlt)', () => {
    const c: Check = { text: 'Adrenalin 1 mg i.v.', auto: 'event', ev: 'Adrenalin', lv: 'NKV' };
    const o = obs({ now: 20, events: [ev('device.event', 10, 'Adrenalin')] });
    for (const [team, want] of [[[], false], [['NFS'], false], [['NKA'], false], [['NKV'], true]] as [Level[], boolean][]) {
      const r = mk([c], team);
      r.observe(o);
      expect(!!r.st.checks['p1#0'], team.join()).toBe(want);
    }
  });
  it('Marker und Gerät: der Marker hakt die verknüpfte Maßnahme ab, ein fremder Marker nicht', () => {
    const r = mk([{ text: 'Venenzugang (PVK)', lv: 'NKV' }, { text: 'Berodualin 30 Tropfen über Verneblermaske (AML I)', lv: 'NFS' }, { text: 'Lagerung: Oberkörper hoch' }], ['NKV']);
    r.observe(obs({ now: 10, events: [{ ...ev('marker', 5), text: 'Marker 1: Adrenalin 1 mg' }] }));
    expect(r.st.checks).toEqual({});
    r.observe(obs({ now: 20, events: [{ ...ev('marker', 15), text: 'Marker 2: i.v.-Zugang' }, { ...ev('marker', 16), text: 'Marker 3: Berodualin inhalativ' }, { ...ev('marker', 17), text: 'Marker 4: Oberkörper hoch' }] }));
    expect(Object.keys(r.st.checks).sort()).toEqual(['p1#0', 'p1#1', 'p1#2']);
  });
  it('Sensor ist ein Zustand: Häkchen weg bei angelegtem Sensor → kommt zurück (der Instruktor nimmt dabei den Sensor ab)', () => {
    const r = mk([{ text: 'SpO₂', auto: 'spo2' }]);
    const on = obs({ now: 10, sensors: { ecg4: false, ecg6: false, spo2: true, co2: false, padsContact: false } });
    r.observe(on);
    expect(r.st.checks['p1#0']).toBeDefined();
    r.toggle(0, 20);
    expect(r.st.checks['p1#0']).toBeUndefined();
    r.observe({ ...on, now: 30 }); // Laufzeit des Befehls „Sensor ab“: noch die alte Lage
    expect(r.st.checks['p1#0']).toBeUndefined();
    r.observe({ ...on, now: 20 + REARM_MS }); // Sensor bleibt dran → gilt wieder
    expect(r.st.checks['p1#0']).toEqual({ at: 20 + REARM_MS, auto: true });
    r.toggle(0, 4000);
    r.observe(obs({ now: 4100 }));
    expect(r.st.checks['p1#0']).toBeUndefined();
  });
  it('Szenariostart: Momentaufnahme von vor dem Start (Sensor noch dran) hakt nichts ab', () => {
    const fresh = () => { const r = new ScenarioRun(sanitizeScenario({ name: 'T', phases: [{ id: 'p1', name: 'A', p: {}, checks: [{ text: 'SpO₂', auto: 'spo2' }], next: [] }] })!, 0); r.settle(0); return r; };
    const on = { ...obs(), sensors: { ...obs().sensors, spo2: true } };
    const r = fresh();
    r.observe({ ...on, now: 100 });
    expect(r.st.checks['p1#0']).toBeUndefined();
    r.observe(obs({ now: 200 })); // sensor seen off …
    r.observe({ ...on, now: 300 }); // … and put on by the team
    expect(r.st.checks['p1#0']).toEqual({ at: 300, auto: true });
    const cpr = new ScenarioRun(sanitizeScenario({ name: 'T', phases: [{ id: 'p1', name: 'A', p: {}, checks: [{ text: 'HLW', auto: 'cpr' }], next: [] }] })!, 0);
    cpr.settle(0);
    cpr.observe(obs({ now: 100, patient: full({ cpr: true }) })); // CPR already running in the scenario counts at once
    expect(cpr.st.checks['p1#0']).toBeDefined();
    const kept = fresh(); // start with the sensors on
    kept.observe({ ...on, now: REARM_MS });
    expect(kept.st.checks['p1#0']).toEqual({ at: REARM_MS, auto: true });
  });
  it('Temperatursonde: Maßnahme abhaken legt die Sonde an, zurücknehmen entfernt sie', () => {
    const s = { ecg4: true, ecg6: false, spo2: true, co2: true, pads: 'corpatch', padsContact: false, nibdCuff: false, temp1: false, temp2: false } as unknown as Parameters<typeof checkSensors>[2];
    expect(checkSensors('temp', true, s)).toEqual({ temp1: true });
    expect(checkSensors('temp', false, s)).toBeNull();
    expect(checkSensors('temp', false, { ...s, temp2: true })).toEqual({ temp1: false, temp2: false });
    expect(checkSensors('temp', true, { ...s, temp2: true })).toBeNull();
  });
  it('Marker nach Applikationsweg: bukkal/rektal (AML I) und i.v. (AML II) getrennt', () => {
    const aml1 = 'Bei anhaltendem Anfall: Diazepam 10 mg rektal oder Midazolam 10 mg bukkal (AML I)';
    const aml2 = 'Bei anhaltendem Anfall: Midazolam 2 mg i.v. (AML II), nach 5 min einmal wiederholbar';
    expect(markerFits(aml1, 'Marker 1: Midazolam bukkal')).toBe(true);
    expect(markerFits(aml1, 'Diazepam rektal')).toBe(true);
    expect(markerFits(aml1, 'Midazolam i.v.')).toBe(false);
    expect(markerFits(aml2, 'Midazolam i.v.')).toBe(true);
    expect(markerFits(aml2, 'Midazolam bukkal')).toBe(false);
    expect(markerFits(aml2, 'Diazepam rektal')).toBe(false);
    // Adrenalin: i.v., i.m. und inhalativ nicht verwechseln
    expect(markerFits('Adrenalin 0,5 mg i.m. (AML II), nach 5 min einmal wiederholen', 'Adrenalin 1 mg')).toBe(false);
    expect(markerFits('Adrenalin 3 mg inhalativ über Verneblermaske 6–8 l (AML I, ab 3. vLJ)', 'Adrenalin i.m. (Anaphylaxie)')).toBe(false);
    expect(markerFits('Adrenalin 3 mg inhalativ über Verneblermaske 6–8 l (AML I, ab 3. vLJ)', 'Adrenalin inhalativ')).toBe(true);
    expect(markerFits('Adrenalin-Autoinjektor 0,3 mg i.m. (AML I)', 'Adrenalin i.m. (Anaphylaxie)')).toBe(true);
    expect(markerFits('Adrenalin 1 mg i.v. so früh wie möglich (AML II)', 'Adrenalin inhalativ')).toBe(false);
    // leere oder reine Zeitmarke, zu kurzer eigener Text
    expect(markerFits('Venenzugang (PVK)', 'Marker 4')).toBe(false);
    expect(markerFits('Venenzugang (PVK)', '')).toBe(false);
    expect(markerFits('Venenzugang (PVK)', 'PVK')).toBe(false);
    expect(markerFits('Venenzugang (PVK)', 'Marker 9: venenzugang')).toBe(true);
  });
  it('Ende der Übung: danach hakt nichts mehr ab', () => {
    const r = mk([{ text: 'NIBD', auto: 'nibd' }]);
    r.goto('end', 5, 'Instruktor');
    r.observe(obs({ now: 20, events: [ev('nibd.start', 10)] }));
    expect(r.st.checks).toEqual({});
  });
});

describe('Patientengruppe Erwachsen/Kind', () => {
  it('Kinder (unter 14 J., Säuglinge, Pädiatrie) werden erkannt, Jugendliche zählen als Erwachsene', async () => {
    const { isChildScenario } = await import('../src/scenarioModel');
    const kids = BUILTIN.filter(isChildScenario).map((s) => s.id);
    expect(kids).toEqual(expect.arrayContaining(['c-head', 'c-allergy', 'c-scald', 'c-asthma', 'c-ingest', 'k-paed-01', 'k-paed-03', 'k-paed-06', 'c-arrest']));
    expect(kids).not.toContain('k-umw-01'); // 17 Jahre
    expect(kids).not.toContain('e-syn');
    expect(BUILTIN.filter(isChildScenario).length).toBe(12);
    for (const sc of BUILTIN.filter(isChildScenario)) expect(sc.phases[0].checks.some((c) => c.auto === 'child'), sc.name).toBe(true);
  });
});

describe('Kinderreanimation (c-arrest)', () => {
  // AML „Atem-Kreislaufstillstand Kinder (ab dem 6. vLJ)“, Dosierungshilfe 20 kg: Adrenalin 0,20 mg, Amiodaron 100 mg; Kinder-Pads bis 25 kg (GAN S. 83)
  const sc = BUILTIN.find((x) => x.id === 'c-arrest')!;
  const all = sc.phases.flatMap((p) => p.checks.map((c) => c.text));
  it('Kinder-Pads mit Gerätekopplung, keine Erwachsenendosen', () => {
    expect(sc.phases[0].checks.some((c) => c.auto === 'padsKid')).toBe(true);
    expect(all.filter((t) => /^Adrenalin/.test(t)).every((t) => t.startsWith('Adrenalin 0,2 mg i.v.'))).toBe(true);
    expect(all.filter((t) => /^Amiodaron/.test(t))).toEqual(['Amiodaron 100 mg i.v. (5 mg/kg KG) nach dem 3. Schock (AML II)']);
    expect(all.some((t) => /15:2/.test(t) && /5 initiale Beatmungen/.test(t))).toBe(true);
  });
});

describe('Wie geht es weiter: ein Eintrag je Ziel, Zeitautomatik anhalten', () => {
  const phase = (next: Scenario['phases'][number]['next']) => ({ id: 'a', name: 'A', p: {}, durS: 0, note: '', checks: [], next });
  it('fasst Auslöser mit demselben Ziel zusammen, wartende Ziele zuerst, ohne Rettungsanker', () => {
    const g = nextGroups(phase([{ kind: 'time', to: 'b', s: 300 }, { kind: 'manual', to: 'b', label: 'Kollaps auslösen' }, { kind: 'manual', to: 'c' }, { kind: 'manual', to: 'd', saver: 'life' }]));
    expect(g.map((x) => [x.to, x.manual.length, x.autos.length])).toEqual([['c', 1, 0], ['b', 1, 1]]);
  });
  it('mitgeliefert: kein Ziel doppelt', () => {
    for (const sc of BUILTIN) for (const ph of sc.phases) { const to = nextGroups(ph).map((g) => g.to); expect(new Set(to).size, `${sc.name}/${ph.name}`).toBe(to.length); }
  });
  it('Beschriftung nur, wenn sie mehr sagt als das Ziel', () => {
    expect(stepLabel({ kind: 'manual', to: 'b', label: 'Kollaps auslösen' }, 'Kollaps: Kammerflimmern')).toBe('');
    expect(stepLabel({ kind: 'manual', to: 'b', label: 'Fremdkörper gelöst' }, 'Nach Lösung')).toBe('Fremdkörper gelöst');
  });
  it('Ablauf auf der Startseite: ein Text je Ziel', () => {
    const [g] = nextGroups(phase([{ kind: 'time', to: 'b', s: 300 }, { kind: 'manual', to: 'b', label: 'Kollaps auslösen' }]));
    expect(nextText(g, 'Kollaps: Kammerflimmern')).toBe('von selbst nach 5:00 min oder durch Sie');
    expect(nextText({ to: 'b', manual: [{ kind: 'manual', to: 'b', label: 'Beatmung wirksam' }], autos: [] }, 'Unter Beatmung')).toBe('Beatmung wirksam (durch Sie)');
    expect(nextText({ to: 'b', manual: [], autos: [{ kind: 'shock', to: 'b' }] }, 'ROSC')).toBe('nach Schock');
  });
  it('Wartetext', () => {
    expect(triggerWait({ kind: 'time', to: 'b', s: 300 }, [6000, 300_000])).toBe('von selbst in 4:54');
    expect(triggerWait({ kind: 'time', to: 'b', s: 300 }, [6000, 300_000], true)).toBe('angehalten, noch 4:54');
    expect(triggerWait({ kind: 'shock', to: 'b' }, [0, 1])).toBe('wartet auf Schock');
    expect(triggerWait({ kind: 'shock', to: 'b', n: 3 }, [1, 3])).toBe('Schock 1 von 3');
  });
  it('angehalten löst die Zeit nicht aus, Ereignisse schon; danach läuft die Restzeit weiter', () => {
    const sc: Scenario = { v: 1, id: 's', name: 'S', category: 'x', briefing: '', info: '', goals: [], sensorsOff: false, phases: [phase([{ kind: 'time', to: 'b', s: 10 }, { kind: 'shock', to: 'c' }]), { ...phase([]), id: 'b' }, { ...phase([]), id: 'c' }] };
    const run = new ScenarioRun(sc, 0);
    run.hold(true, 4000);
    expect(run.observe(obs({ now: 60_000 }))).toBeNull();
    expect(run.observe(obs({ now: 60_000, events: [ev('defi.shock', 50_000)] }))?.to).toBe('c');
    run.hold(false, 60_000);
    expect(run.observe(obs({ now: 65_900 }))).toBeNull();
    expect(run.observe(obs({ now: 66_000 }))?.to).toBe('b');
    run.hold(true, 66_000);
    run.goto('b', 67_000, 'x');
    expect(run.held).toBe(false);
    expect(run.st.heldMs).toBeUndefined();
  });
});

describe('Bibliothek sortieren', () => {
  const sc = (name: string, difficulty?: Scenario['difficulty'], code?: string) => ({ name, difficulty, dispatch: code ? { code } : undefined }) as unknown as Scenario;
  const l = [sc('Zebra', 'mittel', 'B1'), sc('Übelkeit', 'schwer', 'A1'), sc('Ohne'), sc('Atemnot', 'leicht', 'B1')];
  const names = (by: Parameters<typeof sortScenarios>[1]) => sortScenarios(l, by).map((x) => x.name).join();
  it('nach Name, Schwierigkeit und Einsatzcode; ohne Angabe am Ende; Vorlage bleibt unverändert', () => {
    expect(names('')).toBe('Zebra,Übelkeit,Ohne,Atemnot');
    expect(names('name')).toBe('Atemnot,Ohne,Übelkeit,Zebra');
    expect(names('easy')).toBe('Atemnot,Zebra,Übelkeit,Ohne');
    expect(names('hard')).toBe('Übelkeit,Zebra,Atemnot,Ohne');
    expect(names('code')).toBe('Übelkeit,Atemnot,Zebra,Ohne');
    expect(l[0].name).toBe('Zebra');
  });
});

describe('List of the scenarios', () => {
  const names = (f: Partial<{ q: string; cat: string; diff: string }>, list = BUILTIN, recent: string[] = []) => findScenarios(list, { q: '', cat: '', diff: '', ...f }, recent).map((s) => s.name);
  it('finds every word in name, message, code, field and difficulty', () => {
    expect(names({ q: 'wespe' })).toEqual(['Wespenstich beim Kaffee']);
    expect(names({ q: '  WESPE  kaffee ' })).toEqual(['Wespenstich beim Kaffee']);
    expect(names({ q: 'gibtesnicht' })).toEqual([]);
    expect(names({ q: '' })).toHaveLength(BUILTIN.length);
    for (const n of names({ q: 'schwer' })) expect(n).toBeTruthy();
  });
  it('filters by field and difficulty together', () => {
    for (const s of findScenarios(BUILTIN, { q: '', cat: 'Pädiatrisch', diff: 'leicht' })) expect([s.category, s.difficulty]).toEqual(['Pädiatrisch', 'leicht']);
  });
  it('keeps own scenarios in a field of their own and the last ones in their order', () => {
    const own = copyScenario(BUILTIN[0]);
    expect(findScenarios([...BUILTIN, own], { q: '', cat: OWN, diff: '' })).toEqual([own]);
    expect(names({ cat: RECENT }, BUILTIN, [BUILTIN[3].id, 'deleted', BUILTIN[1].id])).toEqual([BUILTIN[3].name, BUILTIN[1].name]);
  });
});
