/** Kontextmenüs der Parameter- und Kurvenfelder: Zeilen, Signale, Ableitungen (GAN Bild 4-15/4-16; S. 51–52). */
import { AlarmEngine, LimitKey } from '../alarms';
import { ConfigStore } from '../config';
import { FocusItem } from './types';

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
