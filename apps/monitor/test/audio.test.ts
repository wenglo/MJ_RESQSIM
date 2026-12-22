/**
 * Sprachansagen der Audio-Engine: Reihenfolge, Systemstimme als Ersatz, Abbruch beim Ausschalten.
 * Web Audio und Web Speech werden nachgebildet (Node hat beides nicht).
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

type Utt = { text: string; onend: (() => void) | null; onerror: (() => void) | null; lang?: string; voice?: unknown; pitch?: number; rate?: number };
let spoken: Utt[];
let fetchResolvers: ((ok: boolean) => void)[];
let played: string[];

const param = () => ({ value: 0, setValueAtTime() {}, linearRampToValueAtTime() {}, setTargetAtTime() {}, cancelScheduledValues() {}, exponentialRampToValueAtTime() {} });
const node = () => {
  const n: Record<string, unknown> = { gain: param(), frequency: param(), Q: param(), threshold: param() };
  n.connect = () => n;
  return n;
};
class FakeCtx {
  state = 'running';
  currentTime = 0;
  destination = node();
  sampleRate = 8000;
  createGain = node;
  createDynamicsCompressor = node;
  createBiquadFilter = node;
  createOscillator() { return { ...node(), start() {}, stop() {}, addEventListener() {}, setPeriodicWave() {} }; }
  createBufferSource() {
    const src: Record<string, unknown> = { ...node(), buffer: null, onended: null, stop() {} };
    src.start = () => { played.push((src.buffer as { name: string }).name); };
    return src;
  }
  decodeAudioData(b: { name: string }) { return Promise.resolve(b); }
  resume() { return Promise.resolve(); }
}

beforeEach(() => {
  spoken = []; fetchResolvers = []; played = [];
  vi.stubGlobal('window', { AudioContext: FakeCtx, speechSynthesis: {} });
  vi.stubGlobal('document', { baseURI: 'http://x/' });
  vi.stubGlobal('speechSynthesis', {
    getVoices: () => [],
    cancel: () => {},
    speak: (u: Utt) => { spoken.push(u); },
  });
  vi.stubGlobal('SpeechSynthesisUtterance', class { onend = null; onerror = null; constructor(public text: string) {} });
  // Aufnahmen: Laden hängt, bis der Test es auflöst (ok = Datei da, sonst 404)
  vi.stubGlobal('fetch', (url: URL) => new Promise((res) => {
    fetchResolvers.push((ok) => res({ ok, status: ok ? 200 : 404, arrayBuffer: () => Promise.resolve({ name: String(url).split('/').pop() }) }));
  }));
});
afterEach(() => { vi.unstubAllGlobals(); vi.useRealTimers(); });

const flush = () => new Promise((r) => setTimeout(r, 0));

describe('Sprachansagen', () => {
  it('Systemstimme (Aufnahme fehlt): die zweite Ansage wartet auf das Ende der ersten statt sie abzubrechen', async () => {
    const { AudioEngine } = await import('../src/audio');
    const a = new AudioEngine();
    a.unlock();
    a.play({ k: 'voice', text: 'Kein Schock empfohlen.' });
    a.play({ k: 'voice', text: 'HLW durchführen.' });
    await flush();
    fetchResolvers.shift()!(false); // Aufnahme nicht ladbar (z. B. Offline-Datei per file://)
    await flush(); await flush();
    expect(spoken.map((u) => u.text)).toEqual(['Kein Schock empfohlen.']);
    spoken[0].onend!(); // erste Ansage zu Ende gesprochen
    await flush();
    fetchResolvers.shift()!(false);
    await flush(); await flush();
    expect(spoken.map((u) => u.text)).toEqual(['Kein Schock empfohlen.', 'HLW durchführen.']);
  });

  it('meldet der Browser kein Ende, geht es nach einer Sicherheitszeit trotzdem weiter', async () => {
    vi.useFakeTimers();
    const { AudioEngine } = await import('../src/audio');
    const a = new AudioEngine();
    a.unlock();
    a.play({ k: 'voice', text: 'Rhythmuskontrolle durchführen.' }); // ohne Aufnahme → sofort Systemstimme
    a.play({ k: 'voice', text: 'Rhythmuskontrolle durchführen.' });
    await vi.advanceTimersByTimeAsync(0);
    expect(spoken).toHaveLength(1);
    await vi.advanceTimersByTimeAsync(10_000);
    expect(spoken).toHaveLength(2);
  });

  it('Ausschalten während die Aufnahme noch lädt: die Ansage wird nicht mehr abgespielt', async () => {
    const { AudioEngine } = await import('../src/audio');
    const a = new AudioEngine();
    a.unlock();
    a.play({ k: 'voice', text: 'HLW durchführen.' });
    await flush();
    a.play({ k: 'stopAll' }); // Gerät aus
    fetchResolvers.shift()!(true); // Aufnahme kommt erst jetzt an
    await flush(); await flush(); await flush();
    expect(played).toEqual([]);
    expect(spoken).toEqual([]);
  });

  it('mit Aufnahme: Ansagen nacheinander aus den Dateien', async () => {
    const { AudioEngine } = await import('../src/audio');
    const a = new AudioEngine();
    a.unlock();
    a.play({ k: 'voice', text: 'Kein Schock empfohlen.' });
    await flush();
    fetchResolvers.shift()!(true);
    await flush(); await flush(); await flush();
    expect(played).toEqual(['kein-schock.wav']);
  });
});

describe('Alarmtöne passen zur Tabelle A-12 (sim-core ALARM_SOUND)', () => {
  it('Zahl der Töne und Frequenzen je Priorität', async () => {
    const { ALARM_PATTERN } = await import('../src/audio');
    const { ALARM_SOUND } = await import('@resqsim/sim-core');
    for (const k of ['high', 'medium', 'low', 'reminder'] as const) {
      const p = ALARM_PATTERN[k], ref = ALARM_SOUND[k];
      expect(p.f.length, k).toBe(ref.pulses);
      expect(p.ms.length, k).toBe(ref.pulses);
      expect(p.gapAfter.length, k).toBe(ref.pulses);
      expect(new Set(p.f), k).toEqual(new Set(ref.freqs));
    }
    // niedrige Priorität: nicht aufgenommen, daher genau nach GAN Tab. A-12 (190 ms, Abstand 250 ms)
    expect(ALARM_PATTERN.low).toMatchObject({ ms: [190, 190], gapAfter: [250, 0] });
  });
});
