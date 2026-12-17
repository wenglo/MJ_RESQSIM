/** Statuszeile: Uhr, Alarmmeldung, Module, Akkus, Funk (Foto Mattsee, GAN S. 42). Teil des Display-Renderers (render.ts). */
import type { ScreenRenderer } from '../render';
import { AlarmRecord, Device, Link } from '@resqsim/sim-core';
import { ALARM_W, F, PAL, PRIO_BG, Pal, W, hms, nowHms } from './style';

export class StatusPainter {
  constructor(private readonly r: ScreenRenderer) {}

  // ─────────── Status-/Alarmzeile (S. 39 Bild 4-2, S. 29 Bild 3-16) ───────────
  drawStatus(d: Device, pal: Pal, tMs: number) {
    const s = d.s;
    const alarms = d.alarms.list(); // enthält die Modul-Systemalarme (quittierbar)
    const top = d.alarms.topActive(); // während der Alarmunterdrückung keine Alarmmeldung
    this.r.rect(0, 0, W, 25, pal.statusBg);
    const fg = pal.statusFg;
    if (d.alarms.suppressed(tMs / 1000)) {
      // Alarmunterdrückung (Taste Alarm lang): durchgestrichenes Alarmdreieck und „Alarm unterdrückt: 111 s“
      // links in der Statuszeile (Foto Mattsee 2026-12-14)
      const left = d.alarms.suppressedUntil - tMs / 1000;
      this.alarmTriangleCrossed(10, 13, fg);
      // Schrift wie die übrige Statuszeile, endet vor dem Uhrsymbol (x 236)
      const txt = Number.isFinite(left) ? `Alarm unterdrückt: ${Math.max(0, Math.ceil(left))} s` : 'Alarm unterdrückt';
      let px = 17; // wie die übrige Statuszeile (F.status), nicht fett (Original)
      for (; px > 11; px--) { this.r.ctx.font = `${px}px DV`; if (this.r.ctx.measureText("Alarm unterdrückt: 888 s").width <= 228 - 19) break; } // feste Größe, unabhängig von der Restzeit
      this.r.clipText(txt, 19, 13, fg, `${px}px DV`, 228 - 19);
    } else if (top) {
      // Alarmmeldung über die linke Hälfte der Statuszeile, weiße Schrift auf Alarmfarbe (Foto Mattsee)
      this.r.rect(0, 0, ALARM_W, 25, PRIO_BG[top.priority]);
      const n = alarms.filter((a) => a.active && !a.acknowledged).length;
      this.alarmTriangle(10, 13, '#fff');
      const marks = top.priority === 'high' ? '!!!' : top.priority === 'medium' ? '!!' : '!';
      this.r.t(marks, 19, 13, '#fff', 'bold 16px DV');
      this.r.ctx.font = 'bold 16px DV';
      const mx = 19 + this.r.ctx.measureText(marks).width + 7;
      this.r.clipText(`${top.text}${n > 1 ? ` (${n})` : ''}`, mx, 13, '#fff', F.status, ALARM_W - mx - 4);
    } else {
      this.r.clipText(s.patientName || 'Pat.ID n/a', 4, 13, fg, F.status, 222 - 4);
    }
    // Uhrzeit und Einsatzzeit (Sanduhr, m:ss) im 5-s-Wechsel (GAN S. 39, Foto Mattsee)
    const showClock = Math.floor(tMs / 5000) % 2 === 0;
    const run = Math.max(0, Math.floor((tMs - s.poweredOnAt) / 1000));
    const runTxt = run >= 3600 ? hms(run) : `${Math.floor(run / 60)}:${String(run % 60).padStart(2, '0')}`;
    if (!top) {
      if (showClock) this.clockIcon(236, 13, fg, false); else this.hourglass(236, 13, fg);
      this.r.t(showClock ? nowHms() : runTxt, 249, 13, fg, F.status);
    }
    this.commsIcons(d, fg, tMs);
    // Stromversorgung: Netzstecker bzw. Akku mit Restlaufzeit
    if (s.modules.mains) this.plug(452, 13, fg); else this.battery(448, 6, fg, s.modules.batt.mon);
    const mins = Math.round((Math.min(s.modules.batt.mon, s.modules.batt.defi) / 100) * 520);
    this.r.t(s.modules.mains ? `${s.modules.batt.mon} %` : `${mins} min`, 463, 13, fg, F.status);
    this.moduleIcon(d, 548, 12.5, fg, tMs);
  }

  /** Symbole der Datenschnittstellen (GAN Anhang A): Offline-Modus (Flugzeug), Funknetz, Bluetooth, R-EKG-Übertragung.
   *  Blinkend = Verbindung wird aufgebaut; Kreuz = nicht möglich; Strich = vom Anwender getrennt */
  commsIcons(d: Device, fg: string, tMs: number) {
    const c = d.comms;
    const blinkOn = Math.floor(tMs / 500) % 2 === 0;
    const g = this.r.ctx;
    // Plätze links und rechts der SIM-Marke (384–414), vor dem Akku (448)
    const slots = [351, 368, 424, 440];
    let si = 0;
    const next = () => slots[Math.min(si++, slots.length - 1)];
    let x = next();
    const mark = (st: string, cx: number) => {
      g.strokeStyle = fg; g.lineWidth = 1.6;
      if (st === 'failed') { g.beginPath(); g.moveTo(cx - 5, 6); g.lineTo(cx + 5, 20); g.moveTo(cx + 5, 6); g.lineTo(cx - 5, 20); g.stroke(); }
      if (st === 'disconnected') { g.beginPath(); g.moveTo(cx - 6, 20); g.lineTo(cx + 6, 6); g.stroke(); }
    };
    if (c.offline) {
      // Flugzeug
      g.fillStyle = fg;
      g.beginPath();
      g.moveTo(x - 7, 13); g.lineTo(x + 7, 13); g.lineTo(x + 8, 11.5); g.lineTo(x + 2, 11.5); g.lineTo(x - 2, 5); g.lineTo(x - 4, 5); g.lineTo(x - 1, 11.5);
      g.lineTo(x - 5, 11.5); g.lineTo(x - 7, 9); g.lineTo(x - 8, 9); g.lineTo(x - 7, 13);
      g.lineTo(x - 8, 17); g.lineTo(x - 7, 17); g.lineTo(x - 5, 14.5); g.lineTo(x - 1, 14.5); g.lineTo(x - 4, 21); g.lineTo(x - 2, 21); g.lineTo(x + 2, 14.5); g.lineTo(x + 8, 14.5); g.closePath(); g.fill();
      x = next();
    }
    if (c.tm !== 'none' && (c.tm !== 'connecting' || blinkOn)) { this.antenna(x, 13, fg); mark(c.tm, x); x = next(); }
    else if (c.tm === 'connecting') x = next();
    const bt = c.btPending ? 'connecting' : c.bt;
    if (bt !== 'none' && (bt !== 'connecting' || blinkOn)) {
      // Bluetooth-Rune
      g.strokeStyle = fg; g.lineWidth = 1.5;
      g.beginPath(); g.moveTo(x - 4, 8.5); g.lineTo(x + 4, 16.5); g.lineTo(x, 20.5); g.lineTo(x, 5.5); g.lineTo(x + 4, 9.5); g.lineTo(x - 4, 17.5); g.stroke();
      mark(bt, x); x = next();
    } else if (bt === 'connecting') x = next();
    if (c.rekgTx) {
      // R-EKG-Übertragung: Blatt mit Zacke; Haken = erfolgreich, Kreuz = fehlgeschlagen
      g.strokeStyle = fg; g.lineWidth = 1.2;
      g.strokeRect(x - 6, 6, 12, 14);
      g.beginPath(); g.moveTo(x - 5, 14); g.lineTo(x - 2, 14); g.lineTo(x - 1, 9); g.lineTo(x + 1, 18); g.lineTo(x + 2, 14); g.lineTo(x + 5, 14); g.stroke();
      if (c.rekgTx.state === 'ok') { g.lineWidth = 2; g.beginPath(); g.moveTo(x + 3, 19); g.lineTo(x + 6, 22); g.lineTo(x + 11, 15); g.stroke(); }
      if (c.rekgTx.state === 'fail') mark('failed', x);
      if (c.rekgTx.state === 'running' && !blinkOn) this.r.rect(x - 7, 5, 14, 16, PAL[d.s.colors].statusBg);
    }
  }

  plug(x: number, y: number, c: string) {
    const g = this.r.ctx;
    g.fillStyle = c;
    g.fillRect(x - 2.5, y - 7, 1.5, 4); g.fillRect(x + 1, y - 7, 1.5, 4);
    g.beginPath(); g.moveTo(x - 4.5, y - 3); g.lineTo(x + 4.5, y - 3); g.lineTo(x + 4.5, y + 1); g.lineTo(x + 1.5, y + 4); g.lineTo(x - 1.5, y + 4); g.lineTo(x - 4.5, y + 1); g.closePath(); g.fill();
    g.fillRect(x - 0.75, y + 4, 1.5, 4);
  }

  hourglass(x: number, y: number, c: string) {
    const g = this.r.ctx;
    g.strokeStyle = c; g.fillStyle = c; g.lineWidth = 1.2;
    g.beginPath(); g.moveTo(x - 4, y - 6); g.lineTo(x + 4, y - 6); g.lineTo(x - 4, y + 6); g.lineTo(x + 4, y + 6); g.closePath(); g.stroke();
    g.beginPath(); g.moveTo(x - 2, y + 5); g.lineTo(x + 2, y + 5); g.lineTo(x, y + 2); g.closePath(); g.fill();
  }

  alarmTriangle(x: number, y: number, c: string) {
    const g = this.r.ctx;
    g.strokeStyle = c; g.lineWidth = 1.3;
    g.beginPath(); g.moveTo(x, y - 6); g.lineTo(x + 6.5, y + 5); g.lineTo(x - 6.5, y + 5); g.closePath(); g.stroke();
  }

  prioBox(x: number, y: number, p: AlarmRecord['priority']) {
    const bg = p === 'high' ? '#c50000' : p === 'medium' ? '#7b7b00' : '#0000a5';
    const fg = p === 'high' ? '#ffdb3a' : '#ffffff';
    this.r.rect(x, y, 28, 19, bg);
    this.r.t(p === 'high' ? '!!!' : p === 'medium' ? '!!' : '!', x + 14, y + 10, fg, 'bold 14px DV', 'center');
  }

  clockIcon(x: number, y: number, c: string, stopwatch: boolean) {
    const g = this.r.ctx;
    g.strokeStyle = c; g.lineWidth = 1.2;
    g.beginPath(); g.arc(x, y, 6, 0, Math.PI * 2); g.stroke();
    g.beginPath(); g.moveTo(x, y); g.lineTo(x + (stopwatch ? 0 : 3), y - 4); g.stroke();
    if (stopwatch) { g.beginPath(); g.moveTo(x - 2, y - 8); g.lineTo(x + 2, y - 8); g.stroke(); }
  }

  /** Alarmdreieck mit Kreuz: Alarme unterdrückt (Foto Mattsee) */
  alarmTriangleCrossed(x: number, y: number, c: string) {
    this.alarmTriangle(x, y, c);
    const g = this.r.ctx;
    g.beginPath(); g.moveTo(x - 4.5, y - 1); g.lineTo(x + 6.5, y + 5); g.moveTo(x + 4.5, y - 1); g.lineTo(x - 6.5, y + 5); g.stroke();
  }

  antenna(x: number, y: number, c: string) {
    const g = this.r.ctx;
    g.strokeStyle = c; g.lineWidth = 1.5;
    g.beginPath(); g.moveTo(x, y - 2); g.lineTo(x, y + 8); g.stroke();
    g.beginPath(); g.arc(x, y - 3, 4, Math.PI * 0.8, Math.PI * 2.2); g.stroke();
  }

  battery(x: number, y: number, c: string, pct: number) {
    this.r.frame(x, y + 1, 8, 13, c);
    this.r.rect(x + 2, y - 1, 4, 2, c);
    const h = Math.round((pct / 100) * 9);
    this.r.rect(x + 2, y + 12 - h, 4, h, c);
  }

  /**
   * Verbindungszustand der Module (GAN Tab. 4-2, Fotos Mattsee): drei runde Plaketten Monitoreinheit (Person),
   * Patientenbox (Ring mit Punkt) und Defibrillator/Schrittmacher (Herz mit Blitz). Plakette in Schriftfarbe der
   * Statuszeile, Motiv in deren Hintergrundfarbe (hell: schwarz/weiß, dunkel: weiß/grau).
   * Verbindung: Balken = Infrarot (mechanisch), Wellen = Funk, „=“ = Ad-hoc, „X“ = keine Verbindung (Ad-hoc),
   * ausgegraute Plakette = Modul nicht verfügbar. Wellen/Balken blinken beim Verbindungsaufbau (nicht simuliert).
   */
  moduleIcon(d: Device, _x: number, y: number, fg: string, tMs: number) {
    void tMs;
    const m = d.s.modules;
    const pal = PAL[d.s.colors];
    // Motivfarbe: hell = Hintergrund der Statuszeile, dunkel = dunkelgrau auf weißer Plakette (Foto)
    const bg = pal.statusFg === '#ffffff' ? '#55585c' : pal.statusBg;
    const g = this.r.ctx;
    const R = 9.5;
    const cx = [557, 592, 627];
    const off = (l: Link) => l === 'none' && !m.adhoc;
    const disc = (x: number, dim: boolean) => {
      g.fillStyle = dim ? pal.statusBg : fg; g.beginPath(); g.arc(x, y, R, 0, Math.PI * 2); g.fill();
      if (dim) { g.strokeStyle = '#8a8a8a'; g.lineWidth = 1.2; g.stroke(); }
    };
    const link = (x1: number, x2: number, l: Link, dir: 1 | -1) => {
      g.fillStyle = fg; g.strokeStyle = fg;
      if (l === 'ir' && !m.adhoc) { g.fillRect(x1, y - 2.5, x2 - x1, 5); return; }
      if (l === 'ir' || (l === 'radio' && m.adhoc)) { g.fillRect(x1 + 1, y - 3.5, x2 - x1 - 2, 2); g.fillRect(x1 + 1, y + 1.5, x2 - x1 - 2, 2); return; }
      if (l === 'radio') {
        g.lineWidth = 1.3;
        const mid = (x1 + x2) / 2;
        for (let k = -1; k <= 1; k++) { const ax = mid + k * 4 + dir * 5; g.beginPath(); g.arc(ax, y, 5.5, dir > 0 ? Math.PI * 0.72 : -Math.PI * 0.28, dir > 0 ? Math.PI * 1.28 : Math.PI * 0.28); g.stroke(); }
        return;
      }
      if (m.adhoc) this.r.t('X', (x1 + x2) / 2, y + 0.5, fg, 'bold 13px DV', 'center');
    };
    link(cx[0] + R - 1, cx[1] - R + 1, m.pbox, 1);
    link(cx[1] + R - 1, cx[2] - R + 1, m.defi, -1);
    // Monitoreinheit: Person (Kopf + Schultern)
    disc(cx[0], false);
    g.fillStyle = bg;
    g.beginPath(); g.arc(cx[0], y - 3.6, 2.9, 0, Math.PI * 2); g.fill();
    g.beginPath(); g.moveTo(cx[0] - 6.5, y + 6.2); g.lineTo(cx[0] - 6.5, y + 3); g.quadraticCurveTo(cx[0] - 6, y - 0.4, cx[0] - 2.5, y - 0.4); g.lineTo(cx[0] + 2.5, y - 0.4); g.quadraticCurveTo(cx[0] + 6, y - 0.4, cx[0] + 6.5, y + 3); g.lineTo(cx[0] + 6.5, y + 6.2); g.closePath(); g.fill();
    // Patientenbox: Ring mit Punkt und Kappe
    const pOff = off(m.pbox);
    disc(cx[1], pOff);
    const pc = pOff ? '#8a8a8a' : bg;
    g.strokeStyle = pc; g.fillStyle = pc; g.lineWidth = 1.8;
    g.beginPath(); g.arc(cx[1], y + 1.2, 4.2, 0, Math.PI * 2); g.stroke();
    g.beginPath(); g.arc(cx[1], y + 1.2, 1.3, 0, Math.PI * 2); g.fill();
    g.beginPath(); g.moveTo(cx[1] - 7.2, y - 1.5); g.quadraticCurveTo(cx[1], y - 10.5, cx[1] + 7.2, y - 1.5); g.quadraticCurveTo(cx[1], y - 5.2, cx[1] - 7.2, y - 1.5); g.fill();
    // Defibrillator/Schrittmacher: Herz mit Blitz
    const dOff = off(m.defi);
    disc(cx[2], dOff);
    const hx = cx[2], hc = dOff ? '#8a8a8a' : bg;
    g.fillStyle = hc;
    g.beginPath(); g.arc(hx - 3.4, y - 2.2, 3.9, 0, Math.PI * 2); g.fill();
    g.beginPath(); g.arc(hx + 3.4, y - 2.2, 3.9, 0, Math.PI * 2); g.fill();
    g.beginPath(); g.moveTo(hx - 7.1, y - 0.6); g.lineTo(hx + 7.1, y - 0.6); g.lineTo(hx, y + 7.2); g.closePath(); g.fill();
    g.fillStyle = dOff ? pal.statusBg : fg;
    g.beginPath(); g.moveTo(hx + 1.6, y - 4.5); g.lineTo(hx - 2.6, y + 1); g.lineTo(hx + 0.2, y + 1); g.lineTo(hx - 1.6, y + 5.5); g.lineTo(hx + 2.8, y - 0.6); g.lineTo(hx + 0.1, y - 0.6); g.closePath(); g.fill();
  }

}
