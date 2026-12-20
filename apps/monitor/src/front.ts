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
import logoUrl from './assets/corpuls-logo.webp';
import wordmarkUrl from './assets/corpuls-wordmark.webp';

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
 * Lage nach frontalem Herstellerfoto (corpuls-3-a-rd-03): Schacht ganz unten (x 226–892), darüber das corpuls-Logo
 * links der Drucken-Taste, beide auf einer Höhe.
 */
export const PRINTER = { x: 226, y: 1080, w: 666, h: 33, paperX: 292, paperW: 534, paperY: 1091 };
/** corpuls-Logo über dem Druckerschacht (Frontfoto; Seitenverhältnis der Vorlage 3840 × 817) */
export const LOGO = { w: 215, h: 215 * 817 / 3840, cx: 560, cy: 1037 }; // dicht unter den Softkeys (Rückmeldung)
/** sichtbarer Ausschnitt ohne Außengehäuse (inkl. Druckerschacht und Platz für das austretende Papier) */
const VIEW = { x: 25, y: 176, w: 1178, h: 985 }; // unten Platz für das austretende Papier
/**
 * Breite Anordnung für Tablets im Querformat (iPad ≈ 1,44 : 1; die Front oben ist 1,2 : 1 und ließe links und rechts
 * Platz frei): ohne corpuls-Logo, flacher Druckerschacht dicht unter den Softkeys, Drucken-Taste in derselben Zeile,
 * knapper Rand oben. Abweichung vom Original zugunsten der Größe (Rückmeldung iPad-Test 18.12.2026).
 */
export const WIDE = {
  view: { x: 25, y: 182, w: 1178, h: 848 },
  printer: { x: 226, y: 978, w: 666, h: 22, paperX: 292, paperW: 534, paperY: 989 },
  printKeyY: 978,
};
/** Seitenverhältnis (Breite : Höhe) der normalen und der breiten Anordnung */
export const FRONT_ASPECT = { full: VIEW.w / VIEW.h, wide: WIDE.view.w / WIDE.view.h };
/** Geometrie der Front je nach Anordnung */
export function frontLayout(wide: boolean) {
  return wide
    ? { view: WIDE.view, printer: WIDE.printer, logo: false, keys: KEYS.map((k) => (k.id === 'PRINT' ? { ...k, y: WIDE.printKeyY } : k)) }
    : { view: VIEW, printer: PRINTER, logo: true, keys: KEYS };
}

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
  print: { body: '#c6c5c3', band: '#dddcda', edgeTop: '#a9a8a6', edgeBot: '#979694', text: '#ffffff' }, // Symbol weiß (Tastenbild)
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
  key('PRINT', 958, 1018, 70, 39, 'print', 'top', undefined, undefined, 'print'), // unter dem Tastenfeld, auf Höhe des Logos (Frontfoto)
  ...([1, 2, 3, 4, 5, 6, 7] as const).map((n) => key(`SK${n}` as ControlId, 44 + (n - 1) * 128, 930, 75, 39, 'dark', 'top')),
];

export interface FrontOptions {
  displayOnly: boolean;
  /** Frontplatte ohne Außengehäuse mitzeichnen */
  face: boolean;
  /** Tastenbeschriftung: 'de' deutsche Tastatur (Standard; ANNAHME, GAN Tab. 4-1), 'en' wie Referenzbild */
  labels: 'en' | 'de';
  /** breite Anordnung für Tablets quer (siehe WIDE) */
  wide?: boolean;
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
  const L = frontLayout(!!o.wide);
  svg.setAttribute('viewBox', `${L.view.x} ${L.view.y} ${L.view.w} ${L.view.h}`);

  // ── Verläufe und Strukturen ──
  const defs = el('defs', {});
  defs.innerHTML = `
    <!-- Drehrad nach oben gewölbt (Kuppel): Licht von oben links, zum Rand hin abfallend, unten dunkler -->
    <radialGradient id="gKnob" cx="0.5" cy="0.5" r="0.5" fx="0.4" fy="0.3">
      <stop offset="0" stop-color="#ffffff"/><stop offset="0.35" stop-color="#f8f8f8"/><stop offset="0.65" stop-color="#ebebeb"/>
      <stop offset="0.85" stop-color="#d6d6d6"/><stop offset="0.96" stop-color="#bebebe"/><stop offset="1" stop-color="#a9a9a9"/>
    </radialGradient>
    <linearGradient id="gKnobShade" x1="0" y1="0" x2="0.35" y2="1">
      <stop offset="0" stop-color="#000" stop-opacity="0"/><stop offset="0.55" stop-color="#000" stop-opacity="0"/>
      <stop offset="1" stop-color="#000" stop-opacity="0.16"/>
    </linearGradient>
    <radialGradient id="gKnobGloss" cx="0.5" cy="0.5" r="0.5">
      <stop offset="0" stop-color="#fff" stop-opacity="0.95"/><stop offset="0.6" stop-color="#fff" stop-opacity="0.35"/><stop offset="1" stop-color="#fff" stop-opacity="0"/>
    </radialGradient>
    <filter id="fWheelShadow" x="-0.3" y="-0.3" width="1.6" height="1.6">
      <feDropShadow dx="0" dy="5" stdDeviation="5" flood-color="#000" flood-opacity="0.35"/>
    </filter>
    <filter id="fKnobLift" x="-0.2" y="-0.2" width="1.4" height="1.4">
      <feDropShadow dx="0" dy="2.5" stdDeviation="2.2" flood-color="#000" flood-opacity="0.38"/>
    </filter>
    <linearGradient id="gBezel" x1="0" y1="0" x2="1" y2="1">
      <stop offset="0" stop-color="#f6f6f5"/><stop offset="0.5" stop-color="#e3e3e1"/><stop offset="1" stop-color="#d8d8d6"/>
    </linearGradient>
    <linearGradient id="gDimple" x1="0.5" y1="0" x2="0.5" y2="1">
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
  if (o.face) {
    buildFace(el);
    if (L.logo) el('image', { href: logoUrl, x: LOGO.cx - LOGO.w / 2, y: LOGO.cy - LOGO.h / 2, width: LOGO.w, height: LOGO.h, preserveAspectRatio: 'xMidYMid meet', 'pointer-events': 'none' });
  }

  // ── Druckerschacht mit Abreißkante (Papier-Canvas liegt darüber, beginnt unter den Zähnen) ──
  const P = L.printer;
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
  for (const d of L.keys) {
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
  el('circle', { id: 'wheelRing', cx: W.cx, cy: W.cy, r: W.bezel, fill: 'url(#gBezel)', filter: 'url(#fWheelShadow)' }, wg);
  el('circle', { cx: W.cx, cy: W.cy, r: W.bezel - 0.8, fill: 'none', stroke: '#f0feff', 'stroke-width': 1.2, 'stroke-dasharray': '120 900', transform: `rotate(-40 ${W.cx} ${W.cy})`, opacity: 0.9 }, wg);
  el('circle', { cx: W.cx, cy: W.cy, r: W.bezel, fill: 'none', stroke: '#9e9d9b', 'stroke-width': 1.2 }, wg);
  el('circle', { cx: W.cx, cy: W.cy, r: W.rim + 0.5, fill: '#9c9c9a' }, wg);
  el('circle', { cx: W.cx, cy: W.cy, r: W.rim - 0.6, fill: '#c4c4c2' }, wg);
  // Knopf hebt sich aus dem Ring (Schlagschatten in den Spalt), Kuppel mit Randabfall, Schatten unten, Glanzlicht oben
  el('circle', { cx: W.cx, cy: W.cy, r: W.knob, fill: '#d0d0d0', filter: 'url(#fKnobLift)' }, wg);
  el('circle', { class: 'body', cx: W.cx, cy: W.cy, r: W.knob, fill: 'url(#gKnob)', filter: 'url(#fGrain)' }, wg);
  el('circle', { cx: W.cx, cy: W.cy, r: W.knob, fill: 'url(#gKnobShade)', 'pointer-events': 'none' }, wg);
  el('circle', { cx: W.cx, cy: W.cy, r: W.knob - 0.6, fill: 'none', stroke: '#ffffff', 'stroke-width': 1.4, 'stroke-dasharray': `${W.knob * 2.2} ${W.knob * 10}`, transform: `rotate(-150 ${W.cx} ${W.cy})`, opacity: 0.5, 'pointer-events': 'none' }, wg); // Lichtkante oben
  el('circle', { cx: W.cx, cy: W.cy, r: W.knob, fill: 'none', stroke: '#9a9a98', 'stroke-width': 0.9, 'pointer-events': 'none' }, wg);
  // Mulde dreht mit; ihre Schattierung (Licht von oben) bleibt stehen → innere Gruppe wird gegengedreht
  const dg = el('g', { id: 'wheelDot' }, wg);
  const dx = W.cx + W.dimple.dx, dy = W.cy + W.dimple.dy;
  const ds = el('g', { id: 'wheelDotShade' }, dg);
  el('circle', { cx: dx, cy: dy + 1.6, r: W.dimple.r + 0.8, fill: '#ffffff', opacity: 0.95, filter: 'url(#fDimple)' }, ds); // helle Unterkante
  el('circle', { cx: dx, cy: dy, r: W.dimple.r, fill: 'url(#gDimple)' }, ds);
  el('circle', { cx: dx, cy: dy + 2.4, r: W.dimple.r - 3.5, fill: '#e9e9e9', opacity: 0.85, filter: 'url(#fDimple)' }, ds);
  el('ellipse', { cx: W.cx - W.knob * 0.12, cy: W.cy - W.knob * 0.5, rx: W.knob * 0.5, ry: W.knob * 0.26, fill: 'url(#gKnobGloss)', 'pointer-events': 'none' }, wg); // Glanzlicht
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
function buildFace(el: (tag: 'rect' | 'text' | 'path' | 'image', a: Record<string, string | number>, p?: Element) => Element) {
  const recess = FACE.recess;
  el('rect', { x: 19, y: 241, width: 207, height: 701, rx: 8, fill: recess });
  el('rect', { x: 19, y: 632, width: 892, height: 310, rx: 8, fill: recess });
  el('rect', { x: 932, y: 259, width: 223, height: 683, rx: 8, fill: recess });
  el('rect', { x: 932, y: 570, width: 46, height: 60, fill: FACE.plate }); // Steg links vom Drehrad
  el('rect', { x: SCREEN.x - 2, y: SCREEN.y - 2, width: SCREEN.w + 4, height: SCREEN.h + 4, fill: FACE.frame });
  // Schriftzug „corpuls³“ über der rechten Displaykante: Wortmarke aus dem Herstellerlogo (Freigabe Hersteller),
  // Lage und Größe vermessen am frontalen Foto corpuls-3-a-rd-03 (Oberlänge l bis Unterlänge p: y 229–254 u)
  const BRAND = { x: 794, y: 229, w: 93.5, h: 93.5 * 351 / 1318 };
  el('image', { href: wordmarkUrl, x: BRAND.x, y: BRAND.y, width: BRAND.w, height: BRAND.h, preserveAspectRatio: 'xMidYMid meet', 'pointer-events': 'none' });
  // hochgestellte 3: kräftig wie die Wortmarke, Oberkante über der Oberlänge des „l“ (Foto: y 226–237 u)
  const three = el('text', { x: BRAND.x + BRAND.w + 1.5, y: 237.5, fill: '#2b2e31', 'font-family': FONT, 'font-weight': 900, 'font-size': 15 });
  three.textContent = '3';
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
    case 'bell': {
      // Glocke mit flacher, gerundeter Kuppe, leicht ausgestellter Krempe und Klöppel (Tastenbild Alarmtaste,
      // 66 px Tastenkörper → u)
      const k = 0.74, p = (x: number, y: number) => `${cx + (x - 38) * k} ${cy + (y - 36.5) * k}`;
      el('path', { d: `M${p(23, 53.5)} L${p(23.5, 51.5)} C${p(26, 49)} ${p(27, 45)} ${p(27.5, 38)} L${p(28.5, 23)} C${p(29, 19)} ${p(31.5, 17)} ${p(35, 17)} L${p(41, 17)} C${p(44.5, 17)} ${p(47, 19)} ${p(47.5, 23)} L${p(48.5, 38)} C${p(49, 45)} ${p(50, 49)} ${p(52.5, 51.5)} L${p(53, 53.5)} Z`, fill: W }, g);
      el('path', { d: `M${p(35, 53)} L${p(35.5, 56.5)} C${p(36, 58.3)} ${p(40, 58.3)} ${p(40.5, 56.5)} L${p(41, 53)} Z`, fill: W }, g);
      return;
    }
    case 'flag': {
      // Wimpel (Dreieck) an schräg stehendem Stab (Tastenbild Ereignistaste, 66 px Tastenkörper → u)
      const k = 0.74, p = (x: number, y: number) => `${cx + (x - 36) * k} ${cy + (y - 36) * k}`;
      el('path', { ...S, d: `M${p(22.8, 56)} L${p(29.8, 36.5)}`, 'stroke-width': 1.9 * k * 1.15, 'stroke-linecap': 'round' }, g);
      el('path', { d: `M${p(34.2, 15)} L${p(48.3, 33.2)} L${p(29.3, 37.6)} Z`, fill: W, stroke: W, 'stroke-width': 0.6, 'stroke-linejoin': 'round' }, g);
      return;
    }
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
    case 'home': {
      // Haus mit Tür, rechts unten kleiner Schlüssel (Tastenbild Hometaste, 131 px Tastenkörper → u)
      const k = 0.34, p = (x: number, y: number) => `${cx + (x - 76.5) * k} ${cy + (y - 71.5) * k}`;
      el('path', { d: `M${p(76, 29)} L${p(115, 58)} L${p(102, 58)} L${p(102, 97)} L${p(93, 97)} L${p(93, 73)} L${p(76, 73)} L${p(76, 97)} L${p(50, 97)} L${p(50, 58)} L${p(36, 58)} Z`, fill: W }, g);
      el('circle', { cx: cx + (96 - 76.5) * k, cy: cy + (115 - 71.5) * k, r: 1.6, fill: 'none', stroke: W, 'stroke-width': 0.8 }, g);
      el('path', { ...S, d: `M${p(101, 115)} L${p(124, 115)} M${p(113, 115)} L${p(113, 124)} M${p(124, 115)} L${p(124, 124)}`, 'stroke-width': 0.8, 'stroke-linecap': 'butt' }, g);
      return;
    }
    case 'print': {
      // Drucker von vorn mit eingelegtem Blatt (3 Zeilen), weiß (Tastenbild Druckertaste, 102 px Tastenkörper → u)
      const k = 0.69, x = (v: number) => cx + (v - 54) * k, y = (v: number) => cy + (v - 29.5) * k;
      el('rect', { x: x(34), y: y(28), width: 42 * k, height: 17 * k, rx: 0.8, fill: W }, g); // Gehäuse
      el('rect', { x: x(45), y: y(15), width: 21 * k, height: 20 * k, fill: W }, g); // Blatt (Rand)
      el('rect', { x: x(47), y: y(17), width: 17 * k, height: 17 * k, fill: STYLE.print.body }, g);
      for (const ly of [21.5, 27, 32]) el('rect', { x: x(48), y: y(ly - 0.6), width: 15 * k, height: 1.2 * k, fill: W }, g);
      return;
    }
  }
}

/** Drehrad-Stellung (Mulde dreht mit) */
export function setWheelAngle(svg: SVGSVGElement, deg: number) {
  svg.querySelector('#wheelDot')?.setAttribute('transform', `rotate(${deg} ${WHEEL.cx} ${WHEEL.cy})`);
  // Schattierung der Mulde zeigt immer nach oben (feste Lichtquelle)
  svg.querySelector('#wheelDotShade')?.setAttribute('transform', `rotate(${-deg} ${WHEEL.cx + WHEEL.dimple.dx} ${WHEEL.cy + WHEEL.dimple.dy})`);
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
