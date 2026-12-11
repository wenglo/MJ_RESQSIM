/**
 * Datenmanagement und Kommunikation (GAN Kap. 8 und 9): Telemetrie, Bluetooth, Offline-Modus, webMessage,
 * Patientendatensatz und die Texteingabe mit dem Dreh-/Drückrad (SW 3.1-Schulung „Signale ► Ans. bearb.“).
 *
 * Gerätefremde Gegenstellen (Server, Funknetz, corpuls cpr …) gibt es in der Simulation nicht: Verbindungen
 * kommen nach einer festen Aufbauzeit zustande (ANNAHME), solange die Schnittstelle aktiv und der
 * Offline-Modus aus ist.
 */

/** Zeichenvorrat der Texteingabe (Schulung SW 3.1, Folie „Signale ► Ans. bearb.“); Ziffern ANNAHME (Patienten-ID,
 *  Datum, Adresse) */
export const TEXT_CHARS = 'abcdefghijklmnopqrstuvwxyzäöüß0123456789.,-/()@:+';

/** Telefonbuch = Telemetrie-Verbindungen (GAN Bild 9-6, Schulung SW 3.1 „Telemetrie ► Verbindungen“) */
export interface PhoneEntry { name: string; addr: string; type: 'FAX-S' | 'CWEB' | 'CWEB AUTO' | 'E-Mail' }
export interface NetEntry { name: string; type: 'WLAN' | 'LAN'; mode: 'DHCP' | 'Statisch' }
export interface BtEntry { name: string; mac: string; pin: string; kind: 'cpr' | 'vent' | 'input' }
export interface WebMessage { nr: number; text: string; t: number; read: boolean; printed: boolean }

/** Beispieleinträge wie auf den Schulungsfolien (vom Betreiber konfiguriert) */
export const DEFAULT_PHONEBOOK = (): PhoneEntry[] => [
  { name: 'Uniklinik-Notaufnahme', addr: '+4998761234567', type: 'FAX-S' },
  { name: 'KKH - Stroke-Unit', addr: 'cweb.corpuls.com', type: 'CWEB' },
  { name: 'Herzzentrum', addr: 'cweb.corpuls.com', type: 'CWEB AUTO' },
  { name: 'Dr. Mustermann', addr: 'info@corpuls.com', type: 'E-Mail' },
];
export const DEFAULT_NETWORKS = (): NetEntry[] => [{ name: 'KKH-WLAN', type: 'WLAN', mode: 'DHCP' }];
export const DEFAULT_BT = (): BtEntry[] => [
  { name: 'Medumat Transport Nr. 7', mac: '01:23:45:AB:CD:EF', pin: '0123', kind: 'vent' },
  { name: 'corpuls cpr', mac: '00:1A:7D:3C:5E:21', pin: '0000', kind: 'cpr' },
];
/** Geräte, die ein [Scan] in der Nähe findet (Discovery-Modus) – ANNAHME */
export const BT_SCAN_FOUND: BtEntry[] = [{ name: 'corpuls cpr SN 1234', mac: '00:1A:7D:3C:5E:99', pin: '0000', kind: 'cpr' }];
/** Gespeicherte Bluetooth-Verbindungen: höchstens 20 (GAN S. 222) */
export const BT_MAX = 20;
/** Ethnien (GAN S. 191) */
export const ETHNIES = ['--', 'Afrikanisch', 'Europäisch', 'Indianisch', 'Asiatisch', 'Pazifisch', 'Unbekannt'];
export const SEXES = ['--', 'Männlich', 'Weiblich'];

/** Aufbauzeiten (ANNAHME: im Handbuch nur „kann je nach Netzqualität unterschiedlich lange dauern“) */
export const COMMS_TIMING = { tmConnectMs: 4000, btConnectMs: 3000, btScanMs: 3000, rekgSendMs: 5000, uploadPerEinsatzMs: 1500, cprTestMs: 2000, discoverableMs: 120_000 };

/** Patientendatensatz (GAN Bild 8-1/8-2, Schulung „Patient ► Daten bearbeiten“) */
export interface PatientData {
  id: string; fall: string; vorname: string; nachname: string; sex: string; ethnie: string; birth: string;
  age: number | null; weight: number | null; height: number | null; address: string; city: string;
}
export const EMPTY_PATIENT = (): PatientData => ({ id: '', fall: '', vorname: '', nachname: '', sex: '--', ethnie: '--', birth: '', age: null, weight: null, height: null, address: '', city: '' });
/** Felder in der Reihenfolge des Dialogs. text = Eingabe mit dem Zeichenrad; num/enum = Drehen */
export const PATIENT_FIELDS: { key: keyof PatientData | 'vnr' | 'kk' | 'karte'; label: string; kind: 'text' | 'num' | 'enum'; max?: number; range?: [number, number]; unit?: string; options?: string[] }[] = [
  { key: 'id', label: 'Patienten-ID', kind: 'text', max: 20 },
  { key: 'fall', label: 'Fallnummer', kind: 'text', max: 20 },
  { key: 'vorname', label: 'Vorname', kind: 'text', max: 20 },
  { key: 'nachname', label: 'Nachname', kind: 'text', max: 20 },
  { key: 'sex', label: 'Geschlecht', kind: 'enum', options: SEXES },
  { key: 'ethnie', label: 'Ethnie', kind: 'enum', options: ETHNIES },
  { key: 'birth', label: 'Geburtsdatum', kind: 'text', max: 10 },
  { key: 'age', label: 'Alter', kind: 'num', range: [0, 120] },
  { key: 'weight', label: 'Gewicht', kind: 'num', range: [1, 250], unit: 'kg' },
  { key: 'height', label: 'Größe', kind: 'num', range: [30, 230], unit: 'cm' },
  { key: 'address', label: 'Adresse', kind: 'text', max: 30 },
  { key: 'city', label: 'Ort', kind: 'text', max: 30 },
  // Krankenversichertenkarte: nur über den Kartenleser, nicht editierbar (GAN S. 198)
  { key: 'vnr', label: 'Versicherten-Nr.', kind: 'text' },
  { key: 'kk', label: 'KK/Kostenträger', kind: 'text' },
  { key: 'karte', label: 'Vers.-Karten-Nr.', kind: 'text' },
];

/** Alter aus „TT.MM.JJJJ“ zum Datum now; null bei ungültigem Datum */
export function ageFromBirth(birth: string, now: Date): number | null {
  const m = /^(\d{1,2})\.(\d{1,2})\.(\d{4})$/.exec(birth.trim());
  if (!m) return null;
  const [d, mo, y] = [Number(m[1]), Number(m[2]), Number(m[3])];
  const b = new Date(y, mo - 1, d);
  if (b.getDate() !== d || b.getMonth() !== mo - 1 || b > now) return null;
  let a = now.getFullYear() - y;
  if (now.getMonth() < mo - 1 || (now.getMonth() === mo - 1 && now.getDate() < d)) a--;
  return a >= 0 && a <= 130 ? a : null;
}

/** Texteingabe mit dem Rad: Drehen wählt das Zeichen, Drücken übernimmt es; Softkeys Leerz., ←, ↑, Eingabe */
export interface TextEdit { value: string; ci: number; caps: boolean; max: number }
export function textEdit(value: string, max: number): TextEdit { return { value, ci: 0, caps: false, max }; }
export function textChar(e: TextEdit): string { const c = TEXT_CHARS[e.ci]; return e.caps ? c.toUpperCase() : c; }
export function textRotate(e: TextEdit, delta: number) { e.ci = (((e.ci + delta) % TEXT_CHARS.length) + TEXT_CHARS.length) % TEXT_CHARS.length; }
export function textInsert(e: TextEdit, c: string) { if (e.value.length < e.max) e.value += c; }

export type TmState = 'none' | 'connecting' | 'connected' | 'failed' | 'disconnected';
export type BtState = 'none' | 'connecting' | 'connected' | 'failed' | 'disconnected';

/** Zustand der Datenschnittstellen. Konfiguration (Telefonbuch, Netzwerke, BT-Liste) bleibt beim Ausschalten erhalten,
 *  Verbindungen und webMessages gehören zum Einsatz (GAN S. 226: neue Einsatz → webMessages gelöscht). */
export class Comms {
  phonebook = DEFAULT_PHONEBOOK();
  networks = DEFAULT_NETWORKS();
  btDevices = DEFAULT_BT();
  offline = false;
  tm: TmState = 'none';
  bt: BtState = 'none';
  /** verbundene Bluetooth-Geräte (mehrere möglich, aber nur ein corpuls cpr) */
  btLinks: BtEntry[] = [];
  btPending: BtEntry | null = null;
  scanFound: BtEntry[] = [];
  scanning = false;
  discoverableUntil = 0;
  rekgTx: null | { state: 'running' | 'ok' | 'fail' | 'abort'; target: string; nr: number; since: number } = null;
  webMessages: WebMessage[] = [];
  /** Einsatz-Upload läuft (Upload-Bildschirm) */
  upload: null | { i: number; n: number } = null;
  /** Instruktor: Funknetz (Mobilfunk/WLAN) mit ausreichender Empfangsqualität verfügbar */
  network = true;
  /** Instruktor: Bluetooth-Gegenstellen (corpuls cpr, Beatmungsgerät) in Reichweite */
  btRange = true;
  /** ereignisartige Systemalarme (Tab. 11-1): bestehen, bis sie am Gerät bestätigt werden */
  sysAlarms: { key: string; text: string; short: string; prio: 'medium' | 'low' }[] = [];
  private alarmSeq = 0;
  raise(text: string, short: string, prio: 'medium' | 'low') {
    this.sysAlarms.push({ key: `COMMS${++this.alarmSeq}`, text, short, prio });
  }

  /** neuer Einsatz: Verbindungen und Nachrichten verwerfen, Konfiguration behalten */
  session() {
    this.tm = 'none'; this.bt = 'none'; this.btLinks = []; this.btPending = null; this.scanFound = []; this.scanning = false;
    this.discoverableUntil = 0; this.rekgTx = null; this.webMessages = []; this.upload = null; this.sysAlarms = [];
  }
  /** Werkszustand (z. B. Instruktor „Reset“) */
  factory() {
    this.session();
    this.phonebook = DEFAULT_PHONEBOOK(); this.networks = DEFAULT_NETWORKS(); this.btDevices = DEFAULT_BT(); this.offline = false;
  }
  snapshot() { return JSON.stringify({ p: this.phonebook, n: this.networks, b: this.btDevices }); }
  restore(s: string) { const o = JSON.parse(s); this.phonebook = o.p; this.networks = o.n; this.btDevices = o.b; }
}
