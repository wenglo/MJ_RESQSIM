/**
 * Ränder der Zentrale auf breiten Bildschirmen (nur Gestaltung, für Screenreader unsichtbar):
 * durch beide Ränder läuft – wie im Logo – eine EKG-Linie hinter dem Inhalt hindurch und endet rechts im Herz.
 * Ein Lichtimpuls wandert alle paar Sekunden hindurch; grün, sobald der Startklar-Check vollständig ist.
 * Die Linie läuft auf Höhe der dunklen Bereichsköpfe, als ginge sie durch sie hindurch.
 * Erscheint nur, wenn neben dem Inhalt wirklich Platz ist (CSS: .rail), und ruht bei „Bewegung reduzieren“.
 */
import { h } from '@resqsim/web-shared/dom';

const NS = 'http://www.w3.org/2000/svg';
const H = 140; // Höhe der Zeichenfläche, Grundlinie in der Mitte
const Y = H / 2;
const HEART = 'M0 4.2c-1.8-3.4-7-3-7 1.1 0 3.4 4.3 5.7 7 8.4 2.7-2.7 7-5 7-8.4 0-4.1-5.2-4.5-7-1.1z';

/** Ein Herzschlag (P-Welle, QRS, T-Welle) ab x, Breite 76 px. */
const beat = (x: number) =>
  `L${x} ${Y} q6 -7 12 0 L${x + 22} ${Y} l5 7 l8 -48 l8 62 l6 -21 L${x + 56} ${Y} q8 -12 16 0 L${x + 76} ${Y}`;

export function buildRails() {
  const reduce = matchMedia('(prefers-reduced-motion: reduce)');
  const sides = (['left', 'right'] as const).map((side) => {
    const svg = document.createElementNS(NS, 'svg');
    svg.setAttribute('class', 'ecg');
    svg.setAttribute('height', String(H));
    const base = document.createElementNS(NS, 'path');
    base.setAttribute('class', 'base');
    const pulse = document.createElementNS(NS, 'path');
    pulse.setAttribute('class', 'pulse');
    svg.append(base, pulse);
    let heart: SVGPathElement | null = null;
    let heartAt: SVGGElement | null = null;
    if (side === 'right') {
      heartAt = document.createElementNS(NS, 'g');
      heart = document.createElementNS(NS, 'path');
      heart.setAttribute('class', 'heart');
      heart.setAttribute('d', HEART);
      heartAt.append(heart);
      svg.append(heartAt);
    }
    const el = h('div', { class: `rail ${side}`, 'aria-hidden': 'true' });
    el.append(svg);
    return { side, el, svg, base, pulse, heart, heartAt, anims: [] as Animation[] };
  });

  function draw() {
    for (const s of sides) {
      s.anims.forEach((a) => a.cancel());
      s.anims = [];
      const w = Math.min(s.el.clientWidth, 380); // dicht am Inhalt, nicht über die ganze Breite
      if (w < 60) continue;
      s.svg.setAttribute('width', String(w));
      s.svg.setAttribute('viewBox', `0 0 ${w} ${H}`);
      // links: Herzschlag mittig, Linie läuft bis an den Inhalt; rechts: kommt vom Inhalt, schlägt, endet im Herz
      const d = s.side === 'left'
        ? `M0 ${Y} ${beat(Math.round(w * 0.5 - 38))} L${w} ${Y}`
        : `M0 ${Y} ${beat(Math.round(w * 0.42 - 38))} L${w - 40} ${Y}`;
      s.base.setAttribute('d', d);
      s.pulse.setAttribute('d', d);
      s.heartAt?.setAttribute('transform', `translate(${w - 24} ${Y - 9}) scale(1.4)`);
      if (reduce.matches) { s.pulse.style.strokeDasharray = '0 1'; continue; }
      // Impuls: ein kurzes Leuchtstück wandert entlang der Linie – erst links, dann (hinter dem Inhalt) rechts
      const len = s.pulse.getTotalLength();
      const dash = 70;
      s.pulse.style.strokeDasharray = `${dash} ${len + dash}`;
      const [a, b] = s.side === 'left' ? [0, 0.4] : [0.55, 0.92];
      s.anims.push(s.pulse.animate(
        [{ offset: 0, strokeDashoffset: dash }, { offset: a, strokeDashoffset: dash }, { offset: b, strokeDashoffset: -len }, { offset: 1, strokeDashoffset: -len }],
        { duration: 4200, iterations: Infinity }));
      // das Herz schlägt, wenn der Impuls ankommt
      if (s.heart) s.anims.push(s.heart.animate(
        [{ offset: 0, transform: 'scale(1)' }, { offset: 0.9, transform: 'scale(1)' }, { offset: 0.94, transform: 'scale(1.25)' }, { offset: 1, transform: 'scale(1)' }],
        { duration: 4200, iterations: Infinity }));
    }
  }

  let t = 0;
  const redraw = () => { clearTimeout(t); t = window.setTimeout(draw, 120); };
  addEventListener('resize', redraw);
  reduce.addEventListener('change', redraw);
  requestAnimationFrame(draw);

  return {
    els: sides.map((s) => s.el),
    /** Startklar vollständig → Impuls grün. */
    setReady(ready: boolean) { for (const s of sides) s.el.classList.toggle('ready', ready); },
  };
}
