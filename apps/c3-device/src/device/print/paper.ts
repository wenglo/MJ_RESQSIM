/** Papier des Thermodruckers: Maße, Schrift, Raster, Kurvenstücke, Aufzeichnung, Seitenaufbau (Teil von printout.ts). */
import type { Device } from '@resqsim/sim-core';

export const PX_MM = 6; // Auflösung des Papierbilds
export const PAPER_MM = 106;
export const PAPER_PX = PAPER_MM * PX_MM;
export const MAX_LEN_MM = 2700; // Canvas-Grenze (iPad) – längere Protokolle werden gekürzt
export const FEED_STORED = 50; // mm/s Vorschub für gespeicherte Daten (ANNAHME)
export const LIVE_MAX_MM = 2500; // Begrenzung Echtzeitausdruck (Speicher)
export const PAGE_MM = 200; // Seitenlänge zwischen den Faltmarken (gefaltet ≈ DIN-A4-Breite, GAN 8.5.1) – ANNAHME
export const FOOT_MM = 98; // Oberkante des Seitenfußes
export const SAFE_MM = 94; // Inhalt bleibt über dem Seitenfuß
export const SW = 'REL-SIM-1.0_C3'; // Softwarestand (Simulation)
export const INK = '#1b1b1b';
export const PAPER = '#fdfcfc'; // weißes Thermopapier
/** vorgedrucktes Raster (Original-EKG-Papier corpuls3): 1 mm hellrot, 5 mm kräftiger rot */
export const GRID_FINE = '#fcecef', GRID_BOLD = '#f6d0d7'; // dezent (Rückmeldung: Rot zu kräftig, Schrift schlecht lesbar)
export const PREPRINT = '#e7798c';
/** Schrift auf dem Papier: tiefschwarz und kräftig (Kurvenlinien bleiben INK) */
export const TEXT_INK = '#000000';
export const TEXT_STROKE_MM = 0.04; // nur Kantenglättung abdunkeln: dicke Kontur ließ Zeichen zulaufen („--“, „%“)
/** Druckerschrift des Originals: DejaVu Sans (GAN Bild 6-12 ff.); DVC = DejaVu Sans Condensed (Glasgow-Seiten) */
export const FONT = '"DV", "DejaVu Sans", sans-serif';
/** Schriftschnitt: b fett (Standard), n normal, c schmal fett, cn schmal normal */
export type Face = 'b' | 'n' | 'c' | 'cn';
export const TXT = 2.75; // mm Schrifthöhe Standardtext
export const LINE = 3.85; // mm Zeilenabstand

/** Text mit Kontur zeichnen: kräftiger als die normale Schrift, ohne die Laufweite zu ändern */
export function inkText(ctx: CanvasRenderingContext2D, text: string, x: number, y: number, maxW?: number) {
  ctx.fillStyle = TEXT_INK; ctx.strokeStyle = TEXT_INK;
  ctx.lineWidth = TEXT_STROKE_MM * PX_MM; ctx.lineJoin = 'round';
  ctx.strokeText(text, x, y, maxW);
  ctx.fillText(text, x, y, maxW);
}
/** Thermodruck: Text fett (kräftig, klar), Überschriften größer statt dicker; Face für die Seiten mit anderem Schnitt */
export const font = (mm: number, _bold = false, face: Face = 'b') =>
  `${face === 'n' || face === 'cn' ? 'normal' : 'bold'} ${mm * PX_MM}px ${face === 'c' || face === 'cn' ? '"DVC", ' : ''}${FONT}`;
/** Text an mm-Position (oben links) */
export function tx(ctx: CanvasRenderingContext2D, s: string, xMm: number, yMm: number, sizeMm = TXT, bold = false, align: CanvasTextAlign = 'left', face: Face = 'b') {
  ctx.font = font(sizeMm, bold, face); ctx.textBaseline = 'top'; ctx.textAlign = align;
  inkText(ctx, s, xMm * PX_MM, yMm * PX_MM);
  ctx.textAlign = 'left';
}
/** Text mit vertikaler Mitte bei yMm (Positionen aus den Abbildungen der GAN ausgemessen) */
export function tm(ctx: CanvasRenderingContext2D, s: string, xMm: number, yMm: number, sizeMm: number, face: Face = 'b', align: CanvasTextAlign = 'left') {
  ctx.font = font(sizeMm, true, face); ctx.textBaseline = 'middle'; ctx.textAlign = align;
  inkText(ctx, s, xMm * PX_MM, yMm * PX_MM);
  ctx.textAlign = 'left'; ctx.textBaseline = 'top';
}
export function rule(ctx: CanvasRenderingContext2D, xMm: number, yMm: number, wMm: number, dashed = false) {
  ctx.fillStyle = TEXT_INK;
  if (!dashed) { ctx.fillRect(xMm * PX_MM, yMm * PX_MM, wMm * PX_MM, 0.25 * PX_MM); return; }
  for (let x = 0; x < wMm; x += 2) ctx.fillRect((xMm + x) * PX_MM, yMm * PX_MM, 1 * PX_MM, 0.25 * PX_MM);
}
export function vrule(ctx: CanvasRenderingContext2D, xMm: number, y0: number, y1: number, dashed = false) {
  ctx.fillStyle = TEXT_INK;
  if (!dashed) { ctx.fillRect(xMm * PX_MM, y0 * PX_MM, 0.25 * PX_MM, (y1 - y0) * PX_MM); return; }
  for (let y = y0; y < y1; y += 2) ctx.fillRect(xMm * PX_MM, y * PX_MM, 0.25 * PX_MM, 1 * PX_MM);
}
export const measure = (() => {
  const m = document.createElement('canvas').getContext('2d')!;
  return (s: string, sizeMm = TXT, bold = false) => { m.font = font(sizeMm, bold); return m.measureText(s).width / PX_MM; };
})();
export const p2 = (n: number) => String(n).padStart(2, '0');
export const hms = (d: Date) => `${p2(d.getHours())}:${p2(d.getMinutes())}:${p2(d.getSeconds())}`;
export const hm = (d: Date) => `${p2(d.getHours())}:${p2(d.getMinutes())}`;
export const dmy = (d: Date) => `${p2(d.getDate())}.${p2(d.getMonth() + 1)}.${d.getFullYear()}`;
export const utc = (d: Date) => { const o = -d.getTimezoneOffset(); return `UTC${o >= 0 ? '+' : '-'}${p2(Math.floor(Math.abs(o) / 60))}:${p2(Math.abs(o) % 60)}`; };

export interface Channel { label: string; f: (ts: number) => number | null; min: number; max: number; ecg: boolean; gain?: number }

// ───────────────────────── Papier ─────────────────────────
/** Papierbild im Querformat: Länge entlang x, 106 mm quer (y) */
export class Paper {
  canvas = document.createElement('canvas');
  ctx: CanvasRenderingContext2D;
  private sized = false;
  constructor(lengthPx: number) {
    this.ctx = this.canvas.getContext('2d')!;
    this.resize(lengthPx);
  }
  get lengthPx() { return this.canvas.width; }
  resize(lengthPx: number) {
    const from = this.sized ? this.lengthPx : 0;
    const old = this.sized ? (() => { const c = document.createElement('canvas'); c.width = this.canvas.width; c.height = this.canvas.height; c.getContext('2d')!.drawImage(this.canvas, 0, 0); return c; })() : null;
    this.canvas.width = Math.max(1, Math.round(lengthPx)); this.canvas.height = PAPER_PX;
    this.ctx.fillStyle = PAPER;
    this.ctx.fillRect(0, 0, this.canvas.width, this.canvas.height);
    if (old) this.ctx.drawImage(old, 0, 0);
    this.sized = true;
    // vorgedrucktes Raster und Herstelleraufdruck auf dem ganzen Papier, einmalig für den neuen Abschnitt
    grid(this.ctx, from, this.canvas.width);
  }
}

/** mm-Raster auf gefülltem Papiergrund; am unteren Rand der rote Aufdruck des Papiers (Bild 8-4, 6-22) */
export function grid(ctx: CanvasRenderingContext2D, x0: number, x1: number) {
  for (const bold of [false, true]) {
    ctx.fillStyle = bold ? GRID_BOLD : GRID_FINE;
    const w = bold ? 1.6 : 1;
    for (let mm = Math.ceil(x0 / PX_MM); mm * PX_MM < x1; mm++) if ((mm % 5 === 0) === bold) ctx.fillRect(mm * PX_MM, 0, w, PAPER_PX);
    for (let mm = 0; mm * PX_MM < PAPER_PX; mm++) if ((mm % 5 === 0) === bold) ctx.fillRect(x0, mm * PX_MM, x1 - x0, w);
  }
  ctx.fillStyle = PREPRINT;
  ctx.textBaseline = 'top';
  for (let mm = Math.ceil(x0 / PX_MM / 100) * 100; mm * PX_MM < x1; mm += 100) {
    ctx.font = font(2.3, true); ctx.fillText('corpuls³', (mm + 6) * PX_MM, 103 * PX_MM);
    ctx.font = font(2.2); ctx.fillText('P/N 04121', (mm + 30) * PX_MM, 103.1 * PX_MM);
    ctx.fillText('02.10', (mm + 60) * PX_MM, 103.1 * PX_MM);
  }
}

/** Seitenfuß (Bild 8-4): „Seite n“ links, Softwarestand rechts; Faltmarken oben und unten am Seitenbeginn */
export function footer(ctx: CanvasRenderingContext2D, x0: number, x1: number, page: number) {
  tx(ctx, `Seite ${page}`, x0 + 3, FOOT_MM, 2.5);
  tx(ctx, SW, x1 - 3, FOOT_MM, 2.5, false, 'right');
  if (page > 1) { vrule(ctx, x0, 0, 4); vrule(ctx, x0, 102, 106); }
}

/** 1-mV-Marke (Rechteckimpuls) mit Beschriftung; gain in mm/mV */
export function mvMark(ctx: CanvasRenderingContext2D, xMm: number, baseMm: number, gain: number) {
  ctx.strokeStyle = INK; ctx.lineWidth = 1.6;
  ctx.beginPath();
  ctx.moveTo(xMm * PX_MM, baseMm * PX_MM); ctx.lineTo((xMm + 1) * PX_MM, baseMm * PX_MM);
  ctx.lineTo((xMm + 1) * PX_MM, (baseMm - gain) * PX_MM); ctx.lineTo((xMm + 4) * PX_MM, (baseMm - gain) * PX_MM);
  ctx.lineTo((xMm + 4) * PX_MM, baseMm * PX_MM); ctx.lineTo((xMm + 5) * PX_MM, baseMm * PX_MM);
  ctx.stroke();
  tx(ctx, '1mV', xMm, baseMm + 0.6, 2);
}

/** EKG-Abschnitt: von ts0 über lenMm mit speed mm/s; Grundlinie baseMm, Verstärkung gain mm/mV, Clip [top, bottom] */
export function ecgSpan(ctx: CanvasRenderingContext2D, f: (ts: number) => number | null, ts0: number, xMm: number, lenMm: number, speed: number, baseMm: number, gain: number, top: number, bottom: number) {
  ctx.save();
  ctx.beginPath(); ctx.rect(xMm * PX_MM, top * PX_MM, lenMm * PX_MM, (bottom - top) * PX_MM); ctx.clip();
  ctx.strokeStyle = INK; ctx.lineWidth = 1.6; ctx.lineJoin = 'round';
  ctx.beginPath();
  let pen = false;
  for (let px = 0; px <= lenMm * PX_MM; px++) {
    const v = f(ts0 + px / PX_MM / speed);
    if (v === null || !Number.isFinite(v)) { pen = false; continue; }
    const x = xMm * PX_MM + px, y = (baseMm - v * gain) * PX_MM;
    if (pen) ctx.lineTo(x, y); else { ctx.moveTo(x, y); pen = true; }
  }
  ctx.stroke();
  ctx.restore();
}

/** Kopfblock wie R-EKG-Ausdruck (Bild 6-12): Titelzeile, Gruppen aus zwei Spalten, durch Linien getrennt.
 *  Liefert die Breite in mm; ohne ctx wird nur gemessen. */
export function infoBlock(ctx: CanvasRenderingContext2D | null, xMm: number, title: string, titleRight: string, groups: [string, string][][]): number {
  const rows = groups.flat();
  const colL = Math.max(measure(title, 3, true), ...rows.map((r) => measure(r[0]))) + 4;
  const colR = Math.max(measure(titleRight, 3, true), ...rows.map((r) => measure(r[1])));
  const w = colL + colR + 2;
  if (!ctx) return w;
  let y = 3;
  tx(ctx, title, xMm, y, 3, true);
  tx(ctx, titleRight, xMm + w, y, 3, true, 'right');
  y += 4.6;
  for (const g of groups) {
    rule(ctx, xMm, y, w); y += 1;
    for (const [l, r] of g) { tx(ctx, l, xMm, y); tx(ctx, r, xMm + colL, y); y += LINE; }
    y += 0.4;
  }
  return w;
}

// ───────────────────────── Aufzeichnung ─────────────────────────
export type VitalSample = { ts: number; hf: number | null; spo2: number | null; pp: number | null; co2: number | null; af: number | null; nibd: string | null };
export type Vitals = Omit<VitalSample, 'ts'>;

/** Laufende Aufzeichnung der EKG-Kurve (Auto-Ableitung) und der Vitalwerte – Grundlage für die EKGs im Protokoll und
 *  im Schockprotokoll, auch nach einem Rhythmuswechsel und für frühere Einsätze der Sitzung */
export class Recorder {
  static readonly HZ = 125;
  private buf = new Float32Array(Recorder.HZ * 3 * 3600).fill(NaN); // 3 h Ringspeicher
  private t0: number | null = null; // ts des Index 0
  private last = -Infinity;
  label = 'II';
  vitals: VitalSample[] = [];
  private lastVit = -Infinity;

  sample(d: Device, ts: number) {
    if (this.t0 === null) { this.t0 = ts; this.last = ts - 1 / Recorder.HZ; }
    const on = d.s.power === 'on';
    const lead = d.monitor.autoLead();
    this.label = lead;
    const step = 1 / Recorder.HZ;
    if (ts - this.last > 5) this.last = ts - 5; // nach langer Pause nicht nachholen
    for (let t = this.last + step; t <= ts; t += step) {
      const i = Math.round((t - this.t0) * Recorder.HZ);
      const v = on ? d.monitor.ecg(lead, t) : null;
      this.buf[((i % this.buf.length) + this.buf.length) % this.buf.length] = v === null ? NaN : v;
      this.last = t;
    }
    if (on && ts - this.lastVit >= 5) {
      this.lastVit = ts;
      const m = d.monitor.measured, n = d.monitor.nibd.last;
      this.vitals.push({ ts, hf: m.hf, spo2: m.spo2, pp: m.pp, co2: m.etco2, af: m.af, nibd: n ? `${n.sys}/${n.dia} (${n.map})` : null });
      if (this.vitals.length > 4000) this.vitals.shift();
    }
  }
  /** aufgezeichneter Wert (mV) oder null */
  at = (ts: number): number | null => {
    if (this.t0 === null || ts > this.last || ts < this.last - this.buf.length / Recorder.HZ + 1) return null;
    const i = Math.round((ts - this.t0) * Recorder.HZ);
    const v = this.buf[((i % this.buf.length) + this.buf.length) % this.buf.length];
    return Number.isNaN(v) ? null : v;
  };
  /** Vitalwerte zum Zeitpunkt ts (letzter Wert davor) */
  vitalsAt(ts: number): Vitals | null {
    let r: VitalSample | null = null;
    for (const v of this.vitals) { if (v.ts <= ts + 0.5) r = v; else break; }
    return r;
  }
  /** Mittelwerte der Vitalparameter über [a, b] */
  mean(a: number, b: number): Vitals {
    const xs = this.vitals.filter((v) => v.ts >= a && v.ts <= b);
    const avg = (k: 'hf' | 'spo2' | 'pp' | 'co2' | 'af') => { const v = xs.map((x) => x[k]).filter((x): x is number => x !== null); return v.length ? Math.round(v.reduce((s, x) => s + x, 0) / v.length) : null; };
    return { hf: avg('hf'), spo2: avg('spo2'), pp: avg('pp'), co2: avg('co2'), af: avg('af'), nibd: xs.length ? xs[xs.length - 1].nibd : null };
  }
}

// ───────────────────────── Ausdruck ─────────────────────────
export class Printout {
  /** bereits aus dem Schacht gelaufene Länge (mm) */
  outMm = 0;
  /** fertig gedruckte Länge (mm), Papierbild bis hierhin gültig */
  doneMm = 0;
  /** Gesamtlänge (mm), null = Echtzeitausdruck läuft noch */
  totalMm: number | null;
  finishedAt: number | null = null;
  torn = false;
  /** fertig, aber noch nicht abgerissen (Vorschau folgt) */
  pendingTear = false;
  private lastY: (number | null)[] = [];
  private lastTick = 0;
  private pages = 0;
  /** Druck wurde abgebrochen: Papier läuft noch bis hinter den Vermerk */
  ending = false;
  /** Vermerk beim Ende eines Echtzeitausdrucks; null = regulär beendet (AutoAus) */
  stopNote: string | null = null;

  /** Vermerk ab atMm setzen: alles dahinter verwerfen (wurde nicht gedruckt), senkrechte Linie über die Papierbreite,
   *  dahinter der Text quer zum Papier (von unten nach oben zu lesen), dann Nachlauf bis zur Abreißkante.
   *  „AUSDRUCK BEENDET“ nach vollständigem Druck, „DRUCKVORGANG ABGEBROCHEN“ nach Abbruch mit der Taste Drucken. */
  private note(atMm: number, text: string) {
    const x0 = atMm + 4, end = x0 + 6.5 + 20;
    if (end * PX_MM > this.paper.lengthPx) this.paper.resize(Math.ceil(end * PX_MM) + 10);
    const ctx = this.paper.ctx, from = Math.floor(atMm * PX_MM);
    ctx.fillStyle = PAPER;
    ctx.fillRect(from, 0, this.paper.lengthPx - from, PAPER_PX);
    grid(ctx, from, this.paper.lengthPx);
    // Original (GAN Bild 6-13, 6-15): gestrichelte Linie über die Papierbreite, dahinter der Vermerk quer, von oben nach
    // unten zu lesen
    vrule(ctx, x0, 0, PAPER_MM, true);
    ctx.save();
    ctx.translate((x0 + 6.0) * PX_MM, (PAPER_MM / 2 + 0.5) * PX_MM);
    ctx.rotate(Math.PI / 2);
    ctx.font = font(3.55); ctx.textBaseline = 'middle'; ctx.textAlign = 'center';
    inkText(ctx, text, 0, 0);
    ctx.restore();
    ctx.textAlign = 'left';
    this.doneMm = end;
    this.totalMm = end;
  }
  /** Druck vorzeitig beenden (Abbruch); läuft danach mit dem Vermerk aus */
  finishWithNote(atMm: number, text = 'DRUCKVORGANG ABGEBROCHEN') {
    if (this.ending) return;
    this.ending = true;
    this.note(atMm, text);
  }

  constructor(
    public readonly kind: string,
    public readonly title: string,
    public readonly paper: Paper,
    totalMm: number | null,
    private readonly live?: { t0: number; speed: number; channels: Channel[]; header: string[] },
    endNote = true,
  ) {
    this.totalMm = totalMm;
    if (live) {
      this.lastY = live.channels.map(() => null);
      drawLiveHeader(paper.ctx, live.header, live.speed);
    }
    if (totalMm !== null) {
      this.doneMm = totalMm; // vorab vollständig gerendert
      if (endNote) this.note(Math.max(0, totalMm - 3), 'AUSDRUCK BEENDET'); // regulär ganz durchgelaufen
    }
  }

  /** Echtzeit-Kurven bis Zeitpunkt ts weiterzeichnen */
  feed(ts: number, running: boolean) {
    const L = this.live;
    if (!L) return;
    const target = Math.min(LIVE_MAX_MM, Math.max(0, (ts - L.t0) * L.speed));
    if (target > this.doneMm) {
      const x1 = Math.floor(target * PX_MM);
      if (x1 + 10 > this.paper.lengthPx) this.paper.resize(Math.min(LIVE_MAX_MM * PX_MM + 20, Math.max(this.paper.lengthPx * 2, x1 + 600)));
      drawCurveSpan(this.paper.ctx, L.channels, L.t0, L.speed, Math.floor(this.doneMm * PX_MM), x1, this.lastY);
      this.doneMm = target;
      // Seitenfuß und Faltmarken, sobald eine Seite begonnen hat
      while (this.pages * PAGE_MM < this.doneMm) { footer(this.paper.ctx, this.pages * PAGE_MM, (this.pages + 1) * PAGE_MM, this.pages + 1); this.pages++; }
    }
    if (!running || target >= LIVE_MAX_MM) this.finishWithNote(this.doneMm, this.stopNote ?? 'AUSDRUCK BEENDET');
  }

  /** Papier läuft aus dem Schacht; true, sobald fertig */
  advance(tMs: number): boolean {
    const dt = this.lastTick ? Math.min(0.1, (tMs - this.lastTick) / 1000) : 0;
    this.lastTick = tMs;
    // Echtzeit: Papier läuft mit der Schreibgeschwindigkeit; gespeicherte Daten mit festem Vorschub
    if (this.totalMm === null) this.outMm = this.doneMm;
    else this.outMm = Math.min(this.totalMm, this.outMm + (this.live && !this.ending ? this.live.speed : FEED_STORED) * dt); // Nachlauf zügig
    if (this.totalMm !== null && this.outMm >= this.totalMm && this.finishedAt === null) this.finishedAt = tMs;
    return this.finishedAt !== null;
  }
}

// ───────────────────────── Echtzeitausdruck ─────────────────────────
export const LIVE_TOP_MM = 11;
/** Kopf des Echtzeitausdrucks: „ECHTZEITAUSDRUCK“ auf der ersten Seite (GAN 7.1.3) */
export function drawLiveHeader(ctx: CanvasRenderingContext2D, lines: string[], speed: number) {
  tx(ctx, lines[0], 3, 1.5, 3, true);
  tx(ctx, lines[1] ?? '', 3, 6);
  tx(ctx, `${String(speed).replace('.', ',')} mm/s`, 3 + measure(lines[0], 3, true) + 8, 1.7);
}

export function rows(n: number) {
  const h = (SAFE_MM - LIVE_TOP_MM) / Math.max(1, n);
  return { top: LIVE_TOP_MM, h };
}

/** Kurvenabschnitt [x0, x1) in Papierpixeln zeichnen (Echtzeitausdruck, bis zu 6 Kurven untereinander) */
export function drawCurveSpan(ctx: CanvasRenderingContext2D, ch: Channel[], t0: number, speed: number, x0: number, x1: number, lastY: (number | null)[]) {
  if (x1 <= x0) return;
  const { top, h } = rows(ch.length);
  ch.forEach((c, i) => {
    const rt = (top + i * h) * PX_MM, rh = h * PX_MM;
    const gain = c.gain ?? 10;
    const base = rt + rh * 0.62;
    const yOf = (v: number) => (c.ecg ? base - v * gain * PX_MM : rt + rh - 2 - ((v - c.min) / (c.max - c.min)) * (rh - 6));
    const startX = c.ecg ? 8 * PX_MM : 0; // Platz für die mV-Marke am Anfang
    const from = Math.max(x0, startX);
    if (from < x1) {
      // je Kanal neu setzen: die Beschriftung (inkText) ändert Farbe und Strichstärke
      ctx.strokeStyle = INK;
      ctx.lineWidth = 1.6;
      ctx.lineJoin = 'round';
      ctx.save();
      ctx.beginPath();
      ctx.rect(from - 1, rt, x1 - from + 2, rh);
      ctx.clip();
      ctx.beginPath();
      let prev = lastY[i];
      for (let x = from; x < x1; x++) {
        const v = c.f(t0 + x / PX_MM / speed);
        if (v === null) { prev = null; continue; }
        const y = yOf(v);
        if (prev === null) ctx.moveTo(x, y); else { ctx.moveTo(x - 1, prev); ctx.lineTo(x, y); }
        prev = y;
      }
      ctx.stroke();
      ctx.restore();
      lastY[i] = prev;
    }
    if (c.ecg && x0 === 0) mvMark(ctx, 1.5, base / PX_MM, gain);
    // Beschriftung am Anfang und alle 100 mm
    for (let mm = Math.ceil(x0 / PX_MM / 100) * 100; mm * PX_MM < x1; mm += 100) tx(ctx, c.label, mm + (mm === 0 ? 9 : 2), top + i * h + 0.8, 2.8, true);
  });
}

// ───────────────────────── Text im Querformat ─────────────────────────
/** Textzeile; rule = Trennlinie */
export type Row = { text: string; size?: number; bold?: boolean; rule?: boolean; gap?: number };
export const lineMm = (r: Row) => (r.rule ? 2.5 : (r.size ?? TXT) * 1.42) + (r.gap ?? 0);

/** Zeilen quer über das Papier, bei Bedarf in weiteren Spalten entlang des Papiers; zeichnet ab xMm, liefert die Länge */
export function textColumns(ctx: CanvasRenderingContext2D | null, xMm: number, rows: Row[]): number {
  const TOP = 3, GAP = 8;
  const colW = Math.max(40, ...rows.filter((r) => !r.rule).map((r) => measure(r.text, r.size ?? TXT, r.bold) + 1));
  const cols: Row[][] = [[]];
  let y = TOP;
  rows.forEach((r, i) => {
    const need = lineMm(r) + (r.rule || r.bold ? lineMm(rows[i + 1] ?? r) : 0);
    if (y + need > SAFE_MM && cols[cols.length - 1].length) { cols.push([]); y = TOP; if (r.rule) return; }
    cols[cols.length - 1].push(r);
    y += lineMm(r);
  });
  const len = cols.length * colW + (cols.length - 1) * GAP;
  if (!ctx) return len;
  cols.forEach((col, ci) => {
    const x = xMm + ci * (colW + GAP);
    let yy = TOP;
    for (const r of col) {
      yy += r.gap ?? 0;
      if (r.rule) { rule(ctx, x, yy + 1, colW); yy += 2.5; continue; }
      tx(ctx, r.text, x, yy, r.size ?? TXT, r.bold);
      yy += lineMm(r) - (r.gap ?? 0);
    }
  });
  return len;
}

/** Abschnitte nacheinander auf ein Papier setzen; jeder Abschnitt beginnt eine Seite (Seitenfuß, Faltmarke) */
export type Section = { len: number; draw: (ctx: CanvasRenderingContext2D, x: number) => void };
/** Teil des R-EKG-Ausdrucks; sep = gestrichelte Trennlinie danach (Seitenwechsel, Bild 6-14), joined = der nächste
 *  Teil schließt ohne Trennlinie an (Brustwandableitungen nach den Extremitätenableitungen, Bild 6-12) */
export type RekgSection = Section & { sep?: boolean; joined?: boolean };
export function compose(sections: Section[]): { paper: Paper; lenMm: number } {
  const MARGIN = 4, GAP = 6;
  let total = MARGIN;
  const fit: Section[] = [];
  for (const s of sections) {
    if (fit.length && total + s.len + GAP > MAX_LEN_MM) break;
    fit.push(s); total += s.len + GAP;
  }
  const paper = new Paper(Math.ceil((total + 4) * PX_MM));
  let x = MARGIN;
  fit.forEach((s, i) => {
    const x0 = i === 0 ? 0 : x - GAP / 2;
    s.draw(paper.ctx, x);
    x += s.len + GAP;
    footer(paper.ctx, x0, x - GAP / 2, i + 1);
  });
  return { paper, lenMm: total + 4 };
}

// ───────────────────────── Druckerausgabe ─────────────────────────
