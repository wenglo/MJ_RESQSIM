/**
 * Zentrale · „Netzwerk“ (Stufe 1, mit jedem Router): schmales Band über ganze Breite zwischen Startklar-Leiste und den
 * Bereichen – das Netz ist die Grundlage für alles darunter.
 *  - drei Felder: Router (Antwortzeit, Link zur Oberfläche) · Laptop (Kabel/WLAN, Band, Signal) · Geräte im Netz (Anzahl)
 *  - Probleme (rot/gelb) als kurze Zeilen im Band, jeweils mit Abhilfe
 *  - „Details“: Dialog mit allen Werten, Tipps und der Geräteliste (Kameras und Ansichten über die IP-Adresse zugeordnet)
 * Die Werte misst der Hub laufend (resqsim_hub/network.py); die Seite zeigt nur an.
 */
import { btn, h } from '@resqsim/web-shared/dom';
import { NetInfo, SystemInfo } from '@resqsim/web-shared/hub';
import { modal } from './ui';

type Gw = NonNullable<NetInfo['gateway']>;
type Dev = NonNullable<NetInfo['devices']>[number];

/** Verbindung zum Router: 3 = gut, 2 = mittel, 1 = schwach, 0 = keine Antwort (Schwellen wie die Hinweise im Hub) */
export function gwLevel(g: Gw | null | undefined): number | null {
  if (!g || !g.samples) return null;
  if (g.avg_ms == null) return 0;
  if ((g.loss_pct ?? 0) >= 20 || g.avg_ms > 100) return 1;
  if ((g.loss_pct ?? 0) > 0 || g.avg_ms > 30 || (g.jitter_ms ?? 0) > 25) return 2;
  return 3;
}
/** WLAN-Signal in Prozent → 3/2/1 */
const sigLevel = (p: number | null | undefined) => p == null ? null : p >= 65 ? 3 : p >= 40 ? 2 : 1;
const LEVEL_TEXT = ['keine Antwort', 'schwach', 'mittel', 'gut'];
const BAND: Record<string, string> = { '2.4': '2,4 GHz', 5: '5 GHz', 6: '6 GHz' };
const ms = (x: number | null | undefined) => x == null ? '–' : `${x < 10 ? x.toLocaleString('de-AT', { maximumFractionDigits: 1 }) : Math.round(x)} ms`;
const mbit = (x: number | null | undefined) => x == null ? '' : x >= 1000 ? `${(x / 1000).toLocaleString('de-AT', { maximumFractionDigits: 1 })} Gbit/s` : `${Math.round(x)} Mbit/s`;
const join = (xs: (string | number | null | undefined | false)[]) => xs.filter(Boolean).join(' · ');

/** Kurzbeschreibung der Verbindung des Laptops, z. B. „WLAN „RESQSIM“ · 5 GHz“ oder „Kabel · 1 Gbit/s“ */
export function linkText(n: NetInfo | undefined): string {
  if (!n?.link) return 'kein Netzwerk';
  if (n.link.type === 'lan') return join(['Kabel', mbit(n.link.speed_mbps)]);
  const w = n.wlan;
  return join([`WLAN${w?.ssid ? ` „${w.ssid}“` : ''}`, w?.band && BAND[w.band]]);
}

const bars = (lvl: number | null, label: string, title: string) => lvl == null
  ? h('span', { class: 'reach' }, label)
  : h('span', { class: `reach l${lvl}`, title }, h('span', { class: `bars l${lvl}`, 'aria-hidden': 'true' }, h('i'), h('i'), h('i')), label);

const devName = (d: Dev) => d.kind === 'camera' ? `Kamera „${d.name}“` : d.kind === 'view' ? d.name : d.private ? 'Handy oder Tablet' : 'Unbekanntes Gerät';
const devDetail = (d: Dev) => join([d.ip, d.kind === 'other' && d.private && 'private WLAN-Adresse', d.seen === false && 'noch nicht gesehen']);
const devKind = (d: Dev) => d.kind === 'camera' ? 'Kamera' : d.kind === 'view' ? 'Ansicht' : 'Sonstiges';

/** „1 Kamera · 2 Ansichten · 2 weitere“ */
function devSummary(ds: Dev[]): string {
  const c = ds.filter((d) => d.kind === 'camera').length;
  const v = ds.filter((d) => d.kind === 'view').length;
  const o = ds.length - c - v;
  return join([c && `${c} ${c === 1 ? 'Kamera' : 'Kameras'}`, v && `${v} ${v === 1 ? 'Ansicht' : 'Ansichten'}`,
    o && `${o} ${c || v ? 'weitere' : o === 1 ? 'Gerät' : 'Geräte'}`]) || 'noch keine gesehen';
}

const cell = (label: string, value: (Node | string)[], sub: string, extra?: Node) =>
  h('div', { class: 'nc' }, h('span', { class: 'nl' }, label), h('span', { class: 'nv' }, ...value), h('small', {}, sub), ...(extra ? [extra] : []));

/** Inhalt des Dialogs „Netzwerk“: Hinweise und Tipps, Router, Laptop, Geräte im Netz */
function details(n: NetInfo | undefined): Node[] {
  if (!n?.link) return [h('p', {}, n ? 'Kein Router gefunden – WLAN verbinden oder Netzwerkkabel zum Router anstecken.' : 'Netzwerk wird geprüft …')];
  const g = n.gateway;
  const w = n.wlan;
  const hints = (n.hints ?? []).map((x) => h('div', { class: `hint ${x.level}` }, h('b', {}, x.text), x.fix ? h('span', {}, x.fix) : ''));
  const row = (k: string, v: string) => [h('dt', {}, k), h('dd', {}, v || '–')];
  const devs = (n.devices ?? []).filter((d) => d.kind !== 'router');
  return [
    ...(hints.length ? [h('div', { class: 'nethints' }, ...hints)] : []),
    h('dl', { class: 'netdl' },
      ...row('Router', join([g?.ip ?? n.link.gateway, g?.avg_ms != null && `Ø ${ms(g.avg_ms)}`, g?.jitter_ms != null && `Schwankung ${ms(g.jitter_ms)}`,
        g?.loss_pct != null && `${g.loss_pct} % Aussetzer`])),
      ...row('Laptop', join([linkText(n), n.link.ip])),
      ...(n.link.type === 'wlan' && w ? row('WLAN', join([w.channel && `Kanal ${w.channel}`, w.radio, w.signal != null && `Signal ${w.signal} %`,
        w.rssi != null && `${w.rssi} dBm`, w.rx_mbps && mbit(w.rx_mbps)])) : row('Adapter', join([n.link.adapter, mbit(n.link.speed_mbps)])))),
    h('h3', { class: 'sub' }, devs.length ? `Geräte im Netz (${devs.length})` : 'Geräte im Netz'),
    devs.length
      ? h('div', { class: 'list' }, ...devs.map((d) => h('div', { class: `item dev${d.seen === false ? ' off' : ''}`, title: d.mac ?? '' },
        h('i', { class: `dot ${d.seen === false ? '' : 'ok'}` }), h('div', { class: 'meta' }, h('b', {}, devName(d)), h('small', {}, devDetail(d))),
        h('span', { class: `kind k-${d.kind}` }, devKind(d)))))
      : h('p', { class: 'note' }, 'Noch keine anderen Geräte gesehen. Geräte erscheinen, sobald sie mit dem Laptop Daten austauschen.'),
  ];
}

export function buildNetwork() {
  const cells = h('div', { class: 'cells' }, h('div', { class: 'nc' }, h('span', { class: 'nl' }, 'Router'), h('span', { class: 'nv' }, 'wird geprüft …')));
  const tips = h('div', { class: 'nethints' });
  const el = h('section', { id: 'netzwerk', 'aria-label': 'Netzwerk' }, h('h2', {}, 'Netzwerk'), cells, tips);

  let last: NetInfo | undefined;
  let body: HTMLElement | null = null; // Inhalt des offenen Dialogs – wird mit aktualisiert
  const open = () => {
    body = h('div', { class: 'netdetails' }, ...details(last));
    modal('Netzwerk', [body], [{ label: 'Schließen' }], true);
  };

  let sig = '';
  return {
    el,
    update(s: SystemInfo) {
      const n = s.net;
      last = n;
      const k = JSON.stringify(n ? { ...n, at: 0 } : null);
      if (k === sig) return;
      sig = k;
      if (body?.isConnected) body.replaceChildren(...details(n));

      const probs = (n?.hints ?? []).filter((x) => x.level !== 'info').sort((a, b) => (a.level === 'bad' ? 0 : 1) - (b.level === 'bad' ? 0 : 1));
      // höchstens zwei Hinweise im Band, der Rest steht im Dialog
      const MAX_TIPS = 2;
      tips.replaceChildren(...probs.slice(0, MAX_TIPS).map((x) => h('div', { class: `hint ${x.level}` }, h('b', {}, x.text), x.fix ? h('span', {}, x.fix) : '')),
        ...(probs.length > MAX_TIPS ? [h('button', { type: 'button', class: 'more' }, `+ ${probs.length - MAX_TIPS} ${probs.length - MAX_TIPS === 1 ? "weiterer Hinweis" : "weitere Hinweise"} – Details`)] : []));
      tips.querySelector('.more')?.addEventListener('click', open);

      if (!n?.link) {
        cells.replaceChildren(cell('Router', [h('i', { class: `dot ${n ? 'bad' : ''}` }), n ? 'nicht gefunden' : 'wird geprüft …'],
          n ? 'WLAN verbinden oder Netzwerkkabel zum Router anstecken' : 'die Werte kommen in wenigen Sekunden'));
        return;
      }
      const g = n.gateway;
      const gl = gwLevel(g);
      const routerLink = h('a', { class: 'icon', href: `http://${n.link.gateway}/`, target: '_blank', rel: 'noopener',
        title: 'Router-Oberfläche öffnen', 'aria-label': 'Router-Oberfläche öffnen' }, '↗');
      const router = cell('Router',
        [h('i', { class: `dot ${gl == null ? '' : gl === 0 ? 'bad' : gl === 1 ? 'wait' : 'ok'}` }),
          g?.avg_ms != null ? ms(g.avg_ms) : g?.samples ? 'antwortet nicht' : 'prüfe …',
          bars(gl, gl == null ? '' : LEVEL_TEXT[gl], 'Verbindung vom Laptop zum Router')],
        join([g?.ip ?? n.link.gateway, g?.jitter_ms != null && `Schwankung ${ms(g.jitter_ms)}`, g?.loss_pct && `${g.loss_pct} % Aussetzer`]), routerLink);

      const w = n.wlan;
      const wifi = n.link.type === 'wlan';
      const sl = wifi ? sigLevel(w?.signal) : 3;
      const laptop = cell('Laptop',
        [h('i', { class: `dot ${sl === 1 ? 'wait' : 'ok'}` }), h('span', { class: 'ell' }, wifi ? `WLAN${w?.ssid ? ` „${w.ssid}“` : ''}` : 'Kabel'),
          wifi ? bars(sl, w?.signal != null ? `${w.signal} %` : '', `WLAN-Signal${w?.rssi != null ? ` (${w.rssi} dBm)` : ''}`) : ''],
        wifi ? join([w?.band && BAND[w.band], w?.channel && `Kanal ${w.channel}`, w?.rx_mbps && mbit(w.rx_mbps)]) : join([mbit(n.link.speed_mbps), n.link.ip]));

      const ds = (n.devices ?? []).filter((d) => d.kind !== 'router');
      const devices = cell('Geräte im Netz', [h('i', { class: 'dot ok' }), String(ds.length)], devSummary(ds),
        btn('Details', open, 'btn small', 'Alle Werte und die Geräteliste anzeigen'));
      cells.replaceChildren(router, laptop, devices);
    },
  };
}
