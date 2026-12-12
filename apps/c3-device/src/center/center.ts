/**
 * Zentrale (center.html): das Training aufbauen – danach läuft alles über die Instruktor-Ansicht.
 *  - Startklar-Check: hakt sich selbst ab und nennt den nächsten Schritt
 *  - Geräte verbinden: Monitor, Instruktor, Publikum mit Live-Status und QR-Code (WLAN oder Internet, Beamer-Vollbild)
 *  - Kameras (Standbilder) und Mikrofone (Live-Pegel) einrichten
 *  - Kopfzeile: Aufbau-Profile und Systemzustand (Klick: System & Diagnose)
 * Jede Information steht genau einmal da.
 */
import '../av/av.css';
import '../av/panel.css';
import './center.css';
import logoUrl from '../assets/resqsim-logo.png';
import { h } from '../av/dom';
import { connectHub, getInfo, getSystem, HubState, SystemInfo } from '../av/hub';
import { buildConnect } from './connect';
import { openDiagnose } from './diagnose';
import { buildMics } from './mics';
import { listProfiles, openProfiles } from './profiles';
import { buildRails } from './rails';
import { buildReady } from './ready';
import { buildSources } from './sources';

const main = document.getElementById('main')!;
const sysBtn = document.getElementById('sys') as HTMLButtonElement;
const profBtn = document.getElementById('prof') as HTMLButtonElement;

let sys: SystemInfo | null = null;
let hubUp = false;

// ───────── Kopfzeile: Systemzustand (Klick: System & Diagnose) ─────────
type Level = 'ok' | 'wait' | 'bad';
function problems(s: SystemInfo | null): { level: Level; text: string }[] {
  if (!hubUp) return [{ level: 'bad', text: 'Hub getrennt – verbinde neu …' }];
  if (!s) return [{ level: 'wait', text: 'prüfe …' }];
  const out: { level: Level; text: string }[] = [];
  if (!s.media.available) out.push({ level: 'bad', text: 'Medienserver fehlt' });
  else if (!s.media.running) out.push({ level: 'wait', text: 'Medienserver startet …' });
  if (!s.tools.ffmpeg) out.push({ level: 'bad', text: 'ffmpeg fehlt' });
  return out;
}

let headSig = '';
function renderHeader() {
  const p = problems(sys);
  const name = sys?.profile?.name;
  // nur bei Änderung neu zeichnen: ein Klick, der gerade läuft, ginge sonst verloren
  const sig = JSON.stringify([p, name]);
  if (sig === headSig) return;
  headSig = sig;
  const level: Level = p.some((x) => x.level === 'bad') ? 'bad' : p.length ? 'wait' : 'ok';
  const text = p.length ? p[0].text + (p.length > 1 ? ` (+${p.length - 1})` : '') : 'System bereit';
  sysBtn.replaceChildren(h('i', { class: `dot ${level}` }), h('span', {}, text), h('span', { class: 'chev', 'aria-hidden': 'true' }, '▾'));
  sysBtn.className = `sys lv-${level}`;
  sysBtn.title = 'System & Diagnose: Netzwerk-Check, Ereignisse, Diagnosepaket';
  profBtn.replaceChildren('Profil: ', h('b', {}, name ?? 'keins'), h('span', { class: 'chev', 'aria-hidden': 'true' }, '▾'));
  profBtn.title = 'Aufbau-Profile: gespeicherten Aufbau laden oder den aktuellen speichern';
}

sysBtn.addEventListener('click', () => openDiagnose(() => sys, () => hubUp));
const showProfiles = () => void openProfiles({
  current: sys?.profile?.name ?? null,
  hasSetup: !!sys?.cameras.length,
  onChange: () => { void refreshSystem(); void refreshProfiles(); },
});
profBtn.addEventListener('click', showProfiles);

// ───────── Aufbau: Startklar-Leiste, links Geräte verbinden, rechts Kameras und Mikrofone ─────────
const ready = buildReady();
const connect = buildConnect();
const sources = buildSources(showProfiles);
sources.setRefresh(refreshSystem);
const mics = buildMics();
main.append(ready.el, connect.el, h('div', { class: 'col' }, sources.el, mics.el));
const rails = buildRails();
// Logo als Signatur unten in der Mitte: bei kurzem Inhalt am unteren Bildschirmrand, sonst nach dem letzten Bereich
const brand = h('footer', { class: 'brand' }, h('img', { src: logoUrl, alt: 'MJ_RESQSIM' }));
document.body.append(brand, ...rails.els);

async function refreshProfiles() {
  const list = await listProfiles().catch(() => []);
  sources.setProfileCount(list.length);
}

async function refreshSystem() {
  try {
    sys = await getSystem();
  } catch { return; }
  sources.update(sys);
  connect.setSystem(sys);
  ready.update(sys, hubUp);
  rails.setReady(ready.el.classList.contains('ready'));
  renderHeader();
}

function applyHub(s: HubState) {
  mics.update(s);
  connect.update(s);
}

async function start() {
  renderHeader();
  const info = await getInfo().catch(() => null);
  connect.setInfo(info);
  if (info) applyHub(info);
  connectHub(applyHub, (ok) => {
    hubUp = ok;
    renderHeader();
    if (sys) ready.update(sys, hubUp);
    if (ok) void refreshSystem();
  }, 'center');
  await Promise.all([refreshSystem(), refreshProfiles()]);
  setInterval(() => { if (!document.hidden) void refreshSystem(); }, 2000);
}
void start();
