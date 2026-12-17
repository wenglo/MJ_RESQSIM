/** Panels: Defi, Schrittmacher, NIBD, Trend, Ruhe-EKG, Langzeit-EKG (GAN S. 86–100, 120, 145). Teil des Display-Renderers (render.ts). */
import type { ScreenRenderer } from '../render';
import { Device, Lead } from '@resqsim/sim-core';
import { F, GREEN, LAYOUT, PX_PER_MM, Pal, RED, SOFT_CX, W, nibdColors } from './style';

export class PanelPainter {
  constructor(private readonly r: ScreenRenderer) {}

  // ─────────── Defi-Panel (S. 70, 77, 94, 97, 100) ───────────
  drawDefiPanel(d: Device, tMs: number) {
    const s = d.s;
    const df = s.defi;
    const y = 264;
    this.r.rect(0, y, W, 192, RED);
    this.r.t('Defibrillator', 8, y + 26, '#fff', 'bold 17px DV');
    this.r.t(s.mode === 'aed' ? 'AED' : 'Manuell', 8, y + 47, '#fff', 'bold 17px DV');
    this.r.t(`Metronom: ${s.metronome.mode === 'Aus' ? 'aus' : s.metronome.mode}`, 8, y + 66, '#fff', '11px DV');
    if (s.mode === 'manual') {
      const sync = df.sync;
      this.button(8, y + 76, 48, 'ASYNC', sync === 'async');
      this.button(58, y + 76, 44, 'SYNC', sync !== 'async');
      this.r.t(sync === 'auto' ? 'Auto Sync.' : '', 30, y + 103, '#fff', '11px DV');
    }
    // Energiefeld
    // Manuell: Energie wird gewählt (Drehrad aktiv) = weiß mit roter Schrift; bestätigt (Drehrad gedrückt
    // oder Energie-Softkey) = rot mit weißer Schrift und weißem Rand (Originalgerät). AED: feste Energie, immer rot.
    const confirmed = s.mode === 'aed' || !df.energyByWheel;
    const bg = confirmed ? RED : '#fff', fg = confirmed ? '#fff' : RED;
    this.r.rect(211, y + 10, 190, 85, bg);
    if (confirmed) { this.r.frame(211, y + 10, 190, 85, '#fff'); this.r.frame(212, y + 11, 188, 83, '#fff'); }
    const charging = df.phase === 'charging';
    const eCol = df.phase === 'ready' ? fg : charging && Math.floor(tMs / 300) % 2 ? (confirmed ? '#ff9a9a' : '#ff8080') : fg;
    this.r.big(String(d.energy()), 365, y + 50, eCol, 56, 0.82);
    this.r.t('J', 382, y + 70, fg, 'bold 22px DV', 'center');
    // Ladebalken rechts vom Energiefeld (S. 94: schmale Säule)
    this.r.frame(410, y + 10, 14, 112, '#8b0000');
    const lp = d.chargeProgress(tMs);
    if (lp > 0) this.r.rect(412, y + 120 - 108 * lp, 10, 108 * lp, '#fff');
    // Impedanz NIEDRIG / OK / HOCH
    const pads = d.monitor.sensors;
    const imp = pads.pads === 'none' ? null : pads.padsContact ? 'OK' : 'HOCH';
    this.button(211, y + 101, 58, 'NIEDRIG', false, imp === null);
    this.button(277, y + 101, 58, 'OK', imp === 'OK', imp === null);
    this.button(343, y + 101, 58, 'HOCH', imp === 'HOCH', imp === null);
    this.r.t('Impedanz', 306, y + 131, '#fff', '11px DV', 'center');
    // CPR-Timer als Tortendiagramm (ab SW 3.2, GAN S. 72)
    const cycle = String(d.cfg.get('Defi.CPR.interval')) === '3 min' ? 180 : 120;
    const el = df.cprTimerStart === null ? 0 : (tMs - df.cprTimerStart) / 1000;
    const rem = df.cprTimerStart === null ? cycle : Math.max(0, cycle - el);
    const cx = 485, cy = y + 66, r = 55;
    const g = this.r.ctx;
    g.fillStyle = '#fff'; g.beginPath(); g.arc(cx, cy, r, 0, Math.PI * 2); g.fill();
    // Restzeit rot; die abgelaufene Zeit (weiß) wächst von 12 Uhr aus im Uhrzeigersinn
    if (rem > 0) { g.fillStyle = RED; g.beginPath(); g.moveTo(cx, cy); g.arc(cx, cy, r - 2, -Math.PI / 2 + 2 * Math.PI * (1 - rem / cycle), (3 * Math.PI) / 2); g.closePath(); g.fill(); }
    g.strokeStyle = '#fff'; g.lineWidth = 2; g.beginPath(); g.arc(cx, cy, r - 1, 0, Math.PI * 2); g.stroke();
    const mmss = (sec: number) => `${String(Math.floor(sec / 60)).padStart(2, '0')}:${String(Math.floor(sec % 60)).padStart(2, '0')}`;
    // Werte rechtsbündig vor dem Symbol; Symbole weiß gezeichnet (Original: weiße Sanduhr bzw. weißer Blitz)
    this.r.t(mmss(rem), 614, y + 26, '#fff', 'bold 14px DV', 'right');
    this.r.glyphHourglass(623, y + 26, 12, '#fff');
    this.r.t(String(df.shocks), 614, y + 66, '#fff', 'bold 14px DV', 'right');
    this.r.glyphBolt(623, y + 66, 15, '#fff');
    this.r.t(df.lastShockAt === null ? '00:00' : mmss((tMs - df.lastShockAt) / 1000), 614, y + 108, '#fff', 'bold 14px DV', 'right');
    this.r.glyphBolt(623, y + 108, 15, '#fff');
    this.r.rect(5, y + 142, 630, 1, '#fff');
    // Bedienhinweis
    let hint: string;
    if (s.mode === 'aed') {
      // nach „kein Schock“: Meldung so lange wie die Ansage (kein-schock.wav, 1,8 s), dann während des
      // Tortendiagramms „HLW durchführen“ (wie die Ansage), danach „Drücke Analyse-Taste“
      const noShockMsg = df.analysisResult === 'noShock' && df.resultAt !== null && tMs - df.resultAt < 1800;
      hint = df.phase === 'analysing' ? 'Herzrhythmus wird analysiert' : df.phase === 'charging' ? 'Defibrillator wird geladen' : df.phase === 'ready' ? 'Schock abgeben' : noShockMsg ? 'Kein Schock empfohlen' : df.cprTimerStart !== null && rem > 0 ? 'HLW durchführen' : 'Drücke Analyse-Taste';
      if (!d.monitor.padsOn()) hint = 'Therapieelektroden lose';
    } else {
      hint = df.phase === 'charging' ? 'Defibrillator wird geladen' : df.phase === 'ready' ? (df.syncArmedAt !== null ? 'Warte auf R-Zacke …' : 'Bereit zum Schock') : 'Energie wählen/Energie laden';
    }
    this.r.t(hint, W / 2, y + 168, '#fff', 'bold 19px DV', 'center');
  }

  button(x: number, y: number, w: number, label: string, active: boolean, disabled = false) {
    this.r.rect(x, y, w, 19, active ? '#fff' : RED);
    this.r.frame(x, y, w, 19, '#fff');
    this.r.t(label, x + w / 2, y + 10, disabled ? '#e08080' : active ? RED : '#fff', '11px DV', 'center');
  }

  // ─────────── Schrittmacher-Panel (S. 86, 90, 91) ───────────
  drawPacerPanel(d: Device, tMs: number) {
    const p = d.s.pacer;
    const y = 264;
    void tMs;
    this.r.rect(0, y, W, 192, GREEN);
    this.r.t('Schrittmacher', 10, y + 28, '#fff', 'bold 18px DV');
    this.r.t(p.mode, 10, y + 56, '#fff', 'bold 16px DV');
    if (p.mode === 'OVERDRIVE') this.r.t('(OVERDRIVE)', 10, y + 78, '#fff', 'bold 11px DV');
    if (p.paused) this.r.t('PAUSE', 10, y + 100, '#ffdb3a', 'bold 16px DV');
    // Intensität: aktives Feld weiß gefüllt, inaktives nur umrandet
    const box = (x: number, w: number, title: string, val: string, unit: string, active: boolean) => {
      this.r.t(title, x + 2, y + 24, '#fff', 'bold 18px DV');
      if (active) this.r.rect(x, y + 38, w, 90, '#fff'); else this.r.frame(x, y + 38, w, 90, '#fff');
      const col = active ? GREEN : '#fff';
      this.r.big(val, x + w - 74, y + 80, col, 44, 0.82);
      this.r.t(unit, x + w - 70, y + 96, col, 'bold 24px DV');
    };
    box(191, 170, 'Intensität', String(p.intensityMa), 'mA', p.adjust === 'intensity');
    box(417, 189, 'Frequenz', String(p.rate), '/min', p.adjust === 'rate');
    this.r.rect(5, y + 142, 630, 1, '#fff');
    if (d.s.overlay?.k === 'image') return; // dort steht die Bildunterschrift
    if (p.adjust === null) {
      // noch nichts gewählt: mittig, ohne Drehrad-Symbol (Foto Mattsee)
      this.r.t('Intensität/Frequenz wählen', W / 2, y + 168, '#fff', 'bold 19px DV', 'center');
      return;
    }
    const g = this.r.ctx;
    g.fillStyle = '#fff'; g.beginPath(); g.arc(212, y + 168, 11, 0, Math.PI * 2); g.fill();
    g.fillStyle = GREEN; g.beginPath(); g.arc(208, y + 164, 3, 0, Math.PI * 2); g.fill();
    this.r.t(p.adjust === 'intensity' ? 'Intensität wählen' : 'Frequenz wählen', 232, y + 168, '#fff', 'bold 19px DV');
  }

  // ─────────── NIBD-Panel (S. 145, Bild 6-31/6-32; Foto Mattsee 2026-12) ───────────
  drawNibdPanel(d: Device, pal: Pal, tMs: number) {
    const n = d.monitor.nibd;
    const y = 264;
    const c = nibdColors(pal);
    this.r.rect(0, y, W, 192, c.bg);
    this.r.t('NIBD', 12, y + 25, c.fg, 'bold 22px DV');
    this.r.t('mmHg', 12, y + 66, c.fg, 'bold 15px DV');
    // Druckskala: zwei senkrechte Linien, Querstriche bei 0/100/200/300 mit Beschriftung rechts
    const xl = 112, xr = 153, sy0 = y + 135, sy1 = y + 15, sc = (v: number) => sy0 - (v / 300) * (sy0 - sy1);
    if (n.cuff > 0) this.r.rect(xl, sc(Math.min(300, n.cuff)), xr - xl, sy0 - sc(Math.min(300, n.cuff)), c.fg); // aktueller Manschettendruck
    this.r.rect(xl, sy1, 1.5, sy0 - sy1, c.fg);
    this.r.rect(xr, sy1, 1.5, sy0 - sy1, c.fg);
    for (const v of [0, 100, 200, 300]) {
      this.r.rect(xl - 3, sc(v) - 0.75, xr - xl + 11, 1.5, c.fg);
      this.r.t(String(v), xr + 9, sc(v), c.fg, '10px DV');
    }
    this.nibdArrow(99, sc(n.initial), c.fg); // Pfeil auf Höhe des Initialdrucks
    // Werte über den Softkeys: Patientengruppe über [Modus], Initialdruck über [Initial]
    this.r.t(n.mode, SOFT_CX[0], y + 177, c.fg, 'bold 17px DV', 'center');
    if (d.nibdInitialEdit) { this.r.rect(SOFT_CX[1] - 30, y + 166, 60, 22, '#fff'); this.r.t(String(n.initial), SOFT_CX[1], y + 177, c.hi, 'bold 17px DV', 'center'); }
    else this.r.t(String(n.initial), SOFT_CX[1], y + 177, c.fg, 'bold 17px DV', 'center');
    if (n.auto) {
      this.r.t(`${n.intervalMin} min`, SOFT_CX[2], y + 177, c.fg, 'bold 15px DV', 'center');
      const rem = n.nextAt === null ? null : Math.max(0, Math.round(n.nextAt - tMs / 1000));
      this.r.t(rem === null ? '--:--' : `${Math.floor(rem / 60)}:${String(rem % 60).padStart(2, '0')}`, SOFT_CX[3], y + 177, c.fg, 'bold 15px DV', 'center');
    }
    if (d.s.nibdView === 'big') {
      const r = n.last;
      // während der Messung bleibt die Anzeige unverändert (kein mitlaufender Manschettendruck), dann der neue Wert
      if (r) {
        this.r.big(`${r.sys}/${r.dia}`, 560, y + 58, c.fg, 46, 0.85);
        this.r.t(`(${r.map})`, 410, y + 112, c.fg, 'bold 22px DV', 'right');
        this.r.t('★★★'.slice(0, r.quality) + '☆☆☆'.slice(0, 3 - r.quality), 420, y + 112, c.fg, 'bold 18px DV');
        this.r.t(`Letzte: ${r.clock}`, 520, y + 150, c.fg, 'bold 14px DV');
      } else this.r.big('---/---', 560, y + 58, c.fg, 46, 0.85);
      if (n.error) this.r.t(n.error, 400, y + 150, c.err, 'bold 13px DV', 'center');
    } else {
      // Wechselansicht: die letzten 5 Messungen – oben die letzte groß, darunter 4 kleinere (Foto Mattsee)
      const row = (i: number, yy: number, font: string) => {
        const r = n.history[i];
        this.r.t(r ? `${r.sys} / ${r.dia}` : '-- / --', 310, yy, c.fg, font, 'center');
        this.r.t(r ? `(${r.map})` : '(--)', 420, yy, c.fg, font, 'center');
        this.r.t(r ? r.clock : '--:--', 574, yy, c.fg, font, 'center');
      };
      row(0, y + 26, 'bold 20px DV');
      this.r.rect(239, y + 43, 355, 2, c.fg);
      for (let i = 1; i < 5; i++) row(i, y + 59 + (i - 1) * 23, 'bold 15px DV');
    }
  }

  /** Blockpfeil nach rechts (Initialdruck an der Skala) */
  nibdArrow(x: number, y: number, col: string) {
    const g = this.r.ctx;
    g.fillStyle = col;
    g.beginPath();
    g.moveTo(x - 11, y - 4); g.lineTo(x, y - 4); g.lineTo(x, y - 9); g.lineTo(x + 10, y); g.lineTo(x, y + 9); g.lineTo(x, y + 4); g.lineTo(x - 11, y + 4);
    g.closePath(); g.fill();
  }

  // ─────────── Trend (S. 108) ───────────
  drawTrend(d: Device, pal: Pal) {
    const tr = d.trendData();
    const y0 = 73;
    const rows: [string, (x: (typeof tr)[0]) => number | null, number, number, string][] = [
      ['HF', (x) => x.hf, 0, 200, pal.hf], ['SpO2', (x) => x.spo2, 50, 100, pal.spo2], ['PP', (x) => x.pp, 0, 200, pal.spo2], ['NIBD', (x) => x.sys, 0, 250, pal.nibd],
    ];
    if (d.s.panel === 'trendTable') {
      this.r.t('Zeit', 10, y0 + 12, pal.fg, F.dlgHead);
      rows.forEach((r, i) => this.r.t(r[0], 120 + i * 120, y0 + 12, r[4], F.dlgHead));
      const last = tr.filter((_, i) => i % 12 === 0).slice(-14).reverse();
      last.forEach((x, j) => {
        const yy = y0 + 32 + j * 25;
        const dt = new Date(Date.now() - (performance.now() / 1000 - x.t) * 1000);
        this.r.t(`${String(dt.getHours()).padStart(2, '0')}:${String(dt.getMinutes()).padStart(2, '0')}`, 10, yy, pal.fg, F.dlg);
        rows.forEach((r, i) => this.r.t(r[1](x)?.toString() ?? '--', 120 + i * 120, yy, r[4], F.dlg));
      });
      return;
    }
    const h = (455 - y0) / rows.length;
    const span = Math.max(30 * 60, tr.length ? tr[tr.length - 1].t - tr[0].t : 0);
    const tEnd = tr.length ? tr[tr.length - 1].t : 0;
    rows.forEach(([label, get, min, max, col], i) => {
      const top = y0 + i * h;
      if (i) this.r.rect(0, top - 1, W, 2, pal.sep);
      // Kurvenname in der Kopfzeile, Skala darunter auf Höhe ihres Werts (vorher überdeckten sich Name und Höchstwert).
      // ANNAHME: Layout der Trendgrafik (kein Original-Screenshot, GAN Kap. 6.10 ohne Abbildung der Skalen)
      this.r.t(label, 3, top + 10, col, F.curve);
      const yMax = top + 26, yMin = top + h - 8;
      this.r.t(String(max), 34, yMax, col, '8px DV', 'right');
      this.r.t(String(min), 34, yMin, col, '8px DV', 'right');
      const yOf = (v: number) => yMin - ((Math.max(min, Math.min(max, v)) - min) / (max - min)) * (yMin - yMax);
      this.r.ctx.fillStyle = col;
      for (const x of tr) {
        const v = get(x);
        if (v === null) continue;
        const px = 40 + ((x.t - (tEnd - span)) / span) * 560; // rechts Platz für die Zeitspanne
        this.r.ctx.fillRect(px, yOf(v), 2, 2);
      }
      this.r.t(`${Math.round(span / 60)} min`, 636, top + 10, col, '8px DV', 'right');
    });
  }

  // ─────────── R-EKG-Vorschau (GAN 6.4.3, Bild 6-10/6-11) ───────────
  drawRekg(d: Device, pal: Pal, tMs: number) {
    const r = d.s.rekg;
    // immer alle 12 Ableitungen (Bild 6-10); nicht angelegte Ableitungen nur als gestrichelte Grundlinie
    const leads: Lead[] = ['I', 'II', 'III', 'aVR', 'aVL', 'aVF', 'V1', 'V2', 'V3', 'V4', 'V5', 'V6'];
    const y0 = 73, rowH = (431 - y0) / 6;
    const colW = 320;
    const span = colW - 60;
    // 10-s-Vorschau mit 6,25 mm/s: der ganze 10-s-Abschnitt passt in eine Spalte. Nach [Start] steht das gespeicherte EKG.
    const frozen = r.state !== 'preview';
    const end = (frozen ? r.frozenAt : tMs) / 1000;
    const pxPerS = span / 10;
    const g = this.r.ctx;
    // Zellen wie Bild 6-10: helle Trennlinien
    for (let k = 1; k < 6; k++) this.r.rect(0, y0 + k * rowH, W, 1, pal.sep);
    this.r.rect(320, y0, 1, 431 - y0, pal.sep);
    leads.forEach((l, i) => {
      const col = i < 6 ? 0 : 1;
      const x0 = col * colW + 48, top = y0 + (i % 6) * rowH, base = top + rowH * 0.62;
      this.r.t(l, col * colW + 4, top + 9, pal.fg, F.curve);
      const gain = 18 * r.amp;
      if (i === 0) {
        // 1-mV-Eichzacke an Ableitung I
        g.strokeStyle = pal.fg; g.lineWidth = 1; g.beginPath();
        g.moveTo(6, base); g.lineTo(9, base); g.lineTo(9, base - gain); g.lineTo(18, base - gain); g.lineTo(18, base); g.lineTo(21, base); g.stroke();
        this.r.t('1mV', 6, base + 8, pal.fg, '8px DV');
      }
      const recorded = (tt: number) => d.rekgValue(l, tt);
      const missing = frozen ? !Array.from({ length: 20 }, (_, k) => recorded(end - 10 + k / 2)).some((v) => v !== null) : !d.monitor.leadAvailable(l);
      if (missing) {
        g.save(); g.strokeStyle = pal.fg; g.lineWidth = 1; g.setLineDash([4, 4]);
        g.beginPath(); g.moveTo(x0, base); g.lineTo(x0 + span, base); g.stroke(); g.restore();
        return;
      }
      g.strokeStyle = pal.ecg; g.lineWidth = 1; g.lineJoin = 'round'; g.beginPath();
      const yOf = (v: number) => Math.max(top + 2, Math.min(top + rowH - 2, base - v * gain));
      // Ein Bildpunkt umfasst ≈ 10 Abtastwerte (250 Hz bei 26 px/s): Minimum und Maximum je Bildpunkt zeichnen, an einem
      // festen Zeitraster ausgerichtet. Früher ein Wert je Bildpunkt an gleitender Position – schmale R-Zacken wurden
      // je nach Frame getroffen oder verfehlt, die Ableitungen flackerten.
      const endBin = Math.floor(end * pxPerS + 1e-6);
      // Während die Spalte sich füllt, beginnt die Kurve an einem festen Bildpunkt (Beginn der Vorschau). Früher
      // Ende minus abgerundete Dauer: je nach Nachkommaanteil sprang die ganze Kurve bis zu 50×/s um einen Bildpunkt.
      const full = Math.floor(10 * pxPerS);
      const n = frozen ? full : Math.max(0, Math.min(full, endBin - Math.ceil((r.since / 1000) * pxPerS - 1e-6)));
      const dt = 1 / Device.REKG_RATE;
      let started = false;
      for (let x = 0; x <= n; x++) {
        const a = (endBin - n + x) / pxPerS, b = a + 1 / pxPerS;
        let lo = Infinity, hi = -Infinity, tLo = 0, tHi = 0;
        for (let tt = Math.ceil(a / dt - 1e-6) * dt; tt < b - 1e-9; tt += dt) {
          const v = recorded(tt);
          if (v === null) continue;
          if (v < lo) { lo = v; tLo = tt; }
          if (v > hi) { hi = v; tHi = tt; }
        }
        if (lo === Infinity) continue;
        const [first, second] = tLo <= tHi ? [lo, hi] : [hi, lo];
        if (!started) { g.moveTo(x0 + x, yOf(first)); started = true; } else g.lineTo(x0 + x, yOf(first));
        if (second !== first) g.lineTo(x0 + x, yOf(second));
      }
      g.stroke();
    });
    this.r.rect(0, 431, W, 24, this.r.acc.bg);
    this.r.t('6,25 mm/s', 6, 443, this.r.acc.fg, 'bold 14px DV');
    const centre = r.state === 'preview' ? (d.rekgReady(tMs) ? 'Bereit für R-EKG' : 'Vorschau...')
      : r.state === 'done' ? 'R-EKG vermessen' : r.state === 'patient' ? 'R-EKG gespeichert' : 'R-EKG wird vermessen...';
    this.r.t(centre, W / 2, 443, this.r.acc.fg, 'bold 17px DV', 'center');
    this.r.t(r.filter ? '0,05 Hz - 40 Hz' : '0,05 Hz - 150 Hz', 634, 443, this.r.acc.fg, 'bold 14px DV', 'right');
    if (r.amp !== 1) this.r.t(`x${String(r.amp).replace('.', ',')}`, 110, 443, this.r.acc.fg, 'bold 14px DV');
    if (r.state === 'patient') this.drawRekgPatient(d);
  }

  /** Konfigurationsdialog nach [Start]: Geschlecht und Alter, mit [OK] bestätigen (GAN 6.4.3 Schritt 7) */
  drawRekgPatient(d: Device) {
    const r = d.s.rekg;
    const w = 300, h = 110, x = (W - w) / 2, y = 160;
    this.r.rect(x, y, w, h, '#dedbde');
    this.r.rect(x, y, w, 22, this.r.acc.bg);
    this.r.t('Patientendaten R-EKG', x + 6, y + 11, this.r.acc.fg, F.dlgTitle);
    const rows: [string, string][] = [['Geschlecht', r.sex], ['Alter', r.age === null ? '--' : `${r.age} Jahre`]];
    rows.forEach(([k, v], i) => {
      const yy = y + 34 + i * 30;
      this.r.t(k, x + 14, yy + 11, '#000', F.dlg);
      const sel = r.field === i;
      this.r.rect(x + 140, yy, 146, 22, sel ? (r.editing ? '#ffdb3a' : '#ff8000') : '#fff');
      this.r.t(v, x + 148, yy + 11, '#000', F.dlg);
    });
  }

  // ─────────── Langzeit-EKG (S. 129) ───────────
  drawLz(d: Device, pal: Pal, tMs: number) {
    const lz = d.s.lz;
    // oben ein Kurvenfeld der laufenden Überwachung (Ableitung II/DE), darunter Zeit | Zoom | Zeitachse (Bild 6-18)
    this.r.curves.drawCurves(d, pal, tMs, 73, 170, W, 1);
    const g = this.r.ctx;
    const hy = 172, vy = 188;
    this.r.rect(0, hy, W, 16, '#000');
    this.r.t('Zeit', 40, hy + 8, '#fff', 'bold 12px DV', 'center');
    this.r.t('Zoom', 117, hy + 8, '#fff', 'bold 12px DV', 'center');
    this.r.t('Zeitachse', 400, hy + 8, '#fff', 'bold 12px DV', 'center');
    // Symbol rechts: Dreh-/Drückrad bedient die Zeitachse, solange [LZ-EKG] aktiv ist
    if (lz.active) { g.strokeStyle = '#fff'; g.lineWidth = 1.2; g.beginPath(); g.arc(626, hy + 8, 5, 0, Math.PI * 2); g.stroke(); g.fillStyle = '#fff'; g.beginPath(); g.arc(626, hy + 8, 2, 0, Math.PI * 2); g.fill(); }
    this.r.rect(0, vy, W, 18, '#fff');
    this.r.rect(78, vy, 1, 18, '#000'); this.r.rect(156, vy, 1, 18, '#000');
    const { from, latest, to } = d.lzRange(tMs);
    const t0 = lz.t0 ?? latest;
    const c = d.clockDate(t0);
    const hms = `${String(c.getHours()).padStart(2, '0')}:${String(c.getMinutes()).padStart(2, '0')}:${String(c.getSeconds()).padStart(2, '0')}`;
    this.r.t(hms, 6, vy + 9, '#000', '12px DV');
    this.r.t(`${String(lz.speed).replace('.', ',')} mm/s`, 84, vy + 9, '#000', '12px DV');
    // Zeitachse über den gesamten Einsatz; gelber Balken = Beginn der Kaskade
    const ax0 = 166, ax1 = 630;
    const frac = latest > from ? (t0 - from) / (latest - from) : 1;
    this.r.rect(Math.round(ax0 + frac * (ax1 - ax0)) - 2, vy + 1, 4, 16, '#ffc000');
    // Kaskade: 4 aufeinanderfolgende Kurvenfelder, weiße Kurve auf Schwarz
    const y0 = 206, y1 = LAYOUT.soft.y, rowH = (y1 - y0) / 4;
    this.r.rect(0, y0, W, y1 - y0, '#000');
    const rowS = Device.lzRowS(lz.speed);
    const pxPerS = 586 / rowS; // Kurvenfelder schließen lückenlos aneinander an
    const lead = d.monitor.autoLead();
    const gain = 10 * PX_PER_MM * 0.5; // 0,5 cm/mV
    const ecgFrom = from / 1000, nowS = Math.min(tMs, to) / 1000;
    for (let r = 0; r < 4; r++) {
      const top = y0 + r * rowH, base = top + rowH * 0.62;
      const rs = t0 / 1000 + r * rowS;
      g.strokeStyle = '#fff'; g.lineWidth = 1; g.beginPath();
      let pen = false;
      for (let x = 0; x <= 586; x++) {
        const tt = rs + x / pxPerS;
        if (tt < ecgFrom || tt > nowS) { pen = false; continue; } // vor Einsatzbeginn / noch nicht aufgezeichnet
        const v = d.monitor.ecg(lead, tt);
        if (v === null) { pen = false; continue; }
        const y = Math.max(top + 2, Math.min(top + rowH - 2, base - v * gain));
        if (!pen) { g.moveTo(52 + x, y); pen = true; } else g.lineTo(52 + x, y);
      }
      g.stroke();
      if (r === 0) {
        this.r.t(lead === 'DE' ? 'DE' : 'II', 6, top + 9, '#fff', F.curve);
        g.strokeStyle = '#fff'; g.beginPath();
        g.moveTo(26, base); g.lineTo(29, base); g.lineTo(29, base - gain); g.lineTo(38, base - gain); g.lineTo(38, base); g.lineTo(41, base); g.stroke();
        this.r.t('1mV', 26, base + 8, '#fff', '8px DV');
      }
    }
  }

}
