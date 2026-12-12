/**
 * Zentrale (center.html): Aufbau und Einrichtung des Trainings an einem Ort, alles auf einen Blick ohne Scrollen.
 *  - Statusleiste: Monitor, Instruktor, Publikum, Kameras, Mikrofone, öffentlicher Zugang, Medienserver, Speicher
 *  - Bildquellen (Live-Werte, Kameraverwaltung) · Mikrofone · Zugang (Links + QR-Code fürs Handy) · Geräte · System
 * Nach dem Aufbau läuft alles über die Instruktor-Ansicht (Steuerung, Aufnahme, Marker, Publikum).
 */
import '../av/av.css';
import '../av/panel.css';
import './center.css';
import { btn, h } from '../av/dom';
import { api, connectHub, getInfo, getSystem, HubInfo, HubState, SystemInfo } from '../av/hub';
import { buildMics } from '../av/mics-ui';
import { buildAccess, LinkKey, linkIcon, PAGE_PATH } from './access';
import { buildSources, fmtSince, reachLevel } from './sources';

const main = document.getElementById('main')!;
const conn = document.getElementById('conn')!;

let hub: HubState | null = null;
let info: HubInfo | null = null;
let sys: SystemInfo | null = null;

const ROLE: Record<string, { label: string; link?: LinkKey }> = {
  monitor: { label: 'Monitor', link: 'monitor' },
  instructor: { label: 'Instruktor', link: 'instructor' },
  audience: { label: 'Publikum', link: 'audience' },
  center: { label: 'Zentrale', link: 'center' },
};

// ───────── Statusleiste ─────────
type Level = 'ok' | 'wait' | 'bad' | 'off';
/** hint: Einzelheiten als Tooltip – auf der Kachel steht nur der Zustand */
interface Tile { key: string; title: string; level: Level; value: string; hint?: string; link?: LinkKey }
const tilesEl = h('div', { class: 'tiles' });

function tiles(s: SystemInfo, st: HubState | null): Tile[] {
  const p = s.presence;
  const n = (k: string) => p[k] ?? 0;
  const remoteAudience = s.clients.filter((c) => c.role === 'audience' && c.remote).length;
  const mon = s.streams.monitor;
  const cams = s.cameras.filter((c) => c.kind !== 'mic');
  const camsLive = cams.filter((c) => s.streams[c.id]?.ready).length;
  const lost = cams.filter((c) => reachLevel(s.reach[c.id]) === 0);
  const weak = cams.filter((c) => reachLevel(s.reach[c.id]) === 1);
  const t = s.tunnel;
  const stage = st?.stage ?? s.stage;
  const out: Tile[] = [];

  out.push({
    key: 'monitor', title: 'Monitor', link: 'monitor',
    level: n('monitor') && mon?.ready ? 'ok' : n('monitor') || mon?.ready ? 'wait' : 'bad',
    value: n('monitor') ? 'verbunden' : 'getrennt',
    hint: mon?.ready ? `Spiegelung live${mon.video?.width ? ` · ${mon.video.width}×${mon.video.height}` : ''}` : 'keine Spiegelung',
  });
  out.push({
    key: 'instructor', title: 'Instruktor', link: 'instructor',
    level: n('instructor') ? 'ok' : 'off',
    value: n('instructor') ? `${n('instructor')} verbunden` : 'keiner',
    hint: n('instructor') ? s.clients.filter((c) => c.role === 'instructor').map((c) => c.device).join(', ') : 'Steuerung am Handy/Tablet',
  });
  out.push({
    key: 'audience', title: 'Publikum', link: 'audience',
    level: n('audience') ? 'ok' : 'off',
    value: n('audience') ? `${n('audience')} offen` : 'nicht offen',
    hint: [remoteAudience ? `${remoteAudience} über Tunnel` : '',
      stage.mode === 'replay' ? `Wiederholung: ${stage.replay?.title ?? ''}` : `Live · ${stage.layout === 'focus' ? 'Großbild' : 'Raster'}`].filter(Boolean).join(' · '),
  });
  out.push({
    key: 'cams', title: 'Kameras',
    level: !cams.length ? 'off' : camsLive < cams.length || lost.length ? 'bad' : weak.length ? 'wait' : 'ok',
    value: cams.length ? `${camsLive}/${cams.length} live` : 'keine',
    hint: lost.length ? `nicht erreichbar: ${lost.map((c) => c.name).join(', ')}`
      : weak.length ? `schwacher Empfang: ${weak.map((c) => c.name).join(', ')}` : cams.length ? 'Empfang gut' : 'unter „Bildquellen“ hinzufügen',
  });
  const mics = s.cameras.filter((c) => c.kind === 'mic');
  const micsLive = mics.filter((c) => s.streams[c.id]?.ready).length;
  out.push({
    key: 'mics', title: 'Mikrofone',
    level: !mics.length ? 'off' : micsLive < mics.length ? 'bad' : 'ok',
    value: mics.length ? `${micsLive}/${mics.length} aktiv` : 'keine',
    hint: mics.length ? mics.map((m) => m.name).join(', ') : 'unter „Mikrofone“ hinzufügen',
  });
  out.push({
    key: 'tunnel', title: 'Öffentlicher Zugang',
    level: t.url ? 'ok' : t.enabled === false ? 'off' : t.error ? 'bad' : 'wait',
    value: t.url ? 'online' : t.enabled === false ? 'aus' : t.error ? 'gestört' : 'startet …',
    hint: t.url ? t.url.replace('https://', '') : t.error ?? (t.enabled === false ? 'bei Bedarf unter „Zugang“ starten' : ''),
  });
  out.push({
    key: 'media', title: 'Medienserver',
    level: !s.media.available ? 'bad' : s.media.running ? 'ok' : 'wait',
    value: !s.media.available ? 'fehlt' : s.media.running ? 'läuft' : 'startet …',
    hint: s.media.running ? `MediaMTX seit ${fmtSince(s.media.started_ms)}${s.media.restarts ? ` · ${s.media.restarts}× neu gestartet` : ''}` : 'MediaMTX',
  });
  out.push({
    key: 'disk', title: 'Speicher',
    level: s.disk.free_gb < 5 ? 'bad' : s.disk.free_gb < 20 ? 'wait' : 'ok',
    value: `${s.disk.free_gb.toLocaleString('de-AT')} GB frei`,
    hint: `von ${s.disk.total_gb.toLocaleString('de-AT')} GB`,
  });
  return out;
}

let tilesSig = '';
function renderTiles() {
  if (!sys) return;
  const list = tiles(sys, hub);
  const sig = JSON.stringify(list);
  if (sig === tilesSig) return;
  tilesSig = sig;
  tilesEl.replaceChildren(...list.map((t) => h('div', { class: `tile-s lv-${t.level}`, title: t.hint || undefined },
    h('div', { class: 'tt' }, h('i', { class: `dot ${t.level === 'off' ? '' : t.level}` }), h('span', {}, t.title),
      t.link ? h('a', { class: 'open', href: PAGE_PATH[t.link], target: '_blank', rel: 'noopener', title: `${t.title} öffnen` }, '↗') : null),
    h('b', {}, t.value))));
}

// ───────── Verbundene Geräte ─────────
const clientsEl = h('div');
const secClients = h('section', { id: 'geraete' }, h('h2', {}, 'Verbundene Geräte'), clientsEl);
let clientsSig = '';
function renderClients() {
  if (!sys) return;
  const list = sys.clients.filter((c) => ROLE[c.role]);
  const sig = JSON.stringify([list, Math.floor(Date.now() / 60000)]);
  if (sig === clientsSig) return;
  clientsSig = sig;
  clientsEl.replaceChildren(...(list.length ? list.map((c) => {
    const r = ROLE[c.role];
    return h('div', { class: 'cam' },
      r.link ? linkIcon(r.link) : h('span', { class: 'ico' }),
      h('div', { class: 'meta' }, h('b', {}, r.label),
        h('small', {}, `${c.device} · ${c.remote ? `über Tunnel (${c.ip})` : c.ip ? `lokal ${c.ip}` : 'lokal'}`)),
      h('span', { class: 'note', title: new Date(c.since).toLocaleString('de-AT') }, `seit ${fmtSince(c.since)}`));
  }) : [h('div', { class: 'note' }, 'Keine Ansicht verbunden.')]));
}

// ───────── System ─────────
const sysEl = h('div');
const secSystem = h('section', { id: 'system' }, h('h2', {}, 'System'), sysEl);
const sysMsg = h('div');
async function restart(what: 'media' | 'tunnel') {
  const q = what === 'media'
    ? 'Medienserver neu starten? Alle Live-Bilder sind für einige Sekunden weg.'
    : 'Tunnel neu starten? Die öffentliche Adresse ändert sich – geteilte Links funktionieren danach nicht mehr.';
  if (!confirm(q)) return;
  try {
    await api(`/api/system/${what}/restart`, 'POST');
    sysMsg.replaceChildren(h('div', { class: 'ok' }, what === 'media' ? 'Medienserver startet neu …' : 'Tunnel startet neu …'));
    setTimeout(() => sysMsg.replaceChildren(), 6000);
  } catch (e) { sysMsg.replaceChildren(h('div', { class: 'err' }, (e as Error).message)); }
}
/** ok: grün, false: rot, 'off': grau (absichtlich aus), 'wait': gelb */
const tool = (ok: boolean | 'off' | 'wait', name: string, detail: string, act?: Node) =>
  h('div', { class: 'cam' }, h('i', { class: `dot ${ok === 'off' ? '' : ok === 'wait' ? 'wait' : ok ? 'ok' : 'bad'}` }),
    h('div', { class: 'meta' }, h('b', {}, name), h('small', {}, detail)), act ?? h('span'));

let sysSig = '';
function renderSystem() {
  if (!sys) return;
  const s = sys;
  const sig = JSON.stringify([s.tools, s.media, s.tunnel.running, s.tunnel.url, s.hub, s.accessKey, Math.floor(Date.now() / 60000)]);
  if (sig === sysSig) return;
  sysSig = sig;
  sysEl.replaceChildren(
    tool(true, 'Hub', `läuft seit ${fmtSince(s.hub.started_ms)} · Port ${s.hub.port}`),
    tool(s.media.available && s.media.running, 'Medienserver (MediaMTX)',
      !s.media.available ? 'nicht installiert – keine Kamerabilder' : s.media.running
        ? `läuft seit ${fmtSince(s.media.started_ms)}${s.media.restarts ? ` · ${s.media.restarts}× neu gestartet` : ''}` : 'startet …',
      s.media.available ? btn('↻ Neu starten', () => void restart('media'), 'btn small') : undefined),
    tool(s.tools.ffmpeg, 'ffmpeg', s.tools.ffmpeg ? 'Aufnahme, Export, Testbild, Mikrofone' : 'fehlt – keine Aufnahme möglich'),
    ...(s.tunnel.running ? [tool(true, 'Tunnel', 'neue öffentliche Adresse erzwingen', btn('↻ Neu starten', () => void restart('tunnel'), 'btn small'))] : []),
    sysMsg,
    h('div', { class: 'note' }, 'Adressen: ', ...s.hub.lan.flatMap((u, i) => [i ? ', ' : '', h('code', {}, u.replace('http://', ''))])),
    h('div', { class: 'note' }, 'Zugangsschlüssel (Tunnel): ', h('code', {}, s.accessKey ?? '– (nur lokal sichtbar)')),
  );
}

// ───────── Aufbau ─────────
const sources = buildSources();
sources.setRefresh(refreshSystem);
const mics = buildMics();
mics.el.id = 'mikrofone';
const access = buildAccess();
// Statusleiste oben, darunter drei Spalten; jeder Bereich scrollt für sich, die Seite nicht
main.append(tilesEl,
  h('div', { class: 'col' }, sources.el, mics.el),
  h('div', { class: 'col' }, access.el),
  h('div', { class: 'col' }, secClients, secSystem));

async function refreshSystem() {
  try {
    sys = await getSystem();
  } catch { return; }
  renderTiles();
  sources.update(sys);
  renderClients();
  renderSystem();
}

function applyHub(s: HubState) {
  hub = s;
  mics.update(s);
  access.update(s);
  renderTiles();
}

async function start() {
  info = await getInfo().catch(() => null);
  access.setInfo(info);
  if (info) applyHub(info);
  connectHub(applyHub, (ok) => {
    conn.innerHTML = ok ? '<i class="dot ok"></i> Hub verbunden' : '<i class="dot bad"></i> Hub getrennt';
    if (ok) void refreshSystem();
  }, 'center');
  await refreshSystem();
  setInterval(() => { if (!document.hidden) void refreshSystem(); }, 2000);
}
void start();
