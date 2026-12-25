/**
 * Medikamentenwirkung im Szenario: Gabe (Ereignistaste am Gerät oder Marker im Instruktor) → zustandsabhängige
 * Reaktion der Vitalwerte mit realistischem Wirkeintritt und Abklingen. Grundlage: ERC-Leitlinien (ALS,
 * Bradykardie, Tachykardie), ÖRK-Arzneimittellisten I/II (2024), Fachinformationen (Wirkeintritt, Halbwertszeit).
 *
 * Bewusst ohne Wirkung, wo die Medizin keine zeigt: Adrenalin/Amiodaron im Kreislaufstillstand (Rhythmus und Werte
 * ändern sich nicht – Wirkung auf die ROSC-Chance steuert das Szenario), Atropin beim infranodalen Block (AV-Block
 * II° Mobitz, III°, Kammerersatzrhythmus), Naloxon ohne Opioid-Atemdepression, Glukose ohne Hypoglykämie (der Blutzucker
 * kommt aus der Phase des Szenarios, „BZ … mg/dl“), ASS.
 * Rhythmuswechsel (Terminierung einer VT, ROSC …) bleiben den Phasen des Szenarios überlassen.
 */
import type { PatientState as P, RhythmId } from '@resqsim/sim-core';

export type Drug = 'adrenalin' | 'adrenalinIm' | 'adrenalinInh' | 'amiodaron' | 'atropin' | 'naloxon' | 'flumazenil' | 'morphin' | 'sedierung' | 'o2' | 'volumen' | 'bikarbonat' | 'glukose' | 'beta2' | 'urapidil'
  | 'paracetamol' | 'methoxyfluran' | 'antihistamin' | 'ass' | 'sedierungMukosal';
export const DRUG_LABEL: Record<Drug, string> = {
  adrenalin: 'Adrenalin', adrenalinIm: 'Adrenalin i.m.', amiodaron: 'Amiodaron', atropin: 'Atropin', naloxon: 'Naloxon', flumazenil: 'Flumazenil', morphin: 'Morphin', sedierung: 'Sedierung (Benzodiazepin)',
  o2: 'Sauerstoff', volumen: 'Volumen', bikarbonat: 'Natriumbikarbonat', glukose: 'Glukose', beta2: 'β₂-Mimetikum', urapidil: 'Urapidil',
  adrenalinInh: 'Adrenalin inhalativ', paracetamol: 'Paracetamol', methoxyfluran: 'Methoxyfluran', antihistamin: 'Diphenhydramin/Prednisolon', ass: 'ASS', sedierungMukosal: 'Benzodiazepin rektal/bukkal',
};
/** ein Schritt: ab `atS` nach der Gabe in `durS` Sekunden auf die Werte `p` */
export interface DrugStep { atS: number; durS: number; p: Partial<P> }
export interface DrugResponse { drug: Drug; steps: DrugStep[]; /** für Instruktor und Journal */ note: string }

/** Marker-Text („Marker 3: Adrenalin 1 mg“) oder Ereignisart der Gerätetaste („Adrenalin“, „O2“) → Medikament */
export function drugOf(text: string): Drug | null {
  const t = text.replace(/^Marker \d+: /, '').trim().toLowerCase();
  if (/autoinjektor|(adrenalin|epinephrin).*\bi\.?\s?m\b/.test(t)) return 'adrenalinIm';
  if (/(adrenalin|epinephrin).*(inhal|vernebl)/.test(t)) return 'adrenalinInh';
  if (/adrenalin|epinephrin/.test(t)) return 'adrenalin';
  if (/amiodaron/.test(t)) return 'amiodaron';
  if (/atropin/.test(t)) return 'atropin';
  if (/naloxon/.test(t)) return 'naloxon';
  if (/flumazenil/.test(t)) return 'flumazenil';
  if (/urapidil/.test(t)) return 'urapidil';
  if (/morphin|fentanyl|piritramid/.test(t)) return 'morphin';
  // AML I: Diazepam rektal, Midazolam bukkal – Wirkeintritt langsamer als i.v.
  if (/(midazolam|diazepam).*(rektal|bukkal|buccal|nasal)|(rektal|bukkal).*(midazolam|diazepam)/.test(t)) return 'sedierungMukosal';
  if (/sedierung|midazolam|diazepam|propofol/.test(t)) return 'sedierung';
  if (/^(o2|o₂|sauerstoff)/.test(t)) return 'o2';
  if (/volumen|infusion|ringer|kristalloid|elektrolytl/.test(t)) return 'volumen';
  if (/bikarbonat|natriumhydrogencarbonat/.test(t)) return 'bikarbonat';
  if (/glukose|glucose/.test(t)) return 'glukose';
  if (/β₂|beta.?2|salbutamol|berodualin|fenoterol/.test(t)) return 'beta2';
  if (/paracetamol|mexalen|perfalgan/.test(t)) return 'paracetamol';
  if (/^ass\b|acetylsalicyl|aspirin/.test(t)) return 'ass';
  if (/methoxyfluran|penthrox/.test(t)) return 'methoxyfluran';
  if (/diphenhydramin|prednisolon|antihistamin|kortison|cortison/.test(t)) return 'antihistamin';
  return null;
}

/** Doses that share the event key at the device and count once when entered in several ways */
export const drugFamily = (d: Drug): string => (d.startsWith('adrenalin') ? 'adrenalin' : d === 'sedierungMukosal' ? 'sedierung' : d);
/** Drug given when an expected measure is ticked, null when the measure names a drug without being a dose
 *  (handover, preparation, contraindication, no repetition, flushing the line) */
export function doseOf(measure: string): Drug | null {
  const t = measure.trim();
  if (/^(keine?|strukturierte)\b|nicht gegeben:|zurückgenommen|zum nachspülen|\bnur bei\b|durch den notarzt/i.test(t)) return null;
  if (/^(100 % )?sauerstoff|^o₂ |^(flach gelagert|oberkörper hoch)\b.*, o₂(?=[ ,]|$)/i.test(t)) return 'o2';
  const dose = /^(schluckreflex geprüft, |bei anhaltendem anfall: |analgesie[^:]*: )?((adrenalin|amiodaron|ass|berodualin|flumazenil|urapidil|glu[ck]ose|diphenhydramin|diazepam|midazolam|paracetamol|methoxyfluran|isotone elektrolytlösung|volumen)\b.*)$/i.exec(t);
  return dose ? drugOf(dose[2]) : null;
}
/** „falls noch nicht gegeben“: no second effect when the drug was already given in this exercise */
export const onlyOnce = (measure: string) => /falls noch nicht gegeben/i.test(measure);

const clamp = (v: number, lo: number, hi: number) => Math.round(Math.min(hi, Math.max(lo, v)));
const pick = (s: P, keys: (keyof P)[]): Partial<P> => Object.fromEntries(keys.map((k) => [k, s[k]])) as Partial<P>;
/** Sinusrhythmus folgt der Frequenz (SB < 60 ≤ SR ≤ 100 < ST); andere Rhythmen bleiben */
const sinusFor = (r: RhythmId, hr: number): RhythmId => (r === 'SR' || r === 'SB' || r === 'ST' ? (hr < 60 ? 'SB' : hr > 100 ? 'ST' : 'SR') : r);
/** Frequenz über den AV-Knoten steuerbar (Sinus, Vorhofrhythmen, nodaler Block) – nicht bei infranodalem Block/Kammerrhythmus */
const NODAL: readonly RhythmId[] = ['SR', 'SB', 'ST', 'AF', 'AFL', 'AVB1', 'AVB2W'];
const INFRANODAL: readonly RhythmId[] = ['AVB2M', 'AVB3', 'IVR'];

/** Blutzucker aus einem Szenariotext („BZ 43 mg/dl“), sonst null */
export function bzOf(text: string | undefined): number | null {
  const m = /\bBZ\s*(\d{2,3})\s*mg/i.exec(text ?? '');
  return m ? Number(m[1]) : null;
}

/** Umstände der Gabe, die der Patientenzustand nicht enthält (Blutzucker der aktuellen Phase) */
export interface DrugContext { bz?: number | null }

/** first statement of a note, for the one line of the foot; the whole note is in the journal */
export const briefNote = (note: string): string => note.replace(/ \([^)]*\)/g, '').split(/; |\. (?=[A-ZÄÖÜ])| – /)[0].replace(/\.$/, '');

export function drugResponse(drug: Drug, s: P, ctx: DrugContext = {}): DrugResponse {
  const arrest = !s.pulse || s.rhythm === 'VF' || s.rhythm === 'ASY';
  const none = (note: string): DrugResponse => ({ drug, steps: [], note });
  switch (drug) {
    case 'adrenalin': {
      if (arrest) return none('Kreislaufstillstand: keine sichtbare Änderung von Rhythmus und Werten (verbessert die Chance auf ROSC).');
      // 1 mg Bolus bei erhaltenem Kreislauf: β₁/α₁ – Tachykardie, Hypertonie, Extrasystolie; HWZ 2–3 min
      const dHr = NODAL.includes(s.rhythm) ? 35 : 10;
      const hr = clamp(s.hr + dHr, 30, 170);
      const peak: Partial<P> = { hr, rhythm: sinusFor(s.rhythm, hr), sys: clamp(s.sys + 50, 40, 230), dia: clamp(s.dia + 20, 20, 130), pvcPerMin: Math.max(s.pvcPerMin, 4) };
      return { drug, steps: [{ atS: 20, durS: 40, p: peak }, { atS: 240, durS: 240, p: pick(s, ['hr', 'rhythm', 'sys', 'dia', 'pvcPerMin']) }],
        note: 'Bolus bei erhaltenem Kreislauf: nach ~30 s Tachykardie, Hypertonie, Extrasystolen; klingt nach 4–8 min ab.' };
    }
    case 'adrenalinIm': {
      // AML I/II Anaphylaxie: 0,3–0,5 mg i.m. (seitlicher Oberschenkel); Wirkung nach 3–5 min, hält 10–20 min
      if (arrest) return none('Kreislaufstillstand: i.m.-Gabe wirkungslos – HLW, Adrenalin i.v.');
      const hr = clamp(s.hr + 15, 30, 170);
      const peak: Partial<P> = { hr, rhythm: sinusFor(s.rhythm, hr), sys: clamp(s.sys + 25, 40, 220), dia: clamp(s.dia + 10, 20, 130), spo2: clamp(s.spo2 + (s.spo2 < 94 ? 4 : 0), 0, 99), rr: clamp(s.rr - (s.rr > 20 ? 4 : 0), 8, 60) };
      return { drug, steps: [{ atS: 120, durS: 180, p: peak }, { atS: 1200, durS: 300, p: pick(s, ['hr', 'rhythm', 'sys', 'dia']) }],
        note: 'i.m.: nach 3–5 min Blutdruck steigt, Frequenz +15, Atemnot und SpO₂ bessern sich; nach 5 min ohne Besserung einmal wiederholen (AML II).' };
    }
    case 'amiodaron': {
      if (arrest) return none('Kreislaufstillstand: keine sichtbare Änderung (unterstützt die Defibrillation).');
      // Kurzinfusion über 10–20 min: Frequenzsenkung, Hypotonie (Vasodilatation); Terminierung über das Szenario
      const tachy = s.rhythm === 'VT' || s.rhythm === 'SVT' || s.rhythm === 'AF' || s.rhythm === 'AFL' || s.rhythm === 'ST';
      const hr = tachy ? clamp(s.hr * 0.85, 40, 250) : clamp(s.hr - 5, 30, 250);
      return { drug, steps: [{ atS: 60, durS: 600, p: { hr, rhythm: sinusFor(s.rhythm, hr), sys: clamp(s.sys - 10, 40, 230), dia: clamp(s.dia - 5, 20, 130) } }],
        note: tachy ? 'Kurzinfusion: Frequenz sinkt über ~10 min um etwa 15 %, Blutdruck leicht fallend.' : 'Kurzinfusion: leichte Frequenz- und Blutdrucksenkung.' };
    }
    case 'atropin': {
      if (arrest) return none('Kreislaufstillstand: keine Wirkung (nicht empfohlen).');
      if (INFRANODAL.includes(s.rhythm)) return none('Infranodaler Block/Ersatzrhythmus: Atropin wirkungslos → Schrittmacher oder Adrenalin.');
      // Vagolyse: Wirkung nach 1–2 min, hält 30–60 min
      const hr = clamp(s.hr + (s.hr < 60 ? 25 : 15), 30, 130);
      return { drug, steps: [{ atS: 60, durS: 90, p: { hr, rhythm: sinusFor(s.rhythm, hr), sys: clamp(s.sys + (s.hr < 60 ? 12 : 4), 40, 230), dia: clamp(s.dia + 5, 20, 130) } }],
        note: 'Nach 1–2 min Frequenzanstieg (Vagolyse), hält 30–60 min.' };
    }
    case 'naloxon': {
      if (arrest) return none('Kreislaufstillstand: keine Wirkung – Beatmung und HLW.');
      if (s.rr > 10) return none('Keine Opioid-Atemdepression: keine Änderung.');
      // Antagonisierung nach 1–2 min i.v.: Spontanatmung, SpO₂ steigt, CO₂ fällt, Sympathikus (Entzug); HWZ kürzer als das Opioid
      return { drug, steps: [{ atS: 60, durS: 90, p: { rr: 14, spo2: Math.max(s.spo2, 95), etco2: Math.min(s.etco2, 40), hr: clamp(s.hr + 15, 30, 150), sys: clamp(s.sys + 15, 40, 200), dia: clamp(s.dia + 8, 20, 120) } }],
        note: 'Nach 1–2 min Spontanatmung (AF 14), SpO₂ steigt, etCO₂ fällt; wirkt kürzer als das Opioid.' };
    }
    case 'flumazenil': {
      // AML II: 0,5 mg i.v. bei Atemdepression durch Benzodiazepine (AF < 10, SpO₂ < 94 % trotz O₂); Wirkung nach 1–2 min, kürzer als das Benzodiazepin
      if (arrest) return none('Kreislaufstillstand: keine Wirkung – Beatmung und HLW.');
      if (s.rr >= 10 && s.spo2 >= 94) return none('Keine Atemdepression: keine Änderung (Indikation AF < 10 oder SpO₂ < 94 % trotz O₂).');
      return { drug, steps: [{ atS: 60, durS: 90, p: { rr: Math.max(s.rr, 14), spo2: Math.max(s.spo2, 95), etco2: Math.min(s.etco2, 40), hr: clamp(s.hr + 10, 30, 150), sys: clamp(s.sys + 10, 40, 200), dia: clamp(s.dia + 5, 20, 120) } }],
        note: 'Nach 1–2 min Atmung ausreichend, SpO₂ steigt; wirkt kürzer als das Benzodiazepin – überwachen (AML II: keine Wiederholung).' };
    }
    case 'urapidil': {
      // AML II hypertensiver Notfall: 5 mg i.v., Senkung um höchstens 25 % und nicht unter 160 mmHg systolisch
      if (arrest) return none('Kreislaufstillstand: keine Wirkung.');
      const sys = Math.max(160, Math.round(s.sys * 0.9));
      if (sys >= s.sys) return none('RR sys ≤ 160 mmHg: keine weitere Senkung (AML II: nicht unter 160 mmHg).');
      return { drug, steps: [{ atS: 60, durS: 180, p: { sys, dia: clamp(s.dia - Math.round((s.sys - sys) * 0.5), 40, 140) } }],
        note: `5 mg i.v.: nach 2–5 min RR sys auf ~${sys} mmHg (je Gabe etwa −10 %; insgesamt höchstens −25 % und nicht unter 160).` };
    }
    case 'morphin':
      if (arrest) return none('Kreislaufstillstand: keine Wirkung.');
      return { drug, steps: [{ atS: 120, durS: 300, p: { rr: clamp(s.rr - 3, 8, 60), hr: clamp(s.hr - 5, 30, 250), sys: clamp(s.sys - 10, 40, 230), dia: clamp(s.dia - 5, 20, 130) } }],
        note: 'Nach 2–5 min Atemfrequenz und Blutdruck leicht fallend.' };
    case 'sedierung':
      if (arrest) return none('Kreislaufstillstand: keine Wirkung.');
      return { drug, steps: [{ atS: 30, durS: 120, p: { rr: clamp(s.rr - 2, 8, 60), hr: clamp(s.hr - 5, 30, 250), sys: clamp(s.sys - 12, 40, 230), dia: clamp(s.dia - 6, 20, 130) } }],
        note: 'Nach ~1 min Blutdruck und Atemfrequenz leicht fallend.' };
    case 'sedierungMukosal':
      if (arrest) return none('Kreislaufstillstand: keine Wirkung.');
      return { drug, steps: [{ atS: 300, durS: 300, p: { rr: clamp(s.rr - 2, 8, 60), hr: clamp(s.hr - 5, 30, 250), sys: clamp(s.sys - 8, 40, 230), dia: clamp(s.dia - 4, 20, 130) } }],
        note: 'Rektal bzw. bukkal: Wirkung nach 5–10 min, Atemfrequenz und Blutdruck leicht fallend – Atmung überwachen.' };
    case 'o2':
      if (arrest) return none('Kreislaufstillstand: keine messbare Änderung.');
      if (s.spo2 >= 96) return none('SpO₂ bereits ≥ 96 % – keine Änderung (Ziel 94–98 %).');
      // Oxygenierung bessert sich in 1–3 min; bei Obstruktion/Shunt weniger
      return { drug, steps: [{ atS: 30, durS: 120, p: { spo2: clamp(s.spo2 + (s.co2Obstruction ? 4 : 6), 0, 98) } }],
        note: `SpO₂ steigt in 2–3 min um ${s.co2Obstruction ? 4 : 6} Prozentpunkte (höchstens 98 %).` };
    case 'volumen':
      if (arrest) return none('Kreislaufstillstand: keine sichtbare Änderung.');
      if (s.sys >= 100) return { drug, steps: [{ atS: 60, durS: 300, p: { sys: clamp(s.sys + 5, 40, 230) } }], note: 'Normotonie: kaum Änderung.' };
      return { drug, steps: [{ atS: 30, durS: 180, p: { sys: clamp(s.sys + 12, 40, 230), dia: clamp(s.dia + 6, 20, 130), hr: clamp(s.hr - 8, 50, 250), rhythm: sinusFor(s.rhythm, clamp(s.hr - 8, 50, 250)) } }],
        note: 'Bolus: Blutdruck steigt um ~12 mmHg, Frequenz fällt leicht – bei anhaltender Blutung nur vorübergehend.' };
    case 'bikarbonat':
      // Puffer setzt CO₂ frei: etCO₂ steigt vorübergehend, auch unter HLW
      return { drug, steps: [{ atS: 15, durS: 30, p: { etco2: clamp(s.etco2 + 10, 0, 99) } }, { atS: 120, durS: 90, p: { etco2: s.etco2 } }],
        note: 'etCO₂ steigt für 1–2 min um ~10 mmHg (CO₂ aus dem Puffer).' };
    case 'glukose': {
      if (arrest) return none('Kreislaufstillstand: keine sichtbare Änderung.');
      const bz = ctx.bz ?? null;
      if (bz === null) return none('Blutzucker in dieser Phase nicht angegeben: keine Änderung der Vitalwerte.');
      if (bz >= 70) return none(`BZ ${bz} mg/dl – keine Hypoglykämie: keine Änderung der Vitalwerte.`);
      // Hypoglykämie: 20 g Glukose i.v. heben den BZ binnen 1–2 min; die adrenerge Gegenregulation (Tachykardie,
      // Schwitzen, leichte Hypertonie) klingt über ~5–10 min ab, das Bewusstsein klart nach 1–3 min auf
      const hr = Math.max(s.hr - 25, Math.min(s.hr, 90));
      const sys = s.sys > 130 ? clamp(s.sys - 6, 40, 230) : s.sys;
      return { drug, steps: [{ atS: 60, durS: 420, p: { hr, rhythm: sinusFor(s.rhythm, hr), sys } }],
        note: `Hypoglykämie (BZ ${bz} mg/dl): nach 1–3 min klart das Bewusstsein auf; über 5–10 min lässt die Gegenregulation nach – Herzfrequenz sinkt${hr < s.hr ? ` auf ~${hr}/min` : ''}, Schwitzen hört auf. BZ nach 10–15 min kontrollieren.` };
    }
    case 'beta2': {
      if (arrest) return none('Kreislaufstillstand: keine Wirkung.');
      // inhalativ: Bronchodilatation nach 5 min, Tachykardie; Auflösen der Obstruktion steuert das Szenario
      const hr = clamp(s.hr + 15, 30, 180);
      return { drug, steps: [{ atS: 60, durS: 240, p: { hr, rhythm: sinusFor(s.rhythm, hr), spo2: clamp(s.spo2 + 3, 0, 98), rr: clamp(s.rr - 3, 10, 60) } }],
        note: 'Nach ~5 min Herzfrequenz +15, SpO₂ etwas besser, Atemfrequenz sinkt.' };
    }
    case 'adrenalinInh': {
      // AML I Krupp: 1 mg (< 3 J) bzw. 3 mg über Verneblermaske – abschwellend nach 10–30 min, Wirkdauer ~2 h (Rebound möglich)
      if (arrest) return none('Kreislaufstillstand: inhalativ wirkungslos.');
      const hr = clamp(s.hr + 10, 30, 200);
      return { drug, steps: [{ atS: 300, durS: 600, p: { hr, rhythm: sinusFor(s.rhythm, hr), spo2: clamp(s.spo2 + (s.spo2 < 95 ? 3 : 0), 0, 99), rr: clamp(s.rr - (s.rr > 24 ? 6 : 0), 10, 80) } }],
        note: 'Vernebelt: nach 10–30 min weniger Stridor und Einziehungen, Atemfrequenz sinkt, Herzfrequenz +10; Wirkdauer ~2 h (Rebound möglich).' };
    }
    case 'paracetamol': {
      // antipyretisch und analgetisch: Fieber sinkt über 30–60 min um ~1 °C, schmerzbedingte Tachykardie lässt etwas nach
      if (arrest) return none('Kreislaufstillstand: keine Wirkung.');
      const fever = s.temp1 >= 38;
      return { drug, steps: [{ atS: 900, durS: 1800, p: { ...(fever ? { temp1: Math.round((s.temp1 - 1) * 10) / 10 } : {}), hr: clamp(s.hr - (s.hr > 100 ? 8 : 0), 30, 250) } }],
        note: fever ? 'Nach 30–60 min Temperatur etwa 1 °C niedriger, Herzfrequenz etwas langsamer.' : 'Analgesie nach 15–30 min; Vitalwerte kaum verändert.' };
    }
    case 'methoxyfluran': {
      // AML II inhalativ (Penthrox): Analgesie nach 6–10 Atemzügen, hält 25–30 min; Schmerzreduktion senkt die Stressantwort
      if (arrest) return none('Kreislaufstillstand: keine Wirkung.');
      const hr = clamp(s.hr - (s.hr > 90 ? 10 : 0), 30, 250);
      return { drug, steps: [{ atS: 60, durS: 180, p: { hr, rhythm: sinusFor(s.rhythm, hr), sys: clamp(s.sys - (s.sys > 130 ? 10 : 0), 40, 230), rr: clamp(s.rr - (s.rr > 20 ? 3 : 0), 8, 60) } }],
        note: 'Nach 1–3 min Schmerzlinderung: Herzfrequenz und Atemfrequenz etwas niedriger; Wirkung 25–30 min.' };
    }
    case 'ass':
      return none('Thrombozytenaggregationshemmung: keine akute Änderung der Vitalwerte.');
    case 'antihistamin': {
      // Diphenhydramin i.v.: anticholinerg – leichte Tachykardie, Sedierung; Prednisolon wirkt erst nach Stunden.
      // Zusatztherapie der Anaphylaxie: bessert weder Blutdruck noch Atemweg rasch
      if (arrest) return none('Kreislaufstillstand: keine Wirkung.');
      const hr = clamp(s.hr + 6, 30, 200);
      return { drug, steps: [{ atS: 120, durS: 240, p: { hr, rhythm: sinusFor(s.rhythm, hr) } }],
        note: 'Diphenhydramin: nach einigen Minuten müde, Herzfrequenz etwas höher (anticholinerg); Prednisolon wirkt erst nach Stunden – Blutdruck und Atemweg bessern sich dadurch nicht, Adrenalin bleibt entscheidend.' };
    }
  }
}
