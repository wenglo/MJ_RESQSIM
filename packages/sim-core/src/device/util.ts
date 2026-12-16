/** Interne Hilfswerte des Geräts (device.ts und device/*), nicht Teil der öffentlichen Schnittstelle. */
import { SkList } from './types';
import { ENERGY_STEPS_J, MAIN_MENU } from '../profile';

/** längste Alarmtonfolge (hohe Priorität ≈ 2,4 s) plus Reserve */
export const ALARM_SOUND_MS = 3000;
export const MENU = MAIN_MENU.value;
export const hhmm = (d: Date) => `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
/** Softkeys, die eine Auswahlliste öffnen; erneuter Druck springt in der Liste weiter */
export const SK_LISTS: Record<string, SkList> = { 'QRS/PT': 'QRS', Ansichten: 'Ansichten', Trend: 'Trend', Metronom: 'Metronom' };
/** Auswahl in Softkey-Listen wird nach 2 s ohne Bedienung übernommen */
export const SK_LIST_TIMEOUT_MS = 2000;
/** QRS/PT-Lautstärken (0 = aus) */
export const QRS_STEPS = [0, 4, 6, 8, 10];
/** Auswahl in Listen/Menüs: über das Ende hinaus wieder von vorn, vor dem Anfang wieder am Ende */
export const wrap = (v: number, n: number) => (n <= 0 ? 0 : ((v % n) + n) % n);
export const ENERGY = ENERGY_STEPS_J.value;
export const idxOfEnergy = (j: number) => {
  let best = 0;
  ENERGY.forEach((e, i) => { if (Math.abs(e - j) < Math.abs(ENERGY[best] - j)) best = i; });
  return best;
};
