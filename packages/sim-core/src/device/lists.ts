/** Listenfenster: Ansichtsnamen, Telefonbuch, Netzwerke, Bluetooth, webMessage, Patientendaten. Teil der Device State Engine (device.ts). */
import type { Device } from '../device';
import { BT_MAX, BT_SCAN_FOUND, COMMS_TIMING, PATIENT_FIELDS, ageFromBirth, textChar, textEdit, textInsert, textRotate } from '../comms';
import type { BtEntry, PatientData } from '../comms';
import { ViewDef } from '../config';
import { ListId, ListRow, Overlay } from './types';
import { hhmm } from './util';

export class ListUnit {
  constructor(private readonly d: Device) {}

  /** Ansichten des aktuellen Modus (Defi-/Schrittmacher-Ansichten nur in diesen Modi bearbeitbar, GAN S. 186) */
  modeViews(): ViewDef[] {
    if (this.d.s.mode === 'monitor') return this.d.views;
    return [this.d.s.mode === 'pacer' ? this.d.viewPacer : this.d.viewDefi];
  }

  btAvailable() { return !this.d.comms.offline && !!this.d.cfg.get('Bluetooth.Einstellungen.bt'); }

  /** Konfigurationslisten mit Schloss (Telefonbuch, Netzwerke, BT-Verbindungen): Änderungen nur BETREIBER */
  listLocked(id: ListId) { return (id === 'tmBook' || id === 'tmNetworks' || id === 'btConns') && this.d.s.user !== 'BETREIBER'; }

  listRows(o: Extract<Overlay, { k: 'list' }>): ListRow[] {
    const c = this.d.comms;
    const phone = (p: { name: string; addr: string; type: string }): ListRow => ({ label: p.name, sub: p.addr, right: p.type });
    const bt = (b: BtEntry): ListRow => ({ label: b.name, sub: b.mac, right: 'BT', subRight: b.pin });
    switch (o.id) {
      case 'viewNames': return this.modeViews().map((v, i) => ({ label: `Ansicht ${i + 1}`, value: v.name }));
      case 'tmBook': return [...c.phonebook.map(phone), { label: 'Ziel hinzufügen', action: true }];
      case 'tmTarget': return [...c.phonebook.map(phone), { label: 'Manuelles Ziel', action: true }];
      case 'tmNetworks': return [...c.networks.map((n, i) => ({ label: `${i + 1}   ${n.name}`, sub: n.type, subRight: n.mode })), { label: 'Netzwerk hinzufügen', action: true }];
      case 'btTarget': return [...c.btDevices, ...c.scanFound].map(bt).concat([{ label: c.scanning ? 'Scan läuft...' : 'Manuelles Ziel', action: true, disabled: c.scanning }]);
      case 'btConns': return [...c.btDevices.map(bt), { label: 'Ziel hinzufügen', action: true, disabled: c.btDevices.length >= BT_MAX }];
      case 'btDisconnect': return c.btLinks.map(bt);
      case 'webMsg': return c.webMessages.map((m) => ({ label: `webMessage Nr. ${m.nr}`, value: m.text, right: hhmm(this.d.clockDate(m.t)) }));
      case 'patient': {
        const p = this.d.s.patient;
        const ethOn = !!this.d.cfg.get('Patient.Einstellungen.eth');
        return PATIENT_FIELDS.filter((f) => f.key !== 'ethnie' || ethOn).map((f) => {
          const v = (p as unknown as Record<string, string | number | null>)[f.key];
          const card = f.key === 'vnr' || f.key === 'kk' || f.key === 'karte';
          // Alter wird aus dem Geburtsdatum berechnet und ist dann nicht editierbar (GAN S. 198)
          const disabled = card || (f.key === 'age' && !!p.birth && ageFromBirth(p.birth, this.d.clockDate(this.d.nowMs)) !== null);
          const shown = v === null || v === undefined || v === '' ? '--' : `${v}${f.unit ? ` ${f.unit}` : ''}`;
          return { label: f.label, value: shown, disabled };
        });
      }
    }
  }

  /** Feld des Patientendatensatzes zur Zeile (Ethnie ggf. ausgeblendet) */
  patientField(idx: number) {
    const ethOn = !!this.d.cfg.get('Patient.Einstellungen.eth');
    return PATIENT_FIELDS.filter((f) => f.key !== 'ethnie' || ethOn)[idx];
  }

  listKeys(o: Extract<Overlay, { k: 'list' }>): string[] {
    if (o.confirm) return ['', '', '', '', 'Ja', 'Nein', ''];
    if (o.edit) return ['', '', 'Leerz.', '←', '↑', '', 'Eingabe']; // Schulung SW 3.1, Folie „Ans. bearb.“
    switch (o.id) {
      case 'tmBook': case 'btConns': return ['', '', 'Löschen', '', 'Abbr.', 'OK', ''];
      case 'tmNetworks': return ['', 'Kopieren', 'Löschen', '', 'Abbr.', 'OK', ''];
      case 'btTarget': return ['Scan', '', '', '', 'Abbr.', 'OK', ''];
      case 'webMsg': return ['◄', '►', '', 'Drucken', 'Drucke alle', '', 'Schließen']; // GAN S. 225
      case 'patient': return ['', 'Einst.', '', '', 'Abbr.', 'OK', ''];
      default: return ['', '', '', '', 'Abbr.', 'OK', ''];
    }
  }

  openList(id: ListId, t: number, idx = 0) {
    this.d.listBackup = JSON.stringify({ c: this.d.comms.snapshot(), p: this.d.s.patient, v: this.modeViews().map((v) => v.name) });
    this.d.s.overlay = { k: 'list', id, idx: Math.max(0, idx), editing: false, edit: null, confirm: null };
    if (id === 'webMsg') this.d.telemetry.webOpen(Math.max(0, idx), t);
  }

  listClose(ok: boolean, t: number) {
    const o = this.d.s.overlay;
    if (o?.k !== 'list') return;
    if (!ok && this.d.listBackup) {
      const b = JSON.parse(this.d.listBackup) as { c: string; p: PatientData; v: string[] };
      this.d.comms.restore(b.c);
      this.d.s.patient = b.p;
      this.modeViews().forEach((v, i) => { if (b.v[i] !== undefined) v.name = b.v[i]; });
    }
    if (ok && o.id === 'patient') this.applyPatient(t);
    if (ok) this.d.log.add(t, 'list.ok', { list: o.id });
    this.d.listBackup = null;
    this.d.s.overlay = this.d.listReturn;
    this.d.listReturn = null;
  }

  listRotate(o: Extract<Overlay, { k: 'list' }>, delta: number) {
    if (o.confirm) return;
    if (o.edit) return textRotate(o.edit, delta);
    if (o.editing && o.id === 'patient') {
      const f = this.patientField(o.idx);
      const p = this.d.s.patient as unknown as Record<string, string | number | null>;
      if (f.kind === 'enum') { const opts = f.options!; p[f.key] = opts[Math.max(0, Math.min(opts.length - 1, opts.indexOf(String(p[f.key])) + delta))]; }
      if (f.kind === 'num') {
        const [lo, hi] = f.range!;
        const cur = p[f.key] as number | null;
        // Startwert: typischer Erwachsener (ANNAHME)
        const start = f.key === 'weight' ? 75 : f.key === 'height' ? 175 : 50;
        p[f.key] = cur === null ? start : Math.max(lo, Math.min(hi, cur + delta));
      }
      return;
    }
    const n = this.listRows(o).length;
    o.idx = Math.max(0, Math.min(Math.max(0, n - 1), o.idx + delta));
    if (o.id === 'webMsg') this.d.telemetry.webOpen(o.idx, this.d.nowMs);
  }

  listPress(o: Extract<Overlay, { k: 'list' }>, t: number) {
    if (o.confirm) return;
    if (o.edit) return textInsert(o.edit, textChar(o.edit));
    if (o.editing) { o.editing = false; return; }
    const rows = this.listRows(o);
    const row = rows[o.idx];
    if (!row) return;
    if (row.disabled) return;
    const c = this.d.comms;
    switch (o.id) {
      case 'viewNames': o.edit = textEdit(row.value ?? '', 13); return; // ca. 13 Buchstaben (GAN S. 186)
      case 'tmBook': case 'tmNetworks': case 'btConns': {
        if (this.listLocked(o.id)) return this.d.msg(t, 'Nur für Anwender BETREIBER');
        if (row.action) {
          if (o.id === 'tmBook') c.phonebook.push({ name: '', addr: '', type: 'FAX-S' });
          if (o.id === 'tmNetworks') c.networks.push({ name: '', type: 'WLAN', mode: 'DHCP' });
          if (o.id === 'btConns') c.btDevices.push({ name: '', mac: '--', pin: '0000', kind: 'input' });
          o.edit = textEdit('', 20);
          return;
        }
        const cur = o.id === 'tmBook' ? c.phonebook[o.idx].name : o.id === 'tmNetworks' ? c.networks[o.idx].name : c.btDevices[o.idx].name;
        o.edit = textEdit(cur, 20);
        return;
      }
      case 'tmTarget':
        if (row.action) { o.edit = textEdit('', 30); return; } // Manuelles Ziel: Nummer/Adresse eingeben (GAN S. 218)
        return this.d.telemetry.sendTo(c.phonebook[o.idx].name, t);
      case 'btTarget':
        if (row.action) { o.edit = textEdit('', 20); return; } // Manuelles Ziel: Name des Geräts (GAN S. 224)
        this.listClose(true, t);
        return this.d.telemetry.btConnect([...c.btDevices, ...c.scanFound][o.idx], t);
      case 'btDisconnect':
        this.listClose(true, t);
        return this.d.telemetry.btDisconnect(c.btLinks[o.idx], t);
      case 'webMsg': return this.d.telemetry.webOpen(o.idx, t);
      case 'patient': {
        const f = this.patientField(o.idx);
        if (f.kind === 'text') o.edit = textEdit(String((this.d.s.patient as unknown as Record<string, string>)[f.key] ?? ''), f.max ?? 20);
        else o.editing = true;
        return;
      }
    }
  }

  /** [Eingabe]: Text übernehmen */
  listEnter(o: Extract<Overlay, { k: 'list' }>, t: number) {
    const e = o.edit!;
    const v = e.value.trim();
    o.edit = null;
    const c = this.d.comms;
    switch (o.id) {
      case 'viewNames': if (v) this.modeViews()[o.idx].name = v; return;
      case 'tmBook': if (v) c.phonebook[o.idx].name = v; else if (!c.phonebook[o.idx].name) c.phonebook.splice(o.idx, 1); return;
      case 'tmNetworks': if (v) c.networks[o.idx].name = v; else if (!c.networks[o.idx].name) c.networks.splice(o.idx, 1); return;
      case 'btConns': if (v) c.btDevices[o.idx].name = v; else if (!c.btDevices[o.idx].name) c.btDevices.splice(o.idx, 1); return;
      case 'tmTarget': if (v) this.d.telemetry.sendTo(v, t); return;
      case 'btTarget':
        if (!v) return;
        this.listClose(true, t);
        return this.d.telemetry.btConnect({ name: v, mac: '--', pin: '0000', kind: /cpr/i.test(v) ? 'cpr' : 'input' }, t);
      case 'patient': {
        const f = this.patientField(o.idx);
        (this.d.s.patient as unknown as Record<string, string>)[f.key] = v;
        return;
      }
    }
  }

  listSoftkey(o: Extract<Overlay, { k: 'list' }>, label: string, t: number) {
    const c = this.d.comms;
    if (o.confirm) {
      if (label === 'Ja') {
        const arr = o.id === 'tmBook' ? c.phonebook : o.id === 'tmNetworks' ? c.networks : c.btDevices;
        if (o.confirm === 'delete') { arr.splice(o.idx, 1); o.idx = Math.min(o.idx, Math.max(0, this.listRows(o).length - 1)); } // folgender Eintrag markiert (GAN S. 223)
        else if (o.id === 'tmNetworks') c.networks.splice(o.idx + 1, 0, { ...c.networks[o.idx], name: `${c.networks[o.idx].name} (2)` });
      }
      o.confirm = null;
      return;
    }
    if (o.edit) {
      const e = o.edit;
      if (label === 'Leerz.') textInsert(e, ' ');
      if (label === '←') e.value = e.value.slice(0, -1);
      if (label === '↑') e.caps = !e.caps;
      if (label === 'Eingabe') this.listEnter(o, t);
      return;
    }
    const row = this.listRows(o)[o.idx];
    switch (label) {
      case 'OK':
        if (o.id === 'tmTarget' || o.id === 'btTarget' || o.id === 'btDisconnect') return this.listPress(o, t);
        return this.listClose(true, t);
      case 'Abbr.': case 'Schließen': return this.listClose(label === 'Schließen', t);
      case 'Löschen': case 'Kopieren':
        if (this.listLocked(o.id)) return this.d.msg(t, 'Nur für Anwender BETREIBER');
        if (!row || row.action) return;
        o.confirm = label === 'Löschen' ? 'delete' : 'copy';
        return;
      case 'Scan':
        if (c.scanning) return;
        c.scanning = true;
        this.d.msg(t, 'Scan läuft...');
        this.d.later(t + COMMS_TIMING.btScanMs, () => {
          c.scanning = false;
          // ohne Gegenstelle in Reichweite findet der Scan nichts: „Scan fehlgeschlagen“ (GAN Tab. 11-2)
          c.scanFound = c.btRange ? BT_SCAN_FOUND.filter((f) => !c.btDevices.some((d) => d.mac === f.mac)) : [];
          if (!c.btRange) this.d.msg(this.d.nowMs, 'Scan fehlgeschlagen');
        });
        return;
      case '◄': if (o.idx > 0) { o.idx--; this.d.telemetry.webOpen(o.idx, t); } return;
      case '►': if (o.idx < c.webMessages.length - 1) { o.idx++; this.d.telemetry.webOpen(o.idx, t); } return;
      case 'Drucken': return this.d.telemetry.webPrint([c.webMessages[o.idx]], t);
      case 'Drucke alle': return this.d.telemetry.webPrint(c.webMessages, t);
      case 'Einst.':
        // Reiter „Einst.“: Patienteneinstellungen (BETREIBER, GAN S. 191)
        this.listClose(true, t);
        this.d.cfgBackup = this.d.cfg.snapshot();
        this.d.limitsBackup = JSON.parse(JSON.stringify(this.d.alarms.limits));
        this.d.s.overlay = { k: 'config', id: 'Patient.Einstellungen', tab: 0, field: 0, editing: false, scroll: 0 };
        return;
    }
  }

  /** Patientendaten übernehmen: Alter aus Geburtsdatum, Name in der Statuszeile, Geschlecht/Alter für das R-EKG */
  applyPatient(t: number) {
    const s = this.d.s, p = s.patient;
    const a = p.birth ? ageFromBirth(p.birth, this.d.clockDate(t)) : null;
    if (a !== null) p.age = a;
    s.patientName = [p.nachname, p.vorname].filter(Boolean).join(', ') || p.id;
    if (p.sex !== '--') s.rekg.sex = p.sex === 'Männlich' ? 'männlich' : 'weiblich';
    if (p.age !== null) s.rekg.age = p.age;
    this.d.log.add(t, 'patient.data', { ...p });
  }

  patientLines(): string[] {
    const p = this.d.s.patient;
    const v = (x: string | number | null, unit = '') => (x === null || x === '' || x === '--' ? '--' : `${x}${unit}`);
    return [
      `Patient: ${v([p.nachname, p.vorname].filter(Boolean).join(', '))}`, `Patienten-ID: ${v(p.id)}`, `Fallnummer: ${v(p.fall)}`,
      `Geburtsdatum (Alter): ${v(p.birth)} (${v(p.age)})`, `Geschlecht: ${v(p.sex)}`, `Gewicht: ${v(p.weight, ' kg')}   Grösse: ${v(p.height, ' cm')}`,
      `Adresse: ${v(p.address)}`, `Ort: ${v(p.city)}`,
    ];
  }

}
