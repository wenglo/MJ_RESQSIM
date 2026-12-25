/**
 * Instructor app (iPad, also iPhone and desktop): one page per part of the exercise.
 *
 *   list → preparation → exercise → comparing → debriefing in five steps → list
 *
 * This file is the frame: which page is on, the head (case, course, clock), the drawers for setting up, watching while
 * another device controls. State and link: app.ts. Pages: library.ts, runView.ts, debriefUi.ts. Look: docs/UI_INSTRUKTOR.md.
 * Exactly one device controls (hub); others see the live picture and the journal and can take over with the PIN.
 */
import { blockZoom, fullscreenOnTouch } from '@resqsim/web-shared/fullscreen';
import { touchSliders } from '@resqsim/web-shared/slider';
import { keepScreenAwake } from '@resqsim/web-shared/wake';
import {
  act, clock, commit, ctl, ctlWho, deviceSeen, download, draft, dropDocs, hhmm, hooks, linkUp, loadPreset, newExercise, noteSent, online, openTakeover, powered,
  refresh, refreshers, refreshNow, saveSession, send, setDraft, snap, stamp, store, tNow, ui, watching,
} from './app';
import { protocolPdf } from './debrief';
import { initDebrief } from './debriefUi';
import { exportHook, journalBox, licenseBox, modulesBox, monitorBox, radioBox, sensorsBox } from './deviceUi';
import { btn, h, setCls, setText, show } from './dom';
import { initFoot } from './foot';
import { hms, mmss, preset, protocolRows } from './instructorModel';
import { initLibrary } from './library';
import { closeModal, confirmDo, modal, openModal, toast, toastEl } from './modal';
import { initObservers } from './observerLink';
import { initRec } from './recUi';
import { ticking } from './runModel';
import { initRunView } from './runView';
import { checkSensors, SENSOR_OF } from './scenarioModel';
import { initRun } from './scenarioRun';
import { choice, closeSheet, item, openSheet, sheetEl, sheetId } from './sheet';
import { initTalk } from './talkUi';
import { currentTheme, initTheme, setTheme, THEMES } from './theme';
import { toggleCpr } from './values';

const MODE_NAME: Record<string, string> = { monitor: 'Monitor', manual: 'Manuell', aed: 'AED', pacer: 'Schrittmacher', browser: 'Browser', sync: 'Sync' };

// ───────── parts ─────────
const rec = initRec({ toast, openModal, refresh });
const observers = initObservers({ hub: () => rec.hub, steering: () => !watching(), tNow, refresh });
const scen = initRun({
  refreshers, refresh, toast, closeModal, confirmDo, online, snap: () => snap, send, tNow, store, draft, newExercise, noteSent, saveSession,
  say: (t, undo) => hooks.say(t, undo),
  startClock: () => { clock.reset(); clock.start(scen.run?.st.startedAt ?? tNow()); },
  stopClock: () => { if (clock.running) clock.toggle(tNow()); },
  clockStart: () => (clock.started ? clock.segs[0].from : null),
  setActive: (n) => { ui.active = n; ui.selected = null; },
  // a ticked measure is done at the device as well (sensor on, CPR running, emergency doctor called); taken back: undone
  linkCheck: (c, on) => {
    const p = snap && online() ? checkSensors(c.auto, on, snap.sensors) : null;
    if (p) act({ t: 'sensors', p }, `${SENSOR_OF[c.auto!]} ${on ? 'angelegt' : 'entfernt'} (Maßnahme „${c.text}“)`);
    if (c.auto === 'cpr' && snap && online() && snap.patient.cpr !== on) toggleCpr();
    if (c.auto === 'na') {
      const call = store.doctorCall();
      if (on && !call) store.doctor(tNow());
      else if (!on && call) store.remove(call.key);
      saveSession();
    }
  },
});
hooks.snapshot = (s) => scen.onSnapshot(s);
const talk = initTalk({ state: () => rec.state, watching });
refreshers.push(talk.refresh);
const foot = initFoot({ scen, rec, soon: () => (scen.run ? ticking(scen.run, scen.obsNow()) : null) });
const recKey = rec.foot;
const runView = initRunView({ scen, foot, talk: talk.el, recKey, endFree });
const library = initLibrary({ scen, startFree, observers: () => observers.line() });
const debrief = initDebrief({
  refreshers, tNow, rec, recKey, data: () => observers.attach(scen.debriefData()), exportPdf: exportProtocol, finish: askFinish,
  back: () => (scen.stage() === 'ended' && (scen.run?.asked().length ?? 0) > 0 ? () => scen.review(false) : null),
});
// recording and observers follow the exercise; a watching device leaves both alone
refreshers.push(() => {
  if (watching()) return;
  const st = scen.stage(), stage = st === 'check' ? 'ended' : st;
  if (stage !== 'run' && free !== 'run') foot.flush();
  rec.follow(stage, scen.summary()?.title ?? '');
});
refreshers.push(() => { const st = scen.stage(); observers.follow(st === 'check' ? 'ended' : st, scen.run?.sc ?? scen.prep?.sc ?? null, scen.debriefStart()); });

// ───────── free exercise ─────────
const FREE_KEY = 'resqsim.instructor.free';
type Free = '' | 'run' | 'debrief';
let free: Free = ((v) => (v === 'run' || v === 'debrief' ? v : ''))(localStorage.getItem(FREE_KEY));
function setFree(v: Free) { free = v; try { localStorage.setItem(FREE_KEY, v); } catch { /* private mode */ } refresh(); }
function startFree() {
  scen.forgetLast();
  if (!clock.running) { clock.reset(); clock.start(tNow()); }
  store.instr(tNow(), 'Freie Übung begonnen');
  saveSession();
  setFree('run');
}
function endFree() {
  if (clock.running) clock.toggle(tNow());
  store.instr(tNow(), 'Freie Übung beendet');
  saveSession();
  setFree('debrief');
}

// ───────── protocol, end of the exercise ─────────
exportHook.pdf = () => exportProtocol();
function exportProtocol(notes?: { title: string; lines: string[] }[]) {
  const at = new Date();
  const lines = [
    `Szenariozeit: ${hms(clock.elapsed(tNow()))}${clock.running ? ' (läuft)' : ''} · Zustand zuletzt: ${ui.active}`,
    snap ? `Monitor: ${snap.display.power === 'off' ? 'aus' : MODE_NAME[snap.display.mode] ?? snap.display.mode} · Schocks: ${snap.display.shocks}` : 'Monitor: nicht verbunden',
  ];
  const sum = scen.summary();
  if (sum) lines.unshift(`Szenario: ${sum.title} · erwartete Maßnahmen erledigt: ${sum.score[0]}/${sum.score[1]}`);
  download(protocolPdf(protocolRows(store, clock), { title: 'Übungsprotokoll', at, lines, ...(sum ? { summary: sum.lines } : {}), ...(notes?.length ? { notes } : {}) }), `uebungsprotokoll-${stamp(at)}.pdf`);
}
/** close the exercise: everything as at the first start; own scenarios and states stay */
function askFinish() {
  confirmDo('Übung abschließen?', 'Patient, Sensoren, Module, Uhr, Journal, Ausdrucke und Ihre Notizen werden zurückgesetzt. Der Monitor bleibt eingeschaltet, eigene Szenarien bleiben erhalten. Das Protokoll vorher sichern.', 'Abschließen', () => setTimeout(finishAll, 0));
}
function finishAll() {
  ui.lastSent = null;
  foot.clear();
  scen.reset();
  debrief.reset();
  newExercise();
  dropDocs();
  setFree('');
  library.show();
  toast('Übung abgeschlossen');
}

// ───────── drawer „Einrichten“ ─────────
initTheme();
const themeSeg = choice('Darstellung', THEMES, currentTheme, setTheme, 'themeSeg');
function openSetup() {
  const sub = (id: string, title: string, note: string, ...body: Node[]) => item(title, note, () => openSheet({ id, title, back: openSetup, body: () => body }));
  openSheet({ id: 'setup', title: 'Einrichten', body: () => [
    sub('setup:tech', 'Monitor', 'Module, Netzbetrieb, Akkus, Lizenz der EKG-Auswertung', modulesBox, licenseBox),
    sub('setup:sensors', 'Sensoren', 'anlegen oder abnehmen', sensorsBox),
    sub('setup:radio', 'Funknetz und Bluetooth', 'Übertragung des 12-Kanal-EKG', radioBox),
    sub('setup:picture', 'Monitorbild', 'live, mit Alarmen', monitorBox),
    recKey, talk.el,
    ...(observers.line() ? [h('p', { class: 'q' }, observers.line()!)] : []),
    h('h3', {}, 'Darstellung'), themeSeg,
  ] });
}

// ───────── frame ─────────
type Mode = 'lib' | 'prep' | 'run' | 'free' | 'check' | 'debrief' | 'watch';
const mode = (): Mode => {
  if (watching()) return 'watch';
  switch (scen.stage()) {
    case 'prep': return 'prep';
    case 'run': return 'run';
    case 'check': return 'check';
    case 'ended': return 'debrief';
    default: return free === 'run' ? 'free' : free === 'debrief' ? 'debrief' : 'lib';
  }
};
const head = h('header', { id: 'head' });
const main = h('main', { id: 'main' });
const titleB = h('b');
const prog = h('div', { class: 'prog', 'aria-hidden': 'true' });
const phaseNo = h('span', { class: 'sr' });
const nameBox = h('div', { class: 'name' }, titleB, prog, phaseNo);
/** only when something is wrong with the link, otherwise empty */
const linkSt = h('div', { class: 'linkSt', role: 'status' });
const recDot = h('span', { class: 'recOn', title: 'Aufnahme läuft', role: 'img', 'aria-label': 'Aufnahme läuft' });
const clockEl = h('div', { class: 'clock', role: 'timer', 'aria-label': 'Übungszeit' });
const backB = btn('Zurück', 'hd', () => { library.show(); scen.unprepare(); });
const setupB = btn('Einrichten', 'hd', openSetup);
const moreB = btn('Mehr', 'hd', () => { if (mode() === 'debrief') debrief.openMore(); else runView.openMore(); });
const takeB = btn('Steuerung übernehmen', 'hd take', openTakeover, 'Steuerung übernehmen (PIN aus der Zentrale)');
takeB.id = 'take';

const watchPage = [h('div', { class: 'body watchBody' }, h('div', { class: 'work' }, monitorBox), h('div', { class: 'side' }, journalBox))];
let shown = '';
function layoutMode(m: Mode) {
  document.body.dataset.mode = m;
  // every page is there once; drawers belong to the page they were opened on
  if (sheetId()) closeSheet();
  if (m !== 'watch') { journalBox.remove(); monitorBox.remove(); }
  head.replaceChildren(...{
    lib: [nameBox, linkSt, setupB], prep: [backB, nameBox, linkSt, setupB], run: [nameBox, linkSt, recDot, clockEl, moreB], free: [nameBox, linkSt, recDot, clockEl, moreB],
    check: [nameBox, linkSt, recDot, clockEl], debrief: [nameBox, linkSt, recDot, debrief.clockBtn, moreB], watch: [nameBox, linkSt, takeB],
  }[m]);
  if (m === 'watch') watchPage[0].replaceChildren(h('div', { class: 'work' }, monitorBox), h('div', { class: 'side' }, journalBox));
  main.replaceChildren(...{
    lib: () => [library.libPage], prep: () => [library.prepPage], run: () => runView.page('run'), free: () => runView.page('free'), check: () => runView.page('check'),
    debrief: () => [debrief.page, debrief.foot], watch: () => watchPage,
  }[m]());
}
// first of all refreshers that draw: the page is in place before its parts are filled
refreshers.unshift(() => { const m = mode(); if (m !== shown) { shown = m; layoutMode(m); } });
refreshers.push(() => {
  const m = mode();
  const run = scen.run;
  setText(titleB, m === 'lib' ? 'Szenario wählen' : m === 'watch' ? (ctl?.by ? `Es steuert ${ctlWho(ctl.by)}${ctl.by.online ? '' : ', nicht verbunden'}, seit ${hhmm(ctl.by.since)}` : 'Niemand steuert') : run?.sc.name ?? scen.prep?.sc.name ?? 'Freie Übung');
  show(prog, m === 'run');
  if (m === 'run' && run) {
    if (prog.childElementCount !== run.sc.phases.length) prog.replaceChildren(...run.sc.phases.map(() => h('i')));
    const seen = new Set(run.visited().map((p) => p.id));
    run.sc.phases.forEach((p, i) => setCls(prog.children[i] as HTMLElement, p.id === run.phase.id ? 'c' : seen.has(p.id) ? 'd' : ''));
    setText(phaseNo, `Phase ${run.index + 1} von ${run.sc.phases.length}`);
  } else setText(phaseNo, '');
  setText(clockEl, mmss(clock.elapsed(tNow())));
  show(recDot, rec.active());
  const ok = online(), d = snap?.display;
  setText(linkSt, !linkUp ? 'Kein Server' : !ok ? (deviceSeen ? 'Monitor getrennt' : 'Kein Monitor') : d?.power === 'off' ? 'Monitor aus' : d?.power === 'booting' ? 'Monitor startet' : '');
  linkSt.classList.toggle('bad', !ok);
});

/** wide = two columns, tall = iPad upright, phone = one column; can be forced with ?layout= (tests) */
const forced = new URLSearchParams(location.search).get('layout');
/** below this height the page is set tighter: iPad 10,9" as an app 796 / 1156 high, in Safari with its bars 690 / 1049 */
const SHORT_WIDE = 800, SHORT_TALL = 1160, FS_TOP = 26;
function applyLayout() {
  // full screen in Safari: body[data-fs] keeps 26 px free at the top
  const w = innerWidth, hh = innerHeight - ('fs' in document.body.dataset ? FS_TOP : 0);
  const l = forced === 'wide' || forced === 'tall' || forced === 'phone' ? forced : w >= 1000 && hh >= 560 ? 'wide' : w >= 700 && hh >= 700 ? 'tall' : 'phone';
  document.body.dataset.layout = l;
  document.body.toggleAttribute('data-short', (l === 'wide' && hh < SHORT_WIDE) || (l === 'tall' && hh < SHORT_TALL));
}
addEventListener('resize', applyLayout);
for (const ev of ['fullscreenchange', 'webkitfullscreenchange']) document.addEventListener(ev, () => requestAnimationFrame(applyLayout));
applyLayout();
keepScreenAwake();
document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') refresh(); });
blockZoom();
touchSliders();
fullscreenOnTouch();

document.body.append(head, main, sheetEl, toastEl, modal);
if (new URLSearchParams(location.search).get('start') === 'frei' && mode() === 'lib') startFree();
refreshNow();
setInterval(refresh, 500);

// for automated tests
(window as unknown as { __instr: unknown }).__instr = {
  draft, store, clock, get snap() { return snap; }, get armed() { return ui.armed; }, get active() { return ui.active; }, get selected() { return ui.selected; }, get mode() { return mode(); },
  online, powered, commit, setDraft, loadPreset: (n: string) => loadPreset(preset(n)), debrief, refreshNow, scen, tNow, library, startFree, finish: finishAll,
  openMore: runView.openMore, openSetup, closeSheet,
};
