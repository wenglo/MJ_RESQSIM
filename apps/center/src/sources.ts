/**
 * Zentrale · „Kameras“: eine Kachel je Kamera mit Standbild (alle 5 s), Name, Auflösung · Datenrate und Empfang.
 * Messwerte (online seit, Zuschauer, Antwortzeit, Aussetzer, Aufnahme-Stream) stehen im Tooltip der Kachel.
 * Antwortet eine IP-Kamera nicht, sucht „Neue Adresse suchen“ sie im Netz wieder (neue IP nach Router-Neustart).
 * Hinzufügen im Dialog: ONVIF per IP (Suche im Netz probiert die Anmeldung; bereite Kameras mit einem Klick), RTSP-Adresse, USB-Kamera am Laptop (Webcam, HDMI-Capture-Stick)
 * oder Testbild; max. 5. Sortieren, umbenennen, entfernen.
 */
import { btn, h } from '@resqsim/web-shared/dom';
import { api, CameraInfo, HubInfo, StreamStats, SystemInfo } from '@resqsim/web-shared/hub';
import { askText, confirmDo, modal, searchProgress, toast } from './ui';
import { reachLevel } from './planModel';
import { openSync } from './sync';
import { DiscoverHit, hitStatus, hitTitle, sortHits, suggestName } from './discoverModel';

const MAX_CAMS = 5;
interface DevInfo { name: string; device: string; used_by: string }
/** Kamera am Laptop selbst (kein Netz): Testbild und USB-Kamera */
const local = (c: CameraInfo) => c.kind === 'test' || c.kind === 'usb' || c.kind === 'browser';

/** Kamera eines anderen Geräts: Link/QR-Code zum Senden (camera.html). Nur über https gibt ein Browser die Kamera frei. */
export async function openSendLink(cam: { id: string; name: string }) {
  let links: { public: string | null; lan: string | null };
  try { links = await api(`/api/cameras/${cam.id}/send-link`); } catch (e) { toast((e as Error).message); return; }
  const copy = async () => {
    try { await navigator.clipboard.writeText(links.public!); toast('Sende-Link kopiert'); } catch { toast(links.public!); }
  };
  const body: (Node | string)[] = links.public
    ? [
      h('p', { class: 'note' }, 'Auf dem Gerät mit der Kamera (Laptop, Handy, Tablet) diesen QR-Code scannen oder den Link öffnen, '
        + 'dann Kamera wählen und „Senden“ tippen. Funktioniert im selben WLAN und über das Internet.'),
      h('div', { class: 'sendQr' }, h('img', { class: 'qr', src: `/api/cameras/${cam.id}/send-qr.svg?ts=${Date.now()}`, alt: 'QR-Code zum Senden' })),
      h('div', { class: 'row' }, h('code', { class: 'sendUrl' }, links.public.replace(/\?s=.*/, '?s=…')), h('span', { class: 'sp' }), btn('Link kopieren', () => void copy(), 'btn small')),
      h('p', { class: 'note' }, 'Der Link erlaubt nur das Senden dieser einen Kamera – keine anderen Ansichten. „Neue Sitzung“ macht ihn ungültig.'),
    ]
    : [h('div', { class: 'err' }, 'Dazu muss der öffentliche Zugang laufen (unter „Geräte verbinden“ starten): '
        + 'Browser geben die Kamera nur über eine sichere https-Adresse frei – die gibt es nur über den öffentlichen Zugang.')];
  modal(`„${cam.name}“ senden`, body, [{ label: 'Fertig', kind: 'primary' }]);
}
/** Zentrale am Laptop selbst? USB-Kameras des Laptops richtet nur er ein (über einen Zentrale-Link nicht) */
let atLaptop = true;
void api<HubInfo>('/api/info').then((i) => { atLaptop = i.laptop !== false; }).catch(() => {});
/** USB-Kamera ohne Bild: meist von einem anderen Programm belegt – Windows sagt, von welchem */
const usbHint = (users: string[]) => users.length
  ? `Kein Bild – die Kamera wird gerade von ${users.join(', ')} verwendet. Dort die Kamera ausschalten oder das Programm schließen; das Bild kommt dann von selbst.`
  : 'Kein Bild – angesteckt? Von Teams, Zoom oder der Kamera-App belegt? Kommt von selbst, sobald frei.';

export const fmtRate = (kbps: number | null | undefined) =>
  kbps == null ? '–' : kbps >= 1000 ? `${(kbps / 1000).toLocaleString('de-AT', { maximumFractionDigits: 1 })} Mbit/s` : `${kbps} kbit/s`;

export function fmtSince(iso: string | number | null | undefined) {
  if (!iso) return '–';
  const t = typeof iso === 'number' ? iso : Date.parse(iso);
  if (!Number.isFinite(t) || t < 946684800000) return '–'; // MediaMTX meldet „0001-01-01“ für „nie“
  const s = Math.max(0, Math.round((Date.now() - t) / 1000));
  if (s < 60) return `${s} s`;
  if (s < 3600) return `${Math.floor(s / 60)} min`;
  const hh = Math.floor(s / 3600);
  return hh < 48 ? `${hh} h ${Math.floor((s % 3600) / 60)} min` : `${Math.floor(hh / 24)} Tage`;
}

const REACH_TEXT = ['keine Antwort', 'schwach', 'mittel', 'gut'];

const videoText = (s: StreamStats | undefined) => {
  const v = s?.video;
  return v ? (v.width ? `${v.width}×${v.height}` : v.codec) : '';
};

const CAM_ICON = '<svg viewBox="0 0 24 24" width="34" height="34" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"><path d="M3 8h3l2-3h8l2 3h3v11H3z"/><circle cx="12" cy="13" r="3.5"/></svg>';
/** Standbild alle 5 s statt Live-Video: zeigt Ausschnitt und Schieflage, ohne den Laptop zu belasten */
const SNAP_MS = 5000;

export function buildSources(onProfiles?: () => void) {
  const count = h('span', { class: 'count' });
  const addBtn = btn('＋ Kamera', () => openForm(), 'btn small', 'Kamera hinzufügen');
  const list = h('div', { class: 'cams' });
  const el = h('section', { id: 'quellen' }, h('h2', {}, h('span', {}, 'Kameras'), count, h('span', { class: 'sp' }), addBtn), list);

  let sys: SystemInfo | null = null;
  // Die Werte kommen alle 2 s neu – nicht neu zeichnen, während ein Knopf gedrückt wird (Klick ginge verloren)
  let pressing = false;
  list.addEventListener('pointerdown', () => { pressing = true; });
  for (const ev of ['pointerup', 'pointercancel', 'pointerleave'] as const) list.addEventListener(ev, () => { pressing = false; });

  // Standbilder: ein <img> je Kamera bleibt über alle Neuzeichnungen erhalten (kein Flackern)
  const shots = new Map<string, { img: HTMLImageElement; box: HTMLElement; at: number; busy: boolean }>();
  function shot(id: string) {
    let s = shots.get(id);
    if (!s) {
      const img = h('img', { alt: '' }) as HTMLImageElement;
      const box = h('div', { class: 'shot' }, img);
      s = { img, box, at: 0, busy: false };
      shots.set(id, s);
    }
    return s;
  }
  function loadShot(id: string) {
    const s = shot(id);
    if (s.busy || Date.now() - s.at < SNAP_MS) return;
    s.busy = true;
    const next = new Image();
    next.onload = () => { s.img.src = next.src; s.box.classList.add('has'); s.busy = false; s.at = Date.now(); };
    next.onerror = () => { s.busy = false; s.at = Date.now(); };
    next.src = `/api/cameras/${encodeURIComponent(id)}/snapshot.jpg?t=${Date.now()}`;
  }
  setInterval(() => {
    if (document.hidden || !sys) return;
    for (const c of sys.cameras) if (c.kind !== 'mic' && sys.streams[c.id]?.ready) loadShot(c.id);
  }, 1000);

  function card(cam: CameraInfo, i: number, all: CameraInfo[]) {
    const s = sys!.streams[cam.id];
    const r = sys!.reach[cam.id];
    const hq = sys!.streams[`${cam.id}_hq`];
    const ok = !!s?.ready;
    const errs = s?.errors_recent ?? 0;
    const lvl = local(cam) ? null : reachLevel(r);
    const dead = lvl === 0;
    const kind = cam.kind === 'test' ? 'Testbild' : cam.kind === 'rtsp' ? 'RTSP'
      : cam.kind === 'usb' ? `USB-Kamera · ${cam.info.model ?? ''}`
      : cam.kind === 'browser' ? 'Kamera eines anderen Geräts'
      : [cam.info.manufacturer, cam.info.model].filter(Boolean).join(' ') || 'IP-Kamera';
    const meta = ok
      ? [videoText(s), fmtRate(s!.kbps), errs > 0 ? `⚠ ${errs} Bildfehler` : ''].filter(Boolean).join(' · ')
      : dead ? 'antwortet nicht' : 'kein Signal';

    const reach = local(cam) ? h('span', { class: 'reach' }, cam.kind === 'usb' ? 'USB' : cam.kind === 'browser' ? 'Browser' : 'lokal')
      : !r?.samples ? h('span', { class: 'reach' }, 'misst …')
      : h('span', { class: `reach l${lvl}`, title: 'Empfang im Netz' }, h('span', { class: `bars l${lvl}`, 'aria-hidden': 'true' }, h('i'), h('i'), h('i')), REACH_TEXT[lvl ?? 0]);

    // Einzelheiten für Fachleute: im Tooltip statt in eigenen Spalten
    const tip = [
      `${kind}${cam.ip ? ` · ${cam.ip}` : ''}`,
      ok ? `online seit ${fmtSince(s!.ready_since)} · ${s!.readers} Zuschauer` : 'kein Signal',
      r?.avg_ms != null ? `Antwortzeit Ø ${Math.round(r.avg_ms)} ms, max ${Math.round(r.max_ms ?? 0)} ms${r.loss_pct ? ` · ${r.loss_pct} % Aussetzer` : ''}` : '',
      hq?.ready ? `Aufnahme-Stream ${videoText(hq)} · ${fmtRate(hq.kbps)}` : '',
      cam.kind === 'usb' && cam.info.mode ? `Format ${cam.info.mode} · Umwandlung: ${cam.info.encoder ?? '–'}` : '',
      cam.info.encoder_hint ? `Tipp (Bild läuft trotzdem): ${cam.info.encoder_hint}` : '',
      cam.delay_ms ? `Abgleich: ${cam.delay_ms > 0 ? '+' : ''}${cam.delay_ms} ms gegenüber dem Monitor` : 'Abgleich mit dem Monitor: noch nicht gemessen',
    ].filter(Boolean).join('\n');

    const move = (d: number) => {
      const ids = sys!.cameras.map((x) => x.id);
      const a = ids.indexOf(cam.id);
      const b = ids.indexOf(all[i + d]?.id ?? '');
      if (a < 0 || b < 0) return;
      [ids[a], ids[b]] = [ids[b], ids[a]];
      void api('/api/cameras/order', 'POST', ids).then(refresh);
    };
    const acts = h('div', { class: 'acts' });
    if (all.length > 1) {
      const up = btn('←', () => move(-1), 'icon', 'nach vorn');
      const down = btn('→', () => move(1), 'icon', 'nach hinten');
      up.disabled = i === 0;
      down.disabled = i === all.length - 1;
      acts.append(up, down);
    }
    if (cam.kind === 'browser') acts.append(btn('🔗', () => void openSendLink(cam), 'icon', 'Link zum Senden'));
    const syncBtn = btn('⏱', () => openSync(cam, sys, () => void refresh()), `icon${cam.delay_ms ? ' synced' : ''}`, 'Abgleich mit dem Monitor (gemeinsamer Takt fürs Publikum)');
    syncBtn.disabled = !ok;
    acts.append(syncBtn);
    acts.append(
      btn('✎', () => askText('Kamera umbenennen', 'Name', cam.name, (n) => api(`/api/cameras/${cam.id}`, 'PATCH', { name: n }).then(refresh)), 'icon', 'umbenennen'),
      btn('✕', () => confirmDo('Kamera entfernen?', `„${cam.name}“ wird aus der Liste entfernt.`, 'Entfernen',
        () => api(`/api/cameras/${cam.id}`, 'DELETE').then(refresh)), 'icon del', 'entfernen'));

    const sh = shot(cam.id);
    sh.box.classList.toggle('off', !ok);
    const pic = h('div', { class: 'pic' }, sh.box);
    if (!sh.box.classList.contains('has')) {
      const ph = h('span', { class: 'ph', 'aria-hidden': 'true' });
      ph.innerHTML = CAM_ICON;
      pic.append(ph);
    }
    pic.append(h('span', { class: `tag ${ok ? 'live' : 'off'}` }, ok ? 'LIVE' : 'AUS'));
    if (!ok) {
      const over = h('div', { class: 'over' }, h('span', {}, dead ? 'Antwortet nicht – Strom und Netzwerkkabel prüfen'
        : cam.kind === 'usb' ? usbHint(sys!.camera_users ?? [])
        : cam.kind === 'browser' ? 'Wartet auf das Gerät'
        : 'Kein Bild – einen Moment warten'));
      if (dead && cam.kind === 'onvif') over.append(btn('Neue Adresse suchen', () => relocate(cam), 'btn small'));
      if (cam.kind === 'browser') over.append(btn('Link / QR-Code', () => void openSendLink(cam), 'btn small'));
      pic.append(over);
    }
    return h('figure', { class: `cam-card${ok ? '' : ' off'}`, title: tip }, pic,
      h('figcaption', {}, h('div', { class: 'meta' }, h('b', {}, cam.name), h('small', {}, meta)), reach, acts));
  }

  /** Kamera mit neuer IP-Adresse (DHCP) im Netz suchen – anhand der Seriennummer – oder die Adresse eintragen */
  function relocate(cam: CameraInfo) {
    const msg = h('div', { class: 'msg' }, h('div', { class: 'note' }, 'Suche die Kamera im Netz (bis zu 30 s) …'));
    const ip = h('input', { inputmode: 'decimal', placeholder: cam.ip, value: '' }) as HTMLInputElement;
    const field = h('label', { class: 'field', hidden: true }, h('span', {}, 'Neue IP-Adresse'), ip);
    const apply = async (addr: string, port?: number) => {
      try {
        await api(`/api/cameras/${cam.id}/address`, 'POST', { ip: addr, port });
        toast(`„${cam.name}“: neue Adresse ${addr}`);
        void refresh();
        return true;
      } catch (e) { msg.replaceChildren(h('div', { class: 'err' }, (e as Error).message)); return false; }
    };
    let found: { ip: string; port: number } | null = null;
    modal(`„${cam.name}“ wiederfinden`, [
      h('p', {}, `Bisher unter ${cam.ip}. Router vergeben nach einem Neustart oft eine neue Adresse.`), msg, field,
    ], [
      { label: 'Abbrechen' },
      { label: 'Übernehmen', kind: 'primary', run: () => found ? apply(found.ip, found.port) : ip.value.trim() ? apply(ip.value.trim()) : (ip.focus(), false) },
    ]);
    void api<{ found: { ip: string; port: number; model: string } | null }>(`/api/cameras/${cam.id}/relocate`, 'POST').then((r) => {
      found = r.found;
      if (found) msg.replaceChildren(h('div', { class: 'ok' }, `Gefunden unter ${found.ip} (gleiche Kamera) – übernehmen?`));
      else {
        msg.replaceChildren(h('div', { class: 'note' }, 'Nicht automatisch gefunden. Manche Kameras antworten nicht auf die Suche – die Adresse steht in der Kamera-App oder im Router.'));
        field.hidden = false;
        ip.focus();
      }
    }).catch((e) => { msg.replaceChildren(h('div', { class: 'err' }, (e as Error).message)); field.hidden = false; });
  }

  let sig = '';
  let profileCount = 0;
  function render() {
    if (!sys || pressing) return;
    const cams = sys.cameras.filter((c) => c.kind !== 'mic');
    const k = JSON.stringify([profileCount, sys.camera_users, cams, cams.map((c) => [sys!.streams[c.id], sys!.reach[c.id], sys!.streams[`${c.id}_hq`]?.ready])]);
    if (k === sig) return;
    sig = k;
    const live = cams.filter((c) => sys!.streams[c.id]?.ready).length;
    count.textContent = cams.length ? `${live}/${cams.length} live` : '';
    addBtn.hidden = !cams.length;
    addBtn.disabled = cams.length >= MAX_CAMS;
    addBtn.title = cams.length >= MAX_CAMS ? `höchstens ${MAX_CAMS} Kameras` : 'Kamera hinzufügen';
    for (const id of [...shots.keys()]) if (!cams.some((c) => c.id === id)) shots.delete(id);
    list.classList.toggle('none', !cams.length);
    list.replaceChildren(...(cams.length ? cams.map((c, i) => card(c, i, cams)) : [h('div', { class: 'empty' },
      h('b', {}, 'Noch keine Kamera'),
      h('p', {}, profileCount ? 'Einen gespeicherten Aufbau laden – oder Kameras einzeln hinzufügen.' : 'IP-Kameras im selben Netz hinzufügen – oder zum Ausprobieren ein Testbild.'),
      h('div', { class: 'row' },
        ...(profileCount && onProfiles ? [btn('Aufbau-Profil laden', onProfiles, 'btn primary')] : []),
        btn('Kamera hinzufügen', () => openForm(), profileCount ? 'btn' : 'btn primary'), btn('Im Netz suchen', () => openForm(true), 'btn')))]));
  }

  // ───────── Dialog „Kamera hinzufügen“ ─────────
  interface Profile { name: string; uri?: string; width?: number; height?: number; encoding?: string; audio?: boolean; error?: string }
  function openForm(search = false) {
    let kind: 'onvif' | 'rtsp' | 'usb' | 'browser' | 'test' = 'onvif';
    const kindSeg = h('div', { class: 'seg' });
    const fName = h('input', { placeholder: 'z. B. Totale, Kopfende' }) as HTMLInputElement;
    const fIp = h('input', { placeholder: '192.168.0.139', inputmode: 'decimal' }) as HTMLInputElement;
    const fPort = h('input', { placeholder: '80', inputmode: 'numeric', value: '80' }) as HTMLInputElement;
    const fUser = h('input', { placeholder: 'admin', autocomplete: 'off' }) as HTMLInputElement;
    const fPass = h('input', { type: 'password', autocomplete: 'new-password' }) as HTMLInputElement;
    const fRtsp = h('input', { placeholder: 'rtsp://192.168.0.10:554/stream1' }) as HTMLInputElement;
    const fLive = h('select') as HTMLSelectElement;
    // USB-Kamera am Laptop: Gerät, Auflösung (Höchstwert), Mikrofon dazu
    const fDev = h('select', { 'aria-label': 'USB-Kamera' }) as HTMLSelectElement;
    const fRes = h('select', { 'aria-label': 'Auflösung' }, h('option', { value: '720p' }, '720p (empfohlen)'), h('option', { value: '1080p' }, '1080p')) as HTMLSelectElement;
    const fAud = h('select', { 'aria-label': 'Ton' }) as HTMLSelectElement;
    const fRec = h('select') as HTMLSelectElement;
    const msg = h('div', { class: 'msg' });
    const found = h('div', { class: 'found' });
    const field = (label: string, inp: HTMLElement) => h('label', { class: 'field' }, h('span', {}, label), inp);
    const rowIp = h('div', { class: 'pair' }, field('IP-Adresse', fIp), field('ONVIF-Port', fPort));
    const rowRtsp = field('RTSP-Adresse', fRtsp);
    const rowAuth = h('div', { class: 'pair' }, field('Benutzer', fUser), field('Passwort', fPass));
    const rowProfiles = h('div', { class: 'pair', hidden: true }, field('Live-Bild', fLive), field('Aufnahme', fRec));
    const rowUsb = h('div', { class: 'usbRows' },
      h('div', { class: 'pairWide' }, field('Kamera am Laptop mit MJ_RESQSIM', fDev), btn('↻ Neu suchen', () => void loadUsb(), 'btn small')),
      h('div', { class: 'pair' }, field('Auflösung (höchstens)', fRes), field('Ton', fAud)));
    let usbLoaded = false;
    async function loadUsb() {
      usbLoaded = true;
      fDev.replaceChildren(h('option', { value: '' }, 'suche …'));
      try {
        const [vids, auds] = await Promise.all([api<DevInfo[]>('/api/video-devices'), api<DevInfo[]>('/api/audio-devices')]);
        // virtuelle Kameras (OBS & Co.) ans Ende; schon eingerichtete markiert
        const virt = (d: DevInfo) => /virtual|obs|snap camera|xsplit/i.test(d.name);
        const sorted = [...vids.filter((d) => !virt(d)), ...vids.filter(virt)];
        fDev.replaceChildren(...(sorted.length
          ? sorted.map((d) => h('option', { value: d.device, disabled: !!d.used_by }, `${d.name}${d.used_by ? ` (schon: ${d.used_by})` : ''}`))
          : [h('option', { value: '' }, 'keine USB-Kamera gefunden')]));
        const pick = sorted.find((d) => !d.used_by);
        if (sorted.length && !pick) fDev.prepend(h('option', { value: '' }, 'alle schon eingerichtet'));
        fDev.value = pick?.device ?? '';
        if (pick && !fName.value) fName.value = pick.name;
        fAud.replaceChildren(h('option', { value: '' }, 'ohne Ton'), ...auds.map((a) => h('option', { value: a.device }, a.name)));
        // Mikrofon der Kamera selbst vorschlagen (gleicher Name, z. B. „Mikrofon (Logi C270 HD WebCam)“)
        const own = pick ? auds.find((a) => a.name.includes(pick.name)) : undefined;
        fAud.value = own?.device ?? '';
        if (!sorted.length) say('Keine USB-Kamera gefunden – anstecken und „Neu suchen“.', 'err');
        else if (!pick) say('Alle gefundenen USB-Kameras sind schon eingerichtet – weitere anstecken und „Neu suchen“.', 'err');
        else say('Nur Kameras, die am Laptop mit MJ_RESQSIM stecken – nicht die des Geräts, auf dem diese Seite gerade offen ist. USB reicht etwa 5 m, mit aktiver Verlängerung mehr. Teams, Zoom & Co. dürfen die Kamera nicht gleichzeitig nutzen.');
      } catch (e) { say((e as Error).message, 'err'); }
    }
    fDev.addEventListener('change', () => {
      const name = fDev.selectedOptions[0]?.textContent ?? '';
      if (!fName.value || fName.dataset.auto === '1') { fName.value = name; fName.dataset.auto = '1'; }
    });
    fName.addEventListener('input', () => { fName.dataset.auto = ''; });
    const findBtn = btn('Im Netz suchen', () => void discover(), 'btn small');
    const say = (text: string, cls = 'note') => msg.replaceChildren(text ? h('div', { class: cls }, text) : '');

    const setKind = (k: typeof kind) => {
      kind = k;
      for (const b of Array.from(kindSeg.children)) b.classList.toggle('on', (b as HTMLElement).dataset.k === k);
      rowIp.hidden = findBtn.hidden = k !== 'onvif';
      found.hidden = k !== 'onvif';
      rowProfiles.hidden = k !== 'onvif' || !fLive.options.length;
      rowRtsp.hidden = k !== 'rtsp';
      rowAuth.hidden = k === 'test' || k === 'usb' || k === 'browser';
      rowUsb.hidden = k !== 'usb';
      if (k === 'usb') { if (!usbLoaded) void loadUsb(); else say(''); return; }
      say(k === 'onvif' ? 'Port oft 80, 8000 oder 8080. Die Bildquellen werden automatisch ermittelt.'
        : k === 'rtsp' ? 'Für Kameras ohne ONVIF – die Adresse steht im Handbuch oder in der Kamera-App.'
        : k === 'browser' ? 'Kamera eines anderen Laptops, Handys oder Tablets: Nach dem Speichern gibt es einen Link und QR-Code. '
          + 'Das Gerät sendet sein Bild dann über den Browser – im WLAN und über das Internet. Die Seite muss dort offen bleiben.'
        : 'Farbbalken mit Ton, zum Ausprobieren ohne Kamera.');
    };
    for (const [k, label] of [['onvif', 'IP-Kamera'], ['rtsp', 'RTSP'], ['usb', 'USB am Laptop'], ['browser', 'Anderes Gerät'], ['test', 'Testbild']] as const) {
      const b = btn(label, () => setKind(k));
      b.dataset.k = k;
      if (k === 'usb' && !atLaptop) {
        b.disabled = true;
        b.title = 'Nur am Laptop mit MJ_RESQSIM selbst – seine Kameras schaltet niemand aus der Ferne ein';
      }
      kindSeg.append(b);
    }

    async function probe() {
      say('Frage Kamera ab …');
      try {
        const r = await api<{ info: Record<string, string>; profiles: Profile[]; live: Profile; record: Profile }>('/api/cameras/probe', 'POST',
          { ip: fIp.value.trim(), port: Number(fPort.value) || 80, user: fUser.value, password: fPass.value, auto: !fPass.value });
        const opts = (s: HTMLSelectElement, pick: Profile) => s.replaceChildren(...r.profiles.filter((p) => p.uri).map((p) => {
          const o = h('option', { value: p.uri! }, `${p.name} · ${p.width}×${p.height} ${p.encoding ?? ''}${p.audio ? ' · Ton' : ''}`);
          if (p.uri === pick.uri) o.selected = true;
          return o;
        }));
        opts(fLive, r.live);
        opts(fRec, r.record);
        rowProfiles.hidden = false;
        if (!fName.value) fName.value = r.info.model || '';
        say(`✓ ${r.info.manufacturer} ${r.info.model} gefunden – ${r.profiles.length} Profil(e).`, 'ok');
      } catch (e) { say((e as Error).message, 'err'); }
    }

    async function save() {
      if (kind === 'usb' && !fDev.value) { say('Bitte eine USB-Kamera wählen.', 'err'); return false; }
      say(kind === 'onvif' ? 'Verbinde und speichere …' : kind === 'usb' ? 'Frage die Kamera nach ihren Bildformaten …' : 'Speichere …');
      try {
        const body: Record<string, unknown> = { kind, name: fName.value.trim() };
        if (kind === 'onvif') Object.assign(body, { ip: fIp.value.trim(), port: Number(fPort.value) || 80, user: fUser.value, password: fPass.value, auto: !fPass.value, live: fLive.value || undefined, record: fRec.value || undefined });
        if (kind === 'rtsp') Object.assign(body, { rtsp_live: fRtsp.value.trim(), user: fUser.value, password: fPass.value });
        if (kind === 'usb') Object.assign(body, { device: fDev.value, res: fRes.value, audio_device: fAud.value });
        const saved = await api<CameraInfo>('/api/cameras', 'POST', body);
        void refresh();
        if (kind === 'browser') { setTimeout(() => void openSendLink(saved), 0); return true; }
        toast('Kamera gespeichert – das Bild erscheint in wenigen Sekunden');
        return true;
      } catch (e) { say((e as Error).message, 'err'); return false; }
    }

    async function discover() {
      findBtn.disabled = true;
      // ANNAHME: usual duration "up to 30 s" as in the former hint text – not measured with cameras yet
      const prog = searchProgress('Suche Kameras im Netz und probiere die Anmeldung …', 'meist bis 30 s', 30000);
      found.replaceChildren(prog.el);
      try {
        const res = sortHits(await api<DiscoverHit[]>('/api/cameras/discover?login=1'));
        found.replaceChildren(...(res.length ? res.map(hit) : [h('div', { class: 'note' }, 'Keine Kamera gefunden. Manche antworten nicht auf die Suche – dann die IP eintragen.')]));
      } catch (e) { found.replaceChildren(h('div', { class: 'err' }, (e as Error).message)); }
      finally { prog.stop(); findBtn.disabled = false; }
    }

    /** Treffer der Suche: bereit → „Hinzufügen“ (ein Klick, Zugangsdaten bleiben im Hub); sonst Felder ausfüllen */
    function hit(d: DiscoverHit) {
      const text = [h('b', {}, hitTitle(d)), h('span', {}, hitStatus(d))];
      const fill = () => {
        fIp.value = d.host; fPort.value = String(d.port || 80);
        if (!fName.value) fName.value = hitTitle(d);
        found.replaceChildren();
        if (d.login === 'ok') { fUser.value = d.user ?? ''; fPass.value = ''; fPass.placeholder = 'aus der Suche'; void probe(); }
        else if (d.login === 'stream') { fUser.value = d.user ?? ''; fPass.value = ''; fPass.focus(); } // Passwort aus der Kamera-App
        else fUser.focus();
      };
      if (d.login !== 'ok' || d.known) {
        const b = btn('', fill, 'hit');
        b.replaceChildren(...text);
        return b;
      }
      const add = btn('Hinzufügen', () => void quickAdd(d, add), 'btn small primary');
      return h('div', { class: 'hit ready' }, h('div', { class: 'txt' }, ...text), btn('Anpassen', fill, 'btn small'), add);
    }

    async function quickAdd(d: DiscoverHit, b: HTMLButtonElement) {
      b.disabled = true;
      say(`Füge „${hitTitle(d)}“ hinzu …`);
      try {
        const taken = (sys?.cameras ?? []).map((c) => c.name);
        await api<CameraInfo>('/api/cameras', 'POST', { kind: 'onvif', name: fName.value.trim() || suggestName(d, taken), ip: d.host, port: d.port || 80, user: d.user, auto: true });
        void refresh();
        closeForm();
        toast('Kamera hinzugefügt – das Bild erscheint in wenigen Sekunden');
      } catch (e) { say((e as Error).message, 'err'); b.disabled = false; }
    }

    const closeForm = modal('Kamera hinzufügen', [
      h('div', { class: 'row' }, kindSeg, h('span', { class: 'sp' }), findBtn), found,
      field('Name', fName), rowIp, rowRtsp, rowUsb, rowAuth, rowProfiles, msg,
    ], [
      { label: 'Abbrechen' },
      { label: 'Prüfen', run: probe, keepOpen: true },
      { label: 'Speichern', kind: 'primary', run: save },
    ], true);
    setKind('onvif');
    // „Prüfen“ gibt es nur für IP-Kameras
    const probeBtn = Array.from(document.querySelectorAll('.modal .actions .btn')).find((b) => b.textContent === 'Prüfen') as HTMLElement | undefined;
    const sync = () => { if (probeBtn) probeBtn.hidden = kind !== 'onvif'; };
    kindSeg.addEventListener('click', sync);
    sync();
    if (search) void discover(); else fName.focus();
  }

  let refresh: () => Promise<void> = async () => {};
  return {
    el,
    /** refresh: neuen Gesamtstatus holen (nach Änderungen sofort statt erst beim nächsten Abfragen) */
    setRefresh(fn: () => Promise<void>) { refresh = fn; },
    update(s: SystemInfo) { sys = s; render(); },
    /** Anzahl gespeicherter Aufbau-Profile (leerer Zustand bietet dann „Profil laden“ an) */
    setProfileCount(n: number) { profileCount = n; render(); },
  };
}
