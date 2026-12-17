/**
 * Zentrale · System & Diagnose (Klick auf die Systemanzeige in der Kopfzeile):
 *  - Netzwerk-Check: Laptop im Netz, Kameras erreichbar, Geräte erreichen den Laptop, Internet, öffentlicher Zugang –
 *    jeweils mit Abhilfe in Klartext
 *  - Ereignisse: wer kam/ging, Bild da/weg, Kamera antwortet nicht … (Filter „Nur Probleme“)
 *  - System: Hub, Medienserver (neu starten), ffmpeg, öffentlicher Zugang, Speicherprognose,
 *    Diagnosepaket (ZIP ohne Passwörter), Zugangsschlüssel erneuern
 */
import { btn, h } from '@resqsim/web-shared/dom';
import { api, HubEvent, NetCheck, SystemInfo } from '@resqsim/web-shared/hub';
import { fmtHours, recordHours } from './planModel';
import { fmtSince } from './sources';
import { confirmDo, modal, toast } from './ui';

const MARK: Record<string, string> = { ok: '✓', warn: '!', bad: '!', info: 'i' };
const time = (t: number) => new Date(t).toLocaleTimeString('de-AT', { hour: '2-digit', minute: '2-digit' });

export function openDiagnose(getSys: () => SystemInfo | null, hubUp: () => boolean) {
  // ── Netzwerk-Check ──
  const netList = h('div', { class: 'checks' });
  const rerun = btn('Erneut prüfen', () => void runCheck(), 'btn small');
  async function runCheck() {
    rerun.disabled = true;
    netList.replaceChildren(h('div', { class: 'checking' }, h('div', { class: 'spinner', 'aria-hidden': 'true' }), 'Prüfe das Netz …'));
    try {
      const r = await api<NetCheck>('/api/system/netcheck');
      netList.replaceChildren(...r.checks.map((c) => h('div', { class: `chk ${c.level}` },
        h('span', { class: 'mk', 'aria-hidden': 'true' }, MARK[c.level]),
        h('div', {}, h('b', {}, c.title), h('span', {}, c.text), c.fix ? h('p', { class: 'fix' }, c.fix) : null))));
    } catch (e) {
      netList.replaceChildren(h('div', { class: 'msg' }, h('div', { class: 'err' }, (e as Error).message)));
    } finally { rerun.disabled = false; }
  }

  // ── Ereignisse ──
  let onlyProblems = false;
  const evList = h('ol', { class: 'events' });
  const fAll = btn('Alle', () => { onlyProblems = false; renderEvents(true); });
  const fProb = btn('Nur Probleme', () => { onlyProblems = true; renderEvents(true); });
  const seg = h('div', { class: 'seg' }, fAll, fProb);
  let evSig = '';
  function renderEvents(force = false) {
    const all: HubEvent[] = getSys()?.events ?? [];
    const list = onlyProblems ? all.filter((e) => e.level === 'bad' || e.level === 'warn') : all;
    const k = JSON.stringify([onlyProblems, list[0]?.t, list.length]);
    if (k === evSig && !force) return;
    evSig = k;
    fAll.classList.toggle('on', !onlyProblems);
    fProb.classList.toggle('on', onlyProblems);
    evList.replaceChildren(...(list.length ? list.map((e) => h('li', {},
      h('time', { datetime: new Date(e.t).toISOString() }, time(e.t)), h('i', { class: `dot ${e.level === 'info' ? '' : e.level === 'warn' ? 'wait' : e.level}` }),
      h('span', {}, e.text)))
      : [h('li', { class: 'none' }, onlyProblems ? 'Keine Probleme seit dem Start.' : 'Noch keine Ereignisse.')]));
  }

  // ── System ──
  const sysList = h('div', { class: 'list' });
  let sysSig = '';
  const line = (level: string, name: string, detail: string, act?: Node) =>
    h('div', { class: 'item' }, h('i', { class: `dot ${level}` }), h('div', { class: 'meta' }, h('b', {}, name), h('small', {}, detail)), act ?? h('span'));
  function renderSystem() {
    const s = getSys();
    pubAdmin.hidden = !s?.tunnel.url; // öffentlicher Link nur, solange der Tunnel läuft
    const up = hubUp();
    const hrs = s ? recordHours(s) : null;
    const k = JSON.stringify([up, s?.tools, s?.media, s?.tunnel.running, s?.disk, s?.accessKey, hrs && Math.round(hrs), Math.floor(Date.now() / 60000)]);
    if (k === sysSig) return;
    sysSig = k;
    if (!s) { sysList.replaceChildren(h('p', { class: 'note' }, 'Keine Verbindung zum Hub.')); return; }
    sysList.replaceChildren(
      line(up ? 'ok' : 'bad', 'Hub', up ? `läuft seit ${fmtSince(s.hub.started_ms)} · Port ${s.hub.port}` : 'getrennt'),
      line(!s.media.available ? 'bad' : s.media.running ? 'ok' : 'wait', 'Medienserver',
        !s.media.available ? 'nicht installiert – keine Kamerabilder' : s.media.running
          ? `läuft seit ${fmtSince(s.media.started_ms)}${s.media.restarts ? ` · ${s.media.restarts}× neu gestartet` : ''}` : 'startet …',
        s.media.available ? btn('Neu starten', () => confirmDo('Medienserver neu starten?',
          'Alle Live-Bilder sind für einige Sekunden weg. Nicht während einer Aufnahme.', 'Neu starten', () => restart('media')), 'btn small') : undefined),
      line(s.tools.ffmpeg ? 'ok' : 'bad', 'ffmpeg', s.tools.ffmpeg ? 'Aufnahme, Export, Testbild, Mikrofone' : 'fehlt – keine Aufnahme möglich'),
      line(s.tunnel.running ? 'ok' : '', 'Öffentlicher Zugang', s.tunnel.running ? 'läuft' : 'aus',
        s.tunnel.running ? btn('Neue Adresse', () => confirmDo('Neue öffentliche Adresse?', 'Geteilte Links funktionieren danach nicht mehr.',
          'Neu starten', () => restart('tunnel')), 'btn small') : undefined),
      line(hrs == null ? '' : hrs >= 2 ? 'ok' : 'wait', 'Speicher',
        hrs == null ? 'unbekannt' : `reicht für ca. ${fmtHours(hrs)} Aufnahme · ${s.disk.free_gb.toLocaleString('de-AT')} GB frei`),
      h('dl', {},
        h('dt', {}, 'Adressen'), h('dd', {}, ...s.hub.lan.flatMap((u, i) => [i ? ' ' : '', h('code', {}, u.replace('http://', ''))])),
        h('dt', {}, 'Zugangsschlüssel'), h('dd', {}, h('code', {}, s.accessKey ?? '– (nur lokal sichtbar)'))),
    );
  }
  async function restart(what: 'media' | 'tunnel') {
    try {
      await api(`/api/system/${what}/restart`, 'POST');
      toast(what === 'media' ? 'Medienserver startet neu …' : 'Öffentlicher Zugang startet neu …');
    } catch (e) { toast((e as Error).message); }
  }
  const pubAdmin = btn('Link für die Zentrale kopieren (öffentlich)', () => void copyAdmin('public'), 'btn');
  const tools = h('div', { class: 'tools' },
    h('a', { class: 'btn', href: '/api/system/diagnostics.zip', download: '' }, 'Diagnosepaket herunterladen (ZIP)'),
    btn('Zugangsschlüssel erneuern …', () => confirmDo('Zugangsschlüssel erneuern?',
      'Alle geteilten Links und Geräte, die öffentlich verbunden sind, brauchen danach den neuen Schlüssel. Lokal ändert sich nichts.',
      'Erneuern', async () => {
        try { await api('/api/system/access-key/renew', 'POST'); toast('Neuer Zugangsschlüssel aktiv'); } catch (e) { toast((e as Error).message); }
      }), 'btn'),
    btn('Link für die Zentrale kopieren (lokal)', () => void copyAdmin('lan'), 'btn'),
    pubAdmin,
    h('p', { class: 'note' }, 'Das Diagnosepaket enthält Systemzustand, Ereignisse und Logs – ohne Passwörter und ohne PIN. Zum Weitergeben, wenn etwas nicht ging. '
      + 'Der Link für die Zentrale erlaubt alles – nur an Vertrauenspersonen geben; „Neue Sitzung“ macht ihn ungültig.'));
  /** Link mit Admin-Schlüssel: lokal (gleiches Netz) oder öffentlich über den Tunnel (von überall) */
  async function copyAdmin(scope: 'lan' | 'public') {
    const s = getSys();
    const base = scope === 'public' ? s?.tunnel.url : s?.hub.lan.find((u) => !u.includes('//192.168.56.')) ?? s?.hub.lan[0];
    if (!s?.access || !base) { toast(scope === 'public' ? 'Öffentlicher Zugang läuft nicht – erst unter „Geräte verbinden“ starten' : 'Kein Link verfügbar'); return; }
    const u = `${base}/?t=${s.access.tokens.admin}`;
    try { await navigator.clipboard.writeText(u); toast(scope === 'public' ? 'Öffentlicher Link kopiert' : 'Link kopiert'); } catch { toast(u); }
  }

  const grid = h('div', { class: 'diag' },
    h('section', { class: 'pane' }, h('div', { class: 'ph' }, h('h3', {}, 'Netzwerk-Check'), h('span', { class: 'sp' }), rerun), netList),
    h('section', { class: 'pane' }, h('div', { class: 'ph' }, h('h3', {}, 'Ereignisse'), h('span', { class: 'sp' }), seg), evList),
    h('section', { class: 'pane' }, h('div', { class: 'ph' }, h('h3', {}, 'System')), sysList, tools));

  modal('System & Diagnose', [grid], [{ label: 'Schließen' }], 'xl');
  renderEvents(true);
  renderSystem();
  void runCheck();
  // solange offen: Ereignisse und Systemwerte mitlaufen lassen
  const t = setInterval(() => {
    if (!grid.isConnected) { clearInterval(t); return; }
    renderEvents();
    renderSystem();
  }, 1000);
}
