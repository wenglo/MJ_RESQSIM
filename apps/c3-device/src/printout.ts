/**
 * Virtueller Thermodrucker (Komponente A): erzeugt aus den Druckaufträgen des Geräts (Device.print, Log 'print')
 * ein Papierbild, lässt es aus dem Druckerschacht laufen und zeigt es danach in einem Vorschaufenster.
 *
 * Papier: 106 mm breit (GAN Tab. A-15). Kurvenausdruck: Zeitachse entlang des Papiers, 10 mm/mV, Geschwindigkeit
 * laut Auftrag. ANNAHMEN (am Original zu verifizieren, Ausdruck R-01): Rasterdarstellung, Kopfzeile, Anordnung der
 * Kurven, Inhalt von Protokoll/Trendseite, Vorschub beim Ausdruck gespeicherter Daten (50 mm/s).
 * Das Vorschaufenster ist eine Simulationshilfe und gehört nicht zur Geräteoberfläche.
 */
import { buildJournal, type Device, type Lead } from '@resqsim/sim-core';

const PX_MM = 6; // Auflösung des Papierbilds
const PAPER_MM = 106;
const PAPER_PX = PAPER_MM * PX_MM;
const FEED_STORED = 50; // mm/s Vorschub für gespeicherte Daten (ANNAHME)
const LIVE_MAX_MM = 2500; // Begrenzung Echtzeitausdruck (Speicher)
const INK = '#1b1b1b';
const PAPER = '#fdfcfc'; // weißes Thermopapier
/** vorgedrucktes Raster (Original-EKG-Papier corpuls3): 1 mm hellrot, 5 mm kräftiger rot */
const GRID_FINE = '#f8d6dc', GRID_BOLD = '#efa3b1'; // abgeschwächt (Rückmeldung: Rot zu kräftig)
/** Schrift auf dem Papier: tiefschwarz und kräftig (Kurvenlinien bleiben INK) */
const TEXT_INK = '#000000';
const TEXT_STROKE_MM = 0.22;
/** Text mit Kontur zeichnen: kräftiger als die normale Schrift, ohne die Laufweite zu ändern */
function inkText(ctx: CanvasRenderingContext2D, text: string, x: number, y: number, maxW?: number) {
  ctx.fillStyle = TEXT_INK; ctx.strokeStyle = TEXT_INK;
  ctx.lineWidth = TEXT_STROKE_MM * PX_MM; ctx.lineJoin = 'round';
  ctx.strokeText(text, x, y, maxW);
  ctx.fillText(text, x, y, maxW);
}
const FONT = '"DejaVu Sans Mono", Consolas, monospace';

interface Channel { label: string; f: (ts: number) => number | null; min: number; max: number; ecg: boolean }

/** Papierbild: Länge entlang x („Kurven“) bzw. entlang y („Text“) */
class Paper {
  canvas = document.createElement('canvas');
  ctx: CanvasRenderingContext2D;
  constructor(public readonly orient: 'curves' | 'text', lengthPx: number) {
    this.ctx = this.canvas.getContext('2d')!;
    this.resize(lengthPx);
  }
  get lengthPx() { return this.orient === 'curves' ? this.canvas.width : this.canvas.height; }
  private sized = false;
  resize(lengthPx: number) {
    const from = this.sized ? this.lengthPx : 0;
    const old = this.sized ? (() => { const c = document.createElement('canvas'); c.width = this.canvas.width; c.height = this.canvas.height; c.getContext('2d')!.drawImage(this.canvas, 0, 0); return c; })() : null;
    if (this.orient === 'curves') { this.canvas.width = lengthPx; this.canvas.height = PAPER_PX; } else { this.canvas.width = PAPER_PX; this.canvas.height = lengthPx; }
    this.ctx.fillStyle = PAPER;
    this.ctx.fillRect(0, 0, this.canvas.width, this.canvas.height);
    if (old) this.ctx.drawImage(old, 0, 0);
    this.sized = true;
    // vorgedrucktes mm-Raster auf dem ganzen Papier (auch unter Kopfzeile und Text), einmalig für den neuen Abschnitt
    if (this.orient === 'curves') grid(this.ctx, from, lengthPx, 0, PAPER_PX);
    else grid(this.ctx, 0, PAPER_PX, from, lengthPx);
  }
}

export class Printout {
  /** bereits aus dem Schacht gelaufene Länge (mm) */
  outMm = 0;
  /** fertig gedruckte Länge (mm), Papierbild bis hierhin gültig */
  doneMm = 0;
  /** Gesamtlänge (mm), null = Echtzeitausdruck läuft noch */
  totalMm: number | null;
  finishedAt: number | null = null;
  torn = false;
  private lastY: (number | null)[] = [];
  private lastTick = 0;

  constructor(
    public readonly kind: string,
    public readonly title: string,
    public readonly paper: Paper,
    totalMm: number | null,
    private readonly live?: { t0: number; speed: number; channels: Channel[]; header: string[] },
  ) {
    this.totalMm = totalMm;
    if (live) {
      this.lastY = live.channels.map(() => null);
      drawHeader(paper.ctx, live.header);
    }
    if (totalMm !== null) this.doneMm = totalMm; // vorab vollständig gerendert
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
    }
    if (!running || target >= LIVE_MAX_MM) this.totalMm = this.doneMm + 4; // Nachlauf bis zur Abreißkante
  }

  /** Papier läuft aus dem Schacht; true, sobald fertig */
  advance(tMs: number): boolean {
    const dt = this.lastTick ? Math.min(0.1, (tMs - this.lastTick) / 1000) : 0;
    this.lastTick = tMs;
    // Echtzeit: Papier läuft mit der Schreibgeschwindigkeit; gespeicherte Daten mit festem Vorschub
    if (this.totalMm === null) this.outMm = this.doneMm;
    else this.outMm = Math.min(this.totalMm, this.outMm + (this.live ? this.live.speed : FEED_STORED) * dt);
    if (this.totalMm !== null && this.outMm >= this.totalMm && this.finishedAt === null) this.finishedAt = tMs;
    return this.finishedAt !== null;
  }
}

// ───────────────────────── Zeichnen ─────────────────────────
/** mm-Raster auf bereits gefülltem Papiergrund: erst die feinen, dann die 5-mm-Linien darüber */
function grid(ctx: CanvasRenderingContext2D, x0: number, x1: number, y0: number, y1: number) {
  for (const bold of [false, true]) {
    ctx.fillStyle = bold ? GRID_BOLD : GRID_FINE;
    const w = bold ? 1.6 : 1;
    for (let mm = Math.ceil(x0 / PX_MM); mm * PX_MM < x1; mm++) if ((mm % 5 === 0) === bold) ctx.fillRect(mm * PX_MM, y0, w, y1 - y0);
    for (let mm = Math.ceil(y0 / PX_MM); mm * PX_MM < y1; mm++) if ((mm % 5 === 0) === bold) ctx.fillRect(x0, mm * PX_MM, x1 - x0, w);
  }
}

const HEADER_MM = 11;
function drawHeader(ctx: CanvasRenderingContext2D, lines: string[], x = 2 * PX_MM) {
  ctx.font = `${3 * PX_MM}px ${FONT}`;
  ctx.textBaseline = 'top';
  lines.slice(0, 2).forEach((l, i) => inkText(ctx, l, x, (1.2 + i * 4.6) * PX_MM, (PAPER_MM - 4) * PX_MM));
}

function rows(n: number) {
  const top = HEADER_MM * PX_MM;
  const h = (PAPER_PX - top - 2 * PX_MM) / Math.max(1, n);
  return { top, h };
}

/** Kurvenabschnitt [x0, x1) in Papierpixeln zeichnen */
function drawCurveSpan(ctx: CanvasRenderingContext2D, ch: Channel[], t0: number, speed: number, x0: number, x1: number, lastY: (number | null)[]) {
  if (x1 <= x0) return;
  const { top, h } = rows(ch.length);
  ch.forEach((c, i) => {
    const rt = top + i * h;
    // je Kanal neu setzen: die Beschriftung (inkText) ändert Farbe und Strichstärke
    ctx.strokeStyle = INK;
    ctx.lineWidth = 1.6;
    ctx.lineJoin = 'round';
    const yOf = (v: number) => {
      if (c.ecg) return rt + h * 0.6 - v * 10 * PX_MM; // 10 mm/mV, Grundlinie bei 60 %
      return rt + h - 2 - ((v - c.min) / (c.max - c.min)) * (h - 6);
    };
    ctx.save();
    ctx.beginPath();
    ctx.rect(x0 - 1, rt, x1 - x0 + 2, h);
    ctx.clip();
    ctx.beginPath();
    let prev = lastY[i];
    for (let x = x0; x < x1; x++) {
      const v = c.f(t0 + x / PX_MM / speed);
      if (v === null) { prev = null; continue; }
      const y = yOf(v);
      if (prev === null) ctx.moveTo(x, y); else { ctx.moveTo(x - 1, prev); ctx.lineTo(x, y); }
      prev = y;
    }
    ctx.stroke();
    ctx.restore();
    lastY[i] = prev;
    // Beschriftung am Anfang und alle 100 mm
    ctx.font = `bold ${2.8 * PX_MM}px ${FONT}`;
    ctx.textBaseline = 'top';
    for (let mm = Math.ceil(x0 / PX_MM / 100) * 100; mm * PX_MM < x1; mm += 100) {
      inkText(ctx, c.label, mm * PX_MM + 2 * PX_MM, rt + 1.5 * PX_MM);
    }
  });
}

// ───────────────────────── Aufträge ─────────────────────────
export class PrinterView {
  jobs: Printout[] = [];
  private stub: HTMLCanvasElement;
  private sctx: CanvasRenderingContext2D;
  private preview: HTMLDivElement;
  private previewJob: Printout | null = null; // angezeigter Ausdruck
  /** Lage des Papieraustritts in CSS-Pixeln relativ zum Wrapper; mmToCss = CSS-Pixel je Papier-mm */
  private slot = { left: 0, top: 0, width: 0, mmToCss: 1, maxLen: 200 };
  private screenRect = { left: 0, top: 0, width: 0, height: 0 };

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
    this.screenRect = screen;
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

  /** Druckauftrag aus dem Ereignisprotokoll */
  add(kind: string, detail: string, tMs: number) {
    const d = this.dev();
    const ts = tMs / 1000;
    const now = new Date();
    const stamp = `${now.toLocaleDateString('de-AT')} ${now.toLocaleTimeString('de-AT')}`;
    const m = d.monitor.measured;
    const nibd = d.monitor.nibd.last;
    const head1 = `corpuls3 · SIMULATION · ${stamp} · Einsatz ${d.s.einsatzNr} · ${d.s.patientName}`;
    const vit = `HF ${m.hf ?? '--'}  SpO2 ${m.spo2 ?? '--'} %  etCO2 ${m.etco2 ?? '--'} mmHg  NIBD ${nibd ? `${nibd.sys}/${nibd.dia} (${nibd.map})` : '--/--'}`;
    const autoLabel = () => 'DEauto'; // wie am Bildschirm
    const ecgCh = (lead: Lead, label = lead as string): Channel => ({ label, f: (t) => d.monitor.ecg(lead, t), min: -2, max: 2, ecg: true });
    const screenCh = (): Channel[] => d.view().curves.slice(0, 6).map((id) => {
      if (id === 'Pleth') return { label: 'Pleth', f: (t) => d.monitor.pleth(t), min: -0.1, max: 1.35, ecg: false };
      if (id === 'CO2') return { label: 'CO2', f: (t) => d.monitor.co2(t), min: 0, max: 60, ecg: false };
      if (id === 'II/DE') { const l = d.monitor.autoLead(); return ecgCh(l, autoLabel()); }
      return ecgCh(id as Lead);
    });

    let job: Printout;
    if (kind === 'Echtzeitausdruck') {
      const speed = parseFloat(detail.replace(',', '.')) || 25;
      const ch = screenCh();
      const paper = new Paper('curves', 1500);
      job = new Printout(kind, `Echtzeitausdruck · ${speed} mm/s`, paper, null, { t0: ts, speed, channels: ch, header: [head1, `${vit}   ${speed} mm/s · 10 mm/mV`] });
    } else if (kind === 'Schockprotokoll' || kind === 'LZ-EKG') {
      const l = d.monitor.autoLead();
      const span = 10, speed = 25;
      const paper = new Paper('curves', span * speed * PX_MM + 4 * PX_MM);
      drawHeader(paper.ctx, [head1, kind === 'Schockprotokoll' ? `Schockprotokoll · ${detail.replace('SIMULATION · ', '')}` : `LZ-EKG · ${vit}`]);
      drawCurveSpan(paper.ctx, [ecgCh(l, autoLabel())], ts - span, speed, 0, span * speed * PX_MM + 4 * PX_MM, [null]);
      job = new Printout(kind, kind, paper, span * speed + 4);
    } else if (kind === 'R-EKG' && !detail.includes('kein')) {
      // 12 Kanäle: 2 × 6 Ableitungen, 50 mm/s, je 2,5 s (Format laut Gerät „2x6, 50 mm/s“)
      const speed = 50, colS = 2.5, colMm = colS * speed;
      const left: Lead[] = ['I', 'II', 'III', 'aVR', 'aVL', 'aVF'] as Lead[];
      const right: Lead[] = ['V1', 'V2', 'V3', 'V4', 'V5', 'V6'] as Lead[];
      const six = detail.startsWith('6-Kanal'); // nur 4-pol. Kabel: 6 Extremitätenableitungen, 1 × 6 über 5 s
      const paper = new Paper('curves', (2 * colMm + 6) * PX_MM);
      drawHeader(paper.ctx, [head1, `Ruhe-EKG ${six ? '6' : '12'}-Kanal · 50 mm/s · 10 mm/mV · ${vit}`]);
      const shrink = (c: Channel): Channel => ({ ...c, f: (t) => { const v = c.f(t); return v === null ? null : v * 0.45; } }); // 6 Zeilen auf 106 mm: Amplitude verkleinert (ANNAHME)
      if (six) {
        drawCurveSpan(paper.ctx, left.map((l) => shrink(ecgCh(l))), ts - (2 * colMm + 6) / speed, speed, 0, (2 * colMm + 6) * PX_MM, left.map(() => null));
      } else {
        drawCurveSpan(paper.ctx, left.map((l) => shrink(ecgCh(l))), ts - 2 * colS, speed, 0, colMm * PX_MM, left.map(() => null));
        drawCurveSpan(paper.ctx, right.map((l) => shrink(ecgCh(l))), ts - colS - colMm / speed, speed, colMm * PX_MM, (2 * colMm + 6) * PX_MM, right.map(() => null));
      }
      job = new Printout(kind, six ? 'Ruhe-EKG (6 Kanäle)' : 'Ruhe-EKG', paper, 2 * colMm + 6);
    } else if (kind === 'Screenshot') {
      const lenMm = Math.round((PAPER_MM - 4) * 640 / 480) + 6;
      const paper = new Paper('curves', lenMm * PX_MM);
      const w = (PAPER_MM - 4) * PX_MM * 640 / 480, h = (PAPER_MM - 4) * PX_MM;
      paper.ctx.drawImage(this.screen, 3 * PX_MM, 2 * PX_MM, w, h);
      const img = paper.ctx.getImageData(3 * PX_MM, 2 * PX_MM, Math.round(w), Math.round(h));
      const a = img.data;
      for (let i = 0; i < a.length; i += 4) { const g = 0.3 * a[i] + 0.59 * a[i + 1] + 0.11 * a[i + 2]; const v = g > 200 ? 251 : Math.max(20, g * 0.9); a[i] = a[i + 1] = a[i + 2] = v; }
      paper.ctx.putImageData(img, 3 * PX_MM, 2 * PX_MM);
      job = new Printout(kind, 'Screenshot', paper, lenMm);
    } else {
      job = this.textJob(kind, detail, [head1, vit], d, tMs);
    }
    this.jobs.unshift(job);
    this.jobs = this.jobs.slice(0, 10);
    // ein neuer Ausdruck schiebt den alten ab (abgerissen)
    for (const j of this.jobs.slice(1)) if (j.finishedAt !== null) j.torn = true;
  }

  /** Einsatzprotokoll: Kopf, Zusammenfassung, Journal mit Uhrzeit; Therapieeinträge fett */
  private protocolJob(d: Device, tMs: number) {
    const j = buildJournal(d, tMs);
    const m = d.monitor.measured;
    const nibd = d.monitor.nibd.last;
    const now = d.clockDate(tMs);
    const dur = `${Math.floor(j.durationS / 3600)}:${String(Math.floor(j.durationS / 60) % 60).padStart(2, '0')}:${String(j.durationS % 60).padStart(2, '0')}`;
    type Row = { text: string; size?: number; bold?: boolean; rule?: boolean; gap?: number };
    const rows: Row[] = [
      { text: 'EINSATZPROTOKOLL', size: 4.2, bold: true },
      { text: `corpuls3 · SIMULATION · ${now.toLocaleDateString('de-AT')} ${now.toLocaleTimeString('de-AT')}` },
      { text: `Einsatz ${d.s.einsatzNr} · Patient: ${d.s.patientName || '—'}` },
      { text: '', rule: true },
      { text: `Beginn   ${j.start ? j.start.toLocaleTimeString('de-AT') : '--:--:--'}      Dauer  ${dur}` },
      { text: `Schocks  ${j.shocks}             Analysen  ${j.analyses}` },
      { text: `NIBD-Messungen  ${j.nibd}` },
      { text: `Aktuell  HF ${m.hf ?? '--'}  SpO2 ${m.spo2 ?? '--'} %  etCO2 ${m.etco2 ?? '--'}` },
      { text: `         NIBD ${nibd ? `${nibd.sys}/${nibd.dia} (${nibd.map}) mmHg` : '--/--'}` },
      { text: '', rule: true },
      { text: 'VERLAUF', bold: true, gap: 1 },
    ];
    const COLS = 46; // Textspalte neben der Uhrzeit
    const wrap = (s: string) => {
      const out: string[] = [];
      let cur = '';
      for (const w of s.split(' ')) {
        if (cur && (cur + ' ' + w).length > COLS) { out.push(cur); cur = w; } else cur = cur ? `${cur} ${w}` : w;
      }
      return [...out, cur];
    };
    for (const e of j.entries) wrap(e.text).forEach((l, i) => rows.push({ text: `${i ? ' '.repeat(8) : e.time}  ${l}`, bold: e.therapy }));
    if (!j.entries.length) rows.push({ text: 'keine Einträge' });
    rows.push({ text: '', rule: true, gap: 1 }, { text: 'Ende des Protokolls', size: 2.5 });

    const lh = (r: Row) => (r.rule ? 2.5 : (r.size ?? 2.9) * 1.42) + (r.gap ?? 0);
    const lenMm = Math.max(40, 6 + rows.reduce((a, r) => a + lh(r), 0) + 10);
    const paper = new Paper('text', lenMm * PX_MM);
    const ctx = paper.ctx;
    ctx.fillStyle = INK;
    ctx.textBaseline = 'top';
    let y = 5;
    for (const r of rows) {
      y += r.gap ?? 0;
      if (r.rule) { ctx.fillStyle = TEXT_INK; ctx.fillRect(3 * PX_MM, (y + 1) * PX_MM, (PAPER_MM - 6) * PX_MM, 0.3 * PX_MM); y += 2.5; continue; }
      ctx.font = `${r.bold ? 'bold ' : ''}${(r.size ?? 2.9) * PX_MM}px ${FONT}`;
      inkText(ctx, r.text, 3 * PX_MM, y * PX_MM, (PAPER_MM - 6) * PX_MM);
      y += lh(r) - (r.gap ?? 0);
    }
    return new Printout('Protokoll', 'Einsatzprotokoll', paper, lenMm);
  }

  private textJob(kind: string, detail: string, head: string[], d: Device, tMs: number) {
    if (kind === 'Protokoll') return this.protocolJob(d, tMs);
    const lines: string[] = [kind.toUpperCase(), ...head, detail.replace('SIMULATION · ', ''), ''];
    if (kind === 'Trendseite') {
      lines.push('Zeit      HF  SpO2  PP  etCO2  AF  NIBD');
      const tr = d.monitor.trend;
      for (const r of tr.slice(-40).filter((_, i, a) => (a.length - 1 - i) % 6 === 0)) {
        const f = (v: number | null, n: number) => String(v ?? '--').padStart(n);
        lines.push(`${new Date(Date.now() - (tMs / 1000 - r.t) * 1000).toLocaleTimeString('de-AT').slice(0, 5)}  ${f(r.hf, 4)}${f(r.spo2, 6)}${f(r.pp, 4)}${f(r.etco2, 7)}${f(r.af, 4)}  ${r.sys ? `${r.sys}/${r.dia}` : '--/--'}`);
      }
      if (!tr.length) lines.push('keine Trenddaten');
    } else if (kind === 'Patientendaten') {
      lines.push(`Name: ${d.s.patientName}`, `Einsatz: ${d.s.einsatzNr}`);
    } else {
      lines.push('(Inhalt in der Simulation nicht nachgebildet)');
    }
    const lh = 4.2;
    const lenMm = Math.max(40, 8 + lines.length * lh + 10);
    const paper = new Paper('text', lenMm * PX_MM);
    const ctx = paper.ctx;
    ctx.fillStyle = INK;
    ctx.textBaseline = 'top';
    lines.forEach((l, i) => {
      ctx.font = `${i === 0 ? 'bold ' : ''}${(i === 0 ? 3.6 : 2.9) * PX_MM}px ${FONT}`;
      inkText(ctx, l, 3 * PX_MM, (5 + i * lh) * PX_MM, (PAPER_MM - 6) * PX_MM);
    });
    return new Printout(kind, kind, paper, lenMm);
  }

  /** Auftrag gestoppt (Taste Drucken erneut, AutoAus, Ausschalten) – Echtzeitausdruck läuft aus */
  tick(tMs: number) {
    const d = this.dev();
    const running = d.s.printer.running && d.s.power !== 'off';
    for (const j of this.jobs) {
      if (j.torn) continue;
      if (j.totalMm === null) j.feed(tMs / 1000 - 0.04, running);
      // ausgeschaltet: Papiervorschub steht sofort (auch beim Ausdruck gespeicherter Daten)
      if (d.s.power === 'off' && j.totalMm !== null && j.finishedAt === null) continue;
      const wasDone = j.finishedAt !== null;
      // fertig: Papier wird automatisch abgerissen und als Vorschau angezeigt
      if (j.advance(tMs) && !wasDone && j === this.current()) setTimeout(() => { if (!j.torn) { j.torn = true; this.openPreview(j); } }, 700);
    }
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
    if (j.paper.orient === 'curves') c.setTransform(0, -k, k, 0, 0, k * outPx);
    else c.setTransform(-k, 0, 0, -k, k * PAPER_PX, k * outPx);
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
    this.previewJob = j;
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
    body.className = 'pvBody' + (j.paper.orient === 'curves' ? ' h' : ' v');
    const img = document.createElement('canvas');
    const src = j.paper.canvas;
    const lenPx = Math.max(1, Math.ceil((j.totalMm ?? j.doneMm) * PX_MM));
    if (j.paper.orient === 'curves') { img.width = Math.min(src.width, lenPx); img.height = src.height; } else { img.width = src.width; img.height = Math.min(src.height, lenPx); }
    img.getContext('2d')!.drawImage(src, 0, 0);
    body.appendChild(img);
    p.append(bar, body);
    p.hidden = false;
  }

  closePreview() {
    this.preview.hidden = true;
    this.previewJob = null;
  }
}
