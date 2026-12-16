/** Kurvenfelder: Kurvenbeschreibung, Sweep, Herzsymbol und Marker. Teil des Display-Renderers (render.ts). */
import type { ScreenRenderer } from '../render';
import { Device, Lead, ibpChannel } from '@resqsim/sim-core';
import { F, PX_PER_MM, Pal, W } from './style';

export class CurvePainter {
  constructor(private readonly r: ScreenRenderer) {}

  // ─────────── Kurven ───────────
  curveDef(d: Device, id: string): { label: string; f: (ts: number) => number | null; min: number; max: number; mmPerS: number; color: keyof Pal; ecg: boolean; fill?: boolean; scale?: [number, number]; depth?: number[]; noncal?: boolean } {
    const mon = d.monitor;
    const speed = (k: string) => parseFloat(String(d.cfg.get(k)).replace(',', '.')) || 25;
    const ampTxt = String(d.cfg.get('EKG.Einstellungen.amp')).replace('x', '').replace(',', '.');
    const amp = d.defibMode() ? 1 : Number(ampTxt) || 1; // Defi: 10 mm/mV fest (GAN S. 71)
    const mvSpan = 94 / (10 * PX_PER_MM * amp); // Zeilenhöhe in mV
    // CPR-Kurve: Kompressionstiefe nach unten, Zielbereich 5,0–6,0 cm gestrichelt (Foto Mattsee)
    if (id === 'CPR') return { label: 'CPR', f: (t) => { const v = mon.cprDepth(t); return v === null ? null : -v; }, min: -6.75, max: 0, mmPerS: speed('EKG.Einstellungen.speed'), color: 'cpr', ecg: false, depth: [5, 6] };
    const ibpCh = ibpChannel(id);
    if (ibpCh) {
      // Skala aus den IBD-Einstellungen (GAN Tab. 7-10). „Auto“ wählt den kleinsten positiven Bereich mit ≥ 30 %
      // Reserve über dem systolischen Wert (ANNAHME; passt zu GAN Bild 6-37: 118/79 → 0–180, Marke 90)
      const sc = String(d.cfg.get(`IBD.Einstellungen.scale${ibpCh}`));
      const v = mon.measured.ibp[ibpCh - 1];
      const [lo, hi] = sc === 'Auto'
        ? [0, [30, 60, 120, 180, 300].find((x) => x >= (v?.sys ?? 120) * 1.3) ?? 300]
        : sc.split(' - ').map(Number);
      const top = hi || 180;
      const label = `${id} (${d.ibpLabels[ibpCh - 1]})`;
      return { label, f: (t) => mon.ibp(ibpCh, t), min: (lo || 0) * 1.05, max: top * 1.05, mmPerS: speed('IBD.Einstellungen.speed'), color: d.ibpLabels[ibpCh - 1] === 'ICP' ? 'icp' : 'ibp', ecg: false, scale: [0, top / 2], noncal: mon.ibpStatus(ibpCh) === 'noncal' || mon.ibpStatus(ibpCh) === 'cal' };
    }
    if (id === 'Pleth') {
      // Talpunkte der Pulskurve auf die strichlierte Grundlinie legen: tiefster Wert der letzten 1,5 s abziehen
      let floor: number | null = null;
      const f = (t: number) => {
        const v = mon.pleth(t);
        if (v === null) return null;
        if (floor === null) { floor = v; for (let k = 1; k <= 20; k++) floor = Math.min(floor, mon.pleth(t - k * 0.075) ?? floor); }
        return v - floor;
      };
      return { label: 'Pleth', f, min: -0.1, max: 1.35, mmPerS: speed('Oximetrie.Einstellungen.speed'), color: 'pleth', ecg: false };
    }
    if (id === 'CO2') {
      const sc = String(d.cfg.get('CO2.Einstellungen.scale')).split(' - ').map(Number);
      return { label: 'CO2', f: (t) => mon.co2(t), min: 0, max: (sc[1] || 60) * 1.15, mmPerS: speed('CO2.Einstellungen.speed'), color: 'co2', ecg: false, fill: true, scale: [0, sc[1] === 60 ? 30 : Math.round((sc[1] || 60) / 2)] };
    }
    let lead: Lead = id as Lead;
    let label = id;
    // Auto II/DE (Standard beim Start): Beschriftung zeigt immer die automatisch gewählte Ableitung, auch im Monitor-Modus
    // automatische Ableitung (DE, sonst II) ist immer mit „DEauto“ beschriftet (Foto Mattsee)
    if (id === 'II/DE') { lead = mon.autoLead(); label = 'DEauto'; }
    // isoelektrische Linie in der Zeilenmitte: liegt auf der strichlierten Linie (wie ohne Signal, Foto Mattsee)
    return { label, f: (t) => mon.ecg(lead, t), min: -mvSpan * 0.5, max: mvSpan * 0.5, mmPerS: speed('EKG.Einstellungen.speed'), color: 'ecg', ecg: true };
  }

  drawCurves(d: Device, pal: Pal, tMs: number, y0: number, y1: number, x1 = W, max = 99) {
    const v = d.view();
    const ids = (d.s.mode === 'monitor' ? v.curves : v.curves.slice(0, 3)).slice(0, max);
    const n = Math.max(1, ids.length);
    const rowH = (y1 - y0 - (n - 1) * 2) / n;
    const items = d.focusItems();
    const ts = tMs / 1000;
    ids.forEach((id, i) => {
      const top = Math.round(y0 + i * (rowH + 2));
      const h = Math.round(rowH);
      if (i) this.r.rect(0, top - 2, x1, 2, pal.sep);
      const def = this.curveDef(d, id);
      const focused = d.s.focus !== null && items[d.s.focus]?.kind === 'curve' && items[d.s.focus].id === id;
      if (focused) this.r.rect(0, top, x1, h, pal.focus);
      this.dashedBase(def, top, h, pal, x1);
      this.sweep(`${id}#${i}`, def, top, h, ts, pal, x1);
      const k = this.r.scale;
      this.r.ctx.drawImage(this.r.wave, 0, top * k, x1 * k, h * k, 0, top, x1, h);
      this.r.t(def.label, 3, top + 9, pal[def.color], F.curve);
      if (def.ecg && i === 0 && d.cfg.get('EKG.Einstellungen.f20')) {
        // 20-Hz-Filter aktiv: umrahmte Kennung neben der Ableitung (Foto Mattsee)
        this.r.frame(128, top + 2, 38, 16, pal.ecg);
        this.r.t('20Hz', 147, top + 10.5, pal.ecg, '12px DV', 'center');
      }
      if (def.ecg) {
        // 1-mV-Eichzacke (S. 51) im Maßstab der Kurve, unterhalb der strichlierten Nulllinie: oberes Ende knapp
        // unter der Linie, Fußpunkte 1 mV tiefer, „1mV“ darunter (Foto Mattsee)
        const mv = (h - 8) / (def.max - def.min);
        const zero = top + h - 4 - ((0 - def.min) / (def.max - def.min)) * (h - 8);
        const hi = Math.round(zero) + 3, lo = Math.min(top + h - 12, Math.round(zero + 3 + mv));
        this.r.ctx.strokeStyle = pal.ecg; this.r.ctx.lineWidth = 1;
        this.r.ctx.beginPath(); this.r.ctx.moveTo(1, lo + 0.5); this.r.ctx.lineTo(4.5, lo + 0.5); this.r.ctx.lineTo(4.5, hi + 0.5); this.r.ctx.lineTo(13.5, hi + 0.5); this.r.ctx.lineTo(13.5, lo + 0.5); this.r.ctx.lineTo(17, lo + 0.5); this.r.ctx.stroke();
        this.r.t('1mV', 2, lo + 7, pal.ecg, '8px DV');
        if (i === 0) this.drawHeartAndMarkers(d, pal, top, h, tMs, def.label);
      }
      if (def.depth) {
        const yOf = (val: number) => top + h - 4 - ((-val - def.min) / (def.max - def.min)) * (h - 8);
        this.r.t('cm', 6, top + 21, pal[def.color], '8px DV');
        this.r.rect(4, top + 26, 1, yOf(def.depth[def.depth.length - 1]) - top - 26, pal[def.color]);
        for (const dv of def.depth) {
          this.r.rect(4, Math.round(yOf(dv)), 4, 1, pal[def.color]);
          this.r.t(dv.toFixed(1).replace('.', ','), 9, yOf(dv), pal[def.color], '8px DV');
        }
      }
      if (def.scale) {
        const yOf = (val: number) => top + h - 4 - ((val - def.min) / (def.max - def.min)) * (h - 8);
        const sc = pal[def.color];
        this.r.t('mmHg', 3, top + 21, sc, '8px DV');
        this.r.rect(13, top + 26, 1, h - 30, sc);
        this.r.t(String(def.scale[1]), 16, yOf(def.scale[1]), sc, '8px DV');
        this.r.t('0', 16, yOf(0), sc, '8px DV');
      }
      if (def.noncal) this.r.t('NON CAL', x1 / 2, top + h / 2, pal[def.color], 'bold 16px DV', 'center');
    });
  }

  drawHeartAndMarkers(d: Device, pal: Pal, top: number, h: number, tMs: number, label: string) {
    // Herz rechts neben der Ableitungsbeschriftung (GAN Bild 4-2), nie darüber
    this.r.ctx.font = F.curve;
    const hx = Math.max(38, 3 + this.r.ctx.measureText(label).width + 12);
    const b = d.physio.lastQrs(tMs / 1000);
    if (b && tMs / 1000 - b.t < 0.18 && d.monitor.measured.hf !== null) this.r.glyphHeart(hx, top + 10, 14, pal.ecg);
    if (d.s.mode === 'pacer' && d.s.pacer.on && d.s.pacer.intensityMa > 0) {
      // „STIM“ blinkt bei Stimulation, steht bei eingeschaltetem, nicht stimulierendem Schrittmacher (GAN S. 87)
      const stim = d.stimulating(tMs);
      if (!stim || Math.floor(tMs / 400) % 2 === 0) { this.r.glyphHeart(hx + 19, top + 10, 10, pal.ecg); this.r.t('◆STIM', hx + 25, top + 10, pal.ecg, 'bold 12px DV'); }
    }
  }

  /** Strichlierte Linie unter der Kurve: bleibt immer stehen, auch wenn der Strahl darüberschreibt.
   *  Lage = Nulllinie der Kurve, damit die Kurve darauf läuft: EKG isoelektrisch (Mitte), Pleth/CO2 Grundlinie;
   *  CPR: Zielbereich 5,0/6,0 cm (Foto Mattsee). */
  dashedBase(def: ReturnType<CurvePainter['curveDef']>, top: number, h: number, pal: Pal, x1: number) {
    const x0 = 30;
    const yOf = (v: number) => top + h - 4 - ((v - def.min) / (def.max - def.min)) * (h - 8);
    const ys = def.depth ? def.depth.map((dv) => yOf(-dv)) : [yOf(0)];
    this.r.ctx.fillStyle = pal[def.color];
    for (const ny of ys) for (let x = x0; x < x1 - 4; x += 6) this.r.ctx.fillRect(x, Math.round(ny), 3, 1);
  }

  /** Sweep-Darstellung: zeitbasiert, unabhängig von der Bildrate. Löschbalken vor dem Strahl. */
  sweep(key: string, def: ReturnType<CurvePainter['curveDef']>, top: number, h: number, ts: number, pal: Pal, x1 = W) {
    let st = this.r.strips.get(key);
    const x0 = 30; // linker Rand (Beschriftung/Eichzacke)
    const xw = x1 - x0 - 4;
    const pxPerS = def.mmPerS * PX_PER_MM;
    const yOf = (v: number) => top + h - 4 - ((v - def.min) / (def.max - def.min)) * (h - 8);
    if (!st) { st = { key, lastX: 30, lastY: null, phase0: ts }; this.r.strips.set(key, st); this.r.wctx.clearRect(0, top, W, h); }
    const xNow = x0 + (((ts - st.phase0) * pxPerS) % xw);
    let steps = Math.round((xNow - st.lastX + xw) % xw);
    if (steps > xw / 2) steps = 0;
    const g = this.r.wctx;
    const color = pal[def.color];
    g.strokeStyle = color; g.fillStyle = color; g.lineWidth = 1.4;
    const d = this.r.dev();
    for (let k = 1; k <= steps; k++) {
      const x = x0 + ((st.lastX - x0 + k) % xw);
      const t = ts - (steps - k) / pxPerS;
      g.clearRect(x, top, Math.min(14, x1 - x), h); // Löschlücke (Breite gemessen ≈ 14 px, S. 94)
      // EKG: Spitzenwert innerhalb des Pixels (schmale R-Zacken sonst je nach Abtastzeitpunkt zu niedrig)
      let v = def.f(t);
      if (def.ecg && v !== null) for (let j = 1; j < 4; j++) { const u = def.f(t - j / (4 * pxPerS)); if (u !== null && Math.abs(u) > Math.abs(v)) v = u; }
      if (v === null) {
        st.lastY = null; // kein Signal: nur die strichlierte Linie (dashedBase) bleibt sichtbar
        continue;
      }
      const y = Math.max(top + 1, Math.min(top + h - 2, yOf(v)));
      if (def.fill) g.fillRect(x, y, 1, top + h - 4 - y + 1);
      else if (st.lastY !== null && x > x0) { g.beginPath(); g.moveTo(x - 1, st.lastY); g.lineTo(x, y); g.stroke(); }
      st.lastY = y;
      if (def.ecg) {
        // Schrittmacherspikes: grüne senkrechte Linie (GAN S. 86); Marker unter dem Schlag
        const sp = d.physio.spikesBetween(t - 0.5 / pxPerS, t + 0.5 / pxPerS);
        if (sp.length && !def.label.startsWith('DE')) { g.fillStyle = '#00a200'; g.fillRect(x, top + 2, 1, h - 6); g.fillStyle = color; }
        if (key.endsWith('#0')) {
          const bs = d.physio.beatsBetween(t - 0.5 / pxPerS, t + 0.5 / pxPerS).filter((b) => b.kind !== 'Pblocked');
          const showQrs = (d.s.mode === 'manual' && d.s.defi.sync !== 'async') || (d.s.mode === 'pacer' && d.s.pacer.on);
          if (bs.length && showQrs) {
            g.font = '8px DV'; g.textAlign = 'center'; g.textBaseline = 'bottom';
            g.fillText(bs[0].kind === 'Paced' ? '◆▲' : '▲', x, top + h);
          }
        }
      }
    }
    st.lastX = x0 + ((st.lastX - x0 + steps) % xw);
  }

}
