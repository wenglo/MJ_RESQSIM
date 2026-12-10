/**
 * Physiological + Waveform Engine (Komponenten D/E).
 *
 * Trennung (Masterprompt §13): Hier entsteht der „wahre“ Patientenzustand und die daraus folgenden
 * Signale. Was das Gerät davon anzeigt (Sensoren, Mittelung, Fehler), entscheidet monitor.ts.
 *
 * Signale sind reine Funktionen der Zeit über einer vorausberechneten Schlagliste. Damit sind sie
 * unabhängig von der Bildrate und deterministisch (Seed-RNG).
 *
 * ⚠ Die Morphologien sind physiologisch plausible Modelle, aber noch NICHT fachlich abgenommen
 * (VALIDATION_MATRIX PHY-001…004). Für das Training werden die Rhythmen von RS/NFS/Arzt freigegeben.
 */

export type RhythmId =
  | 'SR' | 'SB' | 'ST' | 'AF' | 'AFL' | 'SVT' | 'AVB1' | 'AVB2W' | 'AVB2M' | 'AVB3'
  | 'IVR' | 'VT' | 'VF' | 'ASY';

export interface RhythmDef {
  id: RhythmId;
  label: string;
  defaultHr: number;
  /** Ventrikulärer Ursprung (breite Komplexe) */
  ventricular: boolean;
  /** organisierte elektrische Aktivität (für PEA relevant) */
  organized: boolean;
}

export const RHYTHMS: RhythmDef[] = [
  { id: 'SR', label: 'Sinusrhythmus', defaultHr: 72, ventricular: false, organized: true },
  { id: 'SB', label: 'Sinusbradykardie', defaultHr: 45, ventricular: false, organized: true },
  { id: 'ST', label: 'Sinustachykardie', defaultHr: 125, ventricular: false, organized: true },
  { id: 'AF', label: 'Vorhofflimmern', defaultHr: 110, ventricular: false, organized: true },
  { id: 'AFL', label: 'Vorhofflattern 2:1', defaultHr: 150, ventricular: false, organized: true },
  { id: 'SVT', label: 'Supraventrikuläre Tachykardie', defaultHr: 190, ventricular: false, organized: true },
  { id: 'AVB1', label: 'AV-Block I°', defaultHr: 70, ventricular: false, organized: true },
  { id: 'AVB2W', label: 'AV-Block II° Wenckebach', defaultHr: 65, ventricular: false, organized: true },
  { id: 'AVB2M', label: 'AV-Block II° Mobitz (2:1)', defaultHr: 40, ventricular: false, organized: true },
  { id: 'AVB3', label: 'AV-Block III° (Kammerersatz)', defaultHr: 35, ventricular: true, organized: true },
  { id: 'IVR', label: 'Idioventrikulärer Rhythmus', defaultHr: 35, ventricular: true, organized: true },
  { id: 'VT', label: 'Ventrikuläre Tachykardie', defaultHr: 200, ventricular: true, organized: true },
  { id: 'VF', label: 'Kammerflimmern', defaultHr: 0, ventricular: true, organized: false },
  { id: 'ASY', label: 'Asystolie', defaultHr: 0, ventricular: false, organized: false },
];
export const rhythmDef = (id: RhythmId) => RHYTHMS.find((r) => r.id === id)!;

/** „Wahrer“ Patientenzustand (vom Szenario / Instruktor gesetzt). */
export interface PatientState {
  rhythm: RhythmId;
  /** Kammerfrequenz-Ziel (bei VF/ASY ohne Bedeutung) */
  hr: number;
  /** effektive Auswurfleistung. false bei organisiertem Rhythmus = PEA */
  pulse: boolean;
  /** VF-Amplitude in mV (grob > 0,2; fein < 0,14 – GAN Anhang H) */
  vfAmplitudeMv: number;
  /** ventrikuläre Extrasystolen pro Minute */
  pvcPerMin: number;
  /** ST-Hebung in mV (inferiore Ableitungen II, III, aVF) */
  stElevationMv: number;
  spo2: number;
  perfusionIndex: number;
  etco2: number;
  rr: number;
  sys: number;
  dia: number;
  temp1: number;
  temp2: number;
  /** Artefakte 0..1 */
  muscleArtifact: number;
  motionArtifact: number;
  /** laufende Thoraxkompressionen (CPR-Artefakt) */
  cpr: boolean;
  cprRate: number;
  /** Schwellwert für elektrische Capture bei transkutaner Stimulation (mA) */
  pacingThresholdMa: number;
  /** Folgt der elektrischen Capture eine mechanische (tastbarer Puls)? */
  pacingMechanicalCapture: boolean;
  /** Implantierter Schrittmacher (Spikes in den Ableitungen) */
  implantedPacer: boolean;
}

export const DEFAULT_PATIENT: PatientState = {
  rhythm: 'SR', hr: 72, pulse: true, vfAmplitudeMv: 0.5, pvcPerMin: 0, stElevationMv: 0,
  spo2: 97, perfusionIndex: 3.5, etco2: 38, rr: 14, sys: 128, dia: 82, temp1: 36.8, temp2: 36.6,
  muscleArtifact: 0, motionArtifact: 0, cpr: false, cprRate: 110,
  pacingThresholdMa: 60, pacingMechanicalCapture: true, implantedPacer: false,
};

// ───────────── Ableitungen ─────────────
export const LIMB_LEADS = ['I', 'II', 'III', 'aVR', 'aVL', 'aVF', '-aVR'] as const;
export const CHEST_LEADS = ['V1', 'V2', 'V3', 'V4', 'V5', 'V6'] as const;
export type Lead = (typeof LIMB_LEADS)[number] | (typeof CHEST_LEADS)[number] | 'DE';
export const ALL_LEADS: Lead[] = [...LIMB_LEADS, ...CHEST_LEADS, 'DE'];

const LEAD_ANGLE: Record<string, number> = { I: 0, II: 60, III: 120, aVF: 90, aVL: -30, aVR: -150, '-aVR': 30 };
/** R/S-Progression der Brustwandableitungen (relativ), normale Erregung */
const CHEST_RS: Record<string, [number, number]> = {
  V1: [0.2, -0.9], V2: [0.4, -1.2], V3: [0.75, -0.8], V4: [1.15, -0.45], V5: [1.25, -0.25], V6: [1.05, -0.1],
};

interface Proj { p: number; qrs: number; s: number; t: number; st: number }
/** Projektion der Erregungsvektoren auf eine Ableitung. axis = elektrische Herzachse in Grad. */
function projection(lead: Lead, axis: number, ventricular: boolean, stMv: number): Proj {
  const cosd = (a: number) => Math.cos((a * Math.PI) / 180);
  if (lead === 'DE') {
    // Pads apikal/sternal ≈ Ableitung II, leicht gedämpft
    const pr = projection('II', axis, ventricular, 0);
    return { p: pr.p * 0.8, qrs: pr.qrs * 0.9, s: pr.s * 0.9, t: pr.t * 0.85, st: 0 };
  }
  if (lead in CHEST_RS) {
    const [r, s] = CHEST_RS[lead];
    const i = Number(lead.slice(1));
    if (ventricular) return { p: 0, qrs: i <= 2 ? -0.4 : 0.9, s: i <= 2 ? -0.9 : -0.2, t: i <= 2 ? 0.4 : -0.4, st: 0 };
    return { p: 0.12, qrs: r, s, t: i === 1 ? -0.05 : 0.25, st: i >= 2 && i <= 4 ? stMv * 0.6 : 0 };
  }
  const ang = LEAD_ANGLE[lead];
  const a = cosd(ang - axis);
  const inferior = lead === 'II' || lead === 'III' || lead === 'aVF';
  const reciprocal = lead === 'aVL' || lead === 'I';
  const st = inferior ? stMv : reciprocal ? -stMv * 0.5 : 0;
  // R in II ≈ 1,15 mV (Rückmeldung: Kurven zu niedrig); mehr passt bei mittiger Nulllinie nicht in die Zeile (± 1,25 mV)
  return { p: cosd(ang - 50) * 0.17, qrs: a * 1.1, s: -0.18 * Math.abs(a), t: cosd(ang - 40) * 0.35, st };
}

// ───────────── Schläge ─────────────
export type BeatKind = 'N' | 'V' | 'Paced' | 'Pblocked';
export interface Beat {
  /** Zeitpunkt der R-Zacke (bzw. der P-Welle bei blockiertem Schlag), Sekunden */
  t: number;
  kind: BeatKind;
  /** P-Welle vorhanden? Zeitabstand P→R in s */
  pr: number | null;
  /** führt zu Auswurf (Pleth/Puls)? */
  perfusing: boolean;
  /** Schrittmacherspike zur Zeit t (extern) */
  spike?: boolean;
}

/** einfacher deterministischer Zufallsgenerator (mulberry32) */
export function rng(seed: number) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const gauss = (x: number, mu: number, sd: number) => Math.exp(-((x - mu) ** 2) / (2 * sd * sd));

export class Physiology {
  state: PatientState = { ...DEFAULT_PATIENT };
  private beats: Beat[] = [];
  private spikes: number[] = [];
  private generatedUntil = 0;
  private rand = rng(4711);
  private wenck = 0;
  private lastP = 0;
  /** externe Stimulation: aktuelle Pulse (Zeit), vom Gerät gemeldet */
  private pacing: { active: boolean; rate: number; ma: number; demand: boolean } = { active: false, rate: 70, ma: 0, demand: true };
  private nextPace = 0;

  set(partial: Partial<PatientState>, t: number) {
    const rhythmChanged = partial.rhythm && partial.rhythm !== this.state.rhythm;
    this.state = { ...this.state, ...partial };
    if (rhythmChanged && partial.hr === undefined) this.state.hr = rhythmDef(this.state.rhythm).defaultHr;
    // zukünftige Schläge verwerfen, damit Änderungen sofort greifen
    this.beats = this.beats.filter((b) => b.t <= t);
    this.generatedUntil = Math.max(t, this.beats.length ? this.beats[this.beats.length - 1].t : t);
  }

  setPacing(p: { active: boolean; rate: number; ma: number; demand: boolean }, t: number) {
    const was = this.pacing.active && this.pacing.ma > 0;
    this.pacing = p;
    if (p.active && p.ma > 0 && !was) this.nextPace = t + 0.05;
    this.beats = this.beats.filter((b) => b.t <= t);
    this.spikes = this.spikes.filter((s) => s <= t);
    this.generatedUntil = Math.max(t, this.beats.length ? this.beats[this.beats.length - 1].t : t);
  }

  /** Elektrische Capture laut Zustand (kein Signal-Analyseverfahren, sondern Szenario-Parameter). */
  capture() {
    return this.pacing.active && this.pacing.ma >= this.state.pacingThresholdMa;
  }

  /** Schlagliste bis t+horizon erzeugen. */
  advance(t: number, horizon = 3) {
    const until = t + horizon;
    let guard = 0;
    while (this.generatedUntil < until && guard++ < 500) this.generateNext();
    // alte Schläge verwerfen (Speicher)
    const cut = t - 12;
    if (this.beats.length > 64 && this.beats[0].t < cut) this.beats = this.beats.filter((b) => b.t >= cut);
    if (this.spikes.length > 64) this.spikes = this.spikes.filter((s) => s >= cut);
  }

  private push(b: Beat) {
    this.beats.push(b);
    this.generatedUntil = Math.max(this.generatedUntil, b.t);
  }

  private generateNext() {
    const s = this.state;
    const R = this.rand;
    const def = rhythmDef(s.rhythm);
    const prev = this.generatedUntil;
    const pulseOk = s.pulse;

    // ── externe Stimulation ─────────
    if (this.pacing.active && this.pacing.ma > 0) {
      const interval = 60 / Math.max(30, this.pacing.rate);
      const intrinsicRate = def.organized ? s.hr : 0;
      const t = Math.max(this.nextPace, prev + 0.05);
      // DEMAND: nur stimulieren, wenn Eigenfrequenz unter Stimulationsfrequenz (GAN S. 88)
      const inhibit = this.pacing.demand && intrinsicRate >= this.pacing.rate;
      if (!inhibit) {
        this.spikes.push(t);
        this.nextPace = t + interval;
        if (this.capture()) {
          this.push({ t: t + 0.04, kind: 'Paced', pr: null, perfusing: s.pacingMechanicalCapture, spike: true });
        } else {
          // keine Capture: Spike ohne Antwort, Eigenrhythmus läuft weiter
          this.generatedUntil = t;
          if (def.organized && intrinsicRate > 0) this.intrinsic(prev, def, pulseOk, R);
        }
        return;
      }
    }
    this.intrinsic(prev, def, pulseOk, R);
  }

  private intrinsic(prev: number, def: RhythmDef, pulseOk: boolean, R: () => number) {
    const s = this.state;
    if (!def.organized) {
      // VF/Asystolie: kontinuierliches Signal, Schlagliste nur als Zeitraster
      this.generatedUntil = prev + 0.5;
      return;
    }
    const hr = Math.max(10, s.hr);
    let rr = 60 / hr;
    switch (s.rhythm) {
      case 'SR': case 'SB': case 'ST': case 'AVB1':
        rr *= 1 + (R() - 0.5) * 0.04; // leichte Sinusarrhythmie
        break;
      case 'AF':
        rr *= 0.6 + R() * 0.8; // absolute Arrhythmie
        break;
    }
    let t = prev + rr;
    // ventrikuläre Extrasystole statt Normalschlag
    if (s.pvcPerMin > 0 && !def.ventricular && R() < (s.pvcPerMin / Math.max(hr, 1))) {
      const pvcT = prev + rr * 0.62;
      this.push({ t: pvcT, kind: 'V', pr: null, perfusing: pulseOk && R() > 0.3 });
      this.generatedUntil = prev + rr * 2; // kompensatorische Pause
      this.push({ t: prev + rr * 2, kind: 'N', pr: 0.16, perfusing: pulseOk });
      return;
    }
    switch (s.rhythm) {
      case 'AVB1':
        this.push({ t, kind: 'N', pr: 0.3, perfusing: pulseOk });
        return;
      case 'AVB2W': {
        // PR verlängert sich, bis ein P blockiert wird (4:3)
        const pr = [0.18, 0.27, 0.34][this.wenck] ?? 0.18;
        if (this.wenck === 3) {
          this.push({ t, kind: 'Pblocked', pr: null, perfusing: false });
          this.wenck = 0;
        } else {
          this.push({ t, kind: 'N', pr, perfusing: pulseOk });
          this.wenck++;
        }
        return;
      }
      case 'AVB2M': {
        // 2:1-Überleitung: Vorhoffrequenz = 2 × Kammerfrequenz
        const half = rr / 2;
        this.push({ t: prev + half, kind: 'Pblocked', pr: null, perfusing: false });
        this.push({ t, kind: 'N', pr: 0.18, perfusing: pulseOk });
        return;
      }
      case 'AVB3': {
        // dissoziierte P-Wellen mit eigener Frequenz (80/min) + Kammerersatzrhythmus
        const pInt = 0.75;
        if (!this.lastP) this.lastP = prev;
        while (this.lastP + pInt < t) {
          this.lastP += pInt;
          this.push({ t: this.lastP, kind: 'Pblocked', pr: null, perfusing: false });
        }
        this.push({ t, kind: 'V', pr: null, perfusing: pulseOk });
        return;
      }
      default:
        this.push({ t, kind: def.ventricular ? 'V' : 'N', pr: def.ventricular || ['AF', 'AFL', 'SVT'].includes(s.rhythm) ? null : 0.16, perfusing: pulseOk });
    }
  }

  beatsBetween(a: number, b: number): Beat[] {
    return this.beats.filter((x) => x.t >= a && x.t < b);
  }
  spikesBetween(a: number, b: number): number[] {
    return this.spikes.filter((x) => x >= a && x < b);
  }

  // ───────────── Signale ─────────────
  /** EKG in mV für eine Ableitung zur Zeit t (s). Ohne Filter-/Elektrodenlogik (macht monitor.ts). */
  ecg(lead: Lead, t: number): number {
    const s = this.state;
    const def = rhythmDef(s.rhythm);
    let v = 0;
    if (s.rhythm === 'VF') {
      const a = s.vfAmplitudeMv;
      const gain = lead === 'DE' || lead === 'II' ? 1 : lead.startsWith('V') ? 0.8 : 0.7;
      v += gain * a * (0.6 * Math.sin(2 * Math.PI * 4.8 * t + Math.sin(t * 0.7) * 2) + 0.35 * Math.sin(2 * Math.PI * 6.3 * t + 1.3) + 0.25 * Math.sin(2 * Math.PI * 3.1 * t + Math.sin(t * 1.3))) * (0.75 + 0.25 * Math.sin(t * 0.9));
    } else if (s.rhythm === 'AF') {
      v += 0.05 * (Math.sin(2 * Math.PI * 6.1 * t) + 0.6 * Math.sin(2 * Math.PI * 7.7 * t + 1)) * (lead === 'V1' ? 1.5 : 1);
    } else if (s.rhythm === 'AFL') {
      // Sägezahn-Flatterwellen 300/min, negativ in II/III/aVF
      const ph = (t * 5) % 1;
      const saw = (ph < 0.8 ? -ph / 0.8 : (ph - 0.8) / 0.2 - 1) + 0.5;
      const inferior = lead === 'II' || lead === 'III' || lead === 'aVF' || lead === 'DE';
      v += saw * 0.15 * (inferior ? 1 : 0.4);
    }
    const near = this.beatsBetween(t - 1.2, t + 0.6);
    for (const b of near) v += this.beatShape(b, lead, t - b.t, def);
    for (const sp of this.spikesBetween(t - 0.05, t + 0.05)) {
      // Schrittmacherspike: in DE nicht darstellbar (GAN S. 85)
      if (lead !== 'DE' && Math.abs(t - sp) < 0.004) v += 1.6;
    }
    if (s.cpr) v += 1.2 * Math.sin(2 * Math.PI * (s.cprRate / 60) * t) * (lead === 'DE' ? 1 : 0.6);
    if (s.muscleArtifact > 0) v += s.muscleArtifact * 0.12 * (Math.sin(t * 331) * Math.sin(t * 97.3) + Math.sin(t * 211.7) * 0.6);
    if (s.motionArtifact > 0) v += s.motionArtifact * 0.6 * Math.sin(t * 1.7) * Math.sin(t * 0.43);
    return v;
  }

  private beatShape(b: Beat, lead: Lead, x: number, def: RhythmDef): number {
    const s = this.state;
    const axisN = 60;
    if (b.kind === 'Pblocked') {
      return projection(lead, axisN, false, 0).p * gauss(x, 0, 0.022);
    }
    if (b.kind === 'V' || b.kind === 'Paced') {
      // breiter Komplex (≈ 160 ms), diskordante T-Welle
      const pr = projection(lead, b.kind === 'Paced' ? -60 : -30, true, 0);
      const fast = s.rhythm === 'VT' ? 0.75 : 1;
      return (
        pr.qrs * 1.2 * gauss(x, 0, 0.035 * fast) +
        pr.s * 0.8 * gauss(x, 0.06 * fast, 0.035 * fast) +
        pr.t * 0.9 * gauss(x, 0.28 * fast, 0.07 * fast)
      );
    }
    const pr = projection(lead, axisN, false, s.stElevationMv);
    const rr = 60 / Math.max(s.hr, 30);
    const tPos = Math.min(0.32, 0.18 + 0.08 * rr);
    let v =
      -0.08 * Math.abs(pr.qrs) * gauss(x, -0.022, 0.008) +
      pr.qrs * 1.05 * gauss(x, 0, 0.0095) +
      (pr.s - 0.05) * gauss(x, 0.022, 0.009) +
      pr.t * gauss(x, tPos, 0.045);
    if (pr.st) v += pr.st * (x > 0.04 && x < tPos ? 1 : gauss(x, tPos, 0.05));
    if (b.pr && !['AF', 'AFL', 'SVT'].includes(s.rhythm)) v += pr.p * gauss(x, -b.pr, 0.022);
    return v;
  }

  /** Plethysmogramm, 0..1 normiert, × Perfusion. Pulswelle ca. 250 ms nach R. */
  pleth(t: number): number {
    const s = this.state;
    let v = 0;
    for (const b of this.beatsBetween(t - 1.5, t + 0.1)) {
      if (!b.perfusing) continue;
      // schneller Anstieg, langsamer Abfall mit flacher dikroter Schulter (vgl. GAN S. 51)
      const x = t - b.t - 0.18;
      if (x < -0.1 || x > 1.4) continue;
      const rise = x < 0.13 ? 0.5 - 0.5 * Math.cos((Math.max(0, x) / 0.13) * Math.PI) : 1;
      const fall = x < 0.13 ? 1 : Math.exp(-(x - 0.13) / 0.42) + 0.06 * gauss(x, 0.38, 0.05);
      v += x < 0 ? 0 : rise * fall;
    }
    if (s.cpr) v += 0.5 * (0.5 + 0.5 * Math.sin(2 * Math.PI * (s.cprRate / 60) * t));
    if (s.motionArtifact > 0) v += s.motionArtifact * 0.5 * Math.sin(t * 2.3);
    return v;
  }

  /** Arterieller Druck (IBD) in mmHg */
  art(t: number): number {
    const s = this.state;
    const pulse = this.pleth(t);
    if (!s.pulse && !s.cpr) return 0;
    return s.dia + (s.sys - s.dia) * Math.min(1.1, pulse);
  }

  /** Kapnogramm in mmHg */
  co2(t: number): number {
    const s = this.state;
    if (s.rr <= 0) return 0;
    const period = 60 / s.rr;
    const x = (t % period) / period;
    const e = s.etco2;
    if (x < 0.42) return 0;
    if (x < 0.48) return e * 0.85 * ((x - 0.42) / 0.06);
    if (x < 0.86) return e * (0.85 + 0.15 * ((x - 0.48) / 0.38));
    if (x < 0.9) return e * (1 - (x - 0.86) / 0.04);
    return 0;
  }

  /** Mittlere Kammerfrequenz der letzten n Sekunden (für Detektion durch das Gerät). */
  /** Auswurf vorhanden? (Puls nur bei organisiertem Rhythmus; sonst nur durch CPR) */
  perfusing(): boolean {
    return rhythmDef(this.state.rhythm).organized && this.state.pulse;
  }

  detectedRate(t: number, windowS = 8, perfusingOnly = false): number | null {
    const s = this.state;
    if (perfusingOnly && !rhythmDef(s.rhythm).organized) return 0;
    if (s.rhythm === 'VF') return Math.round(4.8 * 60 * 0.85); // Flimmerwellen-Zählung
    const bs = this.beatsBetween(t - windowS, t).filter((b) => b.kind !== 'Pblocked' && (!perfusingOnly || b.perfusing));
    if (bs.length < 2) return bs.length === 0 ? 0 : null;
    const span = bs[bs.length - 1].t - bs[0].t;
    return span > 0 ? Math.round(((bs.length - 1) / span) * 60) : null;
  }

  /** Letzte R-Zacke im Zeitfenster (für QRS-Ton/Herzsymbol/QRS-Marke). */
  lastQrs(t: number): Beat | null {
    const bs = this.beatsBetween(t - 2, t).filter((b) => b.kind !== 'Pblocked');
    return bs.length ? bs[bs.length - 1] : null;
  }

  /** AED-Bewertung auf Modellbasis: schockbar = VF (> 0,14 mV) oder VT > 180/min (GAN Anhang H). */
  shockable(): boolean {
    const s = this.state;
    if (s.rhythm === 'VF') return s.vfAmplitudeMv > 0.14;
    if (s.rhythm === 'VT') return s.hr > 180;
    return false;
  }
}
