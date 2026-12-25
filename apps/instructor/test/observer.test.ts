/** Observers in the instructor: which round belongs to which run, device time of the notes, and who gets to see them. */
import { describe, expect, it } from 'vitest';
import type { HubItem, HubObservers } from '@resqsim/web-shared/observers';
import { facts, timeline, topics, type DebriefData } from '../src/debriefModel';
import { followRound, isArrestScenario, observationsFor, takeItems, type Observation, type ObsStore, type Stage } from '../src/observerModel';
import { BUILTIN } from '../src/scenarioModel';
import { sceneSuggestions, videoMarks } from '../src/sceneModel';

const none: ObsStore = { rounds: [] };
let n = 0;
const newId = () => `round-${++n}`;
const go = (s: ObsStore, stage: Stage, scId = 'a', startedAt: number | null = null) => followRound(s, stage, scId, startedAt, newId);
const ids = (s: ObsStore) => s.rounds.map((r) => [r.scId, r.startedAt]);
const hub = (round: string | null, items: Partial<HubItem>[], now = 50_000): HubObservers => ({ now, round, counts: { lead: 1, good: 0, talk: 0, clock: 0 },
  items: items.map((i) => ({ id: 'p1-item1', phone: 'p1', role: 'lead', kind: 'good', text: '', t: 46_000, ...i })) });
const data = (o: Partial<DebriefData> = {}): DebriefData => ({ title: 't', scId: 'a', startedAt: 1000, endedAt: 60_000, phases: [], checks: [], events: [], vitals: [], problem: '', goalsMed: [], goalsCrm: [], ...o });

describe('round of a scenario run', () => {
  it('keeps the round from the preparation to the start and the end', () => {
    const prep = go(none, 'prep').store;
    const run = go(prep, 'run', 'a', 1000).store;
    expect(run.rounds).toEqual([{ ...prep.rounds[0], startedAt: 1000 }]);
    expect(go(run, 'ended', 'a', 1000)).toEqual({ store: run, close: null });
  });
  it('opens one round for a start without preparation', () => {
    const run = go(none, 'run', 'a', 1000).store;
    expect(ids(run)).toEqual([['a', 1000]]);
  });
  it('returns the same store when nothing changed', () => {
    const run = go(none, 'run', 'a', 1000).store;
    expect(go(run, 'run', 'a', 1000).store).toBe(run);
    expect(go(none, 'none').store).toBe(none);
  });
  it('keeps the last round while the next scenario is prepared', () => {
    const first = go(none, 'run', 'a', 1000).store;
    const next = go(first, 'prep', 'b').store;
    expect(ids(next)).toEqual([['b', null], ['a', 1000]]);
    const third = go(go(next, 'run', 'b', 5000).store, 'prep', 'c').store;
    expect(ids(third)).toEqual([['c', null], ['b', 5000]]);
  });
  it('replaces the prepared round when another scenario is chosen', () => {
    expect(ids(go(go(none, 'prep', 'a').store, 'prep', 'b').store)).toEqual([['b', null]]);
  });
  it('closes the round of a cancelled preparation, the last debriefing stays', () => {
    const s = go(go(none, 'run', 'a', 1000).store, 'prep', 'b').store;
    const r = go(s, 'none', 'a', 1000);
    expect(r.close).toBe(s.rounds[0].id);
    expect(ids(r.store)).toEqual([['a', 1000]]);
    expect(go(r.store, 'none', 'a', 1000)).toEqual({ store: r.store, close: null });
  });
  it('drops everything when the exercise is finished', () => {
    const s = go(none, 'run', 'a', 1000).store;
    expect(go(s, 'none', '', null)).toEqual({ store: { rounds: [] }, close: s.rounds[0].id });
  });
  it('a page just loaded closes nothing: the round of the phones stays', () => {
    expect(go(none, 'none').close).toBeNull();
  });
});

describe('notes from the hub', () => {
  const store = go(none, 'run', 'a', 1000).store;
  const id = store.rounds[0].id;
  it('converts to device time once', () => {
    const a = takeItems(store, hub(id, [{ text: 'x' }]), 9000);
    expect(a.rounds[0].items[0]).toMatchObject({ at: 5000, text: 'x' });
    const b = takeItems(a, hub(id, [{ text: 'y' }]), 500);
    expect(b.rounds[0].items[0]).toMatchObject({ at: 5000, text: 'y' });
    expect(takeItems(b, hub(id, [{ text: 'y' }]), 700)).toBe(b);
  });
  it('ignores the round of another device and drops deleted notes', () => {
    const a = takeItems(store, hub(id, [{}]), 9000);
    expect(takeItems(a, hub('other', []), 9000)).toBe(a);
    expect(takeItems(a, hub(null, []), 9000)).toBe(a);
    expect(takeItems(a, hub(id, []), 9000).rounds[0].items).toEqual([]);
  });
  it('keeps the own copy when the hub had lost the round and started it afresh', () => {
    const a = takeItems(store, { ...hub(id, [{ text: 'x' }]), opened: 1 }, 9000);
    const b = takeItems(a, { ...hub(id, []), opened: 2 }, 9000);
    expect(b.rounds[0].items.map((i) => i.text)).toEqual(['x']);
    const c = takeItems(b, { ...hub(id, [{ id: 'p1-item2', text: 'y' }]), opened: 2 }, 9000);
    expect(c.rounds[0].items.map((i) => i.text)).toEqual(['x', 'y']);
    // deleting works for notes of the new start
    expect(takeItems(c, { ...hub(id, []), opened: 2 }, 9000).rounds[0].items.map((i) => i.text)).toEqual(['x']);
  });
  it('belong to the run in the debriefing', () => {
    const a = takeItems(store, hub(id, [{}]), 9000);
    expect(observationsFor(a, data())).toHaveLength(1);
    expect(observationsFor(a, data({ startedAt: 2000 }))).toEqual([]);
  });
});

describe('cardiac arrest scenarios get a CPR clock', () => {
  it('any phase with VF, asystole or without a pulse', () => {
    const sc = (id: string) => BUILTIN.find((s) => s.id === id)!;
    const vf = BUILTIN.find((s) => s.name.startsWith('Kammerflimmern nach'))!;
    expect(isArrestScenario(vf)).toBe(true);
    // Apfelbaum: every phase has a pulse and a sinus rhythm
    expect(sc('b-asthma').phases.every((p) => p.p.pulse !== false && p.p.rhythm === 'ST')).toBe(true);
    expect(isArrestScenario(sc('b-asthma'))).toBe(false);
  });
});

describe('only the instructor sees the notes', () => {
  const o: Observation = { id: 'p1-item1', phone: 'p1', role: 'talk', kind: 'improve', text: 'geheim-42', at: 21_000 };
  const d = data({ obs: [o, { ...o, id: 'p2-tap01', role: 'clock', kind: 'on', text: '' }] });
  it('observations never leave the instructor view', () => {
    const elsewhere = JSON.stringify([timeline(d), timeline(d, { instr: true, info: true }), topics(d, 0), facts(d, 0), sceneSuggestions(d), videoMarks(d)]);
    expect(elsewhere).not.toContain('geheim-42');
  });
  it('are in the timeline only on request, without the taps of the CPR clock', () => {
    expect(timeline(d, { obs: true })).toEqual([{ at: 21_000, rel: '0:20', kind: 'obs', text: 'Papagei · Ansprechen: geheim-42' }]);
  });
});
