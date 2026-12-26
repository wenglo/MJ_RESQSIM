/** What the exercise screen shows, as plain data: reading text of a phase, measures by hand and by the monitor, ways on. */
import { mmss } from './instructorModel';
import { nextGroups, seenByDevice, type Auto, type Item, type NextGroup, type Obs, type ScenarioRun, type Trigger } from './scenarioModel';

/** short names of what the monitor recognises */
export const SEEN_SHORT: Partial<Record<Auto, string>> = {
  ecg: 'EKG', spo2: 'SpO₂', nibd: 'NIBD', rekg: '12-Kanal-EKG', pads: 'Pads', padsKid: 'Kinder-Pads', shock: 'Schock', co2: 'Kapnografie', analysis: 'Analyse',
  temp: 'Temperatur', child: 'Modus Kind', sync: 'Schock synchron', pacer: 'Schrittmacher', capture: 'Capture',
};
const FACT = /(GCS \d+|BZ \d+ mg\/dl|Schmerz \d+\/10|Rekap [\d–-]+ s)( im \w+| \([^)]*\))?( ·|\.|,)? ?/g;
/** Note of a phase as reading text; findings the team asks for stand on their own */
export function phaseText(note: string): { text: string; facts: string[] } {
  const facts: string[] = [];
  const text = note.replace(FACT, (_m, a: string, b?: string) => { facts.push(a + (b ?? '')); return ''; });
  return { text: text.replace(/Szenario-Saver: |Life-Saver: /, '').trim().replace(/^./, (c) => c.toUpperCase()), facts };
}

export interface Measures {
  /** ticked by the instructor, with `late` those of earlier phases that still fit on the page */
  own: Item[]; late: Item[];
  /** all of earlier phases (open, or ticked since this phase began) */
  allLate: Item[];
  device: Item[];
}
/** rows that fit: one column up to five measures, otherwise two of five */
const ROWS = 5, LATE_MAX = 3;
export function measures(run: ScenarioRun): Measures {
  const all = run.items(run.phase);
  const own = all.filter((x) => !seenByDevice(x.c));
  const allLate = run.visited().slice(1).flatMap((ph) => run.items(ph)).filter((x) => {
    const d = run.st.checks[run.checkKey(x.i, x.phase)];
    return !seenByDevice(x.c) && (!d || (!d.auto && d.at >= run.st.phaseAt));
  });
  const room = Math.max(0, (own.length > ROWS ? 2 * ROWS : ROWS) - own.length);
  return { own, late: allLate.slice(0, Math.min(room, LATE_MAX)), allLate, device: all.filter((x) => seenByDevice(x.c)) };
}

export interface Way { to: string; label: string; sub: string; hot: boolean; auto: string }
export const END_NAME = 'Ende, dann Nachbesprechung';
const DRUG_KEY: Record<string, string> = { O2: 'Sauerstoff', Glukose: 'Glucose' };
const waits = (t: Trigger): string => {
  switch (t.kind) {
    case 'shock': case 'syncShock': case 'asyncShock': return 'wartet auf den Schock';
    case 'event': return t.ev === 'Intubation' ? 'oder nach der Intubation' : `oder nach Gabe von ${DRUG_KEY[t.ev ?? ''] ?? t.ev}`;
    case 'cpr': return 'wartet auf Beginn der HLW';
    case 'rekg': return 'wartet auf das 12-Kanal-EKG';
    case 'analysis': return 'wartet auf die Analyse';
    default: return 'wartet auf den Schrittmacher';
  }
};
/** Ways on from the current phase, one key per target. Orange only when nothing is left to wait for. */
export function ways(run: ScenarioRun, o: Obs): Way[] {
  const open = run.items(run.phase).filter((x) => !seenByDevice(x.c) && !run.isDone(x)).length;
  const groups = nextGroups(run.phase);
  return groups.map((g: NextGroup): Way => {
    const name = run.sc.phases.find((p) => p.id === g.to)?.name ?? END_NAME;
    const label = g.manual[0]?.label?.trim() || name;
    const event = g.autos.find((t) => t.kind !== 'time'), time = g.autos.find((t) => t.kind === 'time');
    let sub: string;
    if (event) {
      const [a, b] = run.progress(event, o);
      sub = b > 1 && a > 0 ? `${a} von ${b} Schocks` : waits(event);
    } else if (time) {
      const [a, b] = run.progress(time, o);
      sub = run.held ? 'Automatik angehalten' : `von selbst in ${mmss(Math.max(0, b - a))}`;
    } else if (label === name && name === END_NAME) sub = open ? `${open} noch offen` : 'alles erledigt';
    else if (name === END_NAME) sub = 'dann Nachbesprechung';
    else if (label !== name) sub = `dann: ${name}`;
    else sub = open ? `${open} noch offen` : 'alles erledigt';
    return { to: g.to, label, sub, hot: groups.length === 1 && !g.autos.length && !open, auto: event ? 'event' : time ? 'time' : '' };
  });
}
/** time trigger that fires by itself: time left (ms) and where it leads */
export function ticking(run: ScenarioRun, o: Obs): { left: number; name: string } | null {
  const t = run.phase.next.find((x) => x.kind === 'time');
  if (!t) return null;
  const [a, b] = run.progress(t, o);
  return { left: Math.max(0, b - a), name: run.sc.phases.find((p) => p.id === t.to)?.name ?? 'Ende' };
}
