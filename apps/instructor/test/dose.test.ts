/** Doses given by tick, marker or event key: one effect per dose, and taking it back takes the effect back. */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { Doses, type DoseEnv } from '../src/doseModel';
import { EventStore, full, isDoctorCall, markerTone, type P } from '../src/instructorModel';
import { drugOfMarker, markerFits } from '../src/scenarioModel';

const T0 = 1_000_000;
function setup(p: Partial<P> = {}) {
  const s = { patient: full(p), sent: [] as { p: Partial<P>; durS: number }[], notes: [] as string[], alive: true };
  const env: DoseEnv = {
    now: () => Date.now(), base: () => s.patient, alive: () => s.alive, bz: () => null,
    send: (x, durS) => { s.sent.push({ p: x, durS }); s.patient = { ...s.patient, ...x }; },
    noted: (_d, n) => { s.notes.push(n); },
  };
  return { s, doses: new Doses(env) };
}
beforeEach(() => { vi.useFakeTimers(); vi.setSystemTime(T0); });
afterEach(() => { vi.useRealTimers(); });

describe('Doses', () => {
  const sick: Partial<P> = { rhythm: 'ST', hr: 118, sys: 132, dia: 84, spo2: 88, rr: 28 };
  it('has one effect when tick, marker and event key name the same dose', () => {
    const { s, doses } = setup(sick);
    expect(doses.give('o2', T0)).not.toBeNull();
    expect(doses.give('o2', T0 + 20_000)).toBeNull();
    vi.advanceTimersByTime(120_000);
    const n = s.sent.length;
    expect(n).toBeGreaterThan(0);
    expect(s.notes).toHaveLength(1);
    vi.setSystemTime(T0 + 200_000);
    expect(doses.give('o2', T0 + 200_000)).not.toBeNull();
  });
  it('counts „Adrenalin“ at the device and the i.m. dose ticked as one dose', () => {
    const { doses } = setup(sick);
    doses.give('adrenalinIm', T0);
    expect(doses.give('adrenalin', T0 + 5000)).toBeNull();
  });
  it('taking it back before the onset sends nothing', () => {
    const { s, doses } = setup(sick);
    const d = doses.give('adrenalin', T0)!;
    doses.cancel(d);
    vi.advanceTimersByTime(600_000);
    expect(s.sent).toEqual([]);
  });
  it('taking it back after the onset restores the values from before', () => {
    const { s, doses } = setup(sick);
    const before = { ...s.patient };
    const d = doses.give('adrenalin', T0)!;
    vi.advanceTimersByTime(30_000);
    expect(s.patient.sys).toBeGreaterThan(before.sys);
    doses.cancel(d);
    expect(s.patient).toEqual(before);
    vi.advanceTimersByTime(600_000);
    expect(s.patient).toEqual(before);
  });
  it('leaves values alone that were changed by hand since', () => {
    const { s, doses } = setup(sick);
    const d = doses.give('adrenalin', T0)!;
    vi.advanceTimersByTime(30_000);
    s.patient = { ...s.patient, sys: 90 };
    doses.cancel(d);
    expect(s.patient.sys).toBe(90);
    expect(s.patient.hr).toBe(118);
  });
  it('stays given when the event key at the device confirms the tick', () => {
    const { s, doses } = setup(sick);
    const d = doses.give('o2', T0)!;
    doses.give('o2', T0 + 3000);
    doses.cancel(d);
    vi.advanceTimersByTime(300_000);
    expect(s.sent.length).toBeGreaterThan(0);
  });
  it('a new phase sets the state: no later effect, and undo changes nothing any more', () => {
    const { s, doses } = setup(sick);
    const d = doses.give('adrenalin', T0)!;
    vi.advanceTimersByTime(30_000);
    const n = s.sent.length;
    doses.newPhase();
    doses.cancel(d);
    vi.advanceTimersByTime(600_000);
    expect(s.sent).toHaveLength(n);
  });
  it('„falls noch nicht gegeben“: nothing when the drug was given before', () => {
    const { doses } = setup(sick);
    doses.give('ass', T0);
    expect(doses.give('ass', T0 + 600_000, true)).toBeNull();
    expect(doses.give('ass', T0 + 600_000)).not.toBeNull();
  });
});

describe('Marks classified afterwards', () => {
  it('keeps the time and takes tone, dose and note later', () => {
    const st = new EventStore();
    const k = st.mark(T0);
    expect(st.openMarks().map((e) => e.key)).toEqual([k]);
    st.classify(k, { tone: 'neg', drug: 'Adrenalin 1 mg', note: 'zu spät' });
    const e = st.list()[0];
    expect(e.at).toBe(T0);
    expect(e.text).toBe('Marker 1: Ansprechen · Adrenalin 1 mg · zu spät');
    expect(markerTone(e.text)).toBe('neg');
    expect(drugOfMarker(e)).toBe('adrenalin');
    expect(markerFits('Adrenalin 1 mg i.v. alle 3–5 min (AML II)', e.text)).toBe(true);
    expect(st.openMarks()).toEqual([]);
    st.classify(k, {});
    expect(st.list()[0].text).toBe('Marker 1');
  });
  it('a note that mentions a drug is no dose', () => {
    const st = new EventStore();
    const k = st.mark(T0);
    st.classify(k, { note: 'Adrenalin zu spät aufgezogen' });
    expect(drugOfMarker(st.list()[0])).toBeNull();
    st.marker(T0 + 1, 'Adrenalin 1 mg');
    expect(drugOfMarker(st.list()[0])).toBe('adrenalin');
  });
  it('recognises the call for the doctor among the parts', () => {
    const st = new EventStore();
    st.classify(st.mark(T0), { tone: 'pos', note: 'Notarzt alarmiert' });
    expect(isDoctorCall(st.list()[0])).toBe(true);
  });
});
