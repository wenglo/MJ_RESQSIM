/**
 * Szenariotraining im Instruktor: Bibliothek (mitgeliefert + eigene, Import/Export), Vorschau/Start, geführter Ablauf
 * (Phase, Hinweise, erwartete Maßnahmen, Auslöser) und Editor. Logik in scenarioModel.ts.
 */
import { DEFAULT_PATIENT, normalizePatient, RHYTHMS, rhythmDef, type PatientState as P, type RhythmId, type Sensors } from '@resqsim/sim-core';
import type { Command, Snapshot } from '../control';
import { btn, h, setText } from '../dom';
import { diffState, Draft, EventStore, fmt, full, mmss, NumKey, Preset, SPEC, type FeedItem } from './instructorModel';
import {
  AUTO_LABEL, BUILTIN, isChildScenario, CATEGORIES, DIFFICULTIES, type Difficulty, expected, LEVEL_LABEL, LEVEL_RANGES, LEVEL_SHORT, LEVELS, normTeam, teamText, type Level, DISPATCH_CODES, dispatchCode, checkScenario, copyScenario, emptyPhase, emptyScenario, EVENT_KINDS, exportScenarios, importScenarios, loadScenarios, newId,
  obsFrom, phaseShockOutcome, regular, sanitizeScenario, saveScenarios, SCENARIO_KEY, SCRIPT_FIELDS, ScenarioRun, TRIGGER_LABEL, triggerProgress, triggerText,
  type Auto, type Saver, type Check, type Issue, type Obs, type Phase, type RunState, type Scenario, type Trigger, type TriggerKind,
} from './scenarioModel';
import { bzOf, drugOf, drugResponse, DRUG_LABEL, type Drug } from './drugModel';
import { fromExercise, fromRun, OBSERVERS, type DebriefData, type VitalSample } from './debriefModel';

type Action = [string, string, () => boolean | void];
export interface ScenarioCtx {
  refreshers: (() => void)[];
  refresh(): void;
  /** alle Refresher sofort (nicht erst im nächsten Bild) */
  refreshNow(): void;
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
  /** von Hand abgehakte/zurückgenommene Maßnahme am Gerät nachbilden (Sensor, HLW, Notarzt) */
  linkCheck?(c: Check, on: boolean): void;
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
  crew: 'z. B. 1 NFS, 2 RS, 1 Figurant:in',
  plenum: 'Worum es geht und worauf das Plenum achten soll – darf mehr verraten als das Briefing',
  roleplay: 'Aufenthaltsort, Verhalten, Text des Figuranten',
  codeword: 'z. B. „Biene“: gibt zusätzlich eine Allergie an',
  patient: 'Antworten auf Nachfrage (Anamnese)',
  props: 'Requisiten, Raum, Vorbereitung des Simulators',
  saverScenario: 'Wendung, wenn das Szenario zu leicht läuft',
  saverLife: 'Hilfe zum positiven Abschluss, wenn es zu schwer wird',
};
const fileName = (s: string) => s.normalize('NFKD').replace(/[^\w-]+/g, '_').replace(/_+/g, '_').slice(0, 40) || 'szenario';
const SAVER_NAME: Record<Saver, string> = { life: 'Life-Saver', scenario: 'Szenario-Saver' };
const scriptSaver = (sc: Scenario, kind: Saver) => ((kind === 'life' ? sc.script?.saverLife : sc.script?.saverScenario) ?? '').trim();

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
  // ── Medikamentenwirkung (drugModel.ts): Gabe per Ereignistaste am Gerät oder Marker → zeitversetzte Reaktion.
  //    Gilt im laufenden Szenario und in der freien Übung, nicht nach Szenarioende (Debriefing). ──
  let drugTimers: number[] = [];
  const drugSeen = new Set<string>();
  let drugInit = false;
  const lastDrug = new Map<Drug, number>();
  /** geplante Wirkungen verwerfen: neue Phase (sie legt den Zustand fest), Szenarioende */
  function cancelDrugs() { for (const id of drugTimers) clearTimeout(id); drugTimers = []; }
  function handleDrugs(items: readonly FeedItem[]) {
    for (const e of items) {
      if (drugSeen.has(e.key)) continue;
      drugSeen.add(e.key);
      // beim ersten Blick (Neuladen mitten in der Übung) nichts nachholen; nach Szenarioende keine Wirkung mehr
      if (!drugInit || run?.ended || (run && e.at < run.st.startedAt)) continue;
      const src = e.type === 'device.event' ? e.k : e.type === 'marker' ? e.text : undefined;
      const drug = src ? drugOf(src) : null;
      if (!drug) continue;
      // Taste am Gerät und Marker für dieselbe Gabe zählen einmal
      const last = lastDrug.get(drug);
      if (last !== undefined && Math.abs(e.at - last) < 60_000) continue;
      lastDrug.set(drug, e.at);
      giveDrug(drug, e.at);
    }
    drugInit = true;
  }
  function giveDrug(drug: Drug, at: number) {
    // Blutzucker der aktuellen Phase (Notiz „BZ … mg/dl“) – für die Wirkung von Glukose
    const r = drugResponse(drug, ctx.draft.base, { bz: run ? bzOf(run.phase.note) : null });
    ctx.store.instr(ctx.tNow(), `Wirkung ${DRUG_LABEL[drug]}: ${r.note}`);
    ctx.toast(`${DRUG_LABEL[drug]}: ${r.note}`);
    const elapsed = (ctx.tNow() - at) / 1000;
    for (const st of r.steps) {
      drugTimers.push(window.setTimeout(() => {
        if (run?.ended || !ctx.online()) return;
        ctx.send({ t: 'trend', p: st.p, durS: st.durS });
        ctx.draft.sent(st.p, ctx.tNow());
        ctx.refresh();
      }, Math.max(0, st.atS - elapsed) * 1000));
    }
  }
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
  // Vitalwerte mitschreiben (Zustand der Simulation): im Szenario bis zum Ende, frei gesteuert bei eingeschaltetem Gerät
  ctx.refreshers.push(() => {
    if (run?.ended) return;
    const s = ctx.snap();
    if (!s || !ctx.online() || (!run && s.display.power === 'off')) return;
    const now = ctx.tNow();
    if (vitals.length && now - vitals[vitals.length - 1].t < VITAL_MS) return;
    const p = s.patient;
    vitals.push({ t: now, hr: p.hr, sys: p.sys, dia: p.dia, spo2: p.spo2, etco2: p.etco2, rr: p.rr, pulse: p.pulse, cpr: !!p.cpr, rhythm: p.rhythm });
    if (vitals.length > 2000) vitals.shift();
    persistVitals();
  });

  /** Vorbereitung: Szenario gewählt, Teilnehmer werden gebrieft; das Gerät bleibt bis zum Start unverändert */
  /** Vorbereitung: Szenario, Sensoren abnehmen, mitspielende Kompetenzen (RS ist immer dabei) */
  let prep: { sc: Scenario; sensorsOff: boolean; team: Level[] } | null = null;
  const persistPrep = () => {
    try {
      if (prep) localStorage.setItem(PREP_KEY, JSON.stringify(prep));
      else localStorage.removeItem(PREP_KEY);
    } catch { /* Speicher voll */ }
  };
  try {
    const o = JSON.parse(localStorage.getItem(PREP_KEY) ?? 'null') as { sc?: unknown; sensorsOff?: unknown; team?: unknown } | null;
    const sc = o ? sanitizeScenario(o.sc) : null;
    if (sc) prep = { sc, sensorsOff: o!.sensorsOff !== false, team: normTeam(Array.isArray(o!.team) ? o!.team : []) };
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
    cancelDrugs();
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
  function start(sc: Scenario, sensorsOff: boolean, team: Level[] = []) {
    if (!ctx.online()) { ctx.toast('Kein Gerät verbunden'); return false; }
    ctx.newExercise();
    if (sensorsOff) ctx.send({ t: 'sensors', p: SENSORS_OFF });
    const at = ctx.tNow();
    run = new ScenarioRun(JSON.parse(JSON.stringify(sc)) as Scenario, at, undefined, team);
    cancelDrugs(); lastDrug.clear();
    vitals = [];
    persistVitals();
    prep = null;
    persistPrep();
    ctx.store.instr(at, `Szenario gestartet: ${sc.name} · Niveau ${teamText(run.team)}${sensorsOff ? ' (Sensoren abgenommen)' : ''}`);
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
      cancelDrugs();
      run = null;
      persistRun();
      prep = { sc: JSON.parse(JSON.stringify(sc)) as Scenario, sensorsOff: sc.sensorsOff, team: [] };
      persistPrep();
      // neue Vorbereitung: noch nichts gezeigt
      shown.clear();
      shownFor = sc.id;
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
    // freie Übung: nur die Medikamentenwirkung
    if (!run) { handleDrugs(ctx.store.list()); return; }
    if (run.ended) return;
    if (restarted) {
      // neu gestartetes Gerät hat den Normalpatienten: aktuelle Phase wiederherstellen
      ctx.toast('Gerät neu gestartet – aktuelle Phase erneut gesendet');
      ctx.store.instr(ctx.tNow(), `Szenario: Gerät neu gestartet, Phase ${run.index + 1} erneut gesendet`);
      applyPhase(run.phase, !!run.phase.reset);
    }
    if (pendingApply && ctx.online()) applyPhase(run.phase);
    handleDrugs(ctx.store.list());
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
  /** Stand der letzten Verdichtung (siehe fitAll) */
  let fitKey = '';
  const flowLevel = new Map<string, string>();
  type Live = { phaseTime: HTMLElement; checks: { el: HTMLElement; small: HTMLElement; i: number; c: Check }[]; trigs: { t: Trigger; prog: HTMLElement; bar: HTMLElement }[]; count: HTMLElement; total: HTMLElement; cbar: HTMLElement };
  let live: Live | null = null;
  const phaseName = (id: string) => (id === 'end' ? 'Ende' : run?.sc.phases.find((p) => p.id === id)?.name ?? '?');

  // ───────── Teilnehmeransicht: Einsatzmeldung, Figurant, Plenum – groß, aber nur über dem Szenarien-Reiter (rechte Spalte
  // und Fußleiste bleiben sichtbar) ─────────
  const pres = h('div', { class: 'present inTab', hidden: '', role: 'dialog', 'aria-modal': 'true', 'aria-labelledby': 'presTitle' });
  document.body.appendChild(pres);
  const closePresent = () => { pres.hidden = true; pres.innerHTML = ''; };
  document.addEventListener('keydown', (e) => { if (e.key === 'Escape' && !pres.hidden) { e.stopPropagation(); closePresent(); } }, true);
  const clockTime = () => new Date().toLocaleTimeString('de-AT', { hour: '2-digit', minute: '2-digit' });
  /** Alarmkarte der Einsatzmeldung */
  function dispatchCard(sc: Scenario, big = false) {
    const d = sc.dispatch;
    // Ort und Meldebild über die ganze Breite, Patient und Alarmiert nebeneinander (Startseite)
    const row = (k: string, v: string | undefined, wide = false) => (v ? [h('dt', {}, k), h('dd', wide ? { class: 'w' } : {}, v)] : []);
    return h('div', { class: `alarm${big ? ' big' : ''}` },
      h('div', { class: 'alarmTop' }, h('span', {}, d?.code ? h('b', { class: 'code' }, d.code) : '', d?.code ? ` ${dispatchCode(d.code).split(' · ')[1]}` : 'Einsatz'), h('time', {}, `Alarm ${clockTime()}`)),
      h('div', { class: 'kw' }, d?.keyword || 'Einsatzmeldung'),
      h('dl', {}, ...row('Einsatzort', d?.location, true), ...row('Meldebild', sc.briefing && sc.briefing.replace(/\.$/, '') !== d?.keyword ? sc.briefing : undefined, true), ...row('Patient', d?.patient), ...row('Alarmiert', d?.units)));
  }
  /** Stufenwahl RS | NFS | NKA | NKV: Kompetenzen bauen aufeinander auf – gewählt wird die höchste Stufe im Team */
  function levelSeg(label: string, get: () => readonly Level[], set: (t: Level[]) => void) {
    const row = h('div', { class: 'seg teamPick', role: 'group', 'aria-label': label });
    const sync = () => {
      const top = normTeam(get()).at(-1) ?? '';
      row.querySelectorAll<HTMLButtonElement>('button').forEach((b) => { const on = b.dataset.lv === top; b.classList.toggle('on', on); b.setAttribute('aria-pressed', String(on)); });
    };
    for (const lv of ['', ...LEVELS] as const) {
      const b = btn(lv ? LEVEL_SHORT[lv] : 'RS', '', () => { set(lv ? normTeam([lv]) : []); sync(); }, lv ? LEVEL_LABEL[lv] : 'Nur Rettungssanitäter:innen');
      b.dataset.lv = lv;
      row.appendChild(b);
    }
    sync();
    return row;
  }
  /** Editor: vorgesehene Besetzung (Hinweis bei der Teamauswahl vor dem Start) */
  function crewPick(w: Scenario) {
    return h('div', { class: 'teamBox' }, h('span', { class: 'lbl' }, 'Vorgesehen'), levelSeg('Vorgesehene Besetzung', () => w.crew ?? [], (t) => { if (t.length) w.crew = t; else delete w.crew; }));
  }
  /** Briefing für den Figuranten (Darsteller:in von Patient oder Angehörigen) */
  function figurantBody(sc: Scenario) {
    const s = sc.script;
    const rows = ([['roleplay', 'Rolle und Verhalten'], ['patient', 'Antworten auf Nachfrage'], ['codeword', 'Codewort des Instruktors']] as const).filter(([k]) => s?.[k]);
    return rows.length ? h('dl', { class: 'script big' }, ...rows.flatMap(([k, l]) => [h('dt', {}, l), h('dd', {}, s![k])]))
      : h('p', { class: 'presLead' }, 'Für dieses Szenario ist kein Figurantenbriefing hinterlegt (Bearbeiten → Durchführung).');
  }
  /** Ansicht im Szenarien-Reiter (statt eines Fensters): Kopf mit Zurück-Knopf wie auf der Startseite, darunter der Inhalt */
  function view(sc: Scenario, title: string, ...body: (Node | string)[]) {
    pres.innerHTML = '';
    // derselbe Aufbau wie der Kopf der Startseite (Szenarioname oben, darunter die Ansicht): nichts verschiebt sich
    pres.append(h('div', { class: 'prepHead presHead' }, btn('‹', 'backBtn', closePresent, 'Zurück'), h('div', { class: 'lt' }, h('b', {}, sc.name), h('small', { id: 'presTitle' }, title))), ...body);
    mountPresent();
  }
  function present(sc: Scenario, kind: 'dispatch' | 'plenum' | 'figurant' | 'info') {
    pres.innerHTML = '';
    if (kind !== 'info' && prep && prep.sc.id === sc.id && !shown.has(kind)) { shown.add(kind); renderPrep(); }
    // Kopf wie auf der Startseite: Zurück-Knopf links, Titel daneben (kein „Schließen“ unten)
    const back = btn('‹', 'backBtn', closePresent, 'Zurück');
    // derselbe Aufbau wie der Kopf der Startseite (Szenarioname oben, darunter die Ansicht): nichts verschiebt sich
    const head = (title: string) => h('div', { class: 'prepHead presHead' }, back, h('div', { class: 'lt' }, h('b', {}, sc.name), h('small', { id: 'presTitle' }, title)));
    if (kind === 'info') {
      // nur für den Instruktor: Lage, Patient, Figurant, Lernziele, Rettungsanker, Requisiten, Ablauf
      pres.append(head('Instruktor-Infos'), instructorInfo(sc, true));
    } else if (kind === 'figurant') {
      pres.append(head('Für den Figuranten'),
        h('p', { class: 'presLead' }, 'Nur für die Darsteller:in – nicht für das Team. Befunde und Antworten erst auf gezielte Frage geben.'),
        figurantBody(sc));
    } else if (kind === 'plenum') {
      pres.append(head('Für das Plenum'),
        sc.script?.plenum ? h('p', { class: 'presLead' }, sc.script.plenum) : '',
        h('p', { class: 'presLead' }, 'Beobachten Sie das Team mit einer dieser Aufgaben. Im Debriefing fragen wir Ihre Beobachtungen ab.'),
        h('div', { class: 'obsGrid big' }, ...OBSERVERS.map((o) => h('div', { class: 'obs' }, h('b', {}, o.role), h('small', {}, o.task), h('ul', {}, ...o.look.map((l) => h('li', {}, l))), h('p', { class: 'say' }, o.say)))));
    } else {
      pres.append(head('Einsatzmeldung'), dispatchCard(sc, true));
    }
    mountPresent();
  }
  function mountPresent() {
    // im Szenarien-Reiter einhängen (dort, wo auch Startseite und Ablauf liegen); ohne ihn wie bisher über allem
    const host = prepPage.parentElement;
    if (host && pres.parentElement !== host) host.appendChild(pres);
    pres.classList.toggle('inTab', !!host);
    // Abstand zwischen Kopf und Inhalt genau wie auf der Startseite (je nach Layout verschieden)
    pres.style.gap = host && prep ? getComputedStyle(prepPage).rowGap : '';
    host?.closest('#main')?.scrollTo({ top: 0 });
    pres.hidden = false;
    // kein Fokus setzen (sonst Fokusrahmen um „Zurück“); Escape schließt ebenfalls
    pres.scrollTop = 0;
  }
  /** Instruktor-Infos – in jedem Szenario derselbe Aufbau: Lage, Patient, Figurant, Lernziele, Rettungsanker, Requisiten, Ablauf */
  function instructorInfo(sc: Scenario, open = false) {
    const issues = checkScenario(sc);
    const s = sc.script;
    const sec = (title: string, ...body: (Node | string)[]) => h('section', {}, h('div', { class: 'sectionTitle' }, title), ...(body.some((b) => b) ? body : [h('p', { class: 'none' }, '–')]));
    const p = (t: string | undefined, lead?: string) => (t ? h('p', {}, lead ? h('b', {}, `${lead}: `) : '', t) : '');
    const list = (l: string[] | undefined) => (l?.length ? h('ul', { class: 'goals' }, ...l.map((g) => h('li', {}, g))) : '');
    const d = h('details', { class: 'instrInfo' }, h('summary', {}, 'Für den Instruktor'),
      h('div', { class: 'iGrid' },
        sec('Lage', p(sc.info)),
        sec('Patient auf Nachfrage', p(s?.patient)),
        sec('Figurant', p(s?.roleplay), p(s?.codeword, 'Codewort')),
        sec('Lernziele', list(sc.goals), sc.goalsCrm?.length ? h('small', { class: 'sub' }, 'CRM') : '', list(sc.goalsCrm)),
        sec('Rettungsanker', p(s?.saverLife, 'Life-Saver'), p(s?.saverScenario, 'Szenario-Saver')),
        sec('Requisiten', p(s?.props))),
      h('div', { class: 'sectionTitle' }, 'Ablauf'),
      h('ol', { class: 'flow' }, ...sc.phases.map((ph) => h('li', {}, h('b', {}, ph.name), h('small', {}, stateLine(normalizePatient(full(ph.p)))),
        h('small', {}, ph.next.length ? `weiter: ${ph.next.map((t) => `${triggerText(t)} → ${t.to === 'end' ? 'Ende' : sc.phases.find((x) => x.id === t.to)?.name ?? '?'}`).join(' · ')}` : 'Ende')))),
      issues.length ? h('div', { class: 'issues' }, ...issues.map((i) => h('div', { class: i.level }, i.text))) : '');
    (d as HTMLDetailsElement).open = open;
    return d;
  }
  /** Skript (Besetzung, Plenum, Figurant, Patient, Requisiten, Rettungsanker) als Liste */
  function scriptList(sc: Scenario, keys = SCRIPT_FIELDS.map((f) => f[0])) {
    const s = sc.script;
    if (!s) return '';
    const rows = SCRIPT_FIELDS.filter(([k]) => keys.includes(k) && s[k]);
    return rows.length ? h('dl', { class: 'script' }, ...rows.flatMap(([k, l]) => [h('dt', {}, l), h('dd', {}, s[k])])) : '';
  }
  function showScript(sc: Scenario) {
    view(sc, 'Rettungsanker und Figurant',
      h('div', { class: 'presScript' }, scriptList(sc, ['saverLife', 'saverScenario', 'codeword', 'patient', 'roleplay', 'crew', 'props']) || h('p', {}, 'Für dieses Szenario ist kein Skript hinterlegt (Bearbeiten → Durchführung).')));
  }
  function showInfo(sc: Scenario) {
    present(sc, 'info');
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
    // sofort umschalten und einpassen, nicht erst im nächsten Bild: im Hintergrund drosselt der Browser
    // requestAnimationFrame, dann stand bis zum nächsten Takt (500 ms) die Bibliothek bzw. die Startseite mit
    // Scrollbalken da und sprang danach um. fitAll danach noch einmal: den Reiter macht ein späterer Refresher sichtbar.
    ctx.refreshNow();
    fitAll();
  }
  /** Ablauf des Szenarios auf der Startseite: Phasen nebeneinander mit Zustand und Übergängen (Rettungsanker nicht) */
  function flowBox(sc: Scenario) {
    const no = (id: string) => (id === 'end' ? 'Ende' : String(sc.phases.findIndex((p) => p.id === id) + 1));
    return h('div', { class: 'prepFlow' },
      h('div', { class: 'secHead' }, h('b', {}, 'Ablauf'), h('small', {}, `${sc.phases.length} Phase${sc.phases.length === 1 ? '' : 'n'} · Zustand und wann es weitergeht`)),
      h('ol', { style: `--rows: ${Math.ceil(sc.phases.length / 2)}` }, ...sc.phases.map((ph, i) => {
        const nx = ph.next.filter(regular);
        return h('li', {},
          h('div', { class: 'fh' }, h('i', {}, String(i + 1)), h('b', { title: ph.name }, ph.name)),
          h('small', { class: 'st', title: stateLine(normalizePatient(full(ph.p))) }, stateLine(normalizePatient(full(ph.p)))),
          nx.length ? h('ul', {}, ...nx.map((t) => { const x = t.kind === 'manual' ? `${t.label || 'Weiter'} (Instruktor)` : triggerText(t); return h('li', { title: x }, h('span', { class: 'to' }, `→ ${no(t.to)}`), ' ', x); }))
            : h('ul', {}, h('li', {}, h('span', { class: 'to' }, '→ Ende'), ' Debriefing')),
          h('span', { class: 'tos', title: nx.map((t) => `→ ${no(t.to)}: ${t.kind === 'manual' ? t.label || 'Weiter' : triggerText(t)}`).join('\n') || '→ Ende' }, nx.length ? nx.map((t) => `→ ${no(t.to)}`).join('  ') : '→ Ende'));
      })));
  }
  let prepNo = 0;
  function renderPrep() {
    prepNo++;
    prepPage.innerHTML = '';
    startBtn = startNote = null;
    if (!prep) return;
    const pr = prep;
    const sc = pr.sc;
    if (shownFor !== sc.id) { shown.clear(); shownFor = sc.id; }
    const n = sc.phases.length;
    const tile = (kind: 'dispatch' | 'plenum' | 'figurant', no: string, title: string, sub: string) => {
      const done = shown.has(kind);
      const b = btn(h('span', {}, h('i', {}, done ? '✓' : no), h('b', {}, title), h('small', {}, done ? 'gezeigt · nochmal' : sub)), `prepTile${done ? ' done' : ''}`, () => present(sc, kind), `${title} zeigen`);
      b.dataset.kind = kind;
      return b;
    };
    // Instruktor-Infos: Hintergrund, Lernziele, Skript, Ablauf – nicht für die Teilnehmer
    const infoTile = btn(h('span', {}, h('i', {}, 'i'), h('b', {}, 'Instruktor-Infos'), h('small', {}, 'Hintergrund, Lernziele, Skript, Ablauf')), 'prepTile info',
      () => present(sc, 'info'), 'Instruktor-Infos – nur für den Instruktor');
    infoTile.dataset.kind = 'info';
    const sw = h('input', { type: 'checkbox' }) as HTMLInputElement;
    sw.checked = pr.sensorsOff;
    sw.addEventListener('change', () => { pr.sensorsOff = sw.checked; persistPrep(); });
    startBtn = btn(h('span', {}, h('b', {}, 'Szenario starten')), 'mbtn primary wide startBtn', () => {
      if (checkScenario(sc).some((i) => i.level === 'error')) { ctx.toast('Szenario hat Fehler – bitte bearbeiten'); return; }
      start(sc, pr.sensorsOff, pr.team);
    });
    // Team: RS immer; NFS und Notfallkompetenzen nur, wenn sie mitspielen – sonst werden ihre Maßnahmen nicht erwartet
    const nHidden = h('small', { class: 'teamNote' });
    const lvCount = (t: Level[]) => sc.phases.reduce((a, ph) => a + ph.checks.filter((c) => !expected(c, t)).length, 0);
    const showCount = () => { const n = lvCount(pr.team); setText(nHidden, n ? `${n} Maßnahme${n === 1 ? '' : 'n'} nicht erwartet` : 'alle Maßnahmen erwartet'); nHidden.title = n ? 'Maßnahmen höherer Kompetenzstufen werden bei diesem Niveau nicht erwartet' : ''; };
    const teamRow = levelSeg('Niveau', () => pr.team, (t) => { pr.team = t; persistPrep(); showCount(); });
    showCount();
    startNote = h('p', { class: 'startNote' }, 'Start setzt das Gerät in den Ausgangszustand und leert Journal und Szenariouhr.');
    prepPage.append(
      h('div', { class: 'prepHead' },
        btn('‹', 'backBtn', () => { prep = null; persistPrep(); ctx.refresh(); }, 'Zurück zur Liste'),
        h('div', { class: 'lt' }, h('b', {}, sc.name), h('small', {}, [sc.category, sc.difficulty, `${n} Phase${n === 1 ? '' : 'n'}`].filter(Boolean).join(' · ')))),
      dispatchCard(sc),
      h('div', { class: 'secHead' }, h('b', {}, 'Vor dem Start'), h('small', {}, 'Infos nur für Sie · Kacheln 1–3 zum Zeigen öffnen')),
      h('div', { class: 'prepTiles' },
        infoTile,
        tile('dispatch', '1', 'Einsatzmeldung', 'Alarmkarte'),
        tile('figurant', '2', 'Figurant', 'Rolle, Antworten, Codewort'),
        tile('plenum', '3', 'Plenum', 'Beobachtungsaufträge')),
      flowBox(sc),
      h('div', { class: 'prepStart' },
        // Niveau und Sensoren in einer Zeile (Platz für den Ablauf)
        h('div', { class: 'prepOpts' },
          h('div', { class: 'teamBox' }, h('span', { class: 'lbl' }, 'Niveau'), teamRow, h('div', { class: 'teamNotes' }, nHidden, sc.crew ? h('small', { class: 'teamNote', title: `vorgesehen: ${teamText(sc.crew)}` }, `vorgesehen: ${teamText(sc.crew)}`) : '')),
          h('label', { class: 'sw', title: 'Sensoren zu Beginn abnehmen: das Team legt sie selbst an' }, h('span', {}, 'Start ohne Sensoren'), sw)),
        startBtn, startNote));
    fitAll();
  }

  // ───────── Ablauf: Phasenleiste oben, links „Jetzt“ und „Wie geht es weiter?“, rechts die Maßnahmen ─────────
  /** Kopf und Phasenleiste über die ganze Breite */
  const top = h('div', { class: 'runTop' });
  /** Infos im laufenden Szenario: Auswahl als Kacheln in derselben Ansicht wie die Startseite (kein Fenster) */
  function infos(sc: Scenario) {
    const t = (i: string, title: string, sub: string, go: () => void, cls = '') => btn(h('span', {}, h('i', {}, i), h('b', {}, title), h('small', {}, sub)), `prepTile${cls}`, go, title);
    view(sc, 'Infos', h('div', { class: 'prepTiles infoBtns' },
      t('i', 'Instruktor-Infos', 'Lage, Patient, Lernziele, Ablauf', () => showInfo(sc), ' info'),
      t('1', 'Einsatzmeldung', 'Alarmkarte zeigen', () => present(sc, 'dispatch')),
      t('2', 'Figurant', 'Rolle, Antworten, Codewort', () => present(sc, 'figurant')),
      t('3', 'Rettungsanker', 'Life-Saver, Szenario-Saver, Skript', () => showScript(sc))));
  }
  /** Rettungsanker: Anleitung aus dem Skript, Auslöser der aktuellen Phase; Einsatz kommt in den Verlauf (Debriefing) */
  function saverSheet(r: ScenarioRun, kind: Saver, targetOf: (to: string) => string) {
    const ts = r.phase.next.filter((t) => t.saver === kind);
    const txt = scriptSaver(r.sc, kind);
    const name = SAVER_NAME[kind];
    // in derselben Ansicht wie Einsatzmeldung und Figurant (Zurück = abbrechen)
    view(r.sc, `${name} – Szenario ${kind === 'life' ? 'leichter' : 'schwerer'}`, h('div', { class: 'saverModal saverView' },
      h('p', { class: 'hint' }, kind === 'life' ? 'Wenn das Team nicht weiterkommt: Hilfe zu einem positiven Abschluss.' : 'Wenn das Team sehr gut arbeitet: eine Wendung, die das Szenario fordernder macht.'),
      txt ? h('p', { class: 'saverTxt' }, txt) : '',
      ...ts.map((t) => btn(h('span', {}, h('b', {}, t.label || 'Weiter'), h('small', {}, `→ ${targetOf(t.to)}`)), `mbtn wide saverGo ${kind}`, () => {
        closePresent();
        advance(t.to, `${name}: ${t.label || 'Weiter'}`);
      })),
      ts.length ? '' : btn(h('span', {}, h('b', {}, 'Eingesetzt'), h('small', {}, 'im Journal vermerken')), `mbtn wide saverGo ${kind}`, () => {
        closePresent();
        ctx.store.instr(ctx.tNow(), `${name} eingesetzt (Figurant)`);
        persistRun();
        ctx.toast(`${name} im Journal vermerkt`);
        ctx.refresh();
      })));
  }
  const askEnd = () => ctx.confirmDo('Szenario beenden?', 'Der Ablauf endet hier, danach folgt das Debriefing. Der Patientenzustand am Gerät bleibt.', 'Beenden', () => advance('end', 'abgebrochen'));
  /** Phasenleiste: Stationen mit Verbindungen – erledigt grün, aktuell rot, mögliche nächste gestrichelt */
  function track(r: ScenarioRun) {
    const sc = r.sc;
    const cur = r.ended ? '' : r.st.phase;
    // „möglich“ nur auf dem regulären Weg – Ziele der Rettungsanker (Saver) verleiten sonst zum Abkürzen
    const nextIds = new Set(r.ended ? [] : r.phase.next.filter(regular).map((t) => t.to));
    const lastAt = (id: string) => [...r.st.path].reverse().find((x) => x.phase === id)?.at;
    const nodes = sc.phases.map((p, i) => {
      const at = lastAt(p.id);
      const state = p.id === cur ? 'cur' : at !== undefined ? 'done' : nextIds.has(p.id) ? 'next' : '';
      const el = btn(h('span', {}, h('i', {}, state === 'done' ? '✓' : String(i + 1)), h('span', { class: 'nl' }, h('b', {}, p.name), h('small', {}, state === 'cur' ? 'jetzt' : at !== undefined ? mmss(Math.max(0, at - r.st.startedAt)) : nextIds.has(p.id) ? 'möglich' : ''))),
        `node ${state}`, () => jumpTo(p.id), state === 'cur' ? `${i + 1} · ${p.name} (aktuell)` : `${i + 1} · ${p.name} – antippen: dorthin springen`);
      el.dataset.id = p.id;
      if (r.ended || state === 'cur') el.setAttribute('aria-disabled', 'true');
      return el;
    });
    const endState = r.ended ? 'done' : nextIds.has('end') ? 'next' : '';
    const endNode = btn(h('span', {}, h('i', {}, '■'), h('b', {}, 'Ende'), h('small', {}, r.ended && r.st.endedAt ? mmss(Math.max(0, r.st.endedAt - r.st.startedAt)) : '')), `node end ${endState}`, () => { if (!r.ended) askEnd(); }, 'Szenario beenden');
    const nav = h('nav', { class: 'track', 'aria-label': 'Phasen des Szenarios' }, ...nodes, endNode);
    // viele Phasen: Leiste scrollt waagrecht – aktuelle Phase in die Mitte (nur die Leiste, nicht die Seite)
    requestAnimationFrame(() => {
      const c = nav.querySelector<HTMLElement>('.node.cur') ?? endNode;
      if (nav.scrollWidth > nav.clientWidth) nav.scrollLeft = c.offsetLeft - (nav.clientWidth - c.offsetWidth) / 2;
    });
    return nav;
  }
  /** Linke Spalte des Ablaufs für eine Phase: Phase (Name, Beschreibung) und „Wie geht es weiter?“ */
  function phaseBlocks(r: ScenarioRun, ph: Phase, idx: number) {
    const sc = r.sc;
    // Jetzt: aktuelle Phase mit Zeit und Patientenbeschreibung
    const phaseTime = h('time');
    const phaseBox = (h('div', { class: 'phaseBox' },
      // eine Zeile: Name links, Nummer und Dauer rechts
      h('div', { class: 'phTitle' }, h('b', { class: 'phName' }, ph.name), h('span', {}, `Phase ${idx + 1}/${sc.phases.length} · seit `, phaseTime)),
      ph.note ? h('p', { class: 'note' }, ph.note) : ''));
    // Wie geht es weiter? Manuelle Schritte als Knöpfe (bei Verzweigung nebeneinander), Auslöser mit Fortschritt
    const trigs: Live['trigs'] = [];
    const mans = h('div', { class: 'nexts' });
    const autos = h('div', { class: 'nexts' });
    const phaseNo = (id: string) => { const i = sc.phases.findIndex((p) => p.id === id); return i < 0 ? '' : `${i + 1} · `; };
    const targetOf = (to: string) => (to === 'end' ? 'Ende' : `${phaseNo(to)}${phaseName(to)}`);
    // Ziel ausgeschrieben („Phase 3: Name“) und als Nummer wie in der Phasenleiste – Phasennamen enthalten selbst „·“
    const noOf = (to: string) => (to === 'end' ? '' : String(sc.phases.findIndex((p) => p.id === to) + 1));
    const goalOf = (to: string) => (to === 'end' ? 'Ende des Szenarios, dann Debriefing' : `Phase ${noOf(to)}: ${phaseName(to)}`);
    const badge = (to: string) => h('span', { class: `to${to === 'end' ? ' end' : ''}`, 'aria-hidden': 'true' }, to === 'end' ? '■' : noOf(to));
    const cap = (x: string) => x.charAt(0).toUpperCase() + x.slice(1);
    for (const t of ph.next.filter(regular)) {
      const target = targetOf(t.to);
      // eine Zeile je Möglichkeit: links das Ziel (Nummer), Mitte Bedingung und Ziel, rechts der Knopf
      if (t.kind === 'manual') {
        mans.appendChild(h('div', { class: 'trig man' }, badge(t.to),
          h('div', { class: 'tt' }, h('b', {}, t.label || 'Weiter'), h('span', {}, h('em', {}, 'Sie entscheiden'), ` → ${goalOf(t.to)}`)),
          h('div', { class: 'tr' }, btn(t.to === 'end' ? 'Beenden' : `Weiter zu ${noOf(t.to)}`, 'chip goBtn', () => advance(t.to, t.label || 'Weiter'), `${t.label || 'Weiter'} → ${target}`))));
        continue;
      }
      const prog = h('small');
      const bar = h('i');
      autos.appendChild(h('div', { class: 'trig' }, badge(t.to),
        h('div', { class: 'tt' }, h('b', {}, cap(triggerText(t))), h('span', {}, h('em', {}, 'Automatisch'), ` → ${goalOf(t.to)}`), h('div', { class: 'tbar' }, bar)),
        h('div', { class: 'tr' }, prog, btn('Sofort', 'chip', () => advance(t.to, `${triggerText(t)} (Instruktor)`), `Nicht abwarten – sofort: ${target}`))));
      trigs.push({ t, prog, bar });
    }
    if (!ph.next.length) mans.appendChild(h('div', { class: 'trig man' }, badge('end'),
      h('div', { class: 'tt' }, h('b', {}, 'Letzte Phase'), h('span', {}, h('em', {}, 'Sie entscheiden'), ` → ${goalOf('end')}`)),
      h('div', { class: 'tr' }, btn('Beenden', 'chip goBtn', () => advance('end', 'Instruktor'), 'Szenario beenden → Debriefing'))));
    // Rettungsanker (rechts in der Titelzeile, kein eigener Platz): Szenario leichter oder schwerer machen – je nachdem,
    // wie das Team arbeitet. Abkürzungen stehen bewusst nicht als großer Knopf beim regulären Weg.
    const saverBtn = (kind: Saver) => {
      const ts = ph.next.filter((t) => t.saver === kind);
      const txt = scriptSaver(sc, kind);
      const what = ts.length ? ts.map((t) => `${t.label || 'Weiter'} → ${targetOf(t.to)}`).join('; ') : txt || 'nicht hinterlegt';
      const b = btn(h('b', {}, SAVER_NAME[kind]), `chip saver ${kind}${ts.length ? ' go' : ''}`, () => saverSheet(r, kind, targetOf),
        `${kind === 'life' ? 'Team kommt nicht weiter: leichter' : 'Team ist sehr gut: schwerer'} – ${what}`);
      if (!ts.length && !txt) b.disabled = true;
      return b;
    };
    const nextBox = (h('div', { class: 'nextBox' },
      h('div', { class: 'sectionTitle nextHead' }, h('span', {}, 'Wie geht es weiter?'), h('span', { class: 'savers', role: 'group', 'aria-label': 'Rettungsanker' }, saverBtn('life'), saverBtn('scenario'))),
      mans.childElementCount ? mans : '', autos.childElementCount ? autos : ''));
    return { phaseBox, nextBox, phaseTime, trigs };
  }
  /** Platz für Phase + „Wie geht es weiter?“ so hoch wie in der größten Phase des Szenarios: Beim Phasenwechsel
   *  bleiben die Vitalwerte (und ihre −/+-Tasten) darunter an derselben Stelle. Gemessen wird jede Phase einmal,
   *  unsichtbar in derselben Breite; neu bei anderer Breite. */
  let reserved = { key: '', px: 0 };
  function reserveHeight(r: ScenarioRun) {
    const w = page.clientWidth;
    if (!w || !page.isConnected) { page.style.minHeight = ''; return; }
    const key = `${r.sc.id}|${r.sc.phases.length}|${w}`;
    if (reserved.key !== key) {
      const probe = h('div', { class: 'run', 'aria-hidden': 'true' });
      probe.style.cssText = `position:absolute;left:0;top:0;width:${w}px;visibility:hidden;pointer-events:none`;
      page.parentElement!.appendChild(probe);
      let max = 0;
      r.sc.phases.forEach((p, i) => {
        const b = phaseBlocks(r, p, i);
        probe.replaceChildren(b.phaseBox, b.nextBox);
        max = Math.max(max, probe.getBoundingClientRect().height);
      });
      probe.remove();
      reserved = { key, px: Math.ceil(max) };
    }
    page.style.minHeight = `${reserved.px}px`;
  }
  new ResizeObserver(() => { if (run && !run.ended && live) reserveHeight(run); }).observe(page);
  function build() {
    page.innerHTML = '';
    page.style.minHeight = '';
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
        !r.ended ? btn('Beenden', 'chip endBtn', askEnd, 'Szenario beenden – danach Debriefing') : '',
        btn('Abschließen …', 'chip finBtn', () => ctx.finish(), 'Szenario, Debriefing und Patient zurücksetzen – zurück zum Start')),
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
    const blk = phaseBlocks(r, ph, r.index);
    page.append(blk.phaseBox, blk.nextBox);
    const { phaseTime, trigs } = blk;
    reserveHeight(r);
    const count = h('small');
    const cbar = h('i');
    checksPage.appendChild(h('div', { class: 'secHead' }, h('b', {}, 'Erwartete Maßnahmen'), count, h('small', {}, 'antippen = abhaken')));
    if (ph.checks.some(r.expects)) checksPage.appendChild(h('div', { class: 'cbar' }, cbar));
    const checks: Live['checks'] = [];
    const cl = h('div', { class: 'checks' });
    ph.checks.forEach((c, i) => {
      if (!r.expects(c)) return; // Kompetenz spielt nicht mit
      const small = h('small');
      const el = btn(h('span', { class: 'box' }), 'chk', () => {
        const on = !r.st.checks[r.checkKey(i)];
        r.toggle(i, ctx.tNow());
        ctx.linkCheck?.(c, on);
        persistRun();
        ctx.refresh();
      });
      el.append(h('span', { class: 'txt' }, c.text, c.lv ? h('em', { class: 'lv', title: LEVEL_LABEL[c.lv] }, LEVEL_SHORT[c.lv]) : ''), small);
      cl.appendChild(el);
      checks.push({ el, small, i, c });
    });
    if (!checks.length) cl.appendChild(h('div', { class: 'empty small' }, ph.checks.length ? 'keine für dieses Niveau' : 'keine festgelegt'));
    checksPage.appendChild(cl);
    live = { phaseTime, checks, trigs, count, total, cbar };
    fitAll();
  }
  /** Alles auf einen Blick: passt der Inhalt nicht, stufenweise kompakter (nur beim Aufbau oder bei anderer Fenstergröße,
   *  nie beim Antippen – so springt nichts). Maßnahmen: c1 ohne Zeitspalte, enger; c2 zusätzlich kleinere Schrift.
   *  Ablauf der Startseite: dense eine Zeile je Phase, dense2 zusätzlich zweispaltig. */
  const overflows = (e: HTMLElement) => e.scrollHeight > e.clientHeight + 1;
  function fitLevels(host: HTMLElement, levels: string[], over: () => boolean) {
    host.classList.remove(...levels.filter(Boolean));
    for (const l of levels) {
      if (l) host.classList.add(l);
      if (!over()) return;
    }
  }
  /** Startknopf und Hinweis darunter – vor fitAll, weil der Hinweis die Höhe der Startseite mitbestimmt */
  function updateStart() {
    if (!startBtn || !startNote || !startBtn.isConnected) return;
    const s = ctx.snap();
    const on = ctx.online();
    startBtn.disabled = !on;
    setText(startNote, !on ? 'Kein Gerät verbunden – Start möglich, sobald das Gerät verbunden ist.'
      : s?.display.power === 'off' ? 'Das Gerät ist aus: Der Patient wird vorbereitet, das Team schaltet den Monitor selbst ein.' : 'Start setzt das Gerät in den Ausgangszustand und leert Journal und Szenariouhr.');
  }
  function fitAll() {
    const M = page.closest('#main') as HTMLElement | null;
    if (!M || !M.clientHeight) return;
    const ol = prepPage.querySelector<HTMLElement>('.prepFlow > ol');
    const key = `${rebuildKey}|${prepNo}|${prep?.sc.id ?? ''}|${!!ol?.offsetParent}|${!!checksPage.offsetParent}|${M.clientWidth}x${M.clientHeight}`;
    if (key === fitKey) return;
    fitKey = key;
    if (ol?.offsetParent) {
      // je Szenario und Fenstergröße einmal bestimmt: ein Neuaufbau (z. B. „gezeigt“ an einer Kachel) ändert nichts
      const fk = `${prep?.sc.id}|${M.clientWidth}x${M.clientHeight}`;
      const known = flowLevel.get(fk);
      if (known !== undefined) { ol.classList.remove('dense', 'dense2'); if (known) ol.classList.add(...known.split(' ')); }
      else { fitLevels(ol, ['', 'dense', 'dense2'], () => overflows(ol)); flowLevel.set(fk, Array.from(ol.classList).filter((c) => c.startsWith('dense')).join(' ')); }
    }
    if (checksPage.offsetParent) { checksPage.classList.remove('c1', 'c2'); if (overflows(M)) fitLevels(checksPage, ['', 'c1', 'c2'], () => overflows(M)); }
  }
  ctx.refreshers.push(() => {
    const key = run ? `${run.sc.id}|${run.st.phase}|${run.st.path.length}|${run.ended}` : 'none';
    if (key !== rebuildKey) { rebuildKey = key; build(); }
    updateStart();
    fitAll();
    if (!run || run.ended || !live) return;
    const now = ctx.tNow();
    setText(live.phaseTime, mmss(Math.max(0, now - run.st.phaseAt)));
    setText(live.total, mmss(Math.max(0, now - run.st.startedAt)));
    let done = 0;
    for (const c of live.checks) {
      const st = run.st.checks[run.checkKey(c.i)];
      if (st) done++;
      c.el.classList.toggle('done', !!st);
      // rechts in fester Breite (kein Umbruch, kein Springen): Zeit des Häkchens bzw. „automatisch“; Details im Tooltip
      const how = c.c.auto ? `automatisch: ${c.c.auto === 'event' ? `Ereignis „${c.c.ev}“` : AUTO_LABEL[c.c.auto]}` : '';
      const at = st ? mmss(Math.max(0, st.at - run.st.startedAt)) : '';
      setText(c.small, st ? (st.auto ? `Gerät ${at}` : `✓ ${at}`) : c.c.auto ? 'automatisch' : '');
      const tip = st ? `abgehakt bei ${at}${st.auto ? ' · am Gerät erkannt' : ''}` : how;
      if (c.el.title !== tip) c.el.title = tip;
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
  const libSelect = (opts: [string, string][], cur: string, on: (v: string) => void) => {
    const el = h('select') as HTMLSelectElement;
    for (const [v, l] of opts) { const o = h('option', { value: v }, l) as HTMLOptionElement; if (v === cur) o.selected = true; el.appendChild(o); }
    el.addEventListener('change', () => on(el.value));
    return el;
  };
  /** Filter der Liste: Suche, Fachkategorie, Einsatzcode, Schwierigkeit ('' = alle) */
  const libFilter = { q: '', cat: '', code: '', diff: '', pat: '' };
  /** Code-Farbe wie auf der Alarmkarte: A Notarzt rot, B Rettung orange, sonst grau */
  const codeTone = (c: string | undefined) => (!c ? 'none' : c.startsWith('A') ? 'a' : c.startsWith('B') ? 'b' : c.startsWith('MANV') ? 'a' : 'x');
  function renderLib() {
    libKey = libStateKey();
    libPage.innerHTML = '';
    const list0 = all();
    const catOf = (sc: Scenario) => (sc.builtin ? sc.category : 'Eigene Szenarien');
    // Kategorien in fachlicher Reihenfolge, weitere alphabetisch, eigene am Ende
    const present = new Set(list0.map(catOf));
    const catList = [...CATEGORIES.filter((c) => present.has(c)), ...[...present].filter((c) => !CATEGORIES.includes(c) && c !== 'Eigene Szenarien').sort((a, b) => a.localeCompare(b, 'de')), 'Eigene Szenarien'];
    const codes = DISPATCH_CODES.map((c) => c[1]).filter((c) => list0.some((sc) => sc.dispatch?.code === c));
    if (libFilter.cat && !catList.includes(libFilter.cat)) libFilter.cat = '';
    if (libFilter.code && !codes.includes(libFilter.code)) libFilter.code = '';
    const catSel = libSelect([['', 'Alle Kategorien'], ...catList.map((c) => [c, `${c} (${list0.filter((sc) => catOf(sc) === c).length})`] as [string, string])], libFilter.cat, (v) => { libFilter.cat = v; fill(); });
    catSel.setAttribute('aria-label', 'Kategorie');
    const codeSel = libSelect([['', 'Alle Einsatzcodes'], ...codes.map((c) => [c, dispatchCode(c)] as [string, string])], libFilter.code, (v) => { libFilter.code = v; fill(); });
    codeSel.setAttribute('aria-label', 'Einsatzcode');
    const search = h('input', { type: 'search', class: 'libSearch', placeholder: 'Suchen: Titel, Stichwort, Patient …', 'aria-label': 'Szenarien durchsuchen', value: libFilter.q }) as HTMLInputElement;
    search.value = libFilter.q;
    search.addEventListener('input', () => { libFilter.q = search.value; fill(); });
    // Schwierigkeit als Segmentschalter
    const diffBox = h('div', { class: 'seg diffSeg', role: 'group', 'aria-label': 'Schwierigkeit' });
    for (const [v, l] of [['', 'Alle'], ...DIFFICULTIES.map((x) => [x, x])] as [string, string][]) {
      const b = btn(l, v, () => { libFilter.diff = v; fill(); });
      b.dataset.diff = v;
      diffBox.appendChild(b);
    }
    // Patient: Erwachsen oder Kind
    const patBox = h('div', { class: 'seg patSeg', role: 'group', 'aria-label': 'Patient' });
    for (const [v, l] of [['', 'Alle'], ['adult', 'Erwachsen'], ['child', 'Kind']] as [string, string][]) {
      const b = btn(l, v, () => { libFilter.pat = v; fill(); });
      b.dataset.pat = v;
      patBox.appendChild(b);
    }
    const count = h('span', { class: 'libCount' });
    const reset = btn('Filter aufheben', 'textBtn libReset', () => { libFilter.q = libFilter.cat = libFilter.code = libFilter.diff = libFilter.pat = ''; search.value = ''; catSel.value = ''; codeSel.value = ''; fill(); });
    const body = h('div', { class: 'libBody' });
    libPage.append(
      h('div', { class: 'libHead' },
        h('div', { class: 'libTools' },
          h('div', { class: 'lt' }, h('b', {}, 'Szenarien'), count),
          reset,
          btn('＋ Neu', 'chip', () => openEditor(emptyScenario(), true)),
          btn('Importieren', 'chip', () => fileIn.click())),
        h('div', { class: 'libFilter', role: 'search' }, search, catSel, codeSel, diffBox, patBox)),
      body);
    function card(sc: Scenario) {
      const cur = (run && !run.ended && run.sc.id === sc.id) || prep?.sc.id === sc.id;
      const code = sc.dispatch?.code;
      const row = h('div', { class: `libRow${sc.difficulty ? ` ${sc.difficulty}` : ''}${cur ? ' cur' : ''}`, role: 'button', tabindex: '0', 'aria-label': `${sc.name} vorbereiten` },
        h('div', { class: 'libTop' },
          code ? h('span', { class: `code ${codeTone(code)}`, title: dispatchCode(code) }, code) : '',
          sc.difficulty ? h('span', { class: 'diff', title: `Schwierigkeit: ${sc.difficulty}` }, sc.difficulty) : '',
          h('span', { class: 'sp' }),
          btn('Bearbeiten', 'textBtn edit', () => openEditor(sc.builtin ? copyScenario(sc, sc.name) : sc, !!sc.builtin), sc.builtin ? 'Als eigene Kopie bearbeiten' : 'Bearbeiten')),
        h('b', {}, sc.name),
        h('small', { class: 'kw' }, sc.dispatch?.keyword || sc.briefing || 'ohne Einsatzmeldung'),
        sc.dispatch?.patient ? h('small', { class: 'pt' }, sc.dispatch.patient) : '');
      row.addEventListener('click', (e) => { if (!(e.target as HTMLElement).closest('.edit')) prepare(sc); });
      row.addEventListener('keydown', (e) => { if (e.target === row && (e.key === 'Enter' || e.key === ' ')) { e.preventDefault(); prepare(sc); } });
      return row;
    }
    function fill() {
      const q = libFilter.q.trim().toLowerCase();
      const hit = (sc: Scenario) => !q || [sc.name, sc.dispatch?.keyword, sc.dispatch?.patient, sc.briefing, catOf(sc), sc.dispatch?.code].some((x) => x?.toLowerCase().includes(q));
      const shown = list0.filter((sc) => (!libFilter.cat || catOf(sc) === libFilter.cat) && (!libFilter.code || sc.dispatch?.code === libFilter.code) && (!libFilter.diff || sc.difficulty === libFilter.diff) && (!libFilter.pat || isChildScenario(sc) === (libFilter.pat === 'child')) && hit(sc));
      const filtered = !!(q || libFilter.cat || libFilter.code || libFilter.diff || libFilter.pat);
      setText(count, filtered ? `${shown.length} von ${list0.length}` : `${list0.length}`);
      reset.classList.toggle('off', !filtered);
      reset.tabIndex = filtered ? 0 : -1;
      diffBox.querySelectorAll<HTMLButtonElement>('button').forEach((b) => { const on = b.dataset.diff === libFilter.diff; b.classList.toggle('on', on); b.setAttribute('aria-pressed', String(on)); });
      patBox.querySelectorAll<HTMLButtonElement>('button').forEach((b) => { const on = b.dataset.pat === libFilter.pat; b.classList.toggle('on', on); b.setAttribute('aria-pressed', String(on)); });
      body.innerHTML = '';
      const cats = new Map<string, Scenario[]>(catList.map((c) => [c, []]));
      for (const sc of shown) cats.get(catOf(sc))!.push(sc);
      for (const [cat, l] of cats) {
        const ownEmpty = cat === 'Eigene Szenarien' && !filtered;
        if (!l.length && !ownEmpty) continue;
        const grid = h('div', { class: 'libList' }, ...l.map(card));
        if (!l.length) grid.appendChild(h('div', { class: 'empty' }, 'Noch keine eigenen. „＋ Neu“ oder „Bearbeiten“ bei einem mitgelieferten Szenario.'));
        body.append(h('div', { class: 'libCat' }, h('b', {}, cat), h('small', {}, `${l.length}`)), grid);
      }
      if (!shown.length) body.appendChild(h('div', { class: 'empty libNone' }, 'Kein Szenario passt zum Filter.'));
      if (own.length) body.appendChild(h('div', { class: 'libFoot' }, btn('Eigene Szenarien exportieren', 'textBtn', () => ctx.download(new Blob([exportScenarios(own)], { type: 'application/json' }), 'szenarien.json'))));
    }
    fill();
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
      // Kategorie: Auswahlliste (eine <datalist> öffnet Chrome an falscher Stelle und filtert auf den aktuellen Wert)
      const cats = [...new Set(all().map((s) => s.category).concat('Eigene Szenarien', w.category).filter(Boolean))].sort((a, b) => a.localeCompare(b, 'de'));
      const NEW = '\u0000neu';
      const catNew = h('input', { type: 'text', maxlength: '40', placeholder: 'Name der neuen Kategorie', 'aria-label': 'Neue Kategorie' }) as HTMLInputElement;
      catNew.hidden = true;
      catNew.addEventListener('input', () => { w.category = catNew.value.trim() || 'Eigene Szenarien'; validate(); });
      const catSel = libSelect([...cats.map((c) => [c, c] as [string, string]), [NEW, '＋ Neue Kategorie …']], w.category, (v) => {
        catNew.hidden = v !== NEW;
        if (v === NEW) { catNew.value = ''; catNew.focus(); } else w.category = v;
        validate();
      });
      catSel.setAttribute('aria-label', 'Kategorie');
      const catField = h('label', { class: 'field' }, h('span', {}, 'Kategorie'), h('div', { class: 'catPick' }, catSel, catNew));
      const d = () => (w.dispatch ??= { keyword: '', location: '', patient: '', units: '' });
      const dField = (label: string, k: keyof NonNullable<Scenario['dispatch']>, ph: string, max: number) => text(label, () => w.dispatch?.[k] ?? '', (v) => { d()[k] = v; }, false, max, ph);
      box.append(
        h('div', { class: 'edGrid' }, text('Name', () => w.name, (v) => { w.name = v; }, false, 80), catField,
          h('label', { class: 'field' }, h('span', {}, 'Schwierigkeit'), (() => {
            const sel = select<string>([['', '–'], ...DIFFICULTIES.map((x) => [x, x] as [string, string])], w.difficulty ?? '', (v) => { if (v) w.difficulty = v as Difficulty; else delete w.difficulty; });
            sel.setAttribute('aria-label', 'Schwierigkeit');
            return sel;
          })())),
        h('label', { class: 'sw' }, h('span', {}, 'Sensoren zu Beginn abgenommen'), sw),
        section('Einsatzmeldung', w.dispatch?.keyword || (w.briefing ? w.briefing.slice(0, 60) : 'Alarmkarte für die Teilnehmer'),
          h('div', { class: 'edGrid two' },
            h('label', { class: 'field' }, h('span', {}, 'Einsatzcode'), (() => {
              const sel = select([['', 'ohne Code'], ...DISPATCH_CODES.map((c) => [c[1], `${c[1]} – ${c[2]}`] as [string, string])], w.dispatch?.code ?? '', (v) => { if (v) d().code = v; else if (w.dispatch) delete w.dispatch.code; validate(); });
              sel.setAttribute('aria-label', 'Einsatzcode');
              return sel;
            })()),
            dField('Stichwort', 'keyword', 'z. B. Brustschmerz, kaltschweißig', 120), dField('Einsatzort', 'location', 'z. B. Wohnung, 2. Stock – Lindenweg 4', 160),
            dField('Patient', 'patient', 'z. B. männlich, 58 Jahre', 120), dField('Alarmiert', 'units', 'z. B. RTW, NEF', 120)),
          text('Meldebild (wird vorgelesen)', () => w.briefing, (v) => { w.briefing = v; }, true)),
        section('Für den Instruktor', w.goals.length ? `${w.goals.length} Lernziel${w.goals.length === 1 ? '' : 'e'}` : 'Hintergrund, Lösung, Lernziele',
          text('Hintergrund und Lösung', () => w.info, (v) => { w.info = v; }, true),
          text('Lernziele medizinisch (eines je Zeile)', () => w.goals.join('\n'), (v) => { w.goals = v.split('\n').map((x) => x.trim()).filter(Boolean); }, true),
          text('Lernziele CRM und Human Factors (eines je Zeile)', () => (w.goalsCrm ?? []).join('\n'), (v) => { const l = v.split('\n').map((x) => x.trim()).filter(Boolean); if (l.length) w.goalsCrm = l; else delete w.goalsCrm; }, true, 4000, 'z. B. Fixierungsfehler vermeiden')),
        section('Durchführung', w.script?.crew || (w.script ? 'Skript hinterlegt' : 'Plenum, Figurant, Requisiten, Rettungsanker'),
          crewPick(w),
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
        // Stufe und Obergrenze in einer Auswahl: „NFS bis NFS“ = Alternative, die ab NKA durch die AML-II-Gabe ersetzt wird
        const lvOpts: [string, string][] = [['', 'RS'], ...LEVELS.map((l) => [l, LEVEL_SHORT[l]] as [string, string]),
          ...LEVEL_RANGES.map(([a, b]) => [`${a}|${b}`, a === b ? `nur ${LEVEL_SHORT[a]}` : `${LEVEL_SHORT[a]}–${LEVEL_SHORT[b]}`] as [string, string])];
        const lv = select(lvOpts, c.bis ? `${c.lv ?? ''}|${c.bis}` : c.lv ?? '', (v) => {
          const [a, b] = v.split('|');
          if (a) c.lv = a as Level; else delete c.lv;
          if (b) c.bis = b as Level; else delete c.bis;
        });
        lv.title = 'Kompetenz: Maßnahme wird nur erwartet, wenn sie im Team mitspielt; „nur …“ bzw. „…–…“: entfällt, wenn eine höhere Stufe mitspielt (deren Alternative gilt)';
        lv.setAttribute('aria-label', 'Kompetenz');
        const row = h('div', { class: 'edRow' }, t, lv, a);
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
          if (v !== 'manual') delete t.saver;
          if (v === 'time' && !t.s) t.s = 120;
          if (v === 'event' && !t.ev) t.ev = EVENT_KINDS[1];
          render();
        });
        const row = h('div', { class: 'edRow' }, kind);
        if (t.kind === 'manual') {
          const l = h('input', { type: 'text', maxlength: '60', placeholder: 'Beschriftung (z. B. „Atropin gegeben“)' }) as HTMLInputElement;
          l.value = t.label ?? '';
          l.addEventListener('input', () => { if (l.value.trim()) t.label = l.value; else delete t.label; });
          // regulärer Weg oder Rettungsanker (erscheint im Ablauf getrennt unter „Rettungsanker“)
          const way = select([['', 'regulär'], ['life', 'Life-Saver (leichter)'], ['scenario', 'Szenario-Saver (schwerer)']] as [string, string][], t.saver ?? '', (v) => {
            if (v === 'life' || v === 'scenario') t.saver = v; else delete t.saver;
            validate();
          });
          way.setAttribute('aria-label', 'Weg');
          row.append(l, way);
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
    prepare,
    /** Daten für das Debriefing: laufendes/beendetes Szenario, sonst das zuletzt verlassene, sonst die freie Übung */
    debriefData: (): DebriefData | null => (run ? fromRun(run, ctx.store.list(), vitals, ctx.tNow()) : lastData ?? fromExercise(ctx.store.list(), null, ctx.tNow(), vitals)),
    summary: () => (run ? { title: run.sc.name, lines: run.summary(), score: run.score() } : null),
    /** Übung abschließen: Szenario, Vorbereitung und Debriefing-Daten verwerfen (Gerät setzt der Aufrufer zurück) */
    reset() {
      if (run && !run.ended) releaseShockOutcome();
      cancelDrugs(); lastDrug.clear();
      run = null; prep = null; lastData = null; vitals = []; pendingApply = false;
      shown.clear(); shownFor = '';
      persistRun(); persistPrep(); persistVitals();
      try { localStorage.removeItem(LAST_KEY); } catch { /* privat */ }
      rebuildKey = '';
      ctx.refresh();
    },
    /** für Tests */
    get run() { return run; },
  };
}
