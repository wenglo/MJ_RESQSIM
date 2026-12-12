/**
 * Störsignale (Artefakte) des EKG.
 *
 * Physikalisches Modell: Störungen entstehen an den einzelnen ELEKTRODEN (Muskelpotentiale unter der Elektrode,
 * Kabel- und Hautbewegung, schlechter Hautkontakt, Netzeinstreuung). Jede Ableitung ist dieselbe Linearkombination
 * der Elektrodenpotentiale wie das Nutzsignal (Einthoven, Goldberger, Wilson). Dadurch sind die Artefakte über die
 * Ableitungen hinweg widerspruchsfrei: Eine schlecht klebende R-Elektrode stört I, II, aVR, aVL, aVF und V1–V6,
 * nicht aber III (GAN Tab. 11-6: „Nur eine einzelne EKG-Kurve wird angezeigt … rote/gelbe Elektrode“).
 *
 * Frequenzgang: Muskelzittern (EMG, überwiegend 20–250 Hz) und 50-Hz-Brumm werden vom Monitoring-Tiefpass
 * (25/40/150 Hz) bzw. 20-Hz-Filter stark gedämpft; in der Diagnosebandbreite (R-EKG, 150 Hz) sind sie voll sichtbar.
 * Der Netzfilter (Notch, 50 oder 60 Hz, GAN S. 176) unterdrückt Brumm nur bei passend eingestellter Netzfrequenz.
 *
 * Amplituden (Anhaltswerte aus der Literatur, mV am Elektrodenpaar): EMG bei Kältezittern 0,1–0,5 mV in voller
 * Bandbreite; Bewegungsartefakte bis mehrere mV; CPR-Artefakt in den Therapieelektroden 1–3 mV
 * (Langhelle et al., Resuscitation 2002; Fitzgibbon et al., J Electrocardiol 2002).
 */
import type { Lead } from './physio';

export const ELECTRODES = ['R', 'L', 'F', 'N', 'V1', 'V2', 'V3', 'V4', 'V5', 'V6'] as const;
export type Electrode = (typeof ELECTRODES)[number];
/** Elektroden des 4-poligen Monitoringkabels (IEC: rot, gelb, grün, schwarz) */
export const LIMB_ELECTRODES: Electrode[] = ['R', 'L', 'F', 'N'];

const W3 = 1 / 3;
/** Ableitung = Σ Gewicht · Elektrodenpotential */
const WEIGHTS: Record<Exclude<Lead, 'DE'>, Partial<Record<Electrode, number>>> = {
  I: { L: 1, R: -1 },
  II: { F: 1, R: -1 },
  III: { F: 1, L: -1 },
  aVR: { R: 1, L: -0.5, F: -0.5 },
  '-aVR': { R: -1, L: 0.5, F: 0.5 },
  aVL: { L: 1, R: -0.5, F: -0.5 },
  aVF: { F: 1, R: -0.5, L: -0.5 },
  V1: { V1: 1, R: -W3, L: -W3, F: -W3 },
  V2: { V2: 1, R: -W3, L: -W3, F: -W3 },
  V3: { V3: 1, R: -W3, L: -W3, F: -W3 },
  V4: { V4: 1, R: -W3, L: -W3, F: -W3 },
  V5: { V5: 1, R: -W3, L: -W3, F: -W3 },
  V6: { V6: 1, R: -W3, L: -W3, F: -W3 },
};

/** Elektroden, die eine Ableitung braucht (N als Bezugselektrode für alle Ableitungen des EKG-Kabels) */
export function leadElectrodes(lead: Lead): Electrode[] {
  if (lead === 'DE') return [];
  return [...(Object.keys(WEIGHTS[lead]) as Electrode[]), 'N'];
}

// ───────────── deterministisches Rauschen ─────────────
/** ganzzahliger Hash → −1…1 */
function h(i: number, seed: number): number {
  let x = Math.imul((i | 0) ^ Math.imul(seed | 0, 0x27d4eb2d), 0x9e3779b1);
  x ^= x >>> 15; x = Math.imul(x, 0x85ebca77);
  x ^= x >>> 13; x = Math.imul(x, 0xc2b2ae3d);
  x ^= x >>> 16;
  return ((x >>> 0) / 4294967296) * 2 - 1;
}
/** glattes Wertrauschen, `rate` Stützstellen pro Sekunde, −1…1 */
export function vnoise(t: number, rate: number, seed: number): number {
  const x = t * rate;
  const i = Math.floor(x);
  const f = x - i;
  const u = f * f * (3 - 2 * f);
  return h(i, seed) * (1 - u) + h(i + 1, seed) * u;
}
/** Einzelne Störimpulse (Stöße, Kabelzug): Slot-Raster, Wahrscheinlichkeit p je Slot, schneller Anstieg, exp. Abfall */
function bumps(t: number, slot: number, p: number, seed: number, rise: number, decay: number): number {
  let v = 0;
  const k0 = Math.floor(t / slot);
  for (let k = k0 - Math.ceil((decay * 5) / slot); k <= k0; k++) {
    if ((h(k, seed) + 1) / 2 >= p) continue;
    const t0 = k * slot + ((h(k, seed + 1) + 1) / 2) * slot;
    const x = t - t0;
    if (x < 0) continue;
    const amp = h(k, seed + 2);
    v += amp * (x < rise ? x / rise : Math.exp(-(x - rise) / decay));
  }
  return v;
}

const SEED: Record<Electrode, number> = { R: 11, L: 23, F: 37, N: 41, V1: 53, V2: 67, V3: 71, V4: 83, V5: 97, V6: 101 };
/** Muskelmasse unter der Elektrode (Arme/Schultern stärker als Thorax) */
const EMG_GAIN: Record<Electrode, number> = { R: 0.22, L: 0.22, F: 0.16, N: 0.14, V1: 0.07, V2: 0.07, V3: 0.08, V4: 0.08, V5: 0.1, V6: 0.11 };
/** Bewegung des Thorax unter Kompression je Elektrode (Vorzeichen = Lage zur Druckstelle) */
const CPR_GAIN: Record<Electrode, number> = { R: 0.55, L: -0.35, F: 0.8, N: 0, V1: 1, V2: 1.1, V3: 1.2, V4: 1, V5: 0.7, V6: 0.5 };

export interface ArtifactInput {
  /** Muskelzittern 0..1 (Kältezittern, Anspannung, Krampfanfall) */
  muscle: number;
  /** Bewegung / Transport 0..1 */
  motion: number;
  /** laufende Thoraxkompressionen */
  cpr: boolean;
  cprRate: number;
  /** obere Grenzfrequenz der Anzeige in Hz (Monitoring 20/25/40, Diagnose 150) */
  bandwidthHz: number;
  /** Elektroden mit schlechtem Hautkontakt */
  poor: readonly string[];
  /** Netzfilter passt zur Netzfrequenz (50 Hz in Europa) */
  notchOk: boolean;
}

/** Amplitudenfaktor breitbandiger Störungen (EMG) nach Tiefpass: Rauschleistung ∝ Bandbreite oberhalb ≈ 12 Hz */
const emgBand = (bw: number) => Math.sqrt(Math.min(1, Math.max(0.04, (bw - 12) / 138)));
/** Dämpfung eines Sinus der Frequenz f durch Butterworth-Tiefpass 2. Ordnung */
const lp2 = (f: number, bw: number) => 1 / Math.sqrt(1 + (f / bw) ** 4);

/** Thoraxkompression: Druckphase (≈ 50 %) als Halbwelle, Entlastung mit leichtem Unterschwinger; Amplitude schwankt
 *  von Kompression zu Kompression (verschiedene Helfer-Kraft) – mittelwertfrei. */
/** Kompression 0..1 (Halbsinus, 50 % Tastgrad, vollständige Entlastung), Stärke je Kompression 0,85–1 – gemeinsame
 *  Grundlage für Tiefenkurve, Druck- und Plethschwankungen, damit alle Kurven synchron laufen */
export function cprCompression(t: number, ratePerMin: number): number {
  const f = (t * ratePerMin) / 60 % 1;
  return f < 0.5 ? cprStrength(t, ratePerMin) * Math.sin((Math.PI * f) / 0.5) : 0;
}
/** Stärke der laufenden Kompression 0,7–1,0 (wie in cprWave) */
export function cprStrength(t: number, ratePerMin: number): number {
  return 0.85 + 0.15 * h(Math.floor((t * ratePerMin) / 60), 7);
}
export function cprWave(t: number, ratePerMin: number): number {
  const ph = (t * ratePerMin) / 60;
  const k = Math.floor(ph);
  const f = ph - k;
  const a = 0.85 + 0.15 * h(k, 7);
  const v = f < 0.5 ? Math.sin((Math.PI * f) / 0.5) : -0.28 * Math.sin((Math.PI * (f - 0.5)) / 0.5);
  return a * (v - 0.229);
}

function electrode(e: Electrode, t: number, a: ArtifactInput): number {
  const s = SEED[e];
  let v = 0;
  if (a.muscle > 0) {
    // Muskelzittern: Bursts (Hüllkurve 0,5–2 Hz) aus breitbandigem Rauschen; Stützstellen 2× Grenzfrequenz
    const env = 0.55 + 0.45 * vnoise(t, 1.3, s + 5);
    const bw = Math.min(150, a.bandwidthHz);
    v += a.muscle * EMG_GAIN[e] * emgBand(a.bandwidthHz) * env * 1.7 * vnoise(t, 2 * bw, s + 6);
  }
  if (a.motion > 0) {
    // Kabel-/Hautbewegung: Grundlinienschwankung 0,3–3 Hz und einzelne Stöße (Fahrzeug, Umlagern)
    // Stöße wirken auf alle Kabel gleichzeitig, aber je Elektrode verschieden stark und gerichtet
    const g = 0.6 + 0.4 * h(s, 3), gb = 0.4 + 0.8 * h(s, 4);
    v += a.motion * g * (0.45 * vnoise(t, 1.1, s + 8) + 0.2 * vnoise(t, 3.2, s + 9));
    v += a.motion * gb * 1.1 * bumps(t, 0.8, 0.12 + 0.3 * a.motion, 991, 0.04, 0.22);
  }
  if (a.cpr) v += CPR_GAIN[e] * 0.9 * cprWave(t, a.cprRate);
  if (a.poor.includes(e)) {
    // schlechter Hautkontakt: hohe, schwankende Übergangsimpedanz → Grundliniensprünge und Wandern
    v += 0.35 * vnoise(t, 0.9, s + 20) + 0.7 * bumps(t, 1.6, 0.35, s + 21, 0.02, 0.7);
  }
  // Netzbrumm: hohe Übergangsimpedanz setzt die Gleichtakteinstreuung in ein Elektrodensignal um; fehlt der Bezug N
  // (schwarz), steigt die Gleichtaktspannung und alle Elektroden brummen je nach Impedanz verschieden stark
  const humAmp = (a.poor.includes(e) ? 0.18 : 0) + (e !== 'N' && a.poor.includes('N') ? 0.12 * (0.6 + 0.4 * h(s, 12)) : 0);
  if (humAmp > 0) v += humAmp * (a.notchOk ? 0.03 : 1) * lp2(50, a.bandwidthHz) * Math.sin(2 * Math.PI * 50 * t + 0.5 * h(s, 13));
  return v;
}

/** Artefaktanteil einer Ableitung in mV */
export function leadArtifact(lead: Lead, t: number, a: ArtifactInput): number {
  if (lead === 'DE') {
    // Therapieelektroden (große Klebeflächen am Thorax): CPR-Artefakt dominant, Muskelanteil Brustmuskulatur
    let v = 0;
    if (a.cpr) v += 1.6 * cprWave(t, a.cprRate);
    if (a.muscle > 0) v += a.muscle * 0.12 * emgBand(a.bandwidthHz) * (0.55 + 0.45 * vnoise(t, 1.3, 205)) * 1.7 * vnoise(t, 2 * Math.min(150, a.bandwidthHz), 206);
    if (a.motion > 0) v += a.motion * (0.4 * vnoise(t, 1.1, 208) + 0.9 * bumps(t, 0.8, 0.12 + 0.3 * a.motion, 991, 0.04, 0.22));
    return v;
  }
  let v = 0;
  for (const [e, w] of Object.entries(WEIGHTS[lead]) as [Electrode, number][]) v += w * electrode(e, t, a);
  return v;
}
