/**
 * Zentrale · „Geräte verbinden“: die Ansichten des Trainings (Monitor, Instruktor, Publikum, Beobachter) und die Zentrale selbst
 * (für ein zweites Gerät, z. B. einen Kollegen über den öffentlichen Link) mit Live-Status,
 * großem QR-Code für das gewählte Gerät (Klick: bildschirmfüllend für den Beamer), Link kopieren/öffnen,
 * „Identifizieren“ lässt Monitor bzw. Publikum kurz aufleuchten. Umschalter Lokal ↔ Öffentlich; der öffentliche Zugang
 * (Cloudflare-Tunnel) wird genau dort gestartet, wo man ihn braucht.
 * Zugang: die QR-Codes und Links für Monitor und Instruktor enthalten den Sitzungs-Schlüssel ihrer Stufe (scannen =
 * angemeldet); wer die Adresse von Hand eintippt, gibt die PIN ein. Beides gilt bis „Neue Sitzung“. Bildschirmfüllend
 * („Am Beamer zeigen“) nur für Publikum und Beobachter – sonst könnte jeder im Raum die Steuerung scannen.
 * Die PIN ist verdeckt und lässt sich mit dem Auge kurz zeigen (sie berechtigt auch zum Übernehmen der Steuerung).
 * Instruktor: es steuert immer nur ein Gerät – hier steht, welches, und die Steuerung lässt sich entziehen.
 * Publikum: „Ton am Beamer“ – welche Quellen (Monitor, Mikrofone, Kameras) das Publikum live hört (soundModel.ts).
 */
import { btn, h } from '@resqsim/web-shared/dom';
import { api, HubInfo, HubState, SystemInfo } from '@resqsim/web-shared/hub';
import { audioToggles } from '@resqsim/web-shared/sound';
import { isPublicRole, openHere, visibleRoles, type Role } from './connectModel';
import { soundSources, soundSummary } from './soundModel';
import { confirmDo, toast } from './ui';

const ROLES: { key: Role; name: string; hint: string; path: string; icon: string }[] = [
  { key: 'monitor', name: 'Monitor', hint: 'iPad am Übungsplatz', path: '/monitor',
    icon: '<rect x="3" y="4" width="18" height="13" rx="2"/><path d="M6 11h3l1.5-3 3 6 1.5-3H18"/><path d="M9 21h6M12 17v4"/>' },
  { key: 'instructor', name: 'Instruktor', hint: 'Handy oder Tablet', path: '/instructor.html',
    icon: '<path d="M4 6h10M18 6h2M4 12h4M12 12h8M4 18h12"/><circle cx="16" cy="6" r="2"/><circle cx="10" cy="12" r="2"/><circle cx="18" cy="18" r="2"/>' },
  { key: 'audience', name: 'Publikum', hint: 'Beamer oder TV', path: '/audience.html',
    icon: '<circle cx="9" cy="8" r="3"/><path d="M3 20c0-3.3 2.7-6 6-6s6 2.7 6 6"/><circle cx="17" cy="9" r="2.5"/><path d="M15.5 14.2c3 .3 5.5 2.6 5.5 5.8"/>' },
  { key: 'observer', name: 'Beobachter', hint: 'Handys im Plenum', path: '/observer.html',
    icon: '<rect x="7" y="2.5" width="10" height="19" rx="2"/><path d="M11 18.5h2"/><path d="M9.5 10.5s1-2 2.5-2 2.5 2 2.5 2-1 2-2.5 2-2.5-2-2.5-2z"/>' },
  { key: 'center', name: 'Zentrale', hint: 'für ein zweites Gerät', path: '/',
    icon: '<rect x="3" y="4" width="18" height="12" rx="2"/><path d="M2 20h20"/><path d="M7 8h4M7 12h7"/><circle cx="16" cy="9" r="1.5"/>' },
];
/** iPad: ohne Safari-Leisten und ohne Abdunkeln (im LAN über http hält der Browser den Bildschirm nicht wach) */
const IPAD_HINT = 'iPad: in Safari „Teilen ► Zum Home-Bildschirm“, dann von dort starten (ohne Browserleisten). '
  + 'Einstellungen ► Anzeige & Helligkeit ► Automatische Sperre: Nie.';
/** Sitzungs-Schlüssel je Ansicht (die Zentrale hat den der Stufe „admin“) */
const TOKEN = { monitor: 'monitor', instructor: 'instructor', center: 'admin' } as const;

const icon = (svg: string) => {
  const s = h('span', { class: 'ico', 'aria-hidden': 'true' });
  s.innerHTML = `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round">${svg}</svg>`;
  return s;
};

export function buildConnect() {
  let state: HubState | null = null;
  let info: HubInfo | null = null;
  let sys: SystemInfo | null = null;
  let scope: 'lan' | 'public' = 'lan';
  let lanBase = '';
  /** Lageplan: nur dieses Gerät zeigen (null: alle, z. B. beim öffentlichen Zugang) */
  let only: Role | null = null;
  let sel: Role = (localStorage.getItem('resqsim.qr') as Role | null) ?? 'monitor';
  if (!ROLES.some((r) => r.key === sel)) sel = 'monitor';

  // ── Kopf: Umschalter Lokal (Adresse im Netz des Laptops) / Öffentlich (Link über den Tunnel) ──
  const segLan = btn('Lokal', () => { scope = 'lan'; render(); });
  const pubDot = h('i', { class: 'dot' });
  const segPub = btn('', () => { scope = 'public'; render(); });
  segPub.append(pubDot, ' Öffentlich');
  segLan.title = 'Lokal: für Geräte im selben Netz wie dieser Laptop (WLAN oder Kabel)';
  segPub.title = 'Öffentlich: Link, der von überall funktioniert, z. B. über Mobilfunk (Cloudflare-Tunnel)';
  const seg = h('div', { class: 'seg' }, segLan, segPub);
  const title = h('span', {}, 'Geräte verbinden');
  const el = h('section', { id: 'verbinden' }, h('h2', {}, title, h('span', { class: 'sp' }), seg));

  // ── Ansichten ──
  const visible = () => visibleRoles(only, ROLES.map((r) => r.key));
  /** the only row shown: the whole row opens the view */
  const solo = (k: Role) => only === k && visible().length === 1;
  const rows = new Map<Role, { row: HTMLElement; dot: HTMLElement; status: HTMLElement; copy: HTMLButtonElement; open: HTMLAnchorElement; ident: HTMLButtonElement | null }>();
  const list = h('div', { class: 'roles', role: 'radiogroup', 'aria-label': 'Gerät für den QR-Code' });
  for (const r of ROLES) {
    const dot = h('i', { class: 'dot' });
    const status = h('small', {}, r.hint);
    const copy = btn('⧉', () => void copyLink(r.key), 'icon', 'Link kopieren');
    const open = h('a', { class: 'icon', target: '_blank', rel: 'noopener', title: `${r.name} in neuem Tab öffnen` }, '↗') as HTMLAnchorElement;
    // Monitor und Publikum lassen sich aus der Ferne kurz aufleuchten (welches iPad / welcher Bildschirm ist es?)
    const ident = r.key !== 'monitor' && r.key !== 'audience' ? null : btn('', () => void identify(r.key), 'icon ident', `Identifizieren: ${r.name} kurz aufleuchten lassen`);
    if (ident) {
      ident.setAttribute('aria-label', `${r.name} identifizieren`);
      ident.innerHTML = '<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" aria-hidden="true"><path d="M9 18h6M10 21h4"/><path d="M12 3a6 6 0 0 0-3.5 10.9c.6.4 1 1.1 1 1.8V16h5v-.3c0-.7.4-1.4 1-1.8A6 6 0 0 0 12 3z"/></svg>';
    }
    const row = h('div', { class: 'role', role: 'radio', tabindex: '0', 'data-role': r.key },
      icon(r.icon), h('div', { class: 'meta' }, h('b', {}, r.name), h('span', { class: 'st' }, dot, status)),
      h('div', { class: 'acts' }, ...(ident ? [ident] : []), copy, open));
    // Liste (öffentlicher Zugang): Klick wählt den QR-Code. Einzelansicht im Lageplan: die Zeile ist der Knopf zum Öffnen
    // (in neuem Tab, wie ↗) – das kleine ↗ allein war schwer zu treffen und nicht naheliegend.
    const pick = () => {
      if (solo(r.key)) { if (open.href && !open.hasAttribute('aria-disabled')) window.open(open.href, '_blank', 'noopener'); return; }
      sel = r.key; localStorage.setItem('resqsim.qr', sel); render();
    };
    row.addEventListener('click', (e) => { if (!(e.target as HTMLElement).closest('.acts')) pick(); });
    row.addEventListener('keydown', (e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); pick(); } });
    rows.set(r.key, { row, dot, status, copy, open, ident });
    list.append(row);
  }

  // ── QR-Code bzw. Zustand des öffentlichen Zugangs ──
  const stage = h('div', { class: 'qrStage' });
  const foot = h('div', { class: 'foot' });
  el.append(h('div', { class: 'cbody' }, list, stage, foot));

  const pub = () => !!(state?.tunnel.url && state.tunnel.links);
  /** Link mit Anmeldung: Monitor und Instruktor bekommen den Sitzungs-Schlüssel ihrer Stufe (?t=…) */
  const url = (k: Role) => {
    const r = ROLES.find((x) => x.key === k)!;
    if (scope === 'public') return state?.tunnel.links?.[k] ?? (state?.tunnel.url ? `${state.tunnel.url}${r.path}` : '');
    const t = isPublicRole(k) ? '' : sys?.access?.tokens[TOKEN[k as keyof typeof TOKEN]];
    return `${lanBase}${r.path}${t ? `?t=${t}` : ''}`;
  };
  /** Zum Anzeigen ohne Schlüssel – der gehört in den QR-Code, nicht auf den Bildschirm */
  const shown = (u: string) => u.replace(/\?.*$/, '');
  /** PIN verdeckt; das Auge zeigt sie kurz (PIN_SHOW_MS) – wer zuschaut, soll sie nicht nebenbei ablesen */
  const PIN_SHOW_MS = 15_000;
  let pinShown = false;
  let pinTimer = 0;
  const pin = () => (!sys?.access ? '…' : pinShown ? sys.access.pin.replace(/(\d{3})(\d{3})/, '$1 $2') : '••• •••');
  function togglePin() {
    pinShown = !pinShown;
    clearTimeout(pinTimer);
    if (pinShown) pinTimer = window.setTimeout(() => { pinShown = false; render(); }, PIN_SHOW_MS);
    render();
  }
  const ctlTime = (ms: number) => new Date(ms).toLocaleTimeString('de-AT', { hour: '2-digit', minute: '2-digit' });
  const releaseCtl = () => confirmDo('Steuerung entziehen?',
    'Das Instruktor-Gerät sieht danach nur noch zu. Jedes Instruktor-Gerät kann die freie Steuerung dann ohne PIN übernehmen. Ganz abmelden: „Neue Sitzung“.',
    'Entziehen', async () => {
      try { await api('/api/control/release', 'POST'); toast('Steuerung entzogen'); } catch (e) { toast((e as Error).message); }
    });

  async function copyLink(k: Role) {
    const u = url(k);
    if (!u) return;
    try { await navigator.clipboard.writeText(u); toast('Link kopiert'); } catch { toast(u); }
  }

  async function identify(k: Role) {
    try {
      await api('/api/identify', 'POST', { role: k });
      toast(`${ROLES.find((x) => x.key === k)!.name} leuchtet 5 Sekunden auf`);
    } catch (e) { toast((e as Error).message); }
  }

  // ── QR-Code bildschirmfüllend (Beamer): alle im Raum scannen gleichzeitig ──
  const BEAMER: Record<Role, [string, string]> = {
    audience: ['Mitschauen am eigenen Handy', 'QR-Code mit der Kamera scannen – das Live-Bild der Übung öffnet sich im Browser. Keine App nötig.'],
    observer: ['Beobachten am eigenen Handy', 'QR-Code scannen – du bekommst automatisch eine Rolle für die Übung.'],
    instructor: ['Instruktor-Ansicht öffnen', 'QR-Code mit Handy oder Tablet scannen – die Steuerung öffnet sich im Browser.'],
    monitor: ['Monitor verbinden', 'QR-Code mit dem iPad am Übungsplatz scannen.'],
    center: ['Zentrale öffnen', ''],
  };
  function beamer() {
    if (!isPublicRole(sel)) return; // Steuerung nie für alle im Raum sichtbar
    const r = ROLES.find((x) => x.key === sel)!;
    const svg = stage.querySelector('.qr')?.innerHTML ?? '';
    if (!svg) return;
    const ssid = sys?.net?.ssid;
    const [title, text] = BEAMER[sel];
    const qr = h('div', { class: 'bqr', role: 'img', 'aria-label': `QR-Code für ${r.name}` });
    qr.innerHTML = svg;
    const close = () => { el2.remove(); document.removeEventListener('keydown', onKey); if (document.fullscreenElement) void document.exitFullscreen().catch(() => {}); };
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') close(); };
    const closeBtn = btn('✕', close, 'icon bclose', 'Schließen (Esc)');
    const el2 = h('div', { class: 'beamer', role: 'dialog', 'aria-label': title },
      h('div', { class: 'btxt' },
        h('div', { class: 'brand' }, `MJ_RESQSIM · ${r.name}`), h('h1', {}, title), h('p', {}, text),
        h('div', { class: 'bchips' },
          ...(scope === 'lan' ? [h('span', {}, ssid ? `WLAN: ${ssid}` : 'im selben WLAN wie der Laptop')] : [h('span', {}, 'öffentlicher Link – kein gemeinsames WLAN nötig')]),
          h('span', { class: 'mono' }, shown(url(sel)).replace(/^https?:\/\//, '')))),
      qr, closeBtn);
    el2.addEventListener('click', (e) => { if (e.target === el2) close(); });
    document.addEventListener('keydown', onKey);
    document.body.append(el2);
    void el2.requestFullscreen?.().catch(() => {});
    closeBtn.focus();
  }

  /** Ton am Beamer: ein Schalter je Quelle, mehrere gleichzeitig möglich */
  function beamerSound(sources: ReturnType<typeof soundSources>) {
    const cur = state?.stage.audio ?? null;
    const set = (next: string | null) => void api('/api/stage', 'POST', { audio: next }).catch((e) => toast((e as Error).message));
    return h('div', { class: 'beamerSnd', role: 'group', 'aria-label': 'Ton am Beamer' },
      h('b', { class: 'lbl' }, 'Ton am Beamer'),
      audioToggles(sources, cur, set),
      h('small', {}, `${soundSummary(sources, cur)}. Am Beamer einmal in die Seite klicken – Browser spielen Ton erst danach.`));
  }

  async function tunnel(action: 'start' | 'stop' | 'restart') {
    try { await api(`/api/system/tunnel/${action}`, 'POST'); } catch (e) { toast((e as Error).message); }
  }

  let stageKey = '';
  function renderStage() {
    if (!state) return;
    const t = state.tunnel;
    const snd = sel === 'audience' ? soundSources(state.cameras) : null;
    const k = JSON.stringify([scope, sel, lanBase, t.url, t.enabled, t.error, state.tools.cloudflared, sys?.access?.pin, sel === 'instructor' ? state.control : null,
      snd, snd ? state.stage.audio : null]);
    if (k === stageKey) return;
    stageKey = k;
    const r = ROLES.find((x) => x.key === sel)!;
    if (scope === 'public' && !pub()) {
      // Öffentlicher Zugang (noch) nicht da: erklären und an Ort und Stelle starten
      const on = t.enabled !== false;
      stage.replaceChildren(h('div', { class: 'empty' }, ...(
        !state.tools.cloudflared ? [h('b', {}, 'Kein Zugang von außen möglich'), h('p', {}, 'cloudflared ist auf diesem Laptop nicht installiert.')]
          : !on ? [h('b', {}, 'Von überall erreichbar machen'),
            h('p', {}, 'Startet eine öffentliche Adresse. Geräte brauchen dann kein gemeinsames WLAN – das Bild kommt mit ca. 1–3 s Verzögerung.'),
            btn('Öffentlichen Zugang starten', () => void tunnel('start'), 'btn primary')]
          : t.error ? [h('b', {}, 'Zugang gestört'), h('p', { class: 'err' }, t.error), btn('Erneut versuchen', () => void tunnel('restart'), 'btn primary')]
          : [h('div', { class: 'spinner', 'aria-hidden': 'true' }), h('b', {}, 'Öffentliche Adresse wird eingerichtet …'), h('p', {}, 'meist 10–40 Sekunden')])));
      return;
    }
    const qr = h('div', { class: 'qr', role: 'img', 'aria-label': `QR-Code für ${r.name}` });
    const q = scope === 'public' ? `/api/qr/${sel}.svg` : `/api/qr/${sel}.svg?base=${encodeURIComponent(lanBase)}`;
    fetch(q).then((x) => x.text()).then((svg) => { if (svg.startsWith('<svg')) qr.innerHTML = svg; }).catch(() => {});
    const cap = h('b', { class: 'cap' }, `${r.name} · mit der Kamera des Geräts scannen`);
    if (isPublicRole(sel)) {
      const big = btn('⤢ Am Beamer zeigen', beamer, 'btn small', 'QR-Code bildschirmfüllend – zum Scannen für alle im Raum');
      qr.tabIndex = 0;
      qr.title = 'Klicken: bildschirmfüllend zeigen';
      qr.addEventListener('click', beamer);
      qr.addEventListener('keydown', (e) => { if (e.key === 'Enter') beamer(); });
      stage.replaceChildren(qr, cap, h('span', { class: 'url' }, shown(url(sel))), big,
        snd ? beamerSound(snd) : h('p', { class: 'pinhint' }, 'Jedes Handy bekommt je Szenario eine Rolle. Die Einträge sieht nur der Instruktor im Debriefing.'));
      return;
    }
    // Monitor/Instruktor/Zentrale: der QR-Code meldet an – nur hier am Laptop zeigen, nicht am Beamer
    qr.classList.add('private');
    if (sel === 'center') {
      stage.replaceChildren(qr, h('b', { class: 'cap' }, 'Zentrale auf einem zweiten Gerät'), h('span', { class: 'url' }, shown(url(sel))),
        h('p', { class: 'warnhint' }, 'Volle Rechte: Kameras, Zugang, alle abmelden. Link nur an Personen geben, die mit aufbauen. '
          + 'Ohne diesen Link (nur mit PIN) geht die Zentrale nicht. „Neue Sitzung“ macht ihn ungültig.'),
        ...(scope === 'lan' ? [h('p', { class: 'pinhint' }, 'Kollege nicht im selben WLAN? Oben auf „Öffentlich“ umschalten.')] : []),
        h('div', { class: 'row' }, btn('Link kopieren', () => void copyLink('center'), 'btn small')));
      return;
    }
    const c = state.control;
    const ctlRow = sel !== 'instructor' ? null : c
      ? h('div', { class: 'ctl' }, h('i', { class: `dot ${c.online ? 'ok' : 'wait'}` }),
        h('span', {}, 'Es steuert ', h('b', {}, c.device), ` · ${c.ip}${c.remote ? ' (öffentlich)' : ''} · seit ${ctlTime(c.since)}${c.online ? '' : ' · getrennt'}`),
        btn('Entziehen …', releaseCtl, 'btn small', 'Steuerung entziehen – das Gerät sieht danach nur noch zu'))
      : h('div', { class: 'ctl' }, h('i', { class: 'dot' }), h('span', {}, 'Kein Instruktor-Gerät steuert'));
    stage.replaceChildren(qr, cap, h('span', { class: 'url' }, shown(url(sel))),
      h('p', { class: 'pinhint' }, 'Adresse von Hand geöffnet? Dann die PIN unten eingeben.'),
      h('p', { class: 'pinhint' }, IPAD_HINT), ...(ctlRow ? [ctlRow] : []));
  }

  let footKey = '';
  function renderFoot() {
    if (!state || !info) return;
    const lan = info.lan;
    const k = JSON.stringify([scope, lan, lanBase, pub(), info.accessKey, sys?.access?.pin, sys?.access?.created_ms, pinShown]);
    if (k === footKey) return;
    footKey = k;
    const parts: (Node | string)[] = [];
    if (scope === 'lan') {
      if (lan.length > 1) {
        const s = h('select', { 'aria-label': 'Netzwerkadresse dieses Laptops' }, ...lan.map((u) => h('option', { value: u }, u.replace('http://', '')))) as HTMLSelectElement;
        s.value = lanBase;
        s.addEventListener('change', () => { lanBase = s.value; render(); });
        parts.push(h('span', {}, 'Adresse'), s);
      } else parts.push(h('span', {}, 'Geräte müssen im selben Netz sein wie dieser Laptop.'));
    } else if (pub()) {
      parts.push(h('span', {}, `Schlüssel ${info.accessKey ?? '–'} · neue Adresse bei jedem Start`), h('span', { class: 'sp' }),
        btn('Zugang beenden', () => confirmDo('Öffentlichen Zugang beenden?', 'Alle, die über die öffentliche Adresse verbunden sind, verlieren die Verbindung.',
          'Beenden', () => tunnel('stop')), 'btn small'));
    }
    // Zugang: PIN und „Neue Sitzung“ – meldet alle Geräte außer dem Laptop ab
    const a = sys?.access;
    if (a) {
      const since = new Date(a.created_ms).toLocaleString('de-AT', { weekday: 'short', hour: '2-digit', minute: '2-digit' });
      parts.push(h('div', { class: 'access' },
        h('span', { class: 'lock', 'aria-hidden': 'true' }),
        h('span', {}, 'PIN für Monitor und Instruktor '), h('b', { class: `pin${pinShown ? '' : ' hid'}`, 'aria-label': pinShown ? 'PIN' : 'PIN verdeckt' }, pin()),
        eyeBtn(),
        h('small', {}, `Sitzung seit ${since}`), h('span', { class: 'sp' }),
        btn('Neue Sitzung …', () => confirmDo('Neue Sitzung starten?',
          'Alle Geräte außer diesem Laptop werden abgemeldet – Monitor und Instruktor müssen den QR-Code neu scannen oder die neue PIN eingeben. Am besten zwischen zwei Trainings.',
          'Neue Sitzung', async () => {
            try { await api('/api/access/renew', 'POST'); toast('Neue Sitzung – neue PIN gilt'); } catch (e) { toast((e as Error).message); }
          }), 'btn small', 'Neue PIN und neue QR-Codes; alle anderen Geräte werden abgemeldet')));
    }
    foot.replaceChildren(...parts);
    foot.hidden = !parts.length;
  }

  /** Live-Status je Ansicht aus Anmeldungen am Hub und – beim Monitor – der Bildspiegelung */
  function renderRows() {
    for (const r of ROLES) {
      const x = rows.get(r.key)!;
      const clients = sys?.clients.filter((c) => c.role === r.key) ?? [];
      const n = sys?.presence[r.key] ?? clients.length;
      const devices = [...new Set(clients.map((c) => c.device))].join(', ');
      const remote = clients.filter((c) => c.remote).length;
      let level = n ? 'ok' : '';
      let text: string;
      if (r.key === 'monitor') {
        const live = !!sys?.streams.monitor?.ready;
        level = n && live ? 'ok' : n || live ? 'wait' : '';
        // Weg des Bildes: direkt im WLAN (WebRTC) oder über den öffentlichen Zugang (WebSocket → ffmpeg im Hub)
        const pic = live ? (sys?.ingest?.monitor ? 'Bild live über öffentlichen Link' : 'Bild live') : 'noch kein Bild';
        text = n ? `verbunden${devices ? ` · ${devices}` : ''} · ${pic}` : live ? pic : 'nicht verbunden';
      } else if (r.key === 'center') {
        // dieser Laptop zählt mit
        const others = clients.filter((c) => c.remote).length;
        level = n > 1 ? 'ok' : '';
        text = n > 1 ? `${n} Geräte offen${others ? ` · ${others} öffentlich` : ''}` : r.hint;
      } else if (n) {
        text = `${n === 1 ? 'verbunden' : `${n} verbunden`}${devices ? ` · ${devices}` : ''}${remote ? ` · ${remote} öffentlich` : ''}`;
        if (r.key === 'instructor' && n > 1) text += state?.control ? ` · es steuert ${state.control.device}` : ' · niemand steuert';
      } else text = 'nicht verbunden';
      x.dot.className = `dot ${level}`;
      if (x.status.textContent !== text) { x.status.textContent = text; x.status.title = text; }
      x.row.hidden = !visible().includes(r.key);
      const alone = solo(r.key);
      x.row.classList.toggle('solo', alone);
      x.row.setAttribute('role', alone ? 'link' : 'radio');
      x.row.title = alone ? `${r.name} in neuem Tab öffnen` : r.hint;
      if (alone) x.row.removeAttribute('aria-checked');
      x.row.classList.toggle('sel', sel === r.key && !alone); // allein gezeigt: keine Auswahl
      if (!alone) x.row.setAttribute('aria-checked', String(sel === r.key));
      const u = url(r.key);
      // open on this laptop via localhost (microphone for announcements); copy and QR code keep the network address
      x.open.href = openHere(u, lanBase, location) || '#';
      x.open.toggleAttribute('aria-disabled', !u);
      x.copy.disabled = !u;
      if (x.ident) x.ident.hidden = !(sys?.presence[r.key] ?? 0);
    }
  }

  /** Auge: PIN kurz zeigen bzw. wieder verdecken */
  function eyeBtn() {
    const b = btn('', togglePin, `icon eye${pinShown ? ' on' : ''}`, pinShown ? 'PIN verdecken' : `PIN ${PIN_SHOW_MS / 1000} Sekunden zeigen`);
    b.setAttribute('aria-pressed', String(pinShown));
    b.innerHTML = pinShown
      ? '<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" aria-hidden="true"><path d="M3 3l18 18M10.6 6.1A9.8 9.8 0 0 1 12 6c5 0 9 6 9 6a16 16 0 0 1-3 3.4M6.5 7.6C4.3 9.2 3 12 3 12s4 6 9 6c1.4 0 2.7-.4 3.9-1M9.9 10a3 3 0 0 0 4.2 4.2"/></svg>'
      : '<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" aria-hidden="true"><path d="M3 12s4-6 9-6 9 6 9 6-4 6-9 6-9-6-9-6z"/><circle cx="12" cy="12" r="3"/></svg>';
    return b;
  }

  function render() {
    if (!state || !info) return;
    const lan = info.lan;
    if (!lan.includes(lanBase)) lanBase = lan.find((u) => !u.includes('//192.168.56.')) ?? lan[0] ?? '';
    const tt = !only ? 'Geräte verbinden' : only === 'center' ? 'Zentrale teilen' : `${ROLES.find((r) => r.key === only)!.name} verbinden`;
    if (title.textContent !== tt) title.textContent = tt;
    list.setAttribute('aria-label', only ? tt : 'Gerät für den QR-Code');
    segLan.classList.toggle('on', scope === 'lan');
    segPub.classList.toggle('on', scope === 'public');
    const t = state.tunnel;
    pubDot.className = `dot ${pub() ? 'ok' : t.enabled === false ? '' : t.error ? 'bad' : 'wait'}`;
    renderRows();
    renderStage();
    renderFoot();
  }

  return {
    el,
    setInfo(i: HubInfo | null) { info = i; render(); },
    update(s: HubState) { state = s; render(); },
    setSystem(s: SystemInfo) { sys = s; render(); },
    /** Lageplan: nur dieses Gerät zeigen und seinen QR-Code (Klick auf Monitor, Instruktor, Publikum bzw. Zentrale im Plan);
     *  null: alle Geräte zur Auswahl (öffentlicher Zugang) */
    focus(r: Role | null) {
      only = r;
      if (r) { sel = r; localStorage.setItem('resqsim.qr', sel); }
      render();
    },
    /** Lageplan: Lokal bzw. Öffentlich (Klick auf „Internet“ im Plan) */
    setScope(s: 'lan' | 'public') { scope = s; render(); },
  };
}
