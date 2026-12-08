/**
 * Input Engine (Komponente B): normalisiert rohe Eingaben aus beliebigen Quellen
 * (Touch, Maus, Tastatur, später HID/Netzwerk-Hardware) zu Gesten.
 * Rein deterministisch: Zeit kommt ausschließlich über die Parameter `t`.
 */
import { TIMING } from './profile';

export const CONTROLS = [
  'ALARM', 'EVENT', 'POWER', 'AED', 'ANALYSE', 'MANUAL', 'CHARGE', 'SHOCK',
  'MONITOR', 'PACER', 'EINSATZ', 'BACK', 'HOME', 'PRINT',
  'SK1', 'SK2', 'SK3', 'SK4', 'SK5', 'SK6', 'SK7', 'ENC',
] as const;
export type ControlId = (typeof CONTROLS)[number];
export type InputSource = 'touch' | 'mouse' | 'keyboard' | 'hid' | 'net' | 'test';

export type RawInput =
  | { kind: 'down'; control: ControlId; t: number; source: InputSource }
  | { kind: 'up'; control: ControlId; t: number; source: InputSource }
  | { kind: 'rotate'; delta: number; t: number; source: InputSource };

export type Gesture =
  | { kind: 'short'; control: ControlId; t: number }
  | { kind: 'long'; control: ControlId; t: number } // Schwelle erreicht, Taste ggf. noch gedrückt
  | { kind: 'veryLong'; control: ControlId; t: number } // Notabschaltung Ein/Aus
  | { kind: 'press'; control: ControlId; t: number } // Taste gedrückt (für Halte-Tasten wie Schock)
  | { kind: 'release'; control: ControlId; t: number }
  | { kind: 'rotate'; delta: number; t: number };

/** Tasten mit Langdruck-Funktion laut GAN; alle anderen lösen sofort beim Loslassen „short“ aus. */
const LONG_PRESS: Partial<Record<ControlId, number>> = {
  ALARM: TIMING.longPressMs.value,
  EVENT: TIMING.longPressMs.value,
  MONITOR: TIMING.longPressMs.value,
  EINSATZ: TIMING.longPressMs.value,
  PRINT: TIMING.longPressMs.value,
  HOME: TIMING.homeHoldMs.value,
};
/** Tasten, deren Wirkung an „gedrückt halten“ gebunden ist (press/release statt short). */
const HOLD_KEYS: ReadonlySet<ControlId> = new Set(['SHOCK']);

interface Held { since: number; longFired: boolean; veryLongFired: boolean }

export class InputEngine {
  private held = new Map<ControlId, Held>();

  /** Verarbeitet ein Roh-Ereignis und liefert die daraus entstehenden Gesten. */
  feed(ev: RawInput): Gesture[] {
    if (ev.kind === 'rotate') return ev.delta === 0 ? [] : [{ kind: 'rotate', delta: ev.delta, t: ev.t }];
    const c = ev.control;
    if (ev.kind === 'down') {
      if (this.held.has(c)) return []; // Tastatur-Autorepeat ignorieren
      this.held.set(c, { since: ev.t, longFired: false, veryLongFired: false });
      return [{ kind: 'press', control: c, t: ev.t }];
    }
    const h = this.held.get(c);
    if (!h) return [];
    this.held.delete(c);
    const out: Gesture[] = [{ kind: 'release', control: c, t: ev.t }];
    if (!HOLD_KEYS.has(c) && !h.longFired && !h.veryLongFired) out.unshift({ kind: 'short', control: c, t: ev.t });
    return out;
  }

  /** Zeitfortschritt: löst Langdruck-Gesten aus, während Tasten gehalten werden. */
  tick(t: number): Gesture[] {
    const out: Gesture[] = [];
    for (const [c, h] of this.held) {
      const longMs = LONG_PRESS[c];
      if (longMs !== undefined && !h.longFired && t - h.since >= longMs) {
        h.longFired = true;
        out.push({ kind: 'long', control: c, t });
      }
      if (c === 'POWER' && !h.veryLongFired && t - h.since >= TIMING.emergencyOffMs.value) {
        h.veryLongFired = true;
        out.push({ kind: 'veryLong', control: c, t });
      }
    }
    return out;
  }

  isHeld(c: ControlId): boolean {
    return this.held.has(c);
  }
}
