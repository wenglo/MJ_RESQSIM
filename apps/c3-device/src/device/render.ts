/**
 * Display-Renderer (Komponente A) – 640 × 480, vermessen an den nativen Bildschirmkopien in
 * GAN V4.3 (z. B. S. 42, 51–53, 86–100, 108, 145). Geometrie/Farben siehe LAYOUT.
 * Der Renderer liest nur Zustand, er enthält keine Gerätelogik.
 */
import { Device, dialogById } from '@resqsim/sim-core';
import { CurvePainter } from './screen/curves';
import { OverlayPainter } from './screen/overlays';
import { PanelPainter } from './screen/panels';
import { ParamPainter } from './screen/params';
import { StatusPainter } from './screen/status';
import { BOTTOM, F, GREEN, H, LAYOUT, PAL, PAL_DEFI, Pal, RED, RIGHT, SOFT_CX, Strip, W, accentOf, nibdColors } from './screen/style';
export { H, LAYOUT, W } from './screen/style';

export class ScreenRenderer {
  /** Bereiche des Displays (screen/*.ts); sie zeichnen über `r` mit den Grundfunktionen hier. */
  readonly status = new StatusPainter(this);
  readonly params = new ParamPainter(this);
  readonly curves = new CurvePainter(this);
  readonly panels = new PanelPainter(this);
  readonly overlays = new OverlayPainter(this);
  ctx: CanvasRenderingContext2D;
  /** Farben der blauen Menüflächen im aktuellen Farbschema (je Bild gesetzt) */
  acc = accentOf('Standard');
  wave: HTMLCanvasElement;
  wctx: CanvasRenderingContext2D;
  strips = new Map<string, Strip>();
  private layoutKey = '';

  scale = 1;
  constructor(private canvas: HTMLCanvasElement, readonly dev: () => Device) {
    this.ctx = canvas.getContext('2d')!;
    this.wave = document.createElement('canvas');
    this.wctx = this.wave.getContext('2d')!;
    this.setScale(1);
  }

  /**
   * Gezeichnet wird immer im logischen 640×480-Raster des Originals; für scharfe Schrift auf
   * hochauflösenden Displays (iPad, Handy, 4K) wird intern mit dem Faktor `s` gerendert.
   */
  setScale(s: number) {
    s = Math.max(1, Math.min(4, Math.ceil(s - 0.05)));
    // auch den Kurvenpuffer prüfen: die Bildschirm-Canvas hat im HTML schon 640 × 480, der Puffer startet mit 300 × 150
    // (sonst fehlten bei Faktor 1 alle Kurven unterhalb y = 150, z. B. Pleth und CO2)
    if (s === this.scale && this.canvas.width === W * s && this.wave.width === W * s && this.wave.height === H * s) return;
    this.scale = s;
    this.canvas.width = W * s;
    this.canvas.height = H * s;
    this.wave.width = W * s;
    this.wave.height = H * s;
    this.wctx.setTransform(s, 0, 0, s, 0, 0);
    this.strips.clear();
    this.layoutKey = '';
  }

  // ─────────── Grundfunktionen ───────────
  t(s: string, x: number, y: number, color: string, font: string, align: CanvasTextAlign = 'left', base: CanvasTextBaseline = 'middle') {
    const c = this.ctx;
    c.font = font;
    c.fillStyle = color;
    c.textAlign = align;
    c.textBaseline = base;
    // Symbolzeichen (Pfeile, Sterne, Dreiecke, Haken …) immer als Schrift, nie als buntes Emoji (iPadOS/Windows)
    c.fillText(s.replace(/([\u2190-\u2BFF])(?!\uFE0E)/g, '$1\uFE0E'), x, y);
  }

  // ─────────── Symbole als Vektorgrafik (statt Emoji-Zeichen, die je nach System bunt erscheinen) ───────────
  /** Blitz (Schockzähler), h = Höhe, Mittelpunkt x/y */
  glyphBolt(x: number, y: number, h: number, c: string) {
    const g = this.ctx, k = h / 16;
    const pts: [number, number][] = [[2, -8], [-4.5, 1], [-0.5, 1], [-2.5, 8], [4.5, -1.5], [0.5, -1.5], [3, -8]];
    g.fillStyle = c; g.beginPath();
    pts.forEach(([px, py], i) => (i ? g.lineTo(x + px * k, y + py * k) : g.moveTo(x + px * k, y + py * k)));
    g.closePath(); g.fill();
  }
  /** Sanduhr (CPR-Restzeit): zwei gefüllte Dreiecke mit Deckel und Boden */
  glyphHourglass(x: number, y: number, h: number, c: string) {
    const g = this.ctx, w = h * 0.62, hh = h / 2;
    g.fillStyle = c;
    g.fillRect(x - w / 2 - 1, y - hh, w + 2, 1.6); g.fillRect(x - w / 2 - 1, y + hh - 1.6, w + 2, 1.6);
    g.beginPath(); g.moveTo(x - w / 2, y - hh + 1.6); g.lineTo(x + w / 2, y - hh + 1.6); g.lineTo(x, y); g.closePath(); g.fill();
    g.beginPath(); g.moveTo(x, y); g.lineTo(x + w / 2, y + hh - 1.6); g.lineTo(x - w / 2, y + hh - 1.6); g.closePath(); g.fill();
  }
  /** Glocke (Umriss), auf Wunsch durchgestrichen (Alarm aus) */
  glyphBell(x: number, y: number, s: number, c: string, crossed: boolean) {
    const g = this.ctx, k = s / 12;
    g.strokeStyle = c; g.lineWidth = Math.max(1, 1.1 * k); g.lineJoin = 'round';
    g.beginPath();
    g.moveTo(x - 5 * k, y + 3.5 * k);
    g.bezierCurveTo(x - 3.6 * k, y + 2 * k, x - 3.8 * k, y - 0.5 * k, x - 3.8 * k, y - 2 * k);
    g.bezierCurveTo(x - 3.8 * k, y - 5 * k, x - 2 * k, y - 5.6 * k, x, y - 5.6 * k);
    g.bezierCurveTo(x + 2 * k, y - 5.6 * k, x + 3.8 * k, y - 5 * k, x + 3.8 * k, y - 2 * k);
    g.bezierCurveTo(x + 3.8 * k, y - 0.5 * k, x + 3.6 * k, y + 2 * k, x + 5 * k, y + 3.5 * k);
    g.closePath(); g.stroke();
    g.beginPath(); g.arc(x, y + 4.6 * k, 1.1 * k, 0, Math.PI); g.stroke();
    if (crossed) { g.beginPath(); g.moveTo(x - 5.5 * k, y + 5.5 * k); g.lineTo(x + 5.5 * k, y - 6 * k); g.stroke(); }
  }
  /** Herz (QRS-Marke), gefüllt */
  glyphHeart(x: number, y: number, s: number, c: string) {
    const g = this.ctx, k = s / 14;
    g.fillStyle = c; g.beginPath();
    g.moveTo(x, y + 5.5 * k);
    g.bezierCurveTo(x - 2 * k, y + 3.8 * k, x - 6.5 * k, y + 1 * k, x - 6.5 * k, y - 2.2 * k);
    g.bezierCurveTo(x - 6.5 * k, y - 4.6 * k, x - 4.8 * k, y - 6 * k, x - 3.2 * k, y - 6 * k);
    g.bezierCurveTo(x - 1.7 * k, y - 6 * k, x - 0.5 * k, y - 5 * k, x, y - 3.8 * k);
    g.bezierCurveTo(x + 0.5 * k, y - 5 * k, x + 1.7 * k, y - 6 * k, x + 3.2 * k, y - 6 * k);
    g.bezierCurveTo(x + 4.8 * k, y - 6 * k, x + 6.5 * k, y - 4.6 * k, x + 6.5 * k, y - 2.2 * k);
    g.bezierCurveTo(x + 6.5 * k, y + 1 * k, x + 2 * k, y + 3.8 * k, x, y + 5.5 * k);
    g.closePath(); g.fill();
  }
  /** Lautsprecher, an (Schallbögen) oder aus (Kreuz) */
  private glyphSpeaker(x: number, y: number, on: boolean, c: string) {
    const g = this.ctx;
    g.fillStyle = c; g.strokeStyle = c; g.lineWidth = 1.2;
    g.beginPath(); g.moveTo(x - 6, y - 2); g.lineTo(x - 3.5, y - 2); g.lineTo(x, y - 5); g.lineTo(x, y + 5); g.lineTo(x - 3.5, y + 2); g.lineTo(x - 6, y + 2); g.closePath(); g.fill();
    if (on) {
      g.beginPath(); g.arc(x + 1, y, 3, -Math.PI / 3, Math.PI / 3); g.stroke();
      g.beginPath(); g.arc(x + 1, y, 5.5, -Math.PI / 3, Math.PI / 3); g.stroke();
    } else {
      g.beginPath(); g.moveTo(x + 2, y - 2.5); g.lineTo(x + 7, y + 2.5); g.moveTo(x + 7, y - 2.5); g.lineTo(x + 2, y + 2.5); g.stroke();
    }
  }
  /** Schloss (gesperrte Konfigurationsgruppe) */
  glyphLock(x: number, y: number, c: string) {
    const g = this.ctx;
    g.fillStyle = c; g.strokeStyle = c; g.lineWidth = 1.3;
    g.fillRect(x - 4, y - 1, 8, 6);
    g.beginPath(); g.arc(x, y - 2, 2.6, Math.PI, 0); g.lineTo(x + 2.6, y - 1); g.moveTo(x - 2.6, y - 1); g.lineTo(x - 2.6, y - 2); g.stroke();
  }
  /** Pfeil nach oben/unten (Alarmgrenzen) */
  glyphArrow(x: number, y: number, up: boolean, c: string) {
    const g = this.ctx, d = up ? -1 : 1;
    g.fillStyle = c; g.beginPath();
    g.moveTo(x, y + 5 * d); g.lineTo(x - 4, y + 1 * d); g.lineTo(x - 1.5, y + 1 * d); g.lineTo(x - 1.5, y - 5 * d);
    g.lineTo(x + 1.5, y - 5 * d); g.lineTo(x + 1.5, y + 1 * d); g.lineTo(x + 4, y + 1 * d); g.closePath(); g.fill();
  }
  /** Kontrollkästchen, angehakt oder leer */
  glyphCheckbox(x: number, y: number, checked: boolean, c: string) {
    const g = this.ctx;
    g.strokeStyle = c; g.lineWidth = 1.2;
    g.strokeRect(x - 4.5, y - 4.5, 9, 9);
    if (checked) { g.lineWidth = 1.6; g.beginPath(); g.moveTo(x - 2.8, y); g.lineTo(x - 0.6, y + 2.4); g.lineTo(x + 3, y - 2.8); g.stroke(); }
  }
  rect(x: number, y: number, w: number, h: number, color: string) {
    this.ctx.fillStyle = color;
    this.ctx.fillRect(x, y, w, h);
  }
  frame(x: number, y: number, w: number, h: number, color: string, lw = 1) {
    this.ctx.strokeStyle = color;
    this.ctx.lineWidth = lw;
    this.ctx.strokeRect(x + lw / 2, y + lw / 2, w - lw, h - lw);
  }
  /**
   * Große Ziffern: DejaVu Sans Condensed Bold, schmal und hoch (gemessen S. 52: „60“ = 33 × 28 px).
   * digitH = Ziffernhöhe in px, xScale = horizontale Stauchung.
   */
  /** große Ziffern rechtsbündig in [xLeft, xRight]; zu breite Werte (z. B. „199/105“) werden schmaler gezeichnet,
   *  damit sie Beschriftung und Einheit nicht überdecken */
  bigFit(s: string, xLeft: number, xRight: number, yMid: number, color: string, digitH = 28, xScale = 0.82) {
    const c = this.ctx;
    c.font = `bold ${Math.round(digitH / 0.729)}px DVC`;
    const w = c.measureText(s).width;
    this.big(s, xRight, yMid, color, digitH, Math.min(xScale, (xRight - xLeft) / Math.max(1, w)));
  }
  big(s: string, xRight: number, yMid: number, color: string, digitH = 28, xScale = 0.82) {
    const c = this.ctx;
    c.save();
    c.translate(xRight, yMid);
    c.scale(xScale, 1);
    c.font = `bold ${Math.round(digitH / 0.729)}px DVC`;
    c.fillStyle = color;
    c.textAlign = 'right';
    c.textBaseline = 'alphabetic';
    c.fillText(s, 0, digitH / 2);
    // etwas kräftiger als DejaVu Bold (Abgleich Foto): Kontur in derselben Farbe
    c.strokeStyle = color;
    c.lineWidth = Math.max(0.8, digitH * 0.045);
    c.lineJoin = 'round';
    c.strokeText(s, 0, digitH / 2);
    c.restore();
  }

  // ─────────── Hauptzeichnung ───────────
  draw(tMs: number) {
    const d = this.dev();
    const s = d.s;
    const c = this.ctx;
    c.setTransform(this.scale, 0, 0, this.scale, 0, 0);
    c.imageSmoothingEnabled = false;
    // Linienverbindung je Frame fest: mit „miter“ (Standard) ragen spitze Kurvenzacken (R-Zacke als Min/Max je
    // Bildpunkt) bis zu 5 px über den Messwert hinaus – die Amplitude wäre falsch dargestellt
    c.lineJoin = 'round';
    if (s.power === 'off') {
      this.layoutKey = '';
      if (tMs < s.shutdownUntil) return this.drawShutdown();
      this.rect(0, 0, W, H, '#000');
      return;
    }
    if (s.power === 'booting') return this.drawBoot(tMs);
    // AED/Manuell (Standardfarben): SpO2 etwas helleres Blau, CO2 und AF CO2 gräulich (Foto Mattsee)
    const pal = (s.mode === 'aed' || s.mode === 'manual') && s.colors === 'Standard' ? PAL_DEFI : PAL[s.colors];
    this.acc = accentOf(s.colors);
    const v = d.view();
    const lay = s.mode === 'monitor' && !s.panel ? v.layout ?? 'top' : 'top';
    const key = `${s.mode}|${s.colors}|${s.view}|${s.panel}|${lay}|${v.curves.join(',')}`;
    if (key !== this.layoutKey) { this.layoutKey = key; this.strips.clear(); this.wctx.clearRect(0, 0, W, H); }
    this.wctx.setTransform(this.scale, 0, 0, this.scale, 0, 0);
    this.rect(0, 0, W, H, pal.bg);
    this.status.drawStatus(d, pal, tMs);
    if (lay === 'bottom') {
      this.curves.drawCurves(d, pal, tMs, 25, BOTTOM.y);
      this.params.drawParamsBottom(d, pal, tMs);
    } else if (lay === 'right') {
      this.curves.drawCurves(d, pal, tMs, 25, LAYOUT.soft.y, RIGHT.x);
      this.params.drawParamsRight(d, pal, tMs);
    } else {
      this.params.drawParams(d, pal, tMs);
      if (s.mode === 'monitor' && (s.panel === 'trendGraph' || s.panel === 'trendTable')) this.panels.drawTrend(d, pal);
      else if (s.mode === 'monitor' && s.panel === 'rekg') this.panels.drawRekg(d, pal, tMs);
      else if (s.mode === 'monitor' && s.panel === 'lz') this.panels.drawLz(d, pal, tMs);
      else {
        const lower = s.mode !== 'monitor' || s.panel === 'nibd';
        this.curves.drawCurves(d, pal, tMs, LAYOUT.curves.y, lower ? 263 : LAYOUT.curves.end);
        if (s.mode === 'aed' || s.mode === 'manual') this.panels.drawDefiPanel(d, tMs);
        if (s.mode === 'pacer') this.panels.drawPacerPanel(d, tMs);
        if (s.mode === 'monitor' && s.panel === 'nibd') this.panels.drawNibdPanel(d, pal, tMs);
      }
    }
    this.drawSoftkeys(d, pal);
    this.overlays.drawOverlay(d, pal, tMs);
    this.drawMessage(d, tMs);
    this.drawSimMark(tMs);
  }

  /** Startbildschirm: nicht dokumentiert (V-BOOT-01) → neutrale Darstellung */
  // ─────────── Ein-/Ausschaltbildschirm (Fotos Mattsee 2026-12) ───────────
  /** Einschalten: Logo rot, unten links Startmeldungen mit Sanduhr */
  private drawBoot(tMs: number) {
    const d = this.dev();
    const mode = { monitor: 'Monitor mode', aed: 'AED mode', manual: 'Manual mode', pacer: 'Pacer mode' }[d.s.mode]; // AED/Manuell: Wortlaut ANNAHME
    this.splash('#c8102e', ['Starting System', mode, 'Performing Self-Test...']);
    this.drawSimMark(tMs);
  }
  /** Ausschalten: Logo grau, unten links „Shutdown...“ mit Sanduhr */
  private drawShutdown() {
    this.splash('#6b6f73', ['Shutdown...']);
  }
  private splash(logo: string, lines: string[]) {
    const g = this.ctx;
    const bg = g.createLinearGradient(0, 0, W, H);
    bg.addColorStop(0, '#f1f5f8');
    bg.addColorStop(0.5, '#e4edf3');
    bg.addColorStop(1, '#eef3f6');
    g.fillStyle = bg;
    g.fillRect(0, 0, W, H);
    this.logo(W / 2, 228, logo);
    const lh = 12, y0 = H - 8 - (lines.length - 1) * lh;
    lines.forEach((l, i) => this.t(l, 6, y0 + i * lh, '#333', '10px DV', 'left'));
    const last = lines[lines.length - 1];
    g.font = '10px DV';
    this.status.hourglass(6 + g.measureText(last).width + 12, H - 9, '#333');
    this.t('© GS Elektromedizinische Geräte GmbH', W - 6, H - 8, '#333', '10px DV', 'right');
  }
  /** Schriftzug „corpuls“ mit den drei Kreissymbolen Monitor, Patient, Defibrillation */
  private logo(cx: number, cy: number, color: string) {
    const g = this.ctx;
    const r = 15, gap = 4, font = 'bold 30px DV';
    g.font = font;
    const tw = g.measureText('corpuls').width;
    const total = tw + 12 + 3 * (2 * r) + 2 * gap;
    const x0 = cx - total / 2;
    this.t('corpuls', x0, cy + 1, '#111', font, 'left');
    const c1 = x0 + tw + 12 + r, c2 = c1 + 2 * r + gap, c3 = c2 + 2 * r + gap;
    const disc = (x: number) => { g.fillStyle = color; g.beginPath(); g.arc(x, cy, r, 0, Math.PI * 2); g.fill(); };
    g.save();
    // Monitor: stilisiertes Auge
    disc(c1);
    g.fillStyle = '#fff';
    g.beginPath(); g.ellipse(c1, cy - 1, r * 0.8, r * 0.5, 0, Math.PI, 0); g.quadraticCurveTo(c1, cy + r * 0.55, c1 - r * 0.8, cy - 1); g.fill();
    g.fillStyle = color; g.beginPath(); g.arc(c1, cy - 1, r * 0.3, 0, Math.PI * 2); g.fill();
    // Patient: Kopf und Schultern
    disc(c2);
    g.fillStyle = '#fff';
    g.beginPath(); g.arc(c2, cy - r * 0.35, r * 0.3, 0, Math.PI * 2); g.fill();
    g.beginPath(); g.arc(c2, cy, r, 0, Math.PI * 2); g.clip();
    g.beginPath(); g.ellipse(c2, cy + r * 0.62, r * 0.55, r * 0.5, 0, 0, Math.PI * 2); g.fill();
    g.restore(); g.save();
    // Defibrillation: Herz mit Blitz
    disc(c3);
    const hx = c3, hy = cy, s = r * 0.62;
    g.fillStyle = '#fff';
    g.beginPath();
    g.moveTo(hx, hy + s * 0.95);
    g.bezierCurveTo(hx - s * 1.5, hy - s * 0.1, hx - s * 0.9, hy - s * 1.25, hx, hy - s * 0.45);
    g.bezierCurveTo(hx + s * 0.9, hy - s * 1.25, hx + s * 1.5, hy - s * 0.1, hx, hy + s * 0.95);
    g.fill();
    g.fillStyle = color;
    g.beginPath();
    g.moveTo(hx + s * 0.25, hy - s * 0.6); g.lineTo(hx - s * 0.35, hy + s * 0.1); g.lineTo(hx, hy + s * 0.1);
    g.lineTo(hx - s * 0.2, hy + s * 0.65); g.lineTo(hx + s * 0.4, hy - s * 0.1); g.lineTo(hx + s * 0.05, hy - s * 0.1);
    g.closePath(); g.fill();
    g.restore();
  }
  private drawSimMark(tMs: number) {
    // Pflicht-Kennzeichnung als Simulationsgerät (Masterprompt §3) – dezent in der Statuszeile
    void tMs;
    this.rect(384, 5, 30, 15, RED);
    this.t('SIM', 399, 12.5, '#fff', 'bold 10px DV', 'center');
  }

  clipText(s: string, x: number, y: number, color: string, font: string, maxW: number) {
    const c = this.ctx;
    c.font = font;
    let txt = s;
    while (txt.length > 1 && c.measureText(txt).width > maxW) txt = txt.slice(0, -2) + '…';
    this.t(txt, x, y, color, font);
  }

  // ─────────── Softkeys ───────────
  private drawSoftkeys(d: Device, pal: Pal) {
    const s = d.s;
    const labels = d.softkeyLabels();
    const y = LAYOUT.soft.y;
    let bg = pal.bar;
    if (!s.overlay || s.overlay.k === 'skCtx') {
      if (s.mode === 'aed' || s.mode === 'manual') bg = RED;
      if (s.mode === 'pacer') bg = GREEN;
    }
    if (s.overlay?.k === 'image' && s.overlay.id === 'pacerPlacement') bg = GREEN; // Foto Mattsee
    this.rect(0, y, W, 24, bg);
    const o = s.overlay;
    const isTabs = o?.k === 'config';
    const tabIdx = isTabs ? o.tab : -1;
    const nibdLocked = s.panel === 'nibd' && performance.now() / 1000 < d.monitor.nibd.lockUntil;
    labels.forEach((l, i) => {
      if (!l) return;
      // Beschriftung mittig über der zugehörigen Funktionstaste; am Rand so weit eingerückt, dass sie ganz sichtbar bleibt
      this.ctx.font = F.soft;
      const half = (this.ctx.measureText(l).width + (l === 'QRS/PT' ? 26 : 0)) / 2 + 3;
      const cx = Math.max(half, Math.min(W - half, SOFT_CX[i]));
      if (isTabs && i >= 1 && i <= 3 && dialogById(o.id)?.tabs[i - 1]) {
        // Reiter (S. 53): aktiver Reiter hell, Schrägen an den Seiten
        const active = i - 1 === tabIdx;
        const g = this.ctx;
        g.fillStyle = active ? '#dedbde' : '#9c9a9c';
        g.beginPath(); g.moveTo(cx - 46, y); g.lineTo(cx + 36, y); g.lineTo(cx + 46, y + 24); g.lineTo(cx - 46, y + 24); g.closePath(); g.fill();
        this.t(l, cx - 4, y + 12, active ? '#000' : '#fff', F.soft, 'center');
        return;
      }
      // auf der roten (Defi) bzw. grünen (Schrittmacher) Leiste immer weiße Schrift, auch im dunklen Farbschema
      let col = bg === RED || bg === GREEN ? '#fff' : pal.barText;
      if (s.mode === 'pacer' && !o && (l === 'Intens.' || l === 'Freq.')) {
        // helle Tastenfelder mit grauer Schrift (Foto Mattsee); gewählte Größe weiß mit grüner Schrift
        const sel = (l === 'Intens.' && s.pacer.adjust === 'intensity') || (l === 'Freq.' && s.pacer.adjust === 'rate');
        this.rect(cx - 44, y + 1, 88, 22, sel ? '#fff' : '#e4ebee');
        this.t(l, cx, y + 12, sel ? GREEN : '#7d8b91', F.soft, 'center');
        return;
      }
      const dimCol = pal.bar === PAL.Standard.bar ? '#7b7dc5' : nibdColors(pal).dim;
      if (nibdLocked && l !== 'Schließen') col = dimCol;
      if (d.rekgKeyDisabled(l, performance.now())) col = dimCol; // R-EKG: [Start] erst bei „Bereit für R-EKG“, [ECGmax] ohne Lizenz
      if (s.panel === 'nibd' && l === 'Interv.' && !d.monitor.nibd.auto) col = nibdColors(pal).dim; // nur bei Intervallmessung (Foto Mattsee)
      if (l === 'QRS/PT') {
        this.t('QRS/PT', cx - 6, y + 12, col, F.soft, 'center');
        this.glyphSpeaker(cx + 32, y + 12, !!s.qrsVolume, col);
        return;
      }
      if (s.panel === 'nibd' && l === 'Auto' && d.monitor.nibd.auto) { this.rect(cx - 40, y + 2, 80, 20, '#fff'); col = this.acc.hi; }
      if (s.panel === 'lz' && l === 'LZ-EKG' && s.lz.active && !o) { this.rect(cx - 50, y + 1, 100, 23, '#fff'); col = this.acc.hi; } // Bild 6-18: aktiv = weiß hinterlegt
      this.t(l, cx, y + 12, col, F.soft, 'center');
    });
  }

  // ─────────── Nachrichtenzeile ───────────
  private drawMessage(d: Device, tMs: number) {
    const s = d.s;
    void tMs;
    const o = s.overlay;
    let text = s.message?.text ?? null;
    let sim = !!s.message?.sim;
    if (o?.k === 'prompt') { text = o.text; sim = false; }
    if (o?.k === 'pin') {
      // Code-Eingabe: hohe blaue Leiste direkt über den Softkeys, weiße Trennlinie (Foto Mattsee)
      const y = 400;
      this.rect(0, y, W, LAYOUT.soft.y - y, this.acc.bg);
      this.rect(0, LAYOUT.soft.y - 3, W, 1, '#fff');
      const slots = [0, 1, 2, 3].map((i) => (i < o.digits.length ? '*' : '_')).join(' ');
      this.t(`Code-Eingabe: ${slots}`, W / 2, y + 26, this.acc.fg, 'bold 19px DV', 'center');
      return;
    }
    if (s.locked) text = s.locked === 'all' ? 'Alles gesperrt' : 'Touchscreen gesperrt';
    if (!text) return;
    if (s.mode !== 'monitor' && (!o || o.k === 'skCtx') && !sim) return; // In Therapiemodi steht der Hinweis im Panel
    this.rect(0, LAYOUT.msg.y, W, LAYOUT.msg.h, sim ? '#5a5a5a' : this.acc.bg);
    this.t(text, W / 2, LAYOUT.msg.y + 12, sim ? '#fff' : this.acc.fg, sim ? 'bold 12px DV' : F.msg, 'center');
  }

}
