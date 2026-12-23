/**
 * Zentrale · Lageplan: Zustand jeder Komponente des Aufbaus aus den Werten des Hubs – rein rechnend, ohne DOM (Unit-Tests).
 * Die Seite (plan.ts) zeichnet daraus Karten, Leitungen und die Startklar-Leiste.
 *  - Reihenfolge der Schritte: Netzwerk → Hub → Monitor → Instruktor → Kameras → Mikrofone → Aufnahme → Patient.
 *  - Kameras und Mikrofone zählen nur, wenn welche eingerichtet sind; Publikum und Internet sind freiwillig.
 *  - Speaker and Raspberry Pi are shown but do not count: the speaker is optional, a missing Pi already shows at its microphones.
 *  - Der Patient ist nicht vernetzt: er gilt als bereit, wenn die Vorbereitung abgehakt ist (Puppe, Figurant).
 */
import type { NetInfo, ReachStats, SystemInfo } from '@resqsim/web-shared/hub';
import { ackKey, type IsAcked } from './ackModel';
import { isNetMic } from './micModel';
import { type Dot, piSummary, type Stat, streamHost } from './piModel';
import { speakerAnswers } from './talkbackModel';

export type NodeId = 'patient' | 'monitor' | 'cams' | 'mics' | 'speaker' | 'pi' | 'router' | 'hub' | 'tunnel' | 'instr' | 'beamer' | 'rec';
/** ok = bereit · todo = noch einzurichten · warn = teilweise · bad = Störung · off = nicht genutzt (freiwillig) */
export type Level = 'ok' | 'todo' | 'warn' | 'bad' | 'off';

export interface PlanNode {
  id: NodeId;
  level: Level;
  /** kurzer Zustand auf der Karte, z. B. „2/3 live“ */
  pill: string;
  /** was als Nächstes zu tun ist bzw. was gestört ist (leer, wenn bereit) */
  todo: string;
  /** Unterzeile der Karte, z. B. „2 fest · 1 Handy“ */
  sub: string;
  /** Anzahl der Geräte (gestapelte Karte ab 2) */
  count: number;
  /** key of the yellow hint in todo that can be acknowledged (ackModel.ts) */
  ack?: string;
  /** measured values shown on the card itself */
  stats?: Stat[];
}
export interface Plan {
  nodes: Record<NodeId, PlanNode>;
  /** Schritte, die zum Startklar-Check zählen, in Reihenfolge */
  steps: NodeId[];
  /** erster Schritt, der nicht bereit ist (null: alles bereit) */
  next: NodeId | null;
  done: number;
  /** how the cameras reach the hub, label at their line (empty: no camera in the network) */
  camLink: string;
  /** a USB camera or USB microphone is set up at the laptop */
  usb: boolean;
  /** state of the lines that differ from the state of a card (null: no such line) */
  links: Links;
}
export interface Links {
  /** laptop ↔ router, with how it is connected */
  laptop: Level; laptopVia: string;
  /** devices in the network, at the router */
  camsNet: Level | null; micsNet: Level | null;
  /** devices plugged into the laptop itself: do not need the router */
  camsUsb: Level | null; micsUsb: Level | null;
}

/** Vorbereitung des Patienten (Häkchen in der Zentrale, im Browser gespeichert) */
export const PATIENT_CHECKS = [
  'Puppe aufgebaut bzw. Darsteller geschminkt',
  'Figurant eingewiesen (Rolle, Antworten, Codewort)',
  'Attrappen-Kabel und Pads am Patienten',
  'Monitor in Reichweite, Akku geladen',
] as const;

const ORDER: NodeId[] = ['router', 'hub', 'monitor', 'instr', 'cams', 'mics', 'rec', 'patient'];

type Gw = NonNullable<NetInfo['gateway']>;
/** Verbindung zum Router: 3 = gut, 2 = mittel, 1 = schwach, 0 = keine Antwort (Schwellen wie die Hinweise im Hub) */
export function gwLevel(g: Gw | null | undefined): number | null {
  if (!g || !g.samples) return null;
  if (g.avg_ms == null) return 0;
  if ((g.loss_pct ?? 0) >= 20 || g.avg_ms > 100) return 1;
  if ((g.loss_pct ?? 0) > 0 || g.avg_ms > 30 || (g.jitter_ms ?? 0) > 25) return 2;
  return 3;
}

/** Empfangsqualität aus Antwortzeit und Aussetzern: 3 = gut, 2 = mittel, 1 = schwach, 0 = keine Antwort */
export function reachLevel(r: ReachStats | undefined): number | null {
  if (!r || !r.samples) return null;
  if (r.avg_ms == null) return 0;
  const loss = r.loss_pct ?? 0;
  if (loss >= 25 || r.avg_ms > 150) return 1;
  if (loss > 0 || r.avg_ms > 40 || (r.max_ms ?? 0) > 200) return 2;
  return 3;
}

/** Grobe Datenrate (kbit/s) einer Aufnahme, wenn sie noch nicht gemessen ist */
const GUESS_KBPS = { monitor: 2500, cam: 4000, mic: 64 };

/** Wie viele Stunden Aufnahme der freie Speicher bei den eingerichteten Quellen ungefähr reicht */
export function recordHours(s: SystemInfo): number | null {
  const free = s.disk?.free_gb;
  if (free == null) return null;
  let kbps = s.streams.monitor?.kbps ?? GUESS_KBPS.monitor;
  for (const c of s.cameras) {
    if (c.kind === 'mic') { kbps += GUESS_KBPS.mic; continue; }
    // Aufnahme läuft aus dem Hauptstream (…_hq), sonst aus dem Live-Bild
    const hq = s.streams[`${c.id}_hq`]?.kbps;
    const live = s.streams[c.id]?.kbps;
    kbps += hq ?? (c.rtsp_record && c.rtsp_record !== c.rtsp_live ? GUESS_KBPS.cam : live ?? GUESS_KBPS.cam);
  }
  return (free * 8e6) / kbps / 3600;
}

export const fmtHours = (x: number) => x >= 48 ? `${Math.round(x / 24)} Tage` : x >= 10 ? `${Math.round(x)} h` : `${x.toLocaleString('de-AT', { maximumFractionDigits: 1 })} h`;

/** Unter so vielen Stunden Aufnahme ist der Speicher knapp (gelb) bzw. zu knapp für ein Training (rot) */
export const REC_WARN_H = 3;
export const REC_BAD_H = 1;

/** WLAN signal in percent: 3 = good, 2 = medium, 1 = weak */
export const signalLevel = (p: number | null | undefined) => p == null ? null : p >= 65 ? 3 : p >= 40 ? 2 : 1;
/** Quality 3 … 0 (gwLevel, signalLevel) as LED */
export const levelLed = (l: number | null): Dot | undefined => l == null ? undefined : l === 3 ? 'ok' : l === 0 ? 'bad' : 'wait';

const node = (id: NodeId, level: Level, pill: string, todo = '', sub = '', count = 1): PlanNode => ({ id, level, pill, todo, sub, count });
const plural = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;

/** Strip with the steps folded? Without a choice of the user: open while something is to be done, folded when all is ready.
 *  The choice is kept separately for both, so a new fault opens the strip again even after folding it when ready */
export interface FoldPref { open?: boolean; ready?: boolean }
export const stripFolded = (pref: FoldPref, ready: boolean) => (ready ? pref.ready : pref.open) ?? ready;

/** Green says it all: show the text of the state only when it tells more (numbers, running recording) */
export const ledOnly = (n: PlanNode) => n.level === 'ok' && !/\d/.test(n.pill) && n.pill !== 'nimmt auf';

/** Hints of the network by what is to be done: faults first, then the yellow ones, acknowledged ones apart */
export function netHints(net: NetInfo | null | undefined, isAcked: IsAcked = () => false) {
  const where = net?.ssid ?? net?.link?.gateway ?? '';
  const all = (net?.hints ?? []).map((x) => ({ ...x, key: x.level === 'warn' && x.id ? ackKey(where, x.id) : '' }));
  const seen = (x: { key: string }) => !!x.key && isAcked(x.key);
  return { open: [...all.filter((x) => x.level === 'bad'), ...all.filter((x) => x.level === 'warn' && !seen(x))], acked: all.filter(seen) };
}

/** Zustand aller Komponenten. s = null: noch keine Werte vom Hub; checks = Häkchen der Patienten-Vorbereitung */
export function buildPlan(s: SystemInfo | null, hubUp: boolean, checks: readonly boolean[], isAcked: IsAcked = () => false): Plan {
  const n = (k: string) => s?.presence[k] ?? 0;
  const nodes = {} as Record<NodeId, PlanNode>;

  // Netzwerk
  const net = s?.net;
  const gl = gwLevel(net?.gateway);
  const hints = netHints(net, isAcked);
  const nbad = hints.open.find((x) => x.level === 'bad');
  const nwarn = hints.open.find((x) => x.level === 'warn');
  // the weak connection itself is acknowledged together with its hint
  const weak = gl === 1 && !hints.acked.some((x) => x.id === 'loss' || x.id === 'slow');
  nodes.router = !net ? node('router', 'todo', 'prüfe …', 'Netzwerk wird geprüft …', 'eigenes Netz')
    : !net.link ? node('router', 'bad', 'kein Router', 'Laptop ist mit keinem Router verbunden – WLAN oder Kabel prüfen.', 'eigenes Netz')
    : gl === 0 ? node('router', 'bad', 'Router weg', 'Der Router antwortet nicht – Strom und Verbindung prüfen.', net.ssid ?? 'eigenes Netz')
    : nbad ? node('router', 'bad', 'Störung', `${nbad.text} – ${nbad.fix}`, net.ssid ?? 'eigenes Netz')
    : gl == null ? node('router', 'todo', 'prüfe …', 'Netzwerk wird geprüft …', net.ssid ?? 'eigenes Netz')
    : node('router', nwarn || weak ? 'warn' : 'ok', weak ? 'schwach' : nwarn ? 'Hinweis' : 'verbunden',
      nwarn ? `${nwarn.text} – ${nwarn.fix}` : weak ? 'Schwache Verbindung zum Router.' : '', net.ssid ?? 'Kabel');
  if (nwarn?.key && nodes.router.level === 'warn') nodes.router.ack = nwarn.key;

  if (net?.link) {
    const g = net.gateway;
    const sig = net.wlan?.signal;
    nodes.router.stats = [
      { icon: 'pulse', label: 'Antwortzeit', value: g?.avg_ms != null ? `${Math.round(g.avg_ms)} ms` : '–', led: levelLed(gl) },
      net.link.type === 'lan' ? { icon: 'cable', label: 'Kabel', value: 'angesteckt', led: 'ok', state: true } : { icon: 'wifi', label: 'WLAN-Signal', value: sig != null ? `${sig} %` : '–', led: levelLed(signalLevel(sig)) },
      { icon: 'devices', label: 'Geräte', value: String((net.devices ?? []).filter((d) => d.kind !== 'router').length) },
    ];
  }

  // Hub (dieser Laptop)
  nodes.hub = !hubUp ? node('hub', 'bad', 'getrennt', 'Keine Verbindung zum Hub – läuft das Programm auf dem Laptop?', 'Server')
    : !s ? node('hub', 'todo', 'prüfe …', 'Werte vom Hub kommen …', 'Server')
    : !s.media.available ? node('hub', 'bad', 'Fehler', 'Medienserver fehlt – Diagnose öffnen.', 'Server')
    : !s.tools.ffmpeg ? node('hub', 'bad', 'Fehler', 'ffmpeg fehlt – Diagnose öffnen.', 'Server')
    : !s.media.running ? node('hub', 'warn', 'startet …', 'Medienserver startet …', 'Server')
    : node('hub', 'ok', 'läuft', '', 'Server');

  // Monitor
  nodes.monitor = !n('monitor') ? node('monitor', 'todo', 'verbinden', 'QR-Code „Monitor“ mit dem iPad scannen.', 'corpuls3 · iPad')
    : !s?.streams.monitor?.ready ? node('monitor', 'warn', 'kein Bild', 'Der Monitor ist verbunden, sendet aber kein Bild – am iPad die Seite neu laden.', 'corpuls3 · iPad')
    : node('monitor', 'ok', 'Bild live', '', 'corpuls3 · iPad');

  // Instruktor
  nodes.instr = n('instructor') ? node('instr', 'ok', 'verbunden', '', 'Szenario & Debriefing')
    : node('instr', 'todo', 'verbinden', 'QR-Code „Instruktor“ mit Handy oder Tablet scannen.', 'Szenario & Debriefing');

  // Kameras (feste, USB, Handy über Sende-Link) – gestapelt
  const cams = s?.cameras.filter((c) => c.kind !== 'mic') ?? [];
  const live = cams.filter((c) => s?.streams[c.id]?.ready);
  const lost = cams.find((c) => c.kind !== 'test' && c.kind !== 'usb' && c.kind !== 'browser' && reachLevel(s?.reach[c.id]) === 0);
  const off = cams.find((c) => !s?.streams[c.id]?.ready);
  const handy = cams.filter((c) => c.kind === 'browser').length;
  const camSub = !cams.length ? 'keine eingerichtet' : [cams.length - handy ? `${cams.length - handy} fest` : '', handy ? `${handy} Handy` : ''].filter(Boolean).join(' · ');
  nodes.cams = !cams.length ? node('cams', 'off', 'keine', 'Kamera hinzufügen: feste Kamera im Netz oder ein Handy über den Sende-Link.', camSub, 0)
    : node('cams', live.length === cams.length ? 'ok' : lost ? 'bad' : live.length ? 'warn' : 'todo', `${live.length}/${cams.length} live`,
      lost ? `Kamera „${lost.name}“ antwortet nicht – Strom und Netzwerkkabel prüfen, oder „Neue Adresse suchen“.`
        : off ? (off.kind === 'browser' ? `„${off.name}“ wartet auf das Gerät – den Sende-Link auf dem Handy öffnen.` : `Kamera „${off.name}“ liefert kein Bild – einige Sekunden warten, sonst Kamera neu starten.`) : '',
      camSub, cams.length);

  // Mikrofone – gestapelt
  const mics = s?.cameras.filter((c) => c.kind === 'mic') ?? [];
  const micLive = mics.filter((c) => s?.streams[c.id]?.ready);
  const atNet = mics.filter(isNetMic).length;
  const micSub = !atNet ? 'Empfänger · USB' : atNet === mics.length ? 'Empfänger am Pi' : `${atNet} am Pi · ${mics.length - atNet} USB`;
  const micOff = mics.find((c) => !s?.streams[c.id]?.ready);
  nodes.mics = !mics.length ? node('mics', 'off', 'keine', 'Funkmikrofone über Empfänger und Audio-Interface anschließen und hinzufügen.', 'keine eingerichtet', 0)
    : node('mics', micLive.length === mics.length ? 'ok' : micLive.length ? 'warn' : 'todo', `${micLive.length}/${mics.length} aktiv`,
      micOff ? `Mikrofon „${micOff.name}“ ohne Signal – ${isNetMic(micOff) ? 'sendendes Gerät (z. B. Raspberry Pi) an und im Netz?' : 'Empfänger angesteckt, Sender eingeschaltet?'}` : '', micSub, mics.length);

  // Speaker for announcements (optional), always at a Raspberry Pi
  const target = s?.talkback?.target ?? null;
  const answers = speakerAnswers(target, s?.reach.vog);
  const noOutput = !!target && s?.pis?.find((p) => (p.hosts ?? [p.host]).some((x) => x.toLowerCase() === streamHost(target)))?.status?.speaker_connected === false;
  nodes.speaker = !target ? node('speaker', 'off', 'keiner', 'Für Durchsagen: Lautsprecher am Raspberry Pi anschließen und hier suchen.', 'für Durchsagen', 0)
    : answers === undefined ? node('speaker', 'todo', 'prüfe …', 'Lautsprecher wird geprüft …', 'für Durchsagen')
    : !answers ? node('speaker', 'bad', 'keine Antwort', 'Der Lautsprecher antwortet nicht – Raspberry Pi an und im selben Netz?', 'für Durchsagen')
    : noOutput ? node('speaker', 'bad', 'Ausgang fehlt', 'Der eingerichtete Lautsprecher-Ausgang am Raspberry Pi fehlt – Stecker prüfen.', 'für Durchsagen')
    : node('speaker', 'ok', 'bereit', '', 'für Durchsagen');

  // Raspberry Pi: brings microphones and speaker into the network (frame around both)
  const pis = s?.pis ?? [];
  const pi = piSummary(pis, isAcked);
  nodes.pi = !pi ? node('pi', 'off', 'keiner', '', '', 0)
    : node('pi', pi.dot === 'ok' ? 'ok' : pi.dot === 'wait' ? 'warn' : 'bad', pi.pill, pi.todo, 'bringt Ton ins Netz', pis.length);
  if (pi) { nodes.pi.stats = pi.stats; nodes.pi.ack = pi.ack; }

  // Publikum (freiwillig)
  const aud = n('audience');
  nodes.beamer = aud ? node('beamer', 'ok', plural(aud, 'Gerät', 'Geräte'), '', 'Beamer / TV', aud)
    : node('beamer', 'off', 'niemand', 'Zum Mitschauen den QR-Code „Publikum“ am Beamer öffnen.', 'Beamer / TV');

  // Internet (freiwillig)
  const t = s?.tunnel;
  nodes.tunnel = t?.url ? node('tunnel', 'ok', 'online', '', 'von außen')
    : t?.error && t.enabled !== false ? node('tunnel', 'bad', 'gestört', `Öffentlicher Zugang gestört: ${t.error}`, 'von außen')
    : node('tunnel', 'off', 'aus', 'Nur nötig für Geräte außerhalb des WLANs.', 'von außen');

  // Aufnahme
  const hrs = s ? recordHours(s) : null;
  const rec = s?.recording;
  nodes.rec = rec?.active ? node('rec', 'ok', 'nimmt auf', '', 'Speicher & Export')
    : hrs == null ? node('rec', 'todo', 'prüfe …', 'Freier Speicher wird ermittelt …', 'Speicher & Export')
    : hrs < REC_BAD_H ? node('rec', 'bad', 'Speicher voll', `Speicher reicht nur für ca. ${fmtHours(hrs)} – alte Aufnahmen exportieren und löschen.`, 'Speicher & Export')
    : node('rec', hrs < REC_WARN_H ? 'warn' : 'ok', `${fmtHours(hrs)} frei`, hrs < REC_WARN_H ? `Speicher reicht nur für ca. ${fmtHours(hrs)} Aufnahme.` : '', 'Speicher & Export');

  // Patient (nicht vernetzt)
  const k = checks.filter(Boolean).length;
  nodes.patient = k >= PATIENT_CHECKS.length ? node('patient', 'ok', 'bereit', '', 'Puppe / Figurant')
    : node('patient', 'todo', `${k}/${PATIENT_CHECKS.length} vorbereitet`, 'Patient vorbereiten: Puppe herrichten bzw. Figurant einweisen.', 'Puppe / Figurant');

  const steps = ORDER.filter((id) => nodes[id].level !== 'off');
  const next = steps.find((id) => nodes[id].level !== 'ok') ?? null;
  // lines: devices in the network go to the router, USB devices (and the test picture) straight to the laptop
  const part = (list: typeof cams, whole: Level): Level | null => {
    const up = list.filter((c) => s?.streams[c.id]?.ready).length;
    return !list.length ? null : up === list.length ? 'ok' : up ? 'warn' : whole === 'bad' ? 'bad' : 'todo';
  };
  const local = (c: (typeof cams)[number]) => c.kind === 'usb' || c.kind === 'test' || (c.kind === 'mic' && !isNetMic(c));
  const links: Links = {
    laptop: !hubUp || !net || gl == null && !!net.link ? 'todo' : !net.link || gl === 0 ? 'bad' : gl === 1 ? 'warn' : 'ok',
    laptopVia: !net?.link ? '' : net.link.type === 'lan' ? 'Kabel' : 'WLAN',
    camsNet: cams.length ? part(cams.filter((c) => !local(c)), nodes.cams.level) : 'off', camsUsb: part(cams.filter(local), 'todo'),
    micsNet: mics.length ? part(mics.filter((c) => !local(c)), nodes.mics.level) : 'off', micsUsb: part(mics.filter(local), 'todo'),
  };
  const camLink = cams.some((c) => c.kind === 'onvif' || c.kind === 'rtsp') ? 'Netz · PoE' : '';
  return { nodes, steps, next, done: steps.filter((id) => nodes[id].level === 'ok').length, camLink, links,
    usb: cams.some((c) => c.kind === 'usb') || !!links.micsUsb };
}
