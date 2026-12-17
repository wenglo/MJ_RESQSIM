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
import { buildJournal, ibpChannel, shockMeasure } from '@resqsim/sim-core';
import type { Device, Lead } from '@resqsim/sim-core';
import { Channel, INK, PAPER, PAPER_MM, PAPER_PX, PX_MM, Paper, Printout, Recorder, Row, SAFE_MM, SW, Section, TEXT_INK, TXT, Vitals, compose, dmy, ecgSpan, hm, hms, infoBlock, mvMark, rule, textColumns, tx, utc, vrule } from './print/paper';
import { RekgPrinter } from './print/rekg';

export class PrinterView {
  /** Ausdruck Ruhe-EKG (print/rekg.ts) */
  readonly rekg = new RekgPrinter(this);
  jobs: Printout[] = [];
  private stub: HTMLCanvasElement;
  private sctx: CanvasRenderingContext2D;
  private preview: HTMLDivElement;
  rec = new Recorder();
  /** Lage des Papieraustritts in CSS-Pixeln relativ zum Wrapper; mmToCss = CSS-Pixel je Papier-mm */
  private slot = { left: 0, top: 0, width: 0, mmToCss: 1, maxLen: 200 };

  constructor(wrap: HTMLElement, private dev: () => Device, private screen: HTMLCanvasElement) {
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
      job = this.rekg.rekgJob(d, detail, ts, now);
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
