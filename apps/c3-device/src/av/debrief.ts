/**
 * Debriefer-Ansicht: dieselbe Bühne wie das Publikum, dazu
 *  - Aufnahme und Live-Marker,
 *  - Bühnensteuerung (Raster/Fokus, Großbild per Klick, Tonquelle, Einblendung) – wirkt sofort beim Publikum,
 *  - Status der Quellen (Einrichten von Kameras, Mikrofonen, Zugang und „Link aufs Handy“: Zentrale, center.html),
 *  - Ereignisse vom Monitor.
 */
import './av.css';
import './panel.css';
import { connect, Snapshot } from '../control';
import { api, connectHub, getInfo, HubState, StageState } from './hub';
import { escapeHtml, Stage } from './stage';
import { btn, h } from './dom';
import { buildRecording } from './recording-ui';
import { audioToggles, toggleAudio } from './sound';

const side = document.getElementById('side')!;
const conn = document.getElementById('conn')!;
const monState = document.getElementById('monState')!;
let state: HubState | null = null;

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

// ───────── Seitenleiste: Quellen (nur Status – Einrichten in der Zentrale) ─────────
const srcList = h('div');
const secSources = h('section', {}, h('h2', {}, 'Quellen', h('span', { class: 'sp' }),
  h('a', { class: 'btn small', href: '/center.html', target: '_blank', rel: 'noopener', title: 'Kameras, Mikrofone, Zugang und Links in der Zentrale einrichten' }, '⚙ Einrichten ↗')),
srcList);
function renderSources() {
  if (!state) return;
  const st = state;
  const items = [{ id: 'monitor', name: 'Monitor-Spiegel', mic: false }, ...st.cameras.map((c) => ({ id: c.id, name: c.name, mic: c.kind === 'mic' }))];
  const sig = JSON.stringify(items.map((x) => [x.id, x.name, st.streams[x.id]?.ready]));
  if (srcList.dataset.sig === sig) return;
  srcList.dataset.sig = sig;
  srcList.replaceChildren(h('div', { class: 'src-chips' }, ...items.map((x) => {
    const ok = !!st.streams[x.id]?.ready;
    return h('span', { class: `src-chip${ok ? '' : ' off'}`, title: ok ? 'live' : 'kein Signal' },
      h('i', { class: `dot ${ok ? 'ok' : 'bad'}` }), `${x.mic ? '🎙 ' : ''}${x.name}`);
  })), st.cameras.length ? '' : h('div', { class: 'note' }, 'Noch keine Kamera – in der Zentrale hinzufügen.'));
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

const recording = buildRecording(document.getElementById('recPill')!);
side.append(recording.el, secStage, secSources, secEvents);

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
  renderSources();
  recording.update(s.recording);
}

async function main() {
  const info = await getInfo().catch(() => null);
  stage.setRemote(info?.remote ?? false);
  if (info) apply(info);
  connectHub(apply, (ok) => { conn.innerHTML = ok ? '<i class="dot ok"></i> Hub verbunden' : '<i class="dot bad"></i> Hub getrennt'; }, 'debrief');
  connect('viewer', (m) => {
    const msgS = m as { snapshot?: Snapshot };
    if (msgS.snapshot) { stage.showSnapshot(msgS.snapshot); renderEvents(msgS.snapshot); }
  });
}
void main();
