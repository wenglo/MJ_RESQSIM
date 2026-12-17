/** Überlagerungen: Hauptmenü, Kontextmenüs, Dialoge, Listen, Übersichten, Bilder (GAN Kap. 4, 8, 10). Teil des Display-Renderers (render.ts). */
import type { ScreenRenderer } from '../render';
import { Device, EVENTS_PRESET, LIMIT_RANGES, LIST_TITLES, LimitKey, TEXT_CHARS, dialogById } from '@resqsim/sim-core';
import { ALARM_W, BOTTOM, F, GREEN, LAYOUT, Pal, RED, RIGHT, SOFT_CX, W, menuItems, subItems } from './style';

export class OverlayPainter {
  constructor(private readonly r: ScreenRenderer) {}

  // ─────────── Overlays ───────────
  drawOverlay(d: Device, pal: Pal, tMs: number) {
    const o = d.s.overlay;
    if (!o) return;
    switch (o.k) {
      case 'mainMenu': return this.drawMainMenu(d, pal);
      case 'ctx': return this.drawCtx(d, pal);
      case 'skCtx': return this.drawSkCtx(d, pal);
      case 'config': return this.drawConfig(d, pal);
      case 'alarmHistory': return this.drawAlarmHistory(d, pal, tMs);
      case 'info': return this.drawInfo(o.title, o.lines);
      case 'image': return this.drawImage(d, o.id, o.text);
      case 'eventList': return this.drawEventList(o.idx, !!d.lastManualEvent());
      case 'einsatz': return this.drawEinsatz(d, o.idx);
      case 'rekgList': return this.drawRekgList(d, o.e, o.idx);
      case 'list': return this.drawList(d, tMs);
    }
  }

  menuList(items: string[], sel: number, x: number, y: number, w: number, arrow = true) {
    const M = LAYOUT.menu;
    items.forEach((it, i) => {
      const yy = y + i * M.row;
      this.r.rect(x, yy, w, M.row, i === sel ? '#ff8000' : '#dedbde');
      this.r.rect(x, yy + M.row - 1, w, 1, '#c5c2c5');
      if (arrow) this.r.t('◂', x + 6, yy + M.row / 2, '#000', '11px DV');
      this.r.t(it, x + w / 2 + 6, yy + M.row / 2, '#000', F.menu, 'center');
    });
    this.r.frame(x, y, w, items.length * M.row, '#c5c2c5');
  }

  drawMainMenu(d: Device, pal: Pal) {
    const o = d.s.overlay as Extract<NonNullable<Device['s']['overlay']>, { k: 'mainMenu' }>;
    const M = LAYOUT.menu;
    void pal;
    const items = menuItems();
    this.menuList(items, o.sub ?? o.idx, M.x, M.y, M.w);
    if (o.sub !== null) {
      const sub = subItems(o.sub);
      const y = Math.min(M.y + o.sub * M.row, 455 - sub.length * M.row);
      this.menuList(sub, o.subIdx, M.x - 170, y, 168, false);
    }
  }

  /** Lage eines Kurven-/Parameterfelds in der aktuellen Ansicht (für die Position des Kontextmenüs) */
  fieldRect(d: Device, kind: string, id: string): { x: number; y: number; w: number; h: number } {
    const s = d.s;
    const v = d.view();
    const lay = s.mode === 'monitor' && !s.panel ? v.layout ?? 'top' : 'top';
    if (kind === 'param') {
      const i = Math.max(0, v.params.indexOf(id));
      if (lay === 'bottom') return { x: i * (W / BOTTOM.n), y: BOTTOM.y, w: W / BOTTOM.n, h: LAYOUT.soft.y - BOTTOM.y };
      if (lay === 'right') { const rh = (LAYOUT.soft.y - 25) / RIGHT.rows; return { x: RIGHT.x, y: 25 + i * rh, w: RIGHT.w, h: rh }; }
      return { x: i * LAYOUT.params.w, y: LAYOUT.params.y, w: LAYOUT.params.w, h: LAYOUT.params.h };
    }
    const ids = s.mode === 'monitor' ? v.curves : v.curves.slice(0, 2);
    const i = Math.max(0, ids.indexOf(id));
    const y0 = lay === 'top' ? LAYOUT.curves.y : 25;
    const y1 = lay === 'bottom' ? BOTTOM.y : lay === 'right' ? LAYOUT.soft.y : s.mode !== 'monitor' || s.panel === 'nibd' ? 263 : LAYOUT.curves.end;
    const n = Math.max(1, ids.length);
    const rh = (y1 - y0 - (n - 1) * 2) / n;
    return { x: 0, y: y0 + i * (rh + 2), w: lay === 'right' ? RIGHT.x : W, h: rh };
  }

  /** Parameter-/Kurvenkontextmenü (GAN S. 51–52, Foto Mattsee): Zeilen mit ⊙ sind mit dem Drehrad veränderbar */
  drawCtx(d: Device, pal: Pal) {
    const o = d.s.overlay as Extract<NonNullable<Device['s']['overlay']>, { k: 'ctx' }>;
    const [kind, id] = o.target.split(':');
    const rows = d.ctxRowsFor(o);
    const f = this.fieldRect(d, kind, id);
    const w = 190, rh = 27, h = rows.length * rh;
    let x: number, y: number;
    if (kind === 'curve') { x = 44; y = f.y + 15; }
    else if (f.x >= RIGHT.x) { x = RIGHT.x - w - 4; y = f.y; }
    else { x = Math.min(W - w - 4, f.x + 10); y = f.y + 15; }
    y = Math.max(27, Math.min(LAYOUT.soft.y - h - 2, y));
    void pal;
    rows.forEach((r, i) => {
      const yy = y + i * rh;
      const sel = i === o.idx;
      this.r.rect(x, yy, w, rh, sel ? (o.editing ? '#ffdb3a' : '#ff8000') : '#d6e6f2');
      this.r.rect(x, yy + rh - 1, w, 1, '#aac4d8');
      this.r.t(r.label, x + w / 2 - 6, yy + rh / 2 + 1, '#000', '17px DV', 'center');
      if (r.editable) this.dialIcon(x + w - 17, yy + rh / 2, sel && o.editing);
    });
    this.r.frame(x, y, w, h, '#8aa4b8');
  }

  /** Drehrad-Symbol ⊙ (veränderbarer Wert); gefüllt, solange der Wert mit dem Drehrad geändert wird */
  dialIcon(x: number, y: number, active = false) {
    const g = this.r.ctx;
    g.strokeStyle = '#000'; g.lineWidth = 1.2; g.fillStyle = '#000';
    g.beginPath(); g.arc(x, y, 7, 0, Math.PI * 2);
    if (active) { g.fill(); return; }
    g.stroke();
    g.beginPath(); g.arc(x - 2, y + 2, 1.8, 0, Math.PI * 2); g.fill();
    g.beginPath(); g.moveTo(x + 4, y - 7); g.lineTo(x + 7, y - 4); g.stroke();
  }

  drawSkCtx(d: Device, pal: Pal) {
    const o = d.s.overlay as Extract<NonNullable<Device['s']['overlay']>, { k: 'skCtx' }>;
    const items = d.skCtxItems(o.which);
    const slot = { QRS: 0, Ansichten: 1, Trend: 2, Metronom: 0 }[o.which];
    const rh = 24, w = 138;
    const x = Math.max(2, Math.min(W - w - 2, SOFT_CX[slot] - w / 2)); // Liste über der Funktionstaste
    const y = 456 - items.length * rh;
    void pal;
    items.forEach((it, i) => {
      const yy = y + i * rh;
      this.r.rect(x, yy, w, rh, i === o.idx ? '#ff8000' : '#dedbde');
      this.r.rect(x, yy + rh - 1, w, 1, '#c5c2c5');
      this.r.t(it, x + w / 2, yy + rh / 2, '#000', F.ctx, 'center');
    });
    this.r.frame(x, y, w, items.length * rh, '#8c8a8c');
  }

  dialogFrame(title: string) {
    const D = LAYOUT.dialog;
    this.r.rect(D.x, D.y, D.w, D.h, '#dedbde');
    this.r.rect(D.x, D.y, D.w, D.title, this.r.acc.bg);
    this.r.t(title, D.x + 6, D.y + 11, this.r.acc.fg, F.dlgTitle);
  }

  drawConfig(d: Device, pal: Pal) {
    const o = d.s.overlay as Extract<NonNullable<Device['s']['overlay']>, { k: 'config' }>;
    const def = dialogById(o.id)!;
    const D = LAYOUT.dialog;
    void pal;
    this.dialogFrame(def.title);
    const fields = d.configFields(o);
    if (def.layout === 'limits' && o.tab === 0) return this.drawLimits(d, o.field, o.editing);
    if (def.layout === 'views' && o.tab === 2) return this.drawViews(d, o.field);
    // Gruppenkästen in 3 Spalten (S. 158–193)
    const colX = [D.x + 7, D.x + 157, D.x + 307];
    const colY = [D.y + 30, D.y + 30, D.y + 30];
    const cw = 142, rh = 16;
    let idx = 0;
    const tab = def.tabs[o.tab];
    const groups = [...tab.groups].sort((a, b) => a.col - b.col);
    for (const g of groups) {
      const x = colX[g.col], y = colY[g.col];
      // nicht lizenzierte Option (Bild 7-10 „HES Pro“): Kasten grau, Titel hell mit ✕
      const off = !!g.license && !d.licenses[g.license];
      this.r.rect(x, y, cw, 18, off ? '#c6c3c6' : '#000');
      this.r.t(g.title, x + 3, y + 9, off ? '#e7e7e7' : '#fff', F.dlgHead);
      if (off) {
        const c = this.r.ctx; c.strokeStyle = '#e7e7e7'; c.lineWidth = 1.6; c.beginPath();
        c.moveTo(x + cw - 12, y + 5); c.lineTo(x + cw - 4, y + 13); c.moveTo(x + cw - 4, y + 5); c.lineTo(x + cw - 12, y + 13); c.stroke();
      }
      if (g.locked) this.r.glyphLock(x + cw - 8, y + 9, '#fff');
      this.r.rect(x, y + 18, cw, g.fields.length * rh + 4, off ? '#d6d3d6' : '#fff');
      g.fields.forEach((f, i) => {
        const yy = y + 20 + i * rh;
        const sel = idx === o.field;
        const locked = g.locked && d.s.user !== 'BETREIBER';
        if (sel) this.r.rect(x + 1, yy, cw - 2, rh, o.editing ? '#ffdb3a' : '#ff8000');
        const col = (locked || off) && !sel ? (off ? '#b5b2b5' : '#9c9a9c') : '#000';
        this.r.t(f.label, x + 4, yy + rh / 2, col, F.dlg);
        const val = d.configValue(fields[idx].key);
        if (f.kind.k === 'check') {
          this.r.rect(x + cw - 15, yy + 3, 10, 10, '#fff'); this.r.frame(x + cw - 15, yy + 3, 10, 10, col);
          if (val) this.r.t('✓', x + cw - 10, yy + rh / 2, col, 'bold 11px DV', 'center');
        } else if (f.kind.k !== 'action') {
          const unit = f.kind.k === 'num' && f.kind.unit ? ` ${f.kind.unit}` : '';
          const txt = val === null ? '--' : `${String(val)}${unit}`;
          this.r.t(txt, x + cw - 5, yy + rh / 2, col, F.dlg, 'right');
        }
        idx++;
      });
      colY[g.col] = y + 18 + g.fields.length * rh + 4 + 10;
    }
    void fields;
  }

  drawLimits(d: Device, sel: number, editing: boolean) {
    const D = LAYOUT.dialog;
    const keys = Object.keys(LIMIT_RANGES);
    const pos: Record<string, [number, number]> = {
      HF: [0, 0], SpO2: [0, 1], PP: [0, 2], NIBDsys: [1, 0], NIBDdia: [1, 0.5], CO2: [1, 1.5], AF: [1, 2.5], T1: [1, 3.5], T2: [1, 4.5],
      // dritte Spalte P1–P4 je sys/dia (GAN Bild 7-17)
      ...Object.fromEntries([0, 1, 2, 3].flatMap((i) => [[`P${i + 1}sys`, [2, i * 1.5]], [`P${i + 1}dia`, [2, i * 1.5 + 0.5]]])),
    };
    let i = 0;
    for (const k of keys) {
      const [col, row] = pos[k];
      const x = D.x + 7 + col * 150, y = D.y + 31 + row * 50;
      const r = LIMIT_RANGES[k];
      const lim = d.alarms.limits[k as LimitKey];
      // NIBD und P1–P4: Kasten mit zwei Zeilen sys/dia
      const pair = k.startsWith('NIBD') || /^P\d/.test(k);
      const isDia = pair && k.endsWith('dia');
      if (!isDia) {
        this.r.rect(x, y, 142, 20, '#000');
        this.r.t(pair ? `${k.replace(/sys$/, '')} mmHg` : `${r.label} ${r.unit}`, x + 3, y + 10, '#fff', F.dlgHead);
        this.r.rect(x, y + 20, 142, pair ? 44 : 22, '#fff');
      }
      // dia-Zeile 22 px unter sys (Kasten 44 px hoch; dia-Feld liegt eine halbe Zeile = 25 px tiefer)
      const yy = isDia ? y + 28 : y + 31;
      if (pair) this.r.t(isDia ? 'dia' : 'sys', x + 14, yy, '#000', F.dlg);
      (['low', 'high'] as const).forEach((side, j) => {
        const bx = x + (pair ? 40 : 2) + j * (pair ? 50 : 70);
        const isSel = sel === i;
        if (isSel) this.r.rect(bx, yy - 9, pair ? 48 : 68, 19, editing ? '#ffdb3a' : '#ff8000');
        const v = lim[side];
        const fmt = v === null ? '--' : k.startsWith('T') ? v.toFixed(1).replace('.', ',') : String(v);
        this.r.glyphArrow(bx + 7, yy, side === 'high', '#000');
        this.r.t(fmt, bx + 13, yy, '#000', F.dlg);
        i++;
      });
    }
    this.r.t('[SIM] SpCO/SpHb/SpMet: Option nicht nachgebildet', D.x + 310, D.y + 320, '#666', '9px DV', 'center');
  }

  drawViews(d: Device, sel: number) {
    const D = LAYOUT.dialog;
    d.views.forEach((v, i) => {
      const x = D.x + 7 + (i % 3) * 150, y = D.y + 30 + Math.floor(i / 3) * 100;
      this.r.rect(x, y, 142, 18, '#000');
      this.r.t(v.name, x + 3, y + 9, '#fff', F.dlgHead);
      this.r.rect(x, y + 18, 142, 66, '#fff');
      if (sel === i) this.r.frame(x, y, 142, 84, '#ff8000', 2);
      this.r.glyphCheckbox(x + 134, y + 9, i === d.s.view, '#fff');
      const wrap = (s: string, yy: number) => this.r.t(s, x + 4, yy, '#000', '10px DV');
      wrap(`Kurven: ${v.curves.slice(0, 3).join(', ')},`, y + 28);
      wrap(v.curves.slice(3).join(', '), y + 41);
      wrap(`Parameter: ${v.params.slice(0, 2).join(', ')},`, y + 56);
      wrap(v.params.slice(2).join(', '), y + 69);
    });
  }

  /** Alarmhistorie: klappt aus der Status-/Alarmzeile oben links auf (aktiver Bereich 1 unter der Taste Alarm,
   *  GAN Bild 4-5), Zeilen wie Bild 3-16 – Prioritätskästchen, Meldung, Uhrzeit des Auftretens (S. 38); die letzten
   *  8 Alarme sichtbar (S. 29), Höhe nach Anzahl, Auswahl orange */
  drawAlarmHistory(d: Device, pal: Pal, tMs: number) {
    const list = d.alarms.list();
    void pal; void tMs;
    const x = 0, y = LAYOUT.status.h, w = ALARM_W, rh = 24;
    const rows = Math.max(1, Math.min(8, list.length));
    const h = rows * rh + 4;
    this.r.rect(x, y, w, h, '#dedbde');
    this.r.frame(x, y, w, h, '#8c8a8c');
    if (!list.length) { this.r.t('Keine Alarme', x + 8, y + 2 + rh / 2, '#000', F.dlg); return; }
    const sel = (d.s.overlay as { idx?: number } | null)?.idx ?? 0;
    const first = Math.max(0, Math.min(sel - 7, list.length - 8)); // Auswahl bleibt sichtbar
    list.slice(first, first + 8).forEach((a, j) => {
      const i = first + j;
      const ry = y + 2 + j * rh;
      this.r.rect(x + 2, ry, w - 4, rh - 2, i === sel ? '#ff8000' : '#dedbde');
      if (j) this.r.rect(x + 2, ry - 1, w - 4, 1, '#fff');
      this.r.status.prioBox(x + 3, ry + 1, a.priority);
      const dt = new Date(Date.now() - (performance.now() / 1000 - a.since) * 1000);
      const time = `${String(dt.getHours()).padStart(2, '0')}:${String(dt.getMinutes()).padStart(2, '0')}:${String(dt.getSeconds()).padStart(2, '0')}`;
      this.r.t(time, x + w - 6, ry + 11, '#000', F.dlg, 'right');
      this.r.ctx.font = F.dlg;
      const tw = this.r.ctx.measureText(time).width;
      this.r.clipText(a.text, x + 36, ry + 11, a.sticky ? '#c50000' : a.active ? '#000' : '#666', 'bold 14px DV', w - 36 - tw - 14);
    });
  }

  /** Listenfenster (Schulung SW 3.1: Ziel wählen, Verbindungen, Netzwerke, Ansichten bearbeiten, Daten bearbeiten) */
  drawList(d: Device, tMs: number) {
    const o = d.s.overlay as Extract<NonNullable<Device['s']['overlay']>, { k: 'list' }>;
    const D = LAYOUT.dialog;
    this.dialogFrame(LIST_TITLES[o.id]);
    const rows = d.listRows(o);
    const x = D.x + 6, w = D.w - 12, top = D.y + D.title + 6;
    const editH = o.edit ? 40 : 0;
    const bottom = D.y + D.h - 6 - editH;
    this.r.rect(x, top, w, bottom - top, '#fff');
    this.r.frame(x, top, w, bottom - top, '#8c8a8c');
    const F15 = '14px DV';
    if (o.id === 'webMsg') {
      // eine Nachricht je Seite, Blättern mit [◄]/[►] (GAN Bild 9-12)
      const m = d.comms.webMessages[o.idx];
      if (!m) return;
      this.r.rect(x, top, w, 20, '#000');
      this.r.t(`webMessage Nr. ${m.nr}  (${o.idx + 1}/${d.comms.webMessages.length})`, x + 4, top + 10, '#fff', F.dlgHead);
      this.r.t(rows[o.idx]?.right ?? '', x + w - 4, top + 10, '#fff', F.dlgHead, 'right');
      const g = this.r.ctx;
      g.font = F15;
      const words = m.text.split(/\s+/);
      let line = '', yy = top + 34;
      for (const wd of words) {
        const next = line ? `${line} ${wd}` : wd;
        if (g.measureText(next).width > w - 12 && line) { this.r.t(line, x + 6, yy, '#000', F15); line = wd; yy += 19; }
        else line = next;
      }
      if (line) this.r.t(line, x + 6, yy, '#000', F15);
      return;
    }
    // Kopfzeile mit Schloss bei Listen, die nur der BETREIBER ändert
    const head: Partial<Record<string, [string, string]>> = { tmBook: ['Name / Ziel', 'Typ'], tmTarget: ['Name / Ziel', 'Typ'], btTarget: ['Name/Ziel', 'Typ/PIN'], btConns: ['Name/Ziel', 'Typ/PIN'], btDisconnect: ['Name/Ziel', 'Typ/PIN'], tmNetworks: ['Prio  Name/Typ', 'Modus'] };
    let y = top;
    const h = head[o.id];
    if (h) {
      this.r.t(h[0], x + 4, y + 9, '#000', '11px DV');
      this.r.t(h[1], x + w - 16, y + 9, '#000', '11px DV', 'right');
      this.r.glyphLock(x + w - 8, y + 9, '#000');
      this.r.rect(x, y + 17, w, 1, '#8c8a8c');
      y += 18;
    }
    const two = rows.some((r) => r.sub !== undefined);
    const rh = two ? 32 : 21;
    const fit = Math.max(1, Math.floor((bottom - y) / rh));
    const first = Math.max(0, Math.min(o.idx - fit + 1, rows.length - fit));
    const valX = x + (o.id === 'patient' ? 150 : 150);
    rows.slice(first, first + fit).forEach((r, j) => {
      const i = first + j;
      const yy = y + j * rh;
      const sel = i === o.idx;
      if (r.disabled) this.r.rect(x + 1, yy, w - 2, rh, '#e6e3e6');
      if (sel) this.r.rect(x + 1, yy, w - 2, rh, '#ff8000');
      const col = r.disabled && !sel ? '#a5a3a5' : '#000';
      const editHere = sel && o.edit;
      const cursor = Math.floor(tMs / 400) % 2 === 0 ? '_' : ' ';
      const ly = two ? yy + 9 : yy + rh / 2;
      if (editHere && r.value === undefined) this.r.t(`${o.edit!.value}${cursor}`, x + 4, ly, col, 'bold 14px DV');
      else this.r.t(r.label, x + 4, ly, col, F15);
      if (r.value !== undefined) {
        const v = editHere ? `${o.edit!.value}${cursor}` : r.value;
        if (sel && o.editing) { this.r.rect(valX - 3, yy + 2, 160, rh - 4, '#fff'); this.r.frame(valX - 3, yy + 2, 160, rh - 4, '#000'); }
        this.r.t(v, valX, ly, col, editHere || (sel && o.editing) ? 'bold 14px DV' : F15);
      }
      if (r.right) this.r.t(r.right, x + w - 6, ly, col, '12px DV', 'right');
      if (r.sub !== undefined) this.r.t(r.sub, x + 18, yy + 24, col, '12px DV');
      if (r.subRight) this.r.t(r.subRight, x + w - 6, yy + 24, col, '12px DV', 'right');
    });
    if (o.edit) {
      // Zeichenleiste: Drehen wählt, Drücken übernimmt; Strich vor dem gewählten Zeichen (Schulung SW 3.1)
      const ey = D.y + D.h - editH;
      this.r.rect(D.x, ey, D.w, editH, this.r.acc.bg);
      const N = Math.min(36, TEXT_CHARS.length);
      const cw = (D.w - 16) / N;
      const k0 = Math.max(0, Math.min(TEXT_CHARS.length - N, o.edit.ci - N + 6));
      for (let k = k0; k < k0 + N; k++) {
        const ch = o.edit.caps ? TEXT_CHARS[k].toUpperCase() : TEXT_CHARS[k];
        const cx = D.x + 8 + (k - k0) * cw + cw / 2;
        if (k === o.edit.ci) { this.r.rect(cx - cw / 2 - 1, ey + 8, cw + 2, editH - 16, '#fff'); this.r.t(ch, cx, ey + editH / 2, this.r.acc.hi, 'bold 14px DV', 'center'); }
        else this.r.t(ch, cx, ey + editH / 2, this.r.acc.fg, 'bold 13px DV', 'center');
      }
    }
    if (o.confirm) {
      const bw = 240, bh = 60, bx = D.x + (D.w - bw) / 2, by = D.y + (D.h - bh) / 2;
      this.r.rect(bx, by, bw, bh, '#dedbde');
      this.r.frame(bx, by, bw, bh, '#000', 2);
      this.r.t(o.confirm === 'delete' ? 'Eintrag löschen?' : 'Eintrag kopieren?', bx + bw / 2, by + bh / 2, '#000', 'bold 15px DV', 'center');
    }
  }

  drawInfo(title: string, lines: [string, string][]) {
    const D = LAYOUT.dialog;
    this.dialogFrame(title);
    lines.forEach(([k, v], i) => {
      this.r.t(k, D.x + 12, D.y + 40 + i * 20, '#000', F.dlg);
      this.r.t(v, D.x + D.w - 12, D.y + 40 + i * 20, '#000', F.dlg, 'right');
    });
  }

  /** Vorkonfigurierte Ereignisse (GAN Bild 8-3): Kopf mit Fahne, zwei Spalten auf Grau, gewählte Zeile orange */
  drawEventList(sel: number, canDelete: boolean) {
    const rh = 24, cw = 150, w = cw * 2, x = (W - w) / 2, y = 121;
    const g = this.r.ctx;
    this.r.rect(x, y, w, rh + EVENTS_PRESET.length * rh, '#d6d3d6');
    // Kopfzeile: Fahne + Titel, darunter feine Trennlinie
    g.fillStyle = '#000'; g.strokeStyle = '#000'; g.lineWidth = 1.4;
    g.beginPath(); g.moveTo(x + 7, y + 19); g.lineTo(x + 10, y + 5); g.stroke();
    g.beginPath(); g.moveTo(x + 10, y + 5); g.lineTo(x + 18, y + 9); g.lineTo(x + 9, y + 12); g.closePath(); g.fill();
    this.r.t('Manuelles Ereignis hinzufügen', x + 22, y + rh / 2, '#000', '14px DV');
    this.r.rect(x, y + rh - 1, w, 1, '#8c8a8c');
    EVENTS_PRESET.forEach((name, i) => {
      const yy = y + rh + i * rh;
      if (i === sel) this.r.rect(x, yy, cw, rh - 1, '#ff8000');
      this.r.rect(x, yy + rh - 1, w, 1, '#efefef'); // helle Zeilentrennung
      this.r.t(name, x + 4, yy + rh / 2, '#000', '14px DV');
    });
    this.r.rect(x + cw, y + rh, 1, EVENTS_PRESET.length * rh, '#efefef'); // Spaltentrennung
    // „Letztes löschen“: grau, solange kein manuelles Ereignis gespeichert ist; sonst anwählbar (letzter Eintrag)
    const dy = y + rh + (EVENTS_PRESET.length - 1) * rh;
    const delSel = sel === EVENTS_PRESET.length;
    if (delSel) this.r.rect(x + cw + 1, dy, cw - 1, rh - 1, '#ff8000');
    this.r.t('Letztes löschen', x + cw + 6, dy + rh / 2, canDelete ? '#000' : '#a5a3a5', '14px DV');
  }

  /** Kopf einer Übersicht (GAN Bild 8-5/8-6): blauer Titelbalken mit Anzahl, Speicher, Status */
  overviewBar(title: string, count: number) {
    this.r.rect(0, 25, W, 24, this.r.acc.bg);
    this.r.t(title, 3, 37, this.r.acc.fg, 'bold 13px DV');
    this.r.t(`Anzahl: ${count}`, 300, 37, this.r.acc.fg, 'bold 13px DV');
    this.r.t('Speicher: 97 % frei', 405, 37, this.r.acc.fg, 'bold 13px DV');
    this.r.t('Bereit...', 566, 37, this.r.acc.fg, 'bold 13px DV');
  }

  tableHead(cols: { x: number; w: number; label: string }[], y: number) {
    this.r.rect(0, y, W, 24, '#000');
    for (const c of cols) {
      this.r.t(c.label, c.x + c.w / 2, y + 12, '#fff', 'bold 12px DV', 'center');
      this.r.rect(c.x + c.w - 1, y, 1, 24, '#fff');
    }
  }

  /** Symbole der Spalte „Daten“ (GAN Tabelle 8-2) */
  glyphData(kind: 'rekg' | 'cpr' | 'defi', x: number, y: number) {
    const g = this.r.ctx;
    g.strokeStyle = '#000'; g.fillStyle = '#000'; g.lineWidth = 1.3;
    if (kind === 'cpr') {
      // Helfer über dem Patienten (Reanimation)
      g.beginPath(); g.arc(x, y - 5.5, 2, 0, Math.PI * 2); g.fill();
      g.fillRect(x - 2.5, y - 3, 5, 5);
      g.fillRect(x - 6, y + 3, 12, 3);
      g.fillRect(x + 5, y + 2, 2.5, 2.5);
      return;
    }
    g.setLineDash([2.2, 1.6]); g.beginPath(); g.arc(x, y, 7, 0, Math.PI * 2); g.stroke(); g.setLineDash([]);
    g.beginPath();
    if (kind === 'rekg') { g.moveTo(x - 6, y + 1); g.lineTo(x - 2, y + 1); g.lineTo(x - 0.5, y - 5); g.lineTo(x + 1.5, y + 4); g.lineTo(x + 3, y + 1); g.lineTo(x + 6, y + 1); g.stroke(); }
    else { g.moveTo(x + 1.5, y - 5); g.lineTo(x - 3, y + 1); g.lineTo(x + 0.5, y + 1); g.lineTo(x - 1.5, y + 5.5); g.lineTo(x + 3.5, y - 1); g.lineTo(x, y - 1); g.closePath(); g.fill(); }
  }

  /** Einsatz-Übersicht (GAN 8.5.2, Bild 8-5): alle gespeicherten Einsätze, jüngster zuerst */
  drawEinsatz(d: Device, sel: number) {
    this.r.rect(0, 25, W, 431, '#fff');
    this.overviewBar('Einsatz-Übersicht', d.einsaetze.length);
    const cols = [
      { x: 0, w: 116, label: 'Einsatz' }, { x: 116, w: 124, label: 'Zeit/Datum' }, { x: 240, w: 132, label: 'Pat. ID' },
      { x: 372, w: 46, label: 'm/w' }, { x: 418, w: 42, label: 'Alter' }, { x: 460, w: 52, label: 'Gew.' },
      { x: 512, w: 52, label: 'Größe' }, { x: 564, w: 76, label: 'Daten' },
    ];
    this.tableHead(cols, 49);
    const rh = 20, rows = Math.floor((456 - 73) / rh);
    const first = Math.max(0, Math.min(sel - rows + 1, d.einsaetze.length - rows));
    const p2 = (n: number) => String(n).padStart(2, '0');
    for (let r = 0; r < rows; r++) {
      const i = first + r;
      const e = d.einsatzInfo(i);
      if (!e) break;
      const y = 73 + r * rh, cy = y + rh / 2;
      if (i === sel) this.r.rect(0, y, 564, rh, '#ffa500');
      for (const c of cols.slice(0, -1)) this.r.rect(c.x + c.w - 1, y, 1, rh, '#c8c8c8');
      const st = e.start;
      const vals = [e.id, `${p2(st.getHours())}:${p2(st.getMinutes())} ${p2(st.getDate())}.${p2(st.getMonth() + 1)}.${st.getFullYear()}`, e.patient || '--', '--', '--', '--', '--'];
      vals.forEach((v, k) => this.r.t(v, cols[k].x + 2, cy, '#000', '12px DV'));
      let x = cols[7].x + 10;
      if (e.rekgs.length) { this.glyphData('rekg', x, cy); } x += 19;
      if (e.cpr) this.glyphData('cpr', x, cy); x += 19;
      if (e.defi) this.glyphData('defi', x, cy);
    }
  }

  /** R-EKG-Übersicht eines Einsatzes (GAN Bild 8-6) */
  drawRekgList(d: Device, ei: number, sel: number) {
    const e = d.einsatzInfo(ei);
    this.r.rect(0, 25, W, 431, '#fff');
    this.overviewBar('R-EKG-Übersicht', e?.rekgs.length ?? 0);
    if (!e) return;
    const p2 = (n: number) => String(n).padStart(2, '0');
    const stamp = (dt: Date) => `${p2(dt.getHours())}:${p2(dt.getMinutes())} ${p2(dt.getDate())}.${p2(dt.getMonth() + 1)}.${dt.getFullYear()}`;
    this.r.rect(0, 49, W, 80, '#dedbde');
    const info: [string, string][] = [
      [`Einsatz-ID: ${e.id}`, 'Geschlecht: --, Alter: --'], [`Zeit/Datum: ${stamp(e.start)}`, 'Geburtsdatum: --'],
      [`Patienten-ID: --`, 'Gewicht: --, Größe: --'], [`Name: ${e.patient || '--'}`, `R-EKG-Anzahl: ${e.rekgs.length}`],
    ];
    info.forEach(([l, r], k) => { this.r.t(l, 3, 59 + k * 20, '#000', '13px DV'); this.r.t(r, 320, 59 + k * 20, '#000', '13px DV'); });
    const cols = [{ x: 0, w: 120, label: 'Zeit/Datum' }, { x: 120, w: 170, label: 'R-EKG-Nr.' }, { x: 290, w: 140, label: 'Ableitungen' }, { x: 430, w: 210, label: 'Glasgow' }];
    this.tableHead(cols, 129);
    e.rekgs.slice(0, 15).forEach((r, k) => {
      const y = 153 + k * 20, cy = y + 10;
      if (k === sel) this.r.rect(0, y, 625, 20, '#ffa500');
      for (const c of cols.slice(0, -1)) this.r.rect(c.x + c.w - 1, y, 1, 20, '#c8c8c8');
      const dt = d.clockDate(r.t);
      this.r.t(stamp(dt), 3, cy, '#000', '13px DV');
      this.r.t(`R-EKG ${r.nr}`, 123, cy, '#000', '13px DV');
      this.r.t(String(r.leads), 293, cy, '#000', '13px DV');
      this.r.t('Nein', 433, cy, '#000', '13px DV'); // Glasgow-Interpretation: Option nicht nachgebildet
    });
  }

  /** Elektrodenplatzierung Schrittmacher (Foto Mattsee): Bild über dem grünen Panel, Unterschrift in der Meldungszeile */
  drawPacerPlacement(text: string) {
    const x = 122, y = 192, w = 384, h = 204;
    this.r.rect(x, y, w, h, '#fff');
    this.r.frame(x, y, w, h, '#2f8f7a', 1);
    const g = this.r.ctx;
    const X = (f: number) => x + f * w, Y = (f: number) => y + f * h;
    g.strokeStyle = '#111'; g.lineWidth = 2; g.lineCap = 'round'; g.lineJoin = 'round';
    // Kopf im Profil (Blick nach links), Ohr, Hals
    g.beginPath();
    g.moveTo(X(0.47), Y(0.43)); g.lineTo(X(0.46), Y(0.36));
    g.quadraticCurveTo(X(0.43), Y(0.35), X(0.43), Y(0.31)); g.lineTo(X(0.42), Y(0.27)); g.lineTo(X(0.405), Y(0.24));
    g.lineTo(X(0.42), Y(0.215)); g.quadraticCurveTo(X(0.42), Y(0.08), X(0.47), Y(0.045));
    g.quadraticCurveTo(X(0.56), Y(0.0), X(0.575), Y(0.12)); g.quadraticCurveTo(X(0.58), Y(0.25), X(0.555), Y(0.33));
    g.lineTo(X(0.565), Y(0.44));
    g.stroke();
    g.beginPath(); g.arc(X(0.53), Y(0.2), 6, -1.2, 1.6); g.stroke();
    // Schultern, Arme, Rumpf
    g.beginPath(); g.moveTo(X(0.47), Y(0.43)); g.quadraticCurveTo(X(0.3), Y(0.46), X(0.26), Y(0.62)); g.lineTo(X(0.24), Y(0.96)); g.stroke();
    g.beginPath(); g.moveTo(X(0.565), Y(0.44)); g.quadraticCurveTo(X(0.72), Y(0.46), X(0.75), Y(0.62)); g.lineTo(X(0.78), Y(0.94)); g.stroke();
    g.lineWidth = 1.5;
    g.beginPath(); g.moveTo(X(0.32), Y(0.72)); g.lineTo(X(0.33), Y(0.97)); g.stroke();
    g.beginPath(); g.moveTo(X(0.69), Y(0.72)); g.lineTo(X(0.68), Y(0.97)); g.stroke();
    g.beginPath(); g.moveTo(X(0.36), Y(0.66)); g.quadraticCurveTo(X(0.42), Y(0.72), X(0.47), Y(0.68)); g.stroke();
    g.beginPath(); g.moveTo(X(0.55), Y(0.68)); g.quadraticCurveTo(X(0.6), Y(0.72), X(0.66), Y(0.66)); g.stroke();
    // Kabel (gestrichelt) und Rückenelektrode hinten (hellblau, gepunktet umrandet)
    g.setLineDash([3, 3]); g.lineWidth = 1;
    g.beginPath(); g.moveTo(X(0.2), Y(0.53)); g.quadraticCurveTo(X(0.4), Y(0.58), X(0.53), Y(0.55)); g.stroke();
    g.fillStyle = '#c9d6ee'; g.beginPath(); g.ellipse(X(0.535), Y(0.64), w * 0.04, h * 0.085, 0, 0, Math.PI * 2); g.fill(); g.stroke();
    g.setLineDash([]);
    // Frontelektrode (rot), überdeckt die Rückenelektrode teilweise
    g.fillStyle = '#e5261b'; g.beginPath(); g.ellipse(X(0.52), Y(0.78), w * 0.05, h * 0.1, 0, 0, Math.PI * 2); g.fill();
    g.lineCap = 'butt';
    this.r.t(text, W / 2, 264 + 168, '#fff', 'bold 19px DV', 'center');
  }

  drawImage(d: Device, id: string, text: string) {
    if (id === 'pacerPlacement') return this.drawPacerPlacement(text);
    // Bildhinweis (S. 88 Bild 5-14, S. 97): Bildfeld weiß, Text auf Modusfarbe
    const x = 60, y = 90, w = 520, h = 340;
    const col = d.s.mode === 'pacer' ? GREEN : RED;
    this.r.rect(x, y, w, h, '#fff');
    this.r.frame(x, y, w, h, col, 2);
    const g = this.r.ctx;
    g.strokeStyle = '#000'; g.lineWidth = 2;
    // vereinfachte Oberkörper-Skizze (Originalgrafik nicht verfügbar → R-05)
    g.beginPath(); g.arc(320, 150, 28, 0, Math.PI * 2); g.stroke();
    g.beginPath(); g.moveTo(240, 300); g.quadraticCurveTo(250, 190, 320, 185); g.quadraticCurveTo(390, 190, 400, 300); g.stroke();
    g.fillStyle = '#c50000'; g.beginPath(); g.ellipse(305, 250, 16, 22, 0, 0, Math.PI * 2); g.fill();
    if (id === 'pacerPlacement') { g.fillStyle = '#2050c0'; g.globalAlpha = 0.5; g.beginPath(); g.ellipse(335, 235, 14, 20, 0, 0, Math.PI * 2); g.fill(); g.globalAlpha = 1; }
    this.r.rect(x, y + h - 42, w, 42, col);
    this.r.t(text, W / 2, y + h - 21, '#fff', 'bold 18px DV', 'center');
  }

}
