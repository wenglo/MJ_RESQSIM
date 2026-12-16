/**
 * Display-Renderer (Komponente A) – 640 × 480, vermessen an den nativen Bildschirmkopien in
 * GAN V4.3 (z. B. S. 42, 51–53, 86–100, 108, 145). Geometrie/Farben siehe LAYOUT.
 * Der Renderer liest nur Zustand, er enthält keine Gerätelogik.
 */
import { AlarmRecord, Device, dialogById, EVENTS_PRESET, LIMIT_RANGES, LimitKey, Lead, Link, paramLimitKey, MAIN_MENU, ibpChannel, LIST_TITLES, TEXT_CHARS } from '@resqsim/sim-core';
import { KEYS, SCREEN } from './front';

export const W = 640;
export const H = 480;
const PX_PER_MM = 640 / 171; // 3,74 px/mm (Tab. A-13)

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
const SOFT_CX = KEYS.filter((k) => /^SK\d$/.test(k.id)).map((k) => ((k.x + k.w / 2 - SCREEN.x) * 640) / SCREEN.w);

type Pal = Record<'cpr' | 'bg' | 'statusBg' | 'statusFg' | 'sep' | 'fg' | 'hf' | 'spo2' | 'nibd' | 'co2' | 'ecg' | 'pleth' | 'bar' | 'barText' | 'focus' | 'menuBg' | 'menuLine' | 'menuSel' | 'dlgBg' | 'temp' | 'ibp' | 'icp', string>;
/**
 * Farben nach den Fotos des Geräts Mattsee (2026-12): hell = „Standard“, dunkel = „Invertiert“
 * (Umschalten: Monitor-Taste lang). Linien hellblau, Softkey-Leiste dunkelblau bzw. cyan; dunkel schwarze Leistenschrift
 * (Rückmeldung Instruktor am Original, 2026-12-16).
 */
const PAL: Record<'Standard' | 'Invertiert' | 'Nacht', Pal> = {
  Standard: { cpr: '#2f7fa8', bg: '#f7fafd', statusBg: '#d3dce4', statusFg: '#000000', sep: '#a8c2da', fg: '#000000', hf: '#000000', spo2: '#061e74', nibd: '#b5121b', co2: '#22389c', ecg: '#000000', pleth: '#061e74', bar: '#061e74', barText: '#ffffff', focus: '#ffa41f', menuBg: '#dedbde', menuLine: '#c5c2c5', menuSel: '#ff8000', dlgBg: '#dedbde', temp: '#000000', ibp: '#c00000', icp: '#7a5c00' },
  Invertiert: { cpr: '#7fd0f0', bg: '#1c1d1f', statusBg: '#9dc0de', statusFg: '#ffffff', sep: '#9cbfe6', fg: '#ffffff', hf: '#8dfc7c', spo2: '#3fd2ff', nibd: '#ff6652', co2: '#ffffff', ecg: '#8dfc7c', pleth: '#3fd2ff', bar: '#1ab2ee', barText: '#000000', focus: '#ffa41f', menuBg: '#dedbde', menuLine: '#c5c2c5', menuSel: '#ff8000', dlgBg: '#dedbde', temp: '#ffffff', ibp: '#ff5050', icp: '#e0c040' },
  // Nacht (NVG) – nicht abgebildet, gedimmt abgeleitet (ANNAHME)
  Nacht: { cpr: '#5a8aa0', bg: '#000000', statusBg: '#303030', statusFg: '#a0a0a0', sep: '#303030', fg: '#7a9a7a', hf: '#5a9a5a', spo2: '#5a6aa0', nibd: '#a05a5a', co2: '#8a5aa0', ecg: '#5a9a5a', pleth: '#5a6aa0', bar: '#1a1a50', barText: '#a0a0a0', focus: '#806a20', menuBg: '#303030', menuLine: '#404040', menuSel: '#804000', dlgBg: '#303030', temp: '#a0a0a0', ibp: '#a04040', icp: '#8a7a40' },
};
const PAL_DEFI: Pal = { ...PAL.Standard, spo2: '#2459c4', pleth: '#2459c4', co2: '#5a5f66' };
/**
 * NIBD-Panel: Fläche, Schrift, Schrift auf weißer Markierung, gesperrte Taste, Fehlermeldung.
 * Hell (Foto Mattsee) dunkelblau mit weißer Schrift; dunkel geht das Panel nahtlos in die Softkey-Leiste über
 * (gleiches Cyan, schwarze Schrift wie am Original) – wie Defi-Panel/rote bzw. Schrittmacher-Panel/grüne Leiste (Rückmeldung
 * Nutzer am Gerät). ANNAHME: Farbe für gesperrte Tasten und Fehlertext dunkel; Nacht wie Invertiert abgeleitet.
 */
/** Blaue Menüflächen (Meldungszeile, Code-Eingabe, Dialogtitel, Übersichten, R-EKG-Leiste): hell dunkelblau mit
 *  weißer Schrift; dunkel im Blau der Softkey-Leiste mit schwarzer Schrift (Rückmeldung Instruktor am Original).
 *  hi = Schrift auf weißer Markierung. */
const accentOf = (c: keyof typeof PAL) =>
  c === 'Standard' ? { bg: '#0000a5', fg: '#ffffff', hi: '#0000a5' } : c === 'Invertiert' ? { bg: PAL.Invertiert.bar, fg: '#000000', hi: '#000000' } : { bg: PAL.Nacht.bar, fg: PAL.Nacht.barText, hi: PAL.Nacht.bar };
const nibdColors = (pal: Pal) =>
  pal.bar === PAL.Standard.bar // auch PAL_DEFI (abgeleitet von Standard)
    ? { bg: '#0000a5', fg: '#ffffff', hi: '#0000a5', dim: '#8a9ad8', err: '#ffdb3a' }
    : { bg: pal.bar, fg: pal === PAL.Invertiert ? '#000000' : pal.barText, hi: pal === PAL.Invertiert ? '#000000' : pal.barText, dim: pal === PAL.Invertiert ? '#1277c6' : '#505070', err: pal === PAL.Invertiert ? '#c50000' : '#a04040' };
const RED = '#c50000';
const hms = (sec: number) => `${Math.floor(sec / 3600)}:${String(Math.floor(sec / 60) % 60).padStart(2, '0')}:${String(sec % 60).padStart(2, '0')}`;
const nowHms = () => { const n = new Date(); return [n.getHours(), n.getMinutes(), n.getSeconds()].map((x) => String(x).padStart(2, '0')).join(':'); };
/** Ansicht „Standard“ (Mattsee): Kurven 25–293, vier große Felder 293–456 */
const BOTTOM = { y: 293, n: 4 };
/** Breite der Alarmmeldung in der Statuszeile: halbe Bildschirmbreite (Foto Mattsee) */
const ALARM_W = 320;
/** Ansicht „Intensiv“ (Mattsee): Kurven links bis x 500, Parameterspalte 500–640 */
const RIGHT = { x: 500, w: 140, rows: 9 };
const GREEN = '#00a200';
const BLUE = '#0000a5';
/** Alarmfarben: Hintergrund der Alarmmeldung und der betroffenen Parameterfelder, Schrift immer weiß (Foto Mattsee) */
const PRIO_BG = { high: '#d40000', medium: '#e3d23c', low: '#1ea8dc' } as const;

const F = {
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

interface Strip { key: string; lastX: number; lastY: number | null; phase0: number }

export class ScreenRenderer {
  private ctx: CanvasRenderingContext2D;
  /** Farben der blauen Menüflächen im aktuellen Farbschema (je Bild gesetzt) */
  private acc = accentOf('Standard');
  private wave: HTMLCanvasElement;
  private wctx: CanvasRenderingContext2D;
  private strips = new Map<string, Strip>();
  private layoutKey = '';

  private scale = 1;
  constructor(private canvas: HTMLCanvasElement, private dev: () => Device) {
    this.ctx = canvas.getContext('2d')!;
    this.wave = document.createElement('canvas');
    this.wctx = this.wave.getContext('2d')!;
    this.setScale(1);
  }

  /**
   * Gezeichnet wird immer im logischen 640×480-Raster des Originals; für scharfe Schrift auf
   * hochauflösenden Displays (iPad, Handy, 4K) wird intern mit dem Faktor `s` gerendert.
   */
  setScale(s: number) {
    s = Math.max(1, Math.min(4, Math.ceil(s - 0.05)));
    // auch den Kurvenpuffer prüfen: die Bildschirm-Canvas hat im HTML schon 640 × 480, der Puffer startet mit 300 × 150
    // (sonst fehlten bei Faktor 1 alle Kurven unterhalb y = 150, z. B. Pleth und CO2)
    if (s === this.scale && this.canvas.width === W * s && this.wave.width === W * s && this.wave.height === H * s) return;
    this.scale = s;
    this.canvas.width = W * s;
    this.canvas.height = H * s;
    this.wave.width = W * s;
    this.wave.height = H * s;
    this.wctx.setTransform(s, 0, 0, s, 0, 0);
    this.strips.clear();
    this.layoutKey = '';
  }

  // ─────────── Grundfunktionen ───────────
  private t(s: string, x: number, y: number, color: string, font: string, align: CanvasTextAlign = 'left', base: CanvasTextBaseline = 'middle') {
    const c = this.ctx;
    c.font = font;
    c.fillStyle = color;
    c.textAlign = align;
    c.textBaseline = base;
    // Symbolzeichen (Pfeile, Sterne, Dreiecke, Haken …) immer als Schrift, nie als buntes Emoji (iPadOS/Windows)
    c.fillText(s.replace(/([\u2190-\u2BFF])(?!\uFE0E)/g, '$1\uFE0E'), x, y);
  }

  // ─────────── Symbole als Vektorgrafik (statt Emoji-Zeichen, die je nach System bunt erscheinen) ───────────
  /** Blitz (Schockzähler), h = Höhe, Mittelpunkt x/y */
  private glyphBolt(x: number, y: number, h: number, c: string) {
    const g = this.ctx, k = h / 16;
    const pts: [number, number][] = [[2, -8], [-4.5, 1], [-0.5, 1], [-2.5, 8], [4.5, -1.5], [0.5, -1.5], [3, -8]];
    g.fillStyle = c; g.beginPath();
    pts.forEach(([px, py], i) => (i ? g.lineTo(x + px * k, y + py * k) : g.moveTo(x + px * k, y + py * k)));
    g.closePath(); g.fill();
  }
  /** Sanduhr (CPR-Restzeit): zwei gefüllte Dreiecke mit Deckel und Boden */
  private glyphHourglass(x: number, y: number, h: number, c: string) {
    const g = this.ctx, w = h * 0.62, hh = h / 2;
    g.fillStyle = c;
    g.fillRect(x - w / 2 - 1, y - hh, w + 2, 1.6); g.fillRect(x - w / 2 - 1, y + hh - 1.6, w + 2, 1.6);
    g.beginPath(); g.moveTo(x - w / 2, y - hh + 1.6); g.lineTo(x + w / 2, y - hh + 1.6); g.lineTo(x, y); g.closePath(); g.fill();
    g.beginPath(); g.moveTo(x, y); g.lineTo(x + w / 2, y + hh - 1.6); g.lineTo(x - w / 2, y + hh - 1.6); g.closePath(); g.fill();
  }
  /** Glocke (Umriss), auf Wunsch durchgestrichen (Alarm aus) */
  private glyphBell(x: number, y: number, s: number, c: string, crossed: boolean) {
    const g = this.ctx, k = s / 12;
    g.strokeStyle = c; g.lineWidth = Math.max(1, 1.1 * k); g.lineJoin = 'round';
    g.beginPath();
    g.moveTo(x - 5 * k, y + 3.5 * k);
    g.bezierCurveTo(x - 3.6 * k, y + 2 * k, x - 3.8 * k, y - 0.5 * k, x - 3.8 * k, y - 2 * k);
    g.bezierCurveTo(x - 3.8 * k, y - 5 * k, x - 2 * k, y - 5.6 * k, x, y - 5.6 * k);
    g.bezierCurveTo(x + 2 * k, y - 5.6 * k, x + 3.8 * k, y - 5 * k, x + 3.8 * k, y - 2 * k);
    g.bezierCurveTo(x + 3.8 * k, y - 0.5 * k, x + 3.6 * k, y + 2 * k, x + 5 * k, y + 3.5 * k);
    g.closePath(); g.stroke();
    g.beginPath(); g.arc(x, y + 4.6 * k, 1.1 * k, 0, Math.PI); g.stroke();
    if (crossed) { g.beginPath(); g.moveTo(x - 5.5 * k, y + 5.5 * k); g.lineTo(x + 5.5 * k, y - 6 * k); g.stroke(); }
  }
  /** Herz (QRS-Marke), gefüllt */
  private glyphHeart(x: number, y: number, s: number, c: string) {
    const g = this.ctx, k = s / 14;
    g.fillStyle = c; g.beginPath();
    g.moveTo(x, y + 5.5 * k);
    g.bezierCurveTo(x - 2 * k, y + 3.8 * k, x - 6.5 * k, y + 1 * k, x - 6.5 * k, y - 2.2 * k);
    g.bezierCurveTo(x - 6.5 * k, y - 4.6 * k, x - 4.8 * k, y - 6 * k, x - 3.2 * k, y - 6 * k);
    g.bezierCurveTo(x - 1.7 * k, y - 6 * k, x - 0.5 * k, y - 5 * k, x, y - 3.8 * k);
    g.bezierCurveTo(x + 0.5 * k, y - 5 * k, x + 1.7 * k, y - 6 * k, x + 3.2 * k, y - 6 * k);
    g.bezierCurveTo(x + 4.8 * k, y - 6 * k, x + 6.5 * k, y - 4.6 * k, x + 6.5 * k, y - 2.2 * k);
    g.bezierCurveTo(x + 6.5 * k, y + 1 * k, x + 2 * k, y + 3.8 * k, x, y + 5.5 * k);
    g.closePath(); g.fill();
  }
  /** Lautsprecher, an (Schallbögen) oder aus (Kreuz) */
  private glyphSpeaker(x: number, y: number, on: boolean, c: string) {
    const g = this.ctx;
    g.fillStyle = c; g.strokeStyle = c; g.lineWidth = 1.2;
    g.beginPath(); g.moveTo(x - 6, y - 2); g.lineTo(x - 3.5, y - 2); g.lineTo(x, y - 5); g.lineTo(x, y + 5); g.lineTo(x - 3.5, y + 2); g.lineTo(x - 6, y + 2); g.closePath(); g.fill();
    if (on) {
      g.beginPath(); g.arc(x + 1, y, 3, -Math.PI / 3, Math.PI / 3); g.stroke();
      g.beginPath(); g.arc(x + 1, y, 5.5, -Math.PI / 3, Math.PI / 3); g.stroke();
    } else {
      g.beginPath(); g.moveTo(x + 2, y - 2.5); g.lineTo(x + 7, y + 2.5); g.moveTo(x + 7, y - 2.5); g.lineTo(x + 2, y + 2.5); g.stroke();
    }
  }
  /** Schloss (gesperrte Konfigurationsgruppe) */
  private glyphLock(x: number, y: number, c: string) {
    const g = this.ctx;
    g.fillStyle = c; g.strokeStyle = c; g.lineWidth = 1.3;
    g.fillRect(x - 4, y - 1, 8, 6);
    g.beginPath(); g.arc(x, y - 2, 2.6, Math.PI, 0); g.lineTo(x + 2.6, y - 1); g.moveTo(x - 2.6, y - 1); g.lineTo(x - 2.6, y - 2); g.stroke();
  }
  /** Pfeil nach oben/unten (Alarmgrenzen) */
  private glyphArrow(x: number, y: number, up: boolean, c: string) {
    const g = this.ctx, d = up ? -1 : 1;
    g.fillStyle = c; g.beginPath();
    g.moveTo(x, y + 5 * d); g.lineTo(x - 4, y + 1 * d); g.lineTo(x - 1.5, y + 1 * d); g.lineTo(x - 1.5, y - 5 * d);
    g.lineTo(x + 1.5, y - 5 * d); g.lineTo(x + 1.5, y + 1 * d); g.lineTo(x + 4, y + 1 * d); g.closePath(); g.fill();
  }
  /** Kontrollkästchen, angehakt oder leer */
  private glyphCheckbox(x: number, y: number, checked: boolean, c: string) {
    const g = this.ctx;
    g.strokeStyle = c; g.lineWidth = 1.2;
    g.strokeRect(x - 4.5, y - 4.5, 9, 9);
    if (checked) { g.lineWidth = 1.6; g.beginPath(); g.moveTo(x - 2.8, y); g.lineTo(x - 0.6, y + 2.4); g.lineTo(x + 3, y - 2.8); g.stroke(); }
  }
  private rect(x: number, y: number, w: number, h: number, color: string) {
    this.ctx.fillStyle = color;
    this.ctx.fillRect(x, y, w, h);
  }
  private frame(x: number, y: number, w: number, h: number, color: string, lw = 1) {
    this.ctx.strokeStyle = color;
    this.ctx.lineWidth = lw;
    this.ctx.strokeRect(x + lw / 2, y + lw / 2, w - lw, h - lw);
  }
  /**
   * Große Ziffern: DejaVu Sans Condensed Bold, schmal und hoch (gemessen S. 52: „60“ = 33 × 28 px).
   * digitH = Ziffernhöhe in px, xScale = horizontale Stauchung.
   */
  /** große Ziffern rechtsbündig in [xLeft, xRight]; zu breite Werte (z. B. „199/105“) werden schmaler gezeichnet,
   *  damit sie Beschriftung und Einheit nicht überdecken */
  private bigFit(s: string, xLeft: number, xRight: number, yMid: number, color: string, digitH = 28, xScale = 0.82) {
    const c = this.ctx;
    c.font = `bold ${Math.round(digitH / 0.729)}px DVC`;
    const w = c.measureText(s).width;
    this.big(s, xRight, yMid, color, digitH, Math.min(xScale, (xRight - xLeft) / Math.max(1, w)));
  }
  private big(s: string, xRight: number, yMid: number, color: string, digitH = 28, xScale = 0.82) {
    const c = this.ctx;
    c.save();
    c.translate(xRight, yMid);
    c.scale(xScale, 1);
    c.font = `bold ${Math.round(digitH / 0.729)}px DVC`;
    c.fillStyle = color;
    c.textAlign = 'right';
    c.textBaseline = 'alphabetic';
    c.fillText(s, 0, digitH / 2);
    // etwas kräftiger als DejaVu Bold (Abgleich Foto): Kontur in derselben Farbe
    c.strokeStyle = color;
    c.lineWidth = Math.max(0.8, digitH * 0.045);
    c.lineJoin = 'round';
    c.strokeText(s, 0, digitH / 2);
    c.restore();
  }

  // ─────────── Hauptzeichnung ───────────
  draw(tMs: number) {
    const d = this.dev();
    const s = d.s;
    const c = this.ctx;
    c.setTransform(this.scale, 0, 0, this.scale, 0, 0);
    c.imageSmoothingEnabled = false;
    // Linienverbindung je Frame fest: mit „miter“ (Standard) ragen spitze Kurvenzacken (R-Zacke als Min/Max je
    // Bildpunkt) bis zu 5 px über den Messwert hinaus – die Amplitude wäre falsch dargestellt
    c.lineJoin = 'round';
    if (s.power === 'off') {
      this.layoutKey = '';
      if (tMs < s.shutdownUntil) return this.drawShutdown();
      this.rect(0, 0, W, H, '#000');
      return;
    }
    if (s.power === 'booting') return this.drawBoot(tMs);
    // AED/Manuell (Standardfarben): SpO2 etwas helleres Blau, CO2 und AF CO2 gräulich (Foto Mattsee)
    const pal = (s.mode === 'aed' || s.mode === 'manual') && s.colors === 'Standard' ? PAL_DEFI : PAL[s.colors];
    this.acc = accentOf(s.colors);
    const v = d.view();
    const lay = s.mode === 'monitor' && !s.panel ? v.layout ?? 'top' : 'top';
    const key = `${s.mode}|${s.colors}|${s.view}|${s.panel}|${lay}|${v.curves.join(',')}`;
    if (key !== this.layoutKey) { this.layoutKey = key; this.strips.clear(); this.wctx.clearRect(0, 0, W, H); }
    this.wctx.setTransform(this.scale, 0, 0, this.scale, 0, 0);
    this.rect(0, 0, W, H, pal.bg);
    this.drawStatus(d, pal, tMs);
    if (lay === 'bottom') {
      this.drawCurves(d, pal, tMs, 25, BOTTOM.y);
      this.drawParamsBottom(d, pal, tMs);
    } else if (lay === 'right') {
      this.drawCurves(d, pal, tMs, 25, LAYOUT.soft.y, RIGHT.x);
      this.drawParamsRight(d, pal, tMs);
    } else {
      this.drawParams(d, pal, tMs);
      if (s.mode === 'monitor' && (s.panel === 'trendGraph' || s.panel === 'trendTable')) this.drawTrend(d, pal);
      else if (s.mode === 'monitor' && s.panel === 'rekg') this.drawRekg(d, pal, tMs);
      else if (s.mode === 'monitor' && s.panel === 'lz') this.drawLz(d, pal, tMs);
      else {
        const lower = s.mode !== 'monitor' || s.panel === 'nibd';
        this.drawCurves(d, pal, tMs, LAYOUT.curves.y, lower ? 263 : LAYOUT.curves.end);
        if (s.mode === 'aed' || s.mode === 'manual') this.drawDefiPanel(d, tMs);
        if (s.mode === 'pacer') this.drawPacerPanel(d, tMs);
        if (s.mode === 'monitor' && s.panel === 'nibd') this.drawNibdPanel(d, pal, tMs);
      }
    }
    this.drawSoftkeys(d, pal);
    this.drawOverlay(d, pal, tMs);
    this.drawMessage(d, tMs);
    this.drawSimMark(tMs);
  }

  /** Startbildschirm: nicht dokumentiert (V-BOOT-01) → neutrale Darstellung */
  // ─────────── Ein-/Ausschaltbildschirm (Fotos Mattsee 2026-12) ───────────
  /** Einschalten: Logo rot, unten links Startmeldungen mit Sanduhr */
  private drawBoot(tMs: number) {
    const d = this.dev();
    const mode = { monitor: 'Monitor mode', aed: 'AED mode', manual: 'Manual mode', pacer: 'Pacer mode' }[d.s.mode]; // AED/Manuell: Wortlaut ANNAHME
    this.splash('#c8102e', ['Starting System', mode, 'Performing Self-Test...']);
    this.drawSimMark(tMs);
  }
  /** Ausschalten: Logo grau, unten links „Shutdown...“ mit Sanduhr */
  private drawShutdown() {
    this.splash('#6b6f73', ['Shutdown...']);
  }
  private splash(logo: string, lines: string[]) {
    const g = this.ctx;
    const bg = g.createLinearGradient(0, 0, W, H);
    bg.addColorStop(0, '#f1f5f8');
    bg.addColorStop(0.5, '#e4edf3');
    bg.addColorStop(1, '#eef3f6');
    g.fillStyle = bg;
    g.fillRect(0, 0, W, H);
    this.logo(W / 2, 228, logo);
    const lh = 12, y0 = H - 8 - (lines.length - 1) * lh;
    lines.forEach((l, i) => this.t(l, 6, y0 + i * lh, '#333', '10px DV', 'left'));
    const last = lines[lines.length - 1];
    g.font = '10px DV';
    this.hourglass(6 + g.measureText(last).width + 12, H - 9, '#333');
    this.t('© GS Elektromedizinische Geräte GmbH', W - 6, H - 8, '#333', '10px DV', 'right');
  }
  /** Schriftzug „corpuls“ mit den drei Kreissymbolen Monitor, Patient, Defibrillation */
  private logo(cx: number, cy: number, color: string) {
    const g = this.ctx;
    const r = 15, gap = 4, font = 'bold 30px DV';
    g.font = font;
    const tw = g.measureText('corpuls').width;
    const total = tw + 12 + 3 * (2 * r) + 2 * gap;
    const x0 = cx - total / 2;
    this.t('corpuls', x0, cy + 1, '#111', font, 'left');
    const c1 = x0 + tw + 12 + r, c2 = c1 + 2 * r + gap, c3 = c2 + 2 * r + gap;
    const disc = (x: number) => { g.fillStyle = color; g.beginPath(); g.arc(x, cy, r, 0, Math.PI * 2); g.fill(); };
    g.save();
    // Monitor: stilisiertes Auge
    disc(c1);
    g.fillStyle = '#fff';
    g.beginPath(); g.ellipse(c1, cy - 1, r * 0.8, r * 0.5, 0, Math.PI, 0); g.quadraticCurveTo(c1, cy + r * 0.55, c1 - r * 0.8, cy - 1); g.fill();
    g.fillStyle = color; g.beginPath(); g.arc(c1, cy - 1, r * 0.3, 0, Math.PI * 2); g.fill();
    // Patient: Kopf und Schultern
    disc(c2);
    g.fillStyle = '#fff';
    g.beginPath(); g.arc(c2, cy - r * 0.35, r * 0.3, 0, Math.PI * 2); g.fill();
    g.beginPath(); g.arc(c2, cy, r, 0, Math.PI * 2); g.clip();
    g.beginPath(); g.ellipse(c2, cy + r * 0.62, r * 0.55, r * 0.5, 0, 0, Math.PI * 2); g.fill();
    g.restore(); g.save();
    // Defibrillation: Herz mit Blitz
    disc(c3);
    const hx = c3, hy = cy, s = r * 0.62;
    g.fillStyle = '#fff';
    g.beginPath();
    g.moveTo(hx, hy + s * 0.95);
    g.bezierCurveTo(hx - s * 1.5, hy - s * 0.1, hx - s * 0.9, hy - s * 1.25, hx, hy - s * 0.45);
    g.bezierCurveTo(hx + s * 0.9, hy - s * 1.25, hx + s * 1.5, hy - s * 0.1, hx, hy + s * 0.95);
    g.fill();
    g.fillStyle = color;
    g.beginPath();
    g.moveTo(hx + s * 0.25, hy - s * 0.6); g.lineTo(hx - s * 0.35, hy + s * 0.1); g.lineTo(hx, hy + s * 0.1);
    g.lineTo(hx - s * 0.2, hy + s * 0.65); g.lineTo(hx + s * 0.4, hy - s * 0.1); g.lineTo(hx + s * 0.05, hy - s * 0.1);
    g.closePath(); g.fill();
    g.restore();
  }
  private drawSimMark(tMs: number) {
    // Pflicht-Kennzeichnung als Simulationsgerät (Masterprompt §3) – dezent in der Statuszeile
    void tMs;
    this.rect(384, 5, 30, 15, RED);
    this.t('SIM', 399, 12.5, '#fff', 'bold 10px DV', 'center');
  }

  // ─────────── Status-/Alarmzeile (S. 39 Bild 4-2, S. 29 Bild 3-16) ───────────
  private drawStatus(d: Device, pal: Pal, tMs: number) {
    const s = d.s;
    const alarms = d.alarms.list(); // enthält die Modul-Systemalarme (quittierbar)
    const top = d.alarms.topActive(); // während der Alarmunterdrückung keine Alarmmeldung
    this.rect(0, 0, W, 25, pal.statusBg);
    const fg = pal.statusFg;
    if (d.alarms.suppressed(tMs / 1000)) {
      // Alarmunterdrückung (Taste Alarm lang): durchgestrichenes Alarmdreieck und „Alarm unterdrückt: 111 s“
      // links in der Statuszeile (Foto Mattsee 2026-12-14)
      const left = d.alarms.suppressedUntil - tMs / 1000;
      this.alarmTriangleCrossed(10, 13, fg);
      // Schrift wie die übrige Statuszeile, endet vor dem Uhrsymbol (x 236)
      const txt = Number.isFinite(left) ? `Alarm unterdrückt: ${Math.max(0, Math.ceil(left))} s` : 'Alarm unterdrückt';
      let px = 17; // wie die übrige Statuszeile (F.status), nicht fett (Original)
      for (; px > 11; px--) { this.ctx.font = `${px}px DV`; if (this.ctx.measureText("Alarm unterdrückt: 888 s").width <= 228 - 19) break; } // feste Größe, unabhängig von der Restzeit
      this.clipText(txt, 19, 13, fg, `${px}px DV`, 228 - 19);
    } else if (top) {
      // Alarmmeldung über die linke Hälfte der Statuszeile, weiße Schrift auf Alarmfarbe (Foto Mattsee)
      this.rect(0, 0, ALARM_W, 25, PRIO_BG[top.priority]);
      const n = alarms.filter((a) => a.active && !a.acknowledged).length;
      this.alarmTriangle(10, 13, '#fff');
      const marks = top.priority === 'high' ? '!!!' : top.priority === 'medium' ? '!!' : '!';
      this.t(marks, 19, 13, '#fff', 'bold 16px DV');
      this.ctx.font = 'bold 16px DV';
      const mx = 19 + this.ctx.measureText(marks).width + 7;
      this.clipText(`${top.text}${n > 1 ? ` (${n})` : ''}`, mx, 13, '#fff', F.status, ALARM_W - mx - 4);
    } else {
      this.clipText(s.patientName || 'Pat.ID n/a', 4, 13, fg, F.status, 222 - 4);
    }
    // Uhrzeit und Einsatzzeit (Sanduhr, m:ss) im 5-s-Wechsel (GAN S. 39, Foto Mattsee)
    const showClock = Math.floor(tMs / 5000) % 2 === 0;
    const run = Math.max(0, Math.floor((tMs - s.poweredOnAt) / 1000));
    const runTxt = run >= 3600 ? hms(run) : `${Math.floor(run / 60)}:${String(run % 60).padStart(2, '0')}`;
    if (!top) {
      if (showClock) this.clockIcon(236, 13, fg, false); else this.hourglass(236, 13, fg);
      this.t(showClock ? nowHms() : runTxt, 249, 13, fg, F.status);
    }
    this.commsIcons(d, fg, tMs);
    // Stromversorgung: Netzstecker bzw. Akku mit Restlaufzeit
    if (s.modules.mains) this.plug(452, 13, fg); else this.battery(448, 6, fg, s.modules.batt.mon);
    const mins = Math.round((Math.min(s.modules.batt.mon, s.modules.batt.defi) / 100) * 520);
    this.t(s.modules.mains ? `${s.modules.batt.mon} %` : `${mins} min`, 463, 13, fg, F.status);
    this.moduleIcon(d, 548, 12.5, fg, tMs);
  }
  /** Symbole der Datenschnittstellen (GAN Anhang A): Offline-Modus (Flugzeug), Funknetz, Bluetooth, R-EKG-Übertragung.
   *  Blinkend = Verbindung wird aufgebaut; Kreuz = nicht möglich; Strich = vom Anwender getrennt */
  private commsIcons(d: Device, fg: string, tMs: number) {
    const c = d.comms;
    const blinkOn = Math.floor(tMs / 500) % 2 === 0;
    const g = this.ctx;
    // Plätze links und rechts der SIM-Marke (384–414), vor dem Akku (448)
    const slots = [351, 368, 424, 440];
    let si = 0;
    const next = () => slots[Math.min(si++, slots.length - 1)];
    let x = next();
    const mark = (st: string, cx: number) => {
      g.strokeStyle = fg; g.lineWidth = 1.6;
      if (st === 'failed') { g.beginPath(); g.moveTo(cx - 5, 6); g.lineTo(cx + 5, 20); g.moveTo(cx + 5, 6); g.lineTo(cx - 5, 20); g.stroke(); }
      if (st === 'disconnected') { g.beginPath(); g.moveTo(cx - 6, 20); g.lineTo(cx + 6, 6); g.stroke(); }
    };
    if (c.offline) {
      // Flugzeug
      g.fillStyle = fg;
      g.beginPath();
      g.moveTo(x - 7, 13); g.lineTo(x + 7, 13); g.lineTo(x + 8, 11.5); g.lineTo(x + 2, 11.5); g.lineTo(x - 2, 5); g.lineTo(x - 4, 5); g.lineTo(x - 1, 11.5);
      g.lineTo(x - 5, 11.5); g.lineTo(x - 7, 9); g.lineTo(x - 8, 9); g.lineTo(x - 7, 13);
      g.lineTo(x - 8, 17); g.lineTo(x - 7, 17); g.lineTo(x - 5, 14.5); g.lineTo(x - 1, 14.5); g.lineTo(x - 4, 21); g.lineTo(x - 2, 21); g.lineTo(x + 2, 14.5); g.lineTo(x + 8, 14.5); g.closePath(); g.fill();
      x = next();
    }
    if (c.tm !== 'none' && (c.tm !== 'connecting' || blinkOn)) { this.antenna(x, 13, fg); mark(c.tm, x); x = next(); }
    else if (c.tm === 'connecting') x = next();
    const bt = c.btPending ? 'connecting' : c.bt;
    if (bt !== 'none' && (bt !== 'connecting' || blinkOn)) {
      // Bluetooth-Rune
      g.strokeStyle = fg; g.lineWidth = 1.5;
      g.beginPath(); g.moveTo(x - 4, 8.5); g.lineTo(x + 4, 16.5); g.lineTo(x, 20.5); g.lineTo(x, 5.5); g.lineTo(x + 4, 9.5); g.lineTo(x - 4, 17.5); g.stroke();
      mark(bt, x); x = next();
    } else if (bt === 'connecting') x = next();
    if (c.rekgTx) {
      // R-EKG-Übertragung: Blatt mit Zacke; Haken = erfolgreich, Kreuz = fehlgeschlagen
      g.strokeStyle = fg; g.lineWidth = 1.2;
      g.strokeRect(x - 6, 6, 12, 14);
      g.beginPath(); g.moveTo(x - 5, 14); g.lineTo(x - 2, 14); g.lineTo(x - 1, 9); g.lineTo(x + 1, 18); g.lineTo(x + 2, 14); g.lineTo(x + 5, 14); g.stroke();
      if (c.rekgTx.state === 'ok') { g.lineWidth = 2; g.beginPath(); g.moveTo(x + 3, 19); g.lineTo(x + 6, 22); g.lineTo(x + 11, 15); g.stroke(); }
      if (c.rekgTx.state === 'fail') mark('failed', x);
      if (c.rekgTx.state === 'running' && !blinkOn) this.rect(x - 7, 5, 14, 16, PAL[d.s.colors].statusBg);
    }
  }
  private plug(x: number, y: number, c: string) {
    const g = this.ctx;
    g.fillStyle = c;
    g.fillRect(x - 2.5, y - 7, 1.5, 4); g.fillRect(x + 1, y - 7, 1.5, 4);
    g.beginPath(); g.moveTo(x - 4.5, y - 3); g.lineTo(x + 4.5, y - 3); g.lineTo(x + 4.5, y + 1); g.lineTo(x + 1.5, y + 4); g.lineTo(x - 1.5, y + 4); g.lineTo(x - 4.5, y + 1); g.closePath(); g.fill();
    g.fillRect(x - 0.75, y + 4, 1.5, 4);
  }
  private hourglass(x: number, y: number, c: string) {
    const g = this.ctx;
    g.strokeStyle = c; g.fillStyle = c; g.lineWidth = 1.2;
    g.beginPath(); g.moveTo(x - 4, y - 6); g.lineTo(x + 4, y - 6); g.lineTo(x - 4, y + 6); g.lineTo(x + 4, y + 6); g.closePath(); g.stroke();
    g.beginPath(); g.moveTo(x - 2, y + 5); g.lineTo(x + 2, y + 5); g.lineTo(x, y + 2); g.closePath(); g.fill();
  }
  private clipText(s: string, x: number, y: number, color: string, font: string, maxW: number) {
    const c = this.ctx;
    c.font = font;
    let txt = s;
    while (txt.length > 1 && c.measureText(txt).width > maxW) txt = txt.slice(0, -2) + '…';
    this.t(txt, x, y, color, font);
  }
  private alarmTriangle(x: number, y: number, c: string) {
    const g = this.ctx;
    g.strokeStyle = c; g.lineWidth = 1.3;
    g.beginPath(); g.moveTo(x, y - 6); g.lineTo(x + 6.5, y + 5); g.lineTo(x - 6.5, y + 5); g.closePath(); g.stroke();
  }
  private prioBox(x: number, y: number, p: AlarmRecord['priority']) {
    const bg = p === 'high' ? '#c50000' : p === 'medium' ? '#7b7b00' : '#0000a5';
    const fg = p === 'high' ? '#ffdb3a' : '#ffffff';
    this.rect(x, y, 28, 19, bg);
    this.t(p === 'high' ? '!!!' : p === 'medium' ? '!!' : '!', x + 14, y + 10, fg, 'bold 14px DV', 'center');
  }
  private clockIcon(x: number, y: number, c: string, stopwatch: boolean) {
    const g = this.ctx;
    g.strokeStyle = c; g.lineWidth = 1.2;
    g.beginPath(); g.arc(x, y, 6, 0, Math.PI * 2); g.stroke();
    g.beginPath(); g.moveTo(x, y); g.lineTo(x + (stopwatch ? 0 : 3), y - 4); g.stroke();
    if (stopwatch) { g.beginPath(); g.moveTo(x - 2, y - 8); g.lineTo(x + 2, y - 8); g.stroke(); }
  }
  /** Alarmdreieck mit Kreuz: Alarme unterdrückt (Foto Mattsee) */
  private alarmTriangleCrossed(x: number, y: number, c: string) {
    this.alarmTriangle(x, y, c);
    const g = this.ctx;
    g.beginPath(); g.moveTo(x - 4.5, y - 1); g.lineTo(x + 6.5, y + 5); g.moveTo(x + 4.5, y - 1); g.lineTo(x - 6.5, y + 5); g.stroke();
  }
  private antenna(x: number, y: number, c: string) {
    const g = this.ctx;
    g.strokeStyle = c; g.lineWidth = 1.5;
    g.beginPath(); g.moveTo(x, y - 2); g.lineTo(x, y + 8); g.stroke();
    g.beginPath(); g.arc(x, y - 3, 4, Math.PI * 0.8, Math.PI * 2.2); g.stroke();
  }

  private battery(x: number, y: number, c: string, pct: number) {
    this.frame(x, y + 1, 8, 13, c);
    this.rect(x + 2, y - 1, 4, 2, c);
    const h = Math.round((pct / 100) * 9);
    this.rect(x + 2, y + 12 - h, 4, h, c);
  }
  /**
   * Verbindungszustand der Module (GAN Tab. 4-2, Fotos Mattsee): drei runde Plaketten Monitoreinheit (Person),
   * Patientenbox (Ring mit Punkt) und Defibrillator/Schrittmacher (Herz mit Blitz). Plakette in Schriftfarbe der
   * Statuszeile, Motiv in deren Hintergrundfarbe (hell: schwarz/weiß, dunkel: weiß/grau).
   * Verbindung: Balken = Infrarot (mechanisch), Wellen = Funk, „=“ = Ad-hoc, „X“ = keine Verbindung (Ad-hoc),
   * ausgegraute Plakette = Modul nicht verfügbar. Wellen/Balken blinken beim Verbindungsaufbau (nicht simuliert).
   */
  private moduleIcon(d: Device, _x: number, y: number, fg: string, tMs: number) {
    void tMs;
    const m = d.s.modules;
    const pal = PAL[d.s.colors];
    // Motivfarbe: hell = Hintergrund der Statuszeile, dunkel = dunkelgrau auf weißer Plakette (Foto)
    const bg = pal.statusFg === '#ffffff' ? '#55585c' : pal.statusBg;
    const g = this.ctx;
    const R = 9.5;
    const cx = [557, 592, 627];
    const off = (l: Link) => l === 'none' && !m.adhoc;
    const disc = (x: number, dim: boolean) => {
      g.fillStyle = dim ? pal.statusBg : fg; g.beginPath(); g.arc(x, y, R, 0, Math.PI * 2); g.fill();
      if (dim) { g.strokeStyle = '#8a8a8a'; g.lineWidth = 1.2; g.stroke(); }
    };
    const link = (x1: number, x2: number, l: Link, dir: 1 | -1) => {
      g.fillStyle = fg; g.strokeStyle = fg;
      if (l === 'ir' && !m.adhoc) { g.fillRect(x1, y - 2.5, x2 - x1, 5); return; }
      if (l === 'ir' || (l === 'radio' && m.adhoc)) { g.fillRect(x1 + 1, y - 3.5, x2 - x1 - 2, 2); g.fillRect(x1 + 1, y + 1.5, x2 - x1 - 2, 2); return; }
      if (l === 'radio') {
        g.lineWidth = 1.3;
        const mid = (x1 + x2) / 2;
        for (let k = -1; k <= 1; k++) { const ax = mid + k * 4 + dir * 5; g.beginPath(); g.arc(ax, y, 5.5, dir > 0 ? Math.PI * 0.72 : -Math.PI * 0.28, dir > 0 ? Math.PI * 1.28 : Math.PI * 0.28); g.stroke(); }
        return;
      }
      if (m.adhoc) this.t('X', (x1 + x2) / 2, y + 0.5, fg, 'bold 13px DV', 'center');
    };
    link(cx[0] + R - 1, cx[1] - R + 1, m.pbox, 1);
    link(cx[1] + R - 1, cx[2] - R + 1, m.defi, -1);
    // Monitoreinheit: Person (Kopf + Schultern)
    disc(cx[0], false);
    g.fillStyle = bg;
    g.beginPath(); g.arc(cx[0], y - 3.6, 2.9, 0, Math.PI * 2); g.fill();
    g.beginPath(); g.moveTo(cx[0] - 6.5, y + 6.2); g.lineTo(cx[0] - 6.5, y + 3); g.quadraticCurveTo(cx[0] - 6, y - 0.4, cx[0] - 2.5, y - 0.4); g.lineTo(cx[0] + 2.5, y - 0.4); g.quadraticCurveTo(cx[0] + 6, y - 0.4, cx[0] + 6.5, y + 3); g.lineTo(cx[0] + 6.5, y + 6.2); g.closePath(); g.fill();
    // Patientenbox: Ring mit Punkt und Kappe
    const pOff = off(m.pbox);
    disc(cx[1], pOff);
    const pc = pOff ? '#8a8a8a' : bg;
    g.strokeStyle = pc; g.fillStyle = pc; g.lineWidth = 1.8;
    g.beginPath(); g.arc(cx[1], y + 1.2, 4.2, 0, Math.PI * 2); g.stroke();
    g.beginPath(); g.arc(cx[1], y + 1.2, 1.3, 0, Math.PI * 2); g.fill();
    g.beginPath(); g.moveTo(cx[1] - 7.2, y - 1.5); g.quadraticCurveTo(cx[1], y - 10.5, cx[1] + 7.2, y - 1.5); g.quadraticCurveTo(cx[1], y - 5.2, cx[1] - 7.2, y - 1.5); g.fill();
    // Defibrillator/Schrittmacher: Herz mit Blitz
    const dOff = off(m.defi);
    disc(cx[2], dOff);
    const hx = cx[2], hc = dOff ? '#8a8a8a' : bg;
    g.fillStyle = hc;
    g.beginPath(); g.arc(hx - 3.4, y - 2.2, 3.9, 0, Math.PI * 2); g.fill();
    g.beginPath(); g.arc(hx + 3.4, y - 2.2, 3.9, 0, Math.PI * 2); g.fill();
    g.beginPath(); g.moveTo(hx - 7.1, y - 0.6); g.lineTo(hx + 7.1, y - 0.6); g.lineTo(hx, y + 7.2); g.closePath(); g.fill();
    g.fillStyle = dOff ? pal.statusBg : fg;
    g.beginPath(); g.moveTo(hx + 1.6, y - 4.5); g.lineTo(hx - 2.6, y + 1); g.lineTo(hx + 0.2, y + 1); g.lineTo(hx - 1.6, y + 5.5); g.lineTo(hx + 2.8, y - 0.6); g.lineTo(hx + 0.1, y - 0.6); g.closePath(); g.fill();
  }

  // ─────────── Parameterfelder (S. 51, Bild 6-34) ───────────
  private paramColor(id: string, pal: Pal, d?: Device) {
    // IBD-Kanäle rot, Hirndruck braun (GAN Bild 6-37; Farbzuordnung nach Messort ANNAHME)
    const ch = ibpChannel(id);
    if (ch) return d?.ibpLabels[ch - 1] === 'ICP' ? pal.icp : pal.ibp;
    if (id === 'HF') return pal.hf;
    if (id === 'SpO2' || id === 'PP' || id === 'Pi') return pal.spo2;
    if (id.startsWith('NIBD')) return pal.nibd;
    if (id === 'CO2' || id === 'AF') return pal.co2;
    if (id === 'CPR') return pal.cpr;
    return pal.temp;
  }

  private drawParams(d: Device, pal: Pal, tMs: number) {
    const s = d.s;
    const v = d.view();
    const items = d.focusItems();
    const P = LAYOUT.params;
    this.rect(0, P.y + P.h, W, 2, pal.sep);
    v.params.slice(0, 5).forEach((id, i) => {
      const x = i * P.w;
      const focused = s.focus !== null && items[s.focus]?.kind === 'param' && items[s.focus].id === id;
      this.drawParamField(d, pal, id, x, P.y, P.w - 1, P.h, focused, tMs);
      if (i) this.rect(x - 1, P.y, 1, P.h, pal.sep);
    });
  }

  // ─────────── Ansicht „Standard“: vier große Felder unten (Foto Mattsee) ───────────
  private drawParamsBottom(d: Device, pal: Pal, tMs: number) {
    const v = d.view();
    const items = d.focusItems();
    const y = BOTTOM.y, h = LAYOUT.soft.y - y, w = W / BOTTOM.n;
    this.rect(0, y - 1, W, 1, pal.sep);
    v.params.slice(0, BOTTOM.n).forEach((id, i) => {
      const x = Math.round(i * w);
      const focused = d.s.focus !== null && items[d.s.focus]?.kind === 'param' && items[d.s.focus].id === id;
      this.drawParamBig(d, pal, id, x, y, Math.round(w) - 1, h, focused, tMs);
      if (i) this.rect(x - 1, y, 1, h, pal.sep);
    });
  }

  /** Feldfarbe/-hintergrund inkl. Alarmumkehr (GAN S. 29) */
  private fieldColors(d: Device, pal: Pal, id: string, focused: boolean) {
    const lk = paramLimitKey(id);
    let col = this.paramColor(id, pal, d);
    let bg = focused ? pal.focus : pal.bg;
    const vk = this.violatedKey(d, lk);
    if (vk && !d.defibMode()) { bg = PRIO_BG[d.alarms.priorityOf(vk)]; col = '#fff'; } // Feld in Alarmfarbe, weiße Schrift
    return { col, bg, lim: lk ? d.alarms.limits[lk] : null };
  }
  /** verletzte Grenze des Feldes; bei NIBD/IBD systolisch oder diastolisch */
  private violatedKey(d: Device, lk: LimitKey | null): LimitKey | null {
    if (!lk) return null;
    if (d.alarms.violated(lk)) return lk;
    const dia = lk.endsWith('sys') ? (lk.replace('sys', 'dia') as LimitKey) : null;
    return dia && d.alarms.violated(dia) ? dia : null;
  }
  private alarmGlyph(d: Device, id: string, x: number, y: number, col: string, size: number) {
    const lk = paramLimitKey(id === 'MAD' ? 'NIBD' : id);
    const off = d.defibMode() || (lk ? !d.alarms.limits[lk].on : false);
    if (off) { this.glyphBell(x, y, size - 3, col, true); return; }
    // Alarmsymbol: Dreieck mit Glocke (umrandet)
    const g = this.ctx;
    const r = size / 2;
    g.strokeStyle = col; g.lineWidth = 1.1;
    g.beginPath(); g.moveTo(x, y - r); g.lineTo(x + r * 1.05, y + r * 0.8); g.lineTo(x - r * 1.05, y + r * 0.8); g.closePath(); g.stroke();
    g.beginPath(); g.arc(x, y + r * 0.15, r * 0.32, Math.PI, 0); g.lineTo(x + r * 0.32, y + r * 0.5); g.lineTo(x - r * 0.32, y + r * 0.5); g.closePath(); g.stroke();
  }
  private limits(id: string, lim: { high: number | null; low: number | null } | null, xr: number, y1: number, y2: number, col: string) {
    if (!lim || id.startsWith('NIBD') || ibpChannel(id)) return;
    const fmt = (v: number | null) => (v === null ? '--' : id.startsWith('T') ? v.toFixed(1).replace('.', ',') : String(v));
    this.t(fmt(lim.high), xr, y1, col, F.limit, 'right');
    this.t(fmt(lim.low), xr, y2, col, F.limit, 'right');
  }
  /** kein Messwert: zwei gefüllte Balken („▬ ▬“) wie am Gerät */
  private noValue(cx: number, cy: number, bw: number, bh: number, gap: number, col: string) {
    this.rect(Math.round(cx - gap / 2 - bw), Math.round(cy - bh / 2), bw, bh, col);
    this.rect(Math.round(cx + gap / 2), Math.round(cy - bh / 2), bw, bh, col);
  }
  /** große Ziffern zentriert */
  private bigC(s: string, cx: number, yMid: number, color: string, digitH: number, xScale = 0.82) {
    const c = this.ctx;
    c.font = `bold ${Math.round(digitH / 0.729)}px DVC`;
    this.big(s, cx + (c.measureText(s).width * xScale) / 2, yMid, color, digitH, xScale);
  }
  private stars(q: number | undefined) {
    const n = q ?? 0;
    return '★★★'.slice(0, n) + '☆☆☆'.slice(0, 3 - n);
  }
  private unitOf(id: string) {
    if (ibpChannel(id)) return 'mmHg';
    return ({ HF: '1/min', SpO2: '%', PP: '1/min', NIBD: 'mmHg', MAD: 'mmHg', CO2: 'mmHg', AF: '1/min', T1: '°C', T2: '°C', Pi: '' } as Record<string, string>)[id] ?? '';
  }

  private drawParamBig(d: Device, pal: Pal, id: string, x: number, y: number, w: number, h: number, focused: boolean, tMs: number) {
    const { col, bg, lim } = this.fieldColors(d, pal, id, focused);
    this.rect(x, y, w, h, bg);
    this.t(id, x + 6, y + 19, col, 'bold 19px DV');
    // IBD: Messort zwischen Kanal und Einheit (GAN Bild 6-37)
    this.t(this.unitOf(id), x + 6, ibpChannel(id) ? y + 58 : y + 43, col, '9px DV');
    this.alarmGlyph(d, id, x + w - 11, y + 10, col, 13);
    this.limits(id, lim, x + w - 6, y + 29, y + 42, col);
    const cx = x + w / 2, cy = y + 109;
    const v = this.paramValue(d, id);
    const ibpCh = ibpChannel(id);
    if (ibpCh) {
      this.t(`(${d.ibpLabels[ibpCh - 1]})`, x + 6, y + 41, col, 'bold 13px DV');
      if (v.text === 'NON CAL') { this.t('NON CAL', cx, cy - 10, col, 'bold 22px DV', 'center'); return; }
      this.bigC(v.text, cx - 2, y + 87, col, 28, 0.9);
      if (v.sub) this.t(v.sub, cx, y + 117, col, '19px DV', 'center');
      return;
    }
    if (id === 'NIBD') {
      const n = d.monitor.nibd;
      this.bigC(v.text, cx - 2, y + 87, col, 28, 0.9);
      if (v.sub) this.t(v.sub, x + 43, y + 117, col, '19px DV', 'center');
      if (n.phase === 'idle') this.t(this.stars(v.stars).split('').join(' '), x + 111, y + 117, col, '17px DV', 'center');
      if (n.auto && n.nextAt !== null) {
        const rem = Math.max(0, Math.round(n.nextAt - tMs / 1000));
        this.t(`${Math.floor(rem / 60)}:${String(rem % 60).padStart(2, '0')}`, x + 6, y + 60, col, '11px DV');
      }
      return;
    }
    if (id === 'SpO2') {
      const q = d.monitor.measured.spo2Quality;
      this.frame(x + 46, y + 38, 60, 9, col);
      if (q > 0) this.rect(x + 48, y + 40, Math.round(56 * q), 5, col);
    }
    if (v.text === '--') this.noValue(cx, cy, 17, 11, 8, col);
    else this.bigC(v.text, cx, cy - 4, col, 52, 0.82);
  }

  // ─────────── Ansicht „Intensiv“: Parameterspalte rechts (Foto Mattsee) ───────────
  private drawParamsRight(d: Device, pal: Pal, tMs: number) {
    const v = d.view();
    const items = d.focusItems();
    const y0 = 25, y1 = LAYOUT.soft.y, x = RIGHT.x;
    this.rect(x - 1, y0, 1, y1 - y0, pal.sep);
    const n = RIGHT.rows;
    v.params.slice(0, n).forEach((id, i) => {
      const top = Math.round(y0 + ((y1 - y0) * i) / n);
      const bot = Math.round(y0 + ((y1 - y0) * (i + 1)) / n);
      const focused = d.s.focus !== null && items[d.s.focus]?.kind === 'param' && items[d.s.focus].id === id;
      this.drawParamSide(d, pal, id, x, top, RIGHT.w, bot - top - 1, focused, tMs);
      this.rect(x, bot - 1, RIGHT.w, 1, pal.sep);
    });
  }

  private drawParamSide(d: Device, pal: Pal, id: string, x: number, y: number, w: number, h: number, focused: boolean, tMs: number) {
    const fc = this.fieldColors(d, pal, id === 'MAD' ? 'NIBD' : id, focused);
    const { bg, lim } = fc;
    let col = fc.col;
    if (id === 'Uhrzeit' || id === 'Stoppuhr') col = focused ? '#000' : pal.fg;
    this.rect(x, y, w, h, bg);
    const lbl = 'bold 13px DV';
    const yb = y + h - 7;
    if (id === 'Uhrzeit' || id === 'Stoppuhr') {
      this.t(id, x + 5, y + 10, col, lbl);
      if (id === 'Uhrzeit') this.clockIcon(x + w - 10, y + 10, col, false);
      else this.clockIcon(x + w - 10, y + 11, col, true);
      const txt = id === 'Uhrzeit' ? nowHms() : hms(Math.floor(d.stopwatchMs(tMs) / 1000));
      this.t(txt, x + w / 2 + 6, y + h / 2 + 9, col, 'bold 19px DVC', 'center');
      return;
    }
    this.alarmGlyph(d, id, x + w - 10, y + 9, col, 12);
    const v = this.paramValue(d, id);
    const ibpCh = ibpChannel(id);
    if (ibpCh) {
      this.t(id, x + 5, y + 10, col, lbl);
      this.t(`(${d.ibpLabels[ibpCh - 1]})`, x + 5, y + 24, col, 'bold 11px DV');
      this.t('mmHg', x + 5, yb, col, '9px DV');
      if (v.text === 'NON CAL') { this.t('NON CAL', x + 84, y + h / 2 + 1, col, 'bold 12px DV', 'center'); return; }
      this.t(v.text, x + 84, y + 12, col, v.text === '--/--' ? 'bold 13px DV' : 'bold 16px DVC', 'center');
      if (v.sub) this.t(v.sub, x + 84, y + 32, col, '14px DV', 'center');
      return;
    }
    if (id === 'NIBD') {
      const n = d.monitor.nibd;
      this.t('NIBD', x + 5, y + 10, col, lbl);
      this.t('mmHg', x + 5, yb, col, '9px DV');
      this.t(v.text, x + 82, y + 12, col, v.text === '--/--' ? 'bold 13px DV' : 'bold 16px DVC', 'center');
      if (v.sub) this.t(v.sub, x + 62, y + 32, col, '14px DV', 'center');
      if (n.phase === 'idle') this.t(this.stars(v.stars), x + w - 4, y + 32, col, '12px DV', 'right');
      return;
    }
    if (id === 'MAD') {
      const map = d.monitor.nibd.last?.map ?? null;
      this.t('NIBD☆', x + 5, y + 9, col, 'bold 12px DV');
      this.t('MAD ☆', x + 5, y + 23, col, 'bold 12px DV');
      this.t('mmHg☆', x + 5, y + 37, col, '9px DV');
      if (map === null) this.noValue(x + 77, y + h / 2 + 2, 9, 4, 3, col);
      else this.big(String(map), x + w - 26, y + h / 2 + 2, col, 21, 0.82);
      return;
    }
    if (id === 'AF') {
      this.t('AF', x + 5, y + 10, col, lbl);
      this.t('CO2', x + 5, y + 24, col, lbl);
    } else this.t(id, x + 5, y + 10, col, lbl);
    this.t(this.unitOf(id), x + 5, yb, col, '9px DV');
    if (id === 'SpO2') {
      const q = d.monitor.measured.spo2Quality;
      this.frame(x + 18, y + h - 12, 28, 8, col);
      if (q > 0) this.rect(x + 20, y + h - 10, Math.round(24 * q), 4, col);
    }
    this.limits(id, lim, x + w - 3, y + 23, y + 36, col);
    if (v.text === '--') this.noValue(x + 77, y + h / 2 - 1, 9, 4, 3, col);
    else this.big(v.text, x + w - 26, y + h / 2, col, 22, v.text.length > 2 ? 0.74 : 0.82);
  }

  private paramValue(d: Device, id: string): { text: string; sub?: string; stars?: number } {
    const m = d.monitor.measured;
    const dash = '--';
    const ch = ibpChannel(id);
    if (ch) {
      const st = d.monitor.ibpStatus(ch);
      // nicht kalibriert (auch während der 5-s-Kalibrierung): „NON CAL“ (GAN S. 151)
      if (st === 'noncal' || st === 'cal') return { text: 'NON CAL' };
      const v = m.ibp[ch - 1];
      return v ? { text: `${v.sys}/${v.dia}`, sub: `(${v.mean})` } : { text: '--/--', sub: '(--)' };
    }
    const num = (v: number | null) => (v === null ? dash : String(v));
    switch (id) {
      case 'HF': return { text: m.hf === null ? dash : m.hf === 0 && d.physio.state.rhythm === 'ASY' ? '0' : String(m.hf) };
      case 'SpO2': return { text: num(m.spo2) };
      case 'PP': return { text: num(m.pp) };
      case 'CO2': return { text: num(m.etco2) };
      case 'AF': return { text: num(m.af) };
      case 'CPR': return { text: num(d.monitor.cprRate()) };
      case 'Pi': return { text: m.pi === null ? dash : m.pi.toFixed(1).replace('.', ',') };
      case 'T1': return { text: m.t1 === null ? '--,-' : m.t1.toFixed(1).replace('.', ',') };
      case 'T2': return { text: m.t2 === null ? '--,-' : m.t2.toFixed(1).replace('.', ',') };
      case 'NIBD': {
        const n = d.monitor.nibd;
        if (!n.last) return { text: '--/--', sub: '(--)', stars: 0 };
        return { text: `${n.last.sys}/${n.last.dia}`, sub: `(${n.last.map})`, stars: n.last.quality };
      }
    }
    return { text: dash };
  }

  private drawParamField(d: Device, pal: Pal, id: string, x: number, y: number, w: number, h: number, focused: boolean, tMs: number) {
    const lk = paramLimitKey(id);
    const lim = lk ? d.alarms.limits[lk] : null;
    const violated = lk ? d.alarms.violated(lk) : false;
    let col = this.paramColor(id, pal, d);
    let bg = focused ? pal.focus : pal.bg;
    const vk = violated ? lk : this.violatedKey(d, lk);
    if (vk && !d.defibMode()) { bg = PRIO_BG[d.alarms.priorityOf(vk)]; col = '#fff'; } // Feld in Alarmfarbe, weiße Schrift
    this.rect(x, y, w, h, bg);
    // zweizeilige Beschriftung: „AF / CO2“ (AF aus der Kapnografie), „CPR / Freq.“ (Foto Mattsee)
    const label = id === 'CPR' ? 'CPR' : id;
    this.t(label, x + 3, y + 9, col, F.paramLabel);
    if (id === 'AF') this.t('CO2', x + 3, y + 23, col, F.paramLabel);
    if (id === 'CPR') this.t('Freq.', x + 3, y + 23, col, F.paramLabel);
    const ibpCh = ibpChannel(id);
    // IBD: Kanal, darunter Messort in Klammern, dann mmHg (GAN Bild 6-37)
    if (ibpCh) this.t(`(${d.ibpLabels[ibpCh - 1]})`, x + 3, y + 23, col, F.paramLabel);
    const unit = ibpCh ? 'mmHg' : { HF: '1/min', SpO2: '%', PP: '1/min', NIBD: 'mmHg', CO2: 'mmHg', AF: '1/min', T1: '°C', T2: '°C', Pi: '', CPR: '1/min' }[id] ?? '';
    this.t(unit, x + 3, y + 40, col, F.paramUnit);
    // Alarmsymbol: Glocke / durchgestrichen im Defi-Modus oder bei Alarm AUS
    const off = d.defibMode() || (lim ? !lim.on : false);
    if (id === 'CPR') this.t('100', x + w - 4, y + 39, col, F.limit, 'right'); // Zielfrequenz (Foto Mattsee), kein Alarm
    else if (off) this.glyphBell(x + w - 12, y + 9, 11, col, true);
    else this.t('△', x + w - 12, y + 9, col, 'bold 14px DV', 'center');
    // NIBD und IBD: nur das Alarmsymbol, keine Grenzwerte im Feld (GAN Bild 6-37)
    if (lim && !id.startsWith('NIBD') && !ibpChannel(id)) {
      const fmt = (v: number | null) => (v === null ? '--' : id.startsWith('T') ? v.toFixed(1).replace('.', ',') : String(v));
      this.t(fmt(lim.high), x + w - 4, y + 24, col, F.limit, 'right');
      this.t(fmt(lim.low), x + w - 4, y + 39, col, F.limit, 'right');
    }
    const v = this.paramValue(d, id);
    if (ibpCh) {
      if (v.text === 'NON CAL') this.t('NON CAL', x + w / 2 + 10, y + 26, col, 'bold 13px DV', 'center');
      else {
        this.bigFit(v.text, x + 44, x + w - 20, y + 14, col, 15, 0.8);
        if (v.sub) this.bigFit(v.sub, x + 36, x + w - 38, y + 33, col, 15, 0.8);
      }
      return;
    }
    if (id === 'NIBD') {
      const n = d.monitor.nibd;
      // Wert rechts neben „NIBD“ (bis vor das Alarmsymbol), MAD rechts neben „mmHg“ und links der Sterne
      this.bigFit(v.text, x + 40, x + w - 19, y + 14, col, 15, 0.8);
      if (v.sub) this.bigFit(v.sub, x + 36, x + 78, y + 33, col, 15, 0.8);
      if (v.stars !== undefined && n.phase === 'idle') this.t('★★★'.slice(0, v.stars) + '☆☆☆'.slice(0, 3 - v.stars), x + 81, y + 34, col, '12px DV');
      if (n.auto && n.nextAt !== null) {
        const rem = Math.max(0, Math.round(n.nextAt - tMs / 1000));
        this.t(`${Math.floor(rem / 60)}:${String(rem % 60).padStart(2, '0')}`, x + 3, y + 25, col, F.paramUnit);
      }
      return;
    }
    if (id === 'SpO2') {
      // Signalqualitätsbalken (S. 51)
      const q = d.monitor.measured.spo2Quality;
      this.frame(x + 20, y + 35, 40, 9, col);
      this.rect(x + 22, y + 37, Math.round(36 * q), 5, col);
    }
    this.big(v.text, x + (lim ? w - 25 : w - 6), y + 24, col, 28, v.text.length > 2 ? 0.74 : 0.82);
  }

  // ─────────── Kurven ───────────
  private curveDef(d: Device, id: string): { label: string; f: (ts: number) => number | null; min: number; max: number; mmPerS: number; color: keyof Pal; ecg: boolean; fill?: boolean; scale?: [number, number]; depth?: number[]; noncal?: boolean } {
    const mon = d.monitor;
    const speed = (k: string) => parseFloat(String(d.cfg.get(k)).replace(',', '.')) || 25;
    const ampTxt = String(d.cfg.get('EKG.Einstellungen.amp')).replace('x', '').replace(',', '.');
    const amp = d.defibMode() ? 1 : Number(ampTxt) || 1; // Defi: 10 mm/mV fest (GAN S. 71)
    const mvSpan = 94 / (10 * PX_PER_MM * amp); // Zeilenhöhe in mV
    // CPR-Kurve: Kompressionstiefe nach unten, Zielbereich 5,0–6,0 cm gestrichelt (Foto Mattsee)
    if (id === 'CPR') return { label: 'CPR', f: (t) => { const v = mon.cprDepth(t); return v === null ? null : -v; }, min: -6.75, max: 0, mmPerS: speed('EKG.Einstellungen.speed'), color: 'cpr', ecg: false, depth: [5, 6] };
    const ibpCh = ibpChannel(id);
    if (ibpCh) {
      // Skala aus den IBD-Einstellungen (GAN Tab. 7-10). „Auto“ wählt den kleinsten positiven Bereich mit ≥ 30 %
      // Reserve über dem systolischen Wert (ANNAHME; passt zu GAN Bild 6-37: 118/79 → 0–180, Marke 90)
      const sc = String(d.cfg.get(`IBD.Einstellungen.scale${ibpCh}`));
      const v = mon.measured.ibp[ibpCh - 1];
      const [lo, hi] = sc === 'Auto'
        ? [0, [30, 60, 120, 180, 300].find((x) => x >= (v?.sys ?? 120) * 1.3) ?? 300]
        : sc.split(' - ').map(Number);
      const top = hi || 180;
      const label = `${id} (${d.ibpLabels[ibpCh - 1]})`;
      return { label, f: (t) => mon.ibp(ibpCh, t), min: (lo || 0) * 1.05, max: top * 1.05, mmPerS: speed('IBD.Einstellungen.speed'), color: d.ibpLabels[ibpCh - 1] === 'ICP' ? 'icp' : 'ibp', ecg: false, scale: [0, top / 2], noncal: mon.ibpStatus(ibpCh) === 'noncal' || mon.ibpStatus(ibpCh) === 'cal' };
    }
    if (id === 'Pleth') {
      // Talpunkte der Pulskurve auf die strichlierte Grundlinie legen: tiefster Wert der letzten 1,5 s abziehen
      let floor: number | null = null;
      const f = (t: number) => {
        const v = mon.pleth(t);
        if (v === null) return null;
        if (floor === null) { floor = v; for (let k = 1; k <= 20; k++) floor = Math.min(floor, mon.pleth(t - k * 0.075) ?? floor); }
        return v - floor;
      };
      return { label: 'Pleth', f, min: -0.1, max: 1.35, mmPerS: speed('Oximetrie.Einstellungen.speed'), color: 'pleth', ecg: false };
    }
    if (id === 'CO2') {
      const sc = String(d.cfg.get('CO2.Einstellungen.scale')).split(' - ').map(Number);
      return { label: 'CO2', f: (t) => mon.co2(t), min: 0, max: (sc[1] || 60) * 1.15, mmPerS: speed('CO2.Einstellungen.speed'), color: 'co2', ecg: false, fill: true, scale: [0, sc[1] === 60 ? 30 : Math.round((sc[1] || 60) / 2)] };
    }
    let lead: Lead = id as Lead;
    let label = id;
    // Auto II/DE (Standard beim Start): Beschriftung zeigt immer die automatisch gewählte Ableitung, auch im Monitor-Modus
    // automatische Ableitung (DE, sonst II) ist immer mit „DEauto“ beschriftet (Foto Mattsee)
    if (id === 'II/DE') { lead = mon.autoLead(); label = 'DEauto'; }
    // isoelektrische Linie in der Zeilenmitte: liegt auf der strichlierten Linie (wie ohne Signal, Foto Mattsee)
    return { label, f: (t) => mon.ecg(lead, t), min: -mvSpan * 0.5, max: mvSpan * 0.5, mmPerS: speed('EKG.Einstellungen.speed'), color: 'ecg', ecg: true };
  }

  private drawCurves(d: Device, pal: Pal, tMs: number, y0: number, y1: number, x1 = W, max = 99) {
    const v = d.view();
    const ids = (d.s.mode === 'monitor' ? v.curves : v.curves.slice(0, 3)).slice(0, max);
    const n = Math.max(1, ids.length);
    const rowH = (y1 - y0 - (n - 1) * 2) / n;
    const items = d.focusItems();
    const ts = tMs / 1000;
    ids.forEach((id, i) => {
      const top = Math.round(y0 + i * (rowH + 2));
      const h = Math.round(rowH);
      if (i) this.rect(0, top - 2, x1, 2, pal.sep);
      const def = this.curveDef(d, id);
      const focused = d.s.focus !== null && items[d.s.focus]?.kind === 'curve' && items[d.s.focus].id === id;
      if (focused) this.rect(0, top, x1, h, pal.focus);
      this.dashedBase(def, top, h, pal, x1);
      this.sweep(`${id}#${i}`, def, top, h, ts, pal, x1);
      const k = this.scale;
      this.ctx.drawImage(this.wave, 0, top * k, x1 * k, h * k, 0, top, x1, h);
      this.t(def.label, 3, top + 9, pal[def.color], F.curve);
      if (def.ecg && i === 0 && d.cfg.get('EKG.Einstellungen.f20')) {
        // 20-Hz-Filter aktiv: umrahmte Kennung neben der Ableitung (Foto Mattsee)
        this.frame(128, top + 2, 38, 16, pal.ecg);
        this.t('20Hz', 147, top + 10.5, pal.ecg, '12px DV', 'center');
      }
      if (def.ecg) {
        // 1-mV-Eichzacke (S. 51) im Maßstab der Kurve, unterhalb der strichlierten Nulllinie: oberes Ende knapp
        // unter der Linie, Fußpunkte 1 mV tiefer, „1mV“ darunter (Foto Mattsee)
        const mv = (h - 8) / (def.max - def.min);
        const zero = top + h - 4 - ((0 - def.min) / (def.max - def.min)) * (h - 8);
        const hi = Math.round(zero) + 3, lo = Math.min(top + h - 12, Math.round(zero + 3 + mv));
        this.ctx.strokeStyle = pal.ecg; this.ctx.lineWidth = 1;
        this.ctx.beginPath(); this.ctx.moveTo(1, lo + 0.5); this.ctx.lineTo(4.5, lo + 0.5); this.ctx.lineTo(4.5, hi + 0.5); this.ctx.lineTo(13.5, hi + 0.5); this.ctx.lineTo(13.5, lo + 0.5); this.ctx.lineTo(17, lo + 0.5); this.ctx.stroke();
        this.t('1mV', 2, lo + 7, pal.ecg, '8px DV');
        if (i === 0) this.drawHeartAndMarkers(d, pal, top, h, tMs, def.label);
      }
      if (def.depth) {
        const yOf = (val: number) => top + h - 4 - ((-val - def.min) / (def.max - def.min)) * (h - 8);
        this.t('cm', 6, top + 21, pal[def.color], '8px DV');
        this.rect(4, top + 26, 1, yOf(def.depth[def.depth.length - 1]) - top - 26, pal[def.color]);
        for (const dv of def.depth) {
          this.rect(4, Math.round(yOf(dv)), 4, 1, pal[def.color]);
          this.t(dv.toFixed(1).replace('.', ','), 9, yOf(dv), pal[def.color], '8px DV');
        }
      }
      if (def.scale) {
        const yOf = (val: number) => top + h - 4 - ((val - def.min) / (def.max - def.min)) * (h - 8);
        const sc = pal[def.color];
        this.t('mmHg', 3, top + 21, sc, '8px DV');
        this.rect(13, top + 26, 1, h - 30, sc);
        this.t(String(def.scale[1]), 16, yOf(def.scale[1]), sc, '8px DV');
        this.t('0', 16, yOf(0), sc, '8px DV');
      }
      if (def.noncal) this.t('NON CAL', x1 / 2, top + h / 2, pal[def.color], 'bold 16px DV', 'center');
    });
  }

  private drawHeartAndMarkers(d: Device, pal: Pal, top: number, h: number, tMs: number, label: string) {
    // Herz rechts neben der Ableitungsbeschriftung (GAN Bild 4-2), nie darüber
    this.ctx.font = F.curve;
    const hx = Math.max(38, 3 + this.ctx.measureText(label).width + 12);
    const b = d.physio.lastQrs(tMs / 1000);
    if (b && tMs / 1000 - b.t < 0.18 && d.monitor.measured.hf !== null) this.glyphHeart(hx, top + 10, 14, pal.ecg);
    if (d.s.mode === 'pacer' && d.s.pacer.on && d.s.pacer.intensityMa > 0) {
      // „STIM“ blinkt bei Stimulation, steht bei eingeschaltetem, nicht stimulierendem Schrittmacher (GAN S. 87)
      const stim = d.stimulating(tMs);
      if (!stim || Math.floor(tMs / 400) % 2 === 0) { this.glyphHeart(hx + 19, top + 10, 10, pal.ecg); this.t('◆STIM', hx + 25, top + 10, pal.ecg, 'bold 12px DV'); }
    }
  }

  /** Strichlierte Linie unter der Kurve: bleibt immer stehen, auch wenn der Strahl darüberschreibt.
   *  Lage = Nulllinie der Kurve, damit die Kurve darauf läuft: EKG isoelektrisch (Mitte), Pleth/CO2 Grundlinie;
   *  CPR: Zielbereich 5,0/6,0 cm (Foto Mattsee). */
  private dashedBase(def: ReturnType<ScreenRenderer['curveDef']>, top: number, h: number, pal: Pal, x1: number) {
    const x0 = 30;
    const yOf = (v: number) => top + h - 4 - ((v - def.min) / (def.max - def.min)) * (h - 8);
    const ys = def.depth ? def.depth.map((dv) => yOf(-dv)) : [yOf(0)];
    this.ctx.fillStyle = pal[def.color];
    for (const ny of ys) for (let x = x0; x < x1 - 4; x += 6) this.ctx.fillRect(x, Math.round(ny), 3, 1);
  }

  /** Sweep-Darstellung: zeitbasiert, unabhängig von der Bildrate. Löschbalken vor dem Strahl. */
  private sweep(key: string, def: ReturnType<ScreenRenderer['curveDef']>, top: number, h: number, ts: number, pal: Pal, x1 = W) {
    let st = this.strips.get(key);
    const x0 = 30; // linker Rand (Beschriftung/Eichzacke)
    const xw = x1 - x0 - 4;
    const pxPerS = def.mmPerS * PX_PER_MM;
    const yOf = (v: number) => top + h - 4 - ((v - def.min) / (def.max - def.min)) * (h - 8);
    if (!st) { st = { key, lastX: 30, lastY: null, phase0: ts }; this.strips.set(key, st); this.wctx.clearRect(0, top, W, h); }
    const xNow = x0 + (((ts - st.phase0) * pxPerS) % xw);
    let steps = Math.round((xNow - st.lastX + xw) % xw);
    if (steps > xw / 2) steps = 0;
    const g = this.wctx;
    const color = pal[def.color];
    g.strokeStyle = color; g.fillStyle = color; g.lineWidth = 1.4;
    const d = this.dev();
    for (let k = 1; k <= steps; k++) {
      const x = x0 + ((st.lastX - x0 + k) % xw);
      const t = ts - (steps - k) / pxPerS;
      g.clearRect(x, top, Math.min(14, x1 - x), h); // Löschlücke (Breite gemessen ≈ 14 px, S. 94)
      // EKG: Spitzenwert innerhalb des Pixels (schmale R-Zacken sonst je nach Abtastzeitpunkt zu niedrig)
      let v = def.f(t);
      if (def.ecg && v !== null) for (let j = 1; j < 4; j++) { const u = def.f(t - j / (4 * pxPerS)); if (u !== null && Math.abs(u) > Math.abs(v)) v = u; }
      if (v === null) {
        st.lastY = null; // kein Signal: nur die strichlierte Linie (dashedBase) bleibt sichtbar
        continue;
      }
      const y = Math.max(top + 1, Math.min(top + h - 2, yOf(v)));
      if (def.fill) g.fillRect(x, y, 1, top + h - 4 - y + 1);
      else if (st.lastY !== null && x > x0) { g.beginPath(); g.moveTo(x - 1, st.lastY); g.lineTo(x, y); g.stroke(); }
      st.lastY = y;
      if (def.ecg) {
        // Schrittmacherspikes: grüne senkrechte Linie (GAN S. 86); Marker unter dem Schlag
        const sp = d.physio.spikesBetween(t - 0.5 / pxPerS, t + 0.5 / pxPerS);
        if (sp.length && !def.label.startsWith('DE')) { g.fillStyle = '#00a200'; g.fillRect(x, top + 2, 1, h - 6); g.fillStyle = color; }
        if (key.endsWith('#0')) {
          const bs = d.physio.beatsBetween(t - 0.5 / pxPerS, t + 0.5 / pxPerS).filter((b) => b.kind !== 'Pblocked');
          const showQrs = (d.s.mode === 'manual' && d.s.defi.sync !== 'async') || (d.s.mode === 'pacer' && d.s.pacer.on);
          if (bs.length && showQrs) {
            g.font = '8px DV'; g.textAlign = 'center'; g.textBaseline = 'bottom';
            g.fillText(bs[0].kind === 'Paced' ? '◆▲' : '▲', x, top + h);
          }
        }
      }
    }
    st.lastX = x0 + ((st.lastX - x0 + steps) % xw);
  }

  // ─────────── Defi-Panel (S. 70, 77, 94, 97, 100) ───────────
  private drawDefiPanel(d: Device, tMs: number) {
    const s = d.s;
    const df = s.defi;
    const y = 264;
    this.rect(0, y, W, 192, RED);
    this.t('Defibrillator', 8, y + 26, '#fff', 'bold 17px DV');
    this.t(s.mode === 'aed' ? 'AED' : 'Manuell', 8, y + 47, '#fff', 'bold 17px DV');
    this.t(`Metronom: ${s.metronome.mode === 'Aus' ? 'aus' : s.metronome.mode}`, 8, y + 66, '#fff', '11px DV');
    if (s.mode === 'manual') {
      const sync = df.sync;
      this.button(8, y + 76, 48, 'ASYNC', sync === 'async');
      this.button(58, y + 76, 44, 'SYNC', sync !== 'async');
      this.t(sync === 'auto' ? 'Auto Sync.' : '', 30, y + 103, '#fff', '11px DV');
    }
    // Energiefeld
    // Manuell: Energie wird gewählt (Drehrad aktiv) = weiß mit roter Schrift; bestätigt (Drehrad gedrückt
    // oder Energie-Softkey) = rot mit weißer Schrift und weißem Rand (Originalgerät). AED: feste Energie, immer rot.
    const confirmed = s.mode === 'aed' || !df.energyByWheel;
    const bg = confirmed ? RED : '#fff', fg = confirmed ? '#fff' : RED;
    this.rect(211, y + 10, 190, 85, bg);
    if (confirmed) { this.frame(211, y + 10, 190, 85, '#fff'); this.frame(212, y + 11, 188, 83, '#fff'); }
    const charging = df.phase === 'charging';
    const eCol = df.phase === 'ready' ? fg : charging && Math.floor(tMs / 300) % 2 ? (confirmed ? '#ff9a9a' : '#ff8080') : fg;
    this.big(String(d.energy()), 365, y + 50, eCol, 56, 0.82);
    this.t('J', 382, y + 70, fg, 'bold 22px DV', 'center');
    // Ladebalken rechts vom Energiefeld (S. 94: schmale Säule)
    this.frame(410, y + 10, 14, 112, '#8b0000');
    const lp = d.chargeProgress(tMs);
    if (lp > 0) this.rect(412, y + 120 - 108 * lp, 10, 108 * lp, '#fff');
    // Impedanz NIEDRIG / OK / HOCH
    const pads = d.monitor.sensors;
    const imp = pads.pads === 'none' ? null : pads.padsContact ? 'OK' : 'HOCH';
    this.button(211, y + 101, 58, 'NIEDRIG', false, imp === null);
    this.button(277, y + 101, 58, 'OK', imp === 'OK', imp === null);
    this.button(343, y + 101, 58, 'HOCH', imp === 'HOCH', imp === null);
    this.t('Impedanz', 306, y + 131, '#fff', '11px DV', 'center');
    // CPR-Timer als Tortendiagramm (ab SW 3.2, GAN S. 72)
    const cycle = String(d.cfg.get('Defi.CPR.interval')) === '3 min' ? 180 : 120;
    const el = df.cprTimerStart === null ? 0 : (tMs - df.cprTimerStart) / 1000;
    const rem = df.cprTimerStart === null ? cycle : Math.max(0, cycle - el);
    const cx = 485, cy = y + 66, r = 55;
    const g = this.ctx;
    g.fillStyle = '#fff'; g.beginPath(); g.arc(cx, cy, r, 0, Math.PI * 2); g.fill();
    // Restzeit rot; die abgelaufene Zeit (weiß) wächst von 12 Uhr aus im Uhrzeigersinn
    if (rem > 0) { g.fillStyle = RED; g.beginPath(); g.moveTo(cx, cy); g.arc(cx, cy, r - 2, -Math.PI / 2 + 2 * Math.PI * (1 - rem / cycle), (3 * Math.PI) / 2); g.closePath(); g.fill(); }
    g.strokeStyle = '#fff'; g.lineWidth = 2; g.beginPath(); g.arc(cx, cy, r - 1, 0, Math.PI * 2); g.stroke();
    const mmss = (sec: number) => `${String(Math.floor(sec / 60)).padStart(2, '0')}:${String(Math.floor(sec % 60)).padStart(2, '0')}`;
    // Werte rechtsbündig vor dem Symbol; Symbole weiß gezeichnet (Original: weiße Sanduhr bzw. weißer Blitz)
    this.t(mmss(rem), 614, y + 26, '#fff', 'bold 14px DV', 'right');
    this.glyphHourglass(623, y + 26, 12, '#fff');
    this.t(String(df.shocks), 614, y + 66, '#fff', 'bold 14px DV', 'right');
    this.glyphBolt(623, y + 66, 15, '#fff');
    this.t(df.lastShockAt === null ? '00:00' : mmss((tMs - df.lastShockAt) / 1000), 614, y + 108, '#fff', 'bold 14px DV', 'right');
    this.glyphBolt(623, y + 108, 15, '#fff');
    this.rect(5, y + 142, 630, 1, '#fff');
    // Bedienhinweis
    let hint = '';
    if (s.mode === 'aed') {
      // nach „kein Schock“: Meldung so lange wie die Ansage (kein-schock.wav, 1,8 s), dann während des
      // Tortendiagramms „HLW durchführen“ (wie die Ansage), danach „Drücke Analyse-Taste“
      const noShockMsg = df.analysisResult === 'noShock' && df.resultAt !== null && tMs - df.resultAt < 1800;
      hint = df.phase === 'analysing' ? 'Herzrhythmus wird analysiert' : df.phase === 'charging' ? 'Defibrillator wird geladen' : df.phase === 'ready' ? 'Schock abgeben' : noShockMsg ? 'Kein Schock empfohlen' : df.cprTimerStart !== null && rem > 0 ? 'HLW durchführen' : 'Drücke Analyse-Taste';
      if (!d.monitor.padsOn()) hint = 'Therapieelektroden lose';
    } else {
      hint = df.phase === 'charging' ? 'Defibrillator wird geladen' : df.phase === 'ready' ? (df.syncArmedAt !== null ? 'Warte auf R-Zacke …' : 'Bereit zum Schock') : 'Energie wählen/Energie laden';
    }
    this.t(hint, W / 2, y + 168, '#fff', 'bold 19px DV', 'center');
  }

  private button(x: number, y: number, w: number, label: string, active: boolean, disabled = false) {
    this.rect(x, y, w, 19, active ? '#fff' : RED);
    this.frame(x, y, w, 19, '#fff');
    this.t(label, x + w / 2, y + 10, disabled ? '#e08080' : active ? RED : '#fff', '11px DV', 'center');
  }

  // ─────────── Schrittmacher-Panel (S. 86, 90, 91) ───────────
  private drawPacerPanel(d: Device, tMs: number) {
    const p = d.s.pacer;
    const y = 264;
    void tMs;
    this.rect(0, y, W, 192, GREEN);
    this.t('Schrittmacher', 10, y + 28, '#fff', 'bold 18px DV');
    this.t(p.mode, 10, y + 56, '#fff', 'bold 16px DV');
    if (p.mode === 'OVERDRIVE') this.t('(OVERDRIVE)', 10, y + 78, '#fff', 'bold 11px DV');
    if (p.paused) this.t('PAUSE', 10, y + 100, '#ffdb3a', 'bold 16px DV');
    // Intensität: aktives Feld weiß gefüllt, inaktives nur umrandet
    const box = (x: number, w: number, title: string, val: string, unit: string, active: boolean) => {
      this.t(title, x + 2, y + 24, '#fff', 'bold 18px DV');
      if (active) this.rect(x, y + 38, w, 90, '#fff'); else this.frame(x, y + 38, w, 90, '#fff');
      const col = active ? GREEN : '#fff';
      this.big(val, x + w - 74, y + 80, col, 44, 0.82);
      this.t(unit, x + w - 70, y + 96, col, 'bold 24px DV');
    };
    box(191, 170, 'Intensität', String(p.intensityMa), 'mA', p.adjust === 'intensity');
    box(417, 189, 'Frequenz', String(p.rate), '/min', p.adjust === 'rate');
    this.rect(5, y + 142, 630, 1, '#fff');
    if (d.s.overlay?.k === 'image') return; // dort steht die Bildunterschrift
    if (p.adjust === null) {
      // noch nichts gewählt: mittig, ohne Drehrad-Symbol (Foto Mattsee)
      this.t('Intensität/Frequenz wählen', W / 2, y + 168, '#fff', 'bold 19px DV', 'center');
      return;
    }
    const g = this.ctx;
    g.fillStyle = '#fff'; g.beginPath(); g.arc(212, y + 168, 11, 0, Math.PI * 2); g.fill();
    g.fillStyle = GREEN; g.beginPath(); g.arc(208, y + 164, 3, 0, Math.PI * 2); g.fill();
    this.t(p.adjust === 'intensity' ? 'Intensität wählen' : 'Frequenz wählen', 232, y + 168, '#fff', 'bold 19px DV');
  }

  // ─────────── NIBD-Panel (S. 145, Bild 6-31/6-32; Foto Mattsee 2026-12) ───────────
  private drawNibdPanel(d: Device, pal: Pal, tMs: number) {
    const n = d.monitor.nibd;
    const y = 264;
    const c = nibdColors(pal);
    this.rect(0, y, W, 192, c.bg);
    this.t('NIBD', 12, y + 25, c.fg, 'bold 22px DV');
    this.t('mmHg', 12, y + 66, c.fg, 'bold 15px DV');
    // Druckskala: zwei senkrechte Linien, Querstriche bei 0/100/200/300 mit Beschriftung rechts
    const xl = 112, xr = 153, sy0 = y + 135, sy1 = y + 15, sc = (v: number) => sy0 - (v / 300) * (sy0 - sy1);
    if (n.cuff > 0) this.rect(xl, sc(Math.min(300, n.cuff)), xr - xl, sy0 - sc(Math.min(300, n.cuff)), c.fg); // aktueller Manschettendruck
    this.rect(xl, sy1, 1.5, sy0 - sy1, c.fg);
    this.rect(xr, sy1, 1.5, sy0 - sy1, c.fg);
    for (const v of [0, 100, 200, 300]) {
      this.rect(xl - 3, sc(v) - 0.75, xr - xl + 11, 1.5, c.fg);
      this.t(String(v), xr + 9, sc(v), c.fg, '10px DV');
    }
    this.nibdArrow(99, sc(n.initial), c.fg); // Pfeil auf Höhe des Initialdrucks
    // Werte über den Softkeys: Patientengruppe über [Modus], Initialdruck über [Initial]
    this.t(n.mode, SOFT_CX[0], y + 177, c.fg, 'bold 17px DV', 'center');
    if (d.nibdInitialEdit) { this.rect(SOFT_CX[1] - 30, y + 166, 60, 22, '#fff'); this.t(String(n.initial), SOFT_CX[1], y + 177, c.hi, 'bold 17px DV', 'center'); }
    else this.t(String(n.initial), SOFT_CX[1], y + 177, c.fg, 'bold 17px DV', 'center');
    if (n.auto) {
      this.t(`${n.intervalMin} min`, SOFT_CX[2], y + 177, c.fg, 'bold 15px DV', 'center');
      const rem = n.nextAt === null ? null : Math.max(0, Math.round(n.nextAt - tMs / 1000));
      this.t(rem === null ? '--:--' : `${Math.floor(rem / 60)}:${String(rem % 60).padStart(2, '0')}`, SOFT_CX[3], y + 177, c.fg, 'bold 15px DV', 'center');
    }
    if (d.s.nibdView === 'big') {
      const r = n.last;
      // während der Messung bleibt die Anzeige unverändert (kein mitlaufender Manschettendruck), dann der neue Wert
      if (r) {
        this.big(`${r.sys}/${r.dia}`, 560, y + 58, c.fg, 46, 0.85);
        this.t(`(${r.map})`, 410, y + 112, c.fg, 'bold 22px DV', 'right');
        this.t('★★★'.slice(0, r.quality) + '☆☆☆'.slice(0, 3 - r.quality), 420, y + 112, c.fg, 'bold 18px DV');
        this.t(`Letzte: ${r.clock}`, 520, y + 150, c.fg, 'bold 14px DV');
      } else this.big('---/---', 560, y + 58, c.fg, 46, 0.85);
      if (n.error) this.t(n.error, 400, y + 150, c.err, 'bold 13px DV', 'center');
    } else {
      // Wechselansicht: die letzten 5 Messungen – oben die letzte groß, darunter 4 kleinere (Foto Mattsee)
      const row = (i: number, yy: number, font: string) => {
        const r = n.history[i];
        this.t(r ? `${r.sys} / ${r.dia}` : '-- / --', 310, yy, c.fg, font, 'center');
        this.t(r ? `(${r.map})` : '(--)', 420, yy, c.fg, font, 'center');
        this.t(r ? r.clock : '--:--', 574, yy, c.fg, font, 'center');
      };
      row(0, y + 26, 'bold 20px DV');
      this.rect(239, y + 43, 355, 2, c.fg);
      for (let i = 1; i < 5; i++) row(i, y + 59 + (i - 1) * 23, 'bold 15px DV');
    }
  }
  /** Blockpfeil nach rechts (Initialdruck an der Skala) */
  private nibdArrow(x: number, y: number, col: string) {
    const g = this.ctx;
    g.fillStyle = col;
    g.beginPath();
    g.moveTo(x - 11, y - 4); g.lineTo(x, y - 4); g.lineTo(x, y - 9); g.lineTo(x + 10, y); g.lineTo(x, y + 9); g.lineTo(x, y + 4); g.lineTo(x - 11, y + 4);
    g.closePath(); g.fill();
  }

  // ─────────── Trend (S. 108) ───────────
  private drawTrend(d: Device, pal: Pal) {
    const tr = d.trendData();
    const y0 = 73;
    const rows: [string, (x: (typeof tr)[0]) => number | null, number, number, string][] = [
      ['HF', (x) => x.hf, 0, 200, pal.hf], ['SpO2', (x) => x.spo2, 50, 100, pal.spo2], ['PP', (x) => x.pp, 0, 200, pal.spo2], ['NIBD', (x) => x.sys, 0, 250, pal.nibd],
    ];
    if (d.s.panel === 'trendTable') {
      this.t('Zeit', 10, y0 + 12, pal.fg, F.dlgHead);
      rows.forEach((r, i) => this.t(r[0], 120 + i * 120, y0 + 12, r[4], F.dlgHead));
      const last = tr.filter((_, i) => i % 12 === 0).slice(-14).reverse();
      last.forEach((x, j) => {
        const yy = y0 + 32 + j * 25;
        const dt = new Date(Date.now() - (performance.now() / 1000 - x.t) * 1000);
        this.t(`${String(dt.getHours()).padStart(2, '0')}:${String(dt.getMinutes()).padStart(2, '0')}`, 10, yy, pal.fg, F.dlg);
        rows.forEach((r, i) => this.t(r[1](x)?.toString() ?? '--', 120 + i * 120, yy, r[4], F.dlg));
      });
      return;
    }
    const h = (455 - y0) / rows.length;
    const span = Math.max(30 * 60, tr.length ? tr[tr.length - 1].t - tr[0].t : 0);
    const tEnd = tr.length ? tr[tr.length - 1].t : 0;
    rows.forEach(([label, get, min, max, col], i) => {
      const top = y0 + i * h;
      if (i) this.rect(0, top - 1, W, 2, pal.sep);
      this.t(label, 3, top + 10, col, F.curve);
      this.t(String(max), 30, top + 16, col, '8px DV', 'right');
      this.t(String(min), 30, top + h - 8, col, '8px DV', 'right');
      const yOf = (v: number) => top + h - 8 - ((v - min) / (max - min)) * (h - 22);
      this.ctx.fillStyle = col;
      for (const x of tr) {
        const v = get(x);
        if (v === null) continue;
        const px = 40 + ((x.t - (tEnd - span)) / span) * 590;
        this.ctx.fillRect(px, yOf(v), 2, 2);
      }
      this.t(`${Math.round(span / 60)} min`, 630, top + h - 8, col, '8px DV', 'right');
    });
  }

  // ─────────── R-EKG-Vorschau (GAN 6.4.3, Bild 6-10/6-11) ───────────
  private drawRekg(d: Device, pal: Pal, tMs: number) {
    const r = d.s.rekg;
    // immer alle 12 Ableitungen (Bild 6-10); nicht angelegte Ableitungen nur als gestrichelte Grundlinie
    const leads: Lead[] = ['I', 'II', 'III', 'aVR', 'aVL', 'aVF', 'V1', 'V2', 'V3', 'V4', 'V5', 'V6'];
    const y0 = 73, rowH = (431 - y0) / 6;
    const colW = 320;
    const span = colW - 60;
    // 10-s-Vorschau mit 6,25 mm/s: der ganze 10-s-Abschnitt passt in eine Spalte. Nach [Start] steht das gespeicherte EKG.
    const frozen = r.state !== 'preview';
    const end = (frozen ? r.frozenAt : tMs) / 1000;
    const pxPerS = span / 10;
    const g = this.ctx;
    // Zellen wie Bild 6-10: helle Trennlinien
    for (let k = 1; k < 6; k++) this.rect(0, y0 + k * rowH, W, 1, pal.sep);
    this.rect(320, y0, 1, 431 - y0, pal.sep);
    leads.forEach((l, i) => {
      const col = i < 6 ? 0 : 1;
      const x0 = col * colW + 48, top = y0 + (i % 6) * rowH, base = top + rowH * 0.62;
      this.t(l, col * colW + 4, top + 9, pal.fg, F.curve);
      const gain = 18 * r.amp;
      if (i === 0) {
        // 1-mV-Eichzacke an Ableitung I
        g.strokeStyle = pal.fg; g.lineWidth = 1; g.beginPath();
        g.moveTo(6, base); g.lineTo(9, base); g.lineTo(9, base - gain); g.lineTo(18, base - gain); g.lineTo(18, base); g.lineTo(21, base); g.stroke();
        this.t('1mV', 6, base + 8, pal.fg, '8px DV');
      }
      const recorded = (tt: number) => d.rekgValue(l, tt);
      const missing = frozen ? !Array.from({ length: 20 }, (_, k) => recorded(end - 10 + k / 2)).some((v) => v !== null) : !d.monitor.leadAvailable(l);
      if (missing) {
        g.save(); g.strokeStyle = pal.fg; g.lineWidth = 1; g.setLineDash([4, 4]);
        g.beginPath(); g.moveTo(x0, base); g.lineTo(x0 + span, base); g.stroke(); g.restore();
        return;
      }
      g.strokeStyle = pal.ecg; g.lineWidth = 1; g.lineJoin = 'round'; g.beginPath();
      const yOf = (v: number) => Math.max(top + 2, Math.min(top + rowH - 2, base - v * gain));
      // Ein Bildpunkt umfasst ≈ 10 Abtastwerte (250 Hz bei 26 px/s): Minimum und Maximum je Bildpunkt zeichnen, an einem
      // festen Zeitraster ausgerichtet. Früher ein Wert je Bildpunkt an gleitender Position – schmale R-Zacken wurden
      // je nach Frame getroffen oder verfehlt, die Ableitungen flackerten.
      const endBin = Math.floor(end * pxPerS + 1e-6);
      // Während die Spalte sich füllt, beginnt die Kurve an einem festen Bildpunkt (Beginn der Vorschau). Früher
      // Ende minus abgerundete Dauer: je nach Nachkommaanteil sprang die ganze Kurve bis zu 50×/s um einen Bildpunkt.
      const full = Math.floor(10 * pxPerS);
      const n = frozen ? full : Math.max(0, Math.min(full, endBin - Math.ceil((r.since / 1000) * pxPerS - 1e-6)));
      const dt = 1 / Device.REKG_RATE;
      let started = false;
      for (let x = 0; x <= n; x++) {
        const a = (endBin - n + x) / pxPerS, b = a + 1 / pxPerS;
        let lo = Infinity, hi = -Infinity, tLo = 0, tHi = 0;
        for (let tt = Math.ceil(a / dt - 1e-6) * dt; tt < b - 1e-9; tt += dt) {
          const v = recorded(tt);
          if (v === null) continue;
          if (v < lo) { lo = v; tLo = tt; }
          if (v > hi) { hi = v; tHi = tt; }
        }
        if (lo === Infinity) continue;
        const [first, second] = tLo <= tHi ? [lo, hi] : [hi, lo];
        if (!started) { g.moveTo(x0 + x, yOf(first)); started = true; } else g.lineTo(x0 + x, yOf(first));
        if (second !== first) g.lineTo(x0 + x, yOf(second));
      }
      g.stroke();
    });
    this.rect(0, 431, W, 24, this.acc.bg);
    this.t('6,25 mm/s', 6, 443, this.acc.fg, 'bold 14px DV');
    const centre = r.state === 'preview' ? (d.rekgReady(tMs) ? 'Bereit für R-EKG' : 'Vorschau...')
      : r.state === 'done' ? 'R-EKG vermessen' : r.state === 'patient' ? 'R-EKG gespeichert' : 'R-EKG wird vermessen...';
    this.t(centre, W / 2, 443, this.acc.fg, 'bold 17px DV', 'center');
    this.t(r.filter ? '0,05 Hz - 40 Hz' : '0,05 Hz - 150 Hz', 634, 443, this.acc.fg, 'bold 14px DV', 'right');
    if (r.amp !== 1) this.t(`x${String(r.amp).replace('.', ',')}`, 110, 443, this.acc.fg, 'bold 14px DV');
    if (r.state === 'patient') this.drawRekgPatient(d);
  }

  /** Konfigurationsdialog nach [Start]: Geschlecht und Alter, mit [OK] bestätigen (GAN 6.4.3 Schritt 7) */
  private drawRekgPatient(d: Device) {
    const r = d.s.rekg;
    const w = 300, h = 110, x = (W - w) / 2, y = 160;
    this.rect(x, y, w, h, '#dedbde');
    this.rect(x, y, w, 22, this.acc.bg);
    this.t('Patientendaten R-EKG', x + 6, y + 11, this.acc.fg, F.dlgTitle);
    const rows: [string, string][] = [['Geschlecht', r.sex], ['Alter', r.age === null ? '--' : `${r.age} Jahre`]];
    rows.forEach(([k, v], i) => {
      const yy = y + 34 + i * 30;
      this.t(k, x + 14, yy + 11, '#000', F.dlg);
      const sel = r.field === i;
      this.rect(x + 140, yy, 146, 22, sel ? (r.editing ? '#ffdb3a' : '#ff8000') : '#fff');
      this.t(v, x + 148, yy + 11, '#000', F.dlg);
    });
  }

  // ─────────── Langzeit-EKG (S. 129) ───────────
  private drawLz(d: Device, pal: Pal, tMs: number) {
    const lz = d.s.lz;
    // oben ein Kurvenfeld der laufenden Überwachung (Ableitung II/DE), darunter Zeit | Zoom | Zeitachse (Bild 6-18)
    this.drawCurves(d, pal, tMs, 73, 170, W, 1);
    const g = this.ctx;
    const hy = 172, vy = 188;
    this.rect(0, hy, W, 16, '#000');
    this.t('Zeit', 40, hy + 8, '#fff', 'bold 12px DV', 'center');
    this.t('Zoom', 117, hy + 8, '#fff', 'bold 12px DV', 'center');
    this.t('Zeitachse', 400, hy + 8, '#fff', 'bold 12px DV', 'center');
    // Symbol rechts: Dreh-/Drückrad bedient die Zeitachse, solange [LZ-EKG] aktiv ist
    if (lz.active) { g.strokeStyle = '#fff'; g.lineWidth = 1.2; g.beginPath(); g.arc(626, hy + 8, 5, 0, Math.PI * 2); g.stroke(); g.fillStyle = '#fff'; g.beginPath(); g.arc(626, hy + 8, 2, 0, Math.PI * 2); g.fill(); }
    this.rect(0, vy, W, 18, '#fff');
    this.rect(78, vy, 1, 18, '#000'); this.rect(156, vy, 1, 18, '#000');
    const { from, latest, to } = d.lzRange(tMs);
    const t0 = lz.t0 ?? latest;
    const c = d.clockDate(t0);
    const hms = `${String(c.getHours()).padStart(2, '0')}:${String(c.getMinutes()).padStart(2, '0')}:${String(c.getSeconds()).padStart(2, '0')}`;
    this.t(hms, 6, vy + 9, '#000', '12px DV');
    this.t(`${String(lz.speed).replace('.', ',')} mm/s`, 84, vy + 9, '#000', '12px DV');
    // Zeitachse über den gesamten Einsatz; gelber Balken = Beginn der Kaskade
    const ax0 = 166, ax1 = 630;
    const frac = latest > from ? (t0 - from) / (latest - from) : 1;
    this.rect(Math.round(ax0 + frac * (ax1 - ax0)) - 2, vy + 1, 4, 16, '#ffc000');
    // Kaskade: 4 aufeinanderfolgende Kurvenfelder, weiße Kurve auf Schwarz
    const y0 = 206, y1 = LAYOUT.soft.y, rowH = (y1 - y0) / 4;
    this.rect(0, y0, W, y1 - y0, '#000');
    const rowS = Device.lzRowS(lz.speed);
    const pxPerS = 586 / rowS; // Kurvenfelder schließen lückenlos aneinander an
    const lead = d.monitor.autoLead();
    const gain = 10 * PX_PER_MM * 0.5; // 0,5 cm/mV
    const ecgFrom = from / 1000, nowS = Math.min(tMs, to) / 1000;
    for (let r = 0; r < 4; r++) {
      const top = y0 + r * rowH, base = top + rowH * 0.62;
      const rs = t0 / 1000 + r * rowS;
      g.strokeStyle = '#fff'; g.lineWidth = 1; g.beginPath();
      let pen = false;
      for (let x = 0; x <= 586; x++) {
        const tt = rs + x / pxPerS;
        if (tt < ecgFrom || tt > nowS) { pen = false; continue; } // vor Einsatzbeginn / noch nicht aufgezeichnet
        const v = d.monitor.ecg(lead, tt);
        if (v === null) { pen = false; continue; }
        const y = Math.max(top + 2, Math.min(top + rowH - 2, base - v * gain));
        if (!pen) { g.moveTo(52 + x, y); pen = true; } else g.lineTo(52 + x, y);
      }
      g.stroke();
      if (r === 0) {
        this.t(lead === 'DE' ? 'DE' : 'II', 6, top + 9, '#fff', F.curve);
        g.strokeStyle = '#fff'; g.beginPath();
        g.moveTo(26, base); g.lineTo(29, base); g.lineTo(29, base - gain); g.lineTo(38, base - gain); g.lineTo(38, base); g.lineTo(41, base); g.stroke();
        this.t('1mV', 26, base + 8, '#fff', '8px DV');
      }
    }
  }

  // ─────────── Softkeys ───────────
  private drawSoftkeys(d: Device, pal: Pal) {
    const s = d.s;
    const labels = d.softkeyLabels();
    const y = LAYOUT.soft.y;
    let bg = pal.bar;
    if (!s.overlay || s.overlay.k === 'skCtx') {
      if (s.mode === 'aed' || s.mode === 'manual') bg = RED;
      if (s.mode === 'pacer') bg = GREEN;
    }
    if (s.overlay?.k === 'image' && s.overlay.id === 'pacerPlacement') bg = GREEN; // Foto Mattsee
    this.rect(0, y, W, 24, bg);
    const o = s.overlay;
    const isTabs = o?.k === 'config';
    const tabIdx = isTabs ? o.tab : -1;
    const nibdLocked = s.panel === 'nibd' && performance.now() / 1000 < d.monitor.nibd.lockUntil;
    labels.forEach((l, i) => {
      if (!l) return;
      // Beschriftung mittig über der zugehörigen Funktionstaste; am Rand so weit eingerückt, dass sie ganz sichtbar bleibt
      this.ctx.font = F.soft;
      const half = (this.ctx.measureText(l).width + (l === 'QRS/PT' ? 26 : 0)) / 2 + 3;
      const cx = Math.max(half, Math.min(W - half, SOFT_CX[i]));
      if (isTabs && i >= 1 && i <= 3 && dialogById(o.id)?.tabs[i - 1]) {
        // Reiter (S. 53): aktiver Reiter hell, Schrägen an den Seiten
        const active = i - 1 === tabIdx;
        const g = this.ctx;
        g.fillStyle = active ? '#dedbde' : '#9c9a9c';
        g.beginPath(); g.moveTo(cx - 46, y); g.lineTo(cx + 36, y); g.lineTo(cx + 46, y + 24); g.lineTo(cx - 46, y + 24); g.closePath(); g.fill();
        this.t(l, cx - 4, y + 12, active ? '#000' : '#fff', F.soft, 'center');
        return;
      }
      // auf der roten (Defi) bzw. grünen (Schrittmacher) Leiste immer weiße Schrift, auch im dunklen Farbschema
      let col = bg === RED || bg === GREEN ? '#fff' : pal.barText;
      if (s.mode === 'pacer' && !o && (l === 'Intens.' || l === 'Freq.')) {
        // helle Tastenfelder mit grauer Schrift (Foto Mattsee); gewählte Größe weiß mit grüner Schrift
        const sel = (l === 'Intens.' && s.pacer.adjust === 'intensity') || (l === 'Freq.' && s.pacer.adjust === 'rate');
        this.rect(cx - 44, y + 1, 88, 22, sel ? '#fff' : '#e4ebee');
        this.t(l, cx, y + 12, sel ? GREEN : '#7d8b91', F.soft, 'center');
        return;
      }
      const dimCol = pal.bar === PAL.Standard.bar ? '#7b7dc5' : nibdColors(pal).dim;
      if (nibdLocked && l !== 'Schließen') col = dimCol;
      if (d.rekgKeyDisabled(l, performance.now())) col = dimCol; // R-EKG: [Start] erst bei „Bereit für R-EKG“, [ECGmax] ohne Lizenz
      if (s.panel === 'nibd' && l === 'Interv.' && !d.monitor.nibd.auto) col = nibdColors(pal).dim; // nur bei Intervallmessung (Foto Mattsee)
      if (l === 'QRS/PT') {
        this.t('QRS/PT', cx - 6, y + 12, col, F.soft, 'center');
        this.glyphSpeaker(cx + 32, y + 12, !!s.qrsVolume, col);
        return;
      }
      if (s.panel === 'nibd' && l === 'Auto' && d.monitor.nibd.auto) { this.rect(cx - 40, y + 2, 80, 20, '#fff'); col = this.acc.hi; }
      if (s.panel === 'lz' && l === 'LZ-EKG' && s.lz.active && !o) { this.rect(cx - 50, y + 1, 100, 23, '#fff'); col = this.acc.hi; } // Bild 6-18: aktiv = weiß hinterlegt
      this.t(l, cx, y + 12, col, F.soft, 'center');
    });
  }

  // ─────────── Nachrichtenzeile ───────────
  private drawMessage(d: Device, tMs: number) {
    const s = d.s;
    void tMs;
    const o = s.overlay;
    let text = s.message?.text ?? null;
    let sim = !!s.message?.sim;
    if (o?.k === 'prompt') { text = o.text; sim = false; }
    if (o?.k === 'pin') {
      // Code-Eingabe: hohe blaue Leiste direkt über den Softkeys, weiße Trennlinie (Foto Mattsee)
      const y = 400;
      this.rect(0, y, W, LAYOUT.soft.y - y, this.acc.bg);
      this.rect(0, LAYOUT.soft.y - 3, W, 1, '#fff');
      const slots = [0, 1, 2, 3].map((i) => (i < o.digits.length ? '*' : '_')).join(' ');
      this.t(`Code-Eingabe: ${slots}`, W / 2, y + 26, this.acc.fg, 'bold 19px DV', 'center');
      return;
    }
    if (s.locked) text = s.locked === 'all' ? 'Alles gesperrt' : 'Touchscreen gesperrt';
    if (!text) return;
    if (s.mode !== 'monitor' && (!o || o.k === 'skCtx') && !sim) return; // In Therapiemodi steht der Hinweis im Panel
    this.rect(0, LAYOUT.msg.y, W, LAYOUT.msg.h, sim ? '#5a5a5a' : this.acc.bg);
    this.t(text, W / 2, LAYOUT.msg.y + 12, sim ? '#fff' : this.acc.fg, sim ? 'bold 12px DV' : F.msg, 'center');
  }

  // ─────────── Overlays ───────────
  private drawOverlay(d: Device, pal: Pal, tMs: number) {
    const o = d.s.overlay;
    if (!o) return;
    switch (o.k) {
      case 'mainMenu': return this.drawMainMenu(d, pal);
      case 'ctx': return this.drawCtx(d, pal);
      case 'skCtx': return this.drawSkCtx(d, pal);
      case 'config': return this.drawConfig(d, pal);
      case 'alarmHistory': return this.drawAlarmHistory(d, pal, tMs);
      case 'info': return this.drawInfo(o.title, o.lines);
      case 'image': return this.drawImage(d, o.id, o.text);
      case 'eventList': return this.drawEventList(o.idx, !!d.lastManualEvent());
      case 'einsatz': return this.drawEinsatz(d, o.idx);
      case 'rekgList': return this.drawRekgList(d, o.e, o.idx);
      case 'list': return this.drawList(d, tMs);
    }
  }

  private menuList(items: string[], sel: number, x: number, y: number, w: number, arrow = true) {
    const M = LAYOUT.menu;
    items.forEach((it, i) => {
      const yy = y + i * M.row;
      this.rect(x, yy, w, M.row, i === sel ? '#ff8000' : '#dedbde');
      this.rect(x, yy + M.row - 1, w, 1, '#c5c2c5');
      if (arrow) this.t('◂', x + 6, yy + M.row / 2, '#000', '11px DV');
      this.t(it, x + w / 2 + 6, yy + M.row / 2, '#000', F.menu, 'center');
    });
    this.frame(x, y, w, items.length * M.row, '#c5c2c5');
  }

  private drawMainMenu(d: Device, pal: Pal) {
    const o = d.s.overlay as Extract<NonNullable<Device['s']['overlay']>, { k: 'mainMenu' }>;
    const M = LAYOUT.menu;
    void pal;
    const items = menuItems();
    this.menuList(items, o.sub ?? o.idx, M.x, M.y, M.w);
    if (o.sub !== null) {
      const sub = subItems(o.sub);
      const y = Math.min(M.y + o.sub * M.row, 455 - sub.length * M.row);
      this.menuList(sub, o.subIdx, M.x - 170, y, 168, false);
    }
  }

  /** Lage eines Kurven-/Parameterfelds in der aktuellen Ansicht (für die Position des Kontextmenüs) */
  private fieldRect(d: Device, kind: string, id: string): { x: number; y: number; w: number; h: number } {
    const s = d.s;
    const v = d.view();
    const lay = s.mode === 'monitor' && !s.panel ? v.layout ?? 'top' : 'top';
    if (kind === 'param') {
      const i = Math.max(0, v.params.indexOf(id));
      if (lay === 'bottom') return { x: i * (W / BOTTOM.n), y: BOTTOM.y, w: W / BOTTOM.n, h: LAYOUT.soft.y - BOTTOM.y };
      if (lay === 'right') { const rh = (LAYOUT.soft.y - 25) / RIGHT.rows; return { x: RIGHT.x, y: 25 + i * rh, w: RIGHT.w, h: rh }; }
      return { x: i * LAYOUT.params.w, y: LAYOUT.params.y, w: LAYOUT.params.w, h: LAYOUT.params.h };
    }
    const ids = s.mode === 'monitor' ? v.curves : v.curves.slice(0, 2);
    const i = Math.max(0, ids.indexOf(id));
    const y0 = lay === 'top' ? LAYOUT.curves.y : 25;
    const y1 = lay === 'bottom' ? BOTTOM.y : lay === 'right' ? LAYOUT.soft.y : s.mode !== 'monitor' || s.panel === 'nibd' ? 263 : LAYOUT.curves.end;
    const n = Math.max(1, ids.length);
    const rh = (y1 - y0 - (n - 1) * 2) / n;
    return { x: 0, y: y0 + i * (rh + 2), w: lay === 'right' ? RIGHT.x : W, h: rh };
  }

  /** Parameter-/Kurvenkontextmenü (GAN S. 51–52, Foto Mattsee): Zeilen mit ⊙ sind mit dem Drehrad veränderbar */
  private drawCtx(d: Device, pal: Pal) {
    const o = d.s.overlay as Extract<NonNullable<Device['s']['overlay']>, { k: 'ctx' }>;
    const [kind, id] = o.target.split(':');
    const rows = d.ctxRowsFor(o);
    const f = this.fieldRect(d, kind, id);
    const w = 190, rh = 27, h = rows.length * rh;
    let x: number, y: number;
    if (kind === 'curve') { x = 44; y = f.y + 15; }
    else if (f.x >= RIGHT.x) { x = RIGHT.x - w - 4; y = f.y; }
    else { x = Math.min(W - w - 4, f.x + 10); y = f.y + 15; }
    y = Math.max(27, Math.min(LAYOUT.soft.y - h - 2, y));
    void pal;
    rows.forEach((r, i) => {
      const yy = y + i * rh;
      const sel = i === o.idx;
      this.rect(x, yy, w, rh, sel ? (o.editing ? '#ffdb3a' : '#ff8000') : '#d6e6f2');
      this.rect(x, yy + rh - 1, w, 1, '#aac4d8');
      this.t(r.label, x + w / 2 - 6, yy + rh / 2 + 1, '#000', '17px DV', 'center');
      if (r.editable) this.dialIcon(x + w - 17, yy + rh / 2, sel && o.editing);
    });
    this.frame(x, y, w, h, '#8aa4b8');
  }
  /** Drehrad-Symbol ⊙ (veränderbarer Wert); gefüllt, solange der Wert mit dem Drehrad geändert wird */
  private dialIcon(x: number, y: number, active = false) {
    const g = this.ctx;
    g.strokeStyle = '#000'; g.lineWidth = 1.2; g.fillStyle = '#000';
    g.beginPath(); g.arc(x, y, 7, 0, Math.PI * 2);
    if (active) { g.fill(); return; }
    g.stroke();
    g.beginPath(); g.arc(x - 2, y + 2, 1.8, 0, Math.PI * 2); g.fill();
    g.beginPath(); g.moveTo(x + 4, y - 7); g.lineTo(x + 7, y - 4); g.stroke();
  }

  private drawSkCtx(d: Device, pal: Pal) {
    const o = d.s.overlay as Extract<NonNullable<Device['s']['overlay']>, { k: 'skCtx' }>;
    const items = d.skCtxItems(o.which);
    const slot = { QRS: 0, Ansichten: 1, Trend: 2, Metronom: 0 }[o.which];
    const rh = 24, w = 138;
    const x = Math.max(2, Math.min(W - w - 2, SOFT_CX[slot] - w / 2)); // Liste über der Funktionstaste
    const y = 456 - items.length * rh;
    void pal;
    items.forEach((it, i) => {
      const yy = y + i * rh;
      this.rect(x, yy, w, rh, i === o.idx ? '#ff8000' : '#dedbde');
      this.rect(x, yy + rh - 1, w, 1, '#c5c2c5');
      this.t(it, x + w / 2, yy + rh / 2, '#000', F.ctx, 'center');
    });
    this.frame(x, y, w, items.length * rh, '#8c8a8c');
  }

  private dialogFrame(title: string) {
    const D = LAYOUT.dialog;
    this.rect(D.x, D.y, D.w, D.h, '#dedbde');
    this.rect(D.x, D.y, D.w, D.title, this.acc.bg);
    this.t(title, D.x + 6, D.y + 11, this.acc.fg, F.dlgTitle);
  }

  private drawConfig(d: Device, pal: Pal) {
    const o = d.s.overlay as Extract<NonNullable<Device['s']['overlay']>, { k: 'config' }>;
    const def = dialogById(o.id)!;
    const D = LAYOUT.dialog;
    void pal;
    this.dialogFrame(def.title);
    const fields = d.configFields(o);
    if (def.layout === 'limits' && o.tab === 0) return this.drawLimits(d, o.field, o.editing);
    if (def.layout === 'views' && o.tab === 2) return this.drawViews(d, o.field);
    // Gruppenkästen in 3 Spalten (S. 158–193)
    const colX = [D.x + 7, D.x + 157, D.x + 307];
    const colY = [D.y + 30, D.y + 30, D.y + 30];
    const cw = 142, rh = 16;
    let idx = 0;
    const tab = def.tabs[o.tab];
    const groups = [...tab.groups].sort((a, b) => a.col - b.col);
    for (const g of groups) {
      const x = colX[g.col], y = colY[g.col];
      // nicht lizenzierte Option (Bild 7-10 „HES Pro“): Kasten grau, Titel hell mit ✕
      const off = !!g.license && !d.licenses[g.license];
      this.rect(x, y, cw, 18, off ? '#c6c3c6' : '#000');
      this.t(g.title, x + 3, y + 9, off ? '#e7e7e7' : '#fff', F.dlgHead);
      if (off) {
        const c = this.ctx; c.strokeStyle = '#e7e7e7'; c.lineWidth = 1.6; c.beginPath();
        c.moveTo(x + cw - 12, y + 5); c.lineTo(x + cw - 4, y + 13); c.moveTo(x + cw - 4, y + 5); c.lineTo(x + cw - 12, y + 13); c.stroke();
      }
      if (g.locked) this.glyphLock(x + cw - 8, y + 9, '#fff');
      this.rect(x, y + 18, cw, g.fields.length * rh + 4, off ? '#d6d3d6' : '#fff');
      g.fields.forEach((f, i) => {
        const yy = y + 20 + i * rh;
        const sel = idx === o.field;
        const locked = g.locked && d.s.user !== 'BETREIBER';
        if (sel) this.rect(x + 1, yy, cw - 2, rh, o.editing ? '#ffdb3a' : '#ff8000');
        const col = (locked || off) && !sel ? (off ? '#b5b2b5' : '#9c9a9c') : '#000';
        this.t(f.label, x + 4, yy + rh / 2, col, F.dlg);
        const val = d.configValue(fields[idx].key);
        if (f.kind.k === 'check') {
          this.rect(x + cw - 15, yy + 3, 10, 10, '#fff'); this.frame(x + cw - 15, yy + 3, 10, 10, col);
          if (val) this.t('✓', x + cw - 10, yy + rh / 2, col, 'bold 11px DV', 'center');
        } else if (f.kind.k !== 'action') {
          const unit = f.kind.k === 'num' && f.kind.unit ? ` ${f.kind.unit}` : '';
          const txt = val === null ? '--' : `${String(val)}${unit}`;
          this.t(txt, x + cw - 5, yy + rh / 2, col, F.dlg, 'right');
        }
        idx++;
      });
      colY[g.col] = y + 18 + g.fields.length * rh + 4 + 10;
    }
    void fields;
  }

  private drawLimits(d: Device, sel: number, editing: boolean) {
    const D = LAYOUT.dialog;
    const keys = Object.keys(LIMIT_RANGES);
    const pos: Record<string, [number, number]> = {
      HF: [0, 0], SpO2: [0, 1], PP: [0, 2], NIBDsys: [1, 0], NIBDdia: [1, 0.5], CO2: [1, 1.5], AF: [1, 2.5], T1: [1, 3.5], T2: [1, 4.5],
      // dritte Spalte P1–P4 je sys/dia (GAN Bild 7-17)
      ...Object.fromEntries([0, 1, 2, 3].flatMap((i) => [[`P${i + 1}sys`, [2, i * 1.5]], [`P${i + 1}dia`, [2, i * 1.5 + 0.5]]])),
    };
    let i = 0;
    for (const k of keys) {
      const [col, row] = pos[k];
      const x = D.x + 7 + col * 150, y = D.y + 31 + row * 50;
      const r = LIMIT_RANGES[k];
      const lim = d.alarms.limits[k as LimitKey];
      // NIBD und P1–P4: Kasten mit zwei Zeilen sys/dia
      const pair = k.startsWith('NIBD') || /^P\d/.test(k);
      const isDia = pair && k.endsWith('dia');
      if (!isDia) {
        this.rect(x, y, 142, 20, '#000');
        this.t(pair ? `${k.replace(/sys$/, '')} mmHg` : `${r.label} ${r.unit}`, x + 3, y + 10, '#fff', F.dlgHead);
        this.rect(x, y + 20, 142, pair ? 44 : 22, '#fff');
      }
      // dia-Zeile 22 px unter sys (Kasten 44 px hoch; dia-Feld liegt eine halbe Zeile = 25 px tiefer)
      const yy = isDia ? y + 28 : y + 31;
      if (pair) this.t(isDia ? 'dia' : 'sys', x + 14, yy, '#000', F.dlg);
      (['low', 'high'] as const).forEach((side, j) => {
        const bx = x + (pair ? 40 : 2) + j * (pair ? 50 : 70);
        const isSel = sel === i;
        if (isSel) this.rect(bx, yy - 9, pair ? 48 : 68, 19, editing ? '#ffdb3a' : '#ff8000');
        const v = lim[side];
        const fmt = v === null ? '--' : k.startsWith('T') ? v.toFixed(1).replace('.', ',') : String(v);
        this.glyphArrow(bx + 7, yy, side === 'high', '#000');
        this.t(fmt, bx + 13, yy, '#000', F.dlg);
        i++;
      });
    }
    this.t('[SIM] SpCO/SpHb/SpMet: Option nicht nachgebildet', D.x + 310, D.y + 320, '#666', '9px DV', 'center');
  }

  private drawViews(d: Device, sel: number) {
    const D = LAYOUT.dialog;
    d.views.forEach((v, i) => {
      const x = D.x + 7 + (i % 3) * 150, y = D.y + 30 + Math.floor(i / 3) * 100;
      this.rect(x, y, 142, 18, '#000');
      this.t(v.name, x + 3, y + 9, '#fff', F.dlgHead);
      this.rect(x, y + 18, 142, 66, '#fff');
      if (sel === i) this.frame(x, y, 142, 84, '#ff8000', 2);
      this.glyphCheckbox(x + 134, y + 9, i === d.s.view, '#fff');
      const wrap = (s: string, yy: number) => this.t(s, x + 4, yy, '#000', '10px DV');
      wrap(`Kurven: ${v.curves.slice(0, 3).join(', ')},`, y + 28);
      wrap(v.curves.slice(3).join(', '), y + 41);
      wrap(`Parameter: ${v.params.slice(0, 2).join(', ')},`, y + 56);
      wrap(v.params.slice(2).join(', '), y + 69);
    });
  }

  /** Alarmhistorie: klappt aus der Status-/Alarmzeile oben links auf (aktiver Bereich 1 unter der Taste Alarm,
   *  GAN Bild 4-5), Zeilen wie Bild 3-16 – Prioritätskästchen, Meldung, Uhrzeit des Auftretens (S. 38); die letzten
   *  8 Alarme sichtbar (S. 29), Höhe nach Anzahl, Auswahl orange */
  private drawAlarmHistory(d: Device, pal: Pal, tMs: number) {
    const list = d.alarms.list();
    void pal; void tMs;
    const x = 0, y = LAYOUT.status.h, w = ALARM_W, rh = 24;
    const rows = Math.max(1, Math.min(8, list.length));
    const h = rows * rh + 4;
    this.rect(x, y, w, h, '#dedbde');
    this.frame(x, y, w, h, '#8c8a8c');
    if (!list.length) { this.t('Keine Alarme', x + 8, y + 2 + rh / 2, '#000', F.dlg); return; }
    const sel = (d.s.overlay as { idx?: number } | null)?.idx ?? 0;
    const first = Math.max(0, Math.min(sel - 7, list.length - 8)); // Auswahl bleibt sichtbar
    list.slice(first, first + 8).forEach((a, j) => {
      const i = first + j;
      const ry = y + 2 + j * rh;
      this.rect(x + 2, ry, w - 4, rh - 2, i === sel ? '#ff8000' : '#dedbde');
      if (j) this.rect(x + 2, ry - 1, w - 4, 1, '#fff');
      this.prioBox(x + 3, ry + 1, a.priority);
      const dt = new Date(Date.now() - (performance.now() / 1000 - a.since) * 1000);
      const time = `${String(dt.getHours()).padStart(2, '0')}:${String(dt.getMinutes()).padStart(2, '0')}:${String(dt.getSeconds()).padStart(2, '0')}`;
      this.t(time, x + w - 6, ry + 11, '#000', F.dlg, 'right');
      this.ctx.font = F.dlg;
      const tw = this.ctx.measureText(time).width;
      this.clipText(a.text, x + 36, ry + 11, a.sticky ? '#c50000' : a.active ? '#000' : '#666', 'bold 14px DV', w - 36 - tw - 14);
    });
  }

  /** Listenfenster (Schulung SW 3.1: Ziel wählen, Verbindungen, Netzwerke, Ansichten bearbeiten, Daten bearbeiten) */
  private drawList(d: Device, tMs: number) {
    const o = d.s.overlay as Extract<NonNullable<Device['s']['overlay']>, { k: 'list' }>;
    const D = LAYOUT.dialog;
    this.dialogFrame(LIST_TITLES[o.id]);
    const rows = d.listRows(o);
    const x = D.x + 6, w = D.w - 12, top = D.y + D.title + 6;
    const editH = o.edit ? 40 : 0;
    const bottom = D.y + D.h - 6 - editH;
    this.rect(x, top, w, bottom - top, '#fff');
    this.frame(x, top, w, bottom - top, '#8c8a8c');
    const F15 = '14px DV';
    if (o.id === 'webMsg') {
      // eine Nachricht je Seite, Blättern mit [◄]/[►] (GAN Bild 9-12)
      const m = d.comms.webMessages[o.idx];
      if (!m) return;
      this.rect(x, top, w, 20, '#000');
      this.t(`webMessage Nr. ${m.nr}  (${o.idx + 1}/${d.comms.webMessages.length})`, x + 4, top + 10, '#fff', F.dlgHead);
      this.t(rows[o.idx]?.right ?? '', x + w - 4, top + 10, '#fff', F.dlgHead, 'right');
      const g = this.ctx;
      g.font = F15;
      const words = m.text.split(/\s+/);
      let line = '', yy = top + 34;
      for (const wd of words) {
        const next = line ? `${line} ${wd}` : wd;
        if (g.measureText(next).width > w - 12 && line) { this.t(line, x + 6, yy, '#000', F15); line = wd; yy += 19; }
        else line = next;
      }
      if (line) this.t(line, x + 6, yy, '#000', F15);
      return;
    }
    // Kopfzeile mit Schloss bei Listen, die nur der BETREIBER ändert
    const head: Partial<Record<string, [string, string]>> = { tmBook: ['Name / Ziel', 'Typ'], tmTarget: ['Name / Ziel', 'Typ'], btTarget: ['Name/Ziel', 'Typ/PIN'], btConns: ['Name/Ziel', 'Typ/PIN'], btDisconnect: ['Name/Ziel', 'Typ/PIN'], tmNetworks: ['Prio  Name/Typ', 'Modus'] };
    let y = top;
    const h = head[o.id];
    if (h) {
      this.t(h[0], x + 4, y + 9, '#000', '11px DV');
      this.t(h[1], x + w - 16, y + 9, '#000', '11px DV', 'right');
      this.glyphLock(x + w - 8, y + 9, '#000');
      this.rect(x, y + 17, w, 1, '#8c8a8c');
      y += 18;
    }
    const two = rows.some((r) => r.sub !== undefined);
    const rh = two ? 32 : 21;
    const fit = Math.max(1, Math.floor((bottom - y) / rh));
    const first = Math.max(0, Math.min(o.idx - fit + 1, rows.length - fit));
    const valX = x + (o.id === 'patient' ? 150 : 150);
    rows.slice(first, first + fit).forEach((r, j) => {
      const i = first + j;
      const yy = y + j * rh;
      const sel = i === o.idx;
      if (r.disabled) this.rect(x + 1, yy, w - 2, rh, '#e6e3e6');
      if (sel) this.rect(x + 1, yy, w - 2, rh, '#ff8000');
      const col = r.disabled && !sel ? '#a5a3a5' : '#000';
      const editHere = sel && o.edit;
      const cursor = Math.floor(tMs / 400) % 2 === 0 ? '_' : ' ';
      const ly = two ? yy + 9 : yy + rh / 2;
      if (editHere && r.value === undefined) this.t(`${o.edit!.value}${cursor}`, x + 4, ly, col, 'bold 14px DV');
      else this.t(r.label, x + 4, ly, col, F15);
      if (r.value !== undefined) {
        const v = editHere ? `${o.edit!.value}${cursor}` : r.value;
        if (sel && o.editing) { this.rect(valX - 3, yy + 2, 160, rh - 4, '#fff'); this.frame(valX - 3, yy + 2, 160, rh - 4, '#000'); }
        this.t(v, valX, ly, col, editHere || (sel && o.editing) ? 'bold 14px DV' : F15);
      }
      if (r.right) this.t(r.right, x + w - 6, ly, col, '12px DV', 'right');
      if (r.sub !== undefined) this.t(r.sub, x + 18, yy + 24, col, '12px DV');
      if (r.subRight) this.t(r.subRight, x + w - 6, yy + 24, col, '12px DV', 'right');
    });
    if (o.edit) {
      // Zeichenleiste: Drehen wählt, Drücken übernimmt; Strich vor dem gewählten Zeichen (Schulung SW 3.1)
      const ey = D.y + D.h - editH;
      this.rect(D.x, ey, D.w, editH, this.acc.bg);
      const N = Math.min(36, TEXT_CHARS.length);
      const cw = (D.w - 16) / N;
      const k0 = Math.max(0, Math.min(TEXT_CHARS.length - N, o.edit.ci - N + 6));
      for (let k = k0; k < k0 + N; k++) {
        const ch = o.edit.caps ? TEXT_CHARS[k].toUpperCase() : TEXT_CHARS[k];
        const cx = D.x + 8 + (k - k0) * cw + cw / 2;
        if (k === o.edit.ci) { this.rect(cx - cw / 2 - 1, ey + 8, cw + 2, editH - 16, '#fff'); this.t(ch, cx, ey + editH / 2, this.acc.hi, 'bold 14px DV', 'center'); }
        else this.t(ch, cx, ey + editH / 2, this.acc.fg, 'bold 13px DV', 'center');
      }
    }
    if (o.confirm) {
      const bw = 240, bh = 60, bx = D.x + (D.w - bw) / 2, by = D.y + (D.h - bh) / 2;
      this.rect(bx, by, bw, bh, '#dedbde');
      this.frame(bx, by, bw, bh, '#000', 2);
      this.t(o.confirm === 'delete' ? 'Eintrag löschen?' : 'Eintrag kopieren?', bx + bw / 2, by + bh / 2, '#000', 'bold 15px DV', 'center');
    }
  }

  private drawInfo(title: string, lines: [string, string][]) {
    const D = LAYOUT.dialog;
    this.dialogFrame(title);
    lines.forEach(([k, v], i) => {
      this.t(k, D.x + 12, D.y + 40 + i * 20, '#000', F.dlg);
      this.t(v, D.x + D.w - 12, D.y + 40 + i * 20, '#000', F.dlg, 'right');
    });
  }

  /** Vorkonfigurierte Ereignisse (GAN Bild 8-3): Kopf mit Fahne, zwei Spalten auf Grau, gewählte Zeile orange */
  private drawEventList(sel: number, canDelete: boolean) {
    const rh = 24, cw = 150, w = cw * 2, x = (W - w) / 2, y = 121;
    const g = this.ctx;
    this.rect(x, y, w, rh + EVENTS_PRESET.length * rh, '#d6d3d6');
    // Kopfzeile: Fahne + Titel, darunter feine Trennlinie
    g.fillStyle = '#000'; g.strokeStyle = '#000'; g.lineWidth = 1.4;
    g.beginPath(); g.moveTo(x + 7, y + 19); g.lineTo(x + 10, y + 5); g.stroke();
    g.beginPath(); g.moveTo(x + 10, y + 5); g.lineTo(x + 18, y + 9); g.lineTo(x + 9, y + 12); g.closePath(); g.fill();
    this.t('Manuelles Ereignis hinzufügen', x + 22, y + rh / 2, '#000', '14px DV');
    this.rect(x, y + rh - 1, w, 1, '#8c8a8c');
    EVENTS_PRESET.forEach((name, i) => {
      const yy = y + rh + i * rh;
      if (i === sel) this.rect(x, yy, cw, rh - 1, '#ff8000');
      this.rect(x, yy + rh - 1, w, 1, '#efefef'); // helle Zeilentrennung
      this.t(name, x + 4, yy + rh / 2, '#000', '14px DV');
    });
    this.rect(x + cw, y + rh, 1, EVENTS_PRESET.length * rh, '#efefef'); // Spaltentrennung
    // „Letztes löschen“: grau, solange kein manuelles Ereignis gespeichert ist; sonst anwählbar (letzter Eintrag)
    const dy = y + rh + (EVENTS_PRESET.length - 1) * rh;
    const delSel = sel === EVENTS_PRESET.length;
    if (delSel) this.rect(x + cw + 1, dy, cw - 1, rh - 1, '#ff8000');
    this.t('Letztes löschen', x + cw + 6, dy + rh / 2, canDelete ? '#000' : '#a5a3a5', '14px DV');
  }

  /** Kopf einer Übersicht (GAN Bild 8-5/8-6): blauer Titelbalken mit Anzahl, Speicher, Status */
  private overviewBar(title: string, count: number) {
    this.rect(0, 25, W, 24, this.acc.bg);
    this.t(title, 3, 37, this.acc.fg, 'bold 13px DV');
    this.t(`Anzahl: ${count}`, 300, 37, this.acc.fg, 'bold 13px DV');
    this.t('Speicher: 97 % frei', 405, 37, this.acc.fg, 'bold 13px DV');
    this.t('Bereit...', 566, 37, this.acc.fg, 'bold 13px DV');
  }
  private tableHead(cols: { x: number; w: number; label: string }[], y: number) {
    this.rect(0, y, W, 24, '#000');
    for (const c of cols) {
      this.t(c.label, c.x + c.w / 2, y + 12, '#fff', 'bold 12px DV', 'center');
      this.rect(c.x + c.w - 1, y, 1, 24, '#fff');
    }
  }
  /** Symbole der Spalte „Daten“ (GAN Tabelle 8-2) */
  private glyphData(kind: 'rekg' | 'cpr' | 'defi', x: number, y: number) {
    const g = this.ctx;
    g.strokeStyle = '#000'; g.fillStyle = '#000'; g.lineWidth = 1.3;
    if (kind === 'cpr') {
      // Helfer über dem Patienten (Reanimation)
      g.beginPath(); g.arc(x, y - 5.5, 2, 0, Math.PI * 2); g.fill();
      g.fillRect(x - 2.5, y - 3, 5, 5);
      g.fillRect(x - 6, y + 3, 12, 3);
      g.fillRect(x + 5, y + 2, 2.5, 2.5);
      return;
    }
    g.setLineDash([2.2, 1.6]); g.beginPath(); g.arc(x, y, 7, 0, Math.PI * 2); g.stroke(); g.setLineDash([]);
    g.beginPath();
    if (kind === 'rekg') { g.moveTo(x - 6, y + 1); g.lineTo(x - 2, y + 1); g.lineTo(x - 0.5, y - 5); g.lineTo(x + 1.5, y + 4); g.lineTo(x + 3, y + 1); g.lineTo(x + 6, y + 1); g.stroke(); }
    else { g.moveTo(x + 1.5, y - 5); g.lineTo(x - 3, y + 1); g.lineTo(x + 0.5, y + 1); g.lineTo(x - 1.5, y + 5.5); g.lineTo(x + 3.5, y - 1); g.lineTo(x, y - 1); g.closePath(); g.fill(); }
  }

  /** Einsatz-Übersicht (GAN 8.5.2, Bild 8-5): alle gespeicherten Einsätze, jüngster zuerst */
  private drawEinsatz(d: Device, sel: number) {
    this.rect(0, 25, W, 431, '#fff');
    this.overviewBar('Einsatz-Übersicht', d.einsaetze.length);
    const cols = [
      { x: 0, w: 116, label: 'Einsatz' }, { x: 116, w: 124, label: 'Zeit/Datum' }, { x: 240, w: 132, label: 'Pat. ID' },
      { x: 372, w: 46, label: 'm/w' }, { x: 418, w: 42, label: 'Alter' }, { x: 460, w: 52, label: 'Gew.' },
      { x: 512, w: 52, label: 'Größe' }, { x: 564, w: 76, label: 'Daten' },
    ];
    this.tableHead(cols, 49);
    const rh = 20, rows = Math.floor((456 - 73) / rh);
    const first = Math.max(0, Math.min(sel - rows + 1, d.einsaetze.length - rows));
    const p2 = (n: number) => String(n).padStart(2, '0');
    for (let r = 0; r < rows; r++) {
      const i = first + r;
      const e = d.einsatzInfo(i);
      if (!e) break;
      const y = 73 + r * rh, cy = y + rh / 2;
      if (i === sel) this.rect(0, y, 564, rh, '#ffa500');
      for (const c of cols.slice(0, -1)) this.rect(c.x + c.w - 1, y, 1, rh, '#c8c8c8');
      const st = e.start;
      const vals = [e.id, `${p2(st.getHours())}:${p2(st.getMinutes())} ${p2(st.getDate())}.${p2(st.getMonth() + 1)}.${st.getFullYear()}`, e.patient || '--', '--', '--', '--', '--'];
      vals.forEach((v, k) => this.t(v, cols[k].x + 2, cy, '#000', '12px DV'));
      let x = cols[7].x + 10;
      if (e.rekgs.length) { this.glyphData('rekg', x, cy); } x += 19;
      if (e.cpr) this.glyphData('cpr', x, cy); x += 19;
      if (e.defi) this.glyphData('defi', x, cy);
    }
  }

  /** R-EKG-Übersicht eines Einsatzes (GAN Bild 8-6) */
  private drawRekgList(d: Device, ei: number, sel: number) {
    const e = d.einsatzInfo(ei);
    this.rect(0, 25, W, 431, '#fff');
    this.overviewBar('R-EKG-Übersicht', e?.rekgs.length ?? 0);
    if (!e) return;
    const p2 = (n: number) => String(n).padStart(2, '0');
    const stamp = (dt: Date) => `${p2(dt.getHours())}:${p2(dt.getMinutes())} ${p2(dt.getDate())}.${p2(dt.getMonth() + 1)}.${dt.getFullYear()}`;
    this.rect(0, 49, W, 80, '#dedbde');
    const info: [string, string][] = [
      [`Einsatz-ID: ${e.id}`, 'Geschlecht: --, Alter: --'], [`Zeit/Datum: ${stamp(e.start)}`, 'Geburtsdatum: --'],
      [`Patienten-ID: --`, 'Gewicht: --, Größe: --'], [`Name: ${e.patient || '--'}`, `R-EKG-Anzahl: ${e.rekgs.length}`],
    ];
    info.forEach(([l, r], k) => { this.t(l, 3, 59 + k * 20, '#000', '13px DV'); this.t(r, 320, 59 + k * 20, '#000', '13px DV'); });
    const cols = [{ x: 0, w: 120, label: 'Zeit/Datum' }, { x: 120, w: 170, label: 'R-EKG-Nr.' }, { x: 290, w: 140, label: 'Ableitungen' }, { x: 430, w: 210, label: 'Glasgow' }];
    this.tableHead(cols, 129);
    e.rekgs.slice(0, 15).forEach((r, k) => {
      const y = 153 + k * 20, cy = y + 10;
      if (k === sel) this.rect(0, y, 625, 20, '#ffa500');
      for (const c of cols.slice(0, -1)) this.rect(c.x + c.w - 1, y, 1, 20, '#c8c8c8');
      const dt = d.clockDate(r.t);
      this.t(stamp(dt), 3, cy, '#000', '13px DV');
      this.t(`R-EKG ${r.nr}`, 123, cy, '#000', '13px DV');
      this.t(String(r.leads), 293, cy, '#000', '13px DV');
      this.t('Nein', 433, cy, '#000', '13px DV'); // Glasgow-Interpretation: Option nicht nachgebildet
    });
  }

  /** Elektrodenplatzierung Schrittmacher (Foto Mattsee): Bild über dem grünen Panel, Unterschrift in der Meldungszeile */
  private drawPacerPlacement(text: string) {
    const x = 122, y = 192, w = 384, h = 204;
    this.rect(x, y, w, h, '#fff');
    this.frame(x, y, w, h, '#2f8f7a', 1);
    const g = this.ctx;
    const X = (f: number) => x + f * w, Y = (f: number) => y + f * h;
    g.strokeStyle = '#111'; g.lineWidth = 2; g.lineCap = 'round'; g.lineJoin = 'round';
    // Kopf im Profil (Blick nach links), Ohr, Hals
    g.beginPath();
    g.moveTo(X(0.47), Y(0.43)); g.lineTo(X(0.46), Y(0.36));
    g.quadraticCurveTo(X(0.43), Y(0.35), X(0.43), Y(0.31)); g.lineTo(X(0.42), Y(0.27)); g.lineTo(X(0.405), Y(0.24));
    g.lineTo(X(0.42), Y(0.215)); g.quadraticCurveTo(X(0.42), Y(0.08), X(0.47), Y(0.045));
    g.quadraticCurveTo(X(0.56), Y(0.0), X(0.575), Y(0.12)); g.quadraticCurveTo(X(0.58), Y(0.25), X(0.555), Y(0.33));
    g.lineTo(X(0.565), Y(0.44));
    g.stroke();
    g.beginPath(); g.arc(X(0.53), Y(0.2), 6, -1.2, 1.6); g.stroke();
    // Schultern, Arme, Rumpf
    g.beginPath(); g.moveTo(X(0.47), Y(0.43)); g.quadraticCurveTo(X(0.3), Y(0.46), X(0.26), Y(0.62)); g.lineTo(X(0.24), Y(0.96)); g.stroke();
    g.beginPath(); g.moveTo(X(0.565), Y(0.44)); g.quadraticCurveTo(X(0.72), Y(0.46), X(0.75), Y(0.62)); g.lineTo(X(0.78), Y(0.94)); g.stroke();
    g.lineWidth = 1.5;
    g.beginPath(); g.moveTo(X(0.32), Y(0.72)); g.lineTo(X(0.33), Y(0.97)); g.stroke();
    g.beginPath(); g.moveTo(X(0.69), Y(0.72)); g.lineTo(X(0.68), Y(0.97)); g.stroke();
    g.beginPath(); g.moveTo(X(0.36), Y(0.66)); g.quadraticCurveTo(X(0.42), Y(0.72), X(0.47), Y(0.68)); g.stroke();
    g.beginPath(); g.moveTo(X(0.55), Y(0.68)); g.quadraticCurveTo(X(0.6), Y(0.72), X(0.66), Y(0.66)); g.stroke();
    // Kabel (gestrichelt) und Rückenelektrode hinten (hellblau, gepunktet umrandet)
    g.setLineDash([3, 3]); g.lineWidth = 1;
    g.beginPath(); g.moveTo(X(0.2), Y(0.53)); g.quadraticCurveTo(X(0.4), Y(0.58), X(0.53), Y(0.55)); g.stroke();
    g.fillStyle = '#c9d6ee'; g.beginPath(); g.ellipse(X(0.535), Y(0.64), w * 0.04, h * 0.085, 0, 0, Math.PI * 2); g.fill(); g.stroke();
    g.setLineDash([]);
    // Frontelektrode (rot), überdeckt die Rückenelektrode teilweise
    g.fillStyle = '#e5261b'; g.beginPath(); g.ellipse(X(0.52), Y(0.78), w * 0.05, h * 0.1, 0, 0, Math.PI * 2); g.fill();
    g.lineCap = 'butt';
    this.t(text, W / 2, 264 + 168, '#fff', 'bold 19px DV', 'center');
  }

  private drawImage(d: Device, id: string, text: string) {
    if (id === 'pacerPlacement') return this.drawPacerPlacement(text);
    // Bildhinweis (S. 88 Bild 5-14, S. 97): Bildfeld weiß, Text auf Modusfarbe
    const x = 60, y = 90, w = 520, h = 340;
    const col = d.s.mode === 'pacer' ? GREEN : RED;
    this.rect(x, y, w, h, '#fff');
    this.frame(x, y, w, h, col, 2);
    const g = this.ctx;
    g.strokeStyle = '#000'; g.lineWidth = 2;
    // vereinfachte Oberkörper-Skizze (Originalgrafik nicht verfügbar → R-05)
    g.beginPath(); g.arc(320, 150, 28, 0, Math.PI * 2); g.stroke();
    g.beginPath(); g.moveTo(240, 300); g.quadraticCurveTo(250, 190, 320, 185); g.quadraticCurveTo(390, 190, 400, 300); g.stroke();
    g.fillStyle = '#c50000'; g.beginPath(); g.ellipse(305, 250, 16, 22, 0, 0, Math.PI * 2); g.fill();
    if (id === 'pacerPlacement') { g.fillStyle = '#2050c0'; g.globalAlpha = 0.5; g.beginPath(); g.ellipse(335, 235, 14, 20, 0, 0, Math.PI * 2); g.fill(); g.globalAlpha = 1; }
    this.rect(x, y + h - 42, w, 42, col);
    this.t(text, W / 2, y + h - 21, '#fff', 'bold 18px DV', 'center');
  }
}

function menuItems() { return MAIN_MENU.value.map((m) => m.label); }
function subItems(i: number) { return MAIN_MENU.value[i].children; }
