/**
 * PDF aus einem Ausdruck (Papierstreifen-Bild) – ohne Fremdbibliothek.
 *
 * Seitenformat A4 hoch, je Seite zwei Abschnitte des Streifens untereinander, in Originalgröße (1:1), damit
 * Schreibgeschwindigkeit (mm/s) und Verstärkung (mm/mV) beim Ausdruck erhalten bleiben. Getrennt wird bevorzugt an
 * Stellen ohne Druckbild (zwischen Textzeilen-Blöcken bzw. Seiten des Ausdrucks).
 */

const PT = 72 / 25.4; // pt je mm
const A4 = { w: 210, h: 297 };
const MARGIN = 10;
const SEG_MM = A4.w - 2 * MARGIN; // 190 mm Streifen je Abschnitt
const PER_PAGE = 2;

export interface PdfMeta {
  /** Kopfzeile links, z. B. „Ruhe-EKG 1“ */
  title: string;
  /** Zeitpunkt des Ausdrucks */
  at: Date;
  /** Papierbreite des Streifens in mm (Bildhöhe) */
  paperMm: number;
}

// ───────── PDF-Grundgerüst ─────────

/** Text nach WinAnsiEncoding (Windows-1252); Zeichen außerhalb werden durch „?“ ersetzt */
/** Zeichen ohne Platz in Windows-1252 (Standardschriften der PDF): lesbarer Ersatz statt „?“ – medizinische Texte
 *  enthalten SpO₂, etCO₂, Pfeile und Vergleichszeichen */
const SUBST: Record<string, string> = {
  '₀': '0', '₁': '1', '₂': '2', '₃': '3', '₄': '4', '₅': '5', '₆': '6', '₇': '7', '₈': '8', '₉': '9',
  '→': '->', '←': '<-', '↔': '<->', '↑': '^', '↓': 'v', '⇒': '=>', '≥': '>=', '≤': '<=', '≠': '!=', '≈': '~', '−': '-',
  '✓': 'x', '✔': 'x', '✗': '-', '✕': 'x', '○': 'o', '●': '*', '⚑': '', '▶': '>', '■': '#', '☰': '', '↺': '', 'Δ': 'D', '\u00a0': ' ',
};
function winAnsi(s: string): number[] {
  // Windows-1252 0x80–0x9F (übrige Zeichen bis 0xFF entsprechen Latin-1)
  const extra: Record<string, number> = {
    '€': 0x80, '‚': 0x82, 'ƒ': 0x83, '„': 0x84, '…': 0x85, '†': 0x86, '‡': 0x87, 'ˆ': 0x88, '‰': 0x89, 'Š': 0x8a, '‹': 0x8b, 'Œ': 0x8c, 'Ž': 0x8e,
    '‘': 0x91, '’': 0x92, '“': 0x93, '”': 0x94, '•': 0x95, '–': 0x96, '—': 0x97, '˜': 0x98, '™': 0x99, 'š': 0x9a, '›': 0x9b, 'œ': 0x9c, 'ž': 0x9e, 'Ÿ': 0x9f,
  };
  const out: number[] = [];
  for (const ch of [...s].map((c) => SUBST[c] ?? c).join('')) {
    const c = ch.codePointAt(0)!;
    out.push(extra[ch] ?? ((c >= 0x20 && c < 0x7f) || (c >= 0xa0 && c <= 0xff) ? c : 0x3f));
  }
  return out;
}
/** PDF-Literalstring (…) mit Escapes */
function lit(s: string): number[] {
  const out: number[] = [0x28];
  for (const b of winAnsi(s)) {
    if (b === 0x28 || b === 0x29 || b === 0x5c) out.push(0x5c);
    out.push(b);
  }
  out.push(0x29);
  return out;
}
/** Textstring für Metadaten (Info): UTF-16BE mit BOM als Hex-String – dort gilt PDFDocEncoding, nicht WinAnsi */
function utf16(s: string): number[] {
  let hex = 'FEFF';
  for (let i = 0; i < s.length; i++) hex += s.charCodeAt(i).toString(16).toUpperCase().padStart(4, '0');
  return Array.from(`<${hex}>`, (c) => c.charCodeAt(0));
}
const ascii = (s: string) => Array.from(s, (c) => c.charCodeAt(0));
const n2 = (v: number) => (Math.round(v * 100) / 100).toString();

export interface PdfImage { jpeg: Uint8Array; pxW: number; pxH: number }
export interface PdfPage {
  /** Bilder mit Position in mm (Ursprung oben links) */
  images: { img: number; x: number; y: number; w: number; h: number; frame?: boolean }[];
  texts: { x: number; y: number; size: number; s: string; bold?: boolean; align?: 'left' | 'right' }[];
}

/** Helvetica-Breiten (1/1000 em) genügen nur für rechtsbündige Kurztexte; Näherung mit mittlerer Breite */
const approxWidthMm = (s: string, sizePt: number, bold?: boolean) => (s.length * sizePt * (bold ? 0.58 : 0.53)) / PT;

/** Baut eine PDF-Datei (A4 hoch) aus Seiten mit JPEG-Bildern und Text */
export function buildPdf(images: PdfImage[], pages: PdfPage[], info: { title: string; at: Date }): Uint8Array<ArrayBuffer> {
  const chunks: Uint8Array[] = [];
  let len = 0;
  const offsets: number[] = [];
  const push = (b: number[] | Uint8Array) => { const u = b instanceof Uint8Array ? b : Uint8Array.from(b); chunks.push(u); len += u.length; };
  const obj = (id: number, body: (number[] | Uint8Array)[]) => {
    offsets[id] = len;
    push(ascii(`${id} 0 obj\n`));
    for (const b of body) push(b);
    push(ascii('\nendobj\n'));
  };
  // Nummern: 1 Katalog, 2 Seitenbaum, 3/4 Schriften, 5 Info, dann Bilder, dann je Seite Seite + Inhalt
  const imgId = (k: number) => 6 + k;
  const pageId = (p: number) => 6 + images.length + 2 * p;
  const contId = (p: number) => pageId(p) + 1;
  const total = 6 + images.length + 2 * pages.length;

  push(ascii('%PDF-1.4\n'));
  push([0x25, 0xe2, 0xe3, 0xcf, 0xd3, 0x0a]); // Binärkennung
  obj(1, [ascii('<< /Type /Catalog /Pages 2 0 R >>')]);
  obj(2, [ascii(`<< /Type /Pages /Count ${pages.length} /Kids [${pages.map((_, p) => `${pageId(p)} 0 R`).join(' ')}] >>`)]);
  obj(3, [ascii('<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>')]);
  obj(4, [ascii('<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold /Encoding /WinAnsiEncoding >>')]);
  const d = info.at, p2 = (v: number) => String(v).padStart(2, '0');
  const date = `D:${d.getFullYear()}${p2(d.getMonth() + 1)}${p2(d.getDate())}${p2(d.getHours())}${p2(d.getMinutes())}${p2(d.getSeconds())}`;
  obj(5, [ascii('<< /Title '), utf16(info.title), ascii(' /Producer '), utf16('c3sim corpuls3-Simulator'), ascii(` /CreationDate (${date}) >>`)]);
  images.forEach((im, k) => obj(imgId(k), [
    ascii(`<< /Type /XObject /Subtype /Image /Width ${im.pxW} /Height ${im.pxH} /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode /Length ${im.jpeg.length} >>\nstream\n`),
    im.jpeg, ascii('\nendstream'),
  ]));
  const H = A4.h * PT;
  pages.forEach((pg, p) => {
    const c: number[] = [];
    for (const im of pg.images) {
      const x = im.x * PT, w = im.w * PT, h = im.h * PT, y = H - (im.y + im.h) * PT;
      c.push(...ascii(`q ${n2(w)} 0 0 ${n2(h)} ${n2(x)} ${n2(y)} cm /Im${im.img} Do Q\n`));
      if (im.frame) c.push(...ascii(`q 0.4 w 0.55 G ${n2(x)} ${n2(y)} ${n2(w)} ${n2(h)} re S Q\n`));
    }
    for (const t of pg.texts) {
      const x = t.align === 'right' ? t.x - approxWidthMm(t.s, t.size, t.bold) : t.x;
      c.push(...ascii(`BT /${t.bold ? 'F2' : 'F1'} ${t.size} Tf 0.2 g ${n2(x * PT)} ${n2(H - t.y * PT)} Td `), ...lit(t.s), ...ascii(' Tj ET\n'));
    }
    const used = [...new Set(pg.images.map((i) => i.img))];
    obj(pageId(p), [ascii(`<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${n2(A4.w * PT)} ${n2(H)}] /Resources << /Font << /F1 3 0 R /F2 4 0 R >> /XObject << ${used.map((k) => `/Im${k} ${imgId(k)} 0 R`).join(' ')} >> >> /Contents ${contId(p)} 0 R >>`)]);
    obj(contId(p), [ascii(`<< /Length ${c.length} >>\nstream\n`), c, ascii('\nendstream')]);
  });
  const xref = len;
  push(ascii(`xref\n0 ${total}\n0000000000 65535 f \n`));
  for (let i = 1; i < total; i++) push(ascii(`${String(offsets[i]).padStart(10, '0')} 00000 n \n`));
  push(ascii(`trailer\n<< /Size ${total} /Root 1 0 R /Info 5 0 R >>\nstartxref\n${xref}\n%%EOF\n`));
  const out = new Uint8Array(len);
  let o = 0;
  for (const ch of chunks) { out.set(ch, o); o += ch.length; }
  return out;
}

// ───────── Papierstreifen → Seiten ─────────

/** Schnittstellen entlang des Streifens: höchstens SEG_MM je Abschnitt, bevorzugt an einer Spalte ohne Druckbild
 *  in den letzten 45 mm (dunkle Pixel = Druck, das rote Raster zählt nicht) */
export function cutPoints(ink: (xPx: number) => number, lengthPx: number, pxPerMm: number): number[] {
  const seg = Math.floor(SEG_MM * pxPerMm), look = Math.floor(45 * pxPerMm);
  // ungültiger Maßstab (0, negativ, NaN): ein Abschnitt statt Endlosschleife
  if (!(seg > 0) || !Number.isFinite(seg)) return [0, lengthPx];
  const cuts = [0];
  let at = 0;
  while (lengthPx - at > seg) {
    let best = at + seg, bestInk = Infinity;
    for (let x = at + seg; x > at + seg - look; x--) {
      const v = ink(x);
      if (v < bestInk) { bestInk = v; best = x; if (v === 0) break; }
    }
    at = best;
    cuts.push(at);
  }
  cuts.push(lengthPx);
  return cuts;
}

const fmt = (d: Date) => `${d.toLocaleDateString('de-AT', { day: '2-digit', month: '2-digit', year: 'numeric' })} ${d.toLocaleTimeString('de-AT')}`;

async function loadImage(url: string): Promise<HTMLImageElement> {
  // bewusst onload statt img.decode(): decode() hängt bzw. scheitert bei sehr breiten Streifenbildern (Safari, Headless)
  const img = new Image();
  await new Promise<void>((res, rej) => {
    img.onload = () => res();
    img.onerror = () => rej(new Error('Ausdruck-Bild konnte nicht geladen werden'));
    img.src = url;
  });
  return img;
}
/** JPEG-Bytes eines Canvas; synchron über toDataURL – toBlob blieb bei mehreren Abschnitten hängen (Headless-Chrome) */
function jpegBytes(c: HTMLCanvasElement): Uint8Array {
  const url = c.toDataURL('image/jpeg', 0.92);
  if (!url.startsWith('data:image/jpeg')) throw new Error('JPEG-Kodierung nicht verfügbar');
  const bin = atob(url.slice(url.indexOf(',') + 1));
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}

/** PDF eines Ausdrucks (Bild des Papierstreifens, Länge = Bildbreite) */
export async function paperPdf(imageUrl: string, meta: PdfMeta): Promise<Blob> {
  const img = await loadImage(imageUrl);
  const W = img.naturalWidth, Hpx = img.naturalHeight;
  const pxPerMm = Hpx / meta.paperMm;
  const full = document.createElement('canvas');
  full.width = W; full.height = Hpx;
  const fctx = full.getContext('2d', { willReadFrequently: true })!;
  fctx.drawImage(img, 0, 0);
  const data = fctx.getImageData(0, 0, W, Hpx).data;
  const ink = (x: number) => {
    let n = 0;
    for (let y = 0; y < Hpx; y += 2) {
      const i = (y * W + x) * 4;
      if (0.299 * data[i] + 0.587 * data[i + 1] + 0.114 * data[i + 2] < 110) n++;
    }
    return n;
  };
  const cuts = cutPoints(ink, W, pxPerMm);
  const images: PdfImage[] = [];
  for (let k = 0; k + 1 < cuts.length; k++) {
    const c = document.createElement('canvas');
    c.width = cuts[k + 1] - cuts[k]; c.height = Hpx;
    c.getContext('2d')!.drawImage(full, cuts[k], 0, c.width, Hpx, 0, 0, c.width, Hpx);
    images.push({ jpeg: jpegBytes(c), pxW: c.width, pxH: Hpx });
  }
  const nPages = Math.ceil(images.length / PER_PAGE);
  const pages: PdfPage[] = [];
  const stripH = meta.paperMm;
  for (let p = 0; p < nPages; p++) {
    const pg: PdfPage = { images: [], texts: [] };
    pg.texts.push({ x: MARGIN, y: MARGIN + 3, size: 10, bold: true, s: `corpuls3 SIM – ${meta.title}` });
    pg.texts.push({ x: A4.w - MARGIN, y: MARGIN + 3, size: 9, s: `${fmt(meta.at)}   Seite ${p + 1}/${nPages}`, align: 'right' });
    for (let k = 0; k < PER_PAGE; k++) {
      const i = p * PER_PAGE + k;
      if (i >= images.length) break;
      const y = MARGIN + 8 + k * (stripH + 18);
      const w = images[i].pxW / pxPerMm;
      pg.images.push({ img: i, x: MARGIN, y, w, h: stripH, frame: true });
      const from = cuts[i] / pxPerMm, to = cuts[i + 1] / pxPerMm;
      pg.texts.push({ x: MARGIN, y: y + stripH + 4, size: 7, s: `Abschnitt ${i + 1}/${images.length} · Streifen ${Math.round(from)}–${Math.round(to)} mm` });
    }
    pg.texts.push({ x: MARGIN, y: A4.h - MARGIN, size: 7, s: 'Originalgröße 1:1 – beim Drucken „Tatsächliche Größe“ (100 %) wählen, damit mm/s und mm/mV stimmen.' });
    pages.push(pg);
  }
  const bytes = buildPdf(images, pages, { title: `corpuls3 SIM – ${meta.title}`, at: meta.at });
  return new Blob([bytes], { type: 'application/pdf' });
}
