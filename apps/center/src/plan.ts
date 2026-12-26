/**
 * Zentrale · Lageplan: der ganze Aufbau als Plan, wie er verbunden ist: links Trainingsraum, Router (Balken) und Instruktion & Publikum, rechts
 * die Zentrale (dieser Laptop) mit Hub und Aufnahme. Jede Leitung führt zum Router, USB-Geräte direkt zum Laptop; daneben der Detailbereich der gewählten Komponente mit dem bestehenden Bereich
 * (Geräte verbinden, Kameras, Mikrofone, Netzwerk) bzw. Hub, Aufnahme und Patienten-Vorbereitung.
 * Darüber die Startklar-Leiste: Stand, nächster Schritt, alle Schritte zum Antippen. Der nächste offene Schritt pulsiert im Plan.
 * Zustände kommen aus planModel.ts. Gezeichnet wird in festen Maßen (992 × 648) und als Ganzes auf die Breite skaliert;
 * neu geschrieben wird nur, was sich geändert hat (kein Flackern, ein laufender Klick geht nicht verloren).
 */
import { btn, h } from '@resqsim/web-shared/dom';
import piLogo from './assets/raspberry_pi.webp';
import type { SystemInfo } from '@resqsim/web-shared/hub';
import { type FoldPref, ledOnly, stripFolded, Level, NodeId, Plan, PATIENT_CHECKS, PlanNode, buildPlan } from './planModel';
import { acked, setAck } from './acks';
import { factItems, setStats, symbolKey } from './ui';

const W = 992, H = 648;
const NS = 'http://www.w3.org/2000/svg';

type Shape = 'col' | 'row' | 'rail';
interface Spec { x: number; y: number; w: number; h: number; shape: Shape; title: string; group: string; step: string; color: string; icon: string; dark?: boolean; stack?: boolean }
const SPECS: Record<NodeId, Spec> = {
  patient: { x: 16, y: 80, w: 128, h: 148, shape: 'col', title: 'Patient', group: 'Trainingsraum', step: 'Patient', color: '#5a6168',
    icon: '<circle cx="12" cy="7" r="4"/><path d="M4 21a8 8 0 0 1 16 0"/>' },
  monitor: { x: 154, y: 80, w: 128, h: 148, shape: 'col', title: 'Monitor', group: 'Trainingsraum', step: 'Monitor', color: '#d6283a',
    icon: '<rect x="2" y="4" width="20" height="15" rx="2"/><path d="M5 12h3l2-4 3 8 2-4h4"/>' },
  cams: { x: 292, y: 80, w: 128, h: 148, shape: 'col', title: 'Kameras', group: 'Trainingsraum', step: 'Kameras', color: '#2f6fd6', stack: true,
    icon: '<rect x="2" y="6" width="13" height="12" rx="2"/><path d="M15 10l6-3v10l-6-3"/>' },
  mics: { x: 450, y: 80, w: 148, h: 148, shape: 'col', title: 'Funkmikrofone', group: 'Trainingsraum', step: 'Mikrofone', color: '#7a4fc9', stack: true,
    icon: '<rect x="9" y="2" width="6" height="12" rx="3"/><path d="M5 10a7 7 0 0 0 14 0M12 17v4M8 21h8"/>' },
  speaker: { x: 620, y: 80, w: 148, h: 148, shape: 'col', title: 'Lautsprecher', group: 'Trainingsraum', step: 'Lautsprecher', color: '#a8327e',
    icon: '<path d="M4 9v6h4l5 4V5L8 9z"/><path d="M16 9a4 4 0 0 1 0 6M18.5 6.5a8 8 0 0 1 0 11"/>' },
  // frame around microphones and speaker, only drawn when a Pi is set up
  pi: { x: 440, y: 34, w: 338, h: 206, shape: 'row', title: 'Raspberry Pi', group: 'Trainingsraum', step: 'Raspberry Pi', color: '#7a4fc9',
    icon: '<rect x="5" y="5" width="14" height="14" rx="2"/><rect x="9.5" y="9.5" width="5" height="5"/><path d="M9 2v3M15 2v3M9 19v3M15 19v3M2 9h3M2 15h3M19 9h3M19 15h3"/>' },
  router: { x: 24, y: 316, w: 706, h: 66, shape: 'rail', title: 'WLAN-Router', group: 'Netz', step: 'Netzwerk', color: '#0f8a8a',
    icon: '<rect x="3" y="14" width="18" height="6" rx="2"/><path d="M7 17h.01M11 17h.01M8.5 10.5a5 5 0 0 1 7 0M5.5 7.5a9.5 9.5 0 0 1 13 0"/>' },
  hub: { x: 812, y: 279, w: 156, h: 140, shape: 'col', title: 'RESQSIM-Hub', group: 'Zentrale · dieser Laptop', step: 'Hub', color: '#ffffff', dark: true,
    icon: '<rect x="3" y="3" width="18" height="7" rx="1.5"/><rect x="3" y="14" width="18" height="7" rx="1.5"/><path d="M7 6.5h.01M7 17.5h.01M11 6.5h6M11 17.5h6"/>' },
  tunnel: { x: 576, y: 462, w: 180, h: 140, shape: 'col', title: 'Internet', group: 'Internet', step: 'Internet', color: '#0f8a8a',
    icon: '<path d="M7 18h10a4 4 0 0 0 .5-8A6 6 0 0 0 6 9.5 4.3 4.3 0 0 0 7 18z"/>' },
  instr: { x: 24, y: 462, w: 180, h: 140, shape: 'col', title: 'Instruktor', group: 'Instruktion & Publikum', step: 'Instruktor', color: '#e07a00',
    icon: '<rect x="3" y="4" width="18" height="16" rx="2"/><path d="M7 9h6M7 13h10M7 17h4"/>' },
  beamer: { x: 300, y: 462, w: 180, h: 140, shape: 'col', title: 'Publikum', group: 'Instruktion & Publikum', step: 'Beamer', color: '#1f7f45',
    icon: '<rect x="2" y="8" width="20" height="9" rx="2"/><circle cx="16" cy="12.5" r="2.5"/><path d="M6 17v2M18 17v2M6 12.5h5"/>' },
  rec: { x: 812, y: 462, w: 156, h: 140, shape: 'col', title: 'Aufnahme', group: 'Zentrale · dieser Laptop', step: 'Aufnahme', color: '#d6283a',
    icon: '<circle cx="12" cy="12" r="9"/><circle cx="12" cy="12" r="3.5" fill="currentColor"/>' },
};
/** Erklärung im Detailbereich: was die Komponente ist und wofür */
const DESC: Record<NodeId, string> = {
  patient: 'Nicht vernetzt, aber Teil des Aufbaus: Puppe herrichten oder den Figuranten einweisen. Rolle, Antworten und Codewort stehen im Szenario unter „Figurant“ (Instruktor-Ansicht).',
  monitor: 'corpuls3-Simulation auf dem iPad im Gehäuse. Sendet sein Bild und seine Töne an den Hub.',
  cams: 'Feste Kameras hängen direkt am Netz; mit PoE kommen Strom und Bild über ein einziges Kabel vom Switch. Möglich ist auch ein Handy bzw. Tablet als zusätzliche Kamera: das Gerät öffnet den Sende-Link aus der Zentrale und schickt Bild und Ton an den Hub – praktisch für einen beweglichen Blickwinkel oder ein Training außer Haus.',
  mics: 'Funkmikrofone: der Empfänger steckt am Raspberry Pi, der den Ton ins Netz schickt, oder direkt am Laptop. Jeder Sender bekommt eine Rolle (z. B. Instruktor, Figurant).',
  speaker: 'Freiwillig: Der Instruktor spricht über seine Sprechtaste, der Lautsprecher am Raspberry Pi spielt es im Trainingsraum ab (Voice of God). Das geht, wenn der Instruktor auf diesem Laptop läuft oder über den öffentlichen Zugang – im lokalen Netz geben Browser das Mikrofon nur über https frei. Einrichtung: scripts/pi/README.md, Abschnitt 4.',
  pi: 'Kleiner Rechner im Trainingsraum: schickt den Ton der Mikrofone ins Netz und spielt Durchsagen am Lautsprecher ab. Die Kameras brauchen ihn nicht, sie hängen selbst am Netz.',
  router: 'Eigenes Netz für alle Geräte: Kameras (über den PoE-Switch), Raspberry Pi, iPad, Instruktor und Beamer erreichen den Laptop nur über den Router. Funktioniert ohne Internet.',
  hub: 'Der Server, der in der Zentrale läuft – auf diesem Laptop, auf dem diese Seite offen ist. Er liefert alle Seiten aus, verbindet Instruktor und Monitor, nimmt Kameras und Mikrofone an, nimmt auf und exportiert. Gesteuert wird er von hier aus.',
  tunnel: 'Freiwillig: öffentlicher Zugang über einen Cloudflare-Tunnel, z. B. für Geräte außerhalb des WLANs oder ein Handy als Kamera über Mobilfunk. Die Adresse ist öffentlich, solange der Tunnel läuft.',
  instr: 'Tablet des Instruktors: Patient steuern, Szenarien, Debriefing. Nach dem Aufbau läuft alles dort.',
  beamer: 'Freiwillig: Bühne für das Plenum – Monitor-Spiegel und Kameras live, im Debriefing die Wiederholung.',
  rec: 'Nimmt Monitorbild, Kameras und Mikrofone auf; Marker aus dem Training landen in der Zeitleiste.',
};
/** Lines as the devices are really connected: everything in the network ends at the router (rail, y 316–382), one line
 *  goes on to the laptop; USB devices run above the cards straight to the laptop. Points in direction of the flow. */
type LineId = NodeId | 'laptop' | 'camsUsb' | 'micsUsb';
const LINES: [LineId, [number, number][]][] = [
  ['monitor', [[218, 228], [218, 316]]],
  ['cams', [[356, 228], [356, 316]]],
  ['mics', [[524, 228], [524, 316]]],
  ['speaker', [[694, 316], [694, 228]]],
  ['laptop', [[730, 349], [812, 349]]],
  ['rec', [[890, 419], [890, 462]]],
  ['instr', [[114, 382], [114, 462]]],
  ['beamer', [[390, 382], [390, 462]]],
  ['tunnel', [[666, 382], [666, 462]]],
  ['camsUsb', [[356, 80], [356, 24], [800, 24]]],
  ['micsUsb', [[590, 80], [590, 14], [800, 14]]],
];
/** lower edge of the cards in the simulation room */
const CARD_BOTTOM = 228;
/** height of the microphone and speaker cards (without subtitle) while the frame shows values: leaves them room */
const PI_CARD_H = 100;
const PATIENT_KEY = 'resqsim.patient';
const SEL_KEY = 'resqsim.plan';
const FOLD_KEY = 'resqsim.strip';

export interface PlanSections {
  connect: { el: HTMLElement; focus(r: 'monitor' | 'instructor' | 'audience' | 'center' | null): void; setScope(s: 'lan' | 'public'): void };
  sources: { el: HTMLElement };
  mics: { el: HTMLElement; show(part: 'mics' | 'speaker' | 'pi'): void };
  net: { el: HTMLElement };
  onDiagnose(): void;
  onProfiles(): void;
}

const statText = (n: PlanNode) => (n.stats ?? []).map((s) => `, ${s.label}: ${s.value}`).join('');
const setText = (el: Element, t: string) => { if (el.textContent !== t) el.textContent = t; };
const setCls = (el: Element, c: string) => { if (el.getAttribute('class') !== c) el.setAttribute('class', c); };
const icon = (paths: string, size: number, color: string) => {
  const s = document.createElementNS(NS, 'svg');
  for (const [k, v] of [['width', size], ['height', size], ['viewBox', '0 0 24 24'], ['aria-hidden', 'true']]) s.setAttribute(String(k), String(v));
  s.innerHTML = paths;
  s.style.color = color;
  return s;
};
const place = (el: HTMLElement, x: number, y: number, w?: number, hh?: number) => {
  el.style.left = `${x}px`; el.style.top = `${y}px`;
  if (w != null) el.style.width = `${w}px`;
  if (hh != null) el.style.height = `${hh}px`;
  return el;
};

export function buildPlanView(sec: PlanSections) {
  // null: nothing selected (saved as ''); first start: monitor
  const saved = localStorage.getItem(SEL_KEY) ?? 'monitor';
  let sel: NodeId | null = saved === '' ? null : saved in SPECS ? saved as NodeId : 'monitor';
  let checks: boolean[] = (() => {
    try { const v = JSON.parse(localStorage.getItem(PATIENT_KEY) ?? '[]'); return PATIENT_CHECKS.map((_, i) => !!v[i]); }
    catch { return PATIENT_CHECKS.map(() => false); }
  })();
  let sys: SystemInfo | null = null;
  let hubUp = false;
  let plan: Plan = buildPlan(null, false, checks);

  // ───────── Startklar-Leiste ─────────
  const ring = h('div', { class: 'ring' });
  const title = h('b');
  const sub = h('span');
  let foldPref: FoldPref = (() => { try { return (JSON.parse(localStorage.getItem(FOLD_KEY) ?? '{}') ?? {}) as FoldPref; } catch { return {}; } })();
  const foldBtn = btn('', () => {
    foldPref = { ...foldPref, [plan.next ? 'open' : 'ready']: !stripFolded(foldPref, !plan.next) };
    localStorage.setItem(FOLD_KEY, JSON.stringify(foldPref));
    render();
  }, 'fold');
  foldBtn.setAttribute('aria-controls', 'planSteps');
  foldBtn.append(icon('<path d="m6 15 6-6 6 6"/>', 20, 'currentColor'));
  const chips = h('ul', { id: 'planSteps', class: 'chips', 'aria-label': 'Schritte' });
  const goNext = btn('Zum nächsten Schritt', () => { if (plan.next) pick(plan.next, true); }, 'btn primary go');
  const goInstr = h('a', { class: 'btn go', href: '/instructor.html', target: '_blank', rel: 'noopener' }, 'Instruktor-Ansicht öffnen');
  const strip = h('section', { id: 'startklar', 'aria-label': 'Startklar' }, h('div', { class: 'head' }, ring, h('div', { class: 'txt', 'aria-live': 'polite' }, title, sub)), goNext, goInstr, foldBtn, chips);

  // ───────── Plan ─────────
  const stage = h('div', { class: 'stage', role: 'group', 'aria-label': 'Lageplan des Aufbaus' });
  const wrap = h('div', { class: 'planwrap' }, stage);
  const LEFT = 788; // width of the bands, right of them the laptop
  for (const [y, hh, cls] of [[0, 272, 'band top'], [288, 122, 'band mid'], [426, H - 426, 'band bottom']] as const) stage.append(place(h('div', { class: cls, 'aria-hidden': 'true' }), 0, y, LEFT, hh));
  stage.append(place(h('div', { class: 'blabel', 'aria-hidden': 'true' }, 'Trainingsraum'), 20, 14),
    place(h('div', { class: 'blabel', 'aria-hidden': 'true' }, 'Netz'), 20, 294),
    place(h('div', { class: 'blabel', 'aria-hidden': 'true' }, 'Instruktion & Publikum'), 20, 618));
  // Zentrale = this laptop, the RESQSIM hub (server) and the recordings are on it
  stage.append(place(h('div', { class: 'zframe', 'aria-hidden': 'true' },
    h('div', { class: 'zhead' }, icon('<rect x="4" y="4" width="16" height="11" rx="1"/><path d="M2 19h20"/>', 52, '#0f1c2b'),
      h('b', {}, 'Zentrale'), h('span', {}, 'dieser Laptop'))), 800, 4, 180, H - 8));
  const svg = document.createElementNS(NS, 'svg');
  for (const [k, v] of [['viewBox', `0 0 ${W} ${H}`], ['width', W], ['height', H], ['class', 'lines'], ['aria-hidden', 'true']]) svg.setAttribute(String(k), String(v));
  // Raspberry Pi: frame behind the lines and cards of the microphones and the speaker, its header carries the state
  const piPill = h('span', { class: 'pill' });
  const piSub = h('span', { class: 'sub' });
  const piBtn = h('button', { type: 'button', class: 'pibox', 'data-node': 'pi', hidden: '' }) as HTMLButtonElement;
  const piStatsEl = h('div', { class: 'stats' });
  piBtn.append(h('img', { src: piLogo, alt: '', class: 'pilogo' }), h('b', {}, SPECS.pi.title), piSub, piPill, piStatsEl);
  piBtn.addEventListener('click', () => pick('pi', true));
  stage.append(place(piBtn, SPECS.pi.x, SPECS.pi.y, SPECS.pi.w, SPECS.pi.h));
  const lineOf = new Map<LineId, SVGPathElement>();
  for (const [id, pts] of LINES) {
    const l = document.createElementNS(NS, 'path');
    l.setAttribute('d', pts.map(([x, y], i) => `${i ? 'L' : 'M'}${x} ${y}`).join(' '));
    l.setAttribute('class', 'ln');
    svg.append(l);
    lineOf.set(id, l);
  }
  stage.append(svg);
  // how the cameras get into the network (the Pi frame says it for microphones and speaker)
  /** Microphones and speaker: from the card, or from the frame while a Pi is drawn around them */
  const path = (pts: [number, number][], start = 0) => pts.map(([x, y], i) => `${i ? 'L' : 'M'}${x} ${start && y === CARD_BOTTOM ? start : y}`).join(' ');
  const camLink = h('span', { class: 'via', hidden: '' });
  const lapLink = h('span', { class: 'via quiet', hidden: '' }), usbLink = h('span', { class: 'via quiet', hidden: '' }, 'USB');
  stage.append(place(camLink, 365, 247, 70), place(lapLink, 739, 320, 52), place(usbLink, 366, 33, 44));

  interface Card { btn: HTMLButtonElement; pill: HTMLElement; sub: HTMLElement; stats: HTMLElement; badge: HTMLElement | null; layers: HTMLElement[] }
  const cards = new Map<NodeId, Card>();
  for (const id of Object.keys(SPECS) as NodeId[]) {
    if (id === 'pi') continue;
    const s = SPECS[id];
    const layers = s.stack ? [12, 6].map((d) => { const l = place(h('div', { class: 'layer', 'aria-hidden': 'true', hidden: '' }), s.x + d, s.y - d, s.w, s.h); stage.append(l); return l; }) : [];
    const pill = h('span', { class: 'pill' });
    const subEl = h('span', { class: 'sub' });
    const stats = h('div', { class: 'stats', hidden: '' });
    const badge = s.stack ? h('span', { class: 'badge', hidden: '' }) : null;
    const b = h('button', { type: 'button', class: `node ${s.shape}${s.dark ? ' dark' : ''}`, 'data-node': id }) as HTMLButtonElement;
    b.append(...(badge ? [badge] : []), icon(s.icon, 34, s.color), h('span', { class: 'txt' }, h('b', {}, s.title), subEl, pill), stats);
    b.addEventListener('click', () => pick(id, true));
    place(b, s.x, s.y, s.w, s.h);
    stage.append(b);
    cards.set(id, { btn: b, pill, sub: subEl, stats, badge, layers });
  }
  stage.append(place(h('div', { class: 'legend', 'aria-hidden': 'true' },
    h('b', {}, 'Leitungen'), h('span', { class: 'k ok' }, 'Daten fließen'), h('span', { class: 'k todo' }, 'noch offen'), h('span', { class: 'k off' }, 'nicht genutzt'),
    h('span', { class: 'k warn' }, 'teilweise'), h('span', { class: 'k bad' }, 'Störung')), 244, 616, 536));

  // Auf die verfügbare Breite skalieren (nie größer als gezeichnet)
  const fit = () => {
    const k = Math.min(1, wrap.clientWidth / W) || 1;
    stage.style.transform = `scale(${k})`;
    wrap.style.height = `${Math.round(H * k)}px`;
  };
  new ResizeObserver(fit).observe(wrap);

  // ───────── Detailbereich ─────────
  const dGroup = h('small');
  const dPill = h('span', { class: 'pill' });
  const dTitle = h('h3');
  const dTodoText = h('span');
  let ackNow = '';
  const dAck = btn('Zur Kenntnis genommen', () => { if (ackNow) setAck(ackNow, true); }, 'btn small', 'Hinweis quittieren: die Karte wird wieder grün, der Hinweis bleibt hier nachlesbar');
  const dTodo = h('div', { class: 'todo' }, dTodoText, dAck);
  // explanation only on request: keeps the area short; stays open while switching cards
  const dDescText = h('p');
  const dKey = h('div', { class: 'symkey', hidden: '' });
  const dDesc = h('div', { class: 'desc', id: 'planDesc', hidden: '' }, dDescText, dKey);
  const dHelp = btn('?', () => { dDesc.hidden = !dDesc.hidden; dHelp.setAttribute('aria-expanded', String(!dDesc.hidden)); }, 'help', 'Was ist das?');
  dHelp.setAttribute('aria-expanded', 'false');
  dHelp.setAttribute('aria-controls', 'planDesc');
  const dHead = h('div', { class: 'dhead' }, h('div', { class: 'row' }, h('div', { class: 'tt' }, dGroup, h('div', { class: 'th' }, dPill, dTitle, dHelp))), dTodo, dDesc);
  const dBody = h('div', { class: 'dbody' });
  const dNone = h('p', { class: 'dnone', hidden: '' }, 'Karte im Lageplan antippen, um sie einzurichten.');
  const detail = h('aside', { class: 'detail', 'aria-label': 'Ausgewählte Komponente' }, dHead, dBody, dNone);

  // Hub
  const hubRows = h('div', { class: 'facts' });
  const hubSec = h('section', { id: 'hubinfo' }, h('h2', {}, 'RESQSIM-Hub'), hubRows,
    h('div', { class: 'row' }, btn('System & Diagnose', () => sec.onDiagnose(), 'btn'), btn('Aufbau-Profile', () => sec.onProfiles(), 'btn')));
  // Aufnahme
  const recRows = h('div', { class: 'facts' });
  const recSec = h('section', { id: 'aufnahme' }, h('h2', {}, 'Aufnahme'), recRows,
    h('p', { class: 'hint' }, 'Aufnahmen starten und Marker setzen: in der Instruktor-Ansicht. Ältere Aufnahmen exportieren oder löschen: System & Diagnose.'),
    h('div', { class: 'row' }, btn('System & Diagnose', () => sec.onDiagnose(), 'btn')));
  // Patient
  const boxes = PATIENT_CHECKS.map((label, i) => {
    const cb = h('input', { type: 'checkbox' }) as HTMLInputElement;
    cb.checked = checks[i];
    cb.addEventListener('change', () => { checks[i] = cb.checked; saveChecks(); });
    return { cb, row: h('label', { class: 'check' }, cb, h('span', {}, label)) };
  });
  const patSec = h('section', { id: 'patient' }, h('h2', {}, 'Patient vorbereiten'), h('div', { class: 'checks' }, ...boxes.map((b) => b.row)),
    h('div', { class: 'row' }, btn('Für die nächste Übung zurücksetzen', () => { checks = checks.map(() => false); boxes.forEach((b) => { b.cb.checked = false; }); saveChecks(); }, 'btn')));
  const saveChecks = () => { localStorage.setItem(PATIENT_KEY, JSON.stringify(checks)); render(); };

  let mounted: NodeId | null = null;
  /** Bereiche im Detail: nur die der gewählten Komponente (alle anderen haben links ihre eigene Karte) */
  const body = (id: NodeId): HTMLElement[] => {
    switch (id) {
      case 'monitor': case 'instr': case 'beamer': case 'tunnel': return [sec.connect.el];
      case 'cams': return [sec.sources.el];
      case 'mics': case 'speaker': case 'pi': return [sec.mics.el];
      case 'router': return [sec.net.el];
      case 'hub': return [hubSec, sec.connect.el]; // Zentrale: Server und die Zentrale auf einem zweiten Gerät
      case 'rec': return [recSec];
      case 'patient': return [patSec];
    }
  };
  const FOCUS: Partial<Record<NodeId, 'monitor' | 'instructor' | 'audience' | 'center'>> = { monitor: 'monitor', instr: 'instructor', beamer: 'audience', hub: 'center' };
  function pick(id: NodeId, user = false) {
    sel = id;
    localStorage.setItem(SEL_KEY, id);
    sec.connect.focus(FOCUS[id] ?? null);
    if (user) sec.connect.setScope(id === 'tunnel' ? 'public' : 'lan');
    render();
    // gestapelt (schmaler Bildschirm): den Detailbereich zeigen
    if (user && detail.getBoundingClientRect().top > window.innerHeight - 80) detail.scrollIntoView({ block: 'start', behavior: 'smooth' });
  }

  function unpick() {
    if (!sel) return;
    sel = null;
    localStorage.setItem(SEL_KEY, '');
    sec.connect.focus(null);
    render();
  }
  // a click on free space takes the selection away; not one on a control, in the area on the right or in a dialog.
  // composedPath: the clicked element may already have been drawn anew
  const KEEP = '.node, .pibox, .detail, .modal, .beamer, #toast, #startklar, button, a, input, select, textarea, label, summary';
  document.addEventListener('click', (e) => { if (!e.composedPath().some((x) => x instanceof Element && x.matches(KEEP))) unpick(); });

  const LV_TEXT: Record<Level, string> = { ok: 'bereit', todo: 'offen', warn: 'teilweise', bad: 'Störung', off: 'nicht genutzt' };
  function renderDetail(id: NodeId, n: PlanNode) {
    setText(dGroup, SPECS[id].group);
    setText(dTitle, SPECS[id].title);
    // LED only, the text is on the card
    setText(dPill, `${LV_TEXT[n.level]}: ${n.pill}`);
    if (dPill.title !== dPill.textContent) dPill.title = dPill.textContent ?? '';
    setCls(dPill, `led lv-${n.level}`);
    setText(dTodoText, n.todo);
    ackNow = n.ack ?? '';
    dAck.hidden = !ackNow;
    dTodo.hidden = !n.todo || n.level === 'ok';
    setCls(dTodo, `todo lv-${n.level}`);
    setText(dDescText, DESC[id]);
    setStats(dKey, n.stats, symbolKey);
    const parts = body(id);
    if (mounted !== id || parts.some((p, i) => dBody.children[i] !== p)) { dBody.replaceChildren(...parts); mounted = id; }
  }
  function render() {
    plan = buildPlan(sys, hubUp, checks, acked);
    if (sys && sel === 'pi' && plan.nodes.pi.level === 'off') { sel = 'mics'; localStorage.setItem(SEL_KEY, sel); }   // the Pi was removed
    if (sel === 'mics' || sel === 'speaker' || sel === 'pi') sec.mics.show(sel);
    const { nodes, steps, next, done } = plan;
    // Leiste
    const open = steps.length - done;
    setText(ring, `${done}/${steps.length}`);
    setText(title, !hubUp ? 'Keine Verbindung zum Hub' : next ? (open === 1 ? 'Noch 1 Punkt offen' : `Noch ${open} Punkte offen`) : 'Bereit für das Training');
    setText(sub, next ? `Nächster Schritt: ${nodes[next].todo}` : 'Alles bereit – weiter in der Instruktor-Ansicht.');
    strip.classList.toggle('ready', !next);
    goNext.hidden = !next;
    goInstr.hidden = !!next;
    const folded = stripFolded(foldPref, !next);
    strip.classList.toggle('folded', folded);
    foldBtn.setAttribute('aria-expanded', String(!folded));
    foldBtn.title = folded ? 'Schritte anzeigen' : 'Schritte einklappen';
    foldBtn.setAttribute('aria-label', foldBtn.title);
    const ck = JSON.stringify(steps.map((id) => [id, nodes[id].level, id === next, nodes[id].pill]));
    if (chips.dataset.k !== ck) {
      chips.dataset.k = ck;
      chips.replaceChildren(...steps.map((id) => h('li', {}, btn('', () => pick(id, true), `chip lv-${nodes[id].level}${id === next ? ' next' : ''}`))));
      chips.querySelectorAll('button').forEach((b, i) => { const id = steps[i]; b.append(h('i', { class: 'dot' }), SPECS[id].step, ...(id === next ? [h('span', { class: 'st' }, nodes[id].pill)] : [])); b.title = nodes[id].todo || `${SPECS[id].title}: ${nodes[id].pill}`; });
    }
    // Karten und Leitungen
    for (const [id, c] of cards) {
      const n: PlanNode = nodes[id];
      setCls(c.btn, `node ${SPECS[id].shape}${SPECS[id].dark ? ' dark' : ''} lv-${n.level}${id === sel ? ' sel' : ''}${id === next && id !== sel ? ' pulse' : ''}`);
      c.btn.setAttribute('aria-pressed', String(id === sel));
      const label = `${SPECS[id].title}: ${n.pill}${n.count > 1 ? `, ${n.count} Geräte` : ''}${statText(n)}`;
      if (c.btn.getAttribute('aria-label') !== label) c.btn.setAttribute('aria-label', label);
      setText(c.pill, n.pill);
      setCls(c.pill, ledOnly(n) ? 'pill only' : 'pill');
      setText(c.sub, n.sub);
      setStats(c.stats, n.stats);
      if (c.badge) { c.badge.hidden = n.count < 2; setText(c.badge, `×${n.count}`); }
      c.layers.forEach((l, i) => { l.hidden = n.count < 3 - i; });
    }
    const links = plan.links;
    const own: Partial<Record<LineId, Level | null>> = { cams: links.camsNet, mics: links.micsNet, camsUsb: links.camsUsb, micsUsb: links.micsUsb, laptop: links.laptop };
    for (const [id, l] of lineOf) {
      const lv = id in own ? own[id] : nodes[id as NodeId].level;
      setCls(l, lv ? `ln lv-${lv}${lv === 'ok' || lv === 'warn' ? ' flow' : ''}` : 'ln none');
    }
    lapLink.hidden = !links.laptopVia;
    setText(lapLink, links.laptopVia);
    usbLink.hidden = !plan.usb;
    place(usbLink, links.camsUsb ? 366 : 600, 33);
    const p = nodes.pi;
    piBtn.hidden = p.level === 'off';
    setCls(piBtn, `pibox lv-${p.level}${sel === 'pi' ? ' sel' : ''}`);
    piBtn.setAttribute('aria-pressed', String(sel === 'pi'));
    const piLabel = `${SPECS.pi.title}: ${p.pill}${p.count > 1 ? `, ${p.count} Geräte` : ''}${statText(p)}`;
    if (piBtn.getAttribute('aria-label') !== piLabel) piBtn.setAttribute('aria-label', piLabel);
    setText(piPill, p.pill);
    setCls(piPill, ledOnly(p) ? 'pill only' : 'pill');
    setStats(piStatsEl, p.stats);
    const compact = !piBtn.hidden && !!p.stats?.length;
    for (const id of ['mics', 'speaker'] as const) {
      const c = cards.get(id)!;
      c.sub.hidden = compact;
      for (const el of [c.btn, ...c.layers]) el.style.height = `${compact ? PI_CARD_H : SPECS[id].h}px`;
    }
    for (const [id, pts] of LINES) if (id === 'mics' || id === 'speaker') {
      const d = path(pts, piBtn.hidden ? 0 : SPECS.pi.y + SPECS.pi.h);
      const l = lineOf.get(id);
      if (l && l.getAttribute('d') !== d) l.setAttribute('d', d);
    }
    setText(piSub, p.count > 1 ? `×${p.count}` : '');
    camLink.hidden = !plan.camLink;
    setText(camLink, plan.camLink);
    // Detail
    dHead.hidden = dBody.hidden = !sel;
    dNone.hidden = !!sel;
    if (sel) renderDetail(sel, nodes[sel]);
    if (sys) {
      // state of the program and hours left are on the cards
      const media = sys.media;
      setStats(hubRows, [
        { label: 'Medienserver', value: !media.available ? 'fehlt' : media.running ? 'läuft' : 'startet …', led: !media.available ? 'bad' : media.running ? 'ok' : 'wait', state: true },
        { label: 'ffmpeg', value: sys.tools.ffmpeg ? 'vorhanden' : 'fehlt', led: sys.tools.ffmpeg ? 'ok' : 'bad', state: true },
        { label: 'Aufbau-Profil', value: sys.profile?.name ?? 'keins' },
        { label: 'Adresse', value: sys.hub.lan.length ? sys.hub.lan.map((u) => u.replace(/^https?:\/\//, '')).join(', ') : `Port ${sys.hub.port}` },
      ], factItems);
      setStats(recRows, [
        ...(sys.recording?.active && sys.recording.title ? [{ label: 'Nimmt auf', value: sys.recording.title }] : []),
        { label: 'Freier Speicher', value: `${sys.disk.free_gb.toLocaleString('de-AT')} GB` },
        { label: 'Aufbewahrung', value: `${sys.settings.retention_days} Tage` },
      ], factItems);
    }
  }
  if (sel) pick(sel); else render();

  return {
    strip,
    pick: (id: NodeId) => pick(id, true),
    el: h('div', { class: 'planrow' }, wrap, detail),
    /** dunkler Kopf des Detailbereichs (Höhe der EKG-Ränder) */
    head: () => dBody.querySelector('h2'),
    get ready() { return !plan.next; },
    update(s: SystemInfo | null, up: boolean) { sys = s; hubUp = up; render(); },
  };
}
