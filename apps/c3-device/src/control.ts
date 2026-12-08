/**
 * Steuerprotokoll Instruktor → Gerät (Vorstufe der Instruktorensteuerung, Masterprompt §22).
 * Die Instruktor-Oberfläche kann lokal (gleiche Seite) oder über das Netzwerk (Handy/Tablet) laufen.
 * Teilnehmer sehen nur die Geräteoberfläche; Szenarioparameter bleiben beim Instruktor.
 */
import type { Device, PatientState, RhythmId, Sensors } from '@resqsim/sim-core';
import { DEFAULT_PATIENT } from '@resqsim/sim-core';

export type Command =
  | { t: 'patient'; p: Partial<PatientState> }
  | { t: 'patientReset' }
  | { t: 'sensors'; p: Partial<Sensors> }
  | { t: 'modules'; p: { pbox?: 'ir' | 'radio' | 'none'; defi?: 'ir' | 'radio' | 'none'; mains?: boolean } }
  | { t: 'battery'; k: 'mon' | 'pbox' | 'defi'; v: number }
  | { t: 'paper'; v: boolean }
  | { t: 'shockOutcome'; v: null | { rhythm: RhythmId; pulse: boolean } };

export interface Snapshot {
  patient: PatientState;
  sensors: Sensors;
  modules: { pbox: string; defi: string; mains: boolean; batt: { mon: number; pbox: number; defi: number } };
  paper: boolean;
  shockOutcome: null | { rhythm: RhythmId; pulse: boolean };
  display: {
    power: string; mode: string; hf: number | null; spo2: number | null; pp: number | null; etco2: number | null; af: number | null;
    nibd: string | null; alarm: string | null; energy: number; defiPhase: string; shocks: number;
    pacer: { on: boolean; mode: string; rate: number; ma: number }; metronome: string;
  };
}

export function applyCommand(dev: Device, c: Command, tMs: number) {
  const ts = tMs / 1000;
  switch (c.t) {
    case 'patient': return dev.physio.set(c.p, ts);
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
  }
}

export function snapshot(dev: Device): Snapshot {
  const m = dev.monitor.measured;
  const n = dev.monitor.nibd.last;
  const top = dev.alarms.topActive();
  return {
    patient: { ...dev.physio.state },
    sensors: { ...dev.monitor.sensors, electrodesOff: [...dev.monitor.sensors.electrodesOff] },
    modules: { pbox: dev.s.modules.pbox, defi: dev.s.modules.defi, mains: dev.s.modules.mains, batt: { ...dev.s.modules.batt } },
    paper: dev.s.printer.paper,
    shockOutcome: dev.shockOutcome,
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
