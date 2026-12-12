/**
 * Zentrale · Startklar-Check: eine Leiste über allem, die sich selbst abhakt –
 * Monitor verbunden, Bild vom Monitor, Instruktor verbunden, Kameras und Mikrofone live, Speicher reicht.
 * Steht etwas aus, nennt sie genau einen nächsten Schritt; ist alles da, führt sie zur Instruktor-Ansicht.
 * Kameras und Mikrofone sind freiwillig: ohne eingerichtete Geräte zählen sie nicht mit.
 */
import { h } from '../av/dom';
import { SystemInfo } from '../av/hub';
import { reachLevel } from './sources';

type Level = 'ok' | 'todo' | 'skip';
interface Check { key: string; label: string; level: Level; next: string }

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

function checks(s: SystemInfo): Check[] {
  const n = (k: string) => s.presence[k] ?? 0;
  const out: Check[] = [];
  out.push({ key: 'monitor', label: 'Monitor verbunden', level: n('monitor') ? 'ok' : 'todo',
    next: 'Monitor verbinden: bei „Geräte verbinden“ den QR-Code „Monitor“ mit dem iPad scannen.' });
  out.push({ key: 'mirror', label: 'Bild vom Monitor', level: s.streams.monitor?.ready ? 'ok' : 'todo',
    next: n('monitor') ? 'Der Monitor ist verbunden, sendet aber noch kein Bild – am iPad die Seite neu laden.'
      : 'Sobald der Monitor verbunden ist, kommt auch sein Bild.' });
  out.push({ key: 'instructor', label: 'Instruktor verbunden', level: n('instructor') ? 'ok' : 'todo',
    next: 'Instruktor verbinden: den QR-Code „Instruktor“ mit Handy oder Tablet scannen.' });

  const cams = s.cameras.filter((c) => c.kind !== 'mic');
  const camsOff = cams.filter((c) => !s.streams[c.id]?.ready);
  const dead = cams.find((c) => c.kind !== 'test' && reachLevel(s.reach[c.id]) === 0);
  out.push({ key: 'cams', label: cams.length ? `Kameras live ${cams.length - camsOff.length}/${cams.length}` : 'Kameras: keine',
    level: !cams.length ? 'skip' : camsOff.length ? 'todo' : 'ok',
    next: dead ? `Kamera „${dead.name}“ antwortet nicht – Strom und Netzwerkkabel prüfen, oder bei der Kamera „Neue Adresse suchen“.`
      : camsOff.length ? `Kamera „${camsOff[0].name}“ liefert kein Bild – einige Sekunden warten, sonst Kamera neu starten.` : '' });

  const mics = s.cameras.filter((c) => c.kind === 'mic');
  const micsOff = mics.filter((c) => !s.streams[c.id]?.ready);
  out.push({ key: 'mics', label: mics.length ? `Mikrofone live ${mics.length - micsOff.length}/${mics.length}` : 'Mikrofone: keine',
    level: !mics.length ? 'skip' : micsOff.length ? 'todo' : 'ok',
    next: micsOff.length ? `Mikrofon „${micsOff[0].name}“ ohne Signal – Empfänger angesteckt?` : '' });

  const hrs = recordHours(s);
  out.push({ key: 'disk', label: hrs == null ? 'Speicher' : `Speicher für ca. ${fmtHours(hrs)}`, level: hrs == null || hrs >= 2 ? 'ok' : 'todo',
    next: `Wenig Speicher: reicht nur für ca. ${fmtHours(hrs ?? 0)} Aufnahme – alte Aufnahmen in der Instruktor-Ansicht löschen.` });
  return out;
}

const ICON = { ok: 'M5 12l5 5L20 7', todo: 'M12 7v6M12 17h.01', skip: 'M6 12h12' };
const svg = (d: string) => {
  const s = h('span', { class: 'ic', 'aria-hidden': 'true' });
  s.innerHTML = `<svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="3" stroke-linecap="round" stroke-linejoin="round"><path d="${d}"/></svg>`;
  return s;
};

export function buildReady() {
  const ring = h('div', { class: 'ring' });
  const title = h('b');
  const sub = h('span');
  const chips = h('ul', { class: 'chips', 'aria-label': 'Prüfpunkte' });
  const go = h('a', { class: 'btn go', href: '/instructor.html', target: '_blank', rel: 'noopener' }, 'Instruktor-Ansicht öffnen');
  const el = h('section', { id: 'startklar', 'aria-live': 'polite' },
    h('div', { class: 'head' }, ring, h('div', { class: 'txt' }, title, sub)), chips, go);

  let sig = '';
  return {
    el,
    update(s: SystemInfo, hubUp: boolean) {
      const list = checks(s);
      const k = JSON.stringify([hubUp, list]);
      if (k === sig) return;
      sig = k;
      const counted = list.filter((c) => c.level !== 'skip');
      const done = counted.filter((c) => c.level === 'ok').length;
      const open = counted.length - done;
      const ready = hubUp && open === 0;
      el.className = ready ? 'ready' : 'open';
      ring.textContent = `${done}/${counted.length}`;
      title.textContent = !hubUp ? 'Keine Verbindung zum Hub' : ready ? 'Bereit für das Training' : open === 1 ? 'Noch 1 Punkt offen' : `Noch ${open} Punkte offen`;
      sub.textContent = !hubUp ? 'Läuft das Programm auf dem Laptop noch?'
        : ready ? 'Alles verbunden. Ab jetzt läuft das Training über die Instruktor-Ansicht.'
          : `Nächster Schritt: ${counted.find((c) => c.level === 'todo')!.next}`;
      chips.replaceChildren(...list.map((c) => h('li', { class: c.level }, svg(ICON[c.level]), c.label)));
      go.classList.toggle('primary', ready);
    },
  };
}
