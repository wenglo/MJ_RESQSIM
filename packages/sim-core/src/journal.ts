/**
 * Einsatzjournal für den Ausdruck „Protokoll“ (Taste Einsatz): lesbare Einträge nur zu einsatzrelevanten
 * Ereignissen (Modus, Analyse, Laden/Schock, Schrittmacher, NIBD, Patientenalarme, Ereignismarken).
 * Bedienschritte, Ansichten, Druckaufträge, Systemmeldungen und Instruktor-Vorgaben bleiben draußen.
 * Inhalt und Formulierungen sind ANNAHME (Ausdruck am Original zu verifizieren, R-01).
 */
import type { Device } from './device';
import type { SimEvent } from './events';

export interface JournalEntry {
  /** Gerätezeit hh:mm:ss */
  time: string;
  text: string;
  /** Therapie (Analyse, Schock, Schrittmacher) – im Ausdruck hervorgehoben */
  therapy: boolean;
}

export interface Journal {
  start: Date | null;
  durationS: number;
  shocks: number;
  analyses: number;
  nibd: number;
  entries: JournalEntry[];
}

const MODE: Record<string, string> = { monitor: 'Monitor', aed: 'AED', manual: 'Manuelle Defibrillation', pacer: 'Schrittmacher' };
const DISCHARGE: Record<string, string> = {
  timeout: 'Zeitüberschreitung', user: 'abgebrochen', reanalysis: 'erneute Analyse', modeChange: 'Moduswechsel', energyChange: 'Energie geändert',
};
/** Drehrad-Einstellungen: von einer Folge gleicher Einträge zählt nur der letzte */
const COLLAPSE = new Set(['defi.energy', 'pacer.rate', 'pacer.intensity']);

const hms = (d: Date) => [d.getHours(), d.getMinutes(), d.getSeconds()].map((n) => String(n).padStart(2, '0')).join(':');

function describe(e: SimEvent): { text: string; therapy?: boolean } | null {
  const v = (e.data ?? {}) as Record<string, unknown>;
  switch (e.type) {
    case 'power.on': return { text: 'Gerät eingeschaltet' };
    case 'mode.change': return { text: `Modus: ${MODE[String(v.mode)] ?? v.mode}` };
    case 'aed.analysisStart': return { text: 'AED-Analyse gestartet', therapy: true };
    case 'aed.result': return { text: v.result === 'shock' ? 'Analyse: Schock empfohlen' : 'Analyse: Kein Schock empfohlen', therapy: true };
    case 'defi.energy': return { text: `Energie gewählt: ${v.energyJ} J` };
    case 'defi.sync': return { text: `Synchronisation: ${String(v.mode) === 'auto' ? 'Auto Sync' : String(v.mode).toUpperCase()}` };
    case 'defi.charge': return { text: `Laden auf ${v.energyJ} J`, therapy: true };
    case 'defi.ready': return { text: `Schockbereit, ${v.energyJ} J` };
    case 'defi.shock': {
      const sync = v.mode === 'manual' ? (v.synced ? ', synchronisiert' : ', asynchron') : '';
      return { text: `SCHOCK ${v.n} abgegeben: ${v.energyJ} J${sync}`, therapy: true };
    }
    case 'defi.internalDischarge': return { text: `Interne Entladung (${DISCHARGE[String(v.reason)] ?? v.reason})` };
    case 'pacer.mode': return { text: `Schrittmacher ${v.mode}${v.rate ? `, ${v.rate}/min` : ''}`, therapy: true };
    case 'pacer.rate': return { text: `Stimulationsfrequenz ${v.rate}/min`, therapy: true };
    case 'pacer.intensity': return { text: `Stimulationsintensität ${v.mA} mA`, therapy: true };
    case 'pacer.pause': return { text: 'Stimulation angehalten', therapy: true };
    case 'pacer.resume': return { text: 'Stimulation fortgesetzt', therapy: true };
    case 'pacer.off': return { text: 'Schrittmacher aus', therapy: true };
    case 'metronome': return { text: v.mode === 'Aus' ? 'Metronom aus' : `Metronom ${v.mode}` };
    case 'nibd.start': return { text: 'NIBD-Messung gestartet' };
    case 'nibd.stop': return { text: 'NIBD-Messung abgebrochen' };
    case 'nibd.result': return { text: `NIBD ${v.sys}/${v.dia} (${v.map}) mmHg` };
    case 'nibd.error': return { text: `NIBD: ${v.err}` };
    case 'rekg.start': return { text: `${v.leads === 6 ? '6' : '12'}-Kanal-EKG aufgezeichnet` };
    case 'device.event': return { text: v.kind === 'manual' ? 'Ereignis markiert' : `Ereignis: ${v.kind}` };
    case 'alarm.raise': return v.type === 'physio' || v.type === 'techPatient' ? { text: `Alarm: ${v.text}` } : null;
    default: return null;
  }
}

/** Journal des laufenden Einsatzes (seit dem letzten Einschalten) bis tMs */
export function buildJournal(d: Device, tMs: number): Journal {
  const all = d.log.all();
  let from = 0;
  for (let i = all.length - 1; i >= 0; i--) if (all[i].type === 'power.on') { from = i; break; }
  const ev = all.slice(from).filter((e) => e.t <= tMs);
  const entries: JournalEntry[] = [];
  let shocks = 0, analyses = 0, nibd = 0;
  ev.forEach((e, i) => {
    if (COLLAPSE.has(e.type) && ev.slice(i + 1).find((n) => describe(n))?.type === e.type) return;
    if (e.type === 'defi.shock') shocks++;
    if (e.type === 'aed.analysisStart') analyses++;
    if (e.type === 'nibd.result') nibd++;
    const x = describe(e);
    if (x) entries.push({ time: hms(d.clockDate(e.t)), text: x.text, therapy: !!x.therapy });
  });
  const t0 = ev[0]?.t ?? null;
  return { start: t0 === null ? null : d.clockDate(t0), durationS: t0 === null ? 0 : Math.max(0, Math.round((tMs - t0) / 1000)), shocks, analyses, nibd, entries };
}
