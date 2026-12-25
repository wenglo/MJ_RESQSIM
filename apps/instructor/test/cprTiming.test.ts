/** CPR timing from the observer's clock or the instructor's switch – one source for facts, topics and video scenes. */
import { describe, expect, it } from 'vitest';
import { cprTiming, vitalDue } from '../src/cprTiming';
import { facts, topics, type DebriefData, type VitalSample } from '../src/debriefModel';
import type { Observation } from '../src/observerModel';
import { sceneSuggestions } from '../src/sceneModel';

const T0 = 1_000_000;
const at = (s: number) => T0 + s * 1000;
const vs = (s: number, o: Partial<VitalSample> = {}): VitalSample => ({ t: at(s), hr: 80, sys: 130, dia: 80, spo2: 97, etco2: 35, rr: 14, pulse: true, cpr: false, rhythm: 'SR', ...o });
/** cardiac arrest from 10 s to 110 s, a sample every 5 s; cpr: switch of the instructor */
const vitals = (cpr: (s: number) => boolean = () => false, end = 200) =>
  Array.from({ length: end / 5 + 1 }, (_, i) => i * 5).map((s) => (s >= 10 && s < 110 ? vs(s, { pulse: false, rhythm: 'VF', cpr: cpr(s) }) : vs(s)));
const taps = (...xs: ['on' | 'off', number][]) => xs.map(([kind, s], i): Observation => ({ id: `x-${i}-${s}`, phone: 'x', role: 'clock', kind, text: '', at: at(s) }));
const data = (o: Partial<DebriefData> = {}): DebriefData => ({ title: 't', scId: 's', startedAt: T0, endedAt: at(200), phases: [], checks: [], events: [], vitals: vitals(), problem: '', goalsMed: [], goalsCrm: [], ...o });

describe('timing with the clock', () => {
  it('start, pauses and share of compressions', () => {
    const t = cprTiming(data({ obs: taps(['on', 20], ['off', 50], ['on', 60], ['off', 80], ['on', 85]) }))!;
    expect(t).toMatchObject({ source: 'clock', onset: at(10), arrestMs: 100_000, firstAt: at(20), delayMs: 10_000, longestMs: 10_000, noFlowMs: 25_000, share: 0.75 });
    expect(t.pauses).toEqual([{ from: at(50), to: at(60) }, { from: at(80), to: at(85) }]);
  });
  it('compressions already running at the onset', () => {
    expect(cprTiming(data({ obs: taps(['on', 5]) }))).toMatchObject({ delayMs: 0, share: 1, pauses: [], noFlowMs: 0 });
  });
  it('a pause at the end lasts until the end of the arrest', () => {
    const t = cprTiming(data({ endedAt: at(100), vitals: vitals(() => false, 100), obs: taps(['on', 10], ['off', 80]) }))!;
    expect(t.pauses).toEqual([{ from: at(80), to: at(100) }]);
  });
  it('hands off after the pulse is back is no pause', () => {
    expect(cprTiming(data({ obs: taps(['on', 10], ['off', 120]) }))).toMatchObject({ pauses: [], share: 1 });
  });
  it('ignores the same tap twice', () => {
    expect(cprTiming(data({ obs: taps(['on', 10], ['on', 12], ['off', 50], ['off', 55], ['on', 60]) }))!.pauses).toEqual([{ from: at(50), to: at(60) }]);
  });
  it('takes the clock that covers more time', () => {
    const b = taps(['on', 15], ['off', 90]).map((o) => ({ ...o, id: `y${o.id}`, phone: 'y' }));
    expect(cprTiming(data({ obs: [...taps(['on', 30], ['off', 40]), ...b] }))!.firstAt).toBe(at(15));
  });
  it('two arrests: the time in between counts neither as pause nor as compressions', () => {
    const v = vitals().map((s) => (s.t >= at(50) && s.t < at(70) ? vs((s.t - T0) / 1000) : s));
    expect(cprTiming(data({ vitals: v, obs: taps(['on', 10], ['off', 50], ['on', 75]) }))).toMatchObject({ arrestMs: 80_000, noFlowMs: 5000, pauses: [{ from: at(70), to: at(75) }] });
  });
});

describe('without the clock', () => {
  const sw = { source: 'switch', firstAt: at(30), delayMs: 20_000, longestMs: 10_000, noFlowMs: 30_000 };
  const v = vitals((s) => s >= 30 && !(s >= 60 && s < 70));
  it('uses the switch of the instructor', () => {
    expect(cprTiming(data({ vitals: v }))).toMatchObject(sw);
    expect(cprTiming(data({ vitals: v, obs: taps(['off', 40], ['off', 60]) }))).toMatchObject(sw);
    expect(cprTiming(data({ vitals: v, obs: taps(['on', 10]), clockOff: true }))).toMatchObject(sw);
  });
  it('no compressions at all', () => {
    expect(cprTiming(data())).toMatchObject({ source: 'switch', firstAt: null, delayMs: 100_000, noFlowMs: 100_000, share: 0, pauses: [] });
  });
  it('is null without cardiac arrest', () => {
    expect(cprTiming(data({ vitals: [vs(0), vs(5)], obs: taps(['on', 1]) }))).toBeNull();
    expect(cprTiming(data({ vitals: [] }))).toBeNull();
  });
});

describe('what the debriefing says', () => {
  const fact = (d: DebriefData, l: string) => facts(d, at(200)).find((f) => f.label === l);
  it('facts name the source', () => {
    const d = data({ obs: taps(['on', 20], ['off', 50], ['on', 60], ['off', 80], ['on', 85]) });
    expect(fact(d, 'HLW begonnen')).toEqual({ label: 'HLW begonnen', value: 'nach 0:10', hint: 'von Hand gestoppt' });
    expect(fact(d, 'HLW-Pausen')).toEqual({ label: 'HLW-Pausen', value: '2', hint: 'längste 0:10 · von Hand gestoppt' });
    expect(fact(d, 'HLW-Anteil')).toEqual({ label: 'HLW-Anteil', value: '75 %', hint: 'Ziel > 80 % · von Hand gestoppt' });
    expect(fact(d, 'Ohne Puls')).toEqual({ label: 'Ohne Puls', value: '1:40' });
    expect(fact({ ...d, clockOff: true }, 'HLW begonnen')).toEqual({ label: 'HLW begonnen', value: 'keine HLW', hint: 'laut Instruktor-Schalter' });
  });
  it('a forgotten switch no longer accuses the team when the clock ran', () => {
    const d = data({ obs: taps(['on', 12]) });
    expect(topics(d, 0).map((t) => t.title)).toContain('Kaum Unterbrechungen der Kompressionen');
    expect(topics(d, 0).find((t) => t.title.startsWith('Kaum'))!.see).toContain('von Hand gestoppt');
    expect(topics(d, 0).map((t) => t.title)).not.toContain('Keine Thoraxkompressionen');
    expect(sceneSuggestions(d).map((s) => s.key)).not.toContain('cpr:none');
    // clock discarded: facts, topics and scenes follow the switch again
    const off = { ...d, clockOff: true };
    expect(topics(off, 0).find((t) => t.title === 'Keine Thoraxkompressionen')!.see).toContain('laut Instruktor-Schalter');
    expect(sceneSuggestions(off).map((s) => s.key)).toContain('cpr:none');
  });
});

describe('vital samples', () => {
  const last = vs(10);
  it('are taken at once when pulse, rhythm or CPR change', () => {
    expect(vitalDue(last, { ...last, cpr: true }, at(11), 5000)).toBe(true);
    expect(vitalDue(last, { ...last, pulse: false }, at(11), 5000)).toBe(true);
    expect(vitalDue(last, { ...last, rhythm: 'VF' }, at(11), 5000)).toBe(true);
    expect(vitalDue(last, last, at(11), 5000)).toBe(false);
    expect(vitalDue(last, last, at(15), 5000)).toBe(true);
    expect(vitalDue(undefined, last, at(0), 5000)).toBe(true);
  });
});
