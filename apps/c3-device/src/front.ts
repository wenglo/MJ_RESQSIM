/**
 * Gerätefront Variante 1 (Komponente A, SVG). Koordinaten in mm.
 *
 * ⚠ Positionen GESCHÄTZT aus GAN V4.3 Bild 4-1 (S. 36), nicht vermessen (OPEN_QUESTIONS R-06).
 * Displayausschnitt 171 × 128 mm laut Tab. A-13. Gehäusemaße 305 × 295 mm laut Tab. A-8.
 */
import type { ControlId } from '@resqsim/sim-core';

export const FRONT_MM = { w: 305, h: 295 };
export const DISPLAY_MM = { x: 47, y: 66, w: 171, h: 128 };
export const WHEEL = { cx: 261, cy: 131, r: 18 };

interface KeyDef { id: ControlId; x: number; y: number; w: number; h: number; label: string; fill: string; text?: string }

const k = (id: ControlId, x: number, y: number, label: string, fill = '#3a3d40', w = 15, h = 10, text = '#fff'): KeyDef => ({ id, x, y, w, h, label, fill, text });

export const KEYS: KeyDef[] = [
  k('ALARM', 48, 52, '🔔', '#3a3d40', 11, 10),
  k('EVENT', 63, 52, '⚑', '#3a3d40', 11, 10),
  k('POWER', 246, 43, '⏻', '#2e8b3a', 17, 12),
  k('AED', 228, 68, 'AED', '#c8202a'),
  k('MANUAL', 250, 68, 'Manuell', '#5b5f63'),
  k('ANALYSE', 228, 81, 'Analyse', '#c8202a'),
  k('CHARGE', 250, 81, 'Laden', '#5b5f63'),
  k('MONITOR', 229, 156, 'Monitor', '#3a3d40', 16, 10),
  k('PACER', 229, 169, 'Pacer', '#3a3d40', 16, 10),
  k('EINSATZ', 229, 182, 'Einsatz', '#3a3d40', 16, 10),
  k('BACK', 255, 169, '↩', '#3a3d40', 12, 10),
  k('HOME', 255, 182, '⌂', '#3a3d40', 12, 10),
  k('PRINT', 227, 222, '🖶', '#3a3d40', 16, 10),
  ...(['SK1', 'SK2', 'SK3', 'SK4', 'SK5', 'SK6', 'SK7'] as ControlId[]).map((id, i) => k(id, 52 + i * 23.5, 200, '', '#3a3d40', 18, 8)),
];

export function buildFront(svg: SVGSVGElement, displayOnly: boolean) {
  const ns = 'http://www.w3.org/2000/svg';
  const el = <K extends keyof SVGElementTagNameMap>(tag: K, attrs: Record<string, string | number>, parent: Element = svg) => {
    const e = document.createElementNS(ns, tag);
    for (const [a, v] of Object.entries(attrs)) e.setAttribute(a, String(v));
    parent.appendChild(e);
    return e;
  };
  svg.innerHTML = '';
  if (displayOnly) {
    svg.setAttribute('viewBox', `0 0 ${DISPLAY_MM.w + 8} ${DISPLAY_MM.h + 8}`);
    el('rect', { x: 0, y: 0, width: DISPLAY_MM.w + 8, height: DISPLAY_MM.h + 8, rx: 3, fill: '#1a1c1e' });
    return;
  }
  svg.setAttribute('viewBox', `0 0 ${FRONT_MM.w} ${FRONT_MM.h}`);
  el('rect', { x: 0, y: 0, width: FRONT_MM.w, height: FRONT_MM.h, rx: 22, fill: '#1f2224' });
  el('rect', { x: 8, y: 30, width: FRONT_MM.w - 16, height: FRONT_MM.h - 50, rx: 10, fill: '#4a4e52' });
  el('rect', { x: 95, y: 6, width: 115, height: 22, rx: 8, fill: '#1f2224', stroke: '#3a3d40' }); // Griff
  el('rect', { x: DISPLAY_MM.x - 3, y: DISPLAY_MM.y - 3, width: DISPLAY_MM.w + 6, height: DISPLAY_MM.h + 6, fill: '#111' });
  el('rect', { x: 220, y: 62, width: 50, height: 56, rx: 2, fill: '#2a2d30' }); // Defi-Feld
  el('rect', { x: 222, y: 150, width: 52, height: 46, rx: 2, fill: '#2a2d30' });
  el('rect', { x: 95, y: 262, width: 115, height: 14, rx: 2, fill: '#2a2d30' }); // Drucker
  const note = el('text', { x: 14, y: 290, 'font-size': 5, fill: '#f0b04a' });
  note.textContent = 'SIMULATION · Front-Layout geschätzt nach GAN Bild 4-1 – nicht vermessen';

  for (const d of KEYS) {
    const g = el('g', { class: 'key', 'data-control': d.id });
    el('rect', { x: d.x, y: d.y, width: d.w, height: d.h, rx: 1.5, fill: d.fill, stroke: '#111', 'stroke-width': 0.4 }, g);
    if (d.label) {
      const t = el('text', { x: d.x + d.w / 2, y: d.y + d.h / 2 + 1.6, 'font-size': d.label.length > 4 ? 3.3 : 4.5, fill: d.text ?? '#fff', 'text-anchor': 'middle' }, g);
      t.textContent = d.label;
    }
  }
  // Schocktaste (rund)
  const sg = el('g', { class: 'key', 'data-control': 'SHOCK' });
  el('circle', { cx: 245, cy: 105, r: 8, fill: '#c8202a', stroke: '#111', 'stroke-width': 0.5 }, sg);
  const st = el('text', { x: 245, y: 107.5, 'font-size': 7, fill: '#fff', 'text-anchor': 'middle' }, sg);
  st.textContent = '⚡';
  // Dreh-/Drückrad mit Alarmleuchte
  const wg = el('g', { class: 'key', 'data-control': 'ENC', id: 'wheel' });
  el('circle', { cx: WHEEL.cx, cy: WHEEL.cy, r: WHEEL.r + 2, fill: '#222', id: 'wheelRing' }, wg);
  el('circle', { cx: WHEEL.cx, cy: WHEEL.cy, r: WHEEL.r, fill: '#c9cbcd', stroke: '#888', 'stroke-width': 0.6 }, wg);
  el('circle', { cx: WHEEL.cx + 8, cy: WHEEL.cy + 8, r: 3, fill: '#9a9c9e', id: 'wheelDot' }, wg);
  // LEDs
  el('circle', { cx: 268, cy: 46, r: 1.5, fill: '#2bd14a', id: 'ledPower' });
  el('circle', { cx: 268, cy: 51, r: 1.5, fill: '#333', id: 'ledState' });
}

/** Lage des Displays in Bildschirmpixeln relativ zum Wrapper. */
export function displayRect(svg: SVGSVGElement, displayOnly: boolean) {
  const r = svg.getBoundingClientRect();
  const vb = svg.viewBox.baseVal;
  const s = r.width / vb.width;
  const d = displayOnly ? { x: 4, y: 4 } : DISPLAY_MM;
  return { left: d.x * s, top: d.y * s, width: DISPLAY_MM.w * s, height: DISPLAY_MM.h * s };
}
