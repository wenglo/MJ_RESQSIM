/** Controller of the running exercise: ticks, doses, taking back, end and review – against a stand-in for the device link */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Command, Snapshot } from '@resqsim/web-shared/control';
import { Draft, EventStore, full } from '../src/instructorModel';
import { initRun } from '../src/scenarioRun';
import type { Scenario } from '../src/scenarioModel';

const scenario = (phases: Partial<Scenario['phases'][number]>[]): Scenario => ({
  v: 1, id: 'x', name: 'Test', category: 'x', briefing: '', info: '', goals: [], sensorsOff: true,
  phases: phases.map((p, i) => ({ id: `p${i + 1}`, name: `Phase ${i + 1}`, p: {}, durS: 0, note: '', checks: [], next: [], ...p })),
});
function setup(sc: Scenario) {
  let now = 1_000_000;
  const sent: Command[] = [];
  const said: { text: string; undo?: () => void }[] = [];
  const store = new EventStore(), draft = new Draft();
  const clock = { on: false };
  const nop = () => {};
  const run = initRun({
    refreshers: [], clockStart: () => null, noteSent: nop, refresh: nop, toast: nop, say: (text, undo) => said.push({ text, undo }), confirmDo: (_a, _b, _c, f) => f(), closeModal: nop,
    online: () => true, snap: () => null, send: (c) => sent.push(c), tNow: () => now, store, draft, newExercise: () => store.clear(now), startClock: () => { clock.on = true; }, stopClock: () => { clock.on = false; },
    saveSession: nop, setActive: nop, linkCheck: nop,
  });
  const look = () => run.onSnapshot({ now, patient: draft.base, sensors: { ecg4: false, ecg6: false, spo2: false, co2: false, padsContact: false }, events: [], display: { power: 'on', mode: 'monitor', patCat: 'Erwachsener', metronome: 'Aus', pacer: { on: false, ma: 0 } } } as unknown as Snapshot);
  const pass = (s: number) => { now += s * 1000; vi.advanceTimersByTime(s * 1000); look(); };
  look();
  run.prepare(sc);
  run.start({ ...run.prep!, team: ['NFS', 'NKA', 'NKV'] });
  pass(1);
  const item = (text: string) => run.run!.visited().flatMap((p) => run.run!.items(p)).find((x) => x.c.text === text)!;
  const trends = () => sent.filter((c) => c.t === 'trend');
  return { run, store, draft, sent, said, clock, pass, item, trends, now: () => now };
}
beforeEach(() => { vi.useFakeTimers(); });
afterEach(() => { vi.useRealTimers(); });

const oxygen = scenario([
  { p: { spo2: 84 }, note: 'x', checks: [{ text: 'SAMPLER' }, { text: 'Sauerstoff', auto: 'event', ev: 'O2' }], next: [{ kind: 'event', ev: 'O2', to: 'p2' }] },
  { p: { spo2: 95 }, checks: [{ text: 'Übergabe' }], next: [{ kind: 'manual', to: 'end' }] },
]);

describe('Ticking and taking back', () => {
  it('a ticked dose opens the way on; taking it back restores patient and phase and keeps the tick', () => {
    const s = setup(oxygen);
    s.run.tick(s.item('Sauerstoff'));
    expect(s.run.run!.st.phase).toBe('p2');
    expect(s.draft.base.spo2).toBe(95);
    s.said.at(-1)!.undo!();
    expect(s.run.run!.st.phase).toBe('p1');
    expect(s.draft.base.spo2).toBe(84);
    expect(s.run.run!.isDone(s.item('Sauerstoff'))).toBe(true);
    s.pass(5);
    expect(s.run.run!.st.phase).toBe('p1');
  });
  it('a measure of an earlier phase can still be ticked', () => {
    const s = setup(oxygen);
    s.run.tick(s.item('Sauerstoff'));
    s.pass(5);
    s.run.tick(s.item('SAMPLER'));
    expect(s.run.run!.late()).toEqual([]);
  });
  it('a ticked dose acts like the marker, once, and not any more once it is taken back', () => {
    const sc = scenario([{ p: { rhythm: 'VF', hr: 0 }, checks: [{ text: 'Adrenalin 1 mg i.v.' }], next: [{ kind: 'manual', to: 'end' }] }]);
    const a = setup(sc);
    a.run.tick(a.item('Adrenalin 1 mg i.v.'));
    expect(a.store.list().filter((e) => e.text.startsWith('Wirkung'))).toHaveLength(1);
    a.store.marker(a.now(), 'Adrenalin 1 mg');
    a.run.marked();
    expect(a.store.list().filter((e) => e.text.startsWith('Wirkung'))).toHaveLength(1);
    const b = setup(scenario([{ p: { sys: 90 }, checks: [{ text: 'Adrenalin 0,5 mg i.m.' }], next: [{ kind: 'manual', to: 'end' }] }]));
    const n = b.trends().length;
    b.run.tick(b.item('Adrenalin 0,5 mg i.m.'));
    b.run.tick(b.item('Adrenalin 0,5 mg i.m.'));
    b.pass(900);
    expect(b.trends()).toHaveLength(n);
  });
  it('a moment marked first and called a dose afterwards acts from then on', () => {
    const s = setup(scenario([{ p: { sys: 90 }, next: [{ kind: 'manual', to: 'end' }] }]));
    const key = s.store.mark(s.now());
    s.pass(2);
    s.store.classify(key, { drug: 'Sauerstoff' });
    s.run.marked();
    expect(s.store.list().some((e) => e.text.startsWith('Wirkung Sauerstoff'))).toBe(true);
  });
});

describe('End and review', () => {
  it('asks for what was not ticked, skips the questions when nothing is open, and the end can be taken back', () => {
    const s = setup(oxygen);
    s.run.advance('p2', 'x');
    s.run.advance('end', 'x');
    expect(s.run.stage()).toBe('check');
    expect(s.clock.on).toBe(false);
    s.said.at(-1)!.undo!();
    expect(s.run.stage()).toBe('run');
    expect(s.clock.on).toBe(true);
    for (const t of ['SAMPLER', 'Sauerstoff', 'Übergabe']) if (!s.run.run!.isDone(s.item(t))) s.run.tick(s.item(t));
    s.run.advance('end', 'x');
    expect(s.run.stage()).toBe('ended');
  });
  it('starts from a normal patient, not from the state left over', () => {
    const s = setup(oxygen);
    expect(s.draft.base).toMatchObject({ ...full({}), spo2: 84 });
  });
});

describe('End taken back', () => {
  it('goes on in the last phase with ticks, clock and patient as they were', () => {
    const e = setup(oxygen);
    e.run.advance('p2', 'x');
    e.run.tick(e.item('Übergabe'));
    const before = e.trends().length;
    e.run.advance('end', 'x');
    expect([e.run.stage(), e.clock.on]).toEqual(['check', false]);
    e.pass(5);
    e.run.resume();
    expect([e.run.stage(), e.run.run!.phase.id, e.run.run!.ended, e.clock.on]).toEqual(['run', 'p2', false, true]);
    expect(e.run.run!.isDone(e.item('Übergabe'))).toBe(true);
    expect(e.trends()).toHaveLength(before);
    e.run.advance('end', 'x');
    expect(e.run.run!.st.path.filter((p) => p.phase === 'end')).toHaveLength(1);
  });
  it('does nothing while the exercise runs', () => {
    const e = setup(oxygen);
    e.run.resume();
    expect(e.store.list('instr').some((x) => x.text.includes('zurückgenommen'))).toBe(false);
  });
});
