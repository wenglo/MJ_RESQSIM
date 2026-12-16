/** Telemetrie (Senden, Upload, Offline), Bluetooth und webMessage (GAN 9). Teil der Device State Engine (device.ts). */
import type { Device } from '../device';
import { COMMS_TIMING } from '../comms';
import type { BtEntry } from '../comms';
import { hhmm } from './util';

export class TelemetryUnit {
  constructor(private readonly d: Device) {}

  // ─── Telemetrie ───
  tmConnect(t: number) {
    const c = this.d.comms;
    if (c.offline) { c.tm = 'failed'; return this.d.msg(t, 'Offline-Modus aktiv'); }
    if (!this.d.cfg.get('Telemetrie.Einstellungen.gsm') && !this.d.cfg.get('Telemetrie.Einstellungen.wlan')) { c.tm = 'failed'; return; }
    if (c.tm === 'connected' || c.tm === 'connecting') return;
    // während des Aufbaus blinkt das Symbol „Funknetz-Verbindung“ (GAN S. 219)
    c.tm = 'connecting';
    this.d.log.add(t, 'telemetry.connecting');
    this.d.later(t + COMMS_TIMING.tmConnectMs, () => {
      if (c.tm !== 'connecting') return;
      if (!c.network) {
        // Server nicht gefunden (kein Funknetz): Symbol „Verbindung fehlgeschlagen“, Systemalarm (Tab. 11-1)
        c.tm = 'failed';
        c.raise('Fehler Server-Verbindung', 'Fehler Server-Verb.', 'low');
        this.d.log.add(this.d.nowMs, 'telemetry.failed');
        return;
      }
      c.tm = 'connected';
      this.d.log.add(this.d.nowMs, 'telemetry.connected');
    });
  }

  tmDisconnect(t: number) {
    const c = this.d.comms;
    if (c.tm !== 'connected' && c.tm !== 'connecting') return this.d.msg(t, 'Keine Verbindung');
    c.tm = 'disconnected'; // Symbol „vom Anwender getrennt“ (GAN Anhang A)
    this.d.log.add(t, 'telemetry.disconnect');
  }

  toggleOffline(t: number) {
    const c = this.d.comms;
    c.offline = !c.offline;
    if (c.offline) {
      // alle externen Verbindungen auf einmal getrennt (GAN 9.6)
      c.tm = 'none'; c.bt = 'none'; c.btLinks = []; c.btPending = null; c.discoverableUntil = 0;
      if (c.rekgTx?.state === 'running') c.rekgTx = { ...c.rekgTx, state: 'fail' };
    }
    this.d.log.add(t, 'offline', { on: c.offline });
    this.d.msg(t, c.offline ? 'Offline-Modus aktiviert' : 'Offline-Modus deaktiviert');
  }

  /** R-EKG an einen Empfänger senden (GAN 9.4.2) */
  sendTo(target: string, t: number) {
    const c = this.d.comms;
    const r = this.d.sendRekg;
    this.d.lists.listClose(true, t);
    if (!r) return;
    this.d.sendRekg = null;
    if (c.offline || (!this.d.cfg.get('Telemetrie.Einstellungen.gsm') && !this.d.cfg.get('Telemetrie.Einstellungen.wlan'))) return this.rekgFail(r.nr, target, t);
    if (c.tm !== 'connected') this.tmConnect(t);
    c.rekgTx = { state: 'running', target, nr: r.nr, since: t };
    this.d.log.add(t, 'rekg.send', { nr: r.nr, target });
    this.d.later(t + COMMS_TIMING.rekgSendMs, () => {
      if (c.rekgTx?.state !== 'running') return;
      // Abriss der Funkverbindung bzw. kein Netz: „Fehler R-EKG-Übertragung“ (GAN 9.4.2)
      if (!c.network || c.tm !== 'connected') return this.rekgFail(r.nr, target, this.d.nowMs);
      c.rekgTx = { ...c.rekgTx, state: 'ok', since: this.d.nowMs };
      this.d.log.add(this.d.nowMs, 'rekg.sent', { nr: r.nr, target });
    });
  }

  /** R-EKG-Übertragung fehlgeschlagen: Symbol mit Kreuz, Alarmmeldung „Fehler R-EKG-Übertragung“ (Systemalarm, niedrige
   *  Priorität, Tab. 11-1) */
  rekgFail(nr: number, target: string, t: number) {
    const c = this.d.comms;
    c.rekgTx = { state: 'fail', target, nr, since: t };
    c.raise('Fehler R-EKG-Übertragung', 'Fehler R-EKG-Übertr.', 'low');
    this.d.log.add(t, 'rekg.sendFail', { nr, target });
    this.d.msg(t, 'Fehler R-EKG-Übertragung');
  }

  /** Instruktor: Funknetz bzw. Bluetooth-Reichweite ändern. Ein Abriss trennt bestehende Verbindungen (GAN 9.4.2, 9.5). */
  setLinks(p: { network?: boolean; btRange?: boolean }, t: number) {
    const c = this.d.comms;
    if (p.network !== undefined && p.network !== c.network) {
      c.network = p.network;
      this.d.log.add(t, 'comms.network', { on: c.network });
      if (!c.network && this.d.s.power === 'on') {
        if (c.rekgTx?.state === 'running') this.rekgFail(c.rekgTx.nr, c.rekgTx.target, t);
        if (c.tm === 'connected' || c.tm === 'connecting') {
          c.tm = 'failed';
          c.raise('Fehler Server-Verbindung', 'Fehler Server-Verb.', 'low');
          this.d.log.add(t, 'telemetry.failed');
        }
      }
    }
    if (p.btRange !== undefined && p.btRange !== c.btRange) {
      c.btRange = p.btRange;
      this.d.log.add(t, 'comms.btRange', { on: c.btRange });
      if (!c.btRange && this.d.s.power === 'on' && c.btLinks.length) {
        for (const l of c.btLinks) this.d.log.add(t, 'bt.lost', { device: l.name });
        c.btLinks = [];
        c.bt = 'failed';
        this.d.msg(t, 'BT-Verbindung fehlgeschlagen');
      }
    }
  }

  /** Einsatz-Upload (GAN 9.4.3): Einsätze nacheinander hochladen, Protokoll drucken, Gerät ausschalten */
  startUpload(t: number) {
    const c = this.d.comms;
    if (c.offline || !c.network) { this.d.log.add(t, 'upload.abort'); return this.d.msg(t, 'Einsatz-Upload abgebrochen'); }
    const n = Math.max(1, this.d.einsaetze.length);
    const ids = this.d.einsaetze.map((e) => e.id);
    this.d.log.add(t, 'upload.start', { n });
    const step = (i: number, at: number) => {
      c.upload = { i, n };
      this.d.s.overlay = { k: 'info', title: 'Einsatz-Upload', lines: [[`Einsatz ${i} von ${n}`, 'wird hochgeladen']] };
      this.d.msg(at, `Einsatz ${i} von ${n} wird hochgeladen`);
      this.d.later(at + COMMS_TIMING.uploadPerEinsatzMs, () => {
        if (this.d.s.power !== 'on' || !c.upload) return;
        if (c.offline || !c.network) { c.upload = null; this.d.s.overlay = null; this.d.log.add(this.d.nowMs, 'upload.abort'); return this.d.msg(this.d.nowMs, 'Einsatz-Upload abgebrochen'); }
        if (i < n) return step(i + 1, this.d.nowMs);
        c.upload = null;
        this.d.s.overlay = null;
        this.d.log.add(this.d.nowMs, 'upload.done', { ids });
        this.d.msg(this.d.nowMs, 'Einsatz-Upload beendet');
        if (this.d.cfg.get('Telemetrie.Einstellungen.upPrint')) {
          const now = this.d.clockDate(this.d.nowMs);
          this.d.print(this.d.nowMs, 'Einsatz-Upload', [
            'PROTOKOLL EINSATZ-UPLOAD', `${now.toLocaleDateString('de-DE')} ${now.toLocaleTimeString('de-DE')}`,
            `FTP-Server: ${this.d.cfg.get('Telemetrie.Einstellungen.upSrv')}`, `TCP-Port: ${this.d.cfg.get('Telemetrie.Einstellungen.upTcp')}`,
            `Benutzer: ${this.d.cfg.get('Telemetrie.Einstellungen.upUser')}`, `FTP-Pfad: ${this.d.cfg.get('Telemetrie.Einstellungen.upPath')}`,
            `Erneut verbinden: ${this.d.cfg.get('Telemetrie.Einstellungen.upRetry')}`, 'Status: erfolgreich', 'Einsätze:', ...ids.map((x) => `  ${x}`),
          ].join('\n'));
        }
        // Gerät schaltet sich aus, sobald der Ausdruck fertig ist; hochgeladene Einsätze werden gelöscht (GAN S. 219)
        const off = () => {
          if (this.d.s.power !== 'on') return;
          if (this.d.printerBusy && this.d.nowMs - at < 60_000) return this.d.later(this.d.nowMs + 500, off);
          this.d.powerOff(this.d.nowMs, 'upload');
          this.d.einsaetze = this.d.einsaetze.filter((e) => !ids.includes(e.id));
        };
        this.d.later(this.d.nowMs + 1500, off);
      });
    };
    step(1, t);
  }

  // ─── Bluetooth ───
  btConnect(e: BtEntry | undefined, t: number) {
    const c = this.d.comms;
    if (!e) return;
    if (!this.d.lists.btAvailable()) { c.bt = 'failed'; return this.d.msg(t, 'BT-Verbindung nicht möglich'); }
    if (c.btLinks.some((l) => l.name === e.name && l.mac === e.mac)) return this.d.msg(t, `BT verbunden: ${e.name}`);
    // nur ein corpuls cpr gleichzeitig (GAN S. 224)
    if (e.kind === 'cpr' && c.btLinks.some((l) => l.kind === 'cpr')) return this.d.msg(t, 'BT-Verbindung nicht möglich');
    c.bt = 'connecting';
    c.btPending = e;
    this.d.log.add(t, 'bt.connecting', { device: e.name });
    this.d.later(t + COMMS_TIMING.btConnectMs, () => {
      if (c.btPending !== e) return;
      c.btPending = null;
      if (!this.d.lists.btAvailable() || !c.btRange) {
        // Gegenstelle nicht erreichbar: Meldung und Systemalarm „BT-Verbind. fehlgeschl.“ (mittlere Priorität, Tab. 11-1)
        c.bt = 'failed';
        c.raise('BT-Verbind. fehlgeschl.', 'BT-Verb. fehlg.', 'medium');
        this.d.log.add(this.d.nowMs, 'bt.failed', { device: e.name });
        return this.d.msg(this.d.nowMs, 'BT-Verbindung fehlgeschlagen');
      }
      c.btLinks.push(e);
      c.bt = 'connected';
      this.d.log.add(this.d.nowMs, 'bt.connected', { device: e.name });
      this.d.msg(this.d.nowMs, `BT verbunden: ${e.name}`);
    });
  }

  btDisconnect(e: BtEntry | undefined, t: number) {
    const c = this.d.comms;
    if (!e) return;
    c.btLinks = c.btLinks.filter((l) => l !== e);
    c.bt = c.btLinks.length ? 'connected' : 'disconnected';
    this.d.log.add(t, 'bt.disconnect', { device: e.name });
    this.d.msg(t, `BT getrennt: ${e.name}`);
  }

  /** Bluetooth-Seite (Hauptmenü „Drucker“, Schulung SW 3.1): Einstellungen und gespeicherte Verbindungen – Inhalt ANNAHME */
  btPageLines(): string[] {
    const c = this.d.comms;
    return [
      `Bluetooth: ${this.d.cfg.get('Bluetooth.Einstellungen.bt') && !c.offline ? 'aktiv' : 'inaktiv'}${c.offline ? ' (Offline-Modus)' : ''}`,
      `Geräte-PIN: ${this.d.cfg.get('Bluetooth.Einstellungen.pin')}`,
      `Verbunden: ${c.btLinks.map((l) => l.name).join(', ') || '--'}`,
      'Gespeicherte Verbindungen:',
      ...c.btDevices.map((d) => `  ${d.name}   ${d.mac}   PIN ${d.pin}`),
    ];
  }

  // ─── webMessage (GAN 9.7) ───
  /** Nachricht von corpuls.mission LIVE empfangen (Instruktor). false = keine Verbindung möglich (Offline-Modus) */
  receiveWebMessage(text: string, t: number): boolean {
    const c = this.d.comms;
    if (this.d.s.power !== 'on' || c.offline || !c.network) return false;
    const nr = (c.webMessages[c.webMessages.length - 1]?.nr ?? 0) + 1;
    c.webMessages.push({ nr, text, t, read: false, printed: false });
    this.d.log.add(t, 'webmessage.received', { nr, text });
    this.d.msg(t, `Neue webMessage Nr. ${nr} erhalten`);
    // Eingang (Bild 9-11): [Öffnen] sofort, sonst später über „Drucker“ ► „webMessage“
    if (!this.d.s.overlay) this.d.prompt('webMessage', `Neue webMessage Nr. ${nr} erhalten`, ['', '', '', 'Öffnen', '', '', 'Abbr.']);
    return true;
  }

  webOpen(idx: number, t: number) {
    const m = this.d.comms.webMessages[idx];
    if (!m || m.read) return;
    m.read = true;
    this.d.log.add(t, 'webmessage.opened', { nr: m.nr });
    // Alarm niedriger Priorität erlischt mit dem Öffnen
    for (const h of this.d.alarms.history) if (h.key === `WEBMSG${m.nr}`) h.acknowledged = true;
  }

  webPrint(list: (typeof this.d.comms.webMessages)[number][], t: number) {
    for (const m of list) {
      if (!m) continue;
      m.printed = true;
      this.d.log.add(t, 'webmessage.printed', { nr: m.nr });
      this.d.print(t, 'webMessage', `webMessage Nr. ${m.nr}   ${hhmm(this.d.clockDate(m.t))}\n${m.text}`);
    }
  }

}
