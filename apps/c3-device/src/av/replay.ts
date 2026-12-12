/**
 * Wiedergabe einer Aufnahme: alle Spuren synchron zu einer Position g (Sekunden ab Aufnahmebeginn).
 * Wird von der Publikumsansicht verwendet (Uhr über den Hub abgeglichen; gestartet über /api/stage, künftig aus dem Instruktor).
 * Jede Spur besteht aus Teilen mit eigener Startzeit; Lücken werden angezeigt.
 * Videos, die mehr als 0,35 s von g abweichen, werden nachgezogen.
 */
import { h } from './dom';
import { audioIds } from './sound';
import type { MarkerInfo } from './hub';

export interface Part { file: string; start_ms: number | null; duration_s: number | null }
export interface Track { id: string; name: string; parts: Part[]; audio_only?: boolean }
export interface Scene { id: string; title: string; start_s: number; end_s: number }
export interface Session {
  id: string; title: string; started_ms: number; stopped_ms: number; state: string;
  tracks: Track[]; markers: MarkerInfo[]; scenes: Scene[]; library?: boolean; description?: string;
}

/** Dauer bis zum Ende der längsten Spur (mind. bis zum Stopp) */
export function sessionDuration(S: Session) {
  return Math.max((S.stopped_ms - S.started_ms) / 1000, ...S.tracks.flatMap((t) => t.parts.map((p) =>
    p.start_ms !== null ? (p.start_ms - S.started_ms) / 1000 + (p.duration_s ?? 0) : 0)));
}

interface TV { t: Track; el: HTMLElement; video: HTMLVideoElement; gap: HTMLElement; parts: { file: string; o: number; d: number }[]; cur: string; ready: boolean }

export class ReplayView {
  readonly el: HTMLElement;
  readonly T: number;
  private tvs: TV[];
  private focus: string | null = null;
  private audio: string | null = null;
  private micBar: HTMLElement;
  private soundOn = true;
  private last = { g: 0, playing: false, rate: 1 };

  constructor(parent: HTMLElement, readonly S: Session, opts: { onTileClick?: (id: string) => void; onAudioClick?: (id: string) => void } = {}) {
    this.T = sessionDuration(S);
    this.el = h('div', { class: 'replay-grid' });
    this.micBar = h('div', { class: 'micbar' });
    parent.append(this.el, this.micBar);
    this.tvs = S.tracks.map((t) => {
      const video = document.createElement('video');
      video.preload = 'auto';
      video.playsInline = true;
      video.muted = true;
      const gap = h('div', { class: 'gap' }, t.audio_only ? '–' : 'keine Aufnahme in diesem Abschnitt');
      let el: HTMLElement;
      if (t.audio_only) { // Mikrofon: kein Bild → Chip unter dem Raster
        el = h('button', { class: 'mic', type: 'button', title: 'Ton dieses Mikrofons an/aus' }, video, '🎙', h('span', {}, t.name));
        el.addEventListener('click', () => opts.onAudioClick?.(t.id));
        this.micBar.append(el);
      } else {
        el = h('div', { class: 'rv' }, video, h('div', { class: 'label' }, t.name), gap);
        el.addEventListener('click', () => opts.onTileClick?.(t.id));
        this.el.append(el);
      }
      const parts = t.parts.filter((p) => p.start_ms !== null).map((p) => ({
        file: p.file, o: (p.start_ms! - S.started_ms) / 1000, d: p.duration_s ?? this.T,
      }));
      return { t, el, video, gap, parts, cur: '', ready: false };
    });
    this.micBar.hidden = !S.tracks.some((t) => t.audio_only);
    this.layout();
  }

  /** Bildspuren (ohne Mikrofone) */
  private get pics() { return this.tvs.filter((x) => !x.t.audio_only); }

  setFocus(id: string | null) { this.focus = id && this.pics.some((x) => x.t.id === id) ? id : null; this.layout(); }
  getFocus() { return this.focus; }

  /** Welche Spuren zu hören sind ("monitor,mic1"); soundOn = Ton überhaupt erlaubt (Autoplay-Regeln) */
  setAudio(ids: string | null, soundOn = this.soundOn) {
    this.audio = ids;
    this.soundOn = soundOn;
    const on = audioIds(ids);
    for (const tv of this.tvs) {
      tv.video.muted = !(soundOn && on.includes(tv.t.id));
      if (tv.t.audio_only) tv.el.classList.toggle('audible', on.includes(tv.t.id));
    }
  }

  private layout() {
    const pics = this.pics;
    const n = pics.length;
    for (const tv of pics) { tv.el.classList.toggle('big', tv.t.id === this.focus); tv.el.style.gridArea = ''; }
    if (this.focus && n > 1) {
      const rows = n - 1;
      this.el.style.gridTemplateColumns = '3fr 1fr';
      this.el.style.gridTemplateRows = `repeat(${rows}, 1fr)`;
      pics.find((x) => x.t.id === this.focus)!.el.style.gridArea = `1 / 1 / ${rows + 1} / 2`;
    } else {
      const cols = n <= 1 ? 1 : n <= 4 ? 2 : 3;
      this.el.style.gridTemplateColumns = `repeat(${cols}, 1fr)`;
      this.el.style.gridTemplateRows = `repeat(${Math.max(1, Math.ceil(n / cols))}, 1fr)`;
    }
  }

  /** Jeden Frame aufrufen */
  sync(g: number, playing: boolean, rate: number) {
    // Sprung (Position passt nicht zum Zeitablauf) → alle Spuren sofort setzen
    const jump = Math.abs(g - this.last.g) > 1.5 || playing !== this.last.playing || rate !== this.last.rate;
    this.last = { g, playing, rate };
    for (const tv of this.tvs) this.syncOne(tv, g, playing, rate, jump);
  }

  private syncOne(tv: TV, g: number, playing: boolean, rate: number, force: boolean) {
    const p = tv.parts.find((x) => g >= x.o && g < x.o + x.d);
    tv.gap.hidden = !!p;
    if (tv.t.audio_only) tv.el.classList.toggle('off', !p);
    if (!p) { if (!tv.video.paused) tv.video.pause(); return; }
    if (tv.cur !== p.file) {
      tv.cur = p.file;
      tv.ready = false;
      tv.video.src = `/api/recordings/${encodeURIComponent(this.S.id)}/files/${p.file}`;
      tv.video.addEventListener('loadedmetadata', () => { tv.ready = true; }, { once: true });
      return;
    }
    if (!tv.ready) return;
    const want = g - p.o;
    if (force || Math.abs(tv.video.currentTime - want) > 0.35) tv.video.currentTime = want;
    if (tv.video.playbackRate !== rate) tv.video.playbackRate = rate;
    if (playing && tv.video.paused) void tv.video.play().catch(() => {});
    if (!playing && !tv.video.paused) tv.video.pause();
  }

  destroy() {
    for (const tv of this.tvs) { tv.video.pause(); tv.video.removeAttribute('src'); tv.video.load(); }
    this.el.remove();
    this.micBar.remove();
  }
}
