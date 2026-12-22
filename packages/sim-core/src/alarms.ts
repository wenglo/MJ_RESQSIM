/**
 * Alarm Engine (Komponente F) – GAN Kap. 3.4, 7.3, 11.1, Tab. A-6 und A-12.
 */
import type { Measured, Sensors } from './monitor';

export type Priority = 'high' | 'medium' | 'low';
export type AlarmType = 'physio' | 'techPatient' | 'system';

export interface AlarmRecord {
  key: string;
  text: string;
  priority: Priority;
  type: AlarmType;
  /** Alarmbedingung aktuell erfüllt */
  active: boolean;
  acknowledged: boolean;
  since: number;
  /** Rote Schrift, nicht löschbar (bestimmte technische Alarme) */
  sticky?: boolean;
  /** Kurztext laut GAN Tab. 11-1 (zweite Zeile, für das kleine Display der Patientenbox) */
  short?: string;
}

/** Technische Alarme wörtlich aus GAN Tab. 11-1 (S. 245–260): Langtext (Monitoreinheit), Kurztext, Typ, Priorität.
 *  „[X]“ wird beim Auslösen ersetzt (Elektrode, Temperaturkanal). */
export interface AlarmDef { long: string; short: string; type: AlarmType; prio: Priority }
export const ALARM_CATALOG = {
  VTVF: { long: 'VT/VF möglich', short: 'VT/VF möglich', type: 'techPatient', prio: 'high' },
  APNOE: { long: 'CO2-Apnoe', short: 'CO2-Apnoe', type: 'techPatient', prio: 'high' },
  CO2SEN: { long: 'CO2-Sensor lose', short: 'CO2-Sen. lose', type: 'system', prio: 'high' },
  OXI: { long: 'Oxi-Sensor lose', short: 'Oxi-Sensor lose', type: 'techPatient', prio: 'medium' },
  OXIPERF: { long: 'Oxi: niedrige Perfusion', short: 'Oxi: niedr. Perf.', type: 'techPatient', prio: 'medium' },
  OXIINT: { long: 'Oxi: Interferenz', short: 'Oxi: Interferenz', type: 'system', prio: 'medium' },
  ELEKTR: { long: 'EKG-Elektr. [X] lose', short: 'Elektr. [X] lose', type: 'techPatient', prio: 'medium' },
  ELEKTRN: { long: 'EKG-Elektroden lose', short: 'EKG-Elektr. lose', type: 'techPatient', prio: 'medium' },
  ECG4: { long: 'EKG-Kabel lose (4-pol.)', short: '4-pol. Kabel lose', type: 'system', prio: 'medium' },
  ECG6: { long: 'EKG-Kabel lose (6-pol.)', short: '6-pol. Kabel lose', type: 'system', prio: 'medium' },
  TSEN: { long: 'T[X]-Sensor lose', short: 'T[X]-Sensor lose', type: 'techPatient', prio: 'medium' },
  CPRSEN: { long: 'CPR-Sensor lose', short: 'CPR-Sensor lose', type: 'system', prio: 'medium' },
  PACERECG: { long: 'Kein EKG-Kabel (Schrittm.)', short: 'Kein EKG-Kabel (Schrittm.)', type: 'system', prio: 'high' },
  NIBDSIG: { long: 'Kein NIBD-Signal', short: 'NIBD kein Signal', type: 'techPatient', prio: 'medium' },
  NIBDRANGE: { long: 'NIBD außerhalb Meßbereich', short: 'NIBD auß. Messb.', type: 'techPatient', prio: 'medium' },
  NIBDPUMP: { long: 'NIBD aufpumpen unmöglich', short: 'NIBD nicht aufgep.', type: 'system', prio: 'medium' },
  NIBDART: { long: 'NIBD-Signal gestört', short: 'NIBD-Signal gest.', type: 'techPatient', prio: 'medium' },
  NIBDWEAK: { long: 'NIBD-Signal schwach', short: 'NIBD schw. Signal', type: 'techPatient', prio: 'medium' },
  IBPSEN: { long: 'IBD-[X]-Sensor lose', short: '[X]-Sensor lose', type: 'techPatient', prio: 'medium' },
  IBPKAB: { long: 'IBD-[X]-Kabel lose', short: '[X]-Kabel lose', type: 'system', prio: 'medium' },
  IBPCAL: { long: 'IBD-Kalibrierfehler', short: 'IBD-Kalibr.-Fehler', type: 'system', prio: 'medium' },
  PBOX: { long: 'P-Box n.v.', short: 'P-Box n.v.', type: 'system', prio: 'high' },
  DEFI: { long: 'Defibrillator n.v.', short: 'Defibrillator n.v.', type: 'system', prio: 'high' },
  AKKU: { long: 'Ladestand niedrig', short: 'Ladestand niedr.', type: 'system', prio: 'high' },
  PAPER: { long: 'Papier prüfen', short: 'Papier prüfen', type: 'system', prio: 'medium' },
} as const satisfies Record<string, AlarmDef>;
export type AlarmId = keyof typeof ALARM_CATALOG;
/** NIBD-Fehler (Langtext, wie ihn die Messung meldet) → Katalogeintrag */
export const NIBD_ERROR_ALARM: Record<string, AlarmId> = {
  'Kein NIBD-Signal': 'NIBDSIG', 'NIBD außerhalb Meßbereich': 'NIBDRANGE', 'NIBD aufpumpen unmöglich': 'NIBDPUMP',
  'NIBD-Signal gestört': 'NIBDART', 'NIBD-Signal schwach': 'NIBDWEAK',
};

export interface Limit { low: number | null; high: number | null; on: boolean }
export type LimitKey = 'HF' | 'SpO2' | 'PP' | 'CO2' | 'AF' | 'NIBDsys' | 'NIBDdia' | 'T1' | 'T2' | IbpLimitKey;
export type IbpLimitKey = 'P1sys' | 'P1dia' | 'P2sys' | 'P2dia' | 'P3sys' | 'P3dia' | 'P4sys' | 'P4dia';

/** Alarmgrenzen: Konfiguration Gerät Mattsee (Fotos 2026-12); Werkseinstellung siehe GAN Tab. A-6 */
export const DEFAULT_LIMITS = (): Record<LimitKey, Limit> => ({
  HF: { low: 40, high: 140, on: true },
  SpO2: { low: 90, high: null, on: true },
  PP: { low: 40, high: 140, on: true },
  CO2: { low: 30, high: 50, on: true },
  AF: { low: 8, high: 30, on: true },
  NIBDsys: { low: 80, high: 200, on: true },
  NIBDdia: { low: 40, high: 100, on: true },
  T1: { low: 34, high: 39, on: true },
  T2: { low: 34, high: 39, on: true },
  // IBD: keine Gerätefotos – Werkseinstellung GAN Tab. A-6 (sys 80–180, dia 50–100 mmHg)
  ...(Object.fromEntries([1, 2, 3, 4].flatMap((n) => [[`P${n}sys`, { low: 80, high: 180, on: true }], [`P${n}dia`, { low: 50, high: 100, on: true }]])) as Record<IbpLimitKey, Limit>),
});

/** Prioritäten laut Alarmkatalog GAN Kap. 11.1 */
const PHYSIO: Record<LimitKey, { prio: Priority; fmt: (op: string, v: number) => string }> = {
  HF: { prio: 'high', fmt: (o, v) => `HF ${o} ${v}/min` },
  PP: { prio: 'high', fmt: (o, v) => `PP ${o} ${v}/min` },
  SpO2: { prio: 'medium', fmt: (o, v) => `SpO2 ${o} ${v} %` },
  CO2: { prio: 'medium', fmt: (o, v) => `CO2 ${o} ${v} mmHg` },
  AF: { prio: 'high', fmt: (o, v) => `AF ${o} ${v}/min` },
  NIBDsys: { prio: 'medium', fmt: (o, v) => `NIBD sys ${o} ${v} mmHg` },
  NIBDdia: { prio: 'medium', fmt: (o, v) => `NIBD dia ${o} ${v} mmHg` },
  T1: { prio: 'medium', fmt: (o, v) => `T1 ${o} ${v.toFixed(1).replace('.', ',')} °C` },
  T2: { prio: 'medium', fmt: (o, v) => `T2 ${o} ${v.toFixed(1).replace('.', ',')} °C` },
  // „P(X) < [ZAHL] mmHg“, hohe Priorität (GAN Tab. 11-1)
  ...(Object.fromEntries([1, 2, 3, 4].flatMap((n) => ['sys', 'dia'].map((k) => [`P${n}${k}`, { prio: 'high', fmt: (o: string, v: number) => `P${n} ${o} ${v} mmHg` }]))) as Record<IbpLimitKey, { prio: Priority; fmt: (op: string, v: number) => string }>),
};

/** Maximale Alarmverzögerung (GAN S. 309): 5 s physiologisch (EKG, SpO2, NIBD, CO2), 30 s Temperatur und Pi,
 *  30 s lose Elektroden; NIBD nach Abschluss der Messung höchstens 1,5 s (GAN Tab. A-36, S. 319 – erfüllt auch S. 309) */
/** Konfigurationswert „Alarm AUS“ (GAN Tab. 7-17) → Sekunden: „perm.“ = Infinity, „--“ = 0 (nicht konfiguriert) */
export function alarmOffSeconds(v: unknown): number {
  if (v === 'perm.') return Infinity;
  const n = parseInt(String(v ?? ''), 10);
  return Number.isFinite(n) && n > 0 ? n : 0;
}
/** apnea: ANNAHME – GAN nennt keine Zeit; übliche Kapnometer melden nach 20 s ohne Atemzug */
export const ALARM_DELAY_S = { physio: 5, nibd: 1.5, electrodes: 30, temperature: 30, perfusion: 30, apnea: 20 };

/** Akustik laut GAN Tab. A-12 */
export const ALARM_SOUND: Record<Priority | 'reminder', { pulses: number; ms: number; gapMs: number; freqs: number[]; repeatS: number | null }> = {
  high: { pulses: 10, ms: 105, gapMs: 28, freqs: [523, 659, 784, 1047], repeatS: 10 }, // Zeiten gemessen (Aufnahme Mattsee), Folge siehe audio.ts
  medium: { pulses: 3, ms: 190, gapMs: 185, freqs: [523, 659, 784], repeatS: 20 },
  low: { pulses: 2, ms: 190, gapMs: 250, freqs: [523, 659], repeatS: null },
  reminder: { pulses: 1, ms: 110, gapMs: 0, freqs: [3500], repeatS: 60 },
};
/** Drehrad-Alarmleuchte: Periode und Leuchtdauer je Blinkzyklus in ms.
 *  Rot und Gelb aus Videos des Geräts Mattsee (2026-12-09) gemessen; Blau wie Gelb (ANNAHME, Vorgabe Instruktor). */
export const ALARM_LED: Record<Priority, { color: string; periodMs: number; onMs: number }> = {
  high: { color: '#ff1010', periodMs: 520, onMs: 230 },
  medium: { color: '#ffd000', periodMs: 2500, onMs: 1030 },
  low: { color: '#30e0e0', periodMs: 2500, onMs: 1030 },
};

export interface AlarmInputs {
  t: number;
  measured: Measured;
  nibd: { sys: number; dia: number } | null;
  sensors: Sensors;
  defibMode: boolean;
  vtvf: boolean;
  apnea: boolean;
  /** IBD P1–P4 (nur kalibrierte Kanäle; „NON CAL“ löst keinen Alarm aus, GAN S. 151) */
  ibp?: ({ sys: number; dia: number } | null)[];
  /** Systemalarme der Module (P-Box, Defi, Akku, Papier, Therapieelektroden): laufen über die Engine, damit sie quittierbar sind */
  system?: { key: string; text: string; prio: Priority; short?: string }[];
  /** technische Zustände der Sensoren/Messungen (Monitor.techState) */
  tech?: TechState;
}

/** Technische Zustände, die zu Alarmen nach Tab. 11-1 führen */
export interface TechState {
  /** lose Elektroden des angeschlossenen EKG-Kabels (nur relevante: Extremität bzw. V bei 6-pol. Kabel) */
  electrodesOff: string[];
  /** Kabel/Sensor war angeschlossen und ist jetzt gelöst */
  oxiLost: boolean; co2Lost: boolean;
  ecg4Lost: boolean; ecg6Lost: boolean; cprLost: boolean; tempLost: (1 | 2)[];
  spo2LowPerf: boolean;
  spo2Interference: boolean;
  /** letzter NIBD-Fehler (Langtext) bis zur nächsten Messung */
  nibdError: string | null;
  /** Schrittmacher DEMAND stimuliert ohne gültiges EKG über das 4-pol. Kabel */
  pacerNoEcg: boolean;
  /** IBD-Kanäle, deren kalibrierter Transducer gelöst wurde */
  ibpLost: number[];
  /** IBD-Kanäle mit Kalibrierversuch ohne Kabel */
  ibpNoCable: number[];
  /** Nullkalibrierung fehlgeschlagen */
  ibpCalError: boolean;
}
export const NO_TECH: TechState = { oxiLost: false, co2Lost: false, electrodesOff: [], ecg4Lost: false, ecg6Lost: false, cprLost: false, tempLost: [], spo2LowPerf: false, spo2Interference: false, nibdError: null, pacerNoEcg: false, ibpLost: [], ibpNoCable: [], ibpCalError: false };

type Cond = { key: string; text: string; prio: Priority; type: AlarmType; delay: number; sticky?: boolean; short?: string };
/** Bedingung aus dem Katalog; `x` ersetzt „[X]“ */
export function catalogCond(id: AlarmId, delay: number, x = '', key: string = id): Cond {
  const d: AlarmDef = ALARM_CATALOG[id];
  return { key, text: d.long.replace('[X]', x), short: d.short.replace('[X]', x), prio: d.prio, type: d.type, delay };
}

const RANK: Record<Priority, number> = { high: 3, medium: 2, low: 1 };

export class AlarmEngine {
  limits = DEFAULT_LIMITS();
  vtvfAlarm = true;
  /** Alarmunterdrückung (Taste Alarm lang) bis Zeitpunkt; Infinity = permanent. Unterdrückt werden alle Alarme
   *  (Ton, Drehrad-Leuchte, Alarmmeldung, Alarmfarbe der Felder) – Vorgabe Instruktor; die Bedingungen werden
   *  weiter ausgewertet, nach Ablauf melden sich noch bestehende Alarme sofort. */
  suppressedUntil = 0;
  /** Zeitpunkt der letzten Auswertung (s), für Abfragen ohne Zeitangabe */
  private now = 0;
  /** Dauer der Alarmunterdrückung in s (Infinity = perm., 0 = nicht konfiguriert) */
  suppressS = 120;
  history: AlarmRecord[] = [];
  private pending = new Map<string, number>();
  onRaise?: (a: AlarmRecord) => void;

  /** Zustand wie beim ersten Hochfahren (Grenzen, Unterdrückung, Historie) */
  reset() {
    this.limits = DEFAULT_LIMITS();
    this.vtvfAlarm = true;
    this.suppressedUntil = 0;
    this.suppressS = 120;
    this.now = 0;
    this.history = [];
    this.pending.clear();
  }

  /** Alarmierung eines Parameters ein/aus. Beim Ausschalten werden die zugehörigen aktiven Alarme automatisch
   *  bestätigt (GAN S. 28). */
  setParamAlarm(keys: LimitKey[], on: boolean) {
    for (const k of keys) {
      this.limits[k].on = on;
      if (!on) for (const h of this.history) if (h.key === `${k}<` || h.key === `${k}>`) h.acknowledged = true;
    }
  }

  suppressed(t: number) {
    return t < this.suppressedUntil;
  }

  /** Alarmunterdrückung zum Zeitpunkt der letzten Auswertung */
  get muted() {
    return this.suppressed(this.now);
  }

  /** Taste Alarm lang (GAN Kap. 7.4.6): ohne konfigurierte Dauer (suppressS 0) keine Unterdrückung */
  toggleSuppress(t: number) {
    this.now = Math.max(this.now, t);
    this.suppressedUntil = this.suppressed(t) || this.suppressS <= 0 ? 0 : t + this.suppressS;
  }

  /** Bedingungen auswerten. */
  evaluate(i: AlarmInputs) {
    const conds: Cond[] = [];
    const m = i.measured;
    // Im Defibrillationsmodus keine physiologischen Alarme (GAN S. 30)
    if (!i.defibMode) {
      const delayOf = (k: LimitKey) => (k.startsWith('T') ? ALARM_DELAY_S.temperature : k.startsWith('NIBD') ? ALARM_DELAY_S.nibd : ALARM_DELAY_S.physio);
      const check = (k: LimitKey, v: number | null) => {
        const l = this.limits[k];
        if (!l.on || v === null) return;
        if (l.low !== null && v < l.low) conds.push({ key: `${k}<`, text: PHYSIO[k].fmt('<', l.low), prio: PHYSIO[k].prio, type: 'physio', delay: delayOf(k) });
        if (l.high !== null && v > l.high) conds.push({ key: `${k}>`, text: PHYSIO[k].fmt('>', l.high), prio: PHYSIO[k].prio, type: 'physio', delay: delayOf(k) });
      };
      check('HF', m.hfSource === 'EKG' ? m.hf : null);
      check('PP', m.pp);
      check('SpO2', m.spo2);
      check('CO2', m.etco2 && m.af ? m.etco2 : null);
      check('AF', m.af && m.af > 0 ? m.af : null);
      check('NIBDsys', i.nibd?.sys ?? null);
      check('NIBDdia', i.nibd?.dia ?? null);
      check('T1', m.t1);
      check('T2', m.t2);
      (i.ibp ?? []).forEach((v, k) => { check(`P${k + 1}sys` as LimitKey, v?.sys ?? null); check(`P${k + 1}dia` as LimitKey, v?.dia ?? null); });
      if (this.vtvfAlarm && i.vtvf) conds.push(catalogCond('VTVF', ALARM_DELAY_S.physio));
      if (i.apnea && i.sensors.co2) conds.push(catalogCond('APNOE', ALARM_DELAY_S.apnea));
    }
    // technische Patientenalarme / Systemalarme (auch im Defi-Modus), Texte und Prioritäten GAN Tab. 11-1
    const x = i.tech ?? NO_TECH;
    const off = x.electrodesOff;
    // eine lose Elektrode: Name im Text (Schlüssel je Elektrode, damit ein Wechsel als neuer Alarm erscheint)
    if (off.length === 1) conds.push(catalogCond('ELEKTR', ALARM_DELAY_S.electrodes, off[0], `ELEKTR:${off[0]}`));
    else if (off.length > 1) conds.push(catalogCond('ELEKTRN', ALARM_DELAY_S.electrodes));
    if (x.ecg4Lost) conds.push(catalogCond('ECG4', ALARM_DELAY_S.physio));
    if (x.ecg6Lost) conds.push(catalogCond('ECG6', ALARM_DELAY_S.physio));
    // „… Sensor lose“: Sensor hat sich gelöst – nur nach vorherigem Anschluss (GAN Tab. 11-1)
    if (x.oxiLost) conds.push(catalogCond('OXI', ALARM_DELAY_S.physio));
    if (x.spo2Interference) conds.push(catalogCond('OXIINT', ALARM_DELAY_S.physio));
    else if (x.spo2LowPerf) conds.push(catalogCond('OXIPERF', ALARM_DELAY_S.perfusion));
    if (x.co2Lost) conds.push(catalogCond('CO2SEN', ALARM_DELAY_S.physio));
    for (const k of x.tempLost) conds.push(catalogCond('TSEN', ALARM_DELAY_S.temperature, String(k), `TSEN${k}`));
    if (x.cprLost) conds.push(catalogCond('CPRSEN', 0));
    if (x.pacerNoEcg) conds.push(catalogCond('PACERECG', 0));
    for (const ch of x.ibpLost) conds.push(catalogCond('IBPSEN', ALARM_DELAY_S.physio, `P${ch}`, `IBPSEN${ch}`));
    for (const ch of x.ibpNoCable) conds.push(catalogCond('IBPKAB', 0, `P${ch}`, `IBPKAB${ch}`));
    if (x.ibpCalError) conds.push(catalogCond('IBPCAL', 0));
    if (x.nibdError && NIBD_ERROR_ALARM[x.nibdError]) conds.push(catalogCond(NIBD_ERROR_ALARM[x.nibdError], 0));
    for (const y of i.system ?? []) conds.push({ ...y, type: 'system', delay: 0 });

    const now = i.t;
    this.now = now;
    const activeKeys = new Set<string>();
    for (const c of conds) {
      const first = this.pending.get(c.key) ?? now;
      this.pending.set(c.key, first);
      if (now - first < c.delay) continue;
      activeKeys.add(c.key);
      // bestätigte Alarme mit weiter bestehender Bedingung bleiben bestätigt (SW 3.1-Schulung „Alarmmanagement“)
      let rec = this.history.find((h) => h.key === c.key && (h.active || !h.acknowledged));
      if (!rec) {
        rec = { key: c.key, text: c.text, short: c.short, priority: c.prio, type: c.type, active: true, acknowledged: false, since: now, sticky: c.sticky };
        this.history.unshift(rec);
        if (this.history.length > 256) this.history.pop(); // älteste überschreiben (GAN S. 29)
        this.onRaise?.(rec);
      }
      rec.active = true;
    }
    for (const k of [...this.pending.keys()]) if (!conds.some((c) => c.key === k)) this.pending.delete(k);
    for (const h of this.history) if (!activeKeys.has(h.key)) h.active = false;
    // Im Defi-Modus werden physiologische Alarme nicht gespeichert (GAN S. 30)
    if (i.defibMode) this.history = this.history.filter((h) => h.type !== 'physio' || h.acknowledged);
    // Nicht mehr aktive physiologische Alarme verschwinden ohne Bestätigung nicht (Historie)
  }

  /** Unbestätigte Alarme, sortiert: aktiv vor inaktiv, dann Priorität, dann Zeit absteigend (GAN S. 29).
   *  Quittierte Alarme verschwinden aus der Liste (bleiben intern bestätigt, solange die Bedingung besteht). */
  list(): AlarmRecord[] {
    return this.history
      .filter((h) => !h.acknowledged)
      .sort((a, b) => Number(b.active) - Number(a.active) || RANK[b.priority] - RANK[a.priority] || b.since - a.since);
  }

  /** Den obersten Alarm bestätigen. */
  acknowledgeTop(): AlarmRecord | null {
    const top = this.list().find((a) => !a.sticky && !a.acknowledged) ?? null;
    if (top) top.acknowledged = true;
    return top;
  }

  /** Den in der Alarmhistorie gewählten Alarm bestätigen (Alarm-Taste oder Drehrad drücken). Ist der gewählte
   *  schon bestätigt oder nicht bestätigbar, wird der nächste unbestätigte darunter (sonst darüber) bestätigt. */
  acknowledgeAt(idx: number): AlarmRecord | null {
    const l = this.list();
    const ok = (a: AlarmRecord | undefined) => !!a && !a.sticky && !a.acknowledged;
    const pick = ok(l[idx]) ? l[idx] : l.slice(idx + 1).find(ok) ?? l.slice(0, idx).reverse().find(ok) ?? null;
    if (pick) pick.acknowledged = true;
    return pick;
  }

  /** Höchste Priorität aktiver, unbestätigter Alarme (für Ton und Drehrad-Leuchte). */
  topActive(): AlarmRecord | null {
    if (this.muted) return null;
    return this.list().find((a) => a.active && !a.acknowledged) ?? null;
  }

  activeCount() {
    if (this.muted) return 0;
    return this.list().filter((a) => a.active && !a.acknowledged).length;
  }

  /** Parameterfeld invertiert, solange Grenze verletzt (auch nach Bestätigung, GAN S. 29) */
  /** Priorität des Grenzwertalarms eines Parameters (Tab. A-6) */
  priorityOf(k: LimitKey): Priority {
    return PHYSIO[k].prio;
  }
  violated(k: LimitKey): boolean {
    // exakte Schlüssel: „CO2“ darf nicht „CO2SEN“ (Sensor lose) treffen; während der Unterdrückung keine Alarmfarbe
    if (this.muted) return false;
    return this.history.some((h) => h.active && (h.key === `${k}<` || h.key === `${k}>`));
  }

  /** Auto. Grenzen: „Ausgangswert ist der aktuelle Messwert“ (GAN S. 175, Produkttraining SW 3.1 Folie 86) – die Faktoren
   *  nennen weder GAN (Bild 7-18 ohne Werte) noch Training: ANNAHME, am Original messen (Checkliste Gerätetermin) */
  autoLimits(m: Measured) {
    const set = (k: LimitKey, v: number | null, lo: number, hi: number) => {
      if (v === null) return;
      this.limits[k].low = Math.round(v * lo);
      this.limits[k].high = this.limits[k].high === null ? null : Math.round(v * hi);
    };
    set('HF', m.hf, 0.8, 1.25);
    set('PP', m.pp, 0.8, 1.25);
    set('CO2', m.etco2, 0.8, 1.25);
    set('AF', m.af, 0.6, 1.5);
    // IBD: wie HF/PP ±20/25 % um den aktuellen Wert (ANNAHME, GAN nennt keine Regel)
    m.ibp.forEach((v, i) => { if (v) { set(`P${i + 1}sys` as LimitKey, v.sys, 0.8, 1.25); set(`P${i + 1}dia` as LimitKey, v.dia, 0.8, 1.25); } });
  }
}
