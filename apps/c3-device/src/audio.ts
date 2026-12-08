/**
 * Audio Engine (Komponente G) – Web Audio API.
 *
 * Alarmtöne werden nach GAN Tab. A-12 synthetisiert (Pulsanzahl, -dauer, -abstand, Frequenzen).
 * Weitere Töne (QRS, Laden, Bereit, Metronom, Tasten) sind in der GAN nicht spezifiziert → ANNAHME,
 * bis Herstelleraudio vorliegt (OPEN_QUESTIONS R-03). Sprachansagen: Systemstimme (Web Speech API).
 * iOS/iPadOS: AudioContext muss durch eine Benutzergeste entsperrt werden → unlock() beim ersten Tastendruck.
 */
import { ALARM_SOUND, Cue } from '@resqsim/sim-core';

export class AudioEngine {
  private ctx: AudioContext | null = null;
  private master: GainNode | null = null;
  private chargeOsc: OscillatorNode | null = null;
  volume = 0.6;
  enabled = true;

  unlock() {
    if (!this.ctx) {
      const AC = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      if (!AC) return;
      this.ctx = new AC();
      this.master = this.ctx.createGain();
      this.master.gain.value = this.volume;
      this.master.connect(this.ctx.destination);
    }
    if (this.ctx.state === 'suspended') void this.ctx.resume();
  }

  private tone(freq: number, startS: number, durS: number, gain = 0.3, type: OscillatorType = 'square') {
    if (!this.ctx || !this.master) return;
    const o = this.ctx.createOscillator();
    const g = this.ctx.createGain();
    o.type = type;
    o.frequency.value = freq;
    const t0 = this.ctx.currentTime + startS;
    g.gain.setValueAtTime(0, t0);
    g.gain.linearRampToValueAtTime(gain, t0 + 0.005);
    g.gain.setValueAtTime(gain, t0 + durS - 0.01);
    g.gain.linearRampToValueAtTime(0, t0 + durS);
    o.connect(g).connect(this.master);
    o.start(t0);
    o.stop(t0 + durS + 0.02);
  }

  play(c: Cue) {
    if (!this.enabled || !this.ctx) return;
    switch (c.k) {
      case 'key': return this.tone(2000, 0, 0.03, 0.08);
      case 'qrs': return this.tone(c.pitch, 0, 0.06, 0.18, 'sine');
      case 'alarm': {
        const spec = ALARM_SOUND[c.prio];
        // Hohe Priorität: 10 Pulse in zwei Gruppen à 5 (Abstand 50 ms, Gruppenpause 190 ms) – Gruppierung V-ALARM-01
        let t = 0;
        for (let i = 0; i < spec.pulses; i++) {
          const f = spec.freqs[i % spec.freqs.length];
          this.tone(f, t, spec.ms / 1000, 0.25, 'triangle');
          const gap = c.prio === 'high' && i === 4 ? 190 : spec.gapMs;
          t += (spec.ms + gap) / 1000;
        }
        return;
      }
      case 'chargeStart': {
        if (!this.ctx || !this.master) return;
        this.chargeOsc?.stop();
        const o = this.ctx.createOscillator();
        const g = this.ctx.createGain();
        o.type = 'sine';
        const t0 = this.ctx.currentTime;
        o.frequency.setValueAtTime(400, t0);
        o.frequency.linearRampToValueAtTime(1800, t0 + c.ms / 1000);
        g.gain.value = 0.12;
        o.connect(g).connect(this.master);
        o.start(t0);
        o.stop(t0 + c.ms / 1000);
        this.chargeOsc = o;
        return;
      }
      case 'ready':
        for (let i = 0; i < 3; i++) this.tone(1400, i * 0.35, 0.25, 0.25, 'sine');
        return;
      case 'shock': return this.tone(180, 0, 0.12, 0.3, 'sawtooth');
      case 'metro':
        if (c.type === 'comp') return this.tone(1000, 0, 0.05, 0.2, 'sine');
        if (c.type === 'compHigh') return this.tone(1500, 0, 0.05, 0.2, 'sine');
        if (c.type === 'ventIn') return this.tone(600, 0, 0.5, 0.15, 'sine');
        return this.tone(450, 0, 0.5, 0.15, 'sine');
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
