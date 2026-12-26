/**
 * The running exercise, without any DOM: scenario from the preparation to the end, phases sent to the device, measures,
 * doses with their effect, taking back a step, vitals for the debriefing. Rules in scenarioModel.ts, views in runView.ts.
 */
import type { Sensors } from '@resqsim/sim-core';
import type { Command, Snapshot } from '@resqsim/web-shared/control';
import { vitalDue } from './cprTiming';
import { fromExercise, fromRun, type DebriefData, type VitalSample } from './debriefModel';
import { Doses, type Dose } from './doseModel';
import { briefNote, bzOf, doseOf, drugOf, DRUG_LABEL, onlyOnce } from './drugModel';
import { full, type Draft, type EventStore, type FeedItem, type P } from './instructorModel';
import {
  drugOfMarker, normTeam, obsFrom, phaseShockOutcome, sanitizeScenario, ScenarioRun, teamText, triggerText,
  type Check, type Item, type Level, type Obs, type Phase, type RunState, type Scenario,
} from './scenarioModel';

export interface RunCtx {
  refreshers: (() => void)[];
  /** start of the scenario clock (device time ms), null before it ran: a free exercise counts from there */
  clockStart(): number | null;
  /** the scenario sent a state to the device (phase, drug effect) */
  noteSent(what: string): void;
  refresh(): void;
  toast(msg: string): void;
  /** message in the foot; `undo` takes the step back */
  say(text: string, undo?: () => void): void;
  confirmDo(title: string, text: string, label: string, fn: () => void): void;
  closeModal(): void;
  online(): boolean;
  snap(): Snapshot | null;
  send(c: Command): void;
  tNow(): number;
  store: EventStore;
  draft: Draft;
  /** new exercise: reset the device, clear draft, journal and clock */
  newExercise(): void;
  startClock(): void;
  stopClock(): void;
  saveSession(): void;
  setActive(name: string): void;
  /** a measure ticked or taken back by hand: do the same at the device (sensor, CPR, emergency doctor) */
  linkCheck(c: Check, on: boolean): void;
}
export type Stage = 'none' | 'prep' | 'run' | 'check' | 'ended';
export interface Prep { sc: Scenario; sensorsOff: boolean; team: Level[] }

const RUN_KEY = 'resqsim.instructor.run';
/** ids of the scenarios started last (kept after a restart, like the own scenarios) */
const RECENT_KEY = 'resqsim.instructor.recentScenarios';
const RECENT_MAX = 5;
const PREP_KEY = 'resqsim.instructor.prep';
/** vitals of the running scenario and data of the one left last (for the debriefing) */
const VITALS_KEY = 'resqsim.instructor.vitals';
const LAST_KEY = 'resqsim.instructor.lastRun';
const VITAL_MS = 5000;
const SENSORS_OFF: Partial<Sensors> = { ecg4: false, ecg6: false, spo2: false, co2: false, nibdCuff: false, padsContact: false, temp1: false, temp2: false, cprSensor: false, electrodesOff: [], electrodesPoor: [] };

const load = (key: string): unknown => { try { return JSON.parse(localStorage.getItem(key) ?? 'null') as unknown; } catch { return null; } };
const copy = <T>(x: T): T => JSON.parse(JSON.stringify(x)) as T;

export function initRun(ctx: RunCtx) {
  const store = (key: string, v: unknown) => {
    try { if (v === null) localStorage.removeItem(key); else localStorage.setItem(key, JSON.stringify(v)); } catch { /* storage full */ }
  };
  let run: ScenarioRun | null = null;
  /** after the end: the open measures have been gone through, the debriefing is on */
  let reviewed = false;
  /** the phase could not be sent (device not connected): done at the next contact */
  let pendingApply = false;
  let lastObs: Obs | null = null;
  const persistRun = () => store(RUN_KEY, run ? { sc: run.sc, st: run.st, reviewed } : null);
  {
    const o = load(RUN_KEY) as { sc?: unknown; st?: RunState; reviewed?: unknown } | null;
    const sc = o ? sanitizeScenario(o.sc) : null;
    const st = o?.st;
    const num = (x: unknown) => (typeof x === 'number' ? x : undefined);
    if (sc && st && num(st.phaseAt) !== undefined && num(st.startedAt) !== undefined && Array.isArray(st.path) && st.checks && typeof st.checks === 'object' && sc.phases.some((p) => p.id === st.phase)) {
      run = new ScenarioRun(sc, st.startedAt, { ...st, endedAt: num(st.endedAt) ?? null, heldAt: num(st.heldAt), heldMs: num(st.heldMs), answers: st.answers && typeof st.answers === 'object' ? st.answers : undefined });
      reviewed = o!.reviewed === true;
    }
  }
  let recent: string[] = [];
  { const l = load(RECENT_KEY); if (Array.isArray(l)) recent = l.filter((x): x is string => typeof x === 'string').slice(0, RECENT_MAX); }

  // ───────── doses: ticked measure, marker or event key at the device; also in a free exercise ─────────
  const doses = new Doses({
    now: ctx.tNow,
    base: () => ctx.draft.base,
    alive: () => !run?.ended && ctx.online(),
    // blood sugar of the current phase (note „BZ … mg/dl“), for the effect of glucose
    bz: () => (run ? bzOf(run.phase.note) : null),
    send(p, durS, what) {
      ctx.send({ t: 'trend', p, durS });
      ctx.noteSent(`Wirkung ${what}`);
      ctx.draft.sent(p, ctx.tNow());
      ctx.refresh();
    },
    noted: (what, note) => ctx.store.instr(ctx.tNow(), `Wirkung ${what}: ${note}`),
  });
  /** dose given by ticking a measure (check key) or by a marker (feed key), to take it back with it */
  const doseBy = new Map<string, Dose>();
  const seen = new Set<string>();
  let looked = false;
  function handleDrugs(items: readonly FeedItem[]) {
    for (const e of items) {
      if (seen.has(e.key)) continue;
      const drug = e.type === 'device.event' && e.k ? run?.doseAt(e.k) ?? drugOf(e.k) : e.type === 'marker' ? drugOfMarker(e) : null;
      // a marker gets its drug afterwards: look at it again until then
      if (looked && !drug && e.type === 'marker') continue;
      seen.add(e.key);
      // first look (page reloaded during the exercise): nothing to catch up; no effect after the end
      if (!looked || !drug || run?.ended || (run && e.at < run.st.startedAt)) continue;
      const d = doses.give(drug, e.at);
      if (d) { doseBy.set(e.key, d); ctx.say(`${DRUG_LABEL[d.drug]}: ${briefNote(d.note)}`); }
    }
    looked = true;
  }
  /** a marker was given another meaning: take back the dose it stood for */
  function dropDose(key: string) {
    const d = doseBy.get(key);
    if (d) doses.cancel(d);
    doseBy.delete(key);
    seen.delete(key);
  }

  // ───────── data for the debriefing ─────────
  let vitals: VitalSample[] = [];
  { const l = load(VITALS_KEY); if (run && Array.isArray(l)) vitals = (l as VitalSample[]).filter((v) => v && typeof v.t === 'number' && v.t >= run!.st.startedAt - 1000).slice(-2000); }
  let lastData: DebriefData | null = null;
  {
    const o = load(LAST_KEY) as DebriefData | null;
    if (o && typeof o.title === 'string' && typeof o.startedAt === 'number' && [o.events, o.phases, o.checks, o.vitals].every(Array.isArray)) lastData = o;
  }
  /** before a scenario disappears: keep its data for the debriefing */
  function keepForDebrief() {
    if (!run) return;
    const now = ctx.tNow();
    lastData = fromRun(run, ctx.store.list(), vitals, now);
    lastData.endedAt ??= now;
    store(LAST_KEY, lastData);
  }
  // state of the simulation: in a scenario until its end, in a free exercise while the device is on
  ctx.refreshers.push(() => {
    if (run?.ended) return;
    const s = ctx.snap();
    if (!s || !ctx.online() || (!run && s.display.power === 'off')) return;
    const now = ctx.tNow();
    const p = s.patient;
    if (!vitalDue(vitals[vitals.length - 1], { pulse: p.pulse, rhythm: p.rhythm, cpr: !!p.cpr }, now, VITAL_MS)) return;
    vitals.push({ t: now, hr: p.hr, sys: p.sys, dia: p.dia, spo2: p.spo2, etco2: p.etco2, rr: p.rr, pulse: p.pulse, cpr: !!p.cpr, rhythm: p.rhythm });
    if (vitals.length > 2000) vitals.shift();
    store(VITALS_KEY, vitals);
  });

  // ───────── preparation: scenario chosen, participants are briefed; the device stays as it is until the start ─────────
  let prep: Prep | null = null;
  const persistPrep = () => store(PREP_KEY, prep);
  {
    const o = load(PREP_KEY) as { sc?: unknown; sensorsOff?: unknown; team?: unknown } | null;
    const sc = o ? sanitizeScenario(o.sc) : null;
    if (sc) prep = { sc, sensorsOff: o!.sensorsOff !== false, team: normTeam(Array.isArray(o!.team) ? o!.team : []) };
  }

  // ───────── course ─────────
  const changed = () => { persistRun(); ctx.saveSession(); ctx.refresh(); };
  function applyState(ph: Phase, target: P, durS: number, what: string) {
    if (!run) return;
    ctx.send({ t: 'shockOutcome', v: phaseShockOutcome(run.sc, ph) });
    ctx.send({ t: 'trend', p: target, durS });
    ctx.noteSent(what);
    ctx.draft.clear();
    ctx.draft.sent(target, ctx.tNow());
    ctx.setActive(ph.name);
  }
  function applyPhase(ph: Phase, first = false) {
    if (!run) return;
    if (!ctx.online()) { pendingApply = true; ctx.toast('Kein Monitor verbunden. Die Phase wird gesendet, sobald er da ist.'); return; }
    pendingApply = false;
    // starts from the target state of the device (running transitions thought through), not from a value in between
    applyState(ph, run.target(first ? full({}) : ctx.draft.base, ph), ph.durS, `Szenario: ${ph.name}`);
  }
  /** give the reaction to a shock back to the device (default: rhythm stays), only if the scenario had set one */
  function releaseShockOutcome() {
    if (run && run.sc.phases.some((p) => phaseShockOutcome(run!.sc, p)) && ctx.online()) ctx.send({ t: 'shockOutcome', v: null });
  }
  function advance(to: string, via: string) {
    if (!run || run.ended) return;
    const at = ctx.tNow();
    const cur = run;
    const before = cur.save(), patient = { ...ctx.draft.base }, from = cur.phase;
    doses.newPhase();
    const ph = cur.goto(to, at, via);
    if (ph) {
      ctx.store.instr(at, `Szenario: Phase ${cur.index + 1} – ${ph.name} (${via})`);
      applyPhase(ph);
    } else {
      ctx.store.instr(at, `Szenario beendet (${via})`);
      ctx.stopClock();
      // the reaction to a shock of the last phase must not last beyond the scenario
      releaseShockOutcome();
      reviewed = !cur.asked().length && !ctx.store.openMarks().length;
    }
    ctx.say(ph ? `Jetzt: ${ph.name}` : 'Szenario beendet', () => {
      if (run !== cur) return;
      const ended = cur.ended;
      const now = ctx.tNow();
      doses.newPhase();
      cur.restore(before, now);
      ctx.store.instr(now, ended ? 'Szenario: Ende zurückgenommen' : `Szenario: zurück zu Phase ${cur.index + 1} – ${from.name}`);
      if (ended) { reviewed = false; ctx.startClock(); }
      if (ctx.online()) applyState(from, patient, 0, `Szenario: ${from.name}`);
      else pendingApply = true;
      ctx.say(`Zurück in: ${from.name}`);
      changed();
    });
    changed();
  }
  function evaluate() {
    if (!run || run.ended || !lastObs) return;
    const before = JSON.stringify(run.st.checks);
    const t = run.observe({ ...lastObs, events: ctx.store.list(), now: ctx.tNow() });
    if (t) advance(t.to, triggerText(t));
    else if (JSON.stringify(run.st.checks) !== before) { persistRun(); ctx.refresh(); }
  }
  /** tick a measure or take it back; a ticked dose is a given dose */
  function tick(x: Item) {
    if (!run || run.ended) return;
    const cur = run;
    const key = cur.checkKey(x.i, x.phase);
    const at = ctx.tNow();
    const set = (on: boolean) => {
      if (cur !== run || cur.ended || cur.isDone(x) === on) return;
      cur.toggle(x.i, ctx.tNow(), x.phase);
      ctx.linkCheck(x.c, on);
      if (!on) { const d = doseBy.get(key); if (d) { doses.cancel(d); doseBy.delete(key); } }
      changed();
    };
    if (cur.isDone(x)) { set(false); return; }
    set(true);
    const drug = doseOf(x.c.text);
    const d = drug ? doses.give(drug, at, onlyOnce(x.c.text)) : null;
    if (d) {
      doseBy.set(key, d);
      ctx.say(`${DRUG_LABEL[d.drug]}: ${briefNote(d.note)}`, () => { set(false); ctx.say(`${DRUG_LABEL[d.drug]} zurückgenommen`); });
    }
    evaluate();
  }
  function start(p: Prep): boolean {
    if (!ctx.online()) { ctx.toast('Kein Monitor verbunden'); return false; }
    ctx.newExercise();
    if (p.sensorsOff) ctx.send({ t: 'sensors', p: SENSORS_OFF });
    const at = ctx.tNow();
    run = new ScenarioRun(copy(p.sc), at, undefined, p.team);
    run.settle(at);
    reviewed = false;
    recent = [p.sc.id, ...recent.filter((x) => x !== p.sc.id)].slice(0, RECENT_MAX);
    store(RECENT_KEY, recent);
    doses.reset(); doseBy.clear();
    vitals = [];
    store(VITALS_KEY, vitals);
    prep = null;
    persistPrep();
    ctx.store.instr(at, `Szenario gestartet: ${p.sc.name} · Niveau ${teamText(run.team)}${p.sensorsOff ? ' (Sensoren abgenommen)' : ''}`);
    ctx.store.instr(at + 1, `Szenario: Phase 1 – ${run.phase.name}`);
    applyPhase(run.phase, true);
    ctx.startClock();
    changed();
    return true;
  }
  /** choose a scenario; a running one ends after a question */
  function prepare(sc: Scenario) {
    const go = () => {
      if (run && !run.ended) releaseShockOutcome();
      keepForDebrief();
      doses.reset(); doseBy.clear();
      run = null;
      persistRun();
      prep = { sc: copy(sc), sensorsOff: sc.sensorsOff, team: [] };
      persistPrep();
      ctx.closeModal();
      ctx.refresh();
    };
    if (run && !run.ended) ctx.confirmDo('Laufendes Szenario beenden?', `„${run.sc.name}“ läuft noch. Wenn Sie „${sc.name}“ wählen, endet es. Der Patient am Monitor bleibt, bis Sie das neue Szenario starten.`, 'Beenden und wählen', () => setTimeout(go, 0));
    else go();
  }
  /** highest event number of the device: when it falls, the simulator was restarted (page reloaded) */
  let lastSeq = -1;
  function onSnapshot(s: Snapshot) {
    const seq = s.events?.length ? Math.max(...s.events.map((e) => e.id)) : 0;
    const restarted = lastSeq > 0 && seq < lastSeq;
    lastSeq = seq;
    if (!run) { handleDrugs(ctx.store.list()); return; }
    if (run.ended) return;
    if (restarted) {
      // a restarted device has the normal patient: restore the current phase
      ctx.toast('Monitor neu gestartet, aktuelle Phase erneut gesendet');
      ctx.store.instr(ctx.tNow(), `Szenario: Monitor neu gestartet, Phase ${run.index + 1} erneut gesendet`);
      applyPhase(run.phase, !!run.phase.reset);
    }
    if (pendingApply && ctx.online()) applyPhase(run.phase);
    handleDrugs(ctx.store.list());
    lastObs = obsFrom(s, ctx.store.list(), s.now);
    evaluate();
  }
  const obsNow = (): Obs => (lastObs ? { ...lastObs, now: ctx.tNow() }
    : { now: ctx.tNow(), patient: ctx.draft.base, sensors: { ecg4: false, ecg6: false, spo2: false, co2: false, padsContact: false }, pacer: { on: false, ma: 0 }, events: [] });

  return {
    /** for the views and tests */
    get run() { return run; },
    get prep() { return prep; },
    stage: (): Stage => (run ? (run.ended ? (reviewed ? 'ended' : 'check') : 'run') : prep ? 'prep' : 'none'),
    recent: () => recent,
    prepare,
    setPrep(p: Partial<Prep>) { if (prep) { Object.assign(prep, p); persistPrep(); ctx.refresh(); } },
    unprepare() { prep = null; persistPrep(); ctx.refresh(); },
    start,
    advance,
    tick,
    evaluate,
    obsNow,
    onSnapshot,
    /** markers just got a meaning: give the dose and look for a way on without waiting for the device */
    marked() { handleDrugs(ctx.store.list()); evaluate(); ctx.refresh(); },
    dropDose,
    /** the end was too early: the last phase goes on, the patient stays as they are */
    resume() {
      if (!run?.ended) return;
      const now = ctx.tNow();
      const st = JSON.parse(run.save()) as RunState;
      st.endedAt = null;
      st.path = st.path.filter((p) => p.phase !== 'end');
      run.restore(JSON.stringify(st), now);
      reviewed = false;
      ctx.store.instr(now, 'Szenario: Ende zurückgenommen');
      ctx.startClock();
      changed();
    },
    hold(on: boolean) {
      if (!run) return;
      const at = ctx.tNow();
      run.hold(on, at);
      ctx.store.instr(at, on ? 'Szenario: Zeitautomatik angehalten' : 'Szenario: Zeitautomatik läuft wieder');
      changed();
    },
    answer(phase: string, i: number, a: 'done' | 'missed' | null) { run?.answer(phase, i, a); changed(); },
    /** the open measures have been gone through (also later: back to them) */
    review(done: boolean) { reviewed = done; changed(); },
    /** running or ended scenario, else the one left last, else the free exercise */
    debriefData: (): DebriefData | null => {
      if (run) return fromRun(run, ctx.store.list(), vitals, ctx.tNow());
      if (lastData) return lastData;
      const st = ctx.clockStart();
      return st === null ? null : fromExercise(ctx.store.list(), st, ctx.tNow(), vitals);
    },
    /** a free exercise begins: the scenario before it is no longer what the debriefing is about */
    forgetLast() { lastData = null; store(LAST_KEY, null); },
    debriefStart: (): number | null => run?.st.startedAt ?? lastData?.startedAt ?? null,
    summary: () => (run ? { title: run.sc.name, lines: run.summary(), score: run.score() } : null),
    /** exercise closed: drop scenario, preparation and data (the caller resets the device) */
    reset() {
      if (run && !run.ended) releaseShockOutcome();
      doses.reset(); doseBy.clear();
      run = null; prep = null; lastData = null; vitals = []; pendingApply = false; reviewed = false;
      persistRun(); persistPrep();
      store(VITALS_KEY, vitals);
      store(LAST_KEY, null);
      ctx.refresh();
    },
  };
}
export type Run = ReturnType<typeof initRun>;
