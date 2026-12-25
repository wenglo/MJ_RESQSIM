/**
 * Observers from the audience (phones): the instructor's copy of the rounds. A round belongs to one run of a scenario; the
 * notes are converted from hub time to device time once, on first receipt, so a restart of the monitor moves nothing.
 * Never mix them into DebriefData.events – participants' view, topics, scenes and PDF are built from those.
 */
import type { HubObservers, ObserverRole, ObsKind } from '@resqsim/web-shared/observers';
import type { DebriefData } from './debriefModel';
import type { Scenario } from './scenarioModel';

export interface Observation {
  id: string; phone: string; role: ObserverRole; kind: ObsKind; text: string;
  /** device time */
  at: number;
  /** from before the hub lost the round: only this copy is left */
  kept?: boolean;
}
export interface ObsRound { id: string; scId: string; startedAt: number | null; items: Observation[]; opened?: number | null }
/** newest first: the current round and the one whose debriefing may still be open */
export interface ObsStore { rounds: ObsRound[] }
export type Stage = 'none' | 'prep' | 'run' | 'ended';

/** Round for the current stage. `startedAt`: run shown in the debriefing (stage none: the last one, null = nothing left).
 *  `close`: round the hub should delete. */
export function followRound(s: ObsStore, stage: Stage, scId: string, startedAt: number | null, newId: () => string): { store: ObsStore; close: string | null } {
  const [top] = s.rounds;
  const waiting = top?.startedAt === null;
  const done = s.rounds.filter((r) => r.startedAt !== null);
  const open = (at: number | null): ObsStore => ({ rounds: [{ id: newId(), scId, startedAt: at, items: [] }, ...done].slice(0, 2) });
  if (stage === 'prep') return { store: waiting && top.scId === scId ? s : open(null), close: null };
  if (stage === 'none') {
    const rounds = done.filter((r) => r.startedAt === startedAt);
    return rounds.length === s.rounds.length ? { store: s, close: null } : { store: { rounds }, close: rounds.includes(top) ? null : top.id };
  }
  if (done.some((r) => r.startedAt === startedAt)) return { store: s, close: null };
  if (waiting && top.scId === scId) return { store: { rounds: [{ ...top, startedAt }, ...done] }, close: null };
  return { store: stage === 'run' ? open(startedAt) : s, close: null };
}

/** Notes of the own round from the hub (always complete: what is missing was deleted – unless the hub had lost the round
 *  and started it afresh, see `opened`) */
export function takeItems(s: ObsStore, m: HubObservers, tNow: number): ObsStore {
  const r = s.rounds.find((x) => x.id === m.round);
  if (!r) return s;
  const lost = r.opened !== undefined && r.opened !== m.opened;
  const kept = r.items.filter((i) => lost || i.kept).map((i): Observation => (i.kept ? i : { ...i, kept: true }));
  const old = new Map(r.items.map((i) => [i.id, i]));
  const items = kept.filter((k) => !m.items.some((i) => i.id === k.id)).concat(m.items.map((i): Observation => ({ id: i.id, phone: i.phone, role: i.role, kind: i.kind, text: i.text, at: old.get(i.id)?.at ?? tNow - (m.now - i.t) })));
  if (r.opened === m.opened && items.length === r.items.length && items.every((i) => old.get(i.id)?.text === i.text)) return s;
  return { rounds: s.rounds.map((x) => (x === r ? { ...r, items, opened: m.opened } : x)) };
}

export const observationsFor = (s: ObsStore, d: DebriefData): Observation[] =>
  s.rounds.find((r) => r.startedAt === d.startedAt && r.scId === d.scId)?.items ?? [];

/** One phone gets the CPR clock */
export const isArrestScenario = (sc: Scenario): boolean => sc.phases.some((p) => p.p.pulse === false || p.p.rhythm === 'VF' || p.p.rhythm === 'ASY');
