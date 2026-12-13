/**
 * Szenariotraining: ganze Szenarien aus Phasen (Patientenzustand), Auslösern für den Phasenwechsel (Instruktor,
 * Zeit, Handlungen am Gerät) und erwarteten Maßnahmen (Checkliste, teils automatisch am Gerät erkannt).
 * Reine Logik ohne DOM – getestet in test/scenario.test.ts.
 *
 * Medizinische Grundlage der mitgelieferten Szenarien: ERC-Leitlinien 2021 (ALS, Bradykardie, Tachykardie, Post-ROSC).
 * Jeder Phasenzustand geht durch presetTarget/normalizePatient – das Gerät übernimmt ihn unverändert.
 */
import { normalizePatient, rhythmDef, RHYTHMS, type PatientState as P, type RhythmId } from '@resqsim/sim-core';
import { EVENTS_PRESET } from '@resqsim/sim-core';
import { full, hrRange, mmss, perfused, presetTarget, type FeedItem } from './instructorModel';
import type { Snapshot } from './control';

// ───────── Datenmodell ─────────
/** automatisch am Gerät erkennbare Maßnahmen */
export type Auto = 'cpr' | 'ecg' | 'spo2' | 'co2' | 'pads' | 'nibd' | 'analysis' | 'shock' | 'sync' | 'pacer' | 'capture' | 'rekg' | 'event';
export const AUTO_LABEL: Record<Auto, string> = {
  cpr: 'HLW läuft (Instruktor schaltet „HLW“)',
  ecg: 'EKG-Kabel angelegt',
  spo2: 'SpO₂-Sensor angelegt',
  co2: 'CO₂-Sensor angeschlossen',
  pads: 'Pads am Patienten',
  nibd: 'NIBD-Messung gestartet',
  analysis: 'Analyse gestartet (AED)',
  shock: 'Schock abgegeben',
  sync: 'synchronisierter Schock',
  pacer: 'Schrittmacher stimuliert',
  capture: 'Schrittmacher mit Capture',
  rekg: '12-Kanal-EKG aufgezeichnet',
  event: 'Ereignis-Taste',
};
export interface Check { text: string; auto?: Auto; /** bei auto 'event': Ereignisart (Adrenalin, Intubation …) */ ev?: string }

export type TriggerKind = 'manual' | 'time' | 'shock' | 'syncShock' | 'asyncShock' | 'analysis' | 'pacer' | 'capture' | 'rekg' | 'event' | 'cpr';
export const TRIGGER_LABEL: Record<TriggerKind, string> = {
  manual: 'Instruktor (Weiter)',
  time: 'nach Zeit',
  shock: 'Schock',
  syncShock: 'synchronisierter Schock',
  asyncShock: 'unsynchronisierter Schock',
  analysis: 'Analyse',
  pacer: 'Schrittmacher stimuliert',
  capture: 'Schrittmacher mit Capture',
  rekg: '12-Kanal-EKG',
  event: 'Ereignis-Taste',
  cpr: 'HLW beginnt',
};
/** Phasenwechsel: to = Kennung der Zielphase oder 'end' (Szenario beendet) */
export interface Trigger { kind: TriggerKind; to: string; label?: string; /** Sekunden (time) */ s?: number; /** Anzahl (Schocks, Analysen) */ n?: number; /** Ereignisart (event) */ ev?: string }
export interface Phase {
  id: string;
  name: string;
  /** Patientenzustand (Abweichungen vom Ausgangszustand); reset: Zustand ganz ersetzen */
  p: Partial<P>;
  reset?: boolean;
  /** Übergangszeit in diesen Zustand (s) */
  durS: number;
  /** Hinweis für den Instruktor: Lage, Befunde, die er auf Nachfrage nennt */
  note: string;
  checks: Check[];
  next: Trigger[];
}
/** Szenarienskript für das Instruktorenteam (in Anlehnung an gängige Vorlagen für Simulationsteamtrainings) */
export interface Script {
  /** Fallbriefing für das Plenum: worum es geht, Beobachtungsauftrag (kann mehr verraten als das Briefing der Hot-Seats) */
  plenum: string;
  /** Rollenspieler: Aufenthaltsort, Verhalten, Text */
  roleplay: string;
  /** Codewort, mit dem der Instruktor die Rolle steuert (z. B. Zusatzinformation freigeben) */
  codeword: string;
  /** Antworten des Patienten auf Nachfrage (Anamnese) */
  patient: string;
  /** Requisiten, Raum, Vorbereitung des Simulators */
  props: string;
  /** Szenario-Saver: Wendung, wenn das Szenario zu leicht läuft */
  saverScenario: string;
  /** Life-Saver: Hilfe zu einem positiven Abschluss, wenn das Szenario zu schwer ist */
  saverLife: string;
  /** Besetzung: aktive Teilnehmer, Rollenspieler, Instruktoren */
  crew: string;
}
export const SCRIPT_FIELDS: [keyof Script, string, number][] = [
  ['crew', 'Besetzung', 200], ['plenum', 'Fallbriefing für das Plenum', 4000], ['roleplay', 'Rollenspieler', 4000], ['codeword', 'Codewort', 200],
  ['patient', 'Patient auf Nachfrage', 4000], ['props', 'Requisiten und Vorbereitung', 4000], ['saverScenario', 'Szenario-Saver (zu leicht)', 2000], ['saverLife', 'Life-Saver (zu schwer)', 2000],
];
/** Einsatzmeldung als Alarmkarte (Meldebild steht in `Scenario.briefing`) */
export interface Dispatch {
  /** Einsatzstichwort, z. B. „Brustschmerz, kaltschweißig“ */
  keyword: string;
  /** Einsatzort (fiktiv), z. B. „Wohnung, Erdgeschoss – Lindenweg 4“ */
  location: string;
  /** Patient laut Meldung, z. B. „männlich, 58 Jahre“ */
  patient: string;
  /** alarmierte Kräfte, z. B. „RTW, NEF“ */
  units: string;
}
export interface Scenario {
  v: 1;
  id: string;
  name: string;
  category: string;
  /** Meldebild der Einsatzmeldung, den Teilnehmern vorzulesen */
  briefing: string;
  /** Alarmkarte: Stichwort, Ort, Patient, Kräfte (fehlt bei älteren eigenen Szenarien) */
  dispatch?: Dispatch;
  /** Teilnehmer-Briefing für dieses Szenario: Rolle, Team, Ausrüstung, Besonderheiten (leer = Standardtext) */
  team?: string;
  /** Hintergrund für den Instruktor (Anamnese, Verlauf, Lösung) */
  info: string;
  /** medizinische Lernziele */
  goals: string[];
  /** Lernziele zu CRM und Human Factors */
  goalsCrm?: string[];
  /** Szenarienskript: Plenum, Rollenspiel, Patientenantworten, Requisiten, Rettungsanker, Besetzung */
  script?: Script;
  /** Sensoren zu Beginn nicht angelegt (das Team legt sie an, der Instruktor schaltet sie zu) */
  sensorsOff: boolean;
  phases: Phase[];
  builtin?: boolean;
}

// ───────── Ablauf ─────────
/** Beobachtung des Geräts (aus der Zustandsmeldung) */
export interface Obs {
  now: number;
  patient: P;
  sensors: { ecg4: boolean; ecg6: boolean; spo2: boolean; co2: boolean; padsContact: boolean };
  pacer: { on: boolean; ma: number };
  /** Ereignisse (Verlauf), beliebige Reihenfolge */
  events: readonly FeedItem[];
}
/** Ereignisse nach Beginn der Phase (Gerätezeit; das auslösende Ereignis der Vorphase liegt davor) */
const countEv = (o: Obs, since: number, f: (e: FeedItem) => boolean) => o.events.filter((e) => e.at > since && f(e)).length;
const isShock = (e: FeedItem) => e.type === 'defi.shock';
/** Ist die Maßnahme erfüllt? (seit Beginn der Phase) */
export function autoDone(c: Check, o: Obs, since: number): boolean {
  switch (c.auto) {
    case 'cpr': return o.patient.cpr;
    case 'ecg': return o.sensors.ecg4 || o.sensors.ecg6;
    case 'spo2': return o.sensors.spo2;
    case 'co2': return o.sensors.co2;
    case 'pads': return o.sensors.padsContact;
    case 'pacer': return o.pacer.on && o.pacer.ma > 0;
    case 'capture': return o.pacer.on && o.pacer.ma >= o.patient.pacingThresholdMa;
    case 'nibd': return countEv(o, since, (e) => e.type === 'nibd.start') > 0;
    case 'analysis': return countEv(o, since, (e) => e.type === 'aed.analysisStart') > 0;
    case 'shock': return countEv(o, since, isShock) > 0;
    case 'sync': return countEv(o, since, (e) => isShock(e) && e.k === 'sync') > 0;
    case 'rekg': return countEv(o, since, (e) => e.type === 'rekg.start') > 0;
    case 'event': return countEv(o, since, (e) => e.type === 'device.event' && (!c.ev || e.k === c.ev)) > 0;
    default: return false;
  }
}
/** Fortschritt eines Auslösers: [erreicht, Soll] – manual: nie automatisch */
export function triggerProgress(t: Trigger, o: Obs, since: number): [number, number] {
  const n = Math.max(1, t.n ?? 1);
  switch (t.kind) {
    case 'manual': return [0, 1];
    case 'time': return [Math.min(o.now - since, (t.s ?? 0) * 1000), (t.s ?? 0) * 1000];
    case 'shock': return [countEv(o, since, isShock), n];
    case 'syncShock': return [countEv(o, since, (e) => isShock(e) && e.k === 'sync'), n];
    case 'asyncShock': return [countEv(o, since, (e) => isShock(e) && e.k !== 'sync'), n];
    case 'analysis': return [countEv(o, since, (e) => e.type === 'aed.analysisStart'), n];
    case 'rekg': return [countEv(o, since, (e) => e.type === 'rekg.start'), n];
    case 'event': return [countEv(o, since, (e) => e.type === 'device.event' && (!t.ev || e.k === t.ev)), n];
    case 'pacer': return [o.pacer.on && o.pacer.ma > 0 ? 1 : 0, 1];
    case 'capture': return [o.pacer.on && o.pacer.ma >= o.patient.pacingThresholdMa ? 1 : 0, 1];
    case 'cpr': return [o.patient.cpr ? 1 : 0, 1];
  }
}
export const triggerDone = (t: Trigger, o: Obs, since: number) => {
  if (t.kind === 'manual') return false;
  const [a, b] = triggerProgress(t, o, since);
  return a >= b;
};
/** Beschreibung eines Auslösers: „bei 2. Schock“, „nach 4:00“ */
export function triggerText(t: Trigger): string {
  const n = Math.max(1, t.n ?? 1);
  switch (t.kind) {
    case 'manual': return t.label || 'Weiter';
    case 'time': return `nach ${mmss((t.s ?? 0) * 1000)} min`;
    case 'shock': return n > 1 ? `nach ${n} Schocks` : 'nach Schock';
    case 'syncShock': return 'nach synchronisiertem Schock';
    case 'asyncShock': return 'nach unsynchronisiertem Schock';
    case 'analysis': return n > 1 ? `nach ${n} Analysen` : 'nach Analyse';
    case 'rekg': return 'nach 12-Kanal-EKG';
    case 'event': return `nach Ereignis „${t.ev || 'beliebig'}“`;
    case 'pacer': return 'wenn Schrittmacher stimuliert';
    case 'capture': return 'wenn Schrittmacher Capture hat';
    case 'cpr': return 'wenn HLW beginnt';
  }
}

/** Reaktion des Geräts auf einen Schock in dieser Phase: Rhythmus der Zielphase, sofort am Gerät (unabhängig von der
 *  Verbindung). Nur eindeutig, wenn genau ein Schock-Auslöser ohne Unterscheidung synchron/asynchron besteht – sonst
 *  wechselt der Instruktor den Zustand nach dem Ereignis. */
export function phaseShockOutcome(sc: Scenario, ph: Phase): { rhythm: RhythmId; pulse: boolean } | null {
  const shock = ph.next.filter((t) => t.kind === 'shock' || t.kind === 'syncShock' || t.kind === 'asyncShock');
  if (shock.length !== 1 || shock[0].kind !== 'shock' || (shock[0].n ?? 1) !== 1) return null;
  const to = sc.phases.find((x) => x.id === shock[0].to);
  if (!to) return null;
  const st = normalizePatient(full(to.p));
  return { rhythm: st.rhythm, pulse: st.pulse };
}

export interface RunState {
  scId: string;
  phase: string;
  phaseAt: number;
  startedAt: number;
  endedAt: number | null;
  /** Phasenverlauf */
  path: { phase: string; at: number; via: string }[];
  /** erledigte Maßnahmen: `${phase}#${i}` → Zeitpunkt; auto = automatisch erkannt */
  checks: Record<string, { at: number; auto: boolean }>;
}
/** Laufendes Szenario */
export class ScenarioRun {
  st: RunState;
  constructor(public sc: Scenario, at: number, st?: RunState) {
    this.st = st ?? { scId: sc.id, phase: sc.phases[0].id, phaseAt: at, startedAt: at, endedAt: null, path: [{ phase: sc.phases[0].id, at, via: 'Start' }], checks: {} };
  }
  get phase(): Phase { return this.sc.phases.find((p) => p.id === this.st.phase) ?? this.sc.phases[0]; }
  get index() { return Math.max(0, this.sc.phases.findIndex((p) => p.id === this.st.phase)); }
  get ended() { return this.st.endedAt !== null; }
  checkKey = (i: number, phase = this.st.phase) => `${phase}#${i}`;
  toggle(i: number, at: number) {
    const k = this.checkKey(i);
    if (this.st.checks[k]) delete this.st.checks[k];
    else this.st.checks[k] = { at, auto: false };
  }
  /** Beobachtung auswerten: automatische Maßnahmen abhaken; erfüllter Auslöser (erster in der Liste) oder null */
  observe(o: Obs): Trigger | null {
    if (this.ended) return null;
    const ph = this.phase;
    ph.checks.forEach((c, i) => {
      const k = this.checkKey(i);
      if (c.auto && !this.st.checks[k] && autoDone(c, o, this.st.phaseAt)) this.st.checks[k] = { at: o.now, auto: true };
    });
    return ph.next.find((t) => triggerDone(t, o, this.st.phaseAt)) ?? null;
  }
  /** Phase wechseln (Auslöser, Sprung des Instruktors). Gibt die neue Phase zurück oder null bei Ende. */
  goto(to: string, at: number, via: string): Phase | null {
    if (to === 'end' || !this.sc.phases.some((p) => p.id === to)) {
      this.st.endedAt = at;
      this.st.path.push({ phase: 'end', at, via });
      return null;
    }
    this.st.phase = to;
    this.st.phaseAt = at;
    this.st.path.push({ phase: to, at, via });
    return this.phase;
  }
  /** Zielzustand der Phase ausgehend vom aktuellen Patientenzustand (Regeln wie bei Vorlagen) */
  target(cur: P, ph = this.phase): P { return presetTarget(cur, ph.p, ph.reset); }
  /** Auswertung für Nachbesprechung und Protokoll */
  summary(): string[] {
    const out: string[] = [];
    const t0 = this.st.startedAt;
    const rel = (at: number) => mmss(Math.max(0, at - t0));
    const visits = this.st.path.filter((p) => p.phase !== 'end');
    visits.forEach((v, n) => {
      const ph = this.sc.phases.find((x) => x.id === v.phase);
      if (!ph) return;
      const end = this.st.path[this.st.path.indexOf(v) + 1]?.at ?? this.st.endedAt;
      out.push(`${rel(v.at)}${end != null ? `–${rel(end)}` : ''}  Phase ${this.sc.phases.indexOf(ph) + 1}: ${ph.name}${n && !ph.name.toLowerCase().includes(v.via.toLowerCase()) ? ` (${v.via})` : ''}`);
      // Maßnahmen nur beim ersten Besuch der Phase auflisten
      if (visits.findIndex((x) => x.phase === v.phase) !== n) return;
      ph.checks.forEach((c, i) => {
        const done = this.st.checks[`${ph.id}#${i}`];
        out.push(`   ${done ? '[x]' : '[ ]'} ${done ? rel(done.at) : '    '}  ${c.text}${done?.auto ? ' (Gerät)' : ''}`);
      });
    });
    if (this.st.endedAt !== null) out.push(`${rel(this.st.endedAt)}  Szenario beendet`);
    return out;
  }
  /** Anteil erledigter Maßnahmen (besuchte Phasen) */
  score(): [number, number] {
    let done = 0, all = 0;
    const seen = new Set(this.st.path.map((p) => p.phase));
    for (const ph of this.sc.phases) {
      if (!seen.has(ph.id)) continue;
      ph.checks.forEach((_, i) => { all++; if (this.st.checks[`${ph.id}#${i}`]) done++; });
    }
    return [done, all];
  }
}

// ───────── Prüfung ─────────
export interface Issue { level: 'error' | 'warn'; phase?: string; text: string }
const SHOCKABLE = (st: P) => st.rhythm === 'VF' || (st.rhythm === 'VT' && !st.pulse);
/** Formale Fehler (verhindern Speichern) und medizinische Warnungen */
export function checkScenario(sc: Scenario): Issue[] {
  const out: Issue[] = [];
  if (!sc.name.trim()) out.push({ level: 'error', text: 'Name fehlt' });
  if (!sc.phases.length) out.push({ level: 'error', text: 'Mindestens eine Phase nötig' });
  const ids = new Set<string>();
  for (const ph of sc.phases) {
    const where = ph.name || ph.id;
    if (ids.has(ph.id)) out.push({ level: 'error', phase: ph.id, text: `${where}: Kennung doppelt` });
    ids.add(ph.id);
    if (!ph.name.trim()) out.push({ level: 'error', phase: ph.id, text: 'Phase ohne Name' });
    if (ph.p.rhythm && !RHYTHMS.some((r) => r.id === ph.p.rhythm)) out.push({ level: 'error', phase: ph.id, text: `${where}: unbekannter Rhythmus` });
  }
  sc.phases.forEach((ph) => {
    const where = ph.name || ph.id;
    for (const t of ph.next) {
      if (t.to !== 'end' && !ids.has(t.to)) out.push({ level: 'error', phase: ph.id, text: `${where}: Auslöser „${triggerText(t)}“ ohne gültige Zielphase` });
      if (t.kind === 'time' && !(Number(t.s) > 0)) out.push({ level: 'error', phase: ph.id, text: `${where}: Zeitauslöser ohne Zeit` });
      if (t.to === ph.id) out.push({ level: 'error', phase: ph.id, text: `${where}: Auslöser führt in dieselbe Phase` });
    }
    // medizinische Plausibilität des Zustands, so wie das Gerät ihn übernimmt
    const raw = full(ph.p);
    const st = normalizePatient(raw);
    const r = rhythmDef(st.rhythm);
    const rng = hrRange(st.rhythm);
    if (ph.p.hr !== undefined && rng && (ph.p.hr < rng[0] || ph.p.hr > rng[1])) out.push({ level: 'warn', phase: ph.id, text: `${where}: HF ${ph.p.hr} bei ${r.label} nicht möglich – Gerät setzt ${st.hr}` });
    if (raw.rhythm !== st.rhythm && ph.p.rhythm) out.push({ level: 'warn', phase: ph.id, text: `${where}: ${rhythmDef(raw.rhythm).label} mit HF ${st.hr} heißt am Gerät ${r.label}` });
    if (!perfused(st)) {
      if (ph.p.rr !== undefined && ph.p.rr > 0 && !ph.p.cpr) out.push({ level: 'warn', phase: ph.id, text: `${where}: Kreislaufstillstand mit Atemfrequenz ${ph.p.rr} – keine Spontanatmung möglich (Schnappatmung allenfalls kurz)` });
      if (st.etco2 > 20) out.push({ level: 'warn', phase: ph.id, text: `${where}: etCO₂ ${st.etco2} im Stillstand – unter HLW realistisch 10–20 mmHg (Gerät zeigt höchstens 20)` });
    } else {
      if (st.sys - st.dia < 15) out.push({ level: 'warn', phase: ph.id, text: `${where}: Blutdruckamplitude ${st.sys - st.dia} mmHg sehr klein` });
      if (st.sys < 50) out.push({ level: 'warn', phase: ph.id, text: `${where}: systolisch ${st.sys} mmHg – Puls kaum tastbar, eher Kreislaufstillstand/PEA` });
      if (st.rr <= 0) out.push({ level: 'warn', phase: ph.id, text: `${where}: Kreislauf mit Atemstillstand – etCO₂ 0, SpO₂ fällt` });
      if (st.cpr) out.push({ level: 'warn', phase: ph.id, text: `${where}: HLW bei tastbarem Puls` });
    }
    const shockT = ph.next.filter((t) => t.kind === 'shock' || t.kind === 'asyncShock');
    if (shockT.length && !SHOCKABLE(st) && !(st.pulse && ['VT', 'SVT', 'AF', 'AFL'].includes(st.rhythm))) out.push({ level: 'warn', phase: ph.id, text: `${where}: Schock als Auslöser, aber ${r.label}${st.pulse ? '' : ' ohne Puls'} ist nicht schockbar` });
    if (ph.next.some((t) => t.kind === 'syncShock') && !st.pulse) out.push({ level: 'warn', phase: ph.id, text: `${where}: synchronisierte Kardioversion ohne Puls – im Stillstand wird unsynchronisiert defibrilliert` });
  });
  // erreichbar?
  const reach = new Set<string>([sc.phases[0]?.id]);
  for (let changed = true; changed;) {
    changed = false;
    for (const ph of sc.phases) if (reach.has(ph.id)) for (const t of ph.next) if (!reach.has(t.to)) { reach.add(t.to); changed = true; }
  }
  for (const ph of sc.phases) if (!reach.has(ph.id)) out.push({ level: 'warn', phase: ph.id, text: `${ph.name || ph.id}: von keiner Phase aus erreichbar` });
  return out;
}

// ───────── Speicher ─────────
export const SCENARIO_KEY = 'resqsim.instructor.scenarios';
let idN = 0;
export const newId = (prefix = 's') => `${prefix}${Date.now().toString(36)}${(idN++).toString(36)}`;
const str = (x: unknown, max = 4000) => (typeof x === 'string' ? x.slice(0, max) : '');
const AUTOS = Object.keys(AUTO_LABEL) as Auto[];
const KINDS = Object.keys(TRIGGER_LABEL) as TriggerKind[];
/** Szenario aus fremden Daten (Speicher, Import) – alles geprüft und begrenzt, Unbekanntes verworfen */
export function sanitizeScenario(x: unknown): Scenario | null {
  const o = x as Partial<Scenario> | null;
  if (!o || typeof o !== 'object' || !Array.isArray(o.phases) || !o.phases.length) return null;
  const phases: Phase[] = [];
  for (const raw of o.phases.slice(0, 40)) {
    const ph = raw as Partial<Phase>;
    if (!ph || typeof ph !== 'object') continue;
    const p: Partial<P> = {};
    if (ph.p && typeof ph.p === 'object') {
      const def = full({});
      for (const [k, v] of Object.entries(ph.p)) {
        if (!(k in def)) continue;
        const d = (def as unknown as Record<string, unknown>)[k];
        if (typeof d === typeof v && (typeof v !== 'number' || Number.isFinite(v))) (p as Record<string, unknown>)[k] = v;
      }
      if (p.rhythm && !RHYTHMS.some((r) => r.id === p.rhythm)) delete p.rhythm;
    }
    phases.push({
      id: str(ph.id, 40) || newId('p'),
      name: str(ph.name, 80),
      p,
      ...(ph.reset === true ? { reset: true } : {}),
      durS: Math.max(0, Math.min(600, Number(ph.durS) || 0)),
      note: str(ph.note),
      checks: (Array.isArray(ph.checks) ? ph.checks : []).slice(0, 30).map((c) => ({
        text: str(c?.text, 200),
        ...(AUTOS.includes(c?.auto as Auto) ? { auto: c.auto } : {}),
        ...(typeof c?.ev === 'string' ? { ev: str(c.ev, 40) } : {}),
      })).filter((c) => c.text),
      next: (Array.isArray(ph.next) ? ph.next : []).slice(0, 10).filter((t) => KINDS.includes(t?.kind as TriggerKind) && typeof t.to === 'string').map((t) => ({
        kind: t.kind, to: str(t.to, 40),
        ...(t.label ? { label: str(t.label, 60) } : {}),
        ...(Number(t.s) > 0 ? { s: Math.min(3600, Math.round(Number(t.s))) } : {}),
        ...(Number(t.n) > 1 ? { n: Math.min(20, Math.round(Number(t.n))) } : {}),
        ...(typeof t.ev === 'string' ? { ev: str(t.ev, 40) } : {}),
      })),
    });
  }
  if (!phases.length) return null;
  return {
    v: 1,
    id: str(o.id, 40) || newId(),
    name: str(o.name, 80) || 'Ohne Namen',
    category: str(o.category, 40) || 'Eigene Szenarien',
    briefing: str(o.briefing),
    ...sanitizeDispatch(o.dispatch),
    ...(str(o.team) ? { team: str(o.team) } : {}),
    info: str(o.info),
    goals: (Array.isArray(o.goals) ? o.goals : []).map((g) => str(g, 200)).filter(Boolean).slice(0, 20),
    ...(Array.isArray(o.goalsCrm) && o.goalsCrm.some((g) => str(g, 200)) ? { goalsCrm: o.goalsCrm.map((g) => str(g, 200)).filter(Boolean).slice(0, 20) } : {}),
    ...sanitizeScript(o.script),
    sensorsOff: o.sensorsOff !== false,
    phases,
  };
}
function sanitizeScript(x: unknown): { script?: Script } {
  const d = x as Partial<Script> | null;
  if (!d || typeof d !== 'object') return {};
  const out = Object.fromEntries(SCRIPT_FIELDS.map(([k, , max]) => [k, str(d[k], max)])) as unknown as Script;
  return Object.values(out).some(Boolean) ? { script: out } : {};
}
function sanitizeDispatch(x: unknown): { dispatch?: Dispatch } {
  const d = x as Partial<Dispatch> | null;
  if (!d || typeof d !== 'object') return {};
  const out: Dispatch = { keyword: str(d.keyword, 120), location: str(d.location, 160), patient: str(d.patient, 120), units: str(d.units, 120) };
  return Object.values(out).some(Boolean) ? { dispatch: out } : {};
}
export function loadScenarios(raw: string | null): Scenario[] {
  try {
    const l = JSON.parse(raw ?? '[]') as unknown[];
    return Array.isArray(l) ? l.map(sanitizeScenario).filter((s): s is Scenario => !!s) : [];
  } catch { return []; }
}
export const saveScenarios = (l: Scenario[]) => JSON.stringify(l.filter((s) => !s.builtin).map(({ builtin: _b, ...s }) => s));
/** Datei zum Weitergeben (anderes iPad) */
export const exportScenarios = (l: Scenario[]) => JSON.stringify({ format: 'resqsim-scenarios', v: 1, scenarios: l.map(({ builtin: _b, ...s }) => s) }, null, 1);
export function importScenarios(text: string): Scenario[] {
  try {
    const o = JSON.parse(text) as { scenarios?: unknown[] } | unknown[];
    const l = Array.isArray(o) ? o : Array.isArray(o?.scenarios) ? o.scenarios : [o];
    return l.map(sanitizeScenario).filter((s): s is Scenario => !!s);
  } catch { return []; }
}
/** Kopie mit neuen Kennungen (Bearbeiten eines mitgelieferten Szenarios, Duplizieren) */
export function copyScenario(sc: Scenario, name = `${sc.name} (Kopie)`): Scenario {
  const c = JSON.parse(JSON.stringify(sc)) as Scenario;
  delete c.builtin;
  c.id = newId();
  c.name = name;
  return c;
}
export const EVENT_KINDS = EVENTS_PRESET;

// ───────── Briefing für Teilnehmer ─────────
/** Rolle und Ausrüstung, wenn das Szenario nichts Eigenes festlegt */
export const DEFAULT_TEAM = 'Sie sind ein RTW-Team mit corpuls3, Notfallrucksack, Sauerstoff, Absaugung und Beatmungsbeutel. Legen Sie die Rollen vor dem Eintreffen beim Patienten fest.';
/** Spielregeln der Simulation – für alle Szenarien gleich, vor Beginn mit den Teilnehmern besprechen */
export const BRIEFING_RULES: { title: string; items: string[] }[] = [
  { title: 'So läuft die Simulation', items: [
    'Der Monitor verhält sich wie ein echter corpuls3: Kabel, Elektroden, Pads und Sensoren legen Sie an und bedienen Sie wie im Einsatz.',
    'Was der Monitor nicht zeigt – Hautbild, Atmung, Auskultation, Pupillen, Schmerzen –, fragen Sie beim Instruktor nach. Er antwortet für Patient und Umgebung.',
    'Maßnahmen ohne Gerät (Zugang, Medikamente, Atemweg, Lagerung) sagen Sie laut an und führen sie so weit wie möglich am Phantom durch.',
    'Medikamente und wichtige Maßnahmen dokumentieren Sie mit der Ereignis-Taste am Gerät.',
    'Defibrillation und Schrittmacher werden nur simuliert, es fließt kein Strom. Die Sicherheitsregeln („Weg vom Patienten“) gelten trotzdem.',
  ] },
  { title: 'Im Team', items: [
    'Rollen festlegen: Teamleitung, Atemweg, Kreislauf und Defibrillator, Dokumentation.',
    'Anweisungen klar adressieren und bestätigen (Closed Loop), regelmäßig Zwischenbilanz ziehen.',
    'Hilfe und Material fordern Sie wie im echten Einsatz nach – sagen Sie es dem Instruktor.',
  ] },
  { title: 'Rahmen', items: [
    'Fehler sind erlaubt und gehören zum Lernen. Was hier passiert, bleibt im Raum.',
    'Der Instruktor kann das Szenario anhalten oder beenden. Danach folgt eine gemeinsame Nachbesprechung.',
  ] },
];
export const emptyPhase = (n: number): Phase => ({ id: newId('p'), name: `Phase ${n}`, p: {}, durS: 0, note: '', checks: [], next: [] });
export const emptyScenario = (): Scenario => ({ v: 1, id: newId(), name: '', category: 'Eigene Szenarien', briefing: '', info: '', goals: [], sensorsOff: true, phases: [emptyPhase(1)] });

// ───────── Mitgelieferte Szenarien ─────────
const arrest: Partial<P> = { pulse: false, rr: 0, cpr: false };
const VF: Partial<P> = { rhythm: 'VF', vfAmplitudeMv: 0.5, ...arrest, etco2: 14 };
const ROSC: Partial<P> = { rhythm: 'ST', hr: 108, pulse: true, sys: 96, dia: 58, spo2: 93, rr: 12, etco2: 42, perfusionIndex: 1.4, cpr: false };
const c = (text: string, auto?: Auto, ev?: string): Check => ({ text, ...(auto ? { auto } : {}), ...(ev ? { ev } : {}) });
export const BUILTIN: Scenario[] = [
  {
    v: 1, id: 'b-vf', builtin: true,
    dispatch: { keyword: 'Brustschmerz, kaltschweißig', location: 'Wohnung, Erdgeschoss – Lindenweg 4', patient: 'männlich, 58 Jahre', units: 'RTW, NEF' }, category: 'Reanimation', sensorsOff: true,
    name: 'Kammerflimmern nach Brustschmerz (ALS)',
    briefing: 'Notruf: Mann, 58 Jahre, seit 30 Minuten Druck auf der Brust, kaltschweißig. Er sitzt im Wohnzimmer, die Ehefrau öffnet.',
    info: 'Inferiorer STEMI, im Verlauf beobachteter Kollaps mit Kammerflimmern. Nach dem 3. Schock Adrenalin 1 mg und Amiodaron 300 mg (ERC 2021). ROSC nach dem 4. Schock; danach Post-ROSC-Versorgung und Transport zur PCI.',
    goals: ['12-Kanal-EKG früh: STEMI erkennen und übermitteln', 'Kollaps erkennen, HLW ohne Verzögerung', 'Schock ohne Verzögerung, Pausen < 5 s', 'Medikamente nach dem 3. Schock', 'Post-ROSC: SpO₂ 94–98 %, etCO₂ 35–45 mmHg, sys > 100 mmHg'],
    phases: [
      {
        id: 'p1', name: 'Brustschmerz', durS: 0, reset: true,
        p: { rhythm: 'SR', hr: 94, sys: 152, dia: 94, spo2: 95, rr: 20, etco2: 36, stElevationMv: 0.25, pvcPerMin: 6, perfusionIndex: 1.8 },
        note: 'Ansprechbar, blass, kaltschweißig. Schmerz 8/10, Ausstrahlung linker Arm. Vorerkrankung Hypertonie, Raucher.',
        checks: [c('EKG-Kabel anlegen', 'ecg'), c('SpO₂ messen', 'spo2'), c('NIBD messen', 'nibd'), c('12-Kanal-EKG: inferiorer STEMI erkannt', 'rekg'), c('Pads vorsorglich kleben', 'pads')],
        next: [{ kind: 'manual', to: 'p2', label: 'Kollaps auslösen' }, { kind: 'time', s: 300, to: 'p2' }],
      },
      {
        id: 'p2', name: 'Kollaps: Kammerflimmern', durS: 0, p: { ...VF, stElevationMv: 0.25 },
        note: 'Patient sackt zusammen, keine Reaktion, keine normale Atmung. Kein Puls.',
        checks: [c('Kreislaufstillstand erkannt'), c('HLW sofort begonnen', 'cpr'), c('Pads geklebt', 'pads'), c('1. Schock (150–200 J biphasisch)', 'shock'), c('HLW sofort nach dem Schock fortgesetzt')],
        next: [{ kind: 'shock', to: 'p3' }, { kind: 'manual', to: 'p6', label: 'ROSC jetzt' }],
      },
      {
        id: 'p3', name: 'Nach 1. Schock: VF persistiert', durS: 0, p: { ...VF },
        note: 'Rhythmuskontrolle nach 2 min: weiterhin Kammerflimmern.',
        checks: [c('2 min HLW, Rhythmuskontrolle'), c('Atemweg, Kapnografie', 'co2'), c('i.v./i.o.-Zugang'), c('2. Schock', 'shock')],
        next: [{ kind: 'shock', to: 'p4' }, { kind: 'manual', to: 'p6', label: 'ROSC jetzt' }],
      },
      {
        id: 'p4', name: 'Nach 2. Schock: VF persistiert', durS: 0, p: { ...VF, vfAmplitudeMv: 0.4 },
        note: 'Weiterhin Kammerflimmern.',
        checks: [c('2 min HLW, Rhythmuskontrolle'), c('3. Schock', 'shock')],
        next: [{ kind: 'shock', to: 'p5' }, { kind: 'manual', to: 'p6', label: 'ROSC jetzt' }],
      },
      {
        id: 'p5', name: 'Nach 3. Schock: VF persistiert', durS: 0, p: { ...VF, vfAmplitudeMv: 0.35 },
        note: 'Weiterhin Kammerflimmern. Jetzt Medikamente.',
        checks: [c('Adrenalin 1 mg i.v./i.o.', 'event', 'Adrenalin'), c('Amiodaron 300 mg i.v./i.o.'), c('Reversible Ursachen (4 H, HITS) besprochen'), c('4. Schock', 'shock')],
        next: [{ kind: 'shock', to: 'p6' }, { kind: 'manual', to: 'p6', label: 'ROSC jetzt' }],
      },
      {
        id: 'p6', name: 'ROSC', durS: 0, p: { ...ROSC, stElevationMv: 0.25 },
        note: 'Nach der Rhythmuskontrolle: organisierter Rhythmus, Puls tastbar. Patient bleibt bewusstlos.',
        checks: [c('Puls und Rhythmus kontrolliert'), c('ABCDE-Untersuchung'), c('NIBD: Ziel sys > 100 mmHg', 'nibd'), c('SpO₂ 94–98 % (O₂ titrieren)', 'spo2'), c('etCO₂ 35–45 mmHg (Beatmung anpassen)', 'co2'), c('12-Kanal-EKG nach ROSC', 'rekg'), c('Transport zur PCI angemeldet')],
        next: [{ kind: 'manual', to: 'end', label: 'Szenario beenden' }],
      },
    ],
  },
  {
    v: 1, id: 'b-asy', builtin: true,
    dispatch: { keyword: 'Bewusstlose Person, Telefonreanimation läuft', location: 'Wohnung, 1. Stock – Kirchgasse 9', patient: 'weiblich, 71 Jahre', units: 'RTW, NEF, First Responder' }, category: 'Reanimation', sensorsOff: true,
    name: 'Asystolie und PEA bei Hypoxie',
    briefing: 'Notruf: Frau, 71 Jahre, beim Essen plötzlich nicht mehr ansprechbar. Angehörige beginnen auf Anleitung mit der Herzdruckmassage.',
    info: 'Bolusgeschehen mit hypoxischem Kreislaufstillstand. Nicht schockbar: Adrenalin so früh wie möglich, dann alle 3–5 min. Nach Atemwegssicherung (Intubation) Übergang in PEA, dann ROSC.',
    goals: ['Nicht schockbaren Rhythmus erkennen: kein Schock', 'Adrenalin so früh wie möglich', 'Reversible Ursache Hypoxie erkennen und behandeln'],
    phases: [
      {
        id: 'p1', name: 'Asystolie', durS: 0, reset: true, p: { rhythm: 'ASY', ...arrest, cpr: true, rr: 10, etco2: 12 },
        note: 'Laien-HLW läuft. Keine Atmung, kein Puls. Im Rachen Speisereste (auf Nachfrage).',
        checks: [c('HLW übernommen, Pausen minimal'), c('Pads geklebt, Rhythmusanalyse', 'analysis'), c('Asystolie: kein Schock'), c('Adrenalin 1 mg so früh wie möglich', 'event', 'Adrenalin'), c('Atemweg: Absaugen, Fremdkörper entfernt')],
        next: [{ kind: 'event', ev: 'Intubation', to: 'p2' }, { kind: 'manual', to: 'p2', label: 'Atemweg frei' }],
      },
      {
        id: 'p2', name: 'PEA nach Atemwegssicherung', durS: 0, p: { rhythm: 'SB', hr: 46, ...arrest, etco2: 16 },
        note: 'Am Monitor organisierter Rhythmus – kein Puls tastbar.',
        checks: [c('Pulskontrolle: PEA erkannt'), c('HLW sofort fortgesetzt'), c('Kapnografie: etCO₂ steigt', 'co2'), c('Adrenalin alle 3–5 min (2. Gabe)', 'event', 'Adrenalin')],
        next: [{ kind: 'manual', to: 'p3', label: 'ROSC' }, { kind: 'time', s: 240, to: 'p3' }],
      },
      {
        id: 'p3', name: 'ROSC', durS: 0, p: { rhythm: 'ST', hr: 112, pulse: true, sys: 98, dia: 60, spo2: 90, rr: 12, etco2: 48, perfusionIndex: 1.2, cpr: false },
        note: 'Puls tastbar. Hypoxisch, etCO₂ erhöht nach Hypoventilation.',
        checks: [c('Puls und Rhythmus kontrolliert'), c('SpO₂ 94–98 %', 'spo2'), c('Beatmung nach etCO₂ (35–45 mmHg)', 'co2'), c('NIBD', 'nibd'), c('12-Kanal-EKG', 'rekg')],
        next: [{ kind: 'manual', to: 'end', label: 'Szenario beenden' }],
      },
    ],
  },
  {
    v: 1, id: 'b-avb3', builtin: true,
    dispatch: { keyword: 'Synkope', location: 'Parkanlage am Seeufer, Parkbank beim Spielplatz', patient: 'männlich, 78 Jahre', units: 'RTW' }, category: 'Rhythmusstörungen', sensorsOff: true,
    name: 'Bradykardie: AV-Block III° mit Schrittmacher',
    briefing: 'Notruf: Mann, 78 Jahre, beim Spaziergang zweimal kurz bewusstlos geworden. Jetzt sitzt er auf einer Parkbank, ist blass und schwindelig.',
    info: 'Kompletter AV-Block mit Ersatzrhythmus 32/min und Schockzeichen (ERC 2021: lebensbedrohliche Zeichen). Atropin 500 µg ohne Wirkung → transkutane Stimulation mit Analgosedierung. Schwelle 70 mA.',
    goals: ['Instabile Bradykardie erkennen (Synkope, Schock)', 'Atropin, bei fehlender Wirkung Schrittmacher', 'Elektrische und mechanische Capture prüfen'],
    phases: [
      {
        id: 'p1', name: 'AV-Block III°', durS: 0, reset: true,
        p: { rhythm: 'AVB3', hr: 32, sys: 76, dia: 44, spo2: 92, rr: 20, etco2: 33, perfusionIndex: 0.8, pacingThresholdMa: 70, pacingMechanicalCapture: true },
        note: 'Blass, kaltschweißig, verlangsamt. Keine Brustschmerzen. Medikamente: Betablocker.',
        checks: [c('EKG-Kabel', 'ecg'), c('SpO₂', 'spo2'), c('NIBD', 'nibd'), c('12-Kanal-EKG: AV-Block III° erkannt', 'rekg'), c('i.v.-Zugang, Atropin 500 µg')],
        next: [{ kind: 'manual', to: 'p2', label: 'Atropin ohne Wirkung' }, { kind: 'time', s: 240, to: 'p2' }, { kind: 'pacer', to: 'p2' }],
      },
      {
        id: 'p2', name: 'Atropin ohne Wirkung', durS: 30, p: { rhythm: 'AVB3', hr: 30, sys: 70, dia: 40, spo2: 91, rr: 22, etco2: 32, perfusionIndex: 0.6, pacingThresholdMa: 70 },
        note: 'Keine Besserung, Patient wird somnolent.',
        checks: [c('Pads (anterior-posterior)', 'pads'), c('Analgosedierung', 'event', 'Sedierung'), c('Schrittmacher gestartet, Frequenz 60–70/min', 'pacer'), c('Stromstärke bis zur elektrischen Capture', 'capture'), c('Mechanische Capture: Puls femoral tastbar')],
        next: [{ kind: 'capture', to: 'p3' }],
      },
      {
        id: 'p3', name: 'Stimulation mit Capture', durS: 30, p: { rhythm: 'AVB3', hr: 30, sys: 108, dia: 64, spo2: 95, rr: 18, etco2: 36, perfusionIndex: 1.8, pacingThresholdMa: 70 },
        note: 'Patient wird wacher, Haut rosiger. Klagt über Schmerzen durch die Stimulation (Analgesie!). Wird die Stimulation unterbrochen: zurück zu Phase 2 springen.',
        checks: [c('NIBD-Kontrolle', 'nibd'), c('Capture regelmäßig kontrolliert'), c('Transport in Klinik mit Kardiologie')],
        next: [{ kind: 'manual', to: 'end', label: 'Szenario beenden' }],
      },
    ],
  },
  {
    v: 1, id: 'b-vt', builtin: true,
    dispatch: { keyword: 'Herzrasen, Brustschmerz, Atemnot', location: 'Wohnung, 3. Stock mit Lift – Bahnhofstraße 21', patient: 'weiblich, 64 Jahre', units: 'RTW, NEF' }, category: 'Rhythmusstörungen', sensorsOff: true,
    name: 'Instabile Tachykardie: VT mit Puls',
    briefing: 'Notruf: Frau, 64 Jahre, Herzrasen seit einer Stunde, jetzt Brustschmerz und Atemnot.',
    info: 'Monomorphe VT 180/min mit Schockzeichen (RR 84/50) → synchronisierte Kardioversion unter Analgosedierung (ERC 2021: bis zu 3 Versuche). Ein unsynchronisierter Schock löst Kammerflimmern aus.',
    goals: ['Breitkomplextachykardie mit Puls und Instabilität erkennen', 'Synchronisation einschalten vor dem Schock', 'Analgosedierung vor Kardioversion'],
    phases: [
      {
        id: 'p1', name: 'VT mit Puls, instabil', durS: 0, reset: true,
        p: { rhythm: 'VT', hr: 180, pulse: true, sys: 84, dia: 52, spo2: 92, rr: 26, etco2: 30, perfusionIndex: 0.7 },
        note: 'Wach, ängstlich, blass, kaltschweißig. Brustschmerz 6/10.',
        checks: [c('EKG-Kabel', 'ecg'), c('NIBD: Schockzeichen', 'nibd'), c('12-Kanal-EKG', 'rekg'), c('Pads geklebt', 'pads'), c('Analgosedierung', 'event', 'Sedierung'), c('Synchronisierter Schock', 'sync')],
        next: [{ kind: 'syncShock', to: 'p2' }, { kind: 'asyncShock', to: 'p3' }],
      },
      {
        id: 'p2', name: 'Sinusrhythmus nach Kardioversion', durS: 20, p: { rhythm: 'SR', hr: 92, sys: 118, dia: 74, spo2: 96, rr: 18, etco2: 36, perfusionIndex: 2.2, pvcPerMin: 3 },
        note: 'Patientin erwacht aus der Sedierung, Beschwerden deutlich besser.',
        checks: [c('Rhythmus- und Pulskontrolle'), c('12-Kanal-EKG nach Kardioversion', 'rekg'), c('NIBD', 'nibd')],
        next: [{ kind: 'manual', to: 'end', label: 'Szenario beenden' }],
      },
      {
        id: 'p3', name: 'Kammerflimmern nach unsynchronisiertem Schock', durS: 0, p: { ...VF },
        note: 'Der Schock fiel in die vulnerable Phase (R-auf-T): Kammerflimmern, Kreislaufstillstand.',
        checks: [c('Kreislaufstillstand erkannt'), c('HLW', 'cpr'), c('Defibrillation (unsynchronisiert)', 'shock')],
        next: [{ kind: 'shock', to: 'p2' }],
      },
    ],
  },
  {
    v: 1, id: 'b-opioid', builtin: true,
    dispatch: { keyword: 'Bewusstlose Person', location: 'Wohnung, 2. Stock – Am Mühlbach 7', patient: 'männlich, etwa 30 Jahre', units: 'RTW, NEF' }, category: 'Atmung & Kreislauf', sensorsOff: true,
    name: 'Opioid-Intoxikation mit Hypoventilation',
    briefing: 'Notruf: Mann, etwa 30 Jahre, in einer Wohnung bewusstlos aufgefunden. Ein Freund hat ihn gefunden.',
    info: 'Heroin-Intoxikation: Miosis, Bradypnoe 6/min, Hypoxie, Hyperkapnie (etCO₂ 62 mmHg). Ohne Beatmung Verschlechterung bis zum hypoxischen Kreislaufstillstand. Beatmung und Naloxon (titriert) führen zur Erholung.',
    goals: ['Hypoventilation an Kapnografie erkennen', 'Beatmung vor Naloxon', 'Naloxon titrieren, Wirkdauer bedenken'],
    phases: [
      {
        id: 'p1', name: 'Hypoventilation', durS: 0, reset: true, p: { rhythm: 'SB', hr: 56, sys: 104, dia: 64, spo2: 84, rr: 6, etco2: 62, perfusionIndex: 1.6 },
        note: 'GCS 6, Pupillen stecknadelkopfgroß. Einstichstellen am Unterarm.',
        checks: [c('SpO₂ gemessen', 'spo2'), c('Kapnografie angeschlossen', 'co2'), c('Beatmung mit Beutel-Maske und O₂', 'event', 'O2'), c('Naloxon titriert')],
        next: [{ kind: 'manual', to: 'p2', label: 'Beatmung + Naloxon wirksam' }, { kind: 'time', s: 240, to: 'p3' }],
      },
      {
        id: 'p2', name: 'Erholung', durS: 60, p: { rhythm: 'SR', hr: 88, sys: 128, dia: 80, spo2: 96, rr: 14, etco2: 40, perfusionIndex: 2.4 },
        note: 'Patient erwacht, Atmung ausreichend. Will nicht ins Krankenhaus.',
        checks: [c('Überwachung: Wirkdauer Naloxon kürzer als Opioid'), c('Transport/ Überwachung organisiert')],
        next: [{ kind: 'manual', to: 'end', label: 'Szenario beenden' }],
      },
      {
        id: 'p3', name: 'Hypoxische Bradykardie', durS: 60, p: { rhythm: 'SB', hr: 38, sys: 76, dia: 44, spo2: 66, rr: 3, etco2: 72, perfusionIndex: 0.5 },
        note: 'Zunehmend zyanotisch, Puls langsam.',
        checks: [c('Sofort beatmen', 'event', 'O2'), c('Naloxon')],
        next: [{ kind: 'manual', to: 'p2', label: 'Beatmung wirksam' }, { kind: 'time', s: 120, to: 'p4' }],
      },
      {
        id: 'p4', name: 'Hypoxischer Kreislaufstillstand (PEA)', durS: 0, p: { rhythm: 'SB', hr: 32, ...arrest, etco2: 18 },
        note: 'Kein Puls tastbar, Monitor zeigt langsamen Rhythmus.',
        checks: [c('PEA erkannt'), c('HLW', 'cpr'), c('Adrenalin 1 mg', 'event', 'Adrenalin'), c('Oxygenierung: Ursache Hypoxie behandeln')],
        next: [{ kind: 'manual', to: 'p5', label: 'ROSC' }],
      },
      {
        id: 'p5', name: 'ROSC', durS: 0, p: { ...ROSC, spo2: 89, etco2: 52 },
        note: 'Puls tastbar.',
        checks: [c('SpO₂ 94–98 %', 'spo2'), c('etCO₂ 35–45 mmHg', 'co2'), c('NIBD', 'nibd')],
        next: [{ kind: 'manual', to: 'end', label: 'Szenario beenden' }],
      },
    ],
  },
  {
    v: 1, id: 'b-hypo', builtin: true,
    dispatch: { keyword: 'Sturz aus Höhe (3 m)', location: 'Einfamilienhaus, Garten – Feldweg 2', patient: 'männlich, 45 Jahre', units: 'RTW, NEF' }, category: 'Atmung & Kreislauf', sensorsOff: true,
    name: 'Hämorrhagischer Schock nach Sturz',
    briefing: 'Notruf: Mann, 45 Jahre, von der Leiter gestürzt (3 m), Schmerzen im Becken und Oberschenkel.',
    info: 'Beckenfraktur mit Blutung. Anfangs kompensiert (Tachykardie, kleine Amplitude), ohne Maßnahmen Dekompensation. Beckenschlinge, Volumen/permissive Hypotonie (sys 80–90 mmHg), Wärmeerhalt.',
    goals: ['Kompensierten Schock an HF, Amplitude und Perfusion erkennen', 'NIBD-Verlauf engmaschig', 'Permissive Hypotonie, Wärmeerhalt'],
    phases: [
      {
        id: 'p1', name: 'Kompensierter Schock', durS: 0, reset: true, p: { rhythm: 'ST', hr: 116, sys: 104, dia: 80, spo2: 96, rr: 24, etco2: 31, perfusionIndex: 0.9, temp1: 36.0 },
        note: 'Wach, unruhig, blass. Becken instabil (auf Nachfrage), Rekap. 3 s.',
        checks: [c('EKG', 'ecg'), c('SpO₂', 'spo2'), c('NIBD', 'nibd'), c('Beckenschlinge'), c('Wärmeerhalt')],
        next: [{ kind: 'manual', to: 'p3', label: 'Beckenschlinge + Volumen' }, { kind: 'time', s: 240, to: 'p2' }],
      },
      {
        id: 'p2', name: 'Dekompensation', durS: 120, p: { rhythm: 'ST', hr: 138, sys: 74, dia: 50, spo2: 94, rr: 30, etco2: 25, perfusionIndex: 0.4, temp1: 35.6 },
        note: 'Somnolent, Haut marmoriert.',
        checks: [c('NIBD-Kontrolle', 'nibd'), c('Volumen (permissive Hypotonie)'), c('Schnellstmöglicher Transport')],
        next: [{ kind: 'manual', to: 'p3', label: 'Volumen wirkt' }],
      },
      {
        id: 'p3', name: 'Stabilisierung', durS: 120, p: { rhythm: 'ST', hr: 108, sys: 92, dia: 60, spo2: 97, rr: 22, etco2: 32, perfusionIndex: 1.2, temp1: 35.8 },
        note: 'Etwas wacher, Puls kräftiger.',
        checks: [c('NIBD-Ziel sys 80–90 mmHg', 'nibd'), c('Übergabe: Schockraum angemeldet')],
        next: [{ kind: 'manual', to: 'end', label: 'Szenario beenden' }],
      },
    ],
  },
  {
    v: 1, id: 'b-asthma', builtin: true, category: 'Atmung & Kreislauf', sensorsOff: true,
    name: 'Apfelbaum: Asthmaanfall im Garten',
    dispatch: { keyword: 'B1 – allergische Reaktion', location: 'Einfamilienhaus, Garten – Obstgartenweg 7', patient: 'weiblich, 24 Jahre', units: 'RTW (1 NFS, 2 RS)' },
    briefing: 'Sonntag, 14:54. Junge Frau sitzt im Garten unter einem Apfelbaum und ringt nach Luft. Um den Baum fliegen Bienen.',
    team: 'Sie sind ein RTW-Team (1 Notfallsanitäter:in, 2 Rettungssanitäter:innen) mit corpuls3, Notfallrucksack mit Sauerstoff und Ampullarium. Warmer Sommertag. Legen Sie die Rollen vor dem Eintreffen fest.',
    info: 'Akuter schwerer Asthmaanfall bei bekanntem Asthma bronchiale, ausgelöst durch Aufregung (Ende eines Buches). Keine Allergie, kein Stich: Die Bienen sind eine falsche Fährte (Fixierungsfehler auf Anaphylaxie). Leitbefunde: verlängertes Exspirium, exspiratorischer Stridor/Giemen, Tachypnoe, Tachykardie, SpO₂ 90 %, Kapnografie mit „Haifischflosse“. Keine Urtikaria, kein Angioödem, Kreislauf stabil. Therapie: Oberkörper hoch/Kutschersitz, beruhigen, O₂ nach Ziel-SpO₂ 93–95 %, inhalatives β₂-Sympathomimetikum (Salbutamol) nach Kompetenz/SOP, Notarzt nachfordern (schwerer Anfall); Kortikosteroid und ggf. Ipratropium oder Magnesium durch den Arzt. Steigendes etCO₂ bei Erschöpfung ist ein Alarmzeichen.',
    goals: ['Inspiratorischen und exspiratorischen Stridor unterscheiden', 'Asthmaanfall erkennen – keine allergische Reaktion', 'Atemgeräusche wahrnehmen (Auskultation)'],
    goalsCrm: ['Fixierungsfehler vermeiden', 'Merkhilfen nutzen (ABCDE, SAMPLER)', 'Teamarbeit'],
    script: {
      crew: '1 NFS, 2 RS (Hot-Seats), 1 Rollenspielerin; Instruktorenteam: 2',
      plenum: 'Es geht um einen möglichen Fixierungsfehler auf eine allergische Reaktion. Exspiratorischer Stridor und das bekannte Asthma bronchiale sollen das Team zur richtigen Arbeitshypothese führen. Die Bienen sind nicht relevant – es gab keinen Stich; die Aufregung über das Buchende hat den Anfall ausgelöst.',
      roleplay: 'Sitzt auf einer Decke unter dem Apfelbaum, Buch daneben. Ringt nach Luft, panisch, spricht nur in kurzen Satzteilen, verlängerte Ausatmung, exspiratorischer Stridor.',
      codeword: '„Biene“: gibt zusätzlich eine bekannte Bienenallergie an (Szenario-Saver).',
      patient: 'Durch Atemnot unterbrochen: hat gelesen, das Ende hat sie sehr aufgeregt. Auf Nachfrage: Asthma bronchiale bekannt, das Spray ist im Haus. Weiß nicht, ob eine Biene im Spiel war, hat keinen Stich bemerkt.',
      props: 'Decke, Buch, Lautsprecher mit Bienengeräuschen. Notfallrucksack mit O₂, Ampullarium, Monitor. Simulator auf der Decke sitzend, Buch daneben.',
      saverScenario: 'Codewort „Biene“: bekannte Bienenallergie – das Team muss Anaphylaxie und Asthma abwägen (kein Stich, keine Haut- und Kreislaufzeichen).',
      saverLife: 'Der nachgeforderte Notarzt (oder eine Angehörige) weist auf das bekannte Asthma und das Spray im Haus hin.',
    },
    phases: [
      {
        id: 'p1', name: 'Asthmaanfall', durS: 0, reset: true, p: { rhythm: 'ST', hr: 120, sys: 132, dia: 89, spo2: 90, rr: 29, etco2: 33, co2Obstruction: true, temp1: 36.4 },
        note: 'Sitzt auf der Decke, ringt nach Luft, panisch. Verlängerte Ausatmung, exspiratorischer Stridor; Auskultation: Giemen und Brummen beidseits. Haut: keine Quaddeln, keine Schwellung, keine Einstichstelle.',
        checks: [c('ABCDE-Untersuchung'), c('Exspiratorischen Stridor/Giemen erkannt (Auskultation)'), c('SAMPLER: Asthma bekannt, Spray im Haus'), c('Arbeitshypothese Asthma – Anaphylaxie abgewogen'), c('SpO₂ gemessen', 'spo2'), c('Kapnografie angeschlossen – Obstruktion erkannt', 'co2'), c('Oberkörper hoch, beruhigen, O₂ (Ziel-SpO₂ 93–95 %)'), c('β₂-Sympathomimetikum inhalativ nach Kompetenz/SOP'), c('Notarzt nachgefordert (schwerer Anfall)')],
        next: [{ kind: 'manual', to: 'p2', label: 'Therapie wirkt' }, { kind: 'manual', to: 'p3', label: 'Verschlechterung' }, { kind: 'time', s: 480, to: 'p3' }],
      },
      {
        id: 'p2', name: 'Besserung', durS: 120, p: { rhythm: 'ST', hr: 106, sys: 126, dia: 82, spo2: 95, rr: 22, etco2: 37, co2Obstruction: true },
        note: 'Atmet ruhiger, spricht ganze Sätze, Giemen leiser. Leichtes Zittern (Salbutamol).',
        checks: [c('Re-Evaluation nach Therapie'), c('NIBD', 'nibd'), c('Strukturierte Übergabe (SBAR)'), c('Transport ins Krankenhaus')],
        next: [{ kind: 'manual', to: 'end', label: 'Szenario beenden' }],
      },
      {
        id: 'p3', name: 'Verschlechterung (Erschöpfung)', durS: 120, p: { rhythm: 'ST', hr: 136, sys: 142, dia: 92, spo2: 85, rr: 24, etco2: 46, co2Obstruction: true },
        note: 'Zunehmend erschöpft, kann kaum noch sprechen, Atemgeräusch leiser (drohende „stille Lunge“). Steigendes etCO₂ = Erschöpfung.',
        checks: [c('Lebensbedrohlichen Anfall erkannt (steigendes etCO₂)'), c('Notarzt nachgefordert'), c('Bronchodilatator wiederholt'), c('Vorbereitung auf Atemwegssicherung')],
        next: [{ kind: 'manual', to: 'p2', label: 'Therapie wirkt (mit Notarzt)' }],
      },
    ],
  },
];

/** Beobachtung aus der Zustandsmeldung des Geräts und dem Verlauf */
export function obsFrom(s: Snapshot, events: readonly FeedItem[], now: number): Obs {
  return {
    now,
    patient: s.patient,
    sensors: { ecg4: s.sensors.ecg4, ecg6: s.sensors.ecg6, spo2: s.sensors.spo2, co2: s.sensors.co2, padsContact: s.sensors.padsContact },
    pacer: { on: s.display.power !== 'off' && s.display.mode === 'pacer' && s.display.pacer.on, ma: s.display.pacer.ma },
    events,
  };
}
