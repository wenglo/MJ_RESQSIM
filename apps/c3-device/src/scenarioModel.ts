/**
 * Szenariotraining: ganze Szenarien aus Phasen (Patientenzustand), Auslösern für den Phasenwechsel (Instruktor,
 * Zeit, Handlungen am Gerät) und erwarteten Maßnahmen (Checkliste, teils automatisch am Gerät erkannt).
 * Reine Logik ohne DOM – getestet in test/scenario.test.ts.
 *
 * Medizinische Grundlage der mitgelieferten Szenarien: ERC-Leitlinien (ALS, Bradykardie, Tachykardie, Post-ROSC), ÖRK-Lehrmeinung
 * Sanitätshilfe 2026, Checklisten und Versorgungsrichtlinien für RS und NFS (LV Salzburg 2024) und ÖRK-Arzneimittellisten I/II
 * (2024). Erwartete Maßnahmen tragen die Kompetenz, die sie voraussetzen (RS ohne Angabe, NFS, NKA, NKV).
 * Jeder Phasenzustand geht durch presetTarget/normalizePatient – das Gerät übernimmt ihn unverändert.
 */
import { normalizePatient, rhythmDef, RHYTHMS, type PatientState as P, type RhythmId } from '@resqsim/sim-core';
import { EVENTS_PRESET } from '@resqsim/sim-core';
import { full, hrRange, isDoctorCall, mmss, perfused, presetTarget, type FeedItem } from './instructorModel';
import type { Snapshot } from './control';
import { LIBRARY } from './scenarioLibrary';
import { EASY } from './scenarioEasy';

// ───────── Datenmodell ─────────
/** automatisch am Gerät erkennbare Maßnahmen */
export type Auto = 'cpr' | 'ecg' | 'spo2' | 'co2' | 'pads' | 'nibd' | 'analysis' | 'shock' | 'sync' | 'pacer' | 'capture' | 'rekg' | 'event' | 'na' | 'child' | 'temp';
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
  na: 'Notarzt alarmiert (Marker „Notarzt alarmiert“)',
  child: 'Kind/Neonat am Monitor (NIBD-Modus oder Kinder-Metronom)',
  temp: 'Temperatursonde angelegt',
};
/** Kompetenz, die eine Maßnahme voraussetzt (SanG, ÖRK-Arzneimittellisten I/II 2024). Ohne Angabe: Rettungssanitäter:in –
 *  wird immer erwartet. Sonst nur, wenn diese Kompetenz im Team mitspielt (Auswahl vor dem Start). */
export type Level = 'NFS' | 'NKA' | 'NKV';
export const LEVELS: Level[] = ['NFS', 'NKA', 'NKV'];
export const LEVEL_LABEL: Record<Level, string> = {
  NFS: 'Notfallsanitäter:in – Arzneimittelliste I, assistierte Beatmung',
  NKA: 'NFS mit Notfallkompetenz Arzneimittellehre – Arzneimittelliste II ohne Venenzugang',
  NKV: 'NFS mit Notfallkompetenz Venenzugang – Venenzugang, Infusion und alle Arzneimittel i.v.',
};
export const LEVEL_SHORT: Record<Level, string> = { NFS: 'NFS', NKA: 'NKA', NKV: 'NKV' };
/** Teamauswahl normalisieren: Kompetenzen bauen aufeinander auf (NKV setzt NKA voraus, NKA setzt NFS voraus) –
 *  die höchste gewählte Stufe zählt mit allen darunter */
export const normTeam = (t: readonly unknown[] | undefined): Level[] => {
  const top = LEVELS.reduce((m, x, i) => (t?.includes(x) ? i : m), -1);
  return LEVELS.slice(0, top + 1);
};
export interface Check {
  text: string; auto?: Auto; /** bei auto 'event': Ereignisart (Adrenalin, Intubation …) */ ev?: string;
  /** vorausgesetzte Kompetenz (ohne: RS, immer erwartet) */ lv?: Level;
}
/** Wird die Maßnahme von diesem Team erwartet? */
export const expected = (c: Check, team: readonly Level[]) => !c.lv || team.includes(c.lv);
/** „RS + NFS (NKA, NKV)“ */
export function teamText(team: readonly Level[]): string {
  const nk = team.filter((x) => x !== 'NFS');
  return team.includes('NFS') ? `RS + NFS${nk.length ? ` (${nk.join(', ')})` : ''}` : 'RS';
}
/** Schwierigkeitsgrad eines Szenarios */
export type Difficulty = 'leicht' | 'mittel' | 'schwer';
export const DIFFICULTIES: Difficulty[] = ['leicht', 'mittel', 'schwer'];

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
export interface Trigger {
  kind: TriggerKind; to: string; label?: string; /** Sekunden (time) */ s?: number; /** Anzahl (Schocks, Analysen) */ n?: number; /** Ereignisart (event) */ ev?: string;
  /** nur manuell: Rettungsanker statt regulärem Weg – Life-Saver macht das Szenario leichter (Team kommt nicht weiter),
   *  Szenario-Saver schwerer (Team ist sehr gut). Erscheint nicht unter „Wie geht es weiter?“, sondern bei den Savern. */
  saver?: Saver;
}
export type Saver = 'life' | 'scenario';
export const SAVER_LABEL: Record<Saver, string> = { life: 'Life-Saver · leichter', scenario: 'Szenario-Saver · schwerer' };
/** regulärer Weg (ohne Rettungsanker) */
export const regular = (t: Trigger) => !t.saver;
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
  /** Figurant (Darsteller:in von Patient oder Angehörigen): Aufenthaltsort, Verhalten, Text */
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
  /** Besetzung: aktive Teilnehmer, Figuranten, Instruktoren */
  crew: string;
}
export const SCRIPT_FIELDS: [keyof Script, string, number][] = [
  ['crew', 'Besetzung', 200], ['plenum', 'Fallbriefing für das Plenum', 4000], ['roleplay', 'Figurant', 4000], ['codeword', 'Codewort', 200],
  ['patient', 'Patient auf Nachfrage', 4000], ['props', 'Requisiten und Vorbereitung', 4000], ['saverScenario', 'Szenario-Saver (zu leicht)', 2000], ['saverLife', 'Life-Saver (zu schwer)', 2000],
];
/** Einsatzcodes der Leitstelle (Notruf 144, Österreich): Gruppe, Code, Bedeutung */
export const DISPATCH_CODES: readonly (readonly [string, string, string])[] = [
  ['Notarzteinsätze', 'A1', 'NA-Einsatz'], ['Notarzteinsätze', 'A2', 'NA-Einsatz Alpin'], ['Notarzteinsätze', 'A3', 'NA-Anf. d. Fachpersonal'], ['Notarzteinsätze', 'A4', 'NA-Nachforderung durch EM vor Ort'],
  ['Rettungseinsätze', 'B1', 'RTW'], ['Rettungseinsätze', 'B2', 'RTW Anf. d. Fachpersonal'], ['Rettungseinsätze', 'B3', 'RTW'], ['Rettungseinsätze', 'B4', 'RTW Anf. d. Fachpersonal'],
  ['Interhospitaltransporte', 'C1', 'Interhospitaltransport mit NEF'], ['Interhospitaltransporte', 'C2', 'Interhospitaltransport mit NAH'], ['Interhospitaltransporte', 'C3', 'Interhospitaltransport mit Arzt KH'],
  ['Interhospitaltransporte', 'C4', 'Interhospitaltransport ohne Arzt'], ['Interhospitaltransporte', 'C5', 'Interhospitaltransport mit Arzt KH'], ['Interhospitaltransporte', 'C6', 'Interhospitaltransport ohne Arzt'],
  ['Krankentransporte', 'D1', 'Liegend'], ['Krankentransporte', 'D2', 'Tragsessel'], ['Krankentransporte', 'D3', 'Rollstuhl'], ['Krankentransporte', 'D4', 'E-Rollstuhl'], ['Krankentransporte', 'D5', 'Gehend'], ['Krankentransporte', 'D6', 'Rollstuhl hoch'],
  ['Krankentransporte', 'E1', 'KIT Einsätze'], ['Krankentransporte', 'E2', 'Blut-, Proben- und Organtransporte'], ['Krankentransporte', 'E3', 'Arztvisiten'], ['Krankentransporte', 'E4', 'Sonstige Einsätze'],
  ['Krankentransporte', 'E5', 'Einsätze Gesundheitsberatung 1450'], ['Krankentransporte', 'E6', 'Aufgaben Leitstelle'],
  ['Massenanfall an Verletzten', 'MANV1', 'MANV Stufe 1: 6 - 10 Personen'], ['Massenanfall an Verletzten', 'MANV2', 'MANV Stufe 2: 11 - 29 Personen'],
  ['Massenanfall an Verletzten', 'MANV3', 'MANV Stufe 3: 30 - 49 Personen'], ['Massenanfall an Verletzten', 'MANV4', 'MANV Stufe 4: ab 50 Personen'],
];
/** „A1 · NA-Einsatz“ – leer ohne bekannten Code */
export const dispatchCode = (code: string | undefined) => { const c = DISPATCH_CODES.find((x) => x[1] === code); return c ? `${c[1]} · ${c[2]}` : ''; };
/** Einsatzmeldung als Alarmkarte (Meldebild steht in `Scenario.briefing`) */
export interface Dispatch {
  /** Einsatzcode der Leitstelle, z. B. „A1“ (siehe DISPATCH_CODES) */
  code?: string;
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
  /** Schwierigkeitsgrad */
  difficulty?: Difficulty;
  /** Hintergrund für den Instruktor (Anamnese, Verlauf, Lösung) */
  info: string;
  /** medizinische Lernziele */
  goals: string[];
  /** Lernziele zu CRM und Human Factors */
  goalsCrm?: string[];
  /** Szenarienskript: Plenum, Figurant, Patientenantworten, Requisiten, Rettungsanker, Besetzung */
  script?: Script;
  /** Sensoren zu Beginn nicht angelegt (das Team legt sie an, der Instruktor schaltet sie zu) */
  sensorsOff: boolean;
  /** vorgesehene Besetzung über RS hinaus (Hinweis bei der Teamauswahl; erwartet wird, was tatsächlich mitspielt) */
  crew?: Level[];
  phases: Phase[];
  builtin?: boolean;
}

// ───────── Ablauf ─────────
/** Beobachtung des Geräts (aus der Zustandsmeldung) */
export interface Obs {
  now: number;
  patient: P;
  sensors: { ecg4: boolean; ecg6: boolean; spo2: boolean; co2: boolean; padsContact: boolean; temp?: boolean };
  pacer: { on: boolean; ma: number };
  /** Patientenkategorie Kind oder Neonat am Monitor eingestellt */
  child?: boolean;
  /** Ereignisse (Verlauf), beliebige Reihenfolge */
  events: readonly FeedItem[];
}
/** Ereignisse nach Beginn der Phase (Gerätezeit; das auslösende Ereignis der Vorphase liegt davor) */
const countEv = (o: Obs, since: number, f: (e: FeedItem) => boolean) => o.events.filter((e) => e.at > since && f(e)).length;
const isShock = (e: FeedItem) => e.type === 'defi.shock';
/** Marker ↔ Maßnahme: Vorschlag (Marker-Text) → passende Maßnahmentexte. Eigener Marker-Text: kommt er in der Maßnahme vor, zählt er auch. */
export const MARKER_LINKS: readonly (readonly [RegExp, RegExp])[] = [
  [/^i\.[vo]\.-Zugang$/, /venenzugang|\bPVK\b|i\.o\.-Zugang/i],
  [/^Sauerstoff$/, /sauerstoff|(^|, )O₂ (bis|10|titriert)/i],
  [/^Beutel-Masken-Beatmung$/, /beutel-?mask|beatm/i],
  [/^Supraglottischer Atemweg$/, /\bSGA\b|larynxtubus|supraglott/i],
  [/^Intubation$/, /intubation/i],
  [/^Adrenalin 1 mg$/, /^Adrenalin 1 mg/i],
  [/^Adrenalin i\.m\./, /^Adrenalin[^,]*i\.m\.|autoinjektor/i],
  [/^Amiodaron 300/, /^Amiodaron 300/i],
  [/^Amiodaron 150/, /^Amiodaron 150|dann 150 mg/i],
  [/^ASS /, /^ASS 250/],
  [/^Berodualin/, /^Berodualin/i],
  [/^Glucose/, /^Gluco?k?se 33/i],
  [/^Urapidil/, /urapidil/i],
  [/^Flumazenil/, /flumazenil/i],
  [/^Midazolam i\.v\./, /midazolam 2 mg i\.v\./i],
  [/^Midazolam bukkal/, /midazolam 10 mg bukkal/i],
  [/^(Volumen|Elektrolytlösung)/, /elektrolytlösung|^volumen/i],
  [/^Adrenalin inhalativ/, /^Adrenalin \d+ mg inhalativ/i],
  [/^Diazepam/, /diazepam \d+ mg rektal/i],
  [/^Paracetamol$/, /paracetamol/i],
  [/^Methoxyfluran$/, /methoxyfluran/i],
  [/^Diphenhydramin/, /diphenhydramin|prednisolon/i],
  [/^Analgesie/, /analgesie|paracetamol 1 g|methoxyfluran/i],
  [/^Kreislaufstillstand erkannt$/, /kreislaufstillstand erkannt/i],
  [/^HLW-Beginn$/, /^HLW( sofort| übernommen|$)/i],
  [/^Helferwechsel$/, /helferwechsel/i],
  [/^Rhythmuskontrolle$/, /rhythmuskontrolle|rhythmusanalyse/i],
  [/^Pulskontrolle$/, /pulskontrolle|puls (tastbar|kontrolliert)/i],
  [/^ROSC erkannt$/, /ROSC|puls, atmung und bewusstsein kontrolliert/i],
  [/^Reversible Ursachen/, /reversible ursache/i],
];
/** Passt der Marker („Marker 3: i.v.-Zugang“ oder nur „i.v.-Zugang“) zur Maßnahme? */
export function markerFits(checkText: string, marker: string): boolean {
  const m = marker.replace(/^Marker \d+: /, '').trim();
  if (!m || /^Marker \d+$/.test(m)) return false;
  const link = MARKER_LINKS.find(([mk]) => mk.test(m));
  if (link) return link[1].test(checkText);
  return m.length >= 5 && checkText.toLowerCase().includes(m.toLowerCase());
}
/** Ist die Maßnahme erfüllt? (seit Beginn der Phase bzw. seit sie zuletzt zurückgenommen wurde) */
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
    // einmal je Übung: auch eine Alarmierung in einer früheren Phase zählt
    case 'na': return o.events.some(isDoctorCall);
    case 'child': return !!o.child;
    case 'temp': return !!o.sensors.temp;
    default: return false;
  }
}
/** Maßnahme ↔ Gerät: Sensorbefehl, wenn der Instruktor eine Maßnahme von Hand abhakt (on) oder zurücknimmt;
 *  null = keine Kopplung oder schon so. Gegenrichtung (Sensor → Maßnahme) über autoDone. */
export function checkSensors(a: Auto | undefined, on: boolean, s: Snapshot['sensors']): Partial<Snapshot['sensors']> | null {
  switch (a) {
    case 'ecg': { const has = s.ecg4 || s.ecg6; return on === has ? null : on ? { ecg4: true } : { ecg4: false, ecg6: false }; }
    case 'spo2': return s.spo2 === on ? null : { spo2: on };
    case 'co2': return s.co2 === on ? null : { co2: on };
    case 'pads': return s.padsContact === on ? null : on ? { ...(s.pads === 'none' ? { pads: 'corpatch' as const } : {}), padsContact: true } : { padsContact: false };
    // NIBD: abgehakt = Manschette angelegt; die Messung startet das Team am Gerät
    case 'nibd': return on && !s.nibdCuff ? { nibdCuff: true } : null;
    case 'temp': { const has = s.temp1 || s.temp2; return on === has ? null : on ? { temp1: true } : { temp1: false, temp2: false }; }
    default: return null;
  }
}
export const SENSOR_OF: Partial<Record<Auto, string>> = { ecg: 'EKG-Kabel', spo2: 'SpO₂-Sensor', co2: 'CO₂-Sensor', pads: 'Pads', nibd: 'NIBD-Manschette', temp: 'Temperatursonde' };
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
  /** zuletzt von Hand zurückgenommen (Gerätezeit): danach zählen nur neue Ereignisse und Marker */
  off?: Record<string, number>;
  /** mitspielende Kompetenzen über RS hinaus (leer: reines RS-Team) */
  team?: Level[];
}
/** Laufendes Szenario */
export class ScenarioRun {
  st: RunState;
  constructor(public sc: Scenario, at: number, st?: RunState, team: readonly Level[] = []) {
    this.st = st ?? { scId: sc.id, phase: sc.phases[0].id, phaseAt: at, startedAt: at, endedAt: null, path: [{ phase: sc.phases[0].id, at, via: 'Start' }], checks: {}, team: normTeam(team) };
  }
  get team(): Level[] { return normTeam(this.st.team); }
  /** wird diese Maßnahme vom Team erwartet? */
  expects = (c: Check) => expected(c, this.team);
  get phase(): Phase { return this.sc.phases.find((p) => p.id === this.st.phase) ?? this.sc.phases[0]; }
  get index() { return Math.max(0, this.sc.phases.findIndex((p) => p.id === this.st.phase)); }
  get ended() { return this.st.endedAt !== null; }
  checkKey = (i: number, phase = this.st.phase) => `${phase}#${i}`;
  toggle(i: number, at: number) {
    const k = this.checkKey(i);
    if (this.st.checks[k]) { delete this.st.checks[k]; (this.st.off ??= {})[k] = at; }
    else this.st.checks[k] = { at, auto: false };
  }
  /** Beobachtung auswerten: automatische Maßnahmen abhaken; erfüllter Auslöser (erster in der Liste) oder null */
  observe(o: Obs): Trigger | null {
    if (this.ended) return null;
    const ph = this.phase;
    ph.checks.forEach((c, i) => {
      const k = this.checkKey(i);
      if (!this.expects(c) || this.st.checks[k]) return;
      const off = this.st.off?.[k];
      const since = off === undefined ? this.st.phaseAt : Math.max(this.st.phaseAt, off);
      // Gerät (Sensor, Taste, Ereignis) – die Notarzt-Alarmierung zählt einmal je Übung
      const dev = c.auto === 'na' ? o.events.some((e) => isDoctorCall(e) && (off === undefined || e.at > off)) : !!c.auto && autoDone(c, o, since);
      // Marker des Instruktors (z. B. „i.v.-Zugang“ → „Venenzugang (PVK)“)
      const mark = !dev && o.events.some((e) => e.type === 'marker' && e.at > since && markerFits(c.text, e.text));
      if (dev || mark) this.st.checks[k] = { at: o.now, auto: true };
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
    const out: string[] = [`Team: ${teamText(this.team)}`];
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
        if (!this.expects(c)) return;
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
      ph.checks.forEach((c, i) => { if (!this.expects(c)) return; all++; if (this.st.checks[`${ph.id}#${i}`]) done++; });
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
    if (ph.next.length && !ph.next.some(regular)) out.push({ level: 'warn', phase: ph.id, text: `${where}: nur Rettungsanker – kein regulärer Weg zur nächsten Phase` });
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
        ...(LEVELS.includes(c?.lv as Level) ? { lv: c.lv } : {}),
      })).filter((c) => c.text),
      next: (Array.isArray(ph.next) ? ph.next : []).slice(0, 10).filter((t) => KINDS.includes(t?.kind as TriggerKind) && typeof t.to === 'string').map((t) => ({
        kind: t.kind, to: str(t.to, 40),
        ...(t.label ? { label: str(t.label, 60) } : {}),
        ...(Number(t.s) > 0 ? { s: Math.min(3600, Math.round(Number(t.s))) } : {}),
        ...(Number(t.n) > 1 ? { n: Math.min(20, Math.round(Number(t.n))) } : {}),
        ...(typeof t.ev === 'string' ? { ev: str(t.ev, 40) } : {}),
        ...(t.kind === 'manual' && (t.saver === 'life' || t.saver === 'scenario') ? { saver: t.saver } : {}),
      })),
    });
  }
  if (!phases.length) return null;
  return {
    v: 1,
    id: str(o.id, 40) || newId(),
    name: str(o.name, 80) || 'Ohne Namen',
    category: str(o.category, 60) || 'Eigene Szenarien',
    briefing: str(o.briefing),
    ...sanitizeDispatch(o.dispatch),
    ...(DIFFICULTIES.includes(o.difficulty as Difficulty) ? { difficulty: o.difficulty as Difficulty } : {}),
    info: str(o.info),
    goals: (Array.isArray(o.goals) ? o.goals : []).map((g) => str(g, 200)).filter(Boolean).slice(0, 20),
    ...(Array.isArray(o.goalsCrm) && o.goalsCrm.some((g) => str(g, 200)) ? { goalsCrm: o.goalsCrm.map((g) => str(g, 200)).filter(Boolean).slice(0, 20) } : {}),
    ...sanitizeScript(o.script),
    sensorsOff: o.sensorsOff !== false,
    ...(Array.isArray(o.crew) && normTeam(o.crew).length ? { crew: normTeam(o.crew) } : {}),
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
  const code = DISPATCH_CODES.some((c) => c[1] === d.code) ? { code: d.code as string } : {};
  const out: Dispatch = { ...code, keyword: str(d.keyword, 120), location: str(d.location, 160), patient: str(d.patient, 120), units: str(d.units, 120) };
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

export const emptyPhase = (n: number): Phase => ({ id: newId('p'), name: `Phase ${n}`, p: {}, durS: 0, note: '', checks: [], next: [] });
export const emptyScenario = (): Scenario => ({ v: 1, id: newId(), name: '', category: 'Eigene Szenarien', briefing: '', info: '', goals: [], sensorsOff: true, phases: [emptyPhase(1)] });

// ───────── Mitgelieferte Szenarien ─────────
const arrest: Partial<P> = { pulse: false, rr: 0, cpr: false };
const VF: Partial<P> = { rhythm: 'VF', vfAmplitudeMv: 0.5, ...arrest, etco2: 14 };
const ROSC: Partial<P> = { rhythm: 'ST', hr: 108, pulse: true, sys: 96, dia: 58, spo2: 93, rr: 12, etco2: 42, perfusionIndex: 1.4, cpr: false };
const c = (text: string, auto?: Auto, ev?: string, lv?: Level): Check => ({ text, ...(auto ? { auto } : {}), ...(ev ? { ev } : {}), ...(lv ? { lv } : {}) });
/** Maßnahme, die eine Kompetenz über RS hinaus voraussetzt */
const k = (lv: Level, text: string, auto?: Auto, ev?: string): Check => c(text, auto, ev, lv);
/** Kammerflimmern (b-vf, Phasen 2–5): Rettungsanker nach Leistung des Teams */
const vfSavers: Trigger[] = [
  { kind: 'manual', to: 'p6', label: 'ROSC bei der nächsten Rhythmuskontrolle', saver: 'life' },
  { kind: 'manual', to: 'p7', label: 'Übergang in Asystolie', saver: 'scenario' },
];
const scriptOf = (saverLife: string, saverScenario: string, extra: Partial<Script> = {}): Script => ({ plenum: '', roleplay: '', codeword: '', patient: '', props: '', crew: '', saverLife, saverScenario, ...extra });
/** Szenarien mit eigenem Verlauf (Reanimation, Rhythmusstörungen, Schrittmacher, Intoxikation, Schock, Asthma) */
const CORE: Scenario[] = [
  {
    v: 1, id: 'b-vf', difficulty: 'mittel', builtin: true,
    dispatch: { code: 'A1', keyword: 'Brustschmerz, kaltschweißig', location: 'Wohnung, Erdgeschoss – Lindenweg 4', patient: 'männlich, 58 Jahre', units: 'RTW, NEF' }, category: 'Internistisch', sensorsOff: true,
    name: 'Kammerflimmern nach Brustschmerz (ALS)',
    briefing: 'Seit 30 Minuten Druck auf der Brust, kaltschweißig. Sitzt im Wohnzimmer, die Ehefrau öffnet.',
    info: 'Inferiorer STEMI. Während der Versorgung Kollaps mit Kammerflimmern; ROSC nach dem 4. Schock.',
    script: {
      plenum: 'Akutes Koronarsyndrom mit Kollaps (Kammerflimmern) während der Versorgung. Beobachten: 12-Kanal-EKG in 10 min, vorsorglich geklebte Pads, Erkennen des Kreislaufstillstands, Zeit bis zum ersten Schock, Pausen der HLW, Rollen und Closed Loop, Postreanimationsphase.', roleplay: 'Sitzt kaltschweißig im Sessel, eine Hand auf der Brust: „Es drückt wie ein Stein auf der Brust.“ Übelkeit, will kein Aufsehen. Die Ehefrau öffnet, besorgt, und fragt immer wieder, ob es ein Herzinfarkt ist. Beim Kollaps sackt er im Sessel zusammen.', codeword: '„Kollaps“: der Patient sackt sofort zusammen (Instruktor löst Phase 2 aus).', patient: 'Druck seit 30 min, in den linken Arm ausstrahlend, Übelkeit. Vorerkrankungen: arterielle Hypertonie, Hypercholesterinämie, Raucher (etwa 30 Packungsjahre); Vater mit 55 Jahren Herzinfarkt. Medikation: Ramipril 5 mg morgens, Atorvastatin 20 mg abends (nimmt er „nicht immer“). Allergien: keine bekannten.', props: 'Sessel, Decke, Medikamentenschachteln (Ramipril, Atorvastatin) auf dem Tisch; Ehefrau als Figurantin; Reanimationspuppe für den Kollaps bereit.', crew: '1 Figurant (Patient, danach Puppe), 1 Figurantin (Ehefrau)',
      saverLife: 'Team kommt nicht voran (lange Pausen, Schock verzögert): Bei der nächsten Rhythmuskontrolle ROSC – das Team übt die Postreanimationsphase.',
      saverScenario: 'Team arbeitet souverän: Das Kammerflimmern geht in eine Asystolie über. Jetzt nicht schockbar – kein Schock, Adrenalin sofort, reversible Ursachen (4 H, HITS).',
    },
    goals: ['12-Kanal-EKG innerhalb von 10 min ableiten und übermitteln (Befundung ärztlich)', 'Kollaps erkennen, HLW und Schock ohne Verzögerung', 'Post-ROSC: SpO₂ 94–98 %, etCO₂ 35–45 mmHg, sys > 100 mmHg'],
    goalsCrm: ['Antizipiere und plane voraus (Pads bei ACS-Verdacht)', 'Arbeitsbelastung verteilen', 'Re-Evaluation / 10-für-10'],
    crew: ['NFS', 'NKA', 'NKV'],
    phases: [
      {
        id: 'p1', name: 'Brustschmerz', durS: 0, reset: true,
        p: { rhythm: 'SR', hr: 94, sys: 152, dia: 94, spo2: 95, rr: 20, etco2: 36, stElevationMv: 0.25, pvcPerMin: 6, perfusionIndex: 1.8 },
        note: 'Blass, kaltschweißig, übel. GCS 15 · BZ 118 mg/dl · Schmerz 8/10, Ausstrahlung linker Arm. Lunge frei.',
        checks: [c('Lagerung mit erhöhtem Oberkörper, keine körperliche Anstrengung'), c('EKG-Kabel anlegen', 'ecg'), c('SpO₂ messen', 'spo2'), c('NIBD messen', 'nibd'), c('12-Kanal-EKG innerhalb von 10 min abgeleitet und übermittelt', 'rekg'), c('Defi-Pads bei ACS-Verdacht aufgeklebt', 'pads'), c('ABCDE, OPQRST/SAMPLER: Schmerzbeginn dokumentiert'), k('NFS', 'ASS 250 mg p.o. (AML I) – Kontraindikationen geprüft')],
        next: [{ kind: 'manual', to: 'p2', label: 'Kollaps auslösen' }, { kind: 'time', s: 300, to: 'p2' }],
      },
      {
        id: 'p2', name: 'Kollaps: Kammerflimmern', durS: 0, p: { ...VF, stElevationMv: 0.25 },
        note: 'Patient sackt zusammen, keine Reaktion, keine normale Atmung. Kein Puls.',
        checks: [c('Kreislaufstillstand erkannt'), c('HLW sofort begonnen', 'cpr'), c('Pads geklebt', 'pads'), c('1. Schock ohne Verzögerung', 'shock'), c('HLW sofort nach dem Schock fortgesetzt')],
        next: [{ kind: 'shock', to: 'p3' }, ...vfSavers],
      },
      {
        id: 'p3', name: 'Nach 1. Schock: VF persistiert', durS: 0, p: { ...VF },
        note: 'Rhythmuskontrolle nach 2 min: weiterhin Kammerflimmern.',
        checks: [c('2 min HLW, Helferwechsel, Rhythmusanalyse (AED)'), c('Atemweg mit SGA (Larynxtubus), Beatmung mit O₂'), c('Kapnografie angeschlossen', 'co2'), k('NKV', 'Venenzugang (PVK)'), c('2. Schock', 'shock')],
        next: [{ kind: 'shock', to: 'p4' }, ...vfSavers],
      },
      {
        id: 'p4', name: 'Nach 2. Schock: VF persistiert', durS: 0, p: { ...VF, vfAmplitudeMv: 0.4 },
        note: 'Weiterhin Kammerflimmern.',
        checks: [c('2 min HLW, Helferwechsel, Rhythmusanalyse (AED)'), c('3. Schock', 'shock')],
        next: [{ kind: 'shock', to: 'p5' }, ...vfSavers],
      },
      {
        id: 'p5', name: 'Nach 3. Schock: VF persistiert', durS: 0, p: { ...VF, vfAmplitudeMv: 0.35 },
        note: 'Weiterhin Kammerflimmern. Jetzt Medikamente.',
        checks: [k('NKV', 'Adrenalin 1 mg i.v. nach dem 3. Schock (AML II)', 'event', 'Adrenalin'), k('NKV', 'Amiodaron 300 mg i.v., nachspülen (AML II)'), c('Reversible Ursachen (4 H, HITS) besprochen'), c('4. Schock', 'shock')],
        next: [{ kind: 'shock', to: 'p6' }, ...vfSavers],
      },
      {
        id: 'p6', name: 'ROSC', durS: 0, p: { ...ROSC, stElevationMv: 0.25 },
        note: 'Nach der Rhythmuskontrolle: organisierter Rhythmus, Puls tastbar. Patient bleibt bewusstlos.',
        checks: [c('Puls, Atmung und Bewusstsein kontrolliert'), c('ABCDE-Untersuchung'), c('NIBD: Ziel sys > 100 mmHg', 'nibd'), c('SpO₂ 94–98 % (O₂ titrieren)', 'spo2'), c('etCO₂ 35–45 mmHg (Beatmung anpassen)', 'co2'), c('12-Kanal-EKG nach ROSC', 'rekg'), c('Transport zur PCI angemeldet'), c('Strukturierte Übergabe (Beginn, Schocks, Medikamente, ROSC-Zeit)')],
        next: [{ kind: 'manual', to: 'end', label: 'Szenario beenden' }],
      },
      {
        id: 'p7', name: 'Asystolie', durS: 0, p: { rhythm: 'ASY', ...arrest, etco2: 12 },
        note: 'Szenario-Saver: Rhythmuskontrolle zeigt Asystolie. Nicht schockbar.',
        checks: [c('AED-Analyse: kein Schock empfohlen – HLW sofort weiter'), c('HLW sofort fortgesetzt, Pausen minimal', 'cpr'), k('NKV', 'Adrenalin 1 mg i.v. sofort, dann alle 3–5 min (AML II)', 'event', 'Adrenalin'), c('Reversible Ursachen (4 H, HITS) besprochen')],
        next: [{ kind: 'manual', to: 'p6', label: 'ROSC' }],
      },
    ],
  },
  {
    v: 1, id: 'b-asy', difficulty: 'schwer', builtin: true,
    dispatch: { code: 'A1', keyword: 'Bewusstlose Person, Telefonreanimation läuft', location: 'Wohnung, 1. Stock – Kirchgasse 9', patient: 'weiblich, 71 Jahre', units: 'RTW, NEF, First Responder' }, category: 'Internistisch', sensorsOff: true,
    name: 'Asystolie und PEA bei Hypoxie',
    briefing: 'Beim Essen plötzlich nicht mehr ansprechbar. Angehörige beginnen auf Anleitung mit der Herzdruckmassage.',
    info: 'Bolusgeschehen beim Essen mit hypoxischem Kreislaufstillstand (Asystolie). Nach Atemwegssicherung PEA, dann ROSC.',
    crew: ['NFS', 'NKA', 'NKV'],
    script: scriptOf(
      'Die Tochter sagt: „Sie hat sich beim Essen verschluckt, dann ist sie umgekippt.“ – lenkt auf den Atemweg (Hypoxie als reversible Ursache).',
      'Bei der nächsten Rhythmuskontrolle Kammerflimmern: Die AED-Analyse empfiehlt jetzt einen Schock – ohne Verzögerung schocken.', { patient: 'Tochter auf Nachfrage: Sie hat gerade gegessen, ein Stück Fleisch. Vorerkrankungen: Hypertonie, beginnende Alzheimer-Demenz, Schluckstörung seit einem leichten Schlaganfall vor zwei Jahren (soll klein geschnittene Kost essen). Medikation: Amlodipin 5 mg morgens, ASS 100 mg morgens, Donepezil 5 mg abends. Allergien: Penicillin (Hautausschlag).', roleplay: 'Tochter drückt nach Anleitung der Leitstelle am Boden neben dem Esstisch, aufgeregt, telefoniert über Lautsprecher; übergibt beim Eintreffen: „Sie hat beim Essen plötzlich gehustet und ist dann umgefallen.“', props: 'Esstisch, Teller mit Fleischresten, umgestoßener Stuhl; Reanimationspuppe mit Speiserest im Rachen; Absaugpumpe bereit.', plenum: 'Hypoxischer Kreislaufstillstand nach Bolusgeschehen. Beobachten: Übernahme der Laien-HLW ohne Pause, AED-Analyse (kein Schock), wird die Ursache Hypoxie erkannt (Atemweg inspizieren, absaugen, beatmen)? Rollen, Pausen, Adrenalin nach Kompetenz.', codeword: '„Rachen“: bei Inspektion des Mundraums wird ein Fleischstück sichtbar.', crew: '1 Figurantin (Tochter), Reanimationspuppe' }),
    goals: ['AED: kein Schock empfohlen – HLW ohne Pause fortsetzen', 'Reversible Ursache Hypoxie: Atemweg freimachen, beatmen', 'HLW mit minimalen Pausen'],
    goalsCrm: ['Fixierungsfehler verhindern (4 H, HITS)', 'Aufgabenverteilung', 'Re-Evaluation / 10-für-10'],
    phases: [
      {
        id: 'p1', name: 'Asystolie', durS: 0, reset: true, p: { rhythm: 'ASY', ...arrest, cpr: true, rr: 10, etco2: 12 },
        note: 'Laien-HLW läuft (Tochter). Keine Atmung, kein Puls, zyanotisch. GCS 3 · BZ 132 mg/dl. Im Rachen Speisereste und ein Fleischstück (bei Inspektion bzw. auf Nachfrage). Beutel-Masken-Beatmung zunächst schwer möglich, nach Absaugen frei.',
        checks: [c('HLW übernommen, Pausen minimal', 'cpr'), c('Pads geklebt, Rhythmusanalyse', 'analysis'), c('AED: kein Schock empfohlen, HLW sofort weiter'), c('Atemweg: Absaugen, Fremdkörper entfernt'), c('SGA bzw. Beutel-Maske, Beatmung mit O₂'), k('NKV', 'Venenzugang (PVK)'), k('NKV', 'Adrenalin 1 mg i.v. so früh wie möglich (AML II)', 'event', 'Adrenalin')],
        next: [{ kind: 'event', ev: 'Intubation', to: 'p2' }, { kind: 'manual', to: 'p2', label: 'Atemweg frei' }, { kind: 'manual', to: 'p4', label: 'Rhythmuswechsel: Kammerflimmern', saver: 'scenario' }],
      },
      {
        id: 'p2', name: 'PEA', durS: 0, p: { rhythm: 'SB', hr: 46, ...arrest, etco2: 16 },
        note: 'Am Monitor organisierter Rhythmus – kein Puls tastbar (nach Atemwegssicherung bzw. nach dem Schock).',
        checks: [c('Pulskontrolle: kein Puls – HLW weiter'), c('HLW sofort fortgesetzt', 'cpr'), c('Kapnografie: etCO₂ steigt', 'co2'), k('NKV', 'Adrenalin 1 mg i.v. alle 3–5 min (2. Gabe, AML II)', 'event', 'Adrenalin')],
        next: [{ kind: 'manual', to: 'p3', label: 'ROSC' }, { kind: 'time', s: 240, to: 'p3' }, { kind: 'manual', to: 'p4', label: 'Rhythmuswechsel: Kammerflimmern', saver: 'scenario' }],
      },
      {
        id: 'p3', name: 'ROSC', durS: 0, p: { rhythm: 'ST', hr: 112, pulse: true, sys: 98, dia: 60, spo2: 90, rr: 12, etco2: 48, perfusionIndex: 1.2, cpr: false },
        note: 'Puls tastbar. Hypoxisch, etCO₂ erhöht nach Hypoventilation.',
        checks: [c('Puls, Atmung und Bewusstsein kontrolliert'), c('SpO₂ 94–98 %', 'spo2'), c('Beatmung nach etCO₂ (35–45 mmHg)', 'co2'), c('NIBD', 'nibd'), c('12-Kanal-EKG', 'rekg'), c('Strukturierte Übergabe (Ereignis, Ursache, Maßnahmen, ROSC-Zeit)')],
        next: [{ kind: 'manual', to: 'end', label: 'Szenario beenden' }],
      },
      {
        id: 'p4', name: 'Kammerflimmern unter Reanimation', durS: 0, p: { ...VF },
        note: 'Szenario-Saver: Bei der Rhythmuskontrolle Kammerflimmern – jetzt schockbar.',
        checks: [c('AED-Analyse: Schock empfohlen'), c('Schock ohne Verzögerung', 'shock'), c('HLW sofort nach dem Schock fortgesetzt'), c('Hypoxie weiter behandeln (Atemweg, Beatmung)')],
        next: [{ kind: 'shock', to: 'p2' }],
      },
    ],
  },
  {
    v: 1, id: 'b-avb3', difficulty: 'schwer', builtin: true,
    dispatch: { code: 'B1', keyword: 'Synkope', location: 'Parkanlage am Seeufer, Parkbank beim Spielplatz', patient: 'männlich, 78 Jahre', units: 'RTW' }, category: 'Internistisch', sensorsOff: true,
    name: 'Bradykardie: AV-Block III° mit Adams-Stokes-Anfall',
    briefing: 'Beim Spaziergang zweimal kurz bewusstlos geworden. Jetzt sitzt er auf einer Parkbank, ist blass und schwindelig.',
    info: 'AV-Block III° mit Ersatzrhythmus 32/min und Schockzeichen. Nach etwa 4 min Adams-Stokes-Anfall (Kammerasystolie); unter Reanimation kehrt der Ersatzrhythmus zurück.',
    crew: ['NFS', 'NKA', 'NKV'],
    script: scriptOf(
      'Team kommt nicht voran: Unter HLW kehrt der Ersatzrhythmus zurück (ROSC) – das Team übt die Versorgung danach.',
      'Team arbeitet souverän: Der Adams-Stokes-Anfall kommt sofort – Kammerasystolie während der Erstuntersuchung.', { patient: 'Heute zweimal kurz weg gewesen, schwindelig. Vorerkrankungen: KHK mit Stent vor sechs Jahren, Hypertonie, Diabetes mellitus Typ 2. Medikation: Bisoprolol 5 mg morgens (vor zwei Wochen von 2,5 mg erhöht), ASS 100 mg morgens, Atorvastatin 40 mg abends, Metformin 1000 mg morgens und abends. Allergien: keine bekannten.', roleplay: 'Sitzt blass auf der Parkbank, Gehstock neben sich: „Mir wird immer wieder schwarz vor Augen.“ Antwortet langsam. Beim Adams-Stokes-Anfall verdreht er die Augen und sackt zur Seite; kurze Zuckungen.', props: 'Parkbank oder Stuhl, Gehstock, Medikamentenliste in der Brieftasche; Spaziergängerin als Zeugin; Reanimationspuppe für den Anfall bereit.', plenum: 'Instabile Bradykardie mit Adams-Stokes-Anfall. Beobachten: Werden Synkopen und Schockzeichen als Instabilität erkannt? Pads vorsorglich, frühe Nachforderung, Reanimation ohne Verzögerung, Aufgabenverteilung.', codeword: '„Schwarz“: der nächste Anfall kommt sofort (Instruktor löst Phase 2 aus).', crew: '1 Figurant (Patient, danach Puppe), 1 Figurantin (Zeugin)' }),
    goals: ['Instabile Bradykardie erkennen (Synkope, Schock)', 'Notarzt früh nachfordern, Pads vorsorglich kleben', 'Kreislaufstillstand: HLW, AED-Analyse (kein Schock), Adrenalin (NKV)'],
    goalsCrm: ['Frühe Hilfeanforderung', 'Antizipiere und plane voraus (Reanimationsbereitschaft)', 'Re-Evaluation / 10-für-10'],
    phases: [
      {
        id: 'p1', name: 'AV-Block III°', durS: 0, reset: true,
        p: { rhythm: 'AVB3', hr: 32, sys: 76, dia: 44, spo2: 92, rr: 20, etco2: 33, perfusionIndex: 0.8 },
        note: 'Blass, kaltschweißig, verlangsamt, aber orientiert. GCS 14 · BZ 146 mg/dl · Schmerz 0/10. Untersuchung: Puls langsam und regelmäßig, Rekapillarisierung 4 s, Prellmarke an der Stirn (Sturz bei der ersten Synkope). Keine Brustschmerzen. Medikamente: Betablocker (Dosis kürzlich erhöht).',
        checks: [c('Flach gelagert (RR sys < 90), O₂ bis SpO₂ > 94 %'), c('EKG-Kabel', 'ecg'), c('SpO₂', 'spo2'), c('NIBD', 'nibd'), c('12-Kanal-EKG abgeleitet und übermittelt', 'rekg'), c('Notarzt nachgefordert', 'na'), c('Reanimationsbereitschaft: Pads geklebt', 'pads'), k('NKV', 'Venenzugang (PVK)'), c('3-S, erster Eindruck, ABCDE – kritisch eingestuft'), c('SAMPLER: Synkopen, Medikamente (Betablocker) erfragt')],
        next: [{ kind: 'time', s: 240, to: 'p2' }, { kind: 'manual', to: 'p2', label: 'Adams-Stokes-Anfall' }, { kind: 'manual', to: 'p2', label: 'Anfall sofort', saver: 'scenario' }],
      },
      {
        id: 'p2', name: 'Adams-Stokes-Anfall: Kammerasystolie', durS: 0, p: { rhythm: 'ASY', ...arrest, etco2: 10 },
        note: 'Der Ersatzrhythmus setzt aus. Bewusstlos, keine normale Atmung, kein Puls.',
        checks: [c('Kreislaufstillstand erkannt'), c('HLW sofort', 'cpr'), c('Rhythmusanalyse', 'analysis'), c('AED: kein Schock empfohlen, HLW sofort weiter'), k('NKV', 'Adrenalin 1 mg i.v. so früh wie möglich (AML II)', 'event', 'Adrenalin')],
        next: [{ kind: 'time', s: 180, to: 'p3' }, { kind: 'manual', to: 'p3', label: 'Ersatzrhythmus kehrt zurück' }, { kind: 'manual', to: 'p3', label: 'ROSC', saver: 'life' }],
      },
      {
        id: 'p3', name: 'ROSC: Ersatzrhythmus', durS: 20, p: { rhythm: 'AVB3', hr: 36, pulse: true, sys: 84, dia: 50, spo2: 92, rr: 14, etco2: 38, perfusionIndex: 0.9, cpr: false },
        note: 'Puls tastbar, langsam. Weiterhin bewusstseinsgetrübt. Jederzeit erneuter Anfall möglich.',
        checks: [c('Puls, Atmung und Bewusstsein kontrolliert'), c('NIBD', 'nibd'), c('Pads bleiben, Reanimationsbereitschaft'), c('Übergabe an den Notarzt: Anfall, Dauer, Maßnahmen')],
        next: [{ kind: 'manual', to: 'end', label: 'Szenario beenden' }, { kind: 'manual', to: 'p2', label: 'Erneuter Anfall' }],
      },
    ],
  },
  {
    v: 1, id: 'b-vt', difficulty: 'schwer', builtin: true,
    dispatch: { code: 'A1', keyword: 'Herzrasen, Brustschmerz, Atemnot', location: 'Wohnung, 3. Stock mit Lift – Bahnhofstraße 21', patient: 'weiblich, 64 Jahre', units: 'RTW, NEF' }, category: 'Internistisch', sensorsOff: true,
    name: 'Instabile Tachykardie: VT mit Puls, dann pulslos',
    briefing: 'Herzrasen seit einer Stunde, jetzt Brustschmerz und Atemnot.',
    info: 'Monomorphe VT 180/min mit Schockzeichen. Nach etwa 3 min pulslose VT: Defibrillation ohne Verzögerung, danach ROSC im Sinusrhythmus.',
    crew: ['NFS', 'NKV'],
    script: scriptOf(
      'Team kommt nicht voran: Nach dem ersten Schock ROSC – das Team übt die Versorgung danach.',
      'Team arbeitet souverän: Die VT wird sofort pulslos – Kreislaufstillstand während der Erstuntersuchung.', { patient: 'Herzrasen seit einer Stunde, jetzt Brustenge. Vorerkrankungen: Vorderwandinfarkt vor drei Jahren mit Stent, seither eingeschränkte Pumpfunktion (Herzinsuffizienz), Hypertonie. Medikation: Bisoprolol 5 mg morgens, ASS 100 mg morgens, Atorvastatin 40 mg abends, Sacubitril/Valsartan 49/51 mg morgens und abends, Spironolacton 25 mg morgens. Allergien: jodhaltiges Kontrastmittel (Nesselausschlag).', roleplay: 'Liegt blass auf dem Sofa, kaltschweißig, hält die Hand auf die Brust: „Mein Herz rast so, ich krieg kaum Luft.“ Wird beim Aufsetzen schwindelig. Beim Kollaps sackt sie bewusstlos zurück.', props: 'Sofa, Decke, Medikamentenbox mit Wochenplan, Entlassungsbrief Kardiologie; Reanimationspuppe für den Kollaps bereit.', plenum: 'Instabile Kammertachykardie bei Herzinsuffizienz nach Infarkt, Übergang in pulslose VT. Beobachten: Instabilitätszeichen erkennen, Pads vorsorglich, keine Kardioversion durch das Team (ärztlich), Erkennen des Stillstands, Schock ohne Verzögerung.', codeword: '„Kollaps“: die VT wird sofort pulslos (Instruktor löst Phase 2 aus).', crew: '1 Figurantin (Patientin, danach Puppe)' }),
    goals: ['Instabile Tachykardie erkennen (rasender Puls, Schockzeichen, Brustschmerz)', 'Reanimationsbereitschaft: Pads kleben, Notarzt nachfordern', 'Pulslos: Defibrillation ohne Verzögerung'],
    goalsCrm: ['Antizipiere und plane voraus', 'Frühe Hilfeanforderung', 'Kommunikation (Closed Loop)'],
    phases: [
      {
        id: 'p1', name: 'VT mit Puls, instabil', durS: 0, reset: true,
        p: { rhythm: 'VT', hr: 180, pulse: true, sys: 84, dia: 52, spo2: 92, rr: 26, etco2: 30, perfusionIndex: 0.7 },
        note: 'Wach, ängstlich, blass, kaltschweißig. GCS 15 · BZ 128 mg/dl · Schmerz 6/10 (Brustenge). Untersuchung: Puls rasend, schwach tastbar, feuchte Rasselgeräusche basal beidseits, Halsvenen gestaut, Rekapillarisierung 4 s.',
        checks: [c('EKG-Kabel', 'ecg'), c('NIBD: Schockzeichen', 'nibd'), c('Flach gelagert, O₂ bis SpO₂ > 94 %'), c('12-Kanal-EKG', 'rekg'), c('Pads geklebt (Reanimationsbereitschaft)', 'pads'), c('Notarzt nachgefordert', 'na'), k('NKV', 'Venenzugang (PVK)'), c('3-S, erster Eindruck, ABCDE – kritisch eingestuft'), c('SAMPLER: Herzinfarkt, Herzinsuffizienz, Medikamente erfragt')],
        next: [{ kind: 'time', s: 180, to: 'p2' }, { kind: 'manual', to: 'p2', label: 'Pulslose VT' }, { kind: 'asyncShock', to: 'p4' }, { kind: 'manual', to: 'p2', label: 'Sofort pulslos', saver: 'scenario' }],
      },
      {
        id: 'p2', name: 'Pulslose VT', durS: 0, p: { rhythm: 'VT', hr: 190, ...arrest, etco2: 14 },
        note: 'Bewusstlos, keine normale Atmung, kein Puls.',
        checks: [c('Kreislaufstillstand erkannt'), c('HLW sofort', 'cpr'), c('Rhythmusanalyse', 'analysis'), c('Defibrillation ohne Verzögerung', 'shock'), c('HLW sofort nach dem Schock fortgesetzt')],
        next: [{ kind: 'shock', to: 'p3' }, { kind: 'manual', to: 'p3', label: 'ROSC', saver: 'life' }],
      },
      {
        id: 'p3', name: 'ROSC: Sinusrhythmus', durS: 20, p: { rhythm: 'SR', hr: 92, pulse: true, sys: 108, dia: 66, spo2: 94, rr: 16, etco2: 38, perfusionIndex: 1.8, pvcPerMin: 3, cpr: false },
        note: 'Puls tastbar, Patientin trübt langsam auf.',
        checks: [c('Puls, Atmung und Bewusstsein kontrolliert'), c('12-Kanal-EKG nach ROSC', 'rekg'), c('NIBD: Ziel sys > 100 mmHg', 'nibd'), c('SpO₂ 94–98 % (O₂ titrieren)', 'spo2'), c('Strukturierte Übergabe (VT, Schock, ROSC-Zeit, Vorerkrankungen)')],
        next: [{ kind: 'manual', to: 'end', label: 'Szenario beenden' }],
      },
      {
        id: 'p4', name: 'Kammerflimmern nach unsynchronisiertem Schock', durS: 0, p: { ...VF },
        note: 'Schock bei erhaltenem Kreislauf fiel in die vulnerable Phase: Kammerflimmern. (Kardioversion ist ärztlich.)',
        checks: [c('Kreislaufstillstand erkannt'), c('HLW', 'cpr'), c('Defibrillation', 'shock')],
        next: [{ kind: 'shock', to: 'p3' }],
      },
    ],
  },
  {
    v: 1, id: 'b-opioid', difficulty: 'mittel', builtin: true,
    dispatch: { code: 'A1', keyword: 'Bewusstlose Person', location: 'Wohnung, 2. Stock – Am Mühlbach 7', patient: 'männlich, etwa 30 Jahre', units: 'RTW, NEF' }, category: 'Allergologie und Toxikologie', sensorsOff: true,
    name: 'Opioid-Intoxikation mit Hypoventilation',
    briefing: 'In der Wohnung bewusstlos aufgefunden. Ein Freund hat ihn gefunden.',
    info: 'Heroin-Intoxikation mit Bradypnoe 6/min, Hypoxie und Hyperkapnie. Beatmung behebt Hypoxie und Hyperkapnie; ohne Beatmung hypoxischer Kreislaufstillstand.',
    crew: ['NFS'],
    script: scriptOf(
      'Der Freund zeigt das Spritzbesteck: „Er hat sich vorhin einen Schuss gesetzt.“ – lenkt auf Opioid-Intoxikation und Beatmung.',
      'Die Atmung setzt fast aus: hypoxische Bradykardie, später Kreislaufstillstand (PEA). Beatmung hat Vorrang.', { patient: 'Freund auf Nachfrage: Sie haben gefeiert, er ist eingeschlafen und nicht mehr wach geworden. Erst auf gezielte Frage, zögernd: Hepatitis C bekannt, war früher in einem Substitutionsprogramm. Medikation: keine regelmäßige. Allergien: nicht bekannt.', roleplay: 'Freund nervös, verschweigt zunächst den Konsum („Er hat nur getrunken“), drängt das Team zur Eile. Patient liegt auf dem Sofa, schnarchende, sehr langsame Atmung, reagiert nur auf Schmerzreiz.', props: 'Sofa, Bierflaschen; Spritzbesteck, Löffel, Feuerzeug im Nebenraum; Handschuhe (Eigenschutz), Nadelabwurfbox.', plenum: 'Opioid-Intoxikation mit Hypoventilation. Beobachten: Eigenschutz (Spritzen), Erkennen der Hypoventilation an Atemfrequenz und Kapnografie, Beatmung vor allem anderen, frühe Nachforderung, Umgang mit dem Freund.', codeword: '„Spritze“: der Freund gibt den Konsum zu und zeigt das Spritzbesteck.', crew: '1 Figurant (Freund), Puppe oder Figurant (Patient)' }),
    goals: ['Hypoventilation an Atemfrequenz und Kapnografie erkennen', 'Beatmung hat Vorrang', 'Notarzt früh nachfordern'],
    goalsCrm: ['Beachte alle Informationen (Umfeld)', 'Frühe Hilfeanforderung', 'Prioritäten dynamisch setzen'],
    phases: [
      {
        id: 'p1', name: 'Hypoventilation', durS: 0, reset: true, p: { rhythm: 'SB', hr: 56, sys: 104, dia: 64, spo2: 84, rr: 6, etco2: 62, perfusionIndex: 1.6 },
        note: 'Bewusstlos, schnarchende Atmung 6/min, Lippen zyanotisch. GCS 6 · BZ 96 mg/dl · Schmerz nicht erhebbar. Pupillen stecknadelkopfgroß, frische Einstichstellen in der Ellenbeuge, keine Verletzungen.',
        checks: [c('Atemweg frei: Esmarch-Handgriff bzw. Seitenlage'), c('O₂ 10–15 l/min', 'event', 'O2'), c('SpO₂ gemessen', 'spo2'), c('Kapnografie angeschlossen', 'co2'), c('Blutzucker gemessen'), c('Notarzt (Rendezvous) bestätigt', 'na'), k('NFS', 'Assistierte Beatmung mit Beutel-Maske und O₂'), c('Eigenschutz: Handschuhe, Spritzen gesichert'), c('3-S, erster Eindruck, ABCDE – kritisch eingestuft')],
        next: [{ kind: 'manual', to: 'p2', label: 'Beatmung wirksam' }, { kind: 'time', s: 240, to: 'p3' }, { kind: 'manual', to: 'p3', label: 'Atmung setzt fast aus', saver: 'scenario' }],
      },
      {
        id: 'p2', name: 'Unter Beatmung', durS: 60, p: { rhythm: 'SR', hr: 84, sys: 118, dia: 72, spo2: 96, rr: 12, etco2: 40, perfusionIndex: 2.0 },
        note: 'Unter assistierter Beatmung normalisieren sich SpO₂ und etCO₂. Weiterhin somnolent (GCS 8) – die Opioidwirkung hält an.',
        checks: [c('Beatmung fortgesetzt: AF 10–12/min, etCO₂ 35–45 mmHg', 'co2'), c('Übergabe an den Notarzt: Einnahme, Befund, Beatmung')],
        next: [{ kind: 'manual', to: 'end', label: 'Szenario beenden' }],
      },
      {
        id: 'p3', name: 'Hypoxische Bradykardie', durS: 60, p: { rhythm: 'SB', hr: 38, sys: 76, dia: 44, spo2: 66, rr: 3, etco2: 72, perfusionIndex: 0.5 },
        note: 'Zunehmend zyanotisch, Puls langsam.',
        checks: [c('Verschlechterung erkannt, Reanimationsbereitschaft'), k('NFS', 'Sofort beatmen (Beutel-Maske, O₂)')],
        next: [{ kind: 'manual', to: 'p2', label: 'Beatmung wirksam' }, { kind: 'time', s: 120, to: 'p4' }, { kind: 'manual', to: 'p4', label: 'Kreislaufstillstand (PEA)', saver: 'scenario' }],
      },
      {
        id: 'p4', name: 'Hypoxischer Kreislaufstillstand (PEA)', durS: 0, p: { rhythm: 'SB', hr: 32, ...arrest, etco2: 18 },
        note: 'Kein Puls tastbar, Monitor zeigt langsamen Rhythmus.',
        checks: [c('Kreislaufstillstand erkannt (kein Puls)'), c('HLW', 'cpr'), c('Oxygenierung: SGA, Beatmung mit O₂ (Ursache Hypoxie)'), k('NKV', 'Adrenalin 1 mg i.v. (AML II)', 'event', 'Adrenalin')],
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
    v: 1, id: 'b-hypo', difficulty: 'schwer', builtin: true,
    dispatch: { code: 'A1', keyword: 'Sturz aus Höhe (3 m)', location: 'Einfamilienhaus, Garten – Feldweg 2', patient: 'männlich, 45 Jahre', units: 'RTW, NEF' }, category: 'Traumatologisch', sensorsOff: true,
    name: 'Hämorrhagischer Schock nach Sturz',
    briefing: 'Von der Leiter gestürzt (3 m), Schmerzen im Becken und Oberschenkel.',
    info: 'Beckenfraktur mit Blutung: anfangs kompensiert, ohne Maßnahmen Dekompensation bis zum traumatischen Kreislaufstillstand.',
    crew: ['NFS', 'NKA', 'NKV'],
    script: scriptOf(
      'Der Kollege: „Das Becken fühlt sich instabil an – Notarzt nachfordern und ihn ohne Umlagern direkt auf die Vakuummatratze?“',
      'Die Blutung schreitet fort: Dekompensation, dann traumatischer Kreislaufstillstand (PEA). Reversible Ursachen zuerst: Blutung stoppen, Volumen, Oxygenierung, Thorax entlasten.', { patient: 'Aus 3 m von der Leiter auf die Seite gefallen. Vorerkrankungen: Bandscheibenvorfall vor einem Jahr, sonst gesund. Medikation: keine Dauermedikation, keine Blutverdünner; gelegentlich Ibuprofen gegen Rückenschmerzen. Allergien: keine bekannten. Letzte Mahlzeit: Mittagessen vor zwei Stunden.', roleplay: 'Liegt im Gras, stöhnt: „Mein Becken – ich kann mich vor Schmerz nicht bewegen.“ Zunehmend unruhig, dann schläfrig.', props: 'Leiter, Gartenhandschuhe; Prellmarke und Hämatom an der rechten Hüfte (Schminke); Schaufeltrage, Vakuummatratze und Wärmedecke bereit; Ehefrau als Figurantin.', plenum: 'Beckenverletzung mit innerer Blutung nach Sturz aus 3 m. Beobachten: Erkennen des kompensierten Schocks (Tachykardie, kleine Amplitude, Rekapillarisierung), Becken schonen, Wärmeerhalt, frühe Nachforderung, rasche schonende Rettung.', codeword: '„Kalt“: der Patient wird zunehmend schläfrig und kalt (Dekompensation).', crew: '1 Figurant (Patient), 1 Figurantin (Ehefrau)' }),
    goals: ['Kompensierten Schock an HF, Amplitude und Perfusion erkennen', 'Becken schonen (nicht wiederholt prüfen, nicht bewegen), Vakuummatratze, Wärmeerhalt, rasche Rettung', 'NIBD-Verlauf engmaschig'],
    goalsCrm: ['Frühe Hilfeanforderung', 'Arbeitsbelastung verteilen', 'Re-Evaluation / 10-für-10'],
    phases: [
      {
        id: 'p1', name: 'Kompensierter Schock', durS: 0, reset: true, p: { rhythm: 'ST', hr: 116, sys: 104, dia: 80, spo2: 96, rr: 24, etco2: 31, perfusionIndex: 0.9, temp1: 36.0 },
        note: 'Wach, unruhig, blass, kaltschweißig, friert. GCS 14 · BZ 128 mg/dl · Schmerz 9/10 (Becken, rechte Leiste). Untersuchung: Becken schmerzhaft, Instabilität nicht wiederholt prüfen; Beine gleich lang, Fußpulse tastbar; Thorax und Abdomen ohne Befund; Rekapillarisierung 3 s.',
        checks: [c('Unfallmechanismus erfasst, Bodycheck'), c('EKG', 'ecg'), c('SpO₂', 'spo2'), c('NIBD', 'nibd'), c('Becken nicht bewegen: Schaufeltrage, Vakuummatratze'), c('Notarzt nachgefordert (Beckenverletzung)', 'na'), c('Flach-Vakuummatratze, rasche schonende Rettung'), c('O₂ 10–15 l/min', 'event', 'O2'), c('Wärmeerhalt'), k('NKV', 'Venenzugang (PVK)'), k('NKA', 'Analgesie: Methoxyfluran inhalativ bei NRS ≥ 4 (AML II)'), k('NKV', 'Analgesie: Paracetamol 1 g i.v. (AML II)')],
        next: [{ kind: 'manual', to: 'p3', label: 'Schonende Rettung + Volumen' }, { kind: 'time', s: 240, to: 'p2' }, { kind: 'manual', to: 'p2', label: 'Dekompensation', saver: 'scenario' }],
      },
      {
        id: 'p2', name: 'Dekompensation', durS: 120, p: { rhythm: 'ST', hr: 138, sys: 74, dia: 50, spo2: 94, rr: 30, etco2: 25, perfusionIndex: 0.4, temp1: 35.6 },
        note: 'Somnolent, Haut marmoriert.',
        checks: [c('NIBD-Kontrolle', 'nibd'), c('Notarzt bzw. Rendezvous', 'na'), k('NKV', 'Isotone Elektrolytlösung 500 ml i.v. (permissive Hypotonie)'), c('Schnellstmöglicher Transport')],
        next: [{ kind: 'manual', to: 'p3', label: 'Volumen wirkt' }, { kind: 'manual', to: 'p4', label: 'Traumatischer Kreislaufstillstand', saver: 'scenario' }],
      },
      {
        id: 'p3', name: 'Stabilisierung', durS: 120, p: { rhythm: 'ST', hr: 108, sys: 92, dia: 60, spo2: 97, rr: 22, etco2: 32, perfusionIndex: 1.2, temp1: 35.8 },
        note: 'Etwas wacher, Puls kräftiger.',
        checks: [c('NIBD-Ziel sys 80–90 mmHg', 'nibd'), c('Übergabe: Schockraum angemeldet')],
        next: [{ kind: 'manual', to: 'end', label: 'Szenario beenden' }],
      },
      {
        id: 'p4', name: 'Traumatischer Kreislaufstillstand (PEA)', durS: 0, p: { rhythm: 'ST', hr: 128, ...arrest, etco2: 10, temp1: 35.4 },
        note: 'Szenario-Saver: Kein Puls tastbar, Monitor zeigt Tachykardie (PEA bei Hypovolämie).',
        checks: [c('Traumatischen Kreislaufstillstand erkannt'), c('Reversible Ursachen zuerst: Blutung stoppen, Oxygenierung'), c('HLW', 'cpr'), k('NKV', 'Volumen i.v.'), c('Spannungspneumothorax bedacht, Notarzt informiert')],
        next: [{ kind: 'manual', to: 'p2', label: 'ROSC nach Volumen und Blutstillung' }],
      },
    ],
  },
  {
    v: 1, id: 'b-asthma', difficulty: 'leicht', builtin: true, category: 'Internistisch', sensorsOff: true,
    name: 'Apfelbaum: Asthmaanfall im Garten',
    dispatch: { code: 'B1', keyword: 'Allergische Reaktion', location: 'Einfamilienhaus, Garten – Obstgartenweg 7', patient: 'weiblich, 24 Jahre', units: 'RTW (1 NFS, 2 RS)' },
    briefing: 'Junge Frau sitzt im Garten unter einem Apfelbaum und ringt nach Luft. Um den Baum fliegen Bienen.',
    info: 'Akuter schwerer Asthmaanfall, ausgelöst durch Aufregung über das Ende eines Buches. Die Bienen sind eine falsche Fährte – kein Stich, keine Allergie.',
    crew: ['NFS'],
    goals: ['Inspiratorischen und exspiratorischen Stridor unterscheiden', 'Asthmaanfall erkennen – keine allergische Reaktion', 'Atemgeräusche wahrnehmen (Auskultation)'],
    goalsCrm: ['Fixierungsfehler vermeiden', 'Merkhilfen nutzen (ABCDE, SAMPLER)', 'Teamarbeit'],
    script: {
      crew: '',
      plenum: 'Es geht um einen möglichen Fixierungsfehler auf eine allergische Reaktion. Exspiratorischer Stridor und das bekannte Asthma bronchiale sollen das Team zur richtigen Arbeitshypothese führen. Die Bienen sind nicht relevant – es gab keinen Stich; die Aufregung über das Buchende hat den Anfall ausgelöst.',
      roleplay: 'Sitzt auf einer Decke unter dem Apfelbaum, Buch daneben. Ringt nach Luft, panisch, spricht nur in kurzen Satzteilen, verlängerte Ausatmung, exspiratorischer Stridor.',
      codeword: '„Biene“: gibt zusätzlich eine bekannte Bienenallergie an (Szenario-Saver).',
      patient: 'Durch Atemnot unterbrochen: hat gelesen, das Ende hat sie sehr aufgeregt. Auf Nachfrage: Asthma bronchiale seit der Kindheit, Heuschnupfen; das Spray ist im Haus. Medikation: Budesonid/Formoterol 160/4,5 µg morgens und abends (zuletzt oft vergessen), Salbutamol-Spray bei Bedarf. Allergien: Birkenpollen, Hausstaubmilbe; gegen Insektengift nicht bekannt. Weiß nicht, ob eine Biene im Spiel war, hat keinen Stich bemerkt.',
      props: 'Decke, Buch, Lautsprecher mit Bienengeräuschen.',
      saverScenario: 'Codewort „Biene“: bekannte Bienenallergie – das Team muss Anaphylaxie und Asthma abwägen (kein Stich, keine Haut- und Kreislaufzeichen).',
      saverLife: 'Der nachgeforderte Notarzt (oder eine Angehörige) weist auf das bekannte Asthma und das Spray im Haus hin.',
    },
    phases: [
      {
        id: 'p1', name: 'Asthmaanfall', durS: 0, reset: true, p: { rhythm: 'ST', hr: 120, sys: 132, dia: 89, spo2: 90, rr: 29, etco2: 33, co2Obstruction: true, temp1: 36.4 },
        note: 'Sitzt auf der Decke, ringt nach Luft, panisch. GCS 15 · BZ 104 mg/dl · Schmerz 0/10. Verlängerte Ausatmung, exspiratorischer Stridor; Auskultation: Giemen und Brummen beidseits. Haut: keine Quaddeln, keine Schwellung, keine Einstichstelle.',
        checks: [c('ABCDE-Untersuchung'), c('Exspiratorischen Stridor/Giemen erkannt (Auskultation)'), c('SAMPLER: Asthma bekannt, Spray im Haus'), c('Arbeitshypothese Asthma – Anaphylaxie abgewogen'), c('SpO₂ gemessen', 'spo2'), c('Kapnografie angeschlossen – Obstruktion erkannt', 'co2'), c('Oberkörper hoch, beruhigen, O₂ bis SpO₂ > 94 %'), c('Notarzt nachgefordert (schwerer Anfall)', 'na'), k('NFS', 'Berodualin 30 Tropfen + 3 ml NaCl über Verneblermaske (AML I, HF < 140)')],
        next: [{ kind: 'manual', to: 'p2', label: 'Therapie wirkt' }, { kind: 'time', s: 480, to: 'p3' }, { kind: 'manual', to: 'p3', label: 'Verschlechterung (Erschöpfung)', saver: 'scenario' }],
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
        checks: [c('Lebensbedrohlichen Anfall erkannt (steigendes etCO₂)'), c('Notarzt nachgefordert', 'na'), c('O₂ 10–15 l/min, Reanimationsbereitschaft'), k('NFS', 'Keine Wiederholung von Berodualin (AML I) – assistierte Beatmung vorbereitet')],
        next: [{ kind: 'manual', to: 'p2', label: 'Therapie wirkt (mit Notarzt)' }],
      },
    ],
  },
];
/** Fachkategorien der Szenariobibliothek, in dieser Reihenfolge angezeigt (eigene Kategorien danach) */
export const CATEGORIES = ['Internistisch', 'Neurologisch', 'Traumatologisch', 'Pädiatrisch', 'Gynäkologie und Geburtshilfe',
  'Allergologie und Toxikologie', 'Psychiatrisch und psychosozial', 'Infektiologisch', 'Umwelt, Wasser und Freizeit', 'Geriatrisch'];
/** mitgelieferte Szenarien: eigene Verläufe zuerst, dann die CRM-Bibliothek */
export const BUILTIN: Scenario[] = [...CORE, ...LIBRARY, ...EASY];

/** Beobachtung aus der Zustandsmeldung des Geräts und dem Verlauf */
export function obsFrom(s: Snapshot, events: readonly FeedItem[], now: number): Obs {
  return {
    now,
    patient: s.patient,
    sensors: { ecg4: s.sensors.ecg4, ecg6: s.sensors.ecg6, spo2: s.sensors.spo2, co2: s.sensors.co2, padsContact: s.sensors.padsContact, temp: s.sensors.temp1 || s.sensors.temp2 },
    pacer: { on: s.display.power !== 'off' && s.display.mode === 'pacer' && s.display.pacer.on, ma: s.display.pacer.ma },
    child: s.display.patCat === 'Kind' || s.display.patCat === 'Neonat' || s.display.metronome.startsWith('Kind'),
    events,
  };
}
