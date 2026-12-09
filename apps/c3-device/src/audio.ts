/**
 * Audio Engine (Komponente G) – Web Audio API, alle Töne werden synthetisiert (keine Herstelleraufnahmen im Projekt).
 *
 * Grundlage: GAN Tab. A-12 und Messungen an den offiziellen corpuls-Tutorialvideos (YouTube-Kanal corpuls world:
 * „Alarms“, „Defibrillation“, „Daily function test“; nur lokal analysiert, 2026-12):
 *  - Alle Gerätetöne sind nahezu reine Sinustöne (Obertöne < 10 %), mit kurzem Nachklingen (~50 ms).
 *  - Hohe Priorität: C5 E5 G5 – G5 C6, Pause ≈ 375 ms, nochmal C5 E5 G5 – G5 C6 (gemessen: Pulsabstand
 *    ≈ 140 ms Anfang zu Anfang = 90 ms Ton + 50 ms Pause; Lücke vor dem 4. Puls lt. Tab. A-12 190 ms).
 *  - Bereitton: Dauerton 1378 Hz, bis zum Schock bzw. bis die Ladung verworfen wird.
 *  - Ladeton: stufig ansteigender Sinus 493 → 807 Hz, Stufen alle 100 ms (Funktionstest-Video).
 *  - Tastenton: 880 Hz, ca. 80 ms.
 * Nicht in den Videos hörbar (ANNAHME): Starton, QRS-/Pulston, Metronom, mittlere/niedrige Priorität
 * (Folge nach Tab. A-12). Sprachansagen: Systemstimme (Web Speech API).
 * iOS/iPadOS: AudioContext muss durch eine Benutzergeste entsperrt werden → unlock() beim ersten Tastendruck.
 */
import { ALARM_SOUND, Cue } from '@resqsim/sim-core';

const C5 = 523, E5 = 659, G5 = 784, C6 = 1047;
/** Tonfolgen je Priorität (Frequenz je Puls) und Abstand nach dem Puls in ms */
const ALARM_PATTERN: Record<'high' | 'medium' | 'low' | 'reminder', { f: number[]; gapAfter: number[] }> = {
  high: { f: [C5, E5, G5, G5, C6, C5, E5, G5, G5, C6], gapAfter: [50, 50, 190, 50, 375, 50, 50, 190, 50, 0] },
  medium: { f: [C5, E5, G5], gapAfter: [250, 250, 0] },
  low: { f: [C5, E5], gapAfter: [250, 0] },
  reminder: { f: [3500], gapAfter: [0] },
};

export class AudioEngine {
  private ctx: AudioContext | null = null;
  private master: GainNode | null = null;
  private chargeOsc: OscillatorNode | null = null;
  private readyOsc: { o: OscillatorNode; g: GainNode } | null = null;
  volume = 0.6;
  enabled = true;

  private comp: DynamicsCompressorNode | null = null;

  private ensure(): boolean {
    if (this.ctx) return true;
    const AC = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
    if (!AC) return false;
    this.ctx = new AC();
    this.master = this.ctx.createGain();
    this.master.gain.value = this.volume;
    // leichte Kompression gegen Übersteuern bei überlagerten Tönen
    this.comp = this.ctx.createDynamicsCompressor();
    this.comp.threshold.value = -10;
    this.master.connect(this.comp).connect(this.ctx.destination);
    return true;
  }

  unlock() {
    if (!this.ensure()) return;
    if (this.ctx!.state === 'suspended') void this.ctx!.resume();
  }

  /** Gerätetöne zusätzlich als MediaStream (Monitor-Spiegelung fürs Debriefing). Klingt erst nach unlock(). */
  tap(): MediaStream | null {
    if (!this.ensure()) return null;
    const dest = this.ctx!.createMediaStreamDestination();
    this.comp!.connect(dest);
    return dest.stream;
  }

  /** Sinuston: kurzer Anstieg, Halten, exponentielles Nachklingen (gemessen ~50 ms) */
  private tone(freq: number, startS: number, durS: number, gain = 0.3, tailS = 0.05) {
    if (!this.ctx || !this.master) return;
    const o = this.ctx.createOscillator();
    const g = this.ctx.createGain();
    o.type = 'sine';
    o.frequency.value = freq;
    const t0 = this.ctx.currentTime + startS;
    const att = Math.min(0.008, durS / 4);
    g.gain.setValueAtTime(0, t0);
    g.gain.linearRampToValueAtTime(gain, t0 + att);
    g.gain.setValueAtTime(gain, t0 + durS);
    g.gain.setTargetAtTime(0, t0 + durS, Math.max(0.004, tailS / 3));
    o.connect(g).connect(this.master);
    o.start(t0);
    o.stop(t0 + durS + tailS * 2 + 0.02);
  }

  /** Dauertöne an den Gerätezustand koppeln (jeden Frame aufrufen) */
  sync(state: { ready: boolean; charging: boolean }) {
    if (!state.ready || !this.enabled) this.stopReady();
    else if (!this.readyOsc) this.startReady();
    if (!state.charging && this.chargeOsc) { this.chargeOsc.stop(); this.chargeOsc = null; }
  }
  private startReady() {
    if (!this.ctx || !this.master) return;
    const o = this.ctx.createOscillator();
    const g = this.ctx.createGain();
    o.type = 'sine';
    o.frequency.value = 1378; // Bereitton (gemessen)
    const t0 = this.ctx.currentTime;
    g.gain.setValueAtTime(0, t0);
    g.gain.linearRampToValueAtTime(0.16, t0 + 0.01);
    o.connect(g).connect(this.master);
    o.start(t0);
    this.readyOsc = { o, g };
  }
  private stopReady() {
    if (!this.readyOsc || !this.ctx) return;
    const { o, g } = this.readyOsc;
    const t0 = this.ctx.currentTime;
    g.gain.cancelScheduledValues(t0);
    g.gain.setTargetAtTime(0, t0, 0.01);
    o.stop(t0 + 0.08);
    this.readyOsc = null;
  }

  play(c: Cue) {
    if (!this.enabled || !this.ctx) return;
    switch (c.k) {
      case 'startup':
        // Starton (ANNAHME): kurzer aufsteigender Dreiklang
        [C5, E5, G5, C6].forEach((f, i) => this.tone(f, i * 0.12, i === 3 ? 0.25 : 0.09, 0.18));
        return;
      case 'key': return this.tone(880, 0, 0.08, 0.1, 0.02); // Tastenton (gemessen)
      case 'qrs': return this.tone(c.pitch, 0, 0.06, 0.16, 0.03); // ANNAHME
      case 'alarm': {
        const spec = ALARM_SOUND[c.prio];
        const pat = ALARM_PATTERN[c.prio];
        let t = 0;
        for (let i = 0; i < spec.pulses; i++) {
          this.tone(pat.f[i % pat.f.length], t, spec.ms / 1000, c.prio === 'reminder' ? 0.1 : 0.24);
          t += (spec.ms + (pat.gapAfter[i] ?? spec.gapMs)) / 1000;
        }
        return;
      }
      case 'chargeStart': {
        // Ladeton: stufig ansteigender Sinus 493 → 807 Hz, Stufe alle 100 ms (gemessen)
        if (!this.ctx || !this.master) return;
        this.chargeOsc?.stop();
        const o = this.ctx.createOscillator();
        const g = this.ctx.createGain();
        o.type = 'sine';
        const t0 = this.ctx.currentTime;
        const dur = c.ms / 1000;
        const steps = Math.max(1, Math.round(dur / 0.1));
        for (let i = 0; i < steps; i++) o.frequency.setValueAtTime(493 + (314 * i) / Math.max(1, steps - 1), t0 + i * 0.1);
        g.gain.setValueAtTime(0, t0);
        g.gain.linearRampToValueAtTime(0.14, t0 + 0.01);
        g.gain.setValueAtTime(0.14, t0 + dur - 0.01);
        g.gain.linearRampToValueAtTime(0, t0 + dur);
        o.connect(g).connect(this.master);
        o.start(t0);
        o.stop(t0 + dur);
        this.chargeOsc = o;
        return;
      }
      case 'ready': if (!this.readyOsc) this.startReady(); return; // läuft bis sync() den Zustand „bereit“ nicht mehr sieht
      case 'shock':
        this.stopReady();
        return;
      case 'metro':
        // ANNAHME (im Video nicht hörbar)
        if (c.type === 'comp') return this.tone(1000, 0, 0.05, 0.2, 0.02);
        if (c.type === 'compHigh') return this.tone(1500, 0, 0.05, 0.2, 0.02); // letzte 5 Töne vor der Beatmung höher (GAN, Metronom)
        if (c.type === 'ventIn') return this.tone(600, 0, 0.5, 0.14, 0.08);
        return this.tone(450, 0, 0.5, 0.14, 0.08);
      case 'voice': return this.say(c.text);
      case 'stopAll':
        this.chargeOsc?.stop();
        this.chargeOsc = null;
        this.stopReady();
        if ('speechSynthesis' in window) speechSynthesis.cancel();
        return;
    }
  }

  private say(text: string) {
    if (!('speechSynthesis' in window)) return;
    const u = new SpeechSynthesisUtterance(text);
    u.lang = 'de-DE';
    u.rate = 1.0;
    const de = speechSynthesis.getVoices().find((v) => v.lang.startsWith('de'));
    if (de) u.voice = de;
    speechSynthesis.cancel();
    speechSynthesis.speak(u);
  }
}
