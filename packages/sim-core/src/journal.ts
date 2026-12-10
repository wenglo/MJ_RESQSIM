/**
 * Einsatzprotokoll (Taste Einsatz, GAN 8.5.1): chronologische Ereignisliste eines Einsatzes.
 * Berücksichtigt werden laut GAN: Alarme, Beginn/Ende des Einsatzes, Defibrillationsereignisse, Druckeraktionen,
 * Einschaltzeit, manuelle Ereignisse, Schrittmacherereignisse, Wechsel in den Monitormodus. Jeder Eintrag hat
 * Zeitpunkt, Bezeichnung und EKG-Nr. Die Bezeichnungen folgen GAN Tabelle 11-15 („Angaben im Protokoll“).
 * ANNAHME: Schreibweise einzelner Platzhalter ([TEXT], Impedanz/abgegebene Energie) am Original zu prüfen (R-01).
 */
import type { Device } from './device';
import type { SimEvent } from './events';

export interface JournalEntry {
  /** Simulationszeit (ms) des Ereignisses: Bezug für das EKG im Protokoll */
  t: number;
  /** Gerätezeit hh:mm:ss */
  time: string;
  text: string;
  /** laufende EKG-Nr. im Protokoll */
  ecgNr: number;
  /** Therapie (Analyse, Schock, Schrittmacher) */
  therapy: boolean;
}

export interface Journal {
  /** Geräteeinsatznummer */
  id: string;
  start: Date | null;
  end: Date | null;
  durationS: number;
  shocks: number;
  analyses: number;
  nibd: number;
  entries: JournalEntry[];
}

const DISCHARGE: Record<string, string> = {
  timeout: 'Zeitüberschreitung', user: 'Abbruch', reanalysis: 'Analyse', modeChange: 'Moduswechsel', energyChange: 'Energiewechsel',
};
const PRINTS: Record<string, string> = {
  Protokoll: 'Protokollausdruck', Echtzeitausdruck: 'Echtzeitausdruck', 'R-EKG': 'R-EKG-Ausdruck', Schockprotokoll: 'Schock-Protokollausdruck',
};
/** Drehrad-Einstellungen: von einer Folge gleicher Einträge zählt nur der letzte */
const COLLAPSE = new Set(['defi.energy', 'pacer.rate', 'pacer.intensity']);

const hms = (d: Date) => [d.getHours(), d.getMinutes(), d.getSeconds()].map((n) => String(n).padStart(2, '0')).join(':');

/** Patientenimpedanz und abgegebene Energie: Simulation, plausibel und reproduzierbar (ANNAHME) */
export function shockMeasure(energyJ: number, n: number) {
  const ohm = 68 + ((n * 37) % 23);
  return { ohm, delivered: Math.round(energyJ * (0.97 + ((n * 13) % 5) / 100)) };
}

function describe(e: SimEvent, prevMode: { v: string }, shockNr: { n: number }): { text: string; therapy?: boolean } | null {
  const v = (e.data ?? {}) as Record<string, unknown>;
  switch (e.type) {
    case 'power.on': return { text: 'Einsatz gestartet' };
    case 'power.off': return { text: 'Einsatz beendet' };
    case 'mode.change': {
      const from = prevMode.v, to = String(v.mode);
      prevMode.v = to;
      if (to === 'aed') return { text: 'Defibrillator aktiviert (AED)', therapy: true };
      if (to === 'manual') return { text: 'Defibrillator aktiviert (Man.)', therapy: true };
      if (to === 'pacer') return { text: 'Schrittmacher-Modus aktiviert', therapy: true };
      if (from === 'pacer') return { text: 'Schrittmacher-Modus deaktiviert', therapy: true };
      if (from === 'aed' || from === 'manual') return { text: 'Defibrillator deaktiviert' };
      return null;
    }
    case 'aed.analysisStart': return { text: 'EKG-Analyse begonnen', therapy: true };
    case 'aed.result': return { text: v.result === 'shock' ? 'EKG-Analyseergebnis: Schock empfohlen' : 'EKG-Analyseergebnis: Kein Schock empfohlen', therapy: true };
    case 'defi.energy': return { text: `Energie wählen: ${v.energyJ} J` };
    case 'defi.charge': return { text: `Beginn Defi hochladen (${v.energyJ} J)`, therapy: true };
    case 'defi.shock': {
      shockNr.n++;
      const j = Number(v.energyJ), m = shockMeasure(j, shockNr.n);
      const manual = v.mode === 'manual';
      const base = `Schock ${j} J (${m.delivered} J), ${m.ohm} Ohm (${manual ? 'Man.' : 'AED'})`;
      return { text: manual ? `${base}; Gew. Sync-Modus: ${v.synced ? 'Sync' : 'Async'}, Angew.: ${v.synced ? 'Sync' : 'Async'}` : base, therapy: true };
    }
    case 'defi.internalDischarge': return { text: `Schockbereitschaft beendet (${DISCHARGE[String(v.reason)] ?? v.reason}); Defibrillator intern entladen` };
    case 'pacer.mode': return { text: `Schrittmacher-Modus ${String(v.mode).toUpperCase()}`, therapy: true };
    case 'pacer.rate': return { text: `Schrittmacher-Frequenz ${v.rate}/min`, therapy: true };
    case 'pacer.intensity': return { text: `Schrittmacher-Intensität ${v.mA} mA`, therapy: true };
    case 'pacer.pause': return { text: 'Schrittmacher-Pause', therapy: true };
    case 'pacer.off': return { text: 'Schrittmacher-Modus deaktiviert', therapy: true };
    case 'metronome': return v.mode === 'Aus' ? null : { text: `Metronom ${v.mode}` };
    case 'nibd.start': return { text: 'NIBD-Messung gestartet' };
    case 'nibd.result': return { text: `NIBD-Ergebnis: ${v.sys} / ${v.dia} (${v.map}) mmHg` };
    case 'nibd.error': return { text: `NIBD: ${v.err}` };
    case 'rekg.start': return { text: 'R-EKG gespeichert' };
    case 'device.event': return { text: v.kind === 'manual' ? 'Ereignis aufgezeichnet' : String(v.kind) };
    case 'device.eventDelete': return { text: 'Letztes Ereignis gelöscht' };
    case 'print': return PRINTS[String(v.kind)] && !String(v.detail ?? '').startsWith('Kopie') ? { text: PRINTS[String(v.kind)] } : null;
    case 'alarm.raise': return v.type === 'physio' || v.type === 'techPatient' ? { text: String(v.text) } : null;
    case 'alarm.suppress': return { text: v.on ? 'Alarmunterdrückung aktiviert' : 'Alarmunterdrückung deaktiv.' };
    default: return null;
  }
}

/** Protokoll eines Einsatzes (0 = laufender bzw. letzter) bis tMs */
export function buildJournal(d: Device, tMs: number, einsatz = 0): Journal {
  const rec = d.einsaetze[einsatz];
  const ev = d.einsatzEvents(einsatz).filter((e) => e.t <= tMs);
  const entries: JournalEntry[] = [];
  let shocks = 0, analyses = 0, nibd = 0;
  const prevMode = { v: 'monitor' }, shockNr = { n: 0 };
  ev.forEach((e, i) => {
    if (e.type === 'power.on') prevMode.v = String((e.data as { mode?: string })?.mode ?? 'monitor');
    if (COLLAPSE.has(e.type) && ev.slice(i + 1).find((n) => n.type === e.type || ['defi.charge', 'defi.shock', 'mode.change'].includes(n.type))?.type === e.type) return;
    if (e.type === 'defi.shock') shocks++;
    if (e.type === 'aed.analysisStart') analyses++;
    if (e.type === 'nibd.result') nibd++;
    const x = describe(e, prevMode, shockNr);
    if (x) entries.push({ t: e.t, time: hms(d.clockDate(e.t)), text: x.text, ecgNr: entries.length + 1, therapy: !!x.therapy });
  });
  const end = rec?.endMs ?? tMs;
  return {
    id: rec?.id ?? '--',
    start: rec ? rec.start : null,
    end: rec?.endMs != null ? d.clockDate(rec.endMs) : null,
    durationS: rec ? Math.max(0, Math.round((end - rec.startMs) / 1000)) : 0,
    shocks, analyses, nibd, entries,
  };
}
