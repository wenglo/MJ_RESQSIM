/** Geometrie, Farben und Schriften des Displays (vermessen an den nativen Bildschirmkopien, GAN V4.3; Fotos Mattsee). */
import { MAIN_MENU } from '@resqsim/sim-core';
import { KEYS, SCREEN } from '../front';

export const W = 640;
export const H = 480;
export const PX_PER_MM = 640 / 171; // 3,74 px/mm (Tab. A-13)

/** Gemessene Geometrie (Quelle: native Screenshots GAN) */
export const LAYOUT = {
  status: { y: 0, h: 25 },
  params: { y: 25, h: 46, w: 128 },
  sep: 2,
  curves: { y: 73, end: 455 },
  panel: { y: 264 }, // Therapie-/NIBD-Panel (S. 86, 94, 145)
  msg: { y: 431, h: 24 },
  soft: { y: 456, h: 24, slot: 640 / 7 },
  dialog: { x: 96, y: 121, w: 456, h: 334, title: 22 },
  menu: { x: 481, y: 45, row: 30, w: 159 },
};
/** Mitte der Funktionstasten SK1–SK7 in Displaypixeln, aus der Frontgeometrie: Beschriftungen stehen genau über
 *  der jeweiligen Taste (die Tasten sind weiter verteilt als 640/7 – mit gleichen Spalten lagen die äußeren daneben) */
export const SOFT_CX = KEYS.filter((k) => /^SK\d$/.test(k.id)).map((k) => ((k.x + k.w / 2 - SCREEN.x) * 640) / SCREEN.w);

export type Pal = Record<'cpr' | 'bg' | 'statusBg' | 'statusFg' | 'sep' | 'fg' | 'hf' | 'spo2' | 'nibd' | 'co2' | 'ecg' | 'pleth' | 'bar' | 'barText' | 'focus' | 'menuBg' | 'menuLine' | 'menuSel' | 'dlgBg' | 'temp' | 'ibp' | 'icp', string>;
/**
 * Farben nach den Fotos des Geräts Mattsee (2026-12): hell = „Standard“, dunkel = „Invertiert“
 * (Umschalten: Monitor-Taste lang). Linien hellblau, Softkey-Leiste dunkelblau bzw. cyan; dunkel schwarze Leistenschrift
 * (Rückmeldung Instruktor am Original, 2026-12-16).
 */
export const PAL: Record<'Standard' | 'Invertiert' | 'Nacht', Pal> = {
  Standard: { cpr: '#2f7fa8', bg: '#f7fafd', statusBg: '#d3dce4', statusFg: '#000000', sep: '#a8c2da', fg: '#000000', hf: '#000000', spo2: '#061e74', nibd: '#b5121b', co2: '#22389c', ecg: '#000000', pleth: '#061e74', bar: '#061e74', barText: '#ffffff', focus: '#ffa41f', menuBg: '#dedbde', menuLine: '#c5c2c5', menuSel: '#ff8000', dlgBg: '#dedbde', temp: '#000000', ibp: '#c00000', icp: '#7a5c00' },
  Invertiert: { cpr: '#7fd0f0', bg: '#1c1d1f', statusBg: '#9dc0de', statusFg: '#ffffff', sep: '#9cbfe6', fg: '#ffffff', hf: '#8dfc7c', spo2: '#3fd2ff', nibd: '#ff6652', co2: '#ffffff', ecg: '#8dfc7c', pleth: '#3fd2ff', bar: '#1ab2ee', barText: '#000000', focus: '#ffa41f', menuBg: '#dedbde', menuLine: '#c5c2c5', menuSel: '#ff8000', dlgBg: '#dedbde', temp: '#ffffff', ibp: '#ff5050', icp: '#e0c040' },
  // Nacht: invertierte Darstellung mit geringerer Lichtemission für Nachtsichtgeräte (NVG/NVIS, GAN S. 41–42);
  // nicht abgebildet, Farbwerte gedimmt abgeleitet (ANNAHME)
  Nacht: { cpr: '#5a8aa0', bg: '#000000', statusBg: '#303030', statusFg: '#a0a0a0', sep: '#303030', fg: '#7a9a7a', hf: '#5a9a5a', spo2: '#5a6aa0', nibd: '#a05a5a', co2: '#8a5aa0', ecg: '#5a9a5a', pleth: '#5a6aa0', bar: '#1a1a50', barText: '#a0a0a0', focus: '#806a20', menuBg: '#303030', menuLine: '#404040', menuSel: '#804000', dlgBg: '#303030', temp: '#a0a0a0', ibp: '#a04040', icp: '#8a7a40' },
};
export const PAL_DEFI: Pal = { ...PAL.Standard, spo2: '#2459c4', pleth: '#2459c4', co2: '#5a5f66' };
/** Blaue Menüflächen (Meldungszeile, Code-Eingabe, Dialogtitel, Übersichten, R-EKG-Leiste): hell dunkelblau mit
 *  weißer Schrift; dunkel im Blau der Softkey-Leiste mit schwarzer Schrift (Rückmeldung Instruktor am Original).
 *  hi = Schrift auf weißer Markierung. */
export const accentOf = (c: keyof typeof PAL) =>
  c === 'Standard' ? { bg: '#0000a5', fg: '#ffffff', hi: '#0000a5' } : c === 'Invertiert' ? { bg: PAL.Invertiert.bar, fg: '#000000', hi: '#000000' } : { bg: PAL.Nacht.bar, fg: PAL.Nacht.barText, hi: PAL.Nacht.bar };
/**
 * NIBD-Panel: Fläche, Schrift, Schrift auf weißer Markierung, gesperrte Taste, Fehlermeldung.
 * Hell (Foto Mattsee) dunkelblau mit weißer Schrift; dunkel geht das Panel nahtlos in die Softkey-Leiste über
 * (gleiches Cyan, schwarze Schrift wie am Original) – wie Defi-Panel/rote bzw. Schrittmacher-Panel/grüne Leiste (Rückmeldung
 * Nutzer am Gerät). ANNAHME: Farbe für gesperrte Tasten und Fehlertext dunkel; Nacht wie Invertiert abgeleitet.
 */
export const nibdColors = (pal: Pal) =>
  pal.bar === PAL.Standard.bar // auch PAL_DEFI (abgeleitet von Standard)
    ? { bg: '#0000a5', fg: '#ffffff', hi: '#0000a5', dim: '#8a9ad8', err: '#ffdb3a' }
    : { bg: pal.bar, fg: pal === PAL.Invertiert ? '#000000' : pal.barText, hi: pal === PAL.Invertiert ? '#000000' : pal.barText, dim: pal === PAL.Invertiert ? '#1277c6' : '#505070', err: pal === PAL.Invertiert ? '#c50000' : '#a04040' };
export const RED = '#c50000';
export const hms = (sec: number) => `${Math.floor(sec / 3600)}:${String(Math.floor(sec / 60) % 60).padStart(2, '0')}:${String(sec % 60).padStart(2, '0')}`;
export const nowHms = () => { const n = new Date(); return [n.getHours(), n.getMinutes(), n.getSeconds()].map((x) => String(x).padStart(2, '0')).join(':'); };
/** Ansicht „Standard“ (Mattsee): Kurven 25–293, vier große Felder 293–456 */
export const BOTTOM = { y: 293, n: 4 };
/** Breite der Alarmmeldung in der Statuszeile: halbe Bildschirmbreite (Foto Mattsee) */
export const ALARM_W = 320;
/** Ansicht „Intensiv“ (Mattsee): Kurven links bis x 500, Parameterspalte 500–640 */
export const RIGHT = { x: 500, w: 140, rows: 9 };
export const GREEN = '#00a200';
/** Alarmfarben: Hintergrund der Alarmmeldung und der betroffenen Parameterfelder, Schrift immer weiß (Foto Mattsee) */
export const PRIO_BG = { high: '#d40000', medium: '#e3d23c', low: '#1ea8dc' } as const;

export const F = {
  status: '17px DV',
  paramLabel: 'bold 12px DV',
  paramUnit: '9px DV',
  limit: '10px DVC',
  big: 'bold 31px DVC',
  curve: 'bold 13px DVC',
  small: '9px DV',
  soft: '15px DV',
  msg: 'bold 17px DV',
  menu: '18px DV',
  ctx: '15px DV',
  dlgTitle: 'bold 15px DV',
  dlg: '12px DV',
  dlgHead: 'bold 12px DV',
};

export interface Strip { key: string; lastX: number; lastY: number | null; phase0: number }



export function menuItems() { return MAIN_MENU.value.map((m) => m.label); }
export function subItems(i: number) { return MAIN_MENU.value[i].children; }
