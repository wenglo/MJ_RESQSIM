/**
 * Audio Engine (Komponente G) – Web Audio API, alle Töne werden synthetisiert (keine Herstelleraufnahmen).
 *
 * Alarmtöne nach GAN Tab. A-12 (Pulsanzahl, -dauer, -abstand, Frequenzen, Intervall), die dem Alarmsignal
 * der IEC 60601-1-8 folgt. Daraus übernommen:
 *  - Klang: Grundton mit Obertönen (Norm: mindestens 4 Harmonische zwischen 300 und 4000 Hz),
 *    An-/Abklingzeit je etwa 15 % der Pulsdauer.
 *  - Hohe Priorität: 10 Pulse als zwei Gruppen „x x x – x x“ (Abstand 50 ms, zwischen Puls 3 und 4
 *    190 ms = 2 × 50 ms + 90 ms), Melodie C5 E5 G5 – G5 C6; Pause zwischen den Gruppen 400 ms (Norm 0,35–1,3 s).
 *  - Mittlere Priorität: C5 E5 G5, niedrige Priorität: C5 E5, Erinnerung: 3,5 kHz, 110 ms.
 * Weitere Töne (Start, Tasten, QRS/Puls „Ton 1–4“, Hochladen, Bereit, Metronom) beschreibt die GAN nur
 * qualitativ → Klangfarbe/Frequenz ANNAHME (OPEN_QUESTIONS R-03). Sprachansagen: Systemstimme (Web Speech API).
 * iOS/iPadOS: AudioContext muss durch eine Benutzergeste entsperrt werden → unlock() beim ersten Tastendruck.
 */
import { ALARM_SOUND, Cue } from '@resqsim/sim-core';

const C5 = 523, E5 = 659, G5 = 784, C6 = 1047;
/** Tonfolgen je Priorität (Frequenz je Puls) und Abstand nach dem Puls in ms */
const ALARM_PATTERN: Record<'high' | 'medium' | 'low' | 'reminder', { f: number[]; gapAfter: number[] }> = {
  high: { f: [C5, E5, G5, G5, C6, C5, E5, G5, G5, C6], gapAfter: [50, 50, 190, 50, 400, 50, 50, 190, 50, 0] },
  medium: { f: [C5, E5, G5], gapAfter: [250, 250, 0] },
  low: { f: [C5, E5], gapAfter: [250, 0] },
  reminder: { f: [3500], gapAfter: [0] },
};

export class AudioEngine {
  private ctx: AudioContext | null = null;
  private master: GainNode | null = null;
  private chargeOsc: OscillatorNode | null = null;
  private chime: PeriodicWave | null = null;
  private soft: PeriodicWave | null = null;
  volume = 0.6;
  enabled = true;

  unlock() {
    if (!this.ctx) {
      const AC = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      if (!AC) return;
      this.ctx = new AC();
      this.master = this.ctx.createGain();
      this.master.gain.value = this.volume;
      // leichte Kompression gegen Übersteuern bei überlagerten Tönen
      const comp = this.ctx.createDynamicsCompressor();
      comp.threshold.value = -10;
      this.master.connect(comp).connect(this.ctx.destination);
      // Alarmklang: Grundton + 4 Obertöne (IEC 60601-1-8)
      this.chime = this.wave([1, 0.55, 0.38, 0.26, 0.18]);
      // weicher Klang für QRS/Puls und Metronom
      this.soft = this.wave([1, 0.18, 0.06]);
    }
    if (this.ctx.state === 'suspended') void this.ctx.resume();
  }

  private wave(h: number[]) {
    const real = new Float32Array(h.length + 1);
    const imag = new Float32Array(h.length + 1);
    h.forEach((a, i) => (imag[i + 1] = a));
    return this.ctx!.createPeriodicWave(real, imag);
  }

  /** Einzelton mit Hüllkurve; attack/release als Anteil der Dauer */
  private tone(freq: number, startS: number, durS: number, gain = 0.3, type: OscillatorType | 'chime' | 'soft' = 'chime', edge = 0.15) {
    if (!this.ctx || !this.master) return;
    const o = this.ctx.createOscillator();
    const g = this.ctx.createGain();
    if (type === 'chime' && this.chime) o.setPeriodicWave(this.chime);
    else if (type === 'soft' && this.soft) o.setPeriodicWave(this.soft);
    else o.type = type === 'chime' || type === 'soft' ? 'sine' : type;
    o.frequency.value = freq;
    const t0 = this.ctx.currentTime + startS;
    const e = Math.max(0.004, durS * edge);
    g.gain.setValueAtTime(0, t0);
    g.gain.linearRampToValueAtTime(gain, t0 + e);
    g.gain.setValueAtTime(gain, t0 + durS - e);
    g.gain.linearRampToValueAtTime(0, t0 + durS);
    o.connect(g).connect(this.master);
    o.start(t0);
    o.stop(t0 + durS + 0.02);
  }

  play(c: Cue) {
    if (!this.enabled || !this.ctx) return;
    switch (c.k) {
      case 'startup':
        // Startupton: kurzer aufsteigender Dreiklang (ANNAHME)
        [C5, E5, G5, C6].forEach((f, i) => this.tone(f, i * 0.12, i === 3 ? 0.3 : 0.11, 0.18));
        return;
      case 'key': return this.tone(2600, 0, 0.035, 0.07, 'sine', 0.2); // Bestätigungston
      case 'qrs': return this.tone(c.pitch, 0, 0.07, 0.16, 'soft', 0.2);
      case 'alarm': {
        const spec = ALARM_SOUND[c.prio];
        const pat = ALARM_PATTERN[c.prio];
        let t = 0;
        for (let i = 0; i < spec.pulses; i++) {
          this.tone(pat.f[i % pat.f.length], t, spec.ms / 1000, c.prio === 'reminder' ? 0.12 : 0.22, c.prio === 'reminder' ? 'sine' : 'chime');
          t += (spec.ms + (pat.gapAfter[i] ?? spec.gapMs)) / 1000;
        }
        return;
      }
      case 'chargeStart': {
        // Hochladeton: ansteigender Ton über die Ladedauer (GAN, Defibrillation)
        if (!this.ctx || !this.master) return;
        this.chargeOsc?.stop();
        const o = this.ctx.createOscillator();
        const g = this.ctx.createGain();
        if (this.soft) o.setPeriodicWave(this.soft); else o.type = 'sine';
        const t0 = this.ctx.currentTime;
        const dur = c.ms / 1000;
        o.frequency.setValueAtTime(500, t0);
        o.frequency.linearRampToValueAtTime(1500, t0 + dur);
        g.gain.setValueAtTime(0, t0);
        g.gain.linearRampToValueAtTime(0.1, t0 + 0.05);
        g.gain.setValueAtTime(0.1, t0 + dur - 0.05);
        g.gain.linearRampToValueAtTime(0, t0 + dur);
        o.connect(g).connect(this.master);
        o.start(t0);
        o.stop(t0 + dur);
        this.chargeOsc = o;
        return;
      }
      case 'ready':
        // Bereitton (ANNAHME): drei Doppeltöne
        for (let i = 0; i < 3; i++) { this.tone(1300, i * 0.4, 0.12, 0.22); this.tone(1300, i * 0.4 + 0.16, 0.12, 0.22); }
        return;
      case 'shock': return this.tone(160, 0, 0.12, 0.3, 'sawtooth', 0.1);
      case 'metro':
        if (c.type === 'comp') return this.tone(1000, 0, 0.05, 0.2, 'soft', 0.2);
        if (c.type === 'compHigh') return this.tone(1500, 0, 0.05, 0.2, 'soft', 0.2); // letzte 5 Töne vor der Beatmung höher (GAN, Metronom)
        if (c.type === 'ventIn') return this.tone(600, 0, 0.5, 0.14, 'soft', 0.3);
        return this.tone(450, 0, 0.5, 0.14, 'soft', 0.3);
      case 'voice': return this.say(c.text);
      case 'stopAll':
        this.chargeOsc?.stop();
        this.chargeOsc = null;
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
