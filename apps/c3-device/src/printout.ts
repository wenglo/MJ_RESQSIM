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
import { buildJournal, shockMeasure, type Device, type Lead } from '@resqsim/sim-core';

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
const FONT = '"DejaVu Sans Mono", Consolas, monospace';
const TXT = 2.75; // mm Schrifthöhe Standardtext
const LINE = 3.85; // mm Zeilenabstand

/** Text mit Kontur zeichnen: kräftiger als die normale Schrift, ohne die Laufweite zu ändern */
function inkText(ctx: CanvasRenderingContext2D, text: string, x: number, y: number, maxW?: number) {
  ctx.fillStyle = TEXT_INK; ctx.strokeStyle = TEXT_INK;
  ctx.lineWidth = TEXT_STROKE_MM * PX_MM; ctx.lineJoin = 'round';
  ctx.strokeText(text, x, y, maxW);
  ctx.fillText(text, x, y, maxW);
}
/** Thermodruck: Text immer fett (kräftig, klar), Überschriften größer statt dicker */
const font = (mm: number, _bold = false) => `bold ${mm * PX_MM}px ${FONT}`;
/** Text an mm-Position (oben links) */
function tx(ctx: CanvasRenderingContext2D, s: string, xMm: number, yMm: number, sizeMm = TXT, bold = false, align: CanvasTextAlign = 'left') {
  ctx.font = font(sizeMm, bold); ctx.textBaseline = 'top'; ctx.textAlign = align;
  inkText(ctx, s, xMm * PX_MM, yMm * PX_MM);
  ctx.textAlign = 'left';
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
    const x0 = atMm + 3, end = x0 + 3 + 3.4 + 10;
    if (end * PX_MM > this.paper.lengthPx) this.paper.resize(Math.ceil(end * PX_MM) + 10);
    const ctx = this.paper.ctx, from = Math.floor(atMm * PX_MM);
    ctx.fillStyle = PAPER;
    ctx.fillRect(from, 0, this.paper.lengthPx - from, PAPER_PX);
    grid(ctx, from, this.paper.lengthPx);
    vrule(ctx, x0, 3, 101);
    ctx.save();
    ctx.translate((x0 + 1.5) * PX_MM, (PAPER_MM / 2) * PX_MM);
    ctx.rotate(-Math.PI / 2);
    ctx.font = font(3.2); ctx.textBaseline = 'top'; ctx.textAlign = 'center';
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
  onDocument: ((doc: { id: string; title: string; kind: string; at: number; image: string }) => void) | null = null;
  private docSeq = 0;
  private emit(j: Printout) {
    if (!this.onDocument) return;
    const lenPx = Math.max(1, Math.min(j.paper.lengthPx, Math.ceil((j.totalMm ?? j.doneMm) * PX_MM)));
    const c = document.createElement('canvas');
    c.width = lenPx; c.height = PAPER_PX;
    c.getContext('2d')!.drawImage(j.paper.canvas, 0, 0);
    this.onDocument({ id: `${Date.now()}-${++this.docSeq}`, title: j.title, kind: j.kind, at: Date.now(), image: c.toDataURL('image/jpeg', 0.9) });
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
      job = this.lzJob(d, ts, now, id);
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

  private lzJob(d: Device, ts: number, now: Date, id: string) {
    const groups: [string, string][][] = [this.einsatzRows(id, now), this.patientRows(d.s.patientName), this.vitStr(this.rec.vitalsAt(ts)), [['EKG-Filter: 0,5 - 40 Hz', 'Netzfilter: 50 Hz']]];
    const { paper, lenMm } = compose([this.headedStrip('corpuls³ LZ-EKG', groups, ts, 10)]);
    return new Printout('LZ-EKG', 'Langzeit-EKG', paper, lenMm);
  }

  /** Ruhe-EKG (Bild 6-12): Kopfblock, Extremitätenableitungen, Seite 2 Brustwandableitungen; 50 mm/s */
  private rekgJob(d: Device, detail: string, ts: number, now: Date) {
    const copy = detail.startsWith('Kopie');
    const eid = copy ? /Einsatz (\d+)/.exec(detail)?.[1] ?? '' : d.einsaetze[0]?.id ?? '';
    const nr = copy ? Number(/R-EKG (\d+)/.exec(detail)?.[1] ?? 1) : Math.max(1, d.einsatzInfo(0)?.rekgs.length ?? 1);
    const key = `${eid}:${nr}`;
    const cached = this.rekgPapers.get(key);
    if (copy && cached) {
      const p = new Paper(cached.lengthPx);
      p.ctx.drawImage(cached.canvas, 0, 0);
      return new Printout('R-EKG', `Ruhe-EKG ${nr} (Nachdruck)`, p, cached.lengthPx / PX_MM, undefined, false); // Vermerk schon enthalten
    }
    const six = detail.includes('6-Kanal');
    const speed = 50, colS = six ? 5 : 2.5, colMm = colS * speed, gain = 5;
    const left: Lead[] = ['I', 'II', 'III', 'aVR', 'aVL', 'aVF'] as Lead[];
    const right: Lead[] = ['V1', 'V2', 'V3', 'V4', 'V5', 'V6'] as Lead[];
    const groups: [string, string][][] = [
      this.einsatzRows(eid, now), this.patientRows(d.s.patientName),
      [...this.vitStr(this.rec.vitalsAt(ts)), ['PI: --', 'T1: --']],
      this.stamm(),
      [['EKG-Filter: 0,05 - 150 Hz', 'Netzfilter: 50 Hz']],
    ];
    const title = `corpuls³ R-EKG (${nr})`;
    const w = infoBlock(null, 0, title, 'SIM', groups);
    const block = (leads: Lead[], t0: number, withHead: boolean): Section => ({
      len: (withHead ? w + 6 : 0) + 18 + colMm,
      draw: (ctx, x) => {
        if (withHead) infoBlock(ctx, x, title, 'SIM', groups);
        const cx = x + (withHead ? w + 6 : 0);
        const rh = (SAFE_MM - 8) / 6;
        tx(ctx, `${speed} mm/s`, cx + 1, 3, TXT, true);
        if (withHead) vrule(ctx, cx - 3, 0, SAFE_MM, true);
        leads.forEach((l, i) => {
          const top = 8 + i * rh, base = top + rh * 0.62;
          tx(ctx, l, cx + 1, top, 2.8, true);
          if (i === 0) mvMark(ctx, cx + 9, base, gain);
          ecgSpan(ctx, (t) => d.monitor.ecg(l, t), t0, cx + 16, colMm, speed, base, gain, top, top + rh);
        });
      },
    });
    const sections = six ? [block(left, ts - colS, true)] : [block(left, ts - 2 * colS, true), block(right, ts - colS, false)];
    const { paper, lenMm } = compose(sections);
    const job = new Printout('R-EKG', six ? `Ruhe-EKG ${nr} (6 Kanäle)` : `Ruhe-EKG ${nr}`, paper, lenMm);
    if (!copy) {
      // vollständiges Papierbild (mit „AUSDRUCK BEENDET“) für Nachdrucke aufheben – unabhängig von einem Abbruch
      const keep = new Paper(paper.lengthPx);
      keep.ctx.drawImage(paper.canvas, 0, 0);
      this.rekgPapers.set(key, keep);
    }
    return job;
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
    } else if (kind === 'Patientendaten') {
      rowsTxt.push({ text: `Patient: ${d.s.patientName || '--'}` }, { text: 'Patienten-ID: --' }, { text: 'Geburtsdatum (Alter): --' }, { text: 'Geschlecht: --' }, { text: 'Gewicht: --   Grösse: --' });
    } else {
      rowsTxt.push({ text: detail.replace('SIMULATION · ', '') }, { text: '(Inhalt in der Simulation nicht nachgebildet)' });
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
