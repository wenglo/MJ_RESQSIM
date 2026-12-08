/**
 * Device State Engine (Komponente C) – Grundgerüst M1.
 *
 * Umfang dieses Stands (alles aus GAN V4.3, NICHT am Original validiert):
 *  - Ein/Aus inkl. Sicherheitsabfrage, Timeout und Notabschaltung
 *  - Moduswechsel Monitor / AED / Manuell / Schrittmacher, Einschalten über AED/Manuell
 *  - Hauptmenü Ebene 1–2 (Navigation), Zurück/Home
 *  - Manuelle Defibrillation: Energiewahl, Laden → Bereit (30 s) → Schock / interne Entladung
 *  - Schrittmacher: Grundwerte, Frequenz/Intensität, Ausschalten mit Rückfrage
 *  - Ereignis-Taste, Alarm-Unterdrückung (Langdruck), Bildschirm invertieren
 * Nicht implementierte Funktionen melden sich mit einem klar markierten [SIM]-Hinweis
 * statt mit erfundenem Geräteverhalten.
 */
import { ControlId, Gesture } from './input';
import { DEFAULT_MANUAL_ENERGY_J, ENERGY_STEPS_J, MAIN_MENU, PACER, SOFTKEYS, TIMING } from './profile';
import { EventLog } from './events';

export type Mode = 'monitor' | 'aed' | 'manual' | 'pacer';
export type DefiPhase = 'idle' | 'charging' | 'ready';

type Dialog =
  | { kind: 'powerOff'; until: number; pacerActive: boolean }
  | { kind: 'pacerOff' };

export interface DeviceState {
  power: 'off' | 'on';
  mode: Mode;
  poweredOnAt: number;
  inverted: boolean;
  alarmSuppressed: boolean;
  menu: null | { level: 1; idx: number } | { level: 2; parent: number; idx: number };
  dialog: Dialog | null;
  message: null | { text: string; until: number; sim?: boolean };
  defi: { energyIdx: number; phase: DefiPhase; phaseSince: number; shocks: number; lastShockAt: number | null };
  pacer: { mode: 'DEMAND' | 'FIX'; rate: number; intensityMa: number; adjust: 'rate' | 'intensity' | null };
}

/** Was die Anzeige braucht – ausschließlich abgeleitet, keine Logik in der UI. */
export interface DeviceView {
  power: 'off' | 'on';
  mode: Mode;
  inverted: boolean;
  runTimeS: number;
  softkeys: string[];
  messageLine: string | null;
  messageIsSim: boolean;
  menu: DeviceState['menu'];
  menuItems: string[];
  subItems: string[];
  dialogText: string | null;
  energyJ: number;
  defiPhase: DefiPhase;
  readyRemainingS: number | null;
  shocks: number;
  sinceLastShockS: number | null;
  pacer: DeviceState['pacer'];
  alarmSuppressed: boolean;
}

const MENU = MAIN_MENU.value;
const defaultEnergyIdx = () => ENERGY_STEPS_J.value.indexOf(DEFAULT_MANUAL_ENERGY_J.value);

export function initialState(): DeviceState {
  return {
    power: 'off',
    mode: 'monitor',
    poweredOnAt: 0,
    inverted: false,
    alarmSuppressed: false,
    menu: null,
    dialog: null,
    message: null,
    defi: { energyIdx: defaultEnergyIdx(), phase: 'idle', phaseSince: 0, shocks: 0, lastShockAt: null },
    pacer: { ...PACER.defaults.value, adjust: null },
  };
}

export class Device {
  s: DeviceState = initialState();
  readonly log = new EventLog();

  private msg(t: number, text: string, sim = false) {
    this.s.message = { text, until: t + TIMING.messageMs.value, sim };
  }
  private notYet(t: number, what: string, milestone: string) {
    this.msg(t, `[SIM] ${what} – folgt in ${milestone}`, true);
    this.log.add(t, 'sim.notImplemented', { what, milestone });
  }

  // ───────────── Zeit ─────────────
  tick(t: number) {
    const s = this.s;
    if (s.message && t >= s.message.until) s.message = null;
    if (s.dialog?.kind === 'powerOff' && t >= s.dialog.until) {
      s.dialog = null; // Abfrage verschwindet, Gerät bleibt an (GAN S. 48)
      this.log.add(t, 'power.offPromptTimeout');
    }
    const d = s.defi;
    if (d.phase === 'charging' && t - d.phaseSince >= TIMING.chargeMs.value) {
      d.phase = 'ready';
      d.phaseSince = t;
      this.msg(t, 'Bereit zum Schock');
      this.log.add(t, 'defi.ready', { energyJ: this.energy() });
    } else if (d.phase === 'ready' && t - d.phaseSince >= TIMING.readyHoldMs.value) {
      this.discharge(t, 'timeout');
    }
  }

  energy() {
    return ENERGY_STEPS_J.value[this.s.defi.energyIdx];
  }

  // ───────────── Eingaben ─────────────
  handle(g: Gesture) {
    const s = this.s;
    const t = g.t;
    if (s.power === 'off') {
      if (g.kind !== 'short' && g.kind !== 'press') return;
      // Einschalten: Ein/Aus → Monitor; AED/Manuell → direkt in den Therapiemodus (GAN S. 47)
      if (g.kind === 'short' && g.control === 'POWER') return this.powerOn(t, 'monitor');
      if (g.kind === 'press' && g.control === 'AED') return this.powerOn(t, 'aed');
      if (g.kind === 'press' && g.control === 'MANUAL') return this.powerOn(t, 'manual');
      return;
    }
    if (g.kind === 'veryLong' && g.control === 'POWER') return this.powerOff(t, 'emergency');
    if (g.kind === 'rotate') return this.rotate(g.delta, t);
    if (g.kind === 'long') return this.long(g.control, t);
    if (g.kind === 'press' && g.control === 'SHOCK') return this.shock(t);
    if (g.kind === 'short') return this.short(g.control, t);
  }

  private powerOn(t: number, mode: Mode) {
    const keep = this.log;
    this.s = { ...initialState(), power: 'on', mode, poweredOnAt: t };
    keep.add(t, 'power.on', { mode });
  }
  private powerOff(t: number, reason: string) {
    this.log.add(t, 'power.off', { reason });
    this.s = initialState();
  }

  private short(c: ControlId, t: number) {
    const s = this.s;
    // Offene Abfragen haben Vorrang
    if (s.dialog) return this.dialogKey(c, t);

    switch (c) {
      case 'POWER':
        s.dialog = { kind: 'powerOff', until: t + TIMING.powerOffConfirmTimeoutMs.value, pacerActive: this.pacerActive() };
        return;
      case 'MONITOR': return this.setMode('monitor', t);
      case 'AED': return this.setMode('aed', t);
      case 'MANUAL':
        // erneutes Drücken reaktiviert die Energiewahl per Drehrad (GAN S. 80)
        s.menu = null;
        return this.setMode('manual', t);
      case 'PACER': return this.setMode('pacer', t);
      case 'ANALYSE':
        this.setMode('aed', t);
        return this.notYet(t, 'AED-Analyse (szenariogesteuert)', 'M6');
      case 'CHARGE':
        if (s.mode !== 'manual') return this.setMode('manual', t);
        return this.charge(t);
      case 'EVENT':
        this.log.add(t, 'device.event', { kind: 'manual' });
        return this.msg(t, 'Ereignis aufgezeichnet');
      case 'ALARM': return this.notYet(t, 'Alarmhistorie', 'M5');
      case 'PRINT': return this.notYet(t, 'Echtzeitausdruck (virtueller Drucker)', 'M7');
      case 'EINSATZ': return this.notYet(t, 'Protokollausdruck', 'M7');
      case 'BACK':
        if (s.menu?.level === 2) s.menu = { level: 1, idx: s.menu.parent };
        else if (s.menu) s.menu = null;
        else if (s.pacer.adjust) s.pacer.adjust = null;
        return;
      case 'HOME':
        s.menu = null;
        s.pacer.adjust = null;
        return;
      case 'ENC': return this.encoderPress(t);
      default:
        if (c.startsWith('SK')) return this.softkey(Number(c.slice(2)) - 1, t);
    }
  }

  private long(c: ControlId, t: number) {
    const s = this.s;
    switch (c) {
      case 'MONITOR':
        s.inverted = !s.inverted; // GAN S. 41
        this.log.add(t, 'display.invert', { inverted: s.inverted });
        return;
      case 'ALARM':
        s.alarmSuppressed = !s.alarmSuppressed; // GAN S. 30
        this.log.add(t, 'alarm.suppress', { on: s.alarmSuppressed });
        return this.msg(t, s.alarmSuppressed ? 'Alarm AUS' : 'Alarm EIN');
      case 'EVENT': return this.notYet(t, 'Ereignis-Liste', 'M7');
      case 'EINSATZ': return this.notYet(t, 'Einsatz-Übersicht', 'M7');
      case 'PRINT': return this.notYet(t, 'Screenshot', 'M7');
      case 'HOME': return this.notYet(t, 'Eingabesperre', 'M3');
    }
  }

  private dialogKey(c: ControlId, t: number) {
    const d = this.s.dialog!;
    const keys = d.kind === 'pacerOff' ? SOFTKEYS.confirmYesNo.value : SOFTKEYS.confirmOkCancel.value;
    const label = c.startsWith('SK') ? keys[Number(c.slice(2)) - 1] : '';
    if (label === 'OK' || label === 'Ja') {
      this.s.dialog = null;
      if (d.kind === 'powerOff') return this.powerOff(t, 'user');
      this.s.pacer = { ...PACER.defaults.value, adjust: null };
      this.log.add(t, 'pacer.off');
    } else if (label === 'Abbr.' || label === 'Nein' || c === 'BACK' || c === 'HOME') {
      this.s.dialog = null;
      this.log.add(t, 'dialog.cancel', { kind: d.kind });
    }
  }

  private setMode(m: Mode, t: number) {
    const s = this.s;
    if (s.mode === m) return;
    if (s.defi.phase !== 'idle') this.discharge(t, 'modeChange'); // ANNAHME: Moduswechsel entlädt (zu verifizieren)
    s.mode = m;
    s.menu = null;
    s.pacer.adjust = null;
    this.log.add(t, 'mode.change', { mode: m });
  }

  // ───────────── Drehrad ─────────────
  private encoderPress(t: number) {
    const s = this.s;
    if (s.mode === 'pacer' && s.pacer.adjust) { s.pacer.adjust = null; return; }
    if (!s.menu) { s.menu = { level: 1, idx: 0 }; return; } // V-MENU-01: Annahme ohne Feldfokus
    if (s.menu.level === 1) { s.menu = { level: 2, parent: s.menu.idx, idx: 0 }; return; }
    const m = s.menu;
    this.notYet(t, `Dialog ${MENU[m.parent].label} ► ${MENU[m.parent].children[m.idx]}`, 'M3');
  }

  private rotate(delta: number, t: number) {
    const s = this.s;
    if (s.dialog) return;
    // Wertebereiche: Begrenzung am Anschlag (ANNAHME, V-ENC-01)
    const clamp = (v: number, n: number) => Math.max(0, Math.min(n - 1, v));
    if (s.menu?.level === 1) { s.menu.idx = clamp(s.menu.idx + delta, MENU.length); return; }
    if (s.menu?.level === 2) { s.menu.idx = clamp(s.menu.idx + delta, MENU[s.menu.parent].children.length); return; }
    if (s.mode === 'manual' && s.defi.phase === 'idle') {
      s.defi.energyIdx = clamp(s.defi.energyIdx + delta, ENERGY_STEPS_J.value.length);
      this.log.add(t, 'defi.energy', { energyJ: this.energy() });
      return;
    }
    if (s.mode === 'pacer' && s.pacer.adjust === 'rate') {
      const r = PACER.rate.value;
      s.pacer.rate = Math.max(r.min, Math.min(r.max, s.pacer.rate + delta * r.step));
      this.log.add(t, 'pacer.rate', { rate: s.pacer.rate });
      return;
    }
    if (s.mode === 'pacer' && s.pacer.adjust === 'intensity') {
      s.pacer.intensityMa = stepIntensity(s.pacer.intensityMa, delta);
      this.log.add(t, 'pacer.intensity', { mA: s.pacer.intensityMa });
    }
  }

  // ───────────── Softkeys ─────────────
  softkeyLabels(): string[] {
    const s = this.s;
    if (s.dialog) return (s.dialog.kind === 'pacerOff' ? SOFTKEYS.confirmYesNo : SOFTKEYS.confirmOkCancel).value;
    return SOFTKEYS[s.mode].value;
  }

  private softkey(i: number, t: number) {
    const label = this.softkeyLabels()[i];
    const s = this.s;
    if (!label) return;
    if (s.mode === 'manual' && label === 'Abbr.') {
      if (s.defi.phase !== 'idle') this.discharge(t, 'user');
      return;
    }
    if (s.mode === 'pacer') {
      if (label === 'Freq.') { s.pacer.adjust = 'rate'; return; }
      if (label === 'Intens.') { s.pacer.adjust = 'intensity'; return; }
      if (label === 'Aus') { s.dialog = { kind: 'pacerOff' }; return; }
    }
    this.notYet(t, `Softkey [${label}]`, label === 'NIBD' || label === 'QRS/PT' ? 'M4/M5' : 'M3–M6');
  }

  // ───────────── Therapie (rein virtuell) ─────────────
  private charge(t: number) {
    const d = this.s.defi;
    if (d.phase !== 'idle') return;
    d.phase = 'charging';
    d.phaseSince = t;
    this.msg(t, 'Defibrillator wird geladen', false);
    this.log.add(t, 'defi.charge', { energyJ: this.energy() });
  }

  private shock(t: number) {
    const s = this.s;
    if (s.mode !== 'manual' || s.defi.phase !== 'ready') return; // Schock nur bei Bereitschaft
    // V: „gedrückt halten bis zur Schockabgabe“ – Haltezeit bis Abgabe noch zu messen (R-02)
    s.defi.phase = 'idle';
    s.defi.shocks += 1;
    s.defi.lastShockAt = t;
    this.msg(t, 'Schock abgegeben');
    this.log.add(t, 'defi.shock', { energyJ: this.energy(), n: s.defi.shocks, simulated: true });
  }

  private discharge(t: number, reason: string) {
    this.s.defi.phase = 'idle';
    this.log.add(t, 'defi.internalDischarge', { reason });
    if (reason === 'timeout' || reason === 'user') this.msg(t, '[SIM] intern entladen – Originaltext offen', true);
  }

  private pacerActive() {
    return this.s.pacer.intensityMa > 0;
  }

  // ───────────── Sicht ─────────────
  view(t: number): DeviceView {
    const s = this.s;
    const d = s.defi;
    let dialogText: string | null = null;
    if (s.dialog?.kind === 'powerOff') dialogText = s.dialog.pacerActive ? 'Schrittmacher ausschalten? - System ausschalten?' : 'System ausschalten?';
    if (s.dialog?.kind === 'pacerOff') dialogText = 'Schrittmacher ausschalten?';
    return {
      power: s.power,
      mode: s.mode,
      inverted: s.inverted,
      runTimeS: Math.floor((t - s.poweredOnAt) / 1000),
      softkeys: this.softkeyLabels(),
      messageLine: s.message?.text ?? null,
      messageIsSim: !!s.message?.sim,
      menu: s.menu,
      menuItems: MENU.map((m) => m.label),
      subItems: s.menu?.level === 2 ? MENU[s.menu.parent].children : [],
      dialogText,
      energyJ: this.energy(),
      defiPhase: d.phase,
      readyRemainingS: d.phase === 'ready' ? Math.ceil((TIMING.readyHoldMs.value - (t - d.phaseSince)) / 1000) : null,
      shocks: d.shocks,
      sinceLastShockS: d.lastShockAt === null ? null : Math.floor((t - d.lastShockAt) / 1000),
      pacer: s.pacer,
      alarmSuppressed: s.alarmSuppressed,
    };
  }
}

/** 0–10 mA in 1-mA-Schritten (Annahme), darüber 5-mA-Schritte bis 150 mA (GAN S. 89). */
export function stepIntensity(mA: number, delta: number): number {
  const { lowMax, max, highStep } = PACER.intensity.value;
  const lowStep = PACER.intensityLowStepMa.value;
  let v = mA;
  for (let i = 0; i < Math.abs(delta); i++) {
    if (delta > 0) v = v < lowMax ? v + lowStep : Math.min(max, v + highStep);
    else v = v <= lowMax ? Math.max(0, v - lowStep) : v - highStep;
  }
  return v;
}
