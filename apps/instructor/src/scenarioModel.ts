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
import { DEFAULT_PATIENT, normalizePatient, rhythmDef, RHYTHMS, type PatientState as P, type RhythmId } from '@resqsim/sim-core';
import { EVENTS_PRESET } from '@resqsim/sim-core';
import { doseOf, drugFamily, drugOf, type Drug } from './drugModel';
import { fmt, full, hrRange, isDoctorCall, mmss, perfused, presetTarget, type FeedItem, markParts } from './instructorModel';
import type { Snapshot } from '@resqsim/web-shared/control';

// ───────── Datenmodell ─────────
/** automatisch am Gerät erkennbare Maßnahmen */
export type Auto = 'cpr' | 'ecg' | 'spo2' | 'co2' | 'pads' | 'padsKid' | 'nibd' | 'analysis' | 'shock' | 'sync' | 'pacer' | 'capture' | 'rekg' | 'event' | 'na' | 'child' | 'temp';
export const AUTO_LABEL: Record<Auto, string> = {
  cpr: 'HLW läuft (Instruktor schaltet „HLW“)',
  ecg: 'EKG-Kabel angelegt',
  spo2: 'SpO₂-Sensor angelegt',
  co2: 'CO₂-Sensor angeschlossen',
  pads: 'Pads am Patienten',
  padsKid: 'Kinder-Pads am Patienten (corPatch easy Pediatric)',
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
/** Stufe mit Obergrenze (Check.bis) für Alternativen: AML I bis NFS bzw. NKA, AML II ohne Venenzugang bis NKA */
export const LEVEL_RANGES: [Level, Level][] = [['NFS', 'NFS'], ['NFS', 'NKA'], ['NKA', 'NKA']];
/** Teamauswahl normalisieren: Kompetenzen bauen aufeinander auf (NKV setzt NKA voraus, NKA setzt NFS voraus) –
 *  die höchste gewählte Stufe zählt mit allen darunter */
export const normTeam = (t: readonly unknown[] | undefined): Level[] => {
  const top = LEVELS.reduce((m, x, i) => (t?.includes(x) ? i : m), -1);
  return LEVELS.slice(0, top + 1);
};
export interface Check {
  text: string; auto?: Auto; /** bei auto 'event': Ereignisart (Adrenalin, Intubation …) */ ev?: string;
  /** vorausgesetzte Kompetenz (ohne: RS, immer erwartet) */ lv?: Level;
  /** höchste Stufe, bei der die Maßnahme noch erwartet wird: Spielt eine höhere mit, gilt deren Alternative
   *  (z. B. Adrenalin-Autoinjektor AML I nur bis NFS – ab NKA Adrenalin 0,5 mg i.m. nach AML II, nicht zusätzlich) */
  bis?: Level;
}
/** Wird die Maßnahme von diesem Team erwartet? */
export const expected = (c: Check, team: readonly Level[]) =>
  (!c.lv || team.includes(c.lv)) && (!c.bis || !team.some((l) => LEVELS.indexOf(l) > LEVELS.indexOf(c.bis!)));
/** „RS + NFS (NKA, NKV)“ */
export function teamText(team: readonly Level[]): string {
  const nk = team.filter((x) => x !== 'NFS');
  return team.includes('NFS') ? `RS + NFS${nk.length ? ` (${nk.join(', ')})` : ''}` : 'RS';
}
/** Schwierigkeitsgrad eines Szenarios */
export type Difficulty = 'leicht' | 'mittel' | 'schwer';
export const DIFFICULTIES: Difficulty[] = ['leicht', 'mittel', 'schwer'];
/** Orders of the library; '' = as delivered (recently used: newest first) */
export const SORTS = [['', 'Standard'], ['name', 'Name A–Z'], ['easy', 'Leicht zuerst'], ['hard', 'Schwer zuerst'], ['code', 'Einsatzcode']] as const;
export type SortKey = (typeof SORTS)[number][0];
/** Sorted copy; same difficulty or code: by name; without difficulty or code: at the end */
export function sortScenarios(l: readonly Scenario[], by: SortKey): Scenario[] {
  const name = (a: Scenario, b: Scenario) => a.name.localeCompare(b.name, 'de', { numeric: true });
  const level = (sc: Scenario, dir: 1 | -1) => (sc.difficulty ? dir * DIFFICULTIES.indexOf(sc.difficulty) : 9);
  const code = (sc: Scenario) => sc.dispatch?.code || '~';
  switch (by) {
    case '': return [...l];
    case 'name': return [...l].sort(name);
    case 'easy': return [...l].sort((a, b) => level(a, 1) - level(b, 1) || name(a, b));
    case 'hard': return [...l].sort((a, b) => level(a, -1) - level(b, -1) || name(a, b));
    case 'code': return [...l].sort((a, b) => (code(a) < code(b) ? -1 : code(a) > code(b) ? 1 : name(a, b)));
  }
}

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
  sensors: { ecg4: boolean; ecg6: boolean; spo2: boolean; co2: boolean; padsContact: boolean; /** Kinder-Klebeelektroden gesteckt */ padsPed?: boolean; temp?: boolean };
  pacer: { on: boolean; ma: number };
  /** Patientenkategorie Kind oder Neonat am Monitor eingestellt */
  child?: boolean;
  /** Ereignisse (Verlauf), beliebige Reihenfolge */
  events: readonly FeedItem[];
}
/** Ereignisse nach Beginn der Phase (Gerätezeit; das auslösende Ereignis der Vorphase liegt davor) */
const countEv = (o: Obs, since: number, f: (e: FeedItem) => boolean) => o.events.filter((e) => e.at > since && f(e)).length;
const isShock = (e: FeedItem) => e.type === 'defi.shock';
/** Event key at the device for a drug family; ticks and markers of such a dose count like the key */
const EVENT_OF: Record<string, string> = { adrenalin: 'Adrenalin', o2: 'O2', sedierung: 'Sedierung', bikarbonat: 'Bikarbonat', morphin: 'Morphin', glukose: 'Glukose' };
const eventOf = (d: Drug | null) => (d ? EVENT_OF[drugFamily(d)] : undefined);
/** Dose behind a marker; a note that only mentions a drug is none */
export const drugOfMarker = (e: FeedItem): Drug | null => (e.mark ? (e.mark.drug ? drugOf(e.mark.drug) : null) : drugOf(e.text));
/** the same dose entered in two ways within a minute counts once */
export const SAME_DOSE_MS = 60_000;
/** Doses for a trigger that waits for the event key: key presses, plus markers and ticks without a press nearby */
function countDoses(o: Obs, since: number, ev: string | undefined, ticks: readonly { at: number; ev?: string }[]): number {
  const keys = o.events.filter((e) => e.at > since && e.type === 'device.event' && (!ev || e.k === ev)).map((e) => e.at);
  if (!ev) return keys.length;
  const other = [...o.events.filter((e) => e.at > since && e.type === 'marker' && eventOf(drugOfMarker(e)) === ev).map((e) => e.at), ...ticks.filter((t) => t.ev === ev && t.at > since).map((t) => t.at)].sort((a, b) => a - b);
  for (const at of other) if (!keys.some((k) => Math.abs(k - at) < SAME_DOSE_MS)) keys.push(at);
  return keys.length;
}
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
  return markParts(marker).some((m) => partFits(checkText, m));
}
function partFits(checkText: string, m: string): boolean {
  const link = MARKER_LINKS.find(([mk]) => mk.test(m));
  if (link) return link[1].test(checkText);
  return m.length >= 5 && checkText.toLowerCase().includes(m.toLowerCase());
}
/** Ist die Maßnahme erfüllt? (seit Beginn der Phase bzw. seit sie zuletzt zurückgenommen wurde) */
/** automatische Maßnahmen, die einen Zustand am Gerät prüfen (nicht ein Ereignis seit Phasenbeginn) */
/** Laufzeit eines Sensorbefehls Instruktor → Relay → Gerät → Momentaufnahme zurück (Gerätezeit, großzügig) */
export const REARM_MS = 3000;
const STATE_AUTO = new Set<Auto>(['cpr', 'ecg', 'spo2', 'co2', 'pads', 'padsKid', 'pacer', 'capture', 'child', 'temp']);
/** of these the sensors taken off at the start; CPR may already run in the first phase and counts at once */
const SENSOR_AUTO = new Set<Auto>(['ecg', 'spo2', 'co2', 'pads', 'padsKid', 'temp']);
/** What the monitor recognises by itself: open means not done. Everything else (also CPR, call for the doctor and event
 *  keys, which depend on somebody entering them) is what the instructor observes. */
export const seenByDevice = (c: Check): boolean => !!c.auto && c.auto !== 'cpr' && c.auto !== 'na' && c.auto !== 'event';
/** Event at the device that fulfils a measure (undefined: it is a state or observed by hand) */
const deviceEvent = (c: Check): ((e: FeedItem) => boolean) | undefined => {
  switch (c.auto) {
    case 'nibd': return (e) => e.type === 'nibd.start';
    case 'analysis': return (e) => e.type === 'aed.analysisStart';
    case 'shock': return isShock;
    case 'sync': return (e) => isShock(e) && e.k === 'sync';
    case 'rekg': return (e) => e.type === 'rekg.start';
    case 'event': return (e) => e.type === 'device.event' && (!c.ev || e.k === c.ev);
    default: return undefined;
  }
};
export function autoDone(c: Check, o: Obs, since: number): boolean {
  switch (c.auto) {
    case 'cpr': return o.patient.cpr;
    case 'ecg': return o.sensors.ecg4 || o.sensors.ecg6;
    case 'spo2': return o.sensors.spo2;
    case 'co2': return o.sensors.co2;
    case 'pads': return o.sensors.padsContact;
    case 'padsKid': return o.sensors.padsContact && !!o.sensors.padsPed;
    case 'pacer': return o.pacer.on && o.pacer.ma > 0;
    case 'capture': return o.pacer.on && o.pacer.ma >= o.patient.pacingThresholdMa;
    // einmal je Übung: auch eine Alarmierung in einer früheren Phase zählt
    case 'na': return o.events.some(isDoctorCall);
    case 'child': return !!o.child;
    case 'temp': return !!o.sensors.temp;
    default: { const f = deviceEvent(c); return !!f && countEv(o, since, f) > 0; }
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
    case 'padsKid': { const has = s.padsContact && s.pads === 'corpatch' && s.padsPed; return on === has ? null : on ? { pads: 'corpatch', padsPed: true, padsContact: true } : { padsContact: false }; }
    // NIBD: abgehakt = Manschette angelegt; die Messung startet das Team am Gerät
    case 'nibd': return on && !s.nibdCuff ? { nibdCuff: true } : null;
    case 'temp': { const has = s.temp1 || s.temp2; return on === has ? null : on ? { temp1: true } : { temp1: false, temp2: false }; }
    default: return null;
  }
}
export const SENSOR_OF: Partial<Record<Auto, string>> = { ecg: 'EKG-Kabel', spo2: 'SpO₂-Sensor', co2: 'CO₂-Sensor', pads: 'Pads', padsKid: 'Kinder-Pads', nibd: 'NIBD-Manschette', temp: 'Temperatursonde' };
/** Fortschritt eines Auslösers: [erreicht, Soll] – manual: nie automatisch */
export function triggerProgress(t: Trigger, o: Obs, since: number, ticks: readonly { at: number; ev?: string }[] = []): [number, number] {
  const n = Math.max(1, t.n ?? 1);
  switch (t.kind) {
    case 'manual': return [0, 1];
    case 'time': return [Math.min(o.now - since, (t.s ?? 0) * 1000), (t.s ?? 0) * 1000];
    case 'shock': return [countEv(o, since, isShock), n];
    case 'syncShock': return [countEv(o, since, (e) => isShock(e) && e.k === 'sync'), n];
    case 'asyncShock': return [countEv(o, since, (e) => isShock(e) && e.k !== 'sync'), n];
    case 'analysis': return [countEv(o, since, (e) => e.type === 'aed.analysisStart'), n];
    case 'rekg': return [countEv(o, since, (e) => e.type === 'rekg.start'), n];
    case 'event': return [countDoses(o, since, t.ev, ticks), n];
    case 'pacer': return [o.pacer.on && o.pacer.ma > 0 ? 1 : 0, 1];
    case 'capture': return [o.pacer.on && o.pacer.ma >= o.patient.pacingThresholdMa ? 1 : 0, 1];
    case 'cpr': return [o.patient.cpr ? 1 : 0, 1];
  }
}
export const triggerDone = (t: Trigger, o: Obs, since: number, ticks: readonly { at: number; ev?: string }[] = []) => {
  if (t.kind === 'manual') return false;
  const [a, b] = triggerProgress(t, o, since, ticks);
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

/** What an automatic transition waits for, with its progress [a, b]: „von selbst in 4:54“, „wartet auf Schock“, „Schock 1 von 3“ */
export function triggerWait(t: Trigger, [a, b]: [number, number], paused = false): string {
  const many = (one: string, name: string) => (b > 1 ? `${name} ${Math.min(a, b)} von ${b}` : `wartet auf ${one}`);
  switch (t.kind) {
    case 'manual': return '';
    case 'time': return paused ? `angehalten, noch ${mmss(Math.max(0, b - a))}` : `von selbst in ${mmss(Math.max(0, b - a))}`;
    case 'shock': return many('Schock', 'Schock');
    case 'syncShock': return many('synchronisierten Schock', 'Sync-Schock');
    case 'asyncShock': return many('unsynchronisierten Schock', 'Schock');
    case 'analysis': return many('Analyse', 'Analyse');
    case 'rekg': return many('12-Kanal-EKG', '12-Kanal-EKG');
    case 'event': return many(t.ev ? `Ereignis „${t.ev}“` : 'ein Ereignis', t.ev || 'Ereignis');
    case 'pacer': return 'wartet auf Stimulation durch den Schrittmacher';
    case 'capture': return 'wartet auf Capture des Schrittmachers';
    case 'cpr': return 'wartet auf Beginn der HLW';
  }
}
export interface NextGroup { to: string; manual: Trigger[]; autos: Trigger[] }
/** Regular ways on from a phase, one entry per target: several triggers with the same target are one possibility for
 *  the instructor. Targets that wait for the instructor come first. */
export function nextGroups(ph: Phase): NextGroup[] {
  const by = new Map<string, NextGroup>();
  for (const t of ph.next.filter(regular)) {
    let g = by.get(t.to);
    if (!g) by.set(t.to, (g = { to: t.to, manual: [], autos: [] }));
    (t.kind === 'manual' ? g.manual : g.autos).push(t);
  }
  const l = [...by.values()];
  return [...l.filter((g) => !g.autos.length), ...l.filter((g) => g.autos.length)];
}
/** Course on the start page, one text per target: „von selbst nach 5:00 min oder durch Sie“, „nach Schock“, „Beatmung wirksam (durch Sie)“ */
export function nextText(g: NextGroup, target: string): string {
  const autos = g.autos.map((t) => (t.kind === 'time' ? `von selbst ${triggerText(t)}` : triggerText(t)));
  const labels = g.manual.map((t) => stepLabel(t, target)).filter(Boolean);
  if (g.manual.length) autos.push(labels.length ? `${labels.join(' / ')} (durch Sie)` : 'durch Sie');
  return autos.join(' oder ');
}
/** Label of a manual step worth showing beside the target („Fremdkörper gelöst“ → „Nach Lösung“), '' if it only repeats
 *  the name of the target („Kollaps auslösen“ → „Kollaps: Kammerflimmern“) */
export function stepLabel(t: Trigger, target: string): string {
  const l = (t.label ?? '').trim();
  const first = (x: string) => /[\p{L}\d-]+/u.exec(x)?.[0].toLowerCase() ?? '';
  return !l || first(l) === first(target) ? '' : l;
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
  checks: Record<string, { at: number; auto: boolean; /** device event or marker that counted here: it counts for one phase only */ src?: string }>;
  /** answers after the end: done (without a time) or not done; missing = not observed */
  answers?: Record<string, 'done' | 'missed'>;
  /** zuletzt von Hand zurückgenommen (Gerätezeit): danach zählen nur neue Ereignisse und Marker */
  off?: Record<string, number>;
  /** mitspielende Kompetenzen über RS hinaus (leer: reines RS-Team) */
  team?: Level[];
  /** time triggers of the current phase: held since (device time), time already held before that */
  heldAt?: number;
  heldMs?: number;
  /** after taking back a change of phase: events up to `at` and states still on do not fire again */
  mute?: { at: number; on: number[] };
}
/** A measure of a visited phase */
export interface Item { phase: string; i: number; c: Check }
/** a way on by time that is due this soon after taking it back is put on hold */
const UNDO_MARGIN_MS = 15_000;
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
  /** von Hand zurückgenommene Zustandsmaßnahmen (Sensor, HLW …) → Zeitpunkt: Momentaufnahmen aus der Laufzeit des
   *  Sensorbefehls (REARM_MS) haken nicht wieder ab; bleibt der Zustand länger, gilt er wieder (Sensor ist ein Zustand) */
  private rearm = new Map<string, number>();
  /** tick a measure or take it back, also one of an earlier phase */
  toggle(i: number, at: number, phase = this.st.phase) {
    const k = this.checkKey(i, phase);
    if (this.st.checks[k]) {
      delete this.st.checks[k]; (this.st.off ??= {})[k] = at;
      if (STATE_AUTO.has(this.sc.phases.find((p) => p.id === phase)?.checks[i]?.auto as Auto)) this.rearm.set(k, at);
    } else this.st.checks[k] = { at, auto: false };
  }
  /** Scenario start: snapshots still on their way show the device before the reset (sensors on) – such states count
   *  only once they were seen off, or after the run time of the command */
  settle(at: number) { this.phase.checks.forEach((c, i) => { if (SENSOR_AUTO.has(c.auto as Auto)) this.rearm.set(this.checkKey(i), at); }); }
  /** phases visited so far, the current one first, then backwards */
  visited(): Phase[] {
    const ids = [...new Set([this.st.phase, ...[...this.st.path].reverse().map((p) => p.phase)])];
    return ids.map((id) => this.sc.phases.find((p) => p.id === id)).filter((p): p is Phase => !!p);
  }
  /** expected measures of a phase */
  items(ph: Phase): Item[] { return ph.checks.map((c, i) => ({ phase: ph.id, i, c })).filter((x) => this.expects(x.c)); }
  isDone = (x: Item) => !!this.st.checks[this.checkKey(x.i, x.phase)];
  /** open measures of the phases before the current one, in the order of the course */
  late(): Item[] { return this.visited().slice(1).reverse().flatMap((ph) => this.items(ph)).filter((x) => !this.isDone(x)); }
  /** after the end: what the instructor has neither ticked nor answered; measures the monitor sees are answered by it */
  unanswered(): Item[] { return this.asked().filter((x) => !this.st.answers?.[this.checkKey(x.i, x.phase)]); }
  /** after the end: everything not ticked that only the instructor can tell */
  asked(): Item[] { return this.visited().reverse().flatMap((ph) => this.items(ph)).filter((x) => !this.isDone(x) && !seenByDevice(x.c)); }
  answer(phase: string, i: number, a: 'done' | 'missed' | null) {
    const k = this.checkKey(i, phase);
    if (a) (this.st.answers ??= {})[k] = a; else delete this.st.answers?.[k];
  }
  /** done, not done or not observed */
  stateOf(x: Item): 'done' | 'missed' | 'unseen' {
    const a = this.st.answers?.[this.checkKey(x.i, x.phase)];
    return this.isDone(x) || a === 'done' ? 'done' : a === 'missed' || seenByDevice(x.c) ? 'missed' : 'unseen';
  }
  /** Drug of the expected dose behind an event key at the device: „Adrenalin“ is an i.m. dose when the scenario expects one */
  doseAt(ev: string): Drug | null {
    const l = this.visited().flatMap((ph) => this.items(ph)).filter((x) => x.c.auto === 'event' && x.c.ev === ev && doseOf(x.c.text));
    const x = l.find((y) => !this.isDone(y)) ?? l[0];
    return x ? doseOf(x.c.text) : null;
  }
  /** doses ticked by hand, as the event key they stand for */
  private ticks(): { at: number; ev?: string }[] {
    return this.visited().flatMap((ph) => this.items(ph)).flatMap((x) => {
      const d = this.st.checks[this.checkKey(x.i, x.phase)];
      return d && !d.auto ? [{ at: d.at, ev: x.c.auto === 'event' ? x.c.ev : eventOf(doseOf(x.c.text)) }] : [];
    });
  }
  /** Progress of a trigger of the current phase */
  progress(t: Trigger, o: Obs): [number, number] { return triggerProgress(t, o, this.since(t, o.now), this.ticks()); }
  /** Beobachtung auswerten: automatische Maßnahmen abhaken, auch die früherer Phasen; erfüllter Auslöser (erster in der Liste) oder null */
  observe(o: Obs): Trigger | null {
    if (this.ended) return null;
    const used = new Set(Object.values(this.st.checks).map((c) => c.src).filter(Boolean));
    for (const ph of this.visited()) {
      const cur = ph.id === this.st.phase;
      const from = cur ? this.st.phaseAt : this.st.path.find((p) => p.phase === ph.id)?.at ?? this.st.startedAt;
      const now: string[] = [];
      for (const { i, c } of this.items(ph)) {
        const k = this.checkKey(i, ph.id);
        if (this.st.checks[k]) continue;
        const off = this.st.off?.[k];
        const since = off === undefined ? from : Math.max(from, off);
        /** one event counts for one phase: the current one first, then the earlier ones */
        const hit = (f: (e: FeedItem) => boolean) => o.events.find((e) => e.at > since && !used.has(e.key) && f(e));
        const isEv = deviceEvent(c);
        let src = isEv && hit(isEv);
        // Gerät (Sensor, Taste, Ereignis) – die Notarzt-Alarmierung zählt einmal je Übung
        let dev = src ? true : isEv ? false : c.auto === 'na' ? o.events.some((e) => isDoctorCall(e) && (off === undefined || e.at > off)) : !!c.auto && autoDone(c, o, since);
        const offAt = this.rearm.get(k);
        if (offAt !== undefined) {
          if (!dev || o.now - offAt >= REARM_MS) this.rearm.delete(k);
          else dev = false;
        }
        // Marker des Instruktors (z. B. „i.v.-Zugang“ → „Venenzugang (PVK)“)
        if (!dev) { src = hit((e) => e.type === 'marker' && markerFits(c.text, e.text)); dev = !!src; }
        if (!dev) continue;
        this.st.checks[k] = { at: o.now, auto: true, ...(src ? { src: src.key } : {}) };
        if (src) now.push(src.key);
      }
      for (const k of now) used.add(k);
    }
    const ticks = this.ticks();
    const m = this.st.mute;
    return this.phase.next.find((t, n) => {
      const done = !(t.kind === 'time' && this.held) && triggerDone(t, o, this.since(t, o.now), ticks);
      if (!m?.on.includes(n)) return done;
      // a state that was on when the change of phase was taken back: only once it has been off
      if (!done) m.on = m.on.filter((x) => x !== n);
      return false;
    }) ?? null;
  }
  /** copy of the course, for taking back what follows */
  save(): string { return JSON.stringify(this.st); }
  /** Take back a change of phase (or the end): the event behind it does not count again, a time trigger that is due waits on hold */
  restore(saved: string, now: number) {
    this.st = JSON.parse(saved) as RunState;
    const states = this.phase.next.flatMap((t, n) => (['cpr', 'pacer', 'capture'].includes(t.kind) ? [n] : []));
    this.st.mute = { at: now, on: states };
    if (!this.held && this.phase.next.some((t) => t.kind === 'time' && now - this.since(t, now) >= (t.s ?? 0) * 1000 - UNDO_MARGIN_MS)) this.hold(true, now);
  }
  get held() { return this.st.heldAt !== undefined; }
  /** hold or resume the time triggers of this phase; events at the device still count */
  hold(on: boolean, now: number) {
    if (on === this.held || this.ended) return;
    if (on) { this.st.heldAt = now; return; }
    this.st.heldMs = (this.st.heldMs ?? 0) + Math.max(0, now - this.st.heldAt!);
    delete this.st.heldAt;
  }
  /** start of the measuring for a trigger: phase start, for time triggers without the time on hold */
  since(t: Trigger, now: number): number {
    if (t.kind !== 'time') return Math.max(this.st.phaseAt, this.st.mute?.at ?? 0);
    return this.st.phaseAt + (this.st.heldMs ?? 0) + (this.held ? Math.max(0, now - this.st.heldAt!) : 0);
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
    delete this.st.heldAt;
    delete this.st.heldMs;
    delete this.st.mute;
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
        const st = this.ended ? this.stateOf({ phase: ph.id, i, c }) : done ? 'done' : 'missed';
        out.push(`   ${{ done: '[x]', missed: '[ ]', unseen: '[?]' }[st]} ${done ? rel(done.at) : '    '}  ${c.text}${done?.auto ? ' (Monitor)' : st === 'unseen' ? ' (nicht beobachtet)' : ''}`);
      });
    });
    if (this.st.endedAt !== null) out.push(`${rel(this.st.endedAt)}  Szenario beendet`);
    return out;
  }
  /** Anteil erledigter Maßnahmen (besuchte Phasen) */
  score(): [number, number] {
    const l = this.visited().flatMap((ph) => this.items(ph));
    return [l.filter((x) => this.stateOf(x) === 'done').length, l.length];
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
    if (ph.p.hr !== undefined && rng && (ph.p.hr < rng[0] || ph.p.hr > rng[1])) out.push({ level: 'warn', phase: ph.id, text: `${where}: HF ${ph.p.hr} bei ${r.label} nicht möglich – der Monitor setzt ${st.hr}` });
    if (raw.rhythm !== st.rhythm && ph.p.rhythm) out.push({ level: 'warn', phase: ph.id, text: `${where}: ${rhythmDef(raw.rhythm).label} mit HF ${st.hr} heißt am Monitor ${r.label}` });
    if (!perfused(st)) {
      if (ph.p.rr !== undefined && ph.p.rr > 0 && !ph.p.cpr) out.push({ level: 'warn', phase: ph.id, text: `${where}: Kreislaufstillstand mit Atemfrequenz ${ph.p.rr} – keine Spontanatmung möglich (Schnappatmung allenfalls kurz)` });
      if (st.etco2 > 20) out.push({ level: 'warn', phase: ph.id, text: `${where}: etCO₂ ${st.etco2} im Stillstand – unter HLW realistisch 10–20 mmHg (der Monitor zeigt höchstens 20)` });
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
        ...(LEVELS.includes(c?.bis as Level) ? { bis: c.bis } : {}),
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

/** Fachkategorien der Szenariobibliothek, in dieser Reihenfolge angezeigt (eigene Kategorien danach) */
export const CATEGORIES = ['Internistisch', 'Neurologisch', 'Traumatologisch', 'Pädiatrisch', 'Gynäkologie und Geburtshilfe',
  'Allergologie und Toxikologie', 'Psychiatrisch und psychosozial', 'Infektiologisch', 'Umwelt, Wasser und Freizeit', 'Geriatrisch'];
/** mitgelieferte Szenarien (alle in scenarios.ts) */
export { BUILTIN } from './scenarios';

/** Alter in Jahren aus der Alarmkarte („männlich, 7 Jahre“, „3 Monate“, „5 Tage“); null = nicht angegeben */
export function ageYears(patient: string | undefined): number | null {
  const pt = patient ?? '';
  const m = /(\d+)\s*(Jahr|Monat|Woche|Tag)/i.exec(pt);
  if (!m) return /Neugeboren/i.test(pt) ? 0 : null;
  const n = Number(m[1]);
  return m[2].toLowerCase().startsWith('jahr') ? n : m[2].toLowerCase().startsWith('monat') ? n / 12 : m[2].toLowerCase().startsWith('woche') ? n / 52 : n / 365;
}
/** Untergrenze des systolischen Blutdrucks (Hypotonie) nach Alter, ERC Paediatric Life Support 2021:
 *  Neugeborene (erster Monat) 60, Säuglinge 70, 1–10 Jahre 70 + 2 × Alter, sonst 90 mmHg */
export function hypotensionSys(age: number | null): number {
  if (age === null || age > 10) return 90;
  if (age < 1 / 12) return 60;
  if (age < 1) return 70;
  return 70 + 2 * Math.floor(age);
}

/** Kinder bis zum Beginn der Pubertät (unter 14 Jahren) und Säuglinge; Jugendliche zählen wie Erwachsene (ERC) */
export function isChildScenario(sc: Scenario): boolean {
  if (sc.category === 'Pädiatrisch') return true;
  const pt = sc.dispatch?.patient ?? '';
  if (/\b(Monat|Woche|Tag|Säugling|Neugeboren|Kleinkind)/i.test(pt)) return true;
  const m = /(\d+)\s*Jahr/.exec(pt);
  return !!m && Number(m[1]) < 14;
}

/** Beobachtung aus der Zustandsmeldung des Geräts und dem Verlauf */
export function obsFrom(s: Snapshot, events: readonly FeedItem[], now: number): Obs {
  return {
    now,
    patient: s.patient,
    sensors: { ecg4: s.sensors.ecg4, ecg6: s.sensors.ecg6, spo2: s.sensors.spo2, co2: s.sensors.co2, padsContact: s.sensors.padsContact, padsPed: s.sensors.pads === 'corpatch' && s.sensors.padsPed, temp: s.sensors.temp1 || s.sensors.temp2 },
    pacer: { on: s.display.power !== 'off' && s.display.mode === 'pacer' && s.display.pacer.on, ma: s.display.pacer.ma },
    child: s.display.patCat === 'Kind' || s.display.patCat === 'Neonat' || s.display.metronome.startsWith('Kind'),
    events,
  };
}

/** kurze Zusammenfassung eines Zustands: „VF · etCO₂ 14“, „SR 94 · RR 152/94 · SpO₂ 95 %“ */
export function stateLine(st: P): string {
  const r = rhythmDef(st.rhythm);
  const parts = [`${r.label}${r.organized && st.rhythm !== 'ASY' ? ` ${st.hr}/min` : ''}`];
  if (!st.pulse || !r.organized) parts.push('kein Puls');
  else parts.push(`RR ${st.sys}/${st.dia}`, `SpO₂ ${st.spo2} %`);
  parts.push(`etCO₂ ${st.etco2}`, `AF ${st.rr}`);
  if (st.cpr) parts.push('HLW');
  if (Math.abs(st.temp1 - DEFAULT_PATIENT.temp1) > 0.05) parts.push(`${fmt('temp1', st.temp1)} °C`);
  if (st.stElevationMv) parts.push(`ST ${fmt('stElevationMv', st.stElevationMv)} mV`);
  return parts.join(' · ');
}

// ───────── list: search and filters ─────────
export const OWN = 'Eigene Szenarien', RECENT = '@recent';
export const catOf = (sc: Scenario) => (sc.builtin ? sc.category : OWN);
/** everything a scenario is found by */
const haystack = (sc: Scenario) => [sc.name, catOf(sc), sc.briefing, sc.difficulty, sc.dispatch?.keyword, sc.dispatch?.patient, sc.dispatch?.code, dispatchCode(sc.dispatch?.code), isChildScenario(sc) ? 'Kind Kinder' : ''].join(' ').toLowerCase();
export function findScenarios(list: readonly Scenario[], f: { q: string; cat: string; diff: string }, recent: readonly string[] = []): Scenario[] {
  const words = f.q.toLowerCase().split(/\s+/).filter(Boolean);
  const l = f.cat === RECENT ? recent.map((id) => list.find((s) => s.id === id)).filter((s): s is Scenario => !!s) : list.filter((s) => !f.cat || catOf(s) === f.cat);
  return l.filter((s) => { if (f.diff && s.difficulty !== f.diff) return false; const t = haystack(s); return words.every((w) => t.includes(w)); });
}
