/**
 * Zentrale · Startklar-Leiste über allem, in zwei Phasen:
 *  - Einrichten: Punkte haken sich selbst ab (Monitor verbunden, Bild vom Monitor, Instruktor verbunden, Kameras und
 *    Mikrofone live) und es steht genau ein nächster Schritt da. Kameras und Mikrofone zählen nur, wenn eingerichtet.
 *  - Betrieb: ist einmal alles bereit, zeigt die Leiste statt der Punkte Kacheln mit dem Zustand jeder Komponente –
 *    auch wenn später etwas ausfällt (die Kachel wird dann rot und die Überschrift nennt das Problem).
 */
import { h } from '@resqsim/web-shared/dom';
import { SystemInfo } from '@resqsim/web-shared/hub';
import { gwLevel, linkText } from './network';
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

  return out;
}

// ───────── Betrieb: Kacheln je Komponente ─────────
type TLevel = 'ok' | 'warn' | 'bad' | 'off';
interface Tile { title: string; level: TLevel; value: string; hint: string; problem?: string }

function tiles(s: SystemInfo): Tile[] {
  const n = (k: string) => s.presence[k] ?? 0;
  const dev = (role: string) => s.clients.filter((c) => c.role === role).map((c) => c.device).join(', ');
  const mon = s.streams.monitor;
  const cams = s.cameras.filter((c) => c.kind !== 'mic');
  const camsLive = cams.filter((c) => s.streams[c.id]?.ready);
  const lost = cams.filter((c) => c.kind !== 'test' && reachLevel(s.reach[c.id]) === 0);
  const weak = cams.filter((c) => c.kind !== 'test' && reachLevel(s.reach[c.id]) === 1);
  const mics = s.cameras.filter((c) => c.kind === 'mic');
  const micsLive = mics.filter((c) => s.streams[c.id]?.ready);
  const t = s.tunnel;
  const out: Tile[] = [];
  out.push(n('monitor')
    ? { title: 'Monitor', level: mon?.ready ? 'ok' : 'warn', value: mon?.ready ? 'Bild live' : 'kein Bild', hint: dev('monitor'),
      problem: mon?.ready ? undefined : 'Der Monitor sendet kein Bild – am iPad die Seite neu laden.' }
    : { title: 'Monitor', level: 'bad', value: 'getrennt', hint: 'QR-Code „Monitor“ erneut scannen', problem: 'Der Monitor ist getrennt – QR-Code „Monitor“ mit dem iPad scannen.' });
  out.push(n('instructor')
    ? { title: 'Instruktor', level: 'ok', value: 'verbunden', hint: dev('instructor') }
    : { title: 'Instruktor', level: 'bad', value: 'getrennt', hint: 'QR-Code „Instruktor“ erneut scannen', problem: 'Der Instruktor ist getrennt – QR-Code „Instruktor“ scannen.' });
  out.push({ title: 'Publikum', level: n('audience') ? 'ok' : 'off', value: n('audience') ? `${n('audience')} ${n('audience') === 1 ? 'Gerät' : 'Geräte'}` : 'niemand',
    hint: n('audience') ? dev('audience') : 'zum Mitschauen QR-Code „Publikum“ zeigen' });
  if (cams.length) out.push({ title: 'Kameras', value: `${camsLive.length}/${cams.length} live`,
    level: lost.length || camsLive.length < cams.length ? 'bad' : weak.length ? 'warn' : 'ok',
    hint: lost.length ? `keine Antwort: ${lost.map((c) => c.name).join(', ')}` : weak.length ? `schwacher Empfang: ${weak.map((c) => c.name).join(', ')}` : 'Empfang gut',
    problem: lost.length ? `Kamera „${lost[0].name}“ antwortet nicht – Strom und Kabel prüfen oder „Neue Adresse suchen“.`
      : camsLive.length < cams.length ? `Kamera „${cams.find((c) => !s.streams[c.id]?.ready)!.name}“ liefert kein Bild.` : undefined });
  if (mics.length) out.push({ title: 'Mikrofone', value: `${micsLive.length}/${mics.length} aktiv`, level: micsLive.length < mics.length ? 'bad' : 'ok',
    hint: mics.map((m) => m.name).join(', '),
    problem: micsLive.length < mics.length ? `Mikrofon „${mics.find((c) => !s.streams[c.id]?.ready)!.name}“ ohne Signal – Empfänger angesteckt?` : undefined });
  const net = s.net;
  if (net) {
    const gl = gwLevel(net.gateway);
    const bad = net.hints?.find((x) => x.level === 'bad');
    const warn = net.hints?.find((x) => x.level === 'warn');
    out.push({ title: 'Netzwerk', level: !net.link || gl === 0 || bad ? 'bad' : warn || gl === 1 ? 'warn' : 'ok',
      value: !net.link ? 'kein Router' : gl === 0 ? 'Router weg' : net.gateway?.avg_ms != null ? `Router ${Math.round(net.gateway.avg_ms)} ms` : 'prüfe …',
      hint: [linkText(net), warn?.text].filter(Boolean).join(' · '),
      problem: bad ? `${bad.text} – ${bad.fix}` : undefined });
  }
  out.push({ title: 'Öffentlicher Zugang', level: t.url ? 'ok' : t.error && t.enabled !== false ? 'bad' : 'off',
    value: t.url ? 'online' : t.enabled === false || !t.error ? 'aus' : 'gestört', hint: t.url ? t.url.replace('https://', '') : t.error ?? 'nur nötig für Geräte außerhalb des Netzes' });
  return out;
}

const ICON = { ok: 'M5 12l5 5L20 7', todo: 'M12 7v6M12 17h.01', skip: 'M6 12h12' };
const BIG = (d: string) => `<svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" stroke-width="3" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="${d}"/></svg>`;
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
  const stiles = h('ul', { class: 'stiles', 'aria-label': 'Zustand der Komponenten', hidden: '' });
  const go = h('a', { class: 'btn go', href: '/instructor.html', target: '_blank', rel: 'noopener' }, 'Instruktor-Ansicht öffnen');
  const el = h('section', { id: 'startklar', 'aria-live': 'polite' },
    h('div', { class: 'head' }, ring, h('div', { class: 'txt' }, title, sub)), chips, stiles, go);

  let sig = '';
  let running = false; // einmal startklar → Betrieb (bis zum Neuladen)
  return {
    el,
    update(s: SystemInfo, hubUp: boolean) {
      const list = checks(s);
      const counted = list.filter((c) => c.level !== 'skip');
      const done = counted.filter((c) => c.level === 'ok').length;
      const open = counted.length - done;
      if (hubUp && open === 0) running = true;
      const tl = running ? tiles(s) : [];
      const k = JSON.stringify([hubUp, running, list, tl]);
      if (k === sig) return;
      sig = k;
      chips.hidden = running;
      stiles.hidden = !running;
      go.classList.toggle('primary', running);
      if (running) {
        const probs = tl.filter((t) => t.problem);
        const ok = hubUp && !probs.length;
        el.className = ok ? 'run ready' : 'run warn';
        ring.innerHTML = BIG(ok ? ICON.ok : ICON.todo);
        title.textContent = !hubUp ? 'Keine Verbindung zum Hub' : ok ? 'Bereit für das Training'
          : probs.length === 1 ? 'Achtung: 1 Problem' : `Achtung: ${probs.length} Probleme`;
        sub.textContent = !hubUp ? 'Läuft das Programm auf dem Laptop noch?'
          : ok ? 'Alles verbunden. Das Training läuft über die Instruktor-Ansicht.' : probs[0].problem!;
        stiles.replaceChildren(...tl.map((t) => h('li', { class: `st lv-${t.level}`, title: t.hint || undefined },
          h('span', { class: 'tt' }, h('i', { class: 'dot' }), t.title), h('b', {}, t.value))));
        return;
      }
      el.className = 'open';
      ring.textContent = `${done}/${counted.length}`;
      title.textContent = !hubUp ? 'Keine Verbindung zum Hub' : open === 1 ? 'Noch 1 Punkt offen' : `Noch ${open} Punkte offen`;
      sub.textContent = !hubUp ? 'Läuft das Programm auf dem Laptop noch?'
        : `Nächster Schritt: ${counted.find((c) => c.level === 'todo')!.next}`;
      chips.replaceChildren(...list.map((c) => h('li', { class: c.level }, svg(ICON[c.level]), c.label)));
    },
  };
}
