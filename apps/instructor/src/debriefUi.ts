/**
 * Debriefing in five steps (Auffangen, Hauptproblem, Analyse, offene Fragen, Take-Home-Message). Left the questions and the
 * notes, right what the exercise tells about this step, the timeline with the video, or the observers. The way through is in
 * the foot; „Übung abschließen“ stands only at the end of it. View for the participants, clock, protocol with notes (PDF).
 */
import { keyEvent } from '@resqsim/web-shared/control';
import { OBSERVERS, roleInfo, type ObserverRole } from '@resqsim/web-shared/observers';
import { btn, h, icon, setCls, setText } from './dom';
import { markerTone, mmss } from './instructorModel';
import {
  CRM, crmFocus, debriefTargetMs, durationMs, emptyNotes, facts, loadNotes, notesOf, obsText, openChecks, STEPS, timeline, topics, type Topic,
  type DebriefData, type DebriefNotes, type Moment,
} from './debriefModel';
import type { Observation } from './observerModel';
import type { Rec } from './recUi';
import { choice, item, openSheet } from './sheet';
import { initVideo } from './videoUi';

export interface DebriefCtx {
  refreshers: (() => void)[];
  tNow(): number;
  /** Daten des laufenden/letzten Szenarios bzw. der freien Übung */
  data(): DebriefData | null;
  /** Protokoll (PDF) mit Debriefing-Notizen */
  exportPdf(notes: { title: string; lines: string[] }[]): void;
  /** close the exercise (asks first) */
  finish(): void;
  /** back to the open measures, null when there were none */
  back(): (() => void) | null;
  /** key of the recording (drawer „Mehr“) */
  recKey: HTMLElement;
  /** Aufnahme und Wiedergabe über den Hub */
  rec: Rec;
}

const NOTES_KEY = 'resqsim.instructor.debrief';
const KIND_LABEL: Record<Moment['kind'], string> = { phase: 'Phase', check: 'Maßnahme', therapy: 'Monitor', alarm: 'Alarm', marker: 'Marker', instr: 'Instruktor', info: 'Monitor', obs: 'Beobachter' };
/** Art des Eintrags; wichtige Geräteaktionen mit Symbol (Blitz = Schock) wie auf der Zeitleiste des Videos */
const tlLabel = (m: Moment) => { const k = m.type ? keyEvent(m.type) : null; return h('i', {}, ...(k ? [icon(k), ' '] : []), KIND_LABEL[m.kind]); };

type View = 'step' | 'time' | 'obs';

export function initDebrief(ctx: DebriefCtx) {
  const page = h('div', { class: 'body deb' });
  let notes: DebriefNotes = emptyNotes('');
  let step = 0;
  let view: View = 'step';
  let showInstr = false;
  let showObs = false;
  const persist = () => { try { localStorage.setItem(NOTES_KEY, JSON.stringify(notes)); } catch { /* voll/privat */ } };
  const keyOf = (d: DebriefData | null) => (d ? `${d.scId}|${d.startedAt}` : 'none');

  const CLOCK_OFF = 'clock:off';
  /** with the decision about the CPR clock (belongs to the notes of this run) */
  const data = (): DebriefData | null => { const d = ctx.data(); return d && { ...d, clockOff: notes.key === keyOf(d) && !!notes.ticks[CLOCK_OFF] }; };

  // ── head: clock of the debriefing, more ──
  const clockT = h('b');
  const clockS = h('small');
  const clockBtn = btn(h('span', {}, clockS, clockT), 'dbClock', () => {
    const now = ctx.tNow();
    if (notes.clockAt === null) notes.clockAt = now;
    else { notes.clockAcc += now - notes.clockAt; notes.clockAt = null; }
    persist();
    refreshClock();
  }, 'Uhr der Nachbesprechung starten oder anhalten');
  const pdfKey = () => item('Protokoll (PDF)', 'Übungsprotokoll mit den Notizen', () => ctx.exportPdf(noteSections()));
  const openMore = () => openSheet({ id: 'dbMore', title: 'Nachbesprechung', body: () => [
    item('Teilnehmenden zeigen', 'Ablauf und Zeitachse ohne Ihre Notizen und Beobachtungen', present), pdfKey(), ctx.recKey] });

  // ── left: questions and notes ──
  const stepBox = h('div', { class: 'work dbStep' });
  // ── right: what belongs to it ──
  const factBox = h('div', { class: 'dbFacts' });
  const openBox = h('div', { class: 'dbOpen' });
  // stopped wrongly? then the instructor's CPR switch counts again (facts, topics and scenes)
  const clockTxt = h('span');
  const clockOffBtn = btn(clockTxt, 'key', () => { notes.ticks[CLOCK_OFF] = !notes.ticks[CLOCK_OFF]; persist(); refreshData(); });
  const tlBox = h('ol', { class: 'dbTimeline' });
  const instrSw = h('input', { type: 'checkbox' }) as HTMLInputElement;
  instrSw.addEventListener('change', () => { showInstr = instrSw.checked; dataKey = ''; refreshData(); });
  const obsSw = h('input', { type: 'checkbox' }) as HTMLInputElement;
  obsSw.addEventListener('change', () => { showObs = obsSw.checked; dataKey = ''; refreshData(); });
  // Video: Zeitleiste, Szenen, Wiedergabe am Beamer (Wahl der Szenen je Durchlauf in den Notizen)
  const video = initVideo({
    rec: ctx.rec,
    choice: (k) => { const v = notes.text[`scene:${k}`]; return v === '+' || v === '-' ? v : ''; },
    setChoice: (k, v) => { if (v) notes.text[`scene:${k}`] = v; else delete notes.text[`scene:${k}`]; persist(); },
  });
  const empty = h('p', { class: 'q' }, 'Noch keine Daten aus dieser Übung.');
  const stepSide = h('div', { class: 'dbSide' });
  const timeSide = h('div', { class: 'dbSide' }, video.el,
    h('div', { class: 'two' }, h('label', { class: 'sw' }, h('span', {}, 'Eingriffe'), instrSw), h('label', { class: 'sw' }, h('span', {}, 'Beobachter'), obsSw)), tlBox);
  const obsSide = h('div', { class: 'dbSide' });
  const sideHost = h('div', { class: 'dbHost' });
  const viewSeg = choice<View>('Rechts zeigen', [['step', 'Zum Schritt'], ['time', 'Zeitachse'], ['obs', 'Beobachter']], () => view, (v) => setView(v));
  function setView(v: View) {
    view = v;
    viewSeg.sync();
    sideHost.replaceChildren({ step: stepSide, time: timeSide, obs: obsSide }[v]);
    sideHost.scrollTop = 0;
  }
  page.append(stepBox, h('div', { class: 'side' }, viewSeg, sideHost));

  /** expandable row; stays open when the content is built anew */
  const opened = new Set<string>();
  function fold(id: string, cls: string, head: (Node | string)[], ...body: (Node | string)[]) {
    const d = h('details', { class: `dbFold ${cls}` }, h('summary', {}, ...head), h('div', { class: 'dbFoldBody' }, ...body)) as HTMLDetailsElement;
    d.open = opened.has(id);
    d.addEventListener('toggle', () => { if (d.open) opened.add(id); else if (d.isConnected) opened.delete(id); });
    return d;
  }

  /** Leitfragen des Schritts: nur als Hinweis und Hilfe, nichts zum Abhaken */
  const guide = (ps: { text: string; hint?: string }[]) => h('ul', { class: 'dbGuide' }, ...ps.map((p) => h('li', {}, h('span', {}, p.text), p.hint ? h('small', {}, p.hint) : '')));
  /** Gesprächsthemen aus dem Verlauf, in 3B-Form */
  const topicCards = (tp: Topic[]) => h('div', { class: 'dbTopics' },
    tp.length ? h('ol', {}, ...tp.map((t) => h('li', { class: t.tone }, fold(`topic:${t.title}`, '',
      [h('b', {}, t.title), h('small', { class: `tone ${t.tone}` }, t.tone === 'neg' ? 'verbesserbar' : 'gut gelaufen')],
      h('dl', {}, h('dt', {}, 'Beobachtung'), h('dd', {}, t.see), h('dt', {}, 'Beurteilung'), h('dd', {}, t.judge), h('dt', {}, 'Befragung'), h('dd', { class: 'ask' }, t.ask))))))
      : h('p', { class: 'q' }, 'Nichts Auffälliges im Verlauf. Marken „Gut“ und „Ansprechen“ aus der Übung stehen hier als Themen.'));
  const noteField = (id: string, label: string, placeholder: string, rows = 4) => {
    const ta = h('textarea', { rows: String(rows), placeholder, maxlength: '4000', 'aria-label': label }) as HTMLTextAreaElement;
    ta.value = notes.text[id] ?? '';
    ta.addEventListener('input', () => { notes.text[id] = ta.value; persist(); });
    return h('label', { class: 'field dbNote' }, h('span', {}, label), ta);
  };

  // Themen und Take-Home-Vorschläge: eigene Behälter, beim neuen Verlauf nur deren Inhalt tauschen (Notizfelder bleiben)
  const topicHost = h('div');
  const takeHost = h('div');
  function fillTopics(d: DebriefData | null) {
    const tp = d ? topics(d, ctx.tNow()) : [];
    topicHost.replaceChildren(d ? topicCards(tp) : '');
    takeHost.replaceChildren(tp.length ? h('div', { class: 'dbTake' }, h('h3', {}, 'Falls das Team ins Stocken kommt'),
      h('ul', {}, ...tp.map((t) => h('li', { class: t.tone }, t.take)))) : '');
  }
  // notes of the observers (phones): only here and, on request, in the timeline – never for the participants or in the PDF
  const obsHost = h('div', { class: 'dbObs' });
  const obsCount = h('small');
  let obsKey = '';
  const shownObs = (d: DebriefData) => notesOf(d.obs).filter((o) => !notes.ticks[`oh:${o.id}`]);
  function obsRow(o: Observation, rel: string) {
    const done = `od:${o.id}`, hidden = `oh:${o.id}`;
    const flip = (id: string) => { notes.ticks[id] = !notes.ticks[id]; persist(); refreshData(); };
    const row = btn(h('span', { class: 'box' }), `chk${notes.ticks[done] ? ' done' : ''}`, () => flip(done), 'antippen = besprochen');
    row.append(h('span', { class: 'txt' }, obsText(o)), h('small', {}, rel));
    row.setAttribute('aria-pressed', String(!!notes.ticks[done]));
    return h('div', { class: `obsNote${notes.ticks[hidden] ? ' out' : ''}` }, row, btn(notes.ticks[hidden] ? 'Einblenden' : 'Ausblenden', 'pill', () => flip(hidden)));
  }
  function fillObs(d: DebriefData | null) {
    const all = d ? notesOf(d.obs).slice().sort((a, b) => a.at - b.at) : [];
    const k = JSON.stringify([d?.startedAt, all.map((o) => [o.id, o.text, notes.ticks[`od:${o.id}`], notes.ticks[`oh:${o.id}`]])]);
    if (k === obsKey) return;
    obsKey = k;
    setText(obsCount, all.length ? `${all.length} vom Handy` : 'Rückmeldungen notieren');
    obsHost.replaceChildren(...(['lead', 'good', 'talk', 'clock'] as ObserverRole[]).flatMap((role) => {
      const xs = all.filter((o) => o.role === role);
      return xs.length ? [h('div', { class: 'sectionTitle' }, roleInfo(role).role), ...xs.map((o) => obsRow(o, mmss(Math.max(0, o.at - d!.startedAt))))] : [];
    }));
  }
  // ── foot ──
  const footTx = h('span');
  const backBtn = btn('Zurück', 'merk', () => { if (step) go(step - 1); else ctx.back()?.(); });
  const nextL = h('b'), nextS = h('small');
  const nextBtn = btn(h('span', {}, nextL, nextS), 'go hot', () => {
    notes.ticks[`step:${STEPS[step].id}`] = true;
    persist();
    if (step < STEPS.length - 1) go(step + 1); else ctx.finish();
  });
  const foot = h('footer', { class: 'foot' }, backBtn, h('div', { class: 'strip' }, footTx), h('div', { class: 'ways' }, nextBtn));
  function go(i: number) {
    step = i;
    renderStep();
    setView('step');
  }
  function renderFoot() {
    const last = step === STEPS.length - 1;
    setText(footTx, `Schritt ${step + 1} von ${STEPS.length}: ${STEPS[step].title}`);
    setText(nextL, last ? 'Übung abschließen' : 'Weiter');
    setText(nextS, last ? 'zurück zur Auswahl' : STEPS[step + 1].title);
    backBtn.disabled = !step && !ctx.back();
  }
  const list = (title: string, l: readonly string[]) => (l.length ? [h('h3', {}, title), h('ul', {}, ...l.map((x) => h('li', {}, x)))] : []);
  function renderStep() {
    const s = STEPS[step];
    const d = data();
    stepBox.dataset.step = s.id;
    stepBox.replaceChildren(h('h2', {}, s.sub), guide(s.prompts), ...(s.note ? [noteField(s.note.id, s.note.label, s.note.placeholder)] : []));
    fillTopics(d);
    const goalsCrm = d?.goalsCrm ?? [], focus = crmFocus(goalsCrm);
    const side: Record<string, () => (Node | string)[]> = {
      problem: () => [...(d?.problem ? [h('h3', {}, 'Auflösung, nur für Sie'), h('p', { class: 'q' }, d.problem)] : []), ...list('Medizinische Lernziele', d?.goalsMed ?? [])],
      analysis: () => [topicHost, openBox, fold('crm', 'crmSec', [h('b', {}, 'CRM-Leitsätze'), h('small', {}, 'antippen, wenn besprochen')],
        ...(goalsCrm.length ? [h('p', { class: 'q' }, `Lernziele dieses Szenarios: ${goalsCrm.join(', ')}`)] : []),
        h('div', { class: 'crmChips' }, ...CRM.map((c, i) => {
          const id = `crm:${i}`;
          const b = btn(`${i + 1}. ${c}`, `key${focus.has(i) ? ' focus' : ''}`, () => { notes.ticks[id] = !notes.ticks[id]; b.setAttribute('aria-pressed', String(!!notes.ticks[id])); persist(); });
          b.setAttribute('aria-pressed', String(!!notes.ticks[id]));
          return b;
        })))],
      open: () => [...list('Medizinische Lernziele', d?.goalsMed ?? []), ...list('Lernziele Team', goalsCrm), openBox],
      home: () => [takeHost, ...list('Lernziele', [...(d?.goalsMed ?? []), ...goalsCrm]), pdfKey()],
    };
    const own = side[s.id]?.() ?? [factBox, clockOffBtn];
    stepSide.replaceChildren(...(d ? own : [empty]));
    if (d && !stepSide.childNodes.length) stepSide.append(factBox);
    renderFoot();
  }
  function renderObs() {
    obsSide.replaceChildren(h('p', { class: 'q' }, obsCount), obsHost, ...OBSERVERS.map((o) => fold(`role:${o.id}`, 'obs', [h('b', {}, o.role), h('small', {}, o.task)],
      h('ul', {}, ...o.look.map((l) => h('li', {}, l))), h('p', { class: 'say' }, o.say), noteField(`obs:${o.id}`, `Rückmeldung ${o.role}`, 'Stichworte …', 2))));
  }

  // ── Daten ──
  let dataKey = '';
  /** the „Dauer“ fact of a running exercise: counts on every refresh, not only when the facts are built anew */
  let durEl: HTMLElement | null = null;
  function refreshData() {
    const d = data();
    const now = ctx.tNow();
    const k = keyOf(d);
    if (k !== notes.key) {
      notes = loadNotes(localStorage.getItem(NOTES_KEY), k);
      opened.clear();
      step = 0;
      renderStep();
      renderObs();
      setView('step');
    }
    fillObs(d);
    const taps = (d?.obs ?? []).filter((o) => o.kind === 'on' || o.kind === 'off');
    const tapKey = `${taps.map((o) => o.id).join()}${d?.clockOff}`;
    clockOffBtn.hidden = !taps.some((o) => o.kind === 'on');
    setText(clockTxt, d?.clockOff ? 'HLW-Uhr verwenden' : 'HLW-Uhr verwerfen');
    // nur neu aufbauen, wenn sich etwas geändert hat (Ereignisse, Phasen, Maßnahmen, Vitalwerte im 10-s-Raster)
    const dk = d ? `${k}|${d.events.length}|${d.phases.length}|${d.checks.filter((c) => c.at).length}|${d.endedAt}|${Math.floor(d.vitals.length / 2)}|${showInstr}|${showObs}|${showObs ? obsKey : ''}|${tapKey}` : 'none';
    if (d && durEl) setText(durEl, mmss(durationMs(d, now)));
    if (dk === dataKey) return;
    dataKey = dk;
    durEl = null;
    factBox.innerHTML = '';
    openBox.innerHTML = '';
    tlBox.innerHTML = '';
    if (!d) { tlBox.appendChild(h('li', { class: 'q' }, 'Noch keine Ereignisse.')); return; }
    for (const f of facts(d, now)) {
      const b = h('b', {}, f.value);
      if (f.label === 'Dauer') durEl = b;
      factBox.appendChild(h('div', { class: 'fact' }, h('small', {}, f.label), b, f.hint ? h('span', {}, f.hint) : ''));
    }
    fillTopics(d);
    const open = openChecks(d);
    if (open.length) {
      const byPhase = new Map<string, string[]>();
      for (const c of open) byPhase.set(c.phase, [...(byPhase.get(c.phase) ?? []), c.text]);
      openBox.append(h('h3', {}, `Nicht gemacht: ${open.length} von ${d.checks.length} Maßnahmen`),
        h('div', { class: 'openPhases' }, ...[...byPhase].map(([ph, texts]) => h('div', { class: 'openPh' }, h('b', {}, ph), h('ul', {}, ...texts.map((t) => h('li', {}, t)))))));
    }
    // Zeile antippen: die Stelle am Beamer zeigen (wenn eine Aufnahme da ist)
    for (const m of timeline({ ...d, obs: shownObs(d) }, { instr: showInstr, obs: showObs })) {
      const li = h('li', { class: `m ${m.kind === 'obs' ? 'watcher' : m.kind}${m.kind === 'marker' ? ` ${markerTone(m.text)}` : ''}` }, h('time', {}, m.rel), tlLabel(m), h('span', {}, m.text));
      li.addEventListener('click', () => video.playAt(m.kind === 'obs' ? 'Beobachtung' : m.text, m.at)); // the title is shown on the beamer
      tlBox.appendChild(li);
    }
    if (!tlBox.children.length) tlBox.appendChild(h('li', { class: 'q' }, 'keine Ereignisse'));
  }
  function refreshClock() {
    const d = data();
    const now = ctx.tNow();
    const run = notes.clockAt !== null;
    const ms = notes.clockAcc + (run ? now - notes.clockAt! : 0);
    const target = d ? debriefTargetMs(d, now) : 0;
    setText(clockS, run ? 'Nachbesprechung läuft' : ms ? 'Uhr angehalten' : 'Uhr starten');
    setText(clockT, `${mmss(ms)}${target ? ` / ${Math.round(target / 60_000)} min` : ''}`);
    setCls(clockBtn, `dbClock${run ? ' on' : ''}${target && ms > target ? ' over' : ''}`);
    clockBtn.title = `Richtwert: mindestens doppelte Szenariodauer${target ? ` (${Math.round(target / 60_000)} min)` : ''}`;
  }
  // nur sichtbar aktualisieren (die Daten werden aus dem ganzen Verlauf aufbereitet)
  ctx.refreshers.push(() => { if (!page.isConnected) return; refreshData(); refreshClock(); renderFoot(); video.refresh(data()); });

  // ── Teilnehmeransicht ──
  // im Debriefing-Reiter (kein eigenes Fenster), Kopf mit Zurück-Knopf wie im Szenarien-Reiter
  const pres = h('div', { class: 'present dbPresent', hidden: '', role: 'dialog', 'aria-modal': 'true', 'aria-labelledby': 'dbPresTitle' });
  document.body.appendChild(pres);
  const closePresent = () => { pres.hidden = true; };
  document.addEventListener('keydown', (e) => { if (e.key === 'Escape' && !pres.hidden) { e.stopPropagation(); closePresent(); } }, true);
  function present() {
    const d = data();
    if (!d) return;
    const now = ctx.tNow();
    pres.innerHTML = '';
    pres.append(
      h('div', { class: 'presHead' }, btn('Zurück', 'key', closePresent),
        h('div', { class: 'lt' }, h('b', { id: 'dbPresTitle' }, d.title), h('small', {}, `Für die Teilnehmenden, Dauer ${mmss(durationMs(d, now))}`))),
      d.phases.length ? h('ol', { class: 'dbPresPhases' }, ...d.phases.map((p) => h('li', {}, h('time', {}, mmss(Math.max(0, p.at - d.startedAt))), h('b', {}, p.name)))) : '',
      h('ol', { class: 'dbTimeline big' }, ...timeline(d).filter((m) => m.kind !== 'phase').map((m) => h('li', { class: `m ${m.kind}${m.kind === 'marker' ? ` ${markerTone(m.text)}` : ''}` }, h('time', {}, m.rel), tlLabel(m), h('span', {}, m.text)))),
    );
    pres.hidden = false;
    pres.scrollTop = 0;
  }

  /** Notizen für das Protokoll */
  function noteSections() {
    const out: { title: string; lines: string[] }[] = [];
    for (const s of STEPS) {
      const text = (s.note ? notes.text[s.note.id] ?? '' : '').split('\n').map((l) => l.trim()).filter(Boolean);
      const extra: string[] = [];
      if (s.id === 'analysis') {
        const crm = CRM.filter((_, i) => notes.ticks[`crm:${i}`]);
        if (crm.length) extra.push(`CRM besprochen: ${crm.join(' ')}`);
        for (const o of OBSERVERS) { const t = (notes.text[`obs:${o.id}`] ?? '').trim(); if (t) extra.push(`${o.role}: ${t.replace(/\s*\n\s*/g, ' · ')}`); }
      }
      if (text.length || extra.length) out.push({ title: s.title, lines: [...text, ...extra] });
    }
    return out;
  }

  renderStep();
  renderObs();
  setView('step');
  return {
    page,
    foot,
    clockBtn,
    openMore,
    present,
    /** Übung abgeschlossen: Notizen, Uhr und Ansicht zurück */
    reset() {
      notes = emptyNotes('');
      try { localStorage.removeItem(NOTES_KEY); } catch { /* privat */ }
      step = 0;
      opened.clear();
      showInstr = false;
      instrSw.checked = false;
      showObs = false;
      obsSw.checked = false;
      dataKey = '';
      video.reset();
      closePresent();
      renderStep();
      renderObs();
      setView('step');
    },
    /** for tests */
    get notes() { return notes; },
    get step() { return step; },
  };
}
