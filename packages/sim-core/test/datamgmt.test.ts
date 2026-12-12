/**
 * Datenmanagement, Telemetrie, Bluetooth, webMessage, Patientendaten, Ansichtsnamen, NIBD-Test, CPR-Test,
 * CPR summary, Einsatz-Upload und Einsatz-Übersicht – über den echten Bedienweg.
 */
import { describe, expect, it } from 'vitest';
import { Simulator, MAIN_MENU, TEXT_CHARS, ageFromBirth, type Device } from '../src';

let T = 0;
const tick = (sim: Simulator, ms: number, step = 50) => { const end = T + ms; for (; T < end; T += step) sim.tick(T); sim.tick(T); };
const press = (sim: Simulator, c: any, holdMs = 100) => {
  sim.feed({ kind: 'down', control: c, t: T, source: 'test' }); tick(sim, holdMs);
  sim.feed({ kind: 'up', control: c, t: T, source: 'test' }); tick(sim, 100);
};
const rot = (sim: Simulator, delta: number) => { sim.feed({ kind: 'rotate', delta, t: T, source: 'test' }); tick(sim, 60); };
function boot(): Simulator {
  T = 0;
  const sim = new Simulator();
  press(sim, 'POWER', 150);
  tick(sim, 6500, 100);
  return sim;
}
/** Hauptmenü ► Menü ► Eintrag über Drehrad */
function menu(sim: Simulator, m: string, item: string) {
  const i = MAIN_MENU.value.findIndex((x) => x.label === m);
  const j = MAIN_MENU.value[i].children.indexOf(item);
  expect(i, m).toBeGreaterThanOrEqual(0);
  expect(j, item).toBeGreaterThanOrEqual(0);
  press(sim, 'ENC'); rot(sim, i); press(sim, 'ENC'); if (j) rot(sim, j); press(sim, 'ENC');
}
const sk = (sim: Simulator, label: string) => {
  const i = sim.device.softkeyLabels().indexOf(label);
  expect(i, `Softkey ${label} in ${sim.device.softkeyLabels()}`).toBeGreaterThanOrEqual(0);
  press(sim, `SK${i + 1}`);
};
/** Text mit dem Zeichenrad eingeben (nur Zeichen aus TEXT_CHARS, Großbuchstaben per ↑, Leerzeichen per Leerz.) */
function type(sim: Simulator, text: string) {
  const d = sim.device;
  for (const ch of text) {
    const o = d.s.overlay as Extract<Device['s']['overlay'], { k: 'list' }>;
    if (ch === ' ') { sk(sim, 'Leerz.'); continue; }
    const lower = ch.toLowerCase();
    const want = TEXT_CHARS.indexOf(lower);
    expect(want, ch).toBeGreaterThanOrEqual(0);
    const upper = ch !== lower;
    if (upper !== o.edit!.caps) sk(sim, '↑');
    rot(sim, want - o.edit!.ci);
    press(sim, 'ENC');
  }
}
const lastPrint = (d: Device) => d.s.printer.jobs[0];

describe('Signale ► Ans. bearb. (GAN S. 186)', () => {
  it('Ansicht umbenennen: Name per Zeichenrad, [Eingabe], [OK]; Name erscheint in der Ansichtsauswahl', () => {
    const sim = boot();
    const d = sim.device;
    menu(sim, 'Signale', 'Ans. bearb.');
    expect(d.s.overlay).toMatchObject({ k: 'list', id: 'viewNames' });
    expect(d.listRows(d.s.overlay as any).map((r) => r.label)).toEqual(['Ansicht 1', 'Ansicht 2']);
    press(sim, 'ENC'); // bearbeiten
    expect(d.softkeyLabels()).toEqual(['', '', 'Leerz.', '←', '↑', '', 'Eingabe']);
    for (let k = 0; k < 8; k++) sk(sim, '←'); // alten Namen löschen
    type(sim, 'Schockraum 1');
    sk(sim, 'Eingabe');
    sk(sim, 'OK');
    expect(d.s.overlay).toBeNull();
    expect(d.views[0].name).toBe('Schockraum 1');
    expect((d as any).skCtxItems('Ansichten')).toContain('Schockraum 1');
  });
  it('höchstens 13 Zeichen; [Abbr.] verwirft die Änderung', () => {
    const sim = boot();
    const d = sim.device;
    menu(sim, 'Signale', 'Ans. bearb.');
    press(sim, 'ENC');
    for (let k = 0; k < 20; k++) press(sim, 'ENC');
    expect((d.s.overlay as any).edit.value.length).toBe(13);
    sk(sim, 'Eingabe');
    sk(sim, 'Abbr.');
    expect(d.views[0].name).toBe('Standard');
  });
  it('Zurück bricht erst die Eingabe ab, dann das Fenster ohne Übernahme', () => {
    const sim = boot();
    const d = sim.device;
    menu(sim, 'Signale', 'Ans. bearb.');
    press(sim, 'ENC'); press(sim, 'ENC');
    press(sim, 'BACK');
    expect(d.s.overlay).toMatchObject({ k: 'list', edit: null });
    press(sim, 'BACK');
    expect(d.s.overlay).toBeNull();
    expect(d.views[0].name).toBe('Standard');
  });
});

describe('Signale ► Aufzeichnung, Telemetrie ► Dienste', () => {
  it('Aufzeichnung: Dialog mit RTD-Tracks, nur BETREIBER ändert', () => {
    const sim = boot();
    const d = sim.device;
    menu(sim, 'Signale', 'Aufzeichnung');
    expect(d.s.overlay).toMatchObject({ k: 'config', id: 'Signale.Aufzeichnung' });
    press(sim, 'ENC');
    expect(d.s.message?.text).toBe('Nur für Anwender BETREIBER');
    d.s.user = 'BETREIBER';
    press(sim, 'ENC');
    expect(d.cfg.get('Signale.Aufzeichnung.DE')).toBe(true);
  });
  it('Dienste öffnet den Reiter „Dienste“ mit corpuls.web, Fax, R-EKG, Einsatz-Upload', () => {
    const sim = boot();
    const d = sim.device;
    menu(sim, 'Telemetrie', 'Dienste');
    const o = d.s.overlay as any;
    expect(o).toMatchObject({ k: 'config', id: 'Telemetrie.Einstellungen', tab: 1 });
    const groups = new Set(d.configFields(o).map((f) => f.group));
    expect([...groups]).toEqual(expect.arrayContaining(['corpuls.web', 'Fax', 'R-EKG', 'Einsatz-Upload']));
  });
});

describe('Telemetrie (GAN Kap. 9)', () => {
  it('Verbinden: Symbol blinkt beim Aufbau, dann Verbindung; Trennen = „vom Anwender getrennt“', () => {
    const sim = boot();
    const d = sim.device;
    menu(sim, 'Telemetrie', 'Verbinden');
    expect(d.comms.tm).toBe('connecting');
    tick(sim, 5000);
    expect(d.comms.tm).toBe('connected');
    menu(sim, 'Telemetrie', 'Verbindung trennen');
    expect(d.comms.tm).toBe('disconnected');
  });
  it('Offline-Modus trennt alle externen Verbindungen; Verbinden dann nicht möglich; erneut wählen beendet ihn', () => {
    const sim = boot();
    const d = sim.device;
    menu(sim, 'Telemetrie', 'Verbinden');
    tick(sim, 5000);
    menu(sim, 'Telemetrie', 'Offline-Modus');
    expect(d.comms.offline).toBe(true);
    expect(d.comms.tm).toBe('none');
    menu(sim, 'Telemetrie', 'Verbinden');
    expect(d.comms.tm).toBe('failed');
    menu(sim, 'Bluetooth', 'Verbinden');
    expect(d.s.message?.text).toBe('BT-Verbindung nicht möglich');
    menu(sim, 'Bluetooth', 'Offline-Modus'); // gleicher Schalter auch im Bluetooth-Menü
    expect(d.comms.offline).toBe(false);
  });
  it('Verbindungen (Telefonbuch): nur BETREIBER fügt hinzu/löscht; Löschen mit Abfrage [Ja]/[Nein]', () => {
    const sim = boot();
    const d = sim.device;
    menu(sim, 'Telemetrie', 'Verbindungen');
    const n = d.comms.phonebook.length;
    sk(sim, 'Löschen');
    expect(d.s.message?.text).toBe('Nur für Anwender BETREIBER');
    d.s.user = 'BETREIBER';
    sk(sim, 'Löschen');
    expect(d.softkeyLabels()).toContain('Ja');
    sk(sim, 'Nein');
    expect(d.comms.phonebook).toHaveLength(n);
    sk(sim, 'Löschen'); sk(sim, 'Ja');
    expect(d.comms.phonebook).toHaveLength(n - 1);
    rot(sim, 10); // „Ziel hinzufügen“
    press(sim, 'ENC');
    type(sim, 'Leitstelle');
    sk(sim, 'Eingabe');
    sk(sim, 'OK');
    expect(d.comms.phonebook.map((p) => p.name)).toContain('Leitstelle');
    // [Abbr.] stellt den vorherigen Stand her
    menu(sim, 'Telemetrie', 'Verbindungen');
    sk(sim, 'Löschen'); sk(sim, 'Ja');
    sk(sim, 'Abbr.');
    expect(d.comms.phonebook.map((p) => p.name)).toContain('Leitstelle');
    expect(d.comms.phonebook).toHaveLength(n);
  });
  it('Netzwerke: Kopieren mit Abfrage „Eintrag kopieren?“', () => {
    const sim = boot();
    const d = sim.device;
    d.s.user = 'BETREIBER';
    menu(sim, 'Telemetrie', 'Netzwerke');
    sk(sim, 'Kopieren'); sk(sim, 'Ja');
    expect(d.comms.networks).toHaveLength(2);
    sk(sim, 'OK');
    expect(d.comms.networks[1].name).toMatch(/KKH-WLAN/);
  });
  it('R-EKG senden: Ziel aus dem Telefonbuch, Übertragung läuft, Haken bei Erfolg (GAN 9.4.2)', () => {
    const sim = boot();
    const d = sim.device;
    d.monitor.setSensors({ ecg6: true }, T / 1000);
    sk(sim, 'R-EKG');
    tick(sim, 11000, 100);
    sk(sim, 'Start');
    // Geschlecht/Alter: [OK] am mittleren Softkey
    expect(d.softkeyLabels()).toEqual(['', '', '', 'OK', '', '', '']);
    press(sim, 'SK4');
    tick(sim, 3000, 100);
    expect(d.s.rekg.state).toBe('done');
    expect(d.rekgKeyDisabled('Senden', T)).toBe(false);
    sk(sim, 'Senden');
    expect(d.s.overlay).toMatchObject({ k: 'list', id: 'tmTarget' });
    press(sim, 'ENC'); // erster Empfänger
    expect(d.s.overlay).toBeNull();
    expect(d.comms.rekgTx).toMatchObject({ state: 'running', target: 'Uniklinik-Notaufnahme', nr: 1 });
    tick(sim, 6000, 100);
    expect(d.comms.rekgTx?.state).toBe('ok');
    expect(d.log.all().some((e) => e.type === 'rekg.sent')).toBe(true);
  });
  it('R-EKG senden im Offline-Modus: „Fehler R-EKG-Übertragung“', () => {
    const sim = boot();
    const d = sim.device;
    menu(sim, 'Telemetrie', 'Offline-Modus');
    sk(sim, 'R-EKG');
    tick(sim, 11000, 100);
    sk(sim, 'Start'); sk(sim, 'OK'); tick(sim, 3000, 100);
    sk(sim, 'Senden');
    rot(sim, 20); // Manuelles Ziel
    press(sim, 'ENC');
    type(sim, '0800');
    sk(sim, 'Eingabe');
    expect(d.comms.rekgTx?.state).toBe('fail');
    expect(d.s.message?.text).toBe('Fehler R-EKG-Übertragung');
  });
  it('Einsatz-Upload: Abfrage, Fortschritt je Einsatz, Protokoll, Gerät aus, Einsätze gelöscht (GAN 9.4.3)', () => {
    const sim = boot();
    const d = sim.device;
    // zweiter Einsatz
    press(sim, 'POWER'); sk(sim, 'OK'); tick(sim, 4000, 100); press(sim, 'POWER', 150); tick(sim, 6500, 100);
    expect(d.einsaetze).toHaveLength(2);
    menu(sim, 'Telemetrie', 'Einsatz-Upload');
    expect(d.s.overlay).toMatchObject({ k: 'prompt', text: 'Einsätze hochladen?' });
    sk(sim, 'OK');
    expect(d.s.message?.text).toBe('Einsatz 1 von 2 wird hochgeladen');
    tick(sim, 1600);
    expect(d.s.message?.text).toBe('Einsatz 2 von 2 wird hochgeladen');
    tick(sim, 1600);
    expect(d.s.message?.text).toBe('Einsatz-Upload beendet');
    expect(lastPrint(d).kind).toBe('Einsatz-Upload');
    expect(lastPrint(d).detail).toContain('PROTOKOLL EINSATZ-UPLOAD');
    tick(sim, 3000);
    expect(d.s.power).not.toBe('on');
    expect(d.einsaetze).toHaveLength(0);
  });
  it('Einsatz-Upload [Abbr.]: Einsatz wird fortgesetzt', () => {
    const sim = boot();
    const d = sim.device;
    menu(sim, 'Telemetrie', 'Einsatz-Upload');
    sk(sim, 'Abbr.');
    tick(sim, 5000);
    expect(d.s.power).toBe('on');
    expect(d.einsaetze).toHaveLength(1);
  });
});

describe('Bluetooth (GAN 9.5)', () => {
  it('Verbinden: Gerät wählen → „BT verbunden: [GERÄT]“; Trennen → „BT getrennt: [GERÄT]“', () => {
    const sim = boot();
    const d = sim.device;
    menu(sim, 'Bluetooth', 'Verbinden');
    expect(d.s.overlay).toMatchObject({ k: 'list', id: 'btTarget' });
    press(sim, 'ENC');
    expect(d.comms.btPending?.name).toBe('Medumat Transport Nr. 7');
    tick(sim, 3500);
    expect(d.s.message?.text).toBe('BT verbunden: Medumat Transport Nr. 7');
    expect(d.comms.bt).toBe('connected');
    menu(sim, 'Bluetooth', 'Verbindung trennen');
    expect(d.s.message?.text).toBe('BT getrennt: Medumat Transport Nr. 7');
    expect(d.comms.bt).toBe('disconnected');
  });
  it('mehrere Verbindungen: Trennen öffnet die Auswahl; nur ein corpuls cpr', () => {
    const sim = boot();
    const d = sim.device;
    menu(sim, 'Bluetooth', 'Verbinden'); press(sim, 'ENC'); tick(sim, 3500);
    menu(sim, 'Bluetooth', 'Verbinden'); rot(sim, 1); press(sim, 'ENC'); tick(sim, 3500);
    expect(d.comms.btLinks.map((l) => l.name)).toEqual(['Medumat Transport Nr. 7', 'corpuls cpr']);
    // Scan findet einen zweiten corpuls cpr – Verbindung nicht möglich
    menu(sim, 'Bluetooth', 'Verbinden');
    sk(sim, 'Scan');
    expect(d.s.message?.text).toBe('Scan läuft...');
    tick(sim, 3500);
    rot(sim, 2);
    press(sim, 'ENC');
    expect(d.s.message?.text).toBe('BT-Verbindung nicht möglich');
    menu(sim, 'Bluetooth', 'Verbindung trennen');
    expect(d.s.overlay).toMatchObject({ k: 'list', id: 'btDisconnect' });
    rot(sim, 1); sk(sim, 'OK');
    expect(d.s.message?.text).toBe('BT getrennt: corpuls cpr');
    expect(d.comms.btLinks).toHaveLength(1);
  });
  it('Erkennung zeigt die Bluetooth-PIN zum Pairing', () => {
    const sim = boot();
    const d = sim.device;
    menu(sim, 'Bluetooth', 'Erkennung');
    expect(d.s.message?.text).toBe('Bluetooth-PIN: 6673');
    expect(d.comms.discoverableUntil).toBeGreaterThan(T);
  });
  it('Verbindungen: höchstens 20 Einträge', () => {
    const sim = boot();
    const d = sim.device;
    d.s.user = 'BETREIBER';
    menu(sim, 'Bluetooth', 'Verbindungen');
    for (let k = 0; k < 25; k++) {
      rot(sim, 30); press(sim, 'ENC');
      if ((d.s.overlay as any).edit) { type(sim, 'x'); sk(sim, 'Eingabe'); }
    }
    expect(d.comms.btDevices).toHaveLength(20);
  });
  it('Defi-Modus: [Verbinden] baut die Verbindung zum corpuls cpr auf, danach ausgegraut', () => {
    const sim = boot();
    const d = sim.device;
    press(sim, 'AED'); tick(sim, 1000);
    if (d.s.overlay) press(sim, 'HOME');
    sk(sim, 'Verbinden');
    expect(d.s.overlay).toMatchObject({ k: 'list', id: 'btTarget' });
    rot(sim, 1); press(sim, 'ENC'); tick(sim, 3500);
    expect(d.comms.btLinks[0]?.kind).toBe('cpr');
    expect(d.rekgKeyDisabled('Verbinden', T)).toBe(true);
  });
  it('Drucker ► Bluetooth-Seite druckt PIN und gespeicherte Verbindungen', () => {
    const sim = boot();
    const d = sim.device;
    menu(sim, 'Drucker', 'Bluetooth-Seite');
    expect(lastPrint(d).kind).toBe('Bluetooth-Seite');
    expect(lastPrint(d).detail).toContain('Geräte-PIN: 6673');
    expect(lastPrint(d).detail).toContain('Medumat Transport Nr. 7');
  });
});

describe('webMessage (GAN 9.7)', () => {
  it('Eingang: Meldung, Alarm niedriger Priorität, [Öffnen]; Drucken; Alarm erlischt beim Öffnen', () => {
    const sim = boot();
    const d = sim.device;
    expect(d.receiveWebMessage('Bitte 12-Kanal-EKG senden', T)).toBe(true);
    tick(sim, 200);
    expect(d.s.message?.text).toBe('Neue webMessage Nr. 1 erhalten');
    expect(d.alarms.list().find((a) => a.key === 'WEBMSG1')?.priority).toBe('low');
    sk(sim, 'Öffnen');
    expect(d.s.overlay).toMatchObject({ k: 'list', id: 'webMsg', idx: 0 });
    expect(d.comms.webMessages[0].read).toBe(true);
    tick(sim, 200);
    expect(d.alarms.list().some((a) => a.key === 'WEBMSG1')).toBe(false);
    sk(sim, 'Drucken');
    expect(lastPrint(d).kind).toBe('webMessage');
    expect(lastPrint(d).detail).toContain('Bitte 12-Kanal-EKG senden');
    expect(d.log.all().some((e) => e.type === 'webmessage.printed')).toBe(true);
  });
  it('mehrere Nachrichten: [◄]/[►] blättern, [Drucke alle]; [Abbr.] beim Eingang → später über Drucker ► webMessage', () => {
    const sim = boot();
    const d = sim.device;
    d.receiveWebMessage('Erste', T); tick(sim, 100);
    sk(sim, 'Abbr.');
    d.receiveWebMessage('Zweite', T); tick(sim, 100);
    sk(sim, 'Abbr.');
    menu(sim, 'Drucker', 'webMessage');
    expect(d.s.overlay).toMatchObject({ k: 'list', id: 'webMsg', idx: 0 });
    expect(d.rekgKeyDisabled('◄', T)).toBe(true);
    sk(sim, '►');
    expect((d.s.overlay as any).idx).toBe(1);
    expect(d.comms.webMessages.every((m) => m.read)).toBe(true);
    const before = d.s.printer.jobs.length;
    sk(sim, 'Drucke alle');
    expect(d.s.printer.jobs.length).toBe(before + 2);
  });
  it('ohne Nachricht: „Keine webMessage vorhanden“; neuer Einsatz löscht die Nachrichten; offline kein Empfang', () => {
    const sim = boot();
    const d = sim.device;
    menu(sim, 'Drucker', 'webMessage');
    expect(d.s.message?.text).toBe('Keine webMessage vorhanden');
    d.receiveWebMessage('x', T);
    press(sim, 'HOME');
    press(sim, 'POWER'); sk(sim, 'OK'); tick(sim, 4000, 100); press(sim, 'POWER', 150); tick(sim, 6500, 100);
    expect(d.comms.webMessages).toHaveLength(0);
    menu(sim, 'Telemetrie', 'Offline-Modus');
    expect(d.receiveWebMessage('y', T)).toBe(false);
  });
});

describe('Patient ► Daten bearbeiten (GAN 8.2)', () => {
  it('Name, Geschlecht, Geburtsdatum → Alter berechnet und gesperrt; Name in der Statuszeile; R-EKG übernimmt Geschlecht/Alter', () => {
    const sim = boot();
    const d = sim.device;
    menu(sim, 'Patient', 'Daten bearbeiten');
    expect(d.softkeyLabels()).toEqual(['', 'Einst.', '', '', 'Abbr.', 'OK', '']);
    rot(sim, 2); press(sim, 'ENC'); type(sim, 'Max'); sk(sim, 'Eingabe');
    rot(sim, 1); press(sim, 'ENC'); type(sim, 'Mustermann'); sk(sim, 'Eingabe');
    rot(sim, 1); press(sim, 'ENC'); rot(sim, 1); press(sim, 'ENC'); // Geschlecht: Männlich
    rot(sim, 1); press(sim, 'ENC'); type(sim, '11.01.1946'); sk(sim, 'Eingabe');
    rot(sim, 2); press(sim, 'ENC'); rot(sim, 1); rot(sim, 12); press(sim, 'ENC'); // Gewicht: erste Drehung 75 kg, dann +12
    sk(sim, 'OK');
    const p = d.s.patient;
    expect(p).toMatchObject({ vorname: 'Max', nachname: 'Mustermann', sex: 'Männlich', birth: '11.01.1946', weight: 87 });
    expect(p.age).toBe(ageFromBirth('11.01.1946', d.clockDate(T)));
    expect(d.s.patientName).toBe('Mustermann, Max');
    expect(d.s.rekg.sex).toBe('männlich');
    expect(d.s.rekg.age).toBe(p.age);
    // Alter gesperrt, solange ein Geburtsdatum eingetragen ist
    menu(sim, 'Patient', 'Daten bearbeiten');
    const rows = d.listRows(d.s.overlay as any);
    expect(rows.find((r) => r.label === 'Alter')?.disabled).toBe(true);
    expect(rows.find((r) => r.label === 'Versicherten-Nr.')?.disabled).toBe(true);
    sk(sim, 'Abbr.');
    menu(sim, 'Drucker', 'Patientendaten');
    expect(lastPrint(d).detail).toContain('Patient: Mustermann, Max');
    expect(lastPrint(d).detail).toContain('Gewicht: 87 kg');
    menu(sim, 'Patient', 'Daten löschen');
    expect(d.s.patient.nachname).toBe('');
  });
  it('Ethnie nur, wenn vom BETREIBER aktiviert (GAN S. 191)', () => {
    const sim = boot();
    const d = sim.device;
    menu(sim, 'Patient', 'Daten bearbeiten');
    expect(d.listRows(d.s.overlay as any).some((r) => r.label === 'Ethnie')).toBe(false);
    sk(sim, 'Abbr.');
    d.cfg.set('Patient.Einstellungen.eth', true);
    menu(sim, 'Patient', 'Daten bearbeiten');
    expect(d.listRows(d.s.overlay as any).some((r) => r.label === 'Ethnie')).toBe(true);
  });
  it('Geburtsdatum: Alter korrekt, ungültige Daten ergeben kein Alter', () => {
    const now = new Date(2026, 11, 10);
    expect(ageFromBirth('11.12.1946', now)).toBe(79);
    expect(ageFromBirth('10.12.1946', now)).toBe(80);
    expect(ageFromBirth('31.02.1990', now)).toBeNull();
    expect(ageFromBirth('1.1.2030', now)).toBeNull();
    expect(ageFromBirth('abc', now)).toBeNull();
  });
});

describe('NIBD ► Test, Defi ► CPR-Test, CPR summary', () => {
  it('NIBD-Test: aufpumpen, halten, ablassen, „NIBD-Test erfolgreich“; ohne Manschette fehlgeschlagen', () => {
    const sim = boot();
    const d = sim.device;
    menu(sim, 'NIBD', 'Test');
    expect(d.s.message?.text).toBe('NIBD-Test fehlgeschlagen');
    d.monitor.setSensors({ nibdCuff: true }, T / 1000);
    tick(sim, 6000, 100);
    menu(sim, 'NIBD', 'Test');
    expect(d.monitor.nibd.phase).toBe('inflating');
    let max = 0;
    for (let k = 0; k < 400 && d.monitor.nibd.phase !== 'idle'; k++) { tick(sim, 100, 100); max = Math.max(max, d.monitor.nibd.cuff); }
    expect(max).toBe(d.monitor.nibd.initial);
    expect(d.s.message?.text).toBe('NIBD-Test erfolgreich');
    expect(d.monitor.nibd.last).toBeNull(); // kein Messwert
  });
  it('CPR-Test nur BETREIBER (GAN S. 234)', () => {
    const sim = boot();
    const d = sim.device;
    menu(sim, 'Defi', 'CPR-Test');
    expect(d.s.message?.text).toBe('Nur für Anwender BETREIBER');
    d.s.user = 'BETREIBER';
    menu(sim, 'Defi', 'CPR-Test');
    tick(sim, 2500);
    expect(d.s.message?.text).toBe('CPR-Test erfolgreich');
  });
  it('CPR summary: Auswertung aus dem CPR-Sensor; ohne Daten Meldung; Einsatz-Übersicht druckt sie auch für frühere Einsätze', () => {
    const sim = boot();
    const d = sim.device;
    menu(sim, 'Drucker', 'CPR summary');
    expect(d.s.message?.text).toBe('Keine CPR-Daten vorhanden');
    d.monitor.setSensors({ cprSensor: true }, T / 1000);
    d.physio.set({ rhythm: 'VF', cpr: true, cprRate: 110 } as any, T / 1000);
    tick(sim, 60000, 100);
    d.physio.set({ cpr: false }, T / 1000);
    tick(sim, 15000, 100);
    d.physio.set({ cpr: true }, T / 1000);
    tick(sim, 30000, 100);
    menu(sim, 'Drucker', 'CPR summary');
    const txt = lastPrint(d).detail;
    expect(lastPrint(d).kind).toBe('CPR summary');
    expect(txt).toMatch(/Mittlere Frequenz: 11\d \/min/);
    expect(txt).toMatch(/Mittlere Tiefe: 5,\d cm/);
    expect(txt).toMatch(/Pausen > 10 s: 1/);
    const ccf = Number(/CCF\): (\d+) %/.exec(txt)![1]);
    expect(ccf).toBeGreaterThan(80);
    expect(ccf).toBeLessThan(90);
    // nach dem Ausschalten aus der Einsatz-Übersicht
    press(sim, 'POWER'); sk(sim, 'OK'); tick(sim, 4000, 100); press(sim, 'POWER', 150); tick(sim, 6500, 100);
    press(sim, 'EINSATZ', 3300);
    expect(d.s.overlay).toMatchObject({ k: 'einsatz' });
    rot(sim, 1);
    sk(sim, 'CPR');
    expect(lastPrint(d).kind).toBe('CPR summary');
    expect(lastPrint(d).detail).toBe(txt);
  });
});

describe('Einsatz-Übersicht früherer Einsätze (GAN 8.5.2)', () => {
  it('[Trend] zeigt die Trenddaten des gewählten Einsatzes; Schließen kehrt zurück', () => {
    const sim = boot();
    const d = sim.device;
    tick(sim, 130000, 200);
    const n = d.monitor.trend.length;
    expect(n).toBeGreaterThan(0);
    press(sim, 'POWER'); sk(sim, 'OK'); tick(sim, 4000, 100); press(sim, 'POWER', 150); tick(sim, 6500, 100);
    press(sim, 'EINSATZ', 3300);
    rot(sim, 1);
    sk(sim, 'Trend');
    expect(d.s.panel).toBe('trendTable');
    expect(d.trendData()).toHaveLength(n);
    press(sim, 'BACK');
    expect(d.s.overlay).toMatchObject({ k: 'einsatz', idx: 1 });
    expect(d.trendData()).toBe(d.monitor.trend);
  });
  it('[LZ-EKG] eines früheren Einsatzes: Zeitachse über diesen Einsatz, EKG vorhanden', () => {
    const sim = boot();
    const d = sim.device;
    tick(sim, 60000, 100);
    const e1 = { from: d.einsaetze[0].startMs };
    press(sim, 'POWER'); sk(sim, 'OK'); tick(sim, 4000, 100);
    const end = d.einsaetze[0].endMs!;
    press(sim, 'POWER', 150); tick(sim, 6500, 100);
    press(sim, 'EINSATZ', 3300);
    rot(sim, 1);
    sk(sim, 'LZ-EKG');
    expect(d.s.panel).toBe('lz');
    const r = d.lzRange(T);
    expect(r.from).toBe(e1.from);
    expect(r.to).toBe(end);
    let mn = 9, mx = -9;
    for (let t = r.from / 1000 + 20; t < r.from / 1000 + 23; t += 0.004) { const v = d.monitor.ecg('II', t) ?? 0; mn = Math.min(mn, v); mx = Math.max(mx, v); }
    expect(mx - mn).toBeGreaterThan(0.8);
  });
  it('R-EKG-Übersicht: [Einst.] öffnet die R-EKG-Druckeinstellungen, [ECGmax] ohne Lizenz ausgegraut', () => {
    const sim = boot();
    const d = sim.device;
    sk(sim, 'R-EKG'); tick(sim, 11000, 100); sk(sim, 'Start'); sk(sim, 'OK'); tick(sim, 3000, 100);
    press(sim, 'HOME');
    press(sim, 'EINSATZ', 3300);
    sk(sim, 'R-EKG');
    expect(d.s.overlay).toMatchObject({ k: 'rekgList' });
    expect(d.rekgKeyDisabled('ECGmax', T)).toBe(true);
    sk(sim, 'Senden');
    expect(d.s.overlay).toMatchObject({ k: 'list', id: 'tmTarget' });
    sk(sim, 'Abbr.');
    expect(d.s.overlay).toMatchObject({ k: 'rekgList' });
    sk(sim, 'Einst.');
    expect(d.s.overlay).toMatchObject({ k: 'config', id: 'Drucker.Kurven', tab: 2 });
  });
});

describe('Instruktor: Funknetz, Bluetooth-Reichweite, Systemalarme (GAN 9.4.2, 9.5, Tab. 11-1)', () => {
  const rekg = (sim: Simulator) => {
    sim.device.monitor.setSensors({ ecg6: true }, T / 1000);
    sk(sim, 'R-EKG'); tick(sim, 11000, 100); sk(sim, 'Start'); sk(sim, 'OK'); tick(sim, 3000, 100);
  };
  const alarm = (d: Device, text: string) => d.alarms.list().find((a) => a.text === text);
  it('R-EKG senden ohne Funknetz: Übertragung scheitert, Systemalarm „Fehler R-EKG-Übertragung“ (niedrig) bis zur Bestätigung', () => {
    const sim = boot();
    const d = sim.device;
    d.setLinks({ network: false }, T);
    rekg(sim);
    sk(sim, 'Senden');
    press(sim, 'ENC');
    expect(d.comms.rekgTx?.state).toBe('running');
    tick(sim, 6000, 100);
    expect(d.comms.rekgTx?.state).toBe('fail');
    expect(d.comms.tm).toBe('failed');
    expect(alarm(d, 'Fehler R-EKG-Übertragung')?.priority).toBe('low');
    expect(alarm(d, 'Fehler Server-Verbindung')?.priority).toBe('low');
    // Bestätigen mit der Alarmtaste: Alarm verschwindet und kommt nicht wieder
    press(sim, 'ALARM'); press(sim, 'ALARM'); press(sim, 'ALARM'); tick(sim, 2000, 100); // Historie öffnen, zwei quittieren
    expect(alarm(d, 'Fehler R-EKG-Übertragung')).toBeUndefined();
    expect(alarm(d, 'Fehler Server-Verbindung')).toBeUndefined();
    expect(d.comms.sysAlarms).toHaveLength(0);
    press(sim, 'ALARM'); // nichts mehr zu quittieren: Historie schließt
    expect(d.s.overlay).toBeNull();
    // wieder Netz: erneut senden gelingt
    d.setLinks({ network: true }, T);
    sk(sim, 'Senden'); press(sim, 'ENC'); tick(sim, 6000, 100);
    expect(d.comms.rekgTx?.state).toBe('ok');
  });
  it('Funkabriss während der Übertragung: sofort „Fehler R-EKG-Übertragung“, Telemetrie fehlgeschlagen', () => {
    const sim = boot();
    const d = sim.device;
    rekg(sim);
    sk(sim, 'Senden'); press(sim, 'ENC');
    tick(sim, 2000, 100);
    d.setLinks({ network: false }, T);
    expect(d.comms.rekgTx?.state).toBe('fail');
    expect(d.comms.tm).toBe('failed');
    expect(d.s.message?.text).toBe('Fehler R-EKG-Übertragung');
    tick(sim, 500);
    expect(alarm(d, 'Fehler R-EKG-Übertragung')).toBeDefined();
    // späteres Erfolgs-Ereignis der abgebrochenen Übertragung darf den Zustand nicht überschreiben
    tick(sim, 5000, 100);
    expect(d.comms.rekgTx?.state).toBe('fail');
  });
  it('Telemetrie ► Verbinden ohne Funknetz: Aufbau blinkt, dann „fehlgeschlagen“ mit Systemalarm', () => {
    const sim = boot();
    const d = sim.device;
    d.setLinks({ network: false }, T);
    menu(sim, 'Telemetrie', 'Verbinden');
    expect(d.comms.tm).toBe('connecting');
    tick(sim, 4500, 100);
    expect(d.comms.tm).toBe('failed');
    expect(alarm(d, 'Fehler Server-Verbindung')).toBeDefined();
  });
  it('webMessage nur mit Funknetz; Einsatz-Upload ohne Netz bricht ab', () => {
    const sim = boot();
    const d = sim.device;
    d.setLinks({ network: false }, T);
    expect(d.receiveWebMessage('Test', T)).toBe(false);
    menu(sim, 'Telemetrie', 'Einsatz-Upload');
    sk(sim, 'OK');
    expect(d.s.message?.text).toBe('Einsatz-Upload abgebrochen');
    expect(d.s.power).toBe('on');
    d.setLinks({ network: true }, T);
    expect(d.receiveWebMessage('Test', T)).toBe(true);
  });
  it('Bluetooth außer Reichweite: Verbinden scheitert mit Meldung und Alarm „BT-Verbind. fehlgeschl.“ (mittel); Scan findet nichts', () => {
    const sim = boot();
    const d = sim.device;
    d.setLinks({ btRange: false }, T);
    menu(sim, 'Bluetooth', 'Verbinden');
    press(sim, 'ENC');
    expect(d.comms.bt).toBe('connecting');
    tick(sim, 3500);
    expect(d.comms.bt).toBe('failed');
    expect(d.comms.btLinks).toHaveLength(0);
    expect(d.s.message?.text).toBe('BT-Verbindung fehlgeschlagen');
    expect(alarm(d, 'BT-Verbind. fehlgeschl.')?.priority).toBe('medium');
    menu(sim, 'Bluetooth', 'Verbinden');
    sk(sim, 'Scan');
    tick(sim, 3500);
    expect(d.comms.scanFound).toHaveLength(0);
    expect(d.s.message?.text).toBe('Scan fehlgeschlagen');
  });
  it('Abriss einer bestehenden Bluetooth-Verbindung: „BT-Verbindung fehlgeschlagen“, Verbindung weg', () => {
    const sim = boot();
    const d = sim.device;
    menu(sim, 'Bluetooth', 'Verbinden'); press(sim, 'ENC'); tick(sim, 3500);
    expect(d.comms.btLinks).toHaveLength(1);
    d.setLinks({ btRange: false }, T);
    expect(d.comms.btLinks).toHaveLength(0);
    expect(d.comms.bt).toBe('failed');
    expect(d.s.message?.text).toBe('BT-Verbindung fehlgeschlagen');
    expect(d.log.all().some((e) => e.type === 'bt.lost')).toBe(true);
  });
  it('Umgebung bleibt über Aus/Ein erhalten, Kommunikationsalarme nicht (neuer Einsatz)', () => {
    const sim = boot();
    const d = sim.device;
    d.setLinks({ network: false, btRange: false }, T);
    menu(sim, 'Telemetrie', 'Verbinden'); tick(sim, 4500, 100);
    expect(d.comms.sysAlarms.length).toBe(1);
    press(sim, 'POWER'); sk(sim, 'OK'); tick(sim, 4000, 100); press(sim, 'POWER', 150); tick(sim, 6500, 100);
    expect(d.comms.network).toBe(false);
    expect(d.comms.btRange).toBe(false);
    expect(d.comms.sysAlarms).toHaveLength(0);
  });
});

describe('CPR-Qualität: Kompressionstiefe vom Instruktor (ERC 2021: 5–6 cm)', () => {
  const peak = (sim: Simulator, f: (t: number) => number | null) => { let m = 0; for (let t = T / 1000 - 3; t < T / 1000; t += 0.01) m = Math.max(m, f(t) ?? 0); return m; };
  it('flache Kompressionen senken auch das etCO₂ (weniger Auswurf); leitliniengerecht 10–20 mmHg', () => {
    const sim = boot();
    const d = sim.device;
    d.physio.set({ rhythm: 'VF', pulse: false, rr: 10, etco2: 18, cpr: true, cprDepthCm: 5.5 }, T / 1000);
    tick(sim, 60000, 100);
    const deep = d.physio.etco2();
    expect(deep).toBeGreaterThanOrEqual(17);
    expect(deep).toBeLessThanOrEqual(20);
    d.physio.set({ cprDepthCm: 2 }, T / 1000);
    tick(sim, 90000, 100);
    const shallow = d.physio.etco2();
    expect(shallow).toBeLessThan(deep * 0.5);
    expect(shallow).toBeGreaterThanOrEqual(3);
    // tiefer als 6 cm hebt das etCO₂ nicht über den eingestellten Wert
    d.physio.set({ cprDepthCm: 7 }, T / 1000);
    tick(sim, 30000, 100);
    expect(d.physio.etco2()).toBeLessThanOrEqual(18.01);
  });
  it('CPR-Sensor misst die eingestellte Tiefe; flache Kompressionen erzeugen weniger Druck', () => {
    const sim = boot();
    const d = sim.device;
    d.monitor.setSensors({ cprSensor: true, ibp: ['art', 'none', 'none', 'none'] }, T / 1000);
    d.physio.set({ rhythm: 'VF', pulse: false, rr: 0, cpr: true, cprDepthCm: 5.5 }, T / 1000);
    tick(sim, 4000, 50);
    const deep = peak(sim, (t) => d.monitor.cprDepth(t));
    const artDeep = peak(sim, (t) => d.physio.art(t));
    expect(deep).toBeGreaterThan(5.0);
    expect(deep).toBeLessThan(6.1);
    d.physio.set({ cprDepthCm: 3 }, T / 1000);
    tick(sim, 4000, 50);
    const flat = peak(sim, (t) => d.monitor.cprDepth(t));
    const artFlat = peak(sim, (t) => d.physio.art(t));
    expect(flat).toBeGreaterThan(2.5);
    expect(flat).toBeLessThan(3.6);
    expect(artFlat).toBeLessThan(artDeep * 0.7);
    // Tiefe wird begrenzt (physikalisch möglich)
    d.physio.set({ cprDepthCm: 20 }, T / 1000);
    expect(d.physio.state.cprDepthCm).toBe(8);
  });
});
