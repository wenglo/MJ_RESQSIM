/**
 * Virtueller Thermodrucker (Komponente A): erzeugt aus den Druckaufträgen des Geräts (Device.print, Log 'print')
 * ein Papierbild, lässt es aus dem Druckerschacht laufen, reißt es automatisch ab und zeigt es in einer Vorschau.
 *
 * Alle Ausdrucke im Querformat: die Zeit (bzw. die Leserichtung) läuft entlang des Papiers, Text quer darüber.
 * Aufbau nach GAN: Echtzeitausdruck (Bild 6-22/6-29, 7.1.3), Ruhe-EKG (Bild 6-12), Protokoll (8.5.1, Tabelle 8-1,
 * Bild 8-4), Schockprotokoll (8.5.1), Screenshot (8.7). Papier 106 mm (GAN Tab. A-15), vorgedrucktes rotes mm-Raster
 * mit Herstelleraufdruck am Rand, Seitenfuß „Seite n“ + Softwarestand.
 * ANNAHMEN (am Original zu verifizieren, R-01): Seitenlänge/Faltung, Schriftgrößen, Reihenfolge der Protokollteile,
 * Impedanz und abgegebene Energie (simuliert), Stammdaten (Gerät, Funk, Besatzung) leer.
 * Das Vorschaufenster ist eine Simulationshilfe und gehört nicht zur Geräteoberfläche.
 */
import { analyzeRekg, buildJournal, ibpChannel, shockMeasure, type Device, type Lead, type RekgAnalysis } from '@resqsim/sim-core';

const PX_MM = 6; // Auflösung des Papierbilds
const PAPER_MM = 106;
const PAPER_PX = PAPER_MM * PX_MM;
const MAX_LEN_MM = 2700; // Canvas-Grenze (iPad) – längere Protokolle werden gekürzt
const FEED_STORED = 50; // mm/s Vorschub für gespeicherte Daten (ANNAHME)
const LIVE_MAX_MM = 2500; // Begrenzung Echtzeitausdruck (Speicher)
const PAGE_MM = 200; // Seitenlänge zwischen den Faltmarken (gefaltet ≈ DIN-A4-Breite, GAN 8.5.1) – ANNAHME
const FOOT_MM = 98; // Oberkante des Seitenfußes
const SAFE_MM = 94; // Inhalt bleibt über dem Seitenfuß
const SW = 'REL-SIM-1.0_C3'; // Softwarestand (Simulation)
const INK = '#1b1b1b';
const PAPER = '#fdfcfc'; // weißes Thermopapier
/** vorgedrucktes Raster (Original-EKG-Papier corpuls3): 1 mm hellrot, 5 mm kräftiger rot */
const GRID_FINE = '#fcecef', GRID_BOLD = '#f6d0d7'; // dezent (Rückmeldung: Rot zu kräftig, Schrift schlecht lesbar)
const PREPRINT = '#e7798c';
/** Schrift auf dem Papier: tiefschwarz und kräftig (Kurvenlinien bleiben INK) */
const TEXT_INK = '#000000';
const TEXT_STROKE_MM = 0.04; // nur Kantenglättung abdunkeln: dicke Kontur ließ Zeichen zulaufen („--“, „%“)
/** Druckerschrift des Originals: DejaVu Sans (GAN Bild 6-12 ff.); DVC = DejaVu Sans Condensed (Glasgow-Seiten) */
const FONT = '"DV", "DejaVu Sans", sans-serif';
/** Schriftschnitt: b fett (Standard), n normal, c schmal fett, cn schmal normal */
type Face = 'b' | 'n' | 'c' | 'cn';
const TXT = 2.75; // mm Schrifthöhe Standardtext
const LINE = 3.85; // mm Zeilenabstand

/** Text mit Kontur zeichnen: kräftiger als die normale Schrift, ohne die Laufweite zu ändern */
function inkText(ctx: CanvasRenderingContext2D, text: string, x: number, y: number, maxW?: number) {
  ctx.fillStyle = TEXT_INK; ctx.strokeStyle = TEXT_INK;
  ctx.lineWidth = TEXT_STROKE_MM * PX_MM; ctx.lineJoin = 'round';
  ctx.strokeText(text, x, y, maxW);
  ctx.fillText(text, x, y, maxW);
}
/** Thermodruck: Text fett (kräftig, klar), Überschriften größer statt dicker; Face für die Seiten mit anderem Schnitt */
const font = (mm: number, _bold = false, face: Face = 'b') =>
  `${face === 'n' || face === 'cn' ? 'normal' : 'bold'} ${mm * PX_MM}px ${face === 'c' || face === 'cn' ? '"DVC", ' : ''}${FONT}`;
/** Text an mm-Position (oben links) */
function tx(ctx: CanvasRenderingContext2D, s: string, xMm: number, yMm: number, sizeMm = TXT, bold = false, align: CanvasTextAlign = 'left', face: Face = 'b') {
  ctx.font = font(sizeMm, bold, face); ctx.textBaseline = 'top'; ctx.textAlign = align;
  inkText(ctx, s, xMm * PX_MM, yMm * PX_MM);
  ctx.textAlign = 'left';
}
/** Text mit vertikaler Mitte bei yMm (Positionen aus den Abbildungen der GAN ausgemessen) */
function tm(ctx: CanvasRenderingContext2D, s: string, xMm: number, yMm: number, sizeMm: number, face: Face = 'b', align: CanvasTextAlign = 'left') {
  ctx.font = font(sizeMm, true, face); ctx.textBaseline = 'middle'; ctx.textAlign = align;
  inkText(ctx, s, xMm * PX_MM, yMm * PX_MM);
  ctx.textAlign = 'left'; ctx.textBaseline = 'top';
}
function rule(ctx: CanvasRenderingContext2D, xMm: number, yMm: number, wMm: number, dashed = false) {
  ctx.fillStyle = TEXT_INK;
  if (!dashed) { ctx.fillRect(xMm * PX_MM, yMm * PX_MM, wMm * PX_MM, 0.25 * PX_MM); return; }
  for (let x = 0; x < wMm; x += 2) ctx.fillRect((xMm + x) * PX_MM, yMm * PX_MM, 1 * PX_MM, 0.25 * PX_MM);
}
function vrule(ctx: CanvasRenderingContext2D, xMm: number, y0: number, y1: number, dashed = false) {
  ctx.fillStyle = TEXT_INK;
  if (!dashed) { ctx.fillRect(xMm * PX_MM, y0 * PX_MM, 0.25 * PX_MM, (y1 - y0) * PX_MM); return; }
  for (let y = y0; y < y1; y += 2) ctx.fillRect(xMm * PX_MM, y * PX_MM, 0.25 * PX_MM, 1 * PX_MM);
}
const measure = (() => {
  const m = document.createElement('canvas').getContext('2d')!;
  return (s: string, sizeMm = TXT, bold = false) => { m.font = font(sizeMm, bold); return m.measureText(s).width / PX_MM; };
})();
const p2 = (n: number) => String(n).padStart(2, '0');
const hms = (d: Date) => `${p2(d.getHours())}:${p2(d.getMinutes())}:${p2(d.getSeconds())}`;
const hm = (d: Date) => `${p2(d.getHours())}:${p2(d.getMinutes())}`;
const dmy = (d: Date) => `${p2(d.getDate())}.${p2(d.getMonth() + 1)}.${d.getFullYear()}`;
const utc = (d: Date) => { const o = -d.getTimezoneOffset(); return `UTC${o >= 0 ? '+' : '-'}${p2(Math.floor(Math.abs(o) / 60))}:${p2(Math.abs(o) % 60)}`; };

interface Channel { label: string; f: (ts: number) => number | null; min: number; max: number; ecg: boolean; gain?: number }

// ───────────────────────── Papier ─────────────────────────
/** Papierbild im Querformat: Länge entlang x, 106 mm quer (y) */
class Paper {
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
function grid(ctx: CanvasRenderingContext2D, x0: number, x1: number) {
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
function footer(ctx: CanvasRenderingContext2D, x0: number, x1: number, page: number) {
  tx(ctx, `Seite ${page}`, x0 + 3, FOOT_MM, 2.5);
  tx(ctx, SW, x1 - 3, FOOT_MM, 2.5, false, 'right');
  if (page > 1) { vrule(ctx, x0, 0, 4); vrule(ctx, x0, 102, 106); }
}

/** 1-mV-Marke (Rechteckimpuls) mit Beschriftung; gain in mm/mV */
function mvMark(ctx: CanvasRenderingContext2D, xMm: number, baseMm: number, gain: number) {
  ctx.strokeStyle = INK; ctx.lineWidth = 1.6;
  ctx.beginPath();
  ctx.moveTo(xMm * PX_MM, baseMm * PX_MM); ctx.lineTo((xMm + 1) * PX_MM, baseMm * PX_MM);
  ctx.lineTo((xMm + 1) * PX_MM, (baseMm - gain) * PX_MM); ctx.lineTo((xMm + 4) * PX_MM, (baseMm - gain) * PX_MM);
  ctx.lineTo((xMm + 4) * PX_MM, baseMm * PX_MM); ctx.lineTo((xMm + 5) * PX_MM, baseMm * PX_MM);
  ctx.stroke();
  tx(ctx, '1mV', xMm, baseMm + 0.6, 2);
}

/** EKG-Abschnitt: von ts0 über lenMm mit speed mm/s; Grundlinie baseMm, Verstärkung gain mm/mV, Clip [top, bottom] */
function ecgSpan(ctx: CanvasRenderingContext2D, f: (ts: number) => number | null, ts0: number, xMm: number, lenMm: number, speed: number, baseMm: number, gain: number, top: number, bottom: number) {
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
function infoBlock(ctx: CanvasRenderingContext2D | null, xMm: number, title: string, titleRight: string, groups: [string, string][][]): number {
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
type VitalSample = { ts: number; hf: number | null; spo2: number | null; pp: number | null; co2: number | null; af: number | null; nibd: string | null };
type Vitals = Omit<VitalSample, 'ts'>;

/** Laufende Aufzeichnung der EKG-Kurve (Auto-Ableitung) und der Vitalwerte – Grundlage für die EKGs im Protokoll und
 *  im Schockprotokoll, auch nach einem Rhythmuswechsel und für frühere Einsätze der Sitzung */
class Recorder {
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
const LIVE_TOP_MM = 11;
/** Kopf des Echtzeitausdrucks: „ECHTZEITAUSDRUCK“ auf der ersten Seite (GAN 7.1.3) */
function drawLiveHeader(ctx: CanvasRenderingContext2D, lines: string[], speed: number) {
  tx(ctx, lines[0], 3, 1.5, 3, true);
  tx(ctx, lines[1] ?? '', 3, 6);
  tx(ctx, `${String(speed).replace('.', ',')} mm/s`, 3 + measure(lines[0], 3, true) + 8, 1.7);
}

function rows(n: number) {
  const h = (SAFE_MM - LIVE_TOP_MM) / Math.max(1, n);
  return { top: LIVE_TOP_MM, h };
}

/** Kurvenabschnitt [x0, x1) in Papierpixeln zeichnen (Echtzeitausdruck, bis zu 6 Kurven untereinander) */
function drawCurveSpan(ctx: CanvasRenderingContext2D, ch: Channel[], t0: number, speed: number, x0: number, x1: number, lastY: (number | null)[]) {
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
type Row = { text: string; size?: number; bold?: boolean; rule?: boolean; gap?: number };
const lineMm = (r: Row) => (r.rule ? 2.5 : (r.size ?? TXT) * 1.42) + (r.gap ?? 0);

/** Zeilen quer über das Papier, bei Bedarf in weiteren Spalten entlang des Papiers; zeichnet ab xMm, liefert die Länge */
function textColumns(ctx: CanvasRenderingContext2D | null, xMm: number, rows: Row[]): number {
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
type Section = { len: number; draw: (ctx: CanvasRenderingContext2D, x: number) => void };
/** Teil des R-EKG-Ausdrucks; sep = gestrichelte Trennlinie danach (Seitenwechsel, Bild 6-14), joined = der nächste
 *  Teil schließt ohne Trennlinie an (Brustwandableitungen nach den Extremitätenableitungen, Bild 6-12) */
type RekgSection = Section & { sep?: boolean; joined?: boolean };
function compose(sections: Section[]): { paper: Paper; lenMm: number } {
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
export class PrinterView {
  jobs: Printout[] = [];
  private stub: HTMLCanvasElement;
  private sctx: CanvasRenderingContext2D;
  private preview: HTMLDivElement;
  private rec = new Recorder();
  /** Ruhe-EKG-Ausdrucke je Einsatz und Nummer, für den Nachdruck aus der R-EKG-Übersicht */
  private rekgPapers = new Map<string, Paper>();
  /** Lage des Papieraustritts in CSS-Pixeln relativ zum Wrapper; mmToCss = CSS-Pixel je Papier-mm */
  private slot = { left: 0, top: 0, width: 0, mmToCss: 1, maxLen: 200 };

  constructor(private wrap: HTMLElement, private dev: () => Device, private screen: HTMLCanvasElement) {
    this.stub = document.createElement('canvas');
    this.stub.id = 'paper';
    this.stub.title = 'Ausdruck – antippen für Vorschau';
    this.sctx = this.stub.getContext('2d')!;
    wrap.appendChild(this.stub);
    this.stub.addEventListener('pointerup', () => { const j = this.current(); if (j) this.openPreview(j); });
    this.preview = document.createElement('div');
    this.preview.id = 'printPreview';
    this.preview.hidden = true;
    wrap.appendChild(this.preview);
  }

  /** Lage von Schacht und Display übernehmen (nach Layout) */
  place(slot: DOMRect, screen: { left: number; top: number; width: number; height: number }, wrapRect: DOMRect, paperWidthMm: number) {
    const left = slot.left - wrapRect.left, top = slot.top - wrapRect.top;
    this.slot = { left, top, width: slot.width, mmToCss: slot.width / paperWidthMm, maxLen: Math.max(60, Math.min(slot.width * 0.9, wrapRect.height - top - 2)) };
    Object.assign(this.preview.style, { left: `${screen.left}px`, top: `${screen.top}px`, width: `${screen.width}px`, height: `${screen.height}px` });
    this.stub.style.left = `${left}px`;
    this.stub.style.top = `${top}px`;
    this.stub.style.width = `${slot.width}px`;
  }

  private current() { return this.jobs.find((j) => !j.torn) ?? null; }
  /** Papier läuft gerade aus dem Schacht (Echtzeit oder gespeicherter Ausdruck) – für das Druckergeräusch */
  feeding() {
    const j = this.current();
    return !!j && j.finishedAt === null && j.outMm > 0;
  }

  // ── gemeinsame Bausteine der Kopfblöcke ──
  private vitStr(v: Vitals | null): [string, string][] {
    const f = (x: number | null | undefined, u: string) => (x === null || x === undefined ? '--' : `${x}${u}`);
    return [
      [`HF: ${f(v?.hf, '/min')}`, `NIBD: ${v?.nibd ? `${v.nibd} mmHg` : '--'}`],
      [`CO2: ${f(v?.co2, ' mmHg')}`, `AF: ${f(v?.af, '/min')}`],
      [`SpO2: ${f(v?.spo2, ' %')}`, `PP: ${f(v?.pp, '/min')}`],
    ];
  }
  private patientRows(name: string): [string, string][] {
    return [[`Patient: ${name || '--'}`, ''], ['ID: --', 'Fallnr.: --'], ['Geburtsdatum (Alter): --', ''], ['Geschlecht: --', 'Gewicht: --'], ['Grösse: --', '']];
  }
  private stamm(): [string, string][] {
    return [['Gerät:', 'corpuls3 SIM'], ['Funk:', '--'], ['Besatzung:', '--'], ['Rückrufnummer:', '--']];
  }
  private einsatzRows(id: string, at: Date): [string, string][] {
    return [[`Einsatz: ${id}`, `Zeit: ${hm(at)}`], [`Datum: ${dmy(at)} ${hm(at)}`, utc(at)]];
  }

  /** fertiger (abgerissener) Ausdruck als Dokument, z. B. für die Instruktor-Oberfläche */
  onDocument: ((doc: { id: string; title: string; kind: string; at: number; image: string; paperMm: number }) => void) | null = null;
  private docSeq = 0;
  private emit(j: Printout) {
    if (!this.onDocument) return;
    const lenPx = Math.max(1, Math.min(j.paper.lengthPx, Math.ceil((j.totalMm ?? j.doneMm) * PX_MM)));
    const c = document.createElement('canvas');
    c.width = lenPx; c.height = PAPER_PX;
    c.getContext('2d')!.drawImage(j.paper.canvas, 0, 0);
    this.onDocument({ id: `${Date.now()}-${++this.docSeq}`, title: j.title, kind: j.kind, at: Date.now(), image: c.toDataURL('image/jpeg', 0.9), paperMm: PAPER_MM });
  }

  /** ein Ausdruck ist begonnen und noch nicht fertig (für den Abbruch mit der Taste Drucken) */
  busy() {
    return this.jobs.some((j) => !j.torn && j.finishedAt === null && !j.ending);
  }
  /** Taste Drucken während eines Ausdrucks: der Druck endet an der aktuellen Stelle, das Papier läuft mit dem Vermerk
   *  „Ausdruck beendet“ noch ein Stück weiter und wird dann abgerissen. Echtzeitausdruck: gleiches Ende über feed(). */
  abort(tMs: number) {
    void tMs;
    for (const j of this.jobs) {
      if (j.torn || j.finishedAt !== null) continue;
      if (j.totalMm === null) j.stopNote = 'DRUCKVORGANG ABGEBROCHEN'; // Echtzeitausdruck: Ende über feed()
      else j.finishWithNote(j.outMm);
    }
  }

  /** Druckauftrag aus dem Ereignisprotokoll */
  add(kind: string, detail: string, tMs: number) {
    const d = this.dev();
    const ts = tMs / 1000;
    this.rec.sample(d, ts);
    const now = d.clockDate(tMs);
    const id = d.einsaetze[0]?.id ?? '--';
    const m = d.monitor.measured;
    const nibd = d.monitor.nibd.last;
    const vit = `HF ${m.hf ?? '--'}/min  SpO2 ${m.spo2 ?? '--'} %  CO2 ${m.etco2 ?? '--'} mmHg  NIBD ${nibd ? `${nibd.sys}/${nibd.dia} (${nibd.map})` : '--/--'} mmHg`;
    const ecgCh = (lead: Lead, label = lead as string): Channel => ({ label, f: (t) => d.monitor.ecg(lead, t), min: -2, max: 2, ecg: true });
    const screenCh = (): Channel[] => d.view().curves.slice(0, 6).map((cid) => {
      if (cid === 'Pleth') return { label: 'Pleth', f: (t) => d.monitor.pleth(t), min: -0.1, max: 1.35, ecg: false };
      if (cid === 'CO2') return { label: 'CO2', f: (t) => d.monitor.co2(t), min: 0, max: 60, ecg: false };
      if (cid === 'II/DE') return ecgCh(d.monitor.autoLead(), 'DEauto');
      // CPR-Tiefe (cm, nach unten) und invasive Drücke: eigene Signale, keine EKG-Ableitungen
      if (cid === 'CPR') return { label: 'CPR', f: (t) => { const v = d.monitor.cprDepth(t); return v === null ? null : -v; }, min: -6.75, max: 0, ecg: false };
      const ch = ibpChannel(cid);
      if (ch) {
        // gleiche Skala wie am Bildschirm (IBD-Einstellungen, „Auto“ = kleinster Bereich mit 30 % Reserve)
        const sc = String(d.cfg.get(`IBD.Einstellungen.scale${ch}`));
        const sys = d.monitor.measured.ibp[ch - 1]?.sys ?? 120;
        const [lo, hi] = sc === 'Auto' ? [0, [30, 60, 120, 180, 300].find((x) => x >= sys * 1.3) ?? 300] : sc.split(' - ').map(Number);
        return { label: `${cid} (${d.ibpLabels[ch - 1]})`, f: (t) => d.monitor.ibp(ch, t), min: lo || 0, max: hi || 180, ecg: false };
      }
      return ecgCh(cid as Lead);
    });

    let job: Printout;
    if (kind === 'Echtzeitausdruck') {
      const speed = parseFloat(detail.replace(',', '.')) || 25;
      job = new Printout(kind, `Echtzeitausdruck · ${speed} mm/s`, new Paper(1500), null, {
        t0: ts, speed, channels: screenCh(),
        header: [`ECHTZEITAUSDRUCK   ${dmy(now)} ${hms(now)}   Einsatz: ${id}`, vit],
      });
    } else if (kind === 'Schockprotokoll') {
      job = this.shockJob(d, detail, ts, now, id);
    } else if (kind === 'LZ-EKG') {
      job = this.lzJob(d, detail, ts, now, id);
    } else if (kind === 'R-EKG' && !detail.includes('kein')) {
      job = this.rekgJob(d, detail, ts, now);
    } else if (kind === 'Screenshot') {
      job = this.screenshotJob(d, now, id);
    } else if (kind === 'Protokoll') {
      job = this.protocolJob(d, tMs, detail);
    } else {
      job = this.textJob(kind, detail, d, now, id);
    }
    this.jobs.unshift(job);
    this.jobs = this.jobs.slice(0, 10);
    // ein neuer Ausdruck schiebt den alten ab (abgerissen)
    for (const j of this.jobs.slice(1)) if (j.finishedAt !== null && !j.torn) { if (j.pendingTear) this.emit(j); j.torn = true; j.pendingTear = false; }
  }

  /** Kopfblock + eine EKG-Zeile aus der Aufzeichnung (Schockprotokoll, LZ-EKG) */
  private headedStrip(title: string, groups: [string, string][][], ts: number, span: number, mark?: string): Section {
    const speed = 25, w = infoBlock(null, 0, title, 'SIM', groups);
    return {
      len: w + 6 + 7 + span * speed + 4,
      draw: (ctx, x) => {
        infoBlock(ctx, x, title, 'SIM', groups);
        const cx = x + w + 6;
        tx(ctx, `${speed} mm/s`, cx, 3, TXT, true);
        tx(ctx, this.rec.label, cx + 8, 30, TXT, true);
        mvMark(ctx, cx, 50, 10);
        ecgSpan(ctx, this.rec.at, ts - span, cx + 7, span * speed, speed, 50, 10, 8, SAFE_MM);
        if (mark) {
          const sx = (cx + 7 + span * speed) * PX_MM;
          ctx.fillStyle = TEXT_INK;
          ctx.beginPath(); ctx.moveTo(sx, 14 * PX_MM); ctx.lineTo(sx - 1.5 * PX_MM, 10 * PX_MM); ctx.lineTo(sx + 1.5 * PX_MM, 10 * PX_MM); ctx.closePath(); ctx.fill();
          tx(ctx, mark, cx + 7 + span * speed, 6, TXT, true, 'right');
        }
      },
    };
  }

  /** Schockprotokoll (GAN 8.5.1): Patient, Vitalparameter, EKG, gewählte Energie, Impedanz, abgegebene Energie */
  private shockJob(d: Device, detail: string, ts: number, now: Date, id: string) {
    const j = Number(/(\d+) J/.exec(detail)?.[1] ?? d.energy());
    const n = Number(/Schock (\d+)/.exec(detail)?.[1] ?? 1);
    const sync = /\bSYNC\b/.test(detail);
    const meas = shockMeasure(j, n);
    const manual = d.s.mode === 'manual';
    const groups: [string, string][][] = [
      this.einsatzRows(id, now), this.patientRows(d.s.patientName), this.vitStr(this.rec.vitalsAt(ts)),
      [[`Schock ${n}`, `Modus: ${manual ? `Manuell (${sync ? 'Sync' : 'Async'})` : 'AED'}`], [`Gewählte Energie: ${j} J`, `Impedanz: ${meas.ohm} Ohm`], [`Abgegebene Energie: ${meas.delivered} J`, '']],
      [['EKG-Filter: 0,5 - 40 Hz', 'Netzfilter: 50 Hz']],
    ];
    const { paper, lenMm } = compose([this.headedStrip('corpuls³ SCHOCKPROTOKOLL', groups, ts, 12, `${j} J`)]);
    return new Printout('Schockprotokoll', `Schockprotokoll · Schock ${n}`, paper, lenMm);
  }

  /** Langzeit-EKG (GAN 6.5.3 Schritt 6): das gezeigte LZ-EKG – Kopfblock mit Einsatz-/Patientendaten und Gesamtdauer,
   *  daneben die Kaskade der 4 Kurvenfelder in der gewählten Zoomstufe */
  private lzJob(d: Device, detail: string, ts: number, now: Date, id: string) {
    const t0 = Number(/ab (\d+) ms/.exec(detail)?.[1] ?? (ts - 25.6) * 1000) / 1000;
    const speed = Number(/([\d.]+) mm\/s/.exec(detail)?.[1] ?? 25);
    const rowS = 160 / speed;
    const e = d.einsaetze[0];
    const durS = e ? Math.max(0, Math.round(ts - e.startMs / 1000)) : 0;
    const from = new Date(now.getTime() - (ts - t0) * 1000);
    const groups: [string, string][][] = [
      this.einsatzRows(id, now), this.patientRows(d.s.patientName),
      [[`Einsatzdauer: ${Math.floor(durS / 3600)}:${String(Math.floor(durS / 60) % 60).padStart(2, '0')}:${String(durS % 60).padStart(2, '0')}`, ''],
        [`Beginn: ${hms(from)}`, `Zoom: ${String(speed).replace('.', ',')} mm/s`]],
      [['EKG-Filter: 0,5 - 40 Hz', 'Netzfilter: 50 Hz']],
    ];
    const title = 'corpuls³ LZ-EKG';
    const w = infoBlock(null, 0, title, 'SIM', groups);
    const sec: Section = {
      len: w + 6 + 16 + 160 + 4,
      draw: (ctx, x) => {
        infoBlock(ctx, x, title, 'SIM', groups);
        const cx = x + w + 6;
        vrule(ctx, cx - 3, 0, SAFE_MM, true);
        tx(ctx, `${String(speed).replace('.', ',')} mm/s`, cx + 1, 3, TXT, true);
        tx(ctx, this.rec.label, cx + 30, 3, TXT, true);
        const rh = (SAFE_MM - 8) / 4, gain = 5;
        for (let r = 0; r < 4; r++) {
          const top = 8 + r * rh, base = top + rh * 0.62;
          const rs = t0 + r * rowS;
          tx(ctx, hms(new Date(from.getTime() + r * rowS * 1000)), cx + 1, top, 2.4);
          if (r === 0) mvMark(ctx, cx + 1, base, gain);
          ecgSpan(ctx, (t) => (t > ts ? null : this.rec.at(t)), rs, cx + 16, 160, speed, base, gain, top, top + rh);
        }
      },
    };
    const { paper, lenMm } = compose([sec]);
    return new Printout('LZ-EKG', `Langzeit-EKG · ab ${hms(from)}`, paper, lenMm);
  }

  /** Ruhe-EKG-Ausdruck (GAN Bild 6-12 bis 6-15, Druckereinstellungen Bild 7-10). Teile in der Reihenfolge des Originals:
   *  Seite 1 Kopf + 12-Kanal-EKG (Format/Dauer/Geschw./Ansicht aus den Einstellungen), ggf. Zweitausdruck;
   *  Glasgow: Seite 2 Glasgow-Version/Messwerte, Seite 3 Analyseergebnis; Rep. Schlag mit Rhythmusstreifen;
   *  Glasgow-Vermessungstabelle (Messtabelle) bzw. HES-Pro-Messtabelle und Therapievorschlag; Befundungshinweise
   *  (Allgemeine Info); „AUSDRUCK BEENDET“. Alle Kurven und Messwerte stammen aus dem gespeicherten 10-s-EKG.
   *  ANNAHME: Seitennummern fortlaufend (im Original Seite 7/8 für die Vermessungstabelle, Seiten 5/6 nicht abgebildet). */
  private rekgJob(d: Device, detail: string, ts: number, now: Date) {
    const copy = detail.startsWith('Kopie');
    const eid = copy ? /Einsatz (\d+)/.exec(detail)?.[1] ?? '' : d.einsaetze[0]?.id ?? '';
    const nr = Number(/R-EKG (\d+)/.exec(detail)?.[1] ?? d.einsatzInfo(0)?.rekgs.length ?? 1);
    const key = `${eid}:${nr}`;
    const cached = this.rekgPapers.get(key);
    if (copy && cached) {
      const p = new Paper(cached.lengthPx);
      p.ctx.drawImage(cached.canvas, 0, 0);
      return new Printout('R-EKG', `Ruhe-EKG ${nr} (Nachdruck)`, p, cached.lengthPx / PX_MM, undefined, false); // Vermerk schon enthalten
    }
    const ei = Math.max(0, d.einsaetze.findIndex((e) => e.id === eid));
    const rec = d.einsatzInfo(ei)?.rekgs.find((r) => r.nr === nr);
    const snap = d.rekgSnap(eid, nr);
    const end = rec ? rec.t / 1000 : ts;
    const recAt = new Date(now.getTime() - (ts - end) * 1000);
    const t0 = snap ? snap.t0 : end - 10;
    const val = (l: Lead, t: number): number | null => {
      if (!snap) return d.monitor.ecg(l, t);
      const v = snap.data[snap.leads.indexOf(l)]?.[Math.round((t - snap.t0) * snap.rate)];
      return v === undefined || Number.isNaN(v) ? null : v;
    };
    const a = snap ? analyzeRekg(snap, { sex: rec?.sex, age: rec?.age }) : null;
    const cfg = (k: string) => d.cfg.get(`Drucker.R-EKG.${k}`);
    const hes = d.licenses.hesPro;
    const glasgow = !hes && d.licenses.glasgowFull;
    const sections: RekgSection[] = [];
    let page = 1;
    if (cfg('ecg12') !== false) {
      const p1 = this.rekgEcgPage(d, a, val, t0, nr, eid, recAt, rec?.sex ?? '--', rec?.age ?? null, rec?.filter ?? '0,05 - 150 Hz', ts, cfg);
      sections.push(...p1);
      if (cfg('copy2')) sections.push(...p1); // Zweitausdruck: Kopie des 12-Kanal-EKG
      page = 2;
    }
    if (glasgow) {
      sections.push(this.rekgGlasgowParams(a, rec?.sex ?? '--', rec?.age ?? null, page++));
      sections.push(this.rekgGlasgowResult(a, page++));
    }
    if (cfg('rep') !== false) sections.push(this.rekgRepPage(a, val, t0, page++));
    if (glasgow && cfg('glasgowTable') !== false && a?.ok) {
      sections.push(this.rekgGlasgowTable(a, page++));
      sections.push(this.rekgGlasgowGlobal(a, page++));
    }
    // HES: Befundungshinweise (Vermerk „HES EKG“, Bild 6-13) vor Messtabelle und Therapievorschlag, der den Ausdruck
    // beschließt (Bild 6-15); Glasgow: Befundungshinweise zuletzt
    if (hes && cfg('info') !== false && a?.ok) sections.push(this.rekgFindings(a));
    if (hes && cfg('hesTable') !== false && a?.ok) sections.push(...this.rekgHesTable(a));
    if (hes && cfg('hesProposal') !== false) sections.push(this.rekgHesProposal(a));
    if (!hes && cfg('info') !== false && a?.ok) sections.push(this.rekgFindings(a));
    if (!sections.length) sections.push({ len: 20, draw: () => undefined });
    // jeder Teil, dem noch etwas folgt, endet mit der gestrichelten Trennlinie; der letzte mit „AUSDRUCK BEENDET“
    sections.forEach((sct, k) => { sections[k] = { ...sct, sep: k < sections.length - 1 && !sct.joined }; });
    // Teile hintereinander; zwischen Seiten eine gestrichelte Trennlinie (Bild 6-14)
    let total = 2;
    for (const sct of sections) total += sct.len + (sct.sep ? 2 : 0);
    total = Math.min(total, MAX_LEN_MM);
    const paper = new Paper(Math.ceil((total + 2) * PX_MM));
    let x = 2;
    for (const sct of sections) {
      if (x + sct.len > MAX_LEN_MM) break;
      sct.draw(paper.ctx, x);
      x += sct.len;
      if (sct.sep) { vrule(paper.ctx, x + 1, 0, PAPER_MM, true); x += 2; }
    }
    const job = new Printout('R-EKG', `Ruhe-EKG ${nr}`, paper, x);
    if (!copy) {
      // vollständiges Papierbild (mit „AUSDRUCK BEENDET“) für Nachdrucke aufheben – unabhängig von einem Abbruch
      const keep = new Paper(job.paper.lengthPx);
      keep.ctx.drawImage(job.paper.canvas, 0, 0);
      this.rekgPapers.set(key, keep);
    }
    return job;
  }

  /** 1-mV-Eichzacke (Rechteck); hMm = Höhe */
  private calPulse(ctx: CanvasRenderingContext2D, xMm: number, base: number, hMm: number, wMm = 4) {
    ctx.strokeStyle = INK; ctx.lineWidth = 1.6; ctx.beginPath();
    ctx.moveTo(xMm * PX_MM, base * PX_MM); ctx.lineTo((xMm + 0.8) * PX_MM, base * PX_MM); ctx.lineTo((xMm + 0.8) * PX_MM, (base - hMm) * PX_MM);
    ctx.lineTo((xMm + 0.8 + wMm) * PX_MM, (base - hMm) * PX_MM); ctx.lineTo((xMm + 0.8 + wMm) * PX_MM, base * PX_MM); ctx.lineTo((xMm + 1.6 + wMm) * PX_MM, base * PX_MM);
    ctx.stroke();
  }

  /** Seite 1 (Bild 6-12): Kopfblock links, gestrichelte Trennlinie, Extremitäten- und Brustwandableitungen */
  private rekgEcgPage(d: Device, a: RekgAnalysis | null, val: (l: Lead, t: number) => number | null, t0: number, nr: number, eid: string,
    recAt: Date, sex: string, age: number | null, filter: string, ts: number, cfg: (k: string) => unknown): RekgSection[] {
    const H = 3.0; // Schrifthöhe Kopf (mm)
    const W = 94, colR = 51.8;
    const speed = cfg('speed') === '25 mm/s' ? 25 : 50;
    const durS = parseInt(String(cfg('dur') ?? '5 s'), 10) || 5;
    const four = cfg('format') === '4x3';
    const cabrera = cfg('view') === 'Cabrera';
    const limb: [string, Lead, number][] = cabrera
      ? [['aVL', 'aVL', 1], ['I', 'I', 1], ['-aVR', 'aVR', -1], ['II', 'II', 1], ['aVF', 'aVF', 1], ['III', 'III', 1]]
      : [['I', 'I', 1], ['II', 'II', 1], ['III', 'III', 1], ['aVR', 'aVR', 1], ['aVL', 'aVL', 1], ['aVF', 'aVF', 1]];
    const chest: [string, Lead, number][] = (['V1', 'V2', 'V3', 'V4', 'V5', 'V6'] as Lead[]).map((l) => [l, l, 1]);
    const v = this.rec.vitalsAt(ts);
    const m = d.monitor.measured;
    const f = (x: number | null | undefined, u: string) => (x === null || x === undefined ? '--' : `${x}${u}`);
    const ageTxt = age === null ? '--' : String(age);
    const head = (ctx: CanvasRenderingContext2D, x: number) => {
      const L = x + 3, R = x + colR;
      tm(ctx, `corpuls³ R-EKG (${nr})`, L, 5.0, H);
      tm(ctx, 'SIM', x + W - 2, 5.0, H, 'b', 'right');
      rule(ctx, L, 7.9, W - 5);
      const rows: [number, string, string][] = [
        [12.4, `Einsatz: ${eid}`, `Zeit:  ${hm(recAt)}`], [16.1, `Datum: ${dmy(recAt)}   ${hm(recAt)}`, ` ${utc(recAt)}`],
        [23.4, `Patient: ${d.s.patientName || '--'}`, ''], [27.1, 'ID: --', 'Fallnr.: --'],
        [31.0, 'Geburtsdatum (Alter):', `-- (${ageTxt})`], [34.7, `Geschlecht: ${sex}`, 'Gewicht: --'], [38.5, 'Grösse: --', ''],
        [44.0, `HF: ${f(v?.hf, '/min')}`, `NIBD: ${v?.nibd ? `${v.nibd} mmHg` : '--'}`], [47.8, `CO2: ${f(v?.co2, ' mmHg')}`, `AF: ${f(v?.af, '/min')}`],
        [51.5, `SpO2: ${f(v?.spo2, ' %')}`, `PP: ${f(v?.pp, '/min')}`], [55.3, `PI: ${f(m.pi, ' %')}`, 'SpCO: --'],
        [59.0, 'SpMet: --', 'SpHb: --'], [62.7, `T1: ${m.t1 === null ? '--' : `${m.t1.toFixed(1)}°C`}`, `T2: ${m.t2 === null ? '--' : `${m.t2.toFixed(1)}°C`}`],
        [66.4, 'P1: --', 'P2: --'], [70.0, 'P3: --', 'P4: --'],
        [76.4, 'Gerät:', 'corpuls3 SIM'], [80.1, 'Funk:', '--'], [83.8, 'Besatzung:', '--'], [87.5, 'Rückrufnummer:', '--'],
        [95.3, `EKG-Filter: ${filter.replace(/ Hz$/, '').replace(/,/g, '.')} Hz`, 'Netzfilter: 50 Hz'],
      ];
      for (const [y, l, r] of rows) { tm(ctx, l, L, y, H); if (r) tm(ctx, r, R, y, H); }
      rule(ctx, L, 41.2, W - 5); rule(ctx, L, 73.0, W - 5); rule(ctx, L, 91.2, W - 5); rule(ctx, L, 98.4, W - 5);
      tm(ctx, 'Seite 1', L, 101.6, H);
      tm(ctx, SW, R, 101.6, H);
      // gefiltertes EKG: Hinweis auf dem Ausdruck (GAN S. 120)
      if (filter.includes('40')) tm(ctx, 'EKG-FILTER AKTIV - DIAGNOSEFÄHIGKEIT EINGESCHRÄNKT', L, 89.4, 2.1);
      vrule(ctx, x + W + 2, 0, PAPER_MM, true);
    };
    // Ableitungsblock: Bezeichnung, 1-mV-Eichzacke (nur bei der ersten Ableitung), Kurve ab +22,5 mm
    const gain = 10;
    const noV = !a?.beats.V1 && !(['V1', 'V2', 'V3', 'V4', 'V5', 'V6'] as Lead[]).some((l) => val(l, t0 + 5) !== null);
    const block = (ctx: CanvasRenderingContext2D, L: number, leads: [string, Lead, number][], from: number, dur: number, title: boolean, rowsY: number[]) => {
      if (title) tm(ctx, `${speed} mm/s`, L, 5.0, H);
      leads.forEach(([name, l, sgn], i) => {
        const base = rowsY[i];
        tm(ctx, name, L, base - 2.2, H);
        if (i === 0) { this.calPulse(ctx, L + 8, base, gain); tm(ctx, '1mV', L + 10, base + 1.8, 2.0, 'n'); }
        if (l.startsWith('V') && noV) {
          // ohne 6-pol. Ergänzungskabel: Brustwandableitungen leer (gestrichelte Grundlinie)
          ctx.save(); ctx.strokeStyle = INK; ctx.lineWidth = 1.2; ctx.setLineDash([2 * PX_MM, 2 * PX_MM]);
          ctx.beginPath(); ctx.moveTo((L + 22.5) * PX_MM, base * PX_MM); ctx.lineTo((L + 22.5 + dur * speed) * PX_MM, base * PX_MM); ctx.stroke(); ctx.restore();
          return;
        }
        ecgSpan(ctx, (t) => { const y = val(l, t); return y === null ? null : sgn * y; }, from, L + 22.5, dur * speed, speed, base, gain, 0, PAPER_MM);
      });
    };
    const rows6 = [17.4, 33.5, 49.6, 65.7, 81.8, 97.9];
    const headLen = W + 9.5;
    if (!four) {
      // 2x6: Extremitäten und Brustwand nacheinander (bei mehr als 5 s je Block zeitgleich aus demselben 10-s-Abschnitt)
      const seq = 2 * durS <= 10;
      const fromL = seq ? t0 : t0 + 10 - durS, fromC = seq ? t0 + durS : t0 + 10 - durS;
      const blen = 22.5 + durS * speed + 4;
      return [
        { len: headLen + blen, joined: true, draw: (ctx, x) => { head(ctx, x); block(ctx, x + headLen, limb, fromL, durS, true, rows6); } },
        { len: blen + 8, draw: (ctx, x) => block(ctx, x + 8, chest, fromC, durS, false, rows6) },
      ];
    }
    // 4x3: vier Spalten mit je drei Ableitungen (I/II/III, aVR/aVL/aVF, V1–V3, V4–V6), nacheinander je 2,5 s
    const colS = Math.min(durS, 2.5);
    const rows3 = [26, 56, 86];
    const groups = [limb.slice(0, 3), limb.slice(3), chest.slice(0, 3), chest.slice(3)];
    const clen = 22.5 + colS * speed + 4;
    return [{
      len: headLen + 4 * clen,
      draw: (ctx, x) => { head(ctx, x); groups.forEach((g, k) => block(ctx, x + headLen + k * clen, g, t0 + k * colS, colS, k === 0, rows3)); },
    }];
  }

  /** Seitenfuß der Glasgow-Seiten (Bild 6-14): Linie, „Seite n“, Softwarestand */
  private glasgowFoot(ctx: CanvasRenderingContext2D, x: number, w: number, page: number) {
    rule(ctx, x, 96.8, w);
    tm(ctx, `Seite ${page}`, x + 1, 99.4, 2.9, 'c');
    tm(ctx, SW, x + 57.5, 99.4, 2.9, 'c');
  }

  /** Seite 2 (Bild 6-14): Glasgow-Version, Alter/Geschlecht, Zeiten, ST-Amplituden, Anmerkungen, ärztliche Bestätigung */
  private rekgGlasgowParams(a: RekgAnalysis | null, sex: string, age: number | null, page: number): RekgSection {
    return {
      len: 105, sep: true,
      draw: (ctx, x) => {
        const H = 2.9, V = x + 47;
        tm(ctx, 'Glasgow Version 30.4.3', x + 1, 4.1, H, 'c');
        rule(ctx, x, 8.0, 98);
        // ohne Eingabe nimmt Glasgow einen 50-jährigen männlichen Patienten an (GAN S. 120)
        tm(ctx, 'Alter', x + 1, 11.7, H, 'c'); tm(ctx, String(age ?? 50), V, 11.7, H, 'c');
        tm(ctx, 'Geschlecht:', x + 1, 15.2, H, 'c'); tm(ctx, sex === 'weiblich' ? 'weibl.' : 'männl.', V, 15.2, H, 'c');
        rule(ctx, x, 27.3, 98);
        const n = (v: number | null | undefined) => (a?.ok && v !== null && v !== undefined ? String(v) : '--');
        const rows: [string, string][] = [['HF [1/min]', n(a?.hr)], ['Gesamte P-Dauer [ms]:', n(a?.dur.p)], ['Gesamtes PR-Intervall [ms]:', n(a?.dur.pr)],
          ['Gesamte QRS-Dauer [ms]:', n(a?.dur.qrs)], ['Gesamtes QT-Intervall [ms]:', n(a?.dur.qt)]];
        rows.forEach(([l, v], i) => { tm(ctx, l, x + 1, 29.7 + i * 3.6, H, 'c'); tm(ctx, v, V, 29.7 + i * 3.6, H, 'c'); });
        rule(ctx, x, 46.8, 98);
        const cols = [38, 48, 59, 70, 82, 94];
        const stRow = (leads: Lead[], yN: number, yV: number) => {
          tm(ctx, 'ST Amplitude [µV]', x + 1, yV, H, 'c');
          leads.forEach((l, k) => { tm(ctx, l, x + cols[k], yN, H, 'c', 'right'); tm(ctx, a?.ok && a.leads[l] ? String(a.leads[l]!.st) : '--', x + cols[k], yV, H, 'c', 'right'); });
        };
        stRow(['I', 'II', 'III', 'aVR', 'aVL', 'aVF'], 52.0, 55.3);
        stRow(['V1', 'V2', 'V3', 'V4', 'V5', 'V6'], 62.7, 66.4);
        rule(ctx, x, 70.0, 98);
        tm(ctx, 'Anmerkungen', x + 1, 73.7, H, 'c');
        tm(ctx, 'Ärztlich bestätigt', x + 1, 91.8, H, 'c');
        this.glasgowFoot(ctx, x, 98, page);
      },
    };
  }

  /** Seite 3 (Bild 6-14): Glasgow-Analyseergebnis */
  private rekgGlasgowResult(a: RekgAnalysis | null, page: number): RekgSection {
    return {
      len: 150, sep: true,
      draw: (ctx, x) => {
        tm(ctx, 'Glasgow Analyseergebnis', x + 1, 4.1, 2.9, 'c');
        rule(ctx, x, 8.0, 148);
        const lines = a ? [...a.rhythm, '', ...a.findings, ...(a.findings.length ? [''] : []), a.summary] : ['Keine Auswertung möglich'];
        lines.forEach((l, i) => { if (l) tm(ctx, l, x + 1, 11.7 + i * 3.6, 2.7, 'cn'); });
        this.glasgowFoot(ctx, x, 148, page);
      },
    };
  }

  /** Repräsentativer Schlag (Bild 6-13): 3x4 Medianschläge mit Messpunkt-Linien bei 50 mm/s, darunter Ableitung II
   *  über den ganzen 10-s-Abschnitt bei 25 mm/s mit Schlagmarken */
  private rekgRepPage(a: RekgAnalysis | null, val: (l: Lead, t: number) => number | null, t0: number, page: number): RekgSection {
    const colW = 73.4;
    return {
      len: 4 * colW + 2, sep: true,
      draw: (ctx, x) => {
        const H = 2.9;
        tm(ctx, '50 mm/s', x + 1.5, 4.0, H);
        const groups: Lead[][] = [['I', 'II', 'III'], ['aVR', 'aVL', 'aVF'], ['V1', 'V2', 'V3'], ['V4', 'V5', 'V6']];
        const bases = [19.5, 42.0, 64.5];
        const gain = 20; // 0,5-mV-Eichzacke = 10 mm
        groups.forEach((g, k) => {
          const cx = x + k * colW;
          if (k) vrule(ctx, cx, 6, 72.5);
          const bx = cx + 23; // Beginn des Schlagfensters
          if (a?.ok) {
            // Messpunkte: P-Beginn, P-Ende, QRS-Beginn, QRS-Ende, T-Ende
            const fd = a.fid;
            ctx.fillStyle = INK;
            for (const p of [fd.pOn, fd.pOff, fd.qrsOn, fd.qrsOff, fd.tEnd]) {
              if (p === null) continue;
              const px = bx + (p / a.rate) * 50;
              for (let y = 4.9; y < 72.5; y += 1.6) ctx.fillRect(px * PX_MM, y * PX_MM, 0.12 * PX_MM, 0.8 * PX_MM);
            }
          }
          g.forEach((l, r) => {
            const base = bases[r];
            tm(ctx, l, cx + 1.8, base - 7.4, H);
            if (k === 0 && r === 0) { this.calPulse(ctx, cx + 12.7, base, 10, 2.5); tm(ctx, '0.5mV', cx + 12.4, base + 1.9, 2.0, 'n'); }
            const b = a?.ok ? a.beats[l] : undefined;
            if (!b || !a) return;
            ecgSpan(ctx, (t) => b[Math.round(t * a.rate)] ?? null, 0, bx, (b.length / a.rate) * 50, 50, base, gain, 0, 73);
          });
        });
        rule(ctx, x, 73.9, 4 * colW);
        tm(ctx, '25 mm/s', x + 1.5, 77.9, H);
        tm(ctx, 'II', x + 1.8, 85.8, H);
        const base = 85.5;
        // Eichzacke im Original unterhalb der Grundlinie versetzt (Fuß 91 mm), damit „25 mm/s“ frei bleibt (Bild 6-13)
        this.calPulse(ctx, x + 12.7, 91.0, 10, 2.5);
        tm(ctx, '1mV', x + 12.7, 93.8, 2.0, 'n');
        const rx = x + 23.5;
        ecgSpan(ctx, (t) => val('II', t), t0, rx, 250, 25, base, 10, 74.5, 93);
        // Schlagmarken unter jedem erkannten QRS-Komplex (▲ und ✚, Bild 6-13)
        ctx.fillStyle = TEXT_INK;
        for (const p of a?.rPeaks ?? []) {
          const px = (rx + (p / a!.rate) * 25) * PX_MM;
          ctx.beginPath(); ctx.moveTo(px, 94.4 * PX_MM); ctx.lineTo(px - 0.55 * PX_MM, 95.4 * PX_MM); ctx.lineTo(px + 0.55 * PX_MM, 95.4 * PX_MM); ctx.closePath(); ctx.fill();
          ctx.fillRect(px - 0.8 * PX_MM, 99.6 * PX_MM, 1.6 * PX_MM, 0.45 * PX_MM);
          ctx.fillRect(px - 0.22 * PX_MM, 99.0 * PX_MM, 0.45 * PX_MM, 1.6 * PX_MM);
        }
        tm(ctx, `SEITE ${page}`, x + 1.5, 100.3, 2.0, 'cn');
      },
    };
  }

  /** Glasgow-Vermessungstabelle je Ableitung (Bild 6-14, Seite 7) */
  private rekgGlasgowTable(a: RekgAnalysis, page: number): RekgSection {
    const leads: Lead[] = ['I', 'II', 'III', 'aVR', 'aVL', 'aVF', 'V1', 'V2', 'V3', 'V4', 'V5', 'V6'];
    type LM = NonNullable<RekgAnalysis['leads'][Lead]>;
    const rows: [string, (m: LM) => number][] = [
      ['QRS duration [ms]', () => a.dur.qrs], ['Q-Dauer [ms]', (m) => m.qDur], ['Q-Amplitude [µV]', (m) => m.qAmp], ['R-Dauer [ms]', (m) => m.rDur],
      ['R-Amplitude [µV]', (m) => m.rAmp], ['S-Dauer [ms]', (m) => m.sDur], ['S-Amplitude [µV]', (m) => m.sAmp], ['ST-Amplitude [µV]', (m) => m.st],
      ['T+ Amplitude [µV]', (m) => m.tPos], ['T- Amplitude [µV]', (m) => m.tNeg], ['P-Fläche [µVms/20]', (m) => m.pArea], ['P-Morphologie', (m) => m.pMorph],
      ['T-Morphologie', (m) => m.tMorph], ['Delta Wave-Konfidenz [%]', () => 0], ['QT-Intervall [ms]', (m) => m.qt ?? a.dur.qt], ['ST80-Amplitude [µV]', (m) => m.st80],
    ];
    return {
      len: 155, sep: true,
      draw: (ctx, x) => {
        const H = 2.6, c0 = x + 42.7, cw = 8.58; // rechte Spaltenkanten, aus Bild 6-14 Seite 7 ausgemessen
        tm(ctx, 'Glasgow-Vermessungstabelle', x + 1, 9.3, 2.9, 'c');
        leads.forEach((l, k) => tm(ctx, l, c0 + k * cw, 15.8, H, 'cn', 'right'));
        rule(ctx, x + 1, 18.5, 116, true);
        rows.forEach(([label, fn], r) => {
          const y = 21.0 + r * 3.14;
          tm(ctx, label, x + 1, y, H, 'cn');
          leads.forEach((l, k) => { const m = a.leads[l]; tm(ctx, m ? String(fn(m)) : '--', c0 + k * cw, y, H, 'cn', 'right'); });
        });
        this.glasgowFoot(ctx, x, 142, page);
      },
    };
  }

  /** Glasgow-Vermessungstabelle, globale Werte (Bild 6-14, Seite 8) */
  private rekgGlasgowGlobal(a: RekgAnalysis, page: number): RekgSection {
    const rows: [string, number | null][] = [
      ['Herzfrequenz-Variabilität', a.hrv], ['LVH-Score', a.lvh], ['Gesamte P-Dauer [ms]', a.dur.p], ['Gesamte QRS-Dauer [ms]', a.dur.qrs],
      ['Gesamte ST-Dauer [ms]', a.dur.st], ['Gesamte T-Dauer [ms]', a.dur.t], ['SV1 +RV5 [µV]', a.sokolow], ['Gesamtes PR-Intervall [ms]', a.dur.pr],
      ['P frontal axis', a.axes.p], ['QRS frontal axis', a.axes.qrs], ['T frontal axis', a.axes.t],
    ];
    return {
      len: 150, sep: true,
      draw: (ctx, x) => {
        tm(ctx, 'Glasgow-Vermessungstabelle', x + 1, 9.3, 2.9, 'c');
        rule(ctx, x + 1, 15.8, 106, true);
        rows.forEach(([l, v], r) => {
          const y = 18.7 + r * 3.14;
          tm(ctx, l, x + 1, y, 2.6, 'cn');
          tm(ctx, v === null ? '--' : String(v), x + 102, y, 2.6, 'cn', 'right');
        });
        this.glasgowFoot(ctx, x, 148, page);
      },
    };
  }

  /** HES-Pro-Messtabelle (Bild 6-15): je ein Block für Extremitäten- und Brustwandableitungen */
  private rekgHesTable(a: RekgAnalysis): RekgSection[] {
    const H = 2.6;
    const cols = [0, 1, 2, 3, 4, 5].map((k) => 37.8 + k * 12.65); // aus Bild 6-15 ausgemessen
    const f2 = (v: number) => v.toFixed(2);
    type LM = NonNullable<RekgAnalysis['leads'][Lead]>;
    // Block 1 (Extremitäten) beginnt mit der Störsignal-Zeile; Block 2 (Brustwand) hat sie nicht und rückt 8,3 mm nach oben
    const block = (leads: Lead[], names: string[], first: boolean): RekgSection => ({
      len: 131, sep: true,
      draw: (ctx, x) => {
        const L = x + 12.5, W = 108, dy = first ? 0 : -8.3;
        // Text in Normalschrift, um dy verschoben
        const put = (str: string, xx: number, y: number): void => tm(ctx, str, xx, y + dy, H, 'n');
        if (first) put(`Störsignal im Rep. Zyklus (Median)  :    ${a.noiseUv} µV`, L, 8.7);
        const dashed = (y: number) => rule(ctx, L, y + dy, W, true);
        dashed(18.0);
        put('Ableitung:', L, 20.7); names.forEach((n, k) => put(n, L + cols[k], 20.7));
        dashed(23.2);
        const section = (title: string, ref: string, y: number, rows: [string, (m: LM) => string][]) => {
          put(title, L, y); put(ref, L + cols[3], y);
          dashed(y + 2.9);
          rows.forEach(([label, fn], r) => {
            const yy = y + 6.4 + r * 3.1;
            put(label, L, yy);
            leads.forEach((l, k) => { const m = a.leads[l]; put(m ? fn(m) : '--', L + cols[k], yy); });
          });
        };
        section('Messwerte im QRS-Bereich', 'Referenz QRS-Beginn', 27.3, [
          ['QRS-Konfig.', (m) => m.config], ['Q Dauer', (m) => String(m.qDur)], ['Q Amplitude', (m) => String(m.qAmp)], ['R Dauer', (m) => String(m.rDur)],
          ['R Amplitude', (m) => String(m.rAmp)], ['S Dauer', (m) => String(m.sDur)], ['S Amplitude', (m) => String(m.sAmp)],
          ['Q/R Verhältn.', (m) => f2(m.qr)], ['R/S Verhältn.', (m) => f2(m.rs)], ['Integral', (m) => String(m.qrsInt)],
        ]);
        dashed(64.4);
        section('Messwerte im ST - T Bereich', 'Referenz T-Ende', 67.7, [
          ['ST Amplitude', (m) => String(m.st)], ['pos T Ampl.', (m) => String(m.tPos)], ['neg T Ampl.', (m) => String(m.tNeg)], ['Integral ST - T', (m) => String(m.stInt)],
        ]);
        dashed(86.3);
        section('Messwerte im P Bereich', 'Referenz P-Beginn', 89.0, [['P Extremewert', (m) => String(m.pExt)], ['Integral', (m) => String(m.pInt)]]);
        put('1', L + 27.1, 95.4);
        if (!first) put('Dauer in ms, Amplituden in µV, Flächen in µV * ms * 0.01', L, 107.3); // = 99,0 mm
      },
    });
    return [block(['I', 'II', 'III', 'aVR', 'aVL', 'aVF'], ['I', 'II', 'III', 'AVR', 'AVL', 'AVF'], true), block(['V1', 'V2', 'V3', 'V4', 'V5', 'V6'], ['V1', 'V2', 'V3', 'V4', 'V5', 'V6'], false)];
  }

  /** HES-Pro-Therapievorschlag (Bild 6-15) */
  private rekgHesProposal(a: RekgAnalysis | null): RekgSection {
    const stemi = !!a?.stemi;
    return {
      len: 82,
      draw: (ctx, x) => {
        tm(ctx, 'Therapievorschlag', x + 12.5, 10.7, 2.7, 'b');
        tm(ctx, stemi ? 'PCI-Protokoll empfohlen,' : 'Kein Therapievorschlag,', x + 12.5, 13.7, 2.7, 'n');
        tm(ctx, stemi ? 'EKG erfüllt die STEMI-Kriterien' : 'EKG erfüllt nicht die STEMI-Kriterien', x + 12.5, 16.6, 2.7, 'n');
        tm(ctx, '0    0', x + 12.5, 98.1, 2.7, 'n');
        tm(ctx, '10170000', x + 53.5, 98.1, 2.7, 'n');
      },
    };
  }

  /** Befundungshinweise / Allgemeine Info (Bild 6-13 rechts) */
  private rekgFindings(a: RekgAnalysis): RekgSection {
    const H = 2.6;
    return {
      len: 152,
      draw: (ctx, X) => {
        const x = X - 8; // Spaltenpositionen aus Bild 6-13 (Textbeginn 9,8 mm)
        const t = (s: string, xx: number, y: number, al: CanvasTextAlign = 'left') => tm(ctx, s, x + xx, y, H, 'n', al);
        const ax = (v: number | null) => (v === null ? '--' : `${v}°`);
        t('HF', 9.8, 10.0); t(`${a.hr}  /Min.`, 17.5, 10.0);
        t('Achsen :', 111.8, 10.0); t('P', 135.6, 10.0); t(ax(a.axes.p), 153.6, 10.0, 'right');
        t('P', 9.8, 13.2); t(a.dur.p === null ? '--' : `${a.dur.p}  ms`, 17.5, 13.2); t('PQ', 43, 13.2); t(a.dur.pr === null ? '--' : `${a.dur.pr}  ms`, 51, 13.2);
        t('QRS', 135.0, 13.2); t(ax(a.axes.qrs), 153.6, 13.2, 'right');
        t('QRS', 9.8, 16.3); t(`${a.dur.qrs}  ms`, 17.5, 16.3); t('T', 134.6, 16.3); t(ax(a.axes.t), 153.6, 16.3, 'right');
        t('QT', 9.8, 19.5); t(`${a.dur.qt}  ms`, 17.5, 19.5); t('QTc', 42, 19.5); t(`${a.dur.qtc}  ms`, 50, 19.5);
        t('QTr', 72.5, 19.5); t(`${a.dur.qtr}%`, 80, 19.5); t(a.steiltyp, 99, 19.5);
        // Skalenzeile wie im Original: neun „+“ mit „- - -“ dazwischen, am Ende „V“ (Bild 6-13)
        const sx = 9.8, step = 9.85;
        // Zeichen auf ihre Rasterpunkte zentriert (gleichmäßige Abstände wie im Original)
        const c = sx + 0.9;
        for (let k = 0; k < 9; k++) { t('+', c + k * step, 26.2, 'center'); for (let j = 1; j <= 3; j++) t('-', c + k * step + j * step / 4, 26.2, 'center'); }
        t('V', c + 9 * step, 26.2, 'center');
        rule(ctx, x + 9.8, 32.0, 134, true);
        t('BEFUNDUNGS-HINWEISE', 9.8, 38.6);
        const cls = a.noiseUv < 25 ? 'gering' : a.noiseUv < 60 ? 'mittel' : 'stark';
        t(`Rauschen   ${a.noiseUv}   µV   ${cls}`, 9.8, 45.0);
        t('RMS:', 9.8, 47.8);
        (['I', 'II', 'V1', 'V2', 'V3', 'V4', 'V5', 'V6'] as Lead[]).forEach((l, k) => t(a.rmsUv[l] === undefined ? '--' : String(a.rmsUv[l]), 24.6 + k * 13.9, 47.8, 'center'));
        // Original: bei störungsfreiem Signal (0 µV Rauschen) – also bei einem künstlich erzeugten EKG
        if (a.noiseUv <= 2) t('Verdacht  auf  artifizielles EKG', 9.8, 50.8);
        t('Extremitäten - Abl. :', 9.8, 54.0);
        (['I', 'II', 'III', 'aVR', 'aVL', 'aVF'] as Lead[]).forEach((l, k) => t(a.leads[l]?.config ?? '--', 50.5 + k * 18.2, 54.0));
        t('Brustwand - Abl.     :', 9.8, 57.3);
        (['V1', 'V2', 'V3', 'V4', 'V5', 'V6'] as Lead[]).forEach((l, k) => t(a.leads[l]?.config ?? '--', 50.5 + k * 18.2, 57.3));
        const up = (ls: Lead[]) => ls.map((l) => l.toUpperCase()).join('   ');
        t('Q   in', 9.8, 63.5); t(':', 53, 63.5); t(up(a.qWaves), 57, 63.5);
        t('R - Verlust  Absenkung  in', 9.8, 66.8); t(':', 53, 66.8); t(up(a.rLoss), 57, 66.8);
        const qd = a.qtDisp;
        t('QT - Dispersion', 9.8, 70.0); t(':', 53, 70.0); t(`Std    ${qd.all.std} ms     Max    ${qd.all.max}  ms  aus  ${qd.all.n}/${qd.all.of}  Abl.`, 57, 70.0);
        t('QT - Dispersion', 9.8, 73.2); t(':', 53, 73.2); t(`Std    ${qd.chest.std} ms     Max    ${qd.chest.max}  ms  aus  ${qd.chest.n}/${qd.chest.of}  BW - Abl.`, 57, 73.2);
        t('Bemerkungen :', 9.8, 79.5); t('HES  EKG  18. 24 - 06  b', 64.4, 79.5);
        t('Ärztlich geprüft :', 9.8, 82.7);
      },
    };
  }

  /** Screenshot (GAN 8.7): Bildschirmkopie mit Datum/Uhrzeit, Einsatz, Anwenderebene, Seriennummer, Software, Akkus */
  private screenshotJob(d: Device, now: Date, id: string) {
    const h = SAFE_MM - 6, w = (h * 640) / 480;
    const b = d.s.modules.batt;
    const rowsTxt: Row[] = [
      { text: 'SCREENSHOT', bold: true, size: 3.2 }, { text: '', rule: true },
      { text: `${dmy(now)} ${hms(now)}` }, { text: `Einsatz: ${id}` }, { text: `Anwenderebene: ${d.s.user}` },
      { text: 'Seriennummer: SIM-0001' }, { text: `Software: ${SW}` },
      { text: `Akkus: ${b.pbox} % / ${b.mon} % / ${b.defi} %` }, { text: '(P-Box / Monitor / Defi)', size: 2.4 },
    ];
    const tw = textColumns(null, 0, rowsTxt);
    const { paper, lenMm } = compose([{
      len: w + 6 + tw,
      draw: (ctx, x) => {
        ctx.drawImage(this.screen, x * PX_MM, 3 * PX_MM, w * PX_MM, h * PX_MM);
        const img = ctx.getImageData(x * PX_MM, 3 * PX_MM, Math.round(w * PX_MM), Math.round(h * PX_MM));
        const a = img.data;
        for (let i = 0; i < a.length; i += 4) { const g = 0.3 * a[i] + 0.59 * a[i + 1] + 0.11 * a[i + 2]; const v = g > 200 ? 251 : Math.max(20, g * 0.9); a[i] = a[i + 1] = a[i + 2] = v; }
        ctx.putImageData(img, x * PX_MM, 3 * PX_MM);
        textColumns(ctx, x + w + 6, rowsTxt);
      },
    }]);
    return new Printout('Screenshot', 'Screenshot', paper, lenMm);
  }

  /** Protokoll (GAN 8.5.1): Übersicht (Tabelle 8-1), chronologische Ereignisse mit EKG (Bild 8-4), Trendtabelle,
   *  Trendkurven (beide werksseitig aktiviert, GAN 7.1.3) */
  private protocolJob(d: Device, tMs: number, detail: string) {
    const eid = /Einsatz (\d+)/.exec(detail)?.[1];
    const idx = Math.max(0, d.einsaetze.findIndex((e) => e.id === eid));
    const info = d.einsatzInfo(idx);
    const j = buildJournal(d, tMs, idx);
    const now = d.clockDate(tMs);
    const start = j.start ?? now;
    const endTs = (info?.endMs ?? tMs) / 1000;
    const startTs = (info?.startMs ?? tMs) / 1000;
    const sections: Section[] = [];

    // 1) Übersicht mit Personen-, Einsatz- und gerätebezogenen Daten
    const groups: [string, string][][] = [
      [[`Einsatz: ${j.id}`, `Ausdruck: ${hms(now)}`], [`Einsatzbeginn: ${dmy(start)} ${hms(start)}`, utc(start)]],
      [[`Patient: ${info?.patient || '--'}`, ''], ['Patienten-ID: --', 'Fallnummer: --'], ['Geburtstag (Alter): --', 'Geschlecht: --'], ['Gewicht: --', 'Grösse: --']],
      this.vitStr(this.rec.mean(endTs - 60, endTs)), // Trendwerte der letzten Minute
      this.stamm(),
      [['EKG-Filter: 0,5 - 40 Hz', 'Netzfilter: 50 Hz'], [`Software-Version: ${SW}`, '']],
    ];
    const ow = infoBlock(null, 0, 'corpuls³ PROTOKOLL', 'SIM', groups);
    sections.push({ len: ow, draw: (ctx, x) => infoBlock(ctx, x, 'corpuls³ PROTOKOLL', 'SIM', groups) });

    // 2) Ereignisse: EKG Nr., Uhrzeit, Vitalwerte, Ableitung −10 s / +10 s bei 12,5 mm/s; zwei je Papierbreite
    const speed = 12.5, span = 10, curve = span * speed, leftW = 44, blockLen = leftW + 10 + curve;
    const blockH = (SAFE_MM - 2) / 2;
    const drawEvent = (ctx: CanvasRenderingContext2D, x: number, y0: number, e: (typeof j.entries)[number]) => {
      const ts = e.t / 1000;
      const v = this.rec.vitalsAt(ts);
      tx(ctx, `EKG Nr. ${e.ecgNr}`, x, y0 + 2, TXT, true);
      tx(ctx, e.time, x, y0 + 6);
      rule(ctx, x, y0 + 11, leftW - 3); rule(ctx, x, y0 + 17, leftW - 3);
      const vl = [`HF: ${v?.hf ?? '--'}/min`, `SpO2: ${v?.spo2 ?? '--'}%`, `PP: ${v?.pp ?? '--'}/min`, `CO2: ${v?.co2 ?? '--'} mmHg`, `NIBD: ${v?.nibd ?? '--'} mmHg`];
      vl.forEach((s, i) => tx(ctx, s, x, y0 + 21 + i * 3.6, 2.5));
      const cx = x + leftW;
      tx(ctx, '12,5 mm/s', cx + 7, y0 + 2, 2.5);
      tx(ctx, e.text, cx + 10 + curve, y0 + 2, 2.6, true, 'right');
      const rh = (blockH - 8) / 2;
      [-span, 0].forEach((off, r) => {
        const top = y0 + 6 + r * rh, base = top + rh * 0.62;
        tx(ctx, `${this.rec.label}  ${off < 0 ? '-10s' : '+10s'}`, cx + 7, top + 0.3, 2.4);
        if (r === 0) mvMark(ctx, cx, base, 10);
        ecgSpan(ctx, this.rec.at, ts + off, cx + 10, curve, speed, base, 10, top, top + rh);
        if (r === 0) {
          // Ereigniszeitpunkt am Ende der ersten Zeile
          const ax = (cx + 10 + curve) * PX_MM;
          ctx.fillStyle = TEXT_INK;
          ctx.beginPath(); ctx.moveTo(ax, (top + 4) * PX_MM); ctx.lineTo(ax - 1.2 * PX_MM, (top + 1.5) * PX_MM); ctx.lineTo(ax + 1.2 * PX_MM, (top + 1.5) * PX_MM); ctx.closePath(); ctx.fill();
        }
      });
    };
    for (let i = 0; i < j.entries.length; i += 2) {
      const a = j.entries[i], b = j.entries[i + 1];
      sections.push({
        len: blockLen,
        draw: (ctx, x) => {
          drawEvent(ctx, x, 0, a);
          if (b) { rule(ctx, x, blockH, blockLen, true); drawEvent(ctx, x, blockH, b); }
        },
      });
    }

    // 3) Trendtabelle: Mittelwerte je Minute (ab 1 h Einsatzdauer je 5 min)
    const minutes = Math.max(1, Math.ceil((endTs - startTs) / 60));
    const step = minutes > 60 ? 5 : 1;
    const tRows: Row[] = [{ text: 'TRENDTABELLE', bold: true, size: 3 }, { text: 'Zeit    HF  SpO2   PP  CO2   AF  NIBD' }, { text: '', rule: true }];
    for (let k = 0; k < minutes; k += step) {
      const a = startTs + k * 60, mv = this.rec.mean(a, a + step * 60);
      const f = (x: number | null, nn: number) => String(x ?? '--').padStart(nn);
      tRows.push({ text: `${hm(d.clockDate(a * 1000))}  ${f(mv.hf, 4)}${f(mv.spo2, 6)}${f(mv.pp, 5)}${f(mv.co2, 5)}${f(mv.af, 5)}  ${mv.nibd ?? '--'}` });
    }
    sections.push({ len: textColumns(null, 0, tRows), draw: (ctx, x) => { textColumns(ctx, x, tRows); } });

    // 4) Trendkurven: HF, SpO2, PP, CO2, AF über den Einsatz (1 mm je 10 s)
    const tl = Math.min(600, Math.max(60, (endTs - startTs) / 10));
    const params: { k: 'hf' | 'spo2' | 'pp' | 'co2' | 'af'; label: string; min: number; max: number }[] = [
      { k: 'hf', label: 'HF', min: 0, max: 200 }, { k: 'spo2', label: 'SpO2', min: 50, max: 100 }, { k: 'pp', label: 'PP', min: 0, max: 200 },
      { k: 'co2', label: 'CO2', min: 0, max: 60 }, { k: 'af', label: 'AF', min: 0, max: 50 },
    ];
    sections.push({
      len: tl + 16,
      draw: (ctx, x) => {
        tx(ctx, 'TRENDKURVEN', x, 2, 3, true);
        const rh = (SAFE_MM - 9) / params.length;
        params.forEach((p, i) => {
          const top = 8 + i * rh;
          tx(ctx, p.label, x, top + 0.5, 2.5, true);
          tx(ctx, String(p.max), x + 15, top + 0.5, 2.2, false, 'right');
          tx(ctx, String(p.min), x + 15, top + rh - 3, 2.2, false, 'right');
          rule(ctx, x + 16, top + rh - 0.5, tl, true);
          ctx.strokeStyle = INK; ctx.lineWidth = 1.6; ctx.beginPath();
          let pen = false;
          for (const s of this.rec.vitals) {
            if (s.ts < startTs || s.ts > endTs) continue;
            const val = s[p.k];
            if (val === null) { pen = false; continue; }
            const px = (x + 16 + (s.ts - startTs) / 10) * PX_MM;
            const py = (top + rh - 1 - ((Math.min(p.max, Math.max(p.min, val)) - p.min) / (p.max - p.min)) * (rh - 3)) * PX_MM;
            if (pen) ctx.lineTo(px, py); else { ctx.moveTo(px, py); pen = true; }
          }
          ctx.stroke();
        });
      },
    });

    const { paper, lenMm } = compose(sections);
    return new Printout('Protokoll', `Protokoll · Einsatz ${j.id}`, paper, lenMm);
  }

  private textJob(kind: string, detail: string, d: Device, now: Date, id: string) {
    const rowsTxt: Row[] = [{ text: kind.toUpperCase(), bold: true, size: 3.4 }, { text: `${dmy(now)} ${hms(now)}   Einsatz: ${id}` }, { text: '', rule: true }];
    if (kind === 'Trendseite') {
      rowsTxt.push({ text: 'Zeit      HF  SpO2  PP  CO2  AF  NIBD' });
      const tr = d.monitor.trend;
      for (const r of tr.slice(-40).filter((_, i, a) => (a.length - 1 - i) % 6 === 0)) {
        const f = (v: number | null, n: number) => String(v ?? '--').padStart(n);
        rowsTxt.push({ text: `${hm(d.clockDate(r.t * 1000))}  ${f(r.hf, 6)}${f(r.spo2, 6)}${f(r.pp, 4)}${f(r.etco2, 5)}${f(r.af, 4)}  ${r.sys ? `${r.sys}/${r.dia}` : '--/--'}` });
      }
      if (!tr.length) rowsTxt.push({ text: 'keine Trenddaten' });
    } else {
      // Inhalt liefert das Gerät zeilenweise (Patientendaten, CPR summary, Bluetooth-Seite, webMessage, Einsatz-Upload)
      for (const line of detail.replace('SIMULATION · ', '').split('\n')) rowsTxt.push({ text: line });
    }
    const { paper, lenMm } = compose([{ len: textColumns(null, 0, rowsTxt), draw: (ctx, x) => { textColumns(ctx, x, rowsTxt); } }]);
    return new Printout(kind, kind, paper, lenMm);
  }

  /** Auftrag gestoppt (Taste Drucken erneut, AutoAus, Ausschalten) – Echtzeitausdruck läuft aus */
  tick(tMs: number) {
    const d = this.dev();
    this.rec.sample(d, tMs / 1000);
    const running = d.s.printer.running && d.s.power !== 'off';
    for (const j of this.jobs) {
      if (j.torn) continue;
      if (j.totalMm === null && d.s.power === 'off') j.stopNote ??= 'DRUCKVORGANG ABGEBROCHEN';
      if (j.totalMm === null) j.feed(tMs / 1000 - 0.04, running);
      // ausgeschaltet: Papiervorschub steht sofort (auch beim Ausdruck gespeicherter Daten)
      if (d.s.power === 'off' && j.totalMm !== null && j.finishedAt === null) continue;
      const wasDone = j.finishedAt !== null;
      if (j.advance(tMs) && !wasDone) j.pendingTear = true;
    }
    // fertig: Papier wird kurz nach dem Ende immer automatisch abgerissen und als Vorschau angezeigt –
    // auch wenn währenddessen ein anderer Auftrag lief (früher blieb so ein Ausdruck am Schacht hängen)
    this.jobs.forEach((j, i) => {
      if (!j.pendingTear || j.finishedAt === null || tMs - j.finishedAt < 700) return;
      j.pendingTear = false;
      j.torn = true;
      this.emit(j);
      // Vorschau zeigen, außer ein neuerer Ausdruck läuft noch (dessen Vorschau folgt)
      if (!this.jobs.slice(0, i).some((x) => !x.torn)) this.openPreview(j);
    });
    this.drawStub();
  }

  /** sichtbarer Papierstreifen unter dem Schacht: neuester Teil am Schacht, Anfang hängt unten */
  private drawStub() {
    const j = this.current();
    const st = this.stub.style;
    if (!j || j.outMm <= 0) { if (st.display !== 'none') st.display = 'none'; return; }
    st.display = 'block';
    const dpr = window.devicePixelRatio || 1;
    const lenCss = Math.min(this.slot.maxLen, j.outMm * this.slot.mmToCss);
    const W = Math.round(this.slot.width * dpr), H = Math.max(1, Math.round(lenCss * dpr));
    if (this.stub.width !== W) this.stub.width = W;
    if (this.stub.height !== H) this.stub.height = H;
    st.height = `${lenCss}px`;
    const c = this.sctx;
    const k = W / PAPER_PX;
    const outPx = j.outMm * PX_MM;
    c.setTransform(1, 0, 0, 1, 0, 0);
    c.fillStyle = PAPER;
    c.fillRect(0, 0, W, H);
    // Papierkoordinaten (u entlang, v quer) → Streifen: x = k·v, y = k·(out − u)
    c.setTransform(0, -k, k, 0, 0, k * outPx);
    c.drawImage(j.paper.canvas, 0, 0);
    c.setTransform(1, 0, 0, 1, 0, 0);
    // leichte Wölbung/Schatten am Schacht
    const g = c.createLinearGradient(0, 0, 0, Math.min(H, 14 * dpr));
    g.addColorStop(0, 'rgba(0,0,0,0.28)');
    g.addColorStop(1, 'rgba(0,0,0,0)');
    c.fillStyle = g;
    c.fillRect(0, 0, W, Math.min(H, 14 * dpr));
  }

  // ───────────────────────── Vorschau ─────────────────────────
  openPreview(j: Printout) {
    const p = this.preview;
    p.innerHTML = '';
    const bar = document.createElement('div');
    bar.className = 'pvBar';
    const title = document.createElement('span');
    title.textContent = `Ausdruck · ${j.title}`;
    const note = document.createElement('small');
    note.textContent = 'Vorschau – Simulation';
    const close = document.createElement('button');
    close.textContent = 'Schließen ✕';
    close.addEventListener('click', () => this.closePreview());
    bar.append(title, note, close);
    const body = document.createElement('div');
    body.className = 'pvBody h';
    const img = document.createElement('canvas');
    const src = j.paper.canvas;
    const lenPx = Math.max(1, Math.ceil((j.totalMm ?? j.doneMm) * PX_MM));
    img.width = Math.min(src.width, lenPx); img.height = src.height;
    img.getContext('2d')!.drawImage(src, 0, 0);
    body.appendChild(img);
    p.append(bar, body);
    p.hidden = false;
  }

  closePreview() {
    this.preview.hidden = true;
  }
}
