/**
 * Course of a scenario: measures of earlier phases stay open, a ticked dose counts like a marker or the event key,
 * taking back a change of phase, answers before the debriefing.
 */
import { describe, expect, it } from 'vitest';
import { full, type FeedItem } from '../src/instructorModel';
import { doseOf, drugFamily, drugOf } from '../src/drugModel';
import { fromRun, openChecks, topics, timeline, facts } from '../src/debriefModel';
import { BUILTIN, seenByDevice, ScenarioRun, type Obs, type Scenario } from '../src/scenarioModel';

const T0 = 1_000_000;
const ev = (type: string, at: number, k?: string, text = type): FeedItem => ({ key: `${type}${at}${k ?? ''}`, at: T0 + at, type, text, level: type === 'marker' ? 'marker' : 'therapy', ...(k ? { k } : {}) } as FeedItem);
const obs = (now: number, over: Partial<Obs> = {}): Obs => ({
  now: T0 + now, patient: full({}), sensors: { ecg4: false, ecg6: false, spo2: false, co2: false, padsContact: false }, pacer: { on: false, ma: 0 }, events: [], ...over,
});
const scenario = (phases: Partial<Scenario['phases'][number]>[]): Scenario => ({
  v: 1, id: 'x', name: 'x', category: 'x', briefing: '', info: '', goals: [], sensorsOff: false,
  phases: phases.map((p, i) => ({ id: `p${i + 1}`, name: `Phase ${i + 1}`, p: {}, durS: 0, note: '', checks: [], next: [], ...p })),
});
const all = ['NFS', 'NKA', 'NKV'] as const;

describe('Open measures of earlier phases', () => {
  const sc = scenario([
    { checks: [{ text: 'SAMPLER' }, { text: 'Sauerstoff', auto: 'event', ev: 'O2' }, { text: 'NIBD', auto: 'nibd' }, { text: 'SpO₂', auto: 'spo2' }], next: [{ kind: 'event', ev: 'O2', to: 'p2' }] },
    { checks: [{ text: 'NIBD Kontrolle', auto: 'nibd' }, { text: 'Übergabe' }], next: [{ kind: 'manual', to: 'end' }] },
  ]);
  it('stay in the list and can be ticked after the device ended the phase', () => {
    const run = new ScenarioRun(sc, T0);
    const t = run.observe(obs(5000, { events: [ev('device.event', 4000, 'O2')] }))!;
    run.goto(t.to, T0 + 5000, 'O2');
    expect(run.late().map((x) => x.c.text)).toEqual(['SAMPLER', 'NIBD', 'SpO₂']);
    run.toggle(0, T0 + 9000, 'p1');
    expect(run.late().map((x) => x.c.text)).toEqual(['NIBD', 'SpO₂']);
    expect(run.st.checks['p1#0']).toMatchObject({ at: T0 + 9000, auto: false });
  });
  it('are still recognised by the device; one measurement counts for the current phase first', () => {
    const run = new ScenarioRun(sc, T0);
    run.goto('p2', T0 + 5000, 'O2');
    const e = [ev('nibd.start', 8000)];
    run.observe(obs(9000, { events: e, sensors: { ...obs(0).sensors, spo2: true } }));
    expect(run.st.checks['p1#3']).toBeTruthy();
    expect(run.st.checks['p2#0']).toBeTruthy();
    expect(run.st.checks['p1#2']).toBeUndefined();
    run.observe(obs(10_000, { events: e }));
    expect(run.st.checks['p1#2']).toBeUndefined();
    run.observe(obs(20_000, { events: [...e, ev('nibd.start', 19_000)] }));
    expect(run.st.checks['p1#2']).toBeTruthy();
  });
  it('a marker ticks them too', () => {
    const run = new ScenarioRun(scenario([{ checks: [{ text: 'Venenzugang (PVK)' }] }, {}]), T0);
    run.goto('p2', T0 + 5000, 'x');
    run.observe(obs(9000, { events: [ev('marker', 8000, undefined, 'Marker 1: i.v.-Zugang')] }));
    expect(run.late()).toEqual([]);
  });
  for (const s of BUILTIN) it(`${s.name}: no measure is lost when a phase ends`, () => {
    for (const ph of s.phases) for (const t of ph.next) {
      if (t.to === 'end') continue;
      const run = new ScenarioRun(JSON.parse(JSON.stringify(s)) as Scenario, T0, undefined, all);
      if (ph !== s.phases[0]) run.goto(ph.id, T0 + 1000, 'x');
      const open = ph.checks.filter((c) => run.expects(c)).length;
      run.goto(t.to, T0 + 2000, 'x');
      const late = run.late().filter((x) => x.phase === ph.id);
      expect(late).toHaveLength(open);
      for (const x of late) run.toggle(x.i, T0 + 3000, x.phase);
      expect(run.late().filter((x) => x.phase === ph.id)).toHaveLength(0);
    }
  });
});

describe('A dose counts the same whether ticked, marked or entered at the device', () => {
  it('names the drug only when the measure is a dose', () => {
    expect(doseOf('Sauerstoff 10–15 l/min, Ziel SpO₂ > 94 %')).toBe('o2');
    expect(doseOf('100 % Sauerstoff (Reservoirmaske, 15 l/min)')).toBe('o2');
    expect(doseOf('Flach gelagert (RR sys < 90), O₂ bis SpO₂ > 94 %')).toBe('o2');
    expect(doseOf('Adrenalin 0,5 mg i.m. (AML II, seitlicher Oberschenkel)')).toBe('adrenalinIm');
    expect(doseOf('Adrenalin 3 mg inhalativ (AML I), falls noch nicht gegeben – Keine Wiederholung')).toBe('adrenalinInh');
    expect(doseOf('Bei anhaltendem Anfall: Diazepam 5 mg rektal (AML I, 1.–3. vLJ)')).toBe('sedierungMukosal');
    expect(doseOf('Analgesie bei NRS ≥ 4: Paracetamol 1 g i.v. (AML II)')).toBe('paracetamol');
    expect(doseOf('Schluckreflex geprüft, Glukose oral (20 g Traubenzucker bzw. zuckerhaltiges Getränk)')).toBe('glukose');
    for (const t of ['Kein Sauerstoff bei normaler SpO₂', 'Sauerstoff zurückgenommen, Ziel SpO₂ > 90 %', 'Sauerstoff nur bei SpO₂ < 94 % (Ziel > 94 %)', 'Berodualin nicht gegeben: HF > 140 (AML I, Kontraindikation geprüft)',
      'Keine Wiederholung der Flumazenilgabe (AML II) – Beatmung fortgesetzt', 'Kein Diazepam: unter 1. vLJ kontraindiziert (AML I)', 'Notfallset des Kindes geholt, Autoinjektor griffbereit',
      'Keine Wiederholung über Autoinjektor; Re-Evaluation, Reanimationsbereitschaft', 'Strukturierte Übergabe (BZ-Werte, defekter Pen, Volumen, Verlauf)', 'Notarzt nachgefordert, Zeit der Adrenalingabe dokumentiert',
      'Isotone Elektrolytlösung 5 ml i.v. zum Nachspülen (AML II)', 'Zugang und Volumen beim Kleinkind durch den Notarzt (AML erst ab 6 Jahren)', 'Schluckreflex geprüft, Glukose oral nur bei erhaltenen Schutzreflexen',
      'Keine orale Glukose mehr bei unsicherem Schluckreflex, stabile Seitenlage', 'SpO₂ 94–98 % (O₂ titrieren)']) expect(doseOf(t), t).toBeNull();
  });
  it('every built-in measure at the device event key is a dose of that key or no dose at all', () => {
    const fam: Record<string, string> = { Adrenalin: 'adrenalin', O2: 'o2', Sedierung: 'sedierung', Glukose: 'glukose', Morphin: 'morphin', Bikarbonat: 'bikarbonat' };
    for (const s of BUILTIN) for (const p of s.phases) for (const c of p.checks) {
      if (c.auto !== 'event' || !fam[c.ev ?? '']) continue;
      const d = doseOf(c.text);
      if (d) expect(drugFamily(d), c.text).toBe(fam[c.ev!]);
      else expect(c.text).toMatch(/zurückgenommen/);
    }
  });
  it('marker and tick name the same drug', () => { expect(doseOf('ASS 250 mg p.o. (AML I) – Kontraindikationen geprüft')).toBe(drugOf('ASS 250 mg p.o.')); });
  it('the event key gives the dose the scenario expects: intramuscular instead of an i.v. bolus', () => {
    const run = new ScenarioRun(scenario([{ checks: [{ text: 'Adrenalin 0,5 mg i.m. (AML II)', auto: 'event', ev: 'Adrenalin' }] }]), T0);
    expect(run.doseAt('Adrenalin')).toBe('adrenalinIm');
    expect(run.doseAt('O2')).toBeNull();
  });
  const sc = scenario([{ checks: [{ text: 'Sauerstoff 15 l/min', auto: 'event', ev: 'O2' }, { text: 'Lagerung' }], next: [{ kind: 'event', ev: 'O2', to: 'p2' }] }, {}]);
  it('a ticked or marked dose fires the way on that waits for the event key', () => {
    const run = new ScenarioRun(sc, T0);
    run.toggle(1, T0 + 1000);
    expect(run.observe(obs(1500))).toBeNull();
    run.toggle(0, T0 + 2000);
    expect(run.observe(obs(2500))?.to).toBe('p2');
    const other = new ScenarioRun(sc, T0);
    expect(other.observe(obs(2500, { events: [ev('marker', 2000, undefined, 'Marker 1: Sauerstoff')] }))?.to).toBe('p2');
  });
  it('two doses are needed for two: tick, marker and key within a minute are one', () => {
    const two = scenario([{ checks: [{ text: 'Adrenalin 1 mg i.v.', auto: 'event', ev: 'Adrenalin' }], next: [{ kind: 'event', ev: 'Adrenalin', n: 2, to: 'end' }] }]);
    const run = new ScenarioRun(two, T0);
    run.toggle(0, T0 + 2000);
    const e = [ev('device.event', 3000, 'Adrenalin'), ev('marker', 5000, undefined, 'Marker 1: Adrenalin 1 mg')];
    expect(run.observe(obs(6000, { events: e }))).toBeNull();
    expect(run.observe(obs(200_000, { events: [...e, ev('device.event', 190_000, 'Adrenalin')] }))?.to).toBe('end');
  });
});

describe('Taking back a change of phase', () => {
  it('the event that ended the phase does not end it again, a new one does', () => {
    const run = new ScenarioRun(scenario([{ next: [{ kind: 'shock', to: 'p2' }] }, {}]), T0);
    const e = [ev('defi.shock', 1000)];
    const before = run.save();
    const t = run.observe(obs(1500, { events: e }))!;
    run.goto(t.to, T0 + 1500, 'Schock');
    run.restore(before, T0 + 4000);
    expect(run.st.phase).toBe('p1');
    expect(run.st.path).toHaveLength(1);
    expect(run.observe(obs(4500, { events: e }))).toBeNull();
    expect(run.observe(obs(9000, { events: [...e, ev('defi.shock', 8500)] }))?.to).toBe('p2');
  });
  it('after an automatic change by time the automatic stands still', () => {
    const run = new ScenarioRun(scenario([{ next: [{ kind: 'time', s: 60, to: 'p2' }] }, {}]), T0);
    const before = run.save();
    run.goto('p2', T0 + 60_000, 'Zeit');
    run.restore(before, T0 + 62_000);
    expect(run.held).toBe(true);
    expect(run.observe(obs(70_000))).toBeNull();
    run.hold(false, T0 + 80_000);
    expect(run.observe(obs(80_500))?.to ?? 'p2').toBe('p2');
  });
  it('a state at the device (CPR running) fires only after it was away', () => {
    const run = new ScenarioRun(scenario([{ next: [{ kind: 'cpr', to: 'p2' }] }, {}]), T0);
    const before = run.save();
    const cpr = { patient: full({ cpr: true }) };
    expect(run.observe(obs(1000, cpr))?.to).toBe('p2');
    run.goto('p2', T0 + 1000, 'HLW');
    run.restore(before, T0 + 3000);
    expect(run.observe(obs(3500, cpr))).toBeNull();
    run.observe(obs(4000));
    expect(run.observe(obs(5000, cpr))?.to).toBe('p2');
  });
  it('the end can be taken back too', () => {
    const run = new ScenarioRun(scenario([{}]), T0);
    const before = run.save();
    run.goto('end', T0 + 1000, 'x');
    run.restore(before, T0 + 2000);
    expect(run.ended).toBe(false);
  });
});

describe('Answers before the debriefing', () => {
  const sc = scenario([{ checks: [{ text: 'Adrenalin 1 mg i.v.', auto: 'event', ev: 'Adrenalin' }, { text: 'SAMPLER erhoben' }, { text: 'Lagerung' }, { text: 'NIBD gemessen', auto: 'nibd' }] }]);
  const ended = () => { const r = new ScenarioRun(sc, T0); r.goto('end', T0 + 60_000, 'x'); return r; };
  it('asks only for what the device cannot see', () => {
    expect(seenByDevice({ text: 'x', auto: 'nibd' })).toBe(true);
    for (const a of ['cpr', 'na', 'event'] as const) expect(seenByDevice({ text: 'x', auto: a })).toBe(false);
    expect(ended().unanswered().map((x) => x.c.text)).toEqual(['Adrenalin 1 mg i.v.', 'SAMPLER erhoben', 'Lagerung']);
  });
  it('not answered means not observed: no topic, no open point', () => {
    const run = ended();
    run.answer('p1', 1, 'missed');
    run.answer('p1', 2, 'done');
    const d = fromRun(run, [], [], T0 + 70_000);
    expect(d.checks.map((c) => c.state)).toEqual(['unseen', 'missed', 'done', 'missed']);
    expect(openChecks(d).map((c) => c.text)).toEqual(['SAMPLER erhoben', 'NIBD gemessen']);
    expect(JSON.stringify(topics(d, 0))).not.toMatch(/Adrenalin/);
    expect(run.score()).toEqual([1, 4]);
    // done without a time: not on the timeline
    expect(timeline(d).some((m) => m.text === 'Lagerung')).toBe(false);
    expect(facts(d, 0).find((f) => f.label === 'Maßnahmen')).toMatchObject({ value: '1/4', hint: '1 nicht beobachtet' });
  });
  it('an answer can be changed and taken back', () => {
    const run = ended();
    run.answer('p1', 1, 'missed');
    run.answer('p1', 1, null);
    expect(run.unanswered()).toHaveLength(3);
  });
  it('nothing done but nothing confirmed as missed: not praised as complete', () => {
    const quiet = scenario([{ checks: [{ text: 'a' }, { text: 'b' }, { text: 'c' }] }]);
    const run = new ScenarioRun(quiet, T0); run.goto('end', T0 + 1000, 'x');
    expect(JSON.stringify(topics(fromRun(run, [], [], T0 + 2000), 0))).not.toMatch(/Alle erwarteten/);
  });
  it('the summary tells not done from not observed', () => {
    const run = ended();
    run.answer('p1', 1, 'missed'); run.answer('p1', 2, 'done');
    const l = run.summary().join('\n');
    expect(l).toMatch(/\[ \]\s+SAMPLER erhoben/);
    expect(l).toMatch(/\[\?\]\s+Adrenalin 1 mg i\.v\. \(nicht beobachtet\)/);
    expect(l).toMatch(/\[x\]\s+Lagerung/);
  });
});
