/**
 * Zentrale (center.html): Gesamtstatus und Einrichtung von MJ_RESQSIM an einem Ort.
 *  - Übersicht: Monitor, Instruktor, Debriefer, Publikum, Aufnahme, Kameras, öffentlicher Zugang, Medienserver, Speicher
 *  - Bildquellen mit Live-Werten (Auflösung, Datenrate, Empfang) und Kameraverwaltung
 *  - Mikrofone, verbundene Geräte, Zugang (Links + QR-Code fürs Handy), System & Einstellungen
 * Die Bühne, Aufnahme und Marker bleiben im Debriefer – hier wird eingerichtet und überwacht.
 */
import '../av/av.css';
import '../av/panel.css';
import './center.css';
import { btn, h } from '../av/dom';
import { api, connectHub, getInfo, getSystem, HubInfo, HubState, SystemInfo } from '../av/hub';
import { buildMics } from '../av/mics-ui';
import { fmtDur } from '../av/recording-ui';
import { buildAccess, LinkKey, linkIcon, PAGE_PATH } from './access';
import { buildSources, fmtRate, fmtSince, reachLevel } from './sources';

const main = document.getElementById('main')!;
const conn = document.getElementById('conn')!;
const recPill = document.getElementById('recPill')!;

let hub: HubState | null = null;
let info: HubInfo | null = null;
let sys: SystemInfo | null = null;

const ROLE: Record<string, { label: string; link?: LinkKey }> = {
  monitor: { label: 'Monitor', link: 'monitor' },
  instructor: { label: 'Instruktor', link: 'instructor' },
  debrief: { label: 'Debriefer', link: 'debrief' },
  audience: { label: 'Publikum', link: 'audience' },
  review: { label: 'Aufnahme ansehen' },
  center: { label: 'Zentrale', link: 'center' },
};

// ───────── Übersicht ─────────
type Level = 'ok' | 'wait' | 'bad' | 'off';
interface Tile { key: string; title: string; level: Level; value: string; sub?: string; link?: LinkKey; jump?: string }
const tilesEl = h('div', { class: 'tiles' });
const overview = h('section', { id: 'uebersicht', class: 'wide' }, h('h2', {}, 'Übersicht'), tilesEl);

function tiles(s: SystemInfo, st: HubState | null): Tile[] {
  const p = s.presence;
  const n = (k: string) => p[k] ?? 0;
  const remoteAudience = s.clients.filter((c) => c.role === 'audience' && c.remote).length;
  const mon = s.streams.monitor;
  const cams = s.cameras.filter((c) => c.kind !== 'mic');
  const camsLive = cams.filter((c) => s.streams[c.id]?.ready).length;
  const lost = cams.filter((c) => reachLevel(s.reach[c.id]) === 0);
  const weak = cams.filter((c) => reachLevel(s.reach[c.id]) === 1);
  const rec = s.recording;
  const t = s.tunnel;
  const stage = st?.stage ?? s.stage;
  const out: Tile[] = [];

  out.push({
    key: 'monitor', title: 'Monitor', link: 'monitor', jump: 'quellen',
    level: n('monitor') && mon?.ready ? 'ok' : n('monitor') || mon?.ready ? 'wait' : 'bad',
    value: n('monitor') ? 'verbunden' : 'nicht verbunden',
    sub: mon?.ready ? `Spiegelung live${mon.video?.width ? ` · ${mon.video.width}×${mon.video.height}` : ''}` : 'keine Spiegelung',
  });
  out.push({
    key: 'instructor', title: 'Instruktor', link: 'instructor', jump: 'geraete',
    level: n('instructor') ? 'ok' : 'off',
    value: n('instructor') ? `${n('instructor')} verbunden` : 'keiner verbunden',
    sub: n('instructor') ? s.clients.filter((c) => c.role === 'instructor').map((c) => c.device).join(', ') : 'Steuerung am Handy/Tablet',
  });
  out.push({
    key: 'debrief', title: 'Debriefer', link: 'debrief', jump: 'geraete',
    level: n('debrief') ? 'ok' : 'off',
    value: n('debrief') ? `${n('debrief')} offen` : 'nicht offen',
    sub: n('review') ? `${n('review')} Aufnahme${n('review') === 1 ? '' : 'n'} in Ansicht` : 'Bühne, Aufnahme, Marker',
  });
  out.push({
    key: 'audience', title: 'Publikum', link: 'audience', jump: 'geraete',
    level: n('audience') ? 'ok' : 'off',
    value: n('audience') ? `${n('audience')} offen${remoteAudience ? ` (${remoteAudience} über Tunnel)` : ''}` : 'nicht offen',
    sub: stage.mode === 'replay' ? `↺ Wiederholung: ${stage.replay?.title ?? ''}` : `Live · ${stage.layout === 'focus' ? 'Großbild' : 'Raster'}${stage.banner ? ' · Einblendung' : ''}`,
  });
  out.push({
    key: 'rec', title: 'Aufnahme', link: 'debrief',
    level: rec?.active ? 'ok' : rec?.state === 'finalizing' ? 'wait' : s.tools.ffmpeg ? 'off' : 'bad',
    value: rec?.active ? `● läuft ${rec.started_ms ? fmtDur((Date.now() - rec.started_ms) / 1000) : ''}` : rec?.state === 'finalizing' ? 'wird fertiggestellt' : 'aus',
    sub: rec?.active ? (rec.title || '') : s.tools.ffmpeg ? 'Start im Debriefer' : 'ffmpeg fehlt',
  });
  out.push({
    key: 'cams', title: 'Kameras', jump: 'quellen',
    level: !cams.length ? 'off' : camsLive < cams.length || lost.length ? 'bad' : weak.length ? 'wait' : 'ok',
    value: cams.length ? `${camsLive}/${cams.length} live` : 'keine eingerichtet',
    sub: lost.length ? `nicht erreichbar: ${lost.map((c) => c.name).join(', ')}`
      : weak.length ? `schwacher Empfang: ${weak.map((c) => c.name).join(', ')}` : cams.length ? 'Empfang gut' : 'in „Bildquellen“ hinzufügen',
  });
  const mics = s.cameras.filter((c) => c.kind === 'mic');
  if (mics.length) {
    const micsLive = mics.filter((c) => s.streams[c.id]?.ready).length;
    out.push({
      key: 'mics', title: 'Mikrofone', jump: 'mikrofone',
      level: micsLive < mics.length ? 'bad' : 'ok', value: `${micsLive}/${mics.length} aktiv`, sub: mics.map((m) => m.name).join(', '),
    });
  }
  out.push({
    key: 'tunnel', title: 'Öffentlicher Zugang', jump: 'zugang',
    level: t.url ? 'ok' : t.enabled === false ? 'off' : t.error ? 'bad' : 'wait',
    value: t.url ? 'online' : t.enabled === false ? 'aus' : t.error ? 'gestört' : 'startet …',
    sub: t.url ? t.url.replace('https://', '') : t.error ?? (t.enabled === false ? 'bei Bedarf unter „Zugang“ starten' : ''),
  });
  out.push({
    key: 'media', title: 'Medienserver', jump: 'system',
    level: !s.media.available ? 'bad' : s.media.running ? 'ok' : 'wait',
    value: !s.media.available ? 'nicht installiert' : s.media.running ? 'läuft' : 'startet …',
    sub: s.media.running ? `seit ${fmtSince(s.media.started_ms)}${s.media.restarts ? ` · ${s.media.restarts}× neu gestartet` : ''}` : 'MediaMTX',
  });
  out.push({
    key: 'disk', title: 'Speicher', jump: 'system',
    level: s.disk.free_gb < 5 ? 'bad' : s.disk.free_gb < 20 ? 'wait' : 'ok',
    value: `${s.disk.free_gb.toLocaleString('de-AT')} GB frei`,
    sub: `von ${s.disk.total_gb.toLocaleString('de-AT')} GB${s.disk.free_gb < 20 ? ' – bald alte Aufnahmen löschen' : ''}`,
  });
  return out;
}

function renderTiles() {
  if (!sys) return;
  tilesEl.replaceChildren(...tiles(sys, hub).map((t) => {
    const el = h('div', { class: `tile-s lv-${t.level}` },
      h('div', { class: 'tt' }, h('i', { class: `dot ${t.level === 'off' ? '' : t.level}` }), h('span', {}, t.title),
        t.link ? h('a', { class: 'open', href: PAGE_PATH[t.link], target: '_blank', rel: 'noopener', title: `${t.title} öffnen` }, '↗') : null),
      h('b', {}, t.value), h('small', {}, t.sub ?? ''));
    if (t.jump) {
      el.classList.add('jump');
      el.addEventListener('click', (e) => {
        if ((e.target as HTMLElement).closest('a')) return;
        document.getElementById(t.jump!)?.scrollIntoView({ behavior: 'smooth', block: 'start' });
      });
    }
    return el;
  }));
}

// ───────── Verbundene Geräte ─────────
const clientsEl = h('div');
const secClients = h('section', { id: 'geraete' }, h('h2', {}, 'Verbundene Geräte'), clientsEl);
function renderClients() {
  if (!sys) return;
  const list = sys.clients;
  clientsEl.replaceChildren(...(list.length ? list.map((c) => {
    const r = ROLE[c.role] ?? { label: c.role };
    return h('div', { class: 'cam' },
      r.link ? linkIcon(r.link) : h('span', { class: 'ico' }, '🎬'),
      h('div', { class: 'meta' }, h('b', {}, r.label),
        h('small', {}, `${c.device} · ${c.remote ? `über Tunnel (${c.ip})` : c.ip ? `lokal ${c.ip}` : 'lokal'}`)),
      h('span', { class: 'note', title: new Date(c.since).toLocaleString('de-AT') }, `seit ${fmtSince(c.since)}`));
  }) : [h('div', { class: 'note' }, 'Keine Ansicht verbunden.')]),
  h('div', { class: 'note' }, 'Monitor und Instruktor zählen über die Gerätesteuerung, die übrigen Seiten melden sich beim Hub an.'));
}

// ───────── System & Einstellungen ─────────
const sysEl = h('div');
const secSystem = h('section', { id: 'system' }, h('h2', {}, 'System & Einstellungen'), sysEl);
const retention = h('input', { type: 'number', min: '0', max: '3650', class: 'days' }) as HTMLInputElement;
const retentionMsg = h('div');
retention.addEventListener('change', async () => {
  try {
    const r = await api<{ retention_days: number; removed: string[] }>('/api/settings', 'PATCH', { retention_days: Number(retention.value) });
    retentionMsg.replaceChildren(h('div', { class: 'ok' }, r.removed.length ? `Gespeichert. Gelöscht: ${r.removed.join(', ')}` : 'Gespeichert.'));
    setTimeout(() => retentionMsg.replaceChildren(), 4000);
  } catch (e) { retentionMsg.replaceChildren(h('div', { class: 'err' }, (e as Error).message)); }
});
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
const tool = (ok: boolean | 'off' | 'wait', name: string, extra: (Node | string)[] = []) =>
  h('div', { class: 'cam' }, h('i', { class: `dot ${ok === 'off' ? '' : ok === 'wait' ? 'wait' : ok ? 'ok' : 'bad'}` }), h('div', { class: 'meta' }, h('b', {}, name), ...extra));

async function tunnelOnOff(start: boolean) {
  if (!start && !confirm('Tunnel stoppen? Alle, die über die öffentliche Adresse verbunden sind, verlieren die Verbindung.')) return;
  try {
    await api(`/api/system/tunnel/${start ? 'start' : 'stop'}`, 'POST');
    void refreshSystem();
  } catch (e) { sysMsg.replaceChildren(h('div', { class: 'err' }, (e as Error).message)); }
}

let sysSig = '';
function renderSystem() {
  if (!sys) return;
  const s = sys;
  const sig = JSON.stringify([s.tools, s.media, s.tunnel.running, s.tunnel.enabled, s.tunnel.url, s.tunnel.error, s.tunnel.restarts, s.hub, s.accessKey, s.disk,
    Math.floor(Date.now() / 60000)]);
  if (document.activeElement !== retention) retention.value = String(s.settings.retention_days);
  if (sig === sysSig) return;
  sysSig = sig;
  sysEl.replaceChildren(
    tool(true, 'Hub', [h('small', {}, `läuft seit ${fmtSince(s.hub.started_ms)} · Port ${s.hub.port}`)]),
    tool(s.media.available && s.media.running, 'Medienserver (MediaMTX)', [
      h('small', {}, !s.media.available ? 'nicht installiert – keine Kamerabilder' : s.media.running
        ? `läuft seit ${fmtSince(s.media.started_ms)}${s.media.restarts ? ` · ${s.media.restarts}× neu gestartet` : ''}` : 'startet …')]),
    ...(s.media.available ? [h('div', { class: 'row indent' }, btn('↻ Medienserver neu starten', () => void restart('media'), 'btn small'))] : []),
    tool(s.tools.ffmpeg, 'ffmpeg', [h('small', {}, s.tools.ffmpeg ? 'Aufnahme, Export, Testbild, Mikrofone' : 'fehlt – keine Aufnahme möglich')]),
    tool(s.tunnel.url ? true : s.tunnel.enabled === false ? 'off' : s.tunnel.error ? false : 'wait', 'Cloudflare-Tunnel', [h('small', {}, !s.tools.cloudflared ? 'cloudflared nicht installiert'
      : s.tunnel.enabled === false ? 'aus – nur lokales Netz' : s.tunnel.url ? `online${s.tunnel.restarts ? ` · ${s.tunnel.restarts}× neu verbunden` : ''}`
      : s.tunnel.error ?? 'startet …')]),
    ...(s.tools.cloudflared ? [h('div', { class: 'row indent' },
      s.tunnel.enabled === false
        ? btn('▶ Tunnel starten', () => void tunnelOnOff(true), 'btn small primary')
        : btn('■ Tunnel stoppen', () => void tunnelOnOff(false), 'btn small'),
      ...(s.tunnel.running ? [btn('↻ neu starten (neue Adresse)', () => void restart('tunnel'), 'btn small')] : []))] : []),
    sysMsg,
    h('h2', { class: 'sub' }, 'Netzwerk'),
    h('div', { class: 'note' }, 'Adressen dieses Laptops: ', ...s.hub.lan.flatMap((u, i) => [i ? ', ' : '', h('code', {}, u.replace('http://', ''))])),
    h('div', { class: 'note' }, 'Zugangsschlüssel (für den Zugriff über den Tunnel): ', h('code', {}, s.accessKey ?? '– (nur lokal sichtbar)')),
    h('h2', { class: 'sub' }, 'Aufnahmen'),
    h('div', { class: 'note' }, `Speicher: ${s.disk.free_gb.toLocaleString('de-AT')} GB von ${s.disk.total_gb.toLocaleString('de-AT')} GB frei`),
    h('label', { class: 'note retention' }, 'Automatisch löschen nach ', retention, ' Tagen (0 = nie) · ★ Bibliothek ausgenommen'),
    retentionMsg,
  );
}

// ───────── Aufbau ─────────
const sources = buildSources();
sources.setRefresh(refreshSystem);
const mics = buildMics();
mics.el.id = 'mikrofone';
const access = buildAccess();
// zwei Spalten, jede für sich gestapelt (keine Lücken bei unterschiedlich hohen Bereichen); schmal: untereinander
main.append(overview,
  h('div', { class: 'col' }, sources.el, mics.el, secSystem),
  h('div', { class: 'col' }, access.el, secClients));

// Navigation (Sprungmarken) in der Kopfzeile
const nav = document.getElementById('nav')!;
for (const [id, label] of [['uebersicht', 'Übersicht'], ['quellen', 'Bildquellen'], ['zugang', 'Zugang'], ['mikrofone', 'Mikrofone'],
  ['geraete', 'Geräte'], ['system', 'System']] as const) {
  nav.append(h('a', { href: `#${id}` }, label));
}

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
  const r = s.recording;
  recPill.hidden = !r?.active;
  renderTiles();
}

setInterval(() => {
  const r = hub?.recording;
  if (r?.active && r.started_ms) recPill.textContent = `● REC ${fmtDur((Date.now() - r.started_ms) / 1000)}`;
}, 500);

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
