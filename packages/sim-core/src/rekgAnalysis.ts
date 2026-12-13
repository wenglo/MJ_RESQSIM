/**
 * EKG-Vermessung und -Interpretation des Ruhe-EKG (Simulation der Glasgow-/HES-Auswertung, GAN 6.4.1, 6.4.4).
 * Grundlage ist ausschließlich das gespeicherte 10-s-EKG (RekgSnap): repräsentativer Schlag (Median aller Schläge),
 * Messpunkte (P-Beginn/-Ende, QRS-Beginn/-Ende, T-Ende), daraus Zeiten, Amplituden, Achsen und Befundtexte.
 * Die Algorithmen sind vereinfacht (kein zertifiziertes Verfahren) – Texte und Tabellen folgen dem Ausdruck in
 * GAN Bild 6-13 bis 6-15. ANNAHME: LVH-Score (Glasgow) als Sokolow-Spannung / 15,2 (Beispiel Bild 6-14).
 */
import type { Lead } from './physio';

/** Rhythmus laut Patientenmodell zum Aufnahmezeitpunkt. Die Rhythmusaussage wird daraus abgeleitet (wie die
 *  AED-Bewertung dieses Simulators), weil die vereinfachte Signalanalyse AV-Blöcke, Vorhofflattern und
 *  Schrittmacherrhythmen nicht sicher unterscheidet; alle Messwerte stammen weiterhin aus dem Signal. */
export interface RekgTruth { rhythm: string; pvcPerMin: number; paced: boolean }
export interface RekgSnapData { t0: number; rate: number; leads: Lead[]; data: number[][]; truth?: RekgTruth }
/** Patientenangaben aus dem R-EKG-Dialog (geschlechts-/altersabhängige Grenzwerte) */
export interface RekgPatient { sex?: string; age?: number | null }

export interface LeadMeasure {
  /** QRS-Konfiguration, z. B. QRS, QR, RS, RSR, QS */
  config: string;
  qDur: number; qAmp: number; rDur: number; rAmp: number; sDur: number; sAmp: number;
  /** ST-Amplitude am J-Punkt + 20 ms und ST80 (µV) */
  st: number; st80: number;
  tPos: number; tNeg: number;
  pExt: number; pArea: number; pInt: number;
  pMorph: number; tMorph: number;
  qrsInt: number; stInt: number;
  qr: number; rs: number;
  qt: number | null;
}

export interface RekgAnalysis {
  ok: boolean;
  rate: number;
  /** R-Zacken (Index im 10-s-Abschnitt) */
  rPeaks: number[];
  rrMs: number; hr: number; hrv: number;
  /** repräsentativer Schlag je Ableitung (mV, Grundlinie abgezogen), Fenster [−pre, +post] um die R-Zacke */
  pre: number; post: number;
  beats: Partial<Record<Lead, number[]>>;
  /** Messpunkte, Index im Schlagfenster */
  fid: { pOn: number | null; pOff: number | null; qrsOn: number; qrsOff: number; tOn: number; tEnd: number };
  dur: { p: number | null; pr: number | null; qrs: number; qt: number; qtc: number; st: number; t: number; qtr: number };
  axes: { p: number | null; qrs: number | null; t: number | null };
  steiltyp: string;
  leads: Partial<Record<Lead, LeadMeasure>>;
  noiseUv: number; rmsUv: Partial<Record<Lead, number>>;
  sokolow: number; lvh: number;
  qtDisp: { all: { std: number; max: number; n: number; of: number }; chest: { std: number; max: number; n: number; of: number } };
  qWaves: Lead[]; rLoss: Lead[];
  stemi: string | null;
  /** Glasgow-Analyseergebnis: Rhythmus-Aussage(n), dann Gesamtbeurteilung */
  rhythm: string[]; findings: string[]; summary: string;
}

const LIMB: Lead[] = ['I', 'II', 'III', 'aVR', 'aVL', 'aVF'];
const CHEST: Lead[] = ['V1', 'V2', 'V3', 'V4', 'V5', 'V6'];
const INDEP: Lead[] = ['I', 'II', 'V1', 'V2', 'V3', 'V4', 'V5', 'V6'];

const median = (xs: number[]) => { if (!xs.length) return 0; const s = [...xs].sort((a, b) => a - b); const m = s.length >> 1; return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2; };
const mean = (xs: number[]) => (xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : 0);
const sd = (xs: number[]) => { const m = mean(xs); return Math.sqrt(mean(xs.map((x) => (x - m) ** 2))); };
const deg = (y: number, x: number) => (x === 0 && y === 0 ? null : Math.round((Math.atan2(y, x) * 180) / Math.PI));

export function steiltypOf(axis: number | null): string {
  if (axis === null) return '--';
  if (axis < -30) return 'überdr. Linkstyp';
  if (axis < 30) return 'Linkstyp';
  if (axis < 60) return 'Indifferenztyp';
  if (axis <= 90) return 'Steiltyp';
  if (axis <= 120) return 'Rechtstyp';
  return 'überdr. Rechtstyp';
}

/** leere Auswertung (keine Schläge erkannt, z. B. Kammerflimmern, Asystolie) */
function failed(rate: number, rPeaks: number[], reason: string): RekgAnalysis {
  return {
    ok: false, rate, rPeaks, rrMs: 0, hr: 0, hrv: 0, pre: 0, post: 0, beats: {},
    fid: { pOn: null, pOff: null, qrsOn: 0, qrsOff: 0, tOn: 0, tEnd: 0 },
    dur: { p: null, pr: null, qrs: 0, qt: 0, qtc: 0, st: 0, t: 0, qtr: 0 },
    axes: { p: null, qrs: null, t: null }, steiltyp: '--', leads: {}, noiseUv: 0, rmsUv: {}, sokolow: 0, lvh: 0,
    qtDisp: { all: { std: 0, max: 0, n: 0, of: 8 }, chest: { std: 0, max: 0, n: 0, of: 6 } },
    qWaves: [], rLoss: [], stemi: null, rhythm: [reason], findings: [], summary: 'Abnormales EKG',
  };
}

/** Rhythmusaussage aus dem Modell (Glasgow-Wortlaut sinngemäß); hr = gemessene Kammerfrequenz */
function rhythmStatements(t: RekgTruth, hr: number): string[] {
  const sinus = (rate: number) => (rate < 60 ? 'Sinusbradykardie' : rate > 100 ? 'Sinustachykardie' : 'Sinusrhythmus');
  if (t.paced) return ['Ventrikulärer Schrittmacherrhythmus'];
  const out: string[] = [];
  switch (t.rhythm) {
    case 'SR': case 'SB': case 'ST': out.push(sinus(hr)); break;
    case 'AVB1': out.push(sinus(hr), 'AV-Block I. Grades'); break;
    // Vorhoffrequenz: Wenckebach 4:3 → 4/3 der Kammerfrequenz, 2:1 → doppelt
    case 'AVB2W': out.push(sinus((hr * 4) / 3), 'AV-Block II. Grades, Typ Wenckebach (Mobitz I)'); break;
    case 'AVB2M': out.push(sinus(hr * 2), 'AV-Block II. Grades mit 2:1-Überleitung'); break;
    case 'AVB3': out.push('AV-Block III. Grades (totaler AV-Block)', 'Kammerersatzrhythmus'); break;
    case 'AF': out.push(hr > 100 ? 'Vorhofflimmern mit schneller Kammerfrequenz' : hr < 60 ? 'Vorhofflimmern mit langsamer Kammerfrequenz' : 'Vorhofflimmern'); break;
    case 'AFL': out.push(`Vorhofflattern mit ${Math.max(2, Math.round(300 / Math.max(hr, 1)))}:1-Überleitung`); break;
    case 'SVT': out.push('Supraventrikuläre Tachykardie'); break;
    // idioventrikulär 20–40/min, akzeleriert > 40/min
    case 'IVR': out.push(hr > 40 ? 'Akzelerierter idioventrikulärer Rhythmus' : 'Idioventrikulärer Rhythmus'); break;
    case 'VT': out.push('Ventrikuläre Tachykardie'); break;
    default: return [];
  }
  if (t.pvcPerMin > 0 && !['IVR', 'VT', 'AVB3'].includes(t.rhythm)) out.push('Ventrikuläre Extrasystolen');
  return out;
}

/** Benachbarte Ableitungspaare (Cabrera-Folge der Extremitätenableitungen, Brustwand V1–V6) für die
 *  „≥ 2 zusammenhängende Ableitungen“-Kriterien der ESC; je Paar die Region */
const CONTIGUOUS: [Lead, Lead, string][] = [
  ['aVL', 'I', 'Seitenwand'], ['II', 'aVF', 'Hinterwand (inferior)'], ['aVF', 'III', 'Hinterwand (inferior)'],
  ['V1', 'V2', 'Vorderwand'], ['V2', 'V3', 'Vorderwand'], ['V3', 'V4', 'Vorderwand'], ['V4', 'V5', 'Vorderwand'],
  ['V5', 'V6', 'Seitenwand'],
];

export function analyzeRekg(snap: RekgSnapData, patient: RekgPatient = {}): RekgAnalysis {
  // ohne Angabe nimmt Glasgow einen 50-jährigen Mann an (GAN S. 120)
  const female = patient.sex === 'weiblich';
  const age = patient.age ?? 50;
  const rate = snap.rate;
  const ms = (n: number) => Math.round((n / rate) * 1000);
  const S = (sec: number) => Math.round(sec * rate);
  const avail = snap.leads.filter((_, i) => snap.data[i].some((v) => Number.isFinite(v)));
  const sig = (l: Lead) => snap.data[snap.leads.indexOf(l)].map((v) => (Number.isFinite(v) ? v : 0));
  const detLead: Lead | undefined = avail.includes('II') ? 'II' : avail[0];
  if (!detLead) return failed(rate, [], 'Keine EKG-Ableitung vorhanden');

  // ── R-Zacken (Prinzip Pan-Tompkins): Bandpass ≈ 3–20 Hz (gleitende Mittel 25/150 ms) unterdrückt Muskelzittern,
  // Netzbrumm und Grundlinienschwankung; Steigungsenergie über alle Ableitungen summiert, 80 ms integriert;
  // Schwelle 30 % des Maximums, Refraktärzeit 250 ms
  const movAvg = (a: number[], r: number) => {
    const c = [0];
    for (const v of a) c.push(c[c.length - 1] + v);
    return a.map((_, i) => { const lo = Math.max(0, i - r), hi = Math.min(a.length - 1, i + r); return (c[hi + 1] - c[lo]) / (hi - lo + 1); });
  };
  const band = (a: number[]) => { const lo = movAvg(a, S(0.0125)), hi = movAvg(a, S(0.075)); return lo.map((v, i) => v - hi[i]); };
  const x = movAvg(sig(detLead), S(0.0125));
  const n = x.length;
  const e = new Array<number>(n).fill(0);
  for (const l of avail) {
    const y = band(sig(l));
    for (let i = 1; i < n - 1; i++) e[i] += (y[i + 1] - y[i - 1]) ** 2;
  }
  const es = movAvg(e, S(0.04));
  const thr = 0.3 * Math.max(...es);
  const base0 = median(x);
  const peaks: number[] = [];
  for (let i = 1; i < n - 1; i++) {
    if (es[i] < thr || es[i] < es[i - 1] || es[i] < es[i + 1]) continue;
    // auf das Extremum des Signals in ±60 ms verfeinern
    let r = i;
    for (let k = Math.max(0, i - S(0.06)); k <= Math.min(n - 1, i + S(0.06)); k++) if (Math.abs(x[k] - base0) > Math.abs(x[r] - base0)) r = k;
    if (peaks.length && r - peaks[peaks.length - 1] < S(0.25)) {
      if (Math.abs(x[r] - base0) > Math.abs(x[peaks[peaks.length - 1]] - base0)) peaks[peaks.length - 1] = r;
      continue;
    }
    peaks.push(r);
  }
  // flache Linie (Asystolie): jede Stelle wäre ein „Maximum“ – keine Schlagmarken auf dem Ausdruck
  if (thr <= 1e-6) return failed(rate, [], 'Keine regelmäßigen QRS-Komplexe erkannt');
  if (peaks.length < 3) return failed(rate, peaks, 'Keine regelmäßigen QRS-Komplexe erkannt');
  const rr = peaks.slice(1).map((p, i) => p - peaks[i]);
  const rrMed = median(rr);
  const rrCv = sd(rr) / mean(rr);
  // völlig unregelmäßig (Kammerflimmern): die Maxima sind keine QRS-Komplexe – keine Schlagmarken
  if (rrCv > 0.45) return failed(rate, [], 'Keine regelmäßigen QRS-Komplexe erkannt');

  // ── repräsentativer Schlag: Median aller vollständigen Schläge
  const pre = S(0.45), post = S(0.45), len = pre + post;
  const use = peaks.filter((p) => p - pre >= 0 && p + post <= n);
  if (use.length < 2) return failed(rate, peaks, 'Zu wenige QRS-Komplexe');
  const raw: Partial<Record<Lead, number[]>> = {};
  const rmsUv: Partial<Record<Lead, number>> = {};
  for (const l of avail) {
    const s = sig(l);
    const b = Array.from({ length: len }, (_, k) => median(use.map((p) => s[p - pre + k])));
    raw[l] = b;
    // Störsignal: Abweichung der Einzelschläge vom Median (RMS, µV)
    rmsUv[l] = Math.round(Math.sqrt(mean(use.flatMap((p) => b.map((v, k) => (s[p - pre + k] - v) ** 2)))) * 1000);
  }

  // ── QRS-Beginn/-Ende über die summierte Steigung aller Ableitungen (leicht geglättet, ≈ 8 ms, damit Reststörungen
  // im Medianschlag keine Steilheit vortäuschen; Amplituden werden ungeglättet gemessen)
  const sm = Object.fromEntries(avail.map((l) => [l, movAvg(raw[l]!, S(0.004))])) as Record<Lead, number[]>;
  const slope = Array.from({ length: len }, (_, k) => avail.reduce((a, l) => a + (k > 0 && k < len - 1 ? Math.abs(sm[l][k + 1] - sm[l][k - 1]) : 0), 0));
  let smax = 0;
  for (let k = pre - S(0.06); k <= pre + S(0.06); k++) smax = Math.max(smax, slope[k]);
  const quiet = S(0.016), sthr = 0.12 * smax;
  // vom ersten bzw. letzten steilen Anteil (≥ 40 % der Maximalsteigung) nach außen, bis die Steigung für 16 ms unter
  // 12 % bleibt – so auch bei breiten Komplexen, deren Gipfel selbst flach ist
  const steep = 0.4 * smax;
  let first = pre, last = pre;
  for (let k = pre - S(0.15); k <= pre + S(0.2); k++) if (slope[k] >= steep) { first = Math.min(first, k); last = Math.max(last, k); }
  let qrsOn = first;
  for (let k = first, run = 0; k > Math.max(0, first - S(0.12)); k--) { if (slope[k] < sthr) { if (++run >= quiet) { qrsOn = k + quiet; break; } } else run = 0; qrsOn = k; }
  let qrsOff = last;
  for (let k = last, run = 0; k < Math.min(len - 1, last + S(0.12)); k++) { if (slope[k] < sthr) { if (++run >= quiet) { qrsOff = k - quiet; break; } } else run = 0; qrsOff = k; }

  // Grundlinie je Ableitung: PQ-Strecke unmittelbar vor QRS-Beginn
  const beats: Partial<Record<Lead, number[]>> = {};
  for (const l of avail) {
    const b = raw[l]!;
    const bl = mean(b.slice(Math.max(0, qrsOn - S(0.024)), Math.max(1, qrsOn - S(0.008))));
    beats[l] = b.map((v) => v - bl);
  }
  const smooth = (a: number[], r: number) => a.map((_, i) => { let s = 0, c = 0; for (let k = Math.max(0, i - r); k <= Math.min(a.length - 1, i + r); k++) { s += a[k]; c++; } return s / c; });
  const mag = smooth(Array.from({ length: len }, (_, k) => avail.reduce((a, l) => a + Math.abs(beats[l]![k]), 0)), S(0.01));

  // ── T-Welle
  const tA = Math.min(len - 1, qrsOff + S(0.06)), tB = Math.min(len - 1, qrsOff + Math.min(S(0.45), Math.round(rrMed * 0.6)));
  let tPeak = tA;
  for (let k = tA; k <= tB; k++) if (mag[k] > mag[tPeak]) tPeak = k;
  let tEnd = tPeak;
  // T-Ende höchstens bis kurz vor die nächste Erregung (bei hoher Frequenz nicht in die folgende P-Welle laufen)
  const tLimit = Math.min(len - 1, qrsOn + rrMed - S(0.12));
  // … und an einer Senke stoppen, falls die folgende P-Welle die T-Welle berührt (hohe Frequenz, Wenckebach)
  while (tEnd < tLimit && mag[tEnd] > 0.15 * mag[tPeak] && !(mag[tEnd + 1] > mag[tEnd] && tEnd > tPeak + S(0.04))) tEnd++;
  let tOn = tPeak;
  while (tOn > qrsOff && mag[tOn] > 0.3 * mag[tPeak]) tOn--;

  // ── P-Welle
  // Suchfenster nach dem T-Ende des vorangehenden Schlags; Rhythmen ohne übergeleitete P-Welle (laut Modell) ohne P
  const pA = Math.max(0, qrsOn - S(0.3), tEnd - rrMed + S(0.02)), pB = Math.max(0, qrsOn - S(0.03));
  let pPeak = pA;
  for (let k = pA; k <= pB; k++) if (mag[k] > mag[pPeak]) pPeak = k;
  const noP = !!snap.truth && (snap.truth.paced || ['AF', 'AFL', 'SVT', 'IVR', 'VT', 'AVB3'].includes(snap.truth.rhythm));
  const pPresent = !noP && mag[pPeak] > Math.max(0.02 * avail.length, 0.2 * mag[tPeak]) && pB > pA;
  let pOn: number | null = null, pOff: number | null = null;
  if (pPresent) {
    // P-Beginn: bis 25 % der Gipfelhöhe, höchstens bis zur Senke vor der P-Welle (nicht in die T-Welle hinein)
    let a = pPeak; while (a > 0 && mag[a] > 0.25 * mag[pPeak] && !(mag[a - 1] > mag[a])) a--;
    let b = pPeak; while (b < qrsOn && mag[b] > 0.25 * mag[pPeak]) b++;
    pOn = a; pOff = Math.min(b, qrsOn - 1);
  }

  const rrMs = Math.round((rrMed / rate) * 1000);
  // Kammerfrequenz aus dem mittleren RR-Abstand (bei unregelmäßigem Rhythmus wie Wenckebach/Vorhofflimmern korrekt)
  const rrMeanMs = (mean(rr) / rate) * 1000;
  const qt = ms(tEnd - qrsOn);
  // QTc nach Hodges (Glasgow-Programm): QT + 1,75 · (HF − 60); Bazett überkorrigiert bei hoher Frequenz
  const qtc = Math.round(qt + 1.75 * (60000 / rrMs - 60));
  const qtNorm = 390 * Math.sqrt(rrMs / 1000);
  const dur = {
    p: pOn !== null && pOff !== null ? ms(pOff - pOn) : null,
    pr: pOn !== null ? ms(qrsOn - pOn) : null,
    qrs: ms(qrsOff - qrsOn), qt, qtc, st: ms(Math.max(0, tOn - qrsOff)), t: ms(tEnd - tOn), qtr: Math.round((qt / qtNorm) * 100),
  };

  // ── Messwerte je Ableitung
  const uv = (v: number) => Math.round(v * 1000);
  const area = (b: number[], a: number, z: number) => { let s = 0; for (let k = a; k < z; k++) s += b[k]; return (s * 1000 * 1000) / rate; }; // µV·ms
  const leads: Partial<Record<Lead, LeadMeasure>> = {};
  const morph = (b: number[], a: number, z: number, flat: number) => {
    let mx = 0, mn = 0; for (let k = a; k < z; k++) { mx = Math.max(mx, b[k]); mn = Math.min(mn, b[k]); }
    if (mx < flat && -mn < flat) return 0;
    if (mx > 0.3 * Math.max(mx, -mn) && -mn > 0.3 * Math.max(mx, -mn)) return 2;
    return mx >= -mn ? 1 : -1;
  };
  for (const l of avail) {
    const b = beats[l]!;
    // Wellen im QRS: Abschnitte gleichen Vorzeichens mit mindestens 50 µV
    const waves: { sign: number; a: number; z: number; ext: number }[] = [];
    for (let k = qrsOn; k <= qrsOff; k++) {
      const sg = b[k] >= 0 ? 1 : -1;
      const last = waves[waves.length - 1];
      if (last && last.sign === sg) { last.z = k; if (Math.abs(b[k]) > Math.abs(last.ext)) last.ext = b[k]; }
      else waves.push({ sign: sg, a: k, z: k, ext: b[k] });
    }
    const sigW = waves.filter((v) => Math.abs(v.ext) >= 0.05);
    const firstPos = sigW.findIndex((v) => v.sign > 0);
    const q = firstPos > 0 ? sigW[0] : firstPos === -1 && sigW.length ? sigW[0] : null;
    const r = firstPos >= 0 ? sigW[firstPos] : null;
    const s = r ? sigW.slice(firstPos + 1).find((v) => v.sign < 0) ?? null : null;
    const r2 = s ? sigW.slice(sigW.indexOf(s) + 1).find((v) => v.sign > 0) ?? null : null;
    const config = !r ? 'QS' : `${q ? 'Q' : ''}R${s ? 'S' : ''}${r2 ? 'R' : ''}`;
    const j20 = Math.min(len - 1, qrsOff + S(0.02)), j80 = Math.min(len - 1, qrsOff + S(0.08));
    let tPos = 0, tNeg = 0, lt = tPeak;
    for (let k = tOn; k <= tEnd; k++) { tPos = Math.max(tPos, b[k]); tNeg = Math.min(tNeg, b[k]); if (Math.abs(b[k]) > Math.abs(b[lt])) lt = k; }
    // QT je Ableitung (für die QT-Dispersion): T-Ende dieser Ableitung
    let le = lt; while (le < len - 1 && Math.abs(b[le]) > 0.15 * Math.abs(b[lt])) le++;
    let pExt = 0;
    if (pOn !== null && pOff !== null) for (let k = pOn; k <= pOff; k++) if (Math.abs(b[k]) > Math.abs(pExt)) pExt = b[k];
    const qAmp = q ? uv(q.ext) : 0, rAmp = r ? uv(r.ext) : 0, sAmp = s ? uv(s.ext) : 0;
    const wd = (v: typeof q) => (v ? ms(v.z - v.a + 1) : 0);
    const pa = pOn !== null && pOff !== null ? area(b, pOn, pOff + 1) : 0;
    leads[l] = {
      config, qDur: wd(q), qAmp, rDur: wd(r), rAmp, sDur: wd(s), sAmp,
      // ST-Pegel als Mittel über ±4 ms um den Messpunkt (Reststörungen des Medianschlags)
      st: uv(mean(b.slice(Math.max(0, j20 - S(0.004)), j20 + S(0.004) + 1))), st80: uv(mean(b.slice(Math.max(0, j80 - S(0.004)), j80 + S(0.004) + 1))), tPos: uv(tPos), tNeg: uv(tNeg),
      pExt: uv(pExt), pArea: Math.round(pa / 20), pInt: Math.round(pa * 0.01),
      pMorph: pOn !== null && pOff !== null ? morph(b, pOn, pOff + 1, 0.02) : 0, tMorph: morph(b, tOn, tEnd + 1, 0.03),
      qrsInt: Math.round(area(b, qrsOn, qrsOff + 1) * 0.01), stInt: Math.round(area(b, qrsOff, tEnd + 1) * 0.01),
      qr: rAmp ? Math.abs(qAmp) / rAmp : 0, rs: sAmp ? rAmp / Math.abs(sAmp) : 0,
      qt: Math.abs(b[lt]) > 0.03 ? ms(le - qrsOn) : null,
    };
  }

  // ── Achsen (frontal, aus den Flächen in I und aVF)
  const ax = (a: number | null, z: number | null) => {
    if (a === null || z === null || !beats.I || !beats.aVF) return null;
    return deg(area(beats.aVF, a, z + 1), area(beats.I, a, z + 1));
  };
  const axes = { p: ax(pOn, pOff), qrs: ax(qrsOn, qrsOff), t: ax(tOn, tEnd) };

  // ── Spannungen, QT-Dispersion, Q-Zacken, ST
  const L = (l: Lead) => leads[l];
  // Sokolow-Lyon-Index: SV1 + RV5 oder RV6 (der größere), > 3,5 mV
  const sokolow = Math.abs(L('V1')?.sAmp ?? 0) + Math.max(L('V5')?.rAmp ?? 0, L('V6')?.rAmp ?? 0);
  const disp = (set: Lead[]) => { const v = set.map((l) => L(l)?.qt).filter((q): q is number => q !== null && q !== undefined); return { std: Math.round(sd(v)), max: v.length ? Math.max(...v) - Math.min(...v) : 0, n: v.length, of: set.length }; };
  // pathologische Q-Zacken (ESC/4. universelle Infarktdefinition 2018): V2–V3 Q ≥ 20 ms oder QS; I, II, aVL, aVF,
  // V4–V6 Q ≥ 30 ms und ≥ 0,1 mV tief oder QS – jeweils in ≥ 2 benachbarten Ableitungen. III, aVR und V1 ausgenommen
  // (dort Q/QS auch normal); ein QS-Komplex zählt erst ab 0,1 mV Tiefe (kleine isoelektrische Komplexe nicht)
  const pathQ = (l: Lead) => {
    const m = L(l);
    if (!m || l === 'III' || l === 'aVR' || l === 'V1') return false;
    const deep = Math.abs(m.qAmp) >= 100;
    if (m.config === 'QS') return deep;
    return ['V2', 'V3'].includes(l) ? m.qDur >= 20 && Math.abs(m.qAmp) > 0 : m.qDur >= 30 && deep;
  };
  const pairs = (f: (l: Lead) => boolean) => CONTIGUOUS.filter(([a, b]) => f(a) && f(b));
  const qWaves = [...new Set(pairs(pathQ).flatMap(([a, b]) => [a, b]))];
  // ST-Senkung ≥ 0,05 mV in ≥ 2 benachbarten Ableitungen (ESC)
  const rLoss = [...new Set(pairs((l) => l !== 'aVR' && (L(l)?.st ?? 0) <= -50).flatMap(([a, b]) => [a, b]))];
  // STEMI (ESC 2023): neue ST-Hebung am J-Punkt in ≥ 2 benachbarten Ableitungen, ≥ 0,1 mV; in V2–V3 ≥ 0,2 mV bei
  // Männern ≥ 40 J., ≥ 0,25 mV bei Männern < 40 J., ≥ 0,15 mV bei Frauen
  const v23 = female ? 150 : age < 40 ? 250 : 200;
  const elev = (l: Lead) => (L(l)?.st ?? 0) >= (l === 'V2' || l === 'V3' ? v23 : 100);
  const hit = [...new Set(pairs(elev).map(([, , region]) => region))];
  const stemi = hit.length ? hit.join(', ') : null;
  const noiseUv = Math.round(median(Object.values(rmsUv) as number[]));

  // ── Interpretation (Glasgow-Analyseergebnis)
  const hr = Math.round(60000 / rrMeanMs);
  const regular = rrCv < 0.15;
  const fromModel = snap.truth ? rhythmStatements(snap.truth, hr) : [];
  const rhythm: string[] = [...fromModel];
  if (!rhythm.length) {
    if (pPresent && regular) rhythm.push(hr < 60 ? 'Sinusbradykardie' : hr > 100 ? 'Sinustachykardie' : 'Sinusrhythmus');
    else if (!regular) rhythm.push(pPresent ? 'Sinusrhythmus mit Arrhythmie' : 'Vorhofflimmern');
    else if (dur.qrs >= 120) rhythm.push(hr > 100 ? 'Breitkomplextachykardie' : 'Ventrikulärer Rhythmus');
    else rhythm.push(hr > 100 ? 'Supraventrikuläre Tachykardie' : 'Junktionaler Rhythmus');
  }
  // breite bzw. ventrikulär/schrittmacher-erregte Komplexe: Infarkt-, Hypertrophie-, Achsen- und QT-Kriterien gelten
  // nicht (sekundäre Erregungsrückbildungsstörung) und werden nicht beurteilt
  const ventricular = !!snap.truth?.paced || ['IVR', 'VT', 'AVB3'].includes(snap.truth?.rhythm ?? '') || dur.qrs >= 120;
  const findings: string[] = [];
  if (pPresent && dur.pr !== null && dur.pr > 200 && !rhythm.some((r) => r.startsWith('AV-Block'))) findings.push('AV-Block I. Grades');
  if (dur.qrs >= 120 && !snap.truth?.paced && !['IVR', 'VT', 'AVB3'].includes(snap.truth?.rhythm ?? '') && !rhythm[0].startsWith('Ventrik') && !rhythm[0].startsWith('Breit')) findings.push('Verbreiterter QRS-Komplex');
  if (!ventricular) {
    // verlängerte QTc: Männer > 450 ms, Frauen > 460 ms (AHA/ACCF/HRS 2009); oberhalb 120/min sind die
    // Korrekturformeln unzuverlässig, bei Flattern/Flimmern ist das T-Ende nicht abgrenzbar – dann keine Aussage
    const qtAssessable = hr <= 120 && !['AF', 'AFL'].includes(snap.truth?.rhythm ?? '');
    if (qtAssessable && qtc > (female ? 460 : 450)) findings.push('Verlängertes QT-Intervall');
    if (axes.qrs !== null && axes.qrs < -30) findings.push('Linksabweichung der Herzachse');
    if (axes.qrs !== null && axes.qrs > 90) findings.push('Rechtsabweichung der Herzachse');
    if (sokolow > 3500) findings.push('Linksventrikuläre Hypertrophie möglich');
    if (stemi) { findings.push(`ST-Hebung ${stemi}`); findings.push('*** Akuter Myokardinfarkt möglich ***'); }
    // Flatterwellen verformen die ST-Strecke: dort keine Ischämie-Aussage
    else if (rLoss.length && snap.truth?.rhythm !== 'AFL') findings.push('ST-Senkung, Ischämie möglich');
    if (qWaves.length && !stemi) findings.push('Q-Zacken, alter Infarkt möglich');
  }
  const sinusOnly = rhythm.length === 1 && ['Sinusrhythmus', 'Sinusbradykardie', 'Sinustachykardie'].includes(rhythm[0]);
  const borderline = rhythm[0] === 'Sinusbradykardie' || rhythm[0] === 'Sinustachykardie';
  const summary = findings.length || !sinusOnly ? 'Abnormales EKG' : borderline ? 'Grenzwertiges EKG' : 'Normales EKG';

  return {
    ok: true, rate, rPeaks: peaks, rrMs, hr, hrv: Math.round(sd(rr.map((v) => (v / rate) * 1000))),
    pre, post, beats, fid: { pOn, pOff, qrsOn, qrsOff, tOn, tEnd }, dur, axes, steiltyp: steiltypOf(axes.qrs), leads,
    noiseUv, rmsUv, sokolow, lvh: Math.round(sokolow / 15.2),
    qtDisp: { all: disp(INDEP), chest: disp(CHEST) },
    qWaves: ventricular ? [] : qWaves, rLoss: ventricular ? [] : rLoss, stemi: ventricular ? null : stemi, rhythm, findings, summary,
  };
}

export const REKG_LIMB = LIMB;
export const REKG_CHEST = CHEST;
