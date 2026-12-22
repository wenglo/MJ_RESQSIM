/**
 * Bühne: Monitor-Spiegel + bis zu 5 Kameras als Raster oder mit einem großen Fokusbild.
 * Bühne der Publikumsansicht; gesteuert über den Hub (Fokus, Layout, Ton, Einblendung) – künftig aus dem Instruktor.
 */
import type { Snapshot } from '@resqsim/web-shared/control';
import type { HubState, StageState } from '@resqsim/web-shared/hub';
import { play, Player, StreamState } from '@resqsim/web-shared/stream';
import { holdBack } from '@resqsim/web-shared/syncCalc';
import { audibleWhileTalking, audioIds, LevelMeter } from '@resqsim/web-shared/sound';

const MONITOR = 'monitor';

interface Tile { id: string; el: HTMLElement; video: HTMLVideoElement; label: HTMLElement; state: HTMLElement; player: Player | null; src: string }
/** Mikrofon: kein Bild → kleiner Chip mit Pegel statt Kachel */
interface Mic { id: string; el: HTMLElement; video: HTMLVideoElement; label: HTMLElement; meter: LevelMeter; player: Player | null }

export interface StageOptions {
  /** über den Tunnel: gleich HLS statt WebRTC */
  remote: boolean;
  /** Klick auf eine Kachel (z. B. Fokus setzen in einer steuernden Ansicht; Publikum: nichts) */
  onTileClick?: (id: string) => void;
  /** Ton-Symbol je Kachel anklickbar */
  onAudioClick?: (id: string) => void;
  /** Gemeinsamer Takt (Standard an): Monitor und schnellere Kameras warten auf die späteste Kamera (Abgleich) */
  sync?: boolean;
}

export class Stage {
  readonly el: HTMLElement;
  private tiles = new Map<string, Tile>();
  private mics = new Map<string, Mic>();
  private micBar: HTMLElement;
  private banner: HTMLElement;
  private vitals: HTMLElement;
  private stage: StageState = { layout: 'grid', focus: null, banner: '', audio: MONITOR };
  /** Ton ist erst nach einer Benutzergeste erlaubt (Autoplay-Regeln der Browser) */
  soundEnabled = false;
  /** Eigene Hörauswahl dieses Geräts (steuernde Ansicht), unabhängig vom Publikum; undefined = wie das Publikum */
  private localAudio: string | null | undefined = undefined;

  constructor(parent: HTMLElement, private opts: StageOptions) {
    this.el = document.createElement('div');
    this.el.className = 'stage';
    parent.appendChild(this.el);
    this.banner = document.createElement('div');
    this.banner.className = 'banner';
    parent.appendChild(this.banner);
    this.micBar = document.createElement('div');
    this.micBar.className = 'micbar';
    parent.appendChild(this.micBar);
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
    const talking = !!h.talkback?.live;
    if (talking !== this.talking) { this.talking = talking; this.applyAudio(); }
    const wanted = new Map<string, string>([[MONITOR, 'Monitor']]);
    for (const c of h.cameras) if (c.kind !== 'mic') wanted.set(c.id, c.name);
    this.updateMics(h);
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
    this.applySync(h);
    this.applyStage(h.stage);
  }

  /** Zusätzliche Verzögerung je Quelle aktuell (ms) – zum Anzeigen/Testen */
  holds: Record<string, number> = {};

  /**
   * Gemeinsamer Takt: jede Kamera hat aus dem Abgleich „so viel später als der Monitor“ (delay_ms). Die späteste Kamera,
   * die gerade Bild liefert, gibt den Takt vor; Monitor, Mikrofone und schnellere Kameras warten entsprechend.
   */
  private applySync(h: HubState) {
    const delays: Record<string, number> = { [MONITOR]: 0 };
    for (const c of h.cameras) {
      if (c.kind === 'mic') delays[c.id] = 0;
      else if (h.streams[c.id]?.ready) delays[c.id] = this.opts.sync === false ? 0 : c.delay_ms ?? 0;
    }
    this.holds = holdBack(delays);
    this.offsets = delays;
    for (const [id, t] of this.tiles) t.player?.setDelay(this.holds[id] ?? 0);
    for (const [id, m] of this.mics) m.player?.setDelay(this.holds[id] ?? 0);
    if (!this.syncTimer) this.syncTimer = window.setInterval(() => this.syncHls(), 1000);
  }

  private offsets: Record<string, number> = {};
  private syncTimer = 0;
  /** Ziel-Alter je HLS-Kachel (ms) – zum Anzeigen/Testen */
  targets: Record<string, number> = {};

  /**
   * HLS (Publikum über die öffentliche Adresse): jede Quelle hat dort ihren eigenen Abstand zum Live-Rand. Darum nicht
   * „gleich viel dazu“, sondern über die Zeitstempel des Medienservers (Ankunft am Hub): jede Kachel zeigt das Bild,
   * das (Abgleich-Wert) ms nach dem Monitorbild am Hub ankam. Der Takt richtet sich nach der Kachel, die am wenigsten
   * früh kann.
   */
  private syncHls() {
    const players = [...this.tiles.entries(), ...this.mics.entries()]
      .filter(([id, t]) => t.player?.mode === 'hls' && id in this.offsets)
      .map(([id, t]) => ({ id, p: t.player!, tm: t.player!.timing() }));
    const known = players.filter((x) => x.tm);
    if (!known.length) return;
    const k = Math.max(...known.map((x) => x.tm!.natural + this.offsets[x.id])) + 100;
    for (const x of players) {
      const target = k - this.offsets[x.id];
      this.targets[x.id] = target;
      x.p.setTargetLag(x.tm ? target : null);
    }
  }

  private updateMics(h: HubState) {
    const wanted = h.cameras.filter((c) => c.kind === 'mic');
    for (const [id, m] of this.mics) {
      if (!wanted.some((c) => c.id === id)) { m.player?.close(); m.meter.stop(); m.el.remove(); this.mics.delete(id); }
    }
    for (const c of wanted) {
      let m = this.mics.get(c.id);
      if (!m) {
        const video = document.createElement('video');
        const label = document.createElement('span');
        const meter = new LevelMeter();
        const el = document.createElement('button');
        el.className = 'mic';
        el.type = 'button';
        el.dataset.id = c.id;
        el.title = 'Ton dieses Mikrofons an/aus';
        el.append(video, document.createTextNode('🎙'), label, meter.el);
        el.addEventListener('click', () => this.opts.onAudioClick?.(c.id));
        meter.watch(video);
        m = { id: c.id, el, video, label, meter, player: null };
        this.mics.set(c.id, m);
        this.micBar.appendChild(el);
      }
      m.label.textContent = c.name;
      const mm = m;
      const ready = h.streams[c.id]?.ready ?? false;
      if (ready && !m.player && !this.suspended) {
        m.player = play(m.video, c.id, (s) => { mm.el.dataset.state = s; }, this.opts.remote, true);
      } else if (!ready && m.player) {
        m.player.close();
        m.player = null;
      }
      if (!ready) m.el.dataset.state = 'offline';
    }
    this.micBar.hidden = !wanted.length;
  }

  applyStage(s: StageState) {
    this.stage = s;
    const ids = [...this.tiles.keys()];
    const focus = s.layout === 'focus' && s.focus && this.tiles.has(s.focus) ? s.focus : null;
    for (const [id, t] of this.tiles) {
      t.el.classList.toggle('big', id === focus);
      t.el.classList.toggle('audible', audioIds(s.audio).includes(id));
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

  /** instructor is making an announcement: room sound muted (feedback), see audibleWhileTalking */
  private talking = false;

  private applyAudio() {
    const chosen = audioIds(this.localAudio !== undefined ? this.localAudio : this.stage.audio);
    const on = audibleWhileTalking(chosen, this.talking, MONITOR);
    this.el.parentElement?.classList.toggle('talking', this.talking);
    const pub = audioIds(this.stage.audio);
    for (const [id, t] of this.tiles) {
      t.video.muted = !(this.soundEnabled && on.includes(id));
      t.el.classList.toggle('hearing', this.localAudio !== undefined && chosen.includes(id));
    }
    for (const [id, m] of this.mics) {
      m.video.muted = !(this.soundEnabled && on.includes(id));
      m.el.classList.toggle('audible', pub.includes(id));
      m.el.classList.toggle('hearing', this.localAudio !== undefined && chosen.includes(id));
    }
  }

  private suspended = false;
  private lastHub: HubState | null = null;
  /** Live-Bilder anhalten (z. B. während das Publikum eine Wiederholung sieht) – spart Bandbreite */
  suspend(on: boolean) {
    if (on === this.suspended) return;
    this.suspended = on;
    this.el.hidden = on;
    for (const t of this.tiles.values()) { t.player?.close(); t.player = null; }
    for (const m of this.mics.values()) { m.player?.close(); m.player = null; }
    this.micBar.hidden = on || !this.mics.size;
    if (!on && this.lastHub) this.update(this.lastHub);
  }

  /** über den Tunnel geöffnet → HLS; vor dem ersten update() setzen */
  setRemote(remote: boolean) { this.opts.remote = remote; }

  /** Eigene Hörauswahl setzen ("monitor,mic1"; null = nichts hören) – ändert nichts beim Publikum */
  setLocalAudio(ids: string | null) {
    this.localAudio = ids;
    if (ids) this.enableSound(true); else this.applyAudio();
  }

  enableSound(on: boolean) {
    this.soundEnabled = on;
    this.applyAudio();
    for (const t of [...this.tiles.values(), ...this.mics.values()]) void t.video.play().catch(() => {});
  }

  /** Vitalwerte vom Monitor (Relay) – sichtbar nur, wenn kein Spiegelbild da ist (CSS: .monitor-novideo), dann groß */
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
