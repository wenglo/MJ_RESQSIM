/** Typen und Konstanten des Gerätezustands (Device State Engine, GAN V4.3). */
import type { PatientData, TextEdit } from '../comms';
import type { TrendSample } from '../monitor';
import type { Lead } from '../physio';
import type { RekgTruth } from '../rekgAnalysis';

export type Mode = 'monitor' | 'aed' | 'manual' | 'pacer';
export type DefiPhase = 'idle' | 'analysing' | 'charging' | 'ready';
export type UserLevel = 'STANDARD' | 'BETREIBER';
export type Link = 'ir' | 'radio' | 'none';
export type MetronomeMode = 'Aus' | 'Erw. 30:2' | 'Erw. kont.' | 'Kind 30:2' | 'Kind 15:2' | 'Kind kont.';
export const METRONOME_MODES: MetronomeMode[] = ['Aus', 'Erw. 30:2', 'Erw. kont.', 'Kind 30:2', 'Kind 15:2', 'Kind kont.'];

/** Akustische / sprachliche Ausgaben für die Audio Engine */
export type Cue =
  | { k: 'key' }
  | { k: 'qrs'; pitch: number }
  | { k: 'alarm'; prio: 'high' | 'medium' | 'low' | 'reminder' }
  | { k: 'chargeStart'; ms: number }
  | { k: 'ready' }
  | { k: 'shock' }
  | { k: 'metro'; type: 'comp' | 'compHigh' | 'ventIn' | 'ventOut' }
  | { k: 'voice'; text: string }
  | { k: 'stopAll' };

export type Overlay =
  | { k: 'mainMenu'; idx: number; sub: number | null; subIdx: number }
  | { k: 'ctx'; target: string; idx: number; editing: boolean }
  | { k: 'skCtx'; which: SkList; idx: number; /** automatische Übernahme der Auswahl (2 s ohne Bedienung) */ until: number }
  | { k: 'config'; id: string; tab: number; field: number; editing: boolean; scroll: number }
  | { k: 'alarmHistory'; idx: number }
  | { k: 'prompt'; id: 'powerOff' | 'pacerOff' | 'pacerPause' | 'pacerResume' | 'pacerFix' | 'demoOff' | 'lock' | 'upload' | 'webMessage'; text: string; keys: string[]; until: number | null }
  | { k: 'pin'; purpose: 'login' | 'manDefi' | 'pacer'; digits: number[]; page: number }
  | { k: 'info'; title: string; lines: [string, string][] }
  | { k: 'image'; id: 'pacerPlacement' | 'cprSensor'; text: string }
  | { k: 'eventList'; idx: number }
  | { k: 'einsatz'; idx: number }
  /** R-EKG-Übersicht eines Einsatzes (GAN Bild 8-6): e = Index in der Einsatz-Übersicht */
  | { k: 'rekgList'; e: number; idx: number }
  /** Listenfenster (Telefonbuch, Netzwerke, Bluetooth, webMessage, Ansichtsnamen, Patientendaten). editing = Wert mit
   *  dem Rad ändern, edit = Texteingabe, confirm = Sicherheitsabfrage [Ja]/[Nein] */
  | { k: 'list'; id: ListId; idx: number; editing: boolean; edit: TextEdit | null; confirm: 'delete' | 'copy' | null };

export type ListId = 'viewNames' | 'tmBook' | 'tmTarget' | 'tmNetworks' | 'btTarget' | 'btConns' | 'btDisconnect' | 'webMsg' | 'patient';
export interface ListRow { label: string; value?: string; sub?: string; right?: string; subRight?: string; action?: boolean; disabled?: boolean }
export const LIST_TITLES: Record<ListId, string> = {
  viewNames: 'Signale - Ansichten bearbeiten', tmBook: 'Telemetrie - Verbindungen', tmTarget: 'Telemetrie - Ziel wählen',
  tmNetworks: 'Telemetrie - Netzwerke', btTarget: 'Bluetooth - Ziel wählen', btConns: 'Bluetooth - Verbindungen',
  btDisconnect: 'Bluetooth - Verbindung trennen', webMsg: 'webMessage', patient: 'Patient - Daten bearbeiten',
};

/** Gespeicherter Einsatz (Einsatz-Übersicht, GAN 8.5.2): vom Einschalten bis zum Ausschalten */
export interface EinsatzRec {
  /** Geräteeinsatznummer, aus Datum und Uhrzeit des Einschaltens (z. B. 20200605080707) */
  id: string;
  start: Date;
  startMs: number;
  endMs: number | null;
  patient: string;
  /** beim Ausschalten gesichert: Trenddaten und CPR-Auswertung (Einsatz-Übersicht, GAN 8.5.2) */
  trend?: TrendSample[];
  cprSummary?: string[] | null;
}
export interface EinsatzInfo extends EinsatzRec {
  rekgs: { t: number; nr: number; leads: number; filter: string; sex: string; age: number | null }[];
  cpr: boolean;
  defi: boolean;
}

/** gespeichertes Ruhe-EKG: 10 s aller 12 Ableitungen ab t0 (s), NaN = Ableitung nicht angelegt */
export interface RekgSnap { t0: number; rate: number; leads: Lead[]; data: number[][]; truth?: RekgTruth }

export type Panel = null | 'nibd' | 'trendGraph' | 'trendTable' | 'lz' | 'rekg';

export interface PrintJob { t: number; kind: string; detail: string }

export interface DeviceState {
  power: 'off' | 'booting' | 'on';
  bootUntil: number;
  /** Herunterfahren: Ausschaltbildschirm bis zu diesem Zeitpunkt, Gerät nimmt keine Eingaben an */
  shutdownUntil: number;
  mode: Mode;
  poweredOnAt: number;
  colors: 'Standard' | 'Invertiert' | 'Nacht';
  user: UserLevel;
  locked: null | 'all' | 'touch';
  /** Zugangscode richtig eingegeben (gilt bis zum Ausschalten): manueller Defi, Schrittmacher (GAN S. 177, 180) */
  unlocked: { manDefi: boolean; pacer: boolean };
  demo: boolean;
  view: number;
  focus: number | null;
  overlay: Overlay | null;
  panel: Panel;
  nibdView: 'big' | 'trend';
  message: null | { text: string; until: number; sim?: boolean };
  qrsVolume: number; // 0 = aus
  /** Stoppuhr-Feld der Ansicht „Intensiv“ */
  stopwatch: { running: boolean; startedAt: number; accMs: number };
  patientName: string;
  /** Patientendatensatz (Hauptmenü „Patient“ ► „Daten bearbeiten“, GAN 8.2) */
  patient: PatientData;
  /** Laufender Einsatz */
  einsatzNr: number;
  defi: {
    energyIdx: number;
    phase: DefiPhase;
    phaseSince: number;
    analysisResult: null | 'shock' | 'noShock';
    /** Zeitpunkt des Analyseergebnisses (für die Anzeigedauer von „Kein Schock empfohlen“) */
    resultAt: number | null;
    shocks: number;
    lastShockAt: number | null;
    cprTimerStart: number | null;
    sync: 'auto' | 'sync' | 'async';
    syncArmedAt: number | null;
    shockLocked: boolean;
    reminderAt: number | null;
    energyByWheel: boolean;
    child: boolean;
  };
  pacer: { mode: 'DEMAND' | 'FIX' | 'OVERDRIVE'; rate: number; intensityMa: number; /** null: noch nichts gewählt („Intensität/Frequenz wählen“, Foto Mattsee) */ adjust: 'rate' | 'intensity' | null; on: boolean; paused: boolean; shownPlacement: boolean; modeMenu: boolean };
  metronome: { mode: MetronomeMode; startedAt: number; lastIdx: number };
  modules: { pbox: Link; defi: Link; batt: { mon: number; pbox: number; defi: number }; mains: boolean; adhoc: boolean };
  printer: { running: boolean; since: number; paper: boolean; jobs: PrintJob[] };
  /** Ruhe-EKG (GAN 6.4.3): Vorschau → „Bereit für R-EKG“ → [Start] friert die letzten 10 s ein und speichert →
   *  Dialog Geschlecht/Alter → Vermessung (2–3 s) → Optionen [Einst.] [Forts.] [Senden] [Drucken] [ECGmax] [Abbr.] */
  rekg: {
    amp: number; filter: boolean; state: 'preview' | 'patient' | 'measuring' | 'done';
    /** Beginn der aktuellen Vorschau (ms); „Bereit für R-EKG“ nach 10 s */
    since: number;
    /** Ende des gespeicherten 10-s-Abschnitts (ms), Nummer des R-EKG im Einsatz */
    frozenAt: number; nr: number;
    /** Patientendialog: Feld 0 Geschlecht, 1 Alter */
    field: number; editing: boolean; sex: '--' | 'männlich' | 'weiblich'; age: number | null;
  };
  /** Langzeit-EKG (GAN 6.5, Bild 6-18): Kaskade der Ableitung IIauto/DEauto über 4 Kurvenfelder.
   *  active = Softkey [LZ-EKG] weiß hinterlegt → Rad bewegt den gelben Balken auf der Zeitachse; sonst Rad wie im Monitor.
   *  t0 = Beginn der Kaskade (ms), null = folgt dem aktuellen Zeitpunkt. speed = Zoom in mm/s. */
  lz: { speed: number; t0: number | null; active: boolean };
  trendSpanMin: number;
}

export type SkList = 'QRS' | 'Ansichten' | 'Trend' | 'Metronom';
/** Zugangscodes (Konfiguration „Zugangscodes“, GAN S. 177). MAN. DEFI wie am Gerät Mattsee; SCHRITTM. ANNAHME. */
export const ACCESS_CODES = { manDefi: '0000', pacer: '0000' } as const;

/** Fokusierbare Felder in Drehrichtung: Parameterfelder, dann Kurven (GAN S. 51) */
export interface FocusItem { kind: 'param' | 'curve'; id: string }
