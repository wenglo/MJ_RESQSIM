/** Parameterfelder: oben, unten (Standard), rechts (Intensiv), Alarmgrenzen und Alarmfarben. Teil des Display-Renderers (render.ts). */
import type { ScreenRenderer } from '../render';
import { Device, LimitKey, ibpChannel, paramLimitKey } from '@resqsim/sim-core';
import { BOTTOM, F, LAYOUT, PRIO_BG, Pal, RIGHT, W, hms, nowHms } from './style';

export class ParamPainter {
  constructor(private readonly r: ScreenRenderer) {}

  // ─────────── Parameterfelder (S. 51, Bild 6-34) ───────────
  paramColor(id: string, pal: Pal, d?: Device) {
    // IBD-Kanäle rot, Hirndruck braun (GAN Bild 6-37; Farbzuordnung nach Messort ANNAHME)
    const ch = ibpChannel(id);
    if (ch) return d?.ibpLabels[ch - 1] === 'ICP' ? pal.icp : pal.ibp;
    if (id === 'HF') return pal.hf;
    if (id === 'SpO2' || id === 'PP' || id === 'Pi') return pal.spo2;
    if (id.startsWith('NIBD')) return pal.nibd;
    if (id === 'CO2' || id === 'AF') return pal.co2;
    if (id === 'CPR') return pal.cpr;
    return pal.temp;
  }

  drawParams(d: Device, pal: Pal, tMs: number) {
    const s = d.s;
    const v = d.view();
    const items = d.focusItems();
    const P = LAYOUT.params;
    this.r.rect(0, P.y + P.h, W, 2, pal.sep);
    v.params.slice(0, 5).forEach((id, i) => {
      const x = i * P.w;
      const focused = s.focus !== null && items[s.focus]?.kind === 'param' && items[s.focus].id === id;
      this.drawParamField(d, pal, id, x, P.y, P.w - 1, P.h, focused, tMs);
      if (i) this.r.rect(x - 1, P.y, 1, P.h, pal.sep);
    });
  }

  // ─────────── Ansicht „Standard“: vier große Felder unten (Foto Mattsee) ───────────
  drawParamsBottom(d: Device, pal: Pal, tMs: number) {
    const v = d.view();
    const items = d.focusItems();
    const y = BOTTOM.y, h = LAYOUT.soft.y - y, w = W / BOTTOM.n;
    this.r.rect(0, y - 1, W, 1, pal.sep);
    v.params.slice(0, BOTTOM.n).forEach((id, i) => {
      const x = Math.round(i * w);
      const focused = d.s.focus !== null && items[d.s.focus]?.kind === 'param' && items[d.s.focus].id === id;
      this.drawParamBig(d, pal, id, x, y, Math.round(w) - 1, h, focused, tMs);
      if (i) this.r.rect(x - 1, y, 1, h, pal.sep);
    });
  }

  /** Feldfarbe/-hintergrund inkl. Alarmumkehr (GAN S. 29) */
  fieldColors(d: Device, pal: Pal, id: string, focused: boolean) {
    const lk = paramLimitKey(id);
    let col = this.paramColor(id, pal, d);
    let bg = focused ? pal.focus : pal.bg;
    const vk = this.violatedKey(d, lk);
    if (vk && !d.defibMode()) { bg = PRIO_BG[d.alarms.priorityOf(vk)]; col = '#fff'; } // Feld in Alarmfarbe, weiße Schrift
    return { col, bg, lim: lk ? d.alarms.limits[lk] : null };
  }

  /** verletzte Grenze des Feldes; bei NIBD/IBD systolisch oder diastolisch */
  violatedKey(d: Device, lk: LimitKey | null): LimitKey | null {
    if (!lk) return null;
    if (d.alarms.violated(lk)) return lk;
    const dia = lk.endsWith('sys') ? (lk.replace('sys', 'dia') as LimitKey) : null;
    return dia && d.alarms.violated(dia) ? dia : null;
  }

  alarmGlyph(d: Device, id: string, x: number, y: number, col: string, size: number) {
    const lk = paramLimitKey(id === 'MAD' ? 'NIBD' : id);
    const off = d.defibMode() || (lk ? !d.alarms.limits[lk].on : false);
    if (off) { this.r.glyphBell(x, y, size - 3, col, true); return; }
    // Alarmsymbol: Dreieck mit Glocke (umrandet)
    const g = this.r.ctx;
    const r = size / 2;
    g.strokeStyle = col; g.lineWidth = 1.1;
    g.beginPath(); g.moveTo(x, y - r); g.lineTo(x + r * 1.05, y + r * 0.8); g.lineTo(x - r * 1.05, y + r * 0.8); g.closePath(); g.stroke();
    g.beginPath(); g.arc(x, y + r * 0.15, r * 0.32, Math.PI, 0); g.lineTo(x + r * 0.32, y + r * 0.5); g.lineTo(x - r * 0.32, y + r * 0.5); g.closePath(); g.stroke();
  }

  limits(id: string, lim: { high: number | null; low: number | null } | null, xr: number, y1: number, y2: number, col: string) {
    if (!lim || id.startsWith('NIBD') || ibpChannel(id)) return;
    const fmt = (v: number | null) => (v === null ? '--' : id.startsWith('T') ? v.toFixed(1).replace('.', ',') : String(v));
    this.r.t(fmt(lim.high), xr, y1, col, F.limit, 'right');
    this.r.t(fmt(lim.low), xr, y2, col, F.limit, 'right');
  }

  /** kein Messwert: zwei gefüllte Balken („▬ ▬“) wie am Gerät */
  noValue(cx: number, cy: number, bw: number, bh: number, gap: number, col: string) {
    this.r.rect(Math.round(cx - gap / 2 - bw), Math.round(cy - bh / 2), bw, bh, col);
    this.r.rect(Math.round(cx + gap / 2), Math.round(cy - bh / 2), bw, bh, col);
  }

  /** große Ziffern zentriert */
  bigC(s: string, cx: number, yMid: number, color: string, digitH: number, xScale = 0.82) {
    const c = this.r.ctx;
    c.font = `bold ${Math.round(digitH / 0.729)}px DVC`;
    this.r.big(s, cx + (c.measureText(s).width * xScale) / 2, yMid, color, digitH, xScale);
  }

  stars(q: number | undefined) {
    const n = q ?? 0;
    return '★★★'.slice(0, n) + '☆☆☆'.slice(0, 3 - n);
  }

  unitOf(id: string) {
    if (ibpChannel(id)) return 'mmHg';
    return ({ HF: '1/min', SpO2: '%', PP: '1/min', NIBD: 'mmHg', MAD: 'mmHg', CO2: 'mmHg', AF: '1/min', T1: '°C', T2: '°C', Pi: '' } as Record<string, string>)[id] ?? '';
  }

  drawParamBig(d: Device, pal: Pal, id: string, x: number, y: number, w: number, h: number, focused: boolean, tMs: number) {
    const { col, bg, lim } = this.fieldColors(d, pal, id, focused);
    this.r.rect(x, y, w, h, bg);
    this.r.t(id, x + 6, y + 19, col, 'bold 19px DV');
    // IBD: Messort zwischen Kanal und Einheit (GAN Bild 6-37)
    this.r.t(this.unitOf(id), x + 6, ibpChannel(id) ? y + 58 : y + 43, col, '9px DV');
    this.alarmGlyph(d, id, x + w - 11, y + 10, col, 13);
    this.limits(id, lim, x + w - 6, y + 29, y + 42, col);
    const cx = x + w / 2, cy = y + 109;
    const v = this.paramValue(d, id);
    const ibpCh = ibpChannel(id);
    if (ibpCh) {
      this.r.t(`(${d.ibpLabels[ibpCh - 1]})`, x + 6, y + 41, col, 'bold 13px DV');
      if (v.text === 'NON CAL') { this.r.t('NON CAL', cx, cy - 10, col, 'bold 22px DV', 'center'); return; }
      this.bigC(v.text, cx - 2, y + 87, col, 28, 0.9);
      if (v.sub) this.r.t(v.sub, cx, y + 117, col, '19px DV', 'center');
      return;
    }
    if (id === 'NIBD') {
      const n = d.monitor.nibd;
      this.bigC(v.text, cx - 2, y + 87, col, 28, 0.9);
      if (v.sub) this.r.t(v.sub, x + 43, y + 117, col, '19px DV', 'center');
      if (n.phase === 'idle') this.r.t(this.stars(v.stars).split('').join(' '), x + 111, y + 117, col, '17px DV', 'center');
      if (n.auto && n.nextAt !== null) {
        const rem = Math.max(0, Math.round(n.nextAt - tMs / 1000));
        this.r.t(`${Math.floor(rem / 60)}:${String(rem % 60).padStart(2, '0')}`, x + 6, y + 60, col, '11px DV');
      }
      return;
    }
    if (id === 'SpO2') {
      const q = d.monitor.measured.spo2Quality;
      this.r.frame(x + 46, y + 38, 60, 9, col);
      if (q > 0) this.r.rect(x + 48, y + 40, Math.round(56 * q), 5, col);
    }
    if (v.text === '--') this.noValue(cx, cy, 17, 11, 8, col);
    else this.bigC(v.text, cx, cy - 4, col, 52, 0.82);
  }

  // ─────────── Ansicht „Intensiv“: Parameterspalte rechts (Foto Mattsee) ───────────
  drawParamsRight(d: Device, pal: Pal, tMs: number) {
    const v = d.view();
    const items = d.focusItems();
    const y0 = 25, y1 = LAYOUT.soft.y, x = RIGHT.x;
    this.r.rect(x - 1, y0, 1, y1 - y0, pal.sep);
    const n = RIGHT.rows;
    v.params.slice(0, n).forEach((id, i) => {
      const top = Math.round(y0 + ((y1 - y0) * i) / n);
      const bot = Math.round(y0 + ((y1 - y0) * (i + 1)) / n);
      const focused = d.s.focus !== null && items[d.s.focus]?.kind === 'param' && items[d.s.focus].id === id;
      this.drawParamSide(d, pal, id, x, top, RIGHT.w, bot - top - 1, focused, tMs);
      this.r.rect(x, bot - 1, RIGHT.w, 1, pal.sep);
    });
  }

  drawParamSide(d: Device, pal: Pal, id: string, x: number, y: number, w: number, h: number, focused: boolean, tMs: number) {
    const fc = this.fieldColors(d, pal, id === 'MAD' ? 'NIBD' : id, focused);
    const { bg, lim } = fc;
    let col = fc.col;
    if (id === 'Uhrzeit' || id === 'Stoppuhr') col = focused ? '#000' : pal.fg;
    this.r.rect(x, y, w, h, bg);
    const lbl = 'bold 13px DV';
    const yb = y + h - 7;
    if (id === 'Uhrzeit' || id === 'Stoppuhr') {
      this.r.t(id, x + 5, y + 10, col, lbl);
      if (id === 'Uhrzeit') this.r.status.clockIcon(x + w - 10, y + 10, col, false);
      else this.r.status.clockIcon(x + w - 10, y + 11, col, true);
      const txt = id === 'Uhrzeit' ? nowHms() : hms(Math.floor(d.stopwatchMs(tMs) / 1000));
      this.r.t(txt, x + w / 2 + 6, y + h / 2 + 9, col, 'bold 19px DVC', 'center');
      return;
    }
    this.alarmGlyph(d, id, x + w - 10, y + 9, col, 12);
    const v = this.paramValue(d, id);
    const ibpCh = ibpChannel(id);
    if (ibpCh) {
      this.r.t(id, x + 5, y + 10, col, lbl);
      this.r.t(`(${d.ibpLabels[ibpCh - 1]})`, x + 5, y + 24, col, 'bold 11px DV');
      this.r.t('mmHg', x + 5, yb, col, '9px DV');
      if (v.text === 'NON CAL') { this.r.t('NON CAL', x + 84, y + h / 2 + 1, col, 'bold 12px DV', 'center'); return; }
      this.r.t(v.text, x + 84, y + 12, col, v.text === '--/--' ? 'bold 13px DV' : 'bold 16px DVC', 'center');
      if (v.sub) this.r.t(v.sub, x + 84, y + 32, col, '14px DV', 'center');
      return;
    }
    if (id === 'NIBD') {
      const n = d.monitor.nibd;
      this.r.t('NIBD', x + 5, y + 10, col, lbl);
      this.r.t('mmHg', x + 5, yb, col, '9px DV');
      this.r.t(v.text, x + 82, y + 12, col, v.text === '--/--' ? 'bold 13px DV' : 'bold 16px DVC', 'center');
      if (v.sub) this.r.t(v.sub, x + 62, y + 32, col, '14px DV', 'center');
      if (n.phase === 'idle') this.r.t(this.stars(v.stars), x + w - 4, y + 32, col, '12px DV', 'right');
      return;
    }
    if (id === 'MAD') {
      const map = d.monitor.nibd.last?.map ?? null;
      this.r.t('NIBD☆', x + 5, y + 9, col, 'bold 12px DV');
      this.r.t('MAD ☆', x + 5, y + 23, col, 'bold 12px DV');
      this.r.t('mmHg☆', x + 5, y + 37, col, '9px DV');
      if (map === null) this.noValue(x + 77, y + h / 2 + 2, 9, 4, 3, col);
      else this.r.big(String(map), x + w - 26, y + h / 2 + 2, col, 21, 0.82);
      return;
    }
    if (id === 'AF') {
      this.r.t('AF', x + 5, y + 10, col, lbl);
      this.r.t('CO2', x + 5, y + 24, col, lbl);
    } else this.r.t(id, x + 5, y + 10, col, lbl);
    this.r.t(this.unitOf(id), x + 5, yb, col, '9px DV');
    if (id === 'SpO2') {
      const q = d.monitor.measured.spo2Quality;
      this.r.frame(x + 18, y + h - 12, 28, 8, col);
      if (q > 0) this.r.rect(x + 20, y + h - 10, Math.round(24 * q), 4, col);
    }
    this.limits(id, lim, x + w - 3, y + 23, y + 36, col);
    if (v.text === '--') this.noValue(x + 77, y + h / 2 - 1, 9, 4, 3, col);
    else this.r.big(v.text, x + w - 26, y + h / 2, col, 22, v.text.length > 2 ? 0.74 : 0.82);
  }

  paramValue(d: Device, id: string): { text: string; sub?: string; stars?: number } {
    const m = d.monitor.measured;
    const dash = '--';
    const ch = ibpChannel(id);
    if (ch) {
      const st = d.monitor.ibpStatus(ch);
      // nicht kalibriert (auch während der 5-s-Kalibrierung): „NON CAL“ (GAN S. 151)
      if (st === 'noncal' || st === 'cal') return { text: 'NON CAL' };
      const v = m.ibp[ch - 1];
      return v ? { text: `${v.sys}/${v.dia}`, sub: `(${v.mean})` } : { text: '--/--', sub: '(--)' };
    }
    const num = (v: number | null) => (v === null ? dash : String(v));
    switch (id) {
      case 'HF': return { text: m.hf === null ? dash : m.hf === 0 && d.physio.state.rhythm === 'ASY' ? '0' : String(m.hf) };
      case 'SpO2': return { text: num(m.spo2) };
      case 'PP': return { text: num(m.pp) };
      case 'CO2': return { text: num(m.etco2) };
      case 'AF': return { text: num(m.af) };
      case 'CPR': return { text: num(d.monitor.cprRate()) };
      case 'Pi': return { text: m.pi === null ? dash : m.pi.toFixed(1).replace('.', ',') };
      case 'T1': return { text: m.t1 === null ? '--,-' : m.t1.toFixed(1).replace('.', ',') };
      case 'T2': return { text: m.t2 === null ? '--,-' : m.t2.toFixed(1).replace('.', ',') };
      case 'NIBD': {
        const n = d.monitor.nibd;
        if (!n.last) return { text: '--/--', sub: '(--)', stars: 0 };
        return { text: `${n.last.sys}/${n.last.dia}`, sub: `(${n.last.map})`, stars: n.last.quality };
      }
    }
    return { text: dash };
  }

  drawParamField(d: Device, pal: Pal, id: string, x: number, y: number, w: number, h: number, focused: boolean, tMs: number) {
    const lk = paramLimitKey(id);
    const lim = lk ? d.alarms.limits[lk] : null;
    const violated = lk ? d.alarms.violated(lk) : false;
    let col = this.paramColor(id, pal, d);
    let bg = focused ? pal.focus : pal.bg;
    const vk = violated ? lk : this.violatedKey(d, lk);
    if (vk && !d.defibMode()) { bg = PRIO_BG[d.alarms.priorityOf(vk)]; col = '#fff'; } // Feld in Alarmfarbe, weiße Schrift
    this.r.rect(x, y, w, h, bg);
    // zweizeilige Beschriftung: „AF / CO2“ (AF aus der Kapnografie), „CPR / Freq.“ (Foto Mattsee)
    const label = id === 'CPR' ? 'CPR' : id;
    this.r.t(label, x + 3, y + 9, col, F.paramLabel);
    if (id === 'AF') this.r.t('CO2', x + 3, y + 23, col, F.paramLabel);
    if (id === 'CPR') this.r.t('Freq.', x + 3, y + 23, col, F.paramLabel);
    const ibpCh = ibpChannel(id);
    // IBD: Kanal, darunter Messort in Klammern, dann mmHg (GAN Bild 6-37)
    if (ibpCh) this.r.t(`(${d.ibpLabels[ibpCh - 1]})`, x + 3, y + 23, col, F.paramLabel);
    const unit = ibpCh ? 'mmHg' : { HF: '1/min', SpO2: '%', PP: '1/min', NIBD: 'mmHg', CO2: 'mmHg', AF: '1/min', T1: '°C', T2: '°C', Pi: '', CPR: '1/min' }[id] ?? '';
    this.r.t(unit, x + 3, y + 40, col, F.paramUnit);
    // Alarmsymbol: Glocke / durchgestrichen im Defi-Modus oder bei Alarm AUS
    const off = d.defibMode() || (lim ? !lim.on : false);
    if (id === 'CPR') this.r.t('100', x + w - 4, y + 39, col, F.limit, 'right'); // Zielfrequenz (Foto Mattsee), kein Alarm
    else if (off) this.r.glyphBell(x + w - 12, y + 9, 11, col, true);
    else this.r.t('△', x + w - 12, y + 9, col, 'bold 14px DV', 'center');
    // NIBD und IBD: nur das Alarmsymbol, keine Grenzwerte im Feld (GAN Bild 6-37)
    if (lim && !id.startsWith('NIBD') && !ibpChannel(id)) {
      const fmt = (v: number | null) => (v === null ? '--' : id.startsWith('T') ? v.toFixed(1).replace('.', ',') : String(v));
      this.r.t(fmt(lim.high), x + w - 4, y + 24, col, F.limit, 'right');
      this.r.t(fmt(lim.low), x + w - 4, y + 39, col, F.limit, 'right');
    }
    const v = this.paramValue(d, id);
    if (ibpCh) {
      if (v.text === 'NON CAL') this.r.t('NON CAL', x + w / 2 + 10, y + 26, col, 'bold 13px DV', 'center');
      else {
        this.r.bigFit(v.text, x + 44, x + w - 20, y + 14, col, 15, 0.8);
        if (v.sub) this.r.bigFit(v.sub, x + 36, x + w - 38, y + 33, col, 15, 0.8);
      }
      return;
    }
    if (id === 'NIBD') {
      const n = d.monitor.nibd;
      // Wert rechts neben „NIBD“ (bis vor das Alarmsymbol), MAD rechts neben „mmHg“ und links der Sterne
      this.r.bigFit(v.text, x + 40, x + w - 19, y + 14, col, 15, 0.8);
      if (v.sub) this.r.bigFit(v.sub, x + 36, x + 78, y + 33, col, 15, 0.8);
      if (v.stars !== undefined && n.phase === 'idle') this.r.t('★★★'.slice(0, v.stars) + '☆☆☆'.slice(0, 3 - v.stars), x + 81, y + 34, col, '12px DV');
      if (n.auto && n.nextAt !== null) {
        const rem = Math.max(0, Math.round(n.nextAt - tMs / 1000));
        this.r.t(`${Math.floor(rem / 60)}:${String(rem % 60).padStart(2, '0')}`, x + 3, y + 25, col, F.paramUnit);
      }
      return;
    }
    if (id === 'SpO2') {
      // Signalqualitätsbalken (S. 51)
      const q = d.monitor.measured.spo2Quality;
      this.r.frame(x + 20, y + 35, 40, 9, col);
      this.r.rect(x + 22, y + 37, Math.round(36 * q), 5, col);
    }
    this.r.big(v.text, x + (lim ? w - 25 : w - 6), y + 24, col, 28, v.text.length > 2 ? 0.74 : 0.82);
  }

}
