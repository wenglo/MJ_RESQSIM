/**
 * Gerätefront (Komponente A, SVG) – Bedienelemente des corpuls3 ohne Gehäuse.
 *
 * Geometrie und Farben VERMESSEN am Referenzbild der Gerätefront (Herstellergrafik, 1200 × 1200 px,
 * lokal unter reference/front/, nicht im Git). Einheit „u“ = 1 Pixel dieses Referenzbilds.
 * Maßstab: Displaybreite 861 u = 171 mm sichtbare Displaybreite (GAN Tab. A-13) → 1 u = 0,1986 mm.
 *
 * ABWEICHUNG vom Referenzbild (bewusst): Die Grafik zeigt das Display gestreckt (861 × 622 u, nicht 4:3).
 * Das Original hat 640 × 480 px auf 171 × 128 mm (4:3). Die Breite wird übernommen, die Höhe auf 4:3
 * gesetzt (645,75 u) und das Display vertikal zwischen Alarm-/Ereignistaste und Softkeys zentriert.
 *
 * Farben nach Foto des Originalgeräts. Das Außengehäuse (dunkle Schale, Griff, Drucker) wird nicht gezeichnet,
 * es kommt aus dem 3D-Druck. Standard: Frontplatte (Mulden, weißes Defi-Feld, Ziffern, Markierungen);
 * ohne `face` nur die Bedienelemente auf Schwarz.
 */
import type { ControlId } from '@resqsim/sim-core';

/** mm je Referenzpixel */
export const MM_PER_U = 171 / 861;

export const SCREEN = { x: 35, y: 262.5, w: 861, h: 645.75 };
export const WHEEL = { cx: 1081.5, cy: 598.5, knob: 103.5, rim: 105, bezel: 112, dimple: { dx: -54.5, dy: 34.5, r: 25 } };
export const SHOCK = { cx: 1043.5, cy: 443.5, r: 39.5, rim: 42.5 };
export const LEDS = { mains: { cx: 1137.5, cy: 193, r: 5.5 }, state: { cx: 1137.5, cy: 233, r: 6.5 } };
/**
 * Druckerschacht unten: Mulde mit gezahnter Abreißkante. Länge nach Fotos des Geräts Mattsee (x 266–888,
 * bis unter die rechte Displaykante; Referenzgrafik zeigte nur x 401–787). Papier 106 mm = 534 u.
 * Papier tritt unterhalb der Zähne aus; Papierbreite im Schacht 360 u (Original-Papier 106 mm, Tab. A-15 –
 * die Grafik zeigt den Schacht schmaler, Ausdruck wird auf die Schachtbreite skaliert).
 */
export const PRINTER = { x: 266, y: 1019, w: 622, h: 33, paperX: 310, paperW: 534, paperY: 1030 };
/** sichtbarer Ausschnitt ohne Außengehäuse (inkl. Druckerschacht und Platz für das austretende Papier) */
const VIEW = { x: 25, y: 176, w: 1178, h: 964 };

type Style = 'dark' | 'red' | 'power' | 'print';
type Band = 'top' | 'bottom';
type Icon = 'bell' | 'flag' | 'power' | 'back' | 'home' | 'print';
interface KeyDef { id: ControlId; x: number; y: number; w: number; h: number; style: Style; band: Band; label?: string; labelDe?: string; icon?: Icon }

/**
 * Tastenfarben nach Foto des Originalgeräts (neutral, nicht bläulich wie die Herstellergrafik):
 * Körper, Lichtkante, Kontur oben/unten, Beschriftung
 */
const STYLE: Record<Style, { body: string; band: string; edgeTop: string; edgeBot: string; text: string }> = {
  dark: { body: '#232526', band: '#3d4041', edgeTop: '#141516', edgeBot: '#0c0d0e', text: '#f4f4f4' },
  red: { body: '#c4080e', band: '#d9464b', edgeTop: '#a50509', edgeBot: '#8e0407', text: '#ffffff' },
  power: { body: '#119a3c', band: '#45b96a', edgeTop: '#0b8530', edgeBot: '#086e27', text: '#ffffff' },
  print: { body: '#c6c5c3', band: '#dddcda', edgeTop: '#a9a8a6', edgeBot: '#979694', text: '#55585a' },
};
/** Frontplatte nach Foto: gebrochenes Weiß, Mulden hinter den Tasten neutralgrau */
const FACE = { plate: '#ebebe9', recess: '#a6a5a3', strip: '#fafafa', frame: '#4a4c4d', digit: '#c0141c', mark: '#fafafa' };

const key = (id: ControlId, x: number, y: number, w: number, h: number, style: Style, band: Band, label?: string, labelDe?: string, icon?: Icon): KeyDef =>
  ({ id, x, y, w, h, style, band, label, labelDe, icon });

/** Tasten – Positionen in u, vermessen (Bounding Box inkl. Kontur) */
export const KEYS: KeyDef[] = [
  key('ALARM', 46, 208, 49, 48, 'dark', 'top', undefined, undefined, 'bell'),
  key('EVENT', 124, 208, 49, 48, 'dark', 'top', undefined, undefined, 'flag'),
  key('POWER', 1042, 214, 74, 39, 'power', 'top', undefined, undefined, 'power'),
  key('AED', 958, 291, 70, 40, 'red', 'bottom', 'AED', 'AED'),
  key('MANUAL', 1059, 291, 70, 40, 'dark', 'bottom', 'Energy', 'Manuell'),
  key('ANALYSE', 958, 361, 70, 40, 'red', 'bottom', 'Analyse', 'Analyse'),
  key('CHARGE', 1059, 361, 70, 40, 'dark', 'bottom', 'Charge', 'Laden'),
  key('MONITOR', 958, 726, 70, 40, 'dark', 'top', 'Monitor', 'Monitor'),
  key('PACER', 958, 792, 70, 40, 'dark', 'top', 'Pacer', 'Pacer'),
  key('BACK', 1080, 792, 46, 40, 'dark', 'top', undefined, undefined, 'back'),
  key('EINSATZ', 958, 858, 70, 40, 'dark', 'top', 'Browser', 'Einsatz'),
  key('HOME', 1080, 858, 46, 40, 'dark', 'top', undefined, undefined, 'home'),
  key('PRINT', 958, 968, 70, 39, 'print', 'top', undefined, undefined, 'print'),
  ...([1, 2, 3, 4, 5, 6, 7] as const).map((n) => key(`SK${n}` as ControlId, 44 + (n - 1) * 128, 930, 75, 39, 'dark', 'top')),
];

export interface FrontOptions {
  displayOnly: boolean;
  /** Frontplatte ohne Außengehäuse mitzeichnen */
  face: boolean;
  /** Tastenbeschriftung: 'de' deutsche Tastatur (Standard; ANNAHME, GAN Tab. 4-1), 'en' wie Referenzbild */
  labels: 'en' | 'de';
}

const NS = 'http://www.w3.org/2000/svg';
const FONT = '"Helvetica Neue", Helvetica, Arial, "Liberation Sans", sans-serif';

export function buildFront(svg: SVGSVGElement, o: FrontOptions) {
  const el = <K extends keyof SVGElementTagNameMap>(tag: K, attrs: Record<string, string | number>, parent: Element = svg) => {
    const e = document.createElementNS(NS, tag);
    for (const [a, v] of Object.entries(attrs)) e.setAttribute(a, String(v));
    parent.appendChild(e);
    return e;
  };
  svg.innerHTML = '';
  svg.setAttribute('preserveAspectRatio', 'xMidYMid meet');
  if (o.displayOnly) {
    const m = 6;
    svg.setAttribute('viewBox', `${SCREEN.x - m} ${SCREEN.y - m} ${SCREEN.w + 2 * m} ${SCREEN.h + 2 * m}`);
    el('rect', { x: SCREEN.x - m, y: SCREEN.y - m, width: SCREEN.w + 2 * m, height: SCREEN.h + 2 * m, rx: 4, fill: '#1a1c1e' });
    el('rect', { id: 'screenRect', x: SCREEN.x, y: SCREEN.y, width: SCREEN.w, height: SCREEN.h, fill: '#000' });
    return;
  }
  svg.setAttribute('viewBox', `${VIEW.x} ${VIEW.y} ${VIEW.w} ${VIEW.h}`);

  // ── Verläufe und Strukturen ──
  const defs = el('defs', {});
  defs.innerHTML = `
    <radialGradient id="gKnob" cx="0.64" cy="0.3" r="0.82">
      <stop offset="0" stop-color="#fdfdfd"/><stop offset="0.5" stop-color="#f6f6f6"/>
      <stop offset="0.82" stop-color="#e9e9e9"/><stop offset="0.96" stop-color="#d9d9d9"/><stop offset="1" stop-color="#c6c6c6"/>
    </radialGradient>
    <linearGradient id="gBezel" x1="0" y1="0" x2="1" y2="1">
      <stop offset="0" stop-color="#f6f6f5"/><stop offset="0.5" stop-color="#e3e3e1"/><stop offset="1" stop-color="#d8d8d6"/>
    </linearGradient>
    <linearGradient id="gDimple" x1="0.15" y1="0.1" x2="0.85" y2="0.9">
      <stop offset="0" stop-color="#c9c9c9"/><stop offset="0.35" stop-color="#dcdcdc"/><stop offset="0.75" stop-color="#ececec"/><stop offset="1" stop-color="#f4f4f4"/>
    </linearGradient>
    <linearGradient id="gShock" x1="0" y1="0" x2="0" y2="1">
      <stop offset="0" stop-color="#e2565c"/><stop offset="0.44" stop-color="#cf2a30"/>
      <stop offset="0.46" stop-color="#c8141c"/><stop offset="0.75" stop-color="#c10c14"/><stop offset="1" stop-color="#ad0710"/>
    </linearGradient>
    <radialGradient id="gLedOn" cx="0.45" cy="0.4" r="0.6">
      <stop offset="0" stop-color="#f4ffc4"/><stop offset="0.55" stop-color="#dcf798"/><stop offset="1" stop-color="#c2d68a"/>
    </radialGradient>
    <radialGradient id="gLedOff" cx="0.45" cy="0.4" r="0.6">
      <stop offset="0" stop-color="#7a797e"/><stop offset="0.7" stop-color="#5f5e63"/><stop offset="1" stop-color="#47484c"/>
    </radialGradient>
    <filter id="fGrain" x="0" y="0" width="1" height="1">
      <feTurbulence type="fractalNoise" baseFrequency="0.9" numOctaves="2" seed="3" result="n"/>
      <feColorMatrix in="n" type="matrix" values="0 0 0 0 0  0 0 0 0 0  0 0 0 0 0  0 0 0 0.07 0" result="a"/>
      <feComposite in="a" in2="SourceGraphic" operator="in" result="g"/>
      <feMerge><feMergeNode in="SourceGraphic"/><feMergeNode in="g"/></feMerge>
    </filter>
    <linearGradient id="gBay" x1="0" y1="0" x2="0" y2="1">
      <stop offset="0" stop-color="#9c9c9a"/><stop offset="0.3" stop-color="#b3b3b1"/><stop offset="1" stop-color="#c4c4c2"/>
    </linearGradient>
    <linearGradient id="gTear" x1="0" y1="0" x2="0" y2="1">
      <stop offset="0" stop-color="#eeeeee"/><stop offset="0.55" stop-color="#c9c9c9"/><stop offset="1" stop-color="#9d9d9d"/>
    </linearGradient>
    <filter id="fDimple" x="-0.2" y="-0.2" width="1.4" height="1.4">
      <feGaussianBlur stdDeviation="1.2"/>
    </filter>`;

  // ── Hintergrund: schwarz (Gehäuse aus 3D-Druck) bzw. Frontplatte ──
  el('rect', { x: VIEW.x - 2000, y: VIEW.y - 2000, width: VIEW.w + 4000, height: VIEW.h + 4000, fill: o.face ? FACE.plate : '#000' });
  if (o.face) buildFace(el);

  // ── Druckerschacht mit Abreißkante (Papier-Canvas liegt darüber, beginnt unter den Zähnen) ──
  const P = PRINTER;
  el('rect', { x: P.x, y: P.y, width: P.w, height: P.h, rx: 3, fill: 'url(#gBay)' });
  el('rect', { x: P.paperX - 4, y: P.y + 6, width: P.paperW + 8, height: 3, fill: '#2b2c2d' }); // Papierspalt
  const teeth: string[] = [`M${P.x + 2} ${P.y}`, `H${P.x + P.w - 2}`, `V${P.y + 4}`];
  const n = 24, tw = (P.w - 4) / n;
  for (let i = n; i > 0; i--) teeth.push(`L${P.x + 2 + (i - 0.5) * tw} ${P.y + 11}`, `L${P.x + 2 + (i - 1) * tw} ${P.y + 4}`);
  el('path', { d: teeth.join(' ') + ' Z', fill: 'url(#gTear)', stroke: '#8d8d8b', 'stroke-width': 0.6 });
  el('rect', { id: 'paperSlot', x: P.paperX, y: P.paperY, width: P.paperW, height: 1, fill: 'none' });

  // ── Display (Canvas liegt darüber) ──
  el('rect', { id: 'screenRect', x: SCREEN.x, y: SCREEN.y, width: SCREEN.w, height: SCREEN.h, fill: '#000' });

  // ── Tasten ──
  for (const d of KEYS) {
    const st = STYLE[d.style];
    const g = el('g', { class: 'key', 'data-control': d.id });
    el('rect', { x: d.x, y: d.y, width: d.w, height: d.h, rx: 4.5, fill: st.edgeBot }, g);
    el('rect', { x: d.x, y: d.y, width: d.w, height: d.h - 1, rx: 4.5, fill: st.edgeTop }, g);
    el('rect', { class: 'body', x: d.x + 1, y: d.y + 1, width: d.w - 2, height: d.h - 2.5, rx: 3.6, fill: st.body }, g);
    const by = d.band === 'top' ? d.y + 1.5 : d.y + d.h - 7;
    el('rect', { class: 'band', x: d.x + 2.5, y: by, width: d.w - 5, height: 4.5, rx: 2.2, fill: st.band }, g);
    const cx = d.x + d.w / 2;
    const cy = d.y + d.h / 2;
    const label = o.labels === 'de' ? d.labelDe : d.label;
    if (label) {
      const t = el('text', {
        x: cx, y: cy + 6, 'text-anchor': 'middle', fill: st.text, 'font-family': FONT,
        'font-size': label.length > 6 ? 15.6 : 16.5, 'letter-spacing': -0.1,
      }, g);
      t.textContent = label;
    }
    if (d.icon) icon(el, g, d.icon, cx, cy, st.text);
  }

  // ── Schocktaste (rund, weißer Rand, Herz mit Blitz) ──
  const sg = el('g', { class: 'key', 'data-control': 'SHOCK' });
  el('circle', { cx: SHOCK.cx, cy: SHOCK.cy, r: SHOCK.rim, fill: '#fbfdfd' }, sg);
  el('circle', { cx: SHOCK.cx, cy: SHOCK.cy, r: SHOCK.r, fill: '#9a0610' }, sg);
  el('circle', { class: 'body', cx: SHOCK.cx, cy: SHOCK.cy, r: SHOCK.r - 1.3, fill: 'url(#gShock)' }, sg);
  // Herz mit Blitz nach Originalsymbol (Gebrauchsanweisung): breites weißes Herz, roter Zickzack-Blitz von rechts oben nach links unten.
  // Koordinaten in Einheiten des Originals (Scheibenradius 82), skaliert auf den Tastenradius.
  const hx = SHOCK.cx, hy = SHOCK.cy, k = (SHOCK.r - 1.3) / 82;
  const hp = (x: number, y: number) => `${hx + x * k} ${hy + y * k}`;
  el('path', {
    d: `M${hp(0, 63)} C${hp(-20, 45)} ${hp(-52, 20)} ${hp(-52, -12)} C${hp(-52, -32)} ${hp(-40, -43)} ${hp(-27, -43)}
        C${hp(-14, -43)} ${hp(-4, -36)} ${hp(0, -27)} C${hp(4, -36)} ${hp(14, -43)} ${hp(27, -43)}
        C${hp(40, -43)} ${hp(52, -32)} ${hp(52, -12)} C${hp(52, 20)} ${hp(20, 45)} ${hp(0, 63)} Z`,
    fill: '#ffffff',
  }, sg);
  const bolt: [number, number][] = [[9, -29], [28, -29], [11, 5], [24, 5], [-23, 47], [-9, 15], [-22, 15]];
  el('path', { d: bolt.map(([x, y], i) => `${i ? 'L' : 'M'}${hp(x, y)}`).join(' ') + ' Z', fill: '#e2231a' }, sg);

  // ── Dreh-/Drückrad mit Alarmleuchte (Lichtring) ──
  const W = WHEEL;
  const wg = el('g', { class: 'key wheel', 'data-control': 'ENC', id: 'wheel' });
  el('circle', { id: 'wheelRing', cx: W.cx, cy: W.cy, r: W.bezel, fill: 'url(#gBezel)' }, wg);
  el('circle', { cx: W.cx, cy: W.cy, r: W.bezel - 0.8, fill: 'none', stroke: '#f0feff', 'stroke-width': 1.2, 'stroke-dasharray': '120 900', transform: `rotate(-40 ${W.cx} ${W.cy})`, opacity: 0.9 }, wg);
  el('circle', { cx: W.cx, cy: W.cy, r: W.bezel, fill: 'none', stroke: '#9e9d9b', 'stroke-width': 1.2 }, wg);
  el('circle', { cx: W.cx, cy: W.cy, r: W.rim + 0.5, fill: '#9c9c9a' }, wg);
  el('circle', { cx: W.cx, cy: W.cy, r: W.rim - 0.6, fill: '#c4c4c2' }, wg);
  el('circle', { class: 'body', cx: W.cx, cy: W.cy, r: W.knob, fill: 'url(#gKnob)', filter: 'url(#fGrain)' }, wg);
  const dg = el('g', { id: 'wheelDot' }, wg);
  const dx = W.cx + W.dimple.dx, dy = W.cy + W.dimple.dy;
  el('circle', { cx: dx + 1.5, cy: dy + 1.5, r: W.dimple.r + 0.5, fill: '#ffffff', opacity: 0.9, filter: 'url(#fDimple)' }, dg);
  el('circle', { cx: dx, cy: dy, r: W.dimple.r, fill: 'url(#gDimple)' }, dg);
  el('circle', { cx: dx + 2.2, cy: dy + 2.2, r: W.dimple.r - 3.5, fill: '#e6e6e6', opacity: 0.8, filter: 'url(#fDimple)' }, dg);
  // Alarmleuchte: das ganze Drehrad leuchtet in der Alarmfarbe. „multiply“ färbt den weißen Knopf ein und lässt
  // Schattierung und Mulde sichtbar.
  el('circle', { id: 'wheelGlow', cx: W.cx, cy: W.cy, r: W.bezel, fill: 'none', 'pointer-events': 'none', style: 'mix-blend-mode:multiply' }, wg);

  // ── LEDs: Netz/Ladestand (am Steckersymbol) und Betriebszustand (neben Ein/Aus) ──
  for (const [id, l] of [['ledPower', LEDS.mains], ['ledState', LEDS.state]] as const) {
    el('circle', { cx: l.cx, cy: l.cy, r: l.r + 1.4, fill: '#8c9093', opacity: 0.6 });
    el('circle', { id, cx: l.cx, cy: l.cy, r: l.r, fill: 'url(#gLedOff)' });
  }
}

/** Frontplatte ohne Außengehäuse (Farben/Flächen vermessen) */
function buildFace(el: (tag: 'rect' | 'text' | 'path', a: Record<string, string | number>, p?: Element) => Element) {
  const recess = FACE.recess;
  el('rect', { x: 19, y: 241, width: 207, height: 701, rx: 8, fill: recess });
  el('rect', { x: 19, y: 632, width: 892, height: 310, rx: 8, fill: recess });
  el('rect', { x: 932, y: 259, width: 223, height: 683, rx: 8, fill: recess });
  el('rect', { x: 932, y: 570, width: 46, height: 60, fill: FACE.plate }); // Steg links vom Drehrad
  el('rect', { x: SCREEN.x - 2, y: SCREEN.y - 2, width: SCREEN.w + 4, height: SCREEN.h + 4, fill: FACE.frame });
  // Schriftzug „corpuls³“ über der rechten Displaykante (Foto Mattsee 2026-12)
  const brand = el('text', { x: SCREEN.x + SCREEN.w - 4, y: SCREEN.y - 11, 'text-anchor': 'end', fill: '#34373a', 'font-family': FONT, 'font-weight': 700, 'font-size': 30, 'letter-spacing': 0.3 });
  brand.innerHTML = 'corpuls<tspan dy="-11" font-size="17">3</tspan>';
  el('rect', { x: 1001, y: 267, width: 85, height: 190, rx: 11, fill: FACE.strip }); // weißes Defi-Feld
  for (const [n, y] of [['1', 319], ['2', 389]] as const) {
    const t = el('text', { x: 1043.5, y, 'text-anchor': 'middle', fill: FACE.digit, 'font-family': FONT, 'font-weight': 700, 'font-size': 23 });
    t.textContent = n;
  }
  // Softkey-Markierungen
  for (let i = 0; i < 7; i++) el('rect', { x: 79 + i * 128, y: SCREEN.y + SCREEN.h + 4, width: 6, height: 11, rx: 1.5, fill: FACE.mark });
  // Netzstecker-Symbol neben der Netz-LED
  el('path', { d: 'M1067 189 h6 v-3.5 h4 a6.5 6.5 0 0 1 6.5 6.5 h7 v2 h-7 a6.5 6.5 0 0 1 -6.5 6.5 h-4 v-3.5 h-6 v-2 h6 v-4 h-6 z', fill: '#101214' });
}

type ElFn = (tag: 'path' | 'circle' | 'rect', a: Record<string, string | number>, p?: Element) => Element;
function icon(el: ElFn, g: Element, kind: Icon, cx: number, cy: number, W: string) {
  const S = { fill: 'none', stroke: W, 'stroke-linecap': 'round', 'stroke-linejoin': 'round' };
  switch (kind) {
    case 'bell': // 16 × 17 u
      el('path', { d: `M${cx - 8} ${cy + 6} C${cx - 5.5} ${cy + 4} ${cx - 5.5} ${cy + 1} ${cx - 5.5} ${cy - 2} C${cx - 5.5} ${cy - 6.5} ${cx - 3.5} ${cy - 8.5} ${cx} ${cy - 8.5} C${cx + 3.5} ${cy - 8.5} ${cx + 5.5} ${cy - 6.5} ${cx + 5.5} ${cy - 2} C${cx + 5.5} ${cy + 1} ${cx + 5.5} ${cy + 4} ${cx + 8} ${cy + 6} Z`, fill: W }, g);
      el('circle', { cx, cy: cy - 9.3, r: 1.4, fill: W }, g);
      el('path', { d: `M${cx - 2} ${cy + 6.5} A2 2 0 0 0 ${cx + 2} ${cy + 6.5} Z`, fill: W }, g);
      return;
    case 'flag': // Fahne, Stab schräg
      el('path', { ...S, d: `M${cx - 7.5} ${cy + 8} L${cx - 0.5} ${cy - 7}`, 'stroke-width': 2.6 }, g);
      el('path', { d: `M${cx - 1.5} ${cy - 8.5} C${cx + 2} ${cy - 6} ${cx + 4.5} ${cy - 4.2} ${cx + 8.5} ${cy - 5.2} L${cx + 5} ${cy + 2.8} C${cx + 2} ${cy + 3} ${cx} ${cy + 1.2} ${cx - 2.5} ${cy - 0.2} Z`, fill: W }, g);
      return;
    case 'power': {
      const r = 9.7, a = (40 * Math.PI) / 180;
      const x1 = cx - r * Math.sin(a), x2 = cx + r * Math.sin(a), y = cy + 0.5 - r * Math.cos(a);
      el('path', { ...S, d: `M${x1} ${y} A${r} ${r} 0 1 0 ${x2} ${y}`, 'stroke-width': 3.6 }, g);
      el('path', { ...S, d: `M${cx} ${cy - 11} V${cy - 0.5}`, 'stroke-width': 3.6 }, g);
      return;
    }
    case 'back':
      el('path', { ...S, d: `M${cx - 3} ${cy - 8} H${cx + 5.5} A6.5 6.5 0 0 1 ${cx + 5.5} ${cy + 5} H${cx - 10.5}`, 'stroke-width': 2.1 }, g);
      el('path', { ...S, d: `M${cx - 5.5} ${cy} L${cx - 10.5} ${cy + 5} L${cx - 5.5} ${cy + 10}`, 'stroke-width': 2.1 }, g);
      return;
    case 'home':
      el('path', { d: `M${cx} ${cy - 10} L${cx + 11} ${cy + 0.5} H${cx + 7.8} V${cy + 9.5} H${cx + 2.6} V${cy + 3.5} H${cx - 2.6} V${cy + 9.5} H${cx - 7.8} V${cy + 0.5} H${cx - 11} Z`, fill: W }, g);
      return;
    case 'print':
      el('path', { d: `M${cx - 6.5} ${cy - 10.5} H${cx + 3} L${cx + 7} ${cy - 6.5} V${cy - 3} H${cx - 6.5} Z`, fill: W }, g);
      el('path', { d: `M${cx + 3} ${cy - 10.5} V${cy - 6.5} H${cx + 7}`, fill: 'none', stroke: STYLE.print.body, 'stroke-width': 0.9 }, g);
      el('rect', { x: cx - 12.5, y: cy - 3.5, width: 25, height: 10, rx: 2.5, fill: W }, g);
      el('rect', { x: cx - 7.5, y: cy + 3.5, width: 15, height: 7, rx: 0.8, fill: W }, g);
      el('rect', { x: cx - 6.5, y: cy + 3, width: 13, height: 1.4, fill: STYLE.print.body }, g);
      return;
  }
}

/** Drehrad-Stellung (Mulde dreht mit) */
export function setWheelAngle(svg: SVGSVGElement, deg: number) {
  svg.querySelector('#wheelDot')?.setAttribute('transform', `rotate(${deg} ${WHEEL.cx} ${WHEEL.cy})`);
}

/** LEDs: Farbe oder null = aus; Drehrad-Lichtring: Alarmfarbe oder null */
export function setLights(svg: SVGSVGElement, l: { mains: string | null; state: string | null; wheel: string | null }) {
  const led = (id: string, c: string | null) => {
    const e = svg.querySelector(`#${id}`);
    if (!e) return;
    const v = c === null ? 'url(#gLedOff)' : c === 'green' ? 'url(#gLedOn)' : c;
    if (e.getAttribute('fill') !== v) e.setAttribute('fill', v);
  };
  led('ledPower', l.mains);
  led('ledState', l.state);
  const ring = svg.querySelector('#wheelRing');
  const v = l.wheel ?? 'url(#gBezel)';
  if (ring && ring.getAttribute('fill') !== v) ring.setAttribute('fill', v);
  const glow = svg.querySelector('#wheelGlow');
  const g = l.wheel ?? 'none';
  if (glow && glow.getAttribute('fill') !== g) glow.setAttribute('fill', g);
}

/** Maße aller Bedienelemente in mm, bezogen auf die linke obere Ecke des sichtbaren Displays (für die Gehäusekonstruktion). */
export function frontGeometryMm() {
  const mm = (v: number) => Math.round(v * MM_PER_U * 100) / 100;
  const X = (x: number) => mm(x - SCREEN.x);
  const Y = (y: number) => mm(y - SCREEN.y);
  return {
    note: 'Ursprung = linke obere Ecke des sichtbaren Displays; x nach rechts, y nach unten; Werte in mm. Abgeleitet aus Herstellergrafik, am Original nicht vermessen.',
    mmPerUnit: MM_PER_U,
    screen: { x: 0, y: 0, w: mm(SCREEN.w), h: mm(SCREEN.h) },
    keys: KEYS.map((k) => ({ id: k.id, x: X(k.x), y: Y(k.y), w: mm(k.w), h: mm(k.h) })),
    round: [
      { id: 'SHOCK', cx: X(SHOCK.cx), cy: Y(SHOCK.cy), r: mm(SHOCK.rim) },
      { id: 'ENC', cx: X(WHEEL.cx), cy: Y(WHEEL.cy), r: mm(WHEEL.bezel), knobR: mm(WHEEL.knob) },
      { id: 'LED_MAINS', cx: X(LEDS.mains.cx), cy: Y(LEDS.mains.cy), r: mm(LEDS.mains.r) },
      { id: 'LED_STATE', cx: X(LEDS.state.cx), cy: Y(LEDS.state.cy), r: mm(LEDS.state.r) },
    ],
  };
}
