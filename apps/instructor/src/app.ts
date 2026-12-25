/**
 * State and link of the instructor app: device, draft, journal, clock, control by exactly one device. The views import
 * from here; what they show is in runView.ts, library.ts, values.ts, deviceUi.ts and debriefUi.ts.
 *
 * Changes to the patient gather as a draft and apply with „Senden“ (over the chosen time), following the same medical
 * rules as the device (normalizePatient). Nothing is sent to a device that is switched off; the draft can wait for it.
 */
import { connect, Optimistic, type Command, type Snapshot } from '@resqsim/web-shared/control';
import { h } from './dom';
import {
  changeText, DeviceFollower, Draft, EventStore, full, mergeDocs, preset, presetTarget, presetUserSave, presetUserStore, ScenarioClock, undoPayload,
  type P, type Preset, type PrintDoc,
} from './instructorModel';
import { closeModal, modalBox, openModal, toast } from './modal';

// ───────────────────────── Zustand ─────────────────────────
export let snap: Snapshot | null = null;
/** gesendete Schalter-Befehle gelten in der Anzeige sofort, bis das Gerät sie meldet (kein kurzes Zurückspringen) */
export const optimistic = new Optimistic();
export let deviceSeen = 0;
export const draft = new Draft();
/** mutable state of the app, shared by the views */
export const ui = {
  transitionS: 0,
  /** loaded preset, not yet sent */
  selected: null as string | null,
  active: 'Ausgangszustand',
  /** draft is sent when the device is switched on */
  armed: false,
  lastSent: null as { what: string; at: number } | null,
};
/** set by the views */
export const hooks = {
  snapshot: (_s: Snapshot) => {},
  frame: (_url: string) => {},
  /** message in the foot, with a way back */
  say: (text: string, _undo?: () => void) => toast(text),
};
/** Übung abgeschlossen, während das Gerät nicht erreichbar war: Gerät beim nächsten Kontakt zurücksetzen */
export let resetPending = false;
export let lastPower = '';
export const USER_KEY = 'resqsim.instructor.states';
export const SESSION_KEY = 'resqsim.instructor.session';
/** Jeder Start des Instruktors beginnt im Ausgangszustand: keine Übung, kein Szenario, kein Debriefing, Reiter
 *  „Vitalparameter“. Erhalten bleiben nur eigene Szenarien und gespeicherte Zustände. */
for (const k of ['session', 'tab', 'run', 'prep', 'vitals', 'lastRun', 'debrief']) {
  try { localStorage.removeItem(`resqsim.instructor.${k}`); } catch { /* privat */ }
}
export let users = presetUserStore(localStorage.getItem(USER_KEY));
export const saveUsers = () => { try { localStorage.setItem(USER_KEY, presetUserSave(users)); } catch { toast('Speicher voll – Zustand nicht dauerhaft gespeichert'); } };
export const store = new EventStore();
/** Gerätezeit: Ereignisse des Geräts tragen dessen Uhrzeit. Eigene Einträge (Eingriffe, Marker, Szenariouhr) in derselben
 *  Zeitbasis – sonst verschiebt eine abweichende Uhr von iPad und Gerät die Reihenfolge im Verlauf und die Zählung von
 *  Ereignissen je Szenariophase. Abgleich bei jeder Zustandsmeldung. */
export let devOffset = 0;
export const tNow = () => Date.now() + devOffset;
export const clock = new ScenarioClock();
export const refreshers: (() => void)[] = [];
export let refreshQueued = false;
export const refreshNow = () => { refreshQueued = false; for (const r of refreshers) r(); };
export const refresh = () => {
  if (refreshQueued) return;
  refreshQueued = true;
  requestAnimationFrame(() => { if (refreshQueued) refreshNow(); });
};

/** Übung (Uhr, Verlauf, aktiver Zustand) sichern – wird beim nächsten Start verworfen (Ausgangszustand) */
export function saveSession() {
  try { localStorage.setItem(SESSION_KEY, JSON.stringify({ v: 1, clock: clock.segs, events: store.dump(), active: ui.active, off: devOffset })); } catch { /* Speicher voll */ }
}
try {
  const o = JSON.parse(localStorage.getItem(SESSION_KEY) ?? 'null') as { v?: number; clock?: { from: number; to: number | null }[]; events?: unknown; active?: string; off?: number } | null;
  if (o?.v === 1) {
    if (Array.isArray(o.clock)) clock.segs = o.clock.filter((s) => typeof s?.from === 'number' && (s.to === null || typeof s.to === 'number'));
    store.restore(o.events);
    if (typeof o.active === 'string') ui.active = o.active;
    if (typeof o.off === 'number' && Number.isFinite(o.off)) devOffset = o.off;
  }
} catch { /* ungültig */ }

export const val = <K extends keyof P>(k: K): P[K] => draft.val(k);
export const pending = (k: keyof P) => draft.pending(k);
export function setDraft<K extends keyof P>(k: K, v: P[K]) { draft.set(k, v); refresh(); }
export const current = (): P => draft.current();

/** Ausdrucke des Geräts als Dokumente (neuester zuerst); paperMm: Papierbreite (Bildhöhe) – Maßstab für die PDF */
export let docs: PrintDoc[] = [];
/** Zeitpunkt des neuesten angesehenen Ausdrucks (Zähler „neu“ – auch bei voller Liste richtig) */
export let docsSeenAt = 0;
/** Ausdrucke bis zu diesem Zeitpunkt gehören zu einer abgeschlossenen Übung */
export let docsSince = 0;
/** Zeitpunkt des zuletzt angezeigten Spiegelbilds (0 = keins) */
export let screenAt = 0;
export let linkUp = false;
/** gesteuertes Gerät: sind mehrere Geräteseiten verbunden, folgt der Instruktor genau einer (der zuerst gemeldeten);
 *  gewechselt wird erst, wenn sie verstummt – sonst sprängen Anzeige und Verlauf zwischen den Geräten hin und her */
export const follow = new DeviceFollower();
export const warnedOther = new Set<string>();
export function fromDevice(id: unknown, switchOk: boolean): boolean {
  if (follow.accept(id, Date.now(), switchOk)) return true;
  if (typeof id === 'string' && !warnedOther.has(id)) { warnedOther.add(id); toast('Weiterer Monitor verbunden – gesteuert wird weiter nur der erste'); }
  return false;
}
// ───────────────────────── Steuerung: genau ein Instruktor-Gerät (Hub) ─────────────────────────
export interface CtlBy { device: string; ip: string; remote: boolean; since: number; online: boolean }
export interface CtlMsg { mine: boolean; by: CtlBy | null; taken?: boolean; rejected?: boolean }
/** null: unbekannt (z. B. Entwicklungs-Relay ohne Steuerung) – dann wird wie bisher gesteuert */
export let ctl: { mine: boolean; by: CtlBy | null } | null = null;
/** dieses Gerät sieht nur zu (ein anderes steuert oder die Steuerung ist frei) */
export const watching = () => ctl?.mine === false;
/** am Laptop selbst (Zentrale): übernehmen ohne PIN */
export let atLaptop = false;
fetch('/api/info').then((r) => (r.ok ? r.json() : null)).then((d: { level?: string } | null) => { atLaptop = d?.level === 'Zentrale'; }).catch(() => {});
export const hhmm = (ms: number) => new Date(ms).toLocaleTimeString('de-AT', { hour: '2-digit', minute: '2-digit' });
export const ctlWho = (b: CtlBy) => `${b.device === 'unbekannt' ? 'ein anderes Gerät' : b.device}${b.ip ? ` (${b.ip})` : ''}`;
export function watchHint() {
  toast(ctl?.by ? `Nur ansehen – es steuert ${ctlWho(ctl.by)}` : 'Nur ansehen – zum Ändern „Steuerung übernehmen“');
}
export function onControl(c: CtlMsg) {
  const was = ctl?.mine;
  ctl = { mine: !!c.mine, by: c.by ?? null };
  if (was === true && !ctl.mine) {
    toast(ctl.by ? `Steuerung übernommen von ${ctlWho(ctl.by)} – dieses Gerät sieht nur noch zu` : 'Steuerung entzogen – dieses Gerät sieht nur noch zu');
    draft.clear(); ui.selected = null; ui.armed = false;
  } else if (was === false && ctl.mine) toast('Dieses Gerät steuert jetzt');
  else if (c.rejected) watchHint();
  applyWatch();
  refresh();
}
/** Only watching: everything that changes something is passive (CSS and `inert`, set in instructor.ts); the page shows the
 *  live picture and the journal instead of the controls. */
export function applyWatch() {
  document.body.classList.toggle('watch', watching());
}
/** Fehlermeldung im offenen „Übernehmen“-Dialog */
export let takeErr: HTMLElement | null = null;
export function onTakeover(r: { ok?: boolean; error?: string }) {
  if (r.ok) {
    if (takeErr?.isConnected) closeModal();
    takeErr = null;
    return;
  }
  if (takeErr?.isConnected) { takeErr.textContent = r.error ?? 'Übernehmen nicht möglich'; (modalBox.querySelector('input') as HTMLInputElement | null)?.select(); } else toast(r.error ?? 'Übernehmen nicht möglich');
}
export function openTakeover() {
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

export const link = connect('instructor', (m) => {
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
  if (typeof msg.screen === 'string' && msg.screen.startsWith('data:image/')) hooks.frame(msg.screen);
  if (msg.snapshot) onSnapshot(msg.snapshot);
}, (ok) => { linkUp = ok; refresh(); });
export const online = () => deviceSeen > 0 && Date.now() - deviceSeen < 3000;
export const powered = () => online() && !!snap && snap.display.power !== 'off';
/** Befehl ans Gerät – nur als steuerndes Gerät (der Hub prüft das ebenfalls); Bildschirmspiegel darf jeder anfordern */
export const send = (c: Command) => {
  if (watching() && c.t !== 'mirror') { watchHint(); return false; }
  return link.send({ cmd: c, ...(follow.id ? { to: follow.id } : {}) });
};

export function onSnapshot(s: Snapshot) {
  if (!s?.patient || !s.display) return;
  snap = optimistic.merge(s, Date.now());
  deviceSeen = Date.now();
  if (typeof s.now === 'number' && Number.isFinite(s.now)) devOffset = s.now - deviceSeen;
  draft.setBase(s.patient, s.trend?.to ?? {}, tNow());
  if (resetPending) { resetPending = false; send({ t: 'reset' }); draft.clear(); draft.sent(full({}), tNow()); store.clear(tNow()); toast('Monitor verbunden – auf Ausgangszustand zurückgesetzt'); }
  if (store.merge(s.events ?? [])) saveSession();
  // a device that only watches keeps its own exercise as it is
  if (!watching()) hooks.snapshot(s);
  const p = s.display.power;
  const switchedOn = p !== 'off' && lastPower === 'off';
  // Szenariouhr startet mit dem Einschalten des Geräts (sofern nicht schon gestartet), ab dem Einschaltzeitpunkt
  if (switchedOn && !clock.started) {
    const on = (s.events ?? []).find((e) => e.type === 'power.on');
    clock.start(on && tNow() - on.at < 10_000 && on.at <= tNow() ? on.at : tNow());
    saveSession();
  }
  // vorgemerkter Entwurf: beim Einschalten senden
  if (switchedOn && ui.armed) { ui.armed = false; if (draft.count()) commit(); }
  lastPower = p;
  refresh();
}

/** sent states that can be taken back: only the latest */
export let undoSeq = 0;
export function offerUndo(before: P, sent: Partial<P>, what: string, prevActive: string) {
  const seq = ++undoSeq;
  ui.lastSent = { what, at: tNow() };
  const back = undoPayload(before, sent);
  hooks.say(`Gesendet: ${what}`, () => {
    if (seq !== undoSeq || watching() || !powered()) { toast('Lässt sich nicht mehr zurücknehmen'); return; }
    undoSeq++;
    send({ t: 'trend', p: back, durS: 0 });
    store.instr(tNow(), `Instruktor: rückgängig (${what})`);
    ui.lastSent = { what: `rückgängig: ${what}`, at: tNow() };
    draft.sent(back, tNow());
    ui.active = prevActive;
    saveSession();
    refresh();
    hooks.say('Zurückgenommen, vorheriger Zustand gesendet');
  });
}
export function commit() {
  if (watching()) { watchHint(); return; }
  if (!draft.count() || !online()) return;
  if (!powered()) { ui.armed = !ui.armed; toast(ui.armed ? 'Wird gesendet, sobald der Monitor eingeschaltet wird' : 'Vormerkung aufgehoben'); refresh(); return; }
  const p = draft.payload();
  const before = { ...draft.base }, prevActive = ui.active;
  send({ t: 'trend', p, durS: ui.transitionS });
  offerUndo(before, p, changeText(p, 0, ui.selected ?? undefined).replace(/^Instruktor: /, ''), prevActive);
  store.instr(tNow(), changeText(p, ui.transitionS, ui.selected ?? undefined));
  if (ui.selected) ui.active = ui.selected;
  ui.selected = null;
  ui.armed = false;
  draft.clear();
  draft.sent(p, tNow()); // Anzeige bleibt auf dem gesendeten Wert (Gerät meldet ihn erst mit der nächsten Meldung)
  saveSession();
  refresh();
}
/** sofort wirksam (Schnellwahl, HLW); bei ausgeschaltetem Gerät nur als Entwurf */
export function now(p: Partial<P>, name?: string) {
  if (watching()) { watchHint(); return; }
  if (!powered()) {
    if (name) { const pr = preset(name); draft.load(presetTarget(draft.current(), pr.p, pr.reset)); ui.selected = name; }
    else for (const [k, v] of Object.entries(p)) draft.set(k as keyof P, v as never);
    toast(online() ? 'Monitor ist aus – als Entwurf vorgemerkt' : 'Kein Monitor verbunden – als Entwurf vorgemerkt');
    refresh();
    return;
  }
  const pr = name ? preset(name) : null;
  const payload: Partial<P> = pr ? presetTarget(draft.base, pr.p, pr.reset) : p;
  const before = { ...draft.base }, prevActive = ui.active;
  send({ t: 'trend', p: payload, durS: 0 });
  offerUndo(before, payload, changeText(p, 0, name).replace(/^Instruktor: /, ''), prevActive);
  store.instr(tNow(), changeText(p, 0, name));
  draft.sent(payload, tNow());
  if (name) { ui.active = name; if (ui.selected === name) ui.selected = null; }
  saveSession();
  refresh();
}
export function loadPreset(pr: Preset) {
  draft.load(presetTarget(draft.base, pr.p, pr.reset));
  ui.selected = pr.name;
  refresh();
}
/** Gerätebefehl sofort (Sensoren, Module …) mit Eintrag im Verlauf */
export function act(c: Command, text: string) {
  if (watching()) { watchHint(); return; }
  if (!online()) { toast('Kein Monitor verbunden'); return; }
  if (send(c) !== false) { snap = optimistic.add(snap, c, Date.now()); refresh(); }
  store.instr(tNow(), `Instruktor: ${text}`);
  saveSession();
}

/** the scenario or a dose sent a state: an undo offered before no longer applies */
export function noteSent(what: string) { ui.lastSent = { what, at: tNow() }; undoSeq++; }
/** new exercise: device (patient, sensors, modules, surroundings) back to the start; draft, journal and clock empty */
export function newExercise() {
  optimistic.clear();
  if (online()) { send({ t: 'reset' }); draft.clear(); draft.sent(full({}), tNow()); resetPending = false; }
  // device not reachable right now: reset at the next contact
  else resetPending = true;
  draft.clear(); ui.selected = null; ui.armed = false; ui.active = 'Ausgangszustand';
  clock.reset(); store.clear(tNow()); saveSession();
  refresh();
}
export function setUsers(list: Preset[]) { users = list; saveUsers(); refresh(); }
export function seenFrame() { screenAt = Date.now(); }
export function seenDocs() { docsSeenAt = docs[0]?.at ?? 0; }
/** printouts carry device time: also those the device reports only later belong to the closed exercise */
export function dropDocs() { docsSince = Math.max(docsSince, tNow(), ...docs.map((d) => d.at)); docs = []; docsSeenAt = 0; }
export const stamp = (t: Date) => `${t.getFullYear()}${String(t.getMonth() + 1).padStart(2, '0')}${String(t.getDate()).padStart(2, '0')}-${t.toTimeString().slice(0, 8).replace(/:/g, '')}`;
export function download(blob: Blob, name: string) {
  const url = URL.createObjectURL(blob);
  const a = h('a', { href: url, download: name }) as HTMLAnchorElement;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 60_000);
}
