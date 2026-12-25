/**
 * Debriefing nach einem Szenario: Daten (Phasen, Maßnahmen, Ereignisse, Vitalverlauf) für die Analyse aufbereiten und
 * die Gesprächsstruktur (Auffangen → Hauptproblem → Analyse → offene Fragen → Take-Home-Message) bereitstellen.
 * Reine Funktionen ohne DOM – testbar.
 */
import type { FeedItem } from './instructorModel';
import { isDoctorCall, markerTone, markParts, mmss, TONE_LABEL } from './instructorModel';
import type { Observation } from './observerModel';
import { OBS_LABEL, roleInfo } from '@resqsim/web-shared/observers';
import { cprTiming, SOURCE_LABEL } from './cprTiming';
import { ageYears, hypotensionSys, type ScenarioRun } from './scenarioModel';

/** Vitalwerte im Abstand weniger Sekunden während des Szenarios (Patientenzustand der Simulation) */
export interface VitalSample { t: number; hr: number; sys: number; dia: number; spo2: number; etco2: number; rr: number; pulse: boolean; cpr: boolean; rhythm: string }

/** Expected measure: `at` null = not ticked; `state` unseen = nobody answered for it (never a point of criticism).
 *  Data of older versions have no state: not ticked = not observed. */
export interface DebriefCheck { phase: string; text: string; at: number | null; auto: boolean; state?: 'done' | 'missed' | 'unseen' }
export const checkState = (c: DebriefCheck) => c.state ?? (c.at !== null ? 'done' : 'unseen');
/** Grundlage eines Debriefings: Szenario oder freie Übung */
export interface DebriefData {
  title: string;
  /** Szenario-Kennung (leer bei freier Übung) */
  scId: string;
  startedAt: number;
  endedAt: number | null;
  phases: { no: number; name: string; at: number; end: number | null; via: string }[];
  checks: DebriefCheck[];
  /** Ereignisse im Zeitraum, aufsteigend */
  events: FeedItem[];
  vitals: VitalSample[];
  /** medizinisches Hauptproblem (Hintergrund des Szenarios) */
  problem: string;
  goalsMed: string[];
  goalsCrm: string[];
  /** Alter des Patienten in Jahren (Alarmkarte), für altersabhängige Grenzwerte; fehlt bei freier Übung */
  ageY?: number | null;
  /** notes of the observers (phones) – only for the instructor: never in `events`, participants' view, topics, scenes, PDF */
  obs?: Observation[];
  /** CPR clock of the observers discarded: the instructor's switch counts */
  clockOff?: boolean;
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
      checks.push({ phase: ph.name, text: c.text, at: d?.at ?? null, auto: !!d?.auto, state: run.stateOf({ phase: ph.id, i, c }) });
    });
  }
  const to = end ?? now;
  return {
    title: sc.name, scId: sc.id, startedAt: st.startedAt, endedAt: end,
    phases, checks,
    events: events.filter((e) => e.at >= st.startedAt - 2000 && e.at <= to + 2000).slice().sort((a, b) => a.at - b.at),
    vitals: vitals.filter((v) => v.t >= st.startedAt - 1000 && v.t <= to + 1000),
    problem: sc.info, goalsMed: sc.goals, goalsCrm: sc.goalsCrm ?? [], ageY: ageYears(sc.dispatch?.patient),
  };
}

/** Daten einer freien Übung (ohne Szenario): Verlauf seit Beginn (startedAt, sonst erstes Ereignis), Vitalverlauf ab dann */
export function fromExercise(events: readonly FeedItem[], startedAt: number | null, now: number, vitals: readonly VitalSample[] = []): DebriefData | null {
  const list = events.filter((e) => (startedAt === null || e.at >= startedAt - 2000) && e.at <= now + 2000).slice().sort((a, b) => a.at - b.at);
  if (!list.length && startedAt === null) return null; // started but nothing happened yet: data with the duration only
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
    const n = (s: string) => d.checks.filter((c) => checkState(c) === s).length;
    out.push({ label: 'Maßnahmen', value: `${n('done')}/${d.checks.length}`, hint: n('unseen') ? `${n('unseen')} nicht beobachtet` : 'erwartete erledigt' });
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
    const arrest = timeBelow(d.vitals, (v) => !v.pulse);
    if (arrest > 0) out.push({ label: 'Ohne Puls', value: mmss(arrest), });
    const c = cprTiming(d);
    if (c) {
      const src = SOURCE_LABEL[c.source];
      out.push({ label: 'HLW begonnen', value: c.firstAt === null ? 'keine HLW' : `nach ${mmss(c.delayMs)}`, hint: src });
      if (c.firstAt !== null) out.push({ label: 'HLW-Pausen', value: c.pauses.length ? String(c.pauses.length) : 'keine', hint: `${c.pauses.length ? `längste ${mmss(c.longestMs)} · ` : ''}${src}` },
        { label: 'HLW-Anteil', value: `${Math.round(c.share * 100)} %`, hint: `Ziel > 80 % · ${src}` });
    }
  }
  return out;
}
/** Zeit, in der eine Bedingung galt (Abtastwerte als Stufen) */
export function timeBelow(v: readonly VitalSample[], f: (s: VitalSample) => boolean): number {
  let ms = 0;
  for (let i = 0; i < v.length - 1; i++) if (f(v[i])) ms += Math.max(0, Math.min(v[i + 1].t - v[i].t, 30_000));
  return ms;
}

/** Notes without the taps of the CPR clock */
export const notesOf = (obs: readonly Observation[] = []) => obs.filter((o) => o.kind !== 'on' && o.kind !== 'off');
export const obsText = (o: Observation) => `${OBS_LABEL[o.kind]}${o.text ? `: ${o.text}` : ''}`;

/** Zeitachse für Analyse und Teilnehmeransicht: Phasen, erledigte Maßnahmen, relevante Ereignisse, Marker */
export interface Moment { at: number; rel: string; kind: 'phase' | 'check' | 'therapy' | 'alarm' | 'marker' | 'instr' | 'info' | 'obs'; text: string; /** Ereignisart (nur Ereignisse) */ type?: string }
export function timeline(d: DebriefData, opts: { instr?: boolean; info?: boolean; obs?: boolean } = {}): Moment[] {
  const rel = (at: number) => mmss(Math.max(0, at - d.startedAt));
  const out: Moment[] = [];
  for (const p of d.phases) out.push({ at: p.at, rel: rel(p.at), kind: 'phase', text: p.no ? `Phase ${p.no}: ${p.name}${p.via !== 'Start' && !p.name.toLowerCase().includes(p.via.toLowerCase()) ? ` (${p.via})` : ''}` : p.name });
  for (const c of d.checks) if (c.at !== null) out.push({ at: c.at, rel: rel(c.at), kind: 'check', text: `${c.text}${c.auto ? ' · am Monitor erkannt' : ''}` });
  for (const e of d.events) {
    // Phasenwechsel stehen schon oben; Instruktor-Eingriffe nur auf Wunsch
    if (e.level === 'instr' && (!opts.instr || e.text.startsWith('Szenario: Phase'))) continue;
    if (e.level === 'info' && !opts.info) continue;
    out.push({ at: e.at, rel: rel(e.at), kind: e.level === 'marker' ? 'marker' : e.level, text: e.text, type: e.type });
  }
  if (opts.obs) for (const o of notesOf(d.obs)) out.push({ at: o.at, rel: rel(o.at), kind: 'obs', text: `${roleInfo(o.role).role} · ${obsText(o)}` });
  const order: Record<Moment['kind'], number> = { phase: 0, instr: 1, info: 2, alarm: 3, therapy: 4, check: 5, marker: 6, obs: 7 };
  return out.sort((a, b) => a.at - b.at || order[a.kind] - order[b.kind]);
}

/**
 * Gesprächsthemen fürs Debriefing: höchstens drei, aus dem tatsächlichen Verlauf abgeleitet und nach Gewicht geordnet.
 * Zuerst, was verbesserbar war (Marker „verbesserbar“ des Instruktors, Reanimationsqualität nach ERC 2021, ausgelassene
 * erwartete Maßnahmen, Hypoxie, Hypotonie), dazu – wenn vorhanden – eines, das gut gelaufen ist (Plus/Delta).
 * Jedes Thema in 3B-Form (Beobachtung mit Zeiten/Werten, Beurteilung, Befragung) mit möglicher Take-Home-Message;
 * Formulierungen wechseln je Durchlauf.
 */
export interface Topic {
  tone: 'neg' | 'pos';
  /** kurz: worum es geht */
  title: string;
  /** Beobachtung (3B): was zu sehen war – mit Zeiten und Werten */
  see: string;
  /** Beurteilung (3B): warum es wichtig ist */
  judge: string;
  /** Befragung (3B): offene Einstiegsfrage */
  ask: string;
  /** mögliche Take-Home-Message */
  take: string;
}
type Cand = Topic & { w: number; cat: string };
export const SHOCKABLE = (s: VitalSample) => s.rhythm === 'VF' || (s.rhythm === 'VT' && !s.pulse);
export const ARREST = (s: VitalSample) => !s.pulse || s.rhythm === 'VF' || s.rhythm === 'ASY';

/** reproduzierbarer Zufall je Durchlauf: dasselbe Debriefing bleibt stabil, ein neuer Durchlauf klingt anders */
function seeded(key: string) {
  let x = 2166136261;
  for (let i = 0; i < key.length; i++) x = Math.imul(x ^ key.charCodeAt(i), 16777619);
  return <T,>(arr: readonly T[], salt = ''): T => {
    let y = x;
    for (let i = 0; i < salt.length; i++) y = Math.imul(y ^ salt.charCodeAt(i), 16777619);
    y ^= y >>> 15; y = Math.imul(y, 2246822507); y ^= y >>> 13;
    return arr[(y >>> 0) % arr.length];
  };
}

/**
 * Themenbereiche erwarteter Maßnahmen: woran man sie erkennt, wie wichtig sie sind, warum sie zählen (Beurteilung),
 * Einstiegsfragen und eine mögliche Take-Home-Message. Reihenfolge = Vorrang beim Zuordnen.
 */
const CATS: { id: string; re: RegExp; w: number; label: string; judge: string[]; ask: string[]; take: string; good: string }[] = [
  { id: 'cpr', re: /hlw|kompression|thoraxkompr/i, w: 95, label: 'Thoraxkompressionen',
    judge: ['Ohne Kompressionen fließt kein Blut zu Gehirn und Herz – jede Minute ohne HLW senkt die Überlebenschance deutlich (ERC 2021).', 'Die Kompressionen sind die Maßnahme mit dem größten Einfluss auf das Überleben; Unterbrechungen kurz halten (< 10 s).'],
    ask: ['Was hat den Beginn bzw. die Fortsetzung der Kompressionen verzögert?', 'Wer war für die Kompressionen zuständig – und wann war das allen klar?'],
    take: 'Stillstand erkannt → sofort drücken; Unterbrechungen unter 10 s, Wechsel alle 2 min.', good: 'Kompressionen' },
  { id: 'shock', re: /\baed\b|schock|rhythmusanalyse|defi|pads/i, w: 92, label: 'Defibrillation',
    judge: ['Bei schockbarem Rhythmus entscheidet die Zeit bis zum ersten Schock – früh geklebte Pads sparen sie.', 'Die Rhythmusanalyse gibt den Takt der Reanimation vor; Verzögerungen kosten Perfusion und Schockerfolg.'],
    ask: ['Wann habt ihr an die Pads gedacht – und was kam dazwischen?', 'Wie habt ihr Analyse und Schock im Team angekündigt und abgesichert?'],
    take: 'Pads kleben, sobald ein Stillstand droht; Analyse und Schock ohne Verzögerung, HLW sofort weiter.', good: 'Defibrillation' },
  { id: 'recog', re: /puls.*kontroll|bewusstsein|atmung.*(kontroll|geprüft)|kreislaufstillstand erkannt|ansprech/i, w: 86, label: 'Erkennen und Beurteilen',
    judge: ['Das Erkennen (keine normale Atmung, kein Puls in ≤ 10 s) ist der Startpunkt für alles Weitere.', 'Eine strukturierte Erstbeurteilung verhindert, dass Wichtiges übersehen wird.'],
    ask: ['Woran habt ihr festgemacht, wie es dem Patienten geht?', 'Was habt ihr in den ersten Sekunden am Patienten wahrgenommen?'],
    take: 'Erst beurteilen (ABCDE), dann handeln – und nach jeder Maßnahme neu beurteilen.', good: 'Beurteilung' },
  { id: 'diag', re: /arbeitshypothese|abgewogen|verdacht|erkannt|auskultation|beurteilt/i, w: 84, label: 'Erkennen und Arbeitshypothese',
    judge: ['Eine früh ausgesprochene Arbeitshypothese gibt dem Team die Richtung – und lässt sich mit jedem Befund bewusst überprüfen (Fixierungsfehler vermeiden).', 'Wer das Leitsymptom richtig einordnet, wählt die passende Therapie und erkennt die Bedrohung rechtzeitig.'],
    ask: ['Was war eure Arbeitshypothese – und wann habt ihr sie im Team ausgesprochen?', 'Welche Befunde haben euch geleitet, und welche hättet ihr noch gebraucht?'],
    take: 'Arbeitshypothese laut aussprechen und mit jedem neuen Befund überprüfen.', good: 'Einschätzung' },
  { id: 'airway', re: /atemweg|absaug|fremdkörper|beutel|beatmung|\bsga\b|larynx|maske/i, w: 88, label: 'Atemweg und Beatmung',
    judge: ['Ohne freien Atemweg und ausreichende Beatmung bleibt jede weitere Maßnahme wirkungslos – A vor B vor C.', 'Bei hypoxischer Ursache ist die Oxygenierung die eigentliche Therapie.'],
    ask: ['Wie habt ihr den Atemweg beurteilt – und was hat euch an einer Sicherung gehindert?', 'Wer hat sich um Atemweg und Beatmung gekümmert, und wie habt ihr das abgesprochen?'],
    take: 'Atemweg frei? Beatmung mit O₂ ausreichend? – vor allem anderen prüfen.', good: 'Atemwegsmanagement' },
  { id: 'help', re: /notarzt|nachgefordert|nachforder|hilfe anf/i, w: 82, label: 'Nachforderung',
    judge: ['Früh nachfordern verkürzt die Zeit bis zur erweiterten Versorgung – lieber früh als spät (CRM-Leitsatz 3).', 'Was über die eigene Kompetenz hinausgeht, braucht rechtzeitig Unterstützung.'],
    ask: ['Wann war euch klar, dass ihr Unterstützung braucht – und was hat die Nachforderung verzögert?', 'Wer entscheidet bei euch über eine Nachforderung, und wann?'],
    take: 'Nachforderungskriterium erkannt → sofort nachfordern, nicht erst nach der nächsten Maßnahme.', good: 'Nachforderung' },
  { id: 'ecg12', re: /12-kanal|stemi/i, w: 78, label: '12-Kanal-EKG',
    judge: ['Beim ACS soll das 12-Kanal-EKG innerhalb von 10 min abgeleitet und übermittelt sein – es bestimmt das Zielkrankenhaus.', 'Ohne 12-Kanal-EKG bleibt ein Infarkt oft unerkannt; die Übermittlung spart Zeit bis zur Katheterintervention.'],
    ask: ['Wann habt ihr an das 12-Kanal-EKG gedacht?', 'Wie passt das 12-Kanal-EKG in euren Ablauf beim Brustschmerz?'],
    take: 'Brustschmerz → 12-Kanal-EKG in 10 min ableiten und übermitteln.', good: '12-Kanal-EKG' },
  { id: 'meds', re: /zugang|i\.v\.|i\.o\.|adrenalin|amiodaron|medikament|glukose|volumen|infusion|ass\b|nitro/i, w: 70, label: 'Zugang und Medikamente',
    judge: ['Medikamente im Rahmen der Kompetenz (AML) rechtzeitig vorbereiten – ohne die Basismaßnahmen zu unterbrechen.', 'Die richtige Dosis zur richtigen Zeit braucht Vorbereitung und ein Double check.'],
    ask: ['Wie habt ihr Zugang und Medikamente vorbereitet und verteilt?', 'Was hat die Medikamentengabe verzögert – und wer hat die Dosis gegengecheckt?'],
    take: 'Zugang und Medikamente parallel vorbereiten, Dosis laut ansagen und bestätigen (Closed Loop).', good: 'Medikamentengabe' },
  { id: 'oxy', re: /sauerstoff|(?<!sp)o₂|(?<!sp)o2\b/i, w: 74, label: 'Sauerstoff',
    judge: ['Sauerstoff nach Ziel-SpO₂ dosieren (94–98 %, bei COPD 88–92 %) – zu wenig wie zu viel schadet.'],
    ask: ['Woran habt ihr festgemacht, ob und wie viel Sauerstoff nötig ist?'],
    take: 'O₂ nach Ziel-SpO₂ titrieren und die Wirkung kontrollieren.', good: 'Sauerstoffgabe' },
  { id: 'bz', re: /blutzucker|\bbz\b/i, w: 66, label: 'Blutzucker',
    judge: ['Eine Hypoglykämie ist eine häufige und leicht behebbare Ursache von Bewusstseinsstörungen.'],
    ask: ['Wann gehört der Blutzucker für euch in die Erstuntersuchung?'],
    take: 'Bewusstseinsstörung → Blutzucker immer messen.', good: 'Blutzucker' },
  { id: 'monitor', re: /spo₂|spo2|nibd|blutdruck|ekg-kabel|monitor|etco₂|kapnograf/i, w: 60, label: 'Monitoring',
    judge: ['Ohne Basismonitoring fehlen die Werte für Einschätzung, Verlauf und Übergabe.', 'Messwerte zeigen, ob eine Maßnahme wirkt – nur gemessen lässt sich nachsteuern.'],
    ask: ['In welcher Reihenfolge habt ihr das Monitoring angelegt – und was war euch dabei wichtiger?', 'Welche Werte hättet ihr gebraucht, um sicherer zu entscheiden?'],
    take: 'Basismonitoring früh und vollständig (EKG, SpO₂, NIBD) – und die Werte laut ansagen.', good: 'Monitoring' },
  { id: 'position', re: /lagerung|oberkörper|schocklage|seitenlage|immobil|vakuum|schaufel|becken/i, w: 56, label: 'Lagerung',
    judge: ['Die richtige Lagerung entlastet Herz und Atmung oder schützt vor Folgeschäden – eine einfache, wirksame Maßnahme.'],
    ask: ['Welche Lagerung war für diesen Patienten sinnvoll – und warum?'],
    take: 'Lagerung nach Leitsymptom bewusst wählen und ansagen.', good: 'Lagerung' },
  { id: 'history', re: /sampler|opqrst|anamnese|schmerzbeginn|vorerkrank/i, w: 50, label: 'Anamnese',
    judge: ['Die Anamnese liefert oft die Ursache – und gehört vollständig in die Übergabe.'],
    ask: ['Welche Informationen hattet ihr – und welche hätten euch noch geholfen?'],
    take: 'SAMPLER/OPQRST strukturiert erheben, auch unter Zeitdruck.', good: 'Anamnese' },
  { id: 'handover', re: /übergabe|re-?evalu|kontrolle|wiederholt|dokument/i, w: 45, label: 'Verlaufskontrolle und Übergabe',
    judge: ['Re-Evaluieren zeigt, ob die Therapie wirkt; eine strukturierte Übergabe verhindert Informationsverlust.'],
    ask: ['Wie habt ihr den Verlauf im Blick behalten?'],
    take: 'Nach jeder Maßnahme neu beurteilen; Übergabe strukturiert (z. B. SINNHAFT).', good: 'Verlaufskontrolle' },
];
const OTHER = { id: 'other', w: 40, label: 'Weitere Maßnahmen', judge: ['Diese Maßnahme gehört nach Leitlinie zur Versorgung in dieser Situation.'], ask: ['Woran hättet ihr hier gedacht, wenn ihr mehr Zeit gehabt hättet – und was hat das verhindert?'], take: 'Erwartete Maßnahmen strukturiert abarbeiten – Merkhilfen nutzen.', good: 'Versorgung' };
const catOf = (text: string) => CATS.find((c) => c.re.test(text)) ?? OTHER;

const NEG_ASK: Record<string, string[]> = {
  'HLW-Pause zu lang': ['Was hat zu der Pause geführt – und wie halten wir Unterbrechungen unter 10 Sekunden?', 'Wie ließe sich das Laden während der Kompressionen organisieren?'],
  'Unklare Kommunikation': ['Wie wurden Aufgaben verteilt und Anordnungen bestätigt?', 'Was hätte geholfen, dass alle dasselbe Bild haben – Ansprache mit Namen, Closed Loop?'],
};
const SEE_OPEN = [
  (items: string, ph: string) => `In „${ph}“ habe ich nicht gesehen: ${items}.`,
  (items: string, ph: string) => `Mir ist aufgefallen, dass in „${ph}“ ${items} gefehlt hat.`,
  (items: string, ph: string) => `Bis zum Ende von „${ph}“ blieb offen: ${items}.`,
];
/** Maßnahme knapp für die Beobachtung: bis zur ersten Erläuterung („ – “, „(“, „:“ nach dem Stichwort bleibt) */
export const short = (t: string) => { return t.split(/ – | \(|, (?=[a-zäöü])/)[0].trim(); };
const list = (xs: string[]) => (xs.length <= 1 ? xs.join('') : `${xs.slice(0, -1).join(', ')} und ${xs[xs.length - 1]}`);

export function topics(d: DebriefData, now: number): Topic[] {
  const pick = seeded(`${d.scId}|${d.startedAt}`);
  const rel = (at: number) => mmss(Math.max(0, at - d.startedAt));
  const v = d.vitals;
  const neg: Cand[] = [];
  const pos: Cand[] = [];
  // 1) Beobachtungen des Instruktors (Marker „Nachbesprechen“ / „Gut gemacht“ und Freitext) – wiegen am meisten
  const byText = new Map<string, number[]>();
  const toneOf = new Map<string, string>();
  for (const e of d.events) {
    if (e.level !== 'marker' || !markerTone(e.text)) continue;
    // „Ansprechen · Übergabe unklar“: the note is the topic; without one the mark itself
    const parts = markParts(e.text);
    const t = parts.filter((x) => !Object.values(TONE_LABEL).includes(x as 'Gut')).join(' · ') || `${parts[0]}, ohne Notiz`;
    toneOf.set(t, markerTone(e.text));
    byText.set(t, [...(byText.get(t) ?? []), e.at]);
  }
  for (const [t, ats] of byText) {
    const when = ats.slice(0, 3).map(rel).join(', ') + (ats.length > 3 ? ' …' : '');
    if (toneOf.get(t) === 'neg') {
      neg.push({ tone: 'neg', cat: `m:${t}`, w: 100 + ats.length, title: t,
        see: pick([`Ich habe bei ${when} „${t}“ markiert.`, `Bei ${when} habe ich mir „${t}“ notiert.`], t),
        judge: 'Das war mir während des Szenarios wichtig genug, um es festzuhalten.',
        ask: pick(NEG_ASK[t] ?? ['Was ist in diesem Moment passiert – wie habt ihr das erlebt?', 'Was ging euch da durch den Kopf?'], t),
        take: 'Gemeinsam mit dem Team formulieren: was beim nächsten Mal anders läuft.' });
    } else {
      pos.push({ tone: 'pos', cat: `m:${t}`, w: 60 + ats.length, title: t,
        see: pick([`Bei ${when} habe ich „${t}“ markiert.`, `Mir ist bei ${when} positiv aufgefallen: ${t}.`], t),
        judge: 'Das ist genau das, was in dieser Situation zählt.',
        ask: pick(['Was genau hat hier gut funktioniert?', 'Wie habt ihr das hinbekommen – und wie sichert ihr das fürs nächste Mal?'], t),
        take: 'Beibehalten, was gut funktioniert hat.' });
    }
  }
  // 2) Reanimation nach ERC 2021: Beginn der HLW, No-Flow-Anteil, Zeit bis zum ersten Schock
  const cp = cprTiming(d);
  const cpr = CATS[0], shockC = CATS[1];
  if (cp && cp.arrestMs >= 20_000) {
    const { onset, arrestMs, firstAt, delayMs: delay } = cp;
    const src = SOURCE_LABEL[cp.source];
    const share = 1 - cp.share; // without compressions
    const later = cp.pauses.reduce((a, p) => a + p.to - p.from, 0);
    if (firstAt === null) neg.push({ tone: 'neg', cat: 'cpr', w: 98, title: 'Keine Thoraxkompressionen',
      see: `Ab ${rel(onset)} war der Patient im Kreislaufstillstand – ${mmss(arrestMs)} lang ohne Kompressionen (${src}).`, judge: pick(cpr.judge, 'j'), ask: 'Woran habt ihr den Kreislaufstillstand erkannt – und was hat den Beginn der HLW verhindert?', take: cpr.take });
    else if (delay >= 30_000) neg.push({ tone: 'neg', cat: 'cpr', w: 92, title: 'Später Beginn der HLW',
      see: `Kreislaufstillstand ab ${rel(onset)}, die erste Kompression kam bei ${rel(firstAt)} – ${mmss(delay)} später (${src}).`, judge: pick(cpr.judge, 'j'), ask: pick(['Was hat zwischen Erkennen und erster Kompression Zeit gekostet?', 'Was habt ihr in dieser Zeit gemacht – und was davon hätte warten können?'], 'a'), take: cpr.take });
    if (firstAt !== null && (later >= 20_000 || (share > 0.2 && later > 0))) neg.push({ tone: 'neg', cat: 'cpr-pause', w: 90, title: 'Unterbrechungen der Kompressionen',
      see: `Nach Beginn der HLW insgesamt ${mmss(later)} ohne Kompressionen – Kompressionsanteil ${Math.round((1 - share) * 100)} % (Ziel > 80 %; ${src}).`, judge: cpr.judge[1], ask: pick(['Wann und warum wurden die Kompressionen unterbrochen?', 'Wie lassen sich Analyse, Laden und Wechsel ohne lange Pausen organisieren?'], 'p'), take: cpr.take });
    else if (firstAt !== null && delay < 30_000 && arrestMs >= 60_000 && share <= 0.1) pos.push({ tone: 'pos', cat: 'cpr', w: 50, title: 'Kaum Unterbrechungen der Kompressionen',
      see: `Kompressionen ${mmss(delay)} nach dem Stillstand, Kompressionsanteil ${Math.round((1 - share) * 100)} % (${src}).`, judge: 'Ein hoher Kompressionsanteil ist der wichtigste Faktor für eine gute Reanimation.', ask: 'Wie habt ihr Wechsel und Pausen organisiert, damit kaum unterbrochen wurde?', take: 'Kompressionsanteil hoch halten – Wechsel und Analyse vorher ansagen.' });
    const sOn = v.find(SHOCKABLE);
    if (sOn) {
      const shock = d.events.find((e) => e.type === 'defi.shock' && e.at >= sOn.t - 2000);
      const shockableMs = timeBelow(v, SHOCKABLE);
      const rh = sOn.rhythm === 'VF' ? 'Kammerflimmern' : 'pulslose VT';
      if (!shock && shockableMs >= 60_000) neg.push({ tone: 'neg', cat: 'shock', w: 97, title: 'Kein Schock bei schockbarem Rhythmus',
        see: `${rh} ab ${rel(sOn.t)}, ${mmss(shockableMs)} ohne Defibrillation.`, judge: pick(shockC.judge, 'j'), ask: 'Wie habt ihr den Rhythmus beurteilt – und was hat die Defibrillation verzögert?', take: shockC.take });
      else if (shock && shock.at - sOn.t > 120_000) neg.push({ tone: 'neg', cat: 'shock', w: 88, title: 'Zeit bis zum ersten Schock',
        see: `${rh} ab ${rel(sOn.t)}, der erste Schock kam bei ${rel(shock.at)} (nach ${mmss(shock.at - sOn.t)}).`, judge: pick(shockC.judge, 'j'), ask: pick(shockC.ask, 'a'), take: shockC.take });
      else if (shock && shock.at - sOn.t <= 60_000) pos.push({ tone: 'pos', cat: 'shock', w: 55, title: 'Rasche Defibrillation',
        see: `Erster Schock ${mmss(Math.max(0, shock.at - sOn.t))} nach Beginn des ${sOn.rhythm === 'VF' ? 'Kammerflimmerns' : 'schockbaren Rhythmus'}.`, judge: 'Jede Minute bis zum ersten Schock senkt die Erfolgschance – das war schnell.', ask: 'Was hat euch so schnell zum ersten Schock gebracht?', take: 'Pads früh, Analyse ohne Zögern – so wie hier.' });
    }
  }
  // 3) erwartete Maßnahmen: je Themenbereich die konkreten offenen Punkte, mit fachlicher Begründung
  const open = openChecks(d);
  const groups = new Map<string, { cat: (typeof CATS)[number] | typeof OTHER; items: typeof open }>();
  for (const c of open) {
    const cat = catOf(c.text);
    const g = groups.get(cat.id) ?? { cat, items: [] };
    g.items.push(c);
    groups.set(cat.id, g);
  }
  for (const { cat, items } of groups.values()) {
    const phases = [...new Set(items.map((c) => c.phase))];
    const uniqNames = [...new Set(items.map((c) => short(c.text)))];
    const names = uniqNames.slice(0, 3).concat(uniqNames.length > 3 ? [`${uniqNames.length - 3} weitere`] : []);
    neg.push({ tone: 'neg', cat: cat.id, w: cat.w * 0.85 + Math.min(items.length, 4), title: `${cat.label}: ${uniqNames.length === 1 ? uniqNames[0] : `${items.length} Maßnahmen offen`}`,
      see: pick(SEE_OPEN, cat.id)(list(names), phases.length === 1 ? phases[0] : list(phases)),
      judge: pick(cat.judge, cat.id), ask: pick(cat.ask, `${cat.id}a`), take: cat.take });
  }
  // was gut lief: wichtige Maßnahmen, die früh in ihrer Phase erledigt wurden
  const phaseStart = new Map(d.phases.map((p) => [p.name, p.at]));
  const doneEarly = d.checks.filter((c) => c.at !== null).map((c) => ({ c, cat: catOf(c.text), dt: c.at! - (phaseStart.get(c.phase) ?? d.startedAt) }))
    .filter((x) => x.cat.id !== 'other' && x.dt <= 90_000);
  for (const x of doneEarly) {
    if (groups.has(x.cat.id)) continue; // derselbe Bereich hatte offene Punkte
    pos.push({ tone: 'pos', cat: x.cat.id, w: 30 + x.cat.w / 4, title: `${x.cat.good}: ${x.c.text}`,
      see: pick([`„${x.c.text}“ war ${mmss(Math.max(0, x.dt))} nach Beginn von „${x.c.phase}“ erledigt.`, `Bei ${rel(x.c.at!)} war „${x.c.text}“ schon erledigt.`], x.c.text),
      judge: pick(x.cat.judge, 'j'), ask: pick(['Was hat euch geholfen, daran so früh zu denken?', 'Wie habt ihr das im Team verteilt?', 'Woran habt ihr erkannt, dass das jetzt dran ist?'], x.c.text), take: x.cat.take });
  }
  if (d.checks.length >= 3 && d.checks.every((c) => checkState(c) === 'done')) pos.push({ tone: 'pos', cat: 'all', w: 45, title: 'Alle erwarteten Maßnahmen erledigt',
    see: `Alle ${d.checks.length} erwarteten Maßnahmen wurden erledigt.`, judge: 'Vollständigkeit unter Zeitdruck gelingt nur mit Struktur und guter Aufgabenverteilung.', ask: 'Wie habt ihr den Überblick behalten und die Aufgaben verteilt?', take: 'Struktur (ABCDE) und klare Rollen tragen auch unter Druck.' });
  // 4) Oxygenierung und Kreislauf (nur mit Puls – sonst gelten die Werte nicht)
  const hypox = timeBelow(v, (s) => !ARREST(s) && s.spo2 < 90);
  if (hypox >= 60_000) {
    const min = Math.min(...v.filter((s) => !ARREST(s)).map((s) => s.spo2));
    const at = v.find((s) => !ARREST(s) && s.spo2 < 90)!;
    neg.push({ tone: 'neg', cat: 'hypox', w: 65 + Math.min(20, hypox / 30_000), title: 'Hypoxie',
      see: `Die SpO₂ lag ab ${rel(at.t)} insgesamt ${mmss(hypox)} unter 90 % (niedrigster Wert ${min} %).`, judge: 'Anhaltende Hypoxie schädigt Gehirn und Herz und kann in einen Kreislaufstillstand münden.',
      ask: pick(['Wann habt ihr die Hypoxie bemerkt – und welche Maßnahmen habt ihr in welcher Reihenfolge ergriffen?', 'Welche Ursachen der Hypoxie habt ihr in Betracht gezogen?'], 'h'), take: 'SpO₂ < 90 %: Atemweg, Sauerstoff, Beatmung – und die Ursache suchen.' });
  }
  // Grenze nach Alter: beim Kind ist ein systolischer Druck unter 90 mmHg oft normal (ERC PLS: 70 + 2 × Alter)
  const lowSys = hypotensionSys(d.ageY ?? null);
  const hypot = timeBelow(v, (s) => !ARREST(s) && s.sys < lowSys);
  if (hypot >= 120_000) {
    const min = Math.min(...v.filter((s) => !ARREST(s)).map((s) => s.sys));
    neg.push({ tone: 'neg', cat: 'hypot', w: 60 + Math.min(20, hypot / 60_000), title: 'Hypotonie',
      see: `Der systolische Blutdruck lag ${mmss(hypot)} unter ${lowSys} mmHg (niedrigster Wert ${min} mmHg).`, judge: 'Ein niedriger Blutdruck gefährdet die Durchblutung der Organe – Ursache und Verlauf entscheiden über die Therapie.',
      ask: pick(['Welche Ursache habt ihr vermutet – und wie habt ihr den Kreislauf überwacht?', 'Wie oft habt ihr den Blutdruck kontrolliert, und was hat sich daraus ergeben?'], 'b'), take: 'Hypotonie: Ursache suchen, engmaschig messen, Lagerung und Nachforderung prüfen.' });
  }
  // je Bereich nur ein Thema; zwei zum Verbessern und eines, das gut lief (sonst auffüllen); bei gleichem Gewicht wechselt die Wahl
  const order = (a: Cand, b: Cand) => b.w - a.w || (pick([1, -1], a.title + b.title));
  const uniq = (xs: Cand[]) => { const seen = new Set<string>(); return xs.sort(order).filter((x) => (seen.has(x.cat) ? false : (seen.add(x.cat), true))); };
  const n = uniq(neg), p = uniq(pos.filter((x) => !n.some((y) => y.cat === x.cat)));
  const out = [...n.slice(0, p.length ? 2 : 3), ...p.slice(0, 1)];
  for (const x of [...n.slice(out.filter((o) => o.tone === 'neg').length), ...p.slice(1)]) if (out.length < 3) out.push(x);
  void now;
  return out.slice(0, 3).map(({ w: _w, cat: _c, ...t }) => t);
}

/** nicht erledigte Maßnahmen besuchter Phasen: vom Instruktor bestätigt oder vom Monitor nicht erkannt */
export const openChecks = (d: DebriefData) => d.checks.filter((c) => checkState(c) === 'missed');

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
