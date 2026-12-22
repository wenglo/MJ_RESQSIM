/**
 * Ton-Helfer: mehrere gleichzeitige Tonquellen ("monitor,mic1"), Umschalt-Knöpfe und Pegelanzeige für Mikrofone.
 */
import { h } from './dom';

/** "monitor,mic1" → ['monitor', 'mic1'] */
export const audioIds = (a?: string | null) => (a ?? '').split(',').filter(Boolean);

/**
 * Sources that may sound while the instructor makes an announcement (voice of god): only the monitor's own sound. The
 * room sources (microphones and cameras in the simulation room) pick up the speaker there – played in the audience
 * room, the instructor's microphone would hear them again → feedback.
 */
export function audibleWhileTalking(ids: string[], talking: boolean, keep = 'monitor'): string[] {
  return talking ? ids.filter((id) => id === keep) : ids;
}

/** Quelle an/aus schalten; null = kein Ton */
export function toggleAudio(a: string | null | undefined, id: string): string | null {
  const s = audioIds(a);
  const i = s.indexOf(id);
  if (i >= 0) s.splice(i, 1); else s.push(id);
  return s.join(',') || null;
}

/** Reihe von An/Aus-Knöpfen je Tonquelle */
export function audioToggles(sources: { id: string; name: string; mic?: boolean }[], current: string | null | undefined,
  onChange: (next: string | null) => void) {
  const on = new Set(audioIds(current));
  return h('div', { class: 'snd-toggles' }, ...sources.map((s) => {
    const b = h('button', { class: `snd-t${on.has(s.id) ? ' on' : ''}`, type: 'button', title: on.has(s.id) ? 'Ton aus' : 'Ton an' },
      `${on.has(s.id) ? '🔊' : '🔈'} ${s.mic ? '🎙 ' : ''}${s.name}`);
    b.addEventListener('click', () => onChange(toggleAudio([...on].join(','), s.id)));
    return b;
  }));
}

// ───────── Pegelanzeige ─────────
let ctx: AudioContext | null = null;
function audioCtx() {
  if (!ctx) {
    ctx = new AudioContext();
    // Browser starten AudioContext erst nach einer Benutzergeste
    const resume = () => { void ctx!.resume(); };
    document.addEventListener('pointerdown', resume);
    document.addEventListener('keydown', resume);
  }
  return ctx;
}

/**
 * Pegel (0..1) des Tons eines <video>/<audio> mit WebRTC-Stream (lokales Netz) als Balken.
 * Verbindet sich erst, wenn der AudioContext läuft (Chrome liefert sonst bei entfernten Streams dauerhaft Stille),
 * und neu, wenn sich der Stream ändert.
 */
export class LevelMeter {
  readonly el = h('div', { class: 'meter', title: 'Pegel' }, h('i'));
  private media: HTMLMediaElement | null = null;
  private stream: MediaStream | null = null;
  private an: AnalyserNode | null = null;
  private src: MediaStreamAudioSourceNode | null = null;
  private buf = new Float32Array(1024);
  private timer = 0;
  private level = 0;

  watch(media: HTMLMediaElement) {
    this.media = media;
    if (!this.timer) this.timer = window.setInterval(() => this.tick(), 50);
  }

  private tick() {
    const bar = this.el.firstElementChild as HTMLElement;
    const s = this.media?.srcObject instanceof MediaStream ? this.media.srcObject : null;
    const hasAudio = !!s && s.getAudioTracks().some((t) => t.readyState === 'live');
    if (s !== this.stream || !hasAudio) this.disconnect();
    if (hasAudio && !this.an) {
      const c = audioCtx();
      if (c.state !== 'running') { bar.style.width = '0'; return; }
      this.stream = s;
      this.src = c.createMediaStreamSource(s!);
      this.an = c.createAnalyser();
      this.an.fftSize = 1024;
      this.src.connect(this.an);
    }
    if (!this.an) { this.level = 0; bar.style.width = '0'; return; }
    this.an.getFloatTimeDomainData(this.buf);
    let sum = 0;
    for (const v of this.buf) sum += v * v;
    const db = 20 * Math.log10(Math.sqrt(sum / this.buf.length) + 1e-9); // −60 dB … 0 dB
    const x = Math.max(0, Math.min(1, (db + 60) / 60));
    this.level = Math.max(x, this.level * 0.85); // schnell hoch, langsam runter
    bar.style.width = `${Math.round(this.level * 100)}%`;
    bar.classList.toggle('hot', this.level > 0.9);
  }

  private disconnect() {
    this.src?.disconnect();
    this.src = null;
    this.an = null;
    this.stream = null;
  }

  stop() {
    clearInterval(this.timer);
    this.timer = 0;
    this.disconnect();
    (this.el.firstElementChild as HTMLElement).style.width = '0';
  }
}
