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
 * Nachgemessen an Originalaufnahmen des Geräts Mattsee (2026-12-09, nur lokal analysiert, nicht im Projekt):
 *  - Tastenton 882 Hz, 35 ms. QRS/PT-Ton 430 Hz, 162 ms.
 *  - Hohe Priorität: C5 E5 G5 – G5 C6, Töne 105–130 ms (Tonanfänge 132/130/263/108 ms), zweimal im Abstand 1,13 s.
 *  - Mittlere Priorität: C5 E5 G5, je 190 ms, Tonanfänge alle 375 ms.
 *  - Ladeton: Sinus, beginnt bei 495 Hz und steigt alle 100 ms um 21,5 Hz, solange geladen wird (5,4 s → ca. 1560 Hz).
 *    Bereitton: Grundton 1378 Hz mit starkem 2. Oberton (2756 Hz, +10 dB), Dauerton bis zum Schock.
 *  - NIBD-Pumpe: Brummen, Grundton 75,5 Hz, stärkster Anteil 151 Hz. Drucker: breites Rauschen, Schwerpunkte 500–800 Hz und 3,7 kHz.
 *  - Drehrad: mechanische Rastklicks beim Drehen, 5–20 ms, dumpf 120–260 Hz plus heller Anschlag > 12 kHz (kein Piepton).
 * Niedrige Priorität nicht aufgenommen, aber in GAN Tab. A-12 festgelegt: 2 Impulse 190 ms, Abstand 250 ms, 523/659 Hz, einmal.
 * Nicht aufgenommen (ANNAHME): Metronom. Sprachansagen: Aufnahmen des Geräts (public/voice, siehe VOICE_FILES); ohne Aufnahme männliche Systemstimme (pickVoice).
 * iOS/iPadOS: AudioContext muss durch eine Benutzergeste entsperrt werden → unlock() beim ersten Tastendruck.
 */
import { Cue } from '@resqsim/sim-core';

const C5 = 523, E5 = 659, G5 = 784, C6 = 1047;
/** Tonfolgen je Priorität: Frequenz, Dauer und Pause nach dem Ton in ms (hoch/mittel gemessen, s. o.) */
const HIGH_BURST = { f: [C5, E5, G5, G5, C6], ms: [105, 120, 105, 105, 130], gapAfter: [28, 12, 158, 3, 360] };
export const ALARM_PATTERN: Record<'high' | 'medium' | 'low' | 'reminder', { f: number[]; ms: number[]; gapAfter: number[]; gain: number }> = {
  high: { f: [...HIGH_BURST.f, ...HIGH_BURST.f], ms: [...HIGH_BURST.ms, ...HIGH_BURST.ms], gapAfter: [...HIGH_BURST.gapAfter.slice(0, 4), 360, ...HIGH_BURST.gapAfter.slice(0, 4), 0], gain: 0.24 },
  medium: { f: [C5, E5, G5], ms: [190, 190, 190], gapAfter: [185, 185, 0], gain: 0.24 },
  low: { f: [C5, E5], ms: [190, 190], gapAfter: [250, 0], gain: 0.24 }, // GAN Tab. A-12 (nicht aufgenommen)
  reminder: { f: [3500], ms: [110], gapAfter: [0], gain: 0.1 },
};

export class AudioEngine {
  private ctx: AudioContext | null = null;
  private master: GainNode | null = null;
  private charge: { o: OscillatorNode; g: GainNode } | null = null;
  private readyOsc: { o: OscillatorNode; g: GainNode } | null = null;
  private pump: { stop: () => void; level: (v: number) => void } | null = null;
  private printer: { stop: () => void } | null = null;
  private noiseBuf: AudioBuffer | null = null;
  /** alle kurzen, geplanten Klänge (Töne, Klicks) – beim Ausschalten sofort stoppen */
  private live = new Set<AudioScheduledSourceNode>();
  /** Töne der laufenden Alarmtonfolge – eine neue Folge bricht sie ab */
  private alarmNodes: AudioScheduledSourceNode[] = [];
  private track(n: AudioScheduledSourceNode) {
    this.live.add(n);
    n.addEventListener('ended', () => this.live.delete(n));
    return n;
  }
  private kill(nodes: Iterable<AudioScheduledSourceNode>) {
    for (const n of nodes) { try { n.stop(); } catch { /* noch nicht gestartet oder schon beendet */ } this.live.delete(n); }
  }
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

  /** Läuft der Ton schon? (Browser geben ihn erst nach einer Benutzergeste frei) */
  get running(): boolean { return this.ctx?.state === 'running'; }

  /** fn aufrufen, sobald der Ton läuft (sofort, wenn er schon läuft) */
  onRunning(fn: () => void) {
    if (!this.ensure()) return;
    if (this.running) { fn(); return; }
    const ctx = this.ctx!;
    const check = () => { if (ctx.state === 'running') { ctx.removeEventListener('statechange', check); fn(); } };
    ctx.addEventListener('statechange', check);
  }

  /** Gerätetöne zusätzlich als MediaStream (Monitor-Spiegelung für Publikum und Aufnahme). Klingt erst nach unlock(). */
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
    return this.track(o);
  }

  /** Dauertöne an den Gerätezustand koppeln (jeden Frame aufrufen) */
  /** pumpLevel: Manschettendruck relativ zum Aufpumpziel (0…1) */
  sync(state: { ready: boolean; charging: boolean; pumping: boolean; pumpLevel?: number; printing: boolean }) {
    if (!state.ready || !this.enabled) this.stopReady();
    else if (!this.readyOsc) this.startReady();
    if (state.charging && this.enabled) { if (!this.charge) this.startCharge(); } else this.stopCharge();
    if (state.pumping && this.enabled) { if (!this.pump) this.pump = this.startPump(); this.pump?.level(state.pumpLevel ?? 0); } else if (this.pump) { this.pump.stop(); this.pump = null; }
    if (state.printing && this.enabled) { if (!this.printer) this.printer = this.startPrinter(); } else if (this.printer) { this.printer.stop(); this.printer = null; }
  }
  /** Klangfarbe aus Teiltönen (Amplitude je Harmonische, Index 1 = Grundton) */
  private wave(amps: number[]) {
    const re = new Float32Array(amps.length + 1), im = new Float32Array(amps.length + 1);
    amps.forEach((a, i) => { im[i + 1] = a; });
    return this.ctx!.createPeriodicWave(re, im);
  }
  /** Dauergeräusch mit weichem Ein-/Ausblenden; liefert stop() */
  private loop(nodes: AudioScheduledSourceNode[], out: GainNode, gain: number) {
    const t0 = this.ctx!.currentTime;
    out.gain.setValueAtTime(0, t0);
    out.gain.linearRampToValueAtTime(gain, t0 + 0.08);
    out.connect(this.master!);
    nodes.forEach((n) => n.start(t0));
    return {
      stop: () => {
        const t = this.ctx!.currentTime;
        out.gain.cancelScheduledValues(t);
        out.gain.setTargetAtTime(0, t, 0.03);
        nodes.forEach((n) => n.stop(t + 0.2));
      },
    };
  }
  private noise() {
    if (!this.noiseBuf) {
      const b = this.ctx!.createBuffer(1, this.ctx!.sampleRate * 2, this.ctx!.sampleRate);
      const d = b.getChannelData(0);
      for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
      this.noiseBuf = b;
    }
    const n = this.ctx!.createBufferSource();
    n.buffer = this.noiseBuf;
    n.loop = true;
    return n;
  }
  /** NIBD-Pumpe beim Aufpumpen: Brummen 75,5 Hz mit Schwerpunkt 151 Hz (gemessen) */
  private startPump() {
    if (!this.ctx || !this.master) return null;
    const o = this.ctx.createOscillator();
    o.setPeriodicWave(this.wave([0.1, 1, 0.08, 0.18, 0.11, 0, 0.04, 0.04]));
    o.frequency.value = 75.5;
    const out = this.ctx.createGain();
    const fade = this.ctx.createGain(); // Ausblenden zum Ende des Aufpumpens
    o.connect(fade).connect(out);
    const l = this.loop([o], out, 0.12);
    return {
      stop: l.stop,
      /** ab 30 % des Zieldrucks immer leiser, am Ziel (Manschette wird abgelassen) fast still */
      level: (p: number) => {
        const x = Math.min(1, Math.max(0, (p - 0.3) / 0.7));
        fade.gain.setTargetAtTime(Math.max(0.03, (1 - x) ** 1.5), this.ctx!.currentTime, 0.1);
      },
    };
  }
  /** Drucker: breites Rauschen mit Schwerpunkten 500–800 Hz und 3,7 kHz, leicht schnarrend (gemessen) */
  private startPrinter() {
    if (!this.ctx || !this.master) return null;
    const n = this.noise();
    const lo = this.ctx.createBiquadFilter();
    lo.type = 'bandpass'; lo.frequency.value = 620; lo.Q.value = 0.8;
    const hi = this.ctx.createBiquadFilter();
    hi.type = 'bandpass'; hi.frequency.value = 3700; hi.Q.value = 1.2;
    const hg = this.ctx.createGain(); hg.gain.value = 0.4; // weniger Zischen
    // Schrittmotor: schnelles Schnarren durch Amplitudenmodulation
    const am = this.ctx.createGain(); am.gain.value = 0.75;
    const lfo = this.ctx.createOscillator(); lfo.type = 'square'; lfo.frequency.value = 129;
    const depth = this.ctx.createGain(); depth.gain.value = 0.15; // weniger Schnarren
    lfo.connect(depth).connect(am.gain);
    const out = this.ctx.createGain();
    n.connect(lo).connect(am);
    n.connect(hi).connect(hg).connect(am);
    am.connect(out);
    return this.loop([n, lfo], out, 0.025); // dezent im Hintergrund (Rückmeldungen: 0,16 und 0,06 zu laut)
  }
  /** Ladeton: 495 Hz, alle 100 ms +21,5 Hz, bis das Laden endet (gemessen) */
  private startCharge() {
    if (!this.ctx || !this.master) return;
    const o = this.ctx.createOscillator();
    const g = this.ctx.createGain();
    o.type = 'sine';
    const t0 = this.ctx.currentTime;
    for (let i = 0; i < 200; i++) o.frequency.setValueAtTime(495 + 21.5 * i, t0 + i * 0.1); // max. 20 s
    g.gain.setValueAtTime(0, t0);
    g.gain.linearRampToValueAtTime(0.16, t0 + 0.01);
    o.connect(g).connect(this.master);
    o.start(t0);
    o.stop(t0 + 20);
    this.charge = { o, g };
  }
  private stopCharge() {
    if (!this.charge || !this.ctx) return;
    const { o, g } = this.charge;
    const t0 = this.ctx.currentTime;
    g.gain.cancelScheduledValues(t0);
    g.gain.setTargetAtTime(0, t0, 0.008);
    o.stop(t0 + 0.06);
    this.charge = null;
  }
  /** Metronom-Klacken: kurzer Holzklang (Körper ~900 Hz) mit hellem Anschlag; bright = letzte 5 vor der Beatmung */
  private clack(bright: boolean) {
    if (!this.enabled || !this.ctx || !this.master) return;
    const t0 = this.ctx.currentTime;
    const o = this.ctx.createOscillator();
    const og = this.ctx.createGain();
    const f = bright ? 1350 : 900;
    o.frequency.setValueAtTime(f, t0);
    o.frequency.exponentialRampToValueAtTime(f * 0.7, t0 + 0.03);
    og.gain.setValueAtTime(0.28, t0);
    og.gain.setTargetAtTime(0, t0 + 0.001, 0.009);
    o.connect(og).connect(this.master);
    o.start(t0); o.stop(t0 + 0.08); this.track(o);
    const n = this.noise();
    const bp = this.ctx.createBiquadFilter();
    bp.type = 'bandpass'; bp.frequency.value = bright ? 4200 : 3000; bp.Q.value = 1.5;
    const ng = this.ctx.createGain();
    ng.gain.setValueAtTime(0.35, t0);
    ng.gain.setTargetAtTime(0, t0 + 0.0005, 0.003);
    n.connect(bp).connect(ng).connect(this.master);
    n.start(t0, Math.random()); n.stop(t0 + 0.03); this.track(n);
  }
  /** Drehrad-Raste: mechanischer Klick (dumpfer Körper + heller Anschlag, gemessen) */
  click() {
    if (!this.enabled || !this.ctx || !this.master) return;
    const t0 = this.ctx.currentTime;
    const o = this.ctx.createOscillator();
    const og = this.ctx.createGain();
    o.frequency.setValueAtTime(190, t0);
    o.frequency.exponentialRampToValueAtTime(120, t0 + 0.015);
    og.gain.setValueAtTime(0.06, t0); // dezent: Raste soll nur leise mitlaufen
    og.gain.setTargetAtTime(0, t0 + 0.001, 0.003);
    o.connect(og).connect(this.master);
    o.start(t0); o.stop(t0 + 0.04);
    const n = this.noise();
    const hp = this.ctx.createBiquadFilter();
    hp.type = 'highpass'; hp.frequency.value = 2500;
    const ng = this.ctx.createGain();
    ng.gain.setValueAtTime(0.04, t0);
    ng.gain.setTargetAtTime(0, t0 + 0.0005, 0.0008);
    n.connect(hp).connect(ng).connect(this.master);
    n.start(t0, Math.random()); n.stop(t0 + 0.02);
  }
  private startReady() {
    if (!this.ctx || !this.master) return;
    const o = this.ctx.createOscillator();
    const g = this.ctx.createGain();
    o.setPeriodicWave(this.wave([0.32, 1, 0.11])); // Bereitton: 1378 Hz mit starkem 2. Oberton (gemessen)
    o.frequency.value = 1378;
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
      case 'key': return this.tone(880, 0, 0.03, 0.14, 0.01); // Tastenton (gemessen: 880 Hz, ~38 ms hörbar)
      case 'qrs': return this.tone(c.pitch, 0, 0.145, 0.16, 0.02); // QRS/PT-Ton (gemessen: 162 ms hörbar)
      case 'alarm': {
        const pat = ALARM_PATTERN[c.prio];
        this.kill(this.alarmNodes); // nie zwei Alarmtonfolgen übereinander
        this.alarmNodes = [];
        let t = 0;
        pat.f.forEach((f, i) => {
          const o = this.tone(f, t, pat.ms[i] / 1000, pat.gain);
          if (o) this.alarmNodes.push(o);
          t += (pat.ms[i] + pat.gapAfter[i]) / 1000;
        });
        return;
      }
      case 'chargeStart': return; // Ladeton folgt dem Ladezustand (sync)
      case 'ready': if (!this.readyOsc) this.startReady(); return; // läuft bis sync() den Zustand „bereit“ nicht mehr sieht
      case 'shock':
        this.stopReady();
        return;
      case 'metro':
        // ANNAHME (im Video nicht hörbar)
        if (c.type === 'comp') return this.clack(false); // Kompression: Klacken (Takt 100/min, Defi.CPR.comp…)
        if (c.type === 'compHigh') return this.clack(true); // letzte 5 vor der Beatmung heller (GAN, Metronom)
        if (c.type === 'ventIn') return this.tone(600, 0, 0.5, 0.14, 0.08);
        return this.tone(450, 0, 0.5, 0.14, 0.08);
      case 'voice': return this.voice(c.text);
      case 'stopAll':
        this.kill([...this.live]); // geplante Alarmtöne, Metronom, Klicks
        this.alarmNodes = [];
        this.stopCharge();
        this.stopReady();
        this.pump?.stop(); this.pump = null;
        this.printer?.stop(); this.printer = null;
        this.stopVoice();
        return;
    }
  }

  /** Ansagen aus der Aufnahme des Geräts Mattsee (public/voice). Ohne Aufnahme: männliche Systemstimme. */
  private static readonly VOICE_FILES: Record<string, string> = {
    'Therapieelektroden lose.': 'elektroden-lose.wav',
    'Patienten nicht berühren. Herzrhythmus wird analysiert.': 'nicht-beruehren-analyse.wav',
    'Kein Schock empfohlen.': 'kein-schock.wav',
    'Drücke Analyse-Taste.': 'druecke-analyse-taste.wav',
    'HLW durchführen.': 'hlw.wav',
  };
  private voiceBuf = new Map<string, Promise<AudioBuffer | null>>();
  private voiceQueue: string[] = [];
  private voiceSrc: AudioBufferSourceNode | null = null;
  private voiceBusy = false;
  private loadVoice(file: string) {
    let p = this.voiceBuf.get(file);
    if (!p) {
      const ctx = this.ctx;
      p = ctx
        ? fetch(new URL(`voice/${file}`, document.baseURI)).then((r) => (r.ok ? r.arrayBuffer() : Promise.reject(r.status))).then((b) => ctx.decodeAudioData(b)).catch(() => null)
        : Promise.resolve(null);
      if (ctx) this.voiceBuf.set(file, p);
    }
    return p;
  }
  /** Ansagen nacheinander abspielen (z. B. „Kein Schock empfohlen.“ → „HLW durchführen.“) */
  private voice(text: string) {
    this.voiceQueue.push(text);
    if (!this.voiceBusy) void this.nextVoice();
  }
  /** zählt stopVoice() mit: eine Ansage, deren Aufnahme noch lud, als gestoppt wurde, wird verworfen */
  private voiceGen = 0;
  private async nextVoice() {
    const text = this.voiceQueue.shift();
    if (text === undefined) { this.voiceBusy = false; return; }
    this.voiceBusy = true;
    const gen = this.voiceGen;
    const file = AudioEngine.VOICE_FILES[text];
    const buf = file && this.ctx && this.master ? await this.loadVoice(file) : null;
    if (gen !== this.voiceGen) return; // während des Ladens ausgeschaltet/gestoppt: nicht mehr ansagen
    if (!buf || !this.ctx || !this.master) {
      // Systemstimme: erst nach dem Ende der Ansage weiter, sonst bricht die nächste sie ab
      this.say(text, () => { if (gen === this.voiceGen) void this.nextVoice(); });
      return;
    }
    const src = this.ctx.createBufferSource();
    const g = this.ctx.createGain(); g.gain.value = 1.0;
    src.buffer = buf;
    src.connect(g).connect(this.master);
    src.onended = () => { if (this.voiceSrc === src) this.voiceSrc = null; void this.nextVoice(); };
    this.voiceSrc = src;
    src.start();
  }
  private stopVoice() {
    this.voiceGen++;
    this.voiceQueue = [];
    const src = this.voiceSrc; this.voiceSrc = null;
    if (src) { src.onended = null; try { src.stop(); } catch { /* schon beendet */ } }
    this.voiceBusy = false;
    if ('speechSynthesis' in window) speechSynthesis.cancel();
  }

  /** Sprachansage mit männlicher Stimme wie in der Aufnahme (Gerät Mattsee). Die Web Speech API kennt kein
   *  Geschlecht, daher Auswahl über bekannte Namen männlicher deutscher Systemstimmen (Windows/Edge, macOS/iOS, Android). */
  private static readonly MALE_DE = /\b(conrad|killian|florian|stefan|jonas|karsten|markus|yannick|viktor|helmut|martin|ralf|hans|klaus|male|männlich)\b/i;
  private static readonly FEMALE_DE = /\b(anna|petra|helena|hedda|katja|amala|seraphina|ingrid|elke|leni|google deutsch|female|weiblich)\b/i;
  private pickVoice(): { voice: SpeechSynthesisVoice | null; male: boolean } {
    const de = speechSynthesis.getVoices().filter((v) => v.lang.toLowerCase().startsWith('de'));
    const male = de.filter((v) => AudioEngine.MALE_DE.test(v.name.replace(/[-_]/g, ' ')) && !AudioEngine.FEMALE_DE.test(v.name));
    // natürliche (Online-/Neural-)Stimmen bevorzugen, dann de-DE vor de-AT/de-CH
    const rank = (v: SpeechSynthesisVoice) => (/natural|online|neural|premium|enhanced/i.test(v.name) ? 0 : 2) + (v.lang === 'de-DE' ? 0 : 1);
    male.sort((a, b) => rank(a) - rank(b));
    if (male[0]) return { voice: male[0], male: true };
    return { voice: de.find((v) => !AudioEngine.FEMALE_DE.test(v.name)) ?? de[0] ?? null, male: false };
  }
  /** done: nach dem Ende der Ansage (auch bei Fehler; Sicherheitszeit, falls der Browser kein Ende meldet) */
  private say(text: string, done: () => void) {
    if (!('speechSynthesis' in window)) return done();
    const u = new SpeechSynthesisUtterance(text);
    u.lang = 'de-DE';
    u.rate = 1.0;
    const { voice, male } = this.pickVoice();
    if (voice) u.voice = voice;
    u.pitch = male ? 0.9 : 0.5; // keine männliche Stimme installiert: vorhandene Stimme deutlich tiefer
    let fired = false;
    const fin = () => { if (!fired) { fired = true; done(); } };
    u.onend = fin;
    u.onerror = fin;
    setTimeout(fin, 2000 + text.length * 120);
    speechSynthesis.cancel();
    speechSynthesis.speak(u);
  }
}
