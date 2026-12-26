import { describe, expect, it } from 'vitest';
import { full } from '../src/instructorModel';
import { measures, phaseText, SEEN_SHORT, ticking, ways } from '../src/runModel';
import { BUILTIN, ScenarioRun, seenByDevice, type Obs, type Scenario } from '../src/scenarioModel';

const obs = (now: number): Obs => ({ now, patient: full({}), sensors: { ecg4: false, ecg6: false, spo2: false, co2: false, padsContact: false }, pacer: { on: false, ma: 0 }, events: [] });
const sc = (o: Partial<Scenario>): Scenario => ({ v: 1, id: 's', name: 'S', category: 'X', briefing: '', info: '', goals: [], sensorsOff: true, phases: [], ...o });
const ph = (id: string, checks: string[], next: Scenario['phases'][0]['next']): Scenario['phases'][0] => ({ id, name: id.toUpperCase(), p: {}, durS: 0, note: '', checks: checks.map((text) => ({ text })), next });

describe('exercise screen', () => {
  it('takes findings out of the reading text', () => {
    expect(phaseText('blass, GCS 15 · BZ 104 mg/dl. klagt über Druck')).toEqual({ text: 'Blass, klagt über Druck', facts: ['GCS 15', 'BZ 104 mg/dl'] });
  });
  it('has a short name for everything the monitor recognises', () => {
    const autos = new Set(BUILTIN.flatMap((s) => s.phases.flatMap((p) => p.checks)).filter(seenByDevice).map((c) => c.auto!));
    for (const a of autos) expect(SEEN_SHORT[a], a).toBeTruthy();
  });
  it('keeps every measure reachable in all delivered scenarios', () => {
    for (const s of BUILTIN) {
      const r = new ScenarioRun(s, 0, undefined, ['NFS', 'NKA', 'NKV']);
      for (const p of s.phases) {
        r.goto(p.id, 1, 'x');
        const m = measures(r);
        expect(m.own.length + m.device.length).toBe(r.items(p).length);
        expect(m.own.length + m.late.length).toBeLessThanOrEqual(Math.max(10, m.own.length));
      }
    }
  });
  it('is orange only when one way is left and nothing is open', () => {
    const r = new ScenarioRun(sc({ phases: [ph('a', ['x'], [{ kind: 'manual', to: 'b', label: 'Hilfe kommt' }]), ph('b', [], [{ kind: 'manual', to: 'end' }])] }), 0);
    expect(ways(r, obs(1000))[0]).toMatchObject({ label: 'Hilfe kommt', sub: 'dann: B', hot: false });
    r.toggle(0, 1000);
    expect(ways(r, obs(1000))[0].hot).toBe(true);
  });
  it('says when a phase goes on by itself', () => {
    const r = new ScenarioRun(sc({ phases: [ph('a', [], [{ kind: 'time', s: 90, to: 'b' }]), ph('b', [], [])] }), 0);
    expect(ways(r, obs(30_000))[0]).toMatchObject({ label: 'B', sub: 'von selbst in 1:00', hot: false });
    expect(ticking(r, obs(30_000))).toEqual({ left: 60_000, name: 'B' });
    r.hold(true, 30_000);
    expect(ways(r, obs(50_000))[0].sub).toBe('Automatik angehalten');
  });
  it('keeps a late measure in its place after ticking it', () => {
    const r = new ScenarioRun(sc({ phases: [ph('a', ['x', 'y'], []), ph('b', ['z'], [])] }), 0);
    r.goto('b', 1000, 'x');
    r.toggle(0, 2000, 'a');
    expect(measures(r).late.map((x) => x.c.text)).toEqual(['x', 'y']);
  });
});
