/**
 * Debriefing nach einem Szenario: Daten (Phasen, Maßnahmen, Ereignisse, Vitalverlauf) für die Analyse aufbereiten und
 * die Gesprächsstruktur (Auffangen → Hauptproblem → Analyse → offene Fragen → Take-Home-Message) bereitstellen.
 * Reine Funktionen ohne DOM – testbar.
 */
import type { FeedItem } from './instructorModel';
import { isDoctorCall, markerTone, mmss } from './instructorModel';
import type { ScenarioRun } from './scenarioModel';

/** Vitalwerte im Abstand weniger Sekunden während des Szenarios (Patientenzustand der Simulation) */
export interface VitalSample { t: number; hr: number; sys: number; dia: number; spo2: number; etco2: number; rr: number; pulse: boolean; cpr: boolean; rhythm: string }

/** Grundlage eines Debriefings: Szenario oder freie Übung */
export interface DebriefData {
  title: string;
  /** Szenario-Kennung (leer bei freier Übung) */
  scId: string;
  startedAt: number;
  endedAt: number | null;
  phases: { no: number; name: string; at: number; end: number | null; via: string }[];
  checks: { phase: string; text: string; at: number | null; auto: boolean }[];
  /** Ereignisse im Zeitraum, aufsteigend */
  events: FeedItem[];
  vitals: VitalSample[];
  /** medizinisches Hauptproblem (Hintergrund des Szenarios) */
  problem: string;
  goalsMed: string[];
  goalsCrm: string[];
}

/** Notizen und abgehakte Punkte des Instruktors zu einem Debriefing (je Szenariodurchlauf) */
export interface DebriefNotes {
  /** Debriefing-Kennung: Beginn des Szenarios */
  key: string;
  ticks: Record<string, boolean>;
  text: Record<string, string>;
  /** Debriefing-Uhr */
  clockAt: number | null;
  clockAcc: number;
}
export const emptyNotes = (key: string): DebriefNotes => ({ key, ticks: {}, text: {}, clockAt: null, clockAcc: 0 });

export function loadNotes(raw: string | null, key: string): DebriefNotes {
  try {
    const o = JSON.parse(raw ?? 'null') as Partial<DebriefNotes> | null;
    if (!o || o.key !== key) return emptyNotes(key);
    const ticks: Record<string, boolean> = {};
    const text: Record<string, string> = {};
    for (const [k, v] of Object.entries(o.ticks ?? {})) if (typeof v === 'boolean' && k.length <= 40) ticks[k] = v;
    for (const [k, v] of Object.entries(o.text ?? {})) if (typeof v === 'string' && k.length <= 40) text[k] = v.slice(0, 4000);
    const clockAt = typeof o.clockAt === 'number' && Number.isFinite(o.clockAt) ? o.clockAt : null;
    const clockAcc = typeof o.clockAcc === 'number' && Number.isFinite(o.clockAcc) && o.clockAcc >= 0 ? o.clockAcc : 0;
    return { key, ticks, text, clockAt, clockAcc };
  } catch { return emptyNotes(key); }
}

/** Daten aus einem Szenariodurchlauf */
export function fromRun(run: ScenarioRun, events: readonly FeedItem[], vitals: readonly VitalSample[], now: number): DebriefData {
  const sc = run.sc;
  const st = run.st;
  const end = st.endedAt;
  const visits = st.path.filter((p) => p.phase !== 'end');
  const phases = visits.map((v, i) => {
    const ph = sc.phases.find((x) => x.id === v.phase);
    const next = st.path[st.path.indexOf(v) + 1];
    return { no: ph ? sc.phases.indexOf(ph) + 1 : 0, name: ph?.name ?? v.phase, at: v.at, end: next?.at ?? end, via: i ? v.via : 'Start' };
  });
  const seen = new Set(visits.map((v) => v.phase));
  const checks: DebriefData['checks'] = [];
  for (const ph of sc.phases) {
    if (!seen.has(ph.id)) continue;
    ph.checks.forEach((c, i) => {
      if (!run.expects(c)) return; // Kompetenz nicht im Team: nicht erwartet
      const d = st.checks[`${ph.id}#${i}`];
      checks.push({ phase: ph.name, text: c.text, at: d?.at ?? null, auto: !!d?.auto });
    });
  }
  const to = end ?? now;
  return {
    title: sc.name, scId: sc.id, startedAt: st.startedAt, endedAt: end,
    phases, checks,
    events: events.filter((e) => e.at >= st.startedAt - 2000 && e.at <= to + 2000).slice().sort((a, b) => a.at - b.at),
    vitals: vitals.filter((v) => v.t >= st.startedAt - 1000 && v.t <= to + 1000),
    problem: sc.info, goalsMed: sc.goals, goalsCrm: sc.goalsCrm ?? [],
  };
}

/** Daten einer freien Übung (ohne Szenario): Verlauf seit Beginn (startedAt, sonst erstes Ereignis), Vitalverlauf ab dann */
export function fromExercise(events: readonly FeedItem[], startedAt: number | null, now: number, vitals: readonly VitalSample[] = []): DebriefData | null {
  const list = events.filter((e) => (startedAt === null || e.at >= startedAt - 2000) && e.at <= now + 2000).slice().sort((a, b) => a.at - b.at);
  if (!list.length) return null;
  const from = startedAt ?? list[0].at;
  return {
    title: 'Freie Übung', scId: '', startedAt: from, endedAt: null, phases: [], checks: [],
    events: list, vitals: vitals.filter((v) => v.t >= from - 1000 && v.t <= now + 1000), problem: '', goalsMed: [], goalsCrm: [],
  };
}

export const durationMs = (d: DebriefData, now: number) => Math.max(0, (d.endedAt ?? now) - d.startedAt);

/** Kennzahlen für die Analyse: was das Gerät und der Ablauf objektiv zeigen */
export interface Fact { label: string; value: string; hint?: string }
export function facts(d: DebriefData, now: number): Fact[] {
  const rel = (at: number) => mmss(Math.max(0, at - d.startedAt));
  const first = (f: (e: FeedItem) => boolean) => d.events.find(f);
  const count = (f: (e: FeedItem) => boolean) => d.events.filter(f).length;
  const out: Fact[] = [{ label: 'Dauer', value: mmss(durationMs(d, now)) }];
  if (d.checks.length) {
    const done = d.checks.filter((c) => c.at !== null).length;
    out.push({ label: 'Maßnahmen', value: `${done}/${d.checks.length}`, hint: 'erwartete erledigt' });
  }
  const shocks = count((e) => e.type === 'defi.shock');
  const sh = first((e) => e.type === 'defi.shock');
  if (shocks) out.push({ label: 'Schocks', value: String(shocks), hint: sh ? `erster bei ${rel(sh.at)}` : undefined });
  const an = count((e) => e.type === 'aed.analysisStart');
  if (an) out.push({ label: 'Analysen', value: String(an) });
  const nibd = count((e) => e.type === 'nibd.start');
  if (nibd) out.push({ label: 'NIBD', value: `${nibd}×`, hint: `erste bei ${rel(first((e) => e.type === 'nibd.start')!.at)}` });
  const rekg = first((e) => e.type === 'rekg.start');
  if (rekg) out.push({ label: '12-Kanal-EKG', value: rel(rekg.at) });
  const na = first(isDoctorCall);
  if (na) out.push({ label: 'Notarzt alarmiert', value: rel(na.at) });
  const meds = d.events.filter((e) => e.type === 'device.event' && e.k);
  if (meds.length) out.push({ label: 'Ereignis-Taste', value: String(meds.length), hint: [...new Set(meds.map((e) => e.k))].join(', ') });
  const marks = count((e) => e.level === 'marker');
  if (marks) out.push({ label: 'Marker', value: String(marks) });
  const alarms = count((e) => e.level === 'alarm');
  if (alarms) out.push({ label: 'Alarme', value: String(alarms) });
  if (d.vitals.length >= 2) {
    const sp = d.vitals.filter((v) => v.pulse);
    if (sp.length) {
      const min = Math.min(...sp.map((v) => v.spo2));
      out.push({ label: 'SpO₂ min.', value: `${min} %`, hint: `unter 90 %: ${mmss(timeBelow(d.vitals, (v) => v.pulse && v.spo2 < 90))}` });
    }
    const noFlow = noFlowMs(d.vitals);
    const arrest = timeBelow(d.vitals, (v) => !v.pulse);
    if (arrest > 0) out.push({ label: 'Ohne Puls', value: mmss(arrest), hint: `davon ohne HLW: ${mmss(noFlow)} (${Math.round((noFlow / arrest) * 100)} %)` });
  }
  return out;
}
/** Zeit, in der eine Bedingung galt (Abtastwerte als Stufen) */
export function timeBelow(v: readonly VitalSample[], f: (s: VitalSample) => boolean): number {
  let ms = 0;
  for (let i = 0; i < v.length - 1; i++) if (f(v[i])) ms += Math.max(0, Math.min(v[i + 1].t - v[i].t, 30_000));
  return ms;
}
/** Zeit ohne Puls und ohne Thoraxkompressionen („No-Flow“) */
export const noFlowMs = (v: readonly VitalSample[]) => timeBelow(v, (s) => !s.pulse && !s.cpr);

/** Zeitachse für Analyse und Teilnehmeransicht: Phasen, erledigte Maßnahmen, relevante Ereignisse, Marker */
export interface Moment { at: number; rel: string; kind: 'phase' | 'check' | 'therapy' | 'alarm' | 'marker' | 'instr' | 'info'; text: string }
export function timeline(d: DebriefData, opts: { instr?: boolean; info?: boolean } = {}): Moment[] {
  const rel = (at: number) => mmss(Math.max(0, at - d.startedAt));
  const out: Moment[] = [];
  for (const p of d.phases) out.push({ at: p.at, rel: rel(p.at), kind: 'phase', text: p.no ? `Phase ${p.no}: ${p.name}${p.via !== 'Start' && !p.name.toLowerCase().includes(p.via.toLowerCase()) ? ` (${p.via})` : ''}` : p.name });
  for (const c of d.checks) if (c.at !== null) out.push({ at: c.at, rel: rel(c.at), kind: 'check', text: `${c.text}${c.auto ? ' · am Gerät erkannt' : ''}` });
  for (const e of d.events) {
    // Phasenwechsel stehen schon oben; Instruktor-Eingriffe nur auf Wunsch
    if (e.level === 'instr' && (!opts.instr || e.text.startsWith('Szenario: Phase'))) continue;
    if (e.level === 'info' && !opts.info) continue;
    out.push({ at: e.at, rel: rel(e.at), kind: e.level === 'marker' ? 'marker' : e.level, text: e.text });
  }
  const order: Record<Moment['kind'], number> = { phase: 0, instr: 1, info: 2, alarm: 3, therapy: 4, check: 5, marker: 6 };
  return out.sort((a, b) => a.at - b.at || order[a.kind] - order[b.kind]);
}

/**
 * Gesprächsthemen fürs Debriefing: höchstens drei, aus dem tatsächlichen Verlauf abgeleitet und nach Gewicht geordnet.
 * Zuerst, was verbesserbar war (Marker „verbesserbar“ des Instruktors, Reanimationsqualität nach ERC 2021, ausgelassene
 * erwartete Maßnahmen, Hypoxie, Hypotonie), dazu – wenn vorhanden – eines, das gut gelaufen ist (Plus/Delta).
 * Jedes Thema mit Beleg (Zeiten, Werte) und einer offenen Einstiegsfrage.
 */
export interface Topic { tone: 'neg' | 'pos'; title: string; why: string; ask: string }
const SHOCKABLE = (s: VitalSample) => s.rhythm === 'VF' || (s.rhythm === 'VT' && !s.pulse);
const ARREST = (s: VitalSample) => !s.pulse || s.rhythm === 'VF' || s.rhythm === 'ASY';
const NEG_ASK: Record<string, string> = {
  'HLW-Pause zu lang': 'Was hat zu der Pause geführt – und wie halten wir Unterbrechungen unter 10 Sekunden (Laden während der Kompression)?',
  'Unklare Kommunikation': 'Wie wurden Aufgaben verteilt und Anordnungen bestätigt? Was hätte geholfen (Ansprache mit Namen, Closed Loop)?',
  Nachbesprechen: 'Was ging euch in diesem Moment durch den Kopf?',
};
export function topics(d: DebriefData, now: number): Topic[] {
  const rel = (at: number) => mmss(Math.max(0, at - d.startedAt));
  const v = d.vitals;
  const neg: (Topic & { w: number })[] = [];
  const pos: (Topic & { w: number })[] = [];
  // 1) Beobachtungen des Instruktors (Marker „verbesserbar“ / „gut gelaufen“) – wiegen am meisten
  const marks = d.events.filter((e) => e.level === 'marker');
  const byText = new Map<string, number[]>();
  for (const e of marks) {
    const t = e.text.replace(/^Marker \d+: /, '');
    if (markerTone(e.text)) byText.set(t, [...(byText.get(t) ?? []), e.at]);
  }
  for (const [t, ats] of byText) {
    const when = `Marker bei ${ats.slice(0, 3).map(rel).join(', ')}${ats.length > 3 ? ' …' : ''}`;
    if (markerTone(t) === 'neg') neg.push({ tone: 'neg', title: t, why: when, ask: NEG_ASK[t] ?? 'Was ist hier passiert, und was würdet ihr beim nächsten Mal anders machen?', w: 100 + ats.length });
    else pos.push({ tone: 'pos', title: t, why: when, ask: 'Was genau hat hier gut funktioniert – und wie sichert ihr das fürs nächste Mal?', w: 60 + ats.length });
  }
  // 2) Reanimation: Beginn der HLW, No-Flow-Anteil, Zeit bis zum ersten Schock
  const arrestMs = timeBelow(v, ARREST);
  if (arrestMs >= 20_000) {
    const onset = v.find(ARREST)!;
    const firstCpr = v.find((s) => s.t >= onset.t && s.cpr);
    const delay = (firstCpr?.t ?? v[v.length - 1].t) - onset.t;
    const noFlow = timeBelow(v, (s) => ARREST(s) && !s.cpr);
    const share = noFlow / arrestMs;
    if (!firstCpr) neg.push({ tone: 'neg', title: 'Keine Thoraxkompressionen', why: `Kreislaufstillstand ab ${rel(onset.t)}, ${mmss(arrestMs)} ohne Kompressionen`, ask: 'Woran habt ihr den Kreislaufstillstand erkannt – und was hat den Beginn der HLW verhindert?', w: 98 });
    else if (delay >= 30_000) neg.push({ tone: 'neg', title: 'Später Beginn der HLW', why: `Kreislaufstillstand ab ${rel(onset.t)}, Kompressionen erst ab ${rel(firstCpr.t)} (${mmss(delay)})`, ask: 'Was hat zwischen Erkennen und erster Kompression Zeit gekostet?', w: 92 });
    const later = noFlow - (firstCpr ? Math.max(0, delay) : noFlow);
    if (firstCpr && (later >= 20_000 || (share > 0.2 && later > 0))) {
      neg.push({ tone: 'neg', title: 'Unterbrechungen der Kompressionen', why: `nach HLW-Beginn ${mmss(later)} ohne Kompressionen · Kompressionsanteil ${Math.round((1 - share) * 100)} % (Ziel > 80 %)`, ask: 'Wann und warum wurden die Kompressionen unterbrochen – und wie lassen sich die Pausen kürzer halten?', w: 90 });
    } else if (firstCpr && delay < 30_000 && arrestMs >= 60_000 && share <= 0.1) {
      pos.push({ tone: 'pos', title: 'Hochwertige Thoraxkompressionen', why: `Kompressionsanteil ${Math.round((1 - share) * 100)} %, Beginn nach ${mmss(Math.max(0, delay))}`, ask: 'Wie habt ihr Wechsel und Pausen organisiert, damit die Kompressionen kaum unterbrochen wurden?', w: 50 });
    }
    const sOn = v.find(SHOCKABLE);
    if (sOn) {
      const shock = d.events.find((e) => e.type === 'defi.shock' && e.at >= sOn.t - 2000);
      const shockableMs = timeBelow(v, SHOCKABLE);
      if (!shock && shockableMs >= 60_000) neg.push({ tone: 'neg', title: 'Kein Schock bei schockbarem Rhythmus', why: `${sOn.rhythm === 'VF' ? 'Kammerflimmern' : 'pulslose VT'} ab ${rel(sOn.t)}, ${mmss(shockableMs)} ohne Defibrillation`, ask: 'Wie habt ihr den Rhythmus beurteilt – und was hat die Defibrillation verzögert?', w: 97 });
      else if (shock && shock.at - sOn.t > 120_000) neg.push({ tone: 'neg', title: 'Zeit bis zum ersten Schock', why: `schockbarer Rhythmus ab ${rel(sOn.t)}, erster Schock bei ${rel(shock.at)} (${mmss(shock.at - sOn.t)})`, ask: 'Welche Schritte lagen zwischen Erkennen und erstem Schock – was davon lässt sich parallel erledigen?', w: 88 });
      else if (shock && shock.at - sOn.t <= 60_000) pos.push({ tone: 'pos', title: 'Rasche Defibrillation', why: `erster Schock ${mmss(Math.max(0, shock.at - sOn.t))} nach Beginn des schockbaren Rhythmus`, ask: 'Was hat euch so schnell zum ersten Schock gebracht?', w: 55 });
    }
  }
  // 3) erwartete Maßnahmen, die nicht erledigt wurden
  const open = openChecks(d);
  if (open.length) {
    const first = open.slice(0, 2).map((c) => `${c.text} (${c.phase})`).join(' · ');
    neg.push({ tone: 'neg', title: open.length === 1 ? `Nicht erledigt: ${open[0].text}` : `${open.length} erwartete Maßnahmen nicht erledigt`, why: open.length === 1 ? `Phase „${open[0].phase}“` : `${first}${open.length > 2 ? ' …' : ''}`, ask: 'Woran hättet ihr hier gedacht, wenn ihr mehr Zeit gehabt hättet – und was hat das verhindert?', w: 70 + Math.min(open.length, 10) });
  } else if (d.checks.length >= 3) {
    pos.push({ tone: 'pos', title: 'Alle erwarteten Maßnahmen erledigt', why: `${d.checks.length} von ${d.checks.length}`, ask: 'Wie habt ihr den Überblick behalten und die Aufgaben verteilt?', w: 45 });
  }
  // 4) Oxygenierung und Kreislauf (nur mit Puls – sonst gelten die Werte nicht)
  const hypox = timeBelow(v, (s) => !ARREST(s) && s.spo2 < 90);
  if (hypox >= 60_000) {
    const min = Math.min(...v.filter((s) => !ARREST(s)).map((s) => s.spo2));
    neg.push({ tone: 'neg', title: 'Hypoxie', why: `SpO₂ unter 90 % für ${mmss(hypox)} (min. ${min} %)`, ask: 'Wann habt ihr die Hypoxie bemerkt, und welche Maßnahmen habt ihr in welcher Reihenfolge ergriffen?', w: 65 + Math.min(20, hypox / 30_000) });
  }
  const hypot = timeBelow(v, (s) => !ARREST(s) && s.sys < 90);
  if (hypot >= 120_000) {
    const min = Math.min(...v.filter((s) => !ARREST(s)).map((s) => s.sys));
    neg.push({ tone: 'neg', title: 'Hypotonie', why: `RR sys unter 90 mmHg für ${mmss(hypot)} (min. ${min} mmHg)`, ask: 'Welche Ursache habt ihr vermutet, und wie habt ihr den Kreislauf überwacht und gestützt?', w: 60 + Math.min(20, hypot / 60_000) });
  }
  // zwei Verbesserungen + eines, das gut lief; fehlt eines davon, füllt die andere Seite auf
  neg.sort((a, b) => b.w - a.w);
  pos.sort((a, b) => b.w - a.w);
  const out = [...neg.slice(0, pos.length ? 2 : 3), ...pos.slice(0, 1)];
  for (const x of [...neg.slice(out.filter((o) => o.tone === 'neg').length), ...pos.slice(1)]) if (out.length < 3) out.push(x);
  void now;
  return out.slice(0, 3).map(({ w: _w, ...t }) => t);
}

/** offene (nicht erledigte) Maßnahmen besuchter Phasen */
export const openChecks = (d: DebriefData) => d.checks.filter((c) => c.at === null);

/** Richtwert: Debriefing mindestens doppelt so lang wie das Szenario (mind. 10 min) */
export const debriefTargetMs = (d: DebriefData, now: number) => Math.max(10 * 60_000, Math.round((durationMs(d, now) * 2) / 60_000) * 60_000);

// ───────── Gesprächsstruktur ─────────
export interface Prompt { id: string; text: string; hint?: string }
export interface Step { id: string; title: string; sub: string; prompts: Prompt[]; note?: { id: string; label: string; placeholder: string } }

/** Ablauf des Debriefings – in Anlehnung an die Debriefing-Checkliste für Instruktor:innen im Rettungsdienst */
export const STEPS: Step[] = [
  {
    id: 'catch', title: 'Auffangen', sub: 'Teilnehmende aus der Rolle holen',
    prompts: [
      { id: 'thanks', text: 'Applaus und Danke an die aktiven Teilnehmenden' },
      { id: 'feel', text: 'Wie geht es euch? Wie war das Szenario für euch?', hint: 'zuerst die aktiven Teilnehmenden, dann das Plenum' },
      { id: 'real', text: 'Realistisch und relevant für euren Arbeitsalltag?' },
      { id: 'artificial', text: 'Gab es Probleme mit der Übungssituation?', hint: 'Simulator, Puppe, Ausrüstung, Figurant' },
      { id: 'rules', text: 'Rahmen erinnern: Was hier passiert, bleibt hier. Fehler sind erwünscht.' },
    ],
    note: { id: 'catch', label: 'Notizen', placeholder: 'Emotionen, Übungskünstlichkeit, Stimmung …' },
  },
  {
    id: 'problem', title: 'Hauptproblem', sub: 'Medizinisches Hauptproblem klären',
    prompts: [
      { id: 'what', text: 'Was war für euch das medizinische Hauptproblem?' },
      { id: 'all', text: 'Haben es alle so wahrgenommen?', hint: 'erst die Teilnehmenden, dann ggf. auflösen' },
      { id: 'facts', text: 'Ablauf gemeinsam rekonstruieren', hint: 'Phasen und Zeitachse den Teilnehmenden zeigen' },
    ],
    note: { id: 'problem', label: 'Wahrnehmung der Teilnehmenden', placeholder: 'Arbeitshypothese des Teams, Abweichungen …' },
  },
  {
    id: 'analysis', title: 'Analyse', sub: 'Positives und Verbesserbares, Ursachen suchen',
    prompts: [
      { id: 'good', text: 'Was lief gut – was würdet ihr wieder genauso machen?' },
      { id: 'better', text: 'Was würdet ihr beim nächsten Mal anders machen?' },
      { id: 'why', text: 'Warum? Zugrundeliegendes Problem / Ursache suchen', hint: 'nicht zu früh zur Lösung springen' },
      { id: 'solution', text: 'Realitätstaugliche Lösung für den Alltag finden', hint: 'Wer macht wann was? Was hindert im Einsatz?' },
      { id: 'crm', text: 'Bezug zu CRM-Leitsätzen herstellen' },
    ],
    note: { id: 'analysis', label: 'Analyse', placeholder: 'Beobachtungen, Ursachen, vereinbarte Lösungen …' },
  },
  {
    id: 'open', title: 'Offene Fragen', sub: 'Ungeklärtes aus Sicht aller',
    prompts: [
      { id: 'q', text: 'Gibt es noch offene Fragen – medizinisch oder zum Team?' },
    ],
    note: { id: 'open', label: 'Offene Fragen', placeholder: 'Fragen, Nachlesen, Algorithmen …' },
  },
  {
    id: 'home', title: 'Take-Home-Message', sub: 'Was nehmt ihr mit?',
    prompts: [
      { id: 'each', text: 'Alle Teilnehmenden nennen je eine Sache, die sie mitnehmen' },
      { id: 'close', text: 'Positiv abschließen' },
    ],
    note: { id: 'home', label: 'Take-Home-Messages', placeholder: 'eine Zeile je Teilnehmer:in …' },
  },
];

/** 3B-Fragetechnik: Beobachtung – Beurteilung – Befragung (Formulierungshilfen) */
export const THREE_B: { b: string; what: string; say: string }[] = [
  { b: 'Beobachtung', what: 'objektiv, ohne Wertung', say: '„Ich habe gesehen, dass …“ · „Ich habe gehört, dass …“' },
  { b: 'Beurteilung', what: 'warum es wichtig ist', say: '„Mir ist das wichtig, weil …“ · „In den Leitlinien steht …“' },
  { b: 'Befragung', what: 'ehrlich neugierig, offen', say: '„Wie habt ihr das erlebt?“ · „Was ging euch da durch den Kopf?“' },
];

/** CRM-Leitsätze nach Rall & Gaba (©2005–2016) in Miller's Anesthesia, 8. Auflage (InPASS) – im Wortlaut */
export const CRM: string[] = [
  'Kenne Deine Arbeitsumgebung.',
  'Antizipiere und plane voraus.',
  'Fordere Hilfe an – lieber früh als spät.',
  'Übernimm die Führungsrolle oder sei ein gutes Teammitglied mit Beharrlichkeit.',
  'Verteile die Arbeitsbelastung. (10-für-10-Prinzip)',
  'Mobilisiere alle verfügbaren Ressourcen. (Personen und Technik)',
  'Kommuniziere sicher und effektiv – sag, was Dich bewegt.',
  'Beachte und verwende alle vorhandenen Informationen.',
  'Verhindere und erkenne Fixierungsfehler.',
  'Habe Zweifel und überprüfe genau. (Double check! Nie etwas annehmen!)',
  'Verwende Merkhilfen und schlage nach.',
  'Re-evaluiere die Situation immer wieder. (10-für-10-Prinzip)',
  'Achte auf gute Teamarbeit – andere unterstützen und sich koordinieren.',
  'Lenke Deine Aufmerksamkeit bewusst.',
  'Setze Prioritäten dynamisch.',
];
/** Stichworte je Leitsatz: CRM-Lernziele eines Szenarios („Fixierungsfehler vermeiden“) heben den Leitsatz hervor */
const CRM_KEYS: string[][] = [
  ['arbeitsumgebung', 'umgebung kennen'], ['antizip', 'vorausplan', 'plane voraus', 'planung', 'planen'], ['hilfeanf', 'hilfsanf', 'hilfe anf', 'hilfe früh', 'nachforder'],
  ['führung', 'teammitglied', 'leadership'], ['arbeitsbelastung', 'aufgabenverteilung', 'aufgaben zuweisen', 'arbeit verteilen', 'rollen'], ['ressourc'],
  ['kommuni', 'closed loop', 'rückfrage'], ['information', 'anamnese'], ['fixier'], ['double check', 'zweifel', 'überprüf', 'messfehler', 'durch messung'],
  ['merkhilfe', 'schlage nach', 'checkliste'], ['re-evalu', 'reevalu', 'lageaktualisierung', '10-für-10'], ['teamarbeit', 'koordin'],
  ['aufmerksamkeit', 'lagebewusst'], ['priori'],
];
/** Indizes der Leitsätze, die zu den CRM-Lernzielen passen */
export function crmFocus(goals: readonly string[]): Set<number> {
  const g = goals.map((x) => x.toLowerCase());
  return new Set(CRM_KEYS.flatMap((keys, i) => (g.some((x) => keys.some((k) => x.includes(k))) ? [i] : [])));
}

/** Beobachtungsaufgaben für das Plenum (vor dem Szenario verteilen, im Debriefing abfragen) */
export const OBSERVERS: { id: string; role: string; task: string; look: string[]; say: string }[] = [
  {
    id: 'lead', role: 'Regie', task: 'Rollenverteilung im Team',
    look: ['Wer hat die Führung übernommen?', 'Waren die anderen gute Teammitglieder?', 'Wurden Unsicherheiten ausgesprochen und Handlungen überprüft?'],
    say: '„Die Führung hat für mich … übernommen.“ · „Noch klarer wäre das Team für mich gewesen, wenn …“',
  },
  {
    id: 'good', role: 'Gute Fee', task: 'Was besonders gut gelungen ist',
    look: ['Stärken', 'strukturiertes Arbeiten', 'gute Ideen', 'wertschätzender Umgang'],
    say: '„Das solltet ihr unbedingt beibehalten, weil …“ · „Besonders gut hat mir … gefallen.“',
  },
  {
    id: 'talk', role: 'Papagei', task: 'Kommunikation im Team (CRM)',
    look: ['Closed Loop', 'früh Hilfe angefordert', 'Merkhilfen verwendet', 'vorausschauend, Prioritäten angepasst'],
    say: '„Besonders gelungen fand ich …“ · „Noch übersichtlicher wäre es, wenn …“',
  },
];
