/**
 * Zentrale: Zugang zu allen Ansichten – Links als Kacheln (Öffnen / Kopieren) und daneben immer ein QR-Code
 * fürs Handy (▦ an einer Kachel wählt, welche Ansicht; die Wahl bleibt gespeichert),
 * Umschalter Lokales Netz ↔ Öffentlich (Cloudflare-Tunnel). Vorher in der Debriefer-Ansicht.
 */
import { btn, h } from '../av/dom';
import { api, HubInfo, HubState } from '../av/hub';

export type LinkKey = 'center' | 'monitor' | 'instructor' | 'audience' | 'debrief';
export const LINK_ICON: Record<LinkKey, string> = {
  center: '<rect x="3" y="3" width="7" height="7" rx="1.5"/><rect x="14" y="3" width="7" height="7" rx="1.5"/><rect x="3" y="14" width="7" height="7" rx="1.5"/><rect x="14" y="14" width="7" height="7" rx="1.5"/>',
  monitor: '<rect x="3" y="4" width="18" height="13" rx="2"/><path d="M6 11h3l1.5-3 3 6 1.5-3H18"/><path d="M9 21h6M12 17v4"/>',
  instructor: '<path d="M4 6h10M18 6h2M4 12h4M12 12h8M4 18h12M20 18h0"/><circle cx="16" cy="6" r="2"/><circle cx="10" cy="12" r="2"/><circle cx="18" cy="18" r="2"/>',
  audience: '<circle cx="9" cy="8" r="3"/><path d="M3 20c0-3.3 2.7-6 6-6s6 2.7 6 6"/><circle cx="17" cy="9" r="2.5"/><path d="M15.5 14.2c3 .3 5.5 2.6 5.5 5.8"/>',
  debrief: '<rect x="3" y="8" width="18" height="12" rx="2"/><path d="M3 8l2-4h14l2 4M8 4l2 4M14 4l2 4M10 12.5v4l3.5-2z"/>',
};
export const PAGE_PATH: Record<LinkKey, string> = {
  center: '/center.html', monitor: '/', instructor: '/instructor.html', audience: '/audience.html', debrief: '/debrief.html',
};
const LINKS: [LinkKey, string, string][] = [
  ['monitor', 'Monitor', 'iPad am Übungsplatz'],
  ['instructor', 'Instruktor', 'Steuerung am Handy'],
  ['audience', 'Publikum', 'Zuschauen'],
  ['debrief', 'Debriefer', 'Bühne & Aufnahme'],
  ['center', 'Zentrale', 'diese Ansicht'],
];

export function linkIcon(k: LinkKey) {
  const span = h('span', { class: 'ico' });
  span.innerHTML = `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round">${LINK_ICON[k]}</svg>`;
  return span;
}

export function buildAccess() {
  const body = h('div');
  const el = h('section', { id: 'zugang' }, h('h2', {}, 'Zugang'), body);
  let state: HubState | null = null;
  let info: HubInfo | null = null;
  let last = '';
  let scope: 'lan' | 'public' = 'lan';
  let lanBase = '';
  let openQr: LinkKey = (localStorage.getItem('resqsim.qr') as LinkKey | null) ?? 'audience';
  if (!(openQr in PAGE_PATH)) openQr = 'audience';

  function render(force = false) {
    if (!state || !info) return;
    const t = state.tunnel;
    const key = JSON.stringify(t) + state.tools.cloudflared + scope + lanBase + openQr;
    if (key === last && !force) return;
    last = key;
    const lanList = info.lan;
    if (!lanList.includes(lanBase)) lanBase = lanList.find((u) => !u.includes('//192.168.56.')) ?? lanList[0] ?? '';
    const pub = !!(t.url && t.links);
    if (scope === 'public' && !pub) scope = 'lan';
    const url = (k: LinkKey) => scope === 'public' ? (t.links![k] ?? `${t.url}${PAGE_PATH[k]}`) : `${lanBase}${PAGE_PATH[k]}`;

    const segLan = btn('Lokales Netz', () => { scope = 'lan'; render(); });
    const segPub = btn('Öffentlich', () => { scope = 'public'; render(); });
    segLan.classList.toggle('on', scope === 'lan');
    segPub.classList.toggle('on', scope === 'public');
    segPub.disabled = !pub;

    // Tunnel nur bei Bedarf: hier starten/stoppen (lokal braucht es ihn nicht)
    const on = t.enabled !== false;
    const toggle = btn(on ? '■ Tunnel stoppen' : '▶ Tunnel starten', async () => {
      if (on && !confirm('Tunnel stoppen? Alle, die über die öffentliche Adresse verbunden sind, verlieren die Verbindung.')) return;
      toggle.disabled = true;
      try { await api(`/api/system/tunnel/${on ? 'stop' : 'start'}`, 'POST'); } catch (e) { alert((e as Error).message); }
      toggle.disabled = false;
    }, on ? 'btn small' : 'btn small primary');
    toggle.disabled = !state.tools.cloudflared;
    const text = pub ? h('span', { class: 'ok' }, '● Öffentlich erreichbar (Cloudflare-Tunnel)')
      : !state.tools.cloudflared ? h('span', { class: 'note' }, '○ cloudflared nicht installiert – nur lokales Netz.')
      : !on ? h('span', { class: 'note' }, 'Öffentlicher Zugang ist aus – nur lokales Netz.')
      : t.error ? h('span', { class: 'err' }, `○ ${t.error}`)
      : h('span', { class: 'note' }, '○ Tunnel startet … (die Adresse erscheint, sobald sie im Internet auffindbar ist, meist 10–40 s)');
    const status = h('div', { class: 'row tunnel-row' }, text, h('span', { class: 'sp' }), toggle);

    const tiles = h('div', { class: 'links-grid' }, ...LINKS.map(([k, label, sub]) => {
      const u = url(k);
      const copyBtn = btn('⧉', async () => {
        await navigator.clipboard?.writeText(u).catch(() => {});
        copyBtn.textContent = '✓';
        setTimeout(() => { copyBtn.textContent = '⧉'; }, 1200);
      }, 'mini', 'Link kopieren');
      const qrBtn = btn('▦', () => { openQr = k; localStorage.setItem('resqsim.qr', k); render(); }, `mini${openQr === k ? ' on' : ''}`, 'QR-Code für diese Ansicht');
      return h('div', { class: `link-tile${openQr === k ? ' sel' : ''}` },
        h('a', { href: u, target: '_blank', rel: 'noopener', title: u }, linkIcon(k), h('b', {}, label), h('small', {}, sub)),
        h('div', { class: 'link-acts' }, copyBtn, qrBtn));
    }));

    // QR-Code immer sichtbar: mit dem Handy scannen statt den Link zu schicken
    const k = openQr;
    const qr = h('div', { class: 'qr' });
    const q = scope === 'public' ? `/api/qr/${k}.svg` : `/api/qr/${k}.svg?base=${encodeURIComponent(lanBase)}`;
    fetch(q).then((r) => r.text()).then((svg) => { if (svg.startsWith('<svg')) qr.innerHTML = svg; }).catch(() => {});
    const qrBox = h('div', { class: 'qr-box' }, qr,
      h('b', {}, LINKS.find((x) => x[0] === k)![1]),
      h('div', { class: 'note' }, `mit der Handykamera scannen${scope === 'public' ? ' (öffentlich, mit Schlüssel)' : ' (gleiches WLAN)'}`),
      h('div', { class: 'note url' }, url(k)));
    const parts: (Node | string)[] = [status, h('div', { class: 'seg scope' }, segLan, segPub), h('div', { class: 'access-row' }, tiles, qrBox)];
    if (scope === 'lan') {
      if (lanList.length > 1) {
        const sel = h('select', { class: 'lan-sel', title: 'Netzwerkadresse dieses Laptops' }, ...lanList.map((u) => h('option', { value: u }, u.replace('http://', '')))) as HTMLSelectElement;
        sel.value = lanBase;
        sel.addEventListener('change', () => { lanBase = sel.value; render(); });
        parts.push(h('div', { class: 'note' }, 'Adresse: ', sel));
      }
      parts.push(h('div', { class: 'note' }, 'Geräte müssen im selben WLAN sein. Über die öffentliche Adresse geht alles auch von außen (Monitor-Spiegelung dann mit ca. 1–3 s Verzögerung).'));
    } else {
      parts.push(h('div', { class: 'note' }, `Die Adresse ändert sich bei jedem Start. Zugangsschlüssel: ${info.accessKey ?? '–'}`));
    }
    body.replaceChildren(...parts);
  }

  return {
    el,
    setInfo(i: HubInfo | null) { info = i; render(true); },
    update(s: HubState) { state = s; render(); },
  };
}
