/**
 * Zentrale (center.html): das Training aufbauen – danach läuft alles über die Instruktor-Ansicht.
 *  - Startklar-Leiste: hakt sich selbst ab, nennt den nächsten Schritt, alle Schritte zum Antippen
 *  - Lageplan (plan.ts): jede Komponente an ihrer Stelle im Aufbau, Leitungen zum Hub; Klick öffnet daneben ihren Bereich:
 *    Geräte verbinden (Monitor, Instruktor, Publikum, öffentlicher Zugang), Kameras, Mikrofone, Netzwerk, Hub, Aufnahme, Patient
 *  - Kopfzeile: Aufbau-Profile und Systemzustand (Klick: System & Diagnose)
 * Jede Information steht genau einmal da.
 */
import '@resqsim/web-shared/av.css';
import './panel.css';
import './center.css';
import logoUrl from '@resqsim/web-shared/assets/resqsim-logo.webp';
import { h } from '@resqsim/web-shared/dom';
import { connectHub, getInfo, getSystem, HubState, SystemInfo } from '@resqsim/web-shared/hub';
import { buildConnect } from './connect';
import { openDiagnose } from './diagnose';
import { buildMics } from './mics';
import { buildNetwork } from './network';
import { listProfiles, openProfiles } from './profiles';
import { onAckChange } from './acks';
import { buildPlanView } from './plan';
import { buildRails } from './rails';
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

/** Strich-Symbol (24er-Raster) für die Kopfzeile; Farbe und Strich kommen aus center.css */
function icon(size: number, ...paths: string[]): SVGSVGElement {
  const NS = 'http://www.w3.org/2000/svg';
  const svg = document.createElementNS(NS, 'svg');
  for (const [k, v] of [['width', size], ['height', size], ['viewBox', '0 0 24 24'], ['aria-hidden', 'true']]) svg.setAttribute(String(k), String(v));
  for (const d of paths) { const p = document.createElementNS(NS, 'path'); p.setAttribute('d', d); svg.append(p); }
  return svg;
}
function chevron() { const s = icon(14, 'm6 9 6 6 6-6'); s.classList.add('chev'); return s; }

let headSig = '';
function renderHeader() {
  const p = problems(sys);
  const name = sys?.profile?.name;
  // nur bei Änderung neu zeichnen: ein Klick, der gerade läuft, ginge sonst verloren
  const sig = JSON.stringify([p, name]);
  if (sig === headSig) return;
  headSig = sig;
  const level: Level = p.some((x) => x.level === 'bad') ? 'bad' : p.length ? 'wait' : 'ok';
  const more = p.length > 1 ? h('span', { class: 'n', 'aria-label': `und ${p.length - 1} weitere` }, `+${p.length - 1}`) : null;
  sysBtn.replaceChildren(h('i', { class: 'dot' }), h('span', { class: 'txt' }, p.length ? p[0].text : 'System bereit'), ...(more ? [more] : []), chevron());
  sysBtn.className = `sys lv-${level}`;
  sysBtn.title = 'System & Diagnose: Netzwerk-Check, Ereignisse, Diagnosepaket';
  profBtn.replaceChildren(icon(16, 'M12 3 3 8l9 5 9-5-9-5z', 'm3 13 9 5 9-5'), h('span', { class: 'lbl' }, 'Profil'), h('b', {}, name ?? 'keins'), chevron());
  profBtn.title = 'Aufbau-Profile: gespeicherten Aufbau laden oder den aktuellen speichern';
}

sysBtn.addEventListener('click', () => openDiagnose(() => sys, () => hubUp));
const showProfiles = () => void openProfiles({
  current: sys?.profile?.name ?? null,
  hasSetup: !!sys?.cameras.length,
  onChange: () => { void refreshSystem(); void refreshProfiles(); },
});
profBtn.addEventListener('click', showProfiles);

// ───────── Aufbau: Startklar-Leiste, Lageplan, daneben der Bereich der gewählten Komponente ─────────
const connect = buildConnect();
const sources = buildSources(showProfiles);
sources.setRefresh(refreshSystem);
const mics = buildMics(() => plan.pick('pi'));
const net = buildNetwork();
const plan = buildPlanView({ connect, sources, mics, net, onDiagnose: () => openDiagnose(() => sys, () => hubUp), onProfiles: showProfiles });
main.append(plan.strip, plan.el);
onAckChange(() => {
  if (!sys) return;
  net.update(sys);
  mics.setSystem(sys);
  plan.update(sys, hubUp);
  rails.setReady(plan.ready);
});
const rails = buildRails();
// Logo als Signatur unten in der Mitte: bei kurzem Inhalt am unteren Bildschirmrand, sonst nach dem letzten Bereich
const brand = h('footer', { class: 'brand' }, h('img', { src: logoUrl, alt: 'MJ_RESQSIM' }));
document.body.append(brand, ...rails.els);
// EKG-Linie der Ränder auf Höhe des dunklen Kopfs im Detailbereich
const alignRails = () => {
  const head = plan.head();
  if (!head) return;
  const y = head.getBoundingClientRect().top + window.scrollY + head.offsetHeight / 2;
  document.documentElement.style.setProperty('--ecg-top', `${Math.round(y - 60 - 70)}px`); // Rand beginnt unter der Kopfzeile; Grundlinie bei 70
};
new ResizeObserver(alignRails).observe(main);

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
  net.update(sys);
  mics.setSystem(sys);
  plan.update(sys, hubUp);
  rails.setReady(plan.ready);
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
    plan.update(sys, hubUp);
    rails.setReady(plan.ready);
    if (ok) void refreshSystem();
  }, 'center');
  await Promise.all([refreshSystem(), refreshProfiles()]);
  setInterval(() => { if (!document.hidden) void refreshSystem(); }, 2000);
}
void start();
