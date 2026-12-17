/**
 * Publikumsansicht (Beamer/TV, auch über den Tunnel): zeigt die Bühne so, wie sie über den Hub eingestellt ist (/api/stage).
 *  - Live: Monitor-Spiegel + Kameras.
 *  - Wiederholung: Aufnahme bzw. Szene (Uhr über den Hub abgeglichen).
 * Keine Bedienelemente; ein Klick gibt den Ton frei, Doppelklick schaltet Vollbild.
 */
import '@resqsim/web-shared/av.css';
import { connect, Snapshot } from '@resqsim/web-shared/control';
import { api, connectHub, getInfo, HubState, ReplayState } from '@resqsim/web-shared/hub';
import { h } from '@resqsim/web-shared/dom';
import { ReplayView, Session } from './replay';
import { Stage } from './stage';

const app = document.getElementById('app')!;
const soundBtn = document.getElementById('sound')!;
const conn = document.getElementById('conn')!;
const recEl = document.getElementById('rec')!;

let stage: Stage;
let sound = false;
/** Abstand Server-Uhr − eigene Uhr in ms (für die synchrone Wiedergabe) */
let offset = 0;
let replay: ReplayState | null = null;
let view: ReplayView | null = null;
let loading = '';
const badge = h('div', { class: 'replay-badge', hidden: true });
const progress = h('div', { class: 'replay-progress', hidden: true }, h('i'));

async function showReplay(r: ReplayState | null) {
  replay = r;
  if (!r) {
    view?.destroy();
    view = null;
    badge.hidden = progress.hidden = true;
    stage.suspend(false);
    return;
  }
  stage.suspend(true);
  if (!view || view.S.id !== r.rec) {
    if (loading === r.rec) return;
    loading = r.rec;
    try {
      const S = await api<Session>(`/api/recordings/${encodeURIComponent(r.rec)}`);
      view?.destroy();
      view = new ReplayView(app, S);
    } catch {
      loading = '';
      return;
    }
    loading = '';
  }
  const cur = replay; // kann sich während des Ladens geändert haben
  if (!cur || !view) { view?.destroy(); view = null; return; }
  view.setFocus(cur.focus);
  view.setAudio(cur.audio, sound);
  badge.textContent = cur.title ? `↺ Wiederholung · ${cur.title}` : '↺ Wiederholung';
  badge.hidden = false;
  progress.hidden = cur.start === null || cur.end === null;
}

function position(r: ReplayState, T: number) {
  let g = r.g0 + (r.playing ? ((Date.now() + offset - r.wall) / 1000) * r.rate : 0);
  let playing = r.playing;
  const end = r.end ?? T;
  if (g >= end) { g = end; playing = false; }
  return { g: Math.max(0, g), playing };
}

function frame() {
  if (replay && view) {
    const { g, playing } = position(replay, view.T);
    view.sync(g, playing, replay.rate);
    if (replay.start !== null && replay.end !== null) {
      (progress.firstChild as HTMLElement).style.width = `${Math.min(100, ((g - replay.start) / (replay.end - replay.start)) * 100)}%`;
    }
  }
  requestAnimationFrame(frame);
}

async function main() {
  const info = await getInfo().catch(() => null);
  // ?via=hls: Weg über die öffentliche Adresse auch im WLAN (zum Testen)
  stage = new Stage(app, { remote: (info?.remote ?? false) || new URLSearchParams(location.search).get('via') === 'hls' });
  app.append(badge, progress);
  const apply = (s: HubState) => {
    if (s.server_ms) offset = s.server_ms - Date.now();
    stage.update(s);
    recEl.hidden = !s.recording?.active;
    void showReplay(s.stage.mode === 'replay' && s.stage.replay ? s.stage.replay : null);
  };
  if (info) apply(info);
  connectHub(apply, (ok) => {
    conn.innerHTML = ok ? '<i class="dot ok"></i> live' : '<i class="dot bad"></i> getrennt';
  }, 'audience');
  connect('viewer', (m) => {
    const msg = m as { snapshot?: Snapshot };
    if (msg.snapshot) stage.showSnapshot(msg.snapshot);
  });

  soundBtn.addEventListener('click', () => {
    sound = true;
    stage.enableSound(true);
    if (view && replay) view.setAudio(replay.audio, true);
    soundBtn.hidden = true;
  });
  document.addEventListener('dblclick', () => {
    if (document.fullscreenElement) void document.exitFullscreen();
    else void document.documentElement.requestFullscreen?.().catch(() => {});
  });
  // Mauszeiger nach 3 s ausblenden (Beamer)
  let idle: ReturnType<typeof setTimeout>;
  const wake = () => { document.body.classList.remove('idle'); clearTimeout(idle); idle = setTimeout(() => document.body.classList.add('idle'), 3000); };
  document.addEventListener('mousemove', wake);
  wake();
  requestAnimationFrame(frame);
}
void main();
