/**
 * CPR timing for facts, topics and video scenes: start, pauses and share of the chest compressions during cardiac arrest.
 * Source: the CPR clock of an observer (stopped by hand), otherwise the instructor's CPR switch. Nobody measures depth or
 * rate – there are no sensors – so nothing here says anything about the quality of the compressions.
 */
import { ARREST, type DebriefData, type VitalSample } from './debriefModel';

export interface Span { from: number; to: number }
export interface CprTiming {
  source: 'clock' | 'switch';
  /** first moment of the arrest */
  onset: number;
  arrestMs: number;
  firstAt: number | null;
  /** onset → first compression, only time in arrest (whole arrest if there was none) */
  delayMs: number;
  noFlowMs: number;
  /** interruptions after the first compression */
  pauses: Span[];
  longestMs: number;
  /** time with compressions / arrestMs */
  share: number;
}
export const SOURCE_LABEL: Record<CprTiming['source'], string> = { clock: 'von Hand gestoppt', switch: 'laut Instruktor-Schalter' };

/** a sample counts until the next one, at most this long (device disconnected) – like timeBelow() */
const GAP_MS = 30_000;
const sum = (xs: readonly Span[]) => xs.reduce((a, x) => a + x.to - x.from, 0);

/** time spans in which a condition held */
function spans(v: readonly VitalSample[], f: (s: VitalSample) => boolean): Span[] {
  const out: Span[] = [];
  for (let i = 0; i < v.length - 1; i++) {
    if (!f(v[i])) continue;
    const from = v[i].t, to = Math.min(v[i + 1].t, from + GAP_MS);
    if (to <= from) continue;
    const last = out[out.length - 1];
    if (last?.to === from) last.to = to; else out.push({ from, to });
  }
  return out;
}
const overlap = (a: readonly Span[], b: readonly Span[]): Span[] =>
  a.flatMap((x) => b.map((y) => ({ from: Math.max(x.from, y.from), to: Math.min(x.to, y.to) })).filter((s) => s.to > s.from));
/** parts of `a` not covered by `b` (both ascending, without overlaps) */
const without = (a: readonly Span[], b: readonly Span[]): Span[] => a.flatMap((x) => {
  const out: Span[] = [];
  let from = x.from;
  for (const y of overlap([x], b)) { if (y.from > from) out.push({ from, to: y.from }); from = y.to; }
  if (x.to > from) out.push({ from, to: x.to });
  return out;
});

/** compressions by the clock; with several clocks the one that covers more time. null: not used */
function clockSpans(d: DebriefData): Span[] | null {
  if (d.clockOff) return null;
  const phones = new Map<string, { on: boolean; at: number }[]>();
  for (const o of (d.obs ?? []).filter((x) => x.kind === 'on' || x.kind === 'off').sort((a, b) => a.at - b.at))
    phones.set(o.phone, [...(phones.get(o.phone) ?? []), { on: o.kind === 'on', at: o.at }]);
  const length = (t: { at: number }[]) => t[t.length - 1].at - t[0].at;
  const best = [...phones.values()].filter((t) => t.some((x) => x.on)).sort((a, b) => length(b) - length(a))[0];
  if (!best) return null;
  const out: Span[] = [];
  let from: number | null = null;
  for (const t of best) {
    if (t.on) from ??= t.at;
    else if (from !== null) { out.push({ from, to: t.at }); from = null; }
  }
  if (from !== null) out.push({ from, to: Infinity });
  return out;
}

export function cprTiming(d: DebriefData): CprTiming | null {
  const arrest = spans(d.vitals, ARREST);
  if (!arrest.length) return null;
  const clock = clockSpans(d);
  const cpr = overlap(arrest, clock ?? spans(d.vitals, (s) => s.cpr));
  const arrestMs = sum(arrest);
  const none = without(arrest, cpr);
  const firstAt = cpr[0]?.from ?? null;
  const pauses = firstAt === null ? [] : none.filter((p) => p.from >= firstAt);
  const noFlowMs = sum(none);
  return {
    source: clock ? 'clock' : 'switch', onset: arrest[0].from, arrestMs, firstAt,
    delayMs: noFlowMs - sum(pauses), noFlowMs, pauses, longestMs: Math.max(0, ...pauses.map((p) => p.to - p.from)),
    share: (arrestMs - noFlowMs) / arrestMs,
  };
}

/** take a vital sample now? At once when pulse, rhythm or CPR changed, so that the times are as exact as the clock */
export const vitalDue = (last: VitalSample | undefined, p: Pick<VitalSample, 'pulse' | 'rhythm' | 'cpr'>, now: number, everyMs: number): boolean =>
  !last || now - last.t >= everyMs || last.pulse !== p.pulse || last.rhythm !== p.rhythm || last.cpr !== p.cpr;
