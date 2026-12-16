import { describe, expect, it } from 'vitest';
import { buildPdf, cutPoints } from '../src/instructor/pdf';

const text = (b: Uint8Array) => Array.from(b, (c) => String.fromCharCode(c)).join('');

describe('PDF der Ausdrucke (Instruktor-Download)', () => {
  it('gültiger Aufbau: Seiten, Bilder, xref-Offsets zeigen auf die Objekte', () => {
    const jpeg = Uint8Array.from([0xff, 0xd8, 0xff, 0xd9]);
    const pdf = buildPdf([{ jpeg, pxW: 10, pxH: 6 }, { jpeg, pxW: 8, pxH: 6 }], [
      { images: [{ img: 0, x: 10, y: 18, w: 190, h: 106, frame: true }], texts: [{ x: 10, y: 13, size: 10, s: 'Ruhe-EKG (1) – Größe „1:1“', bold: true }] },
      { images: [{ img: 1, x: 10, y: 18, w: 150, h: 106 }], texts: [{ x: 200, y: 13, size: 9, s: 'Seite 2/2', align: 'right' }] },
    ], { title: 'corpuls3 SIM – Ruhe-EKG 1', at: new Date(2026, 11, 10, 13, 24, 25) });
    const s = text(pdf);
    expect(s.startsWith('%PDF-1.4')).toBe(true);
    expect(s.trimEnd().endsWith('%%EOF')).toBe(true);
    expect(s).toContain('/Type /Pages /Count 2');
    expect(s).toContain('/MediaBox [0 0 595.28 841.89]'); // A4
    expect(s.match(/\/Subtype \/Image/g)?.length).toBe(2);
    // Text in WinAnsi: „–“ = 0x96, „ö“ = 0xF6, „„“ = 0x84, Klammern maskiert
    expect(s).toContain('(Ruhe-EKG \\(1\\) \x96 Gr\xf6\xdfe \x841:1\x93)');
    // xref: jeder Eintrag zeigt auf „n 0 obj“
    const xref = Number(/startxref\n(\d+)/.exec(s)![1]);
    const entries = s.slice(xref).split('\n').slice(3).filter((l) => / n $/.test(l));
    entries.forEach((l, i) => expect(s.slice(Number(l.slice(0, 10)), Number(l.slice(0, 10)) + 10)).toMatch(new RegExp(`^${i + 1} 0 obj`)));
    expect(entries.length).toBe(5 + 2 + 2 * 2);
  });
  it('medizinische Zeichen ohne WinAnsi-Platz werden lesbar ersetzt (kein „?“): SpO₂, etCO₂, Pfeile, ≥/≤', () => {
    const pdf = buildPdf([], [{ images: [], texts: [{ x: 10, y: 13, size: 10, s: 'SpO₂ 94–98 % · etCO₂ ≥ 35 → Phase 2 ≤ 3 min ✓ −5 ≈ 1' }] }], { title: 'Übungsprotokoll · SpO₂', at: new Date(2026, 11, 11) });
    const s = text(pdf);
    expect(s).toContain('(SpO2 94\x9698 % \xb7 etCO2 >= 35 -> Phase 2 <= 3 min x -5 ~ 1)'.replace(/\\x([0-9a-f]{2})/g, (_, h) => String.fromCharCode(parseInt(h, 16))));
    expect(s).not.toMatch(/SpO\?|etCO\?/);
  });
  it('Windows-1252-Zeichen 0x80–0x9F (‹ › ‰ ™ Œ) werden kodiert, nicht zu „?“', () => {
    const s = text(buildPdf([], [{ images: [], texts: [{ x: 10, y: 13, size: 10, s: '‹Zurück› 5 ‰ corpuls™ Œ' }] }], { title: 't', at: new Date(2026, 11, 11) }));
    expect(s).toContain('(\x8bZur\xfcck\x9b 5 \x89 corpuls\x99 \x8c)'.replace(/\\x([0-9a-f]{2})/g, (_, h) => String.fromCharCode(parseInt(h, 16))));
  });
  it('Streifen wird bevorzugt an Lücken ohne Druckbild geteilt, höchstens 190 mm je Abschnitt', () => {
    const pxPerMm = 6, len = 500 * pxPerMm;
    // überall Druck außer einer Lücke bei 170 mm
    const ink = (x: number) => (Math.abs(x - 170 * pxPerMm) < 3 ? 0 : 5);
    const cuts = cutPoints(ink, len, pxPerMm);
    expect(cuts[0]).toBe(0);
    expect(cuts[1]).toBe(170 * pxPerMm + 2);
    expect(cuts[cuts.length - 1]).toBe(len);
    for (let i = 1; i < cuts.length; i++) expect(cuts[i] - cuts[i - 1]).toBeLessThanOrEqual(190 * pxPerMm);
  });
  it('ungültiger Maßstab: ein Abschnitt statt Endlosschleife', () => {
    for (const pxPerMm of [-1, 0, NaN, -Infinity]) expect(cutPoints(() => 1, 3000, pxPerMm)).toEqual([0, 3000]);
  });
});
