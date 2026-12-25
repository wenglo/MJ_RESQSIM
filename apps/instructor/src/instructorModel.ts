/**
 * Instruktor: Logik ohne Oberfläche (testbar ohne Browser).
 *  - Entwurf: Änderungen am Patienten sammeln, medizinisch widerspruchsfrei wie im Gerät (normalizePatient)
 *  - Vorlagen (Szenario-Zustände)
 *  - Ereignisverlauf (Gerät + Marker/Notizen des Instruktors), Szenariouhr, Protokoll für die Nachbesprechung
 */
import { DEFAULT_PATIENT, normalizePatient, RHYTHM_HR, RHYTHMS, rhythmDef } from '@resqsim/sim-core';
import type { PatientState, RhythmId } from '@resqsim/sim-core';
import type { DeviceEvent } from '@resqsim/web-shared/control';

export type P = PatientState;
export type NumKey = { [K in keyof P]: P[K] extends number ? K : never }[keyof P];

/** Wertebereiche und Darstellung der einstellbaren Zahlenwerte */
export const SPEC: Partial<Record<NumKey, { min: number; max: number; step: number; label: string; unit: string; dec?: number }>> = {
  hr: { min: 20, max: 250, step: 1, label: 'HF', unit: '/min' },
  spo2: { min: 50, max: 100, step: 1, label: 'SpO₂', unit: '%' },
  etco2: { min: 0, max: 80, step: 1, label: 'etCO₂', unit: 'mmHg' },
  rr: { min: 0, max: 50, step: 1, label: 'AF', unit: '/min' },
  sys: { min: 40, max: 260, step: 1, label: 'RR sys', unit: 'mmHg' },
  dia: { min: 20, max: 160, step: 1, label: 'RR dia', unit: 'mmHg' },
  temp1: { min: 20, max: 42, step: 0.1, label: 'Temperatur', unit: '°C', dec: 1 },
  perfusionIndex: { min: 0.1, max: 10, step: 0.1, label: 'Perfusionsindex', unit: '%', dec: 1 },
  vfAmplitudeMv: { min: 0.05, max: 1.2, step: 0.05, label: 'VF-Amplitude', unit: 'mV', dec: 2 },
  pvcPerMin: { min: 0, max: 20, step: 1, label: 'VES', unit: '/min' },
  stElevationMv: { min: 0, max: 0.4, step: 0.05, label: 'ST-Hebung inferior', unit: 'mV', dec: 2 },
  muscleArtifact: { min: 0, max: 1, step: 0.1, label: 'Muskelzittern', unit: '', dec: 1 },
  motionArtifact: { min: 0, max: 1, step: 0.1, label: 'Bewegung / Transport', unit: '', dec: 1 },
  cprRate: { min: 80, max: 140, step: 5, label: 'Kompressionsfrequenz', unit: '/min' },
  cprDepthCm: { min: 2, max: 8, step: 0.5, label: 'Kompressionstiefe', unit: 'cm', dec: 1 },
  cvp: { min: -5, max: 30, step: 1, label: 'ZVD, Mitteldruck', unit: 'mmHg' },
  icp: { min: 0, max: 60, step: 1, label: 'Hirndruck (ICP), Mitteldruck', unit: 'mmHg' },
  pacingThresholdMa: { min: 10, max: 150, step: 5, label: 'Pacing-Schwelle', unit: 'mA' },
};
export const fmt = (k: NumKey, v: number) => (SPEC[k]?.dec ? v.toFixed(SPEC[k]!.dec).replace('.', ',') : String(Math.round(v)));
export const clampKey = (k: NumKey, v: number) => {
  const s = SPEC[k]!;
  const q = Math.round(v / s.step) * s.step;
  return Math.min(s.max, Math.max(s.min, Math.round(q * 100) / 100));
};
const SINUS = new Set<RhythmId>(['SR', 'SB', 'ST']);
/** zulässige Kammerfrequenz des Rhythmus; Sinusrhythmen benennt das Gerät nach der Frequenz um; null = keine Frequenz */
export function hrRange(r: RhythmId): [number, number] | null {
  if (r === 'VF' || r === 'ASY') return null;
  if (SINUS.has(r)) return [20, 220];
  return RHYTHM_HR[r] ?? [20, 250];
}
export const hasRate = (p: P) => hrRange(p.rhythm) !== null;
/** Puls und damit SpO₂, Blutdruck, Pleth: nur bei geordnetem Rhythmus mit Auswurf */
export const perfused = (p: P) => p.pulse && rhythmDef(p.rhythm).organized;

// ───────── Entwurf ─────────
const sameVal = (a: unknown, b: unknown) => (typeof a === 'number' && typeof b === 'number' ? Math.abs(a - b) < 1e-9 : a === b);
export function diffState(target: P, base: P): Partial<P> {
  const d: Partial<P> = {};
  for (const k of Object.keys(target) as (keyof P)[]) if (!sameVal(target[k], base[k])) (d as Record<string, unknown>)[k] = target[k];
  return d;
}
export const full = (p: Partial<P>): P => ({ ...DEFAULT_PATIENT, ...p });

/** Änderungen am Patienten, die erst mit „Senden“ wirksam werden. Der Entwurf ist immer ein Zustand, den das Gerät
 *  unverändert übernimmt (gleiche Regeln wie Physiology.set: Standardfrequenz beim Rhythmuswechsel, Normalisierung). */
/** Undo of a send: the device's target values of the sent keys before it (rhythm and rate stay a pair) */
export function undoPayload(before: P, sent: Partial<P>): Partial<P> {
  const keys = new Set(Object.keys(sent) as (keyof P)[]);
  if (keys.has('rhythm') || keys.has('hr')) { keys.add('rhythm'); keys.add('hr'); }
  const out: Partial<P> = {};
  for (const k of keys) (out as Record<string, unknown>)[k] = before[k];
  return out;
}

export class Draft {
  /** Zielzustand des Geräts: aktueller Patient mit den Endwerten laufender Übergänge und gesendeten, vom Gerät noch
   *  nicht bestätigten Werten – Bezug für den Entwurf und die Anzeige (kein Zurückspringen nach „Senden“) */
  base: P = { ...DEFAULT_PATIENT };
  /** tatsächlicher Patient im Gerät (während eines Übergangs auf dem Weg zum Ziel) */
  live: P = { ...DEFAULT_PATIENT };
  d: Partial<P> = {};
  /** gesendet, aber vom Gerät noch nicht gemeldet: Wert und Sendezeit (Gerätezeit ms) */
  fly: Partial<Record<keyof P, { v: unknown; at: number }>> = {};
  current(): P { return { ...this.base, ...this.d }; }
  val<K extends keyof P>(k: K): P[K] { return this.current()[k]; }
  pending(k: keyof P) { return k in this.d; }
  /** Anzahl geänderter Werte (Temperatur T2 folgt T1 und zählt nicht) */
  count() { return Object.keys(this.d).filter((k) => k !== 'temp2').length; }
  set<K extends keyof P>(k: K, v: P[K]) {
    const t: P = { ...this.current(), [k]: v };
    // Rhythmuswechsel: typische Frequenz des neuen Rhythmus (wie das Gerät ohne Frequenzvorgabe); zurück zum
    // Rhythmus des Geräts: dessen Frequenz
    if (k === 'rhythm') t.hr = this.base.rhythm === v ? this.base.hr : rhythmDef(v as RhythmId).defaultHr;
    if (k === 'temp1') t.temp2 = Math.round(((v as number) - 0.2) * 10) / 10;
    this.d = diffState(normalizePatient(t), this.base);
  }
  /** Vorlage laden: vollständiger Zielzustand */
  load(p: Partial<P>) { this.d = diffState(normalizePatient(full(p)), this.base); }
  /** neuer Gerätezustand (live: Patient, to: Ziele laufender Übergänge, now: Gerätezeit): erreichte Werte sind kein
   *  Entwurf mehr; gesendete Werte gelten, bis das Gerät sie meldet (höchstens FLY_MS – dann gilt das Gerät) */
  setBase(live: P, to: Partial<P> = {}, now = 0) {
    this.live = { ...live };
    const t: P = { ...live, ...to };
    for (const k of Object.keys(this.fly) as (keyof P)[]) {
      const f = this.fly[k]!;
      if (sameVal(t[k], f.v) || now - f.at > Draft.FLY_MS || now < f.at - Draft.FLY_MS) delete this.fly[k];
      else (t as unknown as Record<string, unknown>)[k] = f.v;
    }
    // Ziel nach Geräteregeln (z. B. Sinusrhythmus heißt nach der Ziel-Frequenz)
    this.base = Object.keys(to).length || Object.keys(this.fly).length ? normalizePatient(t) : t;
    for (const k of Object.keys(this.d) as (keyof P)[]) if (sameVal(this.d[k], this.base[k])) delete this.d[k];
  }
  static FLY_MS = 3000;
  /** gesendet (Gerätezeit at): neues Ziel sofort übernehmen, Entwurf dieser Werte erledigt */
  sent(p: Partial<P>, at: number) {
    for (const [k, v] of Object.entries(p) as [keyof P, unknown][]) {
      this.fly[k] = { v, at };
      delete this.d[k];
    }
    this.base = normalizePatient({ ...this.base, ...p });
    for (const k of Object.keys(this.d) as (keyof P)[]) if (sameVal(this.d[k], this.base[k])) delete this.d[k];
  }
  clear() { this.d = {}; }
  /** zum Senden: Entwurf; Rhythmuswechsel immer mit Frequenz, damit das Gerät nicht die Standardfrequenz setzt */
  payload(): Partial<P> {
    const p = { ...this.d };
    if (p.rhythm !== undefined && p.hr === undefined) p.hr = this.current().hr;
    return p;
  }
}

// ───────── Vorlagen ─────────
/** reset: Vorlage ersetzt den ganzen Zustand (Ausgangszustand), sonst gelten die Regeln von presetTarget */
export interface Preset { name: string; group: string; note?: string; p: Partial<P>; user?: boolean; reset?: boolean }
const noPulse: Partial<P> = { pulse: false, rr: 0, cpr: false };
/** Werte medizinisch geprüft (ERC 2021, Lehrbuchwerte); etCO₂ ohne Kreislauf ohne HLW ≈ 0–10 mmHg */
export const PRESETS: Preset[] = [
  { group: 'Kreislauf & Atmung', name: 'Ausgangszustand', note: 'stabil', p: {}, reset: true },
  { group: 'Kreislauf & Atmung', name: 'Sinustachykardie', p: { rhythm: 'ST', hr: 132, sys: 104, dia: 64, spo2: 93, rr: 24, etco2: 31 } },
  { group: 'Kreislauf & Atmung', name: 'Hypoxie', p: { rhythm: 'ST', hr: 116, spo2: 82, rr: 30, etco2: 29, perfusionIndex: 1.2 } },
  { group: 'Kreislauf & Atmung', name: 'Hypovolämischer Schock', p: { rhythm: 'ST', hr: 128, sys: 78, dia: 48, spo2: 94, rr: 26, etco2: 27, perfusionIndex: 0.5, temp1: 36.1 } },
  { group: 'Kreislauf & Atmung', name: 'Hypertensiver Notfall', p: { rhythm: 'SR', hr: 94, sys: 214, dia: 118, spo2: 96, rr: 18 } },
  { group: 'Kreislauf & Atmung', name: 'Asthmaanfall', note: 'Obstruktion', p: { rhythm: 'ST', hr: 124, sys: 138, dia: 84, spo2: 88, rr: 32, etco2: 44, co2Obstruction: true } },
  { group: 'Kreislauf & Atmung', name: 'Lungenembolie', p: { rhythm: 'ST', hr: 118, sys: 92, dia: 60, spo2: 86, rr: 28, etco2: 24, perfusionIndex: 1.0 } },
  { group: 'Kreislauf & Atmung', name: 'Opioid-Intoxikation', note: 'Hypoventilation', p: { rhythm: 'SB', hr: 56, sys: 102, dia: 64, spo2: 84, rr: 6, etco2: 62 } },
  { group: 'Kreislauf & Atmung', name: 'Unterkühlung mit Kältezittern', p: { rhythm: 'SR', hr: 96, sys: 142, dia: 88, spo2: 93, rr: 22, etco2: 34, perfusionIndex: 0.5, temp1: 34.2, muscleArtifact: 0.7 } },
  { group: 'Rhythmusstörungen', name: 'Bradykardie AV-Block III°', p: { rhythm: 'AVB3', hr: 32, sys: 74, dia: 42, spo2: 90, etco2: 33, perfusionIndex: 0.9 } },
  { group: 'Rhythmusstörungen', name: 'Vorhofflimmern, tachykard', p: { rhythm: 'AF', hr: 148, sys: 98, dia: 66, spo2: 94 } },
  { group: 'Rhythmusstörungen', name: 'SVT', p: { rhythm: 'SVT', hr: 192, sys: 92, dia: 60, spo2: 95 } },
  { group: 'Rhythmusstörungen', name: 'Inferiorer STEMI', p: { rhythm: 'SR', hr: 88, stElevationMv: 0.3, sys: 142, dia: 90, spo2: 94, pvcPerMin: 4 } },
  { group: 'Rhythmusstörungen', name: 'VT mit Puls', p: { rhythm: 'VT', hr: 178, sys: 84, dia: 50, spo2: 91, perfusionIndex: 0.8 } },
  { group: 'Reanimation', name: 'Pulslose VT', note: 'schockbar', p: { rhythm: 'VT', hr: 205, ...noPulse, etco2: 15 } },
  { group: 'Reanimation', name: 'Kammerflimmern', note: 'schockbar', p: { rhythm: 'VF', vfAmplitudeMv: 0.5, ...noPulse, etco2: 12 } },
  { group: 'Reanimation', name: 'Feines Kammerflimmern', note: 'schockbar', p: { rhythm: 'VF', vfAmplitudeMv: 0.1, ...noPulse, etco2: 10 } },
  { group: 'Reanimation', name: 'Asystolie', note: 'nicht schockbar', p: { rhythm: 'ASY', ...noPulse, etco2: 8 } },
  { group: 'Reanimation', name: 'PEA', note: 'nicht schockbar', p: { rhythm: 'SB', hr: 54, ...noPulse, etco2: 10 } },
  { group: 'Reanimation', name: 'ROSC', p: { rhythm: 'ST', hr: 112, pulse: true, sys: 94, dia: 58, spo2: 92, etco2: 44, rr: 12, cpr: false } },
];
export const preset = (name: string) => PRESETS.find((p) => p.name === name)!;
/** Schnellwahl (wirkt sofort): Name der Vorlage */
export const QUICK: { label: string; sub: string; preset: string }[] = [
  { label: 'VF', sub: 'Kammer\u00adflimmern', preset: 'Kammerflimmern' },
  { label: 'pVT', sub: 'pulslose VT', preset: 'Pulslose VT' },
  { label: 'ASY', sub: 'Asystolie', preset: 'Asystolie' },
  { label: 'PEA', sub: 'PEA', preset: 'PEA' },
  { label: 'ROSC', sub: 'ROSC', preset: 'ROSC' },
];
/** Thoraxkompressionen: Beginn/Ende. Unter HLW erzeugt das Herzzeitvolumen etCO₂ 10–20 mmHg (ERC 2021: Ziel > 20 ist
 *  Zeichen guter Qualität); der Instruktor passt den Wert bei Bedarf an. Ohne Kreislauf ändert sich nur die Kompression. */
export function cprToggle(cur: P): Partial<P> {
  // Beginn im Kreislaufstillstand ohne Beatmung: das Team beatmet mit (ERC 2021: 30:2, mit Atemwegssicherung 10/min).
  // Ohne Beatmung zeigt die Kapnografie 0 – unter HLW mit Beatmung 10–20 mmHg.
  if (!cur.cpr && !perfused(cur) && cur.rr <= 0) return { cpr: true, rr: 10 };
  return { cpr: !cur.cpr };
}

/** Größen, die sich nicht sprunghaft mit einem neuen Zustand ändern (Körpertemperatur, Zittern, Transport) oder die
 *  das Team bzw. die Umgebung bestimmt (Kompressionsqualität, Schrittmacherschwelle, Drücke): bleiben erhalten,
 *  sofern die Vorlage sie nicht ausdrücklich setzt. */
const BACKGROUND: (keyof P)[] = ['temp1', 'temp2', 'muscleArtifact', 'motionArtifact', 'cprRate', 'cprDepthCm', 'pacingThresholdMa', 'pacingMechanicalCapture', 'implantedPacer', 'cvp', 'icp'];
/** Zielzustand einer Vorlage ausgehend vom aktuellen Zustand – medizinische Regeln:
 *  - Hintergrundgrößen (Temperatur …) bleiben, s. BACKGROUND
 *  - Rhythmuswechsel innerhalb des Kreislaufstillstands (PEA → VF …): Kompressionen und Beatmung des Teams laufen weiter
 *  - Stillstand und ROSC: eine ST-Hebung (Infarkt) besteht fort
 *  Ergebnis ist normalisiert, also genau der Zustand, den das Gerät übernimmt. */
export function presetTarget(cur: P, p: Partial<P>, reset = false): P {
  if (reset) return normalizePatient(full(p));
  const t = full(p);
  for (const k of BACKGROUND) if (!(k in p)) (t as unknown as Record<string, unknown>)[k] = cur[k];
  const arrestNow = !perfused(cur), arrestNext = !perfused(t);
  if (arrestNow && arrestNext) { t.cpr = cur.cpr; t.rr = cur.rr; }
  if ((arrestNow || arrestNext) && !('stElevationMv' in p)) t.stElevationMv = cur.stElevationMv;
  return normalizePatient(t);
}

export function presetUserStore(raw: string | null): Preset[] {
  try {
    const l = JSON.parse(raw ?? '[]') as { name?: unknown; p?: unknown }[];
    return Array.isArray(l) ? l.filter((x) => typeof x?.name === 'string' && x.name && x.p && typeof x.p === 'object').map((x) => ({ name: String(x.name).slice(0, 60), group: 'Eigene Zustände', p: cleanPatient(x.p), user: true })) : [];
  } catch { return []; }
}
/** Patientenwerte aus fremden Daten: nur bekannte Größen mit passendem Typ und endlichen Zahlen, gültiger Rhythmus */
export function cleanPatient(x: unknown): Partial<P> {
  const out: Record<string, unknown> = {};
  if (!x || typeof x !== 'object') return out;
  const def = DEFAULT_PATIENT as unknown as Record<string, unknown>;
  for (const [k, v] of Object.entries(x)) {
    if (!(k in def) || typeof v !== typeof def[k] || (typeof v === 'number' && !Number.isFinite(v))) continue;
    if (Array.isArray(def[k]) || (typeof v === 'object' && v !== null)) continue;
    out[k] = v;
  }
  if (out.rhythm !== undefined && !RHYTHMS.some((r) => r.id === out.rhythm)) delete out.rhythm;
  return out as Partial<P>;
}
export const presetUserSave = (l: Preset[]) => JSON.stringify(l.filter((x) => x.user).map(({ name, p }) => ({ name, p })));
/** Zustand als Vorlage: nur Abweichungen vom Ausgangszustand */
export const presetFrom = (name: string, cur: P): Preset => ({ name, group: 'Eigene Zustände', p: diffState(cur, DEFAULT_PATIENT), user: true });

// ───────── Szenariouhr ─────────
/** Szenariozeit: läuft in Abschnitten (Start/Stopp); Ereignisse erhalten die Szenariozeit ihres Zeitpunkts */
export class ScenarioClock {
  segs: { from: number; to: number | null }[] = [];
  get running() { return this.segs.length > 0 && this.segs[this.segs.length - 1].to === null; }
  get started() { return this.segs.length > 0; }
  start(now: number) { if (!this.running) this.segs.push({ from: now, to: null }); }
  stop(now: number) { if (this.running) this.segs[this.segs.length - 1].to = now; }
  toggle(now: number) { if (this.running) this.stop(now); else this.start(now); }
  reset() { this.segs = []; }
  /** Szenariozeit (ms) zum Zeitpunkt at; null vor dem ersten Start */
  at(at: number, now = at): number | null {
    if (!this.started || at < this.segs[0].from) return null;
    let ms = 0;
    for (const s of this.segs) ms += Math.max(0, Math.min(at, s.to ?? now) - s.from);
    return ms;
  }
  elapsed(now: number) { return this.at(now, now) ?? 0; }
}
export const hms = (ms: number) => {
  const s = Math.floor(ms / 1000);
  return [Math.floor(s / 3600), Math.floor(s / 60) % 60, s % 60].map((n) => String(n).padStart(2, '0')).join(':');
};
export const mmss = (ms: number) => {
  const s = Math.floor(ms / 1000);
  const h = Math.floor(s / 3600);
  return `${h ? `${h}:` : ''}${String(Math.floor(s / 60) % 60).padStart(h ? 2 : 1, '0')}:${String(s % 60).padStart(2, '0')}`;
};

// ───────── Verlauf ─────────
export type FeedLevel = DeviceEvent['level'] | 'marker' | 'instr';
export interface FeedItem { key: string; at: number; text: string; level: FeedLevel; type: string; k?: string; /** markers: what the instructor said about it */ mark?: MarkInfo }
/** Marker: the moment counts first, tone, dose and note may follow later */
export interface MarkInfo { tone?: 'pos' | 'neg'; drug?: string; note?: string }
export const TONE_LABEL = { pos: 'Gut', neg: 'Ansprechen' } as const;
const markText = (n: number, m: MarkInfo) => {
  const parts = [m.tone && TONE_LABEL[m.tone], m.drug, m.note].filter(Boolean);
  return `Marker ${n}${parts.length ? `: ${parts.join(' · ')}` : ''}`;
};
/** parts of a marker text without number („Marker 3: Gut · Sauerstoff“ → Gut, Sauerstoff) */
export const markParts = (text: string) => text.replace(/^Marker \d+(: |$)/, '').split(' · ').map((x) => x.trim()).filter(Boolean);
export type FeedFilter = 'all' | 'therapy' | 'alarm' | 'instr';
/** Journal display: instructor changes of the same value in quick succession (≤ windowMs apart, only one number
 *  differs) become one row „HF 120 → 125 → 130“ at the time of the latest; device events and everything else stay.
 *  list: newest first. */
export function collapseFeed(list: readonly FeedItem[], windowMs = 60_000): FeedItem[] {
  const NUM = /\d+(?:[.,]\d+)?/g;
  const shape = (t: string) => t.replace(NUM, '#');
  const out: FeedItem[] = [];
  let run: FeedItem[] = [];
  const flush = () => {
    if (!run.length) return;
    if (run.length === 1) { out.push(run[0]); run = []; return; }
    const nums = run.map((e) => e.text.match(NUM) ?? []);
    const diff = nums[0].map((_, i) => nums.some((n) => n[i] !== nums[0][i]));
    const seq = [...run].reverse();
    let n = -1;
    const text = seq[0].text.replace(NUM, (m) => { n++; return diff[n] ? seq.map((e) => (e.text.match(NUM) ?? [])[n]).join(' → ') : m; });
    out.push({ ...run[0], key: `${run[0].key}+${run.length}`, text });
    run = [];
  };
  for (const e of list) {
    const prev = run[run.length - 1];
    const ok = e.level === 'instr' && prev && prev.at - e.at <= windowMs && shape(e.text) === shape(prev.text)
      && (() => { const a = e.text.match(NUM) ?? [], b = run[0].text.match(NUM) ?? []; return a.filter((x, i) => x !== b[i]).length <= 1; })();
    if (ok) { run.push(e); continue; }
    flush();
    if (e.level === 'instr' && (e.text.match(NUM) ?? []).length) run = [e]; else out.push(e);
  }
  flush();
  return out;
}
/** Verlauf der Übung: Ereignisse des Geräts (über Meldungen gesammelt, auch über Neuladen der Geräteseite hinweg),
 *  Marker/Notizen und Eingriffe des Instruktors. Schlüssel stabil → Liste wird nur ergänzt, nie neu aufgebaut. */
export class EventStore {
  private m = new Map<string, FeedItem>();
  version = 0;
  private markerN = 0;
  /** Beginn der Übung: ältere Geräteereignisse (das Gerät meldet sein ganzes Protokoll) gehören nicht dazu */
  since = 0;
  merge(events: readonly DeviceEvent[]) {
    let changed = false;
    for (const e of events) {
      const key = `d${e.id}|${e.at}`;
      if (e.at < this.since || this.m.has(key)) continue;
      this.m.set(key, { key, at: e.at, text: e.text, level: e.level, type: e.type, ...(e.k ? { k: e.k } : {}) });
      changed = true;
    }
    if (changed) { this.prune(); this.version++; }
    return changed;
  }
  marker(at: number, note = '') {
    this.classify(this.mark(at), DRUGS.includes(note) ? { drug: note } : note ? { note } : {});
    return this.markerN;
  }
  /** only the moment; classified later. Returns the key of the entry */
  mark(at: number): string {
    const n = ++this.markerN;
    const key = `m${n}|${at}`;
    this.m.set(key, { key, at, text: markText(n, {}), level: 'marker', type: 'marker', mark: {} });
    this.version++;
    return key;
  }
  classify(key: string, m: MarkInfo) {
    const e = this.m.get(key);
    if (!e) return;
    const mark = Object.fromEntries(Object.entries(m).filter(([, v]) => v)) as MarkInfo;
    this.m.set(key, { ...e, mark, text: markText(Number(/\d+/.exec(e.text)?.[0]), mark) });
    this.version++;
  }
  get(key: string): FeedItem | undefined { return this.m.get(key); }
  /** markers nothing was said about yet, oldest first */
  openMarks(): FeedItem[] { return this.list().filter((e) => e.type === 'marker' && !markParts(e.text).length).reverse(); }
  /** Eingriff des Instruktors (Zustand gesendet, Sensor gelöst …) */
  instr(at: number, text: string) {
    const key = `i${at}|${text}|${this.version}`;
    this.m.set(key, { key, at, text, level: 'instr', type: 'instr' });
    this.prune();
    this.version++;
  }
  /** „Notarzt alarmiert“ (Taste in der unteren Leiste): Handlung des Teams, im Debriefing mit Zeitpunkt */
  doctor(at: number) { return this.marker(at, 'Notarzt alarmiert'); }
  /** erste Notarzt-Alarmierung der Übung */
  doctorCall(): FeedItem | null {
    return [...this.m.values()].filter(isDoctorCall).sort((a, b) => a.at - b.at)[0] ?? null;
  }
  remove(key: string) { if (this.m.delete(key)) this.version++; }
  /** Verlauf leeren; mit `since` bleiben ältere Geräteereignisse künftig draußen */
  clear(since = this.since) { this.m.clear(); this.markerN = 0; this.since = since; this.version++; }
  dump(): { items: FeedItem[]; markerN: number; since: number } { return { items: [...this.m.values()], markerN: this.markerN, since: this.since }; }
  restore(o: unknown) {
    const x = o as { items?: FeedItem[]; markerN?: number; since?: number } | null;
    if (!x || !Array.isArray(x.items)) return;
    this.m.clear();
    for (const e of x.items) if (e && typeof e.key === 'string' && typeof e.at === 'number' && typeof e.text === 'string') this.m.set(e.key, e);
    this.markerN = Number(x.markerN) || 0;
    this.since = Number(x.since) || 0;
    this.version++;
  }
  private prune() {
    if (this.m.size <= 1500) return;
    const old = [...this.m.values()].sort((a, b) => a.at - b.at).slice(0, this.m.size - 1500);
    for (const o of old) this.m.delete(o.key);
  }
  list(filter: FeedFilter = 'all'): FeedItem[] {
    const ok = (e: FeedItem) => filter === 'all' || (filter === 'therapy' ? e.level === 'therapy' : filter === 'alarm' ? e.level === 'alarm' : e.level === 'instr' || e.level === 'marker');
    return [...this.m.values()].filter(ok).sort((a, b) => b.at - a.at || (a.key < b.key ? 1 : -1));
  }
  get size() { return this.m.size; }
}

/** Beschreibung einer Zustandsänderung für den Verlauf: „Kammerflimmern · etCO₂ 12 · Übergang 30 s“ */
export function changeText(p: Partial<P>, durS: number, name?: string): string {
  const parts: string[] = [];
  if (name) parts.push(name);
  else {
    if (p.rhythm) parts.push(rhythmDef(p.rhythm).label);
    if (p.pulse !== undefined) parts.push(p.pulse ? 'Puls tastbar' : 'ohne Puls');
    if (p.cpr !== undefined) parts.push(p.cpr ? 'HLW Beginn' : 'HLW Ende');
    for (const k of Object.keys(p) as (keyof P)[]) {
      if (k === 'rhythm' || k === 'pulse' || k === 'cpr' || k === 'temp2') continue;
      const s = SPEC[k as NumKey];
      if (s) parts.push(`${s.label.replace(/ \(.*\)/, '')} ${fmt(k as NumKey, p[k] as number)}${s.unit && s.unit !== '/min' ? ` ${s.unit}` : ''}`);
      else if (typeof p[k] === 'boolean') parts.push(`${BOOL_LABEL[k as string] ?? k} ${p[k] ? 'ein' : 'aus'}`);
    }
  }
  return `Instruktor: ${parts.join(' · ') || 'Zustand gesendet'}${durS ? ` · Übergang ${durS < 60 ? `${durS} s` : `${String(durS / 60).replace('.', ',')} min`}` : ''}`;
}
const BOOL_LABEL: Record<string, string> = {
  co2Obstruction: 'Atemwegsobstruktion', pacingMechanicalCapture: 'Mechanische Capture', implantedPacer: 'Implantierter Schrittmacher',
};

/** Zeilen des Übungsprotokolls (Nachbesprechung), älteste zuerst */
export function protocolRows(store: EventStore, clock: ScenarioClock): { scen: string; time: string; text: string; level: FeedLevel }[] {
  return store.list().reverse().map((e) => {
    const s = clock.at(e.at);
    return { scen: s === null ? '' : mmss(s), time: new Date(e.at).toLocaleTimeString('de-AT'), text: e.text, level: e.level };
  });
}

/** Sind mehrere Geräteseiten am Server, folgt der Instruktor genau einer: der zuerst gemeldeten, bis sie SILENT_MS
 *  verstummt (dann der nächsten). Meldungen anderer Geräte werden verworfen, Befehle gehen nur an das gefolgte Gerät. */
/** Ausdruck des Geräts als Bild (Dokumente des Instruktors) */
export type PrintDoc = { id: string; title: string; kind: string; at: number; image: string; paperMm?: number };
/** Höchstzahl gehaltener Ausdrucke: jeder ist ein Bild von bis zu einigen MB – ohne Grenze füllt ein langer
 *  Kurstag den Speicher des iPads (Safari beendet den Tab) */
export const MAX_DOCS = 60;
/** neue Ausdrucke übernehmen: nur gültige Einträge mit eingebettetem Bild, ohne Doppelte, neueste zuerst, begrenzt */
export function mergeDocs(docs: readonly PrintDoc[], incoming: readonly unknown[], max = MAX_DOCS): PrintDoc[] {
  const out = [...docs];
  for (const x of incoming) {
    const d = x as Partial<PrintDoc> | null;
    if (!d || typeof d !== 'object' || typeof d.id !== 'string' || typeof d.title !== 'string' || typeof d.at !== 'number' || !Number.isFinite(d.at)) continue;
    // nur eingebettete Bilder: keine Anfragen an fremde Adressen aus dem Instruktor-Tablet
    if (typeof d.image !== 'string' || !/^data:image\/(png|jpeg);base64,/.test(d.image)) continue;
    if (out.some((o) => o.id === d.id)) continue;
    // Papierbreite bestimmt den Maßstab des PDFs: nur plausible Werte (Gerät: 106 mm), sonst Standard
    const paperMm = typeof d.paperMm === 'number' && Number.isFinite(d.paperMm) && d.paperMm >= 40 && d.paperMm <= 300 ? d.paperMm : undefined;
    out.push({ id: d.id.slice(0, 80), title: d.title.slice(0, 120), kind: typeof d.kind === 'string' ? d.kind.slice(0, 60) : '', at: d.at, image: d.image, ...(paperMm ? { paperMm } : {}) });
  }
  return out.sort((a, b) => b.at - a.at).slice(0, max);
}

/** Vorschläge für Marker (Nachbesprechung): Maßnahmen, die das Gerät selbst nicht protokolliert – Schocks, Analysen,
 *  Alarme und Moduswechsel erscheinen ohnehin im Verlauf. Reihenfolge nach ALS-Ablauf (ERC 2021). */
export const MARKER_SUGGESTIONS: readonly { group: string; items: readonly string[] }[] = [
  { group: 'Reanimation', items: ['Kreislaufstillstand erkannt', 'HLW-Beginn', 'Helferwechsel', 'Rhythmuskontrolle', 'Pulskontrolle', 'ROSC erkannt'] },
  // Arzneimittellisten I (NFS) und II (NKA, i.v. NKV) des ÖRK
  { group: 'Medikamente', items: ['Adrenalin 1 mg', 'Amiodaron 300 mg', 'Amiodaron 150 mg', 'ASS 250 mg p.o.', 'Berodualin inhalativ', 'Adrenalin inhalativ', 'Adrenalin i.m. (Anaphylaxie)', 'Glucose 33 % i.v.',
    'Urapidil 5 mg', 'Flumazenil 0,5 mg', 'Diazepam rektal', 'Midazolam bukkal', 'Midazolam i.v.', 'Paracetamol', 'Methoxyfluran', 'Diphenhydramin/Prednisolon', 'Elektrolytlösung 500 ml'] },
  { group: 'Atemweg · Zugang', items: ['Sauerstoff', 'Beutel-Masken-Beatmung', 'Supraglottischer Atemweg', 'Intubation', 'i.v.-Zugang', 'i.o.-Zugang'] },
  { group: 'Team · Organisation', items: ['Notarzt alarmiert', 'Reversible Ursachen (4 H / HITS)'] },
  { group: 'Gut gelaufen', items: ['Gut gemacht', 'Gute Teamkommunikation'] },
  { group: 'Verbesserbar', items: ['HLW-Pause zu lang', 'Unklare Kommunikation', 'Nachbesprechen'] },
];
/** what can be given: oxygen and the drugs of the ÖRK lists I and II */
export const DRUGS: readonly string[] = ['Sauerstoff', ...MARKER_SUGGESTIONS.find((g) => g.group === 'Medikamente')!.items];
/** Bewertung eines Markers für die Nachbesprechung: grün (positiv) oder rot (negativ) – in Übersicht, Journal, Debriefing */
export type MarkerTone = 'pos' | 'neg' | '';
const TONE: Record<string, MarkerTone> = Object.fromEntries([
  [TONE_LABEL.pos, 'pos'], [TONE_LABEL.neg, 'neg'],
  ...MARKER_SUGGESTIONS.find((g) => g.group === 'Gut gelaufen')!.items.map((i) => [i, 'pos']),
  ...MARKER_SUGGESTIONS.find((g) => g.group === 'Verbesserbar')!.items.map((i) => [i, 'neg']),
]);
/** Ton aus dem Eintragstext („Marker 3: Gut gemacht“) oder dem Vorschlag selbst */
export const markerTone = (text: string): MarkerTone => markParts(text).map((x) => TONE[x]).find(Boolean) ?? '';
/** Notarzt-Alarmierung: als Marker „Notarzt alarmiert“ (ältere Sitzungen: eigener Eintragstyp) */
export const isDoctorCall = (e: FeedItem) => e.type === 'notarzt' || (e.type === 'marker' && markParts(e.text).includes('Notarzt alarmiert'));

/** most frequent markers: first group in the marker dialog (button „Marker“ at the bottom), then all others and own text */
export const MARKER_QUICK: readonly string[] = [
  'Notarzt alarmiert', 'Kreislaufstillstand erkannt', 'HLW-Beginn', 'Rhythmuskontrolle', 'Helferwechsel', 'ROSC erkannt',
  'Adrenalin 1 mg', 'Amiodaron 300 mg', 'Sauerstoff', 'i.v.-Zugang', 'Gut gemacht', 'Nachbesprechen',
];

/** Limit alarm texts of the device (sim-core alarms.ts, GAN Tab. 11-1: „HF > 120/min“, „NIBD sys < 90 mmHg“) → patient value */
const ALARM_PARAM: [RegExp, NumKey][] = [
  [/^(HF|PP) [<>] /, 'hr'], [/^SpO2 [<>] /, 'spo2'], [/^CO2 [<>] /, 'etco2'], [/^AF [<>] /, 'rr'],
  [/^NIBD sys [<>] /, 'sys'], [/^NIBD dia [<>] /, 'dia'], [/^T1 [<>] /, 'temp1'],
];
/** Values the device is currently alarming on (active alarms only): shown red in the instructor, all others neutral */
export function alarmParams(alarms: readonly { text: string; active: boolean }[] | undefined): Set<NumKey> {
  const out = new Set<NumKey>();
  for (const a of alarms ?? []) {
    if (!a.active) continue;
    const m = ALARM_PARAM.find(([re]) => re.test(a.text));
    if (m) out.add(m[1]);
  }
  return out;
}

export class DeviceFollower {
  static SILENT_MS = 3000;
  id = '';
  private seen = 0;
  /** Meldung von Gerät `dev` zur Zeit `now` annehmen? `canSwitch`: diese Meldung darf das gefolgte Gerät wechseln
   *  (Zustandsmeldungen ja, Bildschirm/Ausdrucke nein). Gerät ohne Kennung (ältere Version): immer annehmen. */
  accept(dev: unknown, now: number, canSwitch = true): boolean {
    if (typeof dev !== 'string' || !dev) return true;
    if (!this.id || (canSwitch && dev !== this.id && now - this.seen > DeviceFollower.SILENT_MS)) this.id = dev;
    if (dev !== this.id) return false;
    if (canSwitch) this.seen = now;
    return true;
  }
}

