import { ALARM_LED, ControlId, InputSource, Simulator } from '@resqsim/sim-core';
import { applyCommand, Command, connect, snapshot, tickTrend } from '@resqsim/web-shared/control';
import { buildPanel } from './panel';
import { FONTS } from './assets/fonts';
import { AudioEngine } from './audio';
import { buildFront, FRONT_ASPECT, frontGeometryMm, MM_PER_U, PRINTER, setLights, setWheelAngle } from './front';
import { PrinterView } from './printout';
import { ScreenRenderer } from './render';
import { startMirror } from './mirror';
import { IdentifyMsg, showIdentify } from '@resqsim/web-shared/identify';
import { keepScreenAwake } from '@resqsim/web-shared/wake';
import { blockZoom, fullscreenOnTouch } from '@resqsim/web-shared/fullscreen';
import { FlashMsg, runFlash } from './flash';
import { every } from './ticker';

const sim = new Simulator();
const dev = sim.device;
const audio = new AudioEngine();
const now = () => performance.now();

const svg = document.getElementById('front') as unknown as SVGSVGElement;
const screen = document.getElementById('screen') as HTMLCanvasElement;
const renderer = new ScreenRenderer(screen, () => dev);
const qs = new URLSearchParams(location.search);
let displayOnly = qs.get('variant') === '2';
/** Frontplatte (Farben wie Original) zeigen; ?face=0 = nur Bedienelemente auf Schwarz */
let face = qs.get('face') !== '0';
const labels: 'en' | 'de' = qs.get('keys') === 'en' ? 'en' : 'de';
/** Maßstabsgetreue Darstellung: ?ppi=<Pixel pro Zoll des Tablets>, z. B. 264 (iPad Pro) */
const ppi = Number(qs.get('ppi')) || 0;
const wrap = document.getElementById('deviceWrap')!;
/** Nur der Monitor, bildschirmfüllend. Testoberfläche zur Entwicklung: ?dev=1 */
const devMode = qs.get('dev') === '1';
if (!devMode) {
  document.body.classList.add('kiosk');
  // iPadOS Safari ignoriert user-scalable=no: Zoom-Gesten (Pinch) auf dem Gerät unterbinden
  blockZoom();
  document.addEventListener('contextmenu', (e) => e.preventDefault());
  // Gerät im Gehäuse: Bildschirm nie abdunkeln (Wake Lock bei https; über http im LAN: iPad „Automatische Sperre: Nie“)
  keepScreenAwake();
  // Vollbild beim ersten Antippen: ohne Statusleiste und Browserleisten (iPad-Safari und Home-Bildschirm-App)
  fullscreenOnTouch();
}
const printer = new PrinterView(wrap, () => dev, screen);

// ───────── Schriften (DejaVu, eingebettet → offline und auf allen Geräten gleich) ─────────
async function loadFonts() {
  for (const f of FONTS) {
    const bin = Uint8Array.from(atob(f.data), (c) => c.charCodeAt(0));
    const face = new FontFace(f.family, bin, { weight: f.weight });
    await face.load();
    (document.fonts as unknown as { add(f: FontFace): void }).add(face);
  }
}

// ───────── Front und Displayposition ─────────
/** Front neu aufbauen (Start, Darstellungsoptionen). Gehaltene Tasten vorher loslassen: ihre Elemente verschwinden,
 *  das pointerup käme nie an und die Taste bliebe im Simulator gedrückt (z. B. SCHOCK). */
/** Breite Anordnung (ohne Logo, Drucker hochgezogen), wenn die Original-Front links und rechts viel Platz ließe:
 *  Tablet quer, Frontplatte sichtbar. Nicht mit Gehäuse (face=0, Ausschnitte passen zur Original-Front) und nicht maßstabsgetreu. */
const wideFits = () => !devMode && face && !displayOnly && !ppi && window.innerWidth / window.innerHeight > (FRONT_ASPECT.full + FRONT_ASPECT.wide) / 2;
let wide = false;
function layout() {
  releaseAll();
  document.body.classList.toggle('face', face && !displayOnly);
  // Statusleiste in der Farbe der Front (Frontplatte bzw. schwarz im Gehäuse)
  document.querySelector('meta[name=theme-color]')?.setAttribute('content', face && !displayOnly ? '#ebebe9' : '#000000');
  wide = wideFits();
  buildFront(svg, { displayOnly, face, labels, wide });
  bindFront();
  place();
}
/** Display, Drucker und Referenzbild an die Front anlegen; bei Größenänderung nur das, ohne Neuaufbau
 *  (iPad: Drehen, Safari-Leiste – eine gerade gehaltene Taste bleibt gültig) */
function place() {
  if (ppi) {
    // 1 mm in CSS-Pixeln = ppi / 25,4 / devicePixelRatio
    const pxPerMm = ppi / 25.4 / (window.devicePixelRatio || 1);
    const vb = svg.viewBox.baseVal;
    svg.style.width = `${vb.width * MM_PER_U * pxPerMm}px`;
    svg.style.height = `${vb.height * MM_PER_U * pxPerMm}px`;
  }
  requestAnimationFrame(() => {
    const sr = (svg.querySelector('#screenRect') as SVGGraphicsElement).getBoundingClientRect();
    const wr = wrap.getBoundingClientRect();
    const r = { left: sr.left - wr.left, top: sr.top - wr.top, width: sr.width, height: sr.height };
    const st = { left: `${r.left}px`, top: `${r.top}px`, width: `${r.width}px`, height: `${r.height}px` };
    renderer.setScale((r.width * (window.devicePixelRatio || 1)) / 640);
    Object.assign(screen.style, st);
    const slot = svg.querySelector('#paperSlot') as SVGGraphicsElement | null;
    if (slot) printer.place(slot.getBoundingClientRect(), r, wr, PRINTER.paperW * MM_PER_U);
    const ov = document.getElementById('refOverlay');
    if (ov) Object.assign(ov.style, st);
  });
}
// Drehen des Tablets: Anordnung wechseln (Neuaufbau), sonst nur neu anlegen
window.addEventListener('resize', () => { if (wideFits() !== wide) layout(); else place(); });
// The display lies over the front as its own element: lay it on again whenever the front changes size or place without
// a window resize – fullscreen sets body[data-fs] (room for Safari's ✕) only after the resize, the screen then sat offset
new ResizeObserver(() => place()).observe(svg);
for (const ev of ['fullscreenchange', 'webkitfullscreenchange']) document.addEventListener(ev, () => place());

/** gedrückte Tasten mit Quelle – zum Loslassen, wenn das Loslassen selbst nicht mehr ankommt */
const held = new Map<ControlId, InputSource>();
function releaseAll() { for (const [c, src] of [...held]) up(c, src); }
// Fensterwechsel (App-Wechsel, Alt+Tab) während eine Taste gehalten wird: keyup/pointerup kommen nie an
window.addEventListener('blur', releaseAll);
document.addEventListener('visibilitychange', () => { if (document.hidden) releaseAll(); });
// iPadOS/Safari: ohne das bricht das System einen langen Fingerdruck (Lupe, Textauswahl, Kontextmenü) nach ca. 0,5 s
// mit pointercancel ab – die Taste galt dann als losgelassen, ein Langdruck (Einsatz, Ereignis, Alarm, Drucken …) war unmöglich.
// Einmal am (bleibenden) SVG registrieren, nicht bei jedem Neuaufbau der Front.
svg.addEventListener('touchstart', (e) => { if ((e.target as Element).closest('.key')) e.preventDefault(); }, { passive: false });
svg.style.touchAction = 'none';
svg.style.setProperty('-webkit-touch-callout', 'none');

const down = (control: ControlId, source: InputSource) => { audio.unlock(); held.set(control, source); sim.feed({ kind: 'down', control, t: now(), source }); };
const up = (control: ControlId, source: InputSource) => { held.delete(control); sim.feed({ kind: 'up', control, t: now(), source }); };
/** Drehrad: 16 Rasten pro Umdrehung (am Originalgerät gezählt) */
const DETENTS = 16;
const DETENT_RAD = (2 * Math.PI) / DETENTS;
let rot = 0;
function rotate(delta: number, source: InputSource) {
  audio.unlock();
  sim.feed({ kind: 'rotate', delta, t: now(), source });
  if (dev.s.power === 'on') audio.click(); // Rastklick (mechanisch, Aufnahme Drehrad)
  rot += delta * (360 / DETENTS); // Mulde springt rastend weiter
  setWheelAngle(svg, rot);
  if (source === 'touch') navigator.vibrate?.(4); // spürbares Einrasten, wo unterstützt
}

function bindFront() {
  svg.querySelectorAll<SVGGElement>('.key').forEach((g) => {
    const c = g.dataset.control as ControlId;
    if (c === 'ENC') return;
    g.addEventListener('pointerdown', (e) => {
      e.preventDefault();
      g.setPointerCapture(e.pointerId);
      g.classList.add('down');
      down(c, e.pointerType === 'touch' ? 'touch' : 'mouse');
    });
    const release = (e: PointerEvent) => {
      if (!g.classList.contains('down')) return;
      g.classList.remove('down');
      up(c, e.pointerType === 'touch' ? 'touch' : 'mouse');
    };
    g.addEventListener('pointerup', release);
    g.addEventListener('pointercancel', release);
  });
  const wheel = svg.querySelector('#wheel') as SVGGElement | null;
  if (!wheel) return;
  let acc = 0;
  wheel.addEventListener('wheel', (e) => {
    e.preventDefault();
    acc += e.deltaY;
    while (Math.abs(acc) >= 60) { const d = Math.sign(acc); acc -= d * 60; rotate(d, 'mouse'); }
  }, { passive: false });
  // Touch/Maus: kreisförmig um den Mittelpunkt ziehen = drehen; Tippen ohne Drehen = drücken
  let lastAng: number | null = null;
  let moved = false;
  const center = () => {
    const r = wheel.getBoundingClientRect();
    return { x: r.left + r.width / 2, y: r.top + r.height / 2 };
  };
  wheel.addEventListener('pointerdown', (e) => {
    e.preventDefault();
    wheel.setPointerCapture(e.pointerId);
    wheel.classList.add('down');
    const c = center();
    lastAng = Math.atan2(e.clientY - c.y, e.clientX - c.x);
    moved = false;
  });
  wheel.addEventListener('pointermove', (e) => {
    if (lastAng === null) return;
    const c = center();
    const a = Math.atan2(e.clientY - c.y, e.clientX - c.x);
    let da = a - lastAng;
    if (da > Math.PI) da -= 2 * Math.PI;
    if (da < -Math.PI) da += 2 * Math.PI;
    // je volle Raste (22,5°) ein Schritt; Rest bleibt für die nächste Raste erhalten
    while (Math.abs(da) >= DETENT_RAD) {
      const dir = Math.sign(da);
      rotate(dir, e.pointerType === 'touch' ? 'touch' : 'mouse');
      lastAng += dir * DETENT_RAD;
      da -= dir * DETENT_RAD;
      moved = true;
    }
  });
  wheel.addEventListener('pointerup', (e) => {
    if (!moved && lastAng !== null) {
      const src: InputSource = e.pointerType === 'touch' ? 'touch' : 'mouse';
      down('ENC', src);
      up('ENC', src);
    }
    lastAng = null;
    wheel.classList.remove('down');
  });
  wheel.addEventListener('pointercancel', () => { lastAng = null; wheel.classList.remove('down'); });
}

// ───────── Tastatur (Entwicklung) ─────────
const KEYMAP: Record<string, ControlId> = {
  o: 'POWER', x: 'ALARM', v: 'EVENT', a: 'AED', n: 'ANALYSE', u: 'MANUAL', l: 'CHARGE', s: 'SHOCK',
  m: 'MONITOR', p: 'PACER', e: 'EINSATZ', d: 'PRINT', backspace: 'BACK', h: 'HOME', escape: 'HOME', enter: 'ENC', ' ': 'ENC',
  '1': 'SK1', '2': 'SK2', '3': 'SK3', '4': 'SK4', '5': 'SK5', '6': 'SK6', '7': 'SK7',
};
window.addEventListener('keydown', (e) => {
  const tag = (e.target as HTMLElement).tagName;
  if (tag === 'INPUT' || tag === 'SELECT') return;
  const k = e.key.toLowerCase();
  if (k === 'arrowright' || k === 'arrowdown') { e.preventDefault(); return rotate(1, 'keyboard'); }
  if (k === 'arrowleft' || k === 'arrowup') { e.preventDefault(); return rotate(-1, 'keyboard'); }
  const c = KEYMAP[k];
  if (c) { e.preventDefault(); down(c, 'keyboard'); }
});
window.addEventListener('keyup', (e) => {
  const c = KEYMAP[e.key.toLowerCase()];
  if (c) up(c, 'keyboard');
});

// ───────── Netzwerk-Instruktor; Testoberfläche nur für die Entwicklung (?dev=1) ─────────
const localApi = {
  get: () => snapshot(dev),
  send: (c: Command) => { applyCommand(dev, c, now()); refreshPanel(); },
};
let refreshPanel = () => {};
let netStatus = (_text: string) => {};
const logLines: ((e: { t: number; type: string; data?: Record<string, unknown> }) => void)[] = [];

function buildDevTools() {
  const devEl = document.createElement('aside');
  devEl.id = 'dev';
  devEl.innerHTML = '<h2>Instruktor- / Testoberfläche</h2><p class="note">Nur für die Entwicklung (?dev=1). Steuert den simulierten Patienten, Sensoren und Module.</p>';
  document.body.appendChild(devEl);
  const panel = buildPanel(devEl, localApi);
  refreshPanel = () => panel.refresh();
  const { section, h } = panel;

  const loc = section('Darstellung / Ton', false);
  const addChk = (label: string, get: () => boolean, set: (v: boolean) => void) => {
    const inp = h('input', { type: 'checkbox' }) as HTMLInputElement;
    inp.checked = get();
    inp.addEventListener('change', () => set(inp.checked));
    loc.appendChild(h('label', { class: 'chk' }, inp, label));
  };
  addChk('Ton an', () => audio.enabled, (v) => { audio.enabled = v; });
  addChk('Variante 2 – nur Display', () => displayOnly, (v) => { displayOnly = v; layout(); });
  addChk('Frontplatte zeigen (ohne 3D-Gehäuse)', () => face, (v) => { face = v; layout(); });
  const geoBtn = h('button', {}, 'Front-Maße (mm) als JSON');
  geoBtn.addEventListener('click', () => {
    const blob = new Blob([JSON.stringify(frontGeometryMm(), null, 2)], { type: 'application/json' });
    (h('a', { download: 'c3sim-front-geometrie-mm.json', href: URL.createObjectURL(blob) }) as HTMLAnchorElement).click();
  });
  loc.appendChild(geoBtn);

  const ref = section('Referenzvergleich', false);
  ref.appendChild(h('p', { class: 'note' }, 'Original-Screenshot (640×480, z. B. aus reference/gan-screenshots) halbtransparent über das Display legen.'));
  const file = h('input', { type: 'file', accept: 'image/*' }) as HTMLInputElement;
  const overlayImg = h('img', { id: 'refOverlay' }) as HTMLImageElement;
  wrap.appendChild(overlayImg);
  file.addEventListener('change', () => { const f = file.files?.[0]; if (f) overlayImg.src = URL.createObjectURL(f); });
  ref.appendChild(file);
  const op = h('input', { type: 'range', min: '0', max: '1', step: '0.05', value: '0.5' }) as HTMLInputElement;
  op.addEventListener('input', () => { overlayImg.style.opacity = op.value; });
  ref.appendChild(h('label', {}, h('span', {}, 'Deckkraft'), op));
  const saveBtn = h('button', {}, 'Display als PNG speichern');
  saveBtn.addEventListener('click', () => (h('a', { download: `c3sim-${Date.now()}.png`, href: screen.toDataURL('image/png') }) as HTMLAnchorElement).click());
  ref.appendChild(saveBtn);

  const keys = section('Tastatur', false);
  keys.appendChild(h('table', {}, ...[['O', 'Ein/Aus (≥ 8 s Notaus)'], ['A / N', 'AED / Analyse'], ['U / L / S', 'Manuell / Laden / Schock (halten)'], ['M / P', 'Monitor (lang: Farben) / Pacer'], ['X / V', 'Alarm (lang: Alarm AUS) / Ereignis (lang: Liste)'], ['E / D', 'Einsatz (lang: Übersicht) / Drucken (lang: Screenshot)'], ['← → / Mausrad', 'Drehrad drehen'], ['Enter / Leertaste', 'Drehrad drücken'], ['Backspace / H', 'Zurück / Home (lang: Sperre)'], ['1 … 7', 'Softkeys']].map(([k, d]) => h('tr', {}, h('td', {}, h('kbd', {}, k)), h('td', {}, d)))));

  const net = section('Instruktor per Handy', false);
  const netState = h('p', { class: 'note' }, location.protocol === 'file:' ? 'Nur verfügbar, wenn die Seite über „npm run dev“ geöffnet wird.' : 'Verbinde …');
  net.appendChild(netState);
  net.appendChild(h('p', {}, 'Auf dem Handy (gleiches WLAN) öffnen: ', h('b', {}, `${location.protocol}//${location.hostname === 'localhost' ? '<IP dieses PCs>' : location.hostname}:${location.port}/instructor.html`)));
  netStatus = (text) => { netState.textContent = text; };

  const prn = section('Virtueller Drucker', false);
  const prnList = h('div', { class: 'log' });
  prn.appendChild(prnList);
  const logSec = section('Ereignisprotokoll', false);
  const logEl = h('div', { class: 'log' });
  logSec.appendChild(logEl);
  logLines.push((e) => {
    logEl.prepend(h('div', {}, `${(e.t / 1000).toFixed(1).padStart(7)}s  ${e.type}${e.data ? ' ' + JSON.stringify(e.data) : ''}`));
    while (logEl.childElementCount > 300) logEl.lastElementChild!.remove();
    if (e.type === 'print') prnList.prepend(h('div', {}, `${new Date().toLocaleTimeString()}  ${String(e.data?.kind)}  ${String(e.data?.detail ?? '')}`));
  });
}
if (devMode) buildDevTools();

dev.log.onEvent((e) => {
  if (e.type === 'print') printer.add(String(e.data?.kind), String(e.data?.detail ?? ''), e.t);
  if (e.type === 'print.stop' && e.data?.reason === 'user') printer.abort(e.t);
  for (const f of logLines) f(e);
});

// Netzwerk: Befehle vom Instruktor annehmen, Zustand regelmäßig melden
/** Bildschirmspiegel für die Instruktor-Ansicht „Monitor“: nur solange angefordert (spart Bandbreite) */
let mirrorUntil = 0;
const MIRROR_MS = 66;
const mirrorCanvas = document.createElement('canvas');
mirrorCanvas.width = 480;
mirrorCanvas.height = 360;
/** Kennung dieser Geräteseite: je Tab, übersteht Neuladen (der Instruktor bleibt beim selben Gerät) */
const DEV_ID = (() => {
  const mk = () => Math.random().toString(36).slice(2, 8);
  try {
    let id = sessionStorage.getItem('resqsim.devId');
    if (!id) { id = mk(); sessionStorage.setItem('resqsim.devId', id); }
    return id;
  } catch { return mk(); }
})();
const link = connect('device', (m) => {
  const msg = m as { cmd?: Command; to?: string; peers?: number; identify?: IdentifyMsg; flash?: FlashMsg };
  // Abgleich aus der Zentrale: schwarz/weiß blinken (Display und Spiegelbild), die Kamera filmt es
  if (msg.flash) runFlash(msg.flash);
  // „Identifizieren“ aus der Zentrale: kurz aufleuchten, damit man das iPad im Raum findet
  if (msg.identify) showIdentify(msg.identify);
  // Befehle an ein anderes Gerät (mehrere Geräteseiten am selben Server) nicht ausführen
  if (msg.cmd && typeof msg.cmd === 'object' && (!msg.to || msg.to === DEV_ID)) {
    if (msg.cmd.t === 'mirror') { mirrorUntil = now() + 5000; mirrorCredit = true; }
    else { try { applyCommand(dev, msg.cmd, now()); } catch (err) { console.warn('Instruktor-Befehl verworfen', msg.cmd, err); } }
    refreshPanel();
  }
  if (typeof msg.peers === 'number') netStatus(`Verbunden · ${msg.peers} Instruktor-Gerät(e)`);
}, (ok) => netStatus(ok ? 'Verbunden · warte auf Instruktor' : 'Kein Relay erreichbar (npm run dev?)'));
// every statt setInterval: läuft auch im Hintergrund-Tab im vollen Takt weiter (Instruktor, Publikum)
every(500, () => { link.send({ snapshot: { ...snapshot(dev), dev: DEV_ID } }); refreshPanel(); });
/**
 * Spiegelbild für die Monitoransicht des Instruktors, solange angefordert (Takt über `frame`/`tick`).
 * Bild für Bild: das nächste erst, wenn ein Instruktor das letzte angezeigt hat (Anforderung `mirror`), höchstens
 * 15 Bilder/s – so passt sich die Bildrate der Leitung an und nichts staut sich (früher fest 4 Bilder/s, im WLAN
 * mit wachsender Verzögerung). Ohne Rückmeldung (verlorene Nachricht) spätestens nach 1 s ein neues Bild.
 */
let lastMirror = 0;
let mirrorCredit = false;
function mirrorTick() {
  const t = now();
  if (t > mirrorUntil || dev.s.power === 'off' || !screen.width) return;
  if (t - lastMirror < (mirrorCredit ? MIRROR_MS : 1000)) return;
  if (link.buffered() > 256 * 1024) return; // Leitung hängt: Bild auslassen statt Verzögerung aufzubauen
  lastMirror = t;
  mirrorCredit = false;
  const x = mirrorCanvas.getContext('2d')!;
  x.drawImage(screen, 0, 0, mirrorCanvas.width, mirrorCanvas.height);
  link.send({ screen: mirrorCanvas.toDataURL('image/jpeg', 0.7), dev: DEV_ID });
}
// Ausdrucke als Dokumente an die Instruktor-Geräte
printer.onDocument = (doc) => { link.send({ printout: doc, dev: DEV_ID }); };

// ───────── Hauptschleife ─────────
/** Hauptschleife: ein Fehler in einem einzelnen Frame darf die Simulation nicht dauerhaft anhalten */
let frameErrors = 0;
let lastFrame = 0;
function step() {
  try {
    frameBody();
  } catch (err) {
    if (frameErrors++ < 5) console.error('Frame-Fehler', err);
  }
}
function frame() {
  lastFrame = now();
  step();
  mirrorTick();
  requestAnimationFrame(frame);
}
/**
 * Hintergrund-Tab / verdecktes Fenster: requestAnimationFrame ruht, die Simulation (Alarme, Töne, Spiegelbild für
 * Instruktor und Hub) muss aber weiterlaufen. Der Worker-Takt (every) wird – anders als Timer der Seite – nicht
 * gedrosselt; mit 30 Bildern/s bleibt auch die Monitor-Spiegelung zum Hub flüssig. Solange requestAnimationFrame
 * läuft, rechnet tick nicht mit.
 */
let started = false;
function tick() {
  if (!started) return;
  if (now() - lastFrame > 250) step();
  mirrorTick();
}
every(1000 / 30, tick);

function frameBody() {
  const t = now();
  sim.tick(t);
  tickTrend(dev, t);
  for (const c of dev.cues.splice(0)) audio.play(c);
  audio.sync({
    ready: dev.s.power === 'on' && dev.s.defi.phase === 'ready',
    charging: dev.s.power === 'on' && dev.isCharging() && !!dev.cfg.get(dev.s.mode === 'aed' ? 'Defi.Einstellungen.chargeToneAed' : 'Defi.Einstellungen.chargeToneMan'),
    pumping: dev.s.power === 'on' && dev.monitor.nibd.phase === 'inflating',
    pumpLevel: dev.monitor.nibd.initial > 0 ? dev.monitor.nibd.cuff / dev.monitor.nibd.initial : 0,
    printing: dev.s.power !== 'off' && printer.feeding(),
  });
  renderer.draw(t);
  printer.tick(t);
  dev.printerBusy = printer.busy();
  // Drehrad-Alarmleuchte und Status-LED (GAN S. 30, Tab. A-12)
  const top = dev.alarms.topActive();
  let led = 'none';
  if (top && dev.s.power === 'on') {
    const l = ALARM_LED[top.priority];
    led = t % l.periodMs < l.onMs ? l.color : 'none';
  }
  setLights(svg, {
    wheel: led === 'none' ? null : led,
    state: dev.s.power !== 'off' ? 'green' : null,
    mains: dev.s.modules.mains ? 'green' : null,
  });
}

(window as unknown as { __sim: Simulator }).__sim = sim; // für automatisierte Tests
(window as unknown as { __printer: PrinterView }).__printer = printer; // für automatisierte Tests (Ausdrucke)
/**
 * Für die Bildvergleichs-Suite (e2e/suites/screens.mjs): Gerätebild eines festen Ablaufs, unabhängig von Wanduhr und
 * Bildrate. Eigener Simulator auf einer eigenen Canvas; Simulationszeit, performance.now() und Uhrzeit stehen fest
 * (1. Jänner 2026, 10:00:00 + t), gezeichnet wird alle 1000/30 ms wie im Betrieb. Liefert ein PNG (Data-URL, 640 × 480).
 */
type StillStep = [number, string | ((s: Simulator) => void)];
(window as unknown as { __still: (steps: StillStep[], endMs: number) => string }).__still = (steps, endMs) => {
  const s2 = new Simulator();
  const cv = document.createElement('canvas');
  const r2 = new ScreenRenderer(cv, () => s2.device);
  const epoch = new Date(2026, 0, 1, 10, 0, 0).getTime();
  const RealDate = Date, realPerf = performance.now.bind(performance);
  let cur = 0;
  class FixedDate extends RealDate {
    constructor(...a: unknown[]) { if (a.length) super(...(a as [number])); else super(epoch + cur); }
    static override now() { return epoch + cur; }
  }
  (globalThis as unknown as { Date: DateConstructor }).Date = FixedDate as unknown as DateConstructor;
  performance.now = () => cur;
  try {
    const todo = [...steps].sort((a, b) => a[0] - b[0]);
    for (cur = 0; cur <= endMs; cur += 1000 / 30) {
      while (todo.length && todo[0][0] <= cur) {
        const [at, what] = todo.shift()!;
        if (typeof what === 'function') what(s2);
        else { s2.feed({ kind: 'down', control: what as ControlId, t: at, source: 'test' }); s2.feed({ kind: 'up', control: what as ControlId, t: at + 120, source: 'test' }); }
      }
      s2.tick(cur);
      r2.draw(cur);
    }
    return cv.toDataURL('image/png');
  } finally {
    (globalThis as unknown as { Date: DateConstructor }).Date = RealDate;
    performance.now = realPerf;
  }
};
loadFonts().finally(() => {
  layout();
  started = true;
  requestAnimationFrame(frame);
  void startMirror(screen, audio); // Display für Publikum und Aufnahme an den Hub senden
});
