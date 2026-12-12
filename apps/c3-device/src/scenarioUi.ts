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
  obsFrom, phaseShockOutcome, sanitizeScenario, saveScenarios, SCENARIO_KEY, ScenarioRun, TRIGGER_LABEL, triggerProgress, triggerText,
  type Auto, type Check, type Issue, type Obs, type Phase, type RunState, type Scenario, type Trigger, type TriggerKind,
} from './scenarioModel';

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
  download(b: Blob, name: string): void;
  exportProtocol(): void;
}

const RUN_KEY = 'resqsim.instructor.run';
/** ausgewähltes, noch nicht gestartetes Szenario (Briefing, Einsatzmeldung) */
const PREP_KEY = 'resqsim.instructor.prep';
const STEPS = ['Briefing', 'Einsatzmeldung', 'Szenario', 'Auswertung'];
const SENSORS_OFF: Partial<Sensors> = { ecg4: false, ecg6: false, spo2: false, co2: false, nibdCuff: false, padsContact: false, temp1: false, temp2: false, cprSensor: false, electrodesOff: [], electrodesPoor: [] };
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
      ctx.toast('Szenario beendet');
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
  let rebuildKey = '';
  type Live = { phaseTime: HTMLElement; checks: { el: HTMLElement; small: HTMLElement; i: number; c: Check }[]; trigs: { t: Trigger; prog: HTMLElement; bar: HTMLElement }[]; count: HTMLElement; dots: HTMLElement[]; lines: HTMLElement[] };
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
  function present(sc: Scenario, kind: 'briefing' | 'dispatch') {
    pres.innerHTML = '';
    const close = btn('Schließen', 'mbtn', closePresent);
    const acts = h('div', { class: 'presActs' }, close);
    if (kind === 'briefing') {
      pres.append(h('h1', { id: 'presTitle' }, 'Briefing'), briefingBody(sc, true));
      acts.appendChild(btn('Weiter: Einsatzmeldung', 'mbtn primary', () => { if (prep && prep.sc.id === sc.id && prep.step !== 1) { prep.step = 1; persistPrep(); openPrep(); } present(sc, 'dispatch'); }));
    } else {
      pres.append(h('h1', { id: 'presTitle', class: 'sr' }, 'Einsatzmeldung'), dispatchCard(sc, true));
    }
    pres.appendChild(acts);
    pres.hidden = false;
    // Fokus auf die Hauptaktion, ohne ans Ende zu scrollen: die Teilnehmer lesen von oben
    (acts.lastElementChild as HTMLElement).focus({ preventScroll: true });
    pres.scrollTop = 0;
  }
  /** Schrittleiste: Briefing · Einsatzmeldung · Szenario · Auswertung; in der Vorbereitung sind 1 und 2 wählbar */
  function stepper(cur: number, pick?: (i: 0 | 1) => void, mini = false) {
    return h('ol', { class: `scSteps${mini ? ' mini' : ''}` }, ...STEPS.map((t, i) => {
      const inner = [h('b', {}, i < cur ? '✓' : String(i + 1)), h('span', {}, t)];
      const el = pick && i <= 1 ? btn(h('span', {}, ...inner), '', () => pick(i as 0 | 1), `Schritt ${i + 1}: ${t}`) : h('span', {}, ...inner);
      return h('li', { class: i < cur ? 'done' : i === cur ? 'on' : '' }, el);
    }));
  }
  function instructorInfo(sc: Scenario, open = false) {
    const issues = checkScenario(sc);
    const d = h('details', { class: 'instrInfo' }, h('summary', {}, 'Für den Instruktor: Hintergrund, Lernziele, Ablauf'),
      sc.info ? h('p', {}, sc.info) : '',
      sc.goals.length ? h('div', { class: 'sectionTitle' }, 'Lernziele') : '', sc.goals.length ? h('ul', { class: 'goals' }, ...sc.goals.map((g) => h('li', {}, g))) : '',
      h('div', { class: 'sectionTitle' }, 'Ablauf'),
      h('ol', { class: 'flow' }, ...sc.phases.map((p) => h('li', {}, h('b', {}, p.name), h('small', {}, stateLine(normalizePatient(full(p.p)))),
        h('small', {}, p.next.length ? `weiter: ${p.next.map((t) => `${triggerText(t)} → ${t.to === 'end' ? 'Ende' : sc.phases.find((x) => x.id === t.to)?.name ?? '?'}`).join(' · ')}` : 'Ende')))),
      issues.length ? h('div', { class: 'issues' }, ...issues.map((i) => h('div', { class: i.level }, i.text))) : '');
    (d as HTMLDetailsElement).open = open;
    return d;
  }
  function showInfo(sc: Scenario) {
    ctx.openModal(sc.name, [
      h('div', { class: 'sectionTitle' }, 'Hintergrund (nur Instruktor)'), h('p', {}, sc.info || '–'),
      h('div', { class: 'sectionTitle' }, 'Lernziele'), sc.goals.length ? h('ul', { class: 'goals' }, ...sc.goals.map((g) => h('li', {}, g))) : h('p', {}, '–'),
    ], [['Schließen', 'primary', () => {}]], 'wideBox');
  }
  let startBtn: HTMLButtonElement | null = null;
  let startNote: HTMLElement | null = null;
  /** Vorbereitung im großen Fenster: Briefing → Einsatzmeldung → Start. „Später“ behält die Auswahl (Fußleiste). */
  function openPrep() {
    if (!prep) return;
    const pr = prep;
    const sc = pr.sc;
    const pick = (i: 0 | 1) => { pr.step = i; persistPrep(); openPrep(); };
    const body: (Node | string)[] = [stepper(pr.step, pick), h('p', { class: 'prepSub' }, `${sc.category} · ${sc.phases.length} Phase${sc.phases.length === 1 ? '' : 'n'}`)];
    if (pr.step === 0) {
      body.push(
        h('div', { class: 'prepCard' }, h('div', { class: 'sectionTitle' }, 'Briefing für die Teilnehmer'), briefingBody(sc)),
        h('div', { class: 'runBtns' },
          btn('Teilnehmern zeigen', 'mbtn', () => present(sc, 'briefing'), 'Vollbild zum Zeigen oder Vorlesen'),
          btn('Weiter: Einsatzmeldung', 'mbtn primary nextStep', () => pick(1))));
    } else {
      const sw = h('input', { type: 'checkbox' }) as HTMLInputElement;
      sw.checked = pr.sensorsOff;
      sw.addEventListener('change', () => { pr.sensorsOff = sw.checked; persistPrep(); });
      startBtn = btn(h('span', {}, h('b', {}, 'Szenario starten'), h('small', {}, 'Gerät in den Ausgangszustand, Phase 1, Szenariouhr läuft')), 'mbtn primary wide nextBtn startBtn', () => {
        if (checkScenario(sc).some((i) => i.level === 'error')) { ctx.toast('Szenario hat Fehler – bitte bearbeiten'); return; }
        start(sc, pr.sensorsOff);
      });
      startNote = h('p', { class: 'hint' });
      body.push(
        h('div', { class: 'prepCard' }, h('div', { class: 'sectionTitle' }, 'Einsatzmeldung (vorlesen oder zeigen)'), dispatchCard(sc)),
        h('div', { class: 'runBtns' }, btn('Teilnehmern zeigen', 'mbtn', () => present(sc, 'dispatch'), 'Alarmkarte im Vollbild'), btn('Zurück: Briefing', 'mbtn', () => pick(0))),
        h('label', { class: 'sw' }, h('span', {}, 'Sensoren zu Beginn abnehmen (das Team legt sie an, Sie schalten sie zu)'), sw),
        startBtn, startNote);
    }
    body.push(instructorInfo(sc));
    ctx.openModal(sc.name, body, [
      ['Verwerfen', 'danger', () => { prep = null; persistPrep(); ctx.refresh(); }],
      ['Anderes Szenario …', '', () => { setTimeout(openLibrary, 0); }],
      ['Später', '', () => { ctx.refresh(); }],
    ], 'wideBox tallBox prepBox');
    ctx.refresh();
  }
  function build() {
    page.innerHTML = '';
    live = null;
    if (!run) return;
    const r = run;
    const sc = r.sc;
    // laufend: kompakt (Phase und nächster Schritt brauchen den Platz); Briefing, Meldung usw. hinter „Infos“
    if (r.ended) page.appendChild(stepper(3, undefined, true));
    const infos = () => ctx.openModal(sc.name, [h('div', { class: 'infoBtns' },
      btn(h('span', {}, h('b', {}, 'Briefing'), h('small', {}, 'Teilnehmern im Vollbild zeigen')), 'mbtn', () => { ctx.closeModal(); present(sc, 'briefing'); }),
      btn(h('span', {}, h('b', {}, 'Einsatzmeldung'), h('small', {}, 'Alarmkarte im Vollbild')), 'mbtn', () => { ctx.closeModal(); present(sc, 'dispatch'); }),
      btn(h('span', {}, h('b', {}, 'Hintergrund · Lernziele'), h('small', {}, 'nur für den Instruktor')), 'mbtn', () => showInfo(sc)),
      btn(h('span', {}, h('b', {}, 'Bibliothek …'), h('small', {}, 'Szenarien ansehen und bearbeiten – dieses läuft weiter')), 'mbtn', () => openLibrary()))],
      [['Schließen', '', () => {}]]);
    page.appendChild(h('div', { class: 'runHead' }, h('b', {}, sc.name), btn('Infos …', 'chip infoChip', infos, 'Briefing, Einsatzmeldung, Hintergrund, Bibliothek')));
    if (r.ended) {
      const [done, n] = r.score();
      page.append(
        h('div', { class: 'runEnd' },
          h('div', { class: 'score' }, h('b', {}, `${done}/${n}`), h('span', {}, 'erwartete Maßnahmen erledigt')),
          h('div', { class: 'summary' }, ...r.summary().map((l) => {
            const m = /^\s+\[(x| )\]\s+(\d+:\d+)?\s*(.*)$/.exec(l);
            if (m) return h('div', { class: `it${m[1] === 'x' ? ' done' : ''}` }, h('i', {}, m[1] === 'x' ? '✓' : '○'), h('time', {}, m[2] ?? ''), h('span', {}, m[3]));
            const p = /^(\S+)\s+(.*)$/.exec(l.trim());
            return h('div', { class: 'ph' }, h('small', {}, p?.[1] ?? ''), p?.[2] ?? l);
          }))),
        h('div', { class: 'runBtns' },
          btn('Protokoll (PDF)', 'mbtn primary', () => ctx.exportProtocol()),
          btn('Nochmal vorbereiten', 'mbtn', () => prepare(sc)),
          btn('Anderes Szenario …', 'mbtn', () => openLibrary()),
          btn('Ablauf schließen', 'mbtn', () => ctx.confirmDo('Ablauf schließen?', 'Die Auswertung verschwindet, links erscheint wieder die Schnellwahl. Verlauf und Protokoll (PDF) bleiben bis zur nächsten Übung erhalten.', 'Schließen', () => { run = null; persistRun(); rebuildKey = ''; ctx.refresh(); }))),
      );
      return;
    }
    const ph = r.phase;
    // Zeitstrahl: alle Phasen, aktuelle hervorgehoben, erledigte grün; antippen = Sprung (mit Rückfrage)
    const dots = sc.phases.map((p, i) => {
      const b = btn(h('span', {}, String(i + 1)), 'dot', () => jumpTo(p.id), `Phase ${i + 1}: ${p.name}`);
      return b;
    });
    const lines = dots.slice(1).map(() => h('i', { class: 'ln' }));
    page.appendChild(h('div', { class: 'phaseLine' }, ...dots.flatMap((d, i) => (i ? [lines[i - 1], d] : [d]))));
    const phaseTime = h('time');
    page.appendChild(h('div', { class: 'phaseBox' },
      h('div', { class: 'phTitle' }, h('small', {}, `Phase ${r.index + 1} von ${sc.phases.length}`), h('span', {}, 'seit ', phaseTime)),
      h('b', { class: 'phName' }, ph.name),
      ph.note ? h('p', { class: 'note' }, ph.note) : '',
      h('div', { class: 'target' }, h('small', {}, 'Patient am Gerät'), stateLine(normalizePatient(full(ph.p))), ph.durS ? ` · Übergang ${ph.durS} s` : '')));
    // Nächster Schritt: gleich unter der Phase (ohne Scrollen sichtbar) – Auslöser mit Fortschritt oder Weiter-Knopf
    const trigs: Live['trigs'] = [];
    const nx = h('div', { class: 'nexts' });
    const phaseNo = (id: string) => { const i = sc.phases.findIndex((p) => p.id === id); return i < 0 ? '' : `${i + 1} · `; };
    for (const t of ph.next) {
      const target = `${phaseNo(t.to)}${phaseName(t.to)}`;
      if (t.kind === 'manual') {
        nx.appendChild(btn(h('span', {}, h('b', {}, t.label || 'Weiter'), h('small', {}, `→ Phase ${target}`)), 'mbtn primary wide nextBtn', () => advance(t.to, t.label || 'Weiter')));
        continue;
      }
      const prog = h('small');
      const bar = h('i');
      nx.appendChild(h('div', { class: 'trig' },
        h('div', { class: 'tt' }, h('b', {}, triggerText(t)), h('span', {}, `→ Phase ${target}`), h('div', { class: 'tbar' }, bar)),
        h('div', { class: 'tr' }, prog, btn('jetzt', 'chip', () => advance(t.to, `${triggerText(t)} (Instruktor)`), `Sofort zu Phase ${target}`))));
      trigs.push({ t, prog, bar });
    }
    if (!ph.next.length) nx.appendChild(btn(h('span', {}, h('b', {}, 'Szenario beenden'), h('small', {}, 'letzte Phase · Auswertung anzeigen')), 'mbtn primary wide nextBtn', () => advance('end', 'Instruktor')));
    page.appendChild(h('div', { class: 'nextBox' },
      h('div', { class: 'sectionTitle' }, ph.next.length ? 'Nächster Schritt' : 'Abschluss'),
      nx));
    const count = h('small');
    page.appendChild(h('div', { class: 'sectionTitle' }, 'Erwartete Maßnahmen', count));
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
    page.appendChild(cl);
    page.appendChild(btn('Szenario abbrechen …', 'mbtn danger wide endBtn', () => ctx.confirmDo('Szenario beenden?', 'Der Ablauf endet hier; die Auswertung bleibt erhalten. Der Patientenzustand am Gerät bleibt.', 'Beenden', () => advance('end', 'abgebrochen'))));
    live = { phaseTime, checks, trigs, count, dots, lines };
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
    const visited = new Set(run.st.path.map((p) => p.phase));
    const cur = run.index;
    run.sc.phases.forEach((p, i) => setCls(live!.dots[i], `dot${p.id === run!.st.phase ? ' on' : visited.has(p.id) ? ' seen' : ''}`));
    live.lines.forEach((l, i) => setCls(l, `ln${i < cur ? ' past' : ''}`));
    let done = 0;
    for (const c of live.checks) {
      const st = run.st.checks[run.checkKey(c.i)];
      if (st) done++;
      c.el.classList.toggle('done', !!st);
      setText(c.small, st ? `✓ ${mmss(Math.max(0, st.at - run.st.startedAt))}${st.auto ? ' · am Gerät erkannt' : ''}` : c.c.auto ? `automatisch: ${c.c.auto === 'event' ? `Ereignis „${c.c.ev}“` : AUTO_LABEL[c.c.auto]}` : '');
    }
    setText(live.count, live.checks.length ? `${done}/${live.checks.length}` : '');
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
  function openLibrary() {
    const body = h('div', { class: 'scLib' });
    const cats = new Map<string, Scenario[]>();
    for (const sc of all()) {
      const k = sc.builtin ? sc.category : 'Eigene Szenarien';
      cats.set(k, [...(cats.get(k) ?? []), sc]);
    }
    if (!cats.has('Eigene Szenarien')) cats.set('Eigene Szenarien', []);
    for (const [cat, l] of cats) {
      body.appendChild(h('div', { class: 'groupHead' }, cat));
      const grid = h('div', { class: 'scGrid' });
      for (const sc of l) {
        const btns = h('div', { class: 'scBtns' },
          btn('Auswählen', 'mbtn primary', () => prepare(sc), 'Briefing und Einsatzmeldung im Ablauf, dort starten'),
          btn(sc.builtin ? 'Als Kopie bearbeiten' : 'Bearbeiten', 'mbtn', () => openEditor(sc.builtin ? copyScenario(sc, sc.name) : sc, !!sc.builtin)),
          btn('Exportieren', 'mbtn', () => ctx.download(new Blob([exportScenarios([sc])], { type: 'application/json' }), `szenario-${fileName(sc.name)}.json`)));
        if (!sc.builtin) {
          btns.append(
            btn('Duplizieren', 'mbtn', () => { own.push(copyScenario(sc)); persistOwn(); openLibrary(); }),
            btn('Löschen', 'mbtn danger', () => ctx.confirmDo('Szenario löschen?', `„${sc.name}“ wird von diesem Gerät gelöscht.`, 'Löschen', () => { own = own.filter((x) => x.id !== sc.id); persistOwn(); setTimeout(openLibrary, 0); })),
          );
        }
        grid.appendChild(h('div', { class: `scCard${run?.sc.id === sc.id && !run.ended ? ' running' : ''}` },
          h('b', {}, sc.name),
          h('small', {}, `${sc.category} · ${sc.phases.length} Phase${sc.phases.length === 1 ? '' : 'n'}${sc.builtin ? ' · mitgeliefert' : ''}`),
          h('p', {}, sc.briefing || 'Ohne Einsatzmeldung'),
          btns));
      }
      if (!l.length) grid.appendChild(h('div', { class: 'empty' }, 'Noch keine eigenen Szenarien. Neu anlegen, ein mitgeliefertes als Kopie bearbeiten oder eine Datei importieren.'));
      body.appendChild(grid);
    }
    const head = ctx.openModal('Szenariotraining', [body], [], 'wideBox tallBox');
    const tools = h('div', { class: 'chips' },
      btn('＋ Neues Szenario', 'chip on', () => openEditor(emptyScenario(), true)),
      btn('Importieren', 'chip', () => fileIn.click()),
      btn('Eigene exportieren', 'chip', () => own.length ? ctx.download(new Blob([exportScenarios(own)], { type: 'application/json' }), 'szenarien.json') : ctx.toast('Keine eigenen Szenarien')));
    head.insertBefore(tools, head.lastElementChild);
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
    const text = (label: string, get: () => string, set: (v: string) => void, multi = false, max = 4000) => {
      const inp = (multi ? h('textarea', { rows: '3', maxlength: String(max) }) : h('input', { type: 'text', maxlength: String(max) })) as HTMLInputElement;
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
    const render = () => {
      const scroller = box.closest('.box') as HTMLElement | null;
      const y = scroller?.scrollTop ?? 0;
      box.innerHTML = '';
      const sw = h('input', { type: 'checkbox' }) as HTMLInputElement;
      sw.checked = w.sensorsOff;
      sw.addEventListener('change', () => { w.sensorsOff = sw.checked; });
      const cats = [...new Set(all().map((s) => (s.builtin ? s.category : s.category)).concat('Eigene Szenarien'))];
      const catList = h('datalist', { id: 'scCats' }, ...cats.map((c) => h('option', { value: c })));
      const catField = text('Kategorie', () => w.category, (v) => { w.category = v.trim() || 'Eigene Szenarien'; }, false, 40);
      catField.querySelector('input')!.setAttribute('list', 'scCats');
      box.append(
        h('div', { class: 'edGrid' }, text('Name', () => w.name, (v) => { w.name = v; }, false, 80), catField, catList),
        text('Einsatzmeldung (wird den Teilnehmern vorgelesen)', () => w.briefing, (v) => { w.briefing = v; }, true),
        text('Hintergrund und Lösung (nur für den Instruktor)', () => w.info, (v) => { w.info = v; }, true),
        text('Lernziele (eines je Zeile)', () => w.goals.join('\n'), (v) => { w.goals = v.split('\n').map((x) => x.trim()).filter(Boolean); }, true),
        h('label', { class: 'sw' }, h('span', {}, 'Sensoren zu Beginn abgenommen'), sw),
      );
      w.phases.forEach((ph, idx) => box.appendChild(phaseCard(ph, idx)));
      box.appendChild(btn('＋ Phase hinzufügen', 'addCard', () => { w.phases.push(emptyPhase(w.phases.length + 1)); render(); }));
      box.appendChild(h('div', { class: 'sectionTitle' }, 'Prüfung'));
      box.appendChild(issuesBox);
      validate();
      if (scroller) scroller.scrollTop = y;
    };
    const phaseOpts = (selfId: string): [string, string][] => [...w.phases.filter((p) => p.id !== selfId).map((p) => [p.id, `${w.phases.indexOf(p) + 1}: ${p.name || '(ohne Name)'}`] as [string, string]), ['end', 'Ende des Szenarios']];
    function phaseCard(ph: Phase, idx: number) {
      const card = h('section', { class: 'phEd' });
      card.dataset.id = ph.id;
      const name = h('input', { type: 'text', maxlength: '80', class: 'phNameIn', 'aria-label': 'Name der Phase' }) as HTMLInputElement;
      name.value = ph.name;
      name.addEventListener('input', () => { ph.name = name.value; validate(); });
      name.addEventListener('change', () => render()); // Zielauswahl anderer Phasen aktualisieren
      const move = (d: number) => { const j = idx + d; if (j < 0 || j >= w.phases.length) return; [w.phases[idx], w.phases[j]] = [w.phases[j], w.phases[idx]]; render(); };
      card.appendChild(h('div', { class: 'phEdHead' }, h('b', {}, String(idx + 1)), name,
        btn('↑', 'iconBtn', () => move(-1), 'nach oben'), btn('↓', 'iconBtn', () => move(1), 'nach unten'),
        btn('⧉', 'iconBtn', () => { const c = JSON.parse(JSON.stringify(ph)) as Phase; c.id = newId('p'); c.name = `${ph.name} (Kopie)`; w.phases.splice(idx + 1, 0, c); render(); }, 'Phase duplizieren'),
        btn('✕', 'iconBtn', () => {
          if (w.phases.length <= 1) { ctx.toast('Mindestens eine Phase'); return; }
          w.phases.splice(idx, 1);
          for (const p of w.phases) p.next = p.next.filter((t) => t.to !== ph.id);
          render();
        }, 'Phase löschen')));
      // Zustand
      const st = () => normalizePatient(full(ph.p));
      const line = h('div', { class: 'target' });
      const updLine = () => setText(line, stateLine(st()));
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
        line,
        h('div', { class: 'chips wrap' }, fromPreset, fromDev, fromDraft),
        h('div', { class: 'nfGrid' },
          h('label', { class: 'nf wide' }, h('span', {}, 'Rhythmus'), rh),
          h('label', { class: 'nf sw' }, h('span', {}, 'Puls tastbar'), pulse),
          ...MAIN_KEYS.map(num),
          h('label', { class: 'nf sw' }, h('span', {}, 'HLW läuft'), cpr),
          h('label', { class: 'nf' }, h('span', {}, 'Übergang'), dur)),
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
    ctx.openModal(isNew && !src.name ? 'Neues Szenario' : `Szenario bearbeiten`, [box], [['Abbrechen', '', () => { setTimeout(openLibrary, 0); }], ['Speichern', 'primary', save]], 'wideBox tallBox');
    saveBtn = box.closest('.box')?.querySelector('.actions .primary') ?? null;
    render();
  }

  return {
    page,
    openLibrary,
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
    summary: () => (run ? { title: run.sc.name, lines: run.summary(), score: run.score() } : null),
    /** Ablauf schließen (neue Übung ohne Szenario) */
    close() { if (!run) return; if (!run.ended) releaseShockOutcome(); run = null; pendingApply = false; persistRun(); rebuildKey = ''; ctx.refresh(); },
    /** für Tests */
    get run() { return run; },
  };
}
