/**
 * Zentrale · „Netzwerk“ (Stufe 1, mit jedem Router): schmales Band über ganze Breite zwischen Startklar-Leiste und den
 * Bereichen – das Netz ist die Grundlage für alles darunter.
 *  - drei Felder: Router (Adresse, Link zur Oberfläche) · Laptop (Kabel/WLAN, Band) · Geräte im Netz; Messwerte: Router-Karte im Lageplan
 *  - Probleme (rot/gelb) als kurze Zeilen im Band, jeweils mit Abhilfe
 *  - „Details“: Dialog mit allen Werten, Tipps und der Geräteliste (Kameras und Ansichten über die IP-Adresse zugeordnet)
 * Die Werte misst der Hub laufend (resqsim_hub/network.py); die Seite zeigt nur an.
 */
import { btn, h } from '@resqsim/web-shared/dom';
import { NetInfo, SystemInfo } from '@resqsim/web-shared/hub';
import { acked, ackedRow } from './acks';
import type { Dot, Stat } from './piModel';
import { gwLevel, levelLed, netHints, signalLevel } from './planModel';
import { facts, modal } from './ui';

type Dev = NonNullable<NetInfo['devices']>[number];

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

const devName = (d: Dev) => d.kind === 'camera' ? `Kamera „${d.name}“` : d.kind === 'view' ? d.name : d.private ? 'Handy oder Tablet' : 'Unbekanntes Gerät';
const devDetail = (d: Dev) => join([d.ip, d.kind === 'other' && d.private && 'private WLAN-Adresse', d.seen === false && 'noch nicht gesehen']);
const devKind = (d: Dev) => d.kind === 'camera' ? 'Kamera' : d.kind === 'view' ? 'Ansicht' : 'Sonstiges';

/** Known devices, e.g. „1 Kamera · 2 Ansichten“ (the total is on the router's card) */
function devKnown(ds: Dev[]): string {
  const c = ds.filter((d) => d.kind === 'camera').length;
  const v = ds.filter((d) => d.kind === 'view').length;
  return join([c && `${c} ${c === 1 ? 'Kamera' : 'Kameras'}`, v && `${v} ${v === 1 ? 'Ansicht' : 'Ansichten'}`]) || 'Geräteliste';
}

const cell = (label: string, value: (Node | string)[], sub: string, extra?: Node) =>
  h('div', { class: 'nc' }, h('span', { class: 'nl' }, label), h('span', { class: 'nv' }, ...value), h('small', {}, sub), ...(extra ? [extra] : []));

/** Inhalt des Dialogs „Netzwerk“: Hinweise und Tipps, Router, Laptop, Geräte im Netz */
function details(n: NetInfo | undefined): Node[] {
  if (!n?.link) return [h('p', {}, n ? 'Kein Router gefunden – WLAN verbinden oder Netzwerkkabel zum Router anstecken.' : 'Netzwerk wird geprüft …')];
  const g = n.gateway;
  const w = n.wlan;
  const hints = (n.hints ?? []).map((x) => h('div', { class: `hint ${x.level}` }, h('b', {}, x.text), x.fix ? h('span', {}, x.fix) : ''));
  const stat = (label: string, value: string | number | null | undefined | false, led?: Dot): Stat[] => value ? [{ label, value: String(value), led }] : [];
  const devs = (n.devices ?? []).filter((d) => d.kind !== 'router');
  return [
    ...(hints.length ? [h('div', { class: 'nethints' }, ...hints)] : []),
    h('h3', { class: 'sub' }, 'Router'),
    facts([...stat('Adresse', g?.ip ?? n.link.gateway), ...stat('Antwortzeit', g?.avg_ms != null && ms(g.avg_ms), levelLed(gwLevel(g))),
      ...stat('Schwankung', g?.jitter_ms != null && ms(g.jitter_ms), (g?.jitter_ms ?? 0) > 25 ? 'wait' : 'ok'), ...stat('Aussetzer', g?.loss_pct != null && `${g.loss_pct} %`, !g?.loss_pct ? 'ok' : g.loss_pct >= 20 ? 'bad' : 'wait')]),
    h('h3', { class: 'sub' }, 'Laptop'),
    facts([...(n.link.type === 'wlan'
      ? [{ label: 'WLAN', value: w?.ssid ?? 'verbunden' }, ...stat('Signal', w?.signal != null && `${w.signal} %`, levelLed(signalLevel(w?.signal))), ...stat('Pegel', w?.rssi != null && `${w.rssi} dBm`),
        ...stat('Band', w?.band && BAND[w.band]), ...stat('Kanal', w?.channel), ...stat('Funkstandard', w?.radio), ...stat('Tempo', mbit(w?.rx_mbps))]
      : [...stat('Verbindung', 'Kabel'), ...stat('Tempo', mbit(n.link.speed_mbps)), ...(n.link.adapter ? [{ label: 'Adapter', value: n.link.adapter }] : [])]), ...stat('Adresse', n.link.ip)]),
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
      const hs = netHints(n, acked);
      const k = JSON.stringify([n ? { ...n, at: 0 } : null, hs.acked.map((x) => x.key)]);
      if (k === sig) return;
      sig = k;
      if (body?.isConnected) body.replaceChildren(...details(n));

      // the first one is in the head of the area (plan.ts), where it can be acknowledged
      const probs = hs.open.slice(1);
      // höchstens zwei Hinweise im Band, der Rest steht im Dialog
      const MAX_TIPS = 2;
      tips.replaceChildren(...probs.slice(0, MAX_TIPS).map((x) => h('div', { class: `hint ${x.level}` }, h('b', {}, x.text), x.fix ? h('span', {}, x.fix) : '')),
        ...(probs.length > MAX_TIPS ? [h('button', { type: 'button', class: 'more' }, `+ ${probs.length - MAX_TIPS} ${probs.length - MAX_TIPS === 1 ? "weiterer Hinweis" : "weitere Hinweise"} – Details`)] : []),
        ...hs.acked.map((x) => ackedRow(x.key, x.text)));
      tips.querySelector(':scope > .more')?.addEventListener('click', open);

      if (!n?.link) {
        cells.replaceChildren(cell('Router', [h('i', { class: `dot ${n ? 'bad' : ''}` }), n ? 'nicht gefunden' : 'wird geprüft …'],
          n ? 'WLAN verbinden oder Netzwerkkabel zum Router anstecken' : 'die Werte kommen in wenigen Sekunden'));
        return;
      }
      const g = n.gateway;
      const gl = gwLevel(g);
      const routerLink = h('a', { class: 'icon', href: `http://${n.link.gateway}/`, target: '_blank', rel: 'noopener',
        title: 'Router-Oberfläche öffnen', 'aria-label': 'Router-Oberfläche öffnen' }, '↗');
      // response time, signal and number of devices are on the router's card in the plan: here what they belong to
      const router = cell('Router',
        [h('i', { class: `dot ${levelLed(gl) ?? ''}` }),
          h('span', { class: 'ell' }, g?.ip ?? n.link.gateway)],
        gl == null ? 'wird geprüft …' : gl === 0 ? 'antwortet nicht' : g?.loss_pct ? `${g.loss_pct} % Aussetzer` : 'Einstellungen im Router öffnen', routerLink);

      const w = n.wlan;
      const wifi = n.link.type === 'wlan';
      const laptop = cell('Laptop',
        [h('i', { class: `dot ${wifi ? levelLed(signalLevel(w?.signal)) ?? '' : 'ok'}` }), h('span', { class: 'ell' }, wifi ? join(['WLAN', w?.band && BAND[w.band]]) : 'Kabel')],
        wifi ? join([w?.channel && `Kanal ${w.channel}`, w?.rx_mbps && mbit(w.rx_mbps)]) : join([mbit(n.link.speed_mbps), n.link.ip]));

      const ds = (n.devices ?? []).filter((d) => d.kind !== 'router');
      const devices = cell('Geräte im Netz', [h('i', { class: 'dot ok' }), h('span', { class: 'ell' }, devKnown(ds))], 'Adressen und Zuordnung',
        btn('Details', open, 'btn small', 'Alle Werte und die Geräteliste anzeigen'));
      cells.replaceChildren(router, laptop, devices);
    },
  };
}
