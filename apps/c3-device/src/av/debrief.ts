/**
 * Debriefer-Ansicht: dieselbe Bühne wie das Publikum, dazu
 *  - Bühnensteuerung (Raster/Fokus, Großbild per Klick, Tonquelle, Einblendung) – wirkt sofort beim Publikum,
 *  - Kameraverwaltung (ONVIF per IP, Suche im Netz, RTSP-Adresse, Testbild; max. 5),
 *  - Zugang von außen (Tunnel-Adresse, QR-Code, Links),
 *  - Ereignisse vom Monitor.
 */
import './av.css';
import { connect, Snapshot } from '../control';
import { api, CameraInfo, connectHub, getInfo, HubInfo, HubState, StageState } from './hub';
import { escapeHtml, Stage } from './stage';
import { btn, h } from './dom';
import { buildNotify } from './notify-ui';
import { buildRecording } from './recording-ui';
import { audioToggles, toggleAudio } from './sound';
import { buildMics } from './mics-ui';

const side = document.getElementById('side')!;
const conn = document.getElementById('conn')!;
const monState = document.getElementById('monState')!;
let state: HubState | null = null;
let info: HubInfo | null = null;

const setStage = (p: Partial<StageState>) => api('/api/stage', 'POST', p).catch((e) => alert(e.message));

// ───────── Bühne ─────────
const stage = new Stage(document.getElementById('stageWrap')!, {
  remote: false,
  onTileClick: (id) => {
    if (!state) return;
    const s = state.stage;
    // Klick: Großbild für alle; erneuter Klick aufs Großbild → zurück zum Raster
    if (s.layout === 'focus' && s.focus === id) void setStage({ layout: 'grid' });
    else void setStage({ layout: 'focus', focus: id });
  },
  onAudioClick: (id) => void setStage({ audio: toggleAudio(state?.stage.audio, id) }),
});

// ───────── Seitenleiste: Publikum ─────────
const secStage = h('section', {}, h('h2', {}, 'Publikum'));
const segGrid = btn('Raster', () => void setStage({ layout: 'grid' }));
const segFocus = btn('Großbild', () => void setStage({ layout: 'focus', focus: state?.stage.focus ?? 'monitor' }));
const audioBox = h('div', { class: 'audio-box' });
// Eigene Hörauswahl des Debriefers (nur auf diesem Gerät, bleibt nach Neuladen erhalten) – unabhängig vom Publikum
const hearBox = h('div', { class: 'audio-box' });
let hearing: string | null = localStorage.getItem('resqsim.hear') || null;
function setHearing(next: string | null) {
  hearing = next;
  if (next) localStorage.setItem('resqsim.hear', next); else localStorage.removeItem('resqsim.hear');
  stage.setLocalAudio(next);
  hearBox.dataset.sig = '';
  renderStageControls();
}
stage.setLocalAudio(null); // Ton erst nach Klick (Autoplay-Regeln); gespeicherte Auswahl wird mit dem ersten Klick aktiv
document.addEventListener('pointerdown', () => { if (hearing) stage.setLocalAudio(hearing); }, { once: true });
const bannerIn = h('input', { placeholder: 'Einblendung, z. B. „Szene 1 – Übergabe“', maxlength: '120' }) as HTMLInputElement;
const showBanner = () => void setStage({ banner: bannerIn.value.trim() });
bannerIn.addEventListener('keydown', (e) => { if (e.key === 'Enter') showBanner(); });
const replayInfo = h('div', { class: 'replay-info', hidden: true });
secStage.append(
  replayInfo,
  h('div', { class: 'row' }, h('div', { class: 'seg' }, segGrid, segFocus), h('span', { class: 'note' }, 'Kachel anklicken = Großbild für alle')),
  h('div', { class: 'note' }, 'Ton fürs Publikum (mehrere möglich):'), audioBox,
  h('div', { class: 'note' }, '🎧 Ich höre hier (nur dieses Gerät, Publikum unverändert):'), hearBox,
  h('div', { class: 'row' }, bannerIn),
  h('div', { class: 'row' }, btn('Einblenden', showBanner, 'btn primary'), btn('Ausblenden', () => { bannerIn.value = ''; void setStage({ banner: '' }); })),
);

// ───────── Seitenleiste: Kameras ─────────
const camCount = h('span', { class: 'note' });
const camList = h('div');
const camMsg = h('div');
const secCams = h('section', {}, h('h2', {}, 'Kameras', camCount, h('span', { class: 'sp' })), camList, camMsg);

function msg(el: HTMLElement, text: string, kind: 'err' | 'ok' | 'note' = 'note') {
  el.replaceChildren(text ? h('div', { class: kind }, text) : '');
}

function renderCams() {
  if (!state) return;
  const cams = state.cameras.filter((c) => c.kind !== 'mic');
  camCount.textContent = `${cams.length}/5`;
  addBtn.disabled = cams.length >= 5;
  camList.replaceChildren(...(cams.length ? cams.map((c, i) => camRow(c, i, cams)) : [h('div', { class: 'note' }, 'Noch keine Kamera. Unten hinzufügen.')]));
}

function camRow(c: CameraInfo, i: number, all: CameraInfo[]) {
  const st = state!.streams[c.id];
  const dot = h('i', { class: `dot ${st?.ready ? 'ok' : 'bad'}`, title: st?.ready ? `live · ${st.tracks.join(', ')}` : 'kein Signal' });
  const detail = c.kind === 'test' ? 'Testbild' : c.kind === 'rtsp' ? 'RTSP' : [c.info.manufacturer, c.info.model].filter(Boolean).join(' ') || 'ONVIF';
  const move = (d: number) => {
    const ids = state!.cameras.map((x) => x.id);
    const a = ids.indexOf(c.id);
    const b = ids.indexOf(all[i + d]?.id ?? '');
    if (a < 0 || b < 0) return;
    [ids[a], ids[b]] = [ids[b], ids[a]];
    void api('/api/cameras/order', 'POST', ids);
  };
  return h('div', { class: 'cam' }, dot,
    h('div', { class: 'meta' }, h('b', {}, c.name), h('small', {}, `${detail}${c.ip ? ' · ' + c.ip : ''}${st?.ready ? ` · ${st.readers} Zuschauer` : ''}`)),
    h('div', { class: 'acts' },
      btn('↑', () => move(-1), 'btn small', 'nach vorn'),
      btn('↓', () => move(1), 'btn small', 'nach hinten'),
      btn('✎', () => {
        const n = prompt('Name der Kamera', c.name);
        if (n && n.trim()) void api(`/api/cameras/${c.id}`, 'PATCH', { name: n.trim() });
      }, 'btn small', 'umbenennen'),
      btn('✕', () => { if (confirm(`„${c.name}“ entfernen?`)) void api(`/api/cameras/${c.id}`, 'DELETE'); }, 'btn small danger', 'entfernen'),
    ));
}

// Formular „Kamera hinzufügen“
const form = h('div', { class: 'form', hidden: true });
const addBtn = btn('＋ Kamera hinzufügen', () => { form.hidden = !form.hidden; }, 'btn');
const findBtn = btn('🔍 Im Netz suchen', () => void discover(), 'btn');
const found = h('div');
secCams.append(h('div', { class: 'row' }, addBtn, findBtn), found, form);

let kind: 'onvif' | 'rtsp' | 'test' = 'onvif';
const kindSeg = h('div', { class: 'seg' });
const fName = h('input', { placeholder: 'z. B. Totale, Kopfende' }) as HTMLInputElement;
const fIp = h('input', { placeholder: '192.168.0.139', inputmode: 'decimal' }) as HTMLInputElement;
const fPort = h('input', { placeholder: '80', inputmode: 'numeric', value: '80' }) as HTMLInputElement;
const fUser = h('input', { placeholder: 'admin', autocomplete: 'off' }) as HTMLInputElement;
const fPass = h('input', { type: 'password', autocomplete: 'new-password' }) as HTMLInputElement;
const fRtsp = h('input', { placeholder: 'rtsp://192.168.0.10:554/stream1' }) as HTMLInputElement;
const fLive = h('select');
const fRec = h('select');
const probeOut = h('div');
const formMsg = h('div');
const rowIp = h('label', { class: 'f' }, h('span', {}, 'IP-Adresse'), fIp);
const rowPort = h('label', { class: 'f' }, h('span', {}, 'ONVIF-Port'), fPort);
const rowRtsp = h('label', { class: 'f' }, h('span', {}, 'RTSP-Adresse'), fRtsp);
const rowUser = h('label', { class: 'f' }, h('span', {}, 'Benutzer'), fUser);
const rowPass = h('label', { class: 'f' }, h('span', {}, 'Passwort'), fPass);
const rowProfiles = h('div', { hidden: true },
  h('label', { class: 'f' }, h('span', {}, 'Live-Bild'), fLive),
  h('label', { class: 'f' }, h('span', {}, 'Aufnahme'), fRec));
const probeBtn = btn('Verbinden & prüfen', () => void probe(), 'btn');
const saveBtn = btn('Speichern', () => void save(), 'btn primary');

function setKind(k: typeof kind) {
  kind = k;
  for (const b of Array.from(kindSeg.children)) b.classList.toggle('on', (b as HTMLElement).dataset.k === k);
  rowIp.hidden = rowPort.hidden = probeBtn.hidden = k !== 'onvif';
  rowProfiles.hidden = k !== 'onvif' || !fLive.options.length;
  rowRtsp.hidden = k !== 'rtsp';
  rowUser.hidden = rowPass.hidden = k === 'test';
  msg(formMsg, k === 'onvif' ? 'IP und ONVIF-Port der Kamera (oft 80, 8000 oder 8080). Die Stream-Adressen werden automatisch ermittelt.'
    : k === 'rtsp' ? 'Für Kameras ohne ONVIF: RTSP-Adresse aus dem Handbuch/der Kamera-App.' : 'Testbild mit Ton (ffmpeg) – zum Ausprobieren ohne Kamera.');
}
for (const [k, label] of [['onvif', 'IP-Kamera (ONVIF)'], ['rtsp', 'RTSP-Adresse'], ['test', 'Testbild']] as const) {
  const b = btn(label, () => setKind(k));
  b.dataset.k = k;
  kindSeg.append(b);
}
form.append(
  h('div', { class: 'row' }, kindSeg),
  h('label', { class: 'f' }, h('span', {}, 'Name'), fName),
  rowIp, rowPort, rowRtsp, rowUser, rowPass, rowProfiles, probeOut, formMsg,
  h('div', { class: 'row' }, probeBtn, saveBtn, btn('Abbrechen', () => { form.hidden = true; })),
);
setKind('onvif');

interface Profile { name: string; uri?: string; width?: number; height?: number; encoding?: string; audio?: boolean; error?: string }
async function probe() {
  msg(formMsg, 'Frage Kamera ab …');
  probeBtn.disabled = true;
  try {
    const r = await api<{ info: Record<string, string>; profiles: Profile[]; live: Profile; record: Profile }>('/api/cameras/probe', 'POST',
      { ip: fIp.value.trim(), port: Number(fPort.value) || 80, user: fUser.value, password: fPass.value });
    const opts = (sel: HTMLSelectElement, pick: Profile) => {
      sel.replaceChildren(...r.profiles.filter((p) => p.uri).map((p) => {
        const o = h('option', { value: p.uri! }, `${p.name} · ${p.width}×${p.height} ${p.encoding ?? ''}${p.audio ? ' · Ton' : ''}`);
        if (p.uri === pick.uri) o.selected = true;
        return o;
      }));
    };
    opts(fLive, r.live);
    opts(fRec, r.record);
    rowProfiles.hidden = false;
    if (!fName.value) fName.value = r.info.model || '';
    msg(formMsg, `✓ ${r.info.manufacturer} ${r.info.model} (Firmware ${r.info.firmware}) – ${r.profiles.length} Profil(e). Speichern übernimmt die Kamera.`, 'ok');
  } catch (e) {
    msg(formMsg, (e as Error).message, 'err');
  } finally {
    probeBtn.disabled = false;
  }
}

async function save() {
  saveBtn.disabled = true;
  msg(formMsg, kind === 'onvif' ? 'Verbinde und speichere …' : 'Speichere …');
  try {
    const body: Record<string, unknown> = { kind, name: fName.value.trim() };
    if (kind === 'onvif') Object.assign(body, { ip: fIp.value.trim(), port: Number(fPort.value) || 80, user: fUser.value, password: fPass.value, live: fLive.value || undefined, record: fRec.value || undefined });
    if (kind === 'rtsp') Object.assign(body, { rtsp_live: fRtsp.value.trim(), user: fUser.value, password: fPass.value });
    await api('/api/cameras', 'POST', body);
    form.hidden = true;
    for (const i of [fName, fIp, fPass, fRtsp]) i.value = '';
    fLive.replaceChildren();
    fRec.replaceChildren();
    setKind(kind);
    msg(camMsg, 'Kamera gespeichert – das Bild erscheint in wenigen Sekunden.', 'ok');
    setTimeout(() => msg(camMsg, ''), 6000);
  } catch (e) {
    msg(formMsg, (e as Error).message, 'err');
  } finally {
    saveBtn.disabled = false;
  }
}

async function discover() {
  findBtn.disabled = true;
  found.replaceChildren(h('div', { class: 'note' }, 'Suche ONVIF-Kameras im Netz (ca. 3–6 s) …'));
  try {
    const list = await api<{ host: string; port: number; name: string; hardware: string; known: boolean }[]>('/api/cameras/discover');
    found.replaceChildren(...(list.length ? list.map((d) => h('div', { class: 'found' },
      h('span', {}, `${d.host}:${d.port} ${[d.name, d.hardware].filter(Boolean).join(' ')}${d.known ? ' (schon eingerichtet)' : ''}`),
      btn('übernehmen', () => {
        setKind('onvif');
        fIp.value = d.host; fPort.value = String(d.port || 80);
        if (!fName.value) fName.value = d.name || d.hardware || '';
        form.hidden = false;
        fUser.focus();
      }, 'btn small'),
    )) : [h('div', { class: 'note' }, 'Keine Kamera gefunden. Manche Kameras antworten nicht auf die Suche – dann IP von Hand eintragen.')]));
  } catch (e) {
    msg(found, (e as Error).message, 'err');
  } finally {
    findBtn.disabled = false;
  }
}

// ───────── Seitenleiste: Zugang von außen ─────────
const secNet = h('section', {}, h('h2', {}, 'Zugang'));
const netBody = h('div');
secNet.append(netBody);
let lastTunnel = '';
// Zugangslinks als Kacheln: Symbol + Name, darunter Öffnen / Kopieren / QR. Umschalter Lokal ↔ Öffentlich.
type LinkKey = 'monitor' | 'instructor' | 'audience' | 'debrief';
const ICON: Record<LinkKey, string> = {
  monitor: '<rect x="3" y="4" width="18" height="13" rx="2"/><path d="M6 11h3l1.5-3 3 6 1.5-3H18"/><path d="M9 21h6M12 17v4"/>',
  instructor: '<path d="M4 6h10M18 6h2M4 12h4M12 12h8M4 18h12M20 18h0"/><circle cx="16" cy="6" r="2"/><circle cx="10" cy="12" r="2"/><circle cx="18" cy="18" r="2"/>',
  audience: '<circle cx="9" cy="8" r="3"/><path d="M3 20c0-3.3 2.7-6 6-6s6 2.7 6 6"/><circle cx="17" cy="9" r="2.5"/><path d="M15.5 14.2c3 .3 5.5 2.6 5.5 5.8"/>',
  debrief: '<rect x="3" y="8" width="18" height="12" rx="2"/><path d="M3 8l2-4h14l2 4M8 4l2 4M14 4l2 4M10 12.5v4l3.5-2z"/>',
};
const LINKS: [LinkKey, string, string][] = [
  ['monitor', 'Monitor', 'iPad am Übungsplatz'],
  ['instructor', 'Instruktor', 'Steuerung am Handy'],
  ['audience', 'Publikum', 'Zuschauen'],
  ['debrief', 'Debriefer', 'diese Ansicht'],
];
let netScope: 'lan' | 'public' = 'lan';
let lanBase = '';
let openQr: LinkKey | null = null;
function icon(k: LinkKey) {
  const span = h('span', { class: 'ico' });
  span.innerHTML = `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round">${ICON[k]}</svg>`;
  return span;
}
function renderNet(force = false) {
  if (!state || !info) return;
  const t = state.tunnel;
  const key = JSON.stringify(t) + state.tools.cloudflared + netScope + lanBase + openQr;
  if (key === lastTunnel && !force) return;
  lastTunnel = key;
  const lanList = info.lan;
  if (!lanList.includes(lanBase)) lanBase = lanList.find((u) => !u.includes('//192.168.56.')) ?? lanList[0] ?? '';
  const pub = !!(t.url && t.links);
  if (netScope === 'public' && !pub) netScope = 'lan';
  const url = (k: LinkKey) => netScope === 'public' ? t.links![k] : `${lanBase}${{ monitor: '/', instructor: '/instructor.html', audience: '/audience.html', debrief: '/debrief.html' }[k]}`;

  const segLan = btn('Lokales Netz', () => { netScope = 'lan'; openQr = null; renderNet(); });
  const segPub = btn('Öffentlich', () => { netScope = 'public'; openQr = null; renderNet(); });
  segLan.classList.toggle('on', netScope === 'lan');
  segPub.classList.toggle('on', netScope === 'public');
  segPub.disabled = !pub;

  const status = pub ? h('div', { class: 'ok' }, '● Öffentlich erreichbar (Cloudflare-Tunnel)')
    : t.enabled === false ? h('div', { class: 'note' }, 'Tunnel ist aus (Start mit --no-tunnel) – nur lokales Netz.')
    : t.error ? h('div', { class: 'err' }, `○ Kein öffentlicher Zugang: ${t.error}`)
    : h('div', { class: 'note' }, state.tools.cloudflared ? '○ Tunnel startet …' : '○ cloudflared nicht installiert – nur lokales Netz.');

  const tiles = h('div', { class: 'links-grid' }, ...LINKS.map(([k, label, sub]) => {
    const u = url(k);
    const copyBtn = btn('', async () => {
      await navigator.clipboard?.writeText(u).catch(() => {});
      copyBtn.textContent = '✓';
      setTimeout(() => { copyBtn.textContent = '⧉'; }, 1200);
    }, 'mini', 'Link kopieren');
    copyBtn.textContent = '⧉';
    const qrBtn = btn('▦', () => { openQr = openQr === k ? null : k; renderNet(); }, `mini${openQr === k ? ' on' : ''}`, 'QR-Code zeigen');
    return h('div', { class: `link-tile${openQr === k ? ' sel' : ''}` },
      h('a', { href: u, target: '_blank', rel: 'noopener', title: u }, icon(k), h('b', {}, label), h('small', {}, sub)),
      h('div', { class: 'link-acts' }, copyBtn, qrBtn));
  }));

  const parts: (Node | string)[] = [status, h('div', { class: 'seg scope' }, segLan, segPub), tiles];
  if (openQr) {
    const k = openQr;
    const qr = h('div', { class: 'qr' });
    const q = netScope === 'public' ? `/api/qr/${k}.svg` : `/api/qr/${k}.svg?base=${encodeURIComponent(lanBase)}`;
    fetch(q).then((r) => r.text()).then((svg) => { if (svg.startsWith('<svg')) qr.innerHTML = svg; }).catch(() => {});
    parts.push(h('div', { class: 'qr-box' }, qr, h('div', { class: 'note' }, `${LINKS.find((x) => x[0] === k)![1]} – mit der Handykamera scannen`),
      h('div', { class: 'note url' }, url(k))));
  }
  if (netScope === 'lan') {
    if (lanList.length > 1) {
      const sel = h('select', { class: 'lan-sel', title: 'Netzwerkadresse dieses Laptops' }, ...lanList.map((u) => h('option', { value: u }, u.replace('http://', '')))) as HTMLSelectElement;
      sel.value = lanBase;
      sel.addEventListener('change', () => { lanBase = sel.value; renderNet(); });
      parts.push(h('div', { class: 'note' }, 'Adresse: ', sel));
    }
    parts.push(h('div', { class: 'note' }, 'Geräte müssen im selben WLAN sein. Die Monitor-Spiegelung funktioniert nur im lokalen Netz.'));
  } else {
    parts.push(h('div', { class: 'note' }, `Die Adresse ändert sich bei jedem Start. Zugangsschlüssel: ${info.accessKey ?? '–'}`));
  }
  netBody.replaceChildren(...parts);
}

// ───────── Seitenleiste: Ereignisse vom Monitor ─────────
const events = h('div', { id: 'events' });
const secEvents = h('section', {}, h('h2', {}, 'Ereignisse vom Monitor'), events);
let lastEventsKey = '';
function renderEvents(s: Snapshot) {
  const key = s.events.map((e) => e.at).join();
  if (key === lastEventsKey) return;
  lastEventsKey = key;
  events.innerHTML = s.events.slice(0, 40).map((e) =>
    `<div class="${e.level}"><time>${new Date(e.at).toLocaleTimeString('de-AT')}</time>${escapeHtml(e.text)}</div>`).join('') || '<div class="note">–</div>';
}

const notify = buildNotify();
const mics = buildMics();
const recording = buildRecording(document.getElementById('recPill')!);
side.append(recording.el, secStage, secCams, mics.el, secNet, notify.el, secEvents);

// ───────── Zustand vom Hub ─────────
function renderStageControls() {
  if (!state) return;
  const s = state.stage;
  segGrid.classList.toggle('on', s.layout === 'grid');
  segFocus.classList.toggle('on', s.layout === 'focus');
  const sources = [{ id: 'monitor', name: 'Monitor' }, ...state.cameras.map((c) => ({ id: c.id, name: c.name, mic: c.kind === 'mic' }))];
  const sig = JSON.stringify([sources, s.audio]);
  if (audioBox.dataset.sig !== sig) {
    audioBox.dataset.sig = sig;
    audioBox.replaceChildren(audioToggles(sources, s.audio, (next) => void setStage({ audio: next })));
  }
  const hsig = JSON.stringify([sources, hearing]);
  if (hearBox.dataset.sig !== hsig) {
    hearBox.dataset.sig = hsig;
    hearBox.replaceChildren(audioToggles(sources, hearing, setHearing));
    hearBox.firstElementChild?.classList.add('hear');
  }
  if (document.activeElement !== bannerIn && s.banner) bannerIn.value = s.banner;
  const r = s.mode === 'replay' ? s.replay : null;
  replayInfo.hidden = !r;
  if (r && replayInfo.dataset.sig !== `${r.rec}|${r.title}`) {
    replayInfo.dataset.sig = `${r.rec}|${r.title}`;
    replayInfo.replaceChildren(
      h('span', {}, `↺ Publikum sieht Wiederholung: ${r.title}`),
      h('a', { class: 'btn small', href: `/review.html?id=${encodeURIComponent(r.rec)}`, target: '_blank', rel: 'noopener' }, 'Steuerung'),
      btn('Zurück zu Live', () => void setStage({ mode: 'live' }), 'btn small primary'),
    );
  }
  if (!r) replayInfo.dataset.sig = '';
  const mon = state.streams.monitor;
  monState.innerHTML = `<i class="dot ${mon?.ready ? 'ok' : 'bad'}"></i> Monitor${mon?.ready ? '-Spiegel live' : ': kein Bild'}`;
}

function apply(s: HubState) {
  state = s;
  stage.update(s);
  renderStageControls();
  renderCams();
  mics.update(s);
  renderNet();
  notify.setTunnel(s.tunnel.url);
  recording.update(s.recording);
}

async function main() {
  info = await getInfo().catch(() => null);
  stage.setRemote(info?.remote ?? false);
  if (info) apply(info);
  connectHub(apply, (ok) => { conn.innerHTML = ok ? '<i class="dot ok"></i> Hub verbunden' : '<i class="dot bad"></i> Hub getrennt'; });
  connect('viewer', (m) => {
    const msgS = m as { snapshot?: Snapshot };
    if (msgS.snapshot) { stage.showSnapshot(msgS.snapshot); renderEvents(msgS.snapshot); }
  });
}
void main();
