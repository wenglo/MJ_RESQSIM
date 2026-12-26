/**
 * Steuerprotokoll Instruktor → Gerät (Instruktorensteuerung, Masterprompt §22).
 * Die Instruktor-Oberfläche kann lokal (gleiche Seite) oder über das Netzwerk (Tablet/Handy) laufen.
 * Teilnehmer sehen nur die Geräteoberfläche; Szenarioparameter bleiben beim Instruktor.
 */
import { authClosed, authLost, clientId } from './auth';
import type { Device, PatientState, RhythmId, Sensors } from '@resqsim/sim-core';
import { DEFAULT_PATIENT, DEFAULT_SENSORS, RHYTHMS, rhythmDef, validPatientPartial } from '@resqsim/sim-core';

export type Command =
  | { t: 'patient'; p: Partial<PatientState> }
  /** Zustandswechsel mit Übergangszeit: Zahlenwerte laufen linear zum Ziel, alles andere gilt sofort */
  | { t: 'trend'; p: Partial<PatientState>; durS: number }
  | { t: 'patientReset' }
  | { t: 'sensors'; p: Partial<Sensors> }
  | { t: 'modules'; p: { pbox?: 'ir' | 'radio' | 'none'; defi?: 'ir' | 'radio' | 'none'; mains?: boolean } }
  | { t: 'battery'; k: 'mon' | 'pbox' | 'defi'; v: number }
  | { t: 'paper'; v: boolean }
  | { t: 'shockOutcome'; v: null | { rhythm: RhythmId; pulse: boolean } }
  /** freigeschaltete EKG-Interpretation (Lizenz): Glasgow Full Scale oder HES Pro */
  | { t: 'interp'; v: 'glasgow' | 'hes' }
  /** Umgebung: Funknetz (Mobilfunk/WLAN) verfügbar, Bluetooth-Gegenstellen in Reichweite */
  | { t: 'links'; p: { network?: boolean; btRange?: boolean } }
  /** Nachricht der Leitstelle über corpuls.mission LIVE (GAN 9.7) */
  | { t: 'webMessage'; text: string }
  /** neue Übung: Patient, Sensoren, Module und Umgebung in den Ausgangszustand (Gerät bleibt, wie es ist) */
  | { t: 'reset' }
  /** Bildschirmspiegel für die Instruktor-Ansicht „Monitor“ anfordern (gilt einige Sekunden) */
  | { t: 'mirror' };

export interface DeviceEvent {
  /** fortlaufende Nummer im Geräteprotokoll: eindeutig und stabil (Schlüssel der Ereignisliste) */
  id: number;
  /** Zeitpunkt (Epoche ms), aus der Gerätezeit über einen festen Bezug – ändert sich zwischen Meldungen nicht */
  at: number;
  type: string;
  text: string;
  level: 'info' | 'therapy' | 'alarm';
  /** Merkmal für Auswertungen (Szenario-Auslöser): Ereignisart der Ereignis-Taste, Betriebsart, Schock synchron/asynchron */
  k?: string;
}
/** Wichtige Aktionen am Gerät: werden in Aufnahme und Debriefing zu Markern mit Symbol (Blitz für den Schock …).
 *  Alles Übrige (Energiewahl, Laden, Alarme, Moduswechsel) bleibt im Protokoll – sonst ist das Video mit Markern
 *  überladen. Dieselbe Liste führt der Hub (KEY_EVENTS in resqsim_hub/recorder.py). */
export const KEY_EVENTS = { 'defi.shock': 'shock', 'aed.result': 'analysis', 'pacer.mode': 'pacer', 'rekg.start': 'ecg12', 'device.event': 'event' } as const;
export type KeyIcon = (typeof KEY_EVENTS)[keyof typeof KEY_EVENTS];
export const keyEvent = (type: string): KeyIcon | null => (KEY_EVENTS as Record<string, KeyIcon>)[type] ?? null;
/** Merkmal eines Geräteereignisses für Szenario-Auslöser und Checklisten */
export function eventKey(type: string, data: Record<string, unknown> | undefined): string | undefined {
  if (type === 'device.event') return typeof data?.kind === 'string' ? data.kind : undefined;
  if (type === 'mode.change' || type === 'pacer.mode') return typeof data?.mode === 'string' ? data.mode : undefined;
  if (type === 'defi.shock') return data?.synced ? 'sync' : 'async';
  return undefined;
}
export interface Snapshot {
  /** Kennung der Geräteseite (je Browser-Tab, bleibt beim Neuladen): der Instruktor folgt genau einem Gerät */
  dev?: string;
  /** Gerätezeit (Epoche ms, gleiche Basis wie DeviceEvent.at): gemeinsame Zeitbasis für den Instruktor */
  now: number;
  /** laufender Übergang: verbleibende Sekunden, Gesamtdauer und Zielwerte */
  trend: { remainingS: number; durS: number; to: Partial<PatientState> } | null;
  events: DeviceEvent[];
  patient: PatientState;
  sensors: Sensors;
  modules: { pbox: string; defi: string; mains: boolean; batt: { mon: number; pbox: number; defi: number } };
  paper: boolean;
  shockOutcome: null | { rhythm: RhythmId; pulse: boolean };
  interp: 'glasgow' | 'hes';
  comms: {
    network: boolean; btRange: boolean; offline: boolean; tm: string; bt: string; btLinks: string[];
    rekgTx: null | { state: string; target: string; nr: number };
    webMessages: { nr: number; text: string; read: boolean }[];
  };
  display: {
    power: string; mode: string; hf: number | null; spo2: number | null; pp: number | null; etco2: number | null; af: number | null;
    t1: number | null; t2: number | null; ibp: ({ sys: number; dia: number; mean: number } | null)[]; cpr: number | null;
    nibd: string | null; nibdRunning: boolean; alarm: string | null; alarmPrio: string | null;
    alarms: { text: string; prio: string; active: boolean }[];
    energy: number; defiPhase: string; shocks: number;
    pacer: { on: boolean; mode: string; rate: number; ma: number }; metronome: string; user: string;
    /** Patientenkategorie der NIBD (Erw./Kind/Neonat) */
    patCat: string;
  };
}

// ───────── Übergänge (Trends) ─────────
type NumKey = { [K in keyof PatientState]: PatientState[K] extends number ? K : never }[keyof PatientState];
/** je Wert eigener Verlauf: ein neuer Übergang ersetzt nur die Werte, die er selbst ändert – laufende Übergänge
 *  anderer Werte laufen weiter (sonst blieben sie auf halbem Weg stehen) */
interface Ramp { from: number; to: number; t0: number; durMs: number }
interface Trend { k: Partial<Record<NumKey, Ramp>>; last: number }
const trends = new WeakMap<Device, Trend>();
const DEC2 = new Set<string>(['temp1', 'temp2', 'perfusionIndex', 'vfAmplitudeMv', 'stElevationMv', 'cprDepthCm']);
const round = (k: NumKey, v: number) => (DEC2.has(k) ? Math.round(v * 100) / 100 : Math.round(v));

function startTrend(dev: Device, p: Partial<PatientState>, durS: number, tMs: number) {
  const cur = dev.physio.state;
  const now: Partial<PatientState> = {};
  const tr: Trend = trends.get(dev) ?? { k: {}, last: 0 };
  // ROSC aus dem Kreislaufstillstand: Blutdruck, SpO₂, Perfusion und Frequenz waren ohne Auswurf nicht messbar –
  // sie gelten sofort (kein Abgleiten von unsichtbaren Stillstandswerten). etCO₂ steigt physiologisch verzögert.
  const perf = (s: PatientState) => s.pulse && rhythmDef(s.rhythm).organized;
  const rosc = !perf(cur) && perf({ ...cur, ...p });
  const ROSC_NOW = new Set(['sys', 'dia', 'spo2', 'perfusionIndex', 'hr']);
  let ramped = false;
  for (const [k, v] of Object.entries(p) as [keyof PatientState, unknown][]) {
    delete tr.k[k as NumKey]; // neuer Befehl für diesen Wert ersetzt dessen laufenden Übergang
    if (typeof v === 'number' && durS > 0 && typeof cur[k] === 'number' && !(rosc && ROSC_NOW.has(k))) {
      tr.k[k as NumKey] = { from: cur[k] as number, to: v, t0: tMs, durMs: durS * 1000 };
      ramped = true;
    } else (now as Record<string, unknown>)[k] = v;
  }
  // Rhythmuswechsel ohne Frequenzvorgabe würde die Standardfrequenz setzen – beim Übergang aktuelle Frequenz halten
  if (now.rhythm && ramped && tr.k.hr) now.hr = cur.hr;
  if (Object.keys(now).length) dev.physio.set(now, tMs / 1000);
  tr.last = 0;
  if (Object.keys(tr.k).length) trends.set(dev, tr);
  else trends.delete(dev);
}

/** im Gerätetakt aufrufen: laufende Übergänge fortschreiben (max. 4×/s) */
export function tickTrend(dev: Device, tMs: number) {
  const tr = trends.get(dev);
  if (!tr || tMs - tr.last < 250) return;
  tr.last = tMs;
  const p: Partial<PatientState> = {};
  for (const k of Object.keys(tr.k) as NumKey[]) {
    const r = tr.k[k]!;
    const f = Math.min(1, (tMs - r.t0) / r.durMs);
    (p as Record<string, number>)[k] = round(k, r.from + (r.to - r.from) * f);
    if (f >= 1) delete tr.k[k];
  }
  dev.physio.set(p, tMs / 1000);
  if (!Object.keys(tr.k).length) trends.delete(dev);
}

// ───────── Ereignisse für den Instruktor ─────────
const MODE: Record<string, string> = { monitor: 'Monitor', aed: 'AED', manual: 'Manuelle Defibrillation', pacer: 'Schrittmacher' };
const RHYTHM_NAME: Record<string, string> = { SR: 'Sinusrhythmus', ASY: 'Asystolie', VF: 'Kammerflimmern', VT: 'Kammertachykardie' };
const DISCHARGE: Record<string, string> = { timeout: 'Zeitüberschreitung', user: 'Abbruch', reanalysis: 'Analyse', modeChange: 'Moduswechsel', energyChange: 'Energiewechsel' };
const onOff = (v: unknown) => (v ? 'ein' : 'aus');
/** Klartext eines Geräteereignisses für den Instruktor; null = für den Instruktor ohne Belang (z. B. Menübedienung) */
export function describe(type: string, d: Record<string, unknown> = {}): { text: string; level: DeviceEvent['level'] } | null {
  switch (type) {
    case 'power.on': return { text: 'Gerät eingeschaltet', level: 'info' };
    case 'power.ready': return { text: 'Gerät betriebsbereit', level: 'info' };
    case 'power.off': return { text: d.reason === 'upload' ? 'Gerät ausgeschaltet (nach Einsatz-Upload)' : 'Gerät ausgeschaltet', level: 'info' };
    case 'mode.change': return { text: `Modus: ${MODE[String(d.mode)] ?? d.mode}`, level: d.mode === 'monitor' ? 'info' : 'therapy' };
    case 'aed.analysisStart': return { text: 'AED-Analyse gestartet', level: 'therapy' };
    case 'aed.result': return { text: d.result === 'shock' ? 'Analyse: Schock empfohlen' : d.result === 'noShock' ? 'Analyse: kein Schock empfohlen' : `Analyse: ${d.result}`, level: 'therapy' };
    case 'defi.energy': return { text: `Energie gewählt: ${d.energyJ} J`, level: 'therapy' };
    case 'defi.padsType': return { text: d.child ? 'Kinder-Klebeelektroden erkannt (höchstens 100 J)' : 'Erwachsenen-Klebeelektroden erkannt', level: 'therapy' };
    case 'defi.charge': return { text: `Laden ${d.energyJ} J`, level: 'therapy' };
    case 'defi.ready': return { text: 'Schockbereit', level: 'therapy' };
    case 'defi.shock': return { text: `Schock ${d.n}: ${d.energyJ} J${d.synced ? ' (synchronisiert)' : ''}`, level: 'therapy' };
    case 'defi.sync': return { text: `Synchronisation: ${d.mode === 'sync' ? 'ein' : d.mode === 'async' ? 'aus' : 'automatisch'}`, level: 'therapy' };
    case 'defi.internalDischarge': return { text: `Interne Entladung${d.reason ? ` (${DISCHARGE[String(d.reason)] ?? d.reason})` : ''}`, level: 'info' };
    case 'scenario.shockOutcome': return { text: `Nach Schock: ${RHYTHM_NAME[String(d.rhythm)] ?? d.rhythm}${d.pulse ? ' mit Puls' : ''}`, level: 'therapy' };
    case 'pacer.mode': return { text: `Schrittmacher ${d.mode}`, level: 'therapy' };
    case 'pacer.intensity': return { text: `Schrittmacher ${d.mA} mA`, level: 'therapy' };
    case 'pacer.rate': return { text: `Schrittmacher ${d.rate}/min`, level: 'therapy' };
    case 'pacer.off': return { text: 'Schrittmacher aus', level: 'therapy' };
    case 'pacer.pause': return { text: 'Schrittmacher Pause', level: 'therapy' };
    case 'pacer.resume': return { text: 'Schrittmacher fortgesetzt', level: 'therapy' };
    case 'metronome': return { text: `Metronom: ${d.mode}`, level: 'info' };
    case 'nibd.start': return { text: 'NIBD-Messung gestartet', level: 'info' };
    case 'nibd.result': return { text: `NIBD ${d.sys}/${d.dia} (${d.map})`, level: 'info' };
    case 'nibd.error': return { text: `NIBD-Messung fehlgeschlagen${d.err ? `: ${d.err}` : ''}`, level: 'info' };
    case 'nibd.stop': return { text: 'NIBD-Messung abgebrochen', level: 'info' };
    case 'nibd.test': return { text: `NIBD-Test ${d.ok ? 'erfolgreich' : 'fehlgeschlagen'}`, level: 'info' };
    case 'ibp.calibrate': return { text: `IBD P${d.ch} Nullabgleich ${d.ok ? 'erfolgreich' : 'fehlgeschlagen'}`, level: 'info' };
    case 'alarm.raise': return { text: `Alarm: ${d.text}`, level: 'alarm' };
    case 'alarm.ack': return { text: `Alarm bestätigt: ${d.text}`, level: 'info' };
    case 'alarm.suppress': return { text: d.on ? 'Alarme stummgeschaltet (Alarm AUS)' : 'Alarme wieder aktiv', level: 'alarm' };
    case 'alarm.paramToggle': return { text: `Alarm ${d.param} ${onOff(d.on)}${d.reason ? ` (${d.reason})` : ''}`, level: 'info' };
    case 'alarm.autoLimits': return { text: 'Alarmgrenzen automatisch gesetzt', level: 'info' };
    case 'alarm.vtvf': return { text: `VT/VF-Alarm ${onOff(d.on)}`, level: 'info' };
    case 'print': return { text: `Ausdruck: ${d.kind}`, level: 'info' };
    case 'device.screenshot': return { text: 'Bildschirmfoto gespeichert', level: 'info' };
    case 'rekg.start': return { text: `${d.leads ?? 12}-Kanal-EKG aufgezeichnet`, level: 'info' };
    case 'rekg.patient': return { text: `R-EKG ${d.nr}: Patientendaten bestätigt`, level: 'info' };
    case 'rekg.send': return { text: `R-EKG ${d.nr} wird gesendet an ${d.target}`, level: 'info' };
    case 'rekg.sent': return { text: `R-EKG ${d.nr} übertragen an ${d.target}`, level: 'info' };
    case 'rekg.sendFail': return { text: `R-EKG ${d.nr}: Übertragung fehlgeschlagen`, level: 'alarm' };
    case 'device.event': return { text: d.kind && d.kind !== 'manual' ? `Ereignis: ${d.kind}` : 'Ereignis-Taste gedrückt', level: 'therapy' };
    case 'device.eventDelete': return { text: `Ereignis gelöscht${d.kind ? `: ${d.kind}` : ''}`, level: 'info' };
    case 'patient.data': return { text: 'Patientendaten bearbeitet', level: 'info' };
    case 'patient.delete': return { text: 'Patientendaten gelöscht', level: 'info' };
    case 'cpr.test': return { text: `CPR-Test ${d.ok ? 'erfolgreich' : 'fehlgeschlagen'}`, level: 'info' };
    case 'user.login': return { text: `Anmeldung als ${d.user}`, level: 'info' };
    case 'access.denied': return { text: 'Zugangscode falsch', level: 'info' };
    case 'telemetry.connecting': return { text: 'Telemetrie: Verbindungsaufbau', level: 'info' };
    case 'telemetry.connected': return { text: 'Telemetrie verbunden', level: 'info' };
    case 'telemetry.failed': return { text: 'Telemetrie: Verbindung fehlgeschlagen', level: 'alarm' };
    case 'telemetry.disconnect': return { text: 'Telemetrie getrennt', level: 'info' };
    case 'offline': return { text: `Offline-Modus ${onOff(d.on)}`, level: 'info' };
    case 'upload.start': return { text: `Einsatz-Upload gestartet (${d.n})`, level: 'info' };
    case 'upload.done': return { text: 'Einsatz-Upload beendet', level: 'info' };
    case 'upload.abort': return { text: 'Einsatz-Upload abgebrochen', level: 'alarm' };
    case 'bt.connecting': return { text: `Bluetooth: verbinde ${d.device}`, level: 'info' };
    case 'bt.connected': return { text: `Bluetooth verbunden: ${d.device}`, level: 'info' };
    case 'bt.failed': return { text: `Bluetooth fehlgeschlagen: ${d.device}`, level: 'alarm' };
    case 'bt.lost': return { text: `Bluetooth-Verbindung abgerissen: ${d.device}`, level: 'alarm' };
    case 'bt.disconnect': return { text: `Bluetooth getrennt: ${d.device}`, level: 'info' };
    case 'webmessage.received': return { text: `webMessage Nr. ${d.nr} empfangen`, level: 'info' };
    case 'webmessage.opened': return { text: `webMessage Nr. ${d.nr} geöffnet`, level: 'info' };
    case 'webmessage.printed': return { text: `webMessage Nr. ${d.nr} gedruckt`, level: 'info' };
    case 'comms.network': return { text: `Instruktor: Funknetz ${d.on ? 'verfügbar' : 'ausgefallen'}`, level: 'info' };
    case 'comms.btRange': return { text: `Instruktor: Bluetooth-Geräte ${d.on ? 'in Reichweite' : 'außer Reichweite'}`, level: 'info' };
    case 'modules': {
      const parts: string[] = [];
      const link = (v: unknown) => (v === 'ir' ? 'gesteckt' : v === 'radio' ? 'Funk' : 'getrennt');
      if (d.pbox !== undefined) parts.push(`Patientenbox ${link(d.pbox)}`);
      if (d.defi !== undefined) parts.push(`Defibrillator ${link(d.defi)}`);
      return parts.length ? { text: parts.join(', '), level: 'info' } : null;
    }
    default: return null;
  }
}

/** Bezug Gerätezeit → Epoche je Gerät: einmal festgelegt, damit Zeitstempel zwischen Meldungen nicht schwanken */
const epochs = new WeakMap<Device, number>();

const LINKS = ['ir', 'radio', 'none'];
const isObj = (x: unknown): x is Record<string, unknown> => !!x && typeof x === 'object' && !Array.isArray(x);
/** Befehle kommen unauthentisiert über das LAN (oder aus Szenario-Dateien): jeder Wert wird hier geprüft,
 *  Ungültiges verworfen – der Gerätezustand bleibt immer gültig */
/** Therapieelektroden als eine Auswahl: corPatch für Erwachsene und für Kinder (corPatch easy Pediatric) getrennt */
export type PadsChoice = 'none' | 'corpatch' | 'corpatchPed' | 'paddles';
export const PADS_CHOICES: [PadsChoice, string][] = [['none', 'keine'], ['corpatch', 'Klebe-Pads'], ['corpatchPed', 'Kinder-Pads'], ['paddles', 'Paddles']];
export const padsChoice = (s: Snapshot): PadsChoice => (s.sensors.pads === 'corpatch' && s.sensors.padsPed ? 'corpatchPed' : s.sensors.pads);
export const padsCommand = (v: string): Command => ({ t: 'sensors', p: v === 'corpatchPed' ? { pads: 'corpatch', padsPed: true } : { pads: v as 'none', padsPed: false } });

export function applyCommand(dev: Device, c: Command, tMs: number) {
  const ts = tMs / 1000;
  if (!isObj(c)) return;
  switch (c.t) {
    case 'trend': {
      if (!isObj(c.p)) return;
      // Übergangsdauer: ungültig = sofort; höchstens 10 min (Instruktor bietet bis 2 min)
      const durS = typeof c.durS === 'number' && Number.isFinite(c.durS) ? Math.min(600, Math.max(0, c.durS)) : 0;
      return startTrend(dev, validPatientPartial(c.p), durS, tMs);
    }
    case 'patient': if (!isObj(c.p)) return; trends.delete(dev); return dev.physio.set(c.p, ts);
    case 'patientReset': trends.delete(dev); return dev.physio.set({ ...DEFAULT_PATIENT }, ts);
    case 'sensors': if (!isObj(c.p)) return; return dev.monitor.setSensors(c.p, ts);
    case 'modules': {
      if (!isObj(c.p)) return;
      const { mains, pbox, defi } = c.p;
      if (typeof mains === 'boolean') dev.s.modules.mains = mains;
      const links = { ...(LINKS.includes(pbox as string) ? { pbox } : {}), ...(LINKS.includes(defi as string) ? { defi } : {}) };
      if (Object.keys(links).length) dev.setModules(links, tMs);
      return;
    }
    case 'battery':
      if ((c.k === 'mon' || c.k === 'pbox' || c.k === 'defi') && typeof c.v === 'number' && Number.isFinite(c.v)) dev.s.modules.batt[c.k] = Math.min(100, Math.max(0, Math.round(c.v)));
      return;
    case 'paper': if (typeof c.v === 'boolean') dev.s.printer.paper = c.v; return;
    case 'shockOutcome': {
      const v = c.v as unknown;
      if (v === null) dev.shockOutcome = null;
      else if (isObj(v) && RHYTHMS.some((r) => r.id === v.rhythm) && typeof v.pulse === 'boolean') dev.shockOutcome = { rhythm: v.rhythm as RhythmId, pulse: v.pulse };
      return;
    }
    case 'interp': if (c.v === 'glasgow' || c.v === 'hes') dev.licenses = { glasgowFull: c.v === 'glasgow', hesPro: c.v === 'hes' }; return;
    case 'links': {
      if (!isObj(c.p)) return;
      const p = { ...(typeof c.p.network === 'boolean' ? { network: c.p.network } : {}), ...(typeof c.p.btRange === 'boolean' ? { btRange: c.p.btRange } : {}) };
      if (Object.keys(p).length) dev.setLinks(p, tMs);
      return;
    }
    case 'webMessage': {
      if (typeof c.text !== 'string') return;
      const text = c.text.trim().slice(0, 500);
      if (text) dev.receiveWebMessage(text, tMs);
      return;
    }
    case 'reset': {
      trends.delete(dev);
      dev.physio.set({ ...DEFAULT_PATIENT }, ts);
      dev.monitor.nibdClear();
      dev.monitor.setSensors({ ...DEFAULT_SENSORS, electrodesOff: [], electrodesPoor: [], ibp: [...DEFAULT_SENSORS.ibp], ibpHeightCm: [...DEFAULT_SENSORS.ibpHeightCm] }, ts);
      if (dev.s.modules.pbox !== 'ir' || dev.s.modules.defi !== 'ir') dev.setModules({ pbox: 'ir', defi: 'ir' }, tMs);
      dev.s.modules.mains = false; // Ausgangszustand: Akkubetrieb
      dev.s.modules.batt = { mon: 99, pbox: 88, defi: 95 };
      dev.s.printer.paper = true;
      dev.shockOutcome = null;
      dev.setLinks({ network: true, btRange: true }, tMs);
      return;
    }
    case 'mirror': return; // Sache der Geräteseite (main.ts)
  }
}

function trendInfo(tr: Trend, tMs: number): NonNullable<Snapshot['trend']> {
  let end = 0, start = Infinity;
  const to: Partial<PatientState> = {};
  for (const k of Object.keys(tr.k) as NumKey[]) {
    const r = tr.k[k]!;
    end = Math.max(end, r.t0 + r.durMs); start = Math.min(start, r.t0);
    (to as Record<string, number>)[k] = r.to;
  }
  return { remainingS: Math.max(0, (end - tMs) / 1000), durS: (end - start) / 1000, to };
}

export function snapshot(dev: Device, tMs = performance.now()): Snapshot {
  const m = dev.monitor.measured;
  const tr = trends.get(dev);
  let epoch = epochs.get(dev);
  if (epoch === undefined) { epoch = Date.now() - tMs; epochs.set(dev, epoch); }
  const events: DeviceEvent[] = [];
  const all = dev.log.all();
  for (let i = all.length - 1; i >= 0 && events.length < 60; i--) {
    const e = all[i];
    const d = describe(e.type, e.data as Record<string, unknown>);
    if (d) {
      const k = eventKey(e.type, e.data as Record<string, unknown>);
      events.push({ id: e.seq, at: Math.round(epoch + e.t), type: e.type, ...d, ...(k ? { k } : {}) });
    }
  }
  const n = dev.monitor.nibd.last;
  const on = dev.s.power === 'on';
  const top = on ? dev.alarms.topActive() : null;
  const c = dev.comms;
  return {
    now: Math.round(epoch + tMs),
    trend: tr && Object.keys(tr.k).length ? trendInfo(tr, tMs) : null,
    events,
    patient: { ...dev.physio.state },
    sensors: { ...dev.monitor.sensors, electrodesOff: [...dev.monitor.sensors.electrodesOff], electrodesPoor: [...dev.monitor.sensors.electrodesPoor], ibp: [...dev.monitor.sensors.ibp], ibpHeightCm: [...dev.monitor.sensors.ibpHeightCm] },
    modules: { pbox: dev.s.modules.pbox, defi: dev.s.modules.defi, mains: dev.s.modules.mains, batt: { ...dev.s.modules.batt } },
    paper: dev.s.printer.paper,
    shockOutcome: dev.shockOutcome,
    interp: dev.licenses.hesPro ? 'hes' : 'glasgow',
    comms: {
      network: c.network, btRange: c.btRange, offline: c.offline, tm: c.tm, bt: c.bt, btLinks: c.btLinks.map((l) => l.name),
      rekgTx: c.rekgTx ? { state: c.rekgTx.state, target: c.rekgTx.target, nr: c.rekgTx.nr } : null,
      webMessages: c.webMessages.map((w) => ({ nr: w.nr, text: w.text, read: w.read })),
    },
    display: {
      power: dev.s.power, mode: dev.s.mode,
      hf: on ? m.hf : null, spo2: on ? m.spo2 : null, pp: on ? m.pp : null, etco2: on ? m.etco2 : null, af: on ? m.af : null,
      t1: on ? m.t1 : null, t2: on ? m.t2 : null, ibp: on ? m.ibp.map((v) => (v ? { ...v } : null)) : [null, null, null, null],
      cpr: on ? dev.monitor.cprRate() : null,
      nibd: n ? `${n.sys}/${n.dia} (${n.map})` : null, nibdRunning: dev.monitor.nibd.phase !== 'idle',
      alarm: top?.text ?? null, alarmPrio: top?.priority ?? null,
      alarms: on ? dev.alarms.list().slice(0, 8).map((a) => ({ text: a.text, prio: a.priority, active: a.active })) : [],
      energy: dev.energy(), defiPhase: dev.s.defi.phase,
      shocks: dev.s.defi.shocks, pacer: { on: dev.s.pacer.on, mode: dev.s.pacer.mode, rate: dev.s.pacer.rate, ma: dev.s.pacer.intensityMa },
      metronome: dev.s.metronome.mode, user: dev.s.user, patCat: dev.monitor.nibd.mode,
    },
  };
}

/** WebSocket-Verbindung zum lokalen Relay (Vite-Dev-/Preview-Server), mit automatischer Wiederverbindung. */
/** Ohne Nachricht so lange (ms) gilt die Verbindung als tot; der Relay schickt alle 4 s ein Lebenszeichen */
export const LINK_TIMEOUT_MS = 12_000;

export function connect(role: 'device' | 'instructor' | 'viewer', onMsg: (m: unknown) => void, onState?: (ok: boolean) => void) {
  if (location.protocol === 'file:') return { send: (_: unknown) => false, buffered: () => 0 };
  let ws: WebSocket | null = null;
  let open = false;
  let lastMsg = 0;
  const url = `${location.protocol === 'https:' ? 'wss' : 'ws'}://${location.host}/sim`;
  const go = () => {
    const sock = new WebSocket(url);
    ws = sock;
    // Instruktor: mit Geräte-Kennung – der Hub lässt nur ein Gerät steuern und erkennt es nach dem Neuladen wieder
    const hello = role === 'instructor' ? { hello: role, id: clientId() } : { hello: role };
    sock.onopen = () => { open = true; lastMsg = Date.now(); sock.send(JSON.stringify(hello)); onState?.(true); };
    sock.onmessage = (e) => {
      lastMsg = Date.now();
      let m: unknown;
      try { m = JSON.parse(String(e.data)); } catch { return; } // kaputte Nachricht: ignorieren
      if (m && typeof m === 'object' && 'hb' in m) return; // Lebenszeichen des Relays
      // Fehler in der Verarbeitung sind Programmfehler: sichtbar machen statt verschlucken
      try { onMsg(m); } catch (err) { console.error('Nachricht konnte nicht verarbeitet werden', err); }
    };
    // 4401/4403: am Hub nicht (mehr) angemeldet (z. B. „Neue Sitzung“ in der Zentrale) → neu laden, Anmeldung zeigen
    sock.onclose = (e) => { if (authClosed(e.code)) authLost(); open = false; onState?.(false); setTimeout(go, 1500); };
    sock.onerror = () => sock.close();
  };
  // Halboffene Verbindung (WLAN kurz weg, iPad geschlafen): der Browser meldet das Schließen oft erst nach Minuten.
  // Bleibt das Lebenszeichen aus, die alte Verbindung aufgeben und sofort neu verbinden.
  setInterval(() => {
    if (!open || !ws || Date.now() - lastMsg <= LINK_TIMEOUT_MS) return;
    const old = ws;
    old.onopen = old.onmessage = old.onclose = old.onerror = null;
    try { old.close(); } catch { /* schon zu */ }
    open = false;
    onState?.(false);
    go();
  }, 2000);
  go();
  return {
    send: (m: unknown) => { if (open && ws) { ws.send(JSON.stringify(m)); return true; } return false; },
    /** noch nicht gesendete Daten (Bytes): wächst, wenn die Leitung nicht nachkommt */
    buffered: () => (open && ws ? ws.bufferedAmount : 0),
  };
}

/**
 * Wirkung eines Befehls auf den Gerätestand, wie das Gerät sie gleich melden wird – für die sofortige Anzeige beim
 * Instruktor (Schalter springen sonst bis zur nächsten Meldung kurz zurück). `null`: Befehl ändert keinen Schalterstand.
 */
export function commandEffect(s: Snapshot, c: Command): Snapshot | null {
  switch (c.t) {
    case 'sensors': return { ...s, sensors: { ...s.sensors, ...c.p } };
    case 'modules': return { ...s, modules: { ...s.modules, ...Object.fromEntries(Object.entries(c.p).filter(([, v]) => v !== undefined)) } };
    case 'paper': return { ...s, paper: c.v };
    case 'shockOutcome': return { ...s, shockOutcome: c.v };
    case 'interp': return { ...s, interp: c.v };
    case 'links': return { ...s, comms: { ...s.comms, ...Object.fromEntries(Object.entries(c.p).filter(([, v]) => v !== undefined)) } };
    default: return null;
  }
}
/** Hat das Gerät den Befehl schon übernommen (gemeldeter Stand = erwarteter Stand)? */
export function commandConfirmed(s: Snapshot, c: Command): boolean {
  const a = commandEffect(s, c);
  if (!a) return true;
  const part = (x: Snapshot) => JSON.stringify([x.sensors, x.modules, x.paper, x.shockOutcome, x.interp, x.comms?.network, x.comms?.btRange]);
  return part(a) === part(s);
}

/**
 * Gesendete, vom Gerät noch nicht bestätigte Befehle: gelten in der Anzeige so lange, bis eine Meldung sie bestätigt
 * (höchstens `holdMs`, falls das Gerät sie nicht übernimmt).
 */
export class Optimistic {
  private list: { c: Command; at: number }[] = [];
  constructor(private holdMs = 3000) {}
  /** Befehl gesendet: Anzeige sofort mit seiner Wirkung */
  add(s: Snapshot | null, c: Command, now: number): Snapshot | null {
    if (!s || !commandEffect(s, c)) return s;
    this.list.push({ c, at: now });
    return commandEffect(s, c);
  }
  /** neue Meldung des Geräts: bestätigte und zu alte Befehle fallen weg, die übrigen gelten weiter */
  merge(s: Snapshot, now: number): Snapshot {
    this.list = this.list.filter((x) => now - x.at < this.holdMs);
    // der Reihe nach: erst wenn ein Befehl bestätigt ist, zählt die Bestätigung des nächsten (an–aus–an schnell
    // hintereinander: eine ältere Meldung gleicht sonst zufällig einem späteren Befehl)
    while (this.list.length && commandConfirmed(s, this.list[0].c)) this.list.shift();
    return this.list.reduce((acc, x) => commandEffect(acc, x.c) ?? acc, s);
  }
  clear() { this.list = []; }
  get size() { return this.list.length; }
}
