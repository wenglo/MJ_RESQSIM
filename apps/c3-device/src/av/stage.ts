/**
 * Bühne: Monitor-Spiegel + bis zu 5 Kameras als Raster oder mit einem großen Fokusbild.
 * Publikum und Debriefer zeigen dieselbe Bühne; der Debriefer steuert sie (Fokus, Layout, Ton, Einblendung).
 */
import type { Snapshot } from '../control';
import type { HubState, StageState } from './hub';
import { play, Player, StreamState } from './stream';

const MONITOR = 'monitor';

interface Tile { id: string; el: HTMLElement; video: HTMLVideoElement; label: HTMLElement; state: HTMLElement; player: Player | null; src: string }

export interface StageOptions {
  /** über den Tunnel: gleich HLS statt WebRTC */
  remote: boolean;
  /** Klick auf eine Kachel (Debriefer: Fokus setzen; Publikum: nichts) */
  onTileClick?: (id: string) => void;
  /** Ton-Symbol je Kachel anklickbar */
  onAudioClick?: (id: string) => void;
}

export class Stage {
  readonly el: HTMLElement;
  private tiles = new Map<string, Tile>();
  private banner: HTMLElement;
  private vitals: HTMLElement;
  private stage: StageState = { layout: 'grid', focus: null, banner: '', audio: MONITOR };
  /** Ton ist erst nach einer Benutzergeste erlaubt (Autoplay-Regeln der Browser) */
  soundEnabled = false;

  constructor(parent: HTMLElement, private opts: StageOptions) {
    this.el = document.createElement('div');
    this.el.className = 'stage';
    parent.appendChild(this.el);
    this.banner = document.createElement('div');
    this.banner.className = 'banner';
    parent.appendChild(this.banner);
    this.vitals = document.createElement('div');
    this.vitals.className = 'vitals';
    this.ensureTile(MONITOR, 'Monitor');
    this.tiles.get(MONITOR)!.el.appendChild(this.vitals);
  }

  private ensureTile(id: string, name: string): Tile {
    let t = this.tiles.get(id);
    if (!t) {
      const el = document.createElement('div');
      el.className = 'tile';
      el.dataset.id = id;
      const video = document.createElement('video');
      const label = document.createElement('div');
      label.className = 'label';
      const state = document.createElement('div');
      state.className = 'state';
      const snd = document.createElement('button');
      snd.className = 'snd';
      snd.title = 'Ton dieser Quelle';
      snd.textContent = '🔈';
      snd.addEventListener('click', (e) => { e.stopPropagation(); this.opts.onAudioClick?.(id); });
      el.append(video, label, state, snd);
      el.addEventListener('click', () => this.opts.onTileClick?.(id));
      t = { id, el, video, label, state, player: null, src: '' };
      this.tiles.set(id, t);
      this.el.appendChild(el);
    }
    t.label.textContent = name;
    return t;
  }

  private setTileState(t: Tile, s: StreamState) {
    t.el.dataset.state = s;
    t.state.textContent = s === 'live' ? '' : s === 'connecting' ? 'verbinde …' : 'kein Signal';
  }

  /** Kameraliste / Streamstatus / Bühnenzustand vom Hub übernehmen */
  update(h: HubState) {
    this.lastHub = h;
    const wanted = new Map<string, string>([[MONITOR, 'Monitor']]);
    for (const c of h.cameras) wanted.set(c.id, c.name);
    for (const [id, t] of this.tiles) {
      if (!wanted.has(id)) { t.player?.close(); t.el.remove(); this.tiles.delete(id); }
    }
    for (const [id, name] of wanted) {
      const t = this.ensureTile(id, name);
      const ready = h.streams[id]?.ready ?? false;
      t.el.classList.toggle('noaudio', !(h.streams[id]?.tracks ?? []).some((x) => /opus|g711|pcm|g722|mpeg-?4 ?audio|aac/i.test(x)));
      if (ready && !t.player && !this.suspended) {
        t.player = play(t.video, id, (s) => this.setTileState(t, s), this.opts.remote);
      } else if (!ready && t.player) {
        t.player.close();
        t.player = null;
      }
      if (!ready) this.setTileState(t, 'offline');
    }
    // Reihenfolge wie im Hub (nur umhängen, wenn nötig – Videos laufen dabei weiter)
    const order = [...wanted.keys()];
    const cur = Array.from(this.el.children).map((c) => (c as HTMLElement).dataset.id);
    if (order.join() !== cur.join()) for (const id of order) this.el.appendChild(this.tiles.get(id)!.el);
    this.el.classList.toggle('monitor-novideo', !(h.streams[MONITOR]?.ready));
    this.applyStage(h.stage);
  }

  applyStage(s: StageState) {
    this.stage = s;
    const ids = [...this.tiles.keys()];
    const focus = s.layout === 'focus' && s.focus && this.tiles.has(s.focus) ? s.focus : null;
    for (const [id, t] of this.tiles) {
      t.el.classList.toggle('big', id === focus);
      t.el.classList.toggle('audible', id === s.audio);
      t.el.style.gridArea = '';
    }
    const n = ids.length;
    if (focus) {
      const others = ids.filter((i) => i !== focus);
      const rows = Math.max(1, others.length);
      this.el.style.gridTemplateColumns = others.length ? '3fr 1fr' : '1fr';
      this.el.style.gridTemplateRows = `repeat(${rows}, 1fr)`;
      const big = this.tiles.get(focus)!;
      big.el.style.gridArea = `1 / 1 / ${rows + 1} / 2`;
    } else {
      const cols = n <= 1 ? 1 : n <= 4 ? 2 : 3;
      this.el.style.gridTemplateColumns = `repeat(${cols}, 1fr)`;
      this.el.style.gridTemplateRows = `repeat(${Math.ceil(n / cols)}, 1fr)`;
    }
    this.banner.textContent = s.banner;
    this.banner.hidden = !s.banner;
    this.applyAudio();
  }

  private applyAudio() {
    for (const [id, t] of this.tiles) t.video.muted = !(this.soundEnabled && id === this.stage.audio);
  }

  private suspended = false;
  private lastHub: HubState | null = null;
  /** Live-Bilder anhalten (z. B. während das Publikum eine Wiederholung sieht) – spart Bandbreite */
  suspend(on: boolean) {
    if (on === this.suspended) return;
    this.suspended = on;
    this.el.hidden = on;
    for (const t of this.tiles.values()) { t.player?.close(); t.player = null; }
    if (!on && this.lastHub) this.update(this.lastHub);
  }

  /** über den Tunnel geöffnet → HLS; vor dem ersten update() setzen */
  setRemote(remote: boolean) { this.opts.remote = remote; }

  enableSound(on: boolean) {
    this.soundEnabled = on;
    this.applyAudio();
    for (const t of this.tiles.values()) void t.video.play().catch(() => {});
  }

  /** Vitalwerte vom Monitor (Relay) – als Leiste über dem Spiegelbild bzw. groß, wenn kein Bild da ist */
  showSnapshot(s: Snapshot | null) {
    if (!s) { this.vitals.innerHTML = ''; return; }
    const d = s.display;
    if (d.power !== 'on') { this.vitals.innerHTML = '<div class="v off">Gerät aus</div>'; return; }
    const v = (k: string, val: unknown, unit = '', cls = '') =>
      `<div class="v ${cls}"><small>${k}</small><b>${val ?? '–'}</b>${unit ? `<i>${unit}</i>` : ''}</div>`;
    this.vitals.innerHTML =
      (d.alarm ? `<div class="v alarm">${escapeHtml(d.alarm)}</div>` : '') +
      v('HF', d.hf, '/min', 'hf') + v('SpO₂', d.spo2, '%', 'spo2') + v('NIBD', d.nibd, 'mmHg', 'nibd') +
      v('etCO₂', d.etco2, 'mmHg', 'co2') + v('AF', d.af, '/min', 'af');
  }
}

export function escapeHtml(s: string) {
  return s.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]!));
}
