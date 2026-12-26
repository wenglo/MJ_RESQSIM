/**
 * Instruktor-App (iPad, auch iPhone/Desktop): steuert die Gerätesimulation über den lokalen Relay.
 *
 * Bedienkonzept:
 *  - Links (bis zum Rand) Reiter: Vitalwerte · Schnellwahl (Sofort-Tasten, Zustände als Entwurf) · EKG/HLW/Schrittmacher,
 *    rechts davon der Ablauf: Szenarien (Liste bzw. Ablauf eines laufenden Szenarios) · Debriefing.
 *  - Vitalparameter (Drehregler, ±) – Änderungen sammeln sich als Entwurf (gelb) und gelten erst mit „Senden“
 *    (mit Übergangszeit). Der Entwurf folgt denselben medizinischen Regeln wie das Gerät (normalizePatient).
 *  - Rechts: Monitor (Live-Bild, Alarme), Journal (Ereignisse, Marker, Protokoll-PDF, Ausdrucke), Einstellungen (Sensoren, Module,
 *    Telemetrie, webMessage).
 *  - Ausgeschaltetes Gerät: nichts wird gesendet; der Entwurf kann für das Einschalten vorgemerkt werden.
 * Layouts: „wide“ (iPad quer, Patient + Gerät nebeneinander), „tall“ (iPad hoch), „phone“ (eine Ansicht zur Zeit).
 * Steuerung: es steuert immer nur ein Instruktor-Gerät (Hub). Weitere sehen nur zu; die Fußleiste zeigt, wer steuert,
 * und bietet „Steuerung übernehmen“ (mit der PIN aus der Zentrale).
 */
import { RHYTHMS, rhythmDef } from '@resqsim/sim-core';
import type { RhythmId, Sensors } from '@resqsim/sim-core';
import { Command, connect, keyEvent, Optimistic, PADS_CHOICES, padsChoice, padsCommand, Snapshot } from '@resqsim/web-shared/control';
import { blockZoom, fullscreenOnTouch } from '@resqsim/web-shared/fullscreen';
import { currentTheme, initTheme, setTheme, THEMES } from './theme';
import { touchSliders } from '@resqsim/web-shared/slider';
import { keepScreenAwake } from '@resqsim/web-shared/wake';
import { protocolPdf } from './debrief';
import { initDebrief } from './debriefUi';
import { initRec } from './recUi';
import {
  alarmParams, changeText, collapseFeed, clampKey, DeviceFollower, MARKER_QUICK, MARKER_SUGGESTIONS, markerTone, mergeDocs, type PrintDoc, Draft, EventStore, FeedFilter, FeedItem, fmt, full, hasRate, hms, hrRange, mmss, NumKey, P, perfused,
  cprToggle, Preset, preset, PRESETS, presetFrom, presetTarget, presetUserSave, presetUserStore, protocolRows, QUICK, ScenarioClock, SPEC,
  undoPayload,
} from './instructorModel';
import { paperPdf } from './pdf';
import { altLabel, btn, h, icon, setCls, setText, show, svgEl } from './dom';
import { initObservers } from './observerLink';
import { initScenarios } from './scenarioUi';
import { initTalk } from './talkUi';
import { checkSensors, SENSOR_OF } from './scenarioModel';
import { askText, closeModal, confirmDo, helpBtn, modal, modalBox, openModal, toast, toastAction, toastEl } from './modal';
import { waveImage } from './waveImage';

// ───────────────────────── Zustand ─────────────────────────
let snap: Snapshot | null = null;
/** gesendete Schalter-Befehle gelten in der Anzeige sofort, bis das Gerät sie meldet (kein kurzes Zurückspringen) */
const optimistic = new Optimistic();
let deviceSeen = 0;
const draft = new Draft();
let transitionS = 0;
let selected: string | null = null; // geladene, noch nicht gesendete Vorlage
let active = 'Ausgangszustand';
/** Entwurf beim Einschalten des Geräts senden */
let armed = false;
/** Übung abgeschlossen, während das Gerät nicht erreichbar war: Gerät beim nächsten Kontakt zurücksetzen */
let resetPending = false;
let lastPower = '';
const USER_KEY = 'resqsim.instructor.states';
const SESSION_KEY = 'resqsim.instructor.session';
/** Jeder Start des Instruktors beginnt im Ausgangszustand: keine Übung, kein Szenario, kein Debriefing, Reiter
 *  „Vitalparameter“. Erhalten bleiben nur eigene Szenarien und gespeicherte Zustände. */
for (const k of ['session', 'tab', 'run', 'prep', 'vitals', 'lastRun', 'debrief']) {
  try { localStorage.removeItem(`resqsim.instructor.${k}`); } catch { /* privat */ }
}
let users = presetUserStore(localStorage.getItem(USER_KEY));
const saveUsers = () => { try { localStorage.setItem(USER_KEY, presetUserSave(users)); } catch { toast('Speicher voll – Zustand nicht dauerhaft gespeichert'); } };
const store = new EventStore();
/** Gerätezeit: Ereignisse des Geräts tragen dessen Uhrzeit. Eigene Einträge (Eingriffe, Marker, Szenariouhr) in derselben
 *  Zeitbasis – sonst verschiebt eine abweichende Uhr von iPad und Gerät die Reihenfolge im Verlauf und die Zählung von
 *  Ereignissen je Szenariophase. Abgleich bei jeder Zustandsmeldung. */
let devOffset = 0;
const tNow = () => Date.now() + devOffset;
const clock = new ScenarioClock();
const refreshers: (() => void)[] = [];
let refreshQueued = false;
const refreshNow = () => { refreshQueued = false; for (const r of refreshers) r(); };
const refresh = () => {
  if (refreshQueued) return;
  refreshQueued = true;
  requestAnimationFrame(() => { if (refreshQueued) refreshNow(); });
};

/** Übung (Uhr, Verlauf, aktiver Zustand) sichern – wird beim nächsten Start verworfen (Ausgangszustand) */
function saveSession() {
  try { localStorage.setItem(SESSION_KEY, JSON.stringify({ v: 1, clock: clock.segs, events: store.dump(), active, off: devOffset })); } catch { /* Speicher voll */ }
}
try {
  const o = JSON.parse(localStorage.getItem(SESSION_KEY) ?? 'null') as { v?: number; clock?: { from: number; to: number | null }[]; events?: unknown; active?: string; off?: number } | null;
  if (o?.v === 1) {
    if (Array.isArray(o.clock)) clock.segs = o.clock.filter((s) => typeof s?.from === 'number' && (s.to === null || typeof s.to === 'number'));
    store.restore(o.events);
    if (typeof o.active === 'string') active = o.active;
    if (typeof o.off === 'number' && Number.isFinite(o.off)) devOffset = o.off;
  }
} catch { /* ungültig */ }

const val = <K extends keyof P>(k: K): P[K] => draft.val(k);
const pending = (k: keyof P) => draft.pending(k);
function setDraft<K extends keyof P>(k: K, v: P[K]) { draft.set(k, v); refresh(); }
const current = (): P => draft.current();

/** Ausdrucke des Geräts als Dokumente (neuester zuerst); paperMm: Papierbreite (Bildhöhe) – Maßstab für die PDF */
let docs: PrintDoc[] = [];
/** Zeitpunkt des neuesten angesehenen Ausdrucks (Zähler „neu“ – auch bei voller Liste richtig) */
let docsSeenAt = 0;
/** Ausdrucke bis zu diesem Zeitpunkt gehören zu einer abgeschlossenen Übung */
let docsSince = 0;
/** Zeitpunkt des zuletzt angezeigten Spiegelbilds (0 = keins) */
let screenAt = 0;
let linkUp = false;
/** gesteuertes Gerät: sind mehrere Geräteseiten verbunden, folgt der Instruktor genau einer (der zuerst gemeldeten);
 *  gewechselt wird erst, wenn sie verstummt – sonst sprängen Anzeige und Verlauf zwischen den Geräten hin und her */
const follow = new DeviceFollower();
const warnedOther = new Set<string>();
function fromDevice(id: unknown, switchOk: boolean): boolean {
  if (follow.accept(id, Date.now(), switchOk)) return true;
  if (typeof id === 'string' && !warnedOther.has(id)) { warnedOther.add(id); toast('Weiterer Monitor verbunden – gesteuert wird weiter nur der erste'); }
  return false;
}
// ───────────────────────── Steuerung: genau ein Instruktor-Gerät (Hub) ─────────────────────────
interface CtlBy { device: string; ip: string; remote: boolean; since: number; online: boolean }
interface CtlMsg { mine: boolean; by: CtlBy | null; taken?: boolean; rejected?: boolean }
/** null: unbekannt (z. B. Entwicklungs-Relay ohne Steuerung) – dann wird wie bisher gesteuert */
let ctl: { mine: boolean; by: CtlBy | null } | null = null;
/** dieses Gerät sieht nur zu (ein anderes steuert oder die Steuerung ist frei) */
const watching = () => ctl?.mine === false;
/** am Laptop selbst (Zentrale): übernehmen ohne PIN */
let atLaptop = false;
fetch('/api/info').then((r) => (r.ok ? r.json() : null)).then((d: { level?: string } | null) => { atLaptop = d?.level === 'Zentrale'; }).catch(() => {});
const hhmm = (ms: number) => new Date(ms).toLocaleTimeString('de-AT', { hour: '2-digit', minute: '2-digit' });
const ctlWho = (b: CtlBy) => `${b.device === 'unbekannt' ? 'ein anderes Gerät' : b.device}${b.ip ? ` (${b.ip})` : ''}`;
function watchHint() {
  toast(ctl?.by ? `Nur ansehen – es steuert ${ctlWho(ctl.by)}` : 'Nur ansehen – zum Ändern „Steuerung übernehmen“');
}
function onControl(c: CtlMsg) {
  const was = ctl?.mine;
  ctl = { mine: !!c.mine, by: c.by ?? null };
  if (was === true && !ctl.mine) {
    toast(ctl.by ? `Steuerung übernommen von ${ctlWho(ctl.by)} – dieses Gerät sieht nur noch zu` : 'Steuerung entzogen – dieses Gerät sieht nur noch zu');
    draft.clear(); selected = null; armed = false;
  } else if (was === false && ctl.mine) toast('Dieses Gerät steuert jetzt');
  else if (c.rejected) watchHint();
  applyWatch();
  refresh();
}
/**
 * Zuschauen: alles, was etwas ändert, ist passiv (inert: nicht antippbar, nicht fokussierbar) und ausgegraut –
 * auch rein lokale Dinge wie Entwurf, Szenario, Notizen, Marker und Szenariouhr. Ansehen bleibt: Reiter, Monitorbild,
 * Verlauf (Filter, Protokoll-PDF), Ausdrucke. Gescrollt wird in #main/#rightBody, das bleibt möglich.
 */
function applyWatch() {
  const w = watching();
  document.body.classList.toggle('watch', w);
  for (const el of [...Object.values(pages), sen, devPages.ibp, ...Array.from(devp.children).filter((g) => g !== gTheme) as HTMLElement[], devPages.web, noteBtn, markerBtn, clockBtn, rec.foot]) if (el) el.inert = w;
  // „Übung beginnen“ ist für zuschauende Geräte sinnlos
  if (w && !modal.hidden && modalBox.classList.contains('startBox')) closeModal();
}
/** Fehlermeldung im offenen „Übernehmen“-Dialog */
let takeErr: HTMLElement | null = null;
function onTakeover(r: { ok?: boolean; error?: string }) {
  if (r.ok) {
    if (takeErr?.isConnected) closeModal();
    takeErr = null;
    return;
  }
  if (takeErr?.isConnected) { takeErr.textContent = r.error ?? 'Übernehmen nicht möglich'; (modalBox.querySelector('input') as HTMLInputElement | null)?.select(); } else toast(r.error ?? 'Übernehmen nicht möglich');
}
function openTakeover() {
  // frei oder am Laptop: ohne PIN
  if (!ctl?.by || atLaptop) { if (!link.send({ takeover: {} })) toast('Keine Verbindung zum Laptop'); return; }
  const pin = h('input', { type: 'text', inputmode: 'numeric', autocomplete: 'off', maxlength: '7', placeholder: '······', class: 'pinIn', 'aria-label': 'PIN' }) as HTMLInputElement;
  const err = h('div', { class: 'pinErr', role: 'alert' });
  takeErr = err;
  const go = () => {
    const v = pin.value.replace(/\D/g, '');
    if (v.length !== 6) { err.textContent = 'Bitte die 6-stellige PIN eingeben.'; pin.focus(); return false; }
    err.textContent = '';
    if (!link.send({ takeover: { pin: v } })) err.textContent = 'Keine Verbindung zum Laptop.';
    return false; // schließt erst mit der Antwort des Hubs
  };
  pin.addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); go(); } });
  openModal('Steuerung übernehmen', [
    h('p', {}, `Gerade steuert ${ctlWho(ctl.by)} – seit ${hhmm(ctl.by.since)}${ctl.by.online ? '' : ', zurzeit nicht verbunden'}. Danach sieht jenes Gerät nur noch zu.`),
    h('label', { class: 'field' }, h('span', {}, 'PIN aus der Zentrale (Geräte verbinden)'), pin), err,
  ], [['Abbrechen', '', () => {}], ['Übernehmen', 'primary', go]]);
  setTimeout(() => pin.focus(), 50);
}

const link = connect('instructor', (m) => {
  const msg = m as { snapshot?: Snapshot; printout?: unknown; printouts?: unknown; screen?: string; dev?: string; control?: CtlMsg; takeover?: { ok?: boolean; error?: string } };
  if (msg.control) { onControl(msg.control); return; }
  if (msg.takeover) { onTakeover(msg.takeover); return; }
  if (msg.snapshot && !fromDevice(msg.snapshot.dev, true)) return;
  if ((msg.screen !== undefined || msg.printout) && !fromDevice(msg.dev, false)) return;
  const incoming = Array.isArray(msg.printouts) ? msg.printouts : msg.printout ? [msg.printout] : [];
  if (incoming.length) {
    docs = mergeDocs(docs, incoming).filter((d) => d.at > docsSince);
    refresh();
  }
  if (typeof msg.screen === 'string' && msg.screen.startsWith('data:image/')) showFrame(msg.screen);
  if (msg.snapshot) onSnapshot(msg.snapshot);
}, (ok) => { linkUp = ok; refresh(); });
const online = () => deviceSeen > 0 && Date.now() - deviceSeen < 3000;
const powered = () => online() && !!snap && snap.display.power !== 'off';
/** Befehl ans Gerät – nur als steuerndes Gerät (der Hub prüft das ebenfalls); Bildschirmspiegel darf jeder anfordern */
const send = (c: Command) => {
  if (watching() && c.t !== 'mirror') { watchHint(); return false; }
  return link.send({ cmd: c, ...(follow.id ? { to: follow.id } : {}) });
};

function onSnapshot(s: Snapshot) {
  if (!s?.patient || !s.display) return;
  snap = optimistic.merge(s, Date.now());
  deviceSeen = Date.now();
  if (typeof s.now === 'number' && Number.isFinite(s.now)) devOffset = s.now - deviceSeen;
  draft.setBase(s.patient, s.trend?.to ?? {}, tNow());
  if (resetPending) { resetPending = false; send({ t: 'reset' }); draft.clear(); draft.sent(full({}), tNow()); store.clear(tNow()); toast('Monitor verbunden – auf Ausgangszustand zurückgesetzt'); }
  if (store.merge(s.events ?? [])) saveSession();
  scen.onSnapshot(s);
  const p = s.display.power;
  const switchedOn = p !== 'off' && lastPower === 'off';
  // Szenariouhr startet mit dem Einschalten des Geräts (sofern nicht schon gestartet), ab dem Einschaltzeitpunkt
  if (switchedOn && !clock.started) {
    const on = (s.events ?? []).find((e) => e.type === 'power.on');
    clock.start(on && tNow() - on.at < 10_000 && on.at <= tNow() ? on.at : tNow());
    saveSession();
  }
  // vorgemerkter Entwurf: beim Einschalten senden
  if (switchedOn && armed) { armed = false; if (draft.count()) commit(); }
  lastPower = p;
  refresh();
}

/** sent states that can be taken back: only the latest, and only while its toast shows */
let undoSeq = 0;
/** last state sent to the device: shown in the bottom bar below the transition */
let lastSent: { what: string; at: number } | null = null;
function offerUndo(before: P, sent: Partial<P>, what: string, prevActive: string) {
  const seq = ++undoSeq;
  lastSent = { what, at: tNow() };
  const back = undoPayload(before, sent);
  toastAction(`${what} gesendet`, 'Rückgängig', () => {
    if (seq !== undoSeq || watching() || !powered()) { toast('Nicht mehr rückgängig zu machen'); return; }
    undoSeq++;
    send({ t: 'trend', p: back, durS: 0 });
    store.instr(tNow(), `Instruktor: rückgängig (${what})`);
    lastSent = { what: `rückgängig: ${what}`, at: tNow() };
    draft.sent(back, tNow());
    active = prevActive;
    saveSession();
    refresh();
    toast('Rückgängig gemacht – vorheriger Zustand gesendet');
  });
}
function commit() {
  if (watching()) { watchHint(); return; }
  if (!draft.count() || !online()) return;
  if (!powered()) { armed = !armed; toast(armed ? 'Wird gesendet, sobald der Monitor eingeschaltet wird' : 'Vormerkung aufgehoben'); refresh(); return; }
  const p = draft.payload();
  const before = { ...draft.base }, prevActive = active;
  send({ t: 'trend', p, durS: transitionS });
  offerUndo(before, p, changeText(p, 0, selected ?? undefined).replace(/^Instruktor: /, ''), prevActive);
  store.instr(tNow(), changeText(p, transitionS, selected ?? undefined));
  if (selected) active = selected;
  selected = null;
  armed = false;
  draft.clear();
  draft.sent(p, tNow()); // Anzeige bleibt auf dem gesendeten Wert (Gerät meldet ihn erst mit der nächsten Meldung)
  saveSession();
  refresh();
}
/** sofort wirksam (Schnellwahl, HLW); bei ausgeschaltetem Gerät nur als Entwurf */
function now(p: Partial<P>, name?: string) {
  if (watching()) { watchHint(); return; }
  if (!powered()) {
    if (name) { const pr = preset(name); draft.load(presetTarget(draft.current(), pr.p, pr.reset)); selected = name; }
    else for (const [k, v] of Object.entries(p)) draft.set(k as keyof P, v as never);
    toast(online() ? 'Monitor ist aus – als Entwurf vorgemerkt' : 'Kein Monitor verbunden – als Entwurf vorgemerkt');
    refresh();
    return;
  }
  const pr = name ? preset(name) : null;
  const payload: Partial<P> = pr ? presetTarget(draft.base, pr.p, pr.reset) : p;
  const before = { ...draft.base }, prevActive = active;
  send({ t: 'trend', p: payload, durS: 0 });
  offerUndo(before, payload, changeText(p, 0, name).replace(/^Instruktor: /, ''), prevActive);
  store.instr(tNow(), changeText(p, 0, name));
  draft.sent(payload, tNow());
  if (name) { active = name; if (selected === name) selected = null; }
  saveSession();
  refresh();
}
function loadPreset(pr: Preset) {
  draft.load(presetTarget(draft.base, pr.p, pr.reset));
  selected = pr.name;
  refresh();
}
/** Gerätebefehl sofort (Sensoren, Module …) mit Eintrag im Verlauf */
function act(c: Command, text: string) {
  if (watching()) { watchHint(); return; }
  if (!online()) { toast('Kein Monitor verbunden'); return; }
  if (send(c) !== false) { snap = optimistic.add(snap, c, Date.now()); refresh(); }
  store.instr(tNow(), `Instruktor: ${text}`);
  saveSession();
}

// ───────────────────────── Reiter „Schnellwahl“: Sofort-Tasten und Zustände ─────────────────────────
const quickBtns = h('div', { class: 'quickBtns' });
const round = (label: string, sub: Node | string, on: () => void, hot?: () => boolean, title = String(sub)) => {
  const b = btn('', 'round', on, title);
  b.append(h('i', {}, label), h('span', {}, sub));
  if (hot) refreshers.push(() => b.classList.toggle('hot', hot()));
  quickBtns.appendChild(b);
};
/** chest compressions: one key in the tab EKG and one in the run – same name, same state, at once without „Senden“ */
const cprOn = () => !!snap?.patient.cpr && online();
const toggleCpr = () => now(cprToggle(powered() ? draft.base : current()));
const CPR_TIP = 'Thoraxkompressionen beginnen/beenden';
const cprState = () => { const l = altLabel(['aus', 'läuft']); refreshers.push(() => l.set(cprOn() ? 'läuft' : 'aus')); return l.el; };
round('HLW', cprState(), toggleCpr, cprOn, CPR_TIP);
for (const q of QUICK) round(q.label, q.sub, () => now({}, q.preset), () => active === q.preset && !selected);
// HLW-Taste im Ablauf eines Szenarios (Reanimation ohne Reiterwechsel): bei den Vitalwerten des Ablaufs (Patientensteuerung)
const runHlw = btn(h('span', {}, h('b', {}, 'HLW'), h('small', {}, cprState())), 'chip runHlw', toggleCpr, CPR_TIP);
refreshers.push(() => {
  runHlw.classList.toggle('hot', cprOn());
  // after the end of the scenario no HLW key in the run (space kept: nothing moves)
  runHlw.style.visibility = scen.run?.ended ? 'hidden' : '';
});
const runBox = h('div', { class: 'runBox' });
const quickPage = h('div', { class: 'page quickPage' });
const editBtn = btn('Bearbeiten', 'textBtn', () => setEditing(!quickPage.classList.contains('editing')), 'Eigene Zustände bearbeiten');
/** Bearbeitungsmodus der eigenen Zustände (Vorlagen sind fest): antippen = umbenennen, überschreiben, löschen */
function setEditing(on: boolean) {
  quickPage.classList.toggle('editing', on);
  setText(editBtn, on ? 'Fertig' : 'Bearbeiten');
}
function editPreset(pr: Preset) {
  const inp = h('input', { type: 'text', maxlength: '60' }) as HTMLInputElement;
  inp.value = pr.name;
  const upd = h('input', { type: 'checkbox' }) as HTMLInputElement;
  const save = () => {
    const name = inp.value.trim();
    if (!name) { inp.focus(); return false; }
    if (PRESETS.some((p) => p.name === name) || users.some((u) => u !== pr && u.name === name)) { toast('Name schon vergeben – bitte anderen Namen wählen'); inp.focus(); return false; }
    const i = users.indexOf(pr);
    if (i < 0) return;
    users[i] = upd.checked ? presetFrom(name, current()) : { ...pr, name };
    if (active === pr.name) active = name;
    if (selected === pr.name) selected = name;
    saveUsers();
    buildCards();
    toast(`„${name}“ gespeichert`);
  };
  inp.addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); if (save() !== false) closeModal(); } });
  openModal('Zustand bearbeiten', [
    h('label', { class: 'field' }, h('span', {}, 'Name'), inp),
    h('label', { class: 'check' }, upd, h('span', {}, 'Werte durch den aktuellen Zustand ersetzen')),
  ], [
    ['Löschen', 'danger', () => { confirmDo('Zustand löschen', `„${pr.name}“ löschen?`, 'Löschen', () => removePreset(pr)); return false; }],
    ['Abbrechen', '', () => {}],
    ['Speichern', 'primary', save],
  ], 'editBox');
  setTimeout(() => { inp.focus(); inp.select(); }, 50);
}
function removePreset(pr: Preset) {
  users = users.filter((u) => u !== pr);
  saveUsers();
  buildCards();
}
const cardsEl = h('div', { class: 'cards states' });
const addBtn = btn('＋ Speichern', 'addCard', () => {
  askText('Zustand speichern', 'Name', `Eigener Zustand ${users.length + 1}`, (name) => {
    if (PRESETS.some((p) => p.name === name)) { toast('Name einer Vorlage – bitte anderen Namen wählen'); return; }
    const existing = users.findIndex((u) => u.name === name);
    const pr = presetFrom(name, current());
    if (existing >= 0) users[existing] = pr; else users.push(pr);
    saveUsers();
    buildCards();
    toast(`„${name}“ gespeichert`);
  });
});
// the common rhythms with a pulse (pulseless ones are Sofort keys): ECG picture, tap = draft of that rhythm
// full names as the device knows them (no abbreviations); VT: „mit Puls“ in the picture's corner
const QUICK_RHYTHMS: RhythmId[] = ['SR', 'SB', 'ST', 'AF', 'AFL', 'SVT', 'AVB1', 'AVB2W', 'AVB2M', 'AVB3', 'IVR', 'VT'];
const rhythmsEl = h('div', { class: 'qRhythms' });
for (const id of QUICK_RHYTHMS) {
  const r = rhythmDef(id);
  const st = full({ rhythm: id, hr: r.defaultHr });
  const c = btn('', 'qRhythm', () => { setDraft('rhythm', id); if (!val('pulse')) setDraft('pulse', true); afterPick(); }, `${r.label} – als Entwurf, dann „Senden“`);
  c.dataset.rhythm = id;
  // name in full above the picture; the typical rate small in the picture's corner
  c.append(h('b', {}, r.label), h('span', { class: 'w' }, h('img', { src: waveImage('ecg', st, 300, 40), alt: '' }), h('small', {}, `${id === 'VT' ? 'mit Puls · ' : ''}${r.defaultHr}/min`)));
  rhythmsEl.appendChild(c);
  // on the device (perfused) = marked like the active state; chosen in the draft = yellow border
  refreshers.push(() => {
    c.classList.toggle('active', !!snap && online() && snap.patient.rhythm === id && snap.patient.pulse && !pending('rhythm'));
    c.classList.toggle('sel', pending('rhythm') && val('rhythm') === id);
  });
}
quickPage.append(
  // Sofort keys, and to the right the states (starting state, own ones) – one row
  h('div', { class: 'secHead' }, h('b', {}, 'Sofort'), h('small', {}, 'ohne „Senden“'), h('span', { class: 'spacer' }),
    h('small', {}, h('span', { class: 'editHint' }, 'eigenen antippen = bearbeiten')), h('b', {}, 'Zustände'), helpBtn('Ausgangszustand bzw. eigenen Zustand antippen = Entwurf. ＋ Speichern = aktuellen Zustand als eigenen speichern.'), addBtn, editBtn),
  h('div', { class: 'quickTop' }, quickBtns, cardsEl),
  h('div', { class: 'secHead' }, h('b', {}, 'Rhythmus'), h('small', {}, 'wird vorgemerkt'), helpBtn('Rhythmus antippen = Entwurf mit typischer Frequenz und tastbarem Puls, dann unten „Senden“ (mit Übergangszeit). Ohne Puls: Sofort-Tasten.')),
  rhythmsEl);

/** compact value line of a state card: HF · RR · SpO₂ · CO₂ without labels (they stand once in the heading) */
function quickVals(st: P, note?: string) {
  const pulse = perfused(st);
  const v = [hasRate(st) ? String(st.hr) : '–', pulse ? `${st.sys}/${st.dia}` : '–', pulse ? String(st.spo2) : '–', String(st.etco2)];
  return h('div', { class: 'qv' }, h('span', {}, v.join(' · ')), note ? h('small', {}, note) : '');
}
const cardEls: { name: string; el: HTMLElement }[] = [];
function buildCards() {
  cardsEl.innerHTML = '';
  cardEls.length = 0;
  // clinical states are part of the scenarios; here only the starting state and the instructor's own
  for (const pr of [...PRESETS.filter((p) => p.name === 'Ausgangszustand'), ...users]) {
    const st = full(pr.p);
    const el = h('div', { class: `card${pr.user ? ' user' : ''}`, role: 'button', tabindex: '0' }, h('h3', {}, h('span', {}, pr.name)));
    const v = quickVals(st, pr.note).textContent;
    el.title = `${pr.name}: HF · RR · SpO₂ · CO₂ ${v}`;
    if (pr.user) {
      el.appendChild(btn('✕', 'del', () => confirmDo('Zustand löschen', `„${pr.name}“ löschen?`, 'Löschen', () => removePreset(pr)), 'Löschen'));
    }
    el.addEventListener('click', (e) => {
      if ((e.target as HTMLElement).closest('.del')) return;
      if (quickPage.classList.contains('editing')) { if (pr.user) editPreset(pr); return; }
      loadPreset(pr); afterPick();
    });
    // role="button": auch mit Enter/Leertaste auswählbar
    el.addEventListener('keydown', (e) => { if (e.target === el && (e.key === 'Enter' || e.key === ' ')) { e.preventDefault(); el.click(); } });
    cardEls.push({ name: pr.name, el });
    cardsEl.appendChild(el);
  }
  // „Bearbeiten“ nur, wenn es eigene Zustände gibt (Vorlagen sind nicht änderbar)
  editBtn.hidden = !users.length;
  if (!users.length) setEditing(false);
  refresh();
}
refreshers.push(() => {
  for (const c of cardEls) { c.el.classList.toggle('active', c.name === active); c.el.classList.toggle('sel', c.name === selected); }
});

// ───────────────────────── Mitte: Vitalparameter ─────────────────────────
const main = h('main', { id: 'main' });
const tabBar = h('div', { class: 'tabs' });
const MODE_NAME: Record<string, string> = { monitor: 'Monitor', aed: 'AED', manual: 'Manuell', pacer: 'Pacer' };
const pages: Record<string, HTMLElement> = {};
const tabBtns: Record<string, HTMLButtonElement> = {};
let tab = 'vital';
/** former page names: EKG · HLW · Schrittmacher is part of the tab „EKG“ (with the Schnellwahl) */
const TAB_ALIAS: Record<string, string> = { ext: 'quick' };
const setTab = (t: string) => {
  t = TAB_ALIAS[t] ?? t;
  if (!pages[t]) t = 'vital';
  tab = t;
  openSide(false);
  for (const [k, p] of Object.entries(pages)) p.hidden = k !== t;
  for (const [k, b] of Object.entries(tabBtns)) { b.classList.toggle('on', k === t); b.setAttribute('aria-selected', String(k === t)); }
  main.scrollTop = 0;
  if (document.body.dataset.layout === 'phone') showView('main');
};
/** Debriefing (wide): talk, data and timeline take the whole width, of the right column only its tabs stay. Tapping one opens
 *  the column, tapping it again closes it; every other page always has it. */
let sideOpen = false;
function openSide(open: boolean) {
  sideOpen = open;
  const shut = tab === 'debrief' && !open;
  document.body.classList.toggle('sideShut', shut);
  // other layouts always show the column: there its tab stays marked
  const none = shut && document.body.dataset.layout === 'wide';
  for (const [k, b] of Object.entries(rBtns)) { b.classList.toggle('on', k === rTab && !none); b.setAttribute('aria-selected', String(k === rTab && !none)); }
}
tabBar.setAttribute('role', 'tablist');
const tabBtn = (id: string, label: string, short: string) => {
  tabBtns[id] = btn(h('span', { class: 'long' }, label), '', () => setTab(id));
  tabBtns[id].appendChild(h('span', { class: 'short' }, short));
  tabBtns[id].setAttribute('role', 'tab');
  tabBtns[id].dataset.tab = id;
  return tabBtns[id];
};
// links der Patient (frei steuern), rechts der Ablauf des Trainings: Szenario → Debriefing
// the starting state as a draft: card „Ausgangszustand“ (first in Schnellwahl) – no extra ↺ among the tabs
// Schnellwahl and EKG · HLW · Schrittmacher share one tab „EKG“ (segment at the top of both pages)
tabBar.append(tabBtn('vital', 'Vitalwerte', 'Werte'), tabBtn('quick', 'EKG', 'EKG'),
  h('div', { class: 'spacer' }), tabBtn('scen', 'Szenarien', 'Szenario'), h('span', { class: 'stepArrow', 'aria-hidden': 'true' }, '›'), tabBtn('debrief', 'Debriefing', 'Debrief'));
// laufendes Szenario: Punkt am Reiter
const scenLive = h('i', { class: 'live' });
const scenPhNo = h('small', { class: 'liveNo' });
tabBtns.scen.append(scenLive, scenPhNo);
main.appendChild(tabBar);

/** halbe Breite des Reglergriffs und Fangbereich in Grad (Griff plus Toleranz für den Finger) */
const THUMB_DEG = 10, GRAB_DEG = 18;

/**
 * Drehregler (270°) mit der Kurve des Parameters in der Mitte (wie am Monitor). Mit `lo` zwei Griffe auf einer Skala (Blutdruck: dia … sys); der
 * Finger greift den näheren Griff. `range` = zulässiger Bereich (z. B. Frequenz des Rhythmus), außerhalb heller.
 */
function dial(k: NumKey, wave: () => string, enabled: () => boolean = () => true, lo?: NumKey, range?: () => [number, number] | null) {
  const s = SPEC[k]!;
  const sl = lo ? SPEC[lo]! : s;
  const min = Math.min(s.min, sl.min), max = Math.max(s.max, sl.max);
  const svg = svgEl('svg', { viewBox: '0 0 200 200', class: 'dial', role: 'slider', 'aria-label': s.label, tabindex: 0, 'aria-valuemin': s.min, 'aria-valuemax': s.max });
  // Streifen 30 breit (200er-Raster), Griff etwas breiter, damit er sich mit dem Finger leicht greifen lässt
  const R = 83, TW = 30, A0 = 135, SW = 270;
  const pt = (deg: number, r = R) => [100 + r * Math.cos((deg * Math.PI) / 180), 100 + r * Math.sin((deg * Math.PI) / 180)];
  const arc = (a: number, b: number) => { const [x1, y1] = pt(a); const [x2, y2] = pt(b); return `M${x1} ${y1} A${R} ${R} 0 ${b - a > 180 ? 1 : 0} 1 ${x2} ${y2}`; };
  const ang = (v: number) => A0 + SW * Math.max(0, Math.min(1, (v - min) / (max - min)));
  const allowed = svgEl('path', { fill: 'none', style: 'stroke: var(--dialOk)', 'stroke-width': TW });
  svg.append(
    svgEl('circle', { cx: 100, cy: 100, r: 100, style: 'fill: var(--dialBg)' }),
    svgEl('path', { d: arc(A0, A0 + SW), fill: 'none', style: 'stroke: var(--dialRing)', 'stroke-width': TW }),
    allowed,
  );
  const fill = svgEl('path', { fill: 'none', style: 'stroke: var(--dialFill)', 'stroke-width': TW });
  const mark = svgEl('path', { class: 'knob', fill: 'none', stroke: '#fe6e01', 'stroke-width': TW + 2 });
  const mark2 = svgEl('path', { class: 'knob', fill: 'none', style: 'stroke: var(--dialLo)', 'stroke-width': TW + 2 });
  const cur = svgEl('circle', { r: 5, style: 'fill: var(--dialNow)' }); // aktueller Gerätewert
  const cur2 = svgEl('circle', { r: 5, style: 'fill: var(--dialNow)' });
  const IR = R - TW / 2 - 4; // Monitorfeld in der Mitte
  const clip = svgEl('clipPath', { id: `c_${k}` });
  clip.appendChild(svgEl('circle', { cx: 100, cy: 100, r: IR }));
  const img = svgEl('image', { x: 100 - IR, y: 100 - IR * 0.48, width: 2 * IR, height: IR * 0.96, preserveAspectRatio: 'none', 'clip-path': `url(#c_${k})` });
  svg.append(fill, cur, clip, svgEl('circle', { cx: 100, cy: 100, r: IR, fill: '#141414' }), img);
  if (lo) svg.append(cur2, mark2);
  svg.append(mark);
  const thumb = (el: SVGElement, a: number) => el.setAttribute('d', arc(Math.max(A0, a - THUMB_DEG), Math.min(A0 + SW, a + THUMB_DEG)));
  const dot = (el: SVGElement, key: NumKey) => {
    const [cx, cy] = pt(ang(draft.base[key] as number));
    el.setAttribute('cx', String(cx)); el.setAttribute('cy', String(cy));
    el.style.display = pending(key) ? '' : 'none';
  };
  let rangeKey = '';
  refreshers.push(() => {
    svg.classList.toggle('disabled', !enabled());
    const a = ang(val(k) as number);
    const a0 = lo ? ang(val(lo) as number) : A0;
    fill.setAttribute('d', arc(a0, Math.max(a0 + 0.5, a)));
    thumb(mark, a);
    dot(cur, k);
    if (lo) { thumb(mark2, a0); dot(cur2, lo); }
    const r = range?.() ?? [min, max];
    const rk = r.join();
    if (rk !== rangeKey) { rangeKey = rk; allowed.setAttribute('d', arc(ang(r[0]), Math.max(ang(r[0]) + 0.5, ang(r[1])))); }
    const v = val(k) as number;
    if (svg.getAttribute('aria-valuenow') !== String(v)) {
      svg.setAttribute('aria-valuenow', String(v));
      svg.setAttribute('aria-valuetext', `${fmt(k, v)} ${s.unit}${lo ? ` / ${fmt(lo, val(lo) as number)} ${sl.unit}` : ''}`.trim());
    }
    svg.setAttribute('aria-disabled', String(!enabled()));
    const url = wave();
    if (img.getAttribute('href') !== url) img.setAttribute('href', url);
  });
  let drag: NumKey | null = null;
  let raw = 0;
  /** Abstand Griff − Fingerposition beim Anfassen: wer den Griff greift, verschiebt ihn relativ, statt ihn
   *  auf die (beim Finger meist etwas tiefer liegende) Berührungsstelle springen zu lassen */
  let off = 0;
  const valueAt = (e: PointerEvent) => {
    const r = svg.getBoundingClientRect();
    const deg = (Math.atan2(e.clientY - (r.top + r.height / 2), e.clientX - (r.left + r.width / 2)) * 180) / Math.PI;
    let rel = (deg - A0 + 720) % 360;
    if (rel > SW) rel = rel > SW + (360 - SW) / 2 ? 0 : SW;
    return min + (rel / SW) * (max - min);
  };
  const apply = (key: NumKey, v: number) => setDraft(key, clampKey(key, v) as P[typeof key]);
  svg.addEventListener('pointerdown', (e) => {
    if (!enabled()) return;
    e.preventDefault();
    const v = valueAt(e);
    drag = !lo ? k : Math.abs(v - (val(k) as number)) <= Math.abs(v - (val(lo) as number)) ? k : lo;
    svg.setPointerCapture(e.pointerId);
    raw = v;
    const kv = val(drag) as number;
    // Griff getroffen (Griffbreite + Fingertoleranz): Wert bleibt, bis der Finger sich bewegt
    const grab = Math.abs(ang(v) - ang(kv)) <= GRAB_DEG;
    off = grab ? kv - v : 0;
    if (!grab) apply(drag, v);
  });
  svg.addEventListener('pointermove', (e) => {
    if (!drag) return;
    let v = valueAt(e);
    // über das Bogenende hinaus: am Ende bleiben, nicht von Maximum auf Minimum springen (HF 220 → 20).
    // Verglichen wird mit der Fingerposition, nicht mit dem (z. B. vom Rhythmus begrenzten) Wert
    if (Math.abs(v - raw) > (max - min) / 2) v = raw > (min + max) / 2 ? max : min;
    raw = v;
    apply(drag, v + off);
  });
  // Tastatur (WCAG 2.1.1): Pfeile = ein Schritt, Bild auf/ab = zehn Schritte, Pos1/Ende = Bereichsgrenzen
  svg.addEventListener('keydown', (e) => {
    if (!enabled()) return;
    const cur = val(k) as number;
    const d = { ArrowUp: 1, ArrowRight: 1, ArrowDown: -1, ArrowLeft: -1, PageUp: 10, PageDown: -10 }[e.key];
    if (d !== undefined) apply(k, cur + d * s.step);
    else if (e.key === 'Home') apply(k, s.min);
    else if (e.key === 'End') apply(k, s.max);
    else return;
    e.preventDefault();
  });
  svg.addEventListener('pointerup', () => { drag = null; });
  svg.addEventListener('pointercancel', () => { drag = null; });
  // Touch-Gesten gehören ganz dem Regler: sonst wertet der Browser das Ziehen als Wischen mit Nachlauf,
  // und der nächste Tipp irgendwo auf der Seite stoppt nur diesen Nachlauf (Knopf reagiert nicht)
  for (const ev of ['touchstart', 'touchmove'] as const) svg.addEventListener(ev, (e) => { if (enabled()) e.preventDefault(); }, { passive: false });
  return svg;
}
function stepper(k: NumKey, label = '', enabled: () => boolean = () => true) {
  const s = SPEC[k]!;
  const step = (d: number) => { if (enabled()) setDraft(k, clampKey(k, (val(k) as number) + d * s.step) as P[typeof k]); };
  const minus = btn('−', '', () => {}, `${s.label} verringern`), plus = btn('+', '', () => {}, `${s.label} erhöhen`);
  // Tippen = ein Schritt, gedrückt halten = schnell verstellen (eigene Behandlung statt click: kein Doppelschritt)
  for (const [b, d] of [[minus, -1], [plus, 1]] as const) {
    let timer = 0;
    const stop = () => { clearTimeout(timer); timer = 0; };
    b.addEventListener('pointerdown', (e) => {
      if (b.disabled) return;
      e.preventDefault();
      step(d);
      timer = window.setTimeout(function rep() { step(d); timer = window.setTimeout(rep, 70); }, 450);
    });
    for (const ev of ['pointerup', 'pointerleave', 'pointercancel']) b.addEventListener(ev, stop);
    b.addEventListener('keydown', (e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); step(d); } });
  }
  const box = h('div', { class: 'steps' }, minus, h('span', {}, label), plus);
  refreshers.push(() => { const on = enabled(); minus.disabled = !on; plus.disabled = !on; });
  return box;
}
/** values the device alarms on right now (red), computed once per device report */
let alarmSnap: Snapshot | null = null, alarmOnline = false;
let alarmSet = new Set<NumKey>();
const alarming = (k: NumKey) => {
  const on = online();
  if (alarmSnap !== snap || alarmOnline !== on) { alarmSnap = snap; alarmOnline = on; alarmSet = on && snap?.display.power === 'on' ? alarmParams(snap.display.alarms) : new Set(); }
  return alarmSet.has(k);
};
function valueEl(k: NumKey, cls = 'val', showV: (v: number) => string = (v) => fmt(k, v)) {
  const el = h('div', { class: cls });
  refreshers.push(() => { setText(el, showV(val(k) as number)); el.classList.toggle('pend', pending(k)); el.classList.toggle('alarming', !pending(k) && alarming(k)); });
  return el;
}
function nowEl(keys: NumKey[], showV: (b: P) => string) {
  const el = h('div', { class: 'now' });
  refreshers.push(() => {
    // Entwurf: Ziel des Geräts; ohne Entwurf, aber im Übergang: aktueller Wert auf dem Weg zum Ziel
    const ramp = online() && !!snap?.trend && keys.some((k) => k in snap!.trend!.to && draft.live[k] !== draft.base[k]);
    setText(el, keys.some((k) => pending(k)) ? `Monitor: ${showV(draft.base)}` : ramp ? `jetzt ${showV(draft.live)}` : '');
  });
  return el;
}
/** Sensor am Patienten (sofort wirksam): Chip mit Zustand */
function sensorChip(label: string, key: keyof Sensors) {
  const b = btn(label, 'chip sensor', () => {
    if (!snap || !online()) return toast('Kein Monitor verbunden');
    const on = !snap.sensors[key];
    act({ t: 'sensors', p: { [key]: on } as Partial<Sensors> }, `${label} ${on ? 'angeschlossen' : 'entfernt'}`);
  }, `${label} anschließen/entfernen`);
  refreshers.push(() => {
    const on = !!snap && !!snap.sensors[key];
    b.classList.toggle('on', on);
    b.classList.toggle('off', !!snap && !on);
  });
  return b;
}
const hasRateNow = () => hasRate(current());
const perfusedNow = () => perfused(current());

// HF / Rhythmus
const rhythmLabel = h('span');
const rhythmBtn = btn(rhythmLabel, 'rhythmBtn', () => openRhythms(), 'Rhythmus wählen');
const pulseLbl = altLabel(['kein Puls', 'Puls tastbar', 'PEA']);
const pulseChip = btn(pulseLbl.el, 'chip', () => setDraft('pulse', !val('pulse')), 'Puls tastbar / PEA');
refreshers.push(() => {
  setText(rhythmLabel, rhythmDef(val('rhythm')).label);
  rhythmBtn.classList.toggle('pend', pending('rhythm'));
  const org = rhythmDef(val('rhythm')).organized;
  pulseLbl.set(!org ? 'kein Puls' : val('pulse') ? 'Puls tastbar' : 'PEA');
  setCls(pulseChip, `chip ${!org ? '' : val('pulse') ? 'on' : 'warn'}${pending('pulse') ? ' pend' : ''}`);
  pulseChip.disabled = !org;
});
/** große Kachel: Kopf (Titel, Werte), Regler mit +/−-Paar direkt daneben, Sensoren/Schalter darunter. Die Reglergröße
 *  folgt der Kachelgröße (CSS-Container), die Tasten bleiben dicht am Regler */
function tile(cls: string, title: string, unit: string, vals: Node[], dialEl: Node, steps: Node[], chips: Node[], row?: Node) {
  return h('section', { class: `tile big ${cls}${steps.length > 1 ? ' two' : ''}` },
    h('div', { class: 'head' }, h('div', { class: 'ttl' }, title, h('small', {}, unit)), row ?? '', h('div', { class: 'vals' }, ...vals)),
    h('div', { class: 'ctl' }, h('div', { class: 'dialBox' }, dialEl), h('div', { class: 'stp' }, ...steps)),
    h('div', { class: 'chips foot' }, ...chips),
  );
}
/** Bild in der Mitte der Drehregler: feste Beispielkurve (Ausgangszustand) – ändert sich beim Verstellen nicht */
const DIAL_ART = full({});
const hfTile = tile('hf', 'HF', '/min', [valueEl('hr', 'val', (v) => (hasRateNow() ? String(v) : '–')), nowEl(['hr'], (b) => (hasRate(b) ? String(b.hr) : '–'))],
  dial('hr', () => waveImage('ecg', DIAL_ART), hasRateNow, undefined, () => hrRange(val('rhythm'))),
  [stepper('hr', 'HF', hasRateNow)], [pulseChip, sensorChip('EKG-Kabel', 'ecg4')], rhythmBtn);
refreshers.push(() => hfTile.classList.toggle('off', !hasRateNow()));

const bpTile = tile('bp', 'Blutdruck', 'mmHg', [valueEl('sys'), valueEl('dia', 'val sub'), nowEl(['sys', 'dia'], (b) => `${b.sys}/${b.dia}`)],
  dial('sys', () => waveImage('art', DIAL_ART), () => true, 'dia'),
  [stepper('sys', 'sys'), stepper('dia', 'dia')], [sensorChip('Manschette', 'nibdCuff')]);
const spTile = tile('sp', 'SpO₂', '%', [valueEl('spo2'), nowEl(['spo2'], (b) => String(b.spo2))],
  dial('spo2', () => waveImage('pleth', DIAL_ART)),
  [stepper('spo2', 'SpO₂')], [sensorChip('SpO₂-Sensor', 'spo2')]);
refreshers.push(() => { spTile.classList.toggle('off', !perfusedNow()); bpTile.classList.toggle('off', !perfusedNow()); });
const obstrChip = btn('Obstruktion', 'chip', () => setDraft('co2Obstruction', !val('co2Obstruction')), 'Atemwegsobstruktion: Kapnogramm ohne Plateau');
refreshers.push(() => setCls(obstrChip, `chip ${val('co2Obstruction') ? 'warn' : ''}${pending('co2Obstruction') ? ' pend' : ''}`));
const co2Tile = tile('co2', 'etCO₂ · AF', 'mmHg · /min', [valueEl('etco2'), valueEl('rr', 'val sub'), nowEl(['etco2', 'rr'], (b) => `${b.etco2} · ${b.rr}`)],
  dial('etco2', () => waveImage('co2', DIAL_ART)),
  [stepper('etco2', 'etCO₂'), stepper('rr', 'AF')], [sensorChip('CO₂-Sensor', 'co2')]);

function miniTile(k: NumKey, title: string, cond?: () => boolean, enabled?: () => boolean) {
  const t = h('section', { class: 'tile mini' },
    h('div', { class: 'head' }, h('div', { class: 'ttl' }, title, h('small', {}, SPEC[k]!.unit)), h('div', { class: 'vals' }, valueEl(k, 'val', k === 'hr' ? (v) => (hasRateNow() ? String(v) : '–') : undefined))),
    stepper(k, '', enabled),
  );
  if (cond) refreshers.push(() => show(t, cond()));
  return t;
}
pages.vital = h('div', { class: 'page vital' },
  // rarely changed values (temperature, perfusion, airway) are in the dialog „Weitere Werte“ of the tab „EKG“
  h('div', { class: 'grid2' }, hfTile, bpTile, spTile, co2Tile),
);

// EKG · HLW · Schrittmacher
/** label: shorter text where the section heading already says the rest (the full name stays for screen readers) */
function slideRow(parent: HTMLElement, k: NumKey, enabled: () => boolean = () => true, label = SPEC[k]!.label) {
  const s = SPEC[k]!;
  const inp = h('input', { type: 'range', min: String(s.min), max: String(s.max), step: String(s.step), 'aria-label': s.label }) as HTMLInputElement;
  const out = h('output');
  inp.addEventListener('input', () => setDraft(k, clampKey(k, Number(inp.value)) as P[typeof k]));
  const row = h('div', { class: 'row' }, h('span', { title: s.label }, label), inp, out);
  parent.appendChild(row);
  refreshers.push(() => {
    const v = val(k) as number;
    if (document.activeElement !== inp && inp.value !== String(v)) inp.value = String(v);
    setText(out, `${fmt(k, v)}${s.unit ? ` ${s.unit}` : ''}`);
    out.classList.toggle('pend', pending(k));
    const on = enabled();
    inp.disabled = !on;
    row.classList.toggle('dis', !on);
  });
}
function boolRow(parent: HTMLElement, label: string, k: 'pacingMechanicalCapture' | 'implantedPacer') {
  const inp = h('input', { type: 'checkbox' }) as HTMLInputElement;
  inp.addEventListener('change', () => setDraft(k, inp.checked));
  const lab = h('label', { class: 'sw' }, h('span', {}, label), inp);
  parent.appendChild(lab);
  refreshers.push(() => { if (inp.checked !== val(k)) inp.checked = val(k); lab.classList.toggle('pend', pending(k)); });
}
const section = (parent: HTMLElement, title: string, note = '') => {
  parent.appendChild(h('div', { class: 'sectionTitle' }, title, note ? h('small', {}, note) : ''));
  const r = h('div', { class: 'rows' });
  parent.appendChild(r);
  return r;
};
const ext = h('div', { class: 'ext' });
const extA = h('div', { class: 'col' }), extB = h('div', { class: 'col' }), extC = h('div', { class: 'col' });
ext.append(extA, extB, extC);
const rEcg = section(extA, 'EKG');
slideRow(rEcg, 'vfAmplitudeMv', () => val('rhythm') === 'VF');
slideRow(rEcg, 'pvcPerMin', hasRateNow);
slideRow(rEcg, 'stElevationMv', hasRateNow);
const rCpr = section(extB, 'HLW', 'ERC: 100–120/min, 5–6 cm');
slideRow(rCpr, 'cprRate', undefined, 'Frequenz');
slideRow(rCpr, 'cprDepthCm', undefined, 'Tiefe');
const rPace = section(extC, 'Schrittmacher');
slideRow(rPace, 'pacingThresholdMa', undefined, 'Schwelle');
boolRow(rPace, 'Mechanische Capture (Puls bei Stimulation)', 'pacingMechanicalCapture');
// rarely needed values in a dialog: more room for the others, nothing on the page moves
const rareBox = h('div', { class: 'rareRows' }, h('div', { class: 'grid4' },
  miniTile('temp1', 'Temperatur'),
  miniTile('perfusionIndex', 'Perfusion'),
  h('section', { class: 'tile mini airway' }, h('div', { class: 'head' }, h('div', { class: 'ttl' }, 'Atemweg')), obstrChip),
));
const rArt = section(rareBox, 'Störungen im EKG');
slideRow(rArt, 'muscleArtifact');
slideRow(rArt, 'motionArtifact');
const rIbp = section(rareBox, 'Invasive Drücke'); // arterial = blood pressure sys/dia on the tab Vitalwerte
slideRow(rIbp, 'cvp');
slideRow(rIbp, 'icp');
boolRow(section(rareBox, 'Schrittmacher'), 'Implantierter Schrittmacher', 'implantedPacer');
const RARE = ['temp1', 'perfusionIndex', 'co2Obstruction', 'muscleArtifact', 'motionArtifact', 'cvp', 'icp', 'implantedPacer'] as const;
const rareBtn = btn(h('span', {}, h('b', {}, 'Weitere Werte'), h('small', {}, 'Temperatur, Perfusion, Atemweg')), 'rareBtn',
  () => openModal('Weitere Werte', [rareBox, h('p', { class: 'hint' }, 'Gilt wie alle Werte erst mit „Senden“ unten.')], [['Fertig', 'primary', () => {}]], 'rareModal'), 'Temperatur, Perfusion, Atemwegsobstruktion, Muskelzittern, Bewegung, ZVD, Hirndruck, implantierter Schrittmacher');
refreshers.push(() => rareBtn.classList.toggle('pend', RARE.some((k) => pending(k))));
const rShock = section(extC, 'Nächster Schock', 'wirkt sofort');
const outSel = h('select', { 'aria-label': 'Reaktion auf Schock' }) as HTMLSelectElement;
const OUTCOMES: [string, string][] = [['', 'unverändert'], ['SR|1', 'ROSC'], ['SR|0', 'PEA'], ['ASY|0', 'Asystolie'], ['VF|0', 'Kammerflimmern']];
for (const [v, t] of OUTCOMES) outSel.appendChild(h('option', { value: v }, t));
outSel.addEventListener('change', () => {
  const v = outSel.value;
  act({ t: 'shockOutcome', v: v ? { rhythm: v.split('|')[0] as RhythmId, pulse: v.split('|')[1] === '1' } : null }, `nach Schock: ${OUTCOMES.find((o) => o[0] === v)?.[1]}`);
});
rShock.appendChild(h('div', { class: 'row sel' }, h('span', {}, 'Nach Schock'), outSel));
refreshers.push(() => {
  outSel.disabled = !online();
  if (snap && document.activeElement !== outSel) { const v = snap.shockOutcome ? `${snap.shockOutcome.rhythm}|${snap.shockOutcome.pulse ? 1 : 0}` : ''; if (outSel.value !== v) outSel.value = v; }
});
// one tab „EKG“: Sofort keys, rhythms, states, then EKG · HLW · Schrittmacher in three columns – all without scrolling
extB.appendChild(rareBtn);
quickPage.append(ext);
pages.quick = quickPage;
pages.scen = h('div', { class: 'page scenPage' });
main.append(pages.vital, pages.quick, pages.scen);

// ───────────────────────── Rechts ─────────────────────────
const right = h('aside', { id: 'right' });
const rTabs = h('div', { class: 'tabs rtabs', role: 'tablist' });
const rBody = h('div', { id: 'rightBody' });
const rPages: Record<string, HTMLElement> = {};
const rBtns: Record<string, HTMLButtonElement> = {};
let rTab = 'mon';
/** „Einstellungen“ in short pages instead of one long one; the chosen page stays until the app is reloaded */
const DEV_PAGES: [string, string][] = [['sen', 'Sensoren'], ['ibp', 'IBD'], ['tech', 'Technik'], ['web', 'Leitstelle']];
const devPages: Record<string, HTMLElement> = Object.fromEntries(DEV_PAGES.map(([id]) => [id, h('div', {})]));
const devSeg = h('div', { class: 'seg devSeg', role: 'group', 'aria-label': 'Einstellungen' });
function setDevPage(t: string) {
  for (const [id] of DEV_PAGES) devPages[id].hidden = id !== t;
  devSeg.querySelectorAll<HTMLButtonElement>('button').forEach((b) => { const on = b.dataset.page === t; b.classList.toggle('on', on); b.setAttribute('aria-pressed', String(on)); });
}
for (const [id, label] of DEV_PAGES) { const b = btn(label, '', () => { setDevPage(id); rBody.scrollTop = 0; }); b.dataset.page = id; devSeg.appendChild(b); }
setDevPage('sen');
/** three tabs on the right: 'sen' (sensors) is the first page of „Einstellungen“, 'pr' (printouts) the filter „Drucke“ of the journal */
const setRTab = (t: string) => {
  if (t === 'pr') { filter = 'docs'; t = 'ev'; } else if (t === 'ev' && filter === 'docs') filter = 'all';
  if (DEV_PAGES.some(([id]) => id === t)) { setDevPage(t); t = 'dev'; }
  rTab = t;
  openSide(true); // also marks the tab
  for (const [k, p] of Object.entries(rPages)) p.hidden = k !== t;
  if (t === 'ev' && filter === 'docs') docsSeenAt = docs[0]?.at ?? 0;
  if (t === 'mon') requestMirror();
  rBody.scrollTop = 0;
  refresh();
};
for (const [id, label, short] of [['mon', 'Monitor', 'Monitor'], ['ev', 'Journal', 'Journal'], ['dev', 'Einstellungen', 'Einstellungen']] as const) {
  rBtns[id] = btn(label === short ? label : h('span', { class: 'long' }, label), '', () => { if (tab === 'debrief' && sideOpen && rTab === id && document.body.dataset.layout === 'wide') openSide(false); else setRTab(id); });
  if (label !== short) rBtns[id].appendChild(h('span', { class: 'short' }, short));
  rBtns[id].setAttribute('role', 'tab');
  rTabs.appendChild(rBtns[id]);
}
const docBadge = h('span', { class: 'badge' });
rBtns.ev.appendChild(docBadge);

// ───────────────────────── Szenariotraining ─────────────────────────
const observers = initObservers({ hub: () => rec.hub, steering: () => !watching(), tNow, refresh: () => refresh() });
const scen = initScenarios({
  refreshers, refresh, refreshNow, toast, openModal, closeModal, confirmDo, online, snap: () => snap, send, tNow, store, draft,
  presets: () => [...PRESETS, ...users],
  newExercise: () => newExercise(),
  startClock: () => { clock.reset(); clock.start(tNow()); },
  stopClock: () => { if (clock.running) clock.toggle(tNow()); },
  clockStart: () => (clock.started ? clock.segs[0].from : null),
  noteSent: (what) => { lastSent = { what, at: tNow() }; undoSeq++; },
  saveSession: () => saveSession(),
  setActive: (n) => { active = n; selected = null; },
  showRun: () => setTab('scen'),
  showScenTab: () => setTab('scen'),
  showDebrief: () => setTab('debrief'),
  finish: () => askFinish(),
  // Maßnahme abgehakt → am Gerät wie getan (Sensor angelegt, HLW läuft, Notarzt alarmiert); zurückgenommen → rückgängig
  linkCheck: (c, on) => {
    const p = snap && online() ? checkSensors(c.auto, on, snap.sensors) : null;
    if (p) act({ t: 'sensors', p }, `${SENSOR_OF[c.auto!]} ${on ? 'angelegt' : 'entfernt'} (Maßnahme „${c.text}“)`);
    if (c.auto === 'cpr' && snap && online() && snap.patient.cpr !== on) toggleCpr();
    if (c.auto === 'na') {
      const call = store.doctorCall();
      if (on && !call) store.doctor(tNow()); // als Marker „Notarzt alarmiert“
      else if (!on && call) store.remove(call.key);
      saveSession();
    }
  },
  download: (b, n) => download(b, n),
  exportProtocol: () => exportProtocol(),
  observers: () => observers.line(),
});
runBox.appendChild(scen.page);
// unter dem Ablauf: Vitalwerte frei ändern, auch während des Szenarios (Entwurf → unten „Senden“ mit Übergangszeit)
const runRhythmLbl = h('b');
const runRhythm = btn(runRhythmLbl, 'rhythmBtn', () => openRhythms(), 'Rhythmus wählen');
refreshers.push(() => { setText(runRhythmLbl, rhythmDef(val('rhythm')).label); runRhythm.classList.toggle('pend', pending('rhythm')); });
const runMini = (k: NumKey, title: string, on?: () => boolean) => {
  // HF ohne Frequenz (VF, Asystolie) nicht verstellbar – wie im Reiter Vitalparameter
  const t = miniTile(k, title, undefined, k === 'hr' ? hasRateNow : undefined);
  if (on) refreshers.push(() => t.classList.toggle('off', !on()));
  return t;
};
// can be folded away (kept per device): then only phase, next step and measures remain; HLW stays in the heading
const FOLD_KEY = 'resqsim.instructor.runVitals';
const rvFold = btn(h('b', {}, 'Vitalwerte'), 'rvFold', () => { const shut = runVitals.classList.toggle('shut'); try { localStorage.setItem(FOLD_KEY, shut ? '0' : '1'); } catch { /* private mode */ } syncFold(); }, 'Vitalwerte ein-/ausklappen');
const syncFold = () => rvFold.setAttribute('aria-expanded', String(!runVitals.classList.contains('shut')));
const runVitals = h('div', { class: 'runVitals' },
  h('div', { class: 'secHead' }, rvFold, helpBtn('Werte frei ändern: gelb = Entwurf, gilt erst mit „Senden“ unten.'), h('span', { class: 'spacer' }), runHlw),
  // zwei Spalten, Zusammengehöriges untereinander (RR sys/dia, etCO₂/AF)
  h('div', { class: 'rvCols' },
    h('div', {}, h('section', { class: 'tile mini rhythmMini' }, runRhythm), runMini('hr', 'HF', hasRateNow), runMini('spo2', 'SpO₂', perfusedNow), runMini('temp1', 'Temp.')),
    h('div', {}, runMini('sys', 'RR sys', perfusedNow), runMini('dia', 'RR dia', perfusedNow), runMini('etco2', 'etCO₂'), runMini('rr', 'AF'))));
try { runVitals.classList.toggle('shut', localStorage.getItem(FOLD_KEY) === '0'); } catch { /* private mode */ }
syncFold();
runBox.appendChild(runVitals);
// Reiter „Szenarien“: läuft eines, Ablauf und Phasen – sonst die Liste
// Reiter „Debriefing“: Gesprächsstruktur und Daten des laufenden/letzten Szenarios
// Aufnahme und Wiedergabe am Beamer (nur über den Hub); mit dem Szenario aufnehmen – nur das steuernde Gerät
const rec = initRec({ toast, openModal, refresh });
refreshers.push(() => { if (!document.body.classList.contains('watch')) rec.follow(scen.stage(), scen.summary()?.title ?? ''); });
// observers from the audience: their notes only go into the debriefing page, never into protocol or recording
refreshers.push(() => { const st = scen.stage(); observers.follow(st, scen.run?.sc ?? scen.prepared(), scen.debriefStart()); });
const debrief = initDebrief({ refreshers, tNow, data: () => observers.attach(scen.debriefData()), exportPdf: (notes) => exportProtocol(notes), finish: () => askFinish(), rec });
pages.debrief = debrief.page;
main.appendChild(pages.debrief);
const runWrap = h('div', { class: 'runWrap' }, scen.topPage, runBox, h('div', { class: 'runSide' }, scen.checksPage));
pages.scen.append(runWrap, scen.prepPage, scen.libPage);
refreshers.push(() => {
  const on = scen.active();
  document.body.classList.toggle('running', on);
  runWrap.hidden = !on;
  scen.prepPage.hidden = scen.stage() !== 'prep';
  scen.libPage.hidden = on || scen.stage() === 'prep';
  const r = scen.run;
  scenLive.classList.toggle('on', on && !r?.ended);
  // vorbereitet: Punkt gelb statt eines Symbols
  scenLive.classList.toggle('prep', scen.stage() === 'prep');
  // Stand des Szenarios am Reiter: Phase oder beendet
  setText(scenPhNo, r ? (r.ended ? '✓' : `${r.index + 1}/${r.sc.phases.length}`) : '');
  tabBtns.scen.title = r ? `${r.sc.name}: ${r.ended ? 'beendet' : `Phase ${r.index + 1} – ${r.phase.name}`}` : scen.stage() === 'prep' ? `${scen.prepared()?.name ?? ''}: vorbereitet` : 'Szenarien';
});

/** Liste mit stabilen Schlüsseln aktualisieren, ohne die Scrollposition zu verlieren */
function keyedList<T>(box: HTMLElement, items: T[], key: (x: T) => string, make: (x: T) => HTMLElement, cache: Map<string, HTMLElement>) {
  const scroller = box.closest('#rightBody, #right, #main') as HTMLElement | null;
  // Anker: erstes sichtbares Element bleibt an seiner Stelle, wenn oben Neues hinzukommt
  let anchor: HTMLElement | null = null, anchorTop = 0;
  if (scroller && scroller.scrollTop > 0) {
    const topY = scroller.getBoundingClientRect().top;
    for (const el of Array.from(box.children) as HTMLElement[]) { const r = el.getBoundingClientRect(); if (r.bottom > topY) { anchor = el; anchorTop = r.top; break; } }
  }
  const keep = new Set<string>();
  let i = 0;
  for (const x of items) {
    const k = key(x);
    if (keep.has(k)) continue;
    keep.add(k);
    let el = cache.get(k);
    if (!el) { el = make(x); cache.set(k, el); }
    if (box.children[i] !== el) box.insertBefore(el, box.children[i] ?? null);
    i++;
  }
  for (const [k, el] of cache) if (!keep.has(k)) { el.remove(); cache.delete(k); }
  while (box.children.length > i) box.lastElementChild!.remove();
  if (anchor && scroller && anchor.isConnected) {
    const d = anchor.getBoundingClientRect().top - anchorTop;
    if (d) scroller.scrollTop += d;
  }
}

// Monitor: Live-Bild des Gerätebildschirms und Messwerte
const monCanvas = h('canvas', { width: '480', height: '360', role: 'img', 'aria-label': 'Bildschirm des Monitors' }) as HTMLCanvasElement;
const monCtx = monCanvas.getContext('2d')!;
/** Spiegelbild: dekodieren, auf das Canvas zeichnen, dann das nächste Bild anfordern (Bild für Bild, siehe main.ts).
 *  Kommen Bilder schneller als sie dekodiert sind, zählt nur das neueste. */
let frameBusy = false;
let frameNext = '';
let frameN = 0;
function showFrame(url: string) {
  if (frameBusy) { frameNext = url; return; }
  frameBusy = true;
  const im = new Image();
  const done = () => {
    frameBusy = false;
    if (frameNext) { const n = frameNext; frameNext = ''; showFrame(n); }
  };
  im.onload = () => {
    monCtx.drawImage(im, 0, 0, monCanvas.width, monCanvas.height);
    monCanvas.dataset.frame = String(++frameN);
    const wasFresh = Date.now() - screenAt < 4000;
    screenAt = Date.now();
    if (!wasFresh) refresh(); // Hinweis „Bild wird geladen …“ ausblenden – sonst keine Oberflächen-Aktualisierung je Bild
    if (rTab === 'mon' && !frameNext) requestMirror();
    done();
  };
  im.onerror = done;
  im.src = url;
}
const monNote = h('div', { class: 'monNote' });
// HF, SpO₂, NIBD, etCO₂ stand already on the mirrored device screen: only what it may not show (temperature, defi/pacer) in one line
const monVals = h('div', { class: 'monVals' });
const monAlarms = h('div', { class: 'monAlarms' });
rPages.mon = h('div', { class: 'mon' }, h('div', { class: 'screen' }, monCanvas, monNote),
  h('div', { class: 'monInfo' }, monVals, h('div', { class: 'sectionTitle' }, 'Alarme am Monitor'), monAlarms));
const mv: Record<string, HTMLElement> = {};
for (const [k, label] of [['temp', 'Temp.'], ['defi', 'Defi · Schocks']] as const) {
  mv[k] = h('b');
  const l = h('small', {}, label);
  if (k === 'defi') mv.defiL = l;
  monVals.appendChild(h('div', { class: `mv ${k}` }, l, mv[k]));
}
let lastMirrorReq = 0;
function requestMirror() {
  if (!online() || document.visibilityState !== 'visible') return;
  lastMirrorReq = Date.now();
  send({ t: 'mirror' });
}
const alarmCache = new Map<string, HTMLElement>();
refreshers.push(() => {
  if (rTab === 'mon' && Date.now() - lastMirrorReq > 2000) requestMirror();
  const d = snap?.display;
  const ok = online() && !!d;
  const fresh = Date.now() - screenAt < 4000;
  monCanvas.style.visibility = fresh && ok && d!.power !== 'off' ? 'visible' : 'hidden';
  setText(monNote, !ok ? 'Kein Monitor verbunden' : d!.power === 'off' ? 'Monitor ist ausgeschaltet' : fresh ? '' : 'Bild wird geladen …');
  const on = ok && d!.power === 'on';
  setText(mv.temp, on && d!.t1 !== null && d!.t1 !== undefined ? `${d!.t1.toFixed(1).replace('.', ',')} °C` : '--');
  setText(mv.defi, !on ? '--' : d!.mode === 'pacer' ? `${d!.pacer.mode} ${d!.pacer.rate}/min ${d!.pacer.ma} mA` : `${d!.energy} J · ${d!.shocks}`);
  setText(mv.defiL, on && d!.mode === 'pacer' ? 'Schrittmacher' : 'Defi · Schocks');
  const al = on ? d!.alarms ?? [] : [];
  keyedList(monAlarms, al.length ? al : [null], (a) => (a ? `${a.prio}|${a.text}|${a.active}` : 'none'), (a) => (a
    ? h('div', { class: `al ${a.prio}${a.active ? '' : ' inactive'}`, title: a.active ? 'aktiv' : 'Ursache behoben, am Monitor noch nicht quittiert' }, h('i'), h('span', {}, a.text), a.active ? '' : h('small', {}, 'beendet · nicht quittiert'))
    : h('div', { class: 'empty small' }, 'keine')), alarmCache);
});

// Verlauf
/** journal filter; 'docs' = the device's printouts (former tab „Drucke“) */
let filter: FeedFilter | 'docs' = 'all';
const feed = h('div', { class: 'feed' });
const feedSeg = h('div', { class: 'seg feedSeg' });
const feedBtns: [FeedFilter | 'docs', HTMLButtonElement][] = ([['all', 'Alle'], ['therapy', 'Therapie'], ['alarm', 'Alarme'], ['instr', 'Eingriffe'], ['docs', 'Drucke']] as const)
  .map(([f, l]) => {
    const b = btn(l, '', () => { filter = f; feedVer = -1; if (f === 'docs') docsSeenAt = docs[0]?.at ?? 0; refresh(); });
    b.dataset.f = f;
    feedSeg.appendChild(b);
    return [f, b];
  });
const noteBtn = btn('＋ Notiz', 'chip', () => askText('Notiz zum Journal', 'Notiz (erscheint im Protokoll)', '', (t) => { store.marker(tNow(), t); saveSession(); refresh(); }), 'Notiz mit Zeitstempel');
const pdfBtn = btn('Protokoll (PDF)', 'chip', () => exportProtocol(), 'Übungsprotokoll als PDF');
const docList = h('div', { class: 'feed docs' });
rPages.ev = h('div', { class: 'evPage' }, h('div', { class: 'feedBar' }, feedSeg), h('div', { class: 'feedBar' }, noteBtn, pdfBtn), feed, docList);
let feedVer = -1;
const feedCache = new Map<string, HTMLElement>();
/** Art des Eintrags: farbiger Punkt (Farbe per CSS je Art); wichtige Geräteaktionen mit Symbol (Blitz = Schock …) –
 *  dieselben, die in der Aufnahme zu Markern werden */
const keyMark = (type: string) => { const k = keyEvent(type); return k ? h('i', { class: 'key' }, icon(k)) : null; };
const LEVEL_ICON: Record<string, string> = { therapy: '', alarm: '', info: '', marker: '', instr: '' };
let lastScen = '';
refreshers.push(() => {
  for (const [f, b] of feedBtns) b.classList.toggle('on', f === filter);
  feed.hidden = filter === 'docs';
  docList.hidden = filter !== 'docs';
  if (filter === 'docs') return;
  // Szenariozeit der Einträge ändert sich nur, wenn die Uhr gestartet/gestoppt/zurückgesetzt wird
  const scenKey = JSON.stringify(clock.segs);
  if (store.version === feedVer && scenKey === lastScen) return;
  if (scenKey !== lastScen) { feedCache.clear(); feed.innerHTML = ''; }
  lastScen = scenKey;
  feedVer = store.version;
  // quick runs of the same value change (HF 120 → 125 → 130) as one row
  const list = collapseFeed(store.list(filter).slice(0, 300));
  keyedList(feed, list.length ? list : [null as unknown as FeedItem], (e) => (e ? e.key : 'empty'), (e) => {
    if (!e) return h('div', { class: 'empty' }, 'Noch keine Einträge. Schocks, Analysen, Alarme, Moduswechsel am Monitor sowie Ihre Eingriffe und Marker erscheinen hier mit Szenariozeit.');
    const s = clock.at(e.at);
    // scenario entries (start, phases, end) stand out among the grey instructor entries
    return h('div', { class: `ev ${e.level}${e.type === 'marker' ? ` ${markerTone(e.text)}` : ''}${e.text.startsWith('Szenario') ? ' scen' : ''}` },
      h('time', {}, h('b', {}, s === null ? '' : mmss(s)), h('small', {}, new Date(e.at).toLocaleTimeString('de-AT'))),
      keyMark(e.type) ?? h('i', {}, LEVEL_ICON[e.level] ?? '•'), h('span', {}, e.text));
  }, feedCache);
});
function exportProtocol(notes?: { title: string; lines: string[] }[]) {
  const at = new Date();
  const lines = [
    `Szenariozeit: ${hms(clock.elapsed(tNow()))}${clock.running ? ' (läuft)' : ''} · Zustand zuletzt: ${active}`,
    snap ? `Monitor: ${snap.display.power === 'off' ? 'aus' : MODE_NAME[snap.display.mode] ?? snap.display.mode} · Schocks: ${snap.display.shocks}` : 'Monitor: nicht verbunden',
  ];
  const sum = scen.summary();
  if (sum) lines.unshift(`Szenario: ${sum.title} · erwartete Maßnahmen erledigt: ${sum.score[0]}/${sum.score[1]}`);
  download(protocolPdf(protocolRows(store, clock), { title: 'Übungsprotokoll', at, lines, ...(sum ? { summary: sum.lines } : {}), ...(notes?.length ? { notes } : {}) }), `uebungsprotokoll-${stamp(at)}.pdf`);
}
const stamp = (t: Date) => `${t.getFullYear()}${String(t.getMonth() + 1).padStart(2, '0')}${String(t.getDate()).padStart(2, '0')}-${t.toTimeString().slice(0, 8).replace(/:/g, '')}`;
function download(blob: Blob, name: string) {
  const url = URL.createObjectURL(blob);
  const a = h('a', { href: url, download: name }) as HTMLAnchorElement;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 60_000);
}

// Sensoren
const sw = (parent: HTMLElement, label: string, get: (s: Snapshot) => boolean, cmd: (v: boolean) => Command, text: (v: boolean) => string) => {
  const inp = h('input', { type: 'checkbox' }) as HTMLInputElement;
  inp.addEventListener('change', () => { if (!snap || !online()) { inp.checked = !inp.checked; return; } act(cmd(inp.checked), text(inp.checked)); });
  parent.appendChild(h('label', { class: 'sw' }, h('span', {}, label), inp));
  refreshers.push(() => { if (snap && inp.checked !== get(snap)) inp.checked = get(snap); inp.disabled = !online(); });
};
const seg = (parent: HTMLElement, label: string, opts: [string, string][], get: (s: Snapshot) => string, cmd: (v: string) => Command, text: (v: string, t: string) => string, inline = false) => {
  if (label && !inline) parent.appendChild(h('div', { class: 'segLabel' }, label));
  const box = h('div', { class: 'seg' });
  const bs = opts.map(([v, t]) => { const b = btn(t, '', () => { if (snap && get(snap) !== v) act(cmd(v), text(v, t)); }); box.appendChild(b); return [v, b] as const; });
  parent.appendChild(inline ? h('div', { class: 'segRow' }, h('span', {}, label), box) : box); // inline: name beside the choice, saves a line
  refreshers.push(() => { const cur = snap ? get(snap) : ''; for (const [v, b] of bs) { b.classList.toggle('on', v === cur); b.disabled = !online(); } });
};
const group = (parent: HTMLElement, title: string) => { const g = h('div', { class: 'group' }, h('div', { class: 'sectionTitle' }, title)); parent.appendChild(g); return g; };
const sen = devPages.sen;
const gDef = group(sen, 'Defibrillation');
seg(gDef, '', PADS_CHOICES.map(([v, t]) => [v, v === 'corpatchPed' ? 'Kinder' : t]), padsChoice, padsCommand, (v) => `Therapieelektroden: ${PADS_CHOICES.find(([x]) => x === v)![1]}`);
sw(gDef, 'Pads am Patienten (Hautkontakt)', (s) => s.sensors.padsContact, (v) => ({ t: 'sensors', p: { padsContact: v } }), (v) => `Pads ${v ? 'angelegt' : 'entfernt'}`);
const gEcg = group(sen, 'EKG'); gEcg.classList.add('pair');
sw(gEcg, 'EKG-Kabel 4-polig', (s) => s.sensors.ecg4, (v) => ({ t: 'sensors', p: { ecg4: v } }), (v) => `EKG-Kabel 4-pol. ${v ? 'angeschlossen' : 'entfernt'}`);
sw(gEcg, 'EKG-Kabel 6-polig (V1–V6)', (s) => s.sensors.ecg6, (v) => ({ t: 'sensors', p: { ecg6: v } }), (v) => `EKG-Kabel 6-pol. ${v ? 'angeschlossen' : 'entfernt'}`);
// Elektroden einzeln: Antippen wechselt gut → schlechter Hautkontakt → lose (IEC-Farben des 4-pol. Kabels)
gEcg.appendChild(h('div', { class: 'segLabel' }, 'Elektroden antippen: gut → schlechter Kontakt → lose'));
const elGrid = h('div', { class: 'elGrid' });
const EL_COLOR: Record<string, string> = { R: '#d93025', L: '#e8b400', F: '#1e8e3e', N: '#202124' };
const EL_STATE = ['gut', 'schlechter Hautkontakt', 'lose'];
for (const e of ['R', 'L', 'F', 'N', 'V1', 'V2', 'V3', 'V4', 'V5', 'V6']) {
  const b = btn(e, 'el', () => {
    if (!snap || !online()) return;
    const off = snap.sensors.electrodesOff.filter((x) => x !== e), poor = snap.sensors.electrodesPoor.filter((x) => x !== e);
    const st = snap.sensors.electrodesOff.includes(e) ? 2 : snap.sensors.electrodesPoor.includes(e) ? 1 : 0;
    if (st === 0) poor.push(e); else if (st === 1) off.push(e);
    act({ t: 'sensors', p: { electrodesOff: off, electrodesPoor: poor } }, `Elektrode ${e}: ${EL_STATE[(st + 1) % 3]}`);
  }, 'Elektrode ' + e);
  if (EL_COLOR[e]) b.style.setProperty('--dot', EL_COLOR[e]);
  elGrid.appendChild(b);
  refreshers.push(() => {
    const st = !snap ? 0 : snap.sensors.electrodesOff.includes(e) ? 2 : snap.sensors.electrodesPoor.includes(e) ? 1 : 0;
    setCls(b, `el ${['', 'poor', 'off'][st]}${EL_COLOR[e] ? ' limb' : ''}`);
    b.title = `Elektrode ${e}: ${EL_STATE[st]}`;
    b.disabled = !snap || !online() || (e.startsWith('V') ? !snap.sensors.ecg6 : !snap.sensors.ecg4);
  });
}
gEcg.appendChild(elGrid);
const gOxi = group(sen, 'SpO₂ · CO₂ · NIBD · Temperatur · CPR'); gOxi.classList.add('pair');
sw(gOxi, 'SpO₂-Sensor', (s) => s.sensors.spo2, (v) => ({ t: 'sensors', p: { spo2: v } }), (v) => `SpO₂-Sensor ${v ? 'angelegt' : 'entfernt'}`);
sw(gOxi, 'SpO₂: starkes Umgebungslicht', (s) => s.sensors.spo2Light, (v) => ({ t: 'sensors', p: { spo2Light: v } }), (v) => `Umgebungslicht am SpO₂-Sensor ${v ? 'ein' : 'aus'}`);
sw(gOxi, 'CO₂-Sensor', (s) => s.sensors.co2, (v) => ({ t: 'sensors', p: { co2: v } }), (v) => `CO₂-Sensor ${v ? 'angeschlossen' : 'entfernt'}`);
sw(gOxi, 'NIBD-Manschette', (s) => s.sensors.nibdCuff, (v) => ({ t: 'sensors', p: { nibdCuff: v } }), (v) => `NIBD-Manschette ${v ? 'angelegt' : 'entfernt'}`);
sw(gOxi, 'Temperatursonde T1', (s) => s.sensors.temp1, (v) => ({ t: 'sensors', p: { temp1: v } }), (v) => `Temperatursonde T1 ${v ? 'angeschlossen' : 'entfernt'}`);
sw(gOxi, 'Temperatursonde T2', (s) => s.sensors.temp2, (v) => ({ t: 'sensors', p: { temp2: v } }), (v) => `Temperatursonde T2 ${v ? 'angeschlossen' : 'entfernt'}`);
sw(gOxi, 'CPR-Feedback-Sensor', (s) => s.sensors.cprSensor, (v) => ({ t: 'sensors', p: { cprSensor: v } }), (v) => `CPR-Sensor ${v ? 'angeschlossen' : 'entfernt'}`);
// IBD: Transducer je Kanal und Höhe des Zweiwegeventils über dem Referenzpunkt (GAN S. 151)
const gIbp = group(devPages.ibp, 'Messort · Höhe des Transducers über dem Referenzpunkt');
const IBP_SITES: [string, string][] = [['none', '–'], ['art', 'arteriell'], ['cvp', 'ZVK'], ['icp', 'ICP']];
const HEIGHTS = [-20, -10, -5, 0, 5, 10, 20];
for (const ch of [1, 2, 3, 4]) {
  const box = h('div', { class: 'seg ibpRow' }, h('span', { class: 'ibpCh' }, `P${ch}`));
  const bs = IBP_SITES.map(([v, t]) => {
    const b = btn(t, '', () => { if (!snap || snap.sensors.ibp[ch - 1] === v) return; const ibp = [...snap.sensors.ibp]; ibp[ch - 1] = v as 'none'; act({ t: 'sensors', p: { ibp } }, `IBD P${ch}: ${t}`); });
    box.appendChild(b);
    return [v, b] as const;
  });
  const sel = h('select', { 'aria-label': `Transducer P${ch}: Höhe über Referenzpunkt (1 cm ≙ 0,74 mmHg)` }, ...HEIGHTS.map((cm) => h('option', { value: String(cm) }, `${cm > 0 ? '+' : ''}${cm} cm`))) as HTMLSelectElement;
  sel.addEventListener('change', () => { if (!snap) return; const hc = [...snap.sensors.ibpHeightCm]; hc[ch - 1] = Number(sel.value); act({ t: 'sensors', p: { ibpHeightCm: hc } }, `IBD P${ch}: Transducer ${sel.value} cm`); });
  box.appendChild(sel);
  gIbp.appendChild(box);
  refreshers.push(() => {
    const cur = snap ? snap.sensors.ibp[ch - 1] : '';
    for (const [v, b] of bs) { b.classList.toggle('on', v === cur); b.disabled = !online(); }
    const hv = String(snap?.sensors.ibpHeightCm[ch - 1] ?? 0);
    if (snap && document.activeElement !== sel && sel.value !== hv) sel.value = HEIGHTS.includes(Number(hv)) ? hv : '0';
    sel.disabled = !snap || !online() || cur === 'none';
  });
}
sw(gIbp, 'Nächster Nullabgleich schlägt fehl', (s) => s.sensors.ibpCalFail, (v) => ({ t: 'sensors', p: { ibpCalFail: v } }), (v) => `IBD-Nullabgleich ${v ? 'schlägt fehl' : 'normal'}`);

// Gerät
const devp = devPages.tech;
const gMod = group(devp, 'Module'); gMod.classList.add('pair');
const links: [string, string][] = [['ir', 'gesteckt'], ['radio', 'Funk'], ['none', 'getrennt']];
seg(gMod, 'Patientenbox', links, (s) => s.modules.pbox, (v) => ({ t: 'modules', p: { pbox: v as 'ir' } }), (_, t) => `Patientenbox ${t}`, true);
seg(gMod, 'Defibrillator', links, (s) => s.modules.defi, (v) => ({ t: 'modules', p: { defi: v as 'ir' } }), (_, t) => `Defibrillator ${t}`, true);
sw(gMod, 'Netzbetrieb', (s) => s.modules.mains, (v) => ({ t: 'modules', p: { mains: v } }), (v) => `Netzbetrieb ${v ? 'ein' : 'aus'}`);
sw(gMod, 'Druckerpapier', (s) => s.paper, (v) => ({ t: 'paper', v }), (v) => `Druckerpapier ${v ? 'eingelegt' : 'leer'}`);
const batt = (label: string, k: 'mon' | 'pbox' | 'defi') => {
  const inp = h('input', { type: 'range', min: '0', max: '100', step: '1', 'aria-label': label }) as HTMLInputElement;
  const out = h('output');
  let tmr = 0, touched = 0;
  // iOS fokussiert Schieberegler beim Berühren nicht: Gerätewert erst übernehmen, wenn der Finger weg ist
  // und das Gerät den neuen Stand gemeldet haben kann, sonst springt der Regler beim Ziehen zurück
  let held = false;
  inp.addEventListener('pointerdown', () => { held = true; });
  for (const ev of ['pointerup', 'pointercancel', 'lostpointercapture']) inp.addEventListener(ev, () => { held = false; touched = performance.now(); });
  inp.addEventListener('input', () => {
    touched = performance.now();
    setText(out, `${inp.value} %`);
    if (online()) send({ t: 'battery', k, v: Number(inp.value) });
    clearTimeout(tmr);
    tmr = window.setTimeout(() => { store.instr(tNow(), `Instruktor: ${label} ${inp.value} %`); saveSession(); refresh(); }, 800);
  });
  gMod.appendChild(h('div', { class: 'rows' }, h('div', { class: 'row' }, h('span', {}, label), inp, out)));
  refreshers.push(() => { inp.disabled = !online(); if (!snap || held || document.activeElement === inp || performance.now() - touched < 1500) return; const v = String(snap.modules.batt[k]); if (inp.value !== v) inp.value = v; setText(out, `${v} %`); });
};
batt('Akku Monitor', 'mon');
batt('Akku Patientenbox', 'pbox');
batt('Akku Defibrillator', 'defi');
const gLic = group(devp, 'Lizenz R-EKG-Interpretation');
seg(gLic, '', [['glasgow', 'Glasgow Full Scale'], ['hes', 'HES Pro']], (s) => s.interp ?? 'glasgow', (v) => ({ t: 'interp', v: v as 'glasgow' }), (_, t) => `Lizenz R-EKG: ${t}`);
// Telemetrie & Bluetooth: Umgebung (Funknetz, Reichweite) und Leitstellen-Nachrichten
const gTel = group(devPages.web, 'Telemetrie · Bluetooth');
sw(gTel, 'Funknetz verfügbar (Mobilfunk/WLAN)', (s) => s.comms?.network ?? true, (v) => ({ t: 'links', p: { network: v } }), (v) => `Funknetz ${v ? 'verfügbar' : 'ausgefallen'}`);
sw(gTel, 'Bluetooth-Geräte in Reichweite', (s) => s.comms?.btRange ?? true, (v) => ({ t: 'links', p: { btRange: v } }), (v) => `Bluetooth-Geräte ${v ? 'in Reichweite' : 'außer Reichweite'}`);
const telState = h('p', { class: 'hint keep' });
gTel.appendChild(telState);
const TM: Record<string, string> = { none: 'nicht verbunden', connecting: 'Verbindungsaufbau …', connected: 'verbunden', failed: 'fehlgeschlagen', disconnected: 'vom Anwender getrennt' };
refreshers.push(() => {
  const c = snap?.comms;
  setText(telState, !c || !online() ? '' : `Telemetrie: ${TM[c.tm] ?? c.tm} · Bluetooth: ${c.btLinks.join(', ') || 'keine Verbindung'}${c.offline ? ' · Offline-Modus am Monitor aktiv' : ''}${c.rekgTx ? ` · R-EKG ${c.rekgTx.nr}: ${c.rekgTx.state === 'ok' ? 'übertragen' : c.rekgTx.state === 'running' ? 'wird gesendet' : 'fehlgeschlagen'}` : ''}`);
});
const gWeb = group(devPages.web, 'webMessage an den Monitor');
const webText = h('textarea', { rows: '3', maxlength: '500', placeholder: 'Nachricht der Leitstelle …', 'aria-label': 'Nachricht der Leitstelle' }) as HTMLTextAreaElement;
const WEB_TEMPLATES = [
  'Zielklinik: Herzkatheterlabor informiert, Aufnahme direkt im HKL.',
  'Schockraum ist vorbereitet. Voranmeldung erhalten.',
  'Bitte 12-Kanal-EKG senden.',
  'Notarzt trifft in ca. 5 Minuten ein.',
];
const tplBox = h('div', { class: 'chips wrap' });
for (const tpl of WEB_TEMPLATES) tplBox.appendChild(btn(tpl, 'chip tpl', () => { webText.value = tpl; refresh(); }, tpl));
/** Grund, warum das Gerät gerade keine webMessage empfangen kann (wie Device.receiveWebMessage), sonst '' */
function webBlock(): string {
  if (!online() || !snap) return 'Kein Monitor verbunden.';
  if (snap.display.power !== 'on') return 'Der Monitor ist nicht eingeschaltet – webMessages kommen erst nach dem Einschalten an.';
  if (snap.comms?.offline) return 'Am Monitor ist der Offline-Modus aktiv – keine Nachrichten möglich.';
  if (snap.comms && !snap.comms.network) return 'Funknetz ausgefallen – keine Nachrichten möglich.';
  return '';
}
const webSend = btn('webMessage senden', 'mbtn primary', () => {
  const text = webText.value.trim();
  const why = webBlock();
  if (!text || why) { toast(why || 'Bitte Text eingeben'); return; }
  act({ t: 'webMessage', text }, `webMessage gesendet: „${text}“`);
  webText.value = '';
  toast('webMessage gesendet');
  refresh();
});
const webWhy = h('p', { class: 'hint keep warnText' });
const webList = h('div', { class: 'webList' });
gWeb.append(webText, tplBox, h('div', { class: 'feedBar' }, webSend), webWhy, webList);
webText.addEventListener('input', () => refresh());
const webCache = new Map<string, HTMLElement>();
refreshers.push(() => {
  const why = webBlock();
  setText(webWhy, why);
  webSend.disabled = !!why || !webText.value.trim();
  const msgs = [...(snap?.comms?.webMessages ?? [])].reverse();
  keyedList(webList, msgs, (m) => `${m.nr}|${m.read}|${m.text}`, (m) => h('div', { class: `web ${m.read ? 'read' : ''}` },
    h('b', {}, `Nr. ${m.nr}`), h('span', {}, m.text), h('small', {}, m.read ? 'geöffnet' : 'ungelesen')), webCache);
});
const exBox = h('div', {});
const gEx = group(exBox, 'Übung');
/** neue Übung: Gerät (Patient, Sensoren, Module, Umgebung) zurück, Entwurf, Verlauf und Szenariouhr leer */
function newExercise() {
  optimistic.clear();
  if (online()) { send({ t: 'reset' }); draft.clear(); draft.sent(full({}), tNow()); resetPending = false; }
  // Gerät gerade nicht erreichbar: Zurücksetzen beim nächsten Kontakt nachholen
  else resetPending = true;
  draft.clear(); selected = null; armed = false; active = 'Ausgangszustand';
  clock.reset(); store.clear(tNow()); saveSession();
  refresh();
}
gEx.appendChild(btn('Übung abschließen …', 'mbtn danger wide', () => askFinish()));
/** Übung abschließen: Szenario, Debriefing und alles andere in den Ausgangszustand – wie beim ersten Start */
function askFinish() {
  confirmDo('Übung abschließen?', `Szenario${scen.stage() === 'run' ? ' (läuft noch)' : ''}, Debriefing mit Notizen, Patient, Sensoren, Module, Szenariouhr, Journal und Ausdrucke werden zurückgesetzt – wie beim ersten Start. Der Monitor selbst (Ein/Aus, Einsätze) bleibt. Eigene Szenarien und gespeicherte Zustände bleiben erhalten. Protokoll vorher sichern (Debriefing → Protokoll).`, 'Abschließen', () => setTimeout(finishAll, 0));
}
function finishAll() {
  lastSent = null;
  scen.reset();
  debrief.reset();
  newExercise();
  // Ausdrucke tragen Gerätezeit: Grenze = jetzt (Gerätezeit) bzw. neuester bekannter Ausdruck – auch Ausdrucke, die
  // das Gerät erst später (erneut) meldet, gehören zur abgeschlossenen Übung
  docsSince = Math.max(docsSince, tNow(), ...docs.map((d) => d.at));
  docs = [];
  docsSeenAt = 0;
  setTab('vital');
  setRTab('mon');
  toast('Übung abgeschlossen · Ausgangszustand');
  openStart();
}
/** Beginn jeder Übung: Szenariotraining oder frei steuern */
function openStart() {
  const choice = (title: string, sub: string, cls: string, fn: () => void) => {
    const b = btn(h('span', {}, h('b', {}, title), h('small', {}, sub)), `mbtn startChoice ${cls}`, () => { closeModal(); fn(); });
    return b;
  };
  openModal('Übung beginnen', [
    h('div', { class: 'startChoices' },
      choice('Szenariotraining', 'Szenario wählen → Einsatzmeldung → Szenario → Debriefing', 'primary', () => { setTab('scen'); scen.openLibrary(); }),
      // free exercise starts here: the scenario clock runs, its debriefing counts from it
      choice('Frei steuern', 'Patient ohne Szenario selbst steuern → Debriefing', '', () => { if (!clock.started) { clock.start(tNow()); saveSession(); } setTab('vital'); })),
    h('p', { class: 'hint' }, 'Am Ende: Debriefing → „Abschließen“ setzt alles zurück und führt hierher.'),
  ], [], 'startBox');
}
// design of this app on this device (not the simulated device): chosen once, therefore here and not in the bottom bar; stays usable while only watching
initTheme();
const gTheme = group(devp, 'Darstellung dieses Geräts');
const themeSeg = h('div', { class: 'seg themeSeg', role: 'group', 'aria-label': 'Darstellung' });
const syncTheme = () => themeSeg.querySelectorAll<HTMLButtonElement>('button').forEach((b) => { const on = b.dataset.themeChoice === currentTheme(); b.classList.toggle('on', on); b.setAttribute('aria-pressed', String(on)); });
for (const [v, l] of THEMES) { const b = btn(l, '', () => { setTheme(v); syncTheme(); }); b.dataset.themeChoice = v; themeSeg.appendChild(b); }
syncTheme();
gTheme.appendChild(themeSeg);
devp.appendChild(exBox);
rPages.dev = h('div', { class: 'devPage' }, devSeg, ...DEV_PAGES.map(([id]) => devPages[id]));

// Ausdrucke: jeder abgerissene Ausdruck des Geräts als Dokument (ansehen, herunterladen) – im Journal, Filter „Drucke“
const docCache = new Map<string, HTMLElement>();
let docKey = '';
refreshers.push(() => {
  if (rTab === 'ev' && filter === 'docs') docsSeenAt = docs[0]?.at ?? 0;
  const n = docs.filter((d) => d.at > docsSeenAt).length;
  setText(docBadge, n > 0 ? String(n) : '');
  docBadge.style.display = n > 0 ? '' : 'none';
  // new printouts also on the filter button
  const db = feedBtns.find(([f]) => f === 'docs')![1];
  setText(db, n > 0 ? `Drucke ${n}` : 'Drucke');
  const key = docs.map((d) => d.id).join('|') || 'empty';
  if (key === docKey) return;
  docKey = key;
  keyedList(docList, docs.length ? docs : [null as unknown as PrintDoc], (d) => (d ? d.id : 'empty'), (d) => {
    if (!d) return h('div', { class: 'empty' }, 'Noch keine Ausdrucke. Protokoll, Schockprotokoll, R-EKG, Echtzeitausdruck und Screenshots des Monitors erscheinen hier als Dokumente.');
    const row = btn('', 'ev doc', () => openDoc(d));
    row.append(h('time', {}, new Date(d.at).toLocaleTimeString('de-AT')), h('span', {}, h('b', {}, d.title), h('img', { src: d.image, alt: '' })));
    return row;
  }, docCache);
});
for (const p of Object.values(rPages)) rBody.appendChild(p);
right.append(rTabs, rBody);

// ───────────────────────── Fußleiste ─────────────────────────
const bottom = h('footer', { id: 'bottom' });
const clockB = h('b', {}, '00:00:00');
const clockLbl = h('small', {}, 'Szenariozeit');
const clockIco = icon('play');
const clockBtn = h('button', { class: 'clock btn', type: 'button', title: 'Szenariozeit starten/stoppen (gedrückt halten: zurücksetzen)' }, h('span', { class: 'clkIn' }, clockIco, h('span', { class: 'clkTx' }, clockLbl, clockB))) as HTMLButtonElement;
let clockHold = 0, clockHeld = false;
clockBtn.addEventListener('pointerdown', () => {
  clockHeld = false;
  clockHold = window.setTimeout(() => { clockHeld = true; confirmDo('Szenariozeit', 'Szenariozeit auf 00:00:00 zurücksetzen?', 'Zurücksetzen', () => { clock.reset(); saveSession(); refresh(); }); }, 800);
});
for (const ev of ['pointerup', 'pointerleave', 'pointercancel']) clockBtn.addEventListener(ev, () => clearTimeout(clockHold));
clockBtn.addEventListener('click', () => { if (clockHeld) { clockHeld = false; return; } clock.toggle(tNow()); saveSession(); refresh(); });
/** Gerät: Verbindung, Ein/Aus, Betriebsart – Alarme nicht hier, nur im Alarmmenü (Vorgabe Instruktor) */
const devLbl = h('span');
const alarmB = h('b', {}, '–');
const alarmBox = h('div', { class: 'alarmBox', id: 'devBox' }, h('small', {}, devLbl), alarmB);
/** Marker: Zeitpunkt gilt ab dem Tippen (nicht ab der Auswahl); Vorschlag antippen setzt ihn sofort */
function setMarker(at: number, note = '') {
  const n = store.marker(at, note);
  rec.mark(note, markerTone(note), at); // auch in die laufende Aufnahme
  saveSession();
  toast(note ? `Marker ${n}: ${note}` : `Marker ${n} gesetzt`);
  refresh();
}
function openMarker() {
  const at = tNow();
  const inp = h('input', { type: 'text', maxlength: '60', placeholder: 'eigener Text …' }) as HTMLInputElement;
  const custom = () => { const v = inp.value.trim(); if (!v) { inp.focus(); return false; } setMarker(at, v); };
  inp.addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); if (custom() !== false) closeModal(); } });
  // the most frequent markers first (they used to be chips in the side column), then all suggestions by group
  const rest = MARKER_SUGGESTIONS.map((g) => ({ group: g.group, items: g.items.filter((i) => !MARKER_QUICK.includes(i)) })).filter((g) => g.items.length);
  const groups = [{ group: 'Häufig', items: MARKER_QUICK }, ...rest].map((g) => h('section', { class: `markGrp${g.items === MARKER_QUICK ? ' quick' : ''}` }, h('small', {}, g.group),
    h('div', { class: 'markList' }, ...g.items.map((it) => btn(it, `chip markChip ${markerTone(it)}`, () => { setMarker(at, it); closeModal(); })))));
  openModal(`Marker · ${clock.started ? hms(clock.elapsed(at)) : new Date(at - devOffset).toLocaleTimeString('de-AT')}`, [
    ...groups,
    h('div', { class: 'markOwn' }, inp, btn('Setzen', 'mbtn', () => { if (custom() !== false) closeModal(); })),
  ], [['Abbrechen', '', () => {}], ['Nur Zeitmarke', 'primary', () => setMarker(at)]], 'markBox');
}
// tap = dialog with suggestions; long press (0.6 s) = time mark at once, at the moment the finger went down
let markHold = 0, markHeld = false;
const markerBtn = btn('', 'btn', () => { if (markHeld) { markHeld = false; return; } openMarker(); }, 'Marker setzen (mit Vorschlägen) – lang drücken: nur Zeitmarke');
markerBtn.id = 'markerBtn';
markerBtn.append(h('i', {}, icon('flag')), h('span', {}, 'Marker'));
markerBtn.addEventListener('pointerdown', () => {
  const at = tNow();
  markHeld = false;
  clearTimeout(markHold);
  markHold = window.setTimeout(() => { markHeld = true; setMarker(at); }, 600);
});
for (const ev of ['pointerup', 'pointerleave', 'pointercancel']) markerBtn.addEventListener(ev, () => clearTimeout(markHold));
markerBtn.addEventListener('contextmenu', (e) => e.preventDefault());
/** voice of god: hold and speak – speaker at the Pi in the simulation room (talkUi.ts) */
const talk = initTalk({ state: () => rec.state, watching });
refreshers.push(talk.refresh);
const STEPS = [0, 5, 10, 20, 30, 60, 90, 120];
const transIn = h('input', { type: 'range', min: '0', max: String(STEPS.length - 1), step: '1', value: '0', 'data-grab': 'all', 'aria-label': 'Übergangszeit' }) as HTMLInputElement;
const transLbl = h('b', {}, 'Sofort');
const transName = (s: number) => (s ? (s < 60 ? `${s} s` : `${String(s / 60).replace('.', ',')} min`) : 'Sofort');
transIn.addEventListener('input', () => { transitionS = STEPS[Number(transIn.value)] ?? 0; setText(transLbl, transName(transitionS)); });
const lastLbl = h('b');
// middle of the bar, display only: when the device got the last state (what it was: journal, tooltip)
const lastBox = h('div', { class: 'lastSent' }, h('small', {}, 'Zuletzt gesendet'), lastLbl);
const trans = h('div', { class: 'trans' }, h('small', {}, 'Übergang'), lastBox, transIn, transLbl);
refreshers.push(() => { setText(lastLbl, lastSent ? `vor ${mmss(Math.max(0, tNow() - lastSent.at))}` : 'noch nichts'); lastBox.title = lastSent?.what ?? ''; });
const discard = btn('', 'btn', () => { draft.clear(); selected = null; armed = false; refresh(); }, 'Entwurf verwerfen');
discard.id = 'discard';
discard.append(h('i', {}, '✕'), h('span', {}, 'Verwerfen'));
const sendBtn = btn('', 'btn', commit, 'Entwurf an den Monitor senden');
sendBtn.id = 'send';
const sendBadge = h('span', { class: 'badge' });
const sendBar = h('div', { class: 'bar' });
const sendIco = icon('send');
const sendIcon = h('i', {}, sendIco);
const sendLbl = h('span', {}, 'Senden');
sendBtn.append(sendIcon, sendLbl, sendBadge, sendBar);
/** nur ansehen: wer steuert, „Steuerung übernehmen“ an der Stelle von Übergang, Verwerfen und Senden */
const watchLbl = h('b', {}, '');
const watchSub = h('small', {}, 'Nur ansehen');
const watchBox = h('div', { class: 'watchBox' }, watchSub, watchLbl);
const takeBtn = btn('', 'btn', openTakeover, 'Steuerung übernehmen (PIN aus der Zentrale)');
takeBtn.id = 'take';
takeBtn.append(h('i', {}, icon('swap')), h('span', { class: 'long' }, 'Steuerung übernehmen'), h('span', { class: 'short' }, 'Übernehmen'));
// filled = to tap, outlined = locked right now, plain text = display only
bottom.append(h('div', { class: 'barL' }, clockBtn, rec.foot, markerBtn, talk.el, alarmBox), h('div', { class: 'barR' }, trans, discard, sendBtn, watchBox, takeBtn));
refreshers.push(() => {
  const b = ctl?.by;
  setText(watchLbl, !b ? 'Steuerung frei' : `Es steuert ${b.device === 'unbekannt' ? 'ein anderes Gerät' : b.device}${b.online ? '' : ' (getrennt)'}`);
  watchBox.title = b ? `${ctlWho(b)} · seit ${hhmm(b.since)}` : 'Niemand steuert – übernehmen ohne PIN';
});
refreshers.push(() => {
  setText(clockB, hms(clock.elapsed(tNow())));
  // running or not: icon and colour, for screen readers the pressed state
  clockBtn.setAttribute('aria-pressed', String(clock.running));
  clockBtn.classList.toggle('running', clock.running);
  clockIco.set(clock.running ? 'pause' : 'play');
  const d = snap?.display;
  const ok0 = online();
  // monitor status like the scenario time beside it: „ein“ green, „aus“ red (switched off or not connected, reason in the label; blinking if it was lost)
  const lost = !ok0 && (!linkUp || deviceSeen > 0);
  const why = !ok0 ? (!linkUp ? 'kein Server' : deviceSeen ? 'getrennt' : 'wartet') : d!.power === 'booting' ? 'startet' : d!.power === 'off' || d!.mode === 'monitor' ? '' : MODE_NAME[d!.mode] ?? d!.mode;
  setText(devLbl, why ? `Monitor\n${why}` : 'Monitor');
  const up = ok0 && d!.power !== 'off';
  setText(alarmB, up ? 'ein' : 'aus');
  setCls(alarmB, `st ${lost ? 'lost' : up ? 'on' : 'off'}`);
  alarmBox.classList.toggle('lost', lost);
  const n = draft.count();
  const ok = online(), on = powered();
  if (!n) armed = false;
  sendBtn.disabled = !n || !ok;
  discard.disabled = !n;
  setText(sendBadge, n ? String(n) : '');
  sendBadge.style.display = n ? '' : 'none';
  sendBtn.classList.toggle('armed', armed);
  sendBtn.classList.toggle('offDev', ok && !on);
  const tr = snap?.trend;
  // transition, discard and send only with something to send (or while a transition runs); their room stays free, nothing moves
  bottom.classList.toggle('idle', !n && !(tr && on));
  sendBar.style.width = tr && on ? `${100 * (1 - tr.remainingS / Math.max(0.1, tr.durS))}%` : '0';
  sendIco.set(ok && !on ? 'power' : 'send');
  setText(sendLbl, !ok ? 'Kein Monitor' : !on ? (armed ? 'Beim Einschalten ✓' : n ? 'Beim Einschalten senden' : 'Monitor aus') : tr && !n ? `Übergang ${Math.ceil(tr.remainingS)} s` : 'Senden');
  sendBtn.title = !ok ? 'Kein Monitor verbunden' : !on ? 'Der Monitor ist ausgeschaltet: der Entwurf wird erst beim Einschalten gesendet (antippen zum Vormerken)' : 'Entwurf an den Monitor senden';
});

// ───────────────────────── Rhythmus-Auswahl ─────────────────────────
function openRhythms() {
  const grid = h('div', { class: 'rgrid' });
  for (const r of RHYTHMS) {
    const st = full({ rhythm: r.id, hr: r.defaultHr || 72 });
    const range = hrRange(r.id);
    const c = btn('', `rcard${val('rhythm') === r.id ? ' on' : ''}`, () => { setDraft('rhythm', r.id); closeModal(); });
    c.append(h('img', { src: waveImage('ecg', st, 300, 58), alt: '' }), h('b', {}, r.label),
      h('small', {}, range ? `${r.defaultHr}/min · Bereich ${range[0]}–${range[1]}` : 'ungeordnet · kein Puls'));
    grid.appendChild(c);
  }
  openModal('Rhythmus wählen', [grid], [], 'wideBox');
}

// ───────────────────────── Ausdruck-Ansicht ─────────────────────────
function openDoc(d: PrintDoc) {
  const t = new Date(d.at);
  const save = btn('Herunterladen (PDF)', 'mbtn primary', async () => {
    if (save.disabled) return;
    save.disabled = true;
    setText(save, 'PDF wird erstellt …');
    try {
      download(await paperPdf(d.image, { title: d.title, at: t, paperMm: d.paperMm ?? 106 }), `corpuls3-${d.kind.replace(/[^\wäöüÄÖÜ-]+/g, '_')}-${stamp(t)}.pdf`);
    } catch (e) {
      console.warn('PDF-Erstellung fehlgeschlagen', e);
      toast(`PDF konnte nicht erstellt werden: ${(e as Error).message}`);
    } finally { save.disabled = false; setText(save, 'Herunterladen (PDF)'); }
  });
  const head = openModal(`${d.title} · ${t.toLocaleDateString('de-AT')} ${t.toLocaleTimeString('de-AT')}`, [h('div', { class: 'docBody' }, h('img', { src: d.image, alt: d.title }))], [], 'wideBox');
  head.insertBefore(save, head.lastElementChild);
}

// ───────────────────────── Layout, Navigation, Bildschirm wach ─────────────────────────
/** iPhone: eine Ansicht zur Zeit (Szenarien · Patient · Gerät), per CSS über body[data-view] */
const nav = h('nav', { id: 'nav' });
const navBtns: Record<string, HTMLButtonElement> = {};
const navLbl: Record<string, HTMLElement> = {};
function showView(v: 'main' | 'right') {
  document.body.dataset.view = v;
  for (const [k, b] of Object.entries(navBtns)) b.classList.toggle('on', k === v);
}
for (const [id, label] of [['main', 'Patient'], ['right', 'Monitor']] as const) {
  navLbl[id] = h('span', {}, label);
  navBtns[id] = btn(navLbl[id], '', () => showView(id));
  nav.appendChild(navBtns[id]);
}
const navBadge = h('span', { class: 'badge' });
navBtns.main.appendChild(navBadge);
// iPhone: Verbindung/Ein-Aus des Geräts als Punkt am Reiter „Monitor“ (die Fußleiste hat dafür keinen Platz)
const navDot = h('i', { class: 'pwr' });
navBtns.right.prepend(navDot);
refreshers.push(() => setCls(navDot, `pwr ${online() && snap ? snap.display.power : linkUp ? 'none' : 'bad'}`));
refreshers.push(() => { const n = draft.count(); setText(navBadge, n ? String(n) : ''); navBadge.style.display = n ? '' : 'none'; });
/**
 * Layout nach Fenstergröße: wide = Patient links bis zum Rand, Gerät rechts (iPad quer ab 1000 px), tall = iPad hoch
 * (Patient oben, Gerät unten), phone = eine Ansicht zur Zeit. Erzwingen: ?layout=wide|tall|phone
 */
const layoutParam = new URLSearchParams(location.search).get('layout');
/** Unter dieser Fensterhöhe gilt „wenig Höhe“: iPad 10,9"/11" als App 796 bzw. 1156 hoch (unter der Statusleiste),
 *  in Safari mit Adress- und Tableiste ≈ 690 bzw. 1049 */
const SHORT_WIDE = 800, SHORT_TALL = 1160, FS_TOP = 26;
function applyLayout() {
  // im Safari-Vollbild hält body[data-fs] oben 26 px frei (index.html)
  const w = innerWidth, hh = innerHeight - ('fs' in document.body.dataset ? FS_TOP : 0);
  const l = layoutParam === 'wide' || layoutParam === 'tall' || layoutParam === 'phone' ? layoutParam
    : w >= 1000 && hh >= 560 ? 'wide' : w >= 700 && hh >= 700 ? 'tall' : 'phone';
  if (document.body.dataset.layout !== l) document.body.dataset.layout = l;
  // wenig Höhe (Safari-Leisten auf dem iPad): knappere Leisten, siehe body[data-short] in index.html
  const short = (l === 'wide' && hh < SHORT_WIDE) || (l === 'tall' && hh < SHORT_TALL);
  if (short !== ('short' in document.body.dataset)) document.body.toggleAttribute('data-short', short);
  openSide(sideOpen);
}
addEventListener('resize', applyLayout);
// data-fs wechselt mit dem Vollbild (fullscreen.ts) – danach neu einordnen
for (const ev of ['fullscreenchange', 'webkitfullscreenchange']) document.addEventListener(ev, () => requestAnimationFrame(applyLayout));
applyLayout();
/** nach Auswahl eines Zustands: der Entwurf steht in der Fußleiste (Senden/Verwerfen); Reiter bleibt */
function afterPick() { /* bewusst nichts: kein unerwarteter Ansichtswechsel */ }
showView('main');

/** Bildschirm während der Übung nicht abdunkeln (Screen Wake Lock); Rückkehr aus dem Hintergrund: Anzeige auffrischen */
keepScreenAwake();
document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') refresh(); });
// iPadOS: Zoom-Gesten auf der Steueroberfläche unterbinden (Pinch verstellt sonst die Ansicht);
// Vollbild beim ersten Antippen (Safari: ohne Adress- und Tableiste), ✕ und Statusleiste per body[data-fs] frei
blockZoom();
touchSliders();
fullscreenOnTouch();

document.body.append(nav, main, right, bottom, toastEl, modal);
setTab('vital');
setRTab('mon');
buildCards();
refreshNow();
// jeder Start: Szenariotraining oder frei steuern (?start=frei: direkt frei steuern)
if (new URLSearchParams(location.search).get('start') !== 'frei') openStart();
setInterval(refresh, 500);

// für automatisierte Tests
(window as unknown as { __instr: unknown }).__instr = {
  draft, store, clock, get snap() { return snap; }, get armed() { return armed; }, get active() { return active; }, get selected() { return selected; },
  online, powered, commit, setDraft, loadPreset: (n: string) => loadPreset(preset(n)), setRTab, setTab, get tab() { return tab; }, debrief, refreshNow, scen, tNow,
};
