/**
 * Debriefing: Daten aus einem Szenariodurchlauf (Phasen, Maßnahmen, Ereignisse, Vitalverlauf), Kennzahlen,
 * Zeitachse, Notizen aus dem Speicher und Szenarienskript.
 */
import { describe, expect, it } from 'vitest';
import type { FeedItem } from '../src/instructorModel';
import {
  CRM, crmFocus, debriefTargetMs, facts, fromExercise, fromRun, loadNotes, openChecks, STEPS, timeBelow, timeline, topics, type DebriefData, type VitalSample,
} from '../src/debriefModel';
import { BUILTIN, importScenarios, exportScenarios, ScenarioRun, sanitizeScenario } from '../src/scenarioModel';

const T0 = 1_000_000;
const ev = (at: number, level: FeedItem['level'], text: string, type = 'x', k?: string): FeedItem => ({ key: `${at}${text}`, at: T0 + at, level, text, type, ...(k ? { k } : {}) } as FeedItem);
const vs = (t: number, o: Partial<VitalSample> = {}): VitalSample => ({ t: T0 + t, hr: 120, sys: 130, dia: 80, spo2: 92, etco2: 35, rr: 20, pulse: true, cpr: false, rhythm: 'ST', ...o });

describe('Debriefing-Daten aus einem Szenario', () => {
  const sc = BUILTIN.find((s) => s.id === 'b-asthma')!;
  it('Apfelbaum ist mitgeliefert, mit Skript und CRM-Lernzielen', () => {
    expect(sc).toBeTruthy();
    expect(sc.goalsCrm).toContain('Fixierungsfehler vermeiden');
    expect(sc.script?.codeword).toMatch(/Biene/);
    expect(sc.script?.saverLife).toBeTruthy();
    expect(sc.phases[0].p).toMatchObject({ hr: 120, spo2: 90, rr: 29, co2Obstruction: true });
  });
  it('Phasen, Maßnahmen, Ereignisse und Kennzahlen', () => {
    const run = new ScenarioRun(sc, T0);
    run.toggle(0, T0 + 20_000);
    run.goto('p3', T0 + 60_000, 'Verschlechterung');
    run.goto('p2', T0 + 120_000, 'Therapie wirkt (mit Notarzt)');
    run.goto('end', T0 + 180_000, 'Szenario beenden');
    const events = [ev(-60_000, 'therapy', 'vor dem Szenario'), ev(30_000, 'therapy', 'NIBD-Messung', 'nibd.start'), ev(40_000, 'alarm', 'Alarm: SpO2 < 90 %'),
      ev(50_000, 'marker', 'Marker 1'), ev(70_000, 'therapy', 'Ereignis: Salbutamol', 'device.event', 'Medikament'), ev(61_000, 'instr', 'Übergang gesendet'), ev(95_000, 'therapy', 'Notarzt alarmiert', 'notarzt')];
    const vitals = [0, 30, 60, 90, 120, 150, 180].map((s) => vs(s * 1000, { spo2: s === 0 ? 90 : s < 120 ? 85 + (s === 90 ? 1 : 0) : 95 }));
    const d = fromRun(run, events, vitals, T0 + 999_000);
    expect(d.phases.map((p) => p.no)).toEqual([1, 3, 2]);
    expect(d.endedAt).toBe(T0 + 180_000);
    expect(d.events.some((e) => e.text === 'vor dem Szenario')).toBe(false);
    expect(d.checks.filter((c) => c.at !== null)).toHaveLength(1);
    // not ticked and not answered: only what the monitor would have seen counts as not done
    expect(d.checks.filter((c) => c.state === 'unseen').length).toBeGreaterThan(5);
    expect(openChecks(d).length + d.checks.filter((c) => c.state === 'unseen').length).toBe(d.checks.length - 1);
    const f = Object.fromEntries(facts(d, T0 + 999_000).map((x) => [x.label, x]));
    expect(f.Dauer.value).toBe('3:00');
    expect(f.NIBD.value).toBe('1×');
    expect(f['Ereignis-Taste'].hint).toBe('Medikament');
    expect(f['Notarzt alarmiert'].value).toBe('1:35');
    expect(f['SpO₂ min.'].value).toBe('85 %');
    expect(f['SpO₂ min.'].hint).toBe('unter 90 %: 1:30');
    expect(f.Marker.value).toBe('1');
    const tl = timeline(d);
    expect(tl[0]).toMatchObject({ kind: 'phase', rel: '0:00' });
    expect(tl.find((m) => m.text.startsWith('Phase 3'))?.text).toBe('Phase 3: Verschlechterung (Erschöpfung)');
    expect(tl.some((m) => m.kind === 'instr')).toBe(false);
    expect(timeline(d, { instr: true }).some((m) => m.text === 'Übergang gesendet')).toBe(true);
    // Richtwert mindestens 10 min, sonst doppelte Szenariodauer
    expect(debriefTargetMs(d, 0)).toBe(10 * 60_000);
  });
  it('Zeit ohne Puls', () => {
    const v = [vs(0, { pulse: false }), vs(10_000, { pulse: false, cpr: true }), vs(40_000, { pulse: false, cpr: true }), vs(70_000, { pulse: true }), vs(80_000)];
    expect(timeBelow(v, (s) => !s.pulse)).toBe(70_000);
    // große Lücken (Gerät getrennt) zählen höchstens 30 s
    expect(timeBelow([vs(0, { pulse: false }), vs(600_000)], (s) => !s.pulse)).toBe(30_000);
  });
  it('freie Übung ohne Ereignisse liefert nichts', () => {
    expect(fromExercise([], null, T0)).toBeNull();
    expect(fromExercise([], T0 - 5000, T0)?.events).toEqual([]); // started (scenario clock), nothing happened yet
    expect(fromExercise([ev(5, 'therapy', 'Schock')], null, T0)?.title).toBe('Freie Übung');
  });
  it('freie Übung: Vitalverlauf ab dem ersten Ereignis, nichts aus der Zukunft', () => {
    const e = [ev(10_000, 'therapy', 'Schock'), ev(20_000, 'marker', 'Marker 1')];
    const v = [vs(-60_000), vs(10_000), vs(15_000), vs(500_000)];
    const d = fromExercise(e, null, T0 + 30_000, v)!;
    expect(d.startedAt).toBe(T0 + 10_000);
    expect(d.vitals.map((x) => x.t - T0)).toEqual([10_000, 15_000]);
    expect(fromExercise([ev(10_000, 'therapy', 'Schock'), ev(900_000, 'info', 'später')], null, T0 + 30_000)!.events).toHaveLength(1);
  });
});

describe('Debriefing-Notizen', () => {
  it('nur zum passenden Durchlauf, geprüft und begrenzt', () => {
    const raw = JSON.stringify({ key: 'a|1', ticks: { 'catch:thanks': true, bad: 'x' }, text: { home: 'x'.repeat(5000), n: 3 }, clockAt: 'x', clockAcc: -5 });
    const n = loadNotes(raw, 'a|1');
    expect(n.ticks).toEqual({ 'catch:thanks': true });
    expect(n.text.home).toHaveLength(4000);
    expect(n.text.n).toBeUndefined();
    expect(n.clockAt).toBeNull();
    expect(n.clockAcc).toBe(0);
    expect(loadNotes(raw, 'b|2').ticks).toEqual({});
    expect(loadNotes('{kaputt', 'a|1').key).toBe('a|1');
  });
  it('Gesprächsstruktur: fünf Schritte in fester Reihenfolge', () => {
    expect(STEPS.map((s) => s.id)).toEqual(['catch', 'problem', 'analysis', 'open', 'home']);
  });
});

describe('Szenarienskript', () => {
  it('übersteht Export/Import, Fremdes wird verworfen', () => {
    const sc = BUILTIN.find((s) => s.id === 'b-asthma')!;
    const back = importScenarios(exportScenarios([sc]))[0];
    expect(back.script).toEqual(sc.script);
    expect(back.goalsCrm).toEqual(sc.goalsCrm);
    const x = sanitizeScenario({ ...sc, goalsCrm: ['', 5], script: { codeword: 7, evil: 'x', plenum: '' } });
    expect(x?.goalsCrm).toBeUndefined();
    expect(x?.script).toBeUndefined();
    const y = sanitizeScenario({ ...sc, script: { codeword: 'Biene', evil: 'x' } });
    expect(y?.script?.codeword).toBe('Biene');
    expect((y?.script as unknown as Record<string, unknown>).evil).toBeUndefined();
  });
});

describe('CRM-Leitsätze', () => {
  it('15 Leitsätze im Wortlaut (Rall & Gaba)', () => {
    expect(CRM).toHaveLength(15);
    expect(CRM[3]).toBe('Übernimm die Führungsrolle oder sei ein gutes Teammitglied mit Beharrlichkeit.');
    expect(CRM[9]).toBe('Habe Zweifel und überprüfe genau. (Double check! Nie etwas annehmen!)');
  });
  it('Lernziele heben passende Leitsätze hervor', () => {
    expect([...crmFocus(['Fixierungsfehler vermeiden', 'Merkhilfen nutzen (ABCDE, SAMPLER)', 'Teamarbeit'])].sort((a, b) => a - b)).toEqual([8, 10, 12]);
    expect([...crmFocus(['Aufgabenverteilung', 'Re-Evaluation / 10-für-10', 'Frühe Hilfeanforderung', 'Lagebewusstsein'])].sort((a, b) => a - b)).toEqual([2, 4, 11, 13]);
    expect(crmFocus([]).size).toBe(0);
  });
});

describe('Gesprächsthemen aus dem Verlauf', () => {
  const base = (o: Partial<DebriefData>): DebriefData => ({ title: 't', scId: 's', startedAt: T0, endedAt: T0 + 600_000, phases: [], checks: [], events: [], vitals: [], problem: '', goalsMed: [], goalsCrm: [], ...o });
  const arrest = (t: number, cpr: boolean, rhythm = 'VF') => vs(t, { pulse: false, cpr, rhythm, spo2: 0, sys: 0 });
  it('Hypotonie nach Alter (ERC PLS): sys 88 beim Siebenjährigen normal, beim Erwachsenen Thema', () => {
    // Regression: Grenze war fest 90 mmHg – beim Kind wurde ein normaler Blutdruck als Hypotonie besprochen
    const v = Array.from({ length: 50 }, (_, i) => vs(i * 5000, { sys: 88, spo2: 97 }));
    const has = (ageY: number | null) => topics(base({ vitals: v, ageY }), T0 + 600_000).some((x) => x.title === 'Hypotonie');
    expect(has(7)).toBe(false);
    expect(has(40)).toBe(true);
    expect(has(null)).toBe(true);
    expect(has(1)).toBe(false);
    const low = Array.from({ length: 50 }, (_, i) => vs(i * 5000, { sys: 80, spo2: 97 }));
    expect(topics(base({ vitals: low, ageY: 7 }), T0 + 600_000).find((x) => x.title === 'Hypotonie')?.see).toContain('unter 84 mmHg');
  });
  it('Alter aus der Alarmkarte, Grenzwerte nach ERC PLS', async () => {
    const { ageYears, hypotensionSys } = await import('../src/scenarioModel');
    expect(ageYears('männlich, 7 Jahre')).toBe(7);
    expect(ageYears('weiblich, 3 Monate')).toBeCloseTo(0.25);
    expect(ageYears('männlich, etwa 30 Jahre')).toBe(30);
    expect(ageYears('')).toBeNull();
    expect([hypotensionSys(5 / 365), hypotensionSys(0.5), hypotensionSys(7), hypotensionSys(12), hypotensionSys(null)]).toEqual([60, 70, 84, 90, 90]);
  });
  it('höchstens drei, Verbesserbares zuerst, eines das gut lief', () => {
    // VF ab 0:00, HLW erst ab 1:00, dann lange Pause; kein Schock; zwei offene Maßnahmen; Marker „Gut gemacht“
    const v = [arrest(0, false), arrest(30_000, false), arrest(60_000, true), arrest(90_000, true), arrest(120_000, false), arrest(150_000, false), arrest(180_000, true), arrest(240_000, true)];
    const d = base({ vitals: v, checks: [{ phase: 'VF', text: 'Pads kleben', at: null, auto: false, state: 'missed' }, { phase: 'VF', text: 'Atemweg', at: null, auto: false, state: 'missed' }],
      events: [ev(200_000, 'marker', 'Marker 1: Gut gemacht', 'marker')] });
    const t = topics(d, T0 + 600_000);
    expect(t).toHaveLength(3);
    expect(t.map((x) => x.tone)).toEqual(['neg', 'neg', 'pos']);
    expect(t[0].title).toBe('Kein Schock bei schockbarem Rhythmus');
    expect(t[1].title).toBe('Später Beginn der HLW');
    expect(t[1].see).toContain('1:00');
    expect(t[2].title).toBe('Gut gemacht');
    for (const x of t) { expect(x.ask.endsWith('?')).toBe(true); expect(x.judge.length && x.take.length).toBeTruthy(); }
  });
  it('Marker „verbesserbar“ des Instruktors wiegen am meisten', () => {
    const d = base({ events: [ev(70_000, 'marker', 'Marker 2: HLW-Pause zu lang', 'marker')], checks: [{ phase: 'A', text: 'x', at: null, auto: false, state: 'missed' }] });
    const t = topics(d, T0);
    expect(t[0]).toMatchObject({ tone: 'neg', title: 'HLW-Pause zu lang' });
    expect(t[0].see).toContain('1:10');
    expect(t[1].title).toBe('Weitere Maßnahmen: x');
  });
  it('gute Reanimation: rascher Schock, kaum Pausen, alles erledigt – nur Positives', () => {
    const v = [vs(0), arrest(10_000, true), arrest(40_000, true), arrest(70_000, true), arrest(100_000, true), vs(130_000, { rhythm: 'ST' }), vs(160_000)];
    const done = (n: number) => ({ phase: 'A', text: `m${n}`, at: T0 + n, auto: false });
    const d = base({ vitals: v, checks: [done(1), done(2), done(3)], events: [ev(50_000, 'therapy', 'Schock 150 J', 'defi.shock')] });
    const t = topics(d, T0);
    expect(t.every((x) => x.tone === 'pos')).toBe(true);
    expect(t.map((x) => x.title)).toEqual(['Rasche Defibrillation', 'Kaum Unterbrechungen der Kompressionen', 'Alle erwarteten Maßnahmen erledigt']);
  });
  it('Hypoxie nur mit Puls, ab 1 min; ohne Befund keine Themen', () => {
    const hyp = base({ vitals: [0, 30, 60, 90].map((s) => vs(s * 1000, { spo2: 84 })) });
    const h0 = topics(hyp, T0)[0];
    expect(h0.title).toBe('Hypoxie');
    expect(h0.see).toContain('1:30');
    expect(h0.see).toContain('84 %');
    expect(topics(base({ vitals: [vs(0), vs(30_000)] }), T0)).toEqual([]);
  });
  it('offene Maßnahmen konkret nach Themenbereich, mit fachlicher Begründung', () => {
    const d = base({ checks: [
      { phase: 'Hypoxie', text: 'Atemweg: Absaugen, Fremdkörper entfernt', at: null, auto: false, state: 'missed' },
      { phase: 'Hypoxie', text: 'SGA bzw. Beutel-Maske, Beatmung mit O₂', at: null, auto: false, state: 'missed' },
      { phase: 'Hypoxie', text: 'SpO₂ messen', at: null, auto: false, state: 'missed' },
    ] });
    const t = topics(d, T0);
    expect(t[0].title).toBe('Atemweg und Beatmung: 2 Maßnahmen offen');
    expect(t[0].see).toContain('Absaugen');
    expect(t[0].see).toContain('Beutel-Maske');
    expect(t[0].judge).toMatch(/Atemweg|Oxygenierung/);
    expect(t[1].title).toBe('Monitoring: SpO₂ messen');
  });
  it('wechselt die Formulierung je Durchlauf, bleibt im selben Durchlauf gleich', () => {
    const mk = (start: number) => base({ startedAt: start, checks: [{ phase: 'A', text: 'Defi-Pads aufgeklebt', at: null, auto: false, state: 'missed' }, { phase: 'A', text: 'Notarzt nachgefordert', at: null, auto: false, state: 'missed' }] });
    expect(topics(mk(T0), T0)).toEqual(topics(mk(T0), T0));
    const texts = new Set(Array.from({ length: 12 }, (_, i) => topics(mk(T0 + i * 7919), T0).map((x) => x.see + x.ask).join('|')));
    expect(texts.size).toBeGreaterThan(2);
  });
});
