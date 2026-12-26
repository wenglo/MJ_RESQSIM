/** The device seen from the instructor: live picture and alarms, journal and printouts, sensors, modules, radio and
 *  messages of the dispatch centre. Every block is built once and shown where it is needed (drawers, watching device). */
import { keyEvent, PADS_CHOICES, padsChoice, padsCommand, type Command, type Snapshot } from '@resqsim/web-shared/control';
import { act, clock, docs, docsSeenAt, download, hooks, online, refresh, refreshers, saveSession, screenAt, seenDocs, seenFrame, send, snap, stamp, store, tNow } from './app';
import { btn, h, icon, setCls, setText } from './dom';
import { collapseFeed, markerTone, mmss, type FeedFilter, type FeedItem, type PrintDoc } from './instructorModel';
import { askText, openModal, toast } from './modal';
import { paperPdf } from './pdf';

/** set by instructor.ts: the protocol needs the scenario */
export const exportHook = { pdf: () => {} };
/** Liste mit stabilen Schlüsseln aktualisieren, ohne die Scrollposition zu verlieren */
function keyedList<T>(box: HTMLElement, items: T[], key: (x: T) => string, make: (x: T) => HTMLElement, cache: Map<string, HTMLElement>) {
  const scroller = box.closest('.shBody, #main') as HTMLElement | null;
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
    seenFrame();
    if (!wasFresh) refresh(); // Hinweis „Bild wird geladen …“ ausblenden – sonst keine Oberflächen-Aktualisierung je Bild
    if (watched() && !frameNext) requestMirror();
    done();
  };
  im.onerror = done;
  im.src = url;
}
const monNote = h('div', { class: 'monNote' });
// HF, SpO₂, NIBD, etCO₂ stand already on the mirrored device screen: only what it may not show (temperature, defi/pacer) in one line
const monVals = h('div', { class: 'monVals' });
const monAlarms = h('div', { class: 'monAlarms' });
export const monitorBox = h('div', { class: 'live' }, h('div', { class: 'screen' }, monCanvas, monNote),
  h('div', { class: 'monInfo' }, monVals, h('div', { class: 'sectionTitle' }, 'Alarme am Monitor'), monAlarms));
const mv: Record<string, HTMLElement> = {};
for (const [k, label] of [['temp', 'Temp.'], ['defi', 'Defi · Schocks']] as const) {
  mv[k] = h('b');
  const l = h('small', {}, label);
  if (k === 'defi') mv.defiL = l;
  monVals.appendChild(h('div', { class: `mv ${k}` }, l, mv[k]));
}
/** the live picture is requested only while somebody looks at it */
const watched = () => monitorBox.isConnected;
let lastMirrorReq = 0;
function requestMirror() {
  if (!online() || document.visibilityState !== 'visible') return;
  lastMirrorReq = Date.now();
  send({ t: 'mirror' });
}
const alarmCache = new Map<string, HTMLElement>();
refreshers.push(() => {
  if (watched() && Date.now() - lastMirrorReq > 2000) requestMirror();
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
    const b = btn(l, '', () => { filter = f; feedVer = -1; if (f === 'docs') seenDocs(); refresh(); });
    b.dataset.f = f;
    feedSeg.appendChild(b);
    return [f, b];
  });
const noteBtn = btn('Notiz', 'key', () => askText('Notiz zum Journal', 'Notiz (erscheint im Protokoll)', '', (t) => { store.marker(tNow(), t); saveSession(); refresh(); }), 'Notiz mit Zeitstempel');
const pdfBtn = btn('Protokoll (PDF)', 'key', () => exportHook.pdf(), 'Übungsprotokoll als PDF');
const docList = h('div', { class: 'feed docs' });
export const journalBox = h('div', { class: 'evPage' }, feedSeg, h('div', { class: 'two' }, noteBtn, pdfBtn), feed, docList);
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
  keyedList(feed, list.length ? list : [null as unknown as FeedItem], // a mark gets its meaning later: the text belongs to the key
    (e) => (e ? `${e.key}|${e.text}` : 'empty'), (e) => {
    if (!e) return h('div', { class: 'empty' }, 'Noch keine Einträge. Schocks, Analysen, Alarme, Moduswechsel am Monitor sowie Ihre Eingriffe und Marker erscheinen hier mit Szenariozeit.');
    const s = clock.at(e.at);
    // scenario entries (start, phases, end) stand out among the grey instructor entries
    return h('div', { class: `ev ${e.level}${e.type === 'marker' ? ` ${markerTone(e.text)}` : ''}${e.text.startsWith('Szenario') ? ' scen' : ''}` },
      h('time', {}, h('b', {}, s === null ? '' : mmss(s)), h('small', {}, new Date(e.at).toLocaleTimeString('de-AT'))),
      keyMark(e.type) ?? h('i', {}, LEVEL_ICON[e.level] ?? '•'), h('span', {}, e.text));
  }, feedCache);
});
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
export const sensorsBox = h('div', {});
const sen = sensorsBox;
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
export const ibpBox = h('div', {});
const gIbp = group(ibpBox, 'Messort und Höhe des Transducers über dem Referenzpunkt');
const IBP_SITES: [string, string][] = [['none', '–'], ['art', 'Arterie'], ['cvp', 'ZVK'], ['icp', 'ICP']];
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
export const modulesBox = h('div', {});
export const licenseBox = h('div', {});
export const radioBox = h('div', {});
export const messageBox = h('div', {});
const gMod = group(modulesBox, 'Module'); gMod.classList.add('pair');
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
const gLic = group(licenseBox, 'Lizenz R-EKG-Interpretation');
seg(gLic, '', [['glasgow', 'Glasgow Full Scale'], ['hes', 'HES Pro']], (s) => s.interp ?? 'glasgow', (v) => ({ t: 'interp', v: v as 'glasgow' }), (_, t) => `Lizenz R-EKG: ${t}`);
// Telemetrie & Bluetooth: Umgebung (Funknetz, Reichweite) und Leitstellen-Nachrichten
const gTel = group(radioBox, 'Funknetz und Bluetooth');
sw(gTel, 'Funknetz verfügbar (Mobilfunk/WLAN)', (s) => s.comms?.network ?? true, (v) => ({ t: 'links', p: { network: v } }), (v) => `Funknetz ${v ? 'verfügbar' : 'ausgefallen'}`);
sw(gTel, 'Bluetooth-Geräte in Reichweite', (s) => s.comms?.btRange ?? true, (v) => ({ t: 'links', p: { btRange: v } }), (v) => `Bluetooth-Geräte ${v ? 'in Reichweite' : 'außer Reichweite'}`);
const telState = h('p', { class: 'hint keep' });
gTel.appendChild(telState);
const TM: Record<string, string> = { none: 'nicht verbunden', connecting: 'Verbindungsaufbau …', connected: 'verbunden', failed: 'fehlgeschlagen', disconnected: 'vom Anwender getrennt' };
refreshers.push(() => {
  const c = snap?.comms;
  setText(telState, !c || !online() ? '' : `Telemetrie: ${TM[c.tm] ?? c.tm} · Bluetooth: ${c.btLinks.join(', ') || 'keine Verbindung'}${c.offline ? ' · Offline-Modus am Monitor aktiv' : ''}${c.rekgTx ? ` · R-EKG ${c.rekgTx.nr}: ${c.rekgTx.state === 'ok' ? 'übertragen' : c.rekgTx.state === 'running' ? 'wird gesendet' : 'fehlgeschlagen'}` : ''}`);
});
const gWeb = group(messageBox, 'webMessage an den Monitor');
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
const webSend = btn('webMessage senden', 'key hot', () => {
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
// Ausdrucke: jeder abgerissene Ausdruck des Geräts als Dokument (ansehen, herunterladen) – im Journal, Filter „Drucke“
const docCache = new Map<string, HTMLElement>();
let docKey = '';
refreshers.push(() => {
  if (filter === 'docs' && journalBox.isConnected) seenDocs();
  const n = docs.filter((d) => d.at > docsSeenAt).length;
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
function openDoc(d: PrintDoc) {
  const t = new Date(d.at);
  const save = btn('Herunterladen (PDF)', 'key hot', async () => {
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

hooks.frame = showFrame;
