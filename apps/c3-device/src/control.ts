/**
 * Steuerprotokoll Instruktor → Gerät (Vorstufe der Instruktorensteuerung, Masterprompt §22).
 * Die Instruktor-Oberfläche kann lokal (gleiche Seite) oder über das Netzwerk (Handy/Tablet) laufen.
 * Teilnehmer sehen nur die Geräteoberfläche; Szenarioparameter bleiben beim Instruktor.
 */
import type { Device, PatientState, RhythmId, Sensors } from '@resqsim/sim-core';
import { DEFAULT_PATIENT } from '@resqsim/sim-core';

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
  | { t: 'interp'; v: 'glasgow' | 'hes' };

export interface DeviceEvent { at: number; type: string; text: string; level: 'info' | 'therapy' | 'alarm' }
export interface Snapshot {
  /** laufender Übergang: verbleibende Sekunden */
  trend: { remainingS: number; durS: number } | null;
  events: DeviceEvent[];
  patient: PatientState;
  sensors: Sensors;
  modules: { pbox: string; defi: string; mains: boolean; batt: { mon: number; pbox: number; defi: number } };
  paper: boolean;
  shockOutcome: null | { rhythm: RhythmId; pulse: boolean };
  interp: 'glasgow' | 'hes';
  display: {
    power: string; mode: string; hf: number | null; spo2: number | null; pp: number | null; etco2: number | null; af: number | null;
    nibd: string | null; alarm: string | null; energy: number; defiPhase: string; shocks: number;
    pacer: { on: boolean; mode: string; rate: number; ma: number }; metronome: string;
  };
}

// ───────── Übergänge (Trends) ─────────
type NumKey = { [K in keyof PatientState]: PatientState[K] extends number ? K : never }[keyof PatientState];
interface Trend { from: Partial<Record<NumKey, number>>; to: Partial<Record<NumKey, number>>; t0: number; durMs: number; last: number }
const trends = new WeakMap<Device, Trend>();
const round = (k: NumKey, v: number) => (k === 'temp1' || k === 'temp2' || k === 'perfusionIndex' || k === 'vfAmplitudeMv' || k === 'stElevationMv' ? Math.round(v * 100) / 100 : Math.round(v));

function startTrend(dev: Device, p: Partial<PatientState>, durS: number, tMs: number) {
  const cur = dev.physio.state;
  const now: Partial<PatientState> = {};
  const from: Trend['from'] = {}, to: Trend['to'] = {};
  for (const [k, v] of Object.entries(p) as [keyof PatientState, unknown][]) {
    if (typeof v === 'number' && durS > 0 && typeof cur[k] === 'number') { from[k as NumKey] = cur[k] as number; to[k as NumKey] = v; }
    else (now as Record<string, unknown>)[k] = v;
  }
  // Rhythmuswechsel ohne Frequenzvorgabe würde die Standardfrequenz setzen – beim Übergang aktuelle Frequenz halten
  if (now.rhythm && to.hr !== undefined) now.hr = cur.hr;
  if (Object.keys(now).length) dev.physio.set(now, tMs / 1000);
  if (Object.keys(to).length) trends.set(dev, { from, to, t0: tMs, durMs: durS * 1000, last: 0 });
  else trends.delete(dev);
}

/** im Gerätetakt aufrufen: laufenden Übergang fortschreiben (max. 4×/s) */
export function tickTrend(dev: Device, tMs: number) {
  const tr = trends.get(dev);
  if (!tr || tMs - tr.last < 250) return;
  tr.last = tMs;
  const f = Math.min(1, (tMs - tr.t0) / tr.durMs);
  const p: Partial<PatientState> = {};
  for (const k of Object.keys(tr.to) as NumKey[]) (p as Record<string, number>)[k] = round(k, tr.from[k]! + (tr.to[k]! - tr.from[k]!) * f);
  dev.physio.set(p, tMs / 1000);
  if (f >= 1) trends.delete(dev);
}

// ───────── Ereignisse für den Instruktor ─────────
const MODE: Record<string, string> = { monitor: 'Monitor', aed: 'AED', manual: 'Manuell', pacer: 'Schrittmacher' };
function describe(type: string, d: Record<string, unknown> = {}): { text: string; level: DeviceEvent['level'] } | null {
  switch (type) {
    case 'power.on': return { text: 'Gerät eingeschaltet', level: 'info' };
    case 'power.off': return { text: 'Gerät ausgeschaltet', level: 'info' };
    case 'mode.change': return { text: `Modus: ${MODE[String(d.mode)] ?? d.mode}`, level: 'info' };
    case 'aed.analysisStart': return { text: 'AED-Analyse gestartet', level: 'therapy' };
    case 'aed.result': return { text: d.result === 'shock' ? 'Analyse: Schock empfohlen' : d.result === 'noShock' ? 'Analyse: kein Schock empfohlen' : `Analyse: ${d.result}`, level: 'therapy' };
    case 'defi.charge': return { text: `Laden ${d.energyJ} J`, level: 'therapy' };
    case 'defi.ready': return { text: 'Schockbereit', level: 'therapy' };
    case 'defi.shock': return { text: `Schock ${d.n}: ${d.energyJ} J${d.synced ? ' (synchronisiert)' : ''}`, level: 'therapy' };
    case 'defi.internalDischarge': return { text: 'Interne Entladung', level: 'info' };
    case 'scenario.shockOutcome': return { text: `Nach Schock: ${d.rhythm}${d.pulse ? ' mit Puls' : ''}`, level: 'therapy' };
    case 'pacer.mode': return { text: `Schrittmacher ${d.mode}`, level: 'therapy' };
    case 'pacer.intensity': return { text: `Schrittmacher ${d.mA} mA`, level: 'therapy' };
    case 'pacer.rate': return { text: `Schrittmacher ${d.rate}/min`, level: 'therapy' };
    case 'pacer.off': return { text: 'Schrittmacher aus', level: 'therapy' };
    case 'pacer.pause': return { text: 'Schrittmacher Pause', level: 'therapy' };
    case 'nibd.start': return { text: 'NIBD-Messung gestartet', level: 'info' };
    case 'nibd.result': return { text: `NIBD ${d.sys}/${d.dia} (${d.map})`, level: 'info' };
    case 'alarm.raise': return { text: `Alarm: ${d.text}`, level: 'alarm' };
    case 'alarm.ack': return { text: `Alarm bestätigt: ${d.text}`, level: 'info' };
    case 'metronome': return { text: `Metronom: ${d.mode}`, level: 'info' };
    case 'print': return { text: `Ausdruck: ${d.kind}`, level: 'info' };
    case 'rekg.start': return { text: '12-Kanal-EKG gestartet', level: 'info' };
    case 'device.event': return { text: 'Ereignis-Taste gedrückt', level: 'info' };
    default: return null;
  }
}

export function applyCommand(dev: Device, c: Command, tMs: number) {
  const ts = tMs / 1000;
  switch (c.t) {
    case 'trend': return startTrend(dev, c.p, c.durS, tMs);
    case 'patient': trends.delete(dev); return dev.physio.set(c.p, ts);
    case 'patientReset': return dev.physio.set({ ...DEFAULT_PATIENT }, ts);
    case 'sensors': return dev.monitor.setSensors(c.p, ts);
    case 'modules': {
      const { mains, ...links } = c.p;
      if (mains !== undefined) dev.s.modules.mains = mains;
      if (Object.keys(links).length) dev.setModules(links, tMs);
      return;
    }
    case 'battery': dev.s.modules.batt[c.k] = c.v; return;
    case 'paper': dev.s.printer.paper = c.v; return;
    case 'shockOutcome': dev.shockOutcome = c.v; return;
    case 'interp': dev.licenses = { glasgowFull: c.v === 'glasgow', hesPro: c.v === 'hes' }; return;
  }
}

export function snapshot(dev: Device, tMs = performance.now()): Snapshot {
  const m = dev.monitor.measured;
  const tr = trends.get(dev);
  const events: DeviceEvent[] = [];
  const all = dev.log.all();
  for (let i = all.length - 1; i >= 0 && events.length < 60; i--) {
    const e = all[i];
    const d = describe(e.type, e.data as Record<string, unknown>);
    if (d) events.push({ at: Date.now() - (tMs - e.t), type: e.type, ...d });
  }
  const n = dev.monitor.nibd.last;
  const top = dev.alarms.topActive();
  return {
    trend: tr ? { remainingS: Math.max(0, (tr.durMs - (tMs - tr.t0)) / 1000), durS: tr.durMs / 1000 } : null,
    events,
    patient: { ...dev.physio.state },
    sensors: { ...dev.monitor.sensors, electrodesOff: [...dev.monitor.sensors.electrodesOff], electrodesPoor: [...dev.monitor.sensors.electrodesPoor], ibp: [...dev.monitor.sensors.ibp], ibpHeightCm: [...dev.monitor.sensors.ibpHeightCm] },
    modules: { pbox: dev.s.modules.pbox, defi: dev.s.modules.defi, mains: dev.s.modules.mains, batt: { ...dev.s.modules.batt } },
    paper: dev.s.printer.paper,
    shockOutcome: dev.shockOutcome,
    interp: dev.licenses.hesPro ? 'hes' : 'glasgow',
    display: {
      power: dev.s.power, mode: dev.s.mode, hf: m.hf, spo2: m.spo2, pp: m.pp, etco2: m.etco2, af: m.af,
      nibd: n ? `${n.sys}/${n.dia} (${n.map})` : null, alarm: top?.text ?? null, energy: dev.energy(), defiPhase: dev.s.defi.phase,
      shocks: dev.s.defi.shocks, pacer: { on: dev.s.pacer.on, mode: dev.s.pacer.mode, rate: dev.s.pacer.rate, ma: dev.s.pacer.intensityMa },
      metronome: dev.s.metronome.mode,
    },
  };
}

/** WebSocket-Verbindung zum lokalen Relay (Vite-Dev-/Preview-Server), mit automatischer Wiederverbindung. */
export function connect(role: 'device' | 'instructor', onMsg: (m: unknown) => void, onState?: (ok: boolean) => void) {
  if (location.protocol === 'file:') return { send: (_: unknown) => false };
  let ws: WebSocket | null = null;
  let open = false;
  const url = `${location.protocol === 'https:' ? 'wss' : 'ws'}://${location.host}/sim`;
  const go = () => {
    ws = new WebSocket(url);
    ws.onopen = () => { open = true; ws!.send(JSON.stringify({ hello: role })); onState?.(true); };
    ws.onmessage = (e) => { try { onMsg(JSON.parse(String(e.data))); } catch { /* ignorieren */ } };
    ws.onclose = () => { open = false; onState?.(false); setTimeout(go, 1500); };
    ws.onerror = () => ws?.close();
  };
  go();
  return { send: (m: unknown) => { if (open && ws) { ws.send(JSON.stringify(m)); return true; } return false; } };
}
