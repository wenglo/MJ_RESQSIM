/**
 * Reiter „Debriefing“: Gespräch (Auffangen → Hauptproblem → Analyse → offene Fragen → Take-Home-Message, mit Fragehilfen
 * und Notizen), Daten (Kennzahlen, offene Maßnahmen je Phase) und Zeitachse (mit Video). Auf dem iPad eine Ansicht zur Zeit
 * (Umschalter), auf großen Bildschirmen Gespräch links und Daten mit Zeitachse rechts. Teilnehmeransicht im Vollbild, Debriefing-Uhr, Protokoll mit Notizen (PDF).
 */
import { keyEvent } from '@resqsim/web-shared/control';
import { OBSERVERS, roleInfo, type ObserverRole } from '@resqsim/web-shared/observers';
import { btn, h, icon, setCls, setText } from './dom';
import { markerTone, mmss } from './instructorModel';
import { closeModal, openModal } from './modal';
import {
  CRM, crmFocus, debriefTargetMs, durationMs, emptyNotes, facts, loadNotes, notesOf, obsText, openChecks, STEPS, timeline, topics, type Topic,
  type DebriefData, type DebriefNotes, type Moment,
} from './debriefModel';
import type { Observation } from './observerModel';
import type { Rec } from './recUi';
import { initVideo } from './videoUi';

export interface DebriefCtx {
  refreshers: (() => void)[];
  tNow(): number;
  /** Daten des laufenden/letzten Szenarios bzw. der freien Übung */
  data(): DebriefData | null;
  /** Protokoll (PDF) mit Debriefing-Notizen */
  exportPdf(notes: { title: string; lines: string[] }[]): void;
  /** Übung abschließen (mit Rückfrage) */
  finish(): void;
  /** Aufnahme und Wiedergabe über den Hub */
  rec: Rec;
}

const NOTES_KEY = 'resqsim.instructor.debrief';
const KIND_LABEL: Record<Moment['kind'], string> = { phase: 'Phase', check: 'Maßnahme', therapy: 'Monitor', alarm: 'Alarm', marker: 'Marker', instr: 'Instruktor', info: 'Monitor', obs: 'Beobachter' };
/** Art des Eintrags; wichtige Geräteaktionen mit Symbol (Blitz = Schock) wie auf der Zeitleiste des Videos */
const tlLabel = (m: Moment) => { const k = m.type ? keyEvent(m.type) : null; return h('i', {}, ...(k ? [icon(k), ' '] : []), KIND_LABEL[m.kind]); };

type View = 'talk' | 'data' | 'time';
const VIEWS: [View, string][] = [['talk', 'Gespräch'], ['data', 'Daten'], ['time', 'Zeitachse']];

export function initDebrief(ctx: DebriefCtx) {
  const page = h('div', { class: 'page dbPage' });
  let notes: DebriefNotes = emptyNotes('');
  let step = 0;
  let showInstr = false;
  let showObs = false;
  const persist = () => { try { localStorage.setItem(NOTES_KEY, JSON.stringify(notes)); } catch { /* voll/privat */ } };
  const keyOf = (d: DebriefData | null) => (d ? `${d.scId}|${d.startedAt}` : 'none');

  const CLOCK_OFF = 'clock:off';
  /** with the decision about the CPR clock (belongs to the notes of this run) */
  const data = (): DebriefData | null => { const d = ctx.data(); return d && { ...d, clockOff: notes.key === keyOf(d) && !!notes.ticks[CLOCK_OFF] }; };

  // ── Kopf: Titel, Dauer, Debriefing-Uhr, Teilnehmeransicht, PDF ──
  const title = h('b');
  const sub = h('small');
  const clockT = h('b');
  const clockS = h('small');
  const clockBtn = btn(h('span', {}, clockS, clockT), 'dbClock', () => {
    const now = ctx.tNow();
    if (notes.clockAt === null) notes.clockAt = now;
    else { notes.clockAcc += now - notes.clockAt; notes.clockAt = null; }
    persist();
    refreshClock();
  }, 'Debriefing-Uhr starten/anhalten');
  // rarely needed: in a dialog; „Abschließen“ only in the last step
  const menuItem = (label: string, hint: string, fn: () => void) => btn(h('span', {}, h('b', {}, label), h('small', {}, hint)), 'mbtn wide', () => { closeModal(); fn(); });
  const moreBtn = btn('…', 'chip dbMore', () => openModal('Debriefing', [h('div', { class: 'libMenu' },
    menuItem('Teilnehmern zeigen', 'Ablauf und Zeitachse ohne Instruktor-Informationen', () => present()),
    menuItem('Protokoll (PDF)', 'Übungsprotokoll mit den Notizen aus dem Debriefing', () => ctx.exportPdf(noteSections())))], []), 'Teilnehmern zeigen, Protokoll (PDF)');
  page.appendChild(h('div', { class: 'dbHead' }, h('div', { class: 'lt' }, title, sub), clockBtn, moreBtn));

  // ── Ansicht: Gespräch · Daten · Zeitachse (große Bildschirme zeigen alles nebeneinander, ohne Umschalter) ──
  const wrap = h('div', { class: 'dbWrap' });
  const viewSeg = h('div', { class: 'seg dbView', role: 'group', 'aria-label': 'Ansicht' });
  function setView(v: View) {
    wrap.dataset.view = v;
    viewSeg.querySelectorAll<HTMLButtonElement>('button').forEach((b) => { const on = b.dataset.view === v; b.classList.toggle('on', on); b.setAttribute('aria-pressed', String(on)); });
    page.closest('#main')?.scrollTo({ top: 0 });
  }
  for (const [v, l] of VIEWS) { const b = btn(l, '', () => setView(v)); b.dataset.view = v; viewSeg.appendChild(b); }
  page.appendChild(viewSeg);

  // ── links: Gesprächsstruktur ──
  const stepper = h('ol', { class: 'dbStepper' });
  const stepBox = h('div', { class: 'dbStep' });
  const left = h('div', { class: 'dbLeft' }, stepper, stepBox);
  // ── rechts: Daten ──
  const factBox = h('div', { class: 'dbFacts' });
  const openBox = h('div', { class: 'dbOpen' });
  // stopped wrongly? then the instructor's CPR switch counts again (facts, topics and scenes)
  const clockTxt = h('span');
  const clockOffBtn = btn(clockTxt, 'textBtn', () => { notes.ticks[CLOCK_OFF] = !notes.ticks[CLOCK_OFF]; persist(); refreshData(); });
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
  const empty = h('p', { class: 'dbEmpty' }, 'Noch keine Daten. Nach einem Szenario – oder einer freien Übung, sobald die Szenariozeit läuft (unten links antippen) – stehen hier Phasen, Maßnahmen, Ereignisse des Monitors und der Vitalverlauf.');
  const right = h('div', { class: 'dbRight' },
    h('section', { class: 'dbData' }, h('div', { class: 'secHead' }, h('b', {}, 'Daten'), h('small', {}, 'aus Monitor und Ablauf')), empty, factBox, clockOffBtn, openBox),
    h('section', { class: 'dbTime' }, video.el,
      h('div', { class: 'secHead' }, h('b', {}, 'Zeitachse'), h('small', {}),
        h('label', { class: 'mini' }, instrSw, h('span', {}, 'Instruktor-Eingriffe')),
        h('label', { class: 'mini' }, obsSw, h('span', {}, 'Beobachter'))),
      tlBox));
  wrap.append(left, right);
  page.appendChild(wrap);
  setView('talk');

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
    h('div', { class: 'secHead' }, h('b', {}, 'Gesprächsthemen'), h('small', {}, 'aus diesem Verlauf')),
    tp.length ? h('ol', {}, ...tp.map((t) => h('li', { class: t.tone }, fold(`topic:${t.title}`, '',
      [h('b', {}, t.title), h('small', { class: `tone ${t.tone}` }, t.tone === 'neg' ? 'verbesserbar' : 'gut gelaufen')],
      h('dl', {}, h('dt', {}, 'Beobachtung'), h('dd', {}, t.see), h('dt', {}, 'Beurteilung'), h('dd', {}, t.judge), h('dt', {}, 'Befragung'), h('dd', { class: 'ask' }, t.ask))))))
      : h('p', { class: 'dbEmpty' }, 'Im Verlauf ist nichts Auffälliges – Marker („Gut gemacht“ / „Nachbesprechen“) während des Szenarios ergeben hier Themen.'));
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
    takeHost.replaceChildren(tp.length ? h('div', { class: 'dbBox dbTake' }, h('div', { class: 'secHead' }, h('b', {}, 'Mögliche Take-Home-Messages'), h('small', {}, 'falls das Team ins Stocken kommt')),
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
    return h('div', { class: `obsNote${notes.ticks[hidden] ? ' out' : ''}` }, row, btn(notes.ticks[hidden] ? 'Einblenden' : 'Ausblenden', 'textBtn', () => flip(hidden)));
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
  function renderStepper() {
    stepper.innerHTML = '';
    STEPS.forEach((s, i) => {
      // erledigt: mit „Weiter“ abgeschlossen
      const done = !!notes.ticks[`step:${s.id}`];
      const b = btn(h('span', {}, h('b', {}, done ? '✓' : String(i + 1)), h('span', {}, s.title)), '', () => { step = i; renderStep(); renderStepper(); }, `${i + 1}. ${s.title}`);
      stepper.appendChild(h('li', { class: `${i === step ? 'on' : ''}${done ? ' done' : ''}` }, b));
    });
  }

  function go(i: number) {
    step = i;
    renderStep();
    renderStepper();
    // nur den Inhaltsbereich an den Anfang – scrollIntoView verschob auch die (nicht scrollbare) Seite samt Reiterleiste
    const sc = page.closest('#main');
    if (sc) sc.scrollTop = 0;
  }
  function renderStep() {
    const s = STEPS[step];
    const d = data();
    stepBox.innerHTML = '';
    // Zurück/Weiter oben neben der Überschrift: ohne Scrollen zum nächsten Schritt
    const nav = h('div', { class: 'dbNav' });
    // immer beide, feste Beschriftung und Breite (Ziel im Tooltip) – die Knöpfe bleiben beim Blättern an derselben Stelle
    const back = btn('‹ Zurück', 'mbtn', () => go(step - 1), step > 0 ? `Zurück: ${STEPS[step - 1].title}` : 'erster Schritt');
    back.disabled = step === 0;
    nav.appendChild(back);
    if (step < STEPS.length - 1) nav.appendChild(btn('Weiter ›', 'mbtn primary', () => { notes.ticks[`step:${s.id}`] = true; persist(); go(step + 1); }, `Weiter: ${STEPS[step + 1].title}`));
    else nav.appendChild(btn('Abschließen …', 'mbtn finBtn', () => { notes.ticks[`step:${s.id}`] = true; persist(); renderStepper(); ctx.finish(); }, 'Protokoll vorher sichern – danach ist alles im Ausgangszustand'));
    stepBox.append(h('div', { class: 'dbStepHead' }, h('b', {}, s.sub), nav));
    // Analyse: zuerst die konkreten Themen aus dem Verlauf, darunter die Hilfen als aufklappbare Abschnitte
    if (s.id === 'analysis') stepBox.append(topicHost, fold('guide', 'guideSec', [h('b', {}, 'Leitfragen')], guide(s.prompts)));
    else stepBox.appendChild(guide(s.prompts));
    if (s.id === 'home') stepBox.appendChild(takeHost);
    fillTopics(d);
    if (s.id === 'problem' && d && (d.problem || d.goalsMed.length)) {
      const det = h('details', { class: 'instrInfo' }, h('summary', {}, 'Auflösung (nur Instruktor)'),
        d.problem ? h('p', {}, d.problem) : '',
        d.goalsMed.length ? h('div', { class: 'sectionTitle' }, 'Medizinische Lernziele') : '',
        d.goalsMed.length ? h('ul', { class: 'goals' }, ...d.goalsMed.map((g) => h('li', {}, g))) : '');
      stepBox.appendChild(det);
    }
    if (s.id === 'analysis') {
      const goalsCrm = d?.goalsCrm ?? [];
      const fokus = crmFocus(goalsCrm);
      stepBox.appendChild(fold('crm', 'crmSec', [h('b', {}, 'CRM-Leitsätze'), h('small', {}, 'antippen = besprochen')],
        goalsCrm.length ? h('p', { class: 'hint' }, `Lernziele dieses Szenarios: ${goalsCrm.join(' · ')}`) : '',
        h('div', { class: 'crmChips' }, ...CRM.map((c, i) => {
          const id = `crm:${i}`;
          const focus = fokus.has(i);
          const b = btn(`${i + 1}. ${c}`, `chip${notes.ticks[id] ? ' on' : ''}${focus ? ' focus' : ''}`, () => { notes.ticks[id] = !notes.ticks[id]; b.classList.toggle('on', !!notes.ticks[id]); persist(); });
          return b;
        }))));
      stepBox.appendChild(fold('obs', 'obsSec', [h('b', {}, 'Beobachter aus dem Plenum'), obsCount],
        obsHost,
        h('div', { class: 'obsGrid' }, ...OBSERVERS.map((o) => h('div', { class: 'obs' },
          h('b', {}, o.role), h('small', {}, o.task),
          h('ul', {}, ...o.look.map((l) => h('li', {}, l))),
          h('p', { class: 'say' }, o.say),
          noteField(`obs:${o.id}`, `Rückmeldung ${o.role}`, 'Stichworte …', 2))))));
    }
    if (s.note) stepBox.appendChild(noteField(s.note.id, s.note.label, s.note.placeholder, s.id === 'analysis' ? 2 : 4));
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
      setView('talk');
      renderStepper();
      renderStep();
    }
    setText(title, d ? d.title : 'Debriefing');
    setText(sub, d ? `${d.endedAt ? 'Dauer' : 'läuft seit'} ${mmss(durationMs(d, now))}${d.phases.length ? ` · ${d.phases.length} Phase${d.phases.length === 1 ? '' : 'n'}` : ''}` : 'noch keine Übung');
    moreBtn.disabled = !d;
    empty.hidden = !!d;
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
    if (!d) { tlBox.appendChild(h('li', { class: 'dbEmpty' }, 'Noch keine Ereignisse.')); return; }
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
      openBox.append(h('div', { class: 'secHead' }, h('b', {}, 'Nicht erledigt'), h('small', {}, `${open.length} von ${d.checks.length} Maßnahmen`)),
        h('div', { class: 'openPhases' }, ...[...byPhase].map(([ph, texts]) => h('div', { class: 'openPh' }, h('b', {}, ph), h('ul', {}, ...texts.map((t) => h('li', {}, t)))))));
    }
    // Zeile antippen: die Stelle am Beamer zeigen (wenn eine Aufnahme da ist)
    for (const m of timeline({ ...d, obs: shownObs(d) }, { instr: showInstr, obs: showObs })) {
      const li = h('li', { class: `m ${m.kind === 'obs' ? 'watcher' : m.kind}${m.kind === 'marker' ? ` ${markerTone(m.text)}` : ''}` }, h('time', {}, m.rel), tlLabel(m), h('span', {}, m.text));
      li.addEventListener('click', () => video.playAt(m.kind === 'obs' ? 'Beobachtung' : m.text, m.at)); // the title is shown on the beamer
      tlBox.appendChild(li);
    }
    if (!tlBox.children.length) tlBox.appendChild(h('li', { class: 'dbEmpty' }, 'keine Ereignisse'));
  }
  function refreshClock() {
    const d = data();
    const now = ctx.tNow();
    const run = notes.clockAt !== null;
    const ms = notes.clockAcc + (run ? now - notes.clockAt! : 0);
    const target = d ? debriefTargetMs(d, now) : 0;
    setText(clockS, run ? 'Debriefing läuft · anhalten' : ms ? 'Debriefing pausiert · weiter' : 'Debriefing starten');
    setText(clockT, `${mmss(ms)}${target ? ` / ${Math.round(target / 60_000)} min` : ''}`);
    setCls(clockBtn, `dbClock${run ? ' on' : ''}${target && ms > target ? ' over' : ''}`);
    clockBtn.title = `Richtwert: mindestens doppelte Szenariodauer${target ? ` (${Math.round(target / 60_000)} min)` : ''}`;
  }
  // nur sichtbar aktualisieren (die Daten werden aus dem ganzen Verlauf aufbereitet)
  ctx.refreshers.push(() => { if (page.hidden && dataKey !== '') return; refreshData(); refreshClock(); video.refresh(data()); });

  // ── Teilnehmeransicht ──
  // im Debriefing-Reiter (kein eigenes Fenster), Kopf mit Zurück-Knopf wie im Szenarien-Reiter
  const pres = h('div', { class: 'present dbPresent inTab', hidden: '', role: 'dialog', 'aria-modal': 'true', 'aria-labelledby': 'dbPresTitle' });
  page.appendChild(pres);
  const closePresent = () => { pres.hidden = true; };
  document.addEventListener('keydown', (e) => { if (e.key === 'Escape' && !pres.hidden) { e.stopPropagation(); closePresent(); } }, true);
  function present() {
    const d = data();
    if (!d) return;
    const now = ctx.tNow();
    pres.innerHTML = '';
    pres.append(
      h('div', { class: 'prepHead presHead' }, btn('‹', 'backBtn', closePresent, 'Zurück'),
        h('div', { class: 'lt' }, h('b', { id: 'dbPresTitle' }, d.title), h('small', {}, `Für die Teilnehmer · Dauer ${mmss(durationMs(d, now))}`))),
      d.phases.length ? h('ol', { class: 'dbPresPhases' }, ...d.phases.map((p) => h('li', {}, h('time', {}, mmss(Math.max(0, p.at - d.startedAt))), h('b', {}, p.name)))) : '',
      h('ol', { class: 'dbTimeline big' }, ...timeline(d).filter((m) => m.kind !== 'phase').map((m) => h('li', { class: `m ${m.kind}${m.kind === 'marker' ? ` ${markerTone(m.text)}` : ''}` }, h('time', {}, m.rel), tlLabel(m), h('span', {}, m.text)))),
    );
    page.closest('#main')?.scrollTo({ top: 0 });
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

  renderStepper();
  renderStep();
  return {
    page,
    present,
    /** Übung abgeschlossen: Notizen, Uhr und Ansicht zurück */
    reset() {
      notes = emptyNotes('');
      try { localStorage.removeItem(NOTES_KEY); } catch { /* privat */ }
      step = 0;
      opened.clear();
      setView('talk');
      showInstr = false;
      instrSw.checked = false;
      showObs = false;
      obsSw.checked = false;
      dataKey = '';
      video.reset();
      closePresent();
      renderStepper();
      renderStep();
      refreshData();
      refreshClock();
    },
    /** für Tests */
    get notes() { return notes; },
  };
}
