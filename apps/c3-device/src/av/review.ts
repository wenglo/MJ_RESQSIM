/**
 * Aufnahme ansehen: alle Spuren synchron auf einer Zeitleiste, Marker anspringen, Marker nachträglich setzen/löschen.
 * Zeitbasis: Sekunden ab Aufnahmebeginn (g). Jede Spur besteht aus Teilen mit eigener Startzeit; Lücken werden angezeigt.
 * Die Uhr läuft unabhängig von den Videos; Videos, die mehr als 0,35 s abweichen, werden nachgezogen.
 */
import './av.css';
import { api } from './hub';
import { btn, h } from './dom';
import { fmtDur, MarkerInfo, MARKER_TYPES } from './recording-ui';

interface Part { file: string; start_ms: number | null; duration_s: number | null }
interface Track { id: string; name: string; parts: Part[] }
interface Session { id: string; title: string; started_ms: number; stopped_ms: number; state: string; tracks: Track[]; markers: MarkerInfo[] }

const id = new URLSearchParams(location.search).get('id') ?? '';
const vids = document.getElementById('vids')!;
const side = document.getElementById('side')!;
const tl = document.getElementById('tl')!;
const playBtn = document.getElementById('play') as HTMLButtonElement;
const timeEl = document.getElementById('time')!;
const rateSel = document.getElementById('rate') as HTMLSelectElement;
const audioSel = document.getElementById('audio') as HTMLSelectElement;
const titleIn = document.getElementById('title') as HTMLInputElement;
const metaEl = document.getElementById('meta')!;

const PREROLL = 5; // Sprung zu einem Marker: so viele Sekunden davor beginnen

let S: Session;
let T = 0; // Gesamtdauer in s
const clock = { playing: false, g0: 0, wall0: 0, rate: 1 };
const now = () => (clock.playing ? clock.g0 + ((performance.now() - clock.wall0) / 1000) * clock.rate : clock.g0);

interface TV { t: Track; el: HTMLElement; video: HTMLVideoElement; gap: HTMLElement; parts: { file: string; o: number; d: number }[]; cur: string; ready: boolean }
let tvs: TV[] = [];
let focus: string | null = null;
let showDevice = true;

function seek(g: number) {
  clock.g0 = Math.max(0, Math.min(T, g));
  clock.wall0 = performance.now();
  for (const tv of tvs) tv.ready && syncOne(tv, true);
}
function setPlaying(p: boolean) {
  clock.g0 = now();
  clock.wall0 = performance.now();
  clock.playing = p;
  playBtn.textContent = p ? '❚❚' : '▶';
  if (!p) for (const tv of tvs) tv.video.pause();
}

function syncOne(tv: TV, force = false) {
  const g = now();
  const p = tv.parts.find((x) => g >= x.o && g < x.o + x.d);
  tv.gap.hidden = !!p;
  if (!p) { tv.video.pause(); return; }
  const url = `/api/recordings/${encodeURIComponent(S.id)}/files/${p.file}`;
  if (tv.cur !== p.file) {
    tv.cur = p.file;
    tv.ready = false;
    tv.video.src = url;
    tv.video.addEventListener('loadedmetadata', () => { tv.ready = true; syncOne(tv, true); }, { once: true });
    return;
  }
  if (!tv.ready) return;
  const want = g - p.o;
  if (force || Math.abs(tv.video.currentTime - want) > 0.35) tv.video.currentTime = want;
  tv.video.playbackRate = clock.rate;
  if (clock.playing && tv.video.paused) void tv.video.play().catch(() => {});
  if (!clock.playing && !tv.video.paused) tv.video.pause();
}

function layout() {
  const n = tvs.length;
  for (const tv of tvs) { tv.el.classList.toggle('big', tv.t.id === focus); tv.el.style.gridArea = ''; }
  if (focus && n > 1) {
    const rows = n - 1;
    vids.style.gridTemplateColumns = '3fr 1fr';
    vids.style.gridTemplateRows = `repeat(${rows}, 1fr)`;
    tvs.find((x) => x.t.id === focus)!.el.style.gridArea = `1 / 1 / ${rows + 1} / 2`;
  } else {
    const cols = n <= 1 ? 1 : n <= 4 ? 2 : 3;
    vids.style.gridTemplateColumns = `repeat(${cols}, 1fr)`;
    vids.style.gridTemplateRows = `repeat(${Math.ceil(n / cols)}, 1fr)`;
  }
}

function buildVideos() {
  vids.replaceChildren();
  tvs = S.tracks.map((t) => {
    const video = document.createElement('video');
    video.preload = 'auto';
    video.playsInline = true;
    video.muted = true;
    const gap = h('div', { class: 'gap' }, 'keine Aufnahme in diesem Abschnitt');
    const el = h('div', { class: 'rv' }, video, h('div', { class: 'label' }, t.name), gap);
    el.addEventListener('click', () => { focus = focus === t.id ? null : t.id; layout(); });
    vids.append(el);
    const parts = t.parts.filter((p) => p.start_ms !== null).map((p) => ({
      file: p.file, o: (p.start_ms! - S.started_ms) / 1000, d: p.duration_s ?? T,
    }));
    return { t, el, video, gap, parts, cur: '', ready: false };
  });
  layout();
  audioSel.replaceChildren(h('option', { value: '' }, '– aus –'), ...S.tracks.map((t) => h('option', { value: t.id }, t.name)));
  audioSel.value = S.tracks.find((t) => t.id === 'monitor')?.id ?? S.tracks[0]?.id ?? '';
  applyAudio();
}
function applyAudio() { for (const tv of tvs) tv.video.muted = tv.t.id !== audioSel.value; }

// ───────── Zeitleiste ─────────
const head = h('div', { class: 'head' });
const hover = h('div', { class: 'hover', hidden: true });
function buildTimeline() {
  const items: HTMLElement[] = [];
  const laneH = Math.min(6, 28 / Math.max(1, tvs.length));
  tvs.forEach((tv, i) => {
    const lane = h('div', { class: 'lane', title: tv.t.name });
    lane.style.top = `${30 + i * (laneH + 2)}px`;
    lane.style.height = `${laneH}px`;
    for (const p of tv.parts) {
      const seg = h('i');
      seg.style.left = `${(p.o / T) * 100}%`;
      seg.style.width = `${(p.d / T) * 100}%`;
      lane.append(seg);
    }
    items.push(lane);
  });
  for (const m of S.markers) {
    if (m.kind === 'device' && !showDevice) continue;
    const tick = h('div', { class: `tick ${m.kind} m-${m.level}`, title: `${fmtDur((m.t - S.started_ms) / 1000)}  ${m.label}` });
    tick.style.left = `${((m.t - S.started_ms) / 1000 / T) * 100}%`;
    items.push(tick);
  }
  const step = T > 1800 ? 300 : T > 600 ? 120 : T > 180 ? 60 : T > 60 ? 15 : 5;
  for (let s = step; s < T; s += step) {
    const sc = h('div', { class: 'scale' }, fmtDur(s));
    sc.style.left = `${(s / T) * 100}%`;
    items.push(sc);
  }
  tl.replaceChildren(...items, head, hover);
}
const posToG = (e: MouseEvent) => {
  const r = tl.getBoundingClientRect();
  return Math.max(0, Math.min(1, (e.clientX - r.left) / r.width)) * T;
};
let dragging = false;
tl.addEventListener('pointerdown', (e) => { dragging = true; tl.setPointerCapture(e.pointerId); seek(posToG(e)); });
tl.addEventListener('pointermove', (e) => {
  const g = posToG(e);
  hover.hidden = false;
  hover.textContent = fmtDur(g);
  hover.style.left = `${(g / T) * 100}%`;
  if (dragging) seek(g);
});
tl.addEventListener('pointerup', () => { dragging = false; });
tl.addEventListener('pointerleave', () => { hover.hidden = true; });

// ───────── Marker-Liste ─────────
const mlist = h('div', { class: 'ml' });
const freeText = h('input', { placeholder: 'Marker mit Text an dieser Stelle (Enter)', maxlength: '120' }) as HTMLInputElement;
const devChk = h('input', { type: 'checkbox', checked: true }) as HTMLInputElement;
devChk.addEventListener('change', () => { showDevice = devChk.checked; renderMarkers(); buildTimeline(); });

async function addMarker(level: string, label?: string) {
  const t = Math.round(S.started_ms + now() * 1000);
  try {
    const m = await api<MarkerInfo>(`/api/recordings/${S.id}/markers`, 'POST', { level, label: label ?? MARKER_TYPES[level]?.label, t });
    S.markers.push(m);
    S.markers.sort((a, b) => a.t - b.t);
    renderMarkers();
    buildTimeline();
  } catch (e) { alert((e as Error).message); }
}
freeText.addEventListener('keydown', (e) => {
  if (e.key === 'Enter' && freeText.value.trim()) { void addMarker('info', freeText.value.trim()); freeText.value = ''; }
});

let curMarker = '';
function renderMarkers() {
  const ms = S.markers.filter((m) => showDevice || m.kind !== 'device');
  mlist.replaceChildren(...(ms.length ? ms.map((m) => {
    const g = (m.t - S.started_ms) / 1000;
    const del = m.kind === 'manual' ? btn('✕', () => {
      void api(`/api/recordings/${S.id}/markers/${m.id}`, 'DELETE').then(() => {
        S.markers = S.markers.filter((x) => x.id !== m.id);
        renderMarkers();
        buildTimeline();
      });
    }, 'del', 'Marker löschen') : h('span');
    del.addEventListener('click', (e) => e.stopPropagation());
    const row = h('div', { class: `m m-${m.level} ${m.kind}`, 'data-id': m.id, title: `Abspielen ab ${PREROLL} s davor` },
      h('time', {}, fmtDur(g)), h('span', {}, `${m.kind === 'device' ? '⚡' : MARKER_TYPES[m.level]?.icon ?? '◆'} ${m.label}`), del);
    row.addEventListener('click', () => { seek(g - PREROLL); setPlaying(true); });
    return row;
  }) : [h('div', { class: 'note' }, 'Keine Marker.')]));
}

function buildSide() {
  const btns = h('div', { class: 'row' });
  for (const [level, m] of Object.entries(MARKER_TYPES)) btns.append(btn(`${m.icon} ${m.label}`, () => void addMarker(level), `btn mk mk-${level}`, `Taste ${m.key?.toUpperCase()}`));
  side.replaceChildren(
    h('h2', {}, 'Marker', h('span', { class: 'sp' }), h('label', { class: 'note' }, devChk, ' Geräte-Ereignisse')),
    mlist,
    h('h2', {}, 'An aktueller Stelle markieren'),
    btns,
    h('div', { class: 'row' }, freeText),
    h('p', { class: 'note' }, `Klick auf einen Marker spielt ab ${PREROLL} s davor. Klick auf ein Video = groß. Szenen schneiden und dem Publikum zeigen folgt im nächsten Schritt (M3).`),
  );
  renderMarkers();
}

// ───────── Bedienung ─────────
playBtn.addEventListener('click', () => setPlaying(!clock.playing));
document.getElementById('back')!.addEventListener('click', () => seek(now() - 10));
document.getElementById('fwd')!.addEventListener('click', () => seek(now() + 10));
rateSel.addEventListener('change', () => { clock.g0 = now(); clock.wall0 = performance.now(); clock.rate = Number(rateSel.value); });
audioSel.addEventListener('change', applyAudio);
titleIn.addEventListener('change', () => void api(`/api/recordings/${S.id}`, 'PATCH', { title: titleIn.value }).then(() => { document.title = `${titleIn.value} – MJ_RESQSIM`; }));
titleIn.addEventListener('keydown', (e) => { if (e.key === 'Enter') titleIn.blur(); });
document.addEventListener('keydown', (e) => {
  const tag = (e.target as HTMLElement).tagName;
  if (tag === 'INPUT' || tag === 'SELECT' || e.ctrlKey || e.metaKey || e.altKey) return;
  if (e.key === ' ') { e.preventDefault(); setPlaying(!clock.playing); return; }
  if (e.key === 'ArrowLeft') { e.preventDefault(); seek(now() - 5); return; }
  if (e.key === 'ArrowRight') { e.preventDefault(); seek(now() + 5); return; }
  const lvl = Object.entries(MARKER_TYPES).find(([, m]) => m.key === e.key.toLowerCase())?.[0];
  if (lvl) { e.preventDefault(); void addMarker(lvl); }
});

function frame() {
  let g = now();
  if (g >= T && clock.playing) { setPlaying(false); clock.g0 = T; g = T; }
  for (const tv of tvs) syncOne(tv);
  head.style.left = `${(g / T) * 100}%`;
  timeEl.textContent = `${fmtDur(g)} / ${fmtDur(T)}`;
  // aktuellen Marker in der Liste hervorheben
  const last = S.markers.filter((m) => (showDevice || m.kind !== 'device') && (m.t - S.started_ms) / 1000 <= g + 0.2).pop();
  if ((last?.id ?? '') !== curMarker) {
    curMarker = last?.id ?? '';
    mlist.querySelectorAll('.m.cur').forEach((x) => x.classList.remove('cur'));
    if (curMarker) mlist.querySelector(`[data-id="${curMarker}"]`)?.classList.add('cur');
  }
  requestAnimationFrame(frame);
}

async function main() {
  try {
    S = await api<Session>(`/api/recordings/${encodeURIComponent(id)}`);
  } catch (e) {
    vids.replaceChildren(h('div', { class: 'err' }, `Aufnahme nicht gefunden: ${(e as Error).message}`));
    return;
  }
  if (S.state !== 'ready') {
    vids.replaceChildren(h('div', { class: 'err' }, 'Die Aufnahme wird noch fertiggestellt – bitte gleich neu laden.'));
    return;
  }
  // Dauer: bis zum Ende der längsten Spur (mind. bis zum Stopp)
  T = Math.max((S.stopped_ms - S.started_ms) / 1000, ...S.tracks.flatMap((t) => t.parts.map((p) =>
    p.start_ms !== null ? (p.start_ms - S.started_ms) / 1000 + (p.duration_s ?? 0) : 0)));
  titleIn.value = S.title;
  document.title = `${S.title} – MJ_RESQSIM`;
  metaEl.textContent = `${new Date(S.started_ms).toLocaleString('de-AT')} · ${fmtDur(T)} · ${S.tracks.length} Spur(en)`;
  buildVideos();
  buildTimeline();
  buildSide();
  requestAnimationFrame(frame);
}
void main();
