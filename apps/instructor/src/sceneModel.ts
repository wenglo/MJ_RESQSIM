/**
 * Szenen und Marker fürs Video-Debriefing: aus dem Verlauf eines Szenarios (Debriefing-Daten) ableiten, welche Stellen
 * der Aufnahme sich anzusehen lohnen – und wo die Marker auf der Zeitleiste stehen. Reine Funktionen ohne DOM.
 *
 * Szenen (Zeitraum, Titel, Bewertung):
 *  - Marker des Instruktors mit Bewertung („Nachbesprechen“, „Gut gemacht“ …): 20 s davor bis 5 s danach – getippt
 *    wird erst, nachdem man etwas gesehen hat.
 *  - Nicht erledigte erwartete Maßnahmen: haben keinen eigenen Zeitpunkt → Beginn ihrer Phase (5 s davor) bis höchstens
 *    60 s danach; je Phase eine Szene.
 *  - Reanimation (ERC 2021, gleiche Schwellen wie die Gesprächsthemen): später Beginn der HLW (≥ 30 s), Unterbrechungen
 *    der Kompressionen (länger als 10 s), erster Schock spät (> 2 min) bzw. ausgeblieben, Hypoxie (SpO₂ < 90 % ≥ 60 s).
 *  - Schocks: als Angebot (nicht vorgewählt), 15 s davor (Laden, Pause vor dem Schock) bis 10 s danach.
 * Nur aus dem, was ohnehin geprüft ist (Maßnahmen der Szenarien, ERC-Kriterien im Debriefing) – keine neuen Regeln.
 */
import { keyEvent, type KeyIcon } from '@resqsim/web-shared/control';
import { ARREST, SHOCKABLE, short, timeBelow, type DebriefData, type VitalSample } from './debriefModel';
import { markerTone, mmss } from './instructorModel';

export type SceneTone = 'neg' | 'pos' | 'dev';
export interface SceneSug {
  /** Herkunft – bleibt für denselben Anlass gleich (gespeicherte Szene wird aktualisiert, verworfene bleibt weg) */
  key: string;
  title: string;
  /** Begründung mit Szenariozeit */
  why: string;
  tone: SceneTone;
  /** Anlass (Gerätezeit, ms) – Marker auf der Zeitleiste */
  at: number;
  /** Zeitraum der Szene (Gerätezeit, ms) */
  from: number;
  to: number;
  /** vorgewählt (sonst nur angeboten) */
  pick: boolean;
}

/** Vorlauf/Nachlauf in ms */
export const PAD = { before: 5000, after: 5000, markerBefore: 20_000, openMax: 60_000, shockBefore: 15_000, shockAfter: 10_000 } as const;
/** Unterbrechung der Kompressionen, ab der eine Szene vorgeschlagen wird (ERC 2021: Pausen unter 10 s) – bei 5-s-Raster */
export const PAUSE_MS = 10_000;

const plain = (t: string) => t.replace(/^Marker \d+: /, '');

export function sceneSuggestions(d: DebriefData): SceneSug[] {
  const rel = (at: number) => mmss(Math.max(0, at - d.startedAt));
  const end = d.endedAt ?? (d.vitals.length ? d.vitals[d.vitals.length - 1].t : d.events.length ? d.events[d.events.length - 1].at : d.startedAt);
  const clip = (from: number, to: number) => ({ from: Math.max(d.startedAt - PAD.before, from), to: Math.max(Math.min(to, end + PAD.after), from + 1000) });
  const out: SceneSug[] = [];
  // 1) Marker des Instruktors mit Bewertung
  for (const e of d.events) {
    if (e.level !== 'marker') continue;
    const tone = markerTone(e.text);
    if (!tone) continue;
    out.push({ key: `m:${e.key}`, title: plain(e.text), why: `Marker bei ${rel(e.at)}`, tone, at: e.at, ...clip(e.at - PAD.markerBefore, e.at + PAD.after), pick: true });
  }
  // 2) nicht erledigte Maßnahmen: je Phase ab ihrem Beginn
  const byPhase = new Map<string, string[]>();
  for (const c of d.checks) if (c.at === null) byPhase.set(c.phase, [...(byPhase.get(c.phase) ?? []), short(c.text)]);
  for (const [name, items] of byPhase) {
    const ph = d.phases.find((p) => p.name === name);
    if (!ph) continue;
    const stop = Math.min(ph.end ?? end, ph.at + PAD.openMax);
    const list = items.length > 2 ? `${items.slice(0, 2).join(', ')} + ${items.length - 2}` : items.join(', ');
    out.push({ key: `open:${name}`, title: `Nicht gesehen: ${list}`, why: `${ph.no ? `Phase ${ph.no} ` : ''}„${name}“ ab ${rel(ph.at)}`, tone: 'neg', at: ph.at,
      ...clip(ph.at - PAD.before, stop + PAD.after), pick: true });
  }
  // 3) Reanimation und Oxygenierung aus dem Vitalverlauf
  out.push(...vitalScenes(d.vitals, d, rel, clip));
  // 4) Schocks: als Angebot
  let n = 0;
  for (const e of d.events) {
    if (e.type !== 'defi.shock') continue;
    n++;
    out.push({ key: `shock:${e.at}`, title: e.text.replace(/^Schock (\d+):/, 'Schock $1 ·') || `Schock ${n}`, why: `Schock bei ${rel(e.at)}`, tone: 'dev', at: e.at,
      ...clip(e.at - PAD.shockBefore, e.at + PAD.shockAfter), pick: false });
  }
  return out.sort((a, b) => a.at - b.at || Number(b.pick) - Number(a.pick));
}

/** Spur je Szene auf der Zeitleiste: überlappende Szenen nebeneinander statt übereinander (höchstens `n` Spuren) */
export function lanes(xs: readonly { from: number; to: number }[], n = 3): number[] {
  const end: number[] = [];
  return xs.map((x) => {
    let i = end.findIndex((e) => e <= x.from);
    if (i < 0) i = end.length < n ? end.length : end.indexOf(Math.min(...end));
    end[i] = Math.max(end[i] ?? 0, x.to);
    return i;
  });
}

type Clip = (from: number, to: number) => { from: number; to: number };
function vitalScenes(v: readonly VitalSample[], d: DebriefData, rel: (at: number) => string, clip: Clip): SceneSug[] {
  const out: SceneSug[] = [];
  if (!v.length) return out;
  const onset = timeBelow(v, ARREST) >= 20_000 ? v.find(ARREST) : undefined;
  if (onset) {
    const firstCpr = v.find((s) => s.t >= onset.t && s.cpr);
    const delay = (firstCpr?.t ?? v[v.length - 1].t) - onset.t;
    if (!firstCpr) out.push({ key: 'cpr:none', title: 'Keine Thoraxkompressionen', why: `Kreislaufstillstand ab ${rel(onset.t)}`, tone: 'neg', at: onset.t,
      ...clip(onset.t - PAD.before, onset.t + PAD.openMax), pick: true });
    else if (delay >= 30_000) out.push({ key: 'cpr:late', title: 'Später Beginn der HLW', why: `Stillstand ${rel(onset.t)}, erste Kompression ${rel(firstCpr.t)}`, tone: 'neg', at: onset.t,
      ...clip(onset.t - PAD.before, firstCpr.t + PAD.after), pick: true });
    // Unterbrechungen nach Beginn der HLW: die drei längsten
    if (firstCpr) {
      const pauses: { a: number; b: number }[] = [];
      let a: number | null = null;
      for (const s of v) {
        if (s.t < firstCpr.t) continue;
        const off = ARREST(s) && !s.cpr;
        if (off && a === null) a = s.t;
        else if (!off && a !== null) { pauses.push({ a, b: s.t }); a = null; }
      }
      if (a !== null && v[v.length - 1].t > a) pauses.push({ a, b: v[v.length - 1].t });
      for (const p of pauses.filter((x) => x.b - x.a > PAUSE_MS).sort((x, y) => y.b - y.a - (x.b - x.a)).slice(0, 3))
        out.push({ key: `pause:${p.a}`, title: `HLW-Pause etwa ${Math.round((p.b - p.a) / 1000)} s`, why: `Kompressionen unterbrochen ab ${rel(p.a)}`, tone: 'neg', at: p.a,
          ...clip(p.a - PAD.before, p.b + PAD.after), pick: true });
    }
    const sOn = v.find(SHOCKABLE);
    if (sOn) {
      const shock = d.events.find((e) => e.type === 'defi.shock' && e.at >= sOn.t - 2000);
      if (!shock && timeBelow(v, SHOCKABLE) >= 60_000) out.push({ key: 'shock:none', title: 'Kein Schock bei schockbarem Rhythmus', why: `schockbar ab ${rel(sOn.t)}`, tone: 'neg', at: sOn.t,
        ...clip(sOn.t - PAD.before, sOn.t + PAD.openMax), pick: true });
      else if (shock && shock.at - sOn.t > 120_000) out.push({ key: 'shock:late', title: 'Zeit bis zum ersten Schock', why: `schockbar ab ${rel(sOn.t)}, Schock ${rel(shock.at)}`, tone: 'neg', at: sOn.t,
        ...clip(sOn.t - PAD.before, shock.at + PAD.after), pick: true });
    }
  }
  if (timeBelow(v, (s) => !ARREST(s) && s.spo2 < 90) >= 60_000) {
    const at = v.find((s) => !ARREST(s) && s.spo2 < 90)!;
    out.push({ key: 'hypox', title: 'Hypoxie (SpO₂ < 90 %)', why: `ab ${rel(at.t)}`, tone: 'neg', at: at.t, ...clip(at.t - PAD.before, at.t + PAD.openMax), pick: true });
  }
  return out;
}

/** Marker auf der Zeitleiste des Videos: wichtige Aktionen am Gerät (mit Symbol), Marker des Instruktors, Phasen */
export interface Mark { at: number; kind: 'key' | 'marker' | 'phase'; icon: KeyIcon | 'pos' | 'neg' | 'marker' | 'phase'; text: string }
export function videoMarks(d: DebriefData): Mark[] {
  const out: Mark[] = d.phases.map((p) => ({ at: p.at, kind: 'phase' as const, icon: 'phase' as const, text: p.no ? `Phase ${p.no}: ${p.name}` : p.name }));
  for (const e of d.events) {
    const k = keyEvent(e.type);
    if (k) out.push({ at: e.at, kind: 'key', icon: k, text: e.text });
    else if (e.level === 'marker') out.push({ at: e.at, kind: 'marker', icon: markerTone(e.text) || 'marker', text: plain(e.text) });
  }
  return out.sort((a, b) => a.at - b.at);
}


// ───────── Aufnahme ↔ Gerätezeit ─────────
/** Aufnahme aus dem Hub (GET /api/recordings/{id}) – nur was die Wiedergabe braucht */
export interface RecInfo { id: string; title: string; started_ms: number; stopped_ms: number | null; state: string; clock?: number[][]; scenes?: { id: string; key?: string; title: string; start_s: number; end_s: number }[] }
/** Gerätezeit → Hub-Zeit über die Stützpunkte der Aufnahme (wie Session.dev_to_hub im Hub) */
export function devToHub(r: Pick<RecInfo, 'clock'>, dev: number): number {
  const c = r.clock ?? [];
  let off = c.length ? c[0][0] - c[0][1] : 0;
  for (const [dv, hb] of c) { if (dv > dev) break; off = dv - hb; }
  return dev - off;
}
/** Gerätezeit → Sekunden in der Aufnahme */
export const devToRec = (r: RecInfo, dev: number) => (devToHub(r, dev) - r.started_ms) / 1000;
/** Aufnahme zu einem Durchlauf: die mit der größten zeitlichen Überdeckung (Uhren bis auf Sekunden gleich) */
export function recFor<T extends { started_ms: number; stopped_ms: number | null }>(list: readonly T[], from: number, to: number, now: number): T | null {
  let best: T | null = null, bestO = 0;
  for (const r of list) {
    const o = Math.min(to, r.stopped_ms ?? now) - Math.max(from, r.started_ms);
    if (o > bestO) { best = r; bestO = o; }
  }
  return best;
}
