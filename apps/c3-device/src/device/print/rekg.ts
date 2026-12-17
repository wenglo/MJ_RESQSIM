/** Ausdruck Ruhe-EKG (Bild 6-12): EKG-Seiten, Glasgow- bzw. HES-Auswertung, Befundtext (Teil von printout.ts). */
import type { PrinterView } from '../printout';
import { analyzeRekg } from '@resqsim/sim-core';
import type { Device, Lead, RekgAnalysis } from '@resqsim/sim-core';
import { INK, MAX_LEN_MM, PAPER_MM, PX_MM, Paper, Printout, RekgSection, SW, TEXT_INK, dmy, ecgSpan, hm, rule, tm, utc, vrule } from './paper';

export class RekgPrinter {
  constructor(private readonly p: PrinterView) {}

  /** Ruhe-EKG-Ausdrucke je Einsatz und Nummer, für den Nachdruck aus der R-EKG-Übersicht */
  rekgPapers = new Map<string, Paper>();

  /** Ruhe-EKG-Ausdruck (GAN Bild 6-12 bis 6-15, Druckereinstellungen Bild 7-10). Teile in der Reihenfolge des Originals:
   *  Seite 1 Kopf + 12-Kanal-EKG (Format/Dauer/Geschw./Ansicht aus den Einstellungen), ggf. Zweitausdruck;
   *  Glasgow: Seite 2 Glasgow-Version/Messwerte, Seite 3 Analyseergebnis; Rep. Schlag mit Rhythmusstreifen;
   *  Glasgow-Vermessungstabelle (Messtabelle) bzw. HES-Pro-Messtabelle und Therapievorschlag; Befundungshinweise
   *  (Allgemeine Info); „AUSDRUCK BEENDET“. Alle Kurven und Messwerte stammen aus dem gespeicherten 10-s-EKG.
   *  ANNAHME: Seitennummern fortlaufend (im Original Seite 7/8 für die Vermessungstabelle, Seiten 5/6 nicht abgebildet). */
  rekgJob(d: Device, detail: string, ts: number, now: Date) {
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
      sections.push(this.rekgGlasgowGlobal(a, page));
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
  calPulse(ctx: CanvasRenderingContext2D, xMm: number, base: number, hMm: number, wMm = 4) {
    ctx.strokeStyle = INK; ctx.lineWidth = 1.6; ctx.beginPath();
    ctx.moveTo(xMm * PX_MM, base * PX_MM); ctx.lineTo((xMm + 0.8) * PX_MM, base * PX_MM); ctx.lineTo((xMm + 0.8) * PX_MM, (base - hMm) * PX_MM);
    ctx.lineTo((xMm + 0.8 + wMm) * PX_MM, (base - hMm) * PX_MM); ctx.lineTo((xMm + 0.8 + wMm) * PX_MM, base * PX_MM); ctx.lineTo((xMm + 1.6 + wMm) * PX_MM, base * PX_MM);
    ctx.stroke();
  }

  /** Seite 1 (Bild 6-12): Kopfblock links, gestrichelte Trennlinie, Extremitäten- und Brustwandableitungen */
  rekgEcgPage(d: Device, a: RekgAnalysis | null, val: (l: Lead, t: number) => number | null, t0: number, nr: number, eid: string,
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
    const v = this.p.rec.vitalsAt(ts);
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
  glasgowFoot(ctx: CanvasRenderingContext2D, x: number, w: number, page: number) {
    rule(ctx, x, 96.8, w);
    tm(ctx, `Seite ${page}`, x + 1, 99.4, 2.9, 'c');
    tm(ctx, SW, x + 57.5, 99.4, 2.9, 'c');
  }

  /** Seite 2 (Bild 6-14): Glasgow-Version, Alter/Geschlecht, Zeiten, ST-Amplituden, Anmerkungen, ärztliche Bestätigung */
  rekgGlasgowParams(a: RekgAnalysis | null, sex: string, age: number | null, page: number): RekgSection {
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
  rekgGlasgowResult(a: RekgAnalysis | null, page: number): RekgSection {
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
  rekgRepPage(a: RekgAnalysis | null, val: (l: Lead, t: number) => number | null, t0: number, page: number): RekgSection {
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
  rekgGlasgowTable(a: RekgAnalysis, page: number): RekgSection {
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
  rekgGlasgowGlobal(a: RekgAnalysis, page: number): RekgSection {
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
  rekgHesTable(a: RekgAnalysis): RekgSection[] {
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
  rekgHesProposal(a: RekgAnalysis | null): RekgSection {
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
  rekgFindings(a: RekgAnalysis): RekgSection {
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

}
