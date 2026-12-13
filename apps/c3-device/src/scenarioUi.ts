/**
 * Szenariotraining im Instruktor: Bibliothek (mitgeliefert + eigene, Import/Export), Vorschau/Start, geführter Ablauf
 * (Phase, Hinweise, erwartete Maßnahmen, Auslöser) und Editor. Logik in scenarioModel.ts.
 */
import { DEFAULT_PATIENT, normalizePatient, RHYTHMS, rhythmDef, type PatientState as P, type RhythmId, type Sensors } from '@resqsim/sim-core';
import type { Command, Snapshot } from './control';
import { btn, h, setCls, setText } from './dom';
import { diffState, Draft, EventStore, fmt, full, mmss, NumKey, Preset, SPEC } from './instructorModel';
import {
  AUTO_LABEL, BRIEFING_RULES, BUILTIN, checkScenario, DEFAULT_TEAM, copyScenario, emptyPhase, emptyScenario, EVENT_KINDS, exportScenarios, importScenarios, loadScenarios, newId,
  obsFrom, phaseShockOutcome, sanitizeScenario, saveScenarios, SCENARIO_KEY, SCRIPT_FIELDS, ScenarioRun, TRIGGER_LABEL, triggerProgress, triggerText,
  type Auto, type Check, type Issue, type Obs, type Phase, type RunState, type Scenario, type Trigger, type TriggerKind,
} from './scenarioModel';
import { fromExercise, fromRun, OBSERVERS, type DebriefData, type VitalSample } from './debriefModel';

type Action = [string, string, () => boolean | void];
export interface ScenarioCtx {
  refreshers: (() => void)[];
  refresh(): void;
  toast(msg: string): void;
  openModal(title: string, body: (Node | string)[], actions: Action[], cls?: string): HTMLElement;
  closeModal(): void;
  confirmDo(title: string, text: string, label: string, fn: () => void): void;
  online(): boolean;
  snap(): Snapshot | null;
  send(c: Command): void;
  tNow(): number;
  store: EventStore;
  draft: Draft;
  presets(): Preset[];
  /** neue Übung: Gerät zurücksetzen, Entwurf, Verlauf, Uhr leeren */
  newExercise(): void;
  startClock(): void;
  saveSession(): void;
  setActive(name: string): void;
  /** Ablauf zeigen (links; am Handy: Ansicht wechseln) */
  showRun(): void;
  /** Reiter „Szenarien“ in der Mitte zeigen */
  showScenTab(): void;
  /** Reiter „Debriefing“ */
  showDebrief(): void;
  /** Übung abschließen (mit Rückfrage): alles in den Ausgangszustand, zurück zum Start */
  finish(): void;
  /** HLW-Taste für den Kopf des Ablaufs (Reanimation ohne Reiterwechsel) */
  hlwBtn?: HTMLElement;
  download(b: Blob, name: string): void;
  exportProtocol(): void;
}

const RUN_KEY = 'resqsim.instructor.run';
/** ausgewähltes, noch nicht gestartetes Szenario (Briefing, Einsatzmeldung) */
const PREP_KEY = 'resqsim.instructor.prep';
/** Vitalverlauf des laufenden Szenarios und Daten des zuletzt verlassenen (für das Debriefing) */
const VITALS_KEY = 'resqsim.instructor.vitals';
const LAST_KEY = 'resqsim.instructor.lastRun';
const VITAL_MS = 5000;
const SENSORS_OFF: Partial<Sensors> = { ecg4: false, ecg6: false, spo2: false, co2: false, nibdCuff: false, padsContact: false, temp1: false, temp2: false, cprSensor: false, electrodesOff: [], electrodesPoor: [] };
const SCRIPT_HINT: Record<keyof NonNullable<Scenario['script']>, string> = {
  crew: 'z. B. 1 NFS, 2 RS, 1 Rollenspieler:in',
  plenum: 'Worum es geht und worauf das Plenum achten soll – darf mehr verraten als das Briefing',
  roleplay: 'Aufenthaltsort, Verhalten, Text der Rollenspieler',
  codeword: 'z. B. „Biene“: gibt zusätzlich eine Allergie an',
  patient: 'Antworten auf Nachfrage (Anamnese)',
  props: 'Requisiten, Raum, Vorbereitung des Simulators',
  saverScenario: 'Wendung, wenn das Szenario zu leicht läuft',
  saverLife: 'Hilfe zum positiven Abschluss, wenn es zu schwer wird',
};
const fileName = (s: string) => s.normalize('NFKD').replace(/[^\w-]+/g, '_').replace(/_+/g, '_').slice(0, 40) || 'szenario';
/** kurze Zusammenfassung eines Zustands: „VF · etCO₂ 14“, „SR 94 · RR 152/94 · SpO₂ 95 %“ */
export function stateLine(st: P): string {
  const r = rhythmDef(st.rhythm);
  const parts = [`${r.label}${r.organized && st.rhythm !== 'ASY' ? ` ${st.hr}/min` : ''}`];
  if (!st.pulse || !r.organized) parts.push('kein Puls');
  else parts.push(`RR ${st.sys}/${st.dia}`, `SpO₂ ${st.spo2} %`);
  parts.push(`etCO₂ ${st.etco2}`, `AF ${st.rr}`);
  if (st.cpr) parts.push('HLW');
  if (Math.abs(st.temp1 - DEFAULT_PATIENT.temp1) > 0.05) parts.push(`${fmt('temp1', st.temp1)} °C`);
  if (st.stElevationMv) parts.push(`ST ${fmt('stElevationMv', st.stElevationMv)} mV`);
  return parts.join(' · ');
}

export function initScenarios(ctx: ScenarioCtx) {
  let own = loadScenarios(localStorage.getItem(SCENARIO_KEY));
  const all = () => [...BUILTIN, ...own];
  const persistOwn = () => { try { localStorage.setItem(SCENARIO_KEY, saveScenarios(own)); } catch { ctx.toast('Speicher voll – Szenario nicht gespeichert'); } };
  let run: ScenarioRun | null = null;
  /** Phase konnte nicht gesendet werden (Gerät nicht verbunden): beim nächsten Kontakt nachholen */
  let pendingApply = false;
  let lastObs: Obs | null = null;
  const persistRun = () => {
    try {
      if (run) localStorage.setItem(RUN_KEY, JSON.stringify({ sc: run.sc, st: run.st }));
      else localStorage.removeItem(RUN_KEY);
    } catch { /* Speicher voll */ }
  };
  try {
    const o = JSON.parse(localStorage.getItem(RUN_KEY) ?? 'null') as { sc?: unknown; st?: RunState } | null;
    const sc = o ? sanitizeScenario(o.sc) : null;
    if (sc && o?.st && typeof o.st.phaseAt === 'number' && typeof o.st.startedAt === 'number' && Array.isArray(o.st.path) && o.st.checks && typeof o.st.checks === 'object') {
      run = new ScenarioRun(sc, o.st.startedAt, { ...o.st, endedAt: typeof o.st.endedAt === 'number' ? o.st.endedAt : null });
      if (!sc.phases.some((p) => p.id === run!.st.phase)) run = null;
    }
  } catch { run = null; }
  // ───────── Daten für das Debriefing ─────────
  let vitals: VitalSample[] = [];
  try {
    const l = JSON.parse(localStorage.getItem(VITALS_KEY) ?? '[]') as VitalSample[];
    if (run && Array.isArray(l)) vitals = l.filter((v) => v && typeof v.t === 'number' && v.t >= run!.st.startedAt - 1000).slice(-2000);
  } catch { vitals = []; }
  const persistVitals = () => { try { localStorage.setItem(VITALS_KEY, JSON.stringify(vitals)); } catch { /* Speicher voll */ } };
  let lastData: DebriefData | null = null;
  try {
    const o = JSON.parse(localStorage.getItem(LAST_KEY) ?? 'null') as DebriefData | null;
    if (o && typeof o.title === 'string' && typeof o.startedAt === 'number' && Array.isArray(o.events) && Array.isArray(o.phases) && Array.isArray(o.checks) && Array.isArray(o.vitals)) lastData = o;
  } catch { lastData = null; }
  /** bevor ein Szenario aus dem Ablauf verschwindet: Daten für das Debriefing aufbewahren */
  function keepForDebrief() {
    if (!run) return;
    const now = ctx.tNow();
    lastData = fromRun(run, ctx.store.list(), vitals, now);
    if (lastData.endedAt === null) lastData.endedAt = now;
    try { localStorage.setItem(LAST_KEY, JSON.stringify(lastData)); } catch { /* Speicher voll */ }
  }
  // Vitalwerte während des Szenarios mitschreiben (Zustand der Simulation)
  ctx.refreshers.push(() => {
    if (!run || run.ended) return;
    const s = ctx.snap();
    if (!s || !ctx.online()) return;
    const now = ctx.tNow();
    if (vitals.length && now - vitals[vitals.length - 1].t < VITAL_MS) return;
    const p = s.patient;
    vitals.push({ t: now, hr: p.hr, sys: p.sys, dia: p.dia, spo2: p.spo2, etco2: p.etco2, rr: p.rr, pulse: p.pulse, cpr: !!p.cpr, rhythm: p.rhythm });
    if (vitals.length > 2000) vitals.shift();
    persistVitals();
  });

  /** Vorbereitung: Szenario gewählt, Teilnehmer werden gebrieft; das Gerät bleibt bis zum Start unverändert */
  let prep: { sc: Scenario; sensorsOff: boolean; step: 0 | 1 } | null = null;
  const persistPrep = () => {
    try {
      if (prep) localStorage.setItem(PREP_KEY, JSON.stringify(prep));
      else localStorage.removeItem(PREP_KEY);
    } catch { /* Speicher voll */ }
  };
  try {
    const o = JSON.parse(localStorage.getItem(PREP_KEY) ?? 'null') as { sc?: unknown; sensorsOff?: unknown; step?: unknown } | null;
    const sc = o ? sanitizeScenario(o.sc) : null;
    if (sc) prep = { sc, sensorsOff: o!.sensorsOff !== false, step: o!.step === 1 ? 1 : 0 };
  } catch { prep = null; }

  // ───────── Ablauf ─────────
  function applyPhase(ph: Phase, first = false) {
    if (!run) return;
    if (!ctx.online()) { pendingApply = true; ctx.toast('Kein Gerät verbunden – Phase wird gesendet, sobald es da ist'); return; }
    pendingApply = false;
    // Bezug: Zielzustand des Geräts (laufende Übergänge zu Ende gedacht), nicht ein Zwischenwert
    const cur = first ? full({}) : ctx.draft.base;
    const target = run.target(cur, ph);
    ctx.send({ t: 'shockOutcome', v: phaseShockOutcome(run.sc, ph) });
    ctx.send({ t: 'trend', p: target, durS: ph.durS });
    ctx.draft.clear();
    ctx.draft.sent(target, ctx.tNow());
    ctx.setActive(ph.name);
  }
  /** Schockreaktion an das Gerät zurückgeben (Standard: Rhythmus bleibt) – nur wenn das Szenario eine gesetzt hatte */
  function releaseShockOutcome() {
    if (run && run.sc.phases.some((p) => phaseShockOutcome(run!.sc, p)) && ctx.online()) ctx.send({ t: 'shockOutcome', v: null });
  }
  function advance(to: string, via: string) {
    if (!run || run.ended) return;
    const at = ctx.tNow();
    const ph = run.goto(to, at, via);
    if (ph) {
      ctx.store.instr(at, `Szenario: Phase ${run.index + 1} – ${ph.name} (${via})`);
      applyPhase(ph);
      ctx.toast(`Phase ${run.index + 1}: ${ph.name}`);
    } else {
      ctx.store.instr(at, `Szenario beendet (${via})`);
      // Schockreaktion der letzten Phase gilt nach dem Szenario nicht weiter (sonst bekäme freies Üben z. B. ROSC
      // beim nächsten Schock, ohne dass der Instruktor das gewählt hat)
      releaseShockOutcome();
      ctx.toast('Szenario beendet · Debriefing');
      // Ablauf: nach dem Szenario folgt das Debriefing
      ctx.showDebrief();
    }
    persistRun();
    ctx.saveSession();
    ctx.refresh();
  }
  function start(sc: Scenario, sensorsOff: boolean) {
    if (!ctx.online()) { ctx.toast('Kein Gerät verbunden'); return false; }
    ctx.newExercise();
    if (sensorsOff) ctx.send({ t: 'sensors', p: SENSORS_OFF });
    const at = ctx.tNow();
    run = new ScenarioRun(JSON.parse(JSON.stringify(sc)) as Scenario, at);
    vitals = [];
    persistVitals();
    prep = null;
    persistPrep();
    ctx.store.instr(at, `Szenario gestartet: ${sc.name}${sensorsOff ? ' (Sensoren abgenommen)' : ''}`);
    ctx.store.instr(at + 1, `Szenario: Phase 1 – ${run.phase.name}`);
    applyPhase(run.phase, true);
    ctx.startClock();
    persistRun();
    ctx.saveSession();
    rebuildKey = '';
    ctx.closeModal();
    ctx.showRun();
    ctx.refresh();
    return true;
  }
  /** Sprung des Instruktors in eine Phase (Zeitstrahl, Phasenkarten links) – mit Rückfrage */
  function jumpTo(id: string) {
    if (!run || run.ended || id === run.st.phase) return;
    const i = run.sc.phases.findIndex((p) => p.id === id);
    const p = run.sc.phases[i];
    if (!p) return;
    ctx.confirmDo(`Zu Phase ${i + 1} springen?`, `„${p.name}“: ${stateLine(normalizePatient(full(p.p)))}. Der Zustand wird an das Gerät gesendet.`, 'Springen', () => advance(p.id, 'Sprung (Instruktor)'));
  }
  /** Szenario auswählen: Ablauf zeigt Briefing und Einsatzmeldung, gestartet wird dort */
  function prepare(sc: Scenario) {
    const go = () => {
      if (run && !run.ended) releaseShockOutcome();
      keepForDebrief();
      run = null;
      persistRun();
      prep = { sc: JSON.parse(JSON.stringify(sc)) as Scenario, sensorsOff: sc.sensorsOff, step: 0 };
      persistPrep();
      rebuildKey = '';
      ctx.refresh();
      openPrep();
    };
    if (run && !run.ended) ctx.confirmDo('Laufendes Szenario beenden?', `„${run.sc.name}“ läuft noch. Wenn Sie „${sc.name}“ auswählen, endet es; der Patientenzustand am Gerät bleibt, bis Sie das neue Szenario starten.`, 'Beenden und auswählen', () => setTimeout(go, 0));
    else go();
  }
  /** höchste Ereignisnummer des Geräts: sinkt sie, wurde der Simulator neu gestartet (Seite neu geladen) */
  let lastSeq = -1;
  function onSnapshot(s: Snapshot) {
    const seq = s.events?.length ? Math.max(...s.events.map((e) => e.id)) : 0;
    const restarted = lastSeq > 0 && seq < lastSeq;
    lastSeq = seq;
    if (!run || run.ended) return;
    if (restarted) {
      // neu gestartetes Gerät hat den Normalpatienten: aktuelle Phase wiederherstellen
      ctx.toast('Gerät neu gestartet – aktuelle Phase erneut gesendet');
      ctx.store.instr(ctx.tNow(), `Szenario: Gerät neu gestartet, Phase ${run.index + 1} erneut gesendet`);
      applyPhase(run.phase, !!run.phase.reset);
    }
    if (pendingApply && ctx.online()) applyPhase(run.phase);
    const before = JSON.stringify(run.st.checks);
    lastObs = obsFrom(s, ctx.store.list(), s.now);
    const t = run.observe(lastObs);
    if (t) advance(t.to, triggerText(t));
    else if (JSON.stringify(run.st.checks) !== before) { persistRun(); ctx.refresh(); }
  }

  // ───────── Ablaufseite ─────────
  const page = h('div', { class: 'run' });
  /** erwartete Maßnahmen der aktuellen Phase (rechts unter den Phasen) */
  const checksPage = h('div', { class: 'runChecks' });
  let rebuildKey = '';
  type Live = { phaseTime: HTMLElement; checks: { el: HTMLElement; small: HTMLElement; i: number; c: Check }[]; trigs: { t: Trigger; prog: HTMLElement; bar: HTMLElement }[]; count: HTMLElement; total: HTMLElement; cbar: HTMLElement };
  let live: Live | null = null;
  const phaseName = (id: string) => (id === 'end' ? 'Ende' : run?.sc.phases.find((p) => p.id === id)?.name ?? '?');

  // ───────── Teilnehmeransicht (Vollbild: iPad den Teilnehmern zeigen) ─────────
  const pres = h('div', { class: 'present', hidden: '', role: 'dialog', 'aria-modal': 'true', 'aria-labelledby': 'presTitle' });
  document.body.appendChild(pres);
  const closePresent = () => { pres.hidden = true; pres.innerHTML = ''; };
  document.addEventListener('keydown', (e) => { if (e.key === 'Escape' && !pres.hidden) { e.stopPropagation(); closePresent(); } }, true);
  const clockTime = () => new Date().toLocaleTimeString('de-AT', { hour: '2-digit', minute: '2-digit' });
  /** Alarmkarte der Einsatzmeldung */
  function dispatchCard(sc: Scenario, big = false) {
    const d = sc.dispatch;
    const row = (k: string, v: string | undefined) => (v ? [h('dt', {}, k), h('dd', {}, v)] : []);
    return h('div', { class: `alarm${big ? ' big' : ''}` },
      h('div', { class: 'alarmTop' }, h('span', {}, 'Einsatz'), h('time', {}, `Alarm ${clockTime()}`)),
      h('div', { class: 'kw' }, d?.keyword || 'Einsatzmeldung'),
      h('dl', {}, ...row('Einsatzort', d?.location), ...row('Patient', d?.patient), ...row('Meldebild', sc.briefing || '–'), ...row('Alarmiert', d?.units)));
  }
  function briefingBody(sc: Scenario, big = false) {
    return h('div', { class: `brief${big ? ' big' : ''}` },
      h('div', { class: 'role' }, h('small', {}, 'Ihre Rolle'), h('p', {}, sc.team || DEFAULT_TEAM)),
      ...BRIEFING_RULES.map((r) => h('section', {}, h('b', {}, r.title), h('ul', {}, ...r.items.map((i) => h('li', {}, i))))));
  }
  function present(sc: Scenario, kind: 'briefing' | 'dispatch' | 'plenum') {
    pres.innerHTML = '';
    if (prep && prep.sc.id === sc.id && !shown.has(kind)) { shown.add(kind); renderPrep(); }
    const close = btn('Schließen', 'mbtn', closePresent);
    const acts = h('div', { class: 'presActs' }, close);
    if (kind === 'briefing') {
      pres.append(h('h1', { id: 'presTitle' }, 'Briefing'), briefingBody(sc, true));
      acts.appendChild(btn('Weiter: Einsatzmeldung', 'mbtn primary', () => present(sc, 'dispatch')));
    } else if (kind === 'plenum') {
      pres.append(h('h1', { id: 'presTitle' }, 'Für das Plenum'),
        sc.script?.plenum ? h('p', { class: 'presLead' }, sc.script.plenum) : '',
        h('p', { class: 'presLead' }, 'Beobachten Sie das Team mit einer dieser Aufgaben. Im Debriefing fragen wir Ihre Beobachtungen ab.'),
        h('div', { class: 'obsGrid big' }, ...OBSERVERS.map((o) => h('div', { class: 'obs' }, h('b', {}, o.role), h('small', {}, o.task), h('ul', {}, ...o.look.map((l) => h('li', {}, l))), h('p', { class: 'say' }, o.say)))));
    } else {
      pres.append(h('h1', { id: 'presTitle', class: 'sr' }, 'Einsatzmeldung'), dispatchCard(sc, true));
    }
    pres.appendChild(acts);
    pres.hidden = false;
    // Fokus auf die Hauptaktion, ohne ans Ende zu scrollen: die Teilnehmer lesen von oben
    (acts.lastElementChild as HTMLElement).focus({ preventScroll: true });
    pres.scrollTop = 0;
  }
  function instructorInfo(sc: Scenario, open = false) {
    const issues = checkScenario(sc);
    const d = h('details', { class: 'instrInfo' }, h('summary', {}, 'Für den Instruktor: Hintergrund, Lernziele, Ablauf'),
      sc.info ? h('p', {}, sc.info) : '',
      sc.goals.length ? h('div', { class: 'sectionTitle' }, 'Lernziele medizinisch') : '', sc.goals.length ? h('ul', { class: 'goals' }, ...sc.goals.map((g) => h('li', {}, g))) : '',
      sc.goalsCrm?.length ? h('div', { class: 'sectionTitle' }, 'Lernziele CRM') : '', sc.goalsCrm?.length ? h('ul', { class: 'goals' }, ...sc.goalsCrm.map((g) => h('li', {}, g))) : '',
      scriptList(sc),
      h('div', { class: 'sectionTitle' }, 'Ablauf'),
      h('ol', { class: 'flow' }, ...sc.phases.map((p) => h('li', {}, h('b', {}, p.name), h('small', {}, stateLine(normalizePatient(full(p.p)))),
        h('small', {}, p.next.length ? `weiter: ${p.next.map((t) => `${triggerText(t)} → ${t.to === 'end' ? 'Ende' : sc.phases.find((x) => x.id === t.to)?.name ?? '?'}`).join(' · ')}` : 'Ende')))),
      issues.length ? h('div', { class: 'issues' }, ...issues.map((i) => h('div', { class: i.level }, i.text))) : '');
    (d as HTMLDetailsElement).open = open;
    return d;
  }
  /** Skript (Besetzung, Plenum, Rollenspiel, Patient, Requisiten, Rettungsanker) als Liste */
  function scriptList(sc: Scenario, keys = SCRIPT_FIELDS.map((f) => f[0])) {
    const s = sc.script;
    if (!s) return '';
    const rows = SCRIPT_FIELDS.filter(([k]) => keys.includes(k) && s[k]);
    return rows.length ? h('dl', { class: 'script' }, ...rows.flatMap(([k, l]) => [h('dt', {}, l), h('dd', {}, s[k])])) : '';
  }
  function showScript(sc: Scenario) {
    ctx.openModal(`${sc.name} · Skript`, [
      scriptList(sc, ['saverLife', 'saverScenario', 'codeword', 'patient', 'roleplay', 'crew', 'props']) || h('p', {}, 'Für dieses Szenario ist kein Skript hinterlegt (✎ Bearbeiten → Durchführung).'),
    ], [['Schließen', 'primary', () => {}]], 'wideBox');
  }
  function showInfo(sc: Scenario) {
    ctx.openModal(sc.name, [
      h('div', { class: 'sectionTitle' }, 'Hintergrund (nur Instruktor)'), h('p', {}, sc.info || '–'),
      h('div', { class: 'sectionTitle' }, 'Lernziele'), sc.goals.length ? h('ul', { class: 'goals' }, ...sc.goals.map((g) => h('li', {}, g))) : h('p', {}, '–'),
      sc.goalsCrm?.length ? h('div', { class: 'sectionTitle' }, 'Lernziele CRM') : '', sc.goalsCrm?.length ? h('ul', { class: 'goals' }, ...sc.goalsCrm.map((g) => h('li', {}, g))) : '',
      sc.script?.plenum ? h('div', { class: 'sectionTitle' }, 'Fallbriefing für das Plenum') : '', sc.script?.plenum ? h('p', {}, sc.script.plenum) : '',
    ], [['Schließen', 'primary', () => {}]], 'wideBox');
  }
  let startBtn: HTMLButtonElement | null = null;
  let startNote: HTMLElement | null = null;
  // ───────── Start eines Szenarios: eigene Seite im Reiter (kein Fenster) ─────────
  /** Einsatzmeldung, drei Kacheln zum Zeigen (Briefing, Meldung, Plenum), Sensoren, Start */
  const prepPage = h('div', { class: 'prepPage' });
  /** in dieser Vorbereitung schon gezeigt (✓ an der Kachel) */
  const shown = new Set<string>();
  let shownFor = '';
  function openPrep() {
    if (!prep) return;
    renderPrep();
    ctx.closeModal();
    ctx.showScenTab();
    ctx.refresh();
  }
  function renderPrep() {
    prepPage.innerHTML = '';
    startBtn = startNote = null;
    if (!prep) return;
    const pr = prep;
    const sc = pr.sc;
    if (shownFor !== sc.id) { shown.clear(); shownFor = sc.id; }
    const n = sc.phases.length;
    const tile = (kind: 'briefing' | 'dispatch' | 'plenum', no: string, title: string, sub: string) => {
      const done = shown.has(kind);
      const b = btn(h('span', {}, h('i', {}, done ? '✓' : no), h('b', {}, title), h('small', {}, done ? 'gezeigt · nochmal' : sub)), `prepTile${done ? ' done' : ''}`, () => present(sc, kind), `${title} im Vollbild zeigen`);
      b.dataset.kind = kind;
      return b;
    };
    const sw = h('input', { type: 'checkbox' }) as HTMLInputElement;
    sw.checked = pr.sensorsOff;
    sw.addEventListener('change', () => { pr.sensorsOff = sw.checked; persistPrep(); });
    startBtn = btn(h('span', {}, h('b', {}, 'Szenario starten')), 'mbtn primary wide startBtn', () => {
      if (checkScenario(sc).some((i) => i.level === 'error')) { ctx.toast('Szenario hat Fehler – bitte bearbeiten'); return; }
      start(sc, pr.sensorsOff);
    });
    startNote = h('p', { class: 'startNote' });
    prepPage.append(
      h('div', { class: 'prepHead' },
        btn('‹', 'iconBtn backBtn', () => { prep = null; persistPrep(); ctx.refresh(); }, 'Zurück zur Liste'),
        h('div', { class: 'lt' }, h('b', {}, sc.name), h('small', {}, `${sc.category} · ${n} Phase${n === 1 ? '' : 'n'}`)),
        btn('Für dich …', 'chip', () => ctx.openModal(sc.name, [instructorInfo(sc, true)], [['Schließen', 'primary', () => {}]], 'wideBox'), 'Hintergrund, Lernziele, Skript, Ablauf – nur für den Instruktor')),
      dispatchCard(sc),
      h('div', { class: 'secHead' }, h('b', {}, 'Vor dem Start zeigen'), h('small', {}, 'antippen = Vollbild')),
      h('div', { class: 'prepTiles' },
        tile('briefing', '1', 'Briefing', 'Rolle und Spielregeln'),
        tile('dispatch', '2', 'Einsatzmeldung', 'Alarmkarte'),
        tile('plenum', '3', 'Plenum', 'Beobachtungsaufträge')),
      h('div', { class: 'prepStart' },
        h('label', { class: 'sw' }, h('span', {}, 'Sensoren zu Beginn abnehmen'), sw),
        startBtn, startNote));
  }

  // ───────── Ablauf: Phasenleiste oben, links „Jetzt“ und „Wie geht es weiter?“, rechts die Maßnahmen ─────────
  /** Kopf und Phasenleiste über die ganze Breite */
  const top = h('div', { class: 'runTop' });
  function infos(sc: Scenario) {
    ctx.openModal(sc.name, [h('div', { class: 'infoBtns' },
      btn(h('span', {}, h('b', {}, 'Briefing'), h('small', {}, 'Teilnehmern im Vollbild zeigen')), 'mbtn', () => { ctx.closeModal(); present(sc, 'briefing'); }),
      btn(h('span', {}, h('b', {}, 'Einsatzmeldung'), h('small', {}, 'Alarmkarte im Vollbild')), 'mbtn', () => { ctx.closeModal(); present(sc, 'dispatch'); }),
      btn(h('span', {}, h('b', {}, 'Rettungsanker · Rollenspiel'), h('small', {}, 'Life-Saver, Szenario-Saver, Codewort, Patient auf Nachfrage')), 'mbtn', () => showScript(sc)),
      btn(h('span', {}, h('b', {}, 'Hintergrund · Lernziele'), h('small', {}, 'nur für den Instruktor')), 'mbtn', () => showInfo(sc)))],
      [['Schließen', '', () => {}]]);
  }
  const askEnd = () => ctx.confirmDo('Szenario beenden?', 'Der Ablauf endet hier, danach folgt das Debriefing. Der Patientenzustand am Gerät bleibt.', 'Beenden', () => advance('end', 'abgebrochen'));
  /** Phasenleiste: Stationen mit Verbindungen – erledigt grün, aktuell rot, mögliche nächste gestrichelt */
  function track(r: ScenarioRun) {
    const sc = r.sc;
    const cur = r.ended ? '' : r.st.phase;
    const nextIds = new Set(r.ended ? [] : r.phase.next.map((t) => t.to));
    const lastAt = (id: string) => [...r.st.path].reverse().find((x) => x.phase === id)?.at;
    const nodes = sc.phases.map((p, i) => {
      const at = lastAt(p.id);
      const state = p.id === cur ? 'cur' : at !== undefined ? 'done' : nextIds.has(p.id) ? 'next' : '';
      const el = btn(h('span', {}, h('i', {}, state === 'done' ? '✓' : String(i + 1)), h('b', {}, p.name), h('small', {}, state === 'cur' ? 'jetzt' : at !== undefined ? mmss(Math.max(0, at - r.st.startedAt)) : nextIds.has(p.id) ? 'möglich' : '')),
        `node ${state}`, () => jumpTo(p.id), state === 'cur' ? `${i + 1} · ${p.name} (aktuell)` : `${i + 1} · ${p.name} – antippen: dorthin springen`);
      el.dataset.id = p.id;
      if (r.ended || state === 'cur') el.setAttribute('aria-disabled', 'true');
      return el;
    });
    const endState = r.ended ? 'done' : nextIds.has('end') ? 'next' : '';
    const endNode = btn(h('span', {}, h('i', {}, '⚑'), h('b', {}, 'Ende'), h('small', {}, r.ended && r.st.endedAt ? mmss(Math.max(0, r.st.endedAt - r.st.startedAt)) : '')), `node end ${endState}`, () => { if (!r.ended) askEnd(); }, 'Szenario beenden');
    return h('nav', { class: 'track', 'aria-label': 'Phasen des Szenarios' }, ...nodes, endNode);
  }
  function build() {
    page.innerHTML = '';
    checksPage.innerHTML = '';
    top.innerHTML = '';
    live = null;
    if (!run) return;
    const r = run;
    const sc = r.sc;
    const total = h('time');
    top.append(
      h('div', { class: 'runHead' },
        h('div', { class: 'lt' }, h('b', {}, sc.name), h('small', {}, r.ended ? 'beendet · ' : 'läuft · ', total)),
        !r.ended && ctx.hlwBtn ? ctx.hlwBtn : '',
        btn('Infos …', 'chip infoChip', () => infos(sc), 'Briefing, Einsatzmeldung, Rettungsanker, Hintergrund'),
        !r.ended ? btn('■ Beenden', 'chip endBtn', askEnd, 'Szenario beenden – danach Debriefing') : '',
        btn('Abschließen …', 'chip', () => ctx.finish(), 'Szenario, Debriefing und Patient zurücksetzen – zurück zum Start')),
      track(r));
    if (r.ended) {
      const [done, n] = r.score();
      setText(total, mmss(Math.max(0, (r.st.endedAt ?? ctx.tNow()) - r.st.startedAt)));
      page.append(
        h('div', { class: 'runEnd' },
          h('div', { class: 'score' }, h('b', {}, `${done}/${n}`), h('span', {}, 'erwartete Maßnahmen erledigt')),
          h('p', { class: 'hint' }, 'Details rechts. Alles Weitere – Zeitachse, Vitalverlauf, Gesprächsleitfaden – im Debriefing.')),
        btn(h('span', {}, h('b', {}, 'Weiter: Debriefing'), h('small', {}, 'Nachbesprechung mit Daten aus dem Szenario')), 'mbtn primary wide nextBtn toDebrief', () => ctx.showDebrief()),
        h('div', { class: 'runBtns' }, btn('Protokoll (PDF)', 'mbtn', () => ctx.exportProtocol())),
      );
      checksPage.append(h('div', { class: 'secHead' }, h('b', {}, 'Auswertung'), h('small', {}, 'Phasen und Maßnahmen')),
          h('div', { class: 'summary runEnd' }, ...r.summary().map((l) => {
            const m = /^\s+\[(x| )\]\s+(\d+:\d+)?\s*(.*)$/.exec(l);
            if (m) return h('div', { class: `it${m[1] === 'x' ? ' done' : ''}` }, h('i', {}, m[1] === 'x' ? '✓' : '○'), h('time', {}, m[2] ?? ''), h('span', {}, m[3]));
            const p = /^(\S+)\s+(.*)$/.exec(l.trim());
            return h('div', { class: 'ph' }, h('small', {}, p?.[1] ?? ''), p?.[2] ?? l);
          })));
      return;
    }
    const ph = r.phase;
    // Jetzt: aktuelle Phase mit Zeit und Patientenbeschreibung
    const phaseTime = h('time');
    page.appendChild(h('div', { class: 'phaseBox' },
      h('div', { class: 'phTitle' }, h('small', {}, `Phase ${r.index + 1} von ${sc.phases.length}`), h('span', {}, 'seit ', phaseTime)),
      h('b', { class: 'phName' }, ph.name),
      ph.note ? h('p', { class: 'note' }, ph.note) : ''));
    // Wie geht es weiter? Manuelle Schritte als Knöpfe (bei Verzweigung nebeneinander), Auslöser mit Fortschritt
    const trigs: Live['trigs'] = [];
    const mans = h('div', { class: 'mans' });
    const autos = h('div', { class: 'nexts' });
    const phaseNo = (id: string) => { const i = sc.phases.findIndex((p) => p.id === id); return i < 0 ? '' : `${i + 1} · `; };
    for (const t of ph.next) {
      const target = t.to === 'end' ? 'Ende' : `${phaseNo(t.to)}${phaseName(t.to)}`;
      if (t.kind === 'manual') {
        mans.appendChild(btn(h('span', {}, h('b', {}, t.label || 'Weiter'), h('small', {}, `→ ${target}`)), 'mbtn primary nextBtn', () => advance(t.to, t.label || 'Weiter')));
        continue;
      }
      const prog = h('small');
      const bar = h('i');
      autos.appendChild(h('div', { class: 'trig' },
        h('span', { class: 'ic', 'aria-hidden': 'true' }, t.kind === 'time' ? '⏱' : '⚡'),
        h('div', { class: 'tt' }, h('b', {}, triggerText(t)), h('span', {}, `automatisch → ${target}`), h('div', { class: 'tbar' }, bar)),
        h('div', { class: 'tr' }, prog, btn('jetzt', 'chip', () => advance(t.to, `${triggerText(t)} (Instruktor)`), `Sofort: ${target}`))));
      trigs.push({ t, prog, bar });
    }
    if (!ph.next.length) mans.appendChild(btn(h('span', {}, h('b', {}, 'Szenario beenden'), h('small', {}, 'letzte Phase → Debriefing')), 'mbtn primary nextBtn', () => advance('end', 'Instruktor')));
    page.appendChild(h('div', { class: 'nextBox' },
      h('div', { class: 'sectionTitle' }, 'Wie geht es weiter?'),
      mans.childElementCount ? mans : '', autos.childElementCount ? autos : ''));
    const count = h('small');
    const cbar = h('i');
    checksPage.appendChild(h('div', { class: 'secHead' }, h('b', {}, 'Erwartete Maßnahmen'), count, h('small', {}, 'antippen = abhaken')));
    if (ph.checks.length) checksPage.appendChild(h('div', { class: 'cbar' }, cbar));
    const checks: Live['checks'] = [];
    const cl = h('div', { class: 'checks' });
    ph.checks.forEach((c, i) => {
      const small = h('small');
      const el = btn(h('span', { class: 'box' }), 'chk', () => { r.toggle(i, ctx.tNow()); persistRun(); ctx.refresh(); });
      el.append(h('span', { class: 'txt' }, c.text), small);
      cl.appendChild(el);
      checks.push({ el, small, i, c });
    });
    if (!ph.checks.length) cl.appendChild(h('div', { class: 'empty small' }, 'keine festgelegt'));
    checksPage.appendChild(cl);
    live = { phaseTime, checks, trigs, count, total, cbar };
  }
  ctx.refreshers.push(() => {
    const key = run ? `${run.sc.id}|${run.st.phase}|${run.st.path.length}|${run.ended}` : 'none';
    if (key !== rebuildKey) { rebuildKey = key; build(); }
    if (startBtn && startNote && startBtn.isConnected) {
      const s = ctx.snap();
      const on = ctx.online();
      startBtn.disabled = !on;
      setText(startNote, !on ? 'Kein Gerät verbunden – Start möglich, sobald das Gerät verbunden ist.'
        : s?.display.power === 'off' ? 'Das Gerät ist aus: Der Patient wird vorbereitet, das Team schaltet den Monitor selbst ein.' : 'Start setzt das Gerät in den Ausgangszustand und leert Verlauf und Szenariouhr.');
    }
    if (!run || run.ended || !live) return;
    const now = ctx.tNow();
    setText(live.phaseTime, mmss(Math.max(0, now - run.st.phaseAt)));
    setText(live.total, mmss(Math.max(0, now - run.st.startedAt)));
    let done = 0;
    for (const c of live.checks) {
      const st = run.st.checks[run.checkKey(c.i)];
      if (st) done++;
      c.el.classList.toggle('done', !!st);
      setText(c.small, st ? `✓ ${mmss(Math.max(0, st.at - run.st.startedAt))}${st.auto ? ' · am Gerät erkannt' : ''}` : c.c.auto ? `automatisch: ${c.c.auto === 'event' ? `Ereignis „${c.c.ev}“` : AUTO_LABEL[c.c.auto]}` : '');
    }
    setText(live.count, live.checks.length ? `${done}/${live.checks.length}` : '');
    live.cbar.style.width = `${live.checks.length ? (done / live.checks.length) * 100 : 0}%`;
    const o: Obs = lastObs ? { ...lastObs, now } : { now, patient: ctx.draft.base, sensors: { ecg4: false, ecg6: false, spo2: false, co2: false, padsContact: false }, pacer: { on: false, ma: 0 }, events: [] };
    for (const x of live.trigs) {
      const [a, b] = triggerProgress(x.t, o, run.st.phaseAt);
      setText(x.prog, x.t.kind === 'time' ? `noch ${mmss(Math.max(0, b - a))}` : `${a}/${b}`);
      x.bar.style.width = `${b ? Math.min(100, (a / b) * 100) : 0}%`;
    }
  });

  // ───────── Bibliothek ─────────
  const fileIn = h('input', { type: 'file', accept: '.json,application/json', hidden: '' }) as HTMLInputElement;
  document.body.appendChild(fileIn);
  fileIn.addEventListener('change', async () => {
    const f = fileIn.files?.[0];
    fileIn.value = '';
    if (!f) return;
    if (f.size > 2_000_000) { ctx.toast('Datei zu groß'); return; }
    const l = importScenarios(await f.text());
    if (!l.length) { ctx.toast('Keine Szenarien in der Datei gefunden'); return; }
    for (const sc of l) {
      if (all().some((x) => x.id === sc.id)) sc.id = newId();
      if (all().some((x) => x.name === sc.name)) sc.name = `${sc.name} (Import)`;
      own.push(sc);
    }
    persistOwn();
    ctx.toast(`${l.length} Szenario${l.length === 1 ? '' : 's'} importiert`);
    openLibrary();
  });
  // ───────── Szenarien (Reiter in der Mitte): schlichte Liste, antippen = vorbereiten ─────────
  const libPage = h('div', { class: 'page scenLib' });
  let libKey = '';
  function renderLib() {
    libKey = libStateKey();
    libPage.innerHTML = '';
    // Status oben: laufendes oder vorbereitetes Szenario
    if (run) {
      libPage.appendChild(h('div', { class: 'libNow' },
        h('div', { class: 'lt' }, h('small', {}, run.ended ? 'Beendet · Auswertung links' : `Läuft · Phase ${run.index + 1}/${run.sc.phases.length}`), h('b', {}, run.sc.name)),
        btn('Abschließen …', 'mbtn', () => ctx.finish(), 'Szenario, Debriefing und Patient zurücksetzen – zurück zum Start')));
    }
    libPage.appendChild(h('div', { class: 'libTools' },
      h('span', {}, 'Antippen: Briefing, Einsatzmeldung, Start'),
      btn('＋ Neu', 'chip', () => openEditor(emptyScenario(), true)),
      btn('Importieren', 'chip', () => fileIn.click())));
    const cats = new Map<string, Scenario[]>();
    for (const sc of all()) {
      const k = sc.builtin ? sc.category : 'Eigene Szenarien';
      cats.set(k, [...(cats.get(k) ?? []), sc]);
    }
    if (!cats.has('Eigene Szenarien')) cats.set('Eigene Szenarien', []);
    for (const [cat, l] of cats) {
      const list = h('div', { class: 'libList' });
      for (const sc of l) {
        const cur = (run && !run.ended && run.sc.id === sc.id) || prep?.sc.id === sc.id;
        const row = h('div', { class: `libRow${cur ? ' cur' : ''}`, role: 'button', tabindex: '0', 'aria-label': `${sc.name} vorbereiten` },
          h('div', { class: 'lt' }, h('b', {}, sc.name), h('small', {}, sc.dispatch?.keyword || sc.briefing || 'ohne Einsatzmeldung')),
          h('span', { class: 'meta' }, `${sc.phases.length} Phase${sc.phases.length === 1 ? '' : 'n'}`),
          btn('✎', 'iconBtn edit', () => openEditor(sc.builtin ? copyScenario(sc, sc.name) : sc, !!sc.builtin), sc.builtin ? 'Als eigene Kopie bearbeiten' : 'Bearbeiten'));
        row.addEventListener('click', (e) => { if (!(e.target as HTMLElement).closest('.edit')) prepare(sc); });
        row.addEventListener('keydown', (e) => { if (e.target === row && (e.key === 'Enter' || e.key === ' ')) { e.preventDefault(); prepare(sc); } });
        list.appendChild(row);
      }
      if (!l.length) list.appendChild(h('div', { class: 'empty' }, 'Noch keine eigenen. „＋ Neu“ oder ✎ bei einem mitgelieferten Szenario.'));
      libPage.append(h('div', { class: 'groupHead' }, cat), list);
    }
    if (own.length) libPage.appendChild(h('div', { class: 'libFoot' }, btn('Eigene Szenarien exportieren', 'textBtn', () => ctx.download(new Blob([exportScenarios(own)], { type: 'application/json' }), 'szenarien.json'))));
  }
  const libStateKey = () => `${run ? `${run.sc.id}|${run.ended}|${run.index}` : ''}|${prep?.sc.id ?? ''}|${own.map((x) => `${x.id}:${x.name}:${x.phases.length}`).join(',')}`;
  ctx.refreshers.push(() => { if (libStateKey() !== libKey) renderLib(); });
  /** Szenarienliste zeigen (Reiter in der Mitte) */
  function openLibrary() {
    ctx.closeModal();
    renderLib();
    ctx.showScenTab();
  }

  // ───────── Editor ─────────
  const BOOLS: [keyof P, string][] = [['co2Obstruction', 'Atemwegsobstruktion'], ['implantedPacer', 'Implantierter Schrittmacher'], ['pacingMechanicalCapture', 'Mechanische Capture']];
  const MAIN_KEYS: NumKey[] = ['hr', 'sys', 'dia', 'spo2', 'etco2', 'rr', 'temp1'];
  function openEditor(src: Scenario, isNew: boolean) {
    const w = JSON.parse(JSON.stringify(src)) as Scenario;
    delete w.builtin;
    const box = h('div', { class: 'scEd' });
    const issuesBox = h('div', { class: 'issues' });
    let saveBtn: HTMLButtonElement | null = null;
    const validate = () => {
      const l = checkScenario(w);
      issuesBox.innerHTML = '';
      for (const i of l) issuesBox.appendChild(h('div', { class: i.level }, i.text));
      if (!l.length) issuesBox.appendChild(h('div', { class: 'ok' }, 'Keine Fehler, keine medizinischen Warnungen.'));
      if (saveBtn) saveBtn.disabled = l.some((i) => i.level === 'error');
      for (const card of Array.from(box.querySelectorAll<HTMLElement>('.phEd'))) {
        const mine = l.filter((i) => i.phase === card.dataset.id);
        card.classList.toggle('warn', mine.length > 0);
        const sl = card.querySelector('.phIssues');
        if (sl) { sl.innerHTML = ''; for (const i of mine) sl.appendChild(h('div', { class: i.level }, i.text)); }
      }
      return l;
    };
    const text = (label: string, get: () => string, set: (v: string) => void, multi = false, max = 4000, placeholder = '') => {
      const inp = (multi ? h('textarea', { rows: '3', maxlength: String(max), placeholder }) : h('input', { type: 'text', maxlength: String(max), placeholder })) as HTMLInputElement;
      inp.value = get();
      inp.addEventListener('input', () => { set(inp.value); validate(); });
      return h('label', { class: 'field' }, h('span', {}, label), inp);
    };
    const select = <T extends string>(opts: [T, string][], cur: T, on: (v: T) => void, cls = '') => {
      const s = h('select', { class: cls }) as HTMLSelectElement;
      for (const [v, l] of opts) { const o = h('option', { value: v }, l) as HTMLOptionElement; if (v === cur) o.selected = true; s.appendChild(o); }
      s.addEventListener('change', () => on(s.value as T));
      return s;
    };
    /** aufklappbare Abschnitte; offen/zu bleibt beim Neuaufbau erhalten */
    const openSec = new Set<string>(isNew && !src.name ? ['Einsatzmeldung'] : []);
    const openPh = new Set<string>(isNew && !src.name ? [w.phases[0].id] : []);
    const section = (title: string, preview: string, ...kids: (Node | string)[]) => {
      const el = h('details', { class: 'edSec' }, h('summary', {}, h('b', {}, title), h('small', {}, preview)), ...kids) as HTMLDetailsElement;
      el.open = openSec.has(title);
      el.addEventListener('toggle', () => { if (el.open) openSec.add(title); else openSec.delete(title); });
      return el;
    };
    const render = () => {
      const scroller = box.closest('.box') as HTMLElement | null;
      const y = scroller?.scrollTop ?? 0;
      box.innerHTML = '';
      const sw = h('input', { type: 'checkbox' }) as HTMLInputElement;
      sw.checked = w.sensorsOff;
      sw.addEventListener('change', () => { w.sensorsOff = sw.checked; });
      const cats = [...new Set(all().map((s) => s.category).concat('Eigene Szenarien'))];
      const catList = h('datalist', { id: 'scCats' }, ...cats.map((c) => h('option', { value: c })));
      const catField = text('Kategorie', () => w.category, (v) => { w.category = v.trim() || 'Eigene Szenarien'; }, false, 40);
      catField.querySelector('input')!.setAttribute('list', 'scCats');
      const d = () => (w.dispatch ??= { keyword: '', location: '', patient: '', units: '' });
      const dField = (label: string, k: keyof NonNullable<Scenario['dispatch']>, ph: string, max: number) => text(label, () => w.dispatch?.[k] ?? '', (v) => { d()[k] = v; }, false, max, ph);
      box.append(
        h('div', { class: 'edGrid' }, text('Name', () => w.name, (v) => { w.name = v; }, false, 80), catField, catList),
        h('label', { class: 'sw' }, h('span', {}, 'Sensoren zu Beginn abgenommen'), sw),
        section('Einsatzmeldung', w.dispatch?.keyword || (w.briefing ? w.briefing.slice(0, 60) : 'Alarmkarte für die Teilnehmer'),
          h('div', { class: 'edGrid two' },
            dField('Stichwort', 'keyword', 'z. B. Brustschmerz, kaltschweißig', 120), dField('Einsatzort', 'location', 'z. B. Wohnung, 2. Stock – Lindenweg 4', 160),
            dField('Patient', 'patient', 'z. B. männlich, 58 Jahre', 120), dField('Alarmiert', 'units', 'z. B. RTW, NEF', 120)),
          text('Meldebild (wird vorgelesen)', () => w.briefing, (v) => { w.briefing = v; }, true)),
        section('Briefing', w.team ? w.team.slice(0, 60) : 'Standard: RTW-Team, Spielregeln, Rahmen',
          text('Rolle und Ausrüstung der Teilnehmer (leer = Standard)', () => w.team ?? '', (v) => { if (v.trim()) w.team = v; else delete w.team; }, true, 4000, DEFAULT_TEAM),
          h('p', { class: 'hint' }, 'Spielregeln, Teamregeln und Rahmen sind für alle Szenarien gleich und werden immer gezeigt.')),
        section('Für den Instruktor', w.goals.length ? `${w.goals.length} Lernziel${w.goals.length === 1 ? '' : 'e'}` : 'Hintergrund, Lösung, Lernziele',
          text('Hintergrund und Lösung', () => w.info, (v) => { w.info = v; }, true),
          text('Lernziele medizinisch (eines je Zeile)', () => w.goals.join('\n'), (v) => { w.goals = v.split('\n').map((x) => x.trim()).filter(Boolean); }, true),
          text('Lernziele CRM und Human Factors (eines je Zeile)', () => (w.goalsCrm ?? []).join('\n'), (v) => { const l = v.split('\n').map((x) => x.trim()).filter(Boolean); if (l.length) w.goalsCrm = l; else delete w.goalsCrm; }, true, 4000, 'z. B. Fixierungsfehler vermeiden')),
        section('Durchführung', w.script?.crew || (w.script ? 'Skript hinterlegt' : 'Plenum, Rollenspiel, Requisiten, Rettungsanker'),
          ...SCRIPT_FIELDS.map(([k, label, max]) => text(label, () => w.script?.[k] ?? '', (v) => {
            const sc = (w.script ??= { plenum: '', roleplay: '', codeword: '', patient: '', props: '', saverScenario: '', saverLife: '', crew: '' });
            sc[k] = v;
            if (!Object.values(sc).some((x) => x.trim())) delete w.script;
          }, max > 300, max, SCRIPT_HINT[k]))),
        h('div', { class: 'sectionTitle' }, 'Phasen', h('small', {}, 'antippen zum Bearbeiten')),
      );
      w.phases.forEach((ph, idx) => box.appendChild(phaseCard(ph, idx)));
      box.appendChild(btn('＋ Phase hinzufügen', 'addCard', () => { const np = emptyPhase(w.phases.length + 1); openPh.add(np.id); w.phases.push(np); render(); }));
      box.appendChild(h('div', { class: 'sectionTitle' }, 'Prüfung'));
      box.appendChild(issuesBox);
      if (!isNew && own.some((x) => x.id === src.id)) {
        box.appendChild(h('div', { class: 'edMore' },
          btn('Duplizieren', 'textBtn', () => { own.push(copyScenario(src)); persistOwn(); ctx.toast('Kopie angelegt'); openLibrary(); }),
          btn('Exportieren', 'textBtn', () => ctx.download(new Blob([exportScenarios([src])], { type: 'application/json' }), `szenario-${fileName(src.name)}.json`)),
          btn('Löschen …', 'textBtn danger', () => ctx.confirmDo('Szenario löschen?', `„${src.name}“ wird von diesem Gerät gelöscht.`, 'Löschen', () => { own = own.filter((x) => x.id !== src.id); persistOwn(); setTimeout(openLibrary, 0); }))));
      }
      validate();
      if (scroller) scroller.scrollTop = y;
    };
    const phaseOpts = (selfId: string): [string, string][] => [...w.phases.filter((p) => p.id !== selfId).map((p) => [p.id, `${w.phases.indexOf(p) + 1}: ${p.name || '(ohne Name)'}`] as [string, string]), ['end', 'Ende des Szenarios']];
    function phaseCard(ph: Phase, idx: number) {
      const nx = ph.next.map((t) => `${triggerText(t)} → ${t.to === 'end' ? 'Ende' : (w.phases.findIndex((p) => p.id === t.to) + 1 || '?')}`).join(' · ');
      // Kopf (immer sichtbar): Nummer, Name, Zustand und Übergänge – aufgeklappt die Felder
      const line = h('small', { class: 'target' });
      const card = h('details', { class: 'phEd' }, h('summary', {}, h('b', { class: 'no' }, String(idx + 1)), h('span', { class: 'nm' }, ph.name || '(ohne Name)'), line)) as HTMLDetailsElement;
      card.open = openPh.has(ph.id);
      card.addEventListener('toggle', () => { if (card.open) openPh.add(ph.id); else openPh.delete(ph.id); });
      card.dataset.id = ph.id;
      const name = h('input', { type: 'text', maxlength: '80', class: 'phNameIn', 'aria-label': 'Name der Phase' }) as HTMLInputElement;
      name.value = ph.name;
      name.addEventListener('input', () => { ph.name = name.value; validate(); });
      name.addEventListener('change', () => render()); // Zielauswahl anderer Phasen aktualisieren
      const move = (d: number) => { const j = idx + d; if (j < 0 || j >= w.phases.length) return; [w.phases[idx], w.phases[j]] = [w.phases[j], w.phases[idx]]; render(); };
      card.appendChild(h('div', { class: 'phEdHead' }, h('b', {}, String(idx + 1)), name,
        btn('↑', 'iconBtn', () => move(-1), 'nach oben'), btn('↓', 'iconBtn', () => move(1), 'nach unten'),
        btn('⧉', 'iconBtn', () => { const c = JSON.parse(JSON.stringify(ph)) as Phase; c.id = newId('p'); c.name = `${ph.name} (Kopie)`; openPh.add(c.id); w.phases.splice(idx + 1, 0, c); render(); }, 'Phase duplizieren'),
        btn('✕', 'iconBtn', () => {
          if (w.phases.length <= 1) { ctx.toast('Mindestens eine Phase'); return; }
          w.phases.splice(idx, 1);
          for (const p of w.phases) p.next = p.next.filter((t) => t.to !== ph.id);
          render();
        }, 'Phase löschen')));
      // Zustand
      const st = () => normalizePatient(full(ph.p));
      const updLine = () => setText(line, `${stateLine(st())}${nx ? ` · weiter: ${nx}` : ' · Ende'}`);
      updLine();
      const fromPreset = select<string>([['', 'Zustand aus Vorlage …'], ...ctx.presets().map((p) => [p.name, `${p.group}: ${p.name}`] as [string, string])], '', (v) => {
        const p = ctx.presets().find((x) => x.name === v);
        if (p) { ph.p = { ...p.p }; if (p.reset) ph.reset = true; render(); }
      });
      const fromDev = btn('Gerätezustand übernehmen', 'chip', () => { const s = ctx.snap(); if (!s) return ctx.toast('Kein Gerät verbunden'); ph.p = diffState(s.patient, DEFAULT_PATIENT); render(); });
      const fromDraft = btn('Entwurf übernehmen', 'chip', () => { ph.p = diffState(ctx.draft.current(), DEFAULT_PATIENT); render(); });
      const num = (k: NumKey) => {
        const s = SPEC[k]!;
        const inp = h('input', { type: 'number', inputmode: 'decimal', min: String(s.min), max: String(s.max), step: String(s.step), placeholder: fmt(k, DEFAULT_PATIENT[k] as number) }) as HTMLInputElement;
        if (ph.p[k] !== undefined) inp.value = String(ph.p[k]);
        inp.addEventListener('change', () => {
          const v = inp.value.trim() === '' ? NaN : Number(inp.value.replace(',', '.'));
          if (Number.isFinite(v)) (ph.p as Record<string, unknown>)[k] = Math.max(s.min, Math.min(s.max, v));
          else delete ph.p[k];
          if (k === 'temp1') { if (ph.p.temp1 !== undefined) ph.p.temp2 = Math.round((ph.p.temp1 - 0.2) * 10) / 10; else delete ph.p.temp2; }
          updLine(); validate();
        });
        return h('label', { class: 'nf' }, h('span', {}, s.label.replace(/\s*\(.*\)$/, '')), inp);
      };
      const rh = select<RhythmId>(RHYTHMS.map((r) => [r.id, r.label] as [RhythmId, string]), st().rhythm, (v) => {
        ph.p.rhythm = v;
        const r = rhythmDef(v);
        if (!r.organized) { ph.p.pulse = false; ph.p.rr = 0; if (ph.p.etco2 === undefined || ph.p.etco2 > 20) ph.p.etco2 = 12; delete ph.p.hr; }
        else if (v !== 'ASY') ph.p.hr = r.defaultHr;
        render();
      });
      const pulse = h('input', { type: 'checkbox' }) as HTMLInputElement;
      pulse.checked = st().pulse;
      pulse.addEventListener('change', () => {
        ph.p.pulse = pulse.checked;
        if (!pulse.checked) { ph.p.rr = 0; ph.p.cpr = false; if (ph.p.etco2 === undefined || ph.p.etco2 > 20) ph.p.etco2 = 12; }
        render();
      });
      const cpr = h('input', { type: 'checkbox' }) as HTMLInputElement;
      cpr.checked = !!ph.p.cpr;
      cpr.addEventListener('change', () => { ph.p.cpr = cpr.checked; if (cpr.checked && !ph.p.rr) ph.p.rr = 10; render(); });
      const reset = h('input', { type: 'checkbox' }) as HTMLInputElement;
      reset.checked = !!ph.reset;
      reset.addEventListener('change', () => { ph.reset = reset.checked; validate(); });
      const dur = select<string>([['0', 'sofort'], ['10', '10 s'], ['30', '30 s'], ['60', '1 min'], ['120', '2 min'], ['300', '5 min']], String(ph.durS), (v) => { ph.durS = Number(v); });
      if (![0, 10, 30, 60, 120, 300].includes(ph.durS)) dur.appendChild(h('option', { value: String(ph.durS), selected: '' }, `${ph.durS} s`));
      const more = h('details', { class: 'more' }, h('summary', {}, 'weitere Werte (EKG, Perfusion, Drücke, Schrittmacher, HLW-Qualität)'),
        h('div', { class: 'nfGrid' }, ...(Object.keys(SPEC) as NumKey[]).filter((k) => !MAIN_KEYS.includes(k) && k !== 'temp2').map(num)),
        h('div', { class: 'chips wrap' }, ...BOOLS.map(([k, l]) => {
          const c = h('input', { type: 'checkbox' }) as HTMLInputElement;
          c.checked = !!st()[k];
          c.addEventListener('change', () => { (ph.p as Record<string, unknown>)[k] = c.checked; updLine(); validate(); });
          return h('label', { class: 'sw small' }, h('span', {}, l), c);
        })));
      card.append(
        h('div', { class: 'sectionTitle' }, 'Patientenzustand'),
        h('div', { class: 'chips wrap' }, fromPreset, fromDev, fromDraft),
        h('div', { class: 'nfGrid' },
          h('label', { class: 'nf wide' }, h('span', {}, 'Rhythmus'), rh),
          ...MAIN_KEYS.map(num),
          h('label', { class: 'nf' }, h('span', {}, 'Übergang'), dur)),
        h('div', { class: 'chips wrap' },
          h('label', { class: 'sw small' }, h('span', {}, 'Puls tastbar'), pulse),
          h('label', { class: 'sw small' }, h('span', {}, 'HLW läuft'), cpr)),
        more,
        h('label', { class: 'sw small' }, h('span', {}, 'Ganzen Zustand ersetzen (sonst bleiben Temperatur, HLW und Beatmung im Stillstand, ST-Hebung erhalten)'), reset),
        text('Hinweis für den Instruktor (Lage, Befunde auf Nachfrage)', () => ph.note, (v) => { ph.note = v; }, true),
      );
      // Maßnahmen
      card.appendChild(h('div', { class: 'sectionTitle' }, 'Erwartete Maßnahmen'));
      const autoOpts: [string, string][] = [['', 'von Hand abhaken'], ...(Object.keys(AUTO_LABEL) as Auto[]).map((a) => [a, `automatisch: ${AUTO_LABEL[a]}`] as [string, string])];
      ph.checks.forEach((c, i) => {
        const t = h('input', { type: 'text', maxlength: '200', value: c.text, 'aria-label': 'Maßnahme' }) as HTMLInputElement;
        t.value = c.text;
        t.addEventListener('input', () => { c.text = t.value; });
        const a = select(autoOpts, c.auto ?? '', (v) => { if (v) c.auto = v as Auto; else delete c.auto; if (v === 'event' && !c.ev) c.ev = EVENT_KINDS[1]; render(); });
        const row = h('div', { class: 'edRow' }, t, a);
        if (c.auto === 'event') row.appendChild(select(EVENT_KINDS.map((e) => [e, e] as [string, string]), c.ev ?? '', (v) => { c.ev = v; }));
        row.appendChild(btn('✕', 'iconBtn', () => { ph.checks.splice(i, 1); render(); }, 'Maßnahme entfernen'));
        card.appendChild(row);
      });
      card.appendChild(btn('＋ Maßnahme', 'chip', () => { ph.checks.push({ text: '' } as Check); render(); }));
      // Auslöser
      card.appendChild(h('div', { class: 'sectionTitle' }, 'Weiter zur nächsten Phase', h('small', {}, 'der erste erfüllte Auslöser gilt')));
      ph.next.forEach((t, i) => {
        const kind = select((Object.keys(TRIGGER_LABEL) as TriggerKind[]).map((k) => [k, TRIGGER_LABEL[k]] as [TriggerKind, string]), t.kind, (v) => {
          t.kind = v;
          if (v === 'time' && !t.s) t.s = 120;
          if (v === 'event' && !t.ev) t.ev = EVENT_KINDS[1];
          render();
        });
        const row = h('div', { class: 'edRow' }, kind);
        if (t.kind === 'manual') {
          const l = h('input', { type: 'text', maxlength: '60', placeholder: 'Beschriftung (z. B. „Atropin gegeben“)' }) as HTMLInputElement;
          l.value = t.label ?? '';
          l.addEventListener('input', () => { if (l.value.trim()) t.label = l.value; else delete t.label; });
          row.appendChild(l);
        } else if (t.kind === 'time') {
          const s = h('input', { type: 'number', min: '5', max: '3600', step: '5', inputmode: 'numeric', 'aria-label': 'Sekunden' }) as HTMLInputElement;
          s.value = String(t.s ?? 120);
          s.addEventListener('change', () => { t.s = Math.max(5, Math.min(3600, Math.round(Number(s.value) || 0))); validate(); });
          row.append(s, h('span', { class: 'unit' }, 's'));
        } else if (t.kind === 'event') {
          row.appendChild(select(EVENT_KINDS.map((e) => [e, e] as [string, string]), t.ev ?? '', (v) => { t.ev = v; }));
        } else if (['shock', 'analysis', 'rekg', 'syncShock', 'asyncShock'].includes(t.kind)) {
          const n = h('input', { type: 'number', min: '1', max: '20', step: '1', inputmode: 'numeric', 'aria-label': 'Anzahl' }) as HTMLInputElement;
          n.value = String(t.n ?? 1);
          n.addEventListener('change', () => { const v = Math.max(1, Math.min(20, Math.round(Number(n.value) || 1))); if (v > 1) t.n = v; else delete t.n; validate(); });
          row.append(h('span', { class: 'unit' }, 'Anzahl'), n);
        }
        row.append(h('span', { class: 'unit' }, '→'), select(phaseOpts(ph.id), t.to, (v) => { t.to = v; validate(); }));
        row.appendChild(btn('✕', 'iconBtn', () => { ph.next.splice(i, 1); render(); }, 'Auslöser entfernen'));
        card.appendChild(row);
      });
      card.appendChild(btn('＋ Auslöser', 'chip', () => {
        const nextPh = w.phases[idx + 1];
        ph.next.push({ kind: 'manual', to: nextPh ? nextPh.id : 'end' });
        render();
      }));
      card.appendChild(h('div', { class: 'phIssues' }));
      return card;
    }
    const save = () => {
      w.name = w.name.trim();
      for (const p of w.phases) p.checks = p.checks.filter((c) => c.text.trim());
      const l: Issue[] = validate();
      if (l.some((i) => i.level === 'error')) { ctx.toast('Bitte Fehler beheben'); return false; }
      const clean = sanitizeScenario(w);
      if (!clean) { ctx.toast('Szenario ungültig'); return false; }
      clean.id = w.id;
      const i = own.findIndex((x) => x.id === clean.id);
      if (i >= 0) own[i] = clean; else own.push(clean);
      persistOwn();
      ctx.toast(`Gespeichert: ${clean.name}`);
      setTimeout(openLibrary, 0);
    };
    ctx.openModal(isNew && !src.name ? 'Neues Szenario' : isNew ? 'Szenario als Kopie bearbeiten' : 'Szenario bearbeiten', [box], [['Abbrechen', '', () => { setTimeout(openLibrary, 0); }], ['Speichern', 'primary', save]], 'wideBox tallBox');
    saveBtn = box.closest('.box')?.querySelector('.actions .primary') ?? null;
    render();
  }

  return {
    page,
    checksPage,
    /** Kopf und Phasenleiste des Ablaufs (über die ganze Breite) */
    topPage: top,
    /** Start eines Szenarios (statt der Liste) */
    prepPage,
    openLibrary,
    libPage,
    onSnapshot,
    /** Ablauf links (laufend oder Auswertung) */
    active: () => !!run,
    openPrep,
    /** Stufe für Fußleiste und Tests */
    stage: (): 'none' | 'prep' | 'run' | 'ended' => (run ? (run.ended ? 'ended' : 'run') : prep ? 'prep' : 'none'),
    prepared: () => prep?.sc ?? null,
    jumpTo,
    /** Phasen des laufenden Szenarios mit Zielzustand (linke Spalte) */
    phases: () => (run && !run.ended ? run.sc.phases.map((p, i) => ({ id: p.id, no: i + 1, name: p.name, st: normalizePatient(full(p.p)), cur: p.id === run!.st.phase, seen: run!.st.path.some((x) => x.phase === p.id) })) : []),
    prepare,
    running: () => !!run && !run.ended,
    pill: () => (run ? (run.ended ? `■ ${run.sc.name} · beendet` : `▶ ${run.sc.name} · Phase ${run.index + 1}/${run.sc.phases.length}: ${run.phase.name}`) : prep ? `${prep.sc.name} · vorbereitet` : null),
    /** Daten für das Debriefing: laufendes/beendetes Szenario, sonst das zuletzt verlassene, sonst die freie Übung */
    debriefData: (): DebriefData | null => (run ? fromRun(run, ctx.store.list(), vitals, ctx.tNow()) : lastData ?? fromExercise(ctx.store.list(), null, ctx.tNow())),
    summary: () => (run ? { title: run.sc.name, lines: run.summary(), score: run.score() } : null),
    /** Ablauf schließen (neue Übung ohne Szenario) */
    /** Übung abschließen: Szenario, Vorbereitung und Debriefing-Daten verwerfen (Gerät setzt der Aufrufer zurück) */
    reset() {
      if (run && !run.ended) releaseShockOutcome();
      run = null; prep = null; lastData = null; vitals = []; pendingApply = false;
      persistRun(); persistPrep(); persistVitals();
      try { localStorage.removeItem(LAST_KEY); } catch { /* privat */ }
      rebuildKey = '';
      ctx.refresh();
    },
    /** für Tests */
    get run() { return run; },
  };
}
