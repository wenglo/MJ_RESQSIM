/**
 * Aufnahme ansehen, Szenen schneiden, dem Publikum zeigen.
 *  - Alle Spuren synchron (ReplayView), Zeitleiste mit Markern, Szenen und Spurabdeckung.
 *  - Szenen: Start (I) / Ende (O) an der Abspielposition, Titel; aus Marker (−10 s … +20 s); umbenennen, nachjustieren,
 *    sortieren, löschen; einzeln oder alle nacheinander abspielen.
 *  - „Publikum folgt“: Position, Abspielen/Pause, Geschwindigkeit, Großbild, Ton und Szenentitel gehen an die
 *    Publikumsansicht; „Zurück zu Live“ beendet die Wiedergabe dort.
 */
import './av.css';
import { api, connectHub, HubState } from './hub';
import { btn, h } from './dom';
import { fmtDur, MarkerInfo, MARKER_TYPES } from './recording-ui';
import { ReplayView, Scene, Session } from './replay';
import { buildExport, buildLibrary } from './export-ui';
import { audioToggles, toggleAudio } from './sound';

const id = new URLSearchParams(location.search).get('id') ?? '';
const vids = document.getElementById('vids')!;
const side = document.getElementById('side')!;
const tl = document.getElementById('tl')!;
const playBtn = document.getElementById('play') as HTMLButtonElement;
const timeEl = document.getElementById('time')!;
const rateSel = document.getElementById('rate') as HTMLSelectElement;
const audioBox = document.getElementById('audio')!;
let audioOn: string | null = null;
function setAudioOn(next: string | null, push = true) {
  audioOn = next;
  view.setAudio(audioOn, true);
  audioBox.replaceChildren(audioToggles(S.tracks.map((t) => ({ id: t.id, name: t.name, mic: !!t.audio_only })), audioOn, (n) => setAudioOn(n)));
  if (push) pushRemote(true);
}
const titleIn = document.getElementById('title') as HTMLInputElement;
const metaEl = document.getElementById('meta')!;
const followBtn = document.getElementById('follow') as HTMLButtonElement;
const liveBtn = document.getElementById('live') as HTMLButtonElement;
const audState = document.getElementById('audState')!;

const PREROLL = 5;
const SCENE_FROM_MARKER = [-10, 20];

let S: Session;
let view: ReplayView;
let T = 0;
const clock = { playing: false, g0: 0, wall0: 0, rate: 1 };
const now = () => (clock.playing ? clock.g0 + ((performance.now() - clock.wall0) / 1000) * clock.rate : clock.g0);
/** laufende Szene (Wiedergabe endet an deren Ende) und Warteschlange für „Alle Szenen“ */
let range: Scene | null = null;
let queue: string[] = [];
let follow = false;
let showDevice = true;
let exp: ReturnType<typeof buildExport> | null = null;

// ───────── Uhr & Publikum ─────────
let pushTimer: ReturnType<typeof setTimeout> | undefined;
function pushRemote(immediate = false) {
  if (!follow) return;
  clearTimeout(pushTimer);
  const send = () => void api('/api/stage', 'POST', {
    mode: 'replay',
    replay: {
      rec: S.id, scene: range?.id ?? null, title: range ? range.title : S.title,
      g0: now(), playing: clock.playing, rate: clock.rate,
      start: range?.start_s ?? null, end: range?.end_s ?? null,
      focus: view.getFocus(), audio: audioOn,
    },
  }).catch((e) => console.warn(e));
  if (immediate) send(); else pushTimer = setTimeout(send, 120);
}

function seek(g: number, keepRange = false) {
  if (!keepRange && range && (g < range.start_s - 0.01 || g > range.end_s)) { range = null; queue = []; renderScenes(); }
  clock.g0 = Math.max(0, Math.min(T, g));
  clock.wall0 = performance.now();
  pushRemote();
}
function setPlaying(p: boolean) {
  let g = Math.min(now(), range ? range.end_s : T, T);
  if (p && range && g >= range.end_s - 0.05) g = range.start_s; // Szene zu Ende → von vorn
  if (p && !range && g >= T - 0.05) g = 0;
  clock.g0 = g;
  clock.wall0 = performance.now();
  clock.playing = p;
  playBtn.textContent = p ? '❚❚' : '▶';
  pushRemote(true);
}

function playScene(sc: Scene, all = false) {
  range = sc;
  if (!all) queue = [];
  clock.g0 = sc.start_s;
  clock.wall0 = performance.now();
  clock.playing = true;
  playBtn.textContent = '❚❚';
  renderScenes();
  pushRemote(true);
}
function playAll() {
  if (!S.scenes.length) return;
  queue = S.scenes.slice(1).map((s) => s.id);
  playScene(S.scenes[0], true);
}

followBtn.addEventListener('click', () => {
  follow = !follow;
  followBtn.classList.toggle('on', follow);
  followBtn.textContent = follow ? '● Publikum folgt' : '○ Dem Publikum zeigen';
  if (follow) pushRemote(true);
});
liveBtn.addEventListener('click', () => {
  follow = false;
  followBtn.classList.remove('on');
  followBtn.textContent = '○ Dem Publikum zeigen';
  void api('/api/stage', 'POST', { mode: 'live' });
});
function onHub(st: HubState) {
  const r = st.stage.replay;
  const replayHere = st.stage.mode === 'replay' && r?.rec === S?.id;
  audState.textContent = st.stage.mode === 'replay'
    ? `Publikum sieht: Wiederholung${r?.title ? ` „${r.title}“` : ''}${replayHere ? '' : ' (andere Aufnahme)'}`
    : 'Publikum sieht: Live';
  audState.classList.toggle('replay', st.stage.mode === 'replay');
  liveBtn.disabled = st.stage.mode !== 'replay';
  exp?.onJobs(st.exports);
}

// ───────── Zeitleiste ─────────
const head = h('div', { class: 'head' });
const hover = h('div', { class: 'hover', hidden: true });
const pct = (g: number) => `${(g / T) * 100}%`;
function buildTimeline() {
  const items: HTMLElement[] = [];
  for (const [i, sc] of S.scenes.entries()) {
    const band = h('div', { class: `band${range?.id === sc.id ? ' cur' : ''}`, title: sc.title }, h('span', {}, `${i + 1}. ${sc.title}`));
    band.style.left = pct(sc.start_s);
    band.style.width = pct(sc.end_s - sc.start_s);
    items.push(band);
  }
  const tracks = S.tracks;
  const laneH = Math.min(6, 26 / Math.max(1, tracks.length));
  tracks.forEach((t, i) => {
    const lane = h('div', { class: 'lane', title: t.name });
    lane.style.top = `${34 + i * (laneH + 2)}px`;
    lane.style.height = `${laneH}px`;
    for (const p of t.parts) {
      if (p.start_ms === null) continue;
      const o = (p.start_ms - S.started_ms) / 1000;
      const seg = h('i');
      seg.style.left = pct(o);
      seg.style.width = pct(p.duration_s ?? T - o);
      lane.append(seg);
    }
    items.push(lane);
  });
  for (const m of S.markers) {
    if (m.kind === 'device' && !showDevice) continue;
    const tick = h('div', { class: `tick ${m.kind} m-${m.level}`, title: `${fmtDur((m.t - S.started_ms) / 1000)}  ${m.label}` });
    tick.style.left = pct((m.t - S.started_ms) / 1000);
    items.push(tick);
  }
  if (markIn !== null) { const x = h('div', { class: 'inout', title: 'Start' }); x.style.left = pct(markIn); items.push(x); }
  if (markOut !== null) { const x = h('div', { class: 'inout out', title: 'Ende' }); x.style.left = pct(markOut); items.push(x); }
  const step = T > 1800 ? 300 : T > 600 ? 120 : T > 180 ? 60 : T > 60 ? 15 : 5;
  for (let s = step; s < T; s += step) {
    const sc = h('div', { class: 'scale' }, fmtDur(s));
    sc.style.left = pct(s);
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
  hover.style.left = pct(g);
  if (dragging) seek(g);
});
tl.addEventListener('pointerup', () => { dragging = false; pushRemote(true); });
tl.addEventListener('pointerleave', () => { hover.hidden = true; });

// ───────── Szenen ─────────
let markIn: number | null = null;
let markOut: number | null = null;
const sceneTitle = h('input', { placeholder: 'Titel der Szene, z. B. „Übergabe“', maxlength: '80' }) as HTMLInputElement;
const inBtn = btn('', () => { markIn = now(); if (markOut !== null && markOut <= markIn) markOut = null; renderInOut(); }, 'btn', 'Start auf Abspielposition (Taste I)');
const outBtn = btn('', () => { markOut = now(); if (markIn !== null && markIn >= markOut) markIn = null; renderInOut(); }, 'btn', 'Ende auf Abspielposition (Taste O)');
const saveScene = btn('Szene speichern', () => void createScene(), 'btn primary');
const sceneMsg = h('div');
const sceneList = h('div', { class: 'sl' });
function renderInOut() {
  inBtn.textContent = `⟦ Start ${markIn !== null ? fmtDur(markIn) : '(I)'}`;
  outBtn.textContent = `Ende ${markOut !== null ? fmtDur(markOut) : '(O)'} ⟧`;
  saveScene.disabled = markIn === null || markOut === null;
  buildTimeline();
}
async function createScene(title?: string, a = markIn, b = markOut) {
  if (a === null || b === null) return;
  try {
    const sc = await api<Scene>(`/api/recordings/${S.id}/scenes`, 'POST', { title: title ?? sceneTitle.value, start_s: a, end_s: b });
    S.scenes.push(sc);
    if (title === undefined) { sceneTitle.value = ''; markIn = markOut = null; }
    sceneMsg.replaceChildren();
    renderInOut();
    renderScenes();
  } catch (e) { sceneMsg.replaceChildren(h('div', { class: 'err' }, (e as Error).message)); }
}
async function patchScene(sc: Scene, patch: Partial<Scene>) {
  try {
    Object.assign(sc, await api<Scene>(`/api/recordings/${S.id}/scenes/${sc.id}`, 'PATCH', patch));
    renderScenes();
    if (range?.id === sc.id) pushRemote(true);
  } catch (e) { alert((e as Error).message); }
}
function renderScenes() {
  sceneList.replaceChildren(...(S.scenes.length ? S.scenes.map((sc, i) => {
    const move = (d: number) => {
      const j = i + d;
      if (j < 0 || j >= S.scenes.length) return;
      [S.scenes[i], S.scenes[j]] = [S.scenes[j], S.scenes[i]];
      void api(`/api/recordings/${S.id}/scenes/order`, 'POST', S.scenes.map((x) => x.id));
      renderScenes();
    };
    const row = h('div', { class: `sc${range?.id === sc.id ? ' cur' : ''}` },
      btn('▶', () => playScene(sc), 'btn small', 'Szene abspielen'),
      h('div', { class: 'meta' }, h('b', {}, `${i + 1}. ${sc.title}`),
        h('small', {}, `${fmtDur(sc.start_s)} – ${fmtDur(sc.end_s)} · ${fmtDur(sc.end_s - sc.start_s)}`)),
      h('div', { class: 'acts' },
        btn('⤓', () => exp?.select(sc.id), 'btn small', 'als MP4 exportieren'),
        btn('✎', () => { const t = prompt('Titel der Szene', sc.title); if (t && t.trim()) void patchScene(sc, { title: t.trim() }); }, 'btn small', 'umbenennen'),
        btn('⟦', () => void patchScene(sc, { start_s: now() }), 'btn small', 'Start auf Abspielposition'),
        btn('⟧', () => void patchScene(sc, { end_s: now() }), 'btn small', 'Ende auf Abspielposition'),
        btn('↑', () => move(-1), 'btn small', 'nach vorn'),
        btn('✕', () => {
          if (!confirm(`Szene „${sc.title}“ löschen?`)) return;
          void api(`/api/recordings/${S.id}/scenes/${sc.id}`, 'DELETE').then(() => {
            S.scenes = S.scenes.filter((x) => x.id !== sc.id);
            if (range?.id === sc.id) range = null;
            renderScenes();
          });
        }, 'btn small danger', 'löschen')));
    return row;
  }) : [h('div', { class: 'note' }, 'Noch keine Szene. Start (I) und Ende (O) an der Abspielposition setzen oder „＋ Szene“ an einem Marker.')]));
  buildTimeline();
  exp?.scenesChanged();
}

// ───────── Marker ─────────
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
    const acts = h('span', { class: 'macts' },
      btn('＋ Szene', () => void createScene(m.label, Math.max(0, g + SCENE_FROM_MARKER[0]), Math.min(T, g + SCENE_FROM_MARKER[1])), 'mini', 'Szene 10 s davor bis 20 s danach'),
      m.kind === 'manual' ? btn('✕', () => {
        void api(`/api/recordings/${S.id}/markers/${m.id}`, 'DELETE').then(() => {
          S.markers = S.markers.filter((x) => x.id !== m.id);
          renderMarkers();
          buildTimeline();
        });
      }, 'mini del', 'Marker löschen') : '');
    acts.addEventListener('click', (e) => e.stopPropagation());
    const row = h('div', { class: `m m-${m.level} ${m.kind}`, 'data-id': m.id, title: `Abspielen ab ${PREROLL} s davor` },
      h('time', {}, fmtDur(g)), h('span', {}, `${m.kind === 'device' ? '⚡' : MARKER_TYPES[m.level]?.icon ?? '◆'} ${m.label}`), acts);
    row.addEventListener('click', () => { seek(g - PREROLL); setPlaying(true); });
    return row;
  }) : [h('div', { class: 'note' }, 'Keine Marker.')]));
}

function buildSide() {
  const btns = h('div', { class: 'row' });
  for (const [level, m] of Object.entries(MARKER_TYPES)) btns.append(btn(`${m.icon} ${m.label}`, () => void addMarker(level), `btn mk mk-${level}`, `Taste ${m.key?.toUpperCase()}`));
  side.replaceChildren(
    h('h2', {}, 'Szenen', h('span', { class: 'sp' }), btn('▶ Alle', playAll, 'btn small', 'alle Szenen nacheinander abspielen')),
    sceneList,
    h('div', { class: 'row' }, sceneTitle),
    h('div', { class: 'row' }, inBtn, outBtn, saveScene),
    sceneMsg,
    h('h2', {}, 'Marker', h('span', { class: 'sp' }), h('label', { class: 'note' }, devChk, ' Geräte-Ereignisse')),
    mlist,
    h('div', { class: 'row' }, btns),
    h('div', { class: 'row' }, freeText),
    h('p', { class: 'note' }, `Klick auf einen Marker spielt ab ${PREROLL} s davor. Klick auf ein Video = groß (auch beim Publikum, wenn es folgt).`),
    exp!.el,
    buildLibrary(S).el,
  );
  renderInOut();
  renderScenes();
  renderMarkers();
}

// ───────── Bedienung ─────────
playBtn.addEventListener('click', () => setPlaying(!clock.playing));
document.getElementById('back')!.addEventListener('click', () => seek(now() - 10));
document.getElementById('fwd')!.addEventListener('click', () => seek(now() + 10));
rateSel.addEventListener('change', () => { clock.g0 = now(); clock.wall0 = performance.now(); clock.rate = Number(rateSel.value); pushRemote(true); });
titleIn.addEventListener('change', () => void api(`/api/recordings/${S.id}`, 'PATCH', { title: titleIn.value }).then(() => {
  S.title = titleIn.value;
  document.title = `${titleIn.value} – MJ_RESQSIM`;
  pushRemote();
}));
titleIn.addEventListener('keydown', (e) => { if (e.key === 'Enter') titleIn.blur(); });
document.addEventListener('keydown', (e) => {
  const tag = (e.target as HTMLElement).tagName;
  if (tag === 'INPUT' || tag === 'SELECT' || e.ctrlKey || e.metaKey || e.altKey) return;
  const k = e.key.toLowerCase();
  if (e.key === ' ') { e.preventDefault(); setPlaying(!clock.playing); return; }
  if (e.key === 'ArrowLeft') { e.preventDefault(); seek(now() - 5); return; }
  if (e.key === 'ArrowRight') { e.preventDefault(); seek(now() + 5); return; }
  if (k === 'i') { e.preventDefault(); inBtn.click(); return; }
  if (k === 'o') { e.preventDefault(); outBtn.click(); return; }
  const lvl = Object.entries(MARKER_TYPES).find(([, m]) => m.key === k)?.[0];
  if (lvl) { e.preventDefault(); void addMarker(lvl); }
});

function frame() {
  let g = now();
  if (range && clock.playing && g >= range.end_s) {
    const nid = queue.shift();
    const next = nid ? S.scenes.find((s) => s.id === nid) : undefined;
    if (next) { playScene(next, true); g = now(); }
    else { setPlaying(false); g = now(); }
  }
  if (g >= T && clock.playing) { setPlaying(false); g = now(); }
  view.sync(g, clock.playing, clock.rate);
  head.style.left = pct(g);
  timeEl.textContent = `${fmtDur(g)} / ${fmtDur(T)}${range ? ` · Szene „${range.title}“` : ''}`;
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
  S.scenes ??= [];
  view = new ReplayView(vids, S, {
    onTileClick: (tid) => { view.setFocus(view.getFocus() === tid ? null : tid); pushRemote(true); },
    onAudioClick: (tid) => setAudioOn(toggleAudio(audioOn, tid)),
  });
  T = view.T;
  titleIn.value = S.title;
  document.title = `${S.title} – MJ_RESQSIM`;
  metaEl.textContent = `${new Date(S.started_ms).toLocaleString('de-AT')} · ${fmtDur(T)} · ${S.tracks.length} Spur(en)`;
  // Standard: Monitor + alle Mikrofone hörbar
  const def = S.tracks.filter((t) => t.id === 'monitor' || t.audio_only).map((t) => t.id);
  setAudioOn((def.length ? def : S.tracks.slice(0, 1).map((t) => t.id)).join(',') || null, false);
  exp = buildExport(S);
  buildSide();
  connectHub(onHub, undefined, 'review');
  requestAnimationFrame(frame);
}
void main();
