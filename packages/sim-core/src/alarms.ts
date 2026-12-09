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
}

export interface Limit { low: number | null; high: number | null; on: boolean }
export type LimitKey = 'HF' | 'SpO2' | 'PP' | 'CO2' | 'AF' | 'NIBDsys' | 'NIBDdia' | 'T1' | 'T2';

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
};

/** Maximale Alarmverzögerung (GAN S. 309): 5 s physiologisch, 30 s lose Elektroden */
export const ALARM_DELAY_S = { physio: 5, electrodes: 30, temperature: 30 };

/** Akustik laut GAN Tab. A-12 */
export const ALARM_SOUND: Record<Priority | 'reminder', { pulses: number; ms: number; gapMs: number; freqs: number[]; repeatS: number | null }> = {
  high: { pulses: 10, ms: 90, gapMs: 50, freqs: [523, 659, 784, 1047], repeatS: 10 },
  medium: { pulses: 3, ms: 130, gapMs: 250, freqs: [523, 659, 784], repeatS: 20 },
  low: { pulses: 2, ms: 190, gapMs: 250, freqs: [523, 659], repeatS: null },
  reminder: { pulses: 1, ms: 110, gapMs: 0, freqs: [3500], repeatS: 60 },
};
export const ALARM_LED: Record<Priority, { color: string; hz: number }> = {
  high: { color: '#ff1010', hz: 2 },
  medium: { color: '#ffd000', hz: 0.5 },
  low: { color: '#30e0e0', hz: 0 },
};

export interface AlarmInputs {
  t: number;
  measured: Measured;
  nibd: { sys: number; dia: number } | null;
  sensors: Sensors;
  defibMode: boolean;
  vtvf: boolean;
  apnea: boolean;
}

const RANK: Record<Priority, number> = { high: 3, medium: 2, low: 1 };

export class AlarmEngine {
  limits = DEFAULT_LIMITS();
  vtvfAlarm = true;
  /** Unterdrückung physiologischer Alarme (Taste Alarm lang) bis Zeitpunkt; Infinity = permanent */
  suppressedUntil = 0;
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
    this.history = [];
    this.pending.clear();
  }

  suppressed(t: number) {
    return t < this.suppressedUntil;
  }

  toggleSuppress(t: number) {
    this.suppressedUntil = this.suppressed(t) ? 0 : t + this.suppressS;
  }

  /** Bedingungen auswerten. */
  evaluate(i: AlarmInputs) {
    const conds: { key: string; text: string; prio: Priority; type: AlarmType; delay: number; sticky?: boolean }[] = [];
    const m = i.measured;
    // Im Defibrillationsmodus keine physiologischen Alarme (GAN S. 30)
    if (!i.defibMode) {
      const check = (k: LimitKey, v: number | null) => {
        const l = this.limits[k];
        if (!l.on || v === null) return;
        if (l.low !== null && v < l.low) conds.push({ key: `${k}<`, text: PHYSIO[k].fmt('<', l.low), prio: PHYSIO[k].prio, type: 'physio', delay: k.startsWith('T') ? ALARM_DELAY_S.temperature : ALARM_DELAY_S.physio });
        if (l.high !== null && v > l.high) conds.push({ key: `${k}>`, text: PHYSIO[k].fmt('>', l.high), prio: PHYSIO[k].prio, type: 'physio', delay: k.startsWith('T') ? ALARM_DELAY_S.temperature : ALARM_DELAY_S.physio });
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
      if (this.vtvfAlarm && i.vtvf) conds.push({ key: 'VTVF', text: 'VT/VF möglich', prio: 'high', type: 'techPatient', delay: ALARM_DELAY_S.physio });
      if (i.apnea && i.sensors.co2) conds.push({ key: 'APNOE', text: 'CO2-Apnoe', prio: 'high', type: 'techPatient', delay: 0 });
    }
    // technische Patientenalarme / Systemalarme (auch im Defi-Modus)
    const s = i.sensors;
    if (s.ecg4 && s.electrodesOff.length) {
      const text = s.electrodesOff.length === 1 ? `Elektr. ${s.electrodesOff[0]} lose` : 'EKG-Elektr. lose';
      conds.push({ key: 'ELEKTR', text, prio: 'medium', type: 'techPatient', delay: ALARM_DELAY_S.electrodes });
    }
    if (!s.spo2) conds.push({ key: 'OXI', text: 'Oxi-Sensor lose', prio: 'medium', type: 'techPatient', delay: ALARM_DELAY_S.physio });
    if (!s.co2) conds.push({ key: 'CO2SEN', text: 'CO2-Sen. lose', prio: 'high', type: 'system', delay: ALARM_DELAY_S.physio });

    const now = i.t;
    const activeKeys = new Set<string>();
    for (const c of conds) {
      // Physiologische Alarme werden während der Unterdrückung nicht ausgelöst; technische schon
      if (c.type === 'physio' && this.suppressed(now)) continue;
      const first = this.pending.get(c.key) ?? now;
      this.pending.set(c.key, first);
      if (now - first < c.delay) continue;
      activeKeys.add(c.key);
      // bestätigte Alarme mit weiter bestehender Bedingung bleiben bestätigt (SW 3.1-Schulung „Alarmmanagement“)
      let rec = this.history.find((h) => h.key === c.key && (h.active || !h.acknowledged));
      if (!rec) {
        rec = { key: c.key, text: c.text, priority: c.prio, type: c.type, active: true, acknowledged: false, since: now, sticky: c.sticky };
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

  /** Unbestätigte Alarme, sortiert: aktiv vor inaktiv, dann Priorität, dann Zeit absteigend (GAN S. 29). */
  list(): AlarmRecord[] {
    return this.history
      .filter((h) => !h.acknowledged || h.active)
      .sort((a, b) => Number(b.active) - Number(a.active) || RANK[b.priority] - RANK[a.priority] || b.since - a.since);
  }

  /** Den obersten Alarm bestätigen (Taste Alarm in der Historie). */
  acknowledgeTop(): AlarmRecord | null {
    const top = this.list().find((a) => !a.sticky && !a.acknowledged) ?? null;
    if (top) top.acknowledged = true;
    return top;
  }

  /** Höchste Priorität aktiver, unbestätigter Alarme (für Ton und Drehrad-Leuchte). */
  topActive(): AlarmRecord | null {
    return this.list().find((a) => a.active && !a.acknowledged) ?? null;
  }

  activeCount() {
    return this.list().filter((a) => a.active && !a.acknowledged).length;
  }

  /** Parameterfeld invertiert, solange Grenze verletzt (auch nach Bestätigung, GAN S. 29) */
  /** Priorität des Grenzwertalarms eines Parameters (Tab. A-6) */
  priorityOf(k: LimitKey): Priority {
    return PHYSIO[k].prio;
  }
  violated(k: LimitKey): boolean {
    return [...this.pending.keys()].some((p) => p.startsWith(k + '<') || p.startsWith(k + '>')) && this.history.some((h) => h.key.startsWith(k) && h.active);
  }

  /** Auto. Grenzen: aus aktuellem Messwert (GAN S. 175) – Faktoren sind ANNAHME, Tabelle S. 175 auswerten */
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
  }
}
