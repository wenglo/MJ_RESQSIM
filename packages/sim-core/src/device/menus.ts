/** Hauptmenü und Untermenüs, Softkeys im Monitorbetrieb, NIBD-Softkeys und Softkey-Auswahllisten (GAN Kap. 4, 8). Teil der Device State Engine (device.ts). */
import type { Device } from '../device';
import { COMMS_TIMING, EMPTY_PATIENT } from '../comms';
import { DIALOGS, dialogById } from '../config';
import { METRONOME_MODES, MetronomeMode, Overlay, SkList } from './types';
import { LZ_SPEEDS, lzRowS } from './rekg';
import { QRS_STEPS, SK_LISTS, SK_LIST_TIMEOUT_MS, wrap } from './util';
import { NIBD_INITIAL, NibdMode } from '../monitor';
import { Physiology } from '../physio';
import { ENERGY_SOFTKEYS_J } from '../profile';

export class MenuUnit {
  constructor(private readonly d: Device) {}

  // ════════════════════ Hauptmenü → Dialoge ════════════════════
  openSubmenu(menu: string, item: string, t: number) {
    const s = this.d.s;
    const id = `${menu}.${item}`;
    const map: Record<string, string> = {
      'Alarme.Grenzen': 'Alarme.Grenzen', 'Alarme.Einstellungen': 'Alarme.Einstellungen',
      'Signale.Kurven': 'Signale.Kurven', 'Signale.Ansichten': 'Signale.Ansichten', 'Signale.Parameter': 'Signale.Kurven',
      'Drucker.Kurven': 'Drucker.Kurven', 'Drucker.Trend': 'Drucker.Trend', 'Drucker.Einstellungen': 'Drucker.Kurven', 'Drucker.R-EKG': 'Drucker.Kurven',
      'EKG.Einstellungen': 'EKG.Einstellungen', 'Oximetrie.Einstellungen': 'Oximetrie.Einstellungen', 'CO2.Einstellungen': 'CO2.Einstellungen',
      'NIBD.Einstellungen': 'NIBD.Einstellungen', 'IBD.Einstellungen': 'IBD.Einstellungen', 'Defi.Einstellungen': 'Defi.Einstellungen',
      'Defi.CPR': 'Defi.CPR', 'System.Einstellungen': 'System.Einstellungen', 'Telemetrie.Einstellungen': 'Telemetrie.Einstellungen',
      'Bluetooth.Einstellungen': 'Bluetooth.Einstellungen', 'Patient.Einstellungen': 'Patient.Einstellungen',
      'Signale.Aufzeichnung': 'Signale.Aufzeichnung', 'Telemetrie.Dienste': 'Telemetrie.Einstellungen',
    };
    if (map[id]) {
      const d = dialogById(map[id])!;
      const tab = Math.max(0, d.tabs.findIndex((x) => x.groups.length || d.layout));
      const tabIdx = id === 'Telemetrie.Dienste' ? 1 : id === 'Signale.Ansichten' ? 2 : id === 'Alarme.Grenzen' ? 0 : id === 'Alarme.Einstellungen' ? 1 : id === 'Defi.CPR' ? 1 : id === 'Drucker.Trend' ? 1 : id === 'Drucker.R-EKG' ? 2 : tab;
      this.d.cfgBackup = this.d.cfg.snapshot();
      this.d.limitsBackup = JSON.parse(JSON.stringify(this.d.alarms.limits));
      s.overlay = { k: 'config', id: map[id], tab: tabIdx, field: 0, editing: false, scroll: 0 };
      return;
    }
    s.overlay = null;
    switch (id) {
      case 'Alarme.Auto. Grenzen':
        this.d.alarms.autoLimits(this.d.monitor.measured);
        this.d.log.add(t, 'alarm.autoLimits');
        this.d.cfgBackup = this.d.cfg.snapshot();
        this.d.limitsBackup = JSON.parse(JSON.stringify(this.d.alarms.limits));
        s.overlay = { k: 'config', id: 'Alarme.Grenzen', tab: 0, field: 0, editing: false, scroll: 0 };
        return;
      case 'Signale.Trend': s.panel = 'trendGraph'; return;
      case 'Drucker.Trendseite': return this.d.print(t, 'Trendseite', '');
      case 'Drucker.Patientendaten': return this.d.print(t, 'Patientendaten', this.d.lists.patientLines().join('\n'));
      case 'NIBD.Start': if (this.d.monitor.nibdStart(t / 1000)) this.d.log.add(t, 'nibd.start'); return;
      case 'IBD.Kalibrierung P1': case 'IBD.Kalibrierung P2': case 'IBD.Kalibrierung P3': case 'IBD.Kalibrierung P4':
        s.overlay = null;
        return this.d.ibpCalibrate(Number(item.slice(-1)), t);
      case 'System.Info':
        s.overlay = { k: 'info', title: 'System - Info', lines: [
          ['Gerät', 'corpuls3 (Simulation)'], ['Software', 'SIM 0.2 – Referenz GAN V4.3'], ['Anwender', s.user],
          ['Einsatz', String(s.einsatzNr)], ['Akku Monitor', `${s.modules.batt.mon} %`], ['Akku P-Box', `${s.modules.batt.pbox} %`], ['Akku Defi', `${s.modules.batt.defi} %`],
        ] };
        return;
      case 'System.Anmelden': s.overlay = { k: 'pin', purpose: 'login', digits: [], page: 0 }; return;
      case 'System.Demo':
        if (s.user !== 'BETREIBER') return this.d.msg(t, 'Nur für Anwender BETREIBER');
        if (s.demo) return this.d.prompt('demoOff', 'Demo-Modus verlassen - System ausschalten?', ['OK', '', '', '', '', '', 'Abbr.']);
        s.demo = true;
        this.d.physio.set({ rhythm: 'SR', hr: 60, pulse: true, spo2: 99, etco2: 39, rr: 15 }, t / 1000);
        this.d.log.add(t, 'demo.on');
        return this.d.msg(t, 'Demo-Modus ein');
      case 'System.Ereignisse': s.overlay = { k: 'eventList', idx: 0 }; return;
      case 'System.Pairing starten':
        s.modules.adhoc = false;
        this.d.log.add(t, 'modules.pairing');
        return this.d.msg(t, 'Pairing erfolgreich');
      case 'Patient.Daten löschen':
        s.patientName = '';
        s.patient = EMPTY_PATIENT();
        this.d.log.add(t, 'patient.delete');
        return this.d.msg(t, 'Patientendaten gelöscht');
      case 'Patient.Daten bearbeiten': return this.d.lists.openList('patient', t);
      case 'Signale.Ans. bearb.': return this.d.lists.openList('viewNames', t);
      case 'Drucker.Bluetooth-Seite': return this.d.print(t, 'Bluetooth-Seite', this.d.telemetry.btPageLines().join('\n'));
      case 'Drucker.webMessage':
        if (!this.d.comms.webMessages.length) return this.d.msg(t, 'Keine webMessage vorhanden');
        return this.d.lists.openList('webMsg', t, this.d.comms.webMessages.findIndex((m) => !m.read));
      case 'Telemetrie.Verbinden': return this.d.telemetry.tmConnect(t);
      case 'Telemetrie.Verbindung trennen': return this.d.telemetry.tmDisconnect(t);
      case 'Telemetrie.Netzwerke': return this.d.lists.openList('tmNetworks', t);
      case 'Telemetrie.Verbindungen': return this.d.lists.openList('tmBook', t);
      case 'Telemetrie.Einsatz-Upload':
        if (!this.d.cfg.get('Telemetrie.Einstellungen.upOn')) return this.d.msg(t, 'Einsatz-Upload nicht konfiguriert');
        return this.d.prompt('upload', 'Einsätze hochladen?', ['', '', '', 'OK', '', '', 'Abbr.']);
      case 'Telemetrie.Offline-Modus': case 'Bluetooth.Offline-Modus': return this.d.telemetry.toggleOffline(t);
      case 'Bluetooth.Verbinden':
        if (!this.d.lists.btAvailable()) return this.d.msg(t, 'BT-Verbindung nicht möglich');
        return this.d.lists.openList('btTarget', t);
      case 'Bluetooth.Verbindung trennen': {
        const links = this.d.comms.btLinks;
        if (!links.length) return this.d.msg(t, 'Keine Bluetooth-Verbindung');
        if (links.length === 1) return this.d.telemetry.btDisconnect(links[0], t);
        return this.d.lists.openList('btDisconnect', t); // mehrere Geräte: Auswahl (GAN S. 224)
      }
      case 'Bluetooth.Verbindungen': return this.d.lists.openList('btConns', t);
      case 'Bluetooth.Erkennung':
        if (!this.d.lists.btAvailable()) return this.d.msg(t, 'BT-Verbindung nicht möglich');
        // corpuls3 sendet seine Kennung; die PIN zum Pairing wird angezeigt (GAN S. 220, 273)
        this.d.comms.discoverableUntil = t + COMMS_TIMING.discoverableMs;
        this.d.log.add(t, 'bt.discoverable');
        return this.d.msg(t, `Bluetooth-PIN: ${this.d.cfg.get('Bluetooth.Einstellungen.pin')}`);
      case 'NIBD.Test':
        if (this.d.monitor.nibd.phase !== 'idle') return this.d.msg(t, 'NIBD-Messung läuft');
        if (this.d.monitor.nibdTest(t / 1000)) { this.d.log.add(t, 'nibd.testStart'); this.d.msg(t, 'NIBD-Test läuft'); }
        return;
      case 'Defi.CPR-Test':
        // Selbsttest des CPR-Moduls, Anwenderebene BETREIBER (GAN S. 234)
        if (s.user !== 'BETREIBER') return this.d.msg(t, 'Nur für Anwender BETREIBER');
        this.d.msg(t, 'CPR-Test läuft');
        this.d.later(t + COMMS_TIMING.cprTestMs, () => {
          const ok = this.d.s.power === 'on' && this.d.s.modules.pbox !== 'none';
          this.d.log.add(this.d.nowMs, 'cpr.test', { ok });
          this.d.msg(this.d.nowMs, ok ? 'CPR-Test erfolgreich' : 'CPR-Test fehlgeschlagen');
        });
        return;
      case 'Drucker.CPR summary': {
        if (!this.d.cfg.get('Defi.CPR.summary')) return this.d.msg(t, 'CPR summary deaktiviert');
        const lines = this.d.cpr.cprSummaryLines(t);
        if (!lines) return this.d.msg(t, 'Keine CPR-Daten vorhanden');
        return this.d.print(t, 'CPR summary', lines.join('\n'));
      }
      default:
        // jeder Menüpunkt hat seine Funktion; ein Eintrag ohne Fall hier ist ein Fehler im Simulator – im Protokoll
        // vermerkt, damit der Systemtest „jeder Hauptmenüpunkt“ ihn findet (für den Anwender ohne Wirkung)
        this.d.log.add(t, 'sim.unhandledMenu', { what: `${menu} ► ${item}` });
        return;
    }
  }

  // ════════════════════ Softkeys ════════════════════
  softkeyLabels(): string[] {
    const s = this.d.s;
    const o = s.overlay;
    if (s.locked) return ['', '', '', '', '', '', 'Entsperren'];
    if (o?.k === 'prompt') return o.keys;
    if (o?.k === 'image') return o.id === 'pacerPlacement' ? ['', '', '', 'OK', '', '', ''] : ['', '', '', '', '', '', 'OK']; // Platzierungsbild: OK in der Mitte (Foto Mattsee)
    if (o?.k === 'pin') return o.page === 0 ? ['0', '1', '2', '3', '4', '→', 'Abbr.'] : ['5', '6', '7', '8', '9', '→', 'Abbr.']; // „→“ auf beiden Seiten (Foto Mattsee)
    if (o?.k === 'config') {
      const d = dialogById(o.id)!;
      // Reiter ab Softkey 2, [Abbr.]/[OK] auf Softkey 5/6 (GAN Bild 7-17)
      const tabs = d.tabs.map((x) => x.label).slice(0, 3);
      return ['', ...tabs, ...Array(3 - tabs.length).fill(''), 'Abbr.', 'OK', ''];
    }
    if (o?.k === 'alarmHistory') return ['', '', '', '', '', '', 'Schließen'];
    if (o?.k === 'eventList') return ['', '', '', '', '', 'Abbr.', 'OK'];
    if (o?.k === 'einsatz') return ['Protokoll', 'Trend', 'LZ-EKG', 'R-EKG', 'CPR', '', 'Schließen'];
    if (o?.k === 'rekgList') return ['Einst.', 'Drucken', 'Senden', 'ECGmax', '', '', 'Schließen'];
    if (o?.k === 'info') return ['', '', '', '', '', '', 'OK'];
    if (o?.k === 'list') return this.d.lists.listKeys(o);
    if (s.mode === 'monitor') {
      if (s.panel === 'nibd') {
        const n = this.d.monitor.nibd;
        return ['Modus', 'Initial', 'Interv.', 'Auto', 'Ansicht', n.phase === 'idle' ? 'Start' : 'Stop', 'Schließen'];
      }
      if (s.panel === 'rekg') {
        const r = s.rekg;
        if (r.state === 'patient') return ['', '', '', 'OK', '', '', '']; // Bestätigung am mittleren Softkey (Gerät)
        if (r.state === 'measuring') return ['', '', '', '', '', '', ''];
        if (r.state === 'done') return ['Einst.', '', 'Forts.', 'Senden', 'Drucken', 'ECGmax', 'Abbr.']; // Bild 6-11
        return ['Ampl+', 'Ampl-', '', '', 'Filter', 'Start', 'Abbr.']; // Bild 6-10
      }
      if (s.panel === 'lz') return ['', 'Drucken', '', 'LZ-EKG', 'Zoom+', 'Zoom-', 'Schließen']; // Bild 6-18
      if (s.panel === 'trendGraph' || s.panel === 'trendTable') return ['QRS/PT', 'Ansichten', 'Kurven', 'LZ-EKG', 'R-EKG', 'NIBD', ''];
      return ['QRS/PT', 'Ansichten', 'Trend', 'LZ-EKG', 'R-EKG', 'NIBD', ''];
    }
    if (s.mode === 'aed') {
      const energy = !this.d.cfg.get('Defi.Einstellungen.aedLocked') ? 'Energie' : '';
      return ['Metronom', energy, '', '', '', this.d.cfg.get('Bluetooth.Einstellungen.aed') ? 'Verbinden' : '', 'Abbr.'];
    }
    if (s.mode === 'manual') {
      // Direktwahl: Erwachsene 100/200 J, mit Kinder-Klebeelektroden 50/100 J (GAN Tab. A-23)
      const [lo, hi] = ENERGY_SOFTKEYS_J.value[s.defi.child ? 'child' : 'adult'];
      return ['Metronom', 'Sync', String(lo), String(hi), '', this.d.cfg.get('Bluetooth.Einstellungen.man') ? 'Verbinden' : '', 'CPR fort.'];
    }
    // Schrittmacher (GAN Bild 5-15/5-16/5-17)
    if (s.pacer.modeMenu) return ['FIX', 'DEMAND', 'OVR', s.pacer.paused ? 'Fortsetzen' : 'Pause', 'Aus', '', 'Zurück'];
    return ['', '', 'Intens.', 'Modus', 'Freq.', '', '']; // Foto Mattsee: mittig, ohne OK
  }

  softkey(i: number, t: number) {
    const s = this.d.s;
    const label = this.softkeyLabels()[i];
    if (!label) return;
    const o = s.overlay;
    if (o?.k === 'config') {
      if (label === 'OK') return this.d.dialogs.configClose(true, t);
      if (label === 'Abbr.') return this.d.dialogs.configClose(false, t);
      const d = dialogById(o.id)!;
      const ti = d.tabs.findIndex((x) => x.label === label);
      if (ti >= 0) {
        // Reiter mit eigenem Dialog öffnen (z. B. Grenzen ↔ Einst.)
        const sib = DIALOGS.find((x) => x.id !== d.id && x.id.split('.')[0] === d.id.split('.')[0] && x.tabs[ti]?.label === label && (x.tabs[ti].groups.length || x.layout));
        if (!d.tabs[ti].groups.length && !(d.layout && ((d.layout === 'limits' && ti === 0) || (d.layout === 'views' && ti === 2))) && sib) { o.id = sib.id; }
        o.tab = ti; o.field = 0; o.editing = false;
      }
      return;
    }
    if (o?.k === 'alarmHistory' || o?.k === 'info') { s.overlay = null; return; }
    if (o?.k === 'list') return this.d.lists.listSoftkey(o, label, t);
    if (o?.k === 'eventList') {
      if (label === 'OK') this.d.confirmEvent(o.idx, t);
      s.overlay = null;
      return;
    }
    if (o?.k === 'einsatz') {
      const e = this.d.einsatzInfo(o.idx);
      const current = o.idx === 0 && e?.endMs === null;
      if (label === 'Schließen') s.overlay = null;
      else if (!e) return;
      else if (label === 'Protokoll') { this.d.print(t, 'Protokoll', `Einsatz ${e.id}`); this.d.msg(t, 'Protokollausdruck'); }
      else if (label === 'R-EKG') {
        if (!e.rekgs.length) return this.d.msg(t, 'Kein R-EKG vorhanden');
        s.overlay = { k: 'rekgList', e: o.idx, idx: 0 };
      } else if (label === 'CPR') {
        // CPR-Auswertung ausdrucken (GAN S. 193, 8.5.2)
        if (!this.d.cfg.get('Defi.CPR.summary')) return this.d.msg(t, 'CPR summary deaktiviert');
        const lines = current ? this.d.cpr.cprSummaryLines(t) : this.d.einsaetze[o.idx]?.cprSummary ?? null;
        if (!lines) return this.d.msg(t, 'Keine CPR-Daten vorhanden');
        this.d.print(t, 'CPR summary', lines.join('\n'));
      } else if (label === 'Trend') {
        // Trend-Übersicht des gewählten Einsatzes (GAN 8.5.2)
        this.d.panelReturn = { ...o }; s.overlay = null; s.panel = 'trendTable';
        this.d.trendView = current ? null : this.d.einsaetze[o.idx]?.trend ?? [];
      } else if (label === 'LZ-EKG') {
        // Langzeit-EKG des gewählten Einsatzes (GAN 8.5.2); Historie reicht Physiology.HISTORY_S zurück
        const e = this.d.einsaetze[o.idx];
        if (!e || (e.endMs !== null && e.endMs < t - Physiology.HISTORY_S * 1000)) return this.d.msg(t, 'Kein LZ-EKG vorhanden');
        this.d.panelReturn = { ...o }; s.overlay = null; this.d.rekg.openLz(o.idx);
      }
      return;
    }
    if (o?.k === 'rekgList') {
      const e = this.d.einsatzInfo(o.e);
      const r = e?.rekgs[o.idx];
      if (label === 'Schließen') s.overlay = { k: 'einsatz', idx: o.e };
      else if (label === 'Drucken' && e && r) this.d.print(t, 'R-EKG', `Kopie · ${this.d.rekg.rekgDetail(r.nr, o.e).replace(/^Kopie · /, '')}`);
      // R-EKGs aus alten Einsätzen können nachträglich versendet werden (GAN 8.5.2)
      else if (label === 'Senden' && r) { this.d.sendRekg = { nr: r.nr, einsatz: o.e }; this.d.listReturn = { ...o }; this.d.lists.openList('tmTarget', t); }
      else if (label === 'Einst.') {
        this.d.cfgBackup = this.d.cfg.snapshot();
        this.d.limitsBackup = JSON.parse(JSON.stringify(this.d.alarms.limits));
        s.overlay = { k: 'config', id: 'Drucker.Kurven', tab: 2, field: 0, editing: false, scroll: 0 };
      }
      return;
    }
    if (o?.k === 'skCtx') {
      // gleicher Softkey erneut: in der Liste weiterspringen; Übernahme per Drehrad oder nach 2 s
      // QRS/PT und Metronom stehen umgekehrt (unten „Aus“): erneuter Druck geht nach oben
      if (SK_LISTS[label] === o.which) { o.idx = wrap(o.idx + (o.which === 'QRS' || o.which === 'Metronom' ? -1 : 1), this.skCtxItems(o.which).length); o.until = t + SK_LIST_TIMEOUT_MS; return; }
      s.overlay = null;
    }
    switch (s.mode) {
      case 'monitor': return this.softkeyMonitor(label, t);
      case 'aed': case 'manual': return this.d.therapy.softkeyDefi(label, t);
      case 'pacer': return this.d.therapy.softkeyPacer(label, t);
    }
  }

  openSkList(which: SkList, idx: number, t: number) {
    this.d.s.overlay = { k: 'skCtx', which, idx: Math.max(0, idx), until: t + SK_LIST_TIMEOUT_MS };
  }

  skCtxItems(which: SkList): string[] {
    // QRS/PT: oben laut, unten „Aus“, in Zweierschritten
    if (which === 'QRS') return [...QRS_STEPS].reverse().map((v) => (v ? String(v) : 'Aus'));
    if (which === 'Ansichten') return this.d.views.map((v) => v.name);
    if (which === 'Trend') return ['Grafik', 'Tabelle'];
    return [...METRONOME_MODES].reverse(); // Metronom: oben „Kind kont.“, unten „Aus“
  }

  skCtxPress(o: Extract<Overlay, { k: 'skCtx' }>, t: number) {
    const s = this.d.s;
    const item = this.skCtxItems(o.which)[o.idx];
    s.overlay = null;
    if (o.which === 'Ansichten') {
      s.view = this.d.views.findIndex((v) => v.name === item);
      this.d.log.add(t, 'view.select', { view: item });
    } else if (o.which === 'Trend') s.panel = item === 'Grafik' ? 'trendGraph' : 'trendTable';
    else if (o.which === 'QRS') {
      s.qrsVolume = item === 'Aus' ? 0 : Number(item);
      this.d.log.add(t, 'qrs.volume', { v: s.qrsVolume });
    }
    else if (o.which === 'Metronom') {
      this.d.cpr.setMetronome(item as MetronomeMode, t);
    }
  }

  softkeyMonitor(label: string, t: number) {
    const s = this.d.s;
    if (s.panel === 'nibd') return this.softkeyNibd(label, t);
    if (s.panel === 'rekg') return this.d.rekg.softkeyRekg(label, t);
    if (s.panel === 'lz') {
      const z = LZ_SPEEDS, i = z.indexOf(s.lz.speed);
      if (label === 'Schließen') { s.focus = null; this.d.closePanel(); }
      if (label === 'LZ-EKG') { s.lz.active = !s.lz.active; s.focus = null; }
      if (label === 'Zoom+' && i < z.length - 1) this.d.rekg.lzZoom(z[i + 1], t);
      if (label === 'Zoom-' && i > 0) this.d.rekg.lzZoom(z[i - 1], t);
      if (label === 'Drucken') {
        // das gezeigte Langzeit-EKG (die 4 Kurvenfelder) ausdrucken
        const { latest } = this.d.rekg.lzRange(t);
        const t0 = s.lz.t0 ?? latest;
        this.d.print(t, 'LZ-EKG', `ab ${Math.round(t0)} ms · 4 x ${lzRowS(s.lz.speed).toFixed(1)} s · ${s.lz.speed} mm/s`);
      }
      return;
    }
    switch (label) {
      // Liste mit Lautstärken; erneuter Druck springt weiter (GAN S. 50)
      case 'QRS/PT': return this.openSkList('QRS', this.skCtxItems('QRS').indexOf(s.qrsVolume ? String(s.qrsVolume) : 'Aus'), t);
      case 'Ansichten': return this.openSkList('Ansichten', s.view, t);
      case 'Trend': return this.openSkList('Trend', s.panel === 'trendTable' ? 1 : 0, t);
      case 'Kurven': this.d.closePanel(); return;
      case 'LZ-EKG': this.d.rekg.openLz(); return;
      case 'R-EKG': return this.d.rekg.openRekg(t);
      case 'NIBD': s.panel = 'nibd'; this.d.nibdInitialEdit = false; return;
    }
  }

  softkeyNibd(label: string, t: number) {
    const s = this.d.s;
    const n = this.d.monitor.nibd;
    const ts = t / 1000;
    if (ts < n.lockUntil && label !== 'Schließen') return; // Softkeys nach Messung 5 s ausgegraut (GAN S. 148)
    switch (label) {
      case 'Modus': {
        const modes: NibdMode[] = ['Erw.', 'Kind', 'Neonat'];
        n.mode = modes[(modes.indexOf(n.mode) + 1) % 3];
        n.initial = NIBD_INITIAL[n.mode].def;
        return;
      }
      case 'Initial': this.d.nibdInitialEdit = !this.d.nibdInitialEdit; return;
      case 'Interv.': {
        if (!n.auto) return; // nur bei Intervallmessung bedienbar (ausgegraut, Foto Mattsee)
        const opts = [1, 2, 3, 5, 10, 15, 30, 60];
        n.intervalMin = opts[(opts.indexOf(n.intervalMin) + 1) % opts.length] ?? 5;
        return;
      }
      case 'Auto': this.d.monitor.nibdSetAuto(!n.auto); return;
      case 'Ansicht': s.nibdView = s.nibdView === 'big' ? 'trend' : 'big'; return;
      case 'Start': if (this.d.monitor.nibdStart(ts)) this.d.log.add(t, 'nibd.start'); return;
      case 'Stop': this.d.monitor.nibdStop(ts); this.d.log.add(t, 'nibd.stop'); return;
      case 'Schließen': s.panel = null; this.d.nibdInitialEdit = false; return;
    }
  }

}
