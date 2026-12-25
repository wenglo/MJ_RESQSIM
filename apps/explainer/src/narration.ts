// Voice-over and its text. The clock is the audio file itself, so text, voice and animation cannot drift apart.
import script from './script.json';

export interface Sentence { start: number; end: number; words: [string, number, number][] }
/** loud = one digit (0 … 9) per 40 ms */
export interface Track { hash: string; match: number; duration: number; loud: string; sentences: Sentence[] }
/** by = who explains the part; scene = which scene of the animation belongs to each sentence; more = further facts, only to read */
export interface PartText { id: string; name: string; claim: string; by: 'jakob' | 'markus'; scene: number[]; text: string[]; more?: string[] }
export const SCRIPT = script as PartText[];

const sound = import.meta.glob<string>('../voice/*.mp3', { eager: true, query: '?inline', import: 'default' });
const timing = import.meta.glob<Track>('../voice/*.json', { eager: true, import: 'default' });
export const track = (id: string) => timing[`../voice/${id}.json`];

const sceneOf = (id: string) => SCRIPT.find((p) => p.id === id)!.scene;
/** Seconds into a scene at which a word is spoken: animations follow the recording, whoever speaks it */
export function said(id: string, scene: number, word: string) {
  const s = track(id).sentences, of = sceneOf(id), first = of.indexOf(scene);
  for (let i = first; i >= 0 && of[i] === scene; i++) { const w = s[i].words.find(([q]) => q.replace(/[.,:]$/, '') === word); if (w) return w[1] - s[first].start; }
  throw new Error(`"${word}" is not in scene ${scene} of ${id}`);
}
/** Scene of the animation at t and the seconds since it began */
export function sceneAt(id: string, t: number) {
  const s = track(id).sentences, of = sceneOf(id), stage = of[sentenceAt(s, t)];
  return { stage, u: Math.max(0, t - s[of.indexOf(stage)].start) };
}

/** Index of the sentence spoken at t; pauses count to the sentence before */
export function sentenceAt(s: Sentence[], t: number) {
  let i = 0;
  while (i + 1 < s.length && t >= s[i + 1].start) i++;
  return i;
}
/** Number of words begun at t */
export function wordsBegun(s: Sentence[], t: number) {
  let n = 0;
  for (const q of s) for (const w of q.words) if (t >= w[1]) n++;
  return n;
}

export class Narrator {
  readonly audio = new Audio();
  id: string | null = null;
  /** seconds since the end: the last animation keeps going */
  private after = 0;
  /** sound unavailable: the text runs on a clock of its own */
  private silent = false; private clock = 0; private running = false;
  onChange: () => void = () => {};
  constructor() {
    this.audio.preload = 'auto';
    for (const e of ['play', 'pause', 'ended'] as const) this.audio.addEventListener(e, () => this.onChange());
    this.audio.addEventListener('error', () => { if (this.id) { this.silent = true; this.running = true; this.onChange(); } });
  }
  open(id: string) {
    this.id = id; this.after = 0; this.clock = 0; this.silent = false; this.running = false;
    this.audio.src = sound[`../voice/${id}.mp3`];
    this.play();
  }
  close() { this.id = null; this.audio.pause(); this.running = false; this.onChange(); }
  play() {
    if (this.ended) this.seek(0);
    if (this.silent) { this.running = true; this.onChange(); return; }
    // refused without a tap (browser rule): stays paused, the play button is visible
    this.audio.play().catch(() => this.onChange());
  }
  pause() { this.audio.pause(); this.running = false; this.onChange(); }
  seek(t: number) { this.after = 0; if (this.silent) this.clock = t; else this.audio.currentTime = t; this.onChange(); }
  replay() { this.seek(0); this.play(); }
  get muted() { return this.audio.muted; }
  set muted(m: boolean) { this.audio.muted = m; this.onChange(); }
  get duration() { return this.id ? track(this.id).duration : 0; }
  get time() { return this.silent ? this.clock : this.audio.currentTime; }
  get ended() { return this.silent ? this.clock >= this.duration : this.audio.ended; }
  get playing() { return this.silent ? this.running && !this.ended : !this.audio.paused && !this.audio.ended; }
  get noSound() { return this.silent; }
  tick(dt: number) { if (this.silent && this.running && !this.ended) { this.clock += dt; if (this.ended) this.onChange(); } if (this.ended) this.after += dt; }
  /** scene and seconds within it, for the animation */
  get stage() { const { stage, u } = sceneAt(this.id!, this.time); return { stage, u: u + this.after }; }
}
