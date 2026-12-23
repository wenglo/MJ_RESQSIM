/**
 * Übungsprotokoll für die Nachbesprechung (Instruktor): Verlauf mit Szenariozeit und Uhrzeit als PDF (A4).
 */
import { buildPdf, type PdfPage } from './pdf';
import type { FeedLevel } from './instructorModel';

export interface ProtocolRow { scen: string; time: string; text: string; level: FeedLevel }
const LEVEL: Record<FeedLevel, string> = { therapy: 'Therapie', alarm: 'Alarm', info: 'Monitor', marker: 'Marker', instr: 'Instruktor' };

/** Text auf Zeilen von höchstens max Zeichen umbrechen (an Leerzeichen) */
export function wrap(s: string, max: number): string[] {
  const out: string[] = [];
  let line = '';
  for (const w of s.split(/\s+/)) {
    if (!w) continue;
    if (!line) line = w;
    else if (line.length + 1 + w.length <= max) line += ` ${w}`;
    else { out.push(line); line = w; }
    while (line.length > max) { out.push(line.slice(0, max)); line = line.slice(max); }
  }
  if (line) out.push(line);
  return out.length ? out : [''];
}

/** Seiten des Protokolls: Kopf, ggf. Szenario-Auswertung (Phasen, Maßnahmen), Tabelle (Szenariozeit · Uhrzeit · Art ·
 *  Ereignis), Seitenzahlen */
export function protocolPages(rows: ProtocolRow[], meta: ProtocolMeta): PdfPage[] {
  const pages: PdfPage[] = [];
  const LH = 4.4;
  const TOP = 44, BOTTOM = 282;
  let page: PdfPage | null = null;
  let y = 0;
  const tableHead = () => {
    for (const [x, s] of [[15, 'Szenario'], [33, 'Uhrzeit'], [52, 'Art'], [72, 'Ereignis']] as const) page!.texts.push({ x, y, size: 9, s, bold: true });
    y += 6;
  };
  const head = (first: boolean, table: boolean) => {
    page = { images: [], texts: [] };
    pages.push(page);
    page.texts.push({ x: 15, y: 16, size: 14, s: meta.title, bold: true });
    page.texts.push({ x: 15, y: 22, size: 9, s: `${meta.at.toLocaleDateString('de-AT')} ${meta.at.toLocaleTimeString('de-AT')} · corpuls3-Simulation (c3sim)` });
    let yy = 28;
    if (first) for (const l of meta.lines ?? []) for (const w of wrap(l, 110)) { page.texts.push({ x: 15, y: yy, size: 9, s: w }); yy += LH; }
    y = yy + 3;
    if (table) { tableHead(); y = Math.max(TOP, y); }
  };
  head(true, !meta.summary?.length && !meta.notes?.length);
  if (meta.summary?.length) {
    y += 2;
    page!.texts.push({ x: 15, y, size: 11, s: meta.summaryTitle ?? 'Szenario-Auswertung', bold: true });
    y += 6;
    for (const l of meta.summary) {
      const item = /^\s+\[/.test(l);
      const lines = wrap(l.trim(), item ? 100 : 104);
      if (y + lines.length * LH > BOTTOM) head(false, false);
      lines.forEach((w, i) => page!.texts.push({ x: item ? 21 : 15, y: y + i * LH, size: 9, s: i && item ? `        ${w}` : w, bold: !item }));
      y += lines.length * LH + (item ? 0.4 : 1.6);
    }
    y += 6;
  }
  // Notizen aus dem Debriefing (Abschnitt je Schritt)
  if (meta.notes?.length) {
    if (y + 16 > BOTTOM) head(false, false);
    page!.texts.push({ x: 15, y, size: 11, s: 'Debriefing', bold: true });
    y += 6;
    for (const n of meta.notes) {
      if (y + 2 * LH > BOTTOM) head(false, false);
      page!.texts.push({ x: 15, y, size: 9, s: n.title, bold: true });
      y += LH + 0.4;
      for (const l of n.lines) {
        const lines = wrap(l, 100);
        if (y + lines.length * LH > BOTTOM) head(false, false);
        lines.forEach((w, i) => page!.texts.push({ x: 21, y: y + i * LH, size: 9, s: w }));
        y += lines.length * LH + 0.4;
      }
      y += 1.6;
    }
    y += 4;
  }
  if (meta.summary?.length || meta.notes?.length) {
    if (y + 20 > BOTTOM) head(false, false);
    page!.texts.push({ x: 15, y, size: 11, s: 'Journal', bold: true });
    y += 7;
    tableHead();
  }
  if (!rows.length) page!.texts.push({ x: 15, y, size: 9, s: 'Keine Ereignisse aufgezeichnet.' });
  for (const r of rows) {
    const lines = wrap(r.text, 88);
    if (y + lines.length * LH > BOTTOM) head(false, true);
    const pg = page!;
    pg.texts.push({ x: 15, y, size: 9, s: r.scen });
    pg.texts.push({ x: 33, y, size: 9, s: r.time });
    pg.texts.push({ x: 52, y, size: 9, s: LEVEL[r.level], bold: r.level === 'therapy' || r.level === 'alarm' });
    lines.forEach((l, i) => pg.texts.push({ x: 72, y: y + i * LH, size: 9, s: l, bold: r.level === 'marker' }));
    y += lines.length * LH + 0.6;
  }
  pages.forEach((p, i) => p.texts.push({ x: 195, y: 290, size: 8, s: `Seite ${i + 1}/${pages.length}`, align: 'right' }));
  return pages;
}
export interface ProtocolMeta { title: string; at: Date; lines?: string[]; summary?: string[]; summaryTitle?: string; notes?: { title: string; lines: string[] }[] }

export function protocolPdf(rows: ProtocolRow[], meta: ProtocolMeta): Blob {
  return new Blob([buildPdf([], protocolPages(rows, meta), { title: meta.title, at: meta.at })], { type: 'application/pdf' });
}
