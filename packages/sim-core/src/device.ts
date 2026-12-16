/**
 * Device State Engine (Komponente C) – corpuls3 nach GAN V4.3.
 *
 * Hält Gerätezustand, Bedienlogik, Menüs und Therapie-Automaten. Physiologie (physio.ts),
 * Messfunktionen (monitor.ts) und Alarme (alarms.ts) sind eigene Komponenten.
 * Annahmen sind mit ANNAHME markiert und in OPEN_QUESTIONS geführt.
 * Zeiten: ms (Gerät), Physiologie arbeitet in s.
 */
import { AlarmEngine, AlarmRecord, LimitKey, ALARM_CATALOG } from './alarms';
import { ConfigStore, DIALOGS, dialogById, EVENTS_PRESET, IBP_SCALES, LIMIT_RANGES, VIEW_DEFI, VIEW_PACER, VIEWS, ViewDef } from './config';
import { EventLog } from './events';
import type { Lead } from './physio';
import type { RekgTruth } from './rekgAnalysis';
import { ControlId, Gesture } from './input';
import { Monitor, NIBD_INITIAL, NibdMode, type TrendSample } from './monitor';
import { ageFromBirth, BT_MAX, BT_SCAN_FOUND, type BtEntry, Comms, COMMS_TIMING, EMPTY_PATIENT, PATIENT_FIELDS, type PatientData, textChar, textEdit, type TextEdit, textInsert, textRotate } from './comms';
import { cprStrength } from './artifacts';
import { Physiology, RhythmId } from './physio';
import { ENERGY_STEPS_J, MAIN_MENU, PACER, TIMING } from './profile';

export type Mode = 'monitor' | 'aed' | 'manual' | 'pacer';
export type DefiPhase = 'idle' | 'analysing' | 'charging' | 'ready';
export type UserLevel = 'STANDARD' | 'BETREIBER';
export type Link = 'ir' | 'radio' | 'none';
/** längste Alarmtonfolge (hohe Priorität ≈ 2,4 s) plus Reserve */
const ALARM_SOUND_MS = 3000;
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

const MENU = MAIN_MENU.value;
const hhmm = (d: Date) => `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
export type SkList = 'QRS' | 'Ansichten' | 'Trend' | 'Metronom';
/** Softkeys, die eine Auswahlliste öffnen; erneuter Druck springt in der Liste weiter */
const SK_LISTS: Record<string, SkList> = { 'QRS/PT': 'QRS', Ansichten: 'Ansichten', Trend: 'Trend', Metronom: 'Metronom' };
/** Auswahl in Softkey-Listen wird nach 2 s ohne Bedienung übernommen */
const SK_LIST_TIMEOUT_MS = 2000;
/** QRS/PT-Lautstärken (0 = aus) */
const QRS_STEPS = [0, 4, 6, 8, 10];
/** Auswahl in Listen/Menüs: über das Ende hinaus wieder von vorn, vor dem Anfang wieder am Ende */
/** Zugangscodes (Konfiguration „Zugangscodes“, GAN S. 177). MAN. DEFI wie am Gerät Mattsee; SCHRITTM. ANNAHME. */
export const ACCESS_CODES = { manDefi: '0000', pacer: '0000' } as const;
const wrap = (v: number, n: number) => (n <= 0 ? 0 : ((v % n) + n) % n);
const ENERGY = ENERGY_STEPS_J.value;
const idxOfEnergy = (j: number) => {
  let best = 0;
  ENERGY.forEach((e, i) => { if (Math.abs(e - j) < Math.abs(ENERGY[best] - j)) best = i; });
  return best;
};

/** Fokusierbare Felder in Drehrichtung: Parameterfelder, dann Kurven (GAN S. 51) */
export interface FocusItem { kind: 'param' | 'curve'; id: string }

/** Inhalt der Kontextmenüs (GAN Bild 4-15/4-16; S. 51) */
/** Zeilenarten der Parameter-/Kurvenkontextmenüs (GAN S. 51–52, Foto Mattsee) */
export type CtxRowKind = 'signal' | 'lead' | 'speed' | 'amp' | 'scale' | 'f20' | 'autoCurve' | 'alarm' | 'autoLimits' | 'swToggle' | 'swReset' | 'ibpLabel' | 'ibpCal' | 'vtvf';
export interface CtxRow { label: string; kind: CtxRowKind; /** mit dem Drehrad veränderbar (Symbol ⊙) */ editable: boolean }
/** Signalarten einer Kurve (erste Zeile des Kurvenkontextmenüs) */
export const CURVE_SIGNALS = ['EKG', 'Pleth', 'CO2', 'CPR', 'P1', 'P2', 'P3', 'P4'] as const;
/** IBD: Beschriftung des Messorts (GAN S. 152) */
export const IBP_LABELS = ['IBD', 'AP', 'VP', 'ICP'] as const;
export const ibpChannel = (id: string) => (/^P[1-4]$/.test(id) ? Number(id[1]) : null);
/** EKG-Ableitungen (GAN S. 108–114): Auto II/DE, Extremitäten, DE über Therapieelektroden, Brustwand (6-pol.) */
export const ECG_LEADS = ['II/DE', 'I', 'II', 'III', 'aVR', 'aVL', 'aVF', '-aVR', 'DE', 'V1', 'V2', 'V3', 'V4', 'V5', 'V6'] as const;
/** Parameter, die ein Parameterfeld zeigen kann */
export const PARAM_POOL = ['HF', 'SpO2', 'PP', 'NIBD', 'MAD', 'CO2', 'AF', 'T1', 'T2', 'Pi', 'CPR', 'P1', 'P2', 'P3', 'P4'] as const;
export const curveSignal = (id: string) => (id === 'Pleth' || id === 'CO2' || id === 'CPR' || ibpChannel(id) ? id : 'EKG');
export const leadLabel = (id: string) => (id === 'II/DE' ? 'Auto II/DE' : id);

export function ctxRows(target: FocusItem, cfg: ConfigStore, alarms: AlarmEngine, ibpLabels: readonly string[] = ['IBD', 'IBD', 'IBD', 'IBD']): CtxRow[] {
  const r = (label: string, kind: CtxRowKind, editable = false): CtxRow => ({ label, kind, editable });
  const ch = ibpChannel(target.id);
  if (ch) {
    // IBD-Kontextmenü (GAN Bild 6-37): Kanal ⊙, Messort ⊙, Alarm AUS, Auto. Grenzen, Kalibrierung
    if (target.kind === 'param') {
      const on = alarms.limits[`P${ch}sys` as LimitKey].on;
      return [r(target.id, 'signal', true), r(ibpLabels[ch - 1], 'ibpLabel', true), r(on ? 'Alarm AUS' : 'Alarm EIN', 'alarm'), r('Auto.  Grenzen', 'autoLimits'), r('Kalibrierung', 'ibpCal')];
    }
    return [r(target.id, 'signal', true), r(ibpLabels[ch - 1], 'ibpLabel', true), r(String(cfg.get('IBD.Einstellungen.speed')), 'speed', true), r(String(cfg.get(`IBD.Einstellungen.scale${ch}`)), 'scale', true), r('Kalibrierung', 'ibpCal')];
  }
  if (target.kind === 'param') {
    const lk = paramLimitKey(target.id === 'MAD' ? 'NIBD' : target.id);
    const on = lk ? alarms.limits[lk].on : true;
    const rows = [r(target.id, 'signal', true), r(on ? 'Alarm AUS' : 'Alarm EIN', 'alarm'), r('Auto.  Grenzen', 'autoLimits')];
    // HF: VT/VF-Alarm im Parameterkontextmenü ein-/ausschalten (GAN S. 114; Position der Zeile ANNAHME)
    if (target.id === 'HF') rows.splice(2, 0, r(cfg.get('Alarme.Einstellungen.vtvf') ? 'VT/VF-Alarm AUS' : 'VT/VF-Alarm EIN', 'vtvf'));
    return rows;
  }
  if (target.id === 'Pleth') return [r('Pleth', 'signal', true), r(String(cfg.get('Oximetrie.Einstellungen.speed')), 'speed', true), r(cfg.get('Oximetrie.Einstellungen.autoCurve') ? 'Auto Kurve Aus' : 'Auto Kurve Ein', 'autoCurve')];
  if (target.id === 'CPR') return [r('CPR', 'signal', true)];
  if (target.id === 'CO2') return [r('CO2', 'signal', true), r(String(cfg.get('CO2.Einstellungen.speed')), 'speed', true), r(String(cfg.get('CO2.Einstellungen.scale')), 'scale', true)];
  return [
    r('EKG', 'signal', true),
    r(leadLabel(target.id), 'lead', true),
    r(String(cfg.get('EKG.Einstellungen.speed')), 'speed', true),
    r(String(cfg.get('EKG.Einstellungen.amp')), 'amp', true),
    r(cfg.get('EKG.Einstellungen.f20') ? '20-Hz-Filter Aus' : '20-Hz-Filter Ein', 'f20'),
  ];
}
export function ctxItems(target: FocusItem, cfg: ConfigStore, alarms: AlarmEngine): string[] {
  return ctxRows(target, cfg, alarms).map((x) => x.label);
}
export function paramLimitKey(id: string): LimitKey | null {
  return ({ HF: 'HF', SpO2: 'SpO2', PP: 'PP', CO2: 'CO2', AF: 'AF', NIBD: 'NIBDsys', T1: 'T1', T2: 'T2', P1: 'P1sys', P2: 'P2sys', P3: 'P3sys', P4: 'P4sys' } as Record<string, LimitKey>)[id] ?? null;
}

export class Device {
  s: DeviceState = this.initial();
  /** nach dem Hochfahren Code-Eingabe für den manuellen Defi öffnen (Einschalten über „Manuell“) */
  private codeAfterBoot = false;
  readonly log = new EventLog();
  readonly physio = new Physiology();
  readonly cfg = new ConfigStore();
  readonly alarms = new AlarmEngine();
  readonly monitor: Monitor;
  cues: Cue[] = [];
  /** Szenario: Wirkung eines Schocks (Instruktor). null = unverändert (Masterprompt §15) */
  shockOutcome: null | { rhythm: RhythmId; pulse: boolean } = null;
  private lastQrsBeat = -1;
  private lastAlarmSound = new Map<string, number>();
  /** zuletzt gespielte Alarmtonfolge (gerätweit, damit sich Alarmtöne nicht überlagern) */
  private alarmSoundAt = -Infinity;
  private alarmSoundRank = 0;
  private clockOffset = 0;
  /** zuletzt im manuellen Modus eingestellte Energie (Sitzung, bis zum Ausschalten) */
  private manualEnergyIdx: number | null = null;
  /** Drucker gibt gerade einen Ausdruck aus (vom Druckermodul gemeldet, wie ein Hardwarestatus) */
  printerBusy = false;
  /** aus der Einsatz-Übersicht geöffnete Ansicht (Trend, LZ-EKG): Zurück/Schließen kehrt dorthin zurück */
  private panelReturn: Overlay | null = null;
  /** Panel schließen; aus der Einsatz-Übersicht geöffnet → zurück in die Übersicht */
  private closePanel() {
    this.s.panel = null;
    this.trendView = null;
    if (this.panelReturn) { this.s.overlay = this.panelReturn; this.panelReturn = null; }
  }
  /** Einsätze dieser Sitzung, jüngster zuerst (bleiben beim Ausschalten erhalten wie auf der CF-Karte) */
  einsaetze: EinsatzRec[] = [];

  /** Index des Eintrags „Letztes löschen“ in der Ereignisliste (GAN Bild 8-3) */
  static readonly EVENT_DELETE_IDX = EVENTS_PRESET.length;
  /** zuletzt gespeichertes, noch nicht gelöschtes manuelles Ereignis des laufenden Einsatzes */
  lastManualEvent() {
    const ev = this.einsatzEvents(0);
    let open = 0;
    for (let i = ev.length - 1; i >= 0; i--) {
      if (ev[i].type === 'device.eventDelete') open++;
      else if (ev[i].type === 'device.event') { if (open === 0) return ev[i]; open--; }
    }
    return null;
  }
  /** Auswahl in der Ereignisliste bestätigen: Ereignis speichern bzw. das letzte löschen (GAN Tabelle 11-15) */
  private confirmEvent(idx: number, t: number) {
    if (idx === Device.EVENT_DELETE_IDX) {
      const last = this.lastManualEvent();
      if (!last) return;
      this.log.add(t, 'device.eventDelete', { kind: (last.data as { kind?: string })?.kind, at: last.t });
      return this.msg(t, 'Letztes Ereignis gelöscht');
    }
    this.log.add(t, 'device.event', { kind: EVENTS_PRESET[idx] });
    this.msg(t, `Ereignis aufgezeichnet: ${EVENTS_PRESET[idx]}`);
  }

  /** Ereignisse eines Einsatzes (0 = laufender bzw. letzter) */
  einsatzEvents(i = 0) {
    const e = this.einsaetze[i];
    if (!e) return [];
    return this.log.all().filter((x) => x.t >= e.startMs && (e.endMs === null || x.t <= e.endMs));
  }
  /** Daten eines Einsatzes für Einsatz-Übersicht und Ausdrucke */
  einsatzInfo(i = 0): EinsatzInfo | null {
    const e = this.einsaetze[i];
    if (!e) return null;
    const ev = this.einsatzEvents(i);
    const rekgs = ev.filter((x) => x.type === 'rekg.start').map((x, n) => {
      const d = (x.data ?? {}) as { leads?: number; filter?: string };
      const p = (ev.find((y) => y.type === 'rekg.patient' && (y.data as { nr?: number })?.nr === n + 1)?.data ?? {}) as { sex?: string; age?: number | null };
      return { t: x.t, nr: n + 1, leads: Number(d.leads ?? 12), filter: d.filter ?? '0,05 - 150 Hz', sex: p.sex ?? '--', age: p.age ?? null };
    });
    const has = (...types: string[]) => ev.some((x) => types.includes(x.type));
    return {
      ...e,
      patient: i === 0 && e.endMs === null ? this.s.patientName : e.patient,
      rekgs,
      cpr: has('aed.analysisStart', 'metronome') || ev.some((x) => x.type === 'mode.change' && ['aed', 'manual'].includes(String((x.data as { mode?: string })?.mode))),
      defi: has('defi.shock', 'defi.charge'),
    };
  }

  constructor() {
    this.monitor = new Monitor(this.physio, () => this.clockStr(this.nowMs));
    this.monitor.onNibd = (r, err) => {
      if (r) this.log.add(this.nowMs, 'nibd.result', { sys: r.sys, dia: r.dia, map: r.map });
      // Fehler erscheinen als Alarm (GAN Tab. 11-1), nicht zusätzlich in der Nachrichtenzeile
      if (err) this.log.add(this.nowMs, 'nibd.error', { err });
    };
    this.alarms.onRaise = (a) => this.log.add(this.nowMs, 'alarm.raise', { text: a.text, prio: a.priority, type: a.type });
    this.monitor.onNibdTest = (ok) => {
      this.log.add(this.nowMs, 'nibd.test', { ok });
      this.msg(this.nowMs, ok ? 'NIBD-Test erfolgreich' : 'NIBD-Test fehlgeschlagen');
    };
  }
  private nowMs = 0;
  private scheduled: { at: number; fn: () => void }[] = [];
  /** Deterministisch verzögerte Aktion (läuft im tick, keine Browser-Timer) */
  private later(at: number, fn: () => void) {
    this.scheduled.push({ at, fn });
  }
  views: ViewDef[] = VIEWS.map((v) => ({ ...v, curves: [...v.curves], params: [...v.params] }));
  viewDefi: ViewDef = { ...VIEW_DEFI, curves: [...VIEW_DEFI.curves], params: [...VIEW_DEFI.params] };
  viewPacer: ViewDef = { ...VIEW_PACER, curves: [...VIEW_PACER.curves], params: [...VIEW_PACER.params] };

  /** Neustart = wie erstes Hochfahren: alles, was am Gerät eingestellt oder gespeichert wurde, auf Ausgangszustand
   *  (Konfiguration, Alarme, Ansichten, Einsatzdaten). Läuft beim Ausschalten.
   *  Vorgaben des Instruktors (Patient, Sensoren, Szenario, Module/Akkus/Netz, Papier) bleiben. */
  private resetAll() {
    this.manualEnergyIdx = null;
    this.cfg.reset();
    this.alarms.reset();
    this.monitor.reset();
    this.ibpLabels = ['IBD', 'IBD', 'IBD', 'IBD'];
    this.autoValid = {};
    this.autoPending.clear();
    this.views = VIEWS.map((v) => ({ ...v, curves: [...v.curves], params: [...v.params] }));
    this.viewDefi = { ...VIEW_DEFI, curves: [...VIEW_DEFI.curves], params: [...VIEW_DEFI.params] };
    this.viewPacer = { ...VIEW_PACER, curves: [...VIEW_PACER.curves], params: [...VIEW_PACER.params] };
    this.scheduled = [];
    this.lastAlarmSound.clear();
    this.alarmSoundAt = -Infinity;
    this.alarmSoundRank = 0;
    this.lastQrsBeat = -1;
    this.cfgBackup = null;
    this.limitsBackup = null;
  }

  initial(): DeviceState {
    return {
      power: 'off', bootUntil: 0, shutdownUntil: 0, mode: 'monitor', poweredOnAt: 0, colors: 'Standard', user: 'STANDARD', locked: null, unlocked: { manDefi: false, pacer: false }, demo: false,
      view: 0, focus: null, overlay: null, panel: null, nibdView: 'big', message: null, qrsVolume: 0, stopwatch: { running: false, startedAt: 0, accMs: 0 },
      patientName: '', patient: EMPTY_PATIENT(), einsatzNr: 1,
      defi: { energyIdx: idxOfEnergy(200), phase: 'idle', phaseSince: 0, analysisResult: null, resultAt: null, shocks: 0, lastShockAt: null, cprTimerStart: null, sync: 'auto', syncArmedAt: null, shockLocked: false, reminderAt: null, energyByWheel: true, child: false },
      pacer: { ...PACER.defaults.value, adjust: null, on: false, paused: false, shownPlacement: false, modeMenu: false },
      metronome: { mode: 'Aus', startedAt: 0, lastIdx: -1 },
      modules: { pbox: 'ir', defi: 'ir', batt: { mon: 99, pbox: 88, defi: 95 }, mains: false, adhoc: false }, // Akkubetrieb (Einsatz), Netz über den Instruktor
      printer: { running: false, since: 0, paper: true, jobs: [] },
      rekg: { amp: 1, filter: false, state: 'preview', since: 0, frozenAt: 0, nr: 0, field: 0, editing: false, sex: '--', age: null }, lz: { speed: 25, t0: null, active: true }, trendSpanMin: 0,
    };
  }

  /** Uhrzeit des Geräts zum Simulationszeitpunkt tMs */
  clockDate(tMs: number) {
    return new Date(Date.now() + this.clockOffset + (tMs - this.nowMs));
  }
  clockStr(tMs: number) {
    const d = this.clockDate(tMs);
    return [d.getHours(), d.getMinutes()].map((n) => String(n).padStart(2, '0')).join(':');
  }

  private msg(t: number, text: string, sim = false) {
    this.s.message = { text, until: t + TIMING.messageMs.value, sim };
  }
  private cue(c: Cue) {
    this.cues.push(c);
  }
  energy() {
    return ENERGY[this.s.defi.energyIdx];
  }
  view(): ViewDef {
    if (this.s.mode === 'aed' || this.s.mode === 'manual') return this.viewDefi;
    if (this.s.mode === 'pacer') return this.viewPacer;
    return this.views[this.s.view];
  }
  focusItems(): FocusItem[] {
    const v = this.view();
    const curves = this.s.mode === 'monitor' ? v.curves : v.curves.slice(1); // erste Defi-Kurve fest (GAN S. 71)
    return [...v.params.filter((id) => id !== 'Uhrzeit').map((id) => ({ kind: 'param' as const, id })), ...(v.vparams ?? []).map((id) => ({ kind: 'param' as const, id })), ...curves.map((id) => ({ kind: 'curve' as const, id }))];
  }
  /** Stoppuhr in ms */
  stopwatchMs(tMs: number) {
    const sw = this.s.stopwatch;
    return sw.accMs + (sw.running ? tMs - sw.startedAt : 0);
  }
  defibMode() {
    return this.s.mode === 'aed' || this.s.mode === 'manual';
  }
  pacerActive() {
    return this.s.pacer.on && this.s.pacer.intensityMa > 0 && !this.s.pacer.paused;
  }

  // ════════════════════ Zeit ════════════════════
  tick(t: number) {
    this.nowMs = t;
    const s = this.s;
    const ts = t / 1000;
    this.physio.advance(ts);
    if (s.power === 'off') return;
    if (s.panel === 'rekg' && s.rekg.state === 'preview') this.rekgRecord(ts);
    for (let i = this.scheduled.length - 1; i >= 0; i--) {
      if (t >= this.scheduled[i].at) this.scheduled.splice(i, 1)[0].fn();
    }
    if (s.power === 'booting' && t >= s.bootUntil) {
      s.power = 'on';
      if (this.codeAfterBoot) { this.codeAfterBoot = false; s.overlay = { k: 'pin', purpose: 'manDefi', digits: [], page: 0 }; }
      this.log.add(t, 'power.ready');
      if (s.mode === 'aed') this.enterAed(t);
    }
    if (s.message && t >= s.message.until) s.message = null;
    if (s.overlay?.k === 'skCtx' && t >= s.overlay.until) this.skCtxPress(s.overlay, t);
    const o = s.overlay;
    if (o?.k === 'prompt' && o.until !== null && t >= o.until) {
      if (o.id === 'pacerFix') { this.log.add(t, 'pacer.fixPromptTimeout'); }
      s.overlay = null;
    }
    this.syncEcgFilter();
    this.monitor.tick(ts);
    this.autoCurves(ts, t);
    this.tickPrinter(t);
    this.tickDefi(t);
    this.tickPacer(t);
    this.tickMetronome(t);
    this.tickAlarms(t);
    this.tickQrsTone(t);
    this.tickCprStats(t);
  }

  /** EKG-Filter der Konfiguration an die Messung geben (GAN S. 167: Tiefpass Monitoring/Diagnose, 20-Hz-Filter; S. 176 Netzfilter) */
  private syncEcgFilter() {
    const hz = (k: string, d: number) => parseFloat(String(this.cfg.get(k)).replace(',', '.')) || d;
    this.monitor.filter = { lp: hz('EKG.Einstellungen.lp', 25), f20: !!this.cfg.get('EKG.Einstellungen.f20'), dlp: hz('EKG.Einstellungen.dlp', 150), mainsHz: hz('System.Einstellungen.mains', 50) };
  }

  /** Auto Kurve: Anschlusszustand beim letzten Tick und vorgemerkte Kurven (Sensor angeschlossen, Signal noch nicht gültig) */
  private autoValid: Record<string, boolean> = {};
  private autoPending = new Set<string>();
  /** Liefert die Kurve gerade ein Signal? */
  curveHasSignal(id: string, ts: number): boolean {
    const m = this.monitor;
    const ch = ibpChannel(id);
    if (ch) return m.ibpStatus(ch) === 'ok';
    if (id === 'Pleth') return m.pleth(ts) !== null;
    if (id === 'CO2') return m.measured.etco2 !== null;
    if (id === 'CPR') return m.cprRate() !== null;
    return m.leadAvailable(id === 'II/DE' ? m.autoLead() : (id as Lead));
  }
  /** Auto Kurve (GAN S. 168–171): Nach dem Anschließen eines Sensors im Betrieb erscheint die Kurve, sobald gültige
   *  Werte gemessen werden (Pleth, CO2) bzw. der Druckkanal kalibriert ist (IBD; nicht bei negativer Skala). Beim
   *  Einschalten bereits angeschlossene Sensoren ändern die konfigurierte Ansicht nicht (ANNAHME).
   *  ANNAHME Position: ersetzt die erste Kurve ohne Signal, sonst wird sie angehängt (höchstens 4 Kurven). */
  private autoCurves(ts: number, t: number) {
    const m = this.monitor;
    const cand: [string, string, boolean, boolean][] = [
      ['Pleth', 'Oximetrie.Einstellungen.autoCurve', m.sensors.spo2, m.measured.spo2 !== null],
      ['CO2', 'CO2.Einstellungen.autoCurve', m.sensors.co2, m.measured.etco2 !== null],
      // IBD: „angeschlossen“ = kalibriert (Kurve erscheint nach der Kalibrierung, GAN S. 171)
      ...[1, 2, 3, 4].map((ch): [string, string, boolean, boolean] => {
        const ok = m.ibpStatus(ch) === 'ok';
        return [`P${ch}`, `IBD.Einstellungen.auto${ch}`, ok, ok && !String(this.cfg.get(`IBD.Einstellungen.scale${ch}`)).startsWith('-')];
      }),
    ];
    for (const [id, key, connected, valid] of cand) {
      const was = this.autoValid[id];
      this.autoValid[id] = connected;
      if (was === false && connected) this.autoPending.add(id);
      if (!connected) this.autoPending.delete(id);
      if (!this.autoPending.has(id) || !valid) continue;
      this.autoPending.delete(id);
      if (!this.cfg.get(key) || this.s.mode !== 'monitor') continue;
      const v = this.view();
      if (v.curves.includes(id)) continue;
      const curves = [...v.curves];
      const free = curves.findIndex((c) => c !== id && !this.curveHasSignal(c, ts));
      if (free >= 0) curves[free] = id;
      else if (curves.length < 4) curves.push(id);
      else continue;
      this.applyView({ ...v, curves });
      this.log.add(t, 'view.autoCurve', { curve: id });
    }
  }
  /** „Alarm AUS“ eines Vitalparameters wird automatisch wieder aktiviert, wenn dessen Parameterfeld aus der
   *  aktuellen Anzeige entfernt wird (GAN S. 174) */
  private reEnableHiddenAlarms(t: number) {
    const v = this.view();
    const shown = new Set<LimitKey>();
    for (const id of [...v.params, ...(v.vparams ?? [])]) {
      const lk = paramLimitKey(id === 'MAD' ? 'NIBD' : id);
      if (lk) { shown.add(lk); if (lk.endsWith('sys')) shown.add(lk.replace('sys', 'dia') as LimitKey); }
    }
    for (const k of Object.keys(this.alarms.limits) as LimitKey[]) {
      if (this.alarms.limits[k].on || shown.has(k)) continue;
      this.alarms.limits[k].on = true;
      this.log.add(t, 'alarm.paramToggle', { param: k, on: true, reason: 'Feld entfernt' });
    }
  }
  private tickAlarms(t: number) {
    this.reEnableHiddenAlarms(t);
    const m = this.monitor;
    const p = this.physio.state;
    this.alarms.vtvfAlarm = !!this.cfg.get('Alarme.Einstellungen.vtvf');
    this.alarms.suppressS = Number(this.cfg.get('Alarme.Einstellungen.alarmOffS')) || 120;
    this.alarms.evaluate({
      t: t / 1000, measured: m.measured, nibd: m.nibd.last, sensors: m.sensors, defibMode: this.defibMode(),
      vtvf: (p.rhythm === 'VF' || (p.rhythm === 'VT' && p.hr > 150)) && m.leadAvailable(m.autoLead()),
      apnea: p.rr === 0 && !p.cpr, // während der Reanimation atmet der Patient nicht selbst: kein CO2-Apnoe-Alarm
      system: [
        ...this.moduleAlarms().map((a) => ({ key: a.key, text: a.text, short: a.short, prio: a.priority })),
        // eingehende webMessage: Alarm niedriger Priorität, bis sie geöffnet wird (GAN 9.7)
        ...this.comms.webMessages.filter((w) => !w.read).map((w) => ({ key: `WEBMSG${w.nr}`, text: `webMessage Nr. ${w.nr}`, prio: 'low' as const })),
        // Fehler R-EKG-Übertragung, Fehler Server-Verbindung, BT-Verbind. fehlgeschl. (Tab. 11-1): bis zur Bestätigung
        ...this.comms.sysAlarms,
      ],
      ibp: m.measured.ibp,
      // „Kein EKG-Kabel (Schrittm.)“: DEMAND braucht das EKG des 4-pol. Kabels – fehlt das Kabel oder liefert es keine
      // Extremitätenableitung (alle Elektroden lose), stimuliert der Schrittmacher starr
      tech: { ...m.techState(), pacerNoEcg: this.s.pacer.on && this.s.pacer.mode === 'DEMAND' && this.s.pacer.intensityMa > 0 && !(['I', 'II', 'III'] as Lead[]).some((l) => m.leadAvailable(l)) },
    });
    const c = this.comms;
    if (c.sysAlarms.length) c.sysAlarms = c.sysAlarms.filter((a) => !this.alarms.history.some((h) => h.key === a.key && h.acknowledged));
    const top = this.alarms.topActive();
    if (top && !this.cfg.get('Alarme.Einstellungen.covert')) {
      // Eine Tonfolge zur Zeit: Wiederholung im Takt der höchsten Priorität; ein neuer Alarm ertönt sofort,
      // wenn gerade keine Folge läuft oder er eine höhere Priorität hat (die laufende wird dann abgebrochen).
      const rep = top.priority === 'high' ? 10_000 : top.priority === 'medium' ? 20_000 : Infinity;
      const rank = ({ high: 3, medium: 2, low: 1, reminder: 0 } as const)[top.priority];
      const busy = t - this.alarmSoundAt < ALARM_SOUND_MS;
      const isNew = !this.lastAlarmSound.has(top.key);
      if ((isNew && (!busy || rank > this.alarmSoundRank)) || t - this.alarmSoundAt >= rep) {
        this.lastAlarmSound.set(top.key, t);
        this.alarmSoundAt = t;
        this.alarmSoundRank = rank;
        this.cue({ k: 'alarm', prio: top.priority });
      }
    }
  }

  private tickQrsTone(t: number) {
    if (this.s.qrsVolume === 0 || this.cfg.get('Alarme.Einstellungen.covert')) return;
    const b = this.physio.lastQrs(t / 1000);
    if (b && b.t !== this.lastQrsBeat && t / 1000 - b.t < 0.15) {
      this.lastQrsBeat = b.t;
      // QRS/PT-Ton 430 Hz (Aufnahme Gerät Mattsee); Tonhöhe ändert sich dort nicht
      this.cue({ k: 'qrs', pitch: 430 });
    }
  }

  // ════════════════════ Eingaben ════════════════════
  handle(g: Gesture) {
    const s = this.s;
    const t = g.t;
    this.nowMs = Math.max(this.nowMs, t);
    if (s.power === 'off') {
      if (t < s.shutdownUntil) return; // fährt noch herunter
      if (g.kind === 'short' && g.control === 'POWER') return this.powerOn(t, 'monitor');
      if (g.kind === 'press' && g.control === 'AED') return this.powerOn(t, 'aed');
      if (g.kind === 'press' && g.control === 'MANUAL') return this.powerOn(t, 'manual');
      return;
    }
    if (g.kind === 'veryLong' && g.control === 'POWER') return this.powerOff(t, 'emergency');
    if (s.power === 'booting') return;
    if (g.kind === 'press' && g.control !== 'SHOCK') this.cue({ k: 'key' });
    // Eingabesperre: alles gesperrt außer Entsperren und Home-Halten (GAN S. 38)
    if (s.locked) {
      if (g.kind === 'short' && g.control.startsWith('SK') && this.softkeyLabels()[Number(g.control.slice(2)) - 1] === 'Entsperren') {
        s.locked = null; this.msg(t, 'Eingabegerät entsperrt'); return;
      }
      if (g.kind === 'short' || g.kind === 'press') this.msg(t, 'Eingabegerät gesperrt - Taste HOME gedrückt halten');
      return;
    }
    if (g.kind === 'rotate') return this.rotate(g.delta, t);
    if (g.kind === 'long') return this.long(g.control, t);
    if (g.kind === 'press' && g.control === 'SHOCK') return this.shockPressed(t);
    if (g.kind === 'release' && g.control === 'SHOCK') return;
    if (g.kind === 'short') return this.short(g.control, t);
  }

  private powerOn(t: number, mode: Mode) {
    // Einschalten über „Manuell“ bei gesperrtem manuellem Defi: im Monitor hochfahren, danach Code-Eingabe (GAN S. 180)
    const askCode = mode === 'manual' && !!this.cfg.get('System.Einstellungen.manDefiPin');
    if (askCode) mode = 'monitor';
    // Gerät wurde beim Ausschalten zurückgesetzt; Instruktor-Vorgaben (Module, Akkus, Papier) bleiben
    const init = this.initial();
    this.s = { ...init, power: 'booting', mode, poweredOnAt: t, modules: this.s.modules, printer: { ...init.printer, paper: this.s.printer.paper } };
    // Hochfahrzeit: „verkürzt sich“ beim Start über AED/Manuell (GAN S. 47, 71) – Dauer ANNAHME
    this.s.bootUntil = t + (mode === 'monitor' && !askCode ? 6000 : 3500);
    this.comms.session();
    this.cprStats = Device.emptyCprStats();
    this.trendView = null;
    this.codeAfterBoot = askCode;
    this.s.defi.energyIdx = idxOfEnergy(Number(this.cfg.get('Defi.Einstellungen.manErw')) || 200);
    this.monitor.nibd.mode = String(this.cfg.get('NIBD.Einstellungen.patient')) as NibdMode;
    this.monitor.nibd.initial = NIBD_INITIAL[this.monitor.nibd.mode].def;
    this.monitor.nibd.intervalMin = parseInt(String(this.cfg.get('NIBD.Einstellungen.interval'))) || 5;
    const st = this.clockDate(t);
    const p2 = (n: number) => String(n).padStart(2, '0');
    const id = `${st.getFullYear()}${p2(st.getMonth() + 1)}${p2(st.getDate())}${p2(st.getHours())}${p2(st.getMinutes())}${p2(st.getSeconds())}`;
    this.einsaetze.unshift({ id, start: st, startMs: t, endMs: null, patient: '' });
    this.einsaetze = this.einsaetze.slice(0, 200);
    this.s.einsatzNr = this.einsaetze.length;
    this.log.add(t, 'power.on', { mode, einsatz: id });
  }
  private powerOff(t: number, reason: string) {
    this.log.add(t, 'power.off', { reason });
    if (this.einsaetze[0] && this.einsaetze[0].endMs === null) {
      const e = this.einsaetze[0];
      e.endMs = t; e.patient = this.s.patientName;
      e.trend = this.monitor.trend.map((x) => ({ ...x }));
      e.cprSummary = this.cprSummaryLines(t);
    }
    this.comms.session();
    this.physio.setPacing({ active: false, rate: 70, ma: 0, demand: true }, t / 1000);
    this.cue({ k: 'stopAll' });
    this.monitor.nibdStop(t / 1000);
    // Ausschalten = Werkszustand: nächstes Einschalten wie das erste Hochfahren
    this.resetAll();
    const init = this.initial();
    const m = this.s.modules;
    this.s = { ...init, modules: { ...init.modules, pbox: m.pbox, defi: m.defi, batt: m.batt, mains: m.mains }, printer: { ...init.printer, paper: this.s.printer.paper } };
    // Ausschaltbildschirm „Shutdown…“ (Foto Mattsee); Dauer ANNAHME
    this.s.shutdownUntil = t + TIMING.shutdownMs.value;
  }

  /** HOME: Startbildschirm des aktuellen Modus – keine Menüs, Panels oder Fokus; im Monitor Ansicht „Standard“.
   *  Der Betriebsmodus (AED/Manuell/Schrittmacher) bleibt, damit eine laufende Therapie nicht abbricht. */
  private home(t: number) {
    const s = this.s;
    if (s.overlay?.k === 'prompt') this.log.add(t, 'prompt.cancel', { id: s.overlay.id });
    if (s.overlay?.k === 'config') this.configClose(false, t);
    if (s.overlay?.k === 'list') this.listClose(false, t);
    s.overlay = null;
    s.focus = null;
    s.panel = null;
    this.panelReturn = null;
    s.view = 0;
    s.nibdView = 'big';
    s.pacer.modeMenu = false;
    this.nibdInitialEdit = false;
    this.log.add(t, 'display.home');
  }

  private prompt(id: Extract<Overlay, { k: 'prompt' }>['id'], text: string, keys: string[], until: number | null = null) {
    this.s.overlay = { k: 'prompt', id, text, keys, until };
  }

  private short(c: ControlId, t: number) {
    const s = this.s;
    const o = s.overlay;
    if (c === 'HOME') return o?.k === 'pin' ? undefined : this.home(t); // PIN-Eingabe bleibt offen
    // Ein/Aus wirkt auch während einer Code-Eingabe oder Bildanzeige: diese schließen, dann „System ausschalten?“
    if (c === 'POWER' && (o?.k === 'pin' || o?.k === 'image')) s.overlay = null;
    else if (o?.k === 'prompt' || o?.k === 'pin' || o?.k === 'image') return this.overlayKey(c, t);

    switch (c) {
      case 'POWER': {
        if (s.demo) return this.prompt('demoOff', 'Demo-Modus verlassen - System ausschalten?', ['', '', '', 'OK', '', '', 'Abbr.'], t + TIMING.powerOffConfirmTimeoutMs.value);
        const text = this.pacerActive() ? 'Schrittmacher ausschalten? - System ausschalten?' : 'System ausschalten?';
        return this.prompt('powerOff', text, ['', '', '', 'OK', '', '', 'Abbr.'], t + TIMING.powerOffConfirmTimeoutMs.value); // OK mittlere Funktionstaste (Foto Mattsee)
      }
      case 'MONITOR': return this.setMode('monitor', t);
      case 'AED': return this.setMode('aed', t);
      case 'MANUAL':
        if (s.mode === 'manual') { s.defi.energyByWheel = true; s.overlay = null; return; }
        return this.setMode('manual', t);
      case 'PACER': return this.setMode('pacer', t);
      // [Analyse] wirkt nur im AED-Modus, [Laden] nur im manuellen Modus – den Modus wechseln nur die Modustasten
      case 'ANALYSE':
        if (s.mode !== 'aed') return;
        return this.startAnalysis(t);
      case 'CHARGE':
        if (s.mode !== 'manual') return;
        return this.charge(t);
      case 'EVENT':
        this.log.add(t, 'device.event', { kind: 'manual' });
        return this.msg(t, 'Ereignis aufgezeichnet');
      case 'ALARM': return this.alarmKey(t);
      case 'PRINT': return this.printKey(t);
      case 'EINSATZ':
        this.print(t, 'Protokoll', `Einsatz ${this.einsaetze[0]?.id ?? ''}`);
        return this.msg(t, 'Protokollausdruck');
      case 'BACK': return this.back(t);
      case 'ENC': return this.encoderPress(t);
      default:
        if (c.startsWith('SK')) return this.softkey(Number(c.slice(2)) - 1, t);
    }
  }

  private long(c: ControlId, t: number) {
    const s = this.s;
    switch (c) {
      case 'MONITOR':
        s.colors = s.colors === 'Standard' ? 'Invertiert' : 'Standard'; // GAN S. 41
        this.log.add(t, 'display.colors', { colors: s.colors });
        return;
      case 'ALARM':
        // ANNAHME: Unterdrückung gilt erst, wenn „Alarm AUS“-Dauer > 0 konfiguriert ist (GAN S. 30)
        this.alarms.toggleSuppress(t / 1000);
        // Anzeige „Alarm unterdrückt: … s“ in der Statuszeile, keine Meldung unten (Foto Mattsee)
        this.log.add(t, 'alarm.suppress', { on: this.alarms.suppressed(t / 1000) });
        return;
      case 'EVENT':
        s.overlay = { k: 'eventList', idx: 0 };
        return;
      case 'EINSATZ':
        s.overlay = { k: 'einsatz', idx: 0 };
        return;
      case 'PRINT':
        this.print(t, 'Screenshot', `${this.clockStr(t)} · Einsatz ${s.einsatzNr} · ${s.user}`);
        this.log.add(t, 'device.screenshot');
        return this.msg(t, 'Screenshot gespeichert');
      case 'HOME':
        return this.prompt('lock', 'Eingabegerät sperren?', ['Alle', '', '', '', '', '', 'Abbr.']);
    }
  }

  private overlayKey(c: ControlId, t: number) {
    const s = this.s;
    const o = s.overlay!;
    const label = c.startsWith('SK') ? this.softkeyLabels()[Number(c.slice(2)) - 1] : c === 'ENC' ? 'ENC' : '';
    if (o.k === 'image') {
      if (label === 'OK' || c === 'ENC' || c === 'HOME' || c === 'BACK') s.overlay = null;
      return;
    }
    if (o.k === 'pin') {
      if (!c.startsWith('SK')) { if (c === 'BACK') s.overlay = null; return; }
      const i = Number(c.slice(2)) - 1;
      if (label === 'Abbr.') { s.overlay = null; return; }
      if (label === '→') { o.page = o.page ? 0 : 1; return; }
      const d = Number(label);
      if (Number.isNaN(d) || i > 4) return;
      o.digits.push(d);
      if (o.digits.length === 4) {
        const code = o.digits.join('');
        s.overlay = null;
        if (o.purpose === 'login' && code === '2222') {
          s.user = 'BETREIBER';
          this.log.add(t, 'user.login', { user: 'BETREIBER' });
          return this.msg(t, 'Benutzer BETREIBER erfolgreich angemeldet');
        }
        if (o.purpose === 'login' && code === '1111') { s.user = 'STANDARD'; return this.msg(t, 'Benutzer STANDARD angemeldet'); }
        if (o.purpose === 'manDefi' || o.purpose === 'pacer') {
          if (code !== ACCESS_CODES[o.purpose]) { this.log.add(t, 'access.denied', { purpose: o.purpose }); return this.msg(t, 'Falscher Code'); }
          s.unlocked[o.purpose] = true;
          this.log.add(t, 'access.granted', { purpose: o.purpose });
          return this.setMode(o.purpose === 'manDefi' ? 'manual' : 'pacer', t);
        }
        return this.msg(t, 'Falscher Code');
      }
      return;
    }
    if (o.k !== 'prompt') return;
    const yes = label === 'OK' || label === 'Ja' || label === 'Alle' || label === 'Start' || label === 'Öffnen';
    const no = label === 'Abbr.' || label === 'Nein' || c === 'BACK' || c === 'HOME';
    if (!yes && !no) return;
    s.overlay = null;
    if (no) return void this.log.add(t, 'prompt.cancel', { id: o.id });
    switch (o.id) {
      case 'powerOff': case 'demoOff': return this.powerOff(t, 'user');
      case 'lock': s.locked = 'all'; return this.msg(t, 'Alles gesperrt');
      case 'upload': return this.startUpload(t);
      case 'webMessage': return this.openList('webMsg', t, this.comms.webMessages.findIndex((m) => !m.read));
      case 'pacerOff':
        s.pacer = { ...s.pacer, ...PACER.defaults.value, adjust: null, on: false, paused: false, modeMenu: false };
        this.updatePacing(t);
        return void this.log.add(t, 'pacer.off');
      case 'pacerPause': s.pacer.paused = true; this.updatePacing(t); return void this.log.add(t, 'pacer.pause');
      case 'pacerResume': s.pacer.paused = false; this.updatePacing(t); return void this.log.add(t, 'pacer.resume');
      case 'pacerFix': s.pacer.mode = 'FIX'; this.updatePacing(t); return void this.log.add(t, 'pacer.mode', { mode: 'FIX' });
    }
  }

  private setMode(m: Mode, t: number) {
    const s = this.s;
    if (s.mode === m) { s.overlay = null; s.panel = null; this.panelReturn = null; return; }
    // Bei laufendem Schrittmacher: Abfrage vor Wechsel in Defi-Modus (GAN S. 87)
    if ((m === 'aed' || m === 'manual') && this.pacerActive()) {
      return this.prompt('pacerOff', 'Schrittmacher ausschalten?', ['Ja', '', '', '', '', '', 'Nein']);
    }
    if (s.defi.phase === 'charging' || s.defi.phase === 'ready') this.discharge(t, 'modeChange');
    if (s.defi.phase === 'analysing') this.discharge(t, 'modeChange');
    // Zugangscode (GAN S. 180): Modus wechselt erst nach richtiger Eingabe; bis dahin bleibt der bisherige Modus
    if (m === 'pacer' && !s.unlocked.pacer && this.cfg.get('System.Einstellungen.pacerPin')) {
      s.overlay = { k: 'pin', purpose: 'pacer', digits: [], page: 0 };
      return;
    }
    if (m === 'manual' && !s.unlocked.manDefi && this.cfg.get('System.Einstellungen.manDefiPin')) {
      s.overlay = { k: 'pin', purpose: 'manDefi', digits: [], page: 0 };
      return;
    }
    const wasDefi = s.mode === 'aed' || s.mode === 'manual';
    // Energie im manuellen Modus gilt für die ganze Sitzung (bis zum Ausschalten): beim Verlassen merken
    if (s.mode === 'manual') this.manualEnergyIdx = s.defi.energyIdx;
    s.mode = m;
    s.overlay = null;
    s.panel = null;
    this.panelReturn = null;
    s.focus = null;
    this.log.add(t, 'mode.change', { mode: m });
    // Wechsel in die Defi-Modi: Kurven und Parameter der Defi-Ansicht (Foto Mattsee)
    if ((m === 'aed' || m === 'manual') && !wasDefi) this.viewDefi = { ...VIEW_DEFI, curves: [...VIEW_DEFI.curves], params: [...VIEW_DEFI.params] };
    if (m === 'aed') this.enterAed(t);
    if (m === 'manual') {
      // zurück nach Manuell: zuletzt eingestellte Energie, bestätigt (rot hinterlegt); erstes Mal: Voreinstellung, Wahl per Drehrad
      const saved = this.manualEnergyIdx;
      s.defi.energyIdx = saved ?? idxOfEnergy(Number(this.cfg.get('Defi.Einstellungen.manErw')) || 200);
      s.defi.energyByWheel = saved === null;
      const auto = String(this.cfg.get('Defi.CPR.autoMan'));
      if (auto !== 'Aus') this.setMetronome(auto as MetronomeMode, t);
    }
    if (m === 'pacer') {
      if (!s.pacer.shownPlacement) {
        s.pacer.shownPlacement = true;
        s.overlay = { k: 'image', id: 'pacerPlacement', text: 'Empfohlene Elektrodenplatzierung' };
      }
      s.pacer.on = true;
      s.pacer.modeMenu = false;
      if (this.monitor.sensors.pads !== 'corpatch' || !this.monitor.padsOn()) this.msg(t, this.monitor.padsProblem() ?? 'Therapieelektr. anschl.');
      this.updatePacing(t);
    }
    if (m === 'monitor' || m === 'pacer') {
      if (m === 'monitor' && s.metronome.mode !== 'Aus') this.setMetronome('Aus', t);
    }
  }

  private enterAed(t: number) {
    const s = this.s;
    s.defi.energyIdx = idxOfEnergy(Number(this.cfg.get(s.defi.child ? 'Defi.Einstellungen.aedKind' : 'Defi.Einstellungen.aedErw')) || 200);
    s.defi.analysisResult = null;
    const auto = String(this.cfg.get('Defi.CPR.autoAed'));
    if (auto !== 'Aus') this.setMetronome(auto as MetronomeMode, t);
    if (!this.monitor.padsOn()) {
      // ohne (angelegte) Therapieelektroden zuerst Ansage und Meldung „Therapieelektroden lose“ (Aufnahme Gerät Mattsee)
      this.cue({ k: 'voice', text: 'Therapieelektroden lose.' });
      return this.msg(t, 'Therapieelektroden lose');
    }
    if (this.cfg.get('Defi.Einstellungen.autostart') && this.monitor.sensors.pads === 'corpatch' && this.monitor.padsOn()) {
      this.cue({ k: 'voice', text: 'Patienten nicht berühren. Herzrhythmus wird analysiert.' });
      s.defi.phase = 'analysing'; s.defi.phaseSince = t + 3000; // 3 s Vorwarnzeit (GAN S. 72)
      return;
    }
    if (this.cfg.get('Defi.CPR.aamAed')) this.cue({ k: 'voice', text: 'Drücke Analyse-Taste.' });
  }

  private back(t: number) {
    const s = this.s;
    const o = s.overlay;
    if (o?.k === 'mainMenu' && o.sub !== null) { o.sub = null; return; }
    if (o?.k === 'ctx' && o.editing) { o.editing = false; return; }
    if (o?.k === 'config' && o.editing) { o.editing = false; return; }
    if (o?.k === 'list' && (o.edit || o.editing || o.confirm)) { o.edit = null; o.editing = false; o.confirm = null; return; }
    // nicht mit [OK] bestätigte Änderungen verwerfen (wie [Abbr.])
    if (o?.k === 'config') return this.configClose(false, t);
    if (o?.k === 'list') return this.listClose(false, t);
    if (o) { s.overlay = null; return; }
    if (s.mode === 'pacer' && s.pacer.modeMenu) { s.pacer.modeMenu = false; return; }
    if (s.panel) { this.closePanel(); return; }
    if (s.focus !== null) { s.focus = null; return; }
    void t;
  }

  // ════════════════════ Alarm-Taste ════════════════════
  private alarmKey(t: number) {
    const s = this.s;
    const o = s.overlay;
    if (o?.k !== 'alarmHistory') {
      s.overlay = { k: 'alarmHistory', idx: 0 }; // 1. Druck: Historie (GAN S. 38)
      return;
    }
    // weitere Drücke (Alarm-Taste oder Drehrad): gewählten Alarm quittieren – keine Meldung „Alarm quittiert“ unten; mit dem letzten quittierbaren Alarm schließt sich die Historie
    const a = this.alarms.acknowledgeAt(o.idx);
    if (a) {
      this.log.add(t, 'alarm.ack', { text: a.text });
      if (this.alarms.list().some((x) => !x.sticky && !x.acknowledged)) {
        o.idx = Math.max(0, Math.min(o.idx, this.alarms.list().length - 1));
        return;
      }
    }
    // letzter Alarm quittiert oder nichts mehr zu quittieren: Historie schließen
    // keine Meldung in der Meldungszeile: der Alarm steht nur in der Alarmhistorie (Vorgabe Instruktor)
    s.overlay = null;
  }

  // ════════════════════ Drehrad ════════════════════
  private encoderPress(t: number) {
    const s = this.s;
    const o = s.overlay;
    if (o?.k === 'mainMenu') {
      if (o.sub === null) { o.sub = o.idx; o.subIdx = 0; return; }
      return this.openSubmenu(MENU[o.sub].label, MENU[o.sub].children[o.subIdx], t);
    }
    if (o?.k === 'ctx') return this.ctxPress(o, t);
    if (o?.k === 'skCtx') return this.skCtxPress(o, t);
    if (o?.k === 'config') return this.configPress(o, t);
    if (o?.k === 'list') return this.listPress(o, t);
    if (o?.k === 'alarmHistory') { this.alarmKey(t); return; }
    if (o?.k === 'eventList') { this.confirmEvent(o.idx, t); s.overlay = null; return; }
    if (o?.k === 'info') { s.overlay = null; return; }
    if (o?.k === 'einsatz' || o?.k === 'rekgList') return; // Auswahl nur mit dem Rad, Aktionen über Softkeys
    if (!o && s.panel === 'rekg') { if (s.rekg.state === 'patient') s.rekg.editing = !s.rekg.editing; return; }
    if (s.mode === 'manual' && s.defi.energyByWheel) {
      // Drücken beendet Energiewahl per Rad → danach nur Softkeys (GAN S. 80)
      s.defi.energyByWheel = false;
      return;
    }
    if (s.mode === 'pacer') {
      s.pacer.adjust = s.pacer.adjust === 'intensity' ? 'rate' : 'intensity'; // noch nichts gewählt: zuerst Intensität
      return;
    }
    if (s.panel === 'nibd') return;
    if (s.panel === 'lz' && s.lz.active) return; // Rad wählt nur den Zeitpunkt
    if (s.focus !== null) {
      const item = this.focusItems()[s.focus];
      if (item) s.overlay = { k: 'ctx', target: `${item.kind}:${item.id}`, idx: 0, editing: false };
      return;
    }
    s.overlay = { k: 'mainMenu', idx: 0, sub: null, subIdx: 0 };
  }

  private rotate(delta: number, t: number) {
    const s = this.s;
    const o = s.overlay;
    const clamp = (v: number, n: number) => Math.max(0, Math.min(n - 1, v));
    if (o?.k === 'prompt' || o?.k === 'pin' || o?.k === 'image') return;
    if (o?.k === 'mainMenu') {
      if (o.sub === null) o.idx = wrap(o.idx + delta, MENU.length);
      else o.subIdx = wrap(o.subIdx + delta, MENU[o.sub].children.length);
      return;
    }
    if (o?.k === 'ctx') return this.ctxRotate(o, delta, t);
    if (o?.k === 'skCtx') { o.idx = wrap(o.idx + delta, this.skCtxItems(o.which).length); o.until = t + SK_LIST_TIMEOUT_MS; return; }
    if (o?.k === 'config') return this.configRotate(o, delta, t);
    if (o?.k === 'list') return this.listRotate(o, delta);
    if (o?.k === 'alarmHistory') { o.idx = wrap(o.idx + delta, Math.max(1, this.alarms.list().length)); return; }
    if (o?.k === 'eventList') {
      // „Letztes löschen“ ist der letzte Eintrag der Liste, anwählbar nur, wenn es ein manuelles Ereignis zu löschen gibt
      const n = EVENTS_PRESET.length + (this.lastManualEvent() ? 1 : 0);
      o.idx = wrap(o.idx + delta, n);
      return;
    }
    if (o?.k === 'einsatz') { o.idx = Math.max(0, Math.min(this.einsaetze.length - 1, o.idx + delta)); return; }
    if (o?.k === 'rekgList') { o.idx = Math.max(0, Math.min((this.einsatzInfo(o.e)?.rekgs.length ?? 1) - 1, o.idx + delta)); return; }
    if (!o && s.panel === 'rekg') {
      const r = s.rekg;
      if (r.state !== 'patient') return;
      if (!r.editing) { r.field = clamp(r.field + delta, 2); return; }
      if (r.field === 0) { const v = ['--', 'männlich', 'weiblich'] as const; r.sex = v[wrap(v.indexOf(r.sex) + delta, 3)]; }
      else r.age = r.age === null ? (delta > 0 ? 50 : 50) : Math.max(0, Math.min(120, r.age + delta));
      return;
    }
    if (s.mode === 'manual' && s.defi.energyByWheel && (s.defi.phase === 'idle' || s.defi.phase === 'ready')) {
      if (s.defi.phase === 'ready') this.discharge(t, 'energyChange'); // ANNAHME
      s.defi.energyIdx = clamp(s.defi.energyIdx + delta, ENERGY.length);
      this.log.add(t, 'defi.energy', { energyJ: this.energy() });
      return;
    }
    if (s.mode === 'pacer' && !s.pacer.modeMenu) {
      const p = s.pacer;
      if (p.adjust === null) return; // erst über Intens./Freq. (oder Drehrad drücken) wählen
      if (p.adjust === 'rate') {
        const r = PACER.rate.value;
        const max = p.mode === 'OVERDRIVE' ? 300 : r.max; // OVERDRIVE bis 300/min (SW 3.1-Schulung)
        p.rate = Math.max(r.min, Math.min(max, p.rate + delta * r.step));
        this.log.add(t, 'pacer.rate', { rate: p.rate });
      } else {
        p.intensityMa = stepIntensity(p.intensityMa, delta);
        this.log.add(t, 'pacer.intensity', { mA: p.intensityMa });
      }
      this.updatePacing(t);
      return;
    }
    if (s.panel === 'nibd' && this.nibdInitialEdit) {
      const n = this.monitor.nibd;
      const lim = NIBD_INITIAL[n.mode];
      n.initial = Math.max(lim.min, Math.min(lim.max, n.initial + delta * 10));
      return;
    }
    if (s.panel === 'lz' && s.lz.active) {
      // gelber Balken: je Raststufe ein Kurvenfeld weiter; am Ende folgt die Kaskade wieder dem aktuellen Zeitpunkt
      const { from, latest } = this.lzRange(t);
      const row = Device.lzRowS(s.lz.speed) * 1000;
      const cur = s.lz.t0 ?? latest;
      const next = Math.max(from, Math.min(latest, cur + delta * row));
      s.lz.t0 = next >= latest ? null : next;
      return;
    }
    // Fokus über Parameterfelder und Kurven bewegen (GAN S. 51)
    const n = this.focusItems().length;
    if (s.focus === null) s.focus = delta > 0 ? 0 : n - 1;
    else s.focus = (s.focus + delta + n) % n;
  }
  nibdInitialEdit = false;
  /** IBD: Beschriftung des Messorts je Kanal (Anwendereinstellung des Einsatzes) */
  ibpLabels: string[] = ['IBD', 'IBD', 'IBD', 'IBD'];
  /** IBD-Nullkalibrierung P[n] (GAN S. 151) */
  private ibpCalibrate(ch: number, t: number) {
    const ok = this.monitor.ibpCalibrate(ch, t / 1000);
    this.log.add(t, 'ibp.calibrate', { ch, ok });
  }

  // ════════════════════ Hauptmenü → Dialoge ════════════════════
  private openSubmenu(menu: string, item: string, t: number) {
    const s = this.s;
    const id = `${menu}.${item}`;
    const map: Record<string, string> = {
      'Alarme.Grenzen': 'Alarme.Grenzen', 'Alarme.Einstellungen': 'Alarme.Einstellungen',
      'Signale.Kurven': 'Signale.Kurven', 'Signale.Ansichten': 'Signale.Ansichten', 'Signale.Parameter': 'Signale.Kurven',
      'Drucker.Kurven': 'Drucker.Kurven', 'Drucker.Trend': 'Drucker.Trend', 'Drucker.Einstellungen': 'Drucker.Kurven', 'Drucker.R-EKG': 'Drucker.Kurven',
      'EKG.Einstellungen': 'EKG.Einstellungen', 'Oximetrie.Einstellungen': 'Oximetrie.Einstellungen', 'CO2.Einstellungen': 'CO2.Einstellungen',
      'NIBD.Einstellungen': 'NIBD.Einstellungen', 'IBD.Einstellungen': 'IBD.Einstellungen', 'Defi.Einstellungen': 'Defi.Einstellungen',
      'Defi.CPR': 'Defi.CPR', 'System.Einstellungen': 'System.Einstellungen', 'Telemetrie.Einstellungen': 'Telemetrie.Einstellungen',
      'Bluetooth.Einstellungen': 'Bluetooth.Einstellungen', 'Patient.Einstellungen': 'Patient.Einstellungen',
      'Signale.Aufzeichnung': 'Signale.Aufzeichnung', 'Telemetrie.Dienste': 'Telemetrie.Einstellungen',
    };
    if (map[id]) {
      const d = dialogById(map[id])!;
      const tab = Math.max(0, d.tabs.findIndex((x) => x.groups.length || d.layout));
      const tabIdx = id === 'Telemetrie.Dienste' ? 1 : id === 'Signale.Ansichten' ? 2 : id === 'Alarme.Grenzen' ? 0 : id === 'Alarme.Einstellungen' ? 1 : id === 'Defi.CPR' ? 1 : id === 'Drucker.Trend' ? 1 : id === 'Drucker.R-EKG' ? 2 : tab;
      this.cfgBackup = this.cfg.snapshot();
      this.limitsBackup = JSON.parse(JSON.stringify(this.alarms.limits));
      s.overlay = { k: 'config', id: map[id], tab: tabIdx, field: 0, editing: false, scroll: 0 };
      return;
    }
    s.overlay = null;
    switch (id) {
      case 'Alarme.Auto. Grenzen':
        this.alarms.autoLimits(this.monitor.measured);
        this.log.add(t, 'alarm.autoLimits');
        this.cfgBackup = this.cfg.snapshot();
        this.limitsBackup = JSON.parse(JSON.stringify(this.alarms.limits));
        s.overlay = { k: 'config', id: 'Alarme.Grenzen', tab: 0, field: 0, editing: false, scroll: 0 };
        return;
      case 'Signale.Trend': s.panel = 'trendGraph'; return;
      case 'Drucker.Trendseite': return this.print(t, 'Trendseite', '');
      case 'Drucker.Patientendaten': return this.print(t, 'Patientendaten', this.patientLines().join('\n'));
      case 'NIBD.Start': if (this.monitor.nibdStart(t / 1000)) this.log.add(t, 'nibd.start'); return;
      case 'IBD.Kalibrierung P1': case 'IBD.Kalibrierung P2': case 'IBD.Kalibrierung P3': case 'IBD.Kalibrierung P4':
        s.overlay = null;
        return this.ibpCalibrate(Number(item.slice(-1)), t);
      case 'System.Info':
        s.overlay = { k: 'info', title: 'System - Info', lines: [
          ['Gerät', 'corpuls3 (Simulation)'], ['Software', 'SIM 0.2 – Referenz GAN V4.3'], ['Anwender', s.user],
          ['Einsatz', String(s.einsatzNr)], ['Akku Monitor', `${s.modules.batt.mon} %`], ['Akku P-Box', `${s.modules.batt.pbox} %`], ['Akku Defi', `${s.modules.batt.defi} %`],
        ] };
        return;
      case 'System.Anmelden': s.overlay = { k: 'pin', purpose: 'login', digits: [], page: 0 }; return;
      case 'System.Demo':
        if (s.user !== 'BETREIBER') return this.msg(t, 'Nur für Anwender BETREIBER');
        if (s.demo) return this.prompt('demoOff', 'Demo-Modus verlassen - System ausschalten?', ['OK', '', '', '', '', '', 'Abbr.']);
        s.demo = true;
        this.physio.set({ rhythm: 'SR', hr: 60, pulse: true, spo2: 99, etco2: 39, rr: 15 }, t / 1000);
        this.log.add(t, 'demo.on');
        return this.msg(t, 'Demo-Modus ein');
      case 'System.Ereignisse': s.overlay = { k: 'eventList', idx: 0 }; return;
      case 'System.Pairing starten':
        s.modules.adhoc = false;
        this.log.add(t, 'modules.pairing');
        return this.msg(t, 'Pairing erfolgreich');
      case 'Patient.Daten löschen':
        s.patientName = '';
        s.patient = EMPTY_PATIENT();
        this.log.add(t, 'patient.delete');
        return this.msg(t, 'Patientendaten gelöscht');
      case 'Patient.Daten bearbeiten': return this.openList('patient', t);
      case 'Signale.Ans. bearb.': return this.openList('viewNames', t);
      case 'Drucker.Bluetooth-Seite': return this.print(t, 'Bluetooth-Seite', this.btPageLines().join('\n'));
      case 'Drucker.webMessage':
        if (!this.comms.webMessages.length) return this.msg(t, 'Keine webMessage vorhanden');
        return this.openList('webMsg', t, this.comms.webMessages.findIndex((m) => !m.read));
      case 'Telemetrie.Verbinden': return this.tmConnect(t);
      case 'Telemetrie.Verbindung trennen': return this.tmDisconnect(t);
      case 'Telemetrie.Netzwerke': return this.openList('tmNetworks', t);
      case 'Telemetrie.Verbindungen': return this.openList('tmBook', t);
      case 'Telemetrie.Einsatz-Upload':
        if (!this.cfg.get('Telemetrie.Einstellungen.upOn')) return this.msg(t, 'Einsatz-Upload nicht konfiguriert');
        return this.prompt('upload', 'Einsätze hochladen?', ['', '', '', 'OK', '', '', 'Abbr.']);
      case 'Telemetrie.Offline-Modus': case 'Bluetooth.Offline-Modus': return this.toggleOffline(t);
      case 'Bluetooth.Verbinden':
        if (!this.btAvailable()) return this.msg(t, 'BT-Verbindung nicht möglich');
        return this.openList('btTarget', t);
      case 'Bluetooth.Verbindung trennen': {
        const links = this.comms.btLinks;
        if (!links.length) return this.msg(t, 'Keine Bluetooth-Verbindung');
        if (links.length === 1) return this.btDisconnect(links[0], t);
        return this.openList('btDisconnect', t); // mehrere Geräte: Auswahl (GAN S. 224)
      }
      case 'Bluetooth.Verbindungen': return this.openList('btConns', t);
      case 'Bluetooth.Erkennung':
        if (!this.btAvailable()) return this.msg(t, 'BT-Verbindung nicht möglich');
        // corpuls3 sendet seine Kennung; die PIN zum Pairing wird angezeigt (GAN S. 220, 273)
        this.comms.discoverableUntil = t + COMMS_TIMING.discoverableMs;
        this.log.add(t, 'bt.discoverable');
        return this.msg(t, `Bluetooth-PIN: ${this.cfg.get('Bluetooth.Einstellungen.pin')}`);
      case 'NIBD.Test':
        if (this.monitor.nibd.phase !== 'idle') return this.msg(t, 'NIBD-Messung läuft');
        if (this.monitor.nibdTest(t / 1000)) { this.log.add(t, 'nibd.testStart'); this.msg(t, 'NIBD-Test läuft'); }
        return;
      case 'Defi.CPR-Test':
        // Selbsttest des CPR-Moduls, Anwenderebene BETREIBER (GAN S. 234)
        if (s.user !== 'BETREIBER') return this.msg(t, 'Nur für Anwender BETREIBER');
        this.msg(t, 'CPR-Test läuft');
        this.later(t + COMMS_TIMING.cprTestMs, () => {
          const ok = this.s.power === 'on' && this.s.modules.pbox !== 'none';
          this.log.add(this.nowMs, 'cpr.test', { ok });
          this.msg(this.nowMs, ok ? 'CPR-Test erfolgreich' : 'CPR-Test fehlgeschlagen');
        });
        return;
      case 'Drucker.CPR summary': {
        if (!this.cfg.get('Defi.CPR.summary')) return this.msg(t, 'CPR summary deaktiviert');
        const lines = this.cprSummaryLines(t);
        if (!lines) return this.msg(t, 'Keine CPR-Daten vorhanden');
        return this.print(t, 'CPR summary', lines.join('\n'));
      }
      default:
        // jeder Menüpunkt hat seine Funktion; ein Eintrag ohne Fall hier ist ein Fehler im Simulator – im Protokoll
        // vermerkt, damit der Systemtest „jeder Hauptmenüpunkt“ ihn findet (für den Anwender ohne Wirkung)
        this.log.add(t, 'sim.unhandledMenu', { what: `${menu} ► ${item}` });
        return;
    }
  }
  private cfgBackup: Map<string, string | number | boolean | null> | null = null;
  private limitsBackup: unknown = null;

  /** Felder des aktuell sichtbaren Reiters, linear (Spalte für Spalte) */
  /** freigeschaltete Optionen (Lizenzen) der EKG-Interpretation – vom Instruktor wählbar */
  licenses = { glasgowFull: true, hesPro: false };

  configFields(o: Extract<Overlay, { k: 'config' }>): { group: string; locked: boolean; disabled?: boolean; field: import('./config').FieldDef; key: string }[] {
    const d = dialogById(o.id)!;
    if (d.layout === 'limits' && o.tab === 0) {
      return Object.keys(LIMIT_RANGES).flatMap((k) => (['low', 'high'] as const).map((side) => ({
        group: k, locked: false, key: `limit.${k}.${side}`,
        field: { id: `${k}.${side}`, label: side === 'low' ? 'unten' : 'oben', kind: { k: 'num' as const, min: LIMIT_RANGES[k][side][0], max: LIMIT_RANGES[k][side][1], step: LIMIT_RANGES[k].step, coarse: LIMIT_RANGES[k].coarse, allowOff: true }, def: null },
      })));
    }
    if (d.layout === 'views' && o.tab === 2) {
      return VIEWS.map((v, i) => ({ group: v.name, locked: false, key: `view.${i}`, field: { id: `view${i}`, label: v.name, kind: { k: 'check' as const }, def: i === 0 } }));
    }
    const tab = d.tabs[o.tab];
    const groups = [...tab.groups].sort((a, b) => a.col - b.col);
    return groups.flatMap((g) => g.fields.map((f) => ({ group: g.title, locked: !!g.locked, disabled: !!g.license && !this.licenses[g.license], field: f, key: `${g.ns ?? d.id}.${f.id}` })));
  }

  configValue(key: string): string | number | boolean | null {
    if (key.startsWith('limit.')) {
      const [, k, side] = key.split('.');
      return this.alarms.limits[k as LimitKey][side as 'low' | 'high'];
    }
    if (key.startsWith('view.')) return Number(key.slice(5)) === this.s.view;
    return this.cfg.get(key);
  }

  private configPress(o: Extract<Overlay, { k: 'config' }>, t: number) {
    const f = this.configFields(o)[o.field];
    if (!f) return;
    if (f.locked && this.s.user !== 'BETREIBER') return this.msg(t, 'Nur für Anwender BETREIBER');
    if (f.disabled) return this.msg(t, 'Option nicht freigeschaltet');
    if (f.key.startsWith('view.')) { this.s.view = Number(f.key.slice(5)); return; }
    if (f.field.kind.k === 'check') { this.cfg.set(f.key, !this.cfg.get(f.key)); return; }
    if (f.field.kind.k === 'action') {
      if (f.field.id === 'reset') this.msg(t, 'Kurven zurückgesetzt');
      return;
    }
    o.editing = !o.editing;
  }

  private configRotate(o: Extract<Overlay, { k: 'config' }>, delta: number, t: number) {
    const fields = this.configFields(o);
    if (!o.editing) { o.field = wrap(o.field + delta, fields.length); return; }
    const f = fields[o.field];
    const k = f.field.kind;
    const cur = this.configValue(f.key);
    if (k.k === 'enum') {
      const i = k.options.indexOf(String(cur));
      this.cfg.set(f.key, k.options[Math.max(0, Math.min(k.options.length - 1, i + delta))]);
    } else if (k.k === 'num') {
      // grober Schritt oberhalb einer Schwelle (z. B. IBD: 1 mmHg bis 30, darüber 5 mmHg; GAN Tab. 7-13)
      const c = Number(cur);
      const step = k.coarse && (delta > 0 ? c >= k.coarse[0] : c > k.coarse[0]) ? k.coarse[1] : k.step;
      let v: number | null = cur === null ? (delta > 0 ? k.min : null) : c + delta * step;
      if (v !== null && v < k.min) v = k.allowOff ? null : k.min;
      if (v !== null) v = Math.min(k.max, Math.round(v * 10) / 10);
      if (f.key.startsWith('limit.')) {
        const [, lk, side] = f.key.split('.');
        const lim = this.alarms.limits[lk as LimitKey];
        // Grenzen dürfen sich nicht überschneiden (GAN S. 174)
        if (v !== null && side === 'low' && lim.high !== null && v >= lim.high) return;
        if (v !== null && side === 'high' && lim.low !== null && v <= lim.low) return;
        lim[side as 'low' | 'high'] = v;
      } else this.cfg.set(f.key, v);
    }
    void t;
  }

  private configClose(ok: boolean, t: number) {
    const o = this.s.overlay;
    if (o?.k !== 'config') return;
    if (!ok) {
      if (this.cfgBackup) this.cfg.restore(this.cfgBackup);
      if (this.limitsBackup) this.alarms.limits = this.limitsBackup as AlarmEngine["limits"];
    } else {
      this.log.add(t, 'config.ok', { dialog: o.id });
      this.applyConfig();
    }
    this.s.overlay = null;
  }

  private applyConfig() {
    const c = String(this.cfg.get('System.Einstellungen.colors'));
    if (c === 'Standard' || c === 'Invertiert' || c === 'Nacht') this.s.colors = c;
    this.monitor.nibd.intervalMin = parseInt(String(this.cfg.get('NIBD.Einstellungen.interval'))) || 5;
  }

  // ════════════════════ Kontextmenüs ════════════════════
  private ctxTarget(o: Extract<Overlay, { k: 'ctx' }>): FocusItem {
    const [kind, id] = o.target.split(':');
    return { kind: kind as 'param' | 'curve', id };
  }
  ctxRowsFor(o: Extract<Overlay, { k: 'ctx' }>): CtxRow[] {
    if (o.target === 'param:Stoppuhr') return [{ label: 'Stoppuhr', kind: 'signal', editable: false }, { label: this.s.stopwatch.running ? 'Stopp' : 'Start', kind: 'swToggle', editable: false }, { label: 'Zurücksetzen', kind: 'swReset', editable: false }];
    return ctxRows(this.ctxTarget(o), this.cfg, this.alarms, this.ibpLabels);
  }
  ctxList(o: Extract<Overlay, { k: 'ctx' }>) {
    return this.ctxRowsFor(o).map((r) => r.label);
  }
  private ctxPress(o: Extract<Overlay, { k: 'ctx' }>, t: number) {
    const target = this.ctxTarget(o);
    const row = this.ctxRowsFor(o)[o.idx];
    if (!row) return;
    // veränderbare Zeile: Drücken startet/beendet die Änderung mit dem Drehrad (GAN S. 52)
    if (row.editable) { o.editing = !o.editing; return; }
    const sw = this.s.stopwatch;
    switch (row.kind) {
      case 'swToggle':
        if (sw.running) { sw.accMs += t - sw.startedAt; sw.running = false; } else { sw.running = true; sw.startedAt = t; }
        this.log.add(t, 'stopwatch', { action: row.label });
        break;
      case 'swReset': sw.accMs = 0; sw.startedAt = t; this.log.add(t, 'stopwatch', { action: row.label }); break;
      case 'alarm': {
        const lk = paramLimitKey(target.id === 'MAD' ? 'NIBD' : target.id);
        if (lk) {
          // NIBD- und IBD-Feld: systolische und diastolische Grenze gemeinsam
          const keys: LimitKey[] = lk.endsWith('sys') ? [lk, lk.replace('sys', 'dia') as LimitKey] : [lk];
          this.alarms.setParamAlarm(keys, !this.alarms.limits[lk].on);
          this.log.add(t, 'alarm.paramToggle', { param: target.id, on: this.alarms.limits[lk].on });
        }
        break;
      }
      case 'autoLimits': this.alarms.autoLimits(this.monitor.measured); this.msg(t, 'Alarmgrenzen gesetzt'); break;
      case 'ibpCal': this.ibpCalibrate(Number(target.id[1]), t); break;
      case 'vtvf': {
        const on = !this.cfg.get('Alarme.Einstellungen.vtvf');
        this.cfg.set('Alarme.Einstellungen.vtvf', on);
        this.log.add(t, 'alarm.vtvf', { on });
        break;
      }
      case 'f20': this.cfg.set('EKG.Einstellungen.f20', !this.cfg.get('EKG.Einstellungen.f20')); break;
      case 'autoCurve': this.cfg.set('Oximetrie.Einstellungen.autoCurve', !this.cfg.get('Oximetrie.Einstellungen.autoCurve')); break;
    }
    this.s.overlay = null;
  }
  /** Kurve/Parameter im Feld ersetzen (Anwendereinstellung, gilt für den laufenden Einsatz) */
  private replaceField(o: Extract<Overlay, { k: 'ctx' }>, next: string, t: number) {
    const target = this.ctxTarget(o);
    const v = { ...this.view() };
    const arr = target.kind === 'param' ? [...v.params] : [...v.curves];
    const pos = arr.indexOf(target.id);
    if (pos < 0 || next === target.id) return;
    arr[pos] = next;
    if (target.kind === 'param') v.params = arr; else v.curves = arr;
    this.applyView(v);
    o.target = `${target.kind}:${next}`;
    this.log.add(t, 'view.fieldChange', { from: target.id, to: next });
  }
  private ctxRotate(o: Extract<Overlay, { k: 'ctx' }>, delta: number, t: number) {
    const rows = this.ctxRowsFor(o);
    if (!o.editing) { o.idx = wrap(o.idx + delta, rows.length); return; }
    const target = this.ctxTarget(o);
    const step = <T extends string>(opts: readonly T[], cur: string) => opts[(Math.max(0, opts.indexOf(cur as T)) + delta + opts.length * 4) % opts.length];
    const cycle = (key: string, opts: string[]) => this.cfg.set(key, step(opts, String(this.cfg.get(key))));
    // Werte, die schon in einem anderen Feld der Ansicht stehen, überspringen – sonst stünde z. B. SpO2 doppelt
    // und spätere Änderungen träfen das andere Feld
    const v = this.view();
    const taken = new Set((target.kind === 'param' ? [...v.params, ...(v.vparams ?? [])] : v.curves).filter((x) => x !== target.id));
    const stepFree = <T extends string>(opts: readonly T[], cur: string, map: (x: T) => string = (x) => x): T | null => {
      const dir = Math.sign(delta);
      let i = Math.max(0, opts.indexOf(cur as T));
      for (let n = Math.abs(delta), guard = 0; n > 0 && guard < opts.length * Math.abs(delta) + opts.length; guard++) {
        i = (i + dir + opts.length) % opts.length;
        if (opts[i] === cur) return null;
        if (!taken.has(map(opts[i]))) n--;
      }
      return taken.has(map(opts[i])) ? null : opts[i];
    };
    const sig = curveSignal(target.id);
    switch (rows[o.idx]?.kind) {
      case 'signal':
        if (target.kind === 'param') { const n = stepFree(PARAM_POOL, target.id); return n ? this.replaceField(o, n, t) : undefined; }
        {
          const asCurve = (x: string) => (x === 'EKG' ? 'II/DE' : x);
          // EKG ist frei, solange irgendeine Ableitung frei ist; dann die erste freie nehmen
          const freeLead = ECG_LEADS.find((l) => !taken.has(l));
          const next = stepFree(CURVE_SIGNALS, sig, (x) => (x === 'EKG' ? (freeLead ?? 'II/DE') : x));
          if (!next) return;
          return this.replaceField(o, next === 'EKG' ? (freeLead ?? asCurve(next)) : next, t);
        }
      case 'lead': { const n = stepFree(ECG_LEADS, target.id); return n ? this.replaceField(o, n, t) : undefined; }
      case 'speed':
        if (ibpChannel(sig)) return cycle('IBD.Einstellungen.speed', ['12,5 mm/s', '25 mm/s', '50 mm/s']);
        if (sig === 'CO2') return cycle('CO2.Einstellungen.speed', ['3,13 mm/s', '6,25 mm/s', '12,5 mm/s']);
        return cycle(sig === 'Pleth' ? 'Oximetrie.Einstellungen.speed' : 'EKG.Einstellungen.speed', ['12,5 mm/s', '25 mm/s', '50 mm/s']);
      case 'amp': return cycle('EKG.Einstellungen.amp', ['x0,5', 'x1', 'x2', 'x4']);
      case 'scale':
        if (ibpChannel(target.id)) return cycle(`IBD.Einstellungen.scale${target.id[1]}`, IBP_SCALES);
        return cycle('CO2.Einstellungen.scale', ['0 - 40', '0 - 60', '0 - 80', '0 - 100']);
      case 'ibpLabel': {
        const i = Number(target.id[1]) - 1;
        this.ibpLabels[i] = step(IBP_LABELS, this.ibpLabels[i]);
        return void this.log.add(t, 'ibp.label', { ch: i + 1, label: this.ibpLabels[i] });
      }
    }
  }
  /** Einstellungen des Anwenders gelten nur für den laufenden Einsatz (GAN S. 31) */
  private applyView(v: ViewDef) {
    if (this.s.mode === 'monitor') this.views[this.s.view] = v;
    else if (this.s.mode === 'pacer') this.viewPacer = v;
    else this.viewDefi = v;
  }

  // ════════════════════ Softkeys ════════════════════
  softkeyLabels(): string[] {
    const s = this.s;
    const o = s.overlay;
    if (s.locked) return ['', '', '', '', '', '', 'Entsperren'];
    if (o?.k === 'prompt') return o.keys;
    if (o?.k === 'image') return o.id === 'pacerPlacement' ? ['', '', '', 'OK', '', '', ''] : ['', '', '', '', '', '', 'OK']; // Platzierungsbild: OK in der Mitte (Foto Mattsee)
    if (o?.k === 'pin') return o.page === 0 ? ['0', '1', '2', '3', '4', '→', 'Abbr.'] : ['5', '6', '7', '8', '9', '→', 'Abbr.']; // „→“ auf beiden Seiten (Foto Mattsee)
    if (o?.k === 'config') {
      const d = dialogById(o.id)!;
      // Reiter ab Softkey 2, [Abbr.]/[OK] auf Softkey 5/6 (GAN Bild 7-17)
      const tabs = d.tabs.map((x) => x.label).slice(0, 3);
      return ['', ...tabs, ...Array(3 - tabs.length).fill(''), 'Abbr.', 'OK', ''];
    }
    if (o?.k === 'alarmHistory') return ['', '', '', '', '', '', 'Schließen'];
    if (o?.k === 'eventList') return ['', '', '', '', '', 'Abbr.', 'OK'];
    if (o?.k === 'einsatz') return ['Protokoll', 'Trend', 'LZ-EKG', 'R-EKG', 'CPR', '', 'Schließen'];
    if (o?.k === 'rekgList') return ['Einst.', 'Drucken', 'Senden', 'ECGmax', '', '', 'Schließen'];
    if (o?.k === 'info') return ['', '', '', '', '', '', 'OK'];
    if (o?.k === 'list') return this.listKeys(o);
    if (s.mode === 'monitor') {
      if (s.panel === 'nibd') {
        const n = this.monitor.nibd;
        return ['Modus', 'Initial', 'Interv.', 'Auto', 'Ansicht', n.phase === 'idle' ? 'Start' : 'Stop', 'Schließen'];
      }
      if (s.panel === 'rekg') {
        const r = s.rekg;
        if (r.state === 'patient') return ['', '', '', 'OK', '', '', '']; // Bestätigung am mittleren Softkey (Gerät)
        if (r.state === 'measuring') return ['', '', '', '', '', '', ''];
        if (r.state === 'done') return ['Einst.', '', 'Forts.', 'Senden', 'Drucken', 'ECGmax', 'Abbr.']; // Bild 6-11
        return ['Ampl+', 'Ampl-', '', '', 'Filter', 'Start', 'Abbr.']; // Bild 6-10
      }
      if (s.panel === 'lz') return ['', 'Drucken', '', 'LZ-EKG', 'Zoom+', 'Zoom-', 'Schließen']; // Bild 6-18
      if (s.panel === 'trendGraph' || s.panel === 'trendTable') return ['QRS/PT', 'Ansichten', 'Kurven', 'LZ-EKG', 'R-EKG', 'NIBD', ''];
      return ['QRS/PT', 'Ansichten', 'Trend', 'LZ-EKG', 'R-EKG', 'NIBD', ''];
    }
    if (s.mode === 'aed') {
      const energy = !this.cfg.get('Defi.Einstellungen.aedLocked') ? 'Energie' : '';
      return ['Metronom', energy, '', '', '', this.cfg.get('Bluetooth.Einstellungen.aed') ? 'Verbinden' : '', 'Abbr.'];
    }
    if (s.mode === 'manual') return ['Metronom', 'Sync', '100', '200', '', this.cfg.get('Bluetooth.Einstellungen.man') ? 'Verbinden' : '', 'CPR fort.'];
    // Schrittmacher (GAN Bild 5-15/5-16/5-17)
    if (s.pacer.modeMenu) return ['FIX', 'DEMAND', 'OVR', s.pacer.paused ? 'Fortsetzen' : 'Pause', 'Aus', '', 'Zurück'];
    return ['', '', 'Intens.', 'Modus', 'Freq.', '', '']; // Foto Mattsee: mittig, ohne OK
  }

  private softkey(i: number, t: number) {
    const s = this.s;
    const label = this.softkeyLabels()[i];
    if (!label) return;
    const o = s.overlay;
    if (o?.k === 'config') {
      if (label === 'OK') return this.configClose(true, t);
      if (label === 'Abbr.') return this.configClose(false, t);
      const d = dialogById(o.id)!;
      const ti = d.tabs.findIndex((x) => x.label === label);
      if (ti >= 0) {
        // Reiter mit eigenem Dialog öffnen (z. B. Grenzen ↔ Einst.)
        const sib = DIALOGS.find((x) => x.id !== d.id && x.id.split('.')[0] === d.id.split('.')[0] && x.tabs[ti]?.label === label && (x.tabs[ti].groups.length || x.layout));
        if (!d.tabs[ti].groups.length && !(d.layout && ((d.layout === 'limits' && ti === 0) || (d.layout === 'views' && ti === 2))) && sib) { o.id = sib.id; }
        o.tab = ti; o.field = 0; o.editing = false;
      }
      return;
    }
    if (o?.k === 'alarmHistory' || o?.k === 'info') { s.overlay = null; return; }
    if (o?.k === 'list') return this.listSoftkey(o, label, t);
    if (o?.k === 'eventList') {
      if (label === 'OK') this.confirmEvent(o.idx, t);
      s.overlay = null;
      return;
    }
    if (o?.k === 'einsatz') {
      const e = this.einsatzInfo(o.idx);
      const current = o.idx === 0 && e?.endMs === null;
      if (label === 'Schließen') s.overlay = null;
      else if (!e) return;
      else if (label === 'Protokoll') { this.print(t, 'Protokoll', `Einsatz ${e.id}`); this.msg(t, 'Protokollausdruck'); }
      else if (label === 'R-EKG') {
        if (!e.rekgs.length) return this.msg(t, 'Kein R-EKG vorhanden');
        s.overlay = { k: 'rekgList', e: o.idx, idx: 0 };
      } else if (label === 'CPR') {
        // CPR-Auswertung ausdrucken (GAN S. 193, 8.5.2)
        if (!this.cfg.get('Defi.CPR.summary')) return this.msg(t, 'CPR summary deaktiviert');
        const lines = current ? this.cprSummaryLines(t) : this.einsaetze[o.idx]?.cprSummary ?? null;
        if (!lines) return this.msg(t, 'Keine CPR-Daten vorhanden');
        this.print(t, 'CPR summary', lines.join('\n'));
      } else if (label === 'Trend') {
        // Trend-Übersicht des gewählten Einsatzes (GAN 8.5.2)
        this.panelReturn = { ...o }; s.overlay = null; s.panel = 'trendTable';
        this.trendView = current ? null : this.einsaetze[o.idx]?.trend ?? [];
      } else if (label === 'LZ-EKG') {
        // Langzeit-EKG des gewählten Einsatzes (GAN 8.5.2); Historie reicht Physiology.HISTORY_S zurück
        const e = this.einsaetze[o.idx];
        if (!e || (e.endMs !== null && e.endMs < t - Physiology.HISTORY_S * 1000)) return this.msg(t, 'Kein LZ-EKG vorhanden');
        this.panelReturn = { ...o }; s.overlay = null; this.openLz(o.idx);
      }
      return;
    }
    if (o?.k === 'rekgList') {
      const e = this.einsatzInfo(o.e);
      const r = e?.rekgs[o.idx];
      if (label === 'Schließen') s.overlay = { k: 'einsatz', idx: o.e };
      else if (label === 'Drucken' && e && r) this.print(t, 'R-EKG', `Kopie · ${this.rekgDetail(r.nr, o.e).replace(/^Kopie · /, '')}`);
      // R-EKGs aus alten Einsätzen können nachträglich versendet werden (GAN 8.5.2)
      else if (label === 'Senden' && r) { this.sendRekg = { nr: r.nr, einsatz: o.e }; this.listReturn = { ...o }; this.openList('tmTarget', t); }
      else if (label === 'Einst.') {
        this.cfgBackup = this.cfg.snapshot();
        this.limitsBackup = JSON.parse(JSON.stringify(this.alarms.limits));
        s.overlay = { k: 'config', id: 'Drucker.Kurven', tab: 2, field: 0, editing: false, scroll: 0 };
      }
      return;
    }
    if (o?.k === 'skCtx') {
      // gleicher Softkey erneut: in der Liste weiterspringen; Übernahme per Drehrad oder nach 2 s
      // QRS/PT und Metronom stehen umgekehrt (unten „Aus“): erneuter Druck geht nach oben
      if (SK_LISTS[label] === o.which) { o.idx = wrap(o.idx + (o.which === 'QRS' || o.which === 'Metronom' ? -1 : 1), this.skCtxItems(o.which).length); o.until = t + SK_LIST_TIMEOUT_MS; return; }
      s.overlay = null;
    }
    switch (s.mode) {
      case 'monitor': return this.softkeyMonitor(label, t);
      case 'aed': case 'manual': return this.softkeyDefi(label, t);
      case 'pacer': return this.softkeyPacer(label, t);
    }
  }

  private openSkList(which: SkList, idx: number, t: number) {
    this.s.overlay = { k: 'skCtx', which, idx: Math.max(0, idx), until: t + SK_LIST_TIMEOUT_MS };
  }
  skCtxItems(which: SkList): string[] {
    // QRS/PT: oben laut, unten „Aus“, in Zweierschritten
    if (which === 'QRS') return [...QRS_STEPS].reverse().map((v) => (v ? String(v) : 'Aus'));
    if (which === 'Ansichten') return this.views.map((v) => v.name);
    if (which === 'Trend') return ['Grafik', 'Tabelle'];
    return ['Kind kont.', 'Kind 15:2', 'Kind 30:2', 'Erw. kont.', 'Erw. 30:2', 'Aus'];
  }
  private skCtxPress(o: Extract<Overlay, { k: 'skCtx' }>, t: number) {
    const s = this.s;
    const item = this.skCtxItems(o.which)[o.idx];
    s.overlay = null;
    if (o.which === 'Ansichten') {
      s.view = this.views.findIndex((v) => v.name === item);
      this.log.add(t, 'view.select', { view: item });
    } else if (o.which === 'Trend') s.panel = item === 'Grafik' ? 'trendGraph' : 'trendTable';
    else if (o.which === 'QRS') {
      s.qrsVolume = item === 'Aus' ? 0 : Number(item);
      this.log.add(t, 'qrs.volume', { v: s.qrsVolume });
    }
    else if (o.which === 'Metronom') {
      this.setMetronome(item as MetronomeMode, t);
    }
  }

  private softkeyMonitor(label: string, t: number) {
    const s = this.s;
    if (s.panel === 'nibd') return this.softkeyNibd(label, t);
    if (s.panel === 'rekg') return this.softkeyRekg(label, t);
    if (s.panel === 'lz') {
      const z = Device.LZ_SPEEDS, i = z.indexOf(s.lz.speed);
      if (label === 'Schließen') { s.focus = null; this.closePanel(); }
      if (label === 'LZ-EKG') { s.lz.active = !s.lz.active; s.focus = null; }
      if (label === 'Zoom+' && i < z.length - 1) this.lzZoom(z[i + 1], t);
      if (label === 'Zoom-' && i > 0) this.lzZoom(z[i - 1], t);
      if (label === 'Drucken') {
        // das gezeigte Langzeit-EKG (die 4 Kurvenfelder) ausdrucken
        const { latest } = this.lzRange(t);
        const t0 = s.lz.t0 ?? latest;
        this.print(t, 'LZ-EKG', `ab ${Math.round(t0)} ms · 4 x ${Device.lzRowS(s.lz.speed).toFixed(1)} s · ${s.lz.speed} mm/s`);
      }
      return;
    }
    switch (label) {
      // Liste mit Lautstärken; erneuter Druck springt weiter (GAN S. 50)
      case 'QRS/PT': return this.openSkList('QRS', this.skCtxItems('QRS').indexOf(s.qrsVolume ? String(s.qrsVolume) : 'Aus'), t);
      case 'Ansichten': return this.openSkList('Ansichten', s.view, t);
      case 'Trend': return this.openSkList('Trend', s.panel === 'trendTable' ? 1 : 0, t);
      case 'Kurven': this.closePanel(); return;
      case 'LZ-EKG': this.openLz(); return;
      case 'R-EKG': return this.openRekg(t);
      case 'NIBD': s.panel = 'nibd'; this.nibdInitialEdit = false; return;
    }
  }

  // ── R-EKG-Aufzeichnung: alle 12 Ableitungen werden während der Vorschau laufend mitgeschrieben (je Abtastung der
  //    gerade aktuelle Wert). [Start] speichert genau diesen Abschnitt – Anzeige und Ausdruck zeigen, was vermessen wurde.
  static readonly REKG_LEADS: Lead[] = ['I', 'II', 'III', 'aVR', 'aVL', 'aVF', 'V1', 'V2', 'V3', 'V4', 'V5', 'V6'];
  static readonly REKG_RATE = 250;
  private rekgBuf: { t0: number; data: number[][] } | null = null;
  private rekgSnaps = new Map<string, RekgSnap>();

  private rekgRecord(ts: number) {
    const rate = Device.REKG_RATE;
    const b = this.rekgBuf;
    if (!b) { this.rekgBuf = { t0: ts, data: Device.REKG_LEADS.map(() => []) }; return; }
    const n = b.data[0].length;
    const until = Math.floor((ts - b.t0) * rate);
    for (let k = n; k <= until; k++) {
      // Ruhe-EKG in Diagnosebandbreite (Tiefpass Diagnose, GAN S. 167)
      Device.REKG_LEADS.forEach((l, i) => { const v = this.monitor.ecg(l, ts - (until - k) / rate, true); b.data[i].push(v === null ? NaN : v); });
    }
    // nur die letzten 12 s behalten
    const keep = 12 * rate, over = b.data[0].length - keep;
    if (over > 0) { b.data.forEach((a) => a.splice(0, over)); b.t0 += over / rate; }
  }

  /** aufgezeichneter Wert einer Ableitung: gespeichertes R-EKG (nach [Start]) oder laufende Vorschau */
  rekgValue(lead: Lead, ts: number): number | null {
    const r = this.s.rekg;
    const snap = r.state !== 'preview' ? this.rekgSnap(this.einsaetze[0]?.id ?? '', r.nr) : null;
    const src = snap ? { t0: snap.t0, data: snap.data } : this.rekgBuf;
    if (!src) return null;
    const i = Device.REKG_LEADS.indexOf(lead);
    const v = src.data[i]?.[Math.round((ts - src.t0) * Device.REKG_RATE)];
    return v === undefined || Number.isNaN(v) ? null : v;
  }
  /** gespeichertes R-EKG (10 s, 12 Ableitungen) */
  rekgSnap(einsatzId: string, nr: number): RekgSnap | null { return this.rekgSnaps.get(`${einsatzId}:${nr}`) ?? null; }

  /** Zoomstufen des Langzeit-EKG in mm/s */
  static readonly LZ_SPEEDS = [3.125, 6.25, 12.5, 25, 50];
  /** Dauer eines Kurvenfelds der Kaskade (160 mm Breite) */
  static lzRowS(speed: number) { return 160 / speed; }

  /** Einsatz des geöffneten Langzeit-EKGs (Index in der Einsatz-Übersicht, 0 = laufender) */
  private lzEinsatz = 0;
  private openLz(einsatz = 0) {
    this.lzEinsatz = einsatz;
    this.s.panel = 'lz';
    this.s.lz = { speed: 25, t0: null, active: true };
    this.s.focus = null;
  }
  /** Zeitbereich des Einsatzes: frühester und spätester Beginn der Kaskade */
  lzRange(t: number) {
    const e = this.einsaetze[this.lzEinsatz] ?? this.einsaetze[0];
    const from = e?.startMs ?? 0;
    const to = e?.endMs ?? t;
    const latest = Math.max(from, to - 4 * Device.lzRowS(this.s.lz.speed) * 1000);
    return { from, latest, to };
  }
  private lzZoom(speed: number, t: number) {
    const lz = this.s.lz;
    if (lz.t0 !== null) {
      // Zeitpunkt (Beginn der Kaskade) bleibt erhalten
      lz.speed = speed;
      const { latest } = this.lzRange(t);
      if (lz.t0 >= latest) lz.t0 = null;
    } else lz.speed = speed;
  }

  /** Verstärkung der R-EKG-Vorschau: x2, x1, x0,5, x0,25 (GAN S. 120) */
  static readonly REKG_AMPS = [2, 1, 0.5, 0.25];

  private openRekg(t: number) {
    const r = this.s.rekg;
    this.s.panel = 'rekg';
    r.state = 'preview'; r.since = t; r.amp = 1; r.filter = false; r.editing = false; r.field = 0; this.rekgBuf = null;
  }

  /** Vorschau läuft lange genug und das EKG-Kabel liegt an → „Bereit für R-EKG“, [Start] aktiv */
  rekgReady(t: number): boolean {
    const r = this.s.rekg;
    return this.s.panel === 'rekg' && r.state === 'preview' && this.monitor.leadAvailable('II') && t - r.since >= 10_000;
  }
  /** grau dargestellte Softkeys der R-EKG-Ansicht */
  rekgKeyDisabled(label: string, t: number): boolean {
    const o = this.s.overlay;
    if (!o && label === 'Verbinden' && this.defibMode()) return this.comms.btLinks.some((l) => l.kind === 'cpr');
    if (o?.k === 'rekgList') return label === 'ECGmax'; // Option ECGmax nicht freigeschaltet
    if (o?.k === 'list' && o.id === 'webMsg') return (label === '◄' && o.idx <= 0) || (label === '►' && o.idx >= this.comms.webMessages.length - 1);
    if (o) return false;
    if (this.s.panel !== 'rekg') return false;
    if (label === 'Start') return !this.rekgReady(t);
    return label === 'ECGmax';
  }

  private softkeyRekg(label: string, t: number) {
    const s = this.s, r = s.rekg;
    if (r.state === 'preview') {
      const i = Device.REKG_AMPS.indexOf(r.amp);
      // geänderte Verstärkung startet die Vorschau erneut (GAN S. 120)
      if (label === 'Ampl+' && i > 0) { r.amp = Device.REKG_AMPS[i - 1]; r.since = t; this.rekgBuf = null; }
      if (label === 'Ampl-' && i < Device.REKG_AMPS.length - 1) { r.amp = Device.REKG_AMPS[i + 1]; r.since = t; this.rekgBuf = null; }
      if (label === 'Filter') r.filter = !r.filter;
      if (label === 'Abbr.') s.panel = null;
      if (label === 'Start') {
        if (!this.monitor.leadAvailable('II')) return this.msg(t, 'EKG-Kabel prüf.');
        if (!this.rekgReady(t)) return;
        // das in der Vorschau sichtbare EKG wird angehalten und gespeichert
        const twelve = this.monitor.leadAvailable('V1');
        r.frozenAt = t;
        r.nr = (this.einsatzInfo(0)?.rekgs.length ?? 0) + 1;
        this.rekgRecord(t / 1000);
        const b = this.rekgBuf!, len = 10 * Device.REKG_RATE, from = Math.max(0, b.data[0].length - len);
        this.rekgSnaps.set(`${this.einsaetze[0]?.id ?? ''}:${r.nr}`, { t0: b.t0 + from / Device.REKG_RATE, rate: Device.REKG_RATE, leads: Device.REKG_LEADS, data: b.data.map((a) => a.slice(from)),
          truth: { rhythm: this.physio.state.rhythm, pvcPerMin: this.physio.state.pvcPerMin, paced: this.physio.capture() } });
        this.log.add(t, 'rekg.start', { leads: twelve ? 12 : 6, filter: r.filter ? '0,05 - 40 Hz' : '0,05 - 150 Hz' });
        r.state = 'patient'; r.field = 0; r.editing = false;
      }
      return;
    }
    if (r.state === 'patient') {
      if (label === 'OK') {
        r.editing = false;
        r.state = 'measuring';
        this.log.add(t, 'rekg.patient', { nr: r.nr, sex: r.sex, age: r.age });
        this.later(t + 2_500, () => { if (s.panel === 'rekg' && r.state === 'measuring') r.state = 'done'; });
      }
      return;
    }
    if (r.state === 'done') {
      if (label === 'Drucken') this.print(t, 'R-EKG', this.rekgDetail(r.nr));
      if (label === 'Forts.') { r.state = 'preview'; r.since = t; this.rekgBuf = null; } // erneutes Schreiben eines Ruhe-EKG
      if (label === 'Abbr.') s.panel = null;
      if (label === 'Senden') { this.sendRekg = { nr: r.nr, einsatz: 0 }; this.openList('tmTarget', t); }
      if (label === 'Einst.') {
        // Format und Dauer des Ausdrucks (GAN S. 121): Druckereinstellungen R-EKG
        this.cfgBackup = this.cfg.snapshot();
        this.limitsBackup = JSON.parse(JSON.stringify(this.alarms.limits));
        s.overlay = { k: 'config', id: 'Drucker.Kurven', tab: 2, field: 0, editing: false, scroll: 0 };
      }
    }
  }

  /** Druckauftrag für R-EKG Nr. nr des laufenden Einsatzes */
  rekgDetail(nr: number, einsatz = 0): string {
    const e = this.einsaetze[einsatz];
    const r = this.einsatzInfo(einsatz)?.rekgs.find((x) => x.nr === nr);
    const fmt = r?.leads === 6 ? '12-Kanal, 2x6 (ohne V1-V6)' : '12-Kanal, 2x6';
    return `${einsatz ? 'Kopie · ' : ''}Einsatz ${e?.id ?? ''} · R-EKG ${nr} · ${fmt}, 50 mm/s`;
  }

  private softkeyNibd(label: string, t: number) {
    const s = this.s;
    const n = this.monitor.nibd;
    const ts = t / 1000;
    if (ts < n.lockUntil && label !== 'Schließen') return; // Softkeys nach Messung 5 s ausgegraut (GAN S. 148)
    switch (label) {
      case 'Modus': {
        const modes: NibdMode[] = ['Erw.', 'Kind', 'Neonat'];
        n.mode = modes[(modes.indexOf(n.mode) + 1) % 3];
        n.initial = NIBD_INITIAL[n.mode].def;
        return;
      }
      case 'Initial': this.nibdInitialEdit = !this.nibdInitialEdit; return;
      case 'Interv.': {
        if (!n.auto) return; // nur bei Intervallmessung bedienbar (ausgegraut, Foto Mattsee)
        const opts = [1, 2, 3, 5, 10, 15, 30, 60];
        n.intervalMin = opts[(opts.indexOf(n.intervalMin) + 1) % opts.length] ?? 5;
        return;
      }
      case 'Auto': this.monitor.nibdSetAuto(!n.auto); return;
      case 'Ansicht': s.nibdView = s.nibdView === 'big' ? 'trend' : 'big'; return;
      case 'Start': if (this.monitor.nibdStart(ts)) this.log.add(t, 'nibd.start'); return;
      case 'Stop': this.monitor.nibdStop(ts); this.log.add(t, 'nibd.stop'); return;
      case 'Schließen': s.panel = null; this.nibdInitialEdit = false; return;
    }
  }

  private softkeyDefi(label: string, t: number) {
    const s = this.s;
    const d = s.defi;
    switch (label) {
      case 'Metronom': return this.openSkList('Metronom', this.skCtxItems('Metronom').indexOf(s.metronome.mode), t);
      case 'Energie': d.energyByWheel = true; return;
      case 'Sync': {
        const autoAllowed = !!this.cfg.get('Defi.Einstellungen.autoSync');
        d.sync = d.sync === 'async' ? 'sync' : d.sync === 'sync' ? (autoAllowed ? 'auto' : 'async') : 'async';
        this.log.add(t, 'defi.sync', { mode: d.sync });
        return;
      }
      case '100': case '200':
        if (d.phase === 'ready') this.discharge(t, 'energyChange');
        d.energyIdx = idxOfEnergy(Number(label));
        d.energyByWheel = false; // per Softkey gewählt = bestätigt (Feld rot hinterlegt)
        this.log.add(t, 'defi.energy', { energyJ: this.energy() });
        return;
      case 'Abbr.': {
        // bricht Analyse/Laden/Schockbereitschaft ab. Nur im AED-Modus und nur, wenn wirklich etwas abgebrochen
        // wurde (oder der Zyklus schon läuft), startet der CPR-Zyklus neu (GAN S. 72) – sonst kein Tortendiagramm
        const was = d.phase;
        if (was !== 'idle') this.discharge(t, 'user');
        if (s.mode === 'aed' && (was !== 'idle' || d.cprTimerStart !== null)) d.cprTimerStart = t;
        return;
      }
      case 'CPR fort.':
        if (d.phase !== 'idle') this.discharge(t, 'user');
        d.cprTimerStart = t;
        d.reminderAt = null;
        return;
      case 'Verbinden':
        // Bluetooth zum corpuls cpr direkt aus dem Defi-Modus; nach bestehender Verbindung ausgegraut (GAN S. 222)
        if (this.comms.btLinks.some((l) => l.kind === 'cpr')) return;
        if (!this.btAvailable()) return this.msg(t, 'BT-Verbindung nicht möglich');
        return this.openList('btTarget', t);
    }
  }

  private softkeyPacer(label: string, t: number) {
    const p = this.s.pacer;
    switch (label) {
      case 'Intens.': p.adjust = 'intensity'; return;
      case 'Freq.': p.adjust = 'rate'; return;
      case 'Modus': p.modeMenu = true; return;
      case 'Zurück': p.modeMenu = false; return;
      case 'OK': p.modeMenu = false; this.s.focus = null; return;
      case 'FIX': p.mode = 'FIX'; p.modeMenu = false; this.updatePacing(t); return void this.log.add(t, 'pacer.mode', { mode: 'FIX' });
      case 'DEMAND':
        if (!this.monitor.leadAvailable('II')) { this.msg(t, 'Kein EKG-Kabel (Schrittm.)'); return; }
        p.mode = 'DEMAND'; p.modeMenu = false; this.updatePacing(t); return void this.log.add(t, 'pacer.mode', { mode: 'DEMAND' });
      case 'OVR': {
        // OVERDRIVE: Frequenz knapp unterhalb der Patientenfrequenz (GAN S. 91)
        const hf = this.monitor.measured.hf ?? 100;
        p.mode = 'OVERDRIVE';
        p.rate = Math.max(30, Math.floor((hf - 5) / 5) * 5);
        p.adjust = 'intensity';
        p.modeMenu = false;
        this.updatePacing(t);
        return void this.log.add(t, 'pacer.mode', { mode: 'OVERDRIVE', rate: p.rate });
      }
      case 'Pause': return this.prompt('pacerPause', 'Stimulation anhalten?', ['Ja', '', '', '', '', '', 'Nein']);
      case 'Fortsetzen': return this.prompt('pacerResume', 'Stimulation fortsetzen?', ['Ja', '', '', '', '', '', 'Nein']);
      case 'Aus': return this.prompt('pacerOff', 'Schrittmacher ausschalten?', ['Ja', '', '', '', '', '', 'Nein']);
    }
  }

  // ════════════════════ Defibrillation (rein virtuell) ════════════════════
  private startAnalysis(t: number) {
    const s = this.s;
    const d = s.defi;
    const padsProblem = this.monitor.padsProblem();
    if (padsProblem) { this.msg(t, padsProblem); return; }
    if (d.phase === 'ready' || d.phase === 'charging') this.discharge(t, 'reanalysis');
    d.phase = 'analysing';
    d.phaseSince = t;
    d.analysisResult = null;
    d.shockLocked = false;
    d.cprTimerStart = null; // Tortendiagramm steht während der Analyse; läuft nach „kein Schock“ bzw. erst nach dem Schock los
    this.log.add(t, 'aed.analysisStart');
    this.cue({ k: 'voice', text: 'Patienten nicht berühren. Herzrhythmus wird analysiert.' });
    this.msg(t, 'Patienten nicht berühren - Herzrhythmus wird analysiert');
  }

  private tickDefi(t: number) {
    const s = this.s;
    const d = s.defi;
    if (d.phase === 'analysing') {
      const el = t - d.phaseSince;
      if (el < 0) return;
      // Bewertung in Blöcken à 4 s (GAN Anhang H). Ergebnis aus dem Rhythmusmodell, nicht aus einer Signalanalyse.
      const shockable = this.physio.shockable() && !this.physio.state.cpr && !this.physio.state.motionArtifact;
      if (el >= 4000 && shockable && !this.chargingDuringAnalysis) {
        this.chargingDuringAnalysis = true;
        if (this.cfg.get('Defi.Einstellungen.chargeToneAed')) this.cue({ k: 'chargeStart', ms: TIMING.chargeMs.value });
        this.chargeStartedAt = t;
        this.log.add(t, 'defi.charge', { energyJ: this.energy() });
      }
      if (el >= 8000) {
        d.analysisResult = shockable ? 'shock' : 'noShock';
        d.resultAt = t;
        this.log.add(t, 'aed.result', { result: d.analysisResult });
        if (shockable) {
          // keine Ansage „Schock empfohlen“: bei schockbarem Rhythmus wird direkt geladen (Gerät Mattsee)
          d.phase = 'charging';
          d.phaseSince = this.chargeStartedAt ?? t;
          this.msg(t, 'Schock empfohlen');
        } else {
          this.cue({ k: 'voice', text: 'Kein Schock empfohlen.' });
          this.cue({ k: 'voice', text: 'HLW durchführen.' }); // GAN Meldungstabelle; Ansage aus der Aufnahme
          d.phase = 'idle';
          d.shockLocked = true;
          d.cprTimerStart = t;
          this.msg(t, 'Kein Schock empfohlen');
        }
        this.chargingDuringAnalysis = false;
        this.chargeStartedAt = null;
      }
      return;
    }
    if (d.phase === 'charging' && t - d.phaseSince >= TIMING.chargeMs.value) {
      d.phase = 'ready';
      d.phaseSince = t;
      this.cue({ k: 'ready' });
      if (s.mode === 'aed') this.msg(t, 'Schock abgeben'); // keine Sprachansage: gibt es in der Aufnahme des Geräts nicht
      else this.msg(t, 'Bereit zum Schock');
      this.log.add(t, 'defi.ready', { energyJ: this.energy() });
    } else if (d.phase === 'ready' && t - d.phaseSince >= TIMING.readyHoldMs.value) {
      this.discharge(t, 'timeout');
    }
    // synchronisierter Schock wartet auf die nächste R-Zacke (Auto Sync: max. 1 s, GAN S. 78)
    if (d.syncArmedAt !== null) {
      const b = this.physio.lastQrs(t / 1000);
      if (b && b.t * 1000 >= d.syncArmedAt) return this.deliverShock(t, true);
      if (d.sync === 'auto' && t - d.syncArmedAt > 1000) return this.deliverShock(t, false);
    }
    // Erinnerung Rhythmuskontrolle (Option „Erinnerung Man.“, GAN S. 80)
    const cycleMs = String(this.cfg.get('Defi.CPR.interval')) === '3 min' ? 180_000 : 120_000;
    if (s.mode === 'manual' && d.reminderAt !== null && t >= d.reminderAt) {
      d.reminderAt = null;
      this.msg(t, 'Rhythmuskontrolle durchführen');
      this.cue({ k: 'voice', text: 'Rhythmuskontrolle durchführen.' });
    }
    // „Drücke Analyse-Taste“ genau einmal je abgelaufenem CPR-Zyklus (nicht je Tick)
    if (s.mode === 'aed' && d.cprTimerStart !== null && d.phase === 'idle' && t - d.cprTimerStart >= cycleMs && this.analysePromptFor !== d.cprTimerStart) {
      this.analysePromptFor = d.cprTimerStart;
      this.cue({ k: 'voice', text: 'Drücke Analyse-Taste.' });
      this.msg(t, 'Drücke Analyse-Taste');
    }
  }
  private chargingDuringAnalysis = false;
  private chargeStartedAt: number | null = null;
  /** CPR-Zyklus (cprTimerStart), für den „Drücke Analyse-Taste“ schon angesagt wurde */
  private analysePromptFor: number | null = null;
  /** lädt gerade (auch Vorladen während der AED-Analyse) – für den Hochladeton */
  isCharging() {
    return this.s.defi.phase === 'charging' || (this.s.defi.phase === 'analysing' && this.chargingDuringAnalysis);
  }
  /** Ladefortschritt 0…1 für den Ladebalken – läuft ab Ladebeginn, auch beim Vorladen während der AED-Analyse */
  chargeProgress(t: number) {
    const d = this.s.defi;
    if (d.phase === 'ready') return 1;
    const since = d.phase === 'charging' ? d.phaseSince : d.phase === 'analysing' && this.chargingDuringAnalysis ? this.chargeStartedAt : null;
    return since === null ? 0 : Math.max(0, Math.min(1, (t - since) / TIMING.chargeMs.value));
  }

  private charge(t: number) {
    const d = this.s.defi;
    if (d.phase !== 'idle') return;
    const padsProblem = this.monitor.padsProblem();
    if (padsProblem) return this.msg(t, padsProblem);
    d.phase = 'charging';
    d.phaseSince = t;
    // Tortendiagramm startet erst mit dem Schock (deliverShock), nicht schon beim Laden
    this.msg(t, 'Defibrillator wird geladen');
    if (this.cfg.get('Defi.Einstellungen.chargeToneMan')) this.cue({ k: 'chargeStart', ms: TIMING.chargeMs.value });
    this.log.add(t, 'defi.charge', { energyJ: this.energy() });
  }

  private shockPressed(t: number) {
    const s = this.s;
    const d = s.defi;
    if ((s.mode !== 'manual' && s.mode !== 'aed') || d.phase !== 'ready') return;
    if (s.mode === 'aed' && d.shockLocked) return;
    // Bei Paddles sind die Tasten an der Monitoreinheit gesperrt (GAN S. 76)
    if (this.monitor.sensors.pads === 'paddles') return this.msg(t, 'Schock über Paddle-Tasten auslösen');
    if (s.mode === 'manual' && d.sync !== 'async') {
      // SYNC ohne QRS: keine Abgabe (GAN S. 78)
      if (d.sync === 'sync' && !this.physio.lastQrs(t / 1000)) return this.msg(t, 'Keine QRS-Komplexe');
      d.syncArmedAt = t;
      return;
    }
    this.deliverShock(t, false);
  }

  private deliverShock(t: number, synced: boolean) {
    const s = this.s;
    const d = s.defi;
    d.syncArmedAt = null;
    d.phase = 'idle';
    d.shocks += 1;
    d.lastShockAt = t;
    d.cprTimerStart = t;
    this.cue({ k: 'shock' });
    if (s.mode === 'aed') {
      this.msg(t, 'Schock abgegeben - HLW'); // GAN Meldungstabelle
      this.cue({ k: 'voice', text: 'HLW durchführen.' });
    } else this.msg(t, 'Schock abgegeben');
    this.log.add(t, 'defi.shock', { energyJ: this.energy(), n: d.shocks, synced, mode: s.mode, simulated: true });
    if (this.cfg.get('Defi.Einstellungen.shockPrint')) this.print(t, 'Schockprotokoll', `${this.energy()} J · Schock ${d.shocks} · ${synced ? 'SYNC' : 'ASYNC'}`);
    if (s.mode === 'manual' && this.cfg.get('Defi.Einstellungen.reminder')) {
      d.reminderAt = t + (String(this.cfg.get('Defi.CPR.interval')) === '3 min' ? 180_000 : 120_000);
    }
    if (this.shockOutcome) {
      this.physio.set({ rhythm: this.shockOutcome.rhythm, pulse: this.shockOutcome.pulse }, t / 1000);
      this.log.add(t, 'scenario.shockOutcome', { ...this.shockOutcome });
    }
  }

  private discharge(t: number, reason: string) {
    const d = this.s.defi;
    const was = d.phase;
    d.phase = 'idle';
    d.syncArmedAt = null;
    this.chargingDuringAnalysis = false;
    if (was === 'ready' || was === 'charging') {
      this.log.add(t, 'defi.internalDischarge', { reason });
      // Schock verfallen (30 s nicht ausgelöst): Reanimation geht weiter, CPR-Zyklus läuft los
      if (reason === 'timeout') d.cprTimerStart = t;
      if (reason === 'timeout' || reason === 'user') this.msg(t, 'Schock abgebrochen');
      if (this.s.mode === 'manual' && this.cfg.get('Defi.Einstellungen.reminder')) d.reminderAt = t + 120_000;
    }
  }

  // ════════════════════ Schrittmacher ════════════════════
  private updatePacing(t: number) {
    const p = this.s.pacer;
    const active = this.s.power !== 'off' && p.on && !p.paused && this.monitor.sensors.pads === 'corpatch' && this.monitor.padsOn();
    // DEMAND ohne gültiges EKG: Stimulation stoppt, Abfrage FIX (GAN S. 88)
    if (active && p.mode === 'DEMAND' && p.intensityMa > 0 && !this.monitor.leadAvailable('II')) {
      if (this.s.overlay?.k !== 'prompt') this.prompt('pacerFix', 'In Schrittmacher-Modus FIX wechseln?', ['Ja', '', '', '', '', '', 'Nein'], t + TIMING.pacerFixPromptTimeoutMs.value);
      this.physio.setPacing({ active: false, rate: p.rate, ma: 0, demand: true }, t / 1000);
      return;
    }
    this.physio.setPacing({ active, rate: p.rate, ma: p.intensityMa, demand: p.mode === 'DEMAND' }, t / 1000);
  }
  private tickPacer(t: number) {
    const p = this.s.pacer;
    if (!p.on) return;
    // Schrittmacher schaltet ab, wenn die Elektroden entfernt werden (GAN S. 87)
    if ((this.monitor.sensors.pads !== 'corpatch' || !this.monitor.padsOn()) && p.intensityMa > 0) {
      this.s.pacer = { ...p, ...PACER.defaults.value, on: this.s.mode === 'pacer' };
      this.updatePacing(t);
      this.msg(t, 'Schrittm.-Stromkreis offen');
    }
  }
  /** Stimuliert der Schrittmacher gerade? (für „STIM“ blinkend/stehend) */
  stimulating(t: number) {
    return this.physio.spikesBetween(t / 1000 - 1.6, t / 1000 + 0.01).length > 0;
  }

  // ════════════════════ Metronom (GAN S. 93–94) ════════════════════
  setMetronome(m: MetronomeMode, t: number) {
    this.s.metronome.mode = m;
    this.s.metronome.startedAt = t;
    this.s.metronome.lastIdx = -1;
    this.log.add(t, 'metronome', { mode: m });
  }
  /** Zeitplan einer Periode: Liste von [Zeit ms, Tonart] */
  metronomeSchedule(): { period: number; ticks: [number, 'comp' | 'compHigh' | 'ventIn' | 'ventOut'][] } {
    const m = this.s.metronome.mode;
    const child = m.startsWith('Kind');
    const rate = Number(this.cfg.get(child ? 'Defi.CPR.compChild' : 'Defi.CPR.compAdult')) || 100;
    const iv = 60_000 / rate;
    const ticks: [number, 'comp' | 'compHigh' | 'ventIn' | 'ventOut'][] = [];
    if (m.endsWith('kont.')) {
      // kontinuierlich: Kompressionen + Beatmung alle 6 s (ANNAHME, 10/min)
      const n = Math.round(6000 / iv);
      for (let i = 0; i < n; i++) ticks.push([i * iv, 'comp']);
      ticks.push([0, 'ventIn']);
      ticks.push([1000, 'ventOut']);
      return { period: n * iv, ticks };
    }
    const comps = m.includes('15:2') ? 15 : 30;
    for (let i = 0; i < comps; i++) ticks.push([i * iv, i >= comps - 5 ? 'compHigh' : 'comp']); // letzte 5 höher
    const ventS = Number(this.cfg.get(m.includes('15:2') ? 'Defi.CPR.vent15Child' : child ? 'Defi.CPR.vent30Child' : 'Defi.CPR.vent30Adult')) || 4;
    const vStart = comps * iv;
    const each = (ventS * 1000) / 2;
    for (let b = 0; b < 2; b++) {
      ticks.push([vStart + b * each, 'ventIn']);
      ticks.push([vStart + b * each + each * 0.5, 'ventOut']);
    }
    return { period: vStart + ventS * 1000, ticks };
  }
  private tickMetronome(t: number) {
    const m = this.s.metronome;
    if (m.mode === 'Aus' || !this.defibMode()) return;
    const { period, ticks } = this.metronomeSchedule();
    const el = (t - m.startedAt) % period;
    const cycle = Math.floor((t - m.startedAt) / period);
    ticks.forEach(([at, type], i) => {
      const id = cycle * 1000 + i;
      if (el >= at && el < at + 120 && id > m.lastIdx) {
        m.lastIdx = id;
        this.cue({ k: 'metro', type });
      }
    });
  }

  // ════════════════════ Drucker (virtuell) ════════════════════
  private printKey(t: number) {
    const p = this.s.printer;
    // Drucken bricht jeden laufenden Druckvorgang ab: Protokoll, R-EKG, Echtzeitausdruck (GAN S. 38)
    if (p.running || this.printerBusy) {
      p.running = false;
      this.log.add(t, 'print.stop', { reason: 'user' });
      return this.msg(t, 'Druckvorgang abgebrochen');
    }
    if (!p.paper) return this.msg(t, 'Papier prüfen');
    p.running = true;
    p.since = t;
    this.print(t, 'Echtzeitausdruck', String(this.cfg.get('Drucker.Kurven.speed')));
  }
  /** Echtzeitausdruck: automatisch beenden nach „AutoAus“ (Drucker - Kurven, GAN S. 162) */
  private tickPrinter(t: number) {
    const p = this.s.printer;
    if (!p.running) return;
    const sec = parseFloat(String(this.cfg.get('Drucker.Kurven.autoOff')));
    if (sec > 0 && t - p.since >= sec * 1000) {
      p.running = false;
      this.log.add(t, 'print.stop', { reason: 'autoOff' });
    }
  }
  print(t: number, kind: string, detail: string) {
    const p = this.s.printer;
    if (!p.paper) { this.msg(t, 'Papier prüfen'); return; }
    p.jobs.unshift({ t, kind, detail: `SIMULATION · ${detail}` });
    p.jobs = p.jobs.slice(0, 50);
    this.log.add(t, 'print', { kind, detail });
  }

  // ════════════════════ Datenmanagement, Telemetrie, Bluetooth (GAN Kap. 8, 9) ════════════════════
  comms = new Comms();
  /** Trend eines früheren Einsatzes (aus der Einsatz-Übersicht geöffnet); null = laufender Einsatz */
  trendView: TrendSample[] | null = null;
  /** Trenddaten der Anzeige: laufender Einsatz oder der in der Einsatz-Übersicht gewählte */
  trendData(): TrendSample[] { return this.trendView ?? this.monitor.trend; }
  private listBackup: string | null = null;
  /** zu sendendes R-EKG (Ziel wird im Telefonbuch gewählt) */
  private sendRekg: { nr: number; einsatz: number } | null = null;
  /** Rückkehr nach Schließen des Listenfensters (z. B. R-EKG-Übersicht) */
  private listReturn: Overlay | null = null;

  /** Ansichten des aktuellen Modus (Defi-/Schrittmacher-Ansichten nur in diesen Modi bearbeitbar, GAN S. 186) */
  private modeViews(): ViewDef[] {
    if (this.s.mode === 'monitor') return this.views;
    return [this.s.mode === 'pacer' ? this.viewPacer : this.viewDefi];
  }
  private btAvailable() { return !this.comms.offline && !!this.cfg.get('Bluetooth.Einstellungen.bt'); }
  /** Konfigurationslisten mit Schloss (Telefonbuch, Netzwerke, BT-Verbindungen): Änderungen nur BETREIBER */
  private listLocked(id: ListId) { return (id === 'tmBook' || id === 'tmNetworks' || id === 'btConns') && this.s.user !== 'BETREIBER'; }

  listRows(o: Extract<Overlay, { k: 'list' }>): ListRow[] {
    const c = this.comms;
    const phone = (p: { name: string; addr: string; type: string }): ListRow => ({ label: p.name, sub: p.addr, right: p.type });
    const bt = (b: BtEntry): ListRow => ({ label: b.name, sub: b.mac, right: 'BT', subRight: b.pin });
    switch (o.id) {
      case 'viewNames': return this.modeViews().map((v, i) => ({ label: `Ansicht ${i + 1}`, value: v.name }));
      case 'tmBook': return [...c.phonebook.map(phone), { label: 'Ziel hinzufügen', action: true }];
      case 'tmTarget': return [...c.phonebook.map(phone), { label: 'Manuelles Ziel', action: true }];
      case 'tmNetworks': return [...c.networks.map((n, i) => ({ label: `${i + 1}   ${n.name}`, sub: n.type, subRight: n.mode })), { label: 'Netzwerk hinzufügen', action: true }];
      case 'btTarget': return [...c.btDevices, ...c.scanFound].map(bt).concat([{ label: c.scanning ? 'Scan läuft...' : 'Manuelles Ziel', action: true, disabled: c.scanning }]);
      case 'btConns': return [...c.btDevices.map(bt), { label: 'Ziel hinzufügen', action: true, disabled: c.btDevices.length >= BT_MAX }];
      case 'btDisconnect': return c.btLinks.map(bt);
      case 'webMsg': return c.webMessages.map((m) => ({ label: `webMessage Nr. ${m.nr}`, value: m.text, right: hhmm(this.clockDate(m.t)) }));
      case 'patient': {
        const p = this.s.patient;
        const ethOn = !!this.cfg.get('Patient.Einstellungen.eth');
        return PATIENT_FIELDS.filter((f) => f.key !== 'ethnie' || ethOn).map((f) => {
          const v = (p as unknown as Record<string, string | number | null>)[f.key];
          const card = f.key === 'vnr' || f.key === 'kk' || f.key === 'karte';
          // Alter wird aus dem Geburtsdatum berechnet und ist dann nicht editierbar (GAN S. 198)
          const disabled = card || (f.key === 'age' && !!p.birth && ageFromBirth(p.birth, this.clockDate(this.nowMs)) !== null);
          const shown = v === null || v === undefined || v === '' ? '--' : `${v}${f.unit ? ` ${f.unit}` : ''}`;
          return { label: f.label, value: shown, disabled };
        });
      }
    }
  }
  /** Feld des Patientendatensatzes zur Zeile (Ethnie ggf. ausgeblendet) */
  private patientField(idx: number) {
    const ethOn = !!this.cfg.get('Patient.Einstellungen.eth');
    return PATIENT_FIELDS.filter((f) => f.key !== 'ethnie' || ethOn)[idx];
  }

  listKeys(o: Extract<Overlay, { k: 'list' }>): string[] {
    if (o.confirm) return ['', '', '', '', 'Ja', 'Nein', ''];
    if (o.edit) return ['', '', 'Leerz.', '←', '↑', '', 'Eingabe']; // Schulung SW 3.1, Folie „Ans. bearb.“
    switch (o.id) {
      case 'tmBook': case 'btConns': return ['', '', 'Löschen', '', 'Abbr.', 'OK', ''];
      case 'tmNetworks': return ['', 'Kopieren', 'Löschen', '', 'Abbr.', 'OK', ''];
      case 'btTarget': return ['Scan', '', '', '', 'Abbr.', 'OK', ''];
      case 'webMsg': return ['◄', '►', '', 'Drucken', 'Drucke alle', '', 'Schließen']; // GAN S. 225
      case 'patient': return ['', 'Einst.', '', '', 'Abbr.', 'OK', ''];
      default: return ['', '', '', '', 'Abbr.', 'OK', ''];
    }
  }

  private openList(id: ListId, t: number, idx = 0) {
    this.listBackup = JSON.stringify({ c: this.comms.snapshot(), p: this.s.patient, v: this.modeViews().map((v) => v.name) });
    this.s.overlay = { k: 'list', id, idx: Math.max(0, idx), editing: false, edit: null, confirm: null };
    if (id === 'webMsg') this.webOpen(Math.max(0, idx), t);
  }
  private listClose(ok: boolean, t: number) {
    const o = this.s.overlay;
    if (o?.k !== 'list') return;
    if (!ok && this.listBackup) {
      const b = JSON.parse(this.listBackup) as { c: string; p: PatientData; v: string[] };
      this.comms.restore(b.c);
      this.s.patient = b.p;
      this.modeViews().forEach((v, i) => { if (b.v[i] !== undefined) v.name = b.v[i]; });
    }
    if (ok && o.id === 'patient') this.applyPatient(t);
    if (ok) this.log.add(t, 'list.ok', { list: o.id });
    this.listBackup = null;
    this.s.overlay = this.listReturn;
    this.listReturn = null;
  }

  private listRotate(o: Extract<Overlay, { k: 'list' }>, delta: number) {
    if (o.confirm) return;
    if (o.edit) return textRotate(o.edit, delta);
    if (o.editing && o.id === 'patient') {
      const f = this.patientField(o.idx);
      const p = this.s.patient as unknown as Record<string, string | number | null>;
      if (f.kind === 'enum') { const opts = f.options!; p[f.key] = opts[Math.max(0, Math.min(opts.length - 1, opts.indexOf(String(p[f.key])) + delta))]; }
      if (f.kind === 'num') {
        const [lo, hi] = f.range!;
        const cur = p[f.key] as number | null;
        // Startwert: typischer Erwachsener (ANNAHME)
        const start = f.key === 'weight' ? 75 : f.key === 'height' ? 175 : 50;
        p[f.key] = cur === null ? start : Math.max(lo, Math.min(hi, cur + delta));
      }
      return;
    }
    const n = this.listRows(o).length;
    o.idx = Math.max(0, Math.min(Math.max(0, n - 1), o.idx + delta));
    if (o.id === 'webMsg') this.webOpen(o.idx, this.nowMs);
  }

  private listPress(o: Extract<Overlay, { k: 'list' }>, t: number) {
    if (o.confirm) return;
    if (o.edit) return textInsert(o.edit, textChar(o.edit));
    if (o.editing) { o.editing = false; return; }
    const rows = this.listRows(o);
    const row = rows[o.idx];
    if (!row) return;
    if (row.disabled) return;
    const c = this.comms;
    switch (o.id) {
      case 'viewNames': o.edit = textEdit(row.value ?? '', 13); return; // ca. 13 Buchstaben (GAN S. 186)
      case 'tmBook': case 'tmNetworks': case 'btConns': {
        if (this.listLocked(o.id)) return this.msg(t, 'Nur für Anwender BETREIBER');
        if (row.action) {
          if (o.id === 'tmBook') c.phonebook.push({ name: '', addr: '', type: 'FAX-S' });
          if (o.id === 'tmNetworks') c.networks.push({ name: '', type: 'WLAN', mode: 'DHCP' });
          if (o.id === 'btConns') c.btDevices.push({ name: '', mac: '--', pin: '0000', kind: 'input' });
          o.edit = textEdit('', 20);
          return;
        }
        const cur = o.id === 'tmBook' ? c.phonebook[o.idx].name : o.id === 'tmNetworks' ? c.networks[o.idx].name : c.btDevices[o.idx].name;
        o.edit = textEdit(cur, 20);
        return;
      }
      case 'tmTarget':
        if (row.action) { o.edit = textEdit('', 30); return; } // Manuelles Ziel: Nummer/Adresse eingeben (GAN S. 218)
        return this.sendTo(c.phonebook[o.idx].name, t);
      case 'btTarget':
        if (row.action) { o.edit = textEdit('', 20); return; } // Manuelles Ziel: Name des Geräts (GAN S. 224)
        this.listClose(true, t);
        return this.btConnect([...c.btDevices, ...c.scanFound][o.idx], t);
      case 'btDisconnect':
        this.listClose(true, t);
        return this.btDisconnect(c.btLinks[o.idx], t);
      case 'webMsg': return this.webOpen(o.idx, t);
      case 'patient': {
        const f = this.patientField(o.idx);
        if (f.kind === 'text') o.edit = textEdit(String((this.s.patient as unknown as Record<string, string>)[f.key] ?? ''), f.max ?? 20);
        else o.editing = true;
        return;
      }
    }
  }

  /** [Eingabe]: Text übernehmen */
  private listEnter(o: Extract<Overlay, { k: 'list' }>, t: number) {
    const e = o.edit!;
    const v = e.value.trim();
    o.edit = null;
    const c = this.comms;
    switch (o.id) {
      case 'viewNames': if (v) this.modeViews()[o.idx].name = v; return;
      case 'tmBook': if (v) c.phonebook[o.idx].name = v; else if (!c.phonebook[o.idx].name) c.phonebook.splice(o.idx, 1); return;
      case 'tmNetworks': if (v) c.networks[o.idx].name = v; else if (!c.networks[o.idx].name) c.networks.splice(o.idx, 1); return;
      case 'btConns': if (v) c.btDevices[o.idx].name = v; else if (!c.btDevices[o.idx].name) c.btDevices.splice(o.idx, 1); return;
      case 'tmTarget': if (v) this.sendTo(v, t); return;
      case 'btTarget':
        if (!v) return;
        this.listClose(true, t);
        return this.btConnect({ name: v, mac: '--', pin: '0000', kind: /cpr/i.test(v) ? 'cpr' : 'input' }, t);
      case 'patient': {
        const f = this.patientField(o.idx);
        (this.s.patient as unknown as Record<string, string>)[f.key] = v;
        return;
      }
    }
  }

  private listSoftkey(o: Extract<Overlay, { k: 'list' }>, label: string, t: number) {
    const c = this.comms;
    if (o.confirm) {
      if (label === 'Ja') {
        const arr = o.id === 'tmBook' ? c.phonebook : o.id === 'tmNetworks' ? c.networks : c.btDevices;
        if (o.confirm === 'delete') { arr.splice(o.idx, 1); o.idx = Math.min(o.idx, Math.max(0, this.listRows(o).length - 1)); } // folgender Eintrag markiert (GAN S. 223)
        else if (o.id === 'tmNetworks') c.networks.splice(o.idx + 1, 0, { ...c.networks[o.idx], name: `${c.networks[o.idx].name} (2)` });
      }
      o.confirm = null;
      return;
    }
    if (o.edit) {
      const e = o.edit;
      if (label === 'Leerz.') textInsert(e, ' ');
      if (label === '←') e.value = e.value.slice(0, -1);
      if (label === '↑') e.caps = !e.caps;
      if (label === 'Eingabe') this.listEnter(o, t);
      return;
    }
    const row = this.listRows(o)[o.idx];
    switch (label) {
      case 'OK':
        if (o.id === 'tmTarget' || o.id === 'btTarget' || o.id === 'btDisconnect') return this.listPress(o, t);
        return this.listClose(true, t);
      case 'Abbr.': case 'Schließen': return this.listClose(label === 'Schließen', t);
      case 'Löschen': case 'Kopieren':
        if (this.listLocked(o.id)) return this.msg(t, 'Nur für Anwender BETREIBER');
        if (!row || row.action) return;
        o.confirm = label === 'Löschen' ? 'delete' : 'copy';
        return;
      case 'Scan':
        if (c.scanning) return;
        c.scanning = true;
        this.msg(t, 'Scan läuft...');
        this.later(t + COMMS_TIMING.btScanMs, () => {
          c.scanning = false;
          // ohne Gegenstelle in Reichweite findet der Scan nichts: „Scan fehlgeschlagen“ (GAN Tab. 11-2)
          c.scanFound = c.btRange ? BT_SCAN_FOUND.filter((f) => !c.btDevices.some((d) => d.mac === f.mac)) : [];
          if (!c.btRange) this.msg(this.nowMs, 'Scan fehlgeschlagen');
        });
        return;
      case '◄': if (o.idx > 0) { o.idx--; this.webOpen(o.idx, t); } return;
      case '►': if (o.idx < c.webMessages.length - 1) { o.idx++; this.webOpen(o.idx, t); } return;
      case 'Drucken': return this.webPrint([c.webMessages[o.idx]], t);
      case 'Drucke alle': return this.webPrint(c.webMessages, t);
      case 'Einst.':
        // Reiter „Einst.“: Patienteneinstellungen (BETREIBER, GAN S. 191)
        this.listClose(true, t);
        this.cfgBackup = this.cfg.snapshot();
        this.limitsBackup = JSON.parse(JSON.stringify(this.alarms.limits));
        this.s.overlay = { k: 'config', id: 'Patient.Einstellungen', tab: 0, field: 0, editing: false, scroll: 0 };
        return;
    }
  }

  /** Patientendaten übernehmen: Alter aus Geburtsdatum, Name in der Statuszeile, Geschlecht/Alter für das R-EKG */
  private applyPatient(t: number) {
    const s = this.s, p = s.patient;
    const a = p.birth ? ageFromBirth(p.birth, this.clockDate(t)) : null;
    if (a !== null) p.age = a;
    s.patientName = [p.nachname, p.vorname].filter(Boolean).join(', ') || p.id;
    if (p.sex !== '--') s.rekg.sex = p.sex === 'Männlich' ? 'männlich' : 'weiblich';
    if (p.age !== null) s.rekg.age = p.age;
    this.log.add(t, 'patient.data', { ...p });
  }
  patientLines(): string[] {
    const p = this.s.patient;
    const v = (x: string | number | null, unit = '') => (x === null || x === '' || x === '--' ? '--' : `${x}${unit}`);
    return [
      `Patient: ${v([p.nachname, p.vorname].filter(Boolean).join(', '))}`, `Patienten-ID: ${v(p.id)}`, `Fallnummer: ${v(p.fall)}`,
      `Geburtsdatum (Alter): ${v(p.birth)} (${v(p.age)})`, `Geschlecht: ${v(p.sex)}`, `Gewicht: ${v(p.weight, ' kg')}   Grösse: ${v(p.height, ' cm')}`,
      `Adresse: ${v(p.address)}`, `Ort: ${v(p.city)}`,
    ];
  }

  // ─── Telemetrie ───
  private tmConnect(t: number) {
    const c = this.comms;
    if (c.offline) { c.tm = 'failed'; return this.msg(t, 'Offline-Modus aktiv'); }
    if (!this.cfg.get('Telemetrie.Einstellungen.gsm') && !this.cfg.get('Telemetrie.Einstellungen.wlan')) { c.tm = 'failed'; return; }
    if (c.tm === 'connected' || c.tm === 'connecting') return;
    // während des Aufbaus blinkt das Symbol „Funknetz-Verbindung“ (GAN S. 219)
    c.tm = 'connecting';
    this.log.add(t, 'telemetry.connecting');
    this.later(t + COMMS_TIMING.tmConnectMs, () => {
      if (c.tm !== 'connecting') return;
      if (!c.network) {
        // Server nicht gefunden (kein Funknetz): Symbol „Verbindung fehlgeschlagen“, Systemalarm (Tab. 11-1)
        c.tm = 'failed';
        c.raise('Fehler Server-Verbindung', 'Fehler Server-Verb.', 'low');
        this.log.add(this.nowMs, 'telemetry.failed');
        return;
      }
      c.tm = 'connected';
      this.log.add(this.nowMs, 'telemetry.connected');
    });
  }
  private tmDisconnect(t: number) {
    const c = this.comms;
    if (c.tm !== 'connected' && c.tm !== 'connecting') return this.msg(t, 'Keine Verbindung');
    c.tm = 'disconnected'; // Symbol „vom Anwender getrennt“ (GAN Anhang A)
    this.log.add(t, 'telemetry.disconnect');
  }
  private toggleOffline(t: number) {
    const c = this.comms;
    c.offline = !c.offline;
    if (c.offline) {
      // alle externen Verbindungen auf einmal getrennt (GAN 9.6)
      c.tm = 'none'; c.bt = 'none'; c.btLinks = []; c.btPending = null; c.discoverableUntil = 0;
      if (c.rekgTx?.state === 'running') c.rekgTx = { ...c.rekgTx, state: 'fail' };
    }
    this.log.add(t, 'offline', { on: c.offline });
    this.msg(t, c.offline ? 'Offline-Modus aktiviert' : 'Offline-Modus deaktiviert');
  }
  /** R-EKG an einen Empfänger senden (GAN 9.4.2) */
  private sendTo(target: string, t: number) {
    const c = this.comms;
    const r = this.sendRekg;
    this.listClose(true, t);
    if (!r) return;
    this.sendRekg = null;
    if (c.offline || (!this.cfg.get('Telemetrie.Einstellungen.gsm') && !this.cfg.get('Telemetrie.Einstellungen.wlan'))) return this.rekgFail(r.nr, target, t);
    if (c.tm !== 'connected') this.tmConnect(t);
    c.rekgTx = { state: 'running', target, nr: r.nr, since: t };
    this.log.add(t, 'rekg.send', { nr: r.nr, target });
    this.later(t + COMMS_TIMING.rekgSendMs, () => {
      if (c.rekgTx?.state !== 'running') return;
      // Abriss der Funkverbindung bzw. kein Netz: „Fehler R-EKG-Übertragung“ (GAN 9.4.2)
      if (!c.network || c.tm !== 'connected') return this.rekgFail(r.nr, target, this.nowMs);
      c.rekgTx = { ...c.rekgTx, state: 'ok', since: this.nowMs };
      this.log.add(this.nowMs, 'rekg.sent', { nr: r.nr, target });
    });
  }
  /** R-EKG-Übertragung fehlgeschlagen: Symbol mit Kreuz, Alarmmeldung „Fehler R-EKG-Übertragung“ (Systemalarm, niedrige
   *  Priorität, Tab. 11-1) */
  private rekgFail(nr: number, target: string, t: number) {
    const c = this.comms;
    c.rekgTx = { state: 'fail', target, nr, since: t };
    c.raise('Fehler R-EKG-Übertragung', 'Fehler R-EKG-Übertr.', 'low');
    this.log.add(t, 'rekg.sendFail', { nr, target });
    this.msg(t, 'Fehler R-EKG-Übertragung');
  }
  /** Instruktor: Funknetz bzw. Bluetooth-Reichweite ändern. Ein Abriss trennt bestehende Verbindungen (GAN 9.4.2, 9.5). */
  setLinks(p: { network?: boolean; btRange?: boolean }, t: number) {
    const c = this.comms;
    if (p.network !== undefined && p.network !== c.network) {
      c.network = p.network;
      this.log.add(t, 'comms.network', { on: c.network });
      if (!c.network && this.s.power === 'on') {
        if (c.rekgTx?.state === 'running') this.rekgFail(c.rekgTx.nr, c.rekgTx.target, t);
        if (c.tm === 'connected' || c.tm === 'connecting') {
          c.tm = 'failed';
          c.raise('Fehler Server-Verbindung', 'Fehler Server-Verb.', 'low');
          this.log.add(t, 'telemetry.failed');
        }
      }
    }
    if (p.btRange !== undefined && p.btRange !== c.btRange) {
      c.btRange = p.btRange;
      this.log.add(t, 'comms.btRange', { on: c.btRange });
      if (!c.btRange && this.s.power === 'on' && c.btLinks.length) {
        for (const l of c.btLinks) this.log.add(t, 'bt.lost', { device: l.name });
        c.btLinks = [];
        c.bt = 'failed';
        this.msg(t, 'BT-Verbindung fehlgeschlagen');
      }
    }
  }
  /** Einsatz-Upload (GAN 9.4.3): Einsätze nacheinander hochladen, Protokoll drucken, Gerät ausschalten */
  private startUpload(t: number) {
    const c = this.comms;
    if (c.offline || !c.network) { this.log.add(t, 'upload.abort'); return this.msg(t, 'Einsatz-Upload abgebrochen'); }
    const n = Math.max(1, this.einsaetze.length);
    const ids = this.einsaetze.map((e) => e.id);
    this.log.add(t, 'upload.start', { n });
    const step = (i: number, at: number) => {
      c.upload = { i, n };
      this.s.overlay = { k: 'info', title: 'Einsatz-Upload', lines: [[`Einsatz ${i} von ${n}`, 'wird hochgeladen']] };
      this.msg(at, `Einsatz ${i} von ${n} wird hochgeladen`);
      this.later(at + COMMS_TIMING.uploadPerEinsatzMs, () => {
        if (this.s.power !== 'on' || !c.upload) return;
        if (c.offline || !c.network) { c.upload = null; this.s.overlay = null; this.log.add(this.nowMs, 'upload.abort'); return this.msg(this.nowMs, 'Einsatz-Upload abgebrochen'); }
        if (i < n) return step(i + 1, this.nowMs);
        c.upload = null;
        this.s.overlay = null;
        this.log.add(this.nowMs, 'upload.done', { ids });
        this.msg(this.nowMs, 'Einsatz-Upload beendet');
        if (this.cfg.get('Telemetrie.Einstellungen.upPrint')) {
          const now = this.clockDate(this.nowMs);
          this.print(this.nowMs, 'Einsatz-Upload', [
            'PROTOKOLL EINSATZ-UPLOAD', `${now.toLocaleDateString('de-DE')} ${now.toLocaleTimeString('de-DE')}`,
            `FTP-Server: ${this.cfg.get('Telemetrie.Einstellungen.upSrv')}`, `TCP-Port: ${this.cfg.get('Telemetrie.Einstellungen.upTcp')}`,
            `Benutzer: ${this.cfg.get('Telemetrie.Einstellungen.upUser')}`, `FTP-Pfad: ${this.cfg.get('Telemetrie.Einstellungen.upPath')}`,
            `Erneut verbinden: ${this.cfg.get('Telemetrie.Einstellungen.upRetry')}`, 'Status: erfolgreich', 'Einsätze:', ...ids.map((x) => `  ${x}`),
          ].join('\n'));
        }
        // Gerät schaltet sich aus, sobald der Ausdruck fertig ist; hochgeladene Einsätze werden gelöscht (GAN S. 219)
        const off = () => {
          if (this.s.power !== 'on') return;
          if (this.printerBusy && this.nowMs - at < 60_000) return this.later(this.nowMs + 500, off);
          this.powerOff(this.nowMs, 'upload');
          this.einsaetze = this.einsaetze.filter((e) => !ids.includes(e.id));
        };
        this.later(this.nowMs + 1500, off);
      });
    };
    step(1, t);
  }

  // ─── Bluetooth ───
  private btConnect(e: BtEntry | undefined, t: number) {
    const c = this.comms;
    if (!e) return;
    if (!this.btAvailable()) { c.bt = 'failed'; return this.msg(t, 'BT-Verbindung nicht möglich'); }
    if (c.btLinks.some((l) => l.name === e.name && l.mac === e.mac)) return this.msg(t, `BT verbunden: ${e.name}`);
    // nur ein corpuls cpr gleichzeitig (GAN S. 224)
    if (e.kind === 'cpr' && c.btLinks.some((l) => l.kind === 'cpr')) return this.msg(t, 'BT-Verbindung nicht möglich');
    c.bt = 'connecting';
    c.btPending = e;
    this.log.add(t, 'bt.connecting', { device: e.name });
    this.later(t + COMMS_TIMING.btConnectMs, () => {
      if (c.btPending !== e) return;
      c.btPending = null;
      if (!this.btAvailable() || !c.btRange) {
        // Gegenstelle nicht erreichbar: Meldung und Systemalarm „BT-Verbind. fehlgeschl.“ (mittlere Priorität, Tab. 11-1)
        c.bt = 'failed';
        c.raise('BT-Verbind. fehlgeschl.', 'BT-Verb. fehlg.', 'medium');
        this.log.add(this.nowMs, 'bt.failed', { device: e.name });
        return this.msg(this.nowMs, 'BT-Verbindung fehlgeschlagen');
      }
      c.btLinks.push(e);
      c.bt = 'connected';
      this.log.add(this.nowMs, 'bt.connected', { device: e.name });
      this.msg(this.nowMs, `BT verbunden: ${e.name}`);
    });
  }
  private btDisconnect(e: BtEntry | undefined, t: number) {
    const c = this.comms;
    if (!e) return;
    c.btLinks = c.btLinks.filter((l) => l !== e);
    c.bt = c.btLinks.length ? 'connected' : 'disconnected';
    this.log.add(t, 'bt.disconnect', { device: e.name });
    this.msg(t, `BT getrennt: ${e.name}`);
  }
  /** Bluetooth-Seite (Hauptmenü „Drucker“, Schulung SW 3.1): Einstellungen und gespeicherte Verbindungen – Inhalt ANNAHME */
  private btPageLines(): string[] {
    const c = this.comms;
    return [
      `Bluetooth: ${this.cfg.get('Bluetooth.Einstellungen.bt') && !c.offline ? 'aktiv' : 'inaktiv'}${c.offline ? ' (Offline-Modus)' : ''}`,
      `Geräte-PIN: ${this.cfg.get('Bluetooth.Einstellungen.pin')}`,
      `Verbunden: ${c.btLinks.map((l) => l.name).join(', ') || '--'}`,
      'Gespeicherte Verbindungen:',
      ...c.btDevices.map((d) => `  ${d.name}   ${d.mac}   PIN ${d.pin}`),
    ];
  }

  // ─── webMessage (GAN 9.7) ───
  /** Nachricht von corpuls.mission LIVE empfangen (Instruktor). false = keine Verbindung möglich (Offline-Modus) */
  receiveWebMessage(text: string, t: number): boolean {
    const c = this.comms;
    if (this.s.power !== 'on' || c.offline || !c.network) return false;
    const nr = (c.webMessages[c.webMessages.length - 1]?.nr ?? 0) + 1;
    c.webMessages.push({ nr, text, t, read: false, printed: false });
    this.log.add(t, 'webmessage.received', { nr, text });
    this.msg(t, `Neue webMessage Nr. ${nr} erhalten`);
    // Eingang (Bild 9-11): [Öffnen] sofort, sonst später über „Drucker“ ► „webMessage“
    if (!this.s.overlay) this.prompt('webMessage', `Neue webMessage Nr. ${nr} erhalten`, ['', '', '', 'Öffnen', '', '', 'Abbr.']);
    return true;
  }
  private webOpen(idx: number, t: number) {
    const m = this.comms.webMessages[idx];
    if (!m || m.read) return;
    m.read = true;
    this.log.add(t, 'webmessage.opened', { nr: m.nr });
    // Alarm niedriger Priorität erlischt mit dem Öffnen
    for (const h of this.alarms.history) if (h.key === `WEBMSG${m.nr}`) h.acknowledged = true;
  }
  private webPrint(list: (typeof this.comms.webMessages)[number][], t: number) {
    for (const m of list) {
      if (!m) continue;
      m.printed = true;
      this.log.add(t, 'webmessage.printed', { nr: m.nr });
      this.print(t, 'webMessage', `webMessage Nr. ${m.nr}   ${hhmm(this.clockDate(m.t))}\n${m.text}`);
    }
  }

  // ─── CPR-Auswertung (CPR summary) ───
  static emptyCprStats() { return { first: null as number | null, last: null as number | null, handsOnS: 0, compressions: 0, depthSum: 0, inDepth: 0, inRate: 0, pauses: [] as number[], pauseFrom: null as number | null, lastSample: null as number | null }; }
  private cprStats = Device.emptyCprStats();
  /** jede Sekunde: CPR-Feedback-Sensor misst Frequenz und Tiefe */
  private tickCprStats(t: number) {
    const st = this.cprStats;
    const ts = t / 1000;
    if (st.lastSample !== null && ts - st.lastSample < 1) return;
    const dt = st.lastSample === null ? 0 : Math.min(2, ts - st.lastSample);
    st.lastSample = ts;
    const rate = this.monitor.cprRate();
    if (rate !== null) {
      if (st.first === null) st.first = ts;
      if (st.pauseFrom !== null) { st.pauses.push(ts - st.pauseFrom); st.pauseFrom = null; }
      st.last = ts;
      st.handsOnS += dt;
      st.compressions += (rate * dt) / 60;
      const p = this.physio.state;
      const depth = p.cprDepthCm + (cprStrength(ts, p.cprRate) - 0.85) / 0.3;
      st.depthSum += depth * dt;
      if (depth >= 5 && depth <= 6) st.inDepth += dt;
      if (rate >= 100 && rate <= 120) st.inRate += dt;
    } else if (st.first !== null && st.pauseFrom === null) st.pauseFrom = ts;
  }
  /** Auswertung als Druckzeilen; null ohne CPR-Daten. Inhalt ANNAHME (GAN nennt nur „CPR-Auswertung“) */
  cprSummaryLines(t: number): string[] | null {
    const st = this.cprStats;
    if (st.first === null || st.last === null || st.handsOnS < 1) return null;
    const span = Math.max(1, (st.pauseFrom !== null ? t / 1000 : st.last) - st.first);
    const pct = (x: number) => `${Math.round((100 * x) / st.handsOnS)} %`;
    const mmss = (x: number) => `${Math.floor(x / 60)}:${String(Math.round(x % 60)).padStart(2, '0')}`;
    const pauses = [...st.pauses, ...(st.pauseFrom !== null ? [t / 1000 - st.pauseFrom] : [])];
    return [
      `Beginn: ${hhmm(this.clockDate(st.first * 1000))}   Ende: ${hhmm(this.clockDate(st.last * 1000))}`,
      `Dauer Reanimation: ${mmss(span)} min`,
      `Kompressionsanteil (CCF): ${Math.min(100, Math.round((100 * st.handsOnS) / span))} %`,
      `Kompressionen: ${Math.round(st.compressions)}`,
      `Mittlere Frequenz: ${Math.round((st.compressions * 60) / st.handsOnS)} /min   im Zielbereich 100-120: ${pct(st.inRate)}`,
      `Mittlere Tiefe: ${(st.depthSum / st.handsOnS).toFixed(1).replace('.', ',')} cm   im Zielbereich 5-6 cm: ${pct(st.inDepth)}`,
      `Pausen > 10 s: ${pauses.filter((x) => x > 10).length}   längste Pause: ${pauses.length ? Math.round(Math.max(...pauses)) : 0} s`,
    ];
  }

  // ════════════════════ Module ════════════════════
  setModules(m: Partial<DeviceState['modules']>, t: number) {
    const before = { ...this.s.modules };
    Object.assign(this.s.modules, m);
    // Verbindungswechsel während AED-Analyse bricht die Analyse ab (GAN S. 73)
    if (this.s.defi.phase === 'analysing' && (before.pbox !== this.s.modules.pbox || before.defi !== this.s.modules.defi)) {
      this.s.defi.phase = 'idle';
      this.msg(t, 'Analyse abgebrochen');
    }
    this.log.add(t, 'modules', { ...m });
  }

  /** Systemalarme der Module für die Anzeige (zusätzlich zur Alarm Engine) */
  moduleAlarms(): AlarmRecord[] {
    const out: AlarmRecord[] = [];
    const m = this.s.modules;
    const mk = (key: string, text: string, priority: AlarmRecord['priority'], short?: string): AlarmRecord => ({ key, text, short, priority, type: 'system', active: true, acknowledged: false, since: 0 });
    const cat = (id: 'PBOX' | 'DEFI' | 'AKKU' | 'PAPER') => mk(id, ALARM_CATALOG[id].long, ALARM_CATALOG[id].prio, ALARM_CATALOG[id].short);
    if (m.pbox === 'none') out.push(cat('PBOX'));
    if (m.defi === 'none') out.push(cat('DEFI'));
    // Ladestand < 20 % der Gesamtladung (GAN Tab. 11-1)
    if (Math.min(m.batt.mon, m.batt.pbox, m.batt.defi) < 20 && !m.mains) out.push(cat('AKKU'));
    if (!this.s.printer.paper) out.push(cat('PAPER'));
    if (this.s.mode !== 'monitor' && !this.monitor.padsOn()) out.push(mk('PADS', 'Therapieelektroden lose', 'high'));
    return out;
  }
}

/** 0–10 mA in 1-mA-Schritten (Annahme), darüber 5-mA-Schritte bis 150 mA (GAN S. 89). */
export function stepIntensity(mA: number, delta: number): number {
  const { lowMax, max, highStep } = PACER.intensity.value;
  const lowStep = PACER.intensityLowStepMa.value;
  let v = mA;
  for (let i = 0; i < Math.abs(delta); i++) {
    if (delta > 0) v = v < lowMax ? v + lowStep : Math.min(max, v + highStep);
    else v = v <= lowMax ? Math.max(0, v - lowStep) : v - highStep;
  }
  return v;
}
