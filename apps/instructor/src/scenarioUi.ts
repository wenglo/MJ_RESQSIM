/**
 * Szenariotraining im Instruktor: Bibliothek (mitgeliefert + eigene, Import/Export), Vorschau/Start, geführter Ablauf
 * (Phase, Hinweise, erwartete Maßnahmen, Auslöser) und Editor. Logik in scenarioModel.ts.
 */
import { normalizePatient, type Sensors } from '@resqsim/sim-core';
import type { Command, Snapshot } from '@resqsim/web-shared/control';
import { vitalDue } from './cprTiming';
import { btn, h, setText } from './dom';
import { helpBtn } from './modal';
import { Draft, EventStore, full, mmss, Preset, type FeedItem } from './instructorModel';
import {
  AUTO_LABEL, BUILTIN, stateLine, isChildScenario, CATEGORIES, DIFFICULTIES, expected, LEVEL_LABEL, LEVEL_SHORT, LEVELS, normTeam, teamText, type Level, DISPATCH_CODES, dispatchCode, checkScenario, copyScenario, emptyScenario, exportScenarios, importScenarios, loadScenarios, newId,
  obsFrom, phaseShockOutcome, regular, sanitizeScenario, saveScenarios, SCENARIO_KEY, SCRIPT_FIELDS, ScenarioRun, triggerProgress, triggerText, triggerWait, nextGroups, stepLabel, nextText, SORTS, sortScenarios, type SortKey,
  type Saver, type Check, type Obs, type Phase, type RunState, type Scenario, type Trigger,
} from './scenarioModel';
import { openScenarioEditor, type EditorEnv } from './scenarioEditor';
import { bzOf, drugOf, drugResponse, DRUG_LABEL, type Drug } from './drugModel';
import { OBSERVERS } from '@resqsim/web-shared/observers';
import { fromExercise, fromRun, type DebriefData, type VitalSample } from './debriefModel';

type Action = [string, string, () => boolean | void];
export interface ScenarioCtx {
  refreshers: (() => void)[];
  /** start of the scenario clock (device time ms), null before it ran: a free exercise counts from there */
  clockStart(): number | null;
  /** the scenario sent a state to the device (phase, drug effect): shown as „Zuletzt gesendet“, ends an offered undo */
  noteSent(what: string): void;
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
  /** the scenario has ended: its time stands still */
  stopClock(): void;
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
  /** von Hand abgehakte/zurückgenommene Maßnahme am Gerät nachbilden (Sensor, HLW, Notarzt) */
  linkCheck?(c: Check, on: boolean): void;
  download(b: Blob, name: string): void;
  exportProtocol(): void;
  /** connected observers per role; null without a hub */
  observers(): string | null;
}

const RUN_KEY = 'resqsim.instructor.run';
/** ids of the scenarios started last (kept after a restart, like the own scenarios) */
const RECENT_KEY = 'resqsim.instructor.recentScenarios';
const RECENT_MAX = 5;
const SORT_KEY = 'resqsim.instructor.librarySort';
/** ausgewähltes, noch nicht gestartetes Szenario (Briefing, Einsatzmeldung) */
const PREP_KEY = 'resqsim.instructor.prep';
/** Vitalverlauf des laufenden Szenarios und Daten des zuletzt verlassenen (für das Debriefing) */
const VITALS_KEY = 'resqsim.instructor.vitals';
const LAST_KEY = 'resqsim.instructor.lastRun';
const VITAL_MS = 5000;
const SENSORS_OFF: Partial<Sensors> = { ecg4: false, ecg6: false, spo2: false, co2: false, nibdCuff: false, padsContact: false, temp1: false, temp2: false, cprSensor: false, electrodesOff: [], electrodesPoor: [] };
const SAVER_NAME: Record<Saver, string> = { life: 'Life-Saver', scenario: 'Szenario-Saver' };
/** in the run: what the key does; the term from the training stands in the view behind it */
const SAVER_DOES: Record<Saver, string> = { life: 'Leichter', scenario: 'Schwerer' };
const scriptSaver = (sc: Scenario, kind: Saver) => ((kind === 'life' ? sc.script?.saverLife : sc.script?.saverScenario) ?? '').trim();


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
        ctx.noteSent(`Wirkung ${DRUG_LABEL[drug]}`);
        ctx.draft.sent(st.p, ctx.tNow());
        ctx.refresh();
      }, Math.max(0, st.atS - elapsed) * 1000));
    }
  }
  let lastObs: Obs | null = null;
  let recentIds: string[] = [];
  try { const l = JSON.parse(localStorage.getItem(RECENT_KEY) ?? '[]') as unknown; if (Array.isArray(l)) recentIds = l.filter((x): x is string => typeof x === 'string').slice(0, RECENT_MAX); } catch { recentIds = []; }
  const noteRecent = (id: string) => {
    recentIds = [id, ...recentIds.filter((x) => x !== id)].slice(0, RECENT_MAX);
    try { localStorage.setItem(RECENT_KEY, JSON.stringify(recentIds)); } catch { /* Speicher voll */ }
  };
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
      run = new ScenarioRun(sc, o.st.startedAt, { ...o.st, endedAt: typeof o.st.endedAt === 'number' ? o.st.endedAt : null, heldAt: typeof o.st.heldAt === 'number' ? o.st.heldAt : undefined, heldMs: typeof o.st.heldMs === 'number' ? o.st.heldMs : undefined });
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
    const p = s.patient;
    if (!vitalDue(vitals[vitals.length - 1], { pulse: p.pulse, rhythm: p.rhythm, cpr: !!p.cpr }, now, VITAL_MS)) return;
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
    if (!ctx.online()) { pendingApply = true; ctx.toast('Kein Monitor verbunden – Phase wird gesendet, sobald er da ist'); return; }
    pendingApply = false;
    // Bezug: Zielzustand des Geräts (laufende Übergänge zu Ende gedacht), nicht ein Zwischenwert
    const cur = first ? full({}) : ctx.draft.base;
    const target = run.target(cur, ph);
    ctx.send({ t: 'shockOutcome', v: phaseShockOutcome(run.sc, ph) });
    ctx.send({ t: 'trend', p: target, durS: ph.durS });
    ctx.noteSent(`Szenario: ${ph.name}`);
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
      ctx.stopClock();
      // Schockreaktion der letzten Phase gilt nach dem Szenario nicht weiter (sonst bekäme freies Üben z. B. ROSC
      // beim nächsten Schock, ohne dass der Instruktor das gewählt hat)
      releaseShockOutcome();
      // Ablauf: nach dem Szenario folgt das Debriefing
      ctx.showDebrief();
    }
    persistRun();
    ctx.saveSession();
    ctx.refresh();
  }
  function start(sc: Scenario, sensorsOff: boolean, team: Level[] = []) {
    if (!ctx.online()) { ctx.toast('Kein Monitor verbunden'); return false; }
    ctx.newExercise();
    if (sensorsOff) ctx.send({ t: 'sensors', p: SENSORS_OFF });
    const at = ctx.tNow();
    run = new ScenarioRun(JSON.parse(JSON.stringify(sc)) as Scenario, at, undefined, team);
    run.settle(at);
    noteRecent(sc.id);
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
    ctx.confirmDo(`Zu Phase ${i + 1} springen?`, `„${p.name}“: ${stateLine(normalizePatient(full(p.p)))}. Der Zustand wird an den Monitor gesendet.`, 'Springen', () => advance(p.id, 'Sprung (Instruktor)'));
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
    if (run && !run.ended) ctx.confirmDo('Laufendes Szenario beenden?', `„${run.sc.name}“ läuft noch. Wenn Sie „${sc.name}“ auswählen, endet es; der Patientenzustand am Monitor bleibt, bis Sie das neue Szenario starten.`, 'Beenden und auswählen', () => setTimeout(go, 0));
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
      ctx.toast('Monitor neu gestartet – aktuelle Phase erneut gesendet');
      ctx.store.instr(ctx.tNow(), `Szenario: Monitor neu gestartet, Phase ${run.index + 1} erneut gesendet`);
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
  type Live = { phaseTime: HTMLElement; checks: { el: HTMLElement; small: HTMLElement; i: number; c: Check }[]; trigs: { t: Trigger; prog: HTMLElement; bar: HTMLElement | null }[]; holds: HTMLButtonElement[]; count: HTMLElement; total: HTMLElement; cbar: HTMLElement };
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
  /** One look for all info pages: white cards with the usual heading; `big` = pages shown to others (larger type) */
  const infoCard = (title: string, body: (Node | string)[], cls = '') => h('section', { class: `iCard${cls ? ` ${cls}` : ''}` }, h('b', { class: 'iHead' }, title), ...(body.some((b) => b) ? body : [h('p', { class: 'none' }, '–')]));
  const infoSheet = (big: boolean, ...cards: (Node | string)[]) => h('div', { class: `infoSheet${big ? ' big' : ''}` }, ...cards);
  /** Briefing für den Figuranten (Darsteller:in von Patient oder Angehörigen) */
  function figurantBody(sc: Scenario) {
    const s = sc.script;
    const rows = ([['roleplay', 'Rolle und Verhalten'], ['patient', 'Antworten auf Nachfrage'], ['codeword', 'Codewort des Instruktors']] as const).filter(([k]) => s?.[k]);
    return rows.length ? infoSheet(true, ...rows.map(([k, l]) => infoCard(l, [h('p', {}, s![k])], k === 'codeword' ? 'full' : '')))
      : infoSheet(true, infoCard('Figurant', [h('p', {}, 'Für dieses Szenario ist kein Figurantenbriefing hinterlegt (Bearbeiten → Durchführung).')], 'full'));
  }
  /** connected observers (phones): always one line, so nothing moves when somebody joins */
  const obsLine = h('p', { class: 'hint' });
  ctx.refreshers.push(() => { const t = ctx.observers(); obsLine.hidden = t === null; setText(obsLine, t ?? ''); });
  type InfoKind = 'info' | 'dispatch' | 'figurant' | 'plenum' | 'savers';
  const INFO_TABS: [InfoKind, string, string][] = [
    ['info', 'Instruktor', 'Instruktor-Infos – nur für Sie'], ['dispatch', 'Einsatzmeldung', 'Alarmkarte zeigen'], ['figurant', 'Figurant', 'Rolle, Antworten, Codewort zeigen'],
    ['plenum', 'Plenum', 'Beobachtungsaufgaben zeigen'], ['savers', 'Rettungsanker', 'Life-Saver, Szenario-Saver, Skript'],
  ];
  /** Switch between the start page and the info pages, at the same place on each of them. While a scenario runs without
   *  „Start“ and „Plenum“, but with the savers. */
  function infoTabs(sc: Scenario, cur: InfoKind | 'start') {
    const preparing = !!prep && prep.sc.id === sc.id;
    const tab = (kind: string, label: string, tip: string, go: () => void) => {
      const b = btn(label, `${kind === cur ? 'on' : ''}${shown.has(kind) && preparing ? ' done' : ''}`, go, shown.has(kind) && preparing ? `${tip} (schon gezeigt)` : tip);
      b.dataset.kind = kind;
      b.setAttribute('aria-pressed', String(kind === cur));
      return b;
    };
    return h('div', { class: 'seg infoTabs', role: 'group', 'aria-label': 'Ansicht' },
      preparing ? tab('start', 'Start', 'Einsatzmeldung, Team, Start und Ablauf', closePresent) : '',
      ...INFO_TABS.filter(([k]) => (preparing ? k !== 'savers' : k !== 'plenum')).map(([k, l, t]) => tab(k, l, t, () => present(sc, k))));
  }
  /** Ansicht im Szenarien-Reiter (statt eines Fensters): Kopf mit Zurück-Knopf wie auf der Startseite, darunter der Inhalt */
  function view(sc: Scenario, title: string, ...body: (Node | string)[]) {
    pres.innerHTML = '';
    // derselbe Aufbau wie der Kopf der Startseite (Szenarioname oben, darunter die Ansicht): nichts verschiebt sich
    pres.append(h('div', { class: 'prepHead presHead' }, btn('‹', 'backBtn', closePresent, 'Zurück'), h('div', { class: 'lt' }, h('b', {}, sc.name), h('small', { id: 'presTitle' }, title)), editGhost()), ...body);
    mountPresent();
  }
  function present(sc: Scenario, kind: InfoKind) {
    pres.innerHTML = '';
    if (kind !== 'info' && prep && prep.sc.id === sc.id && !shown.has(kind)) { shown.add(kind); renderPrep(); }
    // same head and tabs as on the start page: nothing moves when switching
    pres.append(h('div', { class: 'prepHead presHead' }, btn('‹', 'backBtn', closePresent, 'Zurück'),
      h('div', { class: 'lt' }, h('b', { id: 'presTitle' }, sc.name), h('small', {}, headLine(sc))), editGhost()), infoTabs(sc, kind));
    if (kind === 'info') pres.append(instructorInfo(sc), obsLine);
    else if (kind === 'figurant') pres.append(figurantBody(sc), h('p', { class: 'hint' }, 'Nur für die Darsteller:in – nicht für das Team. Befunde und Antworten erst auf gezielte Frage geben.'));
    else if (kind === 'savers') pres.append(saverInfo(sc));
    else if (kind === 'plenum') {
      pres.append(infoSheet(true,
        infoCard('Beobachten', [sc.script?.plenum ? h('p', {}, sc.script.plenum) : '', h('p', {}, 'Beobachten Sie das Team mit einer dieser Aufgaben. Im Debriefing fragen wir Ihre Beobachtungen ab.')], 'full'),
        h('div', { class: 'obsRow full' }, ...OBSERVERS.map((o) => infoCard(o.role, [h('small', {}, o.task), h('ul', {}, ...o.look.map((l) => h('li', {}, l))), h('p', { class: 'say' }, o.say)], 'obs')))), obsLine);
    } else pres.append(dispatchCard(sc, true));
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
  /** Instruktor-Infos – in jedem Szenario derselbe Aufbau. Der Ablauf steht auf der Startseite, im laufenden Szenario hier. */
  function instructorInfo(sc: Scenario) {
    const issues = checkScenario(sc);
    const s = sc.script;
    const p = (t: string | undefined, lead?: string) => (t ? h('p', {}, lead ? h('b', {}, `${lead}: `) : '', t) : '');
    const list = (l: string[] | undefined) => (l?.length ? h('ul', {}, ...l.map((g) => h('li', {}, g))) : '');
    return infoSheet(false,
      infoCard('Lage', [p(sc.info)]),
      infoCard('Patient auf Nachfrage', [p(s?.patient)]),
      infoCard('Figurant', [p(s?.roleplay), p(s?.codeword, 'Codewort')]),
      infoCard('Lernziele', [list(sc.goals), sc.goalsCrm?.length ? h('small', {}, 'Zusammenarbeit (CRM)') : '', list(sc.goalsCrm)]),
      infoCard('Rettungsanker', [p(s?.saverLife, 'Life-Saver'), p(s?.saverScenario, 'Szenario-Saver')]),
      infoCard('Requisiten', [p(s?.props)]),
      prep && prep.sc.id === sc.id ? '' : h('div', { class: 'full' }, flowBox(sc)),
      issues.length ? h('div', { class: 'issues full' }, ...issues.map((i) => h('div', { class: i.level }, i.text))) : '');
  }
  /** Rettungsanker und Skript, im laufenden Szenario */
  function saverInfo(sc: Scenario) {
    const s = sc.script;
    const rows = s ? (['saverLife', 'saverScenario', 'codeword', 'patient', 'roleplay', 'crew', 'props'] as const).filter((k) => s[k]) : [];
    return rows.length ? infoSheet(false, ...rows.map((k) => infoCard(SCRIPT_FIELDS.find((f) => f[0] === k)![1], [h('p', {}, s![k])])))
      : infoSheet(false, infoCard('Rettungsanker', [h('p', {}, 'Für dieses Szenario ist kein Skript hinterlegt (Bearbeiten → Durchführung).')], 'full'));
  }
  let startBtn: HTMLButtonElement | null = null;
  const START_NOTE = 'Start setzt den Monitor in den Ausgangszustand und leert Journal und Szenariouhr.';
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
  const headLine = (sc: Scenario) => [sc.category, sc.difficulty, `${sc.phases.length} Phase${sc.phases.length === 1 ? '' : 'n'}`].filter(Boolean).join(' · ');
  /** Course on the start page, looks like the running scenario: number in a circle, name, state, one line per target (savers not) */
  function flowBox(sc: Scenario) {
    const target = (id: string) => (id === 'end' ? 'Ende' : `Phase ${sc.phases.findIndex((p) => p.id === id) + 1}`);
    const nameOf = (id: string) => (id === 'end' ? 'Szenario beenden' : sc.phases.find((p) => p.id === id)?.name ?? '');
    return h('div', { class: 'prepFlow' },
      h('div', { class: 'secHead' }, h('b', {}, 'Ablauf'), h('small', {}, 'Zustand und wie es weitergeht')),
      h('ol', {}, ...sc.phases.map((ph, i) => {
        const st = stateLine(normalizePatient(full(ph.p)));
        const nx = nextGroups(ph);
        return h('li', {}, h('i', {}, String(i + 1)), h('div', {},
          h('b', {}, ph.name),
          h('small', { class: 'st', title: st }, st),
          h('ul', {}, ...(nx.length ? nx.map((g) => h('li', {}, h('span', { class: 'to' }, target(g.to)), `: ${nextText(g, nameOf(g.to))}`)) : [h('li', {}, h('span', { class: 'to' }, 'Ende'), ': danach Debriefing')]))));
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
    // under the start button only when something stands in the way (no device, device off); the routine note is the button's tooltip
    startNote = h('p', { class: 'startNote' });
    startBtn.title = START_NOTE;
    // left what every start needs, right the course; the info pages are one tap away in the tabs
    prepPage.append(
      h('div', { class: 'prepHead' },
        btn('‹', 'backBtn', () => { prep = null; persistPrep(); ctx.refresh(); }, 'Zurück zur Bibliothek'),
        h('div', { class: 'lt' }, h('b', {}, sc.name), h('small', {}, headLine(sc))),
        btn('Bearbeiten', 'chip editSc', () => { const src = all().find((x) => x.id === sc.id) ?? sc; openScenarioEditor(editorEnv, src.builtin ? copyScenario(src, src.name) : src, !!src.builtin); }, 'Szenario bearbeiten (mitgelieferte als eigene Kopie)')),
      infoTabs(sc, 'start'),
      h('div', { class: 'prepCols' },
        h('div', { class: 'prepLeft' },
          h('div', { class: 'secHead' }, h('b', {}, 'Einsatzmeldung')),
          dispatchCard(sc),
          h('div', { class: 'secHead' }, h('b', {}, 'Team'), helpBtn('Höchste Kompetenz im Team. Maßnahmen höherer Stufen werden dann nicht erwartet.')),
          h('div', { class: 'teamBox' }, teamRow, h('div', { class: 'teamNotes' }, nHidden, sc.crew ? h('small', { class: 'teamNote' }, `vorgesehen: ${teamText(sc.crew)}`) : '')),
          h('label', { class: 'sw', title: 'Sensoren zu Beginn abnehmen: das Team legt sie selbst an' }, h('span', {}, 'Start ohne Sensoren'), sw),
          h('div', { class: 'prepStart' }, startBtn, startNote)),
        flowBox(sc)));
    fitAll();
  }

  // ───────── Ablauf: Phasenleiste oben, links „Jetzt“ und „Wie geht es weiter?“, rechts die Maßnahmen ─────────
  /** Kopf und Phasenleiste über die ganze Breite */
  const top = h('div', { class: 'runTop' });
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
  const askEnd = () => ctx.confirmDo('Szenario beenden?', 'Der Ablauf endet hier, danach folgt das Debriefing. Der Patientenzustand am Monitor bleibt.', 'Beenden', () => advance('end', 'abgebrochen'));
  /** One „Ende …“ in the run header instead of „Beenden“ and „Abschließen …“ side by side (easily mixed up):
   *  the dialog names both ways out – end the scenario (→ debriefing) or close the whole exercise (reset) */
  const askEndMenu = () => ctx.openModal('Szenario beenden?', [
    h('p', {}, h('b', {}, 'Beenden: '), 'Der Ablauf endet hier, danach folgt das Debriefing. Der Patientenzustand am Monitor bleibt.'),
    h('p', {}, h('b', {}, 'Übung abschließen: '), 'Szenario, Debriefing und Patient werden zurückgesetzt – zurück zum Start.'),
  ], [
    ['Abbrechen', '', () => {}],
    // finish() asks again in its own dialog: open it after this one has closed
    ['Übung abschließen …', 'finBtn', () => { setTimeout(() => ctx.finish(), 0); }],
    ['Beenden', 'danger', () => advance('end', 'abgebrochen')],
  ]);
  /** Phasenleiste: Stationen mit Verbindungen – erledigt dunkelblau, aktuell orange, mögliche nächste orange umrandet */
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
      // number as in the phase bar, beside it name (with the time) and description
      h('i', { class: 'phNo', title: `Phase ${idx + 1} von ${sc.phases.length}` }, String(idx + 1)),
      h('div', { class: 'phText' },
        h('div', { class: 'phTitle' }, h('b', { class: 'phName' }, ph.name), h('span', {}, 'seit ', phaseTime)),
        ph.note ? h('p', { class: 'note' }, ph.note) : '')));
    // Wie geht es weiter? Manuelle Schritte als Knöpfe (bei Verzweigung nebeneinander), Auslöser mit Fortschritt
    const trigs: Live['trigs'] = [];
    const holds: HTMLButtonElement[] = [];
    const rows = h('div', { class: 'nexts' });
    const phaseNo = (id: string) => { const i = sc.phases.findIndex((p) => p.id === id); return i < 0 ? '' : `${i + 1} · `; };
    const targetOf = (to: string) => (to === 'end' ? 'Ende' : `${phaseNo(to)}${phaseName(to)}`);
    const noOf = (to: string) => String(sc.phases.findIndex((p) => p.id === to) + 1);
    // One row per target: name, below it what it waits for, one button. Orange = the main action: the only way on, or
    // the one the scenario waits for the instructor; at a branch, ways that also go on by themselves stay quiet.
    const groups = ph.next.length ? nextGroups(ph) : [{ to: 'end', manual: [], autos: [] }];
    for (const g of groups) {
      const end = g.to === 'end';
      const name = end ? 'Ende, dann Debriefing' : phaseName(g.to);
      const waits = !g.autos.length;
      const via = g.manual.length ? g.manual.map((t) => t.label || 'Weiter').join(' / ') : g.autos.length ? `${g.autos.map(triggerText).join(' / ')} (Instruktor)` : 'Instruktor';
      const labels = g.manual.map((t) => stepLabel(t, end ? 'Szenario beenden' : name)).filter(Boolean);
      const tt = h('div', { class: 'tt' }, h('b', { title: name }, name), ...labels.map((l) => h('span', { title: l }, l)));
      let timed = false;
      for (const t of g.autos) {
        const prog = h('span', { class: 'wait' }, triggerWait(t, [0, t.kind === 'time' ? (t.s ?? 0) * 1000 : Math.max(1, t.n ?? 1)]));
        tt.appendChild(prog);
        let bar: HTMLElement | null = null;
        if (t.kind === 'time') { timed = true; bar = h('i'); tt.appendChild(h('div', { class: 'tbar' }, bar)); }
        trigs.push({ t, prog, bar });
      }
      const hold = timed ? btn(h('i'), 'holdBtn', () => {
        if (!run || run.ended) return;
        const on = !run.held;
        run.hold(on, ctx.tNow());
        ctx.store.instr(ctx.tNow(), on ? 'Szenario: Zeitautomatik angehalten' : 'Szenario: Zeitautomatik läuft weiter');
        persistRun();
        ctx.refresh();
      }, 'Zeitautomatik anhalten') : '';
      if (hold) holds.push(hold);
      rows.appendChild(h('div', { class: `trig${g.manual.length || waits ? ' man' : ''}`, 'data-to': g.to }, tt,
        h('div', { class: 'tr' }, hold, btn(end ? 'Beenden' : `Weiter zu Phase ${noOf(g.to)}`, `chip goBtn${waits || groups.length === 1 ? ' hot' : ''}`, () => advance(g.to, via), `${via} → ${targetOf(g.to)}`))));
    }
    // Rettungsanker (rechts in der Titelzeile, kein eigener Platz): Szenario leichter oder schwerer machen – je nachdem,
    // wie das Team arbeitet. Abkürzungen stehen bewusst nicht als großer Knopf beim regulären Weg.
    const saverBtn = (kind: Saver) => {
      const ts = ph.next.filter((t) => t.saver === kind);
      const txt = scriptSaver(sc, kind);
      const what = ts.length ? ts.map((t) => `${t.label || 'Weiter'} → ${targetOf(t.to)}`).join('; ') : txt || 'nicht hinterlegt';
      const b = btn(h('b', {}, SAVER_DOES[kind]), `chip saver ${kind}${ts.length ? ' go' : ''}`, () => saverSheet(r, kind, targetOf),
        `${SAVER_NAME[kind]} (${kind === 'life' ? 'Team kommt nicht weiter' : 'Team ist sehr gut'}) – ${what}`);
      if (!ts.length && !txt) b.disabled = true;
      return b;
    };
    const nextBox = (h('div', { class: 'nextBox' },
      h('div', { class: 'secHead nextHead' }, h('b', {}, 'Wie geht es weiter?'), h('span', { class: 'savers', role: 'group', 'aria-label': 'Rettungsanker' }, saverBtn('life'), saverBtn('scenario'))),
      rows));
    return { phaseBox, nextBox, phaseTime, trigs, holds };
  }
  /** Platz für Phase + „Wie geht es weiter?“ so hoch wie in der größten Phase des Szenarios: Beim Phasenwechsel
   *  bleiben die Vitalwerte (und ihre −/+-Tasten) darunter an derselben Stelle. Gemessen wird jede Phase einmal,
   *  unsichtbar in derselben Breite; neu bei anderer Breite. */
  let reserved = { key: '', px: 0 };
  function reserveHeight(r: ScenarioRun) {
    const w = page.clientWidth;
    if (!w || !page.isConnected) { page.style.minHeight = ''; return; }
    const key = `${r.sc.id}|${r.sc.phases.length}|${w}|${page.closest('.runWrap')?.className ?? ''}`;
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
        btn('Infos …', 'chip infoChip', () => present(sc, 'info'), 'Instruktor-Infos, Einsatzmeldung, Figurant, Rettungsanker'),
        !r.ended ? btn('Ende …', 'chip endBtn', askEndMenu, 'Szenario beenden (→ Debriefing) oder Übung abschließen')
          : btn('Abschließen …', 'chip finBtn', () => ctx.finish(), 'Szenario, Debriefing und Patient zurücksetzen – zurück zum Start')),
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
    const { phaseTime, trigs, holds } = blk;
    reserveHeight(r);
    const count = h('small');
    const cbar = h('i');
    checksPage.appendChild(h('div', { class: 'secHead' }, h('b', {}, 'Erwartete Maßnahmen'), count, helpBtn('Maßnahme antippen = abhaken (nochmal = zurücknehmen). Das Monitorsymbol heißt: wird am Monitor automatisch erkannt.')));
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
      el.append(h('span', { class: 'txt' }, h('span', { class: 't' }, c.text), c.lv ? h('em', { class: 'lv', title: LEVEL_LABEL[c.lv] }, LEVEL_SHORT[c.lv]) : ''), small);
      cl.appendChild(el);
      checks.push({ el, small, i, c });
    });
    if (!checks.length) cl.appendChild(h('div', { class: 'empty small' }, ph.checks.length ? 'keine für dieses Niveau' : 'keine festgelegt'));
    checksPage.appendChild(cl);
    live = { phaseTime, checks, trigs, holds, count, total, cbar };
    fitAll();
  }
  /** Alles auf einen Blick: passt der Inhalt nicht, stufenweise kompakter (nur beim Aufbau oder bei anderer Fenstergröße,
   *  nie beim Antippen – so springt nichts). Maßnahmen: c1 ohne Zeitspalte, enger; c2 zusätzlich kleinere Schrift; c3 jede Maßnahme einzeilig (iPad-Safari mit Tableiste).
   *  Ablauf der Startseite: dense enger, dense2 Zustand einzeilig, dense3 ohne Zustand. */
  const overflows = (e: HTMLElement) => e.scrollHeight > e.clientHeight + 1;
  function fitLevels(host: HTMLElement, levels: string[], over: () => boolean) {
    host.classList.remove(...levels.flatMap((l) => l.split(' ')).filter(Boolean));
    for (const l of levels) {
      if (l) host.classList.add(...l.split(' '));
      if (!over()) return;
    }
  }
  /** Startknopf und Hinweis darunter – vor fitAll, weil der Hinweis die Höhe der Startseite mitbestimmt */
  function updateStart() {
    if (!startBtn || !startNote || !startBtn.isConnected) return;
    const s = ctx.snap();
    const on = ctx.online();
    startBtn.disabled = !on;
    setText(startNote, !on ? 'Start möglich, sobald ein Monitor verbunden ist.'
      : s?.display.power === 'off' ? 'Monitor ist aus: Das Team schaltet ihn selbst ein.' : '');
  }
  let lowLevel = { key: '', n: 0 };
  function fitAll() {
    const M = page.closest('#main') as HTMLElement | null;
    if (!M || !M.clientHeight) return;
    const ol = prepPage.querySelector<HTMLElement>('.prepFlow > ol');
    const key = `${rebuildKey}|${prepNo}|${prep?.sc.id ?? ''}|${!!ol?.offsetParent}|${!!checksPage.offsetParent}|${M.clientWidth}x${M.clientHeight}`;
    if (key === fitKey) return;
    fitKey = key;
    // left column (long dispatch texts on a low screen): tighter, before the course is fitted beside it
    const cols = prepPage.querySelector<HTMLElement>('.prepCols');
    if (cols?.offsetParent && document.body.dataset.layout !== 'phone') fitLevels(cols, ['', 'tight', 'tight tight2', 'tight tight2 tight3'], () => overflows(M));
    if (ol?.offsetParent) {
      // je Szenario und Fenstergröße einmal bestimmt: ein Neuaufbau (z. B. „gezeigt“ an einer Kachel) ändert nichts
      const fk = `${prep?.sc.id}|${M.clientWidth}x${M.clientHeight}`;
      const known = flowLevel.get(fk);
      if (known !== undefined) { ol.classList.remove('dense', 'dense2', 'dense3'); if (known) ol.classList.add(...known.split(' ')); }
      else { fitLevels(ol, ['', 'dense', 'dense dense2', 'dense dense2 dense3'], () => overflows(ol)); flowLevel.set(fk, Array.from(ol.classList).filter((c) => c.startsWith('dense')).join(' ')); }
    }
    if (checksPage.offsetParent) {
      // finger-sized keys as long as they fit. The step of the left column (low1–low3) is chosen with the measures at their smallest,
      // so it depends on the scenario only and keys keep their place from phase to phase; then the measures as large as possible
      const wrap = checksPage.closest('.runWrap');
      const size = (host: Element | null, all: string[], l: string) => { host?.classList.remove(...all); if (l) host?.classList.add(...l.split(' ')); if (run && !run.ended) reserveHeight(run); return !overflows(M); };
      const C = ['c1', 'c2', 'c3'], L = ['low1', 'low2', 'low3'];
      size(checksPage, C, 'c1 c2 c3');
      // never back to larger keys within a scenario: the size stays when a later phase would have more room
      const LOW = ['', 'low1', 'low1 low2', 'low1 low2 low3'], lk = `${run?.sc.id}|${M.clientWidth}x${M.clientHeight}`;
      if (lowLevel.key !== lk) lowLevel = { key: lk, n: 0 };
      while (!size(wrap, L, LOW[lowLevel.n]) && lowLevel.n < LOW.length - 1) lowLevel.n++;
      for (const c of ['', 'c1', 'c1 c2', 'c1 c2 c3']) if (size(checksPage, C, c)) break;
    }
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
      setText(c.small, st ? (st.auto ? `Monitor ${at}` : `✓ ${at}`) : '');
      // not yet done and recognised by the device: small device symbol instead of the word „automatisch“
      c.small.classList.toggle('auto', !st && !!c.c.auto);
      const tip = st ? `abgehakt bei ${at}${st.auto ? ' · am Monitor erkannt' : ''}` : how;
      if (c.el.title !== tip) c.el.title = tip;
    }
    setText(live.count, live.checks.length ? `${done}/${live.checks.length}` : '');
    live.cbar.style.width = `${live.checks.length ? (done / live.checks.length) * 100 : 0}%`;
    const o: Obs = lastObs ? { ...lastObs, now } : { now, patient: ctx.draft.base, sensors: { ecg4: false, ecg6: false, spo2: false, co2: false, padsContact: false }, pacer: { on: false, ma: 0 }, events: [] };
    for (const x of live.trigs) {
      const p = triggerProgress(x.t, o, run.since(x.t, now));
      setText(x.prog, triggerWait(x.t, p, run.held));
      if (x.bar) x.bar.style.width = `${p[1] ? Math.min(100, (p[0] / p[1]) * 100) : 0}%`;
    }
    for (const b of live.holds) {
      b.classList.toggle('on', run.held);
      b.setAttribute('aria-pressed', String(run.held));
      const tip = run.held ? 'Zeitautomatik fortsetzen' : 'Zeitautomatik anhalten';
      if (b.title !== tip) { b.title = tip; b.setAttribute('aria-label', tip); }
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
    libFilter.cat = 'Eigene Szenarien';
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
  const editorEnv: EditorEnv = {
    ctx, all, libSelect, crewPick, openLibrary: () => openLibrary(),
    own: () => own,
    // own list changed (saved, copied, deleted): back to the library, showing the own scenarios
    setOwn: (list) => { own = list; persistOwn(); prep = null; persistPrep(); libFilter.cat = 'Eigene Szenarien'; libFilter.q = libFilter.code = libFilter.diff = libFilter.pat = ''; },
  };
  /** Filter der Liste: Suche, Fachkategorie, Einsatzcode, Schwierigkeit ('' = alle) */
  /** keeps the place of „Bearbeiten“ free on the pages to show, so title and back button stay where they are on the start page */
  const editGhost = () => { const b = btn('Bearbeiten', 'chip editSc ghost', () => {}); b.disabled = true; b.setAttribute('aria-hidden', 'true'); return b; };
  const libFilter = { q: '', cat: CATEGORIES[0], code: '', diff: '', pat: '' };
  /** order of the library, kept on this device */
  let libSort: SortKey = '';
  try { libSort = SORTS.find(([k]) => k === localStorage.getItem(SORT_KEY))?.[0] ?? ''; } catch { /* no storage */ }
  /** pseudo category: the scenarios started last on this device, newest first */
  const RECENT = '@recent';
  const recentList = (): Scenario[] => recentIds.map((id) => all().find((sc) => sc.id === id)).filter((sc): sc is Scenario => !!sc);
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
    if (libFilter.cat && !catList.includes(libFilter.cat) && !(libFilter.cat === RECENT && recentList().length)) libFilter.cat = '';
    if (libFilter.code && !codes.includes(libFilter.code)) libFilter.code = '';
    const search = h('input', { type: 'search', class: 'libSearch', placeholder: 'Suchen: Titel, Stichwort, Patient …', 'aria-label': 'Szenarien durchsuchen', value: libFilter.q }) as HTMLInputElement;
    search.value = libFilter.q;
    search.addEventListener('input', () => { if (search.value.trim() && !libFilter.q.trim()) libFilter.cat = ''; libFilter.q = search.value; fill(); }); // a search starts in all categories
    // Schwierigkeit als Segmentschalter
    const diffBox = h('div', { class: 'seg diffSeg', role: 'group', 'aria-label': 'Schwierigkeit' });
    for (const [v, l] of [['', 'Alle'], ...DIFFICULTIES.map((x) => [x, x])] as [string, string][]) {
      const b = btn(l, v, () => { libFilter.diff = v; fill(); });
      b.dataset.diff = v;
      diffBox.appendChild(b);
    }
    // rarely needed filters (dispatch code, adult/child) in a dialog: the page itself never moves
    const moreFilter = btn(h('span', {}, 'Filter', h('i', { class: 'fDot' })), 'chip moreFilter', () => {
      const codeSel = libSelect([['', 'Alle Einsatzcodes'], ...codes.map((c) => [c, dispatchCode(c)] as [string, string])], libFilter.code, (v) => { libFilter.code = v; fill(); });
      const patBox = h('div', { class: 'seg patSeg', role: 'group', 'aria-label': 'Patient' });
      const sync = () => patBox.querySelectorAll<HTMLButtonElement>('button').forEach((b) => { const on = b.dataset.pat === libFilter.pat; b.classList.toggle('on', on); b.setAttribute('aria-pressed', String(on)); });
      for (const [v, l] of [['', 'Alle'], ['adult', 'Erwachsen'], ['child', 'Kind']] as [string, string][]) {
        const b = btn(l, '', () => { libFilter.pat = v; sync(); fill(); });
        b.dataset.pat = v;
        patBox.appendChild(b);
      }
      sync();
      ctx.openModal('Filter', [h('label', { class: 'field' }, h('span', {}, 'Einsatzcode'), codeSel), h('div', { class: 'field' }, h('span', {}, 'Patient'), patBox)],
        [['Zurücksetzen', '', () => { libFilter.code = libFilter.pat = ''; fill(); }], ['Fertig', 'primary', () => {}]], 'filterBox');
    }, 'Einsatzcode, Erwachsen oder Kind');
    const count = h('span', { class: 'libCount' });
    const reset = btn('Filter aufheben', 'textBtn libReset', () => { libFilter.q = libFilter.code = libFilter.diff = libFilter.pat = ''; search.value = ''; fill(); });
    const sortSel = libSelect(SORTS.map(([k, l]) => [k, l] as [string, string]), libSort, (v) => {
      libSort = v as SortKey;
      try { localStorage.setItem(SORT_KEY, libSort); } catch { /* Speicher voll */ }
      fill();
      libPage.closest('#main')?.scrollTo({ top: 0 });
    });
    const sortBox = h('label', { class: 'libSort' }, h('span', {}, 'Sortieren'), sortSel);
    const more = btn('…', 'chip libMore', () => ctx.openModal('Szenarien verwalten', [h('div', { class: 'libMenu' },
      btn(h('span', {}, h('b', {}, 'Neues Szenario'), h('small', {}, 'leer beginnen; mitgelieferte öffnen und dort „Bearbeiten“ wählen')), 'mbtn wide newSc', () => { ctx.closeModal(); openScenarioEditor(editorEnv, emptyScenario(), true); }),
      btn(h('span', {}, h('b', {}, 'Importieren'), h('small', {}, 'Szenarien aus einer Datei')), 'mbtn wide', () => { fileIn.click(); ctx.closeModal(); }),
      own.length ? btn(h('span', {}, h('b', {}, 'Eigene Szenarien exportieren'), h('small', {}, `${own.length} in eine Datei`)), 'mbtn wide', () => { ctx.closeModal(); ctx.download(new Blob([exportScenarios(own)], { type: 'application/json' }), 'szenarien.json'); }) : '')], []), 'Neu, Importieren, Exportieren');
    // left: subject categories, right: the scenarios of the chosen one
    const nav = h('div', { class: 'libNav', role: 'group', 'aria-label': 'Kategorie' });
    const navBtns: [string, HTMLButtonElement, HTMLElement][] = [...(recentList().length ? [[RECENT, 'Zuletzt verwendet']] : []), ['', 'Alle'], ...catList.map((c) => [c, c])].map(([v, l]) => {
      const n = h('small');
      const b = btn(h('span', {}, h('span', {}, l), n), v === RECENT ? 'recent' : '', () => { libFilter.cat = v; fill(); libPage.closest('#main')?.scrollTo({ top: 0 }); });
      b.dataset.cat = v;
      nav.appendChild(b);
      return [v, b, n];
    });
    const body = h('div', { class: 'libBody' });
    libPage.append(
      h('div', { class: 'libHead' },
        h('div', { class: 'libTools' }, h('div', { class: 'lt' }, h('b', {}, 'Szenarien'), count), reset, sortBox, more),
        h('div', { class: 'libFilter', role: 'search' }, search, diffBox, moreFilter)),
      h('div', { class: 'libMain' }, nav, body));
    function card(sc: Scenario) {
      const cur = (run && !run.ended && run.sc.id === sc.id) || prep?.sc.id === sc.id;
      const code = sc.dispatch?.code;
      const sub = [sc.dispatch?.keyword || sc.briefing || 'ohne Einsatzmeldung', sc.dispatch?.patient].filter(Boolean).join(' · ');
      // same columns in every row: title and situation, difficulty, dispatch code
      const row = h('div', { class: `libRow${sc.difficulty ? ` ${sc.difficulty}` : ''}${cur ? ' cur' : ''}`, role: 'button', tabindex: '0', 'aria-label': `${sc.name} vorbereiten` },
        h('span', { class: 'nm' }, h('b', { title: sc.name }, sc.name), h('small', { class: 'kw', title: sub }, sub)),
        h('span', { class: 'diff', title: sc.difficulty ? `Schwierigkeit: ${sc.difficulty}` : '' }, sc.difficulty ?? ''),
        code ? h('span', { class: `code ${codeTone(code)}`, title: dispatchCode(code) }, code) : h('span'));
      row.addEventListener('click', () => prepare(sc));
      row.addEventListener('keydown', (e) => { if (e.target === row && (e.key === 'Enter' || e.key === ' ')) { e.preventDefault(); prepare(sc); } });
      return row;
    }
    function fill() {
      const q = libFilter.q.trim().toLowerCase();
      const hit = (sc: Scenario) => !q || [sc.name, sc.dispatch?.keyword, sc.dispatch?.patient, sc.briefing, catOf(sc), sc.dispatch?.code].some((x) => x?.toLowerCase().includes(q));
      const hits = list0.filter((sc) => (!libFilter.code || sc.dispatch?.code === libFilter.code) && (!libFilter.diff || sc.difficulty === libFilter.diff) && (!libFilter.pat || isChildScenario(sc) === (libFilter.pat === 'child')) && hit(sc));
      const recent = recentList().filter((sc) => hits.includes(sc));
      const inCat = (c: string) => (c === RECENT ? recent : c ? hits.filter((sc) => catOf(sc) === c) : hits);
      const shown = inCat(libFilter.cat);
      const filtered = !!(q || libFilter.code || libFilter.diff || libFilter.pat);
      setText(count, filtered ? `${hits.length} von ${list0.length}` : `${list0.length}`);
      reset.classList.toggle('off', !filtered);
      reset.tabIndex = filtered ? 0 : -1;
      moreFilter.classList.toggle('active', !!(libFilter.code || libFilter.pat));
      diffBox.querySelectorAll<HTMLButtonElement>('button').forEach((b) => { const on = b.dataset.diff === libFilter.diff; b.classList.toggle('on', on); b.setAttribute('aria-pressed', String(on)); });
      for (const [v, b, n] of navBtns) {
        const k = inCat(v).length;
        setText(n, String(k));
        b.classList.toggle('on', v === libFilter.cat);
        b.classList.toggle('none', !k);
        b.setAttribute('aria-pressed', String(v === libFilter.cat));
      }
      // phone: the categories are a strip to swipe; bring the chosen one into view if it is outside
      requestAnimationFrame(() => {
        const on = nav.querySelector<HTMLElement>('button.on');
        if (!on || nav.scrollWidth <= nav.clientWidth) return;
        const a = on.getBoundingClientRect(), n = nav.getBoundingClientRect();
        if (a.right <= n.left || a.left >= n.right) nav.scrollLeft += a.left - n.left - 12;
      });
      body.innerHTML = '';
      const list = (l: Scenario[]) => h('div', { class: 'libList' }, ...sortScenarios(l, libSort).map(card));
      // „Alle“: under headings in the standard order, otherwise one list sorted throughout
      if (libFilter.cat || libSort) { if (shown.length) body.append(list(shown)); }
      else for (const cat of catList) { const l = inCat(cat); if (l.length) body.append(h('div', { class: 'libCat' }, h('b', {}, cat), h('small', {}, `${l.length}`)), list(l)); }
      if (!shown.length) body.appendChild(h('div', { class: 'empty libNone' }, libFilter.cat === 'Eigene Szenarien' && !filtered
        ? 'Noch keine eigenen Szenarien. Oben „…“ → „Neues Szenario“, oder ein mitgeliefertes öffnen und dort „Bearbeiten“ wählen.'
        : filtered && hits.length ? 'In dieser Kategorie passt nichts zum Filter – links stehen die Treffer der anderen.' : 'Kein Szenario passt zum Filter.'));
    }
    fill();
  }
  const libStateKey = () => `${run ? `${run.sc.id}|${run.ended}|${run.index}` : ''}|${prep?.sc.id ?? ''}|${own.map((x) => `${x.id}:${x.name}:${x.phases.length}`).join(',')}|${recentIds.join()}`;
  ctx.refreshers.push(() => { if (libStateKey() !== libKey) renderLib(); });
  /** Szenarienliste zeigen (Reiter in der Mitte) */
  function openLibrary() {
    ctx.closeModal();
    renderLib();
    ctx.showScenTab();
  }


  const freeData = () => { const st = ctx.clockStart(); return st === null ? null : fromExercise(ctx.store.list(), st, ctx.tNow(), vitals); };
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
    // free exercise: only once the scenario clock ran – setup clicks before it (sensors, modules) are no exercise
    debriefData: (): DebriefData | null => (run ? fromRun(run, ctx.store.list(), vitals, ctx.tNow()) : lastData ?? freeData()),
    /** start of the scenario run in the debriefing; null for a free exercise or none */
    debriefStart: (): number | null => run?.st.startedAt ?? lastData?.startedAt ?? null,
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
