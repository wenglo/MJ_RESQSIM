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

import { leadArtifact, cprCompression, vnoise, type ArtifactInput } from './artifacts';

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
  { id: 'AFL', label: 'Vorhofflattern', defaultHr: 150, ventricular: false, organized: true },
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
  /** ST-Hebung in mV beim inferioren STEMI (Maximum in III; Muster siehe projection()) */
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
  /** zentraler Venendruck (ZVD) im Mittel, mmHg */
  cvp: number;
  /** intrakranieller Druck (ICP) im Mittel, mmHg */
  icp: number;
  /** Atemwegsobstruktion (Bronchospasmus, Asthma, COPD): Kapnogramm ohne Plateau („Haifischflosse“) */
  co2Obstruction: boolean;
  /** laufende Thoraxkompressionen (CPR-Artefakt) */
  cpr: boolean;
  cprRate: number;
  /** mittlere Kompressionstiefe der Thoraxkompressionen in cm (Ziel 5–6 cm, ERC 2021); bestimmt den erzeugten Druck */
  cprDepthCm: number;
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
  cvp: 6, icp: 10, muscleArtifact: 0, motionArtifact: 0, co2Obstruction: false, cpr: false, cprRate: 110, cprDepthCm: 5.5,
  pacingThresholdMa: 60, pacingMechanicalCapture: true, implantedPacer: false,
};

/** Frequenzbereich je Rhythmus laut Definition (Kammerfrequenz, /min) */
export const RHYTHM_HR: Partial<Record<RhythmId, [number, number]>> = {
  SB: [20, 59], SR: [60, 100], ST: [101, 220],
  // Wenckebach 4:3: Vorhof = 4/3 · Kammer; 2:1: Vorhof = 2 · Kammer (Sinusfrequenz 50–150)
  AVB2W: [35, 110], AVB2M: [25, 75],
  // totaler AV-Block mit Kammerersatz 20–50/min; idioventrikulär 20–40, akzeleriert bis 110/min
  AVB3: [20, 50], IVR: [20, 110],
  // Tachykardien: definitionsgemäß ≥ 100/min
  SVT: [100, 280], VT: [100, 280],
};

/** Erzeugter Kompressionsdruck relativ zur leitliniengerechten Tiefe (5,5 cm): flachere Kompressionen erzeugen
 *  annähernd proportional weniger Druck (Babbs, Resuscitation 2006; ANNAHME: linear, max. 120 %) */
export function cprDepthGain(s: Pick<PatientState, 'cprDepthCm'>): number {
  return Math.min(1.2, Math.max(0.15, s.cprDepthCm / 5.5));
}

/** Physikalisch mögliche Grenzen je Zahlenwert. Weiter gefasst als die Instruktor-Regler: sie schützen die
 *  Simulation vor fremden Daten (Netzwerkbefehle, Szenario-Dateien), nicht vor klinisch Ungewöhnlichem. */
export const PATIENT_LIMITS: { [K in keyof PatientState]?: [number, number] } = {
  hr: [0, 300], vfAmplitudeMv: [0, 3], pvcPerMin: [0, 60], stElevationMv: [-1, 1], spo2: [0, 100], perfusionIndex: [0, 20],
  etco2: [0, 150], rr: [0, 80], sys: [0, 300], dia: [0, 250], temp1: [-10, 60], temp2: [-10, 60], muscleArtifact: [0, 1],
  motionArtifact: [0, 1], cvp: [-5, 40], icp: [0, 80], cprRate: [0, 200], cprDepthCm: [1, 8], pacingThresholdMa: [0, 200],
};

/** Nur bekannte Schlüssel mit dem richtigen Typ und endlichen Zahlen – alles andere verwerfen */
export function validPatientPartial(x: unknown): Partial<PatientState> {
  const out: Record<string, unknown> = {};
  if (!x || typeof x !== 'object') return out;
  for (const [k, v] of Object.entries(x)) {
    if (!(k in DEFAULT_PATIENT)) continue;
    const d = (DEFAULT_PATIENT as unknown as Record<string, unknown>)[k];
    if (typeof v !== typeof d || (typeof v === 'number' && !Number.isFinite(v))) continue;
    if (k === 'rhythm' && !RHYTHMS.some((r) => r.id === v)) continue;
    out[k] = v;
  }
  return out as Partial<PatientState>;
}

/** Medizinisch widerspruchsfreier Zustand: Sinusrhythmus-Bezeichnung folgt der Frequenz (< 60 Brady-, > 100
 *  Tachykardie), Frequenz im Definitionsbereich des Rhythmus, Blutdruckamplitude ≥ 10 mmHg, Werte im
 *  physikalisch möglichen Bereich. */
export function normalizePatient(p: PatientState): PatientState {
  const s = { ...p };
  for (const [k, [lo, hi]] of Object.entries(PATIENT_LIMITS) as [keyof PatientState, [number, number]][]) {
    (s as Record<string, unknown>)[k] = Math.min(hi, Math.max(lo, s[k] as number));
  }
  if (s.rhythm === 'SR' || s.rhythm === 'SB' || s.rhythm === 'ST') s.rhythm = s.hr < 60 ? 'SB' : s.hr > 100 ? 'ST' : 'SR';
  const r = RHYTHM_HR[s.rhythm];
  if (r) s.hr = Math.min(r[1], Math.max(r[0], s.hr));
  s.spo2 = Math.min(100, Math.max(0, s.spo2));
  s.etco2 = Math.max(0, s.etco2);
  s.rr = Math.max(0, s.rr);
  s.dia = Math.max(10, Math.min(s.dia, s.sys - 10));
  s.cvp = Math.min(40, Math.max(-5, s.cvp));
  s.icp = Math.min(80, Math.max(0, s.icp));
  s.cprDepthCm = Math.min(8, Math.max(1, s.cprDepthCm));
  s.sys = Math.max(s.sys, s.dia + 10);
  return s;
}

// ───────────── Ableitungen ─────────────
export const LIMB_LEADS = ['I', 'II', 'III', 'aVR', 'aVL', 'aVF', '-aVR'] as const;
export const CHEST_LEADS = ['V1', 'V2', 'V3', 'V4', 'V5', 'V6'] as const;
export type Lead = (typeof LIMB_LEADS)[number] | (typeof CHEST_LEADS)[number] | 'DE';

const LEAD_ANGLE: Record<string, number> = { I: 0, II: 60, III: 120, aVF: 90, aVL: -30, aVR: -150, '-aVR': 30 };
/** R/S-Progression der Brustwandableitungen (relativ), normale Erregung */
const CHEST_RS: Record<string, [number, number]> = {
  V1: [0.2, -0.9], V2: [0.4, -1.2], V3: [0.75, -0.8], V4: [1.15, -0.45], V5: [1.25, -0.25], V6: [1.05, -0.1],
};

interface Proj { p: number; qrs: number; s: number; t: number; st: number }
/** ST-Verschiebung V1…V6 relativ zur Hebung in III beim inferioren STEMI */
const CHEST_ST_INFERIOR = [-0.15, -0.3, -0.2, 0, 0.15, 0.25];
/** Projektion der Erregungsvektoren auf eine Ableitung. axis = elektrische Herzachse in Grad. */
function projection(lead: Lead, axis: number, ventricular: boolean, stMv: number): Proj {
  const cosd = (a: number) => Math.cos((a * Math.PI) / 180);
  if (lead === 'DE') {
    // Pads apikal/sternal ≈ Ableitung II, leicht gedämpft
    const pr = projection('II', axis, ventricular, stMv);
    return { p: pr.p * 0.8, qrs: pr.qrs * 0.9, s: pr.s * 0.9, t: pr.t * 0.85, st: pr.st * 0.9 };
  }
  if (lead in CHEST_RS) {
    const [r, s] = CHEST_RS[lead];
    const i = Number(lead.slice(1));
    if (ventricular) return { p: 0, qrs: i <= 2 ? -0.4 : 0.9, s: i <= 2 ? -0.9 : -0.2, t: i <= 2 ? 0.4 : -0.4, st: 0 };
    // inferiorer STEMI: spiegelbildliche ST-Senkung V1–V3 (posteriore Beteiligung), leichte Hebung V5/V6 (inferolateral)
    return { p: 0.12, qrs: r, s, t: i === 1 ? -0.05 : 0.25, st: stMv * CHEST_ST_INFERIOR[i - 1] };
  }
  const ang = LEAD_ANGLE[lead];
  const a = cosd(ang - axis);
  // ventrikuläre Erregung: breiter Komplex, T-Welle diskordant zum QRS (sekundäre Erregungsrückbildungsstörung)
  if (ventricular) return { p: 0, qrs: a * 1.1, s: -0.25 * Math.abs(a), t: -a * 0.4, st: 0 };
  // ST-Vektor des inferioren STEMI (meist RCA-Verschluss) zeigt nach rechts-inferior (≈ +110°): Hebung III > aVF > II,
  // spiegelbildliche Senkung in aVL (am stärksten) und I – entspricht dem typischen Bild (ESC 2023, Birnbaum/Wagner)
  const st = stMv * cosd(ang - 110);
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
/** Vorhofflattern: Flatterwellen 300/min (Periode 0,2 s), QRS 0,26 s nach der Flatterwelle */
const FLUTTER_S = 0.2, FLUTTER_AV = 0.26;
/** Mittlerer Füllungsdruck im Kreislaufstillstand in mmHg (Repessé et al., Chest 2015: 12,8 ± 5,6 mmHg) */
const FILLING_MMHG = 13;
/** PQ-Zeiten im 4:3-Wenckebach-Zyklus (Zuwachs nimmt ab: +90 ms, +50 ms) */
const WENCKEBACH_PR = [0.18, 0.27, 0.32];
/** QT-Zeit (s) in Abhängigkeit vom RR-Abstand nach Framingham (Sagie 1992): QT = QTc − 0,154 · (1 − RR), QTc 0,41 s */
export const qtForRr = (rr: number) => Math.min(0.52, Math.max(0.26, 0.41 - 0.154 * (1 - rr)));
/** PQ-Zeit (s) verkürzt sich mit steigender Sinusfrequenz: ≈ 0,155 s bei 75/min, ≈ 0,125 s bei 125/min (Modellwert; das
 *  Schwellenverfahren der Vermessung misst etwa 15–20 ms mehr → 170–190 ms, Norm 120–200 ms) */
export const prForHr = (hr: number) => Math.min(0.17, Math.max(0.12, 0.155 - 0.0006 * (hr - 75)));

/** erster Index mit key(arr[i]) >= x (arr nach key aufsteigend sortiert) */
function lowerBound<T>(arr: T[], x: number, key: (v: T) => number): number {
  let lo = 0, hi = arr.length;
  while (lo < hi) { const m = (lo + hi) >> 1; if (key(arr[m]) < x) lo = m + 1; else hi = m; }
  return lo;
}

export class Physiology {
  /** aufbewahrte Schlag-/Impulshistorie in s (Langzeit-EKG eines Einsatzes) – ANNAHME: 4 h */
  static readonly HISTORY_S = 4 * 3600;
  state: PatientState = { ...DEFAULT_PATIENT };
  private beats: Beat[] = [];
  private spikes: number[] = [];
  private generatedUntil = 0;
  private rand = rng(4711);
  private wenck = 0;
  /** Zeitpunkt der nächsten Vorhoferregung bei AV-Blöcken (regelmäßiger Sinusknoten, unabhängig von der Kammer) */
  private nextP: number | null = null;
  /** Endtidales CO2, wie es gerade abgeatmet wird (folgt dem Kreislauf mit Verzögerung) */
  private etco2Level: number | null = null;
  private etco2At = 0;
  /** externe Stimulation: aktuelle Pulse (Zeit), vom Gerät gemeldet */
  private pacing: { active: boolean; rate: number; ma: number; demand: boolean } = { active: false, rate: 70, ma: 0, demand: true };
  private nextPace = 0;

  /** Patientenzustände ab Zeitpunkt t (aufsteigend); vor dem ersten Eintrag gilt der erste */
  private timeline: { t: number; state: PatientState }[] = [];
  /** Zustand zum Zeitpunkt t (Langzeit-EKG, Ausdrucke vergangener Abschnitte) */
  stateAt(t: number): PatientState {
    const tl = this.timeline;
    if (!tl.length || t >= tl[tl.length - 1].t) return this.state;
    const i = lowerBound(tl, t, (x) => x.t);
    // i = erster Eintrag mit Beginn >= t; gültig ist der davor (oder bei exakt t dieser)
    if (i < tl.length && tl[i].t === t) return tl[i].state;
    return tl[Math.max(0, i - 1)].state;
  }

  set(partial: Partial<PatientState>, t: number) {
    // Werte von außen (Instruktor-Befehl, Szenario-Datei): unbekannte Schlüssel, falsche Typen, NaN und unbekannte
    // Rhythmus-IDs verwerfen – sonst bricht die Simulation dauerhaft ab (NaN breitet sich in alle Kurven aus)
    partial = validPatientPartial(partial);
    const before = this.state.rhythm;
    const prev = this.state;
    if (!this.timeline.length) this.timeline.push({ t: -Infinity, state: this.state });
    this.state = { ...this.state, ...partial };
    if (partial.rhythm && partial.rhythm !== before && partial.hr === undefined) this.state.hr = rhythmDef(this.state.rhythm).defaultHr;
    this.state = normalizePatient(this.state);
    // Zeitverlauf für das Langzeit-EKG: vergangene Abschnitte zeigen den damaligen Rhythmus, nicht den aktuellen
    while (this.timeline.length && this.timeline[this.timeline.length - 1].t >= t) this.timeline.pop();
    this.timeline.push({ t, state: this.state });
    const cutT = t - Physiology.HISTORY_S;
    if (this.timeline.length > 1 && this.timeline[1].t < cutT) this.timeline = this.timeline.slice(Math.max(0, lowerBound(this.timeline, cutT, (x) => x.t) - 1));
    const rhythmChanged = this.state.rhythm !== before;
    // Werte ohne Einfluss auf die Schlagfolge (Blutdruck, SpO₂, etCO₂, Temperatur …): Schläge unverändert lassen
    const st = this.state;
    const beatsChange = rhythmChanged || st.hr !== prev.hr || st.pvcPerMin !== prev.pvcPerMin || st.pulse !== prev.pulse
      || st.pacingThresholdMa !== prev.pacingThresholdMa || st.pacingMechanicalCapture !== prev.pacingMechanicalCapture;
    if (!beatsChange) return;
    // Rhythmuswechsel: zukünftige Schläge verwerfen, neuer Rhythmus ab jetzt. Gleicher Rhythmus (Frequenz, Puls …):
    // der unmittelbar nächste Schlag bleibt, die Änderung gilt ab dem folgenden – sonst schöbe jede Änderung (ein
    // Übergang setzt 4×/s) den nächsten Schlag immer wieder um ein ganzes RR-Intervall hinaus: kein Schlag, Nulllinie.
    // SR/SB/ST sind derselbe Sinusrhythmus, nur nach der Frequenz benannt: Umbenennen bei 60 bzw. 100/min ist
    // kein Rhythmuswechsel (sonst fiele beim Übergang über 100/min ein Schlag aus)
    const SINUS = ['SR', 'SB', 'ST'];
    const sameRhythm = !rhythmChanged || (SINUS.includes(before) && SINUS.includes(st.rhythm));
    let keep = t;
    let kept: Beat | undefined;
    if (sameRhythm) {
      // nächster Kammerschlag (bei langsamen Rhythmen bis 6 s entfernt: HF ≥ 10/min)
      kept = this.beats.find((b) => b.t > t && b.kind !== 'Pblocked');
      if (kept && kept.t - t <= 7) keep = kept.t; else kept = undefined;
    }
    const droppedBeats = this.beats.filter((b) => b.t > keep);
    this.beats = this.beats.filter((b) => b.t <= keep);
    // vorausgeplante Schrittmacherspikes mit verwerfen (sonst stünden Spikes ohne Antwort da – sähe aus wie ein
    // Capture-Verlust); der Stimulationstakt läuft mit dem ersten verworfenen Spike unverändert weiter
    const dropped = this.spikes.filter((x) => x > keep);
    if (dropped.length) { this.nextPace = dropped[0]; this.spikes = this.spikes.filter((x) => x <= keep); }
    // Pulsverlust ohne Rhythmuswechsel (PEA): auch der verbliebene Schlag wirft nicht mehr aus
    if (!st.pulse) for (const b of this.beats) if (b.t > t) b.perfusing = false;
    this.generatedUntil = Math.max(keep, this.beats.length ? this.beats[this.beats.length - 1].t : keep);
    // Vorhoftakt: beim Rhythmuswechsel neu ansetzen. Gleicher Rhythmus: Vorhof läuft im Takt weiter – sonst stünde
    // bei AV-Block II° nach jeder Änderung eine P-Welle direkt hinter dem behaltenen Schlag (falsche Kammerfrequenz,
    // keine blockierten P-Wellen)
    this.nextP = null;
    if (!sameRhythm || !kept) { this.wenck = 0; return; }
    const hr = Math.max(10, st.hr);
    if (st.rhythm === 'AVB2W' && kept.pr !== null) {
      // Wenckebach: Zähler = übergeleitete Schläge seit der letzten blockierten P-Welle
      let n = 0;
      for (let i = this.beats.length - 1; i >= 0 && this.beats[i].kind !== 'Pblocked'; i--) if (this.beats[i].kind === 'N') n++;
      this.wenck = Math.min(3, n);
      this.nextP = kept.t - kept.pr + (60 / hr) * 0.75;
    } else if (st.rhythm === 'AVB2M' && kept.pr !== null) {
      // 2:1: blockierte P-Welle der Gruppe des behaltenen Schlags bleibt, nächste Gruppe im neuen Takt
      const pT = kept.t - kept.pr;
      const pp = 60 / hr / 2;
      this.push({ t: pT + pp, kind: 'Pblocked', pr: null, perfusing: false });
      this.nextP = pT + 2 * pp;
    } else if (st.rhythm === 'AVB3') {
      // dissoziierte Vorhoftätigkeit läuft unverändert weiter
      const p = droppedBeats.find((b) => b.kind === 'Pblocked');
      if (p) this.nextP = p.t;
    }
  }

  setPacing(p: { active: boolean; rate: number; ma: number; demand: boolean }, t: number) {
    const was = this.pacing.active && this.pacing.ma > 0;
    this.pacing = p;
    // Ohne Stimulation vorher und nachher (Schrittmacher an mit 0 mA, Modus gewählt …) bleibt der Eigenrhythmus
    // unberührt – sonst fiel beim Neuplanen ein Schlag aus und die Pulsfrequenz brach kurz ein
    if (!was && !(p.active && p.ma > 0)) return;
    if (p.active && p.ma > 0 && !was) this.nextPace = t + 0.05;
    this.beats = this.beats.filter((b) => b.t <= t);
    this.spikes = this.spikes.filter((s) => s <= t);
    this.generatedUntil = Math.max(t, this.beats.length ? this.beats[this.beats.length - 1].t : t);
    this.nextP = null;
  }

  /** Stimuliert der externe Schrittmacher (eingeschaltet, Intensität > 0, nicht pausiert)? */
  pacingActive() {
    return this.pacing.active && this.pacing.ma > 0;
  }

  /** Elektrische Capture laut Zustand (kein Signal-Analyseverfahren, sondern Szenario-Parameter). */
  capture() {
    return this.pacing.active && this.pacing.ma >= this.state.pacingThresholdMa;
  }

  /** Schlagliste bis t+horizon erzeugen. */
  advance(t: number, horizon = 3) {
    this.updateEtco2(t);
    const until = t + horizon;
    let guard = 0;
    while (this.generatedUntil < until && guard++ < 500) this.generateNext();
    // Langzeit-EKG: Schläge des ganzen Einsatzes bleiben abrufbar (GAN 6.6) – ältere als HISTORY_S verwerfen.
    // Früher nur 12 s: im LZ-EKG war alles Ältere eine Nulllinie.
    const cut = t - Physiology.HISTORY_S;
    if (this.beats.length > 64 && this.beats[0].t < cut) this.beats = this.beats.slice(lowerBound(this.beats, cut, (b) => b.t));
    if (this.spikes.length > 64 && this.spikes[0] < cut) this.spikes = this.spikes.slice(lowerBound(this.spikes, cut, (x) => x));
  }

  private push(b: Beat) {
    const last = this.beats[this.beats.length - 1];
    this.beats.push(b);
    // zeitlich geordnet halten (Vorhoferregungen können vor der zuletzt erzeugten Kammererregung liegen)
    if (last && b.t < last.t) this.beats.sort((x, y) => x.t - y.t);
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
          if (s.rhythm === 'AVB3') {
            // totaler AV-Block: der Sinusknoten schlägt unabhängig weiter – P-Wellen dissoziiert zwischen den
            // stimulierten Komplexen (wie ohne Stimulation, 80/min)
            const pInt = 0.75;
            if (this.nextP === null || this.nextP < prev - pInt) this.nextP = prev + 0.2;
            while (this.nextP < t + 0.04) { this.push({ t: this.nextP, kind: 'Pblocked', pr: null, perfusing: false }); this.nextP += pInt; }
          }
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
    if (s.rhythm === 'AFL') {
      // Flatterwellen 300/min; jede n-te wird übergeleitet (n = 2, 3, 4 … aus der Kammerfrequenz), QRS mit fester
      // Kopplung an die Flatterwelle (AV-Überleitungszeit)
      const n = Math.max(2, Math.round(300 / hr));
      t = Math.round((prev + n * FLUTTER_S - FLUTTER_AV) / FLUTTER_S) * FLUTTER_S + FLUTTER_AV;
      if (t <= prev + 0.05) t += FLUTTER_S;
    }
    const pDriven = s.rhythm === 'AVB2W' || s.rhythm === 'AVB2M';
    // ventrikuläre Extrasystole statt Normalschlag
    if (s.pvcPerMin > 0 && !def.ventricular && !pDriven && R() < (s.pvcPerMin / Math.max(hr, 1))) {
      const pvcT = prev + rr * 0.62;
      this.push({ t: pvcT, kind: 'V', pr: null, perfusing: pulseOk && R() > 0.3 });
      this.generatedUntil = prev + rr * 2; // kompensatorische Pause
      this.push({ t: prev + rr * 2, kind: 'N', pr: ['AF', 'AFL', 'SVT'].includes(s.rhythm) ? null : prForHr(hr), perfusing: pulseOk });
      return;
    }
    switch (s.rhythm) {
      case 'AVB1':
        this.push({ t, kind: 'N', pr: 0.3, perfusing: pulseOk });
        return;
      case 'AVB2W': {
        // Wenckebach 4:3: Sinusknoten regelmäßig (PP konstant), PQ verlängert sich mit abnehmendem Zuwachs, bis eine
        // P-Welle nicht übergeleitet wird; Kammerfrequenz = 3/4 der Vorhoffrequenz. Folge: RR verkürzt sich vor der Pause,
        // die Pause ist kürzer als 2 × PP (klassisches Bild)
        const pp = (60 / hr) * 0.75;
        if (this.nextP === null) { this.nextP = prev + 0.3; this.wenck = 0; }
        const pT = this.nextP;
        this.nextP += pp;
        if (this.wenck >= 3) {
          this.push({ t: pT, kind: 'Pblocked', pr: null, perfusing: false });
          this.wenck = 0;
        } else {
          const pr = WENCKEBACH_PR[this.wenck++];
          this.push({ t: pT + pr, kind: 'N', pr, perfusing: pulseOk });
        }
        return;
      }
      case 'AVB2M': {
        // 2:1-Überleitung: Sinusknoten regelmäßig mit doppelter Kammerfrequenz, jede zweite P-Welle blockiert, PQ konstant
        const pp = rr / 2;
        if (this.nextP === null) this.nextP = prev + 0.3;
        const pT = this.nextP;
        this.nextP += 2 * pp;
        // Mobitz II: PQ der übergeleiteten Schläge konstant und normal
        this.push({ t: pT + prForHr(hr * 2), kind: 'N', pr: prForHr(hr * 2), perfusing: pulseOk });
        this.push({ t: pT + pp, kind: 'Pblocked', pr: null, perfusing: false });
        return;
      }
      case 'AVB3': {
        // totaler AV-Block: P-Wellen regelmäßig mit Sinusfrequenz (80/min), vollständig dissoziiert vom (regelmäßigen)
        // Kammerersatzrhythmus
        const pInt = 0.75;
        if (this.nextP === null || this.nextP < prev - pInt) this.nextP = prev + 0.2;
        while (this.nextP < t) {
          this.push({ t: this.nextP, kind: 'Pblocked', pr: null, perfusing: false });
          this.nextP += pInt;
        }
        this.push({ t, kind: 'V', pr: null, perfusing: pulseOk });
        return;
      }
      default:
        this.push({ t, kind: def.ventricular ? 'V' : 'N', pr: def.ventricular || ['AF', 'AFL', 'SVT'].includes(s.rhythm) ? null : prForHr(hr), perfusing: pulseOk });
    }
  }

  /** Schläge in [a, b) – Liste ist nach Zeit sortiert, binäre Suche (lange Historie fürs LZ-EKG) */
  beatsBetween(a: number, b: number): Beat[] {
    return this.beats.slice(lowerBound(this.beats, a, (x) => x.t), lowerBound(this.beats, b, (x) => x.t));
  }
  spikesBetween(a: number, b: number): number[] {
    return this.spikes.slice(lowerBound(this.spikes, a, (x) => x), lowerBound(this.spikes, b, (x) => x));
  }

  // ───────────── Signale ─────────────
  /** EKG in mV für eine Ableitung zur Zeit t (s). Mit `art` inkl. Störsignalen (Muskelzittern, Bewegung, CPR,
   *  Elektrodenkontakt; Modell siehe artifacts.ts) – die Geräteseite (Filter, Elektroden) liefert monitor.ts. */
  ecg(lead: Lead, t: number, art?: ArtifactInput): number {
    let v: number;
    // Extremitätenableitungen wie im echten EKG-Gerät aus I und II berechnet: Einthoven (III = II − I) und Goldberger
    // (aVR + aVL + aVF = 0) gelten damit exakt, auch für Flimmer-/Flatterwellen
    if (lead === 'III' || lead === 'aVR' || lead === 'aVL' || lead === 'aVF' || lead === '-aVR') {
      const I = this.ecgCore('I', t), II = this.ecgCore('II', t);
      v = lead === 'III' ? II - I : lead === 'aVR' ? -(I + II) / 2 : lead === '-aVR' ? (I + II) / 2 : lead === 'aVL' ? I - II / 2 : II - I / 2;
    } else v = this.ecgCore(lead, t);
    for (const sp of this.spikesBetween(t - 0.05, t + 0.05)) {
      // Schrittmacherspike (Gerätemarkierung): in DE nicht darstellbar (GAN S. 85)
      if (lead !== 'DE' && Math.abs(t - sp) < 0.004) v += 1.6;
    }
    if (art) v += leadArtifact(lead, t, art);
    return v;
  }

  /** Herzsignal einer Ableitung (I, II, V1–V6, DE) ohne Störungen */
  private ecgCore(lead: Lead, t: number): number {
    const s = this.stateAt(t);
    const def = rhythmDef(s.rhythm);
    let v = 0;
    if (s.rhythm === 'VF') {
      const a = s.vfAmplitudeMv;
      const gain = lead === 'DE' || lead === 'II' ? 1 : lead.startsWith('V') ? 0.8 : 0.7;
      v += gain * a * (0.6 * Math.sin(2 * Math.PI * 4.8 * t + Math.sin(t * 0.7) * 2) + 0.35 * Math.sin(2 * Math.PI * 6.3 * t + 1.3) + 0.25 * Math.sin(2 * Math.PI * 3.1 * t + Math.sin(t * 1.3))) * (0.75 + 0.25 * Math.sin(t * 0.9));
    } else if (s.rhythm === 'AF') {
      // Flimmerwellen am deutlichsten in V1 und den inferioren Ableitungen, kaum in I
      v += 0.05 * (Math.sin(2 * Math.PI * 6.1 * t) + 0.6 * Math.sin(2 * Math.PI * 7.7 * t + 1)) * (lead === 'V1' ? 1.5 : lead === 'I' ? 0.4 : 1);
    } else if (s.rhythm === 'AFL') {
      // Sägezahn-Flatterwellen 300/min, negativ in II/III/aVF
      const ph = (t / FLUTTER_S) % 1;
      const saw = (ph < 0.8 ? -ph / 0.8 : (ph - 0.8) / 0.2 - 1) + 0.5;
      const inferior = lead === 'II' || lead === 'III' || lead === 'aVF' || lead === 'DE';
      v += saw * 0.15 * (inferior ? 1 : 0.4);
    }
    const near = this.beatsBetween(t - 1.2, t + 0.6);
    for (const b of near) v += this.beatShape(b, lead, t - b.t, def);
    return v;
  }

  private beatShape(b: Beat, lead: Lead, x: number, def: RhythmDef): number {
    void def;
    const s = this.stateAt(b.t);
    const axisN = 60;
    if (b.kind === 'Pblocked') {
      return projection(lead, axisN, false, 0).p * gauss(x, 0, 0.022);
    }
    if (b.kind === 'V' || b.kind === 'Paced') {
      // breiter Komplex (≈ 160 ms), diskordante T-Welle
      // Kammerrhythmen: LSB-artig (V1 negativ) mit inferiorer Achse (+90°, z. B. Ursprung rechtsventrikulärer
      // Ausflusstrakt); rechtsventrikuläre Stimulation (Pads): LSB-Bild mit überdrehter Linksachse (−60°)
      const pr = projection(lead, b.kind === 'Paced' ? -60 : 90, true, 0);
      const fast = s.rhythm === 'VT' ? 0.75 : 1;
      if (b.kind === 'Paced') {
        // transkutan stimulierter Komplex: sehr breit (≈ 180–200 ms) und hoch, große diskordante T-Welle –
        // daran erkennt man die elektrische Capture
        return pr.qrs * 1.7 * gauss(x, 0.01, 0.042) + pr.s * 0.9 * gauss(x, 0.08, 0.04) + pr.t * 1.4 * gauss(x, 0.32, 0.08);
      }
      return (
        pr.qrs * 1.2 * gauss(x, 0, 0.035 * fast) +
        pr.s * 0.8 * gauss(x, 0.06 * fast, 0.035 * fast) +
        pr.t * 0.9 * gauss(x, 0.28 * fast, 0.07 * fast)
      );
    }
    const pr = projection(lead, axisN, false, s.stElevationMv);
    // QT passt sich der Frequenz an (Framingham); T-Welle schmaler bei hoher Frequenz. QRS-Beginn ≈ 40 ms vor R,
    // T-Ende ≈ Gipfel + 2,4 Standardabweichungen
    const rr = 60 / Math.max(s.hr, 30);
    const tSd = 0.03 + 0.015 * Math.min(1, rr);
    // gemessenes T-Ende (Schwellenverfahren) ≈ Gipfel + 1,8 SD; QRS-Beginn ≈ 45 ms vor R → QRS ≈ 85–95 ms
    const tPos = qtForRr(rr) - 0.045 - 1.8 * tSd;
    let v =
      -0.08 * Math.abs(pr.qrs) * gauss(x, -0.028, 0.009) +
      pr.qrs * 1.05 * gauss(x, 0, 0.0125) +
      (pr.s - 0.05) * gauss(x, 0.028, 0.011) +
      pr.t * gauss(x, tPos, tSd);
    if (pr.st) v += pr.st * (x > 0.04 && x < tPos ? 1 : gauss(x, tPos, tSd + 0.005));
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
    // Thoraxkompressionen erzeugen pulsatile Volumenschwankungen im Finger (Kompressionsfrequenz)
    if (s.cpr) v += 0.5 * cprDepthGain(s) * cprCompression(t, s.cprRate);
    // Fingerbewegung: unregelmäßige, große Schwankungen der Lichtabsorption (venöses Blut, Sensorverschiebung)
    if (s.motionArtifact > 0) v += s.motionArtifact * (0.55 * vnoise(t, 1.4, 301) + 0.3 * vnoise(t, 4.5, 302));
    return v;
  }

  /** Arterielle Pulsform 0..1 je Herzschlag (zentral-arteriell, Pulslaufzeit ≈ 100 ms): steiler Anstieg, Inzisur
   *  (Aortenklappenschluss am Ende der Systole), diastolischer Abfall genau bis 0 beim nächsten Schlag – so sind
   *  Maximum = systolischer und Minimum = diastolischer Druck. */
  private arterialPulse(t: number): number {
    const bs = this.beatsBetween(t - 3, t - 0.1).filter((b) => b.perfusing);
    const b = bs[bs.length - 1];
    if (!b) return 0;
    const x = t - b.t - 0.1;
    const rr = Math.min(2.5, Math.max(0.3, 60 / Math.max(this.state.hr, 25)));
    const up = 0.09, sysEnd = Math.min(0.33, 0.12 + 0.2 * rr), tau = 0.45 * rr;
    if (x < up) return 0.5 - 0.5 * Math.cos((x / up) * Math.PI);
    const dec = (y: number) => (Math.exp(-y / tau) - Math.exp(-(rr - up) / tau)) / (1 - Math.exp(-(rr - up) / tau));
    // systolischer Abfall bis zur Inzisur, danach dikrote Welle und diastolischer Abfall
    const notch = 0.06 * gauss(x, sysEnd, 0.012), dicrotic = 0.05 * gauss(x, sysEnd + 0.05, 0.03);
    return Math.max(0, dec(x - up) * (x < sysEnd ? 1 : 0.92 + 0.08 * Math.exp(-(x - sysEnd) / 0.05)) - notch + dicrotic);
  }

  /** Arterieller Druck (IBD) in mmHg. Ohne Kreislauf gleichen sich die Drücke auf den mittleren Füllungsdruck
   *  (≈ 13 mmHg, Repessé et al., Chest 2015) an; Thoraxkompressionen erzeugen Druckspitzen ≈ 60–80 mmHg bei
   *  diastolisch ≈ 15–20 mmHg (AHA 2013 Consensus „CPR Quality“). */
  art(t: number): number {
    const s = this.state;
    if (this.circulation()) return s.dia + (s.sys - s.dia) * this.arterialPulse(t);
    return FILLING_MMHG + (s.cpr ? 65 * cprDepthGain(s) * cprCompression(t, s.cprRate) : 0);
  }

  /** Zentraler Venendruck in mmHg: a-Welle (Vorhofkontraktion; fehlt bei Vorhofflimmern, „Kanonen-a-Welle“ bei
   *  Vorhofkontraktion gegen die geschlossene Trikuspidalklappe, z. B. AV-Block III°), c-Welle, x-Senke, v-Welle,
   *  y-Senke; Abfall bei Spontaninspiration. */
  cvp(t: number): number {
    const s = this.state;
    if (!this.circulation()) return Math.max(s.cvp, FILLING_MMHG) + (s.cpr ? 45 * cprDepthGain(s) * cprCompression(t, s.cprRate) : 0);
    let v = s.cvp;
    for (const b of this.beatsBetween(t - 1.2, t + 0.3)) {
      const pT = b.kind === 'Pblocked' ? b.t : b.pr ? b.t - b.pr : null;
      if (pT !== null && !['AF', 'AFL'].includes(s.rhythm)) {
        // Vorhof kontrahiert in die Kammersystole hinein (nach einem QRS): Kanonenwelle
        const q = this.beatsBetween(pT - 0.4, pT - 0.02).some((x) => x.kind !== 'Pblocked');
        v += (q ? 8 : 2.5) * gauss(t - pT, 0.09, 0.035);
      }
      if (b.kind === 'Pblocked') continue;
      v += 1.2 * gauss(t - b.t, 0.07, 0.02) - 2 * gauss(t - b.t, 0.2, 0.06) + 2.2 * gauss(t - b.t, 0.4, 0.06) - 1.6 * gauss(t - b.t, 0.55, 0.07);
    }
    if (s.rr > 0) v -= 1.5 * Math.max(0, Math.sin((2 * Math.PI * s.rr * t) / 60));
    return v;
  }

  /** Intrakranieller Druck in mmHg: vom arteriellen Puls übertragene Pulsation (≈ 3 mmHg, bei erhöhtem ICP größer)
   *  und Atemschwankung */
  icp(t: number): number {
    const s = this.state;
    const amp = 2 + Math.max(0, s.icp - 15) * 0.15;
    const resp = s.rr > 0 ? 0.8 * Math.sin((2 * Math.PI * s.rr * t) / 60) : 0;
    return s.icp + amp * (this.arterialPulse(t) - 0.35) + resp;
  }

  /** Kreislauf vorhanden: eigener Auswurf oder Schrittmacher mit mechanischer Capture */
  circulation(): boolean {
    const s = this.state;
    return this.perfusing() || (this.capture() && s.pacingMechanicalCapture);
  }
  /** Ziel-etCO2: ohne Kreislauf gelangt kaum CO2 in die Lunge – im Stillstand ohne Kompressionen fällt etCO2 gegen 0,
   *  unter Thoraxkompressionen typisch 10–20 mmHg (ERC 2021); mit Kreislauf der eingestellte Wert. Ohne Beatmung 0. */
  etco2Target(): number {
    const s = this.state;
    if (s.rr <= 0) return 0;
    if (this.circulation()) return s.etco2;
    // flache Kompressionen: weniger Auswurf, weniger CO₂ zur Lunge (wie Druck- und Plethkurve)
    if (s.cpr) return Math.max(3, Math.min(s.etco2, 20) * Math.min(1, cprDepthGain(s)));
    return Math.min(s.etco2, 3);
  }
  /** etCO2 folgt dem Kreislauf verzögert: Abfall über ≈ 20 s (Auswaschen), Anstieg bei ROSC rasch (≈ 5 s) */
  private updateEtco2(t: number) {
    const target = this.etco2Target();
    if (this.etco2Level === null || t < this.etco2At) { this.etco2Level = target; this.etco2At = t; return; }
    const dt = Math.min(5, t - this.etco2At);
    this.etco2At = t;
    const tau = target < this.etco2Level ? 20 : 5;
    this.etco2Level += (target - this.etco2Level) * (1 - Math.exp(-dt / tau));
  }
  /** aktuell abgeatmetes etCO2 in mmHg */
  etco2(): number {
    return this.state.rr <= 0 ? 0 : this.etco2Level ?? this.etco2Target();
  }

  /** Kapnogramm in mmHg */
  co2(t: number): number {
    const s = this.state;
    if (s.rr <= 0) return 0;
    const period = 60 / s.rr;
    const x = (t % period) / period;
    const e = this.etco2();
    if (x < 0.42) return 0;
    if (s.co2Obstruction && x < 0.86) {
      // verzögerte, ungleichmäßige Entleerung: abgerundeter Anstieg, Phase III steigt bis zum Ende der Exspiration
      const k = 0.14;
      return (e * (1 - Math.exp(-(x - 0.42) / k))) / (1 - Math.exp(-0.44 / k));
    }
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
    if (perfusingOnly && !this.circulation()) return 0;
    if (s.rhythm === 'VF') return Math.round(4.8 * 60 * 0.85); // Flimmerwellen-Zählung
    // GAN Anhang (Tab. A-19): arithmetisches Mittel von 6 ausgewählten R-R-Intervallen aus den letzten 9 Schlägen –
    // ANNAHME „ausgewählt“: längstes und kürzestes der 8 Intervalle werden verworfen
    const bs = this.beatsBetween(t - Math.max(windowS, 30), t).filter((b) => b.kind !== 'Pblocked' && (!perfusingOnly || b.perfusing)).slice(-9);
    // kein Schlag im Fenster: Asystolie – aber erst, wenn die Simulation ein volles Fenster lang läuft (davor fehlen
    // die Schläge nur, weil es sie noch nicht gibt: sonst „HF 0“ und ein Asystolie-Wert im Trend kurz nach dem Start)
    if (bs.length === 0) return t >= windowS ? 0 : null;
    const rr = bs.slice(1).map((b, i) => b.t - bs[i].t).filter((x) => x > 0);
    if (rr.length === 0) return t - bs[0].t > windowS ? 0 : null;
    const sel = rr.length >= 8 ? [...rr].sort((a, b) => a - b).slice(1, -1) : rr;
    const mean = sel.reduce((a, b) => a + b, 0) / sel.length;
    // kein Schlag mehr seit deutlich mehr als einem Intervall: Asystolie bzw. Pause → 0
    if (t - bs[bs.length - 1].t > Math.max(4, 1.6 * mean)) return 0;
    return Math.round(60 / mean);
  }

  /**
   * Pulsfrequenz der Pulsoximetrie (PP): aus den Ankunftszeiten der Pulswelle am Finger, nicht aus den R-Zacken.
   * Die Pulswellenlaufzeit (PTT, ~0,2 s) schwankt von Schlag zu Schlag und mit der Atmung (intrathorakaler Druck);
   * dazu kommt die Ungenauigkeit beim Erkennen der flachen Pulsspitze (±40 ms). Das Oximeter mittelt nur die letzten
   * 3 Puls-Intervalle (reagiert schneller als die EKG-HF über 8 Schläge). Ergebnis: PP liegt nahe an der HF,
   * ist aber nicht deckungsgleich. Ungerundet (die Anzeige glättet und rundet).
   */
  pulseRate(t: number): number | null {
    if (!this.circulation()) return 0;
    const s = this.state;
    const bs = this.beatsBetween(t - 30, t).filter((b) => b.kind !== 'Pblocked' && b.perfusing).slice(-8);
    if (bs.length < 2) return bs.length || t < 8 ? null : 0; // vor 8 s Laufzeit: noch keine Schläge, kein Pulsverlust
    // feste Pseudo-Zufallsfolge je Schlag (reproduzierbar), Atemmodulation mit der eingestellten AF
    const jit = (x: number) => { const v = Math.sin(Math.round(x * 1000) * 12.9898) * 43758.5453; return (v - Math.floor(v)) * 2 - 1; };
    const resp = Math.max(4, s.rr || 12);
    // Schwankung mit dem Quadrat des Schlagabstands skaliert (Frequenzfehler ≈ HF² · Zeitfehler),
    // so bleibt die Abweichung über alle Frequenzen bei etwa ±1–3/min
    const span = (bs[bs.length - 1].t - bs[0].t) / (bs.length - 1);
    const f = Math.min(1.3, (span / 0.83) ** 2);
    const ptt = (bt: number) => 0.2 + f * (0.03 * Math.sin((2 * Math.PI * bt * resp) / 60) + 0.04 * jit(bt));
    const at = bs.map((b) => b.t + ptt(b.t)).filter((a) => a <= t);
    const iv = at.slice(1).map((a, i) => a - at[i]).filter((x) => x > 0.15).slice(-3);
    if (!iv.length) return null;
    const last = bs[bs.length - 1].t;
    const mean = iv.reduce((a, b) => a + b, 0) / iv.length;
    if (t - last > Math.max(4, 1.6 * mean)) return 0;
    return 60 / mean;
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
