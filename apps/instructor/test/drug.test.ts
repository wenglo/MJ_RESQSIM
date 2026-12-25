import { describe, expect, it } from 'vitest';
import { DEFAULT_PATIENT, type PatientState as P } from '@resqsim/sim-core';
import { briefNote, bzOf, DRUG_LABEL, drugOf, drugResponse, type Drug } from '../src/drugModel';
import { MARKER_SUGGESTIONS } from '../src/instructorModel';

const pt = (p: Partial<P>): P => ({ ...DEFAULT_PATIENT, ...p });
const last = (r: ReturnType<typeof drugResponse>) => Object.assign({}, ...r.steps.slice(0, 1).map((s) => s.p)) as Partial<P>;

describe('Medikament erkennen', () => {
  it('Marker und Ereignistaste', () => {
    expect(drugOf('Marker 3: Adrenalin 1 mg')).toBe('adrenalin');
    expect(drugOf('Adrenalin')).toBe('adrenalin');
    expect(drugOf('O2')).toBe('o2');
    expect(drugOf('Marker 1: Sauerstoff')).toBe('o2');
    expect(drugOf('Marker 2: Atropin 0,5 mg')).toBe('atropin'); // eigener Marker-Text (Notarzt)
    expect(drugOf('Marker 4: β₂-Mimetikum inhalativ')).toBe('beta2');
    expect(drugOf('Analgesie/Sedierung')).toBe('sedierung');
    expect(drugOf('Marker 5: Gut gemacht')).toBeNull();
    expect(drugOf('Intubation')).toBeNull();
  });
});

describe('Wirkung medizinisch', () => {
  it('Adrenalin im Kreislaufstillstand: keine Änderung; mit Kreislauf: Tachykardie, Hypertonie, Abklingen', () => {
    expect(drugResponse('adrenalin', pt({ rhythm: 'VF', pulse: false })).steps).toEqual([]);
    expect(drugResponse('adrenalin', pt({ rhythm: 'ASY', pulse: false, hr: 0 })).steps).toEqual([]);
    const r = drugResponse('adrenalin', pt({ rhythm: 'SR', hr: 88, sys: 110, dia: 70 }));
    expect(r.steps[0].atS).toBeGreaterThanOrEqual(15);
    expect(r.steps[0].p).toMatchObject({ hr: 123, rhythm: 'ST', sys: 160 });
    expect(r.steps[1].p).toMatchObject({ hr: 88, rhythm: 'SR', sys: 110, dia: 70 });
  });
  it('Atropin: nodal wirksam, infranodal (AV-Block III°) wirkungslos', () => {
    expect(drugResponse('atropin', pt({ rhythm: 'AVB3', hr: 32 })).steps).toEqual([]);
    expect(drugResponse('atropin', pt({ rhythm: 'AVB2M', hr: 40 })).steps).toEqual([]);
    expect(last(drugResponse('atropin', pt({ rhythm: 'SB', hr: 42, sys: 90 })))).toMatchObject({ hr: 67, rhythm: 'SR', sys: 102 });
  });
  it('Naloxon nur bei Atemdepression; Atmung kehrt zurück', () => {
    expect(drugResponse('naloxon', pt({ rr: 14 })).steps).toEqual([]);
    expect(last(drugResponse('naloxon', pt({ rr: 4, spo2: 78, etco2: 62 })))).toMatchObject({ rr: 14, spo2: 95, etco2: 40 });
  });
  it('Sauerstoff: SpO₂ steigt höchstens auf 98 %, bei Obstruktion weniger; nicht über 96 %', () => {
    expect(last(drugResponse('o2', pt({ spo2: 88 })))).toEqual({ spo2: 94 });
    expect(last(drugResponse('o2', pt({ spo2: 88, co2Obstruction: true })))).toEqual({ spo2: 92 });
    expect(last(drugResponse('o2', pt({ spo2: 95 })))).toEqual({ spo2: 98 });
    expect(drugResponse('o2', pt({ spo2: 97 })).steps).toEqual([]);
  });
  it('Amiodaron: VT mit Puls langsamer, im Stillstand ohne sichtbare Wirkung', () => {
    expect(drugResponse('amiodaron', pt({ rhythm: 'VF', pulse: false })).steps).toEqual([]);
    expect(last(drugResponse('amiodaron', pt({ rhythm: 'VT', hr: 190, sys: 86 })))).toMatchObject({ hr: 162, rhythm: 'VT', sys: 76 });
  });
  it('Volumen bei Hypotonie, Bikarbonat: etCO₂ vorübergehend, Glukose ohne Vitalwirkung', () => {
    expect(last(drugResponse('volumen', pt({ rhythm: 'ST', hr: 128, sys: 78, dia: 48 })))).toMatchObject({ sys: 90, hr: 120 });
    const b = drugResponse('bikarbonat', pt({ rhythm: 'VF', pulse: false, etco2: 14 }));
    expect(b.steps.map((s) => s.p.etco2)).toEqual([24, 14]);
    expect(drugResponse('glukose', pt({})).steps).toEqual([]);
    expect(drugResponse('glukose', pt({}), { bz: 113 }).steps).toEqual([]);
  });
  it('Werte bleiben in physiologischen Grenzen', () => {
    const r = drugResponse('adrenalin', pt({ rhythm: 'ST', hr: 160, sys: 210, dia: 120 }));
    expect(r.steps[0].p.hr).toBeLessThanOrEqual(170);
    expect(r.steps[0].p.sys).toBeLessThanOrEqual(230);
    expect(last(drugResponse('morphin', pt({ rr: 9 }))).rr).toBe(8);
  });
});

describe('Arzneimittellisten I/II: weitere Wirkungen', () => {
  const base = { ...DEFAULT_PATIENT, rhythm: 'ST' as const, hr: 128, sys: 142, dia: 86, spo2: 91, rr: 34, temp1: 39.4, pulse: true };
  it('Marker-Texte erkennen', () => {
    expect(drugOf('Marker 1: Adrenalin inhalativ')).toBe('adrenalinInh');
    expect(drugOf('Adrenalin 3 mg über Verneblermaske')).toBe('adrenalinInh');
    expect(drugOf('Adrenalin 1 mg')).toBe('adrenalin');
    expect(drugOf('Paracetamol')).toBe('paracetamol');
    expect(drugOf('Methoxyfluran')).toBe('methoxyfluran');
    expect(drugOf('Diphenhydramin/Prednisolon')).toBe('antihistamin');
    expect(drugOf('Diazepam rektal')).toBe('sedierungMukosal');
    expect(drugOf('Midazolam 10 mg bukkal')).toBe('sedierungMukosal');
    expect(drugOf('Midazolam 2 mg i.v.')).toBe('sedierung');
    expect(drugResponse('sedierungMukosal', base).steps[0].atS).toBeGreaterThan(drugResponse('sedierung', base).steps[0].atS);
    expect(drugOf('Elektrolytlösung 500 ml')).toBe('volumen');
    for (const m of MARKER_SUGGESTIONS.find((g) => g.group === 'Medikamente')!.items) expect(drugOf(m), m).not.toBeNull();
  });
  it('Adrenalin inhalativ: Atemfrequenz sinkt, SpO₂ steigt, mäßige Tachykardie, verzögert', () => {
    const r = drugResponse('adrenalinInh', base);
    expect(r.steps[0].atS).toBeGreaterThanOrEqual(300);
    expect(r.steps[0].p.rr).toBeLessThan(base.rr);
    expect(r.steps[0].p.spo2).toBeGreaterThan(base.spo2);
    expect(r.steps[0].p.hr).toBe(138);
    expect(drugResponse('adrenalinInh', { ...base, pulse: false }).steps).toEqual([]);
  });
  it('Paracetamol: Fieber sinkt um ~1 °C erst nach 15 min; ohne Fieber keine Temperaturänderung', () => {
    const r = drugResponse('paracetamol', base);
    expect(r.steps[0].atS).toBeGreaterThanOrEqual(900);
    expect(r.steps[0].p.temp1).toBe(38.4);
    expect(drugResponse('paracetamol', { ...base, temp1: 36.8 }).steps[0].p.temp1).toBeUndefined();
  });
  it('Methoxyfluran: rasche Schmerzlinderung senkt Frequenz; Antihistaminikum ohne rasche Wirkung', () => {
    const r = drugResponse('methoxyfluran', base);
    expect(r.steps[0].atS).toBeLessThanOrEqual(60);
    expect(r.steps[0].p.hr).toBe(118);
    expect(drugResponse('methoxyfluran', { ...base, hr: 80, sys: 120, rr: 16 }).steps[0].p).toMatchObject({ hr: 80, sys: 120, rr: 16 });
    // Diphenhydramin: nur leichte anticholinerge Tachykardie, kein Blutdruck-/Atemeffekt
    expect(drugResponse('antihistamin', base).steps[0].p).toEqual({ hr: 134, rhythm: 'ST' });
  });
});

describe('Glukose: Wirkung nur bei Hypoglykämie (BZ aus der Phase)', () => {
  const hypo = { ...DEFAULT_PATIENT, rhythm: 'ST' as const, hr: 116, sys: 136, dia: 78, pulse: true };
  it('BZ aus dem Phasentext', () => {
    expect(bzOf('Bewusstsein getrübt · GCS 13 · BZ 43 mg/dl · Schmerz 0/10')).toBe(43);
    expect(bzOf('keine Angabe')).toBeNull();
  });
  it('Hypoglykämie: Gegenregulation klingt ab – Frequenz sinkt in den Sinusrhythmus, verzögert', () => {
    const r = drugResponse('glukose', hypo, { bz: 43 });
    expect(r.steps[0].atS).toBeGreaterThanOrEqual(60);
    expect(r.steps[0].p).toMatchObject({ hr: 91, rhythm: 'SR', sys: 130 });
    expect(r.note).toContain('BZ 43');
  });
  it('ohne Hypoglykämie oder ohne BZ-Angabe keine Änderung; im Stillstand keine Wirkung', () => {
    expect(drugResponse('glukose', hypo, { bz: 455 }).steps).toEqual([]);
    expect(drugResponse('glukose', hypo).steps).toEqual([]);
    expect(drugResponse('glukose', { ...hypo, pulse: false }, { bz: 30 }).steps).toEqual([]);
  });
});

describe('Message in the foot', () => {
  it('is the first statement and short enough for every drug and patient, so that the foot keeps its height', () => {
    expect(briefNote('i.m.: nach 3–5 min Blutdruck steigt, Atemnot bessert sich; nach 5 min einmal wiederholen (AML II).')).toBe('i.m.: nach 3–5 min Blutdruck steigt, Atemnot bessert sich');
    expect(briefNote('Kreislaufstillstand: keine sichtbare Änderung (unterstützt die Defibrillation).')).toBe('Kreislaufstillstand: keine sichtbare Änderung');
    const patients = [pt({}), pt({ rhythm: 'VF', pulse: false }), pt({ rhythm: 'AVB3', hr: 34 }), pt({ rr: 6, spo2: 84 }), pt({ sys: 210, temp1: 39.4 }), pt({ co2Obstruction: true, spo2: 86, hr: 130 })];
    for (const d of Object.keys(DRUG_LABEL) as Drug[]) for (const p of patients) for (const bz of [null, 38]) {
      const line = briefNote(drugResponse(d, p, { bz }).note);
      expect(line.length, `${d}: ${line}`).toBeGreaterThan(10);
      expect(line.length, `${d}: ${line}`).toBeLessThanOrEqual(110);
    }
  });
});
