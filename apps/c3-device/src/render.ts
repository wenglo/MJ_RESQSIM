/**
 * Display-Renderer (Komponente A): zeichnet den 640×480-Bildschirm aus der DeviceView.
 *
 * ⚠ Zonen, Farben und Schrift sind aus GAN-Abbildungen (Bild 4-2, 4-17) GESCHÄTZT.
 * Sie werden in M2 gegen CF-Karten-Screenshots des Originals vermessen (OPEN_QUESTIONS R-01, R-04).
 * Die Kurven werden zeitbasiert im Sweep-Verfahren gezeichnet (V-WAVE-01 offen) und sind
 * damit unabhängig von der Bildwiederholrate.
 */
import { demoCo2, demoEcg, demoPleth, DeviceView, DemoVitals } from '@resqsim/sim-core';

export const W = 640;
export const H = 480;
const Z = { status: [0, 20], params: [20, 68], curves: [68, 440], msg: [440, 460], soft: [460, 480] } as const;
const PX_PER_MM = 640 / 171; // physische Pixelgröße des Originals (Tab. A-13)

const COLORS = {
  std: { bg: '#ffffff', fg: '#000000', grid: '#c8c8c8', ecg: '#000000', pleth: '#1f3fd0', co2: '#7a1fa2', hr: '#000000', spo2: '#1f3fd0', nibd: '#c01818', bar: '#14149a', barText: '#ffffff', menu: '#dcdcdc', menuSel: '#f7a21b' },
  inv: { bg: '#000000', fg: '#ffffff', grid: '#444444', ecg: '#3cff5a', pleth: '#5aa8ff', co2: '#e070ff', hr: '#3cff5a', spo2: '#5aa8ff', nibd: '#ff5050', bar: '#14149a', barText: '#ffffff', menu: '#3a3a3a', menuSel: '#f7a21b' },
};

interface Channel { label: string; f: (tS: number) => number; min: number; max: number; mmPerS: number; color: keyof typeof COLORS.std; lastX: number; lastY: number | null; phase0: number }

export class ScreenRenderer {
  private ctx: CanvasRenderingContext2D;
  private wave: HTMLCanvasElement; // eigener Puffer für die Sweep-Kurven
  private wctx: CanvasRenderingContext2D;
  private channels: Channel[] = [];
  private layoutKey = '';
  private lastInverted: boolean | null = null;

  constructor(private canvas: HTMLCanvasElement, private vitals: () => DemoVitals) {
    this.ctx = canvas.getContext('2d')!;
    this.wave = document.createElement('canvas');
    this.wave.width = W;
    this.wave.height = H;
    this.wctx = this.wave.getContext('2d')!;
  }

  private setupChannels(v: DeviceView, tS: number) {
    const vit = this.vitals;
    const ecgII = { label: v.mode === 'monitor' ? 'II' : 'IIauto', f: (t: number) => demoEcg(t, vit().hr), min: -0.6, max: 1.4, mmPerS: 25, color: 'ecg' as const };
    const ecgIII = { label: 'III', f: (t: number) => 0.55 * demoEcg(t, vit().hr), min: -0.6, max: 1.4, mmPerS: 25, color: 'ecg' as const };
    const pleth = { label: 'Pleth', f: (t: number) => demoPleth(t, vit().hr), min: -0.1, max: 1.2, mmPerS: 25, color: 'pleth' as const };
    const co2 = { label: 'CO2', f: (t: number) => demoCo2(t, vit().rr, vit().etco2), min: 0, max: 60, mmPerS: 6.25, color: 'co2' as const };
    // Ansicht 1 laut Werkseinstellung (Anhang D, Tab. A-7); Defi/Pacer: obere Hälfte
    const defs = v.mode === 'monitor' ? [ecgII, ecgIII, pleth, co2] : v.mode === 'pacer' ? [ecgII, co2] : [ecgII, ecgIII];
    this.channels = defs.map((d) => ({ ...d, lastX: 0, lastY: null, phase0: tS }));
    this.wctx.clearRect(0, 0, W, H);
  }

  draw(v: DeviceView, tMs: number) {
    const ctx = this.ctx;
    const c = v.inverted ? COLORS.inv : COLORS.std;
    if (v.power === 'off') {
      ctx.fillStyle = '#000';
      ctx.fillRect(0, 0, W, H);
      this.layoutKey = '';
      return;
    }
    const tS = tMs / 1000;
    const key = `${v.mode}`;
    if (key !== this.layoutKey || this.lastInverted !== v.inverted) {
      this.layoutKey = key;
      this.lastInverted = v.inverted;
      this.setupChannels(v, tS);
    }
    ctx.fillStyle = c.bg;
    ctx.fillRect(0, 0, W, H);
    this.drawStatus(v, c, tMs);
    this.drawParams(v, c);
    this.drawCurves(c, tS, v.mode === 'monitor' ? Z.curves : [Z.curves[0], 250]);
    if (v.mode !== 'monitor') this.drawTherapy(v, c, tMs);
    this.drawSimTag(c);
    if (v.menu) this.drawMenu(v, c);
    this.drawMsg(v, c);
    this.drawSoftkeys(v, c);
  }

  private text(s: string, x: number, y: number, color: string, size = 13, weight = 'normal', align: CanvasTextAlign = 'left') {
    const ctx = this.ctx;
    ctx.fillStyle = color;
    ctx.font = `${weight} ${size}px Arial, Helvetica, sans-serif`;
    ctx.textAlign = align;
    ctx.textBaseline = 'middle';
    ctx.fillText(s, x, y);
  }

  private drawStatus(v: DeviceView, c: typeof COLORS.std, tMs: number) {
    const ctx = this.ctx;
    ctx.strokeStyle = c.grid;
    ctx.beginPath(); ctx.moveTo(0, 20.5); ctx.lineTo(W, 20.5); ctx.stroke();
    // Uhrzeit und Einsatzzeit im 5-s-Wechsel (GAN S. 39)
    const showClock = Math.floor(tMs / 5000) % 2 === 0;
    const now = new Date();
    const hhmmss = (d: number) => [Math.floor(d / 3600), Math.floor(d / 60) % 60, d % 60].map((n) => String(n).padStart(2, '0')).join(':');
    const timeStr = showClock ? hhmmss(now.getHours() * 3600 + now.getMinutes() * 60 + now.getSeconds()) : hhmmss(v.runTimeS);
    this.text(showClock ? '◷ ' + timeStr : '⏱ ' + timeStr, 300, 10, c.fg, 13, 'bold');
    if (v.alarmSuppressed) this.text('🔕', 250, 10, c.fg, 12);
    this.text('[SIM] Akku/Module', 545, 10, c.grid, 10);
  }

  private drawParams(v: DeviceView, c: typeof COLORS.std) {
    const vit = this.vitals();
    const ctx = this.ctx;
    ctx.strokeStyle = c.grid;
    ctx.beginPath(); ctx.moveTo(0, 68.5); ctx.lineTo(W, 68.5); ctx.stroke();
    const fields: [string, string, string, string][] = [
      ['HF', String(vit.hr), '1/min', c.hr],
      ['SpO2', String(vit.spo2), '%', c.spo2],
      ['PP', String(vit.hr), '1/min', c.spo2],
      ['NIBD', '---/---', 'mmHg', c.nibd],
      ['CO2', String(vit.etco2), 'mmHg', c.co2],
    ];
    const w = W / fields.length;
    fields.forEach(([label, val, unit, col], i) => {
      const x = i * w;
      if (i) { ctx.beginPath(); ctx.moveTo(x + 0.5, 20); ctx.lineTo(x + 0.5, 68); ctx.stroke(); }
      this.text(label, x + 4, 29, col, 11, 'bold');
      this.text(unit, x + 4, 60, col, 9);
      this.text(val, x + w - 6, 46, col, val.length > 4 ? 18 : 30, 'bold', 'right');
    });
  }

  private drawCurves(c: typeof COLORS.std, tS: number, zone: readonly [number, number]) {
    const n = this.channels.length;
    const h = (zone[1] - zone[0]) / n;
    const wc = this.wctx;
    this.channels.forEach((ch, i) => {
      const top = zone[0] + i * h;
      const pxPerS = ch.mmPerS * PX_PER_MM;
      const xNow = ((tS - ch.phase0) * pxPerS) % W;
      const yOf = (val: number) => top + h - 4 - ((val - ch.min) / (ch.max - ch.min)) * (h - 18);
      // Sweep: Bereich zwischen letzter und aktueller Position neu zeichnen, Lücke vor dem Strahl löschen
      let x0 = ch.lastX;
      let steps = (xNow - x0 + W) % W;
      if (steps > W / 2) steps = 0; // Tab im Hintergrund o. ä.: kein Riesensprung
      wc.strokeStyle = c[ch.color];
      wc.lineWidth = ch.color === 'co2' ? 1.5 : 1.3;
      for (let s = 1; s <= steps; s++) {
        const x = (x0 + s) % W;
        const t = tS - (steps - s) / pxPerS;
        const y = yOf(ch.f(t));
        wc.clearRect(x, top + 1, 12, h - 1); // Löschbalken (Breite ANNAHME)
        if (ch.color === 'co2') {
          wc.fillStyle = c.co2;
          wc.fillRect(x, y, 1, top + h - 4 - y);
        } else if (ch.lastY !== null && x !== 0) {
          wc.beginPath(); wc.moveTo(x - 1, ch.lastY); wc.lineTo(x, y); wc.stroke();
        }
        ch.lastY = y;
      }
      ch.lastX = (x0 + steps) % W;
      this.text(ch.label, 4, top + 9, c[ch.color], 11, 'bold');
      if (i) { this.ctx.strokeStyle = c.grid; this.ctx.beginPath(); this.ctx.moveTo(0, top + 0.5); this.ctx.lineTo(W, top + 0.5); this.ctx.stroke(); }
    });
    this.ctx.drawImage(this.wave, 0, zone[0], W, zone[1] - zone[0], 0, zone[0], W, zone[1] - zone[0]);
  }

  private drawTherapy(v: DeviceView, c: typeof COLORS.std, tMs: number) {
    const top = 250;
    this.ctx.strokeStyle = c.grid;
    this.ctx.beginPath(); this.ctx.moveTo(0, top + 0.5); this.ctx.lineTo(W, top + 0.5); this.ctx.stroke();
    this.text('[SIM] Anordnung der Therapiefelder geschätzt (GAN Bild 5-3/5-8/5-15)', 6, top + 12, c.grid, 9);
    if (v.mode === 'manual' || v.mode === 'aed') {
      this.text(v.mode === 'aed' ? 'AED' : 'MAN. DEFI', 20, top + 45, c.fg, 18, 'bold');
      this.text(`${v.energyJ} J`, 20, top + 95, c.fg, 44, 'bold');
      const phase = v.defiPhase === 'charging' ? 'Defibrillator wird geladen' : v.defiPhase === 'ready' ? `Bereit zum Schock  (${v.readyRemainingS} s)` : '';
      if (phase) this.text(phase, 220, top + 95, v.defiPhase === 'ready' ? c.nibd : c.fg, 18, 'bold');
      this.text(`Schocks: ${v.shocks}`, 460, top + 45, c.fg, 14);
      if (v.sinceLastShockS !== null) {
        const s = v.sinceLastShockS;
        this.text(`letzter: ${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`, 460, top + 70, c.fg, 14);
      }
      this.text(`seit Start: ${Math.floor(v.runTimeS / 60)}:${String(v.runTimeS % 60).padStart(2, '0')}`, 460, top + 95, c.fg, 14);
    }
    if (v.mode === 'pacer') {
      const p = v.pacer;
      this.text('SCHRITTM.', 20, top + 45, c.fg, 18, 'bold');
      this.text(p.mode, 20, top + 95, c.fg, 30, 'bold');
      this.text(`${p.rate}/min`, 230, top + 95, c.fg, 30, p.adjust === 'rate' ? 'bold' : 'normal');
      this.text(`${p.intensityMa} mA`, 420, top + 95, c.fg, 30, p.adjust === 'intensity' ? 'bold' : 'normal');
      if (p.adjust) this.text('▲▼ Drehrad', p.adjust === 'rate' ? 230 : 420, top + 130, c.menuSel, 12, 'bold');
      // „STIM“ – blinkt bei Stimulation, steht bei eingeschaltetem, nicht stimulierendem Schrittmacher (GAN S. 87)
      if (p.intensityMa > 0) {
        const stimulating = p.mode === 'FIX' || this.vitals().hr < p.rate;
        if (!stimulating || Math.floor(tMs / 500) % 2 === 0) this.text('STIM', 560, 80, c.ecg, 16, 'bold');
      }
    }
  }

  private drawSimTag(c: typeof COLORS.std) {
    const ctx = this.ctx;
    ctx.fillStyle = c.bg;
    ctx.fillRect(W - 92, Z.curves[1] - 16, 92, 16);
    ctx.strokeStyle = '#c01818';
    ctx.strokeRect(W - 91.5, Z.curves[1] - 15.5, 91, 15);
    this.text('SIMULATION', W - 46, Z.curves[1] - 8, '#c01818', 11, 'bold', 'center');
  }

  private drawMenu(v: DeviceView, c: typeof COLORS.std) {
    const ctx = this.ctx;
    const rowH = 28;
    const list = (items: string[], sel: number, x: number, w: number, y0: number) => {
      items.forEach((it, i) => {
        const y = y0 + i * rowH;
        ctx.fillStyle = i === sel ? c.menuSel : c.menu;
        ctx.fillRect(x, y, w, rowH - 1);
        this.text('◂', x + 6, y + rowH / 2, '#000', 11);
        this.text(it, x + w / 2 + 6, y + rowH / 2, '#000', 15, 'normal', 'center');
      });
    };
    const m = v.menu!;
    const l1Sel = m.level === 1 ? m.idx : m.parent;
    list(v.menuItems, l1Sel, 490, 150, 72);
    if (m.level === 2) list(v.subItems, m.idx, 320, 168, 72 + Math.min(l1Sel, v.menuItems.length - v.subItems.length) * rowH);
  }

  private drawMsg(v: DeviceView, c: typeof COLORS.std) {
    const text = v.dialogText ?? v.messageLine;
    if (!text) return;
    const ctx = this.ctx;
    ctx.fillStyle = v.messageIsSim ? '#5a5a5a' : c.bar;
    ctx.fillRect(0, Z.msg[0], W, 20);
    this.text(text, W / 2, Z.msg[0] + 10, c.barText, v.messageIsSim ? 12 : 15, 'bold', 'center');
  }

  private drawSoftkeys(v: DeviceView, c: typeof COLORS.std) {
    const ctx = this.ctx;
    ctx.fillStyle = c.bar;
    ctx.fillRect(0, Z.soft[0], W, 20);
    const w = W / 7;
    v.softkeys.forEach((s, i) => s && this.text(s, i * w + w / 2, Z.soft[0] + 10, c.barText, 13, 'bold', 'center'));
  }
}
