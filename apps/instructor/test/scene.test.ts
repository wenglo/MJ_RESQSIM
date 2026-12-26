/**
 * Video-Debriefing: Szenen-Vorschläge aus dem Verlauf, Marker auf der Zeitleiste, Zuordnung Gerätezeit ↔ Aufnahme.
 */
import { describe, expect, it } from 'vitest';
import type { DebriefData, VitalSample } from '../src/debriefModel';
import type { FeedItem } from '../src/instructorModel';
import { devToHub, devToRec, lanes, PAD, recFor, sceneSuggestions, videoMarks } from '../src/sceneModel';

const T0 = 1_000_000;
const ev = (at: number, level: FeedItem['level'], text: string, type = 'x'): FeedItem => ({ key: `${at}${text}`, at: T0 + at, level, text, type });
const vs = (t: number, o: Partial<VitalSample> = {}): VitalSample => ({ t: T0 + t, hr: 80, sys: 130, dia: 80, spo2: 97, etco2: 35, rr: 14, pulse: true, cpr: false, rhythm: 'SR', ...o });
const data = (o: Partial<DebriefData> = {}): DebriefData => ({
  title: 'Test', scId: 't', startedAt: T0, endedAt: T0 + 600_000, phases: [], checks: [], events: [], vitals: [], problem: '', goalsMed: [], goalsCrm: [], ...o,
});
/** Vitalverlauf im 5-s-Raster aus Abschnitten [bis (s), Werte] */
const course = (...parts: [number, Partial<VitalSample>][]) => {
  const out: VitalSample[] = [];
  let t = 0;
  for (const [until, o] of parts) for (; t < until * 1000; t += 5000) out.push(vs(t, o));
  return out;
};
const VF = { pulse: false, rhythm: 'VF' };

describe('Szenen-Vorschläge', () => {
  it('Marker mit Bewertung: 20 s davor bis 5 s danach; ohne Bewertung keine Szene', () => {
    const s = sceneSuggestions(data({ events: [ev(100_000, 'marker', 'Marker 1: Nachbesprechen', 'marker'), ev(150_000, 'marker', 'Marker 2: HLW-Beginn', 'marker'), ev(200_000, 'marker', 'Marker 3: Gut gemacht', 'marker')] }));
    expect(s.map((x) => [x.title, x.tone, x.from - T0, x.to - T0, x.pick])).toEqual([
      ['Nachbesprechen', 'neg', 100_000 - PAD.markerBefore, 105_000, true],
      ['Gut gemacht', 'pos', 180_000, 205_000, true],
    ]);
  });
  it('nicht erledigte Maßnahmen: je Phase ab ihrem Beginn (5 s davor, höchstens 60 s)', () => {
    const s = sceneSuggestions(data({
      phases: [{ no: 1, name: 'Ankunft', at: T0, end: T0 + 30_000, via: 'Start' }, { no: 2, name: 'Kreislaufstillstand', at: T0 + 30_000, end: T0 + 400_000, via: 'manuell' }],
      checks: [
        { phase: 'Ankunft', text: 'ABCDE', at: T0 + 10_000, auto: false },
        { phase: 'Kreislaufstillstand', text: 'Kreislaufstillstand erkannt', at: null, auto: false, state: 'missed' },
        { phase: 'Kreislaufstillstand', text: 'Pads geklebt', at: null, auto: false, state: 'missed' },
        { phase: 'Kreislaufstillstand', text: 'HLW sofort begonnen', at: null, auto: false, state: 'missed' },
      ],
    }));
    expect(s).toHaveLength(1);
    expect(s[0]).toMatchObject({ key: 'open:Kreislaufstillstand', tone: 'neg', pick: true, title: 'Nicht erledigt: Kreislaufstillstand erkannt, Pads geklebt + 1', why: 'Phase 2 „Kreislaufstillstand“ ab 0:30' });
    expect([s[0].from - T0, s[0].to - T0]).toEqual([25_000, 95_000]);
  });
  it('kurze Phase: Szene endet mit der Phase; nie vor dem Beginn des Szenarios', () => {
    const s = sceneSuggestions(data({ phases: [{ no: 1, name: 'A', at: T0, end: T0 + 20_000, via: 'Start' }], checks: [{ phase: 'A', text: 'NIBD', at: null, auto: false, state: 'missed' }] }));
    expect([s[0].from - T0, s[0].to - T0]).toEqual([-PAD.before, 25_000]);
  });
  it('Reanimation: später HLW-Beginn, lange Pause, später erster Schock; Schocks nur angeboten', () => {
    const vitals = course([60, {}], [120, VF], [200, { ...VF, cpr: true }], [225, VF], [400, { ...VF, cpr: true }]);
    const s = sceneSuggestions(data({ vitals, endedAt: T0 + 400_000, events: [ev(250_000, 'therapy', 'Schock 1: 200 J', 'defi.shock')] }));
    const by = (k: string) => s.find((x) => x.key.startsWith(k))!;
    expect(by('cpr:late')).toMatchObject({ title: 'Später Beginn der HLW', at: T0 + 60_000, from: T0 + 55_000, to: T0 + 125_000 });
    expect(by('pause:')).toMatchObject({ title: 'HLW-Pause etwa 25 s', at: T0 + 200_000, to: T0 + 230_000 });
    expect(by('shock:late')).toMatchObject({ at: T0 + 60_000, to: T0 + 255_000 });
    expect(by('shock:1')).toMatchObject({ tone: 'dev', pick: false, title: 'Schock 1 · 200 J', from: T0 + 235_000, to: T0 + 260_000 });
    expect(s.map((x) => x.at)).toEqual([...s.map((x) => x.at)].sort((a, b) => a - b));
  });
  it('kurze Unterbrechung (≤ 10 s) und rascher Schock: keine Szene', () => {
    const vitals = course([30, {}], [35, VF], [100, { ...VF, cpr: true }], [110, VF], [200, { ...VF, cpr: true }]);
    const s = sceneSuggestions(data({ vitals, endedAt: T0 + 200_000, events: [ev(60_000, 'therapy', 'Schock 1: 200 J', 'defi.shock')] }));
    expect(s.filter((x) => x.pick)).toEqual([]);
  });
  it('kein Schock bei anhaltendem Kammerflimmern; keine Kompressionen', () => {
    const s = sceneSuggestions(data({ vitals: course([10, {}], [120, VF]), endedAt: T0 + 120_000 }));
    expect(s.map((x) => x.key).sort()).toEqual(['cpr:none', 'shock:none']);
  });
  it('Hypoxie ab 60 s unter 90 %', () => {
    const s = sceneSuggestions(data({ vitals: course([30, {}], [100, { spo2: 85 }], [130, {}]), endedAt: T0 + 130_000 }));
    expect(s).toMatchObject([{ key: 'hypox', at: T0 + 30_000 }]);
  });
  it('Schlüssel bleiben für denselben Verlauf gleich (gespeicherte Szene nicht doppelt)', () => {
    const d = data({ vitals: course([10, {}], [120, VF]), events: [ev(100_000, 'marker', 'Marker 1: Nachbesprechen', 'marker')] });
    expect(sceneSuggestions(d).map((x) => x.key)).toEqual(sceneSuggestions(structuredClone(d)).map((x) => x.key));
  });
});

describe('Marker auf der Zeitleiste', () => {
  it('nur wichtige Geräteaktionen (Blitz für Schocks), Marker des Instruktors mit Bewertung, Phasen', () => {
    const m = videoMarks(data({
      phases: [{ no: 1, name: 'Start', at: T0, end: null, via: 'Start' }],
      events: [ev(10_000, 'therapy', 'Laden 200 J', 'defi.charge'), ev(12_000, 'therapy', 'Schock 1: 200 J', 'defi.shock'), ev(13_000, 'alarm', 'Alarm: HF', 'alarm.raise'),
        ev(14_000, 'marker', 'Marker 1: Gut gemacht', 'marker'), ev(15_000, 'marker', 'Marker 2: HLW-Beginn', 'marker'), ev(20_000, 'therapy', 'Analyse: Schock empfohlen', 'aed.result')],
    }));
    expect(m.map((x) => [x.icon, x.text])).toEqual([['phase', 'Phase 1: Start'], ['shock', 'Schock 1: 200 J'], ['pos', 'Gut gemacht'], ['marker', 'HLW-Beginn'], ['analysis', 'Analyse: Schock empfohlen']]);
  });
});

describe('Aufnahme ↔ Gerätezeit', () => {
  const rec = { id: 'r', title: 'x', started_ms: 1_000_000, stopped_ms: 1_200_000, state: 'ready', clock: [[1_002_000, 1_005_000], [1_095_000, 1_100_000]] };
  it('wie im Hub: Versatz des letzten Stützpunkts davor', () => {
    expect([devToHub(rec, 900_000), devToHub(rec, 1_050_000), devToHub(rec, 1_096_000)]).toEqual([903_000, 1_053_000, 1_101_000]);
    expect(devToRec(rec, 1_095_000)).toBe(100);
    expect(devToHub({}, 5)).toBe(5);
  });
  it('Aufnahme zum Durchlauf: größte Überdeckung, laufende Aufnahme bis jetzt', () => {
    const list = [{ id: 'a', started_ms: 0, stopped_ms: 100 }, { id: 'b', started_ms: 150, stopped_ms: null }, { id: 'c', started_ms: 500, stopped_ms: 600 }];
    expect(recFor(list, 90, 400, 300)?.id).toBe('b');
    expect(recFor(list, 700, 800, 900)?.id).toBe('b');                       // läuft noch
    expect(recFor(list.slice(0, 1), 700, 800, 900)).toBeNull();
  });
});

describe('Spuren der Zeitleiste', () => {
  it('überlappende Szenen nebeneinander, höchstens drei Spuren', () => {
    // nach Beginn sortiert (wie in der Oberfläche); die vierte Überlappung teilt sich die Spur, die am frühesten frei wird
    expect(lanes([{ from: 0, to: 10 }, { from: 1, to: 30 }, { from: 2, to: 3 }, { from: 5, to: 15 }, { from: 12, to: 20 }, { from: 13, to: 14 }])).toEqual([0, 1, 2, 2, 0, 2]);
  });
  it('Titel offener Maßnahmen gekürzt', () => {
    const s = sceneSuggestions(data({ phases: [{ no: 1, name: 'A', at: T0, end: null, via: 'Start' }], checks: [{ phase: 'A', text: 'Lagerung mit erhöhtem Oberkörper, keine körperliche Anstrengung', at: null, auto: false, state: 'missed' }] }));
    expect(s[0].title).toBe('Nicht erledigt: Lagerung mit erhöhtem Oberkörper');
  });
});
