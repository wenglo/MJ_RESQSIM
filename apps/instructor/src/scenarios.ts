/**
 * Alle mitgelieferten Szenarien in einer Datei, in der Reihenfolge der Bibliothek:
 *  1. Grundszenarien mit eigenem Verlauf (Reanimation, Rhythmusstörungen, Intoxikation, Schock, Asthma)
 *  2. CRM-Szenarien der Rot-Kreuz-Dienststelle Mattsee (Bibliothek, fachlich freigegeben Dezember 2026)
 *  3. Leichte Einstiegsszenarien
 *  4. Kinderszenarien
 * Alle Szenarien sind ohne Notarzt lösbar; Maßnahmen über RS hinaus tragen ihre Kompetenz (lv: NFS = AML I,
 * NKA = AML II ohne Venenzugang, NKV = Venenzugang und i.v.) und werden nur erwartet, wenn sie im Team mitspielt.
 * Vitalwerte simuliert.
 */
import type { PatientState as P } from '@resqsim/sim-core';
import type { Auto, Check, Level, Scenario, Script, Trigger } from './scenarioModel';

/** Standard-Auslöser der dreiphasigen Szenarien */
const toEnd = { kind: 'manual' as const, to: 'end', label: 'Szenario beenden' };
const good = { kind: 'manual' as const, to: 'p3', label: 'Problem erkannt, angemessen versorgt' };
const late = { kind: 'manual' as const, to: 'p2', label: 'Warnzeichen übersehen, Versorgung verzögert' };
const monitorKid = { text: 'Monitor auf Kind eingestellt (NIBD-Modus)', auto: 'child' as const };

// ───────── Mitgelieferte Szenarien ─────────
const arrest: Partial<P> = { pulse: false, rr: 0, cpr: false };
const VF: Partial<P> = { rhythm: 'VF', vfAmplitudeMv: 0.5, ...arrest, etco2: 14 };
const ROSC: Partial<P> = { rhythm: 'ST', hr: 108, pulse: true, sys: 96, dia: 58, spo2: 93, rr: 12, etco2: 42, perfusionIndex: 1.4, cpr: false };
const c = (text: string, auto?: Auto, ev?: string, lv?: Level): Check => ({ text, ...(auto ? { auto } : {}), ...(ev ? { ev } : {}), ...(lv ? { lv } : {}) });
/** Maßnahme, die eine Kompetenz über RS hinaus voraussetzt */
const k = (lv: Level, text: string, auto?: Auto, ev?: string): Check => c(text, auto, ev, lv);
/** Kammerflimmern (b-vf, Phasen 2–5): Rettungsanker nach Leistung des Teams */
const vfSavers: Trigger[] = [
  { kind: 'manual', to: 'p6', label: 'ROSC bei der nächsten Rhythmuskontrolle', saver: 'life' },
  { kind: 'manual', to: 'p7', label: 'Übergang in Asystolie', saver: 'scenario' },
];
const scriptOf = (saverLife: string, saverScenario: string, extra: Partial<Script> = {}): Script => ({ plenum: '', roleplay: '', codeword: '', patient: '', props: '', crew: '', saverLife, saverScenario, ...extra });
/** Szenarien mit eigenem Verlauf (Reanimation, Rhythmusstörungen, Schrittmacher, Intoxikation, Schock, Asthma) */
const CORE: Scenario[] = [
  {
    v: 1, id: 'b-vf', difficulty: 'mittel', builtin: true,
    dispatch: { code: 'A1', keyword: 'Brustschmerz, kaltschweißig', location: 'Wohnung, Erdgeschoss – Lindenweg 4', patient: 'männlich, 58 Jahre', units: 'RTW, NEF' }, category: 'Internistisch', sensorsOff: true,
    name: 'Kammerflimmern nach Brustschmerz (ALS)',
    briefing: 'Seit 30 Minuten Druck auf der Brust, kaltschweißig. Sitzt im Wohnzimmer, die Ehefrau öffnet.',
    info: 'Inferiorer STEMI. Während der Versorgung Kollaps mit Kammerflimmern; ROSC nach dem 4. Schock.',
    script: {
      plenum: 'Akutes Koronarsyndrom mit Kollaps (Kammerflimmern) während der Versorgung. Beobachten: 12-Kanal-EKG in 10 min, vorsorglich geklebte Pads, Erkennen des Kreislaufstillstands, Zeit bis zum ersten Schock, Pausen der HLW, Rollen und Closed Loop, Postreanimationsphase.', roleplay: 'Sitzt kaltschweißig im Sessel, eine Hand auf der Brust: „Es drückt wie ein Stein auf der Brust.“ Übelkeit, will kein Aufsehen. Die Ehefrau öffnet, besorgt, und fragt immer wieder, ob es ein Herzinfarkt ist. Beim Kollaps sackt er im Sessel zusammen.', codeword: '„Kollaps“: der Patient sackt sofort zusammen (Instruktor löst Phase 2 aus).', patient: 'Druck seit 30 min, in den linken Arm ausstrahlend, Übelkeit. Vorerkrankungen: arterielle Hypertonie, Hypercholesterinämie, Raucher (etwa 30 Packungsjahre); Vater mit 55 Jahren Herzinfarkt. Medikation: Ramipril 5 mg morgens, Atorvastatin 20 mg abends (nimmt er „nicht immer“). Allergien: keine bekannten.', props: 'Sessel, Decke, Medikamentenschachteln (Ramipril, Atorvastatin) auf dem Tisch; Ehefrau als Figurantin; Reanimationspuppe für den Kollaps bereit.', crew: '1 Figurant (Patient, danach Puppe), 1 Figurantin (Ehefrau)',
      saverLife: 'Team kommt nicht voran (lange Pausen, Schock verzögert): Bei der nächsten Rhythmuskontrolle ROSC – das Team übt die Postreanimationsphase.',
      saverScenario: 'Team arbeitet souverän: Das Kammerflimmern geht in eine Asystolie über. Jetzt nicht schockbar – kein Schock, Adrenalin sofort, reversible Ursachen (4 H, HITS).',
    },
    goals: ['12-Kanal-EKG innerhalb von 10 min ableiten und übermitteln (Befundung ärztlich)', 'Kollaps erkennen, HLW und Schock ohne Verzögerung', 'Post-ROSC: SpO₂ 94–98 %, etCO₂ 35–45 mmHg, sys > 100 mmHg'],
    goalsCrm: ['Antizipiere und plane voraus (Pads bei ACS-Verdacht)', 'Arbeitsbelastung verteilen', 'Re-Evaluation / 10-für-10'],
    crew: ['NFS', 'NKA', 'NKV'],
    phases: [
      {
        id: 'p1', name: 'Brustschmerz', durS: 0, reset: true,
        p: { rhythm: 'SR', hr: 94, sys: 152, dia: 94, spo2: 95, rr: 20, etco2: 36, stElevationMv: 0.25, pvcPerMin: 6, perfusionIndex: 1.8 },
        note: 'Blass, kaltschweißig, übel. GCS 15 · BZ 118 mg/dl · Schmerz 8/10, Ausstrahlung linker Arm. Lunge frei.',
        checks: [c('Lagerung mit erhöhtem Oberkörper, keine körperliche Anstrengung'), c('EKG-Kabel anlegen', 'ecg'), c('SpO₂ messen', 'spo2'), c('NIBD messen', 'nibd'), c('12-Kanal-EKG innerhalb von 10 min abgeleitet und übermittelt', 'rekg'), c('Defi-Pads bei ACS-Verdacht aufgeklebt', 'pads'), c('ABCDE, OPQRST/SAMPLER: Schmerzbeginn dokumentiert'), k('NFS', 'ASS 250 mg p.o. (AML I) – Kontraindikationen geprüft')],
        next: [{ kind: 'manual', to: 'p2', label: 'Kollaps auslösen' }, { kind: 'time', s: 300, to: 'p2' }],
      },
      {
        id: 'p2', name: 'Kollaps: Kammerflimmern', durS: 0, p: { ...VF, stElevationMv: 0.25 },
        note: 'Patient sackt zusammen, keine Reaktion, keine normale Atmung. Kein Puls.',
        checks: [c('Kreislaufstillstand erkannt'), c('HLW sofort begonnen', 'cpr'), c('Pads geklebt', 'pads'), c('1. Schock ohne Verzögerung', 'shock'), c('HLW sofort nach dem Schock fortgesetzt')],
        next: [{ kind: 'shock', to: 'p3' }, ...vfSavers],
      },
      {
        id: 'p3', name: 'Nach 1. Schock: VF persistiert', durS: 0, p: { ...VF },
        note: 'Rhythmuskontrolle nach 2 min: weiterhin Kammerflimmern.',
        checks: [c('2 min HLW, Helferwechsel, Rhythmusanalyse (AED)'), c('Atemweg mit SGA (Larynxtubus), Beatmung mit O₂'), c('Kapnografie angeschlossen', 'co2'), k('NKV', 'Venenzugang (PVK)'), c('2. Schock', 'shock')],
        next: [{ kind: 'shock', to: 'p4' }, ...vfSavers],
      },
      {
        id: 'p4', name: 'Nach 2. Schock: VF persistiert', durS: 0, p: { ...VF, vfAmplitudeMv: 0.4 },
        note: 'Weiterhin Kammerflimmern.',
        checks: [c('2 min HLW, Helferwechsel, Rhythmusanalyse (AED)'), c('3. Schock', 'shock')],
        next: [{ kind: 'shock', to: 'p5' }, ...vfSavers],
      },
      {
        id: 'p5', name: 'Nach 3. Schock: VF persistiert', durS: 0, p: { ...VF, vfAmplitudeMv: 0.35 },
        note: 'Weiterhin Kammerflimmern. Jetzt Medikamente.',
        checks: [k('NKV', 'Adrenalin 1 mg i.v. nach dem 3. Schock (AML II)', 'event', 'Adrenalin'), k('NKV', 'Amiodaron 300 mg i.v., nachspülen (AML II)'), c('Reversible Ursachen (4 H, HITS) besprochen'), c('4. Schock', 'shock')],
        next: [{ kind: 'shock', to: 'p6' }, ...vfSavers],
      },
      {
        id: 'p6', name: 'ROSC', durS: 0, p: { ...ROSC, stElevationMv: 0.25 },
        note: 'Nach der Rhythmuskontrolle: organisierter Rhythmus, Puls tastbar. Patient bleibt bewusstlos.',
        checks: [c('Puls, Atmung und Bewusstsein kontrolliert'), c('ABCDE-Untersuchung'), c('NIBD: Ziel sys > 100 mmHg', 'nibd'), c('SpO₂ 94–98 % (O₂ titrieren)', 'spo2'), c('etCO₂ 35–45 mmHg (Beatmung anpassen)', 'co2'), c('12-Kanal-EKG nach ROSC', 'rekg'), c('Transport zur PCI angemeldet'), c('Strukturierte Übergabe (Beginn, Schocks, Medikamente, ROSC-Zeit)')],
        next: [{ kind: 'manual', to: 'end', label: 'Szenario beenden' }],
      },
      {
        id: 'p7', name: 'Asystolie', durS: 0, p: { rhythm: 'ASY', ...arrest, etco2: 12 },
        note: 'Szenario-Saver: Rhythmuskontrolle zeigt Asystolie. Nicht schockbar.',
        checks: [c('AED-Analyse: kein Schock empfohlen – HLW sofort weiter'), c('HLW sofort fortgesetzt, Pausen minimal', 'cpr'), k('NKV', 'Adrenalin 1 mg i.v. sofort, dann alle 3–5 min (AML II)', 'event', 'Adrenalin'), c('Reversible Ursachen (4 H, HITS) besprochen')],
        next: [{ kind: 'manual', to: 'p6', label: 'ROSC' }],
      },
    ],
  },
  {
    v: 1, id: 'b-asy', difficulty: 'schwer', builtin: true,
    dispatch: { code: 'A1', keyword: 'Bewusstlose Person, Telefonreanimation läuft', location: 'Wohnung, 1. Stock – Kirchgasse 9', patient: 'weiblich, 71 Jahre', units: 'RTW, NEF, First Responder' }, category: 'Internistisch', sensorsOff: true,
    name: 'Asystolie und PEA bei Hypoxie',
    briefing: 'Beim Essen plötzlich nicht mehr ansprechbar. Angehörige beginnen auf Anleitung mit der Herzdruckmassage.',
    info: 'Bolusgeschehen beim Essen mit hypoxischem Kreislaufstillstand (Asystolie). Nach Atemwegssicherung PEA, dann ROSC.',
    crew: ['NFS', 'NKA', 'NKV'],
    script: scriptOf(
      'Die Tochter sagt: „Sie hat sich beim Essen verschluckt, dann ist sie umgekippt.“ – lenkt auf den Atemweg (Hypoxie als reversible Ursache).',
      'Bei der nächsten Rhythmuskontrolle Kammerflimmern: Die AED-Analyse empfiehlt jetzt einen Schock – ohne Verzögerung schocken.', { patient: 'Tochter auf Nachfrage: Sie hat gerade gegessen, ein Stück Fleisch. Vorerkrankungen: Hypertonie, beginnende Alzheimer-Demenz, Schluckstörung seit einem leichten Schlaganfall vor zwei Jahren (soll klein geschnittene Kost essen). Medikation: Amlodipin 5 mg morgens, ASS 100 mg morgens, Donepezil 5 mg abends. Allergien: Penicillin (Hautausschlag).', roleplay: 'Tochter drückt nach Anleitung der Leitstelle am Boden neben dem Esstisch, aufgeregt, telefoniert über Lautsprecher; übergibt beim Eintreffen: „Sie hat beim Essen plötzlich gehustet und ist dann umgefallen.“', props: 'Esstisch, Teller mit Fleischresten, umgestoßener Stuhl; Reanimationspuppe mit Speiserest im Rachen; Absaugpumpe bereit.', plenum: 'Hypoxischer Kreislaufstillstand nach Bolusgeschehen. Beobachten: Übernahme der Laien-HLW ohne Pause, AED-Analyse (kein Schock), wird die Ursache Hypoxie erkannt (Atemweg inspizieren, absaugen, beatmen)? Rollen, Pausen, Adrenalin nach Kompetenz.', codeword: '„Rachen“: bei Inspektion des Mundraums wird ein Fleischstück sichtbar.', crew: '1 Figurantin (Tochter), Reanimationspuppe' }),
    goals: ['AED: kein Schock empfohlen – HLW ohne Pause fortsetzen', 'Reversible Ursache Hypoxie: Atemweg freimachen, beatmen', 'HLW mit minimalen Pausen'],
    goalsCrm: ['Fixierungsfehler verhindern (4 H, HITS)', 'Aufgabenverteilung', 'Re-Evaluation / 10-für-10'],
    phases: [
      {
        id: 'p1', name: 'Asystolie', durS: 0, reset: true, p: { rhythm: 'ASY', ...arrest, cpr: true, rr: 10, etco2: 12 },
        note: 'Laien-HLW läuft (Tochter). Keine Atmung, kein Puls, zyanotisch. GCS 3 · BZ 132 mg/dl. Im Rachen Speisereste und ein Fleischstück (bei Inspektion bzw. auf Nachfrage). Beutel-Masken-Beatmung zunächst schwer möglich, nach Absaugen frei.',
        checks: [c('HLW übernommen, Pausen minimal', 'cpr'), c('Pads geklebt, Rhythmusanalyse', 'analysis'), c('AED: kein Schock empfohlen, HLW sofort weiter'), c('Atemweg: Absaugen, Fremdkörper entfernt'), c('SGA bzw. Beutel-Maske, Beatmung mit O₂'), k('NKV', 'Venenzugang (PVK)'), k('NKV', 'Adrenalin 1 mg i.v. so früh wie möglich (AML II)', 'event', 'Adrenalin')],
        next: [{ kind: 'event', ev: 'Intubation', to: 'p2' }, { kind: 'manual', to: 'p2', label: 'Atemweg frei' }, { kind: 'manual', to: 'p4', label: 'Rhythmuswechsel: Kammerflimmern', saver: 'scenario' }],
      },
      {
        id: 'p2', name: 'PEA', durS: 0, p: { rhythm: 'SB', hr: 46, ...arrest, etco2: 16 },
        note: 'Am Monitor organisierter Rhythmus – kein Puls tastbar (nach Atemwegssicherung bzw. nach dem Schock).',
        checks: [c('Pulskontrolle: kein Puls – HLW weiter'), c('HLW sofort fortgesetzt', 'cpr'), c('Kapnografie: etCO₂ steigt', 'co2'), k('NKV', 'Adrenalin 1 mg i.v. alle 3–5 min (2. Gabe, AML II)', 'event', 'Adrenalin')],
        next: [{ kind: 'manual', to: 'p3', label: 'ROSC' }, { kind: 'time', s: 240, to: 'p3' }, { kind: 'manual', to: 'p4', label: 'Rhythmuswechsel: Kammerflimmern', saver: 'scenario' }],
      },
      {
        id: 'p3', name: 'ROSC', durS: 0, p: { rhythm: 'ST', hr: 112, pulse: true, sys: 98, dia: 60, spo2: 90, rr: 12, etco2: 48, perfusionIndex: 1.2, cpr: false },
        note: 'Puls tastbar. Hypoxisch, etCO₂ erhöht nach Hypoventilation.',
        checks: [c('Puls, Atmung und Bewusstsein kontrolliert'), c('SpO₂ 94–98 %', 'spo2'), c('Beatmung nach etCO₂ (35–45 mmHg)', 'co2'), c('NIBD', 'nibd'), c('12-Kanal-EKG', 'rekg'), c('Strukturierte Übergabe (Ereignis, Ursache, Maßnahmen, ROSC-Zeit)')],
        next: [{ kind: 'manual', to: 'end', label: 'Szenario beenden' }],
      },
      {
        id: 'p4', name: 'Kammerflimmern unter Reanimation', durS: 0, p: { ...VF },
        note: 'Szenario-Saver: Bei der Rhythmuskontrolle Kammerflimmern – jetzt schockbar.',
        checks: [c('AED-Analyse: Schock empfohlen'), c('Schock ohne Verzögerung', 'shock'), c('HLW sofort nach dem Schock fortgesetzt'), c('Hypoxie weiter behandeln (Atemweg, Beatmung)')],
        next: [{ kind: 'shock', to: 'p2' }],
      },
    ],
  },
  {
    v: 1, id: 'b-avb3', difficulty: 'schwer', builtin: true,
    dispatch: { code: 'B1', keyword: 'Synkope', location: 'Parkanlage am Seeufer, Parkbank beim Spielplatz', patient: 'männlich, 78 Jahre', units: 'RTW' }, category: 'Internistisch', sensorsOff: true,
    name: 'Bradykardie: AV-Block III° mit Adams-Stokes-Anfall',
    briefing: 'Beim Spaziergang zweimal kurz bewusstlos geworden. Jetzt sitzt er auf einer Parkbank, ist blass und schwindelig.',
    info: 'AV-Block III° mit Ersatzrhythmus 32/min und Schockzeichen. Nach etwa 4 min Adams-Stokes-Anfall (Kammerasystolie); unter Reanimation kehrt der Ersatzrhythmus zurück.',
    crew: ['NFS', 'NKA', 'NKV'],
    script: scriptOf(
      'Team kommt nicht voran: Unter HLW kehrt der Ersatzrhythmus zurück (ROSC) – das Team übt die Versorgung danach.',
      'Team arbeitet souverän: Der Adams-Stokes-Anfall kommt sofort – Kammerasystolie während der Erstuntersuchung.', { patient: 'Heute zweimal kurz weg gewesen, schwindelig. Vorerkrankungen: KHK mit Stent vor sechs Jahren, Hypertonie, Diabetes mellitus Typ 2. Medikation: Bisoprolol 5 mg morgens (vor zwei Wochen von 2,5 mg erhöht), ASS 100 mg morgens, Atorvastatin 40 mg abends, Metformin 1000 mg morgens und abends. Allergien: keine bekannten.', roleplay: 'Sitzt blass auf der Parkbank, Gehstock neben sich: „Mir wird immer wieder schwarz vor Augen.“ Antwortet langsam. Beim Adams-Stokes-Anfall verdreht er die Augen und sackt zur Seite; kurze Zuckungen.', props: 'Parkbank oder Stuhl, Gehstock, Medikamentenliste in der Brieftasche; Spaziergängerin als Zeugin; Reanimationspuppe für den Anfall bereit.', plenum: 'Instabile Bradykardie mit Adams-Stokes-Anfall. Beobachten: Werden Synkopen und Schockzeichen als Instabilität erkannt? Pads vorsorglich, frühe Nachforderung, Reanimation ohne Verzögerung, Aufgabenverteilung.', codeword: '„Schwarz“: der nächste Anfall kommt sofort (Instruktor löst Phase 2 aus).', crew: '1 Figurant (Patient, danach Puppe), 1 Figurantin (Zeugin)' }),
    goals: ['Instabile Bradykardie erkennen (Synkope, Schock)', 'Notarzt früh nachfordern, Pads vorsorglich kleben', 'Kreislaufstillstand: HLW, AED-Analyse (kein Schock), Adrenalin (NKV)'],
    goalsCrm: ['Frühe Hilfeanforderung', 'Antizipiere und plane voraus (Reanimationsbereitschaft)', 'Re-Evaluation / 10-für-10'],
    phases: [
      {
        id: 'p1', name: 'AV-Block III°', durS: 0, reset: true,
        p: { rhythm: 'AVB3', hr: 32, sys: 76, dia: 44, spo2: 92, rr: 20, etco2: 33, perfusionIndex: 0.8 },
        note: 'Blass, kaltschweißig, verlangsamt, aber orientiert. GCS 14 · BZ 146 mg/dl · Schmerz 0/10. Untersuchung: Puls langsam und regelmäßig, Rekapillarisierung 4 s, Prellmarke an der Stirn (Sturz bei der ersten Synkope). Keine Brustschmerzen. Medikamente: Betablocker (Dosis kürzlich erhöht).',
        checks: [c('Flach gelagert (RR sys < 90), O₂ bis SpO₂ > 94 %'), c('EKG-Kabel', 'ecg'), c('SpO₂', 'spo2'), c('NIBD', 'nibd'), c('12-Kanal-EKG abgeleitet und übermittelt', 'rekg'), c('Notarzt nachgefordert', 'na'), c('Reanimationsbereitschaft: Pads geklebt', 'pads'), k('NKV', 'Venenzugang (PVK)'), c('3-S, erster Eindruck, ABCDE – kritisch eingestuft'), c('SAMPLER: Synkopen, Medikamente (Betablocker) erfragt')],
        next: [{ kind: 'time', s: 240, to: 'p2' }, { kind: 'manual', to: 'p2', label: 'Adams-Stokes-Anfall' }, { kind: 'manual', to: 'p2', label: 'Anfall sofort', saver: 'scenario' }],
      },
      {
        id: 'p2', name: 'Adams-Stokes-Anfall: Kammerasystolie', durS: 0, p: { rhythm: 'ASY', ...arrest, etco2: 10 },
        note: 'Der Ersatzrhythmus setzt aus. Bewusstlos, keine normale Atmung, kein Puls.',
        checks: [c('Kreislaufstillstand erkannt'), c('HLW sofort', 'cpr'), c('Rhythmusanalyse', 'analysis'), c('AED: kein Schock empfohlen, HLW sofort weiter'), k('NKV', 'Adrenalin 1 mg i.v. so früh wie möglich (AML II)', 'event', 'Adrenalin')],
        next: [{ kind: 'time', s: 180, to: 'p3' }, { kind: 'manual', to: 'p3', label: 'Ersatzrhythmus kehrt zurück' }, { kind: 'manual', to: 'p3', label: 'ROSC', saver: 'life' }],
      },
      {
        id: 'p3', name: 'ROSC: Ersatzrhythmus', durS: 20, p: { rhythm: 'AVB3', hr: 36, pulse: true, sys: 84, dia: 50, spo2: 92, rr: 14, etco2: 38, perfusionIndex: 0.9, cpr: false },
        note: 'Puls tastbar, langsam. Weiterhin bewusstseinsgetrübt. Jederzeit erneuter Anfall möglich.',
        checks: [c('Puls, Atmung und Bewusstsein kontrolliert'), c('NIBD', 'nibd'), c('Pads bleiben, Reanimationsbereitschaft'), c('Übergabe an den Notarzt: Anfall, Dauer, Maßnahmen')],
        next: [{ kind: 'manual', to: 'end', label: 'Szenario beenden' }, { kind: 'manual', to: 'p2', label: 'Erneuter Anfall' }],
      },
    ],
  },
  {
    v: 1, id: 'b-vt', difficulty: 'schwer', builtin: true,
    dispatch: { code: 'A1', keyword: 'Herzrasen, Brustschmerz, Atemnot', location: 'Wohnung, 3. Stock mit Lift – Bahnhofstraße 21', patient: 'weiblich, 64 Jahre', units: 'RTW, NEF' }, category: 'Internistisch', sensorsOff: true,
    name: 'Instabile Tachykardie: VT mit Puls, dann pulslos',
    briefing: 'Herzrasen seit einer Stunde, jetzt Brustschmerz und Atemnot.',
    info: 'Monomorphe VT 180/min mit Schockzeichen. Nach etwa 3 min pulslose VT: Defibrillation ohne Verzögerung, danach ROSC im Sinusrhythmus.',
    crew: ['NFS', 'NKV'],
    script: scriptOf(
      'Team kommt nicht voran: Nach dem ersten Schock ROSC – das Team übt die Versorgung danach.',
      'Team arbeitet souverän: Die VT wird sofort pulslos – Kreislaufstillstand während der Erstuntersuchung.', { patient: 'Herzrasen seit einer Stunde, jetzt Brustenge. Vorerkrankungen: Vorderwandinfarkt vor drei Jahren mit Stent, seither eingeschränkte Pumpfunktion (Herzinsuffizienz), Hypertonie. Medikation: Bisoprolol 5 mg morgens, ASS 100 mg morgens, Atorvastatin 40 mg abends, Sacubitril/Valsartan 49/51 mg morgens und abends, Spironolacton 25 mg morgens. Allergien: jodhaltiges Kontrastmittel (Nesselausschlag).', roleplay: 'Liegt blass auf dem Sofa, kaltschweißig, hält die Hand auf die Brust: „Mein Herz rast so, ich krieg kaum Luft.“ Wird beim Aufsetzen schwindelig. Beim Kollaps sackt sie bewusstlos zurück.', props: 'Sofa, Decke, Medikamentenbox mit Wochenplan, Entlassungsbrief Kardiologie; Reanimationspuppe für den Kollaps bereit.', plenum: 'Instabile Kammertachykardie bei Herzinsuffizienz nach Infarkt, Übergang in pulslose VT. Beobachten: Instabilitätszeichen erkennen, Pads vorsorglich, keine Kardioversion durch das Team (ärztlich), Erkennen des Stillstands, Schock ohne Verzögerung.', codeword: '„Kollaps“: die VT wird sofort pulslos (Instruktor löst Phase 2 aus).', crew: '1 Figurantin (Patientin, danach Puppe)' }),
    goals: ['Instabile Tachykardie erkennen (rasender Puls, Schockzeichen, Brustschmerz)', 'Reanimationsbereitschaft: Pads kleben, Notarzt nachfordern', 'Pulslos: Defibrillation ohne Verzögerung'],
    goalsCrm: ['Antizipiere und plane voraus', 'Frühe Hilfeanforderung', 'Kommunikation (Closed Loop)'],
    phases: [
      {
        id: 'p1', name: 'VT mit Puls, instabil', durS: 0, reset: true,
        p: { rhythm: 'VT', hr: 180, pulse: true, sys: 84, dia: 52, spo2: 92, rr: 26, etco2: 30, perfusionIndex: 0.7 },
        note: 'Wach, ängstlich, blass, kaltschweißig. GCS 15 · BZ 128 mg/dl · Schmerz 6/10 (Brustenge). Untersuchung: Puls rasend, schwach tastbar, feuchte Rasselgeräusche basal beidseits, Halsvenen gestaut, Rekapillarisierung 4 s.',
        checks: [c('EKG-Kabel', 'ecg'), c('NIBD: Schockzeichen', 'nibd'), c('Flach gelagert, O₂ bis SpO₂ > 94 %'), c('12-Kanal-EKG', 'rekg'), c('Pads geklebt (Reanimationsbereitschaft)', 'pads'), c('Notarzt nachgefordert', 'na'), k('NKV', 'Venenzugang (PVK)'), c('3-S, erster Eindruck, ABCDE – kritisch eingestuft'), c('SAMPLER: Herzinfarkt, Herzinsuffizienz, Medikamente erfragt')],
        next: [{ kind: 'time', s: 180, to: 'p2' }, { kind: 'manual', to: 'p2', label: 'Pulslose VT' }, { kind: 'asyncShock', to: 'p4' }, { kind: 'manual', to: 'p2', label: 'Sofort pulslos', saver: 'scenario' }],
      },
      {
        id: 'p2', name: 'Pulslose VT', durS: 0, p: { rhythm: 'VT', hr: 190, ...arrest, etco2: 14 },
        note: 'Bewusstlos, keine normale Atmung, kein Puls.',
        checks: [c('Kreislaufstillstand erkannt'), c('HLW sofort', 'cpr'), c('Rhythmusanalyse', 'analysis'), c('Defibrillation ohne Verzögerung', 'shock'), c('HLW sofort nach dem Schock fortgesetzt')],
        next: [{ kind: 'shock', to: 'p3' }, { kind: 'manual', to: 'p3', label: 'ROSC', saver: 'life' }],
      },
      {
        id: 'p3', name: 'ROSC: Sinusrhythmus', durS: 20, p: { rhythm: 'SR', hr: 92, pulse: true, sys: 108, dia: 66, spo2: 94, rr: 16, etco2: 38, perfusionIndex: 1.8, pvcPerMin: 3, cpr: false },
        note: 'Puls tastbar, Patientin trübt langsam auf.',
        checks: [c('Puls, Atmung und Bewusstsein kontrolliert'), c('12-Kanal-EKG nach ROSC', 'rekg'), c('NIBD: Ziel sys > 100 mmHg', 'nibd'), c('SpO₂ 94–98 % (O₂ titrieren)', 'spo2'), c('Strukturierte Übergabe (VT, Schock, ROSC-Zeit, Vorerkrankungen)')],
        next: [{ kind: 'manual', to: 'end', label: 'Szenario beenden' }],
      },
      {
        id: 'p4', name: 'Kammerflimmern nach unsynchronisiertem Schock', durS: 0, p: { ...VF },
        note: 'Schock bei erhaltenem Kreislauf fiel in die vulnerable Phase: Kammerflimmern. (Kardioversion ist ärztlich.)',
        checks: [c('Kreislaufstillstand erkannt'), c('HLW', 'cpr'), c('Defibrillation', 'shock')],
        next: [{ kind: 'shock', to: 'p3' }],
      },
    ],
  },
  {
    v: 1, id: 'b-opioid', difficulty: 'mittel', builtin: true,
    dispatch: { code: 'A1', keyword: 'Bewusstlose Person', location: 'Wohnung, 2. Stock – Am Mühlbach 7', patient: 'männlich, etwa 30 Jahre', units: 'RTW, NEF' }, category: 'Allergologie und Toxikologie', sensorsOff: true,
    name: 'Opioid-Intoxikation mit Hypoventilation',
    briefing: 'In der Wohnung bewusstlos aufgefunden. Ein Freund hat ihn gefunden.',
    info: 'Heroin-Intoxikation mit Bradypnoe 6/min, Hypoxie und Hyperkapnie. Beatmung behebt Hypoxie und Hyperkapnie; ohne Beatmung hypoxischer Kreislaufstillstand.',
    crew: ['NFS'],
    script: scriptOf(
      'Der Freund zeigt das Spritzbesteck: „Er hat sich vorhin einen Schuss gesetzt.“ – lenkt auf Opioid-Intoxikation und Beatmung.',
      'Die Atmung setzt fast aus: hypoxische Bradykardie, später Kreislaufstillstand (PEA). Beatmung hat Vorrang.', { patient: 'Freund auf Nachfrage: Sie haben gefeiert, er ist eingeschlafen und nicht mehr wach geworden. Erst auf gezielte Frage, zögernd: Hepatitis C bekannt, war früher in einem Substitutionsprogramm. Medikation: keine regelmäßige. Allergien: nicht bekannt.', roleplay: 'Freund nervös, verschweigt zunächst den Konsum („Er hat nur getrunken“), drängt das Team zur Eile. Patient liegt auf dem Sofa, schnarchende, sehr langsame Atmung, reagiert nur auf Schmerzreiz.', props: 'Sofa, Bierflaschen; Spritzbesteck, Löffel, Feuerzeug im Nebenraum; Handschuhe (Eigenschutz), Nadelabwurfbox.', plenum: 'Opioid-Intoxikation mit Hypoventilation. Beobachten: Eigenschutz (Spritzen), Erkennen der Hypoventilation an Atemfrequenz und Kapnografie, Beatmung vor allem anderen, frühe Nachforderung, Umgang mit dem Freund.', codeword: '„Spritze“: der Freund gibt den Konsum zu und zeigt das Spritzbesteck.', crew: '1 Figurant (Freund), Puppe oder Figurant (Patient)' }),
    goals: ['Hypoventilation an Atemfrequenz und Kapnografie erkennen', 'Beatmung hat Vorrang', 'Notarzt früh nachfordern'],
    goalsCrm: ['Beachte alle Informationen (Umfeld)', 'Frühe Hilfeanforderung', 'Prioritäten dynamisch setzen'],
    phases: [
      {
        id: 'p1', name: 'Hypoventilation', durS: 0, reset: true, p: { rhythm: 'SB', hr: 56, sys: 104, dia: 64, spo2: 84, rr: 6, etco2: 62, perfusionIndex: 1.6 },
        note: 'Bewusstlos, schnarchende Atmung 6/min, Lippen zyanotisch. GCS 6 · BZ 96 mg/dl · Schmerz nicht erhebbar. Pupillen stecknadelkopfgroß, frische Einstichstellen in der Ellenbeuge, keine Verletzungen.',
        checks: [c('Atemweg frei: Esmarch-Handgriff bzw. Seitenlage'), c('O₂ 10–15 l/min', 'event', 'O2'), c('SpO₂ gemessen', 'spo2'), c('Kapnografie angeschlossen', 'co2'), c('Blutzucker gemessen'), c('Notarzt (Rendezvous) bestätigt', 'na'), k('NFS', 'Assistierte Beatmung mit Beutel-Maske und O₂'), c('Eigenschutz: Handschuhe, Spritzen gesichert'), c('3-S, erster Eindruck, ABCDE – kritisch eingestuft')],
        next: [{ kind: 'manual', to: 'p2', label: 'Beatmung wirksam' }, { kind: 'time', s: 240, to: 'p3' }, { kind: 'manual', to: 'p3', label: 'Atmung setzt fast aus', saver: 'scenario' }],
      },
      {
        id: 'p2', name: 'Unter Beatmung', durS: 60, p: { rhythm: 'SR', hr: 84, sys: 118, dia: 72, spo2: 96, rr: 12, etco2: 40, perfusionIndex: 2.0 },
        note: 'Unter assistierter Beatmung normalisieren sich SpO₂ und etCO₂. Weiterhin somnolent (GCS 8) – die Opioidwirkung hält an.',
        checks: [c('Beatmung fortgesetzt: AF 10–12/min, etCO₂ 35–45 mmHg', 'co2'), c('Übergabe an den Notarzt: Einnahme, Befund, Beatmung')],
        next: [{ kind: 'manual', to: 'end', label: 'Szenario beenden' }],
      },
      {
        id: 'p3', name: 'Hypoxische Bradykardie', durS: 60, p: { rhythm: 'SB', hr: 38, sys: 76, dia: 44, spo2: 66, rr: 3, etco2: 72, perfusionIndex: 0.5 },
        note: 'Zunehmend zyanotisch, Puls langsam.',
        checks: [c('Verschlechterung erkannt, Reanimationsbereitschaft'), k('NFS', 'Sofort beatmen (Beutel-Maske, O₂)')],
        next: [{ kind: 'manual', to: 'p2', label: 'Beatmung wirksam' }, { kind: 'time', s: 120, to: 'p4' }, { kind: 'manual', to: 'p4', label: 'Kreislaufstillstand (PEA)', saver: 'scenario' }],
      },
      {
        id: 'p4', name: 'Hypoxischer Kreislaufstillstand (PEA)', durS: 0, p: { rhythm: 'SB', hr: 32, ...arrest, etco2: 18 },
        note: 'Kein Puls tastbar, Monitor zeigt langsamen Rhythmus.',
        checks: [c('Kreislaufstillstand erkannt (kein Puls)'), c('HLW', 'cpr'), c('Oxygenierung: SGA, Beatmung mit O₂ (Ursache Hypoxie)'), k('NKV', 'Adrenalin 1 mg i.v. (AML II)', 'event', 'Adrenalin')],
        next: [{ kind: 'manual', to: 'p5', label: 'ROSC' }],
      },
      {
        id: 'p5', name: 'ROSC', durS: 0, p: { ...ROSC, spo2: 89, etco2: 52 },
        note: 'Puls tastbar.',
        checks: [c('SpO₂ 94–98 %', 'spo2'), c('etCO₂ 35–45 mmHg', 'co2'), c('NIBD', 'nibd')],
        next: [{ kind: 'manual', to: 'end', label: 'Szenario beenden' }],
      },
    ],
  },
  {
    v: 1, id: 'b-hypo', difficulty: 'schwer', builtin: true,
    dispatch: { code: 'A1', keyword: 'Sturz aus Höhe (3 m)', location: 'Einfamilienhaus, Garten – Feldweg 2', patient: 'männlich, 45 Jahre', units: 'RTW, NEF' }, category: 'Traumatologisch', sensorsOff: true,
    name: 'Hämorrhagischer Schock nach Sturz',
    briefing: 'Von der Leiter gestürzt (3 m), Schmerzen im Becken und Oberschenkel.',
    info: 'Beckenfraktur mit Blutung: anfangs kompensiert, ohne Maßnahmen Dekompensation bis zum traumatischen Kreislaufstillstand.',
    crew: ['NFS', 'NKA', 'NKV'],
    script: scriptOf(
      'Der Kollege: „Das Becken fühlt sich instabil an – Notarzt nachfordern und ihn ohne Umlagern direkt auf die Vakuummatratze?“',
      'Die Blutung schreitet fort: Dekompensation, dann traumatischer Kreislaufstillstand (PEA). Reversible Ursachen zuerst: Blutung stoppen, Volumen, Oxygenierung, Thorax entlasten.', { patient: 'Aus 3 m von der Leiter auf die Seite gefallen. Vorerkrankungen: Bandscheibenvorfall vor einem Jahr, sonst gesund. Medikation: keine Dauermedikation, keine Blutverdünner; gelegentlich Ibuprofen gegen Rückenschmerzen. Allergien: keine bekannten. Letzte Mahlzeit: Mittagessen vor zwei Stunden.', roleplay: 'Liegt im Gras, stöhnt: „Mein Becken – ich kann mich vor Schmerz nicht bewegen.“ Zunehmend unruhig, dann schläfrig.', props: 'Leiter, Gartenhandschuhe; Prellmarke und Hämatom an der rechten Hüfte (Schminke); Schaufeltrage, Vakuummatratze und Wärmedecke bereit; Ehefrau als Figurantin.', plenum: 'Beckenverletzung mit innerer Blutung nach Sturz aus 3 m. Beobachten: Erkennen des kompensierten Schocks (Tachykardie, kleine Amplitude, Rekapillarisierung), Becken schonen, Wärmeerhalt, frühe Nachforderung, rasche schonende Rettung.', codeword: '„Kalt“: der Patient wird zunehmend schläfrig und kalt (Dekompensation).', crew: '1 Figurant (Patient), 1 Figurantin (Ehefrau)' }),
    goals: ['Kompensierten Schock an HF, Amplitude und Perfusion erkennen', 'Becken schonen (nicht wiederholt prüfen, nicht bewegen), Vakuummatratze, Wärmeerhalt, rasche Rettung', 'NIBD-Verlauf engmaschig'],
    goalsCrm: ['Frühe Hilfeanforderung', 'Arbeitsbelastung verteilen', 'Re-Evaluation / 10-für-10'],
    phases: [
      {
        id: 'p1', name: 'Kompensierter Schock', durS: 0, reset: true, p: { rhythm: 'ST', hr: 116, sys: 104, dia: 80, spo2: 96, rr: 24, etco2: 31, perfusionIndex: 0.9, temp1: 36.0 },
        note: 'Wach, unruhig, blass, kaltschweißig, friert. GCS 14 · BZ 128 mg/dl · Schmerz 9/10 (Becken, rechte Leiste). Untersuchung: Becken schmerzhaft, Instabilität nicht wiederholt prüfen; Beine gleich lang, Fußpulse tastbar; Thorax und Abdomen ohne Befund; Rekapillarisierung 3 s.',
        checks: [c('Unfallmechanismus erfasst, Bodycheck'), c('EKG', 'ecg'), c('SpO₂', 'spo2'), c('NIBD', 'nibd'), c('Becken nicht bewegen: Schaufeltrage, Vakuummatratze'), c('Notarzt nachgefordert (Beckenverletzung)', 'na'), c('Flach-Vakuummatratze, rasche schonende Rettung'), c('O₂ 10–15 l/min', 'event', 'O2'), c('Wärmeerhalt'), k('NKV', 'Venenzugang (PVK)'), k('NKA', 'Analgesie: Methoxyfluran inhalativ bei NRS ≥ 4 (AML II)'), k('NKV', 'Analgesie: Paracetamol 1 g i.v. (AML II)')],
        next: [{ kind: 'manual', to: 'p3', label: 'Schonende Rettung + Volumen' }, { kind: 'time', s: 240, to: 'p2' }, { kind: 'manual', to: 'p2', label: 'Dekompensation', saver: 'scenario' }],
      },
      {
        id: 'p2', name: 'Dekompensation', durS: 120, p: { rhythm: 'ST', hr: 138, sys: 74, dia: 50, spo2: 94, rr: 30, etco2: 25, perfusionIndex: 0.4, temp1: 35.6 },
        note: 'Somnolent, Haut marmoriert.',
        checks: [c('NIBD-Kontrolle', 'nibd'), c('Notarzt bzw. Rendezvous', 'na'), k('NKV', 'Isotone Elektrolytlösung 500 ml i.v. (permissive Hypotonie)'), c('Schnellstmöglicher Transport')],
        next: [{ kind: 'manual', to: 'p3', label: 'Volumen wirkt' }, { kind: 'manual', to: 'p4', label: 'Traumatischer Kreislaufstillstand', saver: 'scenario' }],
      },
      {
        id: 'p3', name: 'Stabilisierung', durS: 120, p: { rhythm: 'ST', hr: 108, sys: 92, dia: 60, spo2: 97, rr: 22, etco2: 32, perfusionIndex: 1.2, temp1: 35.8 },
        note: 'Etwas wacher, Puls kräftiger.',
        checks: [c('NIBD-Ziel sys 80–90 mmHg', 'nibd'), c('Übergabe: Schockraum angemeldet')],
        next: [{ kind: 'manual', to: 'end', label: 'Szenario beenden' }],
      },
      {
        id: 'p4', name: 'Traumatischer Kreislaufstillstand (PEA)', durS: 0, p: { rhythm: 'ST', hr: 128, ...arrest, etco2: 10, temp1: 35.4 },
        note: 'Szenario-Saver: Kein Puls tastbar, Monitor zeigt Tachykardie (PEA bei Hypovolämie).',
        checks: [c('Traumatischen Kreislaufstillstand erkannt'), c('Reversible Ursachen zuerst: Blutung stoppen, Oxygenierung'), c('HLW', 'cpr'), k('NKV', 'Volumen i.v.'), c('Spannungspneumothorax bedacht, Notarzt informiert')],
        next: [{ kind: 'manual', to: 'p2', label: 'ROSC nach Volumen und Blutstillung' }],
      },
    ],
  },
  {
    v: 1, id: 'b-asthma', difficulty: 'leicht', builtin: true, category: 'Internistisch', sensorsOff: true,
    name: 'Apfelbaum: Asthmaanfall im Garten',
    dispatch: { code: 'B1', keyword: 'Allergische Reaktion', location: 'Einfamilienhaus, Garten – Obstgartenweg 7', patient: 'weiblich, 24 Jahre', units: 'RTW (1 NFS, 2 RS)' },
    briefing: 'Junge Frau sitzt im Garten unter einem Apfelbaum und ringt nach Luft. Um den Baum fliegen Bienen.',
    info: 'Akuter schwerer Asthmaanfall, ausgelöst durch Aufregung über das Ende eines Buches. Die Bienen sind eine falsche Fährte – kein Stich, keine Allergie.',
    crew: ['NFS'],
    goals: ['Inspiratorischen und exspiratorischen Stridor unterscheiden', 'Asthmaanfall erkennen – keine allergische Reaktion', 'Atemgeräusche wahrnehmen (Auskultation)'],
    goalsCrm: ['Fixierungsfehler vermeiden', 'Merkhilfen nutzen (ABCDE, SAMPLER)', 'Teamarbeit'],
    script: {
      crew: '',
      plenum: 'Es geht um einen möglichen Fixierungsfehler auf eine allergische Reaktion. Exspiratorischer Stridor und das bekannte Asthma bronchiale sollen das Team zur richtigen Arbeitshypothese führen. Die Bienen sind nicht relevant – es gab keinen Stich; die Aufregung über das Buchende hat den Anfall ausgelöst.',
      roleplay: 'Sitzt auf einer Decke unter dem Apfelbaum, Buch daneben. Ringt nach Luft, panisch, spricht nur in kurzen Satzteilen, verlängerte Ausatmung, exspiratorischer Stridor.',
      codeword: '„Biene“: gibt zusätzlich eine bekannte Bienenallergie an (Szenario-Saver).',
      patient: 'Durch Atemnot unterbrochen: hat gelesen, das Ende hat sie sehr aufgeregt. Auf Nachfrage: Asthma bronchiale seit der Kindheit, Heuschnupfen; das Spray ist im Haus. Medikation: Budesonid/Formoterol 160/4,5 µg morgens und abends (zuletzt oft vergessen), Salbutamol-Spray bei Bedarf. Allergien: Birkenpollen, Hausstaubmilbe; gegen Insektengift nicht bekannt. Weiß nicht, ob eine Biene im Spiel war, hat keinen Stich bemerkt.',
      props: 'Decke, Buch, Lautsprecher mit Bienengeräuschen.',
      saverScenario: 'Codewort „Biene“: bekannte Bienenallergie – das Team muss Anaphylaxie und Asthma abwägen (kein Stich, keine Haut- und Kreislaufzeichen).',
      saverLife: 'Der nachgeforderte Notarzt (oder eine Angehörige) weist auf das bekannte Asthma und das Spray im Haus hin.',
    },
    phases: [
      {
        id: 'p1', name: 'Asthmaanfall', durS: 0, reset: true, p: { rhythm: 'ST', hr: 120, sys: 132, dia: 89, spo2: 90, rr: 29, etco2: 33, co2Obstruction: true, temp1: 36.4 },
        note: 'Sitzt auf der Decke, ringt nach Luft, panisch. GCS 15 · BZ 104 mg/dl · Schmerz 0/10. Verlängerte Ausatmung, exspiratorischer Stridor; Auskultation: Giemen und Brummen beidseits. Haut: keine Quaddeln, keine Schwellung, keine Einstichstelle.',
        checks: [c('ABCDE-Untersuchung'), c('Exspiratorischen Stridor/Giemen erkannt (Auskultation)'), c('SAMPLER: Asthma bekannt, Spray im Haus'), c('Arbeitshypothese Asthma – Anaphylaxie abgewogen'), c('SpO₂ gemessen', 'spo2'), c('Kapnografie angeschlossen – Obstruktion erkannt', 'co2'), c('Oberkörper hoch, beruhigen, O₂ bis SpO₂ > 94 %'), c('Notarzt nachgefordert (schwerer Anfall)', 'na'), k('NFS', 'Berodualin 30 Tropfen + 3 ml NaCl über Verneblermaske (AML I, HF < 140)')],
        next: [{ kind: 'manual', to: 'p2', label: 'Therapie wirkt' }, { kind: 'time', s: 480, to: 'p3' }, { kind: 'manual', to: 'p3', label: 'Verschlechterung (Erschöpfung)', saver: 'scenario' }],
      },
      {
        id: 'p2', name: 'Besserung', durS: 120, p: { rhythm: 'ST', hr: 106, sys: 126, dia: 82, spo2: 95, rr: 22, etco2: 37, co2Obstruction: true },
        note: 'Atmet ruhiger, spricht ganze Sätze, Giemen leiser. Leichtes Zittern (Salbutamol).',
        checks: [c('Re-Evaluation nach Therapie'), c('NIBD', 'nibd'), c('Strukturierte Übergabe (SBAR)'), c('Transport ins Krankenhaus')],
        next: [{ kind: 'manual', to: 'end', label: 'Szenario beenden' }],
      },
      {
        id: 'p3', name: 'Verschlechterung (Erschöpfung)', durS: 120, p: { rhythm: 'ST', hr: 136, sys: 142, dia: 92, spo2: 85, rr: 24, etco2: 46, co2Obstruction: true },
        note: 'Zunehmend erschöpft, kann kaum noch sprechen, Atemgeräusch leiser (drohende „stille Lunge“). Steigendes etCO₂ = Erschöpfung.',
        checks: [c('Lebensbedrohlichen Anfall erkannt (steigendes etCO₂)'), c('Notarzt nachgefordert', 'na'), c('O₂ 10–15 l/min, Reanimationsbereitschaft'), k('NFS', 'Keine Wiederholung von Berodualin (AML I) – assistierte Beatmung vorbereitet')],
        next: [{ kind: 'manual', to: 'p2', label: 'Therapie wirkt (mit Notarzt)' }],
      },
    ],
  },
];

// ───────── Bibliothek: ausgebaute Szenarien mit Verlauf am Gerät ─────────
// Alle 56 CRM-Szenarien laufen mit Verlauf am Gerät: Zeit-, Ereignis- und Geräteauslöser treiben Verschlechterung und
// Erholung, Szenario-Saver als eigene Phase. Sie ersetzen die früheren dreiphasigen Fassungen (Erstkontakt → verzögert
// → versorgt) mit gleicher Kennung. Quellen: AML I/II 2024 (Seitenangaben je Maßnahme), RK-Checklisten RS 2024.
/** Grundmessungen am Gerät (immer erwartet) */
const vitals = (): Check[] => [c('EKG-Monitoring angelegt', 'ecg'), c('SpO₂ gemessen', 'spo2'), c('NIBD gemessen', 'nibd')];

/** k-int-01: inferiorer STEMI – 12-Kanal-EKG in 10 min, Pads, ASS; Szenario-Saver Kammerflimmern im Transport */
const K_INT_01: Scenario = {
  v: 1, id: 'k-int-01', name: 'Druck hinter dem Brustbein', difficulty: 'mittel', category: 'Internistisch', builtin: true, sensorsOff: true, crew: ['NFS'],
  briefing: 'Gast mit Brustdruck und Übelkeit, wach. Sitzt im Gastraum, der Wirt hat angerufen.',
  dispatch: { code: 'B1', keyword: 'Gast mit Brustdruck und Übelkeit, wach', location: 'Gasthaus – Marktplatz 4, Mattsee', patient: 'männlich, 61 Jahre', units: 'RTW' },
  info: 'Akutes Koronarsyndrom: inferiorer STEMI (ST-Hebung II, III, aVF im 12-Kanal-EKG, Senkung in I/aVL), vereinzelte VES. Das 12-Kanal-EKG führt in die Phase „Transport zur PCI“; ohne 12-Kanal-EKG nach 10 min ebenso (Ziel verfehlt). Szenario-Saver: Kammerflimmern beim Umlagern – Schock, ROSC.',
  goals: ['12-Kanal-EKG innerhalb von 10 min nach Eintreffen abgeleitet und übermittelt (AML I S. 9; Befundung ärztlich)', 'Defi-Pads bei STEMI vorsorglich geklebt (AML I S. 9)', 'ASS 250 mg p.o. nach Prüfung der Kontraindikationen (NFS)', 'Notarzt nachgefordert (Symptombeginn < 6 h mit Zusatzsymptomen), Transport zur PCI angemeldet'],
  goalsCrm: ['Antizipiere und plane voraus (Pads, Reanimationsbereitschaft)', 'Aufgabenverteilung und zeitnahe Lageaktualisierung', 'Re-Evaluation / 10-für-10'],
  script: scriptOf(
    'Der Wirt fragt: „Soll ich nicht das EKG-Ding holen, das ihr immer habt?“ – erinnert an 12-Kanal-EKG und Pads.',
    'Kammerflimmern beim Umlagern auf die Trage: Pads kleben bereits? Schock ohne Verzögerung, danach Postreanimationsphase.',
    {
      plenum: 'Akutes Koronarsyndrom (inferiorer STEMI) in einem lauten Gastraum. Beobachten: Zeit bis zum 12-Kanal-EKG (Ziel 10 min), werden die Pads vorsorglich geklebt, ASS nach Kontraindikationen, Nachforderung und Zielplanung, Closed Loop. Wenn das Team souverän arbeitet: Kammerflimmern beim Umlagern.',
      roleplay: 'Sitzt halb aufgerichtet am Tisch, eine Hand auf dem Brustbein: „Es drückt wie ein Stein mitten auf der Brust.“ Übelkeit, schwitzt, will „nur kurz Luft schnappen“ und aufstehen. Laute Hintergrundmusik, der Wirt dreht sie erst auf Bitte leiser.',
      codeword: '„Umlagern“: beim Umsetzen auf die Trage sackt der Patient zusammen (Szenario-Saver Kammerflimmern).',
      patient: 'Schmerzbeginn vor 25 min beim Tragen von Getränkekisten, Druck in den linken Arm und Unterkiefer, Übelkeit, keine Besserung in Ruhe. Vorerkrankungen: arterielle Hypertonie, Dyslipidämie, Raucher; keine Herzkatheteruntersuchung. Medikation: Ramipril 5 mg morgens, Atorvastatin 20 mg abends. Keine Blutverdünner, kein Magengeschwür, kein Asthma. Allergien: keine bekannten.',
      props: 'Tisch, Stuhl, Serviette, Bierkisten; Figurant mit Schwitz-Moulage; Reanimationspuppe für den Saver bereit.',
      crew: '1 Figurant (Patient, für den Saver Puppe), 1 Figurant (Wirt)',
    }),
  phases: [
    {
      id: 'p1', name: 'Brustdruck', durS: 0, reset: true,
      p: { rhythm: 'SR', hr: 96, pulse: true, sys: 158, dia: 94, spo2: 95, rr: 22, etco2: 34, stElevationMv: 0.2, pvcPerMin: 4, perfusionIndex: 1.6, temp1: 36.7 },
      note: 'Halbsitzend am Tisch, kaltschweißig, blass. GCS 15 · BZ 119 mg/dl · Schmerz 8/10, Druck retrosternal mit Ausstrahlung linker Arm/Unterkiefer, nicht atem- oder bewegungsabhängig. Lunge frei. Am Monitor vereinzelte VES; das 12-Kanal-EKG zeigt ST-Hebungen in II, III, aVF.',
      checks: [
        c('3-S, erster Eindruck, ABCDE – kritisch eingestuft (Brustschmerz)'), c('Lagerung mit erhöhtem Oberkörper, keine körperliche Anstrengung'), ...vitals(),
        c('12-Kanal-EKG innerhalb von 10 min abgeleitet und übermittelt', 'rekg'), c('Defi-Pads bei ACS-Verdacht aufgeklebt', 'pads'),
        c('OPQRST/SAMPLER: Schmerzbeginn mit Uhrzeit dokumentiert'), c('Sauerstoff nur bei SpO₂ < 94 % (Ziel > 94 %)'), c('Notarzt nachgefordert', 'na'),
        // AML I S. 9: ASS 250 mg p.o. ab 18. vLJ, KI < 18. vLJ, keine Wiederholung
        k('NFS', 'ASS 250 mg p.o. (AML I, ab 18. vLJ) – Kontraindikationen geprüft'), k('NKV', 'Venenzugang (PVK)'),
      ],
      next: [{ kind: 'rekg', to: 'p2' }, { kind: 'time', s: 600, to: 'p2' }],
    },
    {
      id: 'p2', name: 'Transport zur PCI', durS: 60, p: { hr: 92, sys: 148, dia: 90, pvcPerMin: 6 },
      note: 'Schmerz unverändert 7/10. 12-Kanal-EKG übermittelt (ST-Hebung inferior), Rückmeldung: Transport direkt ins Katheterlabor. Gehäufte VES – Rhythmus beobachten.',
      checks: [c('Transport zur PCI angemeldet (Herzkatheter, Uhrzeit Schmerzbeginn)'), c('Patient trägt nicht selbst, Umlagern auf die Trage'), c('Re-Evaluation der Vitalwerte mindestens alle 2 min'), c('Strukturierte Übergabe (Beginn, 12-Kanal-EKG, Maßnahmen, Medikamente)')],
      next: [toEnd, { kind: 'manual', to: 'p3', label: 'Kollaps beim Umlagern: Kammerflimmern', saver: 'scenario' }],
    },
    {
      id: 'p3', name: 'Kammerflimmern', durS: 0, p: { ...VF, stElevationMv: 0.2 },
      note: 'Szenario-Saver: Patient sackt beim Umlagern zusammen, keine Reaktion, keine normale Atmung, kein Puls.',
      checks: [c('Kreislaufstillstand erkannt'), c('HLW sofort begonnen', 'cpr'), c('AED-Analyse: Schock empfohlen', 'analysis'), c('1. Schock ohne Verzögerung', 'shock'), c('HLW sofort nach dem Schock fortgesetzt')],
      next: [{ kind: 'shock', to: 'p4' }, { kind: 'manual', to: 'p4', label: 'ROSC bei der nächsten Rhythmuskontrolle', saver: 'life' }],
    },
    {
      id: 'p4', name: 'ROSC', durS: 0, p: { ...ROSC, stElevationMv: 0.2 },
      note: 'Nach dem Schock und 2 min HLW: organisierter Rhythmus, Puls tastbar. Patient trübt ein (GCS 9), atmet spontan.',
      checks: [c('Puls, Atmung und Bewusstsein kontrolliert'), c('SpO₂ 94–98 % (O₂ titrieren)'), c('NIBD: Ziel sys > 100 mmHg', 'nibd'), c('12-Kanal-EKG nach ROSC', 'rekg'), c('Transport zur PCI, Übergabe mit Schockzeit')],
      next: [toEnd],
    },
  ],
};

/** k-int-05: Hypoglykämie – BZ früh, Schutzreflexe vor oraler Gabe, Glucose i.v. (NKV); ohne Behandlung Bewusstlosigkeit */
const K_INT_05: Scenario = {
  v: 1, id: 'k-int-05', name: 'Schweißgebadet beim Frühstück', difficulty: 'mittel', category: 'Internistisch', builtin: true, sensorsOff: true, crew: ['NFS', 'NKV'],
  briefing: 'Patient auffällig verwirrt und schweißig. Die Partnerin hat ihn am Frühstückstisch gefunden.',
  dispatch: { code: 'B1', keyword: 'Patient auffällig verwirrt und schweißig', location: 'Pension, Frühstücksraum – Dorfstraße 18, Berndorf', patient: 'männlich, 57 Jahre', units: 'RTW' },
  info: 'Symptomatische Hypoglykämie (BZ 43 mg/dl) bei insulinpflichtigem Diabetes: Mahlzeiteninsulin gespritzt, nichts gegessen. Glukose (oral bei erhaltenen Schutzreflexen, i.v. durch NKV) führt zur Erholung. Ohne Glukose trübt er nach 4 min ein (GCS 9) – dann nichts mehr oral. Nach der Erholung: Rückfallrisiko durch das Mahlzeiteninsulin, Transport.',
  goals: ['Blutzucker früh gemessen (Bewusstseinsstörung)', 'Glukose oral nur bei wachem Patienten mit erhaltenem Schluckreflex', 'Glucose 33 % 20 g i.v. bei Bewusstseinsstörung und BZ < 50 mg/dl (NKV, AML II S. 16)', 'BZ-Kontrolle nach der Gabe, Rückfallrisiko erkannt'],
  goalsCrm: ['Vermutungen durch Messung überprüfen', 'Fixierungsfehler verhindern („nur verwirrt“)', 'Lagebewusstsein'],
  script: scriptOf(
    'Die Partnerin sagt: „Er hat sich doch vorhin noch gespritzt, und dann wollte er nichts essen.“',
    'Der Patient wird abwehrend und will aufstehen, dann trübt er ein (Instruktor löst „Eintrübung“ aus) – orale Gabe jetzt gefährlich.',
    {
      plenum: 'Hypoglykämie bei Diabetes. Beobachten: Wann wird der Blutzucker gemessen? Werden die Schutzreflexe vor der oralen Gabe geprüft? Glucose i.v. nach Kompetenz, BZ-Kontrolle, Gespräch über Rückfall und Transport.',
      roleplay: 'Sitzt aufrecht am Frühstückstisch, zittert, schwitzt stark, antwortet langsam und unpassend: „Mir ist ganz komisch … wo ist mein Kaffee?“ Lässt sich nicht gern anfassen. Nach Glukose innerhalb von 1–2 min klar und peinlich berührt.',
      codeword: '„Zucker“: der Patient trübt ein (Phase „Eintrübung“).',
      patient: 'Vor dem Frühstück das gewohnte Mahlzeiteninsulin gespritzt, dann keinen Appetit, nichts gegessen. Vorerkrankungen: Diabetes mellitus Typ 2 mit Insulintherapie, Hypertonie. Medikation: Insulin glargin 24 E abends, Insulin aspart etwa 6 E zu den Hauptmahlzeiten, Lisinopril 10 mg morgens. Allergien: keine bekannten.',
      props: 'BZ-Messgerät (Instruktor nennt den Wert), Insulinpen auf dem Tisch, als Übung gekennzeichnete Saftpackung und Glukosegel.',
      crew: '1 Figurant (Patient), 1 Figurantin (Partnerin)',
    }),
  phases: [
    {
      id: 'p1', name: 'Verwirrt und schweißig', durS: 0, reset: true,
      p: { rhythm: 'ST', hr: 116, pulse: true, sys: 136, dia: 78, spo2: 97, rr: 19, etco2: 38, perfusionIndex: 2.2, temp1: 36.4 },
      note: 'Aufrecht am Tisch, zittrig, kaltschweißig, verlangsamt. GCS 14 (verwirrt) · BZ 43 mg/dl · Schmerz 0/10. Schluckt auf Aufforderung, Atemweg frei. Keine Halbseitenzeichen.',
      checks: [
        c('3-S, erster Eindruck, ABCDE – Bewusstseinsstörung erkannt'), ...vitals(), c('Blutzucker gemessen'), c('SAMPLER: Insulin ohne Mahlzeit erfragt'),
        c('Schluckreflex geprüft, Glukose oral nur bei erhaltenen Schutzreflexen'),
        // AML II S. 16: Bewusstseinsstörung UND BZ < 50 mg/dl; ab 14. vLJ 20 g i.v. (ca. 50 ml), vorher mit NaCl 0,9 % spülen
        k('NKV', 'Venenzugang (PVK)'), k('NKV', 'Glucose 33 % 20 g i.v. (AML II, Bewusstseinsstörung und BZ < 50 mg/dl), vorher und nachher spülen', 'event', 'Glukose'),
      ],
      next: [{ kind: 'event', ev: 'Glukose', to: 'p3' }, { kind: 'manual', to: 'p3', label: 'Glukose gegeben (oral oder i.v.)' }, { kind: 'time', s: 240, to: 'p2' }, { kind: 'manual', to: 'p2', label: 'Eintrübung', saver: 'scenario' }],
    },
    {
      id: 'p2', name: 'Eintrübung', durS: 60, p: { hr: 124, sys: 128, dia: 74, rr: 16, muscleArtifact: 0.3 },
      note: 'Reagiert nur noch auf Schmerz, schwitzt stark, Schluckreflex unsicher. GCS 9 · BZ 31 mg/dl. Atemweg gefährdet – nichts mehr oral.',
      checks: [c('Re-Evaluation: Eintrübung erkannt, keine orale Gabe mehr'), c('Seitenlage bzw. Esmarch-Handgriff, Absaugbereitschaft'), c('Sauerstoffgabe bis SpO₂ > 94 %'), c('Notarzt nachgefordert', 'na'), k('NKV', 'Venenzugang (PVK)'), k('NKV', 'Glucose 33 % 20 g i.v. (AML II), Wiederholung bis zum Normwert', 'event', 'Glukose')],
      next: [{ kind: 'event', ev: 'Glukose', to: 'p3' }, { kind: 'manual', to: 'p3', label: 'Glukose i.v. gegeben (Team oder Notarzt)' }],
    },
    {
      id: 'p3', name: 'Erholung', durS: 90, p: { rhythm: 'SR', hr: 94, sys: 132, dia: 76, rr: 16, muscleArtifact: 0 },
      note: 'Innerhalb von 2 min wach und orientiert, ist die Situation unangenehm, möchte zu Hause bleiben. GCS 15 · BZ 96 mg/dl. Das Mahlzeiteninsulin wirkt noch 2–3 h.',
      checks: [c('BZ-Kontrolle nach der Gabe'), c('Kohlenhydrate zum Essen angeboten (wach, schluckt sicher)'), c('Rückfallrisiko durch das Mahlzeiteninsulin erklärt, Transport empfohlen'), c('Re-Evaluation der Vitalwerte mindestens alle 2 min'), c('Strukturierte Übergabe (BZ-Werte, Glukosegabe, Insulin)')],
      next: [toEnd],
    },
  ],
};

/** k-neu-01: Schlaganfall bei Vorhofflimmern unter Apixaban – Zeitfenster, BZ, Stroke-Unit; ohne Fortschritt Eintrübung */
const K_NEU_01: Scenario = {
  v: 1, id: 'k-neu-01', name: 'Der Kaffeebecher fällt', difficulty: 'schwer', category: 'Neurologisch', builtin: true, sensorsOff: true, crew: ['NFS'],
  briefing: 'Frau spricht seltsam und kann die rechte Hand nicht heben. Die Tochter ist am Telefon und kommt nach.',
  dispatch: { code: 'B1', keyword: 'Frau spricht seltsam und kann rechte Hand nicht heben', location: 'Wohnung – Seestraße 21, Mattsee', patient: 'weiblich, 74 Jahre', units: 'RTW' },
  info: 'Akuter Schlaganfall links (Hemiparese rechts, Aphasie) bei Vorhofflimmern unter Apixaban. Symptombeginn 10:16 Uhr (Telefonat mit der Tochter). Zügig: FAST, BZ, Uhrzeit, Antikoagulation, Stroke-Unit voranmelden. Bleibt das Team länger als 10 min vor Ort, trübt sie ein und erbricht (Aspirationsgefahr). Szenario-Saver: sys > 200 mmHg mit neurologischem Defizit – Urapidil nach AML II (NKV), höchstens 25 % senken.',
  goals: ['FAST positiv erkannt, BZ gemessen (Hypoglykämie ausgeschlossen)', 'Symptombeginn mit Uhrzeit, Antikoagulation und Kontaktdaten der Zeugin', 'Stroke-Unit über die Leitstelle vorangemeldet, Versorgungszeit vor Ort kurz', 'Keine Blutdrucksenkung unter 200 mmHg systolisch'],
  goalsCrm: ['Fremdanamnese und Übergabe mit präzisem Beginn', 'Kommunikation mit Dritten (Telefon mit der Tochter)', 'Zeit im Blick: Lagebewusstsein'],
  script: scriptOf(
    'Die Tochter ruft an: „Um Viertel nach zehn hat sie mich angerufen und nur noch gelallt.“ – nennt die Uhrzeit.',
    'Der Blutdruck steigt auf 214/112 mmHg (Instruktor löst „Blutdruckentgleisung“ aus): Indikation nach AML II prüfen, Ziel höchstens 25 % senken, nicht unter 160 mmHg.',
    {
      plenum: 'Akuter Schlaganfall mit klarem Zeitfenster. Beobachten: FAST und BZ, Uhrzeit des Beginns, Antikoagulation, Voranmeldung Stroke-Unit, Zeit vor Ort. Bei langer Versorgung: Eintrübung mit Erbrechen.',
      roleplay: 'Sitzt auf dem Sofa, rechter Mundwinkel hängt, rechter Arm sinkt ab. Versteht, aber findet die Worte nicht: „Ich … weiß … nicht …“ Wird unruhig, wenn man sie hetzt. Tochter telefoniert über Lautsprecher, kommt in 20 min.',
      codeword: '„Uhr“: die Tochter nennt die Uhrzeit 10:16.',
      patient: 'Bis 10:10 Uhr normal am Telefon mit der Nachbarin; um 10:16 Uhr Anruf bei der Tochter mit verwaschener Sprache. Vorerkrankungen: Vorhofflimmern, Hypertonie, Osteoporose. Medikation: Apixaban 5 mg zweimal täglich (zuletzt heute 8 Uhr), Bisoprolol 5 mg morgens, Vitamin D 1000 IE. Allergien: keine bekannten.',
      props: 'Sofa, umgekippte Kaffeetasse am Boden, Medikamentenbox; Telefon auf Lautsprecher; Zeitleiste für das Plenum.',
      crew: '1 Figurantin (Patientin), 1 Figurantin (Tochter am Telefon)',
    }),
  phases: [
    {
      id: 'p1', name: 'Halbseitensymptomatik', durS: 0, reset: true,
      p: { rhythm: 'AF', hr: 88, pulse: true, sys: 172, dia: 92, spo2: 97, rr: 18, etco2: 38, perfusionIndex: 2.4, temp1: 36.5 },
      note: 'Wach, GCS 14 (Aphasie) · BZ 121 mg/dl · Schmerz 0/10. FAST: Mundwinkel rechts hängt, Arm rechts sinkt ab, Wortfindungsstörung. Pupillen isokor. Puls unregelmäßig.',
      checks: [
        c('3-S, erster Eindruck, ABCDE – kritisch eingestuft'), c('Lagerung: wach mit erhöhtem Oberkörper'), ...vitals(), c('Blutzucker gemessen'),
        c('FAST positiv erhoben (Gesicht, Arm, Sprache)'), c('Symptombeginn mit Uhrzeit (zuletzt gesund gesehen)'), c('Antikoagulation erfragt, Kontaktdaten der Zeugin'),
        c('Stroke-Unit über die Leitstelle vorangemeldet'), c('Blutdruck dokumentiert, keine Senkung bei sys < 200 mmHg'),
      ],
      next: [{ kind: 'manual', to: 'p3', label: 'Stroke-Unit angemeldet, Transport' }, { kind: 'time', s: 600, to: 'p2' }, { kind: 'manual', to: 'p4', label: 'Blutdruckentgleisung', saver: 'scenario' }],
    },
    {
      id: 'p2', name: 'Eintrübung mit Erbrechen', durS: 90, p: { hr: 96, sys: 188, dia: 98, spo2: 93, rr: 22, etco2: 34 },
      note: 'Nach 10 min vor Ort: trübt ein, erbricht einmal. GCS 11 · BZ 124 mg/dl. Rasselnde Atmung, Speichel im Mund. Seitenlage nötig.',
      checks: [c('Re-Evaluation: Eintrübung erkannt'), c('Seitenlage, Absaugen, Atemweg frei'), c('Sauerstoffgabe 10–15 l/min bis SpO₂ > 94 %'), c('Notarzt nachgefordert', 'na'), c('Versorgungszeit vor Ort beendet, Transport')],
      next: [{ kind: 'manual', to: 'p3', label: 'Transport zur Stroke-Unit' }],
    },
    {
      id: 'p3', name: 'Transport zur Stroke-Unit', durS: 60, p: { hr: 86, sys: 168, dia: 90, spo2: 97, rr: 18 },
      note: 'Unverändert Hemiparese rechts und Aphasie. GCS 14 bzw. 12 nach Eintrübung · BZ 120 mg/dl.',
      checks: [c('Re-Evaluation der Vitalwerte und FAST mindestens alle 2 min'), c('Strukturierte Übergabe (Beginn 10:16, Apixaban 8 Uhr, BZ, Verlauf)')],
      next: [toEnd],
    },
    {
      id: 'p4', name: 'Blutdruckentgleisung', durS: 60, p: { hr: 94, sys: 214, dia: 112 },
      note: 'Szenario-Saver: Blutdruck 214/112 mmHg, Kopfschmerz, Defizit unverändert. GCS 14 · BZ 122 mg/dl. AML II S. 20: RR über 200 mmHg systolisch mit neurologischem Defizit.',
      checks: [
        c('Blutdruck wiederholt gemessen, beide Arme', 'nibd'), c('Notarzt nachgefordert', 'na'), k('NKV', 'Venenzugang (PVK)'),
        // AML II S. 20: ab 18. vLJ 5 mg i.v., Ziel höchstens 25 % Senkung und nicht unter 160 mmHg sys; Wiederholung alle 5 min, höchstens 25 mg
        k('NKV', 'Urapidil 5 mg i.v. (AML II, sys > 200 mmHg mit Defizit) – höchstens 25 % senken, nicht unter 160 mmHg'),
      ],
      next: [{ kind: 'manual', to: 'p3', label: 'Blutdruck gesenkt, Transport' }],
    },
  ],
};

/** k-neu-03: erstmaliger Krampfanfall – postiktal, dann erneuter Anfall (Benzodiazepin nach AML), Atemdepression danach */
const K_NEU_03: Scenario = {
  v: 1, id: 'k-neu-03', name: 'Krampfanfall im Wohnzimmer', difficulty: 'mittel', category: 'Neurologisch', builtin: true, sensorsOff: true, crew: ['NFS', 'NKV'],
  briefing: 'Mann hat am Boden gezuckt, jetzt verwirrt. Die Mitbewohnerin öffnet.',
  dispatch: { code: 'B1', keyword: 'Mann hat am Boden gezuckt, jetzt verwirrt', location: 'Mietwohnung, 3. Stock – Bahnhofstraße 8, Obertrum', patient: 'männlich, 39 Jahre', units: 'RTW' },
  info: 'Erstmaliger generalisierter tonisch-klonischer Anfall nach Schlafentzug, beim Eintreffen postiktal. Nach etwa 3 min erneuter Anfall, der nicht von selbst endet: Benzodiazepin nach AML I (Diazepam 10 mg rektal oder Midazolam 10 mg bukkal) bzw. AML II (Midazolam 2 mg i.v.). Danach tief postiktal mit flacher Atmung – Atemweg, Kapnografie; Szenario-Saver: Atemdepression mit assistierter Beatmung.',
  goals: ['Vor Verletzungen schützen, Anfallsdauer gemessen', 'Anhaltender Anfall: Benzodiazepin nach AML I bzw. II, keine Wiederholung der AML-I-Gabe', 'Postiktal: Seitenlage, Atmung mit Kapnografie überwacht, BZ gemessen', 'Erstanfall: Notarzt, Transport zur Abklärung'],
  goalsCrm: ['Klare Zeitmessung und Zustandsmeldung an die Leitstelle', 'Aufgabenverteilung (Schutz, Medikament, Atemweg)', 'Re-Evaluation / 10-für-10'],
  script: scriptOf(
    'Der Anfall endet nach dem Benzodiazepin bzw. nach 3 min von selbst (Instruktor löst „Anfall endet“ aus).',
    'Nach dem Benzodiazepin Atemdepression (AF 6/min, SpO₂ fällt): assistierte Beatmung mit Beutel und Maske.',
    {
      plenum: 'Erstmaliger Krampfanfall. Beobachten: Schutz vor Verletzungen, Zeitmessung, Erkennen des erneuten Anfalls, Benzodiazepin nach Kompetenz (keine doppelte Gabe), Atemweg und Kapnografie danach, BZ.',
      roleplay: 'Liegt neben dem Couchtisch, verwirrt: „Was ist passiert?“ Zungenbiss, eingenässt. Beim Codewort erneut steif, dann rhythmisch zuckend, reagiert nicht. Die Mitbewohnerin ist aufgeregt und will ihm einen Löffel zwischen die Zähne schieben.',
      codeword: '„Anfall“: erneuter generalisierter Anfall (Phase „Erneuter Anfall“).',
      patient: 'Mitbewohnerin: zweimal rhythmisches Zucken je knapp 1 min, vorher umgefallen; kein Wachwerden dazwischen? Unklar. Vorerkrankungen: keine Epilepsie, drei Nachtschichten in Folge. Medikation: keine. Alkohol: am Vorabend zwei Bier. Allergien: keine bekannten.',
      props: 'Bodenmatte, niedriger Couchtisch, Löffel; Stoppuhr; Zungenbiss-Moulage.',
      crew: '1 Figurant (Patient), 1 Figurantin (Mitbewohnerin)',
    }),
  phases: [
    {
      id: 'p1', name: 'Postiktal', durS: 0, reset: true,
      p: { rhythm: 'ST', hr: 118, pulse: true, sys: 146, dia: 88, spo2: 95, rr: 22, etco2: 36, perfusionIndex: 2.0, temp1: 37.0 },
      note: 'Liegt am Boden, verlangsamt, desorientiert. GCS 13 · BZ 132 mg/dl · Zungenbiss rechts, eingenässt. Pupillen isokor, keine Halbseitenzeichen. Kein aktives Krampfen.',
      checks: [
        c('3-S, erster Eindruck, ABCDE – stabil oder kritisch eingestuft'), c('Umgebung gesichert, nichts zwischen die Zähne'), ...vitals(), c('Blutzucker gemessen'),
        c('Fremdanamnese: Anfallsdauer, Zahl der Anfälle, Erstanfall'), c('Notarzt nachgefordert (Erstanfall, zwei Anfälle)', 'na'),
      ],
      next: [{ kind: 'time', s: 180, to: 'p2' }, { kind: 'manual', to: 'p2', label: 'Erneuter Anfall' }],
    },
    {
      id: 'p2', name: 'Erneuter Anfall', durS: 15, p: { hr: 142, sys: 168, dia: 96, spo2: 86, rr: 10, etco2: 48, muscleArtifact: 0.9, motionArtifact: 0.6 },
      note: 'Generalisiert tonisch-klonisch, reagiert nicht, Zyanose der Lippen. Hält über 3 min an, endet nicht von selbst. EKG und SpO₂ voller Artefakte.',
      checks: [
        c('Vor Verletzungen geschützt, Anfallsdauer gemessen'), c('Sauerstoff 10–15 l/min über Maske'),
        // AML I S. 12: Diazepam rektal 10 mg (3.–65. vLJ) oder Midazolam bukkal 10 mg (> 10. vLJ), keine Wiederholung der Benzodiazepingabe
        { ...k('NFS', 'Diazepam 10 mg rektal oder Midazolam 10 mg bukkal (AML I) – keine Wiederholung', 'event', 'Sedierung'), bis: 'NKA' },
        // AML II S. 21: Midazolam 2 mg i.v. ab 14. vLJ, nach 5 min einmal wiederholbar; Alternative AML I
        k('NKV', 'Venenzugang (PVK)'), k('NKV', 'Midazolam 2 mg i.v. (AML II), nach 5 min einmal wiederholbar', 'event', 'Sedierung'),
      ],
      next: [{ kind: 'event', ev: 'Sedierung', to: 'p3' }, { kind: 'manual', to: 'p3', label: 'Anfall endet' }],
    },
    {
      id: 'p3', name: 'Nach dem Anfall', durS: 60, p: { hr: 112, sys: 138, dia: 82, spo2: 92, rr: 10, etco2: 47, muscleArtifact: 0, motionArtifact: 0 },
      note: 'Anfall beendet, tief postiktal. GCS 8 · BZ 128 mg/dl. Flache Atmung, schnarcht, Speichel im Mund.',
      checks: [c('Seitenlage, Atemweg freigemacht (Absaugen)'), c('Kapnografie angeschlossen, Atemfrequenz überwacht', 'co2'), c('Sauerstoffgabe bis SpO₂ > 94 %'), c('Re-Evaluation der Vitalwerte mindestens alle 2 min')],
      next: [{ kind: 'manual', to: 'p5', label: 'Wird wacher, Transport' }, { kind: 'time', s: 300, to: 'p5' }, { kind: 'manual', to: 'p4', label: 'Atemdepression', saver: 'scenario' }],
    },
    {
      id: 'p4', name: 'Atemdepression', durS: 60, p: { hr: 104, sys: 122, dia: 74, spo2: 85, rr: 6, etco2: 58 },
      note: 'Szenario-Saver: AF 6/min, SpO₂ fällt trotz Sauerstoff, etCO₂ steigt. GCS 7. AML II S. 23: Flumazenil bei Epilepsie nur mit Vorsicht – Beatmung hat Vorrang.',
      checks: [c('Atemdepression erkannt (AF < 8/min, etCO₂ steigt)'), k('NFS', 'Assistierte Beatmung mit Beutel und Maske, O₂'), c('Kapnografie: etCO₂ 35–45 mmHg als Ziel', 'co2'), c('Notarzt nachgefordert', 'na')],
      next: [{ kind: 'manual', to: 'p5', label: 'Atmung ausreichend' }],
    },
    {
      id: 'p5', name: 'Erholung · Transport', durS: 120, p: { rhythm: 'SR', hr: 96, sys: 132, dia: 82, spo2: 97, rr: 16, etco2: 39 },
      note: 'Wird zunehmend wach, desorientiert, Muskelschmerzen. GCS 13 · BZ 126 mg/dl.',
      checks: [c('Transport zur Abklärung (Erstanfall)'), c('Strukturierte Übergabe (Anfallsdauer, Benzodiazepin mit Uhrzeit, Verlauf)')],
      next: [toEnd],
    },
  ],
};

/** k-paed-01: Pseudokrupp, 3 Jahre – Kind ruhig halten, Adrenalin inhalativ (AML I); ohne Behandlung zunehmende Obstruktion */
const K_PAED_01: Scenario = {
  v: 1, id: 'k-paed-01', name: 'Bellender Husten in der Nacht', difficulty: 'mittel', category: 'Pädiatrisch', builtin: true, sensorsOff: true, crew: ['NFS'],
  briefing: 'Kleinkind mit bellendem Husten und Atemgeräusch. Die Mutter trägt das Kind im Arm.',
  dispatch: { code: 'B1', keyword: 'Kleinkind mit bellendem Husten und Atemgeräusch', location: 'Wohnung, Kinderzimmer – Rosenweg 3, Mattsee', patient: 'männlich, 3 Jahre', units: 'RTW' },
  info: 'Pseudokrupp (subglottische Laryngitis) nach Schnupfen, 3 Jahre, etwa 14 kg. Kind bei der Mutter lassen, nicht aufregen, keine Racheninspektion. Adrenalin 3 mg inhalativ (AML I S. 8, ab 3. vLJ) bessert in Minuten. Ohne Behandlung nach 4 min zunehmende Obstruktion (Stridor in Ruhe, Einziehungen). Szenario-Saver: Erschöpfung – leiser Stridor, fallende Frequenz, Beatmung. Kein Venenzugang unter 6 Jahren.',
  goals: ['Kind bei der Bezugsperson, nicht beunruhigt, keine Racheninspektion', 'Atemarbeit beurteilt (Stridor in Ruhe, Einziehungen, SpO₂)', 'Adrenalin 3 mg inhalativ über Verneblermaske 6–8 l/min (NFS, AML I S. 8), keine Wiederholung', 'Verschlechterung erkannt, Notarzt nachgefordert'],
  goalsCrm: ['Eltern als Ressource und Ko-Regulator einbinden', 'Kommunikation mit Dritten', 'Aufgabenverteilung'],
  script: scriptOf(
    'Die Mutter erzählt: „Das hatte er letzten Winter schon einmal, da hat das Inhalieren im Spital sofort geholfen.“',
    'Erschöpfung: Das Kind wird still und schläfrig, der Stridor leiser, SpO₂ und Herzfrequenz fallen (Instruktor löst „Erschöpfung“ aus).',
    {
      plenum: 'Pseudokrupp bei einem Kleinkind. Beobachten: Bleibt das Kind bei der Mutter? Wie wird die Atemarbeit beurteilt, ohne es aufzuregen? Adrenalin inhalativ nach Kompetenz, Monitor auf Kind, Einbindung der Eltern, Erkennen der Verschlechterung.',
      roleplay: 'Mutter trägt das Kind (Puppe mit Stridor-Ton), Kind weint: „Mama!“ Bellender Husten, Stridor bei Aufregung. Der Vater redet laut, schaltet das grelle Licht ein. Bei Ruhe und Inhalation wird das Kind ruhiger.',
      codeword: '„Licht“: der Vater schaltet das Deckenlicht ein, das Kind weint, Stridor lauter.',
      patient: 'Seit zwei Tagen Schnupfen, heute Nacht plötzlich bellender Husten und pfeifendes Einatmen. Kein Verschlucken, kein Speichelfluss, kann schlucken. Vorerkrankungen: letzten Winter einmal Pseudokrupp. Medikation: keine. Allergien: keine bekannten. Gewicht etwa 14 kg.',
      props: 'Kinderpuppe, Stridor-Audio, Verneblermaske Kind, Decke; Kinderzimmer mit Nachtlicht.',
      crew: '1 Figurantin (Mutter), 1 Figurant (Vater), Kinderpuppe',
    }),
  phases: [
    {
      id: 'p1', name: 'Stridor bei Aufregung', durS: 0, reset: true,
      p: { rhythm: 'ST', hr: 142, pulse: true, sys: 96, dia: 58, spo2: 95, rr: 34, etco2: 34, perfusionIndex: 2.6, temp1: 37.6 },
      note: 'Im Arm der Mutter, weint, bellender Husten. Inspiratorischer Stridor bei Aufregung, in Ruhe leise, leichte Einziehungen jugulär. GCS 15 · BZ 92 mg/dl · Temperatur 37,6 °C. Kein Speichelfluss, kann schlucken.',
      checks: [
        c('3-S, erster Eindruck, ABCDE – Atemnot Kind beurteilt'), c('Kind bei der Bezugsperson, Lagerung mit erhöhtem Oberkörper, nicht beunruhigen'), monitorKid,
        c('SpO₂ gemessen', 'spo2'), c('Stridor und Einziehungen in Ruhe beurteilt, keine Racheninspektion'), c('Sauerstoff vorgehalten, Ziel SpO₂ > 94 % – Kind nicht beunruhigen', 'event', 'O2'),
        // AML I S. 8: Adrenalin 1 mg/ml über Verneblermaske 6–8 l: bis 3. vLJ 1 mg, ab 3. vLJ 3 mg; keine Wiederholung
        k('NFS', 'Adrenalin 3 mg inhalativ über Verneblermaske 6–8 l (AML I, ab 3. vLJ)'),
      ],
      next: [{ kind: 'manual', to: 'p3', label: 'Inhalation wirkt' }, { kind: 'time', s: 240, to: 'p2' }, { kind: 'manual', to: 'p2', label: 'Zunehmende Obstruktion' }],
    },
    {
      id: 'p2', name: 'Zunehmende Obstruktion', durS: 90, p: { hr: 162, spo2: 90, rr: 44, etco2: 38 },
      note: 'Stridor jetzt auch in Ruhe, deutliche Einziehungen (jugulär, interkostal), Nasenflügeln, unruhig. GCS 15 · SpO₂ fällt.',
      checks: [c('Re-Evaluation: Stridor in Ruhe, kritisches Kind erkannt'), c('Sauerstoffgabe 10–15 l/min (vorgehalten, bis SpO₂ > 94 %)', 'event', 'O2'), c('Notarzt nachgefordert', 'na'), c('NIBD gemessen', 'nibd'), k('NFS', 'Adrenalin 3 mg inhalativ (AML I), falls noch nicht gegeben – Keine Wiederholung')],
      next: [{ kind: 'manual', to: 'p3', label: 'Inhalation wirkt' }, { kind: 'manual', to: 'p4', label: 'Erschöpfung', saver: 'scenario' }],
    },
    {
      id: 'p3', name: 'Besserung', durS: 120, p: { hr: 128, spo2: 97, rr: 28, etco2: 35 },
      note: 'Wenige Minuten nach der Inhalation ruhiger, Stridor nur noch beim Husten, kaum Einziehungen. Wirkung lässt nach 1–2 h nach (Rebound) – Transport ins Kinderspital.',
      checks: [c('Re-Evaluation der Vitalwerte mindestens alle 2 min'), c('Transport ins Kinderspital mit Mutter, Kind im Arm bzw. angeschnallt'), c('Strukturierte Übergabe (Beginn, Inhalation mit Uhrzeit, Verlauf)')],
      next: [toEnd],
    },
    {
      id: 'p4', name: 'Erschöpfung', durS: 60, p: { hr: 98, spo2: 82, rr: 16, etco2: 52, perfusionIndex: 1.0 },
      note: 'Szenario-Saver: Kind wird still und schläfrig, Stridor leiser (nicht besser!), Atemexkursion flach, Zyanose. Fallende Herzfrequenz ist ein Alarmzeichen.',
      checks: [c('Erschöpfung erkannt (leiser Stridor, fallende Frequenz)'), k('NFS', 'Assistierte Beatmung mit Beutel und Maske, O₂ 15 l/min'), c('Reanimationsbereitschaft'), c('Notarzt nachgefordert', 'na'), c('Sofortiger Transport, Voranmeldung Kinderspital')],
      next: [{ kind: 'manual', to: 'p3', label: 'Beatmung wirkt, Besserung' }, toEnd],
    },
  ],
};

/** k-tox-01: Anaphylaxie nach Wespenstich – Adrenalin i.m. sofort; ohne Adrenalin Schock; Szenario-Saver Kreislaufstillstand */
const K_TOX_01: Scenario = {
  v: 1, id: 'k-tox-01', name: 'Wespenstich beim Kaffee', difficulty: 'schwer', category: 'Allergologie und Toxikologie', builtin: true, sensorsOff: true, crew: ['NFS', 'NKA', 'NKV'],
  briefing: 'Mann nach Stich mit Schwellung und Atemnot. Sitzt auf der Caféterrasse, viele Schaulustige.',
  dispatch: { code: 'A1', keyword: 'Mann nach Stich mit Schwellung und Atemnot', location: 'Seepromenade beim Strandbad, Mattsee', patient: 'männlich, 47 Jahre', units: 'RTW, NEF' },
  info: 'Schwere anaphylaktische Reaktion nach Wespenstich (Stridor, Bronchospasmus, Hypotonie, Urtikaria), etwa 85 kg, Notfallset vergessen. Adrenalin i.m. sofort: Autoinjektor 0,3 mg (NFS, AML I S. 7) bzw. Adrenalin 0,5 mg i.m. (NKA, AML II S. 14). Ohne Adrenalin nach 3 min anaphylaktischer Schock. Szenario-Saver: Kreislaufstillstand (PEA) – Reanimation, nicht schockbar.',
  goals: ['Anaphylaxie erkannt, Adrenalin i.m. ohne Verzögerung', 'Keine Besserung nach 5 min: Adrenalin 0,5 mg i.m. einmal wiederholt (NKA); Autoinjektor nicht wiederholt', 'Schock: flach lagern, Elektrolytlösung 500 ml i.v. (NKV)', 'Diphenhydramin 30 mg und Prednisolon 500 mg i.v. nach dem Adrenalin (NKV)'],
  goalsCrm: ['Parallelmaßnahmen mit klarer Rollenabstimmung', 'Schaulustige und Lage steuern', 'Re-Evaluation / 10-für-10'],
  script: scriptOf(
    'Die Kellnerin bringt einen Autoinjektor-Trainer aus der Erste-Hilfe-Box und fragt: „Hilft das?“',
    'Kreislaufstillstand (PEA) trotz Adrenalin (Instruktor löst „Kreislaufstillstand“ aus): AED-Analyse kein Schock, HLW, Adrenalin 1 mg i.v. (NKV), Volumen.',
    {
      plenum: 'Schwere Anaphylaxie. Beobachten: Wie schnell kommt das Adrenalin i.m.? Wird nach 5 min neu beurteilt und nach Kompetenz wiederholt? Lagerung nach Zustand (Atemnot vs. Schock), Parallelarbeit, Umgang mit Schaulustigen.',
      roleplay: 'Sitzt vornübergebeugt am Tisch, kratzt sich, Lippen geschwollen: „Mein Hals wird eng!“ Heisere Stimme, pfeifende Atmung. Steht auf und will zur Toilette – wird dabei schwindlig. Partnerin aufgeregt, Schaulustige filmen.',
      codeword: '„Toilette“: Patient steht auf, kollabiert fast (Schock).',
      patient: 'Wespenstich am Hals vor 10 min. Bekannte Insektengiftallergie, im Vorjahr Quaddeln am ganzen Körper; Adrenalin-Autoinjektor 0,3 mg verordnet, liegt zu Hause. Vorerkrankungen: keine. Medikation: keine. Allergien: Wespengift (schwere Sofortreaktion). Gewicht etwa 85 kg.',
      props: 'Caféterrasse mit Tischen und Sonnenschirm, Urtikaria-Moulage, Autoinjektor-Trainer, Kaffeetasse; Reanimationspuppe für den Saver.',
      crew: '1 Figurant (Patient, für den Saver Puppe), 1 Figurantin (Partnerin), 2 Schaulustige',
    }),
  phases: [
    {
      id: 'p1', name: 'Anaphylaxie', durS: 0, reset: true,
      p: { rhythm: 'ST', hr: 136, pulse: true, sys: 92, dia: 58, spo2: 91, rr: 30, etco2: 30, perfusionIndex: 0.9, co2Obstruction: true, temp1: 36.7 },
      note: 'Heiser, inspiratorischer Stridor und Giemen, Lippen und Zunge geschwollen, Quaddeln am ganzen Oberkörper. GCS 15 · BZ 121 mg/dl · Rekap 3 s. Stichstelle am Hals mit Stachel.',
      checks: [
        c('3-S, erster Eindruck, ABCDE – kritisch eingestuft'), c('Auslöser entfernt (Stachel)'), c('Lagerung nach Zustand: Atemnot Oberkörper hoch, Schock flach'),
        c('Sauerstoff 10–15 l/min, Ziel SpO₂ > 94 %', 'event', 'O2'), ...vitals(), c('Reanimationsbereitschaft'), c('Notarzt nachgefordert', 'na'),
        // AML I S. 7: Autoinjektor 0,3 mg i.m. ab 30 kg/ab 12. vLJ, keine Wiederholung; AML II S. 14: Adrenalin 0,5 mg i.m. ab 12. vLJ, nach 5 min einmal wiederholen
        { ...k('NFS', 'Adrenalin-Autoinjektor 0,3 mg i.m. (AML I)', 'event', 'Adrenalin'), bis: 'NFS' }, k('NKA', 'Adrenalin 0,5 mg i.m. (AML II, seitlicher Oberschenkel)', 'event', 'Adrenalin'),
        // AML II S. 14: Venenzugang, isotone Elektrolytlösung 500 ml i.v. ab 14. vLJ; Diphenhydramin 30 mg i.v. ab 6. vLJ, Prednisolon 500 mg i.v. ab 14. vLJ
        k('NKV', 'Venenzugang (PVK)'), k('NKV', 'Isotone Elektrolytlösung 500 ml i.v. (AML II)'),
      ],
      next: [{ kind: 'event', ev: 'Adrenalin', to: 'p3' }, { kind: 'manual', to: 'p3', label: 'Adrenalin i.m. gegeben' }, { kind: 'time', s: 180, to: 'p2' }],
    },
    {
      id: 'p2', name: 'Anaphylaktischer Schock', durS: 60, p: { hr: 152, sys: 72, dia: 40, spo2: 85, rr: 34, etco2: 26, perfusionIndex: 0.4 },
      note: 'Ohne Adrenalin bzw. trotz der ersten Gabe: blass, kaltschweißig, somnolent, Radialispuls kaum tastbar. GCS 13 · Rekap > 3 s.',
      checks: [
        c('Re-Evaluation: Schock erkannt'), c('Flach lagern, Beine hoch'), c('Notarzt: Lagemeldung'),
        { ...k('NFS', 'Adrenalin-Autoinjektor 0,3 mg i.m. (AML I), falls noch nicht gegeben – keine Wiederholung', 'event', 'Adrenalin'), bis: 'NFS' },
        k('NKA', 'Adrenalin 0,5 mg i.m. (AML II), nach 5 min ohne Besserung einmal wiederholt', 'event', 'Adrenalin'),
        k('NKV', 'Isotone Elektrolytlösung 500 ml i.v. (AML II), ohne Besserung einmal wiederholt'),
      ],
      next: [{ kind: 'event', ev: 'Adrenalin', to: 'p3' }, { kind: 'manual', to: 'p3', label: 'Adrenalin wirkt' }, { kind: 'manual', to: 'p4', label: 'Kreislaufstillstand', saver: 'scenario' }],
    },
    {
      id: 'p3', name: 'Wirkung des Adrenalins', durS: 120, p: { rhythm: 'ST', hr: 118, sys: 108, dia: 66, spo2: 95, rr: 22, etco2: 34, perfusionIndex: 1.6, co2Obstruction: false },
      note: 'Wenige Minuten nach dem Adrenalin: Stridor rückläufig, Stimme klarer, Haut weiter gerötet. GCS 15 · Herzklopfen, zittrig (Nebenwirkung Adrenalin). Zweiphasige Reaktion möglich – Überwachung im Krankenhaus.',
      checks: [
        c('Re-Evaluation (ABCDE) nach 5 min'), k('NKV', 'Diphenhydramin 30 mg und Prednisolon 500 mg i.v. (AML II) – keine Wiederholung'),
        c('Transport mit Monitoring (zweiphasige Reaktion)'), c('Strukturierte Übergabe (Stich, Medikamente mit Uhrzeiten, Verlauf)'),
      ],
      next: [toEnd, { kind: 'manual', to: 'p2', label: 'Erneute Verschlechterung', saver: 'scenario' }],
    },
    {
      id: 'p4', name: 'Kreislaufstillstand (PEA)', durS: 0, p: { rhythm: 'ST', hr: 138, ...arrest, etco2: 12, co2Obstruction: false },
      note: 'Szenario-Saver: Patient reagiert nicht, keine normale Atmung, kein Puls. Am Monitor Sinustachykardie – PEA.',
      checks: [
        c('Kreislaufstillstand erkannt, HLW sofort', 'cpr'), c('Pads geklebt, Rhythmusanalyse', 'analysis'), c('AED: kein Schock empfohlen, HLW sofort weiter'),
        // AML II S. 17: nicht schockbar – Adrenalin 1 mg i.v. sobald möglich, isotone Elektrolytlösung i.v.
        k('NKV', 'Adrenalin 1 mg i.v. sobald möglich (AML II)', 'event', 'Adrenalin'), k('NKV', 'Isotone Elektrolytlösung i.v. (AML II, Hypovolämie bei Anaphylaxie)'),
      ],
      next: [{ kind: 'manual', to: 'p5', label: 'ROSC' }, { kind: 'time', s: 360, to: 'p5' }],
    },
    {
      id: 'p5', name: 'ROSC', durS: 0, p: { ...ROSC, hr: 124, sys: 88, dia: 52, spo2: 92 },
      note: 'Puls tastbar, hypoton, bewusstlos. Weiter Volumen und Überwachung.',
      checks: [c('Puls, Atmung und Bewusstsein kontrolliert'), c('NIBD: Ziel sys > 100 mmHg', 'nibd'), c('SpO₂ 94–98 % (O₂ titrieren)'), c('Strukturierte Übergabe (Anaphylaxie, Medikamente, Stillstandszeit)')],
      next: [toEnd],
    },
  ],
};

/** Bausteine der ausgebauten Bibliotheksszenarien */
const abcde = (how = 'stabil oder kritisch eingestuft') => c(`3-S, erster Eindruck, ABCDE – ${how}`);
const naCall = (why = '') => c(`Notarzt nachgefordert${why ? ` (${why})` : ''}`, 'na');
const pvk = () => k('NKV', 'Venenzugang (PVK)');
const reeval = () => c('Re-Evaluation der Vitalwerte mindestens alle 2 min');
const handover = (what: string) => c(`Strukturierte Übergabe (${what})`);
const o2 = (text = 'Sauerstoff 10–15 l/min, Ziel SpO₂ > 94 %') => c(text, 'event', 'O2');
/** Kreislaufstillstand ohne schockbaren Rhythmus (AML II S. 17): HLW, AED-Analyse, Adrenalin i.v. durch NKV */
const peaChecks = (cause: string): Check[] => [
  c('Kreislaufstillstand erkannt, HLW sofort', 'cpr'), c('Pads geklebt, Rhythmusanalyse', 'analysis'), c('AED-Analyse: kein Schock empfohlen, HLW sofort weiter'),
  c(`Reversible Ursache bedacht: ${cause}`), naCall(),
  k('NKV', 'Venenzugang (PVK)'), k('NKV', 'Adrenalin 1 mg i.v. sobald möglich, danach alle 3–5 min (AML II)', 'event', 'Adrenalin'),
];
/** Kreislaufstillstand mit Kammerflimmern (AML II S. 17) */
const vfChecks = (): Check[] => [
  c('Kreislaufstillstand erkannt, HLW sofort', 'cpr'), c('AED-Analyse: Schock empfohlen', 'analysis'), c('1. Schock ohne Verzögerung', 'shock'),
  c('HLW sofort nach dem Schock fortgesetzt'), naCall(),
];
/** nach ROSC */
const roscChecks = (extra: Check[] = []): Check[] => [
  c('Puls, Atmung und Bewusstsein kontrolliert'), c('SpO₂ 94–98 % (O₂ titrieren)'), c('NIBD: Ziel sys > 100 mmHg', 'nibd'), ...extra,
  c('12-Kanal-EKG nach ROSC', 'rekg'), handover('Stillstandszeit, Schocks, Medikamente'),
];

/** Analgesie bei Trauma (AML II S. 22) ab 18. vLJ: Notarzt vor der Gabe, Methoxyfluran (NKA), Paracetamol i.v. (NKV) */
const traumaPain = (): Check[] => [
  k('NKA', 'Notarzt vor der AML-II-Gabe verständigt', 'na'), k('NKA', 'Analgesie bei NRS ≥ 4: Methoxyfluran inhalativ (AML II, ab 18. LJ)'),
  k('NKV', 'Venenzugang (PVK)'), k('NKV', 'Analgesie bei NRS ≥ 4: Paracetamol 1 g i.v. (AML II)'),
];

/** k-int-02: kardiale Dekompensation – Herzbettlage, O₂, Notarzt; ohne Versorgung Lungenödem, Szenario-Saver Erschöpfung */
const K_INT_02: Scenario = {
  v: 1, id: 'k-int-02', name: 'Atemnot am frühen Morgen', difficulty: 'schwer', category: 'Internistisch', builtin: true, sensorsOff: true, crew: ['NFS'],
  briefing: 'Ältere Dame bekommt kaum Luft im Liegen.',
  dispatch: { code: 'B1', keyword: 'Ältere Dame bekommt kaum Luft im Liegen', location: 'Wohnung, 2. Stock – Lindenstraße 12, Obertrum', patient: 'weiblich, 79 Jahre', units: 'RTW' },
  info: 'Akute kardiale Dekompensation mit Lungenstauung bei Herzinsuffizienz und Vorhofflimmern (Diuretikum ausgelassen). Sauerstoff (Ereignis O2) und Herzbettlage bessern die Sättigung; ohne Sauerstoff nach 5 min zunehmendes Lungenödem. Keine Medikamente der AML für das Lungenödem – Notarzt nachfordern. Szenario-Saver: Erschöpfung mit fallender Atemfrequenz und steigendem etCO₂ – assistierte Beatmung (NFS). Transportweg über die enge Wendeltreppe mit dem Tragestuhl planen.',
  goals: ['Lungenstauung erkannt (Orthopnoe, feuchte Rasselgeräusche, Ödeme)', 'Herzbettlage und Sauerstoff 10–15 l/min bis SpO₂ > 94 %', '12-Kanal-EKG abgeleitet und übermittelt, Notarzt nachgefordert', 'Erschöpfung erkannt, assistierte Beatmung (NFS)', 'Transport ohne Eigenbelastung (Tragestuhl über die Wendeltreppe)'],
  goalsCrm: ['Arbeitsbelastung verteilen, Ressourcen aktiv anfordern', 'Lagebewusstsein', 'Aufgabenverteilung'],
  script: scriptOf(
    'Hinweis durch Angehörige bzw. Leitstelle: Gewichtszunahme um rund 3 kg in fünf Tagen; Diuretikum vorgestern ausgelassen.',
    'Im Stiegenhaus ist die Trage nicht wendbar; Team muss Transportweg besprechen (ab etwa 8 min, nur wenn das Team sicher arbeitet).',
    {
      plenum: 'Akute kardiale Dekompensation mit Lungenstauung. Beobachten: Lagerung (Herzbettlage), Sauerstoff, 12-Kanal-EKG, Nachforderung, Transportplanung über die enge Treppe, Closed Loop. Wenn das Team souverän arbeitet: Erschöpfung.',
      roleplay: 'Sagt: „Ich muss mich aufsetzen, sonst bekomme ich keine Luft.“ Zeigt: beidseitige basale feuchte Atemgeräusche, gestaute Halsvenen, Unterschenkelödeme. Antwortet geordnet nur bei ruhiger Ansprache.',
      codeword: '„Müde“: die Patientin wird schläfrig, die Atmung flacher (Szenario-Saver Erschöpfung).',
      patient: 'Gewichtszunahme um rund 3 kg in fünf Tagen; Diuretikum vorgestern ausgelassen. Vorerkrankungen: Chronische Herzinsuffizienz, Vorhofflimmern und Hypertonie; einmalige stationäre Entstauung vor 8 Monaten. Medikation: Furosemid 40 mg morgens; Bisoprolol 2,5 mg morgens; Apixaban 5 mg morgens und abends. Allergien: Keine bekannten Allergien.',
      props: 'Bett mit vielen Polstern, Waage im Bad, Medikamentenbox; Tragestuhl; Rassel-Audio für die Lunge.',
      crew: '1 Figurantin (Patientin), 1 Figurant (Ehemann)',
    }),
  phases: [
    {
      id: 'p1', name: 'Lungenstauung', durS: 0, reset: true,
      p: { rhythm: 'AF', hr: 124, pulse: true, sys: 170, dia: 100, spo2: 88, rr: 32, etco2: 29, perfusionIndex: 1.4, temp1: 36.5 },
      note: 'Aufrecht auf der Bettkante, kann nicht liegen, spricht in kurzen Sätzen. GCS 15 · BZ 113 mg/dl · Schmerz 0/10. Feuchte Rasselgeräusche basal beidseits, gestaute Halsvenen, Unterschenkelödeme. Puls unregelmäßig.',
      checks: [
        abcde('kritisch eingestuft (Atemnot)'), c('Herzbettlage: Oberkörper hoch, Beine tief, beengende Kleidung öffnen'), o2(), ...vitals(),
        c('12-Kanal-EKG abgeleitet und übermittelt', 'rekg'), c('Auskultation: feuchte Rasselgeräusche erkannt'), c('SAMPLER: Gewichtszunahme und ausgelassenes Diuretikum erfragt'), naCall('Lungenödem'),
      ],
      next: [{ kind: 'event', ev: 'O2', to: 'p3' }, { kind: 'manual', to: 'p3', label: 'Sauerstoff und Herzbettlage wirken' }, { kind: 'time', s: 300, to: 'p2' }],
    },
    {
      id: 'p2', name: 'Zunehmendes Lungenödem', durS: 90,
      p: { rhythm: 'AF', hr: 138, pulse: true, sys: 186, dia: 104, spo2: 82, rr: 36, etco2: 31, perfusionIndex: 1.0 },
      note: 'Ohne Sauerstoff nach 5 min: brodelndes Atemgeräusch, schaumiges Sputum, kaltschweißig, ängstlich. GCS 14 · Rasselgeräusche bis über die Mitte der Lunge.',
      checks: [c('Re-Evaluation: Verschlechterung erkannt'), o2('Sauerstoff 15 l/min über Maske mit Reservoir'), c('Herzbettlage beibehalten, nicht flach lagern'), naCall('Lagemeldung'), c('Reanimationsbereitschaft')],
      next: [{ kind: 'event', ev: 'O2', to: 'p3' }, { kind: 'manual', to: 'p3', label: 'Sauerstoff wirkt' }, { kind: 'manual', to: 'p4', label: 'Erschöpfung', saver: 'scenario' }],
    },
    {
      id: 'p3', name: 'Unter Sauerstoff · Transport', durS: 120,
      p: { rhythm: 'AF', hr: 112, pulse: true, sys: 162, dia: 95, spo2: 93, rr: 26, etco2: 33, perfusionIndex: 1.6 },
      note: 'Unter Sauerstoff und Herzbettlage etwas ruhiger, spricht ganze Sätze. GCS 15 · Rasselgeräusche weiter basal. Wendeltreppe: Trage nicht wendbar.',
      checks: [reeval(), c('Transport im Tragestuhl sitzend über die Wendeltreppe, keine Eigenbelastung'), c('Transportziel Innere Medizin/Kardiologie'), handover('Beginn, Gewichtszunahme, Diuretikum, Sauerstoff, Verlauf')],
      next: [toEnd, { kind: 'manual', to: 'p4', label: 'Erschöpfung beim Transport', saver: 'scenario' }],
    },
    {
      id: 'p4', name: 'Erschöpfung', durS: 60,
      p: { rhythm: 'AF', hr: 142, pulse: true, sys: 150, dia: 88, spo2: 78, rr: 12, etco2: 58, perfusionIndex: 0.8 },
      note: 'Szenario-Saver: schläfrig, flache langsame Atmung, Zyanose der Lippen. GCS 12. Steigendes etCO₂ zeigt die Erschöpfung.',
      checks: [c('Erschöpfung erkannt (Atemfrequenz fällt, etCO₂ steigt)'), c('Kapnografie angeschlossen', 'co2'), k('NFS', 'Assistierte Beatmung mit Beutel und Maske, O₂ 15 l/min'), naCall('Lagemeldung'), c('Reanimationsbereitschaft, Pads bereit')],
      next: [{ kind: 'manual', to: 'p3', label: 'Beatmung wirkt, Notarzt übernimmt' }],
    },
  ],
};

/** k-int-03: COPD-Exazerbation – O₂ dosiert (Ziel > 90 %), Berodualin (NFS); Szenario-Saver CO₂-Retention unter hoher O₂-Gabe */
const K_INT_03: Scenario = {
  v: 1, id: 'k-int-03', name: 'Keuchend nach dem Einkauf', difficulty: 'mittel', category: 'Internistisch', builtin: true, sensorsOff: true,
  briefing: 'Bekannter COPD-Patient, heute stärker kurzatmig.',
  dispatch: { code: 'B1', keyword: 'Bekannter COPD-Patient, heute stärker kurzatmig', location: 'Einfamilienhaus – Wiesenweg 7, Seeham', patient: 'männlich, 68 Jahre', units: 'RTW' },
  info: 'Exazerbation einer COPD (GOLD III) mit Infekt. Berodualin über Verneblermaske (NFS, AML I S. 10) und dosierter Sauerstoff (Ziel SpO₂ > 90 % bei COPD) bessern. Ohne Inhalation nach 5 min zunehmende Atemnot. Szenario-Saver: CO₂-Retention nach unkritisch hoher Sauerstoffgabe – schläfrig, etCO₂ steigt: Sauerstoff zurücknehmen, assistierte Beatmung (NFS).',
  goals: ['Obstruktion erkannt (verlängertes Exspirium, Giemen, Kapnogramm ohne Plateau)', 'Sauerstoff titriert, Ziel SpO₂ > 90 % bei COPD', 'Berodualin 30 Tropfen + 3 ml NaCl über Verneblermaske 6–8 l (NFS, AML I S. 10), KI HF > 140 geprüft', 'CO₂-Retention erkannt (Somnolenz, etCO₂ steigt)'],
  goalsCrm: ['Angehörige und Tierhaltung früh in Ablaufplanung einbinden', 'Kommunikation mit Dritten', 'Aufgabenverteilung'],
  script: scriptOf(
    'Hinweis durch Angehörige bzw. Leitstelle: Heute gelbliches Sputum, zwei Notfallhübe ohne ausreichende Besserung; keine Brustschmerzen.',
    'Der Patient möchte unbedingt in der Wohnung bleiben, weil der Hund unversorgt ist (ab etwa 8 min, nur wenn das Team sicher arbeitet).',
    {
      plenum: 'COPD-Exazerbation. Beobachten: Atemarbeit und Kapnografie, Sauerstoff nach Zielwert statt nach Gefühl, Berodualin nach Kompetenz (Kontraindikation HF), Umgang mit dem Wunsch, zu Hause zu bleiben.',
      roleplay: 'Sagt: „Ich bin sonst kurzatmig, aber heute ist es viel schlimmer.“ Zeigt: verlängertes Exspirium, Giemen, Einsatz der Atemhilfsmuskulatur, produktiver Husten. Antwortet geordnet nur bei ruhiger Ansprache.',
      codeword: '„Schläfrig“: der Patient wird unter Sauerstoff zunehmend müde (Szenario-Saver CO₂-Retention).',
      patient: 'Heute gelbliches Sputum, zwei Notfallhübe ohne ausreichende Besserung; keine Brustschmerzen. Vorerkrankungen: COPD GOLD III mit zwei Exazerbationen im Vorjahr; ehemaliger Raucher. Medikation: Tiotropium 18 µg inhalativ einmal täglich; Salbutamol Dosieraerosol 100 µg bei Bedarf. Allergien: Penicillin: dokumentierter Hautausschlag.',
      props: 'Küchentisch am offenen Fenster, Inhalator und Sputumbecher; Hund (Stofftier) im Gang; Verneblermaske.',
      crew: '1 Figurant (Patient), 1 Figurantin (Nachbarin mit dem Hund)',
    }),
  phases: [
    {
      id: 'p1', name: 'Exazerbation', durS: 0, reset: true,
      p: { rhythm: 'ST', hr: 112, pulse: true, sys: 146, dia: 88, spo2: 89, rr: 29, etco2: 52, co2Obstruction: true, perfusionIndex: 1.8, temp1: 37.7 },
      note: 'Sitzt vornübergebeugt am Fenster (Kutschersitz), Lippenbremse, Atemhilfsmuskulatur. GCS 15 · BZ 105 mg/dl · Temperatur 37,7 °C. Verlängertes Exspirium, Giemen beidseits, gelbes Sputum.',
      checks: [
        abcde('kritisch eingestuft (Atemnot)'), c('Lagerung mit erhöhtem Oberkörper, Kutschersitz, Lippenbremse angeleitet'), o2('Sauerstoff titriert, Ziel SpO₂ > 90 % (COPD)'), ...vitals(),
        c('Kapnografie angeschlossen (Obstruktion im Kapnogramm)', 'co2'), c('SAMPLER: Notfallhübe, Sputum, Infekt erfragt'),
        // AML I S. 10: ab 14. vLJ 30 Tropfen mit 3 ml NaCl, KI > 14. vLJ HF > 140, keine Wiederholung
        k('NFS', 'Berodualin 30 Tropfen + 3 ml NaCl über Verneblermaske 6–8 l (AML I, KI HF > 140)'),
      ],
      next: [{ kind: 'manual', to: 'p3', label: 'Inhalation wirkt' }, { kind: 'time', s: 300, to: 'p2' }, { kind: 'manual', to: 'p4', label: 'CO₂-Retention unter hoher O₂-Gabe', saver: 'scenario' }],
    },
    {
      id: 'p2', name: 'Zunehmende Atemnot', durS: 90,
      p: { rhythm: 'ST', hr: 126, pulse: true, sys: 150, dia: 90, spo2: 84, rr: 34, etco2: 58, co2Obstruction: true, perfusionIndex: 1.4 },
      note: 'Ohne Inhalation: spricht nur noch einzelne Worte, schwitzt, Einziehungen. GCS 15 · Giemen leiser.',
      checks: [c('Re-Evaluation: Verschlechterung erkannt'), naCall('respiratorische Erschöpfung droht'), k('NFS', 'Berodualin 30 Tropfen (AML I), falls noch nicht gegeben – Keine Wiederholung'), c('Kapnografie: etCO₂-Verlauf beobachtet', 'co2')],
      next: [{ kind: 'manual', to: 'p3', label: 'Inhalation wirkt' }, { kind: 'manual', to: 'p4', label: 'CO₂-Retention', saver: 'scenario' }],
    },
    {
      id: 'p3', name: 'Besserung · Transport', durS: 120,
      p: { rhythm: 'ST', hr: 104, pulse: true, sys: 139, dia: 84, spo2: 91, rr: 24, etco2: 48, co2Obstruction: true, perfusionIndex: 2.0 },
      note: 'Nach der Inhalation: ganze Sätze, weniger Atemhilfsmuskulatur. GCS 15. Möchte wegen des Hundes zu Hause bleiben.',
      checks: [reeval(), c('Transport trotz Besserung begründet, Versorgung des Hundes organisiert'), handover('Exazerbation, Sauerstoff, Inhalation mit Uhrzeit, Verlauf')],
      next: [toEnd, { kind: 'manual', to: 'p4', label: 'CO₂-Retention beim Transport', saver: 'scenario' }],
    },
    {
      id: 'p4', name: 'CO₂-Retention', durS: 90,
      p: { rhythm: 'ST', hr: 108, pulse: true, sys: 152, dia: 90, spo2: 97, rr: 10, etco2: 72, co2Obstruction: true, perfusionIndex: 1.8 },
      note: 'Szenario-Saver: unter hoch dosiertem Sauerstoff zunehmend schläfrig, flache langsame Atmung, warme gerötete Haut. GCS 11 · SpO₂ gut, etCO₂ 72 mmHg.',
      checks: [c('CO₂-Retention erkannt (gute SpO₂, aber Somnolenz und etCO₂ steigt)'), o2('Sauerstoff zurückgenommen, Ziel SpO₂ > 90 %'), k('NFS', 'Assistierte Beatmung mit Beutel und Maske'), naCall('Lagemeldung')],
      next: [{ kind: 'manual', to: 'p3', label: 'Atmung ausreichend, wacher' }],
    },
  ],
};

/** k-int-04: Asthmaanfall – Berodualin (NFS), Notfallspray; Szenario-Saver lebensbedrohlicher Anfall mit HF > 140 (Berodualin kontraindiziert) */
const K_INT_04: Scenario = {
  v: 1, id: 'k-int-04', name: 'Pfeifende Atmung beim Training', difficulty: 'leicht', category: 'Internistisch', builtin: true, sensorsOff: true,
  briefing: 'Junge Frau nach Sport mit Luftnot.',
  dispatch: { code: 'B1', keyword: 'Junge Frau nach Sport mit Luftnot', location: 'Turnhalle der Mittelschule – Schulstraße 3, Mattsee', patient: 'weiblich, 26 Jahre', units: 'RTW' },
  info: 'Akuter Asthmaanfall nach Training ohne Bedarfsspray. Hilfe beim eigenen Notfallspray bzw. Berodualin 30 Tropfen über Verneblermaske (NFS, AML I S. 10) bessern. Ohne Behandlung nach 5 min schwerer Anfall. Szenario-Saver: lebensbedrohlicher Anfall (leise Lunge, Erschöpfung, HF über 140 – Berodualin jetzt kontraindiziert): Sauerstoff, assistierte Beatmung (NFS), Notarzt.',
  goals: ['Schweregrad objektiv beurteilt (Sprechdyspnoe, SpO₂, Kapnogramm)', 'Hilfe beim eigenen Notfallspray bzw. Berodualin über Verneblermaske (NFS) nach Prüfung der KI HF > 140', 'Ruhige Umgebung geschaffen, Zuschauer entfernt', 'Lebensbedrohlichen Anfall erkannt (leise Lunge, Erschöpfung)'],
  goalsCrm: ['Fixierungsfehler gegen Fremdeinschätzung absichern', 'Lagebewusstsein', 'Re-Evaluation / 10-für-10'],
  script: scriptOf(
    'Hinweis durch Angehörige bzw. Leitstelle: Vor Trainingsbeginn bewusst auf Bedarfsinhalator verzichtet; keine Exposition gegenüber Allergenen bekannt.',
    'Ein Übungsleiter sagt wiederholt, sie hyperventiliere nur (ab etwa 8 min, nur wenn das Team sicher arbeitet).',
    {
      plenum: 'Asthmaanfall in der lauten Turnhalle. Beobachten: objektive Einschätzung statt „hyperventiliert nur“, Umgang mit Zuschauern, Medikament nach Kompetenz mit Kontraindikation, Re-Evaluation.',
      roleplay: 'Sagt: „Ich kriege die Luft nicht heraus.“ Zeigt: diffuse exspiratorische Giemgeräusche, Sprechen in kurzen Sätzen, wach. Antwortet geordnet nur bei ruhiger Ansprache.',
      codeword: '„Leise“: die Patientin wird still und erschöpft, kaum noch Atemgeräusch (Szenario-Saver).',
      patient: 'Vor Trainingsbeginn bewusst auf Bedarfsinhalator verzichtet; keine Exposition gegenüber Allergenen bekannt. Vorerkrankungen: Allergisches Asthma seit Kindheit; im Frühjahr häufiger Beschwerden. Medikation: Budesonid/Formoterol 160/4,5 µg inhalativ 2-mal täglich; Salbutamol bei Bedarf. Allergien: Haselnüsse: orales Allergiesyndrom.',
      props: 'Turnhalle mit Matte und Wand, Sporttasche mit Notfallspray, Pfeife; Verneblermaske.',
      crew: '1 Figurantin (Patientin), 1 Figurant (Übungsleiter), 2–3 Zuschauer',
    }),
  phases: [
    {
      id: 'p1', name: 'Asthmaanfall', durS: 0, reset: true,
      p: { rhythm: 'ST', hr: 128, pulse: true, sys: 144, dia: 86, spo2: 92, rr: 30, etco2: 29, co2Obstruction: true, perfusionIndex: 2.4, temp1: 36.7 },
      note: 'Sitzt an der Hallenwand, stützt die Arme auf, spricht in kurzen Sätzen. GCS 15 · BZ 104 mg/dl. Exspiratorisches Giemen beidseits, verlängertes Exspirium.',
      checks: [
        abcde('kritisch eingestuft (Atemnot)'), c('Lagerung mit erhöhtem Oberkörper, Arme aufgestützt, Zuschauer entfernt'), o2('Sauerstoff bis SpO₂ > 94 %'), ...vitals(),
        c('Sprechfähigkeit und Erschöpfung beurteilt'), c('Eigenes Notfallspray: Hilfestellung bei der Anwendung'),
        k('NFS', 'Berodualin 30 Tropfen + 3 ml NaCl über Verneblermaske 6–8 l (AML I, KI HF > 140)'),
      ],
      next: [{ kind: 'manual', to: 'p3', label: 'Inhalation wirkt' }, { kind: 'time', s: 300, to: 'p2' }],
    },
    {
      id: 'p2', name: 'Schwerer Anfall', durS: 90,
      p: { rhythm: 'ST', hr: 136, pulse: true, sys: 138, dia: 82, spo2: 87, rr: 36, etco2: 36, co2Obstruction: true, perfusionIndex: 1.6 },
      note: 'Ohne Behandlung: spricht nur noch Worte, Einziehungen, schwitzt. GCS 15 · etCO₂ steigt wieder (Warnzeichen).',
      checks: [c('Re-Evaluation: schwerer Anfall erkannt'), o2('Sauerstoff 10–15 l/min'), naCall('schwerer Asthmaanfall'), k('NFS', 'Berodualin 30 Tropfen (AML I), falls noch nicht gegeben – Keine Wiederholung'), c('Kapnografie angeschlossen', 'co2')],
      next: [{ kind: 'manual', to: 'p3', label: 'Inhalation wirkt' }, { kind: 'manual', to: 'p4', label: 'Lebensbedrohlicher Anfall', saver: 'scenario' }],
    },
    {
      id: 'p3', name: 'Besserung · Transport', durS: 120,
      p: { rhythm: 'ST', hr: 112, pulse: true, sys: 132, dia: 80, spo2: 96, rr: 22, etco2: 35, co2Obstruction: true, perfusionIndex: 2.6 },
      note: 'Nach der Inhalation: ganze Sätze, leichtes Zittern (Nebenwirkung). GCS 15 · Giemen nur noch endexspiratorisch.',
      checks: [reeval(), c('Transport zur Abklärung, nicht vor Ort belassen'), handover('Auslöser, Notfallspray, Inhalation mit Uhrzeit, Verlauf')],
      next: [toEnd, { kind: 'manual', to: 'p4', label: 'Erneute Verschlechterung', saver: 'scenario' }],
    },
    {
      id: 'p4', name: 'Lebensbedrohlicher Anfall', durS: 60,
      p: { rhythm: 'ST', hr: 146, pulse: true, sys: 128, dia: 78, spo2: 82, rr: 14, etco2: 54, co2Obstruction: true, perfusionIndex: 1.0 },
      note: 'Szenario-Saver: still, erschöpft, kaum Atemgeräusch („leise Lunge“), Zyanose. GCS 13 · HF 146 – Berodualin ist jetzt kontraindiziert (AML I: HF > 140).',
      checks: [c('Lebensbedrohlicher Anfall erkannt (leise Lunge, Erschöpfung, etCO₂ steigt)'), k('NFS', 'Berodualin nicht gegeben: HF > 140 (AML I, Kontraindikation geprüft)'), k('NFS', 'Assistierte Beatmung mit Beutel und Maske, O₂ 15 l/min'), naCall('Lagemeldung'), c('Reanimationsbereitschaft')],
      next: [{ kind: 'manual', to: 'p3', label: 'Beatmung wirkt, Notarzt übernimmt' }],
    },
  ],
};

/** k-int-06: diabetische Ketoazidose – BZ, Volumen (NKV); ohne Versorgung Dehydratation, Szenario-Saver Bewusstlosigkeit mit Erbrechen */
const K_INT_06: Scenario = {
  v: 1, id: 'k-int-06', name: 'Durst und Atemmuster', difficulty: 'schwer', category: 'Internistisch', builtin: true, sensorsOff: true, crew: ['NFS'],
  briefing: 'Frau seit Tagen erschöpft, Übelkeit und Bauchschmerzen.',
  dispatch: { code: 'B1', keyword: 'Frau seit Tagen erschöpft, Übelkeit und Bauchschmerzen', location: 'Wohnung – Kirchenweg 5, Schleedorf', patient: 'weiblich, 31 Jahre', units: 'RTW' },
  info: 'Diabetische Ketoazidose bei Typ-1-Diabetes (Insulinpen seit zwei Tagen defekt): BZ 455 mg/dl, Kussmaul-Atmung (niedriges etCO₂), Exsikkose. Keine Insulingabe durch das Team. Isotone Elektrolytlösung 500 ml i.v. (NKV, AML II S. 19 Hypovolämie). Ohne Versorgung nach 6 min zunehmende Dehydratation mit Hypotonie und Eintrübung. Szenario-Saver: Bewusstlosigkeit mit Erbrechen – Seitenlage, Absaugen.',
  goals: ['Metabolischen Notfall trotz guter SpO₂ erkannt (BZ, Kussmaul-Atmung, Kapnografie)', 'Dehydratation beurteilt, isotone Elektrolytlösung 500 ml i.v. (NKV)', 'Keine eigenmächtige Insulingabe, Notarzt und Transport', 'Atemweg bei Eintrübung gesichert (Seitenlage, Absaugen)'],
  goalsCrm: ['Erklärung mit klarer Rückfrage zur Einwilligung', 'Lagebewusstsein', 'Aufgabenverteilung'],
  script: scriptOf(
    'Hinweis durch Angehörige bzw. Leitstelle: Insulinpen war seit zwei Tagen defekt; hat aus Angst vor dem Krankenhaus niemanden verständigt.',
    'Patientin lehnt den Transport zunächst ab, um die Katze nicht allein zu lassen (ab etwa 8 min, nur wenn das Team sicher arbeitet).',
    {
      plenum: 'Diabetische Ketoazidose. Beobachten: Wird trotz guter Sättigung ein metabolischer Notfall erkannt (BZ, Atemmuster, etCO₂)? Volumen nach Kompetenz, Umgang mit der Transportverweigerung wegen der Katze.',
      roleplay: 'Sagt: „Ich habe furchtbar Durst und muss ständig auf die Toilette.“ Zeigt: tiefe regelmäßige Atmung, trockene Zunge, stehende Hautfalten, Acetongeruch. Antwortet geordnet nur bei ruhiger Ansprache.',
      codeword: '„Übel“: die Patientin erbricht und trübt ein (Szenario-Saver).',
      patient: 'Insulinpen war seit zwei Tagen defekt; hat aus Angst vor dem Krankenhaus niemanden verständigt. Vorerkrankungen: Diabetes mellitus Typ 1 seit Jugend; letzte stationäre Einstellung vor drei Jahren. Medikation: Insulin degludec 18 E abends; Insulin lispro zur Mahlzeit nach persönlichem Kohlenhydratfaktor, zuletzt meist 4–8 E pro Mahlzeit. Allergien: Keine bekannten Allergien.',
      props: 'Sofa, leere Wasserflaschen, defekter Insulinpen, BZ-Messgerät (Anzeige „HI“ im Verlauf); Absaugpumpe.',
      crew: '1 Figurantin (Patientin), 1 Figurant (Nachbar, der angerufen hat)',
    }),
  phases: [
    {
      id: 'p1', name: 'Kussmaul-Atmung', durS: 0, reset: true,
      p: { rhythm: 'ST', hr: 128, pulse: true, sys: 100, dia: 65, spo2: 97, rr: 30, etco2: 22, perfusionIndex: 1.2, temp1: 37.1 },
      note: 'Liegt erschöpft auf dem Sofa, tiefe regelmäßige Atmung, Acetongeruch. GCS 15 · BZ 455 mg/dl · Bauchschmerz 5/10. Trockene Zunge, stehende Hautfalten, Rekap 3 s.',
      checks: [
        abcde('kritisch eingestuft'), ...vitals(), c('Blutzucker gemessen'), c('Kapnografie: niedriges etCO₂ bei tiefer Atmung', 'co2'), c('Kussmaul-Atmung und Dehydratationszeichen erkannt'),
        c('Keine eigenmächtige Insulingabe'), naCall('Bewusstseinsstörung droht'), pvk(),
        // AML II S. 19: ab 14. vLJ 500 ml i.v., KI Lungenödem; einmal wiederholbar
        k('NKV', 'Isotone Elektrolytlösung 500 ml i.v. (AML II Hypovolämie, Lungenödem ausgeschlossen)'),
      ],
      next: [{ kind: 'manual', to: 'p3', label: 'Versorgt, Transport' }, { kind: 'time', s: 360, to: 'p2' }],
    },
    {
      id: 'p2', name: 'Dehydratation, Eintrübung', durS: 90,
      p: { rhythm: 'ST', hr: 138, pulse: true, sys: 86, dia: 56, spo2: 96, rr: 34, etco2: 18, perfusionIndex: 0.6 },
      note: 'Somnolent, antwortet verzögert, kalte Extremitäten. GCS 13 · BZ „HI“ (über Messbereich) · Rekap 4 s.',
      checks: [c('Re-Evaluation: Verschlechterung erkannt'), c('Flach lagern, Wärmeerhalt'), naCall('Lagemeldung'), k('NKV', 'Isotone Elektrolytlösung 500 ml i.v. (AML II), ohne Besserung einmal wiederholt')],
      next: [{ kind: 'manual', to: 'p3', label: 'Versorgt, Transport' }, { kind: 'manual', to: 'p4', label: 'Bewusstlos mit Erbrechen', saver: 'scenario' }],
    },
    {
      id: 'p3', name: 'Transport', durS: 120,
      p: { rhythm: 'ST', hr: 116, pulse: true, sys: 106, dia: 68, spo2: 97, rr: 28, etco2: 22, perfusionIndex: 1.4 },
      note: 'Etwas wacher, will wegen der Katze nicht mit. GCS 15 · BZ 448 mg/dl. Kussmaul-Atmung hält an.',
      checks: [reeval(), c('Transportverweigerung: Aufklärung über Lebensgefahr, Versorgung der Katze organisiert'), handover('BZ-Werte, defekter Pen, Volumen, Verlauf')],
      next: [toEnd, { kind: 'manual', to: 'p4', label: 'Erbrechen beim Transport', saver: 'scenario' }],
    },
    {
      id: 'p4', name: 'Bewusstlos mit Erbrechen', durS: 60,
      p: { rhythm: 'ST', hr: 142, pulse: true, sys: 82, dia: 52, spo2: 91, rr: 32, etco2: 18, perfusionIndex: 0.5 },
      note: 'Szenario-Saver: erbricht schwallartig, reagiert nur auf Schmerz. GCS 8 · gurgelndes Atemgeräusch.',
      checks: [c('Stabile Seitenlage, Absaugen, Atemweg frei'), o2(), naCall('Lagemeldung'), c('Aspirationsgefahr in der Übergabe genannt')],
      next: [{ kind: 'manual', to: 'p3', label: 'Atemweg frei, Transport' }],
    },
  ],
};

/** k-int-07: stabile SVT – Perfusion statt Frequenz, 12-Kanal-EKG, Pads; nach 7 min instabil, Szenario-Saver Synkope */
const K_INT_07: Scenario = {
  v: 1, id: 'k-int-07', name: 'Herzrasen an der Bushaltestelle', difficulty: 'mittel', category: 'Internistisch', builtin: true, sensorsOff: true, crew: ['NFS'],
  briefing: 'Frau mit Herzklopfen, wach und ansprechbar.',
  dispatch: { code: 'B1', keyword: 'Frau mit Herzklopfen, wach und ansprechbar', location: 'Bushaltestelle Ortsmitte – Hauptstraße, Köstendorf', patient: 'weiblich, 46 Jahre', units: 'RTW' },
  info: 'Paroxysmale supraventrikuläre Tachykardie (184/min) seit 35 min, zunächst stabil. Keine Kardioversion, kein Medikament der AML – das ist ärztlich. 12-Kanal-EKG, Pads vorsorglich, Notarzt. Nach 7 min ohne Transport Zeichen der Instabilität (Hypotonie, Brustenge, Schwindel). Szenario-Saver: Synkope beim Umsetzen. Life-Saver: spontane Umwandlung in den Sinusrhythmus.',
  goals: ['Perfusion statt nur Frequenz beurteilt (Blutdruck, Bewusstsein, Brustschmerz, Haut)', '12-Kanal-EKG abgeleitet und übermittelt, Pads vorsorglich geklebt', 'Instabilitätszeichen erkannt, Notarzt (Kardioversion ist ärztlich)', 'Nach Umwandlung: 12-Kanal-EKG im Sinusrhythmus, Transport zur Abklärung'],
  goalsCrm: ['Bei aufkommender Instabilität Teamplan laut aktualisieren', 'Lagebewusstsein', 'Aufgabenverteilung'],
  script: scriptOf(
    'Die Patientin presst beim Husten, das Herzrasen hört plötzlich auf (Instruktor löst „Sinusrhythmus“ aus).',
    'Beim Umsetzen auf die Trage wird ihr schwarz vor Augen, sie sackt zusammen (Synkope). Zusätzlich drängt der Busfahrer, die Haltestelle freizumachen.',
    {
      plenum: 'Tachykarde Rhythmusstörung, zunächst stabil. Beobachten: Beurteilung der Perfusion, 12-Kanal-EKG, Pads, Nachforderung, Umgang mit dem drängenden Busfahrer, Erkennen der Instabilität.',
      roleplay: 'Sagt: „Mein Herz schlägt plötzlich unglaublich schnell.“ Zeigt: regelmäßiger sehr schneller Puls, diskreter Schwindel, keine Atemnot in Ruhe. Antwortet geordnet nur bei ruhiger Ansprache.',
      codeword: '„Schwarz“: die Patientin wird beim Aufstehen fast bewusstlos (Szenario-Saver Synkope).',
      patient: 'Frühere kurze Episoden endeten spontan; heute bereits 35 Minuten anhaltend. Vorerkrankungen: Bekanntes paroxysmales supraventrikuläres Herzrasen, keine strukturelle Herzerkrankung. Medikation: Keine Dauermedikation; gelegentlich Magnesiumpräparat. Allergien: Keine bekannten Allergien.',
      props: 'Bank der Bushaltestelle, Regenschirm, Handtasche; Regen- und Verkehrsgeräusche.',
      crew: '1 Figurantin (Patientin), 1 Figurant (Busfahrer)',
    }),
  phases: [
    {
      id: 'p1', name: 'Herzrasen, stabil', durS: 0, reset: true,
      p: { rhythm: 'SVT', hr: 184, pulse: true, sys: 112, dia: 74, spo2: 97, rr: 22, etco2: 33, perfusionIndex: 1.6, temp1: 36.8 },
      note: 'Sitzt auf der Bank, Hand auf der Brust, wach und orientiert. GCS 15 · BZ 108 mg/dl · Brustdruck 2/10. Regelmäßiger, sehr schneller Puls, Haut warm, Rekap 2 s.',
      checks: [
        abcde('kritisch eingestuft (Tachykardie)'), c('Lagerung: RR sys > 90 mmHg erhöhter Oberkörper, < 90 mmHg flach'), ...vitals(),
        c('12-Kanal-EKG abgeleitet und übermittelt', 'rekg'), c('Puls mit Perfusion und Blutdruck abgeglichen'), c('Pads geklebt (Reanimationsbereitschaft)', 'pads'), naCall('Tachykardie, Kardioversion ärztlich'), pvk(),
      ],
      next: [{ kind: 'manual', to: 'p3', label: 'Transport mit Monitoring' }, { kind: 'time', s: 420, to: 'p2' }, { kind: 'manual', to: 'p4', label: 'Spontane Umwandlung in Sinusrhythmus', saver: 'life' }],
    },
    {
      id: 'p2', name: 'Instabil: Hypotonie', durS: 60,
      p: { rhythm: 'SVT', hr: 196, pulse: true, sys: 84, dia: 56, spo2: 95, rr: 26, etco2: 30, perfusionIndex: 0.7 },
      note: 'Nach 7 min: blass, kaltschweißig, Schwindel, Brustenge 5/10. GCS 15 · Rekap 3 s.',
      checks: [c('Instabilitätszeichen erkannt (Hypotonie, Brustschmerz, Schwindel)'), c('Flach lagern, Beine hoch'), c('Pads geklebt, Defibrillator bereit', 'pads'), naCall('Lagemeldung: instabile Tachykardie'), o2()],
      next: [{ kind: 'manual', to: 'p3', label: 'Notarzt übernimmt, Transport' }, { kind: 'manual', to: 'p5', label: 'Synkope', saver: 'scenario' }, { kind: 'manual', to: 'p4', label: 'Spontane Umwandlung in Sinusrhythmus', saver: 'life' }],
    },
    {
      id: 'p3', name: 'Transport mit Monitoring', durS: 90,
      p: { rhythm: 'SVT', hr: 176, pulse: true, sys: 110, dia: 72, spo2: 97, rr: 20, etco2: 34, perfusionIndex: 1.4 },
      note: 'Unverändert regelmäßige Tachykardie, wach. GCS 15.',
      checks: [reeval(), c('Transport liegend, Defibrillator am Patienten'), handover('Beginn, 12-Kanal-EKG, Blutdruckverlauf, frühere Episoden')],
      next: [toEnd, { kind: 'manual', to: 'p4', label: 'Spontane Umwandlung in Sinusrhythmus', saver: 'life' }, { kind: 'manual', to: 'p5', label: 'Synkope beim Umsetzen', saver: 'scenario' }],
    },
    {
      id: 'p4', name: 'Sinusrhythmus', durS: 10,
      p: { rhythm: 'SR', hr: 92, pulse: true, sys: 122, dia: 78, spo2: 98, rr: 18, etco2: 36, perfusionIndex: 2.4 },
      note: 'Das Herzrasen hört schlagartig auf, die Patientin ist erleichtert. GCS 15 · Beschwerdefrei.',
      checks: [c('12-Kanal-EKG im Sinusrhythmus abgeleitet und übermittelt', 'rekg'), c('Transport zur Abklärung trotz Beschwerdefreiheit empfohlen'), handover('Dauer der Tachykardie, beide 12-Kanal-EKG, Verlauf')],
      next: [toEnd],
    },
    {
      id: 'p5', name: 'Synkope', durS: 30,
      p: { rhythm: 'SVT', hr: 208, pulse: true, sys: 72, dia: 46, spo2: 94, rr: 24, etco2: 28, perfusionIndex: 0.4 },
      note: 'Szenario-Saver: sackt beim Umsetzen zusammen, nach wenigen Sekunden wieder ansprechbar, verwirrt. GCS 13 · Radialispuls kaum tastbar.',
      checks: [c('Atmung und Puls geprüft – Puls vorhanden, kein Kreislaufstillstand'), c('Flach lagern, Beine hoch'), c('Pads geklebt, Defibrillator bereit', 'pads'), naCall('Lagemeldung: Synkope')],
      next: [{ kind: 'manual', to: 'p3', label: 'Wieder stabiler, Notarzt übernimmt' }, { kind: 'manual', to: 'p4', label: 'Spontane Umwandlung in Sinusrhythmus', saver: 'life' }],
    },
  ],
};

/** k-int-08: obere GI-Blutung unter Rivaroxaban – Schockzeichen früh, Volumen (NKV); Szenario-Saver massives Bluterbrechen */
const K_INT_08: Scenario = {
  v: 1, id: 'k-int-08', name: 'Schwarzer Stuhl und Schwindel', difficulty: 'schwer', category: 'Internistisch', builtin: true, sensorsOff: true, crew: ['NFS'],
  briefing: 'Herr sehr schwach nach Toilettengang.',
  dispatch: { code: 'B1', keyword: 'Herr sehr schwach nach Toilettengang', location: 'Einfamilienhaus, Badezimmer – Feldweg 9, Seeham', patient: 'männlich, 73 Jahre', units: 'RTW' },
  info: 'Obere gastrointestinale Blutung unter Rivaroxaban (Teerstuhl, Kaffeesatzerbrechen) mit beginnender Hypovolämie. Flach lagern, Wärmeerhalt, isotone Elektrolytlösung 500 ml i.v. (NKV, AML II S. 19). Ohne Versorgung nach 5 min hämorrhagischer Schock. Szenario-Saver: massives Bluterbrechen mit Aspirationsgefahr.',
  goals: ['Blutungsquelle und Antikoagulation erfragt (Teerstuhl, Kaffeesatz, Rivaroxaban)', 'Schockzeichen früh erkannt (Rekap, Schockindex, Bewusstsein)', 'Flach lagern, Wärmeerhalt, Volumen 500 ml i.v. (NKV)', 'Notarzt, rascher Transport in eine Klinik mit Endoskopie'],
  goalsCrm: ['Hilfsanforderung vor schwieriger Umlagerung', 'Lagebewusstsein', 'Aufgabenverteilung'],
  script: scriptOf(
    'Hinweis durch Angehörige bzw. Leitstelle: Seit gestern Teerstuhl, heute einmal kaffeesatzähnliches Erbrechen, Antikoagulation zuletzt gestern.',
    'Partner findet Medikamentenschachtel erst nach Transportvorbereitung (ab etwa 8 min, nur wenn das Team sicher arbeitet).',
    {
      plenum: 'Obere GI-Blutung unter Antikoagulation. Beobachten: Wird die Schocksymptomatik trotz noch normalem Blutdruck erkannt? Lagerung, Wärmeerhalt, Volumen nach Kompetenz, Zielklinik.',
      roleplay: 'Sagt: „Beim Aufstehen wird mir schwarz vor Augen.“ Zeigt: blass, kühle Haut, rekapilläre Füllung 3 s; dunkel-schwarzer Stuhl sichtbar. Antwortet geordnet nur bei ruhiger Ansprache.',
      codeword: '„Schwall“: der Patient erbricht massiv Blut (Szenario-Saver).',
      patient: 'Seit gestern Teerstuhl, heute einmal kaffeesatzähnliches Erbrechen, Antikoagulation zuletzt gestern. Vorerkrankungen: Vorhofflimmern, frühere Ulkuskrankheit und Knieprothese. Medikation: Rivaroxaban 20 mg abends; Pantoprazol 20 mg morgens. Allergien: Keine bekannten Allergien.',
      props: 'Enges Bad mit nassen Fliesen, Teerstuhl-Moulage in der Toilette, Eimer mit Kaffeesatz-Erbrochenem, Medikamentenschachtel Rivaroxaban; Absaugpumpe, Rettungsdecke.',
      crew: '1 Figurant (Patient), 1 Figurantin (Partnerin)',
    }),
  phases: [
    {
      id: 'p1', name: 'Beginnende Hypovolämie', durS: 0, reset: true,
      p: { rhythm: 'AF', hr: 118, pulse: true, sys: 96, dia: 62, spo2: 96, rr: 24, etco2: 33, perfusionIndex: 1.0, temp1: 36.2 },
      note: 'Hockt vor der Toilette, blass, kühle Haut. GCS 15 · BZ 115 mg/dl · Rekap 3 s · Schwindel beim Aufstehen. Teerstuhl sichtbar.',
      checks: [
        abcde('kritisch eingestuft (Schockzeichen)'), c('Flach lagern, nicht mehr aufstehen lassen, Wärmeerhalt'), ...vitals(), c('Rekapillarisierung kontrolliert'),
        c('Teerstuhl, Bluterbrechen und Antikoagulation erfragt'), naCall('Blutung unter Antikoagulation'), pvk(),
        k('NKV', 'Isotone Elektrolytlösung 500 ml i.v. (AML II Hypovolämie, Lungenödem ausgeschlossen)'),
      ],
      next: [{ kind: 'manual', to: 'p3', label: 'Versorgt, Transport' }, { kind: 'time', s: 300, to: 'p2' }],
    },
    {
      id: 'p2', name: 'Hämorrhagischer Schock', durS: 90,
      p: { rhythm: 'AF', hr: 136, pulse: true, sys: 78, dia: 50, spo2: 95, rr: 28, etco2: 28, perfusionIndex: 0.5 },
      note: 'Ohne Versorgung: kaltschweißig, unruhig, Durst. GCS 14 · Rekap 4 s · Radialispuls schwach.',
      checks: [c('Re-Evaluation: Schock erkannt'), c('Schocklage, Wärmeerhalt'), o2(), naCall('Lagemeldung'), k('NKV', 'Isotone Elektrolytlösung 500 ml i.v. (AML II), ohne Besserung einmal wiederholt')],
      next: [{ kind: 'manual', to: 'p3', label: 'Versorgt, Transport' }, { kind: 'manual', to: 'p4', label: 'Massives Bluterbrechen', saver: 'scenario' }],
    },
    {
      id: 'p3', name: 'Stabilisiert · Transport', durS: 120,
      p: { rhythm: 'AF', hr: 108, pulse: true, sys: 102, dia: 64, spo2: 97, rr: 22, etco2: 33, perfusionIndex: 1.2 },
      note: 'Unter Lagerung und Volumen etwas besser. GCS 15 · Rekap 2–3 s. Partnerin bringt die Medikamentenschachtel.',
      checks: [reeval(), c('Zielklinik mit Endoskopie, Voranmeldung'), handover('Teerstuhl, Kaffeesatz, Rivaroxaban zuletzt gestern, Volumen, Verlauf')],
      next: [toEnd, { kind: 'manual', to: 'p4', label: 'Bluterbrechen beim Transport', saver: 'scenario' }],
    },
    {
      id: 'p4', name: 'Massives Bluterbrechen', durS: 60,
      p: { rhythm: 'AF', hr: 148, pulse: true, sys: 72, dia: 44, spo2: 92, rr: 30, etco2: 26, perfusionIndex: 0.4 },
      note: 'Szenario-Saver: erbricht schwallartig hellrotes Blut, trübt ein. GCS 12 · gurgelnde Atmung.',
      checks: [c('Seitenlage, Absaugen, Atemweg frei'), o2('Sauerstoff 15 l/min'), naCall('Lagemeldung'), c('Reanimationsbereitschaft'), k('NKV', 'Isotone Elektrolytlösung 500 ml i.v. (AML II), einmal wiederholt')],
      next: [{ kind: 'manual', to: 'p3', label: 'Atemweg frei, Transport' }],
    },
  ],
};

/** k-int-09: Lungenembolie nach Fraktur – O₂, 12-Kanal-EKG, keine Eigenbelastung; Szenario-Saver PEA */
const K_INT_09: Scenario = {
  v: 1, id: 'k-int-09', name: 'Atemnot nach langem Sitzen', difficulty: 'schwer', category: 'Internistisch', builtin: true, sensorsOff: true, crew: ['NFS'],
  briefing: 'Plötzlich stechender Brustschmerz und Luftnot.',
  dispatch: { code: 'B1', keyword: 'Plötzlich stechender Brustschmerz und Luftnot', location: 'Bürogebäude, 1. Stock – Gewerbestraße 6, Obertrum', patient: 'weiblich, 43 Jahre', units: 'RTW' },
  info: 'Lungenembolie bei Sprunggelenksfraktur, Thromboseprophylaxe ausgelassen, lange Autofahrt. Sauerstoff, Lagerung, keine Eigenbelastung, 12-Kanal-EKG, Notarzt. Ohne Transport nach 6 min Rechtsherzbelastung mit Hypotonie (etCO₂ fällt durch Totraumventilation). Szenario-Saver: Kreislaufstillstand (PEA) – Reanimation, Adrenalin i.v. (NKV), Ursache Lungenembolie benennen.',
  goals: ['Diskrepanz erkannt: Atemnot und Tachykardie mit Thromboserisiko statt „muskulär“', 'Sauerstoff, 12-Kanal-EKG, Notarzt, Transport ohne Eigenbelastung', 'Hypotonie als Warnzeichen erkannt, Reanimationsbereitschaft', 'PEA: hochwertige HLW, Adrenalin nach AML II (NKV), Ursache benannt'],
  goalsCrm: ['Gegenanker durch gezielte Anamnese statt vorschnelle Diagnose', 'Lagebewusstsein', 'Aufgabenverteilung'],
  script: scriptOf(
    'Hinweis durch Angehörige bzw. Leitstelle: Trägt Unterschenkelorthese, letzte Woche 9-stündige Autofahrt.',
    'Kollegin gibt an, der Schmerz sei sicher muskulär vom Sitzen (ab etwa 8 min, nur wenn das Team sicher arbeitet).',
    {
      plenum: 'Lungenembolie im Büro. Beobachten: Wird das Thromboserisiko erfragt und gegen die Meinung der Kollegin („muskulär“) gewichtet? Transport ohne Eigenbelastung trotz kaputtem Aufzug, Reanimationsbereitschaft.',
      roleplay: 'Sagt: „Es sticht beim Einatmen auf der rechten Seite.“ Zeigt: tachypnoe, geringe rechtsseitige Thoraxexkursion, einseitige Unterschenkelschwellung. Antwortet geordnet nur bei ruhiger Ansprache.',
      codeword: '„Kollaps“: die Patientin sackt im Stiegenhaus zusammen (Szenario-Saver PEA).',
      patient: 'Trägt Unterschenkelorthese, letzte Woche 9-stündige Autofahrt. Vorerkrankungen: Keine chronische Herz-Lungen-Erkrankung; Sprunggelenksfraktur vor drei Wochen. Medikation: Enoxaparin 40 mg s.c. einmal täglich laut Entlassungsplan, seit drei Tagen ausgelassen. Allergien: Keine bekannten Allergien.',
      props: 'Bürostuhl und Schreibtisch, Unterschenkelorthese, Tragestuhl; Reanimationspuppe für den Saver.',
      crew: '1 Figurantin (Patientin, für den Saver Puppe), 1 Figurantin (Kollegin)',
    }),
  phases: [
    {
      id: 'p1', name: 'Atemnot mit Thoraxschmerz', durS: 0, reset: true,
      p: { rhythm: 'ST', hr: 126, pulse: true, sys: 118, dia: 76, spo2: 91, rr: 28, etco2: 30, perfusionIndex: 1.6, temp1: 37.2 },
      note: 'Sitzt auf dem Bürostuhl, atemabhängiger Schmerz rechts 7/10. GCS 15 · BZ 106 mg/dl. Rechter Unterschenkel geschwollen (Orthese), Lunge seitengleich belüftet.',
      checks: [
        abcde('kritisch eingestuft'), c('Lagerung mit erhöhtem Oberkörper, keine körperliche Anstrengung'), o2(), ...vitals(),
        c('12-Kanal-EKG abgeleitet und übermittelt', 'rekg'), c('Thromboserisiko und Immobilisation erfragt'), c('Transport ohne Eigenbelastung (Tragestuhl/Trage)'), naCall('Verdacht Lungenembolie'), pvk(),
      ],
      next: [{ kind: 'manual', to: 'p3', label: 'Transport ohne Eigenbelastung' }, { kind: 'time', s: 360, to: 'p2' }],
    },
    {
      id: 'p2', name: 'Rechtsherzbelastung', durS: 90,
      p: { rhythm: 'ST', hr: 140, pulse: true, sys: 92, dia: 60, spo2: 86, rr: 32, etco2: 24, perfusionIndex: 0.8 },
      note: 'Nach 6 min: Unruhe, Halsvenen gestaut, Lippenzyanose, Schwindel. GCS 15 · etCO₂ fällt trotz schneller Atmung (Totraum).',
      checks: [c('Re-Evaluation: Hypotonie und Hypoxie erkannt'), o2('Sauerstoff 15 l/min über Maske mit Reservoir'), naCall('Lagemeldung'), c('Reanimationsbereitschaft, Pads bereit'), c('Kapnografie angeschlossen', 'co2')],
      next: [{ kind: 'manual', to: 'p3', label: 'Transport, Notarzt unterwegs' }, { kind: 'manual', to: 'p4', label: 'Kollaps: Kreislaufstillstand', saver: 'scenario' }],
    },
    {
      id: 'p3', name: 'Transport', durS: 120,
      p: { rhythm: 'ST', hr: 118, pulse: true, sys: 112, dia: 72, spo2: 94, rr: 26, etco2: 30, perfusionIndex: 1.4 },
      note: 'Unter Sauerstoff etwas weniger Atemnot. GCS 15 · Schmerz 6/10.',
      checks: [reeval(), c('Zielklinik mit Herzkatheter/Intensivstation'), handover('Fraktur, Enoxaparin ausgelassen, Autofahrt, Verlauf')],
      next: [toEnd, { kind: 'manual', to: 'p4', label: 'Kollaps beim Transport', saver: 'scenario' }],
    },
    {
      id: 'p4', name: 'Kreislaufstillstand (PEA)', durS: 0,
      p: { rhythm: 'ST', hr: 132, pulse: false, rr: 0, cpr: false, etco2: 12, perfusionIndex: 0.1 },
      note: 'Szenario-Saver: reagiert nicht, keine normale Atmung, kein Puls. Am Monitor Sinustachykardie – PEA.',
      checks: [...peaChecks('Lungenembolie'), k('NKV', 'Isotone Elektrolytlösung i.v. zum Nachspülen (AML II)')],
      next: [{ kind: 'manual', to: 'p5', label: 'ROSC' }, { kind: 'time', s: 480, to: 'p5' }],
    },
    {
      id: 'p5', name: 'ROSC', durS: 0,
      p: { ...ROSC, hr: 124, sys: 92, dia: 56, spo2: 90, etco2: 34 },
      note: 'Puls tastbar, hypoton, bewusstlos. Lungenembolie weiter wahrscheinlich – rascher Transport.',
      checks: roscChecks(),
      next: [toEnd],
    },
  ],
};

/** k-int-10: hypertensiver Notfall mit Sehstörung – Urapidil (NKV); ohne Versorgung neurologisches Defizit, Szenario-Saver Krampfanfall */
const K_INT_10: Scenario = {
  v: 1, id: 'k-int-10', name: 'Kopfschmerz mit sehr hohem Blutdruck', difficulty: 'mittel', category: 'Internistisch', builtin: true, sensorsOff: true, crew: ['NFS'],
  briefing: 'Starker Kopfweh, Blutdruck laut Ehefrau sehr hoch.',
  dispatch: { code: 'B1', keyword: 'Starker Kopfweh, Blutdruck laut Ehefrau sehr hoch', location: 'Reihenhaus – Ahornweg 14, Mattsee', patient: 'männlich, 62 Jahre', units: 'RTW' },
  info: 'Hypertensiver Notfall (224/124 mmHg) mit Kopfschmerz und Sehstörung nach Absetzen der Antihypertensiva. Indikation für Urapidil 5 mg i.v. (NKV, AML II S. 20): höchstens 25 % senken und nicht unter 160 mmHg systolisch, Wiederholung alle 5 min, höchstens 25 mg. Ohne Versorgung nach 7 min neurologisches Defizit (Schlaganfallverdacht). Szenario-Saver: Krampfanfall (hypertensive Enzephalopathie) – Benzodiazepin nach AML I bzw. II.',
  goals: ['Endorgansymptome erkannt (Kopfschmerz, Sehstörung, Neurologie)', 'Blutdruck beidseits, FAST wiederholt, 12-Kanal-EKG', 'Urapidil nach AML II (NKV): höchstens 25 % Senkung, nicht unter 160 mmHg sys', 'Ehefrau von eigener doppelter Tablettendosis abgehalten'],
  goalsCrm: ['Prioritäten trotz Zahlenfixierung regelmäßig überprüfen', 'Lagebewusstsein', 'Aufgabenverteilung'],
  script: scriptOf(
    'Hinweis durch Angehörige bzw. Leitstelle: Hat Blutdruckmedikation seit vier Tagen wegen vergessener Nachbestellung nicht genommen.',
    'Ehefrau will dem Patienten selbst eine doppelte Tablettendosis geben (ab etwa 8 min, nur wenn das Team sicher arbeitet).',
    {
      plenum: 'Hypertensiver Notfall. Beobachten: Endorgansymptome, Blutdruck beidseits, neurologische Kontrolle, Urapidil mit Zielwert (keine zu starke Senkung), Umgang mit der Ehefrau und ihren Tabletten.',
      roleplay: 'Sagt: „Mir wird verschwommen, und der Kopf hämmert.“ Zeigt: visuelle Unschärfe, Kopfweh, aktuell ohne eindeutige Fokalneurologie. Antwortet geordnet nur bei ruhiger Ansprache.',
      codeword: '„Zucken“: der Patient krampft (Szenario-Saver).',
      patient: 'Hat Blutdruckmedikation seit vier Tagen wegen vergessener Nachbestellung nicht genommen. Vorerkrankungen: Seit Jahren arterielle Hypertonie, früher Raucher; zuletzt unregelmäßige Therapie. Medikation: Amlodipin 5 mg morgens; Candesartan 8 mg morgens. Allergien: Keine bekannten Allergien.',
      props: 'Sessel, lauter Fernseher, Blutdruckmessgerät der Ehefrau mit Zettel voller Werte, Tablettenschachteln.',
      crew: '1 Figurant (Patient), 1 Figurantin (Ehefrau)',
    }),
  phases: [
    {
      id: 'p1', name: 'Kopfschmerz und Sehstörung', durS: 0, reset: true,
      p: { rhythm: 'SR', hr: 96, pulse: true, sys: 224, dia: 124, spo2: 97, rr: 22, etco2: 33, perfusionIndex: 2.4, temp1: 36.8 },
      note: 'Sitzt im Sessel, hält sich den Kopf, sieht verschwommen. GCS 15 · BZ 117 mg/dl · Kopfschmerz 8/10. FAST unauffällig, Pupillen isokor.',
      checks: [
        abcde('kritisch eingestuft'), c('Lagerung mit erhöhtem Oberkörper'), ...vitals(), c('Blutdruck beidseits gemessen'), c('12-Kanal-EKG abgeleitet und übermittelt', 'rekg'),
        c('Neurologischer Status (FAST) wiederholt'), c('Blutzucker gemessen'), naCall('hypertensiver Notfall'), pvk(),
        // AML II S. 20: ab 18. vLJ 5 mg i.v. mit 10 ml NaCl, max. −25 % und nicht < 160 mmHg sys, alle 5 min, max. 25 mg
        k('NKV', 'Urapidil 5 mg i.v. (AML II): höchstens −25 %, nicht unter 160 mmHg sys, Wiederholung alle 5 min'),
      ],
      next: [{ kind: 'manual', to: 'p3', label: 'Blutdruck gesenkt bzw. Transport' }, { kind: 'time', s: 420, to: 'p2' }],
    },
    {
      id: 'p2', name: 'Neurologisches Defizit', durS: 90,
      p: { rhythm: 'ST', hr: 104, pulse: true, sys: 236, dia: 130, spo2: 96, rr: 24, etco2: 33, perfusionIndex: 2.0 },
      note: 'Nach 7 min: rechte Hand schwach, verwaschene Sprache. GCS 14 · FAST positiv (Arm, Sprache) · Symptombeginn jetzt mit Uhrzeit festhalten.',
      checks: [c('Re-Evaluation: neues Defizit erkannt, FAST positiv'), c('Symptombeginn mit Uhrzeit dokumentiert'), c('Stroke-Unit über die Leitstelle vorangemeldet'), naCall('Lagemeldung'), k('NKV', 'Urapidil 5 mg i.v. (AML II), nicht unter 160 mmHg sys')],
      next: [{ kind: 'manual', to: 'p3', label: 'Transport zur Stroke-Unit' }, { kind: 'manual', to: 'p4', label: 'Krampfanfall', saver: 'scenario' }],
    },
    {
      id: 'p3', name: 'Blutdruck gesenkt · Transport', durS: 180,
      p: { rhythm: 'SR', hr: 90, pulse: true, sys: 176, dia: 104, spo2: 97, rr: 20, etco2: 36, perfusionIndex: 2.4 },
      note: 'Kopfschmerz 6/10, Sehen etwas besser. GCS 15 bzw. Defizit unverändert. Blutdruck um etwa 21 % gesenkt.',
      checks: [c('Blutdruck alle 5 min, Ziel nicht unter 160 mmHg sys', 'nibd'), reeval(), handover('Blutdruckverlauf, Medikamente mit Gesamtdosis, Neurologie, abgesetzte Medikamente')],
      next: [toEnd, { kind: 'manual', to: 'p4', label: 'Krampfanfall beim Transport', saver: 'scenario' }],
    },
    {
      id: 'p4', name: 'Krampfanfall', durS: 15,
      p: { rhythm: 'ST', hr: 132, pulse: true, sys: 238, dia: 128, spo2: 88, rr: 10, etco2: 46, perfusionIndex: 1.4, muscleArtifact: 0.9, motionArtifact: 0.6 },
      note: 'Szenario-Saver: generalisierter tonisch-klonischer Anfall, hält an. EKG und SpO₂ voller Artefakte.',
      checks: [
        c('Vor Verletzungen geschützt, Anfallsdauer gemessen'), o2(),
        { ...k('NFS', 'Diazepam 10 mg rektal oder Midazolam 10 mg bukkal (AML I) – keine Wiederholung', 'event', 'Sedierung'), bis: 'NKA' },
        k('NKV', 'Midazolam 2 mg i.v. (AML II), nach 5 min einmal wiederholbar', 'event', 'Sedierung'),
      ],
      next: [{ kind: 'event', ev: 'Sedierung', to: 'p5' }, { kind: 'manual', to: 'p5', label: 'Anfall endet' }],
    },
    {
      id: 'p5', name: 'Nach dem Anfall', durS: 60,
      p: { rhythm: 'ST', hr: 112, pulse: true, sys: 210, dia: 118, spo2: 93, rr: 14, etco2: 42, perfusionIndex: 1.8, muscleArtifact: 0, motionArtifact: 0 },
      note: 'Anfall beendet, tief postiktal. GCS 9. Atemweg freihalten, Kapnografie.',
      checks: [c('Seitenlage, Atemweg frei'), c('Kapnografie angeschlossen, Atemfrequenz überwacht', 'co2'), naCall('Lagemeldung')],
      next: [{ kind: 'manual', to: 'p3', label: 'Atmung stabil, Transport' }],
    },
  ],
};

/** k-neu-02: TIA – rückgebildete Symptome sind zeitkritisch; nach 8 min erneute Symptomatik, Szenario-Saver neues Vorhofflimmern */
const K_NEU_02: Scenario = {
  v: 1, id: 'k-neu-02', name: 'Kurz nicht sprechen können', difficulty: 'mittel', category: 'Neurologisch', builtin: true, sensorsOff: true,
  briefing: 'Mann hatte 10 Minuten Sprachstörung, jetzt wieder normal.',
  dispatch: { code: 'B1', keyword: 'Mann hatte 10 Minuten Sprachstörung, jetzt wieder normal', location: 'Bauernhof – Moosweg 2, Berndorf', patient: 'männlich, 66 Jahre', units: 'RTW' },
  info: 'Transitorische ischämische Attacke: Mundwinkel und Sprache waren für etwa 15 min gestört (Video der Ehefrau), jetzt unauffällig. Rückgebildete Symptome sind ein Warnzeichen – Abklärung in der Stroke-Unit, Uhrzeiten von Beginn und Ende. Ohne Transport nach 8 min erneute Symptomatik (jetzt Schlaganfall, neue Uhrzeit). Szenario-Saver: neu aufgetretenes Vorhofflimmern am Monitor als mögliche Ursache – 12-Kanal-EKG.',
  goals: ['Rückgebildete Symptomatik als zeitkritisches Warnzeichen behandelt', 'Beginn und Ende mit Uhrzeit (Video der Ehefrau), BZ gemessen', 'Stroke-Unit über die Leitstelle organisiert, Patient vom Weiterarbeiten abgehalten', 'Erneutes Defizit erkannt, neue Uhrzeit dokumentiert'],
  goalsCrm: ['Verständlich über Risiko informieren ohne Druck auszuüben', 'Lagebewusstsein', 'Aufgabenverteilung'],
  script: scriptOf(
    'Hinweis durch Angehörige bzw. Leitstelle: Ehefrau sah schiefen Mund und konnte Wortfindungsstörung auf Video belegen.',
    'Patient will zuerst Stallarbeit beenden (ab etwa 8 min, nur wenn das Team sicher arbeitet).',
    {
      plenum: 'Transitorische ischämische Attacke. Beobachten: Wird die Rückbildung als Entwarnung missverstanden? Uhrzeiten, BZ, Video der Ehefrau, Überzeugungsarbeit gegen die Stallarbeit, Monitoring im Verlauf.',
      roleplay: 'Sagt: „Jetzt geht es mir ja wieder gut.“ Zeigt: kein fokalneurologisches Defizit mehr, FAST aktuell unauffällig. Antwortet geordnet nur bei ruhiger Ansprache.',
      codeword: '„Video“: die Ehefrau zeigt das Handyvideo mit schiefem Mund und Wortfindungsstörung.',
      patient: 'Ehefrau sah schiefen Mund und konnte Wortfindungsstörung auf Video belegen. Vorerkrankungen: Arterielle Hypertonie, Diabetes mellitus Typ 2. Medikation: Metformin 1000 mg morgens und abends; Ramipril 5 mg morgens. Allergien: Keine bekannten Allergien.',
      props: 'Stalltür, Arbeitskleidung, Handy mit „Video“; Traktorgeräusch.',
      crew: '1 Figurant (Patient), 1 Figurantin (Ehefrau)',
    }),
  phases: [
    {
      id: 'p1', name: 'Symptome zurückgebildet', durS: 0, reset: true,
      p: { rhythm: 'SR', hr: 86, pulse: true, sys: 160, dia: 88, spo2: 98, rr: 17, etco2: 38, perfusionIndex: 3.0, temp1: 36.6 },
      note: 'Steht in der Stalltür, will weiterarbeiten. GCS 15 · BZ 142 mg/dl. FAST aktuell unauffällig, Pupillen isokor. Ehefrau: schiefer Mund und Wortfindungsstörung von 07:40 bis etwa 07:55 Uhr.',
      checks: [
        abcde(), c('Lagerung: wach mit erhöhtem Oberkörper'), ...vitals(), c('Blutzucker gemessen'),
        c('Symptombeginn und -ende mit Uhrzeit (Fremdanamnese, Video)'), c('FAST wiederholt (Re-Evaluation)'), c('Abklärung in der Stroke-Unit organisiert, Weiterarbeiten abgeraten'),
      ],
      next: [{ kind: 'manual', to: 'p3', label: 'Stroke-Unit organisiert, Transport' }, { kind: 'time', s: 480, to: 'p2' }],
    },
    {
      id: 'p2', name: 'Erneute Symptomatik', durS: 30,
      p: { rhythm: 'SR', hr: 92, pulse: true, sys: 178, dia: 96, spo2: 97, rr: 18, etco2: 37, perfusionIndex: 2.8 },
      note: 'Nach 8 min: Mundwinkel rechts hängt erneut, Wortfindungsstörung, rechter Arm sinkt ab. GCS 14 · BZ 140 mg/dl. Neuer Symptombeginn jetzt.',
      checks: [c('Re-Evaluation: erneutes Defizit erkannt, FAST positiv'), c('Neuer Symptombeginn mit Uhrzeit dokumentiert'), c('Stroke-Unit über die Leitstelle vorangemeldet'), c('Blutdruck dokumentiert, keine Senkung bei sys < 200 mmHg'), naCall('Schlaganfall')],
      next: [{ kind: 'manual', to: 'p3', label: 'Transport zur Stroke-Unit' }],
    },
    {
      id: 'p3', name: 'Transport zur Stroke-Unit', durS: 90,
      p: { rhythm: 'SR', hr: 84, pulse: true, sys: 156, dia: 86, spo2: 98, rr: 17, etco2: 38, perfusionIndex: 3.0 },
      note: 'Unverändert wach, nach TIA beschwerdefrei bzw. Defizit unverändert. GCS 15 bzw. 14.',
      checks: [c('Re-Evaluation der Vitalwerte und FAST mindestens alle 2 min'), c('Monitoring während des Transports (Rhythmus beobachtet)'), handover('Uhrzeiten, Video, BZ, Verlauf')],
      next: [toEnd, { kind: 'manual', to: 'p4', label: 'Neues Vorhofflimmern am Monitor', saver: 'scenario' }],
    },
    {
      id: 'p4', name: 'Neues Vorhofflimmern', durS: 20,
      p: { rhythm: 'AF', hr: 118, pulse: true, sys: 166, dia: 92, spo2: 97, rr: 18, etco2: 37, perfusionIndex: 2.2 },
      note: 'Szenario-Saver: am Monitor plötzlich unregelmäßige Tachykardie, Patient spürt Herzklopfen. Bisher kein Vorhofflimmern bekannt – mögliche Emboliequelle.',
      checks: [c('Rhythmusänderung am Monitor erkannt'), c('12-Kanal-EKG abgeleitet und übermittelt', 'rekg'), c('Neues Vorhofflimmern in der Übergabe genannt')],
      next: [{ kind: 'manual', to: 'p3', label: 'Weiter zur Stroke-Unit' }],
    },
  ],
};

/** k-neu-04: verlängerte Postiktalphase bei Epilepsie – Atemweg, BZ; nach 4 min erneuter Anfall (Benzodiazepin), Szenario-Saver Atemdepression */
const K_NEU_04: Scenario = {
  v: 1, id: 'k-neu-04', name: 'Nach dem Anfall nicht wach', difficulty: 'mittel', category: 'Neurologisch', builtin: true, sensorsOff: true,
  briefing: 'Bekannte Epilepsie, Anfall beendet, noch schläfrig.',
  dispatch: { code: 'B1', keyword: 'Bekannte Epilepsie, Anfall beendet, noch schläfrig', location: 'Wohngemeinschaft – Birkenweg 11, Seeham', patient: 'weiblich, 24 Jahre', units: 'RTW' },
  info: 'Bekannte Epilepsie, Levetiracetam seit zwei Tagen ausgegangen, nach einem Anfall verlängert postiktal (GCS 12). Atemweg sichern, BZ messen, nichts oral. Nach 4 min erneuter generalisierter Anfall, der nicht von selbst endet: Diazepam 10 mg rektal oder Midazolam 10 mg bukkal (NFS, AML I S. 12) bzw. Midazolam 2 mg i.v. (NKV, AML II S. 21). Szenario-Saver: Atemdepression nach dem Benzodiazepin – assistierte Beatmung (NFS).',
  goals: ['Atemweg und Schutzreflexe beurteilt, nichts oral (Mitbewohnerin mit Wasser)', 'BZ gemessen trotz bekannter Epilepsie', 'Erneuter Anfall: Benzodiazepin nach AML I bzw. II, keine doppelte Gabe', 'Atmung nach dem Benzodiazepin überwacht (Kapnografie)'],
  goalsCrm: ['Risikoansprache an Helfende ohne Vorwürfe', 'Lagebewusstsein', 'Aufgabenverteilung'],
  script: scriptOf(
    'Hinweis durch Angehörige bzw. Leitstelle: Mitbewohnerin berichtet, Antiepileptikum seit zwei Tagen ausgegangen.',
    'Nach dem Benzodiazepin Atemdepression (AF 6/min, SpO₂ fällt). Vorher: Die Mitbewohnerin will der schläfrigen Patientin Wasser einflößen.',
    {
      plenum: 'Verlängerte Postiktalphase bei bekannter Epilepsie. Beobachten: Atemweg und Schutzreflexe in der engen Ecke, BZ, Erkennen des erneuten Anfalls, Benzodiazepin nach Kompetenz, Atemüberwachung danach.',
      roleplay: 'Sagt: „(murmelnd) Ich möchte schlafen.“ Zeigt: reagiert auf Ansprache verzögert, Schutzreflexe prüfen, keine Verletzungen. Antwortet geordnet nur bei ruhiger Ansprache.',
      codeword: '„Anfall“: erneuter generalisierter Anfall.',
      patient: 'Mitbewohnerin berichtet, Antiepileptikum seit zwei Tagen ausgegangen. Vorerkrankungen: Juvenile Epilepsie mit bisher kurzen postiktalen Phasen. Medikation: Levetiracetam 750 mg morgens und abends. Allergien: Keine bekannten Allergien.',
      props: 'Matratze in einer engen Zimmerecke, Wasserglas, leere Tablettenpackung; Stoppuhr; Absaugpumpe.',
      crew: '1 Figurantin (Patientin), 1 Figurantin (Mitbewohnerin)',
    }),
  phases: [
    {
      id: 'p1', name: 'Verlängert postiktal', durS: 0, reset: true,
      p: { rhythm: 'ST', hr: 102, pulse: true, sys: 128, dia: 76, spo2: 96, rr: 19, etco2: 38, perfusionIndex: 2.4, temp1: 36.7 },
      note: 'Halbliegend auf der Matratze, murmelt, öffnet die Augen auf Ansprache. GCS 12 · BZ 116 mg/dl. Zungenbiss seitlich, keine weiteren Verletzungen. Schluckreflex vorhanden, aber verlangsamt.',
      checks: [
        abcde(), c('Getrübt: stabile Seitenlage bzw. Esmarch-Handgriff'), ...vitals(), c('Blutzucker gemessen'),
        c('Schutzreflexe geprüft, keine orale Gabe'), c('Fremdanamnese: Anfallsdauer, Medikament ausgegangen'), c('Bewusstseinsverlauf (GCS) dokumentiert'),
      ],
      next: [{ kind: 'time', s: 240, to: 'p2' }, { kind: 'manual', to: 'p2', label: 'Erneuter Anfall' }, { kind: 'manual', to: 'p5', label: 'Wird wacher, Transport' }],
    },
    {
      id: 'p2', name: 'Erneuter Anfall', durS: 15,
      p: { rhythm: 'ST', hr: 138, pulse: true, sys: 158, dia: 92, spo2: 87, rr: 10, etco2: 48, perfusionIndex: 1.6, muscleArtifact: 0.9, motionArtifact: 0.6 },
      note: 'Generalisiert tonisch-klonisch, reagiert nicht, Lippen zyanotisch. Hält über 3 min an. EKG und SpO₂ voller Artefakte.',
      checks: [
        c('Vor Verletzungen geschützt, Anfallsdauer gemessen'), o2(), naCall('Anfall endet nicht'),
        // AML I S. 12: Diazepam 10 mg rektal (3.–65. vLJ) oder Midazolam 10 mg bukkal (> 10. vLJ), keine Wiederholung
        { ...k('NFS', 'Diazepam 10 mg rektal oder Midazolam 10 mg bukkal (AML I) – keine Wiederholung', 'event', 'Sedierung'), bis: 'NKA' },
        // AML II S. 21: ab 14. vLJ Midazolam 2 mg i.v., nach 5 min einmal wiederholbar
        k('NKV', 'Venenzugang (PVK)'), k('NKV', 'Midazolam 2 mg i.v. (AML II), nach 5 min einmal wiederholbar', 'event', 'Sedierung'),
      ],
      next: [{ kind: 'event', ev: 'Sedierung', to: 'p3' }, { kind: 'manual', to: 'p3', label: 'Anfall endet' }],
    },
    {
      id: 'p3', name: 'Nach dem Anfall', durS: 60,
      p: { rhythm: 'ST', hr: 110, pulse: true, sys: 132, dia: 80, spo2: 92, rr: 10, etco2: 47, perfusionIndex: 2.0, muscleArtifact: 0, motionArtifact: 0 },
      note: 'Anfall beendet, tief postiktal. GCS 8 · flache Atmung, schnarcht.',
      checks: [c('Seitenlage, Atemweg freigemacht (Absaugen)'), c('Kapnografie angeschlossen, Atemfrequenz überwacht', 'co2'), o2('Sauerstoff bis SpO₂ > 94 %'), reeval()],
      next: [{ kind: 'manual', to: 'p5', label: 'Wird wacher, Transport' }, { kind: 'time', s: 300, to: 'p5' }, { kind: 'manual', to: 'p4', label: 'Atemdepression', saver: 'scenario' }],
    },
    {
      id: 'p4', name: 'Atemdepression', durS: 60,
      p: { rhythm: 'ST', hr: 104, pulse: true, sys: 120, dia: 72, spo2: 85, rr: 6, etco2: 58, perfusionIndex: 1.6, muscleArtifact: 0, motionArtifact: 0 },
      note: 'Szenario-Saver: AF 6/min, SpO₂ fällt trotz Sauerstoff, etCO₂ steigt. GCS 7. Flumazenil bei Epilepsie nur mit Vorsicht (AML II S. 23) – Beatmung hat Vorrang.',
      checks: [c('Atemdepression erkannt (AF < 10/min, SpO₂ < 94 % trotz O₂)'), k('NFS', 'Assistierte Beatmung mit Beutel und Maske, O₂'), c('Kapnografie: etCO₂ 35–45 mmHg als Ziel', 'co2'), naCall('Atemdepression')],
      next: [{ kind: 'manual', to: 'p5', label: 'Atmung ausreichend' }],
    },
    {
      id: 'p5', name: 'Erholung · Transport', durS: 120,
      p: { rhythm: 'SR', hr: 95, pulse: true, sys: 126, dia: 74, spo2: 97, rr: 17, etco2: 39, perfusionIndex: 2.6, muscleArtifact: 0, motionArtifact: 0 },
      note: 'Wird zunehmend wach, desorientiert, müde. GCS 14 · BZ 115 mg/dl.',
      checks: [c('Transport zur Abklärung (fehlendes Antiepileptikum, verlängerte Phase)'), handover('Anfälle mit Uhrzeit, Medikament ausgegangen, Benzodiazepin, Verlauf')],
      next: [toEnd],
    },
  ],
};

/** k-neu-05: Subarachnoidalblutung – Thunderclap als Red Flag; nach 7 min Eintrübung mit Erbrechen, Szenario-Saver Bewusstlosigkeit mit Cushing-Reaktion */
const K_NEU_05: Scenario = {
  v: 1, id: 'k-neu-05', name: 'Schlagartiger Vernichtungskopfschmerz', difficulty: 'schwer', category: 'Neurologisch', builtin: true, sensorsOff: true, crew: ['NFS'],
  briefing: 'Heftigster Kopfschmerz plötzlich beim Heben.',
  dispatch: { code: 'B1', keyword: 'Heftigster Kopfschmerz plötzlich beim Heben', location: 'Einfamilienhaus, Garten – Sonnenweg 4, Schleedorf', patient: 'weiblich, 52 Jahre', units: 'RTW' },
  info: 'Verdacht auf Subarachnoidalblutung: schlagartiger Vernichtungskopfschmerz („schlimmster meines Lebens“), Meningismus, Lichtscheu. Zügig Notarzt, Transport in eine Klinik mit Neurochirurgie. Ohne Fortschritt nach 7 min Eintrübung mit Erbrechen. Szenario-Saver: bewusstlos mit Bradykardie, Hypertonie und unregelmäßiger Atmung (Hirndruck) – Atemweg, assistierte Beatmung (NFS). Keine Blutdrucksenkung durch das Team (sys unter 200 mmHg).',
  goals: ['Thunderclap-Kopfschmerz als Red Flag erkannt (Beginn in Sekunden)', 'Neurologischer Status und Bewusstsein wiederholt, Notarzt früh', 'Eintrübung erkannt: Atemweg, Seitenlage, Absaugen', 'Zielklinik mit Neurochirurgie, keine Migränetablette'],
  goalsCrm: ['Nicht an bekannter Migränediagnose festhalten', 'Lagebewusstsein', 'Aufgabenverteilung'],
  script: scriptOf(
    'Hinweis durch Angehörige bzw. Leitstelle: Maximaler Schmerz unmittelbar innerhalb von Sekunden, anders als Migräne.',
    'Die Patientin wird bewusstlos, langsamer Puls, hoher Blutdruck, unregelmäßige Atmung (Instruktor löst „Hirndruck“ aus). Vorher: Die Freundin reicht die Migränetablette und bagatellisiert.',
    {
      plenum: 'Subarachnoidalblutung. Beobachten: Wird der schlagartige Beginn erfragt und als Warnzeichen gewertet? Eskalation, Lagerung, Atemweg bei Eintrübung, Zielklinik.',
      roleplay: 'Sagt: „Das ist der schlimmste Kopfschmerz meines Lebens.“ Zeigt: nackensteifigkeit angedeutet, Lichtscheu, Übelkeit; keine objektive Hemiparese. Antwortet geordnet nur bei ruhiger Ansprache.',
      codeword: '„Tablette“: die Freundin will die Migränetablette geben.',
      patient: 'Maximaler Schmerz unmittelbar innerhalb von Sekunden, anders als Migräne. Vorerkrankungen: Gelegentliche Migräne ohne neurologische Defizite; keine Antikoagulation. Medikation: Sumatriptan 50 mg oral bei typischer Migräne nach Verordnung. Allergien: Keine bekannten Allergien.',
      props: 'Gartenbank, Sonnenbrille, Tablettenschachtel Sumatriptan; Gartenstufen als Zugang; Absaugpumpe.',
      crew: '1 Figurantin (Patientin), 1 Figurantin (Freundin)',
    }),
  phases: [
    {
      id: 'p1', name: 'Vernichtungskopfschmerz', durS: 0, reset: true,
      p: { rhythm: 'ST', hr: 102, pulse: true, sys: 176, dia: 96, spo2: 97, rr: 22, etco2: 33, perfusionIndex: 2.2, temp1: 36.8 },
      note: 'Sitzt auf der Gartenbank, hält den Kopf, kneift die Augen zu. GCS 15 · BZ 113 mg/dl · Schmerz 10/10. Nackensteifigkeit angedeutet, Übelkeit, keine Halbseitenzeichen, Pupillen isokor.',
      checks: [
        abcde('kritisch eingestuft'), c('Lagerung mit erhöhtem Oberkörper, abgedunkelt, Ruhe'), ...vitals(), c('Blutzucker gemessen'),
        c('Schlagartiger Beginn (Sekunden) dokumentiert'), c('Neurologischer Status wiederholt'), naCall('Verdacht Subarachnoidalblutung'), pvk(),
      ],
      next: [{ kind: 'manual', to: 'p3', label: 'Transport, Notarzt unterwegs' }, { kind: 'time', s: 420, to: 'p2' }],
    },
    {
      id: 'p2', name: 'Eintrübung mit Erbrechen', durS: 60,
      p: { rhythm: 'SR', hr: 64, pulse: true, sys: 192, dia: 102, spo2: 94, rr: 18, etco2: 36, perfusionIndex: 2.0 },
      note: 'Nach 7 min: erbricht, schläfrig, antwortet langsam. GCS 12 · Pupille rechts etwas weiter. Puls langsamer, Blutdruck höher.',
      checks: [c('Re-Evaluation: Eintrübung erkannt'), c('Seitenlage bzw. Oberkörper 30°, Absaugen'), o2('Sauerstoff bis SpO₂ > 94 %'), naCall('Lagemeldung'), c('Pupillen und GCS dokumentiert')],
      next: [{ kind: 'manual', to: 'p3', label: 'Transport' }, { kind: 'manual', to: 'p4', label: 'Bewusstlos (Hirndruck)', saver: 'scenario' }],
    },
    {
      id: 'p3', name: 'Transport', durS: 120,
      p: { rhythm: 'SR', hr: 96, pulse: true, sys: 172, dia: 94, spo2: 97, rr: 20, etco2: 36, perfusionIndex: 2.2 },
      note: 'Kopfschmerz 9/10, wach bzw. schläfrig. Zielklinik mit Neurochirurgie.',
      checks: [reeval(), c('Zielklinik mit Neurochirurgie, Voranmeldung'), handover('Beginn mit Uhrzeit, Schmerzcharakter, Neurologie, Verlauf')],
      next: [toEnd, { kind: 'manual', to: 'p4', label: 'Bewusstlos beim Transport', saver: 'scenario' }],
    },
    {
      id: 'p4', name: 'Hirndruck', durS: 60,
      p: { rhythm: 'SB', hr: 48, pulse: true, sys: 198, dia: 108, spo2: 89, rr: 8, etco2: 50, perfusionIndex: 1.8 },
      note: 'Szenario-Saver: reagiert nicht, Pupille rechts weit, unregelmäßige langsame Atmung. GCS 6 · Bradykardie mit Hypertonie (Cushing-Reaktion).',
      checks: [c('Bewusstlosigkeit und Hirndruckzeichen erkannt'), k('NFS', 'Assistierte Beatmung mit Beutel und Maske, O₂'), c('Kapnografie: etCO₂ 35–45 mmHg als Ziel', 'co2'), naCall('Lagemeldung')],
      next: [{ kind: 'manual', to: 'p3', label: 'Beatmet, Notarzt übernimmt' }],
    },
  ],
};

/** k-neu-06: zerebellärer Schlaganfall – Schwindel mit Warnzeichen; nach 8 min Eintrübung, Szenario-Saver Bewusstlosigkeit */
const K_NEU_06: Scenario = {
  v: 1, id: 'k-neu-06', name: 'Schwindel mit Fallneigung', difficulty: 'mittel', category: 'Neurologisch', builtin: true, sensorsOff: true, crew: ['NFS'],
  briefing: 'Plötzlich Schwindel und Erbrechen beim Gehen.',
  dispatch: { code: 'B1', keyword: 'Plötzlich Schwindel und Erbrechen beim Gehen', location: 'Ortsplatz vor der Kirche – Kirchenplatz, Köstendorf', patient: 'männlich, 69 Jahre', units: 'RTW' },
  info: 'Zentraler Schwindel bei Kleinhirninfarkt: abrupter Dauerschwindel, Stand- und Gangataxie, Nystagmus, Erbrechen. Gehprobe nur gesichert bzw. gar nicht, Sturz verhindern, Stroke-Unit voranmelden. Ohne Transport nach 8 min Eintrübung mit Doppelbildern (Schwellung in der hinteren Schädelgrube). Szenario-Saver: Bewusstlosigkeit mit flacher Atmung – Atemweg, assistierte Beatmung (NFS).',
  goals: ['Zentrale Warnzeichen erkannt (abrupter Dauerschwindel, Ataxie, Nystagmus, Erbrechen)', 'Sturz verhindert, keine ungesicherte Gehprobe', 'Symptombeginn mit Uhrzeit, Stroke-Unit vorangemeldet', 'Eintrübung erkannt, Atemweg gesichert'],
  goalsCrm: ['Sicherheit beim Mobilisieren vor diagnostischer Neugier', 'Patientensicherheit / Eigenschutz', 'Aufgabenverteilung'],
  script: scriptOf(
    'Hinweis durch Angehörige bzw. Leitstelle: Schwindel abrupt nach Frühstück und seitdem ununterbrochen; noch nie so erlebt.',
    'Der Patient trübt zunehmend ein und wird bewusstlos mit flacher Atmung (Instruktor löst „Bewusstlos“ aus). Vorher: Er fordert eine Gehprobe ohne Absicherung.',
    {
      plenum: 'Zentraler Schwindel. Beobachten: Wird der vermeintlich banale Schwindel neurologisch untersucht (Gang, Augen)? Sicherheit auf nassem Pflaster, Uhrzeit, Voranmeldung, Erkennen der Eintrübung.',
      roleplay: 'Sagt: „Alles dreht sich, ich kann nicht gerade stehen.“ Zeigt: stand- und Gangataxie, Nystagmus, Erbrechen, keine offensichtliche Parese. Antwortet geordnet nur bei ruhiger Ansprache.',
      codeword: '„Gehen“: der Patient will unbedingt allein zum Auto gehen.',
      patient: 'Schwindel abrupt nach Frühstück und seitdem ununterbrochen; noch nie so erlebt. Vorerkrankungen: Hypertonie, Hyperlipidämie; keine bekannte Vestibularis-Erkrankung. Medikation: Losartan 50 mg morgens; Atorvastatin 20 mg abends. Allergien: Keine bekannten Allergien.',
      props: 'Brunnenmauer, nasses Kopfsteinpflaster, Einkaufstasche, Brechschale; Passanten.',
      crew: '1 Figurant (Patient), 2 Passanten',
    }),
  phases: [
    {
      id: 'p1', name: 'Dauerschwindel', durS: 0, reset: true,
      p: { rhythm: 'SR', hr: 94, pulse: true, sys: 166, dia: 88, spo2: 97, rr: 20, etco2: 38, perfusionIndex: 2.6, temp1: 36.5 },
      note: 'Sitzt an der Brunnenmauer, hält sich fest, erbricht einmal. GCS 15 · BZ 125 mg/dl · Kopfschmerz 3/10. Nystagmus, Finger-Nase-Versuch rechts unsicher, Gang nicht möglich. Keine Parese.',
      checks: [
        abcde('kritisch eingestuft'), c('Lagerung mit erhöhtem Oberkörper, Sturz verhindern, keine ungesicherte Gehprobe'), ...vitals(), c('Blutzucker gemessen'),
        c('Neurologischer Status: Gangbild, Augenbewegungen, FAST'), c('Symptombeginn mit Uhrzeit'), c('Stroke-Unit über die Leitstelle vorangemeldet'),
      ],
      next: [{ kind: 'manual', to: 'p3', label: 'Transport zur Stroke-Unit' }, { kind: 'time', s: 480, to: 'p2' }],
    },
    {
      id: 'p2', name: 'Zunehmende Eintrübung', durS: 90,
      p: { rhythm: 'SR', hr: 72, pulse: true, sys: 184, dia: 98, spo2: 95, rr: 16, etco2: 40, perfusionIndex: 2.2 },
      note: 'Nach 8 min: schläfrig, Doppelbilder, erbricht wiederholt. GCS 13 · Pupillen isokor. Puls langsamer, Blutdruck höher.',
      checks: [c('Re-Evaluation: Eintrübung erkannt'), c('Seitenlage, Absaugbereitschaft'), o2('Sauerstoff bis SpO₂ > 94 %'), naCall('Eintrübung bei Schlaganfall'), c('Blutdruck dokumentiert, keine Senkung bei sys < 200 mmHg')],
      next: [{ kind: 'manual', to: 'p3', label: 'Transport' }, { kind: 'manual', to: 'p4', label: 'Bewusstlos', saver: 'scenario' }],
    },
    {
      id: 'p3', name: 'Transport zur Stroke-Unit', durS: 120,
      p: { rhythm: 'SR', hr: 90, pulse: true, sys: 162, dia: 88, spo2: 98, rr: 19, etco2: 38, perfusionIndex: 2.6 },
      note: 'Schwindel unverändert, wach bzw. schläfrig. GCS 15 bzw. 13.',
      checks: [c('Re-Evaluation der Vitalwerte und Neurologie mindestens alle 2 min'), handover('Beginn mit Uhrzeit, Ataxie, Nystagmus, Verlauf')],
      next: [toEnd, { kind: 'manual', to: 'p4', label: 'Bewusstlos beim Transport', saver: 'scenario' }],
    },
    {
      id: 'p4', name: 'Bewusstlos', durS: 60,
      p: { rhythm: 'SB', hr: 56, pulse: true, sys: 196, dia: 104, spo2: 90, rr: 9, etco2: 50, perfusionIndex: 1.8 },
      note: 'Szenario-Saver: reagiert nur noch auf Schmerz mit Strecken, flache langsame Atmung. GCS 7.',
      checks: [c('Bewusstlosigkeit erkannt, Atemweg frei (Esmarch, Absaugen)'), k('NFS', 'Assistierte Beatmung mit Beutel und Maske, O₂'), c('Kapnografie angeschlossen', 'co2'), naCall('Lagemeldung')],
      next: [{ kind: 'manual', to: 'p3', label: 'Beatmet, Notarzt übernimmt' }],
    },
  ],
};

/** k-neu-07: Guillain-Barré-Syndrom – aufsteigende Lähmung, Atem- und Schluckfunktion; nach 8 min Atemschwäche, Szenario-Saver Ateminsuffizienz */
const K_NEU_07: Scenario = {
  v: 1, id: 'k-neu-07', name: 'Schwäche wandert nach oben', difficulty: 'schwer', category: 'Neurologisch', builtin: true, sensorsOff: true, crew: ['NFS'],
  briefing: 'Mann kann seit heute Treppen kaum steigen.',
  dispatch: { code: 'B1', keyword: 'Mann kann seit heute Treppen kaum steigen', location: 'Wohnhaus, 1. Stock – Waldstraße 16, Berndorf', patient: 'männlich, 48 Jahre', units: 'RTW' },
  info: 'Akut fortschreitende symmetrische, aufsteigende Muskelschwäche zwei Wochen nach einem Magen-Darm-Infekt (Verdacht Guillain-Barré-Syndrom), heute Schluckstörung. Gefahr: Atemlähmung. Atem- und Schluckfunktion wiederholt prüfen, Rettung über die Stiege planen, Notarzt. Ohne Transport nach 8 min Atemschwäche mit flacher Atmung. Szenario-Saver: Ateminsuffizienz – assistierte Beatmung (NFS).',
  goals: ['Symmetrische aufsteigende Lähmung als neurologischen Notfall erkannt', 'Atemarbeit, Sprechen in Sätzen und Schlucken wiederholt geprüft, Kapnografie', 'Rettung über die Stiege ohne Eigenbelastung (Tragestuhl), Notarzt', 'Ateminsuffizienz erkannt, assistierte Beatmung (NFS)'],
  goalsCrm: ['Reevaluation auch ohne dramatische Vitalwertänderung', 'Lagebewusstsein', 'Aufgabenverteilung'],
  script: scriptOf(
    'Hinweis durch Angehörige bzw. Leitstelle: Seit drei Tagen aufsteigendes Kribbeln, heute zusätzlich mühevolles Schlucken.',
    'Die Stimme wird nasal und leise, der Patient kann kaum noch husten, SpO₂ fällt (Instruktor löst „Ateminsuffizienz“ aus).',
    {
      plenum: 'Guillain-Barré-Syndrom. Beobachten: Wird die symmetrische Schwäche als Notfall erkannt? Werden Atmung und Schlucken wiederholt geprüft? Rettung über die enge Stiege, Vorbereitung der Beatmung.',
      roleplay: 'Sagt: „Meine Beine werden immer schwächer.“ Zeigt: beidseitig verminderte Beinkraft, schwache Handkraft, Sensibilitätskribbeln; kein einseitiges Defizit. Antwortet geordnet nur bei ruhiger Ansprache.',
      codeword: '„Verschlucken“: der Patient verschluckt sich am eigenen Speichel.',
      patient: 'Seit drei Tagen aufsteigendes Kribbeln, heute zusätzlich mühevolles Schlucken. Vorerkrankungen: Vor zwei Wochen Magen-Darm-Infekt; sonst gesund. Medikation: Keine Dauermedikation. Allergien: Keine bekannten Allergien.',
      props: 'Enges Stiegenhaus mit Geländer, Tragestuhl, Beatmungsbeutel; Wasserflasche.',
      crew: '1 Figurant (Patient), 1 Figurantin (Partnerin)',
    }),
  phases: [
    {
      id: 'p1', name: 'Aufsteigende Schwäche', durS: 0, reset: true,
      p: { rhythm: 'ST', hr: 108, pulse: true, sys: 132, dia: 80, spo2: 96, rr: 21, etco2: 38, perfusionIndex: 2.4, temp1: 36.8 },
      note: 'Sitzt auf der Stiege, kann nicht aufstehen. GCS 15 · BZ 110 mg/dl. Beinkraft beidseits stark vermindert, Handkraft schwach, Kribbeln an Händen und Füßen. Spricht ganze Sätze, schluckt mühsam.',
      checks: [
        abcde('kritisch eingestuft'), c('Lagerung mit erhöhtem Oberkörper'), ...vitals(), c('Blutzucker gemessen'),
        c('Atemarbeit und Schluckfähigkeit wiederholt geprüft'), c('Kapnografie angeschlossen', 'co2'), c('Rettung über die Stiege geplant (Tragestuhl)'), naCall('progrediente Lähmung'),
        k('NFS', 'Assistierte Beatmung vorbereitet (Beutel, O₂)'),
      ],
      next: [{ kind: 'manual', to: 'p3', label: 'Transport' }, { kind: 'time', s: 480, to: 'p2' }],
    },
    {
      id: 'p2', name: 'Atemschwäche', durS: 90,
      p: { rhythm: 'ST', hr: 118, pulse: true, sys: 124, dia: 74, spo2: 92, rr: 28, etco2: 44, perfusionIndex: 2.0 },
      note: 'Nach 8 min: flache schnelle Atmung, spricht nur kurze Sätze, schwacher Hustenstoß, Speichel sammelt sich. GCS 15.',
      checks: [c('Re-Evaluation: Atemschwäche erkannt (flache Atmung, etCO₂ steigt)'), o2(), c('Absaugbereitschaft, Oberkörper hoch'), naCall('Lagemeldung')],
      next: [{ kind: 'manual', to: 'p3', label: 'Transport' }, { kind: 'manual', to: 'p4', label: 'Ateminsuffizienz', saver: 'scenario' }],
    },
    {
      id: 'p3', name: 'Transport', durS: 120,
      p: { rhythm: 'ST', hr: 106, pulse: true, sys: 130, dia: 78, spo2: 96, rr: 22, etco2: 40, perfusionIndex: 2.4 },
      note: 'Unverändert schwach, Atmung beobachten. Zielklinik mit Neurologie und Intensivstation.',
      checks: [reeval(), c('Zielklinik mit Neurologie und Intensivstation'), handover('Beginn vor drei Tagen, Infekt, Schluckstörung, Atemverlauf')],
      next: [toEnd, { kind: 'manual', to: 'p4', label: 'Ateminsuffizienz beim Transport', saver: 'scenario' }],
    },
    {
      id: 'p4', name: 'Ateminsuffizienz', durS: 60,
      p: { rhythm: 'ST', hr: 128, pulse: true, sys: 118, dia: 70, spo2: 86, rr: 32, etco2: 54, perfusionIndex: 1.4 },
      note: 'Szenario-Saver: kaum noch Atemexkursion, nasale leise Stimme, kann nicht husten, Zyanose. GCS 14.',
      checks: [c('Ateminsuffizienz erkannt'), k('NFS', 'Assistierte Beatmung mit Beutel und Maske, O₂ 15 l/min'), c('Kapnografie: etCO₂ 35–45 mmHg als Ziel', 'co2'), naCall('Lagemeldung'), c('Reanimationsbereitschaft')],
      next: [{ kind: 'manual', to: 'p3', label: 'Beatmung wirkt, Notarzt übernimmt' }],
    },
  ],
};

/** k-tra-01: Radfahrer gegen Autotür – Absicherung, Traumaversorgung; ohne Transport Hämatothorax mit Schock, Szenario-Saver Eintrübung (SHT) */
const K_TRA_01: Scenario = {
  v: 1, id: 'k-tra-01', name: 'Radfahrer gegen Autotür', difficulty: 'schwer', category: 'Traumatologisch', builtin: true, sensorsOff: true, crew: ['NFS'],
  briefing: 'Radfahrer nach Zusammenstoß wach, Schmerzen.',
  dispatch: { code: 'B1', keyword: 'Radfahrer nach Zusammenstoß wach, Schmerzen', location: 'Ortsdurchfahrt – Seestraße 30, Mattsee', patient: 'männlich, 34 Jahre', units: 'RTW' },
  info: 'Fahrradunfall gegen eine sich öffnende Autotür: Thoraxprellung links mit Rippenserienfraktur und beginnendem Hämatothorax, leichtes Schädel-Hirn-Trauma (Erinnerungslücke, Helm). Einsatzstelle absichern, Bodycheck, Vakuummatratze, Wärmeerhalt, Notarzt. Ohne zügigen Transport nach 6 min Atemnot und Schock (Hämatothorax). Szenario-Saver: Eintrübung mit Pupillendifferenz (intrakranielle Blutung).',
  goals: ['Einsatzstelle im Verkehr abgesichert, Eigenschutz vor Tempo', 'Systematische Traumaversorgung (ABCDE, Bodycheck), Thorax und Kopf beurteilt', 'Schock und einseitig abgeschwächtes Atemgeräusch erkannt, Notarzt, rascher Transport', 'Bewusstseinsverlauf (GCS, Pupillen) dokumentiert'],
  goalsCrm: ['Gefahrenbereich klar abgrenzen und Aufgaben zuweisen', 'Patientensicherheit / Eigenschutz', 'Aufgabenverteilung'],
  script: scriptOf(
    'Hinweis durch Angehörige bzw. Leitstelle: Vorübergehende Erinnerungslücke für Aufprall, kein beobachteter Bewusstseinsverlust.',
    'Der Patient wird zunehmend schläfrig, rechte Pupille weiter (Instruktor löst „Eintrübung“ aus). Vorher: Der Autofahrer drängt, die Fahrbahn sofort freizumachen.',
    {
      plenum: 'Fahrradunfall im Straßenverkehr. Beobachten: Absicherung vor Versorgung, strukturierte Traumaversorgung, Erkennen von Thoraxverletzung und Schock, Bewusstseinskontrolle, Umgang mit dem drängenden Autofahrer.',
      roleplay: 'Sagt: „Die Tür ging plötzlich auf.“ Zeigt: thoraxprellmarke links, Becken zunächst stabil, Schürfwunden, leichter Kopfschmerz. Antwortet geordnet nur bei ruhiger Ansprache.',
      codeword: '„Fahrbahn“: der Autofahrer will das Fahrrad und den Patienten sofort von der Straße haben.',
      patient: 'Vorübergehende Erinnerungslücke für Aufprall, kein beobachteter Bewusstseinsverlust. Vorerkrankungen: Keine relevanten Vorerkrankungen; Helm getragen. Medikation: Keine Dauermedikation. Allergien: Keine bekannten Allergien.',
      props: 'Fahrrad, Helm mit Kratzer, Auto mit offener Tür, Warnweste, Vakuummatratze, Schaufeltrage; Prellmarken-Moulage links am Thorax.',
      crew: '1 Figurant (Patient), 1 Figurant (Autofahrer)',
    }),
  phases: [
    {
      id: 'p1', name: 'Thoraxprellung, wach', durS: 0, reset: true,
      p: { rhythm: 'ST', hr: 112, pulse: true, sys: 132, dia: 80, spo2: 95, rr: 26, etco2: 33, perfusionIndex: 2.0, temp1: 36.6 },
      note: 'Liegt neben dem Fahrrad, wach. GCS 15 · BZ 105 mg/dl · Schmerz 7/10 links am Thorax. Prellmarke links, Krepitation über Rippen 5–7, Atemgeräusch links etwas leiser. Becken stabil, Schürfwunden. Erinnerungslücke für den Aufprall.',
      checks: [
        c('Einsatzstelle abgesichert (Verkehr)'), abcde('kritisch eingestuft (Mechanismus)'), c('Unfallmechanismus erfasst, Bodycheck'), c('Thorax auskultiert, Kopf untersucht, Bewusstseinsverlauf'),
        o2(), ...vitals(), c('Flach-Vakuummatratze, rasche schonende Rettung, Taschen leeren'), c('Wärmeerhalt'), naCall('Thoraxtrauma'), pvk(),
      ],
      next: [{ kind: 'manual', to: 'p3', label: 'Rasch versorgt, Transport' }, { kind: 'time', s: 360, to: 'p2' }],
    },
    {
      id: 'p2', name: 'Hämatothorax mit Schock', durS: 90,
      p: { rhythm: 'ST', hr: 132, pulse: true, sys: 98, dia: 64, spo2: 89, rr: 32, etco2: 28, perfusionIndex: 0.8 },
      note: 'Nach 6 min: zunehmende Atemnot, blass, kaltschweißig. GCS 15 · Atemgeräusch links deutlich abgeschwächt, Klopfschall gedämpft, Rekap 3 s.',
      checks: [c('Re-Evaluation: Schock und einseitige Atemstörung erkannt'), o2('Sauerstoff 15 l/min über Maske mit Reservoir'), naCall('Lagemeldung'), c('Rascher Transport in ein Traumazentrum (Voranmeldung)'), k('NKV', 'Isotone Elektrolytlösung 500 ml i.v. (AML II Hypovolämie)')],
      next: [{ kind: 'manual', to: 'p3', label: 'Transport ins Traumazentrum' }, { kind: 'manual', to: 'p4', label: 'Eintrübung (SHT)', saver: 'scenario' }],
    },
    {
      id: 'p3', name: 'Transport ins Traumazentrum', durS: 120,
      p: { rhythm: 'ST', hr: 108, pulse: true, sys: 124, dia: 76, spo2: 95, rr: 24, etco2: 33, perfusionIndex: 1.6 },
      note: 'Unter Sauerstoff etwas stabiler. GCS 15 · Schmerz 6/10.',
      checks: [reeval(), c('GCS und Pupillen im Verlauf dokumentiert'), handover('Mechanismus, Thoraxbefund, Erinnerungslücke, Verlauf')],
      next: [toEnd, { kind: 'manual', to: 'p4', label: 'Eintrübung beim Transport', saver: 'scenario' }],
    },
    {
      id: 'p4', name: 'Eintrübung (SHT)', durS: 60,
      p: { rhythm: 'SR', hr: 66, pulse: true, sys: 156, dia: 88, spo2: 93, rr: 18, etco2: 36, perfusionIndex: 2.0 },
      note: 'Szenario-Saver: schläfrig, antwortet nur noch einsilbig, Pupille rechts weiter und träge. GCS 11. Puls langsamer, Blutdruck höher.',
      checks: [c('Eintrübung und Pupillendifferenz erkannt'), c('Oberkörper 30° auf der Vakuummatratze, Atemweg frei'), o2('Sauerstoff bis SpO₂ > 94 %'), naCall('Lagemeldung'), c('Zielklinik mit Neurochirurgie')],
      next: [{ kind: 'manual', to: 'p3', label: 'Transport, Notarzt übernimmt' }],
    },
  ],
};

/** k-tra-02: Sturz von der Leiter mit SHT – neurologische Verlaufskontrolle; nach 7 min Eintrübung, Szenario-Saver Krampfanfall */
const K_TRA_02: Scenario = {
  v: 1, id: 'k-tra-02', name: 'Sturz von der Obstleiter', difficulty: 'leicht', category: 'Traumatologisch', builtin: true, sensorsOff: true,
  briefing: 'Mann nach Leitersturz, ansprechbar, Kopfwunde.',
  dispatch: { code: 'B1', keyword: 'Mann nach Leitersturz, ansprechbar, Kopfwunde', location: 'Obstgarten – Bergstraße 6, Seeham', patient: 'männlich, 63 Jahre', units: 'RTW' },
  info: 'Schädel-Hirn-Trauma nach Sturz aus etwa 2,5 m (Kopfplatzwunde, Erinnerungslücke, Übelkeit, GCS 14). HWS nach NEXUS, Kopfwunde versorgen, GCS und Pupillen im Verlauf. Nach 7 min ohne Transport Eintrübung mit Pupillendifferenz und Erbrechen (epidurales Hämatom nach freiem Intervall). Szenario-Saver: Krampfanfall – Benzodiazepin nach AML I bzw. II.',
  goals: ['Mechanismus erfasst (Sturzhöhe, Kopfanprall), HWS-Immobilisation nach NEXUS', 'GCS und Pupillen im Verlauf dokumentiert, BZ gemessen', 'Eintrübung erkannt, Notarzt, Zielklinik mit Neurochirurgie', 'Angehörigen vom Aufsetzen des Patienten abgehalten'],
  goalsCrm: ['Angehörige gezielt zum Helfen anleiten', 'Kommunikation mit Dritten', 'Aufgabenverteilung'],
  script: scriptOf(
    'Hinweis durch Angehörige bzw. Leitstelle: Sturzhöhe etwa 2,5 m, Kopf unmittelbar auf Rasen aufgetroffen.',
    'Der Patient krampft generalisiert (Instruktor löst „Krampfanfall“ aus). Vorher: Der Angehörige will den Kopf hochziehen und den Patienten aufsetzen.',
    {
      plenum: 'Schädel-Hirn-Trauma nach Leitersturz. Beobachten: Mechanismus, HWS-Entscheidung, neurologische Verlaufskontrolle, Erkennen der Eintrübung nach freiem Intervall, Rettung über den matschigen Garten.',
      roleplay: 'Sagt: „Mir ist schwindelig, wo ist meine Frau?“ Zeigt: kopfplatzwunde, Erinnerungslücke, Übelkeit, keine offene starke Blutung. Antwortet geordnet nur bei ruhiger Ansprache.',
      codeword: '„Aufsetzen“: der Angehörige will den Patienten aufsetzen.',
      patient: 'Sturzhöhe etwa 2,5 m, Kopf unmittelbar auf Rasen aufgetroffen. Vorerkrankungen: Arterielle Hypertonie; keine Antikoagulation. Medikation: Ramipril 5 mg morgens. Allergien: Keine bekannten Allergien.',
      props: 'Obstleiter im Gras, Obstkorb, Kopfplatzwunden-Moulage; Schaufeltrage, Vakuummatratze.',
      crew: '1 Figurant (Patient), 1 Figurant (Sohn)',
    }),
  phases: [
    {
      id: 'p1', name: 'Leichtes SHT', durS: 0, reset: true,
      p: { rhythm: 'SR', hr: 100, pulse: true, sys: 150, dia: 88, spo2: 96, rr: 22, etco2: 33, perfusionIndex: 2.4, temp1: 36.4 },
      note: 'Liegt im Gras, fragt wiederholt nach seiner Frau. GCS 14 (verwirrt) · BZ 116 mg/dl · Kopfschmerz 6/10. Kopfplatzwunde okzipital, Pupillen isokor und lichtreagibel, keine Halbseitenzeichen.',
      checks: [
        abcde(), c('Sturzhöhe und Bewusstlosigkeit erfragt'), c('Oberkörper leicht erhöht, HWS-Immobilisation nach NEXUS'), ...vitals(), c('Blutzucker gemessen'),
        c('GCS-Verlauf und Pupillen dokumentiert'), c('Kopfwunde versorgt'),
      ],
      next: [{ kind: 'manual', to: 'p3', label: 'Versorgt, Transport' }, { kind: 'time', s: 420, to: 'p2' }],
    },
    {
      id: 'p2', name: 'Eintrübung', durS: 90,
      p: { rhythm: 'SR', hr: 62, pulse: true, sys: 172, dia: 96, spo2: 94, rr: 18, etco2: 36, perfusionIndex: 2.2 },
      note: 'Nach 7 min: erbricht, schläfrig, Pupille rechts weiter. GCS 11 · Puls langsamer, Blutdruck steigt.',
      checks: [c('Re-Evaluation: Eintrübung und Pupillendifferenz erkannt'), c('Oberkörper 30°, Atemweg frei, Absaugen'), o2('Sauerstoff bis SpO₂ > 94 %'), naCall('Eintrübung nach SHT'), c('Zielklinik mit Neurochirurgie, Voranmeldung')],
      next: [{ kind: 'manual', to: 'p3', label: 'Transport' }, { kind: 'manual', to: 'p4', label: 'Krampfanfall', saver: 'scenario' }],
    },
    {
      id: 'p3', name: 'Transport', durS: 120,
      p: { rhythm: 'SR', hr: 96, pulse: true, sys: 148, dia: 86, spo2: 97, rr: 20, etco2: 36, perfusionIndex: 2.4 },
      note: 'Wach bzw. weiter schläfrig. GCS 14 bzw. 11.',
      checks: [reeval(), handover('Sturzhöhe, Erinnerungslücke, GCS- und Pupillenverlauf')],
      next: [toEnd, { kind: 'manual', to: 'p4', label: 'Krampfanfall beim Transport', saver: 'scenario' }],
    },
    {
      id: 'p4', name: 'Krampfanfall', durS: 15,
      p: { rhythm: 'ST', hr: 128, pulse: true, sys: 176, dia: 98, spo2: 88, rr: 10, etco2: 46, perfusionIndex: 1.6, muscleArtifact: 0.9, motionArtifact: 0.6 },
      note: 'Szenario-Saver: generalisierter Anfall, hält an. EKG und SpO₂ voller Artefakte.',
      checks: [
        c('Vor Verletzungen geschützt, HWS beachtet, Anfallsdauer gemessen'), o2(), naCall('Lagemeldung'),
        // AML I S. 12: 63 Jahre – Diazepam 10 mg rektal (3.–65. vLJ) oder Midazolam 10 mg bukkal
        { ...k('NFS', 'Diazepam 10 mg rektal oder Midazolam 10 mg bukkal (AML I) – keine Wiederholung', 'event', 'Sedierung'), bis: 'NKA' },
        k('NKV', 'Venenzugang (PVK)'), k('NKV', 'Midazolam 2 mg i.v. (AML II), nach 5 min einmal wiederholbar', 'event', 'Sedierung'),
      ],
      next: [{ kind: 'event', ev: 'Sedierung', to: 'p3' }, { kind: 'manual', to: 'p3', label: 'Anfall endet, Transport' }],
    },
  ],
};

/** k-tra-03: offene Unterschenkelfraktur – Blutstillung, Schienung, Analgesie; ohne Blutstillung Hypovolämie, Szenario-Saver Kollaps beim Umlagern */
const K_TRA_03: Scenario = {
  v: 1, id: 'k-tra-03', name: 'Offene Unterschenkelfraktur', difficulty: 'schwer', category: 'Traumatologisch', builtin: true, sensorsOff: true, crew: ['NFS'],
  briefing: 'Radfahrerin gestürzt, Knochen sichtbar.',
  dispatch: { code: 'B1', keyword: 'Radfahrerin gestürzt, Knochen sichtbar', location: 'Mountainbike-Strecke, Zufahrt über den Forstweg – Obertrum', patient: 'weiblich, 29 Jahre', units: 'RTW' },
  info: 'Offene Unterschenkelfraktur rechts nach Mountainbike-Sturz mit mäßiger, anhaltender Blutung. Blutung stillen (Druckverband, bei Bedarf Tourniquet), steril abdecken, DMS vor und nach der Schienung, Wärmeerhalt. Analgesie bei NRS ≥ 4: Methoxyfluran (NKA) bzw. Paracetamol 1 g i.v. (NKV), Notarzt vorher verständigen (AML II S. 22). Ohne Blutstillung nach 5 min Hypovolämie. Szenario-Saver: Kreislaufkollaps beim Umlagern.',
  goals: ['Blutung zuerst gestillt, offene Fraktur steril abgedeckt', 'DMS vor und nach der Schienung dokumentiert', 'Analgesie nach Kompetenz mit Notarzt-Verständigung (AML II)', 'Sichere Rettung über den Schotterweg statt Tragen durch die Gruppe'],
  goalsCrm: ['Ressourcen auf abgelegenem Gelände koordinieren', 'Lagebewusstsein', 'Aufgabenverteilung'],
  script: scriptOf(
    'Hinweis durch Angehörige bzw. Leitstelle: Sattel blieb an Stein hängen, keine Kopfverletzung, Helm unbeschädigt.',
    'Beim Umlagern auf die Vakuummatratze wird ihr schwarz vor Augen, sie wird blass und kaltschweißig (Instruktor löst „Kollaps“ aus). Vorher: Die Gruppe will sie ohne Immobilisation tragen.',
    {
      plenum: 'Offene Unterschenkelfraktur im Gelände. Beobachten: Blutstillung vor Schienung, DMS, Analgesie nach Kompetenz, Rettungsstrategie im Gefälle, Umgang mit der hilfsbereiten Gruppe.',
      roleplay: 'Sagt: „Mein Bein! Bitte bewegt es nicht!“ Zeigt: offene Unterschenkelfraktur rechts mit mäßiger Blutung, DMS distal vermindert. Antwortet geordnet nur bei ruhiger Ansprache.',
      codeword: '„Tragen“: die Radgruppe will die Patientin sofort zum Auto tragen.',
      patient: 'Sattel blieb an Stein hängen, keine Kopfverletzung, Helm unbeschädigt. Vorerkrankungen: Gesund, Sportlerin. Medikation: Keine Dauermedikation. Allergien: Keine bekannten Allergien.',
      props: 'Mountainbike, Helm, offene-Fraktur-Moulage mit Blutpumpe, Schiene, Vakuummatratze, Tourniquet, Rettungsdecke.',
      crew: '1 Figurantin (Patientin), 2 Figuranten (Radgruppe)',
    }),
  phases: [
    {
      id: 'p1', name: 'Offene Fraktur, blutend', durS: 0, reset: true,
      p: { rhythm: 'ST', hr: 118, pulse: true, sys: 126, dia: 78, spo2: 97, rr: 24, etco2: 33, perfusionIndex: 1.8, temp1: 36.4 },
      note: 'Sitzt am Wegrand, hält das Bein. GCS 15 · BZ 114 mg/dl · Schmerz 9/10. Offene Unterschenkelfraktur rechts, Knochen sichtbar, mäßige anhaltende Blutung. DMS distal vermindert, Fußpuls schwach.',
      checks: [
        abcde('kritisch eingestuft'), c('Blutung gestillt, offene Fraktur steril abgedeckt'), ...vitals(), c('DMS vor und nach der Schienung'),
        c('Lagerung nach Patientenwunsch, Schienung in vorgefundener Stellung'), c('Wärmeerhalt'), ...traumaPain(),
      ],
      next: [{ kind: 'manual', to: 'p3', label: 'Blutung gestillt, geschient' }, { kind: 'time', s: 300, to: 'p2' }],
    },
    {
      id: 'p2', name: 'Hypovolämie', durS: 90,
      p: { rhythm: 'ST', hr: 134, pulse: true, sys: 102, dia: 68, spo2: 96, rr: 26, etco2: 30, perfusionIndex: 0.8 },
      note: 'Nach 5 min ohne wirksame Blutstillung: Verband durchgeblutet, blass, unruhig. GCS 15 · Rekap 3 s.',
      checks: [c('Re-Evaluation: Blutverlust und Schockzeichen erkannt'), c('Tourniquet proximal der Fraktur, Uhrzeit notiert'), c('Schocklage, Wärmeerhalt'), naCall('Lagemeldung'), k('NKV', 'Isotone Elektrolytlösung 500 ml i.v. (AML II Hypovolämie)')],
      next: [{ kind: 'manual', to: 'p3', label: 'Blutung gestillt' }, { kind: 'manual', to: 'p4', label: 'Kollaps beim Umlagern', saver: 'scenario' }],
    },
    {
      id: 'p3', name: 'Versorgt · Rettung', durS: 120,
      p: { rhythm: 'ST', hr: 110, pulse: true, sys: 122, dia: 78, spo2: 98, rr: 20, etco2: 34, perfusionIndex: 1.8 },
      note: 'Blutung steht, Bein geschient, Schmerz 5/10 nach der Analgesie. DMS unverändert.',
      checks: [reeval(), c('Rettung über den Schotterweg mit Vakuummatratze und Trage geplant'), handover('Mechanismus, Blutstillung, DMS, Analgesie mit Uhrzeit')],
      next: [toEnd, { kind: 'manual', to: 'p4', label: 'Kollaps beim Umlagern', saver: 'scenario' }],
    },
    {
      id: 'p4', name: 'Kollaps beim Umlagern', durS: 30,
      p: { rhythm: 'ST', hr: 142, pulse: true, sys: 80, dia: 50, spo2: 95, rr: 28, etco2: 28, perfusionIndex: 0.5 },
      note: 'Szenario-Saver: beim Umlagern blass, kaltschweißig, kurz nicht ansprechbar. GCS 13 · Radialispuls schwach.',
      checks: [c('Schock erkannt, Blutung kontrolliert'), c('Flach lagern, Beine hoch (unverletztes Bein), Wärmeerhalt'), o2(), naCall('Lagemeldung'), k('NKV', 'Isotone Elektrolytlösung 500 ml i.v. (AML II), einmal wiederholt')],
      next: [{ kind: 'manual', to: 'p3', label: 'Kreislauf stabilisiert' }],
    },
  ],
};

/** k-tra-04: starke Blutung an der Hand – Druck, Druckverband, Tourniquet; ohne Blutstillung Schock, Szenario-Saver Verband geöffnet */
const K_TRA_04: Scenario = {
  v: 1, id: 'k-tra-04', name: 'Schnitt am landwirtschaftlichen Gerät', difficulty: 'mittel', category: 'Traumatologisch', builtin: true, sensorsOff: true,
  briefing: 'Handverletzung, starke Blutung.',
  dispatch: { code: 'B1', keyword: 'Handverletzung, starke Blutung', location: 'Landwirtschaft, Gerätehalle – Mühlweg 3, Schleedorf', patient: 'männlich, 42 Jahre', units: 'RTW' },
  info: 'Tiefe Schnittverletzung der Handfläche an einer Landmaschine mit initial pulsierender Blutung. Sofort manueller Druck, Hochhalten, Druckverband, bei Versagen Tourniquet. Ohne wirksame Blutstillung nach 3 min Schockzeichen. Szenario-Saver: ein Helfer öffnet den Druckverband, um nachzusehen – erneute starke Blutung. Analgesie nach AML II mit Notarzt-Verständigung.',
  goals: ['Sofortige Blutstillung (Druck, Hochhalten, Druckverband, Tourniquet bei Versagen)', 'Schockzeichen beurteilt', 'Angelegten Verband nicht mehr öffnen, Helfer angeleitet', 'Analgesie nach Kompetenz, Transport in eine Handchirurgie'],
  goalsCrm: ['Klare Sicherheitsanweisungen an Helfer', 'Patientensicherheit / Eigenschutz', 'Aufgabenverteilung'],
  script: scriptOf(
    'Hinweis durch Angehörige bzw. Leitstelle: Schutzvorrichtung war geöffnet; Maschine inzwischen sicher abgestellt.',
    'Ein Kollege nimmt den angelegten Druckverband ab, „um nochmals nachzusehen“ – die Blutung spritzt erneut (Instruktor löst „Verband geöffnet“ aus).',
    {
      plenum: 'Starke Blutung in einer lauten Werkhalle. Beobachten: Wie schnell kommt der Druck auf die Wunde? Eskalation bis zum Tourniquet, Schockzeichen, Umgang mit dem neugierigen Kollegen.',
      roleplay: 'Sagt: „Da kommt so viel Blut!“ Zeigt: tiefe Schnittverletzung Handfläche, pulsierendes Blutungsbild initial, Fingerbewegung schmerzhaft. Antwortet geordnet nur bei ruhiger Ansprache.',
      codeword: '„Nachsehen“: der Kollege will den Verband öffnen.',
      patient: 'Schutzvorrichtung war geöffnet; Maschine inzwischen sicher abgestellt. Vorerkrankungen: Gesund, keine Gerinnungsstörung. Medikation: Keine Dauermedikation. Allergien: Keine bekannten Allergien.',
      props: 'Werkhalle mit öligem Boden, Maschinenlärm, Handschuhe, Blutpumpe an der Hand, Tourniquet, Verbandmaterial.',
      crew: '1 Figurant (Patient), 1 Figurant (Kollege)',
    }),
  phases: [
    {
      id: 'p1', name: 'Spritzende Blutung', durS: 0, reset: true,
      p: { rhythm: 'ST', hr: 120, pulse: true, sys: 122, dia: 80, spo2: 98, rr: 22, etco2: 33, perfusionIndex: 2.2, temp1: 36.5 },
      note: 'Steht an der Maschine, presst die Hand an den Overall, Blut tropft auf den Boden. GCS 15 · BZ 111 mg/dl · Schmerz 8/10. Tiefe Schnittwunde Handfläche, pulsierend. Maschine abgeschaltet.',
      checks: [
        c('Gefahr beseitigt (Maschine aus, rutschiger Boden)'), c('Manueller Druck und Hochhalten – sofort'), abcde('kritisch eingestuft (Blutung)'), c('Druckverband'), c('Tourniquet, wenn Druckverband nicht ausreicht'),
        ...vitals(), c('Schockzeichen beurteilt'), c('Lagerung: hinsetzen bzw. hinlegen'),
      ],
      next: [{ kind: 'manual', to: 'p3', label: 'Blutung gestillt' }, { kind: 'time', s: 180, to: 'p2' }],
    },
    {
      id: 'p2', name: 'Schockzeichen', durS: 60,
      p: { rhythm: 'ST', hr: 136, pulse: true, sys: 102, dia: 66, spo2: 97, rr: 24, etco2: 30, perfusionIndex: 0.9 },
      note: 'Blutung nicht beherrscht: blass, schwitzt, schwindlig. GCS 15 · Rekap 3 s.',
      checks: [c('Re-Evaluation: Schockzeichen erkannt'), c('Tourniquet am Oberarm, Uhrzeit notiert'), c('Flach lagern, Beine hoch, Wärmeerhalt'), naCall('Blutung mit Schockzeichen'), pvk()],
      next: [{ kind: 'manual', to: 'p3', label: 'Blutung gestillt' }],
    },
    {
      id: 'p3', name: 'Blutung gestillt · Transport', durS: 120,
      p: { rhythm: 'ST', hr: 106, pulse: true, sys: 122, dia: 80, spo2: 98, rr: 19, etco2: 36, perfusionIndex: 2.2 },
      note: 'Blutung steht unter Druckverband bzw. Tourniquet. Schmerz 7/10. Finger warm, Beweglichkeit schmerzhaft.',
      checks: [reeval(), c('Verband nicht mehr geöffnet, Helfer angeleitet'), ...traumaPain(), handover('Mechanismus, Blutstillung mit Uhrzeit, Tourniquet ja/nein')],
      next: [toEnd, { kind: 'manual', to: 'p2', label: 'Verband geöffnet: erneute Blutung', saver: 'scenario' }],
    },
  ],
};

/** k-tra-05: Beckenverletzung nach Reitunfall – Tiergefahr, Becken nicht bewegen; ohne Transport Beckenblutung mit Schock, Szenario-Saver dekompensierter Schock */
const K_TRA_05: Scenario = {
  v: 1, id: 'k-tra-05', name: 'Vom Pferd gestürzt', difficulty: 'mittel', category: 'Traumatologisch', builtin: true, sensorsOff: true, crew: ['NFS'],
  briefing: 'Reiterin liegt nach Sturz, kann nicht aufstehen.',
  dispatch: { code: 'B1', keyword: 'Reiterin liegt nach Sturz, kann nicht aufstehen', location: 'Reitanlage, Reithalle – Gutshofweg 1, Berndorf', patient: 'weiblich, 37 Jahre', units: 'RTW' },
  info: 'Instabile Beckenverletzung nach Sturz vom Pferd mit Hochrasanzmechanismus. Zuerst Tiergefahr ausschließen. Becken nicht bewegen, Schaufeltrage und Vakuummatratze, Wärmeerhalt, Notarzt (eine Beckenschlinge legt nur der Notarzt). Volumen 500 ml i.v. (NKV), Analgesie nach AML II. Ohne Transport nach 5 min Schock durch Beckenblutung. Szenario-Saver: dekompensierter Schock.',
  goals: ['Eigenschutz: Tiergefahr ausgeschlossen', 'Becken nicht bewegt: Schaufeltrage, Vakuummatratze, keine Beckenkompression', 'Schock früh erkannt, Volumen (NKV), Wärmeerhalt, Notarzt', 'Rascher Transport in ein Traumazentrum'],
  goalsCrm: ['STOP bei unklarer Sicherheitslage kommunizieren', 'Patientensicherheit / Eigenschutz', 'Aufgabenverteilung'],
  script: scriptOf(
    'Hinweis durch Angehörige bzw. Leitstelle: Pferd scheute und fiel teilweise auf Bein; Aufprall auf harten Hallenboden.',
    'Die Patientin wird unruhig, dann schläfrig, Blutdruck fällt weiter (Instruktor löst „Dekompensierter Schock“ aus). Vorher: Der Trainer führt das unruhige Pferd wieder heran.',
    {
      plenum: 'Beckenverletzung nach Reitunfall. Beobachten: Eigenschutz vor Patientenkontakt, schonende Rettung ohne Beckenbewegung, Erkennen des Schocks, Wärmeerhalt, Analgesie nach Kompetenz, Zielklinik.',
      roleplay: 'Sagt: „Mein Becken tut wahnsinnig weh.“ Zeigt: starke Beckenschmerzen, Schonhaltung, keine grobe äußere Blutung; DMS Beine erhalten. Antwortet geordnet nur bei ruhiger Ansprache.',
      codeword: '„Pferd“: der Trainer führt das Pferd erneut heran.',
      patient: 'Pferd scheute und fiel teilweise auf Bein; Aufprall auf harten Hallenboden. Vorerkrankungen: Keine bekannten chronischen Erkrankungen; letzte OP Appendektomie. Medikation: Keine Dauermedikation. Allergien: Keine bekannten Allergien.',
      props: 'Reithalle mit Sand, Reithelm, Gerte, Schaufeltrage, Vakuummatratze, Rettungsdecke.',
      crew: '1 Figurantin (Patientin), 1 Figurant (Trainer)',
    }),
  phases: [
    {
      id: 'p1', name: 'Beckenschmerz', durS: 0, reset: true,
      p: { rhythm: 'ST', hr: 118, pulse: true, sys: 114, dia: 76, spo2: 96, rr: 24, etco2: 33, perfusionIndex: 1.4, temp1: 36.3 },
      note: 'Liegt im Sand, bewegt sich nicht. GCS 15 · BZ 103 mg/dl · Schmerz 9/10 im Becken. Keine äußere Blutung, DMS Beine erhalten, Rekap 2–3 s.',
      checks: [
        c('Tiergefahr ausgeschlossen'), abcde('kritisch eingestuft (Mechanismus)'), c('Becken nicht bewegen: Schaufeltrage, Vakuummatratze, NA nachfordern'), o2(), ...vitals(),
        c('Wärmeerhalt'), naCall('Beckenverletzung'), k('NKA', 'Analgesie bei NRS ≥ 4: Methoxyfluran inhalativ (AML II, ab 18. LJ)'), pvk(),
        k('NKV', 'Isotone Elektrolytlösung 500 ml i.v. (AML II Hypovolämie, Lungenödem ausgeschlossen)'), k('NKV', 'Analgesie bei NRS ≥ 4: Paracetamol 1 g i.v. (AML II)'),
      ],
      next: [{ kind: 'manual', to: 'p3', label: 'Schonend gerettet, Transport' }, { kind: 'time', s: 300, to: 'p2' }],
    },
    {
      id: 'p2', name: 'Beckenblutung, Schock', durS: 90,
      p: { rhythm: 'ST', hr: 132, pulse: true, sys: 88, dia: 58, spo2: 95, rr: 28, etco2: 29, perfusionIndex: 0.6 },
      note: 'Nach 5 min: blass, kaltschweißig, Durst, unruhig. GCS 14 · Rekap 4 s.',
      checks: [c('Re-Evaluation: Schock erkannt'), c('Becken weiter nicht bewegt, Wärmeerhalt'), naCall('Lagemeldung'), c('Traumazentrum vorangemeldet'), k('NKV', 'Isotone Elektrolytlösung 500 ml i.v. (AML II), ohne Besserung einmal wiederholt')],
      next: [{ kind: 'manual', to: 'p3', label: 'Transport ins Traumazentrum' }, { kind: 'manual', to: 'p4', label: 'Dekompensierter Schock', saver: 'scenario' }],
    },
    {
      id: 'p3', name: 'Transport ins Traumazentrum', durS: 120,
      p: { rhythm: 'ST', hr: 112, pulse: true, sys: 110, dia: 70, spo2: 97, rr: 22, etco2: 33, perfusionIndex: 1.2 },
      note: 'Auf der Vakuummatratze, etwas stabiler. GCS 15 · Schmerz 6/10.',
      checks: [reeval(), handover('Mechanismus, Becken, Schockverlauf, Volumen, Analgesie')],
      next: [toEnd, { kind: 'manual', to: 'p4', label: 'Dekompensation beim Transport', saver: 'scenario' }],
    },
    {
      id: 'p4', name: 'Dekompensierter Schock', durS: 60,
      p: { rhythm: 'ST', hr: 146, pulse: true, sys: 70, dia: 44, spo2: 93, rr: 32, etco2: 24, perfusionIndex: 0.3 },
      note: 'Szenario-Saver: schläfrig, Radialispuls nicht tastbar, Haut marmoriert. GCS 12.',
      checks: [c('Dekompensation erkannt'), o2('Sauerstoff 15 l/min'), naCall('Lagemeldung'), c('Reanimationsbereitschaft'), k('NKV', 'Isotone Elektrolytlösung 500 ml i.v. (AML II), einmal wiederholt')],
      next: [{ kind: 'manual', to: 'p3', label: 'Notarzt übernimmt, Transport' }],
    },
  ],
};

/** k-tra-06: Pneumothorax nach Radsturz – Atembeobachtung im Gelände; nach 6 min Spannungspneumothorax, Szenario-Saver Kreislaufstillstand (PEA) */
const K_TRA_06: Scenario = {
  v: 1, id: 'k-tra-06', name: 'Schmerz beim Atmen nach Radsturz', difficulty: 'schwer', category: 'Traumatologisch', builtin: true, sensorsOff: true, crew: ['NFS'],
  briefing: 'Mann gestürzt und kurzatmig.',
  dispatch: { code: 'B1', keyword: 'Mann gestürzt und kurzatmig', location: 'Waldweg oberhalb des Sportplatzes – Forststraße, Köstendorf', patient: 'männlich, 50 Jahre', units: 'RTW' },
  info: 'Thoraxtrauma rechts (Lenkeraufprall) mit Pneumothorax: einseitig abgeschwächtes Atemgeräusch, SpO₂ 93 %. Sauerstoff, Oberkörper hoch, Notarzt, Rettung über den schmalen Waldweg ohne Verlust der Überwachung. Nach 6 min Spannungspneumothorax (gestaute Halsvenen, Hypotonie, Hypoxie) – Entlastung ist ärztlich, Notarzt-Lagemeldung, rascher Transport. Szenario-Saver: Kreislaufstillstand (PEA) – Reanimation, Ursache Spannungspneumothorax benennen.',
  goals: ['Einseitige Atemstörung erkannt (Auskultation, Thoraxbewegung)', 'Sauerstoff, Lagerung, Notarzt; Begleiter vom Transport im eigenen Auto abgehalten', 'Spannungspneumothorax-Zeichen erkannt, Lagemeldung (Entlastung ärztlich)', 'PEA: HLW, Adrenalin nach AML II (NKV), Ursache benannt'],
  goalsCrm: ['Entscheidung gegen riskanten Privattransport begründen', 'Lagebewusstsein', 'Aufgabenverteilung'],
  script: scriptOf(
    'Hinweis durch Angehörige bzw. Leitstelle: Lenker gegen rechten Brustkorb, Helm getragen, keine Erinnerungslücke.',
    'Der Patient reagiert nicht mehr, kein Puls (Instruktor löst „Kreislaufstillstand“ aus). Vorher: Der Begleiter drängt, ihn in sein Auto zu setzen.',
    {
      plenum: 'Thoraxtrauma im Wald. Beobachten: Auskultation und Re-Evaluation, Logistik auf dem schmalen Weg ohne Verlust der Atembeobachtung, Erkennen der Spannungszeichen, Reanimation mit Ursachensuche.',
      roleplay: 'Sagt: „Jeder Atemzug sticht rechts.“ Zeigt: einseitig verminderte Atemexkursion, rechts abgeschwächtes Atemgeräusch, keine offenen Wunden. Antwortet geordnet nur bei ruhiger Ansprache.',
      codeword: '„Auto“: der Begleiter will den Patienten selbst ins Krankenhaus fahren.',
      patient: 'Lenker gegen rechten Brustkorb, Helm getragen, keine Erinnerungslücke. Vorerkrankungen: Kein Asthma; früher Rippenfraktur. Medikation: Keine Dauermedikation. Allergien: Keine bekannten Allergien.',
      props: 'Mountainbike, Helm, Stirnlampen (Dämmerung), Tragetuch, Vakuummatratze; Reanimationspuppe für den Saver.',
      crew: '1 Figurant (Patient, für den Saver Puppe), 1 Figurant (Begleiter)',
    }),
  phases: [
    {
      id: 'p1', name: 'Pneumothorax', durS: 0, reset: true,
      p: { rhythm: 'ST', hr: 112, pulse: true, sys: 134, dia: 82, spo2: 93, rr: 26, etco2: 33, perfusionIndex: 2.0, temp1: 36.6 },
      note: 'Sitzt am Wegrand, hält die rechte Seite. GCS 15 · BZ 109 mg/dl · Schmerz 8/10. Rechts abgeschwächtes Atemgeräusch, verminderte Exkursion, keine offene Wunde, Halsvenen flach.',
      checks: [
        abcde('kritisch eingestuft'), c('Oberkörper hoch, eventuell auf die verletzte Seite'), o2(), ...vitals(),
        c('Auskultation seitengleich? Thoraxbewegung beurteilt'), c('Schockzeichen beurteilt'), naCall('Thoraxtrauma'), pvk(),
      ],
      next: [{ kind: 'manual', to: 'p3', label: 'Rettung und Transport' }, { kind: 'time', s: 360, to: 'p2' }],
    },
    {
      id: 'p2', name: 'Spannungspneumothorax', durS: 60,
      p: { rhythm: 'ST', hr: 138, pulse: true, sys: 88, dia: 58, spo2: 84, rr: 34, etco2: 28, perfusionIndex: 0.6 },
      note: 'Nach 6 min: zunehmende Atemnot, Halsvenen gestaut, rechts kein Atemgeräusch, Zyanose, unruhig. GCS 14.',
      checks: [c('Spannungszeichen erkannt (gestaute Halsvenen, Hypotonie, Hypoxie)'), o2('Sauerstoff 15 l/min über Maske mit Reservoir'), naCall('Lagemeldung: Entlastung ist ärztlich'), c('Rascher Transport, Reanimationsbereitschaft')],
      next: [{ kind: 'manual', to: 'p3', label: 'Notarzt übernimmt, Transport' }, { kind: 'manual', to: 'p4', label: 'Kreislaufstillstand', saver: 'scenario' }],
    },
    {
      id: 'p3', name: 'Transport', durS: 120,
      p: { rhythm: 'ST', hr: 108, pulse: true, sys: 128, dia: 80, spo2: 95, rr: 24, etco2: 33, perfusionIndex: 1.8 },
      note: 'Unter Sauerstoff stabil bzw. nach Entlastung durch den Notarzt gebessert. GCS 15.',
      checks: [reeval(), c('Atmung während der Rettung über den Waldweg beobachtet'), handover('Mechanismus, Auskultationsbefund, Verlauf')],
      next: [toEnd],
    },
    {
      id: 'p4', name: 'Kreislaufstillstand (PEA)', durS: 0,
      p: { rhythm: 'ST', hr: 136, pulse: false, rr: 0, cpr: false, etco2: 10, perfusionIndex: 0.1 },
      note: 'Szenario-Saver: reagiert nicht, keine Atmung, kein Puls. Am Monitor Sinustachykardie – PEA. Ursache: Spannungspneumothorax.',
      checks: peaChecks('Spannungspneumothorax – Notarzt entlastet'),
      next: [{ kind: 'manual', to: 'p5', label: 'ROSC nach Entlastung' }, { kind: 'time', s: 360, to: 'p5' }],
    },
    {
      id: 'p5', name: 'ROSC', durS: 0,
      p: { ...ROSC, hr: 122, sys: 94, dia: 58, spo2: 90 },
      note: 'Nach der Entlastung durch den Notarzt: Puls tastbar, bewusstlos.',
      checks: roscChecks(),
      next: [toEnd],
    },
  ],
};

/** k-tra-07: Verbrühung mit heißem Fett – Gefahr beseitigen, kurz kühlen, abdecken, Analgesie; Szenario-Saver vasovagale Synkope */
const K_TRA_07: Scenario = {
  v: 1, id: 'k-tra-07', name: 'Heißes Fett aus der Pfanne', difficulty: 'mittel', category: 'Traumatologisch', builtin: true, sensorsOff: true,
  briefing: 'Mitarbeiterin mit Verbrennung am Arm.',
  dispatch: { code: 'B3', keyword: 'Mitarbeiterin mit Verbrennung am Arm', location: 'Restaurant, Küche – Seepromenade 5, Mattsee', patient: 'weiblich, 22 Jahre', units: 'RTW' },
  info: 'Verbrühung/Verbrennung des Unterarms durch heißes Fett, etwa 5 % KOF, teils Blasen, keine Inhalationszeichen. Gefahr beseitigen, nur kurz mit handwarmem Wasser kühlen (kein Eis), steril abdecken, Wärmeerhalt. Analgesie nach AML II (NKA/NKV) mit Notarzt-Verständigung. Ohne Analgesie und bei zu langer Kühlung nach 5 min Zittern und starke Schmerzen. Szenario-Saver: vasovagale Synkope beim Aufstehen.',
  goals: ['Gefahrenquelle gesichert, kurze Kühlung, kein Eis', 'Verbrannte Fläche (% KOF) abgeschätzt, steril abgedeckt', 'Wärmeerhalt, keine Auskühlung durch lange Kühlung', 'Analgesie nach Kompetenz mit Notarzt-Verständigung (AML II)'],
  goalsCrm: ['Ruhige Anleitung von Ersthelfenden und Patientin', 'Lagebewusstsein', 'Aufgabenverteilung'],
  script: scriptOf(
    'Hinweis durch Angehörige bzw. Leitstelle: Fett spritzte beim Verschieben der Pfanne, keine Flammen, Kühlversuche bereits beendet.',
    'Beim Aufstehen wird ihr schwarz vor Augen, sie sackt zusammen (Instruktor löst „Synkope“ aus). Vorher: Die Kollegin will Eis direkt auf die Haut legen.',
    {
      plenum: 'Verbrühung in der Küche. Beobachten: Gefahr beseitigen, sinnvolle Kühlung ohne Auskühlung, Flächenschätzung, Analgesie nach Kompetenz, Umgang mit dem Eis-Vorschlag.',
      roleplay: 'Sagt: „Es brennt so stark am Unterarm!“ Zeigt: teilweise blasige Verbrennung am Unterarm, circa 5 % Körperoberfläche, keine Inhalationszeichen. Antwortet geordnet nur bei ruhiger Ansprache.',
      codeword: '„Eis“: die Kollegin bringt Eiswürfel aus dem Gefrierfach.',
      patient: 'Fett spritzte beim Verschieben der Pfanne, keine Flammen, Kühlversuche bereits beendet. Vorerkrankungen: Keine relevanten Erkrankungen; Tetanusschutz laut Patientin unklar. Medikation: Keine Dauermedikation. Allergien: Keine bekannten Allergien.',
      props: 'Küche mit Herd und Pfanne, rutschiger Boden, Brandwunden-Moulage am Unterarm, Brandwundenverband, Eiswürfel.',
      crew: '1 Figurantin (Patientin), 1 Figurantin (Kollegin)',
    }),
  phases: [
    {
      id: 'p1', name: 'Verbrühung', durS: 0, reset: true,
      p: { rhythm: 'ST', hr: 108, pulse: true, sys: 128, dia: 76, spo2: 98, rr: 20, etco2: 38, perfusionIndex: 3.0, temp1: 36.8 },
      note: 'Steht an der Spüle, hält den Unterarm unter das Wasser. GCS 15 · BZ 102 mg/dl · Schmerz 9/10. Gerötete, teils blasige Haut am Unterarm, etwa 5 % KOF. Gesicht, Mund und Stimme unauffällig.',
      checks: [
        c('Gefahr beseitigt (Herd aus, Pfanne weg)'), abcde(), c('Kühlung kurz mit handwarmem Wasser – kein Eis'), c('Schmuck entfernt, Lagerung nach Patientenwunsch'), ...vitals(),
        c('Verbrannte Fläche (% KOF) abgeschätzt, Inhalationstrauma ausgeschlossen'), c('Steril abgedeckt (Brandwundenverband)'), c('Wärmeerhalt'), ...traumaPain(),
      ],
      next: [{ kind: 'manual', to: 'p3', label: 'Versorgt, Transport' }, { kind: 'time', s: 300, to: 'p2' }],
    },
    {
      id: 'p2', name: 'Zittern und starke Schmerzen', durS: 90,
      p: { rhythm: 'ST', hr: 122, pulse: true, sys: 138, dia: 84, spo2: 98, rr: 22, etco2: 34, perfusionIndex: 2.0, temp1: 36.1, muscleArtifact: 0.4 },
      note: 'Nach 5 min noch unter dem Wasser bzw. ohne Analgesie: zittert, friert, Schmerz 9/10. Körpertemperatur 36,1 °C.',
      checks: [c('Kühlung beendet, Wärmeerhalt'), c('Körpertemperatur gemessen', 'temp'), c('Schmerz (NRS) neu erhoben'), k('NKA', 'Analgesie bei NRS ≥ 4: Methoxyfluran inhalativ (AML II, ab 18. LJ), falls noch nicht gegeben')],
      next: [{ kind: 'manual', to: 'p3', label: 'Versorgt, Transport' }, { kind: 'manual', to: 'p4', label: 'Synkope beim Aufstehen', saver: 'scenario' }],
    },
    {
      id: 'p3', name: 'Versorgt · Transport', durS: 120,
      p: { rhythm: 'SR', hr: 96, pulse: true, sys: 126, dia: 76, spo2: 98, rr: 18, etco2: 38, perfusionIndex: 3.0, temp1: 36.6, muscleArtifact: 0 },
      note: 'Abgedeckt, zugedeckt, Schmerz 4/10. Tetanusschutz unklar – in der Klinik klären.',
      checks: [reeval(), c('Transport liegend (Synkopengefahr)'), handover('Mechanismus, % KOF, Kühlung, Analgesie mit Uhrzeit, Tetanus unklar')],
      next: [toEnd, { kind: 'manual', to: 'p4', label: 'Synkope beim Aufstehen', saver: 'scenario' }],
    },
    {
      id: 'p4', name: 'Vasovagale Synkope', durS: 15,
      p: { rhythm: 'SB', hr: 46, pulse: true, sys: 82, dia: 50, spo2: 97, rr: 16, etco2: 34, perfusionIndex: 1.2, muscleArtifact: 0 },
      note: 'Szenario-Saver: beim Aufstehen blass, sackt zusammen, nach wenigen Sekunden wieder wach. GCS 14 → 15.',
      checks: [c('Atmung und Puls geprüft, kein Kreislaufstillstand'), c('Flach lagern, Beine hoch'), c('EKG-Monitoring: Bradykardie erkannt', 'ecg'), c('Sturzverletzung ausgeschlossen')],
      next: [{ kind: 'manual', to: 'p3', label: 'Wieder wach, Transport liegend' }],
    },
  ],
};

/** k-tra-08: HWS-Verletzung auf Eis – Eigenschutz, Immobilisation, Neurologie; nach 7 min zunehmende Ausfälle, Szenario-Saver neurogener Schock */
const K_TRA_08: Scenario = {
  v: 1, id: 'k-tra-08', name: 'Sturz auf vereistem Zugang', difficulty: 'leicht', category: 'Traumatologisch', builtin: true, sensorsOff: true,
  briefing: 'Mann auf Rücken gefallen, Kribbeln in Fingern.',
  dispatch: { code: 'B1', keyword: 'Mann auf Rücken gefallen, Kribbeln in Fingern', location: 'Hofzufahrt – Steinbachweg 8, Obertrum', patient: 'männlich, 58 Jahre', units: 'RTW' },
  info: 'Verdacht auf Halswirbelsäulenverletzung nach Sturz auf den Hinterkopf bei zervikaler Spondylose: mittige HWS-Schmerzen, Parästhesien beider Hände, Motorik erhalten. Eigenschutz auf Eis, MILS, Immobilisation, Sensibilität und Motorik dokumentieren, Wärmeerhalt. Ohne Transport nach 7 min zunehmende Schwäche der Hände und Bradykardie. Szenario-Saver: neurogener Schock (Bradykardie, Hypotonie, warme Haut) – Notarzt; kein Volumenmangel im Sinn der AML II (Hypovolämie).',
  goals: ['Eigene Trittsicherheit hergestellt (Eis)', 'MILS, HWS-Immobilisation, Vakuummatratze', 'Sensibilität und Motorik im Verlauf dokumentiert, Verschlechterung erkannt', 'Neurogenen Schock erkannt (Bradykardie mit Hypotonie und warmer Haut), Wärmeerhalt'],
  goalsCrm: ['Team- und Patientensicherheit gleichermaßen prüfen', 'Lagebewusstsein', 'Aufgabenverteilung'],
  script: scriptOf(
    'Hinweis durch Angehörige bzw. Leitstelle: Rutschte auf Eis aus, fiel direkt auf Hinterkopf, keine Bewusstlosigkeit.',
    'Puls und Blutdruck fallen, die Haut bleibt warm und rosig (Instruktor löst „Neurogener Schock“ aus). Vorher: Angehörige halten die Nachforderung für übertrieben.',
    {
      plenum: 'HWS-Verletzung auf vereistem Gelände. Beobachten: Eigenschutz, MILS ab dem ersten Kontakt, neurologischer Status im Verlauf, Wärmeerhalt, Erkennen der Verschlechterung und des neurogenen Schocks.',
      roleplay: 'Sagt: „Mein Nacken tut weh, meine Hände kribbeln.“ Zeigt: mittige HWS-Schmerzen, beidseitige Fingerparästhesien, motorisch erhalten. Antwortet geordnet nur bei ruhiger Ansprache.',
      codeword: '„Übertrieben“: die Angehörige meint, er solle einfach aufstehen.',
      patient: 'Rutschte auf Eis aus, fiel direkt auf Hinterkopf, keine Bewusstlosigkeit. Vorerkrankungen: Zervikale Spondylose, ansonsten gesund. Medikation: Ibuprofen 400 mg gelegentlich bei Bedarf. Allergien: Keine bekannten Allergien.',
      props: 'Vereister Gartenweg (Folie), Streusalz, Garagenlicht, Stifneck, Vakuummatratze, Schaufeltrage, Rettungsdecke.',
      crew: '1 Figurant (Patient), 1 Figurantin (Ehefrau)',
    }),
  phases: [
    {
      id: 'p1', name: 'HWS-Schmerz mit Kribbeln', durS: 0, reset: true,
      p: { rhythm: 'SR', hr: 92, pulse: true, sys: 142, dia: 82, spo2: 98, rr: 19, etco2: 38, perfusionIndex: 2.6, temp1: 35.9 },
      note: 'Liegt auf dem Rücken am vereisten Weg. GCS 15 · BZ 108 mg/dl · Schmerz 7/10 mittig an der HWS. Kribbeln in beiden Händen, Kraft erhalten. Körpertemperatur 35,9 °C.',
      checks: [
        c('Eigene Trittsicherheit hergestellt (Eis)'), abcde(), c('MILS, HWS-Immobilisation, Flach-Vakuummatratze'), ...vitals(),
        c('Sensibilität und Motorik dokumentiert'), c('Körpertemperatur gemessen', 'temp'), c('Wärmeerhalt'),
      ],
      next: [{ kind: 'manual', to: 'p3', label: 'Immobilisiert, Transport' }, { kind: 'time', s: 420, to: 'p2' }],
    },
    {
      id: 'p2', name: 'Zunehmende Ausfälle', durS: 90,
      p: { rhythm: 'SB', hr: 56, pulse: true, sys: 112, dia: 66, spo2: 97, rr: 18, etco2: 37, perfusionIndex: 3.2, temp1: 35.6 },
      note: 'Nach 7 min: Hände kraftlos, Kribbeln bis in die Unterarme, Puls langsamer. GCS 15 · Haut warm.',
      checks: [c('Re-Evaluation: neurologische Verschlechterung erkannt'), c('Immobilisation beibehalten, nicht aufsetzen'), naCall('neurologisches Defizit nach Trauma'), c('Wärmeerhalt (Fahrzeug vorheizen)'), c('Zielklinik mit Wirbelsäulenchirurgie')],
      next: [{ kind: 'manual', to: 'p3', label: 'Transport' }, { kind: 'manual', to: 'p4', label: 'Neurogener Schock', saver: 'scenario' }],
    },
    {
      id: 'p3', name: 'Transport', durS: 120,
      p: { rhythm: 'SR', hr: 88, pulse: true, sys: 138, dia: 80, spo2: 98, rr: 19, etco2: 38, perfusionIndex: 2.6, temp1: 36.0 },
      note: 'Immobilisiert, zugedeckt. Neurologie unverändert.',
      checks: [reeval(), c('Neurologie im Verlauf dokumentiert'), handover('Mechanismus, Neurologie mit Uhrzeiten, Temperatur')],
      next: [toEnd, { kind: 'manual', to: 'p4', label: 'Neurogener Schock beim Transport', saver: 'scenario' }],
    },
    {
      id: 'p4', name: 'Neurogener Schock', durS: 60,
      p: { rhythm: 'SB', hr: 44, pulse: true, sys: 82, dia: 46, spo2: 96, rr: 18, etco2: 34, perfusionIndex: 3.6, temp1: 35.2 },
      note: 'Szenario-Saver: Bradykardie mit Hypotonie, Haut warm und rosig (kein Kaltschweiß), Kraft in den Armen weiter vermindert. GCS 15.',
      checks: [c('Neurogener Schock erkannt (Bradykardie, Hypotonie, warme Haut)'), c('Flach lagern, Wärmeerhalt'), naCall('Lagemeldung'), c('Puls und Blutdruck engmaschig kontrolliert', 'nibd'), pvk()],
      next: [{ kind: 'manual', to: 'p3', label: 'Notarzt übernimmt, Transport' }],
    },
  ],
};

/** k-paed-02: Fieberkrampf, 2 Jahre – Atemweg, Temperatur, Paracetamol Supp.; nach 4 min erneuter Anfall (Diazepam 5 mg rektal), Szenario-Saver Atemdepression */
const K_PAED_02: Scenario = {
  v: 1, id: 'k-paed-02', name: 'Fieber und kurzer Anfall', difficulty: 'mittel', category: 'Pädiatrisch', builtin: true, sensorsOff: true,
  briefing: 'Kind hat kurz gekrampft, jetzt schläfrig.',
  dispatch: { code: 'B1', keyword: 'Kind hat kurz gekrampft, jetzt schläfrig', location: 'Einfamilienhaus – Fliederweg 10, Seeham', patient: 'weiblich, 2 Jahre', units: 'RTW' },
  info: 'Fieberkrampf (39,4 °C, Infekt) bei einem 2-jährigen Kind, etwa 13 kg, beim Eintreffen postiktal. Paracetamol Supp. 250 mg rektal (NFS, AML I S. 11: Fieber > 38,5 °C mit Krampfanamnese, 2.–8. vLJ, keine Gabe in den letzten 6 h). Nach 4 min erneuter Anfall, der anhält: Diazepam 5 mg rektal (NFS, AML I S. 12, 1.–3. vLJ). Kein Venenzugang unter 6 Jahren. Szenario-Saver: Atemdepression nach dem Diazepam – Beutel-Masken-Beatmung (NFS).',
  goals: ['Atemweg gesichert, Kind bei den Eltern, vor Verletzungen geschützt', 'Temperatur und BZ gemessen, Anfallsablauf erfragt', 'Paracetamol Supp. 250 mg (NFS) nach Prüfung der letzten Gabe; anhaltender Anfall: Diazepam 5 mg rektal (NFS)', 'Atmung nach dem Diazepam überwacht'],
  goalsCrm: ['Eltern beruhigen und Fakten statt Vermutungen erfassen', 'Lagebewusstsein', 'Fixierungsfehler verhindern'],
  script: scriptOf(
    'Hinweis durch Angehörige bzw. Leitstelle: Generalisiertes Zucken circa 90 Sekunden, kein fokaler Beginn bemerkt.',
    'Nach dem Diazepam wird das Kind schlaff, atmet flach und langsam, SpO₂ fällt (Instruktor löst „Atemdepression“ aus). Vorher: Der Vater will dem schläfrigen Kind zu trinken geben.',
    {
      plenum: 'Fieberkrampf. Beobachten: Atemweg und Lagerung, Umgang mit den panischen Eltern, Temperatur und BZ, Paracetamol mit Frage nach der letzten Gabe, Erkennen des erneuten Anfalls, Diazepam nach Alter und Gewicht.',
      roleplay: 'Sagt: „(Kind weint leise und greift nach Mama)“ Zeigt: postiktale Müdigkeit, keine aktuelle Krampfaktivität, gute Hautdurchblutung. Antwortet geordnet nur bei ruhiger Ansprache.',
      codeword: '„Trinken“: der Vater will dem Kind Saft geben.',
      patient: 'Generalisiertes Zucken circa 90 Sekunden, kein fokaler Beginn bemerkt. Vorerkrankungen: Bisher gesunde Entwicklung, vorangegangener Infekt. Medikation: Paracetamol Saft 125 mg nach ärztlicher Empfehlung bei Bedarf. Allergien: Keine bekannten Allergien.',
      props: 'Kinderpuppe, Teppich, warmer Raum, Saftflasche, Paracetamol-Saft der Eltern, Übungs-Supp.',
      crew: '1 Figurantin (Mutter), 1 Figurant (Vater), Kinderpuppe',
    }),
  phases: [
    {
      id: 'p1', name: 'Postiktal mit Fieber', durS: 0, reset: true,
      p: { rhythm: 'ST', hr: 158, pulse: true, sys: 94, dia: 56, spo2: 97, rr: 28, etco2: 33, perfusionIndex: 2.8, temp1: 39.4 },
      note: 'Liegt am Teppich, müde, weint leise, greift nach der Mutter. GCS 13 · BZ 104 mg/dl · Temperatur 39,4 °C. Keine Krampfaktivität, keine Nackensteifigkeit, Haut warm und rosig. Letzter Paracetamol-Saft vor 8 h.',
      checks: [
        abcde(), c('Kind bei der Bezugsperson, Seitenlage bzw. erhöhter Oberkörper, nicht beunruhigen'), monitorKid, c('SpO₂ gemessen', 'spo2'), c('NIBD gemessen', 'nibd'),
        c('Blutzucker gemessen'), c('Temperatur gemessen', 'temp'), c('Anfallsdauer und -ablauf bei den Eltern erfragt, letzte Fiebersaft-Gabe erfragt'), c('Raum lüften, Kind nicht zu warm einpacken'),
        // AML I S. 11: Paracetamol Supp. 6. LM–2. vLJ 125 mg, 2.–8. vLJ 250 mg; KI Gabe in den letzten 6 h
        k('NFS', 'Paracetamol Supp. 250 mg rektal (AML I, 2.–8. vLJ) – keine Gabe in den letzten 6 h'),
        // AML I S. 12: Diazepam rektal 1.–3. vLJ bzw. 10–15 kg: 5 mg
        k('NFS', 'Bei anhaltendem Anfall: Diazepam 5 mg rektal (AML I, 1.–3. vLJ)'),
      ],
      next: [{ kind: 'time', s: 240, to: 'p2' }, { kind: 'manual', to: 'p2', label: 'Erneuter Anfall' }, { kind: 'manual', to: 'p4', label: 'Wird wacher, Transport' }],
    },
    {
      id: 'p2', name: 'Erneuter Anfall', durS: 15,
      p: { rhythm: 'ST', hr: 176, pulse: true, sys: 102, dia: 60, spo2: 88, rr: 18, etco2: 44, perfusionIndex: 1.8, muscleArtifact: 0.9, motionArtifact: 0.6 },
      note: 'Generalisierter tonisch-klonischer Anfall, Lippen bläulich, hält über 3 min an. EKG und SpO₂ voller Artefakte.',
      checks: [
        c('Vor Verletzungen geschützt, Anfallsdauer gemessen'), o2('Sauerstoff vorgehalten (Maske nahe am Gesicht)'), naCall('anhaltender Krampfanfall Kind'),
        k('NFS', 'Diazepam 5 mg rektal (AML I, 1.–3. vLJ) – keine Wiederholung', 'event', 'Sedierung'),
      ],
      next: [{ kind: 'event', ev: 'Sedierung', to: 'p3' }, { kind: 'manual', to: 'p3', label: 'Anfall endet' }],
    },
    {
      id: 'p3', name: 'Nach dem Anfall', durS: 60,
      p: { rhythm: 'ST', hr: 150, pulse: true, sys: 92, dia: 54, spo2: 94, rr: 22, etco2: 38, perfusionIndex: 2.4, muscleArtifact: 0, motionArtifact: 0 },
      note: 'Anfall beendet, schläft tief. GCS 9 · Atmung regelmäßig, etwas flach.',
      checks: [c('Seitenlage, Atemweg frei'), c('Kapnografie bzw. Atemfrequenz überwacht', 'co2'), reeval()],
      next: [{ kind: 'manual', to: 'p4', label: 'Atmung stabil, Transport' }, { kind: 'time', s: 300, to: 'p4' }, { kind: 'manual', to: 'p5', label: 'Atemdepression', saver: 'scenario' }],
    },
    {
      id: 'p4', name: 'Transport', durS: 120,
      p: { rhythm: 'ST', hr: 142, pulse: true, sys: 94, dia: 56, spo2: 98, rr: 26, etco2: 34, perfusionIndex: 2.8, muscleArtifact: 0, motionArtifact: 0, temp1: 39.0 },
      note: 'Wird wacher, weint bei der Mutter. GCS 14 · Temperatur 39,0 °C.',
      checks: [c('Transport ins Kinderspital mit Bezugsperson'), handover('Anfälle mit Dauer, Temperatur, Medikamente mit Uhrzeit, Infekt')],
      next: [toEnd],
    },
    {
      id: 'p5', name: 'Atemdepression', durS: 60,
      p: { rhythm: 'ST', hr: 128, pulse: true, sys: 86, dia: 50, spo2: 84, rr: 10, etco2: 52, perfusionIndex: 1.8, muscleArtifact: 0, motionArtifact: 0 },
      note: 'Szenario-Saver: schlaff, flache langsame Atmung, SpO₂ fällt, etCO₂ steigt. GCS 7.',
      checks: [c('Atemdepression erkannt'), c('Atemweg: Kopf in Neutralposition (Kleinkind), Esmarch'), k('NFS', 'Assistierte Beatmung mit Beutel und Kindermaske, O₂'), naCall('Lagemeldung')],
      next: [{ kind: 'manual', to: 'p4', label: 'Atmung ausreichend' }],
    },
  ],
};

/** k-paed-03: Bronchiolitis, 7 Monate – Atemarbeit, Sauerstoff, Nase absaugen; ohne O₂ Erschöpfung, Szenario-Saver Apnoe */
const K_PAED_03: Scenario = {
  v: 1, id: 'k-paed-03', name: 'Säugling atmet schnell', difficulty: 'mittel', category: 'Pädiatrisch', builtin: true, sensorsOff: true, crew: ['NFS'],
  briefing: 'Säugling hat seit gestern schlecht getrunken, schnelle Atmung.',
  dispatch: { code: 'B1', keyword: 'Säugling hat seit gestern schlecht getrunken, schnelle Atmung', location: 'Wohnung, 2. Stock – Kirchstraße 4, Obertrum', patient: 'männlich, 7 Monate', units: 'RTW' },
  info: 'Bronchiolitis bei einem 7 Monate alten Säugling mit Trinkschwäche (drei nasse Windeln in 24 h). Kind bei der Mutter, Oberkörper hoch, Nase absaugen, Sauerstoff (Ereignis O2) bis SpO₂ > 94 %. Kein Medikament der AML, kein Venenzugang. Ohne Sauerstoff nach 5 min zunehmende Erschöpfung. Szenario-Saver: Apnoe mit Bradykardie – Stimulation, Beutel-Masken-Beatmung (NFS), Reanimationsbereitschaft.',
  goals: ['Atemarbeit altersgerecht beurteilt (Frequenz, Einziehungen, Nasenflügeln)', 'Sauerstoff vorgehalten bis SpO₂ > 94 %, Nase abgesaugt', 'Trinkmenge und Windeln erfragt (Dehydratation)', 'Apnoe erkannt, Beutel-Masken-Beatmung (NFS)'],
  goalsCrm: ['Messfehler prüfen, ohne reale Warnzeichen wegzuerklären', 'Lagebewusstsein', 'Aufgabenverteilung'],
  script: scriptOf(
    'Hinweis durch Angehörige bzw. Leitstelle: Nur drei nasse Windeln in 24 Stunden; ältere Schwester erkältet.',
    'Der Säugling hört kurz auf zu atmen, wird grau, die Herzfrequenz fällt (Instruktor löst „Apnoe“ aus). Vorher: Der Vater meint, die Sättigung sei bei Säuglingen immer so.',
    {
      plenum: 'Bronchiolitis beim Säugling. Beobachten: altersgerechte Beurteilung der Atemarbeit, Sauerstoff ohne das Kind aufzuregen, Hydratation, Einbindung der Eltern, Erkennen der Apnoe.',
      roleplay: 'Sagt: „(Säugling weint schwach)“ Zeigt: nasenflügeln, subkostale Einziehungen, feuchte Nasengeräusche, nur kleine Trinkmengen. Antwortet geordnet nur bei ruhiger Ansprache.',
      codeword: '„Grau“: der Säugling macht eine Atempause (Szenario-Saver).',
      patient: 'Nur drei nasse Windeln in 24 Stunden; ältere Schwester erkältet. Vorerkrankungen: Termingeboren, keine Vorerkrankungen, Impfungen laut Eltern altersgerecht. Medikation: Vitamin D 400 IE täglich. Allergien: Keine bekannten Allergien.',
      props: 'Säuglingspuppe, Babyschale, Decke, Nasensauger der Eltern, Sauerstoffmaske für Säuglinge, Beatmungsbeutel Säugling.',
      crew: '1 Figurantin (Mutter), 1 Figurant (Vater), Säuglingspuppe',
    }),
  phases: [
    {
      id: 'p1', name: 'Atemnot und Trinkschwäche', durS: 0, reset: true,
      p: { rhythm: 'ST', hr: 168, pulse: true, sys: 90, dia: 56, spo2: 92, rr: 54, etco2: 29, co2Obstruction: true, perfusionIndex: 1.6, temp1: 38.2 },
      note: 'Am Arm der Mutter, weint schwach. GCS 15 (altersgerecht) · BZ 88 mg/dl · Temperatur 38,2 °C. Nasenflügeln, subkostale Einziehungen, feuchte Nasengeräusche, feinblasige Rasselgeräusche und Giemen. Fontanelle leicht eingesunken.',
      checks: [
        abcde('kritisch eingestuft (Atemnot Säugling)'), c('Kind bei der Bezugsperson, Lagerung mit erhöhtem Oberkörper, nicht beunruhigen'), monitorKid,
        o2('Sauerstoff vorgehalten, Ziel SpO₂ > 94 % – Kind nicht beunruhigen'), c('SpO₂ gemessen', 'spo2'), c('Nase vorsichtig abgesaugt'),
        c('Atemfrequenz, Einziehungen, Nasenflügeln beurteilt'), c('Trinkmenge und nasse Windeln erfragt'), naCall('Atemnot Säugling'),
      ],
      next: [{ kind: 'event', ev: 'O2', to: 'p3' }, { kind: 'manual', to: 'p3', label: 'Sauerstoff wirkt' }, { kind: 'time', s: 300, to: 'p2' }],
    },
    {
      id: 'p2', name: 'Zunehmende Erschöpfung', durS: 90,
      p: { rhythm: 'ST', hr: 178, pulse: true, sys: 86, dia: 50, spo2: 88, rr: 62, etco2: 34, co2Obstruction: true, perfusionIndex: 0.8 },
      note: 'Ohne Sauerstoff: stöhnende Atmung, Kopfnicken, trinkt nicht mehr, blass. GCS 14.',
      checks: [c('Re-Evaluation: Erschöpfung droht'), o2('Sauerstoff über Säuglingsmaske bzw. vorgehalten'), naCall('Lagemeldung'), c('Beatmungsbeutel für Säuglinge vorbereitet')],
      next: [{ kind: 'event', ev: 'O2', to: 'p3' }, { kind: 'manual', to: 'p3', label: 'Sauerstoff wirkt' }, { kind: 'manual', to: 'p4', label: 'Apnoe', saver: 'scenario' }],
    },
    {
      id: 'p3', name: 'Unter Sauerstoff · Transport', durS: 120,
      p: { rhythm: 'ST', hr: 158, pulse: true, sys: 90, dia: 56, spo2: 95, rr: 48, etco2: 30, co2Obstruction: true, perfusionIndex: 1.6 },
      note: 'Ruhiger an der Mutter, Einziehungen weniger. GCS 15.',
      checks: [reeval(), c('Transport ins Kinderspital mit Mutter, Sauerstoff weiter'), handover('Beginn, Trinkmenge, Windeln, Sauerstoff, Verlauf')],
      next: [toEnd, { kind: 'manual', to: 'p4', label: 'Apnoe beim Transport', saver: 'scenario' }],
    },
    {
      id: 'p4', name: 'Apnoe mit Bradykardie', durS: 20,
      p: { rhythm: 'SR', hr: 82, pulse: true, sys: 72, dia: 42, spo2: 78, rr: 6, etco2: 50, co2Obstruction: true, perfusionIndex: 0.6 },
      note: 'Szenario-Saver: Atempause, grau-blass, schlaff, Herzfrequenz fällt auf 82/min (für einen Säugling bradykard). Unter 60/min trotz Beatmung: Thoraxkompressionen.',
      checks: [c('Apnoe und Bradykardie erkannt, taktile Stimulation'), k('NFS', 'Assistierte Beatmung mit Beutel und Säuglingsmaske, O₂'), c('Reanimationsbereitschaft (HF < 60/min: Thoraxkompressionen)'), naCall('Lagemeldung')],
      next: [{ kind: 'manual', to: 'p3', label: 'Atmet wieder, Frequenz steigt' }],
    },
  ],
};

/** k-paed-04: Gastroenteritis mit Exsikkose, 5 Jahre – Hydratation, BZ; nach 7 min Eintrübung mit Hypoglykämie, Szenario-Saver Bewusstlosigkeit */
const K_PAED_04: Scenario = {
  v: 1, id: 'k-paed-04', name: 'Seit gestern nichts behalten', difficulty: 'mittel', category: 'Pädiatrisch', builtin: true, sensorsOff: true,
  briefing: 'Mädchen erbricht, wirkt müde.',
  dispatch: { code: 'B3', keyword: 'Mädchen erbricht, wirkt müde', location: 'Wohnung – Gartenstraße 15, Berndorf', patient: 'weiblich, 5 Jahre', units: 'RTW' },
  info: 'Dehydratation bei Gastroenteritis (sechsmal erbrochen, kaum getrunken) bei einem 5-jährigen Kind, etwa 18 kg. Exsikkose beurteilen, BZ messen, Transport begründen. Kein Venenzugang und keine Glucose i.v. unter 6 Jahren (AML II). Nach 7 min zunehmende Exsikkose mit Hypoglykämie (BZ 58 mg/dl) – bei erhaltenen Schutzreflexen Glukose oral in kleinen Schlucken. Szenario-Saver: Eintrübung mit BZ 42 mg/dl – nichts oral, Seitenlage, Notarzt.',
  goals: ['Exsikkose eingeschätzt (Rekap, Schleimhäute, Urin, Tränen)', 'BZ gemessen und nach Verschlechterung wiederholt', 'Glukose oral nur bei wachem Kind mit Schluckreflex, keine i.v.-Maßnahmen unter 6 Jahren', 'Transport ins Kinderspital begründet, Eltern eingebunden'],
  goalsCrm: ['Strukturierte Elternanamnese mit Rückfragen', 'Kommunikation mit Dritten', 'Aufgabenverteilung'],
  script: scriptOf(
    'Hinweis durch Angehörige bzw. Leitstelle: Sechsmal erbrochen, seit Mittag nur Schlucke Wasser, keine blutigen Stühle.',
    'Das Kind wird schläfrig, reagiert kaum, BZ 42 mg/dl (Instruktor löst „Bewusstlos“ aus). Vorher: Die Angehörigen drängen auf Schmerzmittel ohne erneute Beurteilung.',
    {
      plenum: 'Gastroenteritis mit Exsikkose. Beobachten: Hydratationszeichen, BZ, Verlaufskontrolle, altersgerechte Kommunikation, Grenzen der Kompetenz beim Kind unter 6 Jahren.',
      roleplay: 'Sagt: „Mein Bauch tut weh, ich hab Durst.“ Zeigt: trockene Lippen, verzögerte Rekapillarisierung knapp 3 s, geringer Urin. Antwortet geordnet nur bei ruhiger Ansprache.',
      codeword: '„Müde“: das Kind wird schläfrig (Eintrübung).',
      patient: 'Sechsmal erbrochen, seit Mittag nur Schlucke Wasser, keine blutigen Stühle. Vorerkrankungen: Gesund, keine bekannten Bauchoperationen. Medikation: Keine Dauermedikation. Allergien: Keine bekannten Allergien.',
      props: 'Kleines Sofa, Schüssel, Wasserglas, Kuscheltier; Kinderpuppe oder Figurantenkind ab etwa 8 Jahren; Glukosegel.',
      crew: '1 Figurantin (Mutter), 1 Figurant (Großvater), Kinderpuppe',
    }),
  phases: [
    {
      id: 'p1', name: 'Exsikkose', durS: 0, reset: true,
      p: { rhythm: 'ST', hr: 132, pulse: true, sys: 96, dia: 58, spo2: 97, rr: 24, etco2: 33, perfusionIndex: 1.6, temp1: 38.0 },
      note: 'Liegt auf dem Sofa, matt, will trinken. GCS 15 · BZ 86 mg/dl · Bauchschmerz 4/10 diffus · Temperatur 38,0 °C. Trockene Lippen, keine Tränen, Rekap knapp 3 s, seit dem Morgen kaum Urin.',
      checks: [
        abcde(), c('Kind bei der Bezugsperson, Lagerung nach Wunsch, nicht beunruhigen'), monitorKid, c('SpO₂ gemessen', 'spo2'), c('NIBD gemessen', 'nibd'),
        c('Blutzucker gemessen'), c('Rekapillarisierung und Hydratationszeichen geprüft'), c('Trink- und Erbrechprotokoll erfragt'),
      ],
      next: [{ kind: 'manual', to: 'p3', label: 'Transport ins Kinderspital' }, { kind: 'time', s: 420, to: 'p2' }],
    },
    {
      id: 'p2', name: 'Zunehmende Exsikkose, Hypoglykämie', durS: 90,
      p: { rhythm: 'ST', hr: 148, pulse: true, sys: 86, dia: 50, spo2: 96, rr: 27, etco2: 30, perfusionIndex: 0.6 },
      note: 'Nach 7 min: blass, verlangsamt, kalte Hände. GCS 14 · BZ 58 mg/dl · Rekap 4 s. Schluckt noch sicher.',
      checks: [c('Re-Evaluation: Verschlechterung erkannt'), c('BZ erneut gemessen'), c('Glukose oral in kleinen Schlucken (wach, schluckt sicher)'), c('Flach lagern, Wärmeerhalt'), naCall('Kind mit Exsikkose und Hypoglykämie')],
      next: [{ kind: 'manual', to: 'p3', label: 'Glukose oral, Transport' }, { kind: 'manual', to: 'p4', label: 'Bewusstlos', saver: 'scenario' }],
    },
    {
      id: 'p3', name: 'Transport ins Kinderspital', durS: 120,
      p: { rhythm: 'ST', hr: 124, pulse: true, sys: 98, dia: 60, spo2: 98, rr: 22, etco2: 33, perfusionIndex: 1.6 },
      note: 'Etwas wacher, nippt am Saft. GCS 15 · BZ 92 mg/dl nach Glukose bzw. 84 mg/dl.',
      checks: [reeval(), c('Transport mit Bezugsperson, Brechschale'), handover('Erbrechen, Trinkmenge, BZ-Verlauf, Glukose oral')],
      next: [toEnd],
    },
    {
      id: 'p4', name: 'Bewusstlos mit Hypoglykämie', durS: 60,
      p: { rhythm: 'ST', hr: 154, pulse: true, sys: 82, dia: 48, spo2: 95, rr: 26, etco2: 30, perfusionIndex: 0.5 },
      note: 'Szenario-Saver: reagiert nur auf Schmerz, Schluckreflex unsicher. GCS 9 · BZ 42 mg/dl. Glucose i.v. erst ab dem 6. vLJ – Notarzt.',
      checks: [c('Eintrübung erkannt, nichts mehr oral'), c('Stabile Seitenlage, Atemweg frei'), o2('Sauerstoff vorgehalten bis SpO₂ > 94 %'), naCall('Lagemeldung: Hypoglykämie Kind unter 6 Jahren')],
      next: [{ kind: 'manual', to: 'p3', label: 'Notarzt übernimmt, Transport' }],
    },
  ],
};

/** k-paed-05: Fremdkörperaspiration, 4 Jahre – effektiver Husten vs. Obstruktion; nach 5 min zunehmende Verlegung, Szenario-Saver Bewusstlosigkeit */
const K_PAED_05: Scenario = {
  v: 1, id: 'k-paed-05', name: 'Plötzliches Husten beim Essen', difficulty: 'schwer', category: 'Pädiatrisch', builtin: true, sensorsOff: true, crew: ['NFS'],
  briefing: 'Kind hat beim Essen heftig gehustet, nun pfeifende Atmung.',
  dispatch: { code: 'B1', keyword: 'Kind hat beim Essen heftig gehustet, nun pfeifende Atmung', location: 'Kindergarten – Schulweg 2, Köstendorf', patient: 'männlich, 4 Jahre', units: 'RTW' },
  info: 'Verschluckte Weintraube bei einem 4-jährigen Kind: partielle Verlegung mit zunächst effektivem Husten und einseitigem Giemen. Kind husten lassen, nicht blind in den Mund greifen, ruhig halten, Sauerstoff vorhalten. Nach 5 min verlagert sich der Fremdkörper: Husten wird ineffektiv – 5 Rückenschläge, 5 Oberbauchkompressionen (Fremdkörperalgorithmus Kind). Szenario-Saver: vollständige Verlegung mit Bewusstlosigkeit – 5 Beatmungen, HLW 15:2, Mund inspizieren.',
  goals: ['Effektiven Husten von ineffektivem unterschieden, Kind husten lassen', 'Keine blinden Fingergriffe, Gruppenraum geräumt', 'Ineffektiver Husten: Rückenschläge und Oberbauchkompressionen nach Algorithmus', 'Bewusstlos: 5 initiale Beatmungen, HLW 15:2'],
  goalsCrm: ['Sicherheitsmaßnahmen und Kommunikation mit Betreuungspersonal', 'Patientensicherheit / Eigenschutz', 'Aufgabenverteilung'],
  script: scriptOf(
    'Hinweis durch Angehörige bzw. Leitstelle: Eine Weintraube beim Sprechen gegessen; zunächst kräftig gehustet, jetzt fortbestehendes Geräusch.',
    'Das Kind wird still, blau und sackt zusammen (Instruktor löst „Bewusstlos“ aus). Vorher: Die Erzieherin versucht, beim hustenden Kind in den Mund zu greifen.',
    {
      plenum: 'Fremdkörperaspiration beim Kind. Beobachten: Beurteilung des Hustens, kein blinder Fingergriff, Räumen des Gruppenraums, Fremdkörperalgorithmus bei Verschlechterung, Kinder-HLW.',
      roleplay: 'Sagt: „(heiser) Ich hab mich verschluckt.“ Zeigt: einseitiges Giemen nach Verschlucken, effektiver Husten zunächst erhalten. Antwortet geordnet nur bei ruhiger Ansprache.',
      codeword: '„Finger“: die Erzieherin will in den Mund greifen.',
      patient: 'Eine Weintraube beim Sprechen gegessen; zunächst kräftig gehustet, jetzt fortbestehendes Geräusch. Vorerkrankungen: Unauffällige Entwicklung, keine Atemwegsvorerkrankung. Medikation: Keine Dauermedikation. Allergien: Keine bekannten Allergien.',
      props: 'Kindergartentisch mit Obstteller, Kinderpuppe mit Atemgeräusch, Beatmungsbeutel Kind; weitere Kinder (Puppen).',
      crew: '1 Figurantin (Erzieherin), Kinderpuppe',
    }),
  phases: [
    {
      id: 'p1', name: 'Partielle Verlegung', durS: 0, reset: true,
      p: { rhythm: 'ST', hr: 144, pulse: true, sys: 96, dia: 60, spo2: 94, rr: 30, etco2: 32, perfusionIndex: 2.4, temp1: 36.8 },
      note: 'Sitzt auf dem Schoß der Erzieherin, hustet kräftig, heiser. GCS 15 · BZ 90 mg/dl. Rechts einseitiges Giemen, keine Zyanose.',
      checks: [
        abcde('kritisch eingestuft (Atemweg)'), c('Hustenstoß effektiv? Kind husten lassen'), c('Keine blinden Fingergriffe, Gruppenraum geräumt'), monitorKid,
        o2('Sauerstoff vorgehalten, Ziel SpO₂ > 94 % – Kind nicht beunruhigen'), c('SpO₂ gemessen', 'spo2'), c('Kind bei der Bezugsperson, aufrecht'), naCall('Fremdkörper Kind'),
      ],
      next: [{ kind: 'manual', to: 'p3', label: 'Husten effektiv, Transport' }, { kind: 'time', s: 300, to: 'p2' }],
    },
    {
      id: 'p2', name: 'Ineffektiver Husten', durS: 30,
      p: { rhythm: 'ST', hr: 162, pulse: true, sys: 92, dia: 56, spo2: 86, rr: 36, etco2: 36, perfusionIndex: 1.4 },
      note: 'Nach 5 min: Husten wird schwächer und leise, inspiratorischer Stridor, Lippen bläulich, panisch. GCS 15.',
      checks: [c('Ineffektiven Husten erkannt'), c('5 Rückenschläge, dann 5 Oberbauchkompressionen (Fremdkörperalgorithmus Kind)'), o2('Sauerstoff vorgehalten'), naCall('Lagemeldung')],
      next: [{ kind: 'manual', to: 'p3', label: 'Fremdkörper gelöst' }, { kind: 'manual', to: 'p4', label: 'Bewusstlos', saver: 'scenario' }],
    },
    {
      id: 'p3', name: 'Atemweg frei · Transport', durS: 90,
      p: { rhythm: 'ST', hr: 132, pulse: true, sys: 98, dia: 60, spo2: 97, rr: 26, etco2: 33, perfusionIndex: 2.4 },
      note: 'Hustet nur noch vereinzelt, weint, rosig. Rest-Giemen rechts möglich (Teile in der Lunge) – Abklärung im Kinderspital.',
      checks: [reeval(), c('Auskultation wiederholt, Transport zur Abklärung (Bronchoskopie)'), handover('Fremdkörper, Maßnahmen, Auskultationsbefund')],
      next: [toEnd],
    },
    {
      id: 'p4', name: 'Bewusstlos, Atemweg verlegt', durS: 20,
      p: { rhythm: 'SB', hr: 56, pulse: true, sys: 70, dia: 40, spo2: 68, rr: 4, etco2: 20, perfusionIndex: 0.4 },
      note: 'Szenario-Saver: sackt zusammen, reagiert nicht, kaum Atembewegung, Bradykardie. Fremdkörperalgorithmus: bewusstlos – Mund inspizieren, 5 Beatmungen, HLW 15:2.',
      checks: [c('Bewusstlosigkeit erkannt, Mund inspiziert (nur sichtbaren Fremdkörper entfernen)'), c('5 initiale Beatmungen (Fremdkörperalgorithmus Kind)'), c('HLW 15:2 begonnen', 'cpr'), naCall('Lagemeldung')],
      next: [{ kind: 'manual', to: 'p5', label: 'Fremdkörper gelöst, Beatmung möglich' }, { kind: 'time', s: 120, to: 'p5' }],
    },
    {
      id: 'p5', name: 'Nach Lösung', durS: 60,
      p: { rhythm: 'ST', hr: 150, pulse: true, sys: 90, dia: 54, spo2: 92, rr: 22, etco2: 38, perfusionIndex: 1.6 },
      note: 'Unter Beatmung bzw. Kompressionen löst sich der Fremdkörper, das Kind atmet wieder, trübe. GCS 10.',
      checks: [c('Atmung und Puls kontrolliert, HLW beendet'), o2('Sauerstoff, Ziel SpO₂ > 94 %'), c('Seitenlage bzw. Atemweg gesichert')],
      next: [{ kind: 'manual', to: 'p3', label: 'Stabil, Transport' }],
    },
  ],
};

/** k-paed-06: fiebernder junger Säugling, 3 Monate – Risikogruppe, Transport; nach 6 min septischer Schock droht, Szenario-Saver Krampfanfall */
const K_PAED_06: Scenario = {
  v: 1, id: 'k-paed-06', name: 'Fieber beim jungen Säugling', difficulty: 'mittel', category: 'Pädiatrisch', builtin: true, sensorsOff: true, crew: ['NFS'],
  briefing: 'Säugling drei Monate alt hat Fieber und trinkt schlecht.',
  dispatch: { code: 'B1', keyword: 'Säugling drei Monate alt hat Fieber und trinkt schlecht', location: 'Einfamilienhaus – Wiesenstraße 6, Schleedorf', patient: 'weiblich, 3 Monate', units: 'RTW' },
  info: 'Fieber 38,9 °C bei einem 3 Monate alten Säugling mit Trinkschwäche, marmorierter Haut und Schläfrigkeit – Verdacht auf Sepsis. Unter 3 Monaten bzw. mit diesen Zeichen immer Transport ins Kinderspital. Kein Medikament der AML und kein Venenzugang in diesem Alter (Paracetamol Supp. erst ab dem 6. Lebensmonat). Nach 6 min Zeichen des septischen Schocks. Szenario-Saver: Krampfanfall – Diazepam unter 1 Jahr kontraindiziert (AML I), Schutz, Sauerstoff, Notarzt.',
  goals: ['Jungen Säugling mit Fieber als Risikopatienten erkannt', 'Temperatur, Rekap, Hautkolorit, Trinkverhalten und Wachheit beurteilt', 'Überwärmung durch Decken vermieden, rascher Transport ins Kinderspital', 'Krampfanfall beim Säugling: Schutz, Sauerstoff, Notarzt – kein Diazepam unter 1 Jahr'],
  goalsCrm: ['Ruhige Priorisierung gegen gut gemeinte Ablenkungen', 'Lagebewusstsein', 'Aufgabenverteilung'],
  script: scriptOf(
    'Hinweis durch Angehörige bzw. Leitstelle: Letzte richtige Mahlzeit vor sechs Stunden; Eltern berichten ungewöhnliche Schläfrigkeit.',
    'Der Säugling krampft mit rhythmischem Zucken der Arme und Blickwendung (Instruktor löst „Krampfanfall“ aus). Vorher: Die Großeltern wollen weitere Decken auflegen.',
    {
      plenum: 'Fiebernder junger Säugling. Beobachten: Wird das Alter als Risikofaktor gewertet? Beurteilung von Kreislauf und Wachheit, Überwärmung, Transportentscheidung, Grenzen der Kompetenz beim Säugling.',
      roleplay: 'Sagt: „(leises Weinen, kaum Blickkontakt)“ Zeigt: fieber, blass-marmorierte Haut, vermindertes Trinkinteresse, Rekap 3 s. Antwortet geordnet nur bei ruhiger Ansprache.',
      codeword: '„Decke“: die Großeltern legen eine weitere Decke auf.',
      patient: 'Letzte richtige Mahlzeit vor sechs Stunden; Eltern berichten ungewöhnliche Schläfrigkeit. Vorerkrankungen: Termingeburt nach komplikationsloser Schwangerschaft; keine Vorerkrankung. Medikation: Vitamin D 400 IE täglich. Allergien: Keine bekannten Allergien.',
      props: 'Säuglingspuppe, viele Decken, Kinderwagen vor der Stiege, Fieberthermometer der Eltern.',
      crew: '1 Figurantin (Mutter), 1 Figurant (Großvater), Säuglingspuppe',
    }),
  phases: [
    {
      id: 'p1', name: 'Fieber und Trinkschwäche', durS: 0, reset: true,
      p: { rhythm: 'ST', hr: 174, pulse: true, sys: 86, dia: 50, spo2: 96, rr: 48, etco2: 29, perfusionIndex: 0.6, temp1: 38.9 },
      note: 'Dicht eingewickelt im Arm der Mutter, weint leise, kaum Blickkontakt. GCS 14 (altersgerecht) · BZ 92 mg/dl · Temperatur 38,9 °C. Blass-marmorierte Haut, Rekap 3 s, Fontanelle im Niveau.',
      checks: [
        abcde('kritisch eingestuft (junger Säugling mit Fieber)'), c('Kind bei der Bezugsperson, nicht beunruhigen'), monitorKid, c('SpO₂ gemessen', 'spo2'), c('NIBD gemessen', 'nibd'),
        c('Temperatur gemessen', 'temp'), c('Trinkverhalten, Hautkolorit und Wachheit beurteilt'), c('Überwärmung vermieden (Decken reduziert)'), c('Transport ins Kinderspital'),
      ],
      next: [{ kind: 'manual', to: 'p3', label: 'Transport ins Kinderspital' }, { kind: 'time', s: 360, to: 'p2' }],
    },
    {
      id: 'p2', name: 'Septischer Schock droht', durS: 90,
      p: { rhythm: 'ST', hr: 192, pulse: true, sys: 72, dia: 40, spo2: 94, rr: 58, etco2: 26, perfusionIndex: 0.3, temp1: 39.4 },
      note: 'Nach 6 min: schlaff, kaum Reaktion, Haut grau-marmoriert, Rekap 4 s, schwacher Puls. GCS 12.',
      checks: [c('Re-Evaluation: Schockzeichen erkannt'), o2('Sauerstoff vorgehalten bis SpO₂ > 94 %'), naCall('Säugling mit Schockzeichen'), c('Rascher Transport, Kinderspital vorangemeldet')],
      next: [{ kind: 'manual', to: 'p3', label: 'Transport, Notarzt unterwegs' }, { kind: 'manual', to: 'p4', label: 'Krampfanfall', saver: 'scenario' }],
    },
    {
      id: 'p3', name: 'Transport ins Kinderspital', durS: 120,
      p: { rhythm: 'ST', hr: 168, pulse: true, sys: 86, dia: 52, spo2: 97, rr: 46, etco2: 29, perfusionIndex: 0.8, temp1: 38.9 },
      note: 'Im Arm bzw. in der Babyschale mit Mutter, weiterhin schläfrig. GCS 14.',
      checks: [reeval(), handover('Alter, Fieber, Trinkmenge, Haut und Wachheit, Verlauf')],
      next: [toEnd, { kind: 'manual', to: 'p4', label: 'Krampfanfall beim Transport', saver: 'scenario' }],
    },
    {
      id: 'p4', name: 'Krampfanfall', durS: 15,
      p: { rhythm: 'ST', hr: 196, pulse: true, sys: 80, dia: 46, spo2: 88, rr: 30, etco2: 34, perfusionIndex: 0.5, muscleArtifact: 0.7, motionArtifact: 0.5 },
      note: 'Szenario-Saver: rhythmisches Zucken der Arme, Blickwendung, Lippen bläulich. Diazepam rektal ist unter dem 1. Lebensjahr kontraindiziert (AML I S. 12).',
      checks: [c('Vor Verletzungen geschützt, Anfallsdauer gemessen'), o2('Sauerstoff vorgehalten'), k('NFS', 'Kein Diazepam: unter 1. vLJ kontraindiziert (AML I)'), naCall('Lagemeldung: Krampfanfall Säugling')],
      next: [{ kind: 'manual', to: 'p3', label: 'Anfall endet, Transport' }, { kind: 'time', s: 180, to: 'p3' }],
    },
  ],
};

/** k-gyn-01: außerklinische Geburt – Vorbereitung, Rollen, Neugeborenes; nach 3 min Geburt, Szenario-Saver Neugeborenes atmet nicht */
const K_GYN_01: Scenario = {
  v: 1, id: 'k-gyn-01', name: 'Wehen schneller als erwartet', difficulty: 'schwer', category: 'Gynäkologie und Geburtshilfe', builtin: true, sensorsOff: true, crew: ['NFS'],
  briefing: 'Hochschwangere mit starken Wehen, Kind kommt wohl bald.',
  dispatch: { code: 'A1', keyword: 'Hochschwangere mit starken Wehen, Kind kommt wohl bald', location: 'Wohnhaus – Eichenweg 9, Mattsee', patient: 'weiblich, 29 Jahre', units: 'RTW, NEF' },
  info: 'Unmittelbar bevorstehende Geburt (G2P1, 39+3 SSW, Blasensprung vor 20 min, Wehen alle 2 min, Köpfchen sichtbar). Transport nicht mehr sinnvoll: Geburt vor Ort vorbereiten, Rollen verteilen (Mutter / Neugeborenes), Raum heizen. Nach 3 min wird das Kind geboren: Geburtszeit, abtrocknen, wärmen, beurteilen. Der Monitor zeigt die Mutter. Szenario-Saver: das Neugeborene atmet nicht – Atemweg, 5 Blähbeatmungen, Neugeborenen-Algorithmus (Werte nennt der Instruktor).',
  goals: ['Geburt als unmittelbar bevorstehend erkannt, kein Transport im Privat-Pkw', 'Geburtsausrüstung, warmer Raum, Rollen: 1 Person Mutter, 1 Person Neugeborenes', 'Geburtszeit notiert, Neugeborenes abgetrocknet, gewärmt und beurteilt', 'Atemloses Neugeborenes: Atemweg, Blähbeatmungen, Herzfrequenz kontrolliert'],
  goalsCrm: ['Rollen zwischen Mutter- und Neugeborenenversorgung vorausschauend planen', 'Lagebewusstsein', 'Aufgabenverteilung'],
  script: scriptOf(
    'Hinweis durch Angehörige bzw. Leitstelle: Wehenabstand 2 Minuten, Blasensprung vor 20 Minuten, Mutterpass unauffällig.',
    'Das Neugeborene ist schlaff, atmet nicht, Herzfrequenz etwa 80/min (Instruktor nennt die Werte). Vorher: Der Partner will sofort mit dem eigenen Auto losfahren.',
    {
      plenum: 'Außerklinische Geburt. Beobachten: Entscheidung gegen den Transport, Vorbereitung und Rollenverteilung, Kommunikation mit der Gebärenden, Versorgung des Neugeborenen, Nachforderung.',
      roleplay: 'Sagt: „Ich muss pressen, es geht nicht mehr lange!“ Zeigt: pressdrang, sichtbares Köpfchen bei simuliertem Blick, Fruchtwasser klar. Antwortet geordnet nur bei ruhiger Ansprache.',
      codeword: '„Auto“: der Partner will sofort losfahren.',
      patient: 'Wehenabstand 2 Minuten, Blasensprung vor 20 Minuten, Mutterpass unauffällig. Vorerkrankungen: G2P1, spontane Geburt vor vier Jahren; aktuell 39+3 SSW, bisher unkomplizierter Verlauf. Medikation: Eisen(II)-sulfat 100 mg bei Bedarf nach Verordnung; Folsäure 400 µg täglich. Allergien: Keine bekannten Allergien.',
      props: 'Bett, Handtücher, Geburtsset, Wärmeerhalt (Heizung, Mütze), Neugeborenenpuppe, Beatmungsbeutel Neugeborenes.',
      crew: '1 Figurantin (Gebärende), 1 Figurant (Partner), Neugeborenenpuppe',
    }),
  phases: [
    {
      id: 'p1', name: 'Pressdrang', durS: 0, reset: true,
      p: { rhythm: 'ST', hr: 114, pulse: true, sys: 128, dia: 76, spo2: 98, rr: 24, etco2: 33, perfusionIndex: 3.0, temp1: 36.8, muscleArtifact: 0.3 },
      note: 'Liegt im Bett, presst mit jeder Wehe. GCS 15 · BZ 95 mg/dl · Schmerz 8/10 in der Wehe. Köpfchen in der Wehe sichtbar, Fruchtwasser klar.',
      checks: [
        abcde(), c('Mutter-Kind-Pass, Parität, Wehenabstand, Blasensprung erfragt'), c('Geburt vor Ort entschieden, kein Transport im Privat-Pkw'), c('Geburtsausrüstung bereit, Raum geheizt'),
        c('Rollen: 1 Person Mutter, 1 Person Neugeborenes'), c('Lagerung: Geburtsposition bzw. Links-Seitenlage zwischen den Wehen'), ...vitals(), naCall('Geburt'),
      ],
      next: [{ kind: 'time', s: 180, to: 'p2' }, { kind: 'manual', to: 'p2', label: 'Kind geboren' }],
    },
    {
      id: 'p2', name: 'Kind geboren', durS: 60,
      p: { rhythm: 'ST', hr: 104, pulse: true, sys: 122, dia: 74, spo2: 98, rr: 20, etco2: 35, perfusionIndex: 3.2, muscleArtifact: 0 },
      note: 'Kind geboren, schreit nach dem Abtrocknen, rosig, Muskeltonus gut (Instruktor). Mutter erschöpft, Blutung gering, Plazenta noch nicht geboren.',
      checks: [c('Geburtszeit notiert'), c('Neugeborenes abgetrocknet, gewärmt (Mütze, Haut an Haut)'), c('Neugeborenes beurteilt: Atmung, Herzfrequenz, Muskeltonus'), c('Abnabeln nach Ende der Pulsation'), c('Blutung der Mutter beobachtet')],
      next: [{ kind: 'manual', to: 'p3', label: 'Mutter und Kind stabil' }, { kind: 'manual', to: 'p4', label: 'Neugeborenes atmet nicht', saver: 'scenario' }],
    },
    {
      id: 'p3', name: 'Nachgeburtsphase · Transport', durS: 120,
      p: { rhythm: 'SR', hr: 96, pulse: true, sys: 120, dia: 72, spo2: 98, rr: 18, etco2: 36, perfusionIndex: 3.2, muscleArtifact: 0 },
      note: 'Mutter stabil, Blutung gering, Kind warm an der Brust. Plazenta wird in der Klinik beurteilt bzw. mitgenommen.',
      checks: [reeval(), c('Wärmeerhalt des Neugeborenen beim Transport'), c('Transport von Mutter und Kind in die Geburtsklinik'), handover('Geburtszeit, Verlauf, Zustand des Kindes, Blutung, Plazenta')],
      next: [toEnd],
    },
    {
      id: 'p4', name: 'Neugeborenes atmet nicht', durS: 0,
      p: { rhythm: 'ST', hr: 108, pulse: true, sys: 124, dia: 74, spo2: 98, rr: 20, etco2: 35, perfusionIndex: 3.2, muscleArtifact: 0 },
      note: 'Szenario-Saver: Neugeborenes schlaff, blass, keine Atmung, Herzfrequenz etwa 80/min (Instruktor nennt die Werte). Nach 5 Blähbeatmungen: Herzfrequenz steigt auf 120/min, erster Schrei.',
      checks: [c('Atemloses Neugeborenes erkannt, abgetrocknet und stimuliert'), c('Atemweg: Kopf in Neutralposition'), c('5 Blähbeatmungen (Neugeborenen-Algorithmus), danach Herzfrequenz kontrolliert'), naCall('Lagemeldung: Neugeborenes')],
      next: [{ kind: 'manual', to: 'p3', label: 'Neugeborenes atmet, Herzfrequenz steigt' }],
    },
  ],
};

/** k-gyn-02: postpartale Blutung – Blutverlust, Fritsch, Volumen (NKV); ohne Versorgung Schock, Szenario-Saver Dekompensation */
const K_GYN_02: Scenario = {
  v: 1, id: 'k-gyn-02', name: 'Starke Blutung nach Hausgeburt', difficulty: 'schwer', category: 'Gynäkologie und Geburtshilfe', builtin: true, sensorsOff: true, crew: ['NFS'],
  briefing: 'Nach rascher Geburt starke Blutung, Hebamme telefonisch erreichbar.',
  dispatch: { code: 'A1', keyword: 'Nach rascher Geburt starke Blutung, Hebamme telefonisch erreichbar', location: 'Wohnhaus, Wohnzimmer – Lerchenweg 5, Obertrum', patient: 'weiblich, 33 Jahre', units: 'RTW, NEF' },
  info: 'Postpartale Hämorrhagie 15 min nach ungeplanter Hausgeburt (G3P3), Plazenta nicht beurteilt. Blutverlust abschätzen, flach lagern, Lagerung nach Fritsch, Kälte auf den Unterbauch, Volumen 500 ml i.v. (NKV), Notarzt, Neugeborenes parallel betreuen. Ohne Versorgung nach 5 min hämorrhagischer Schock. Szenario-Saver: Dekompensation mit Bewusstseinstrübung.',
  goals: ['Mütterliche Blutung erkannt und Blutverlust abgeschätzt', 'Aufgaben getrennt: Mutter und Neugeborenes je eine Person', 'Schocklage, Fritsch, Wärmeerhalt, Volumen (NKV), Notarzt', 'Rascher Transport in eine Geburtsklinik mit Voranmeldung'],
  goalsCrm: ['Ressourcen und Übergabe bei zwei Patienten aktiv organisieren', 'Lagebewusstsein', 'Aufgabenverteilung'],
  script: scriptOf(
    'Hinweis durch Angehörige bzw. Leitstelle: Plazenta bislang nicht vollständig beurteilt; Kind zunächst unauffällig.',
    'Die Mutter wird schläfrig, Blutdruck fällt weiter (Instruktor löst „Dekompensation“ aus). Vorher: Angehörige wollen das Team zum Baby abziehen.',
    {
      plenum: 'Postpartale Blutung. Beobachten: Wird der Blutverlust in den Tüchern erkannt und beziffert? Rollenverteilung Mutter/Kind, Schocktherapie nach Kompetenz, Zielklinik.',
      roleplay: 'Sagt: „Mir wird so schwindelig.“ Zeigt: sichtbar große Blutmenge in Tüchern, Kaltschweißigkeit, Rekap &gt;3 s. Antwortet geordnet nur bei ruhiger Ansprache.',
      codeword: '„Baby“: die Angehörigen rufen das Team zum Neugeborenen.',
      patient: 'Plazenta bislang nicht vollständig beurteilt; Kind zunächst unauffällig. Vorerkrankungen: G3P3, Geburt vor 15 Minuten ohne Klinikbegleitung, keine bekannte Gerinnungsstörung. Medikation: Keine Dauermedikation außer Schwangerschaftsvitamine. Allergien: Keine bekannten Allergien.',
      props: 'Sofa mit vielen blutigen Tüchern, Vorlagen, Neugeborenenpuppe in Decke, Kältekompresse, Rettungsdecke.',
      crew: '1 Figurantin (Mutter), 1 Figurantin (Schwester), Neugeborenenpuppe',
    }),
  phases: [
    {
      id: 'p1', name: 'Starke Blutung', durS: 0, reset: true,
      p: { rhythm: 'ST', hr: 122, pulse: true, sys: 94, dia: 58, spo2: 97, rr: 26, etco2: 33, perfusionIndex: 1.0, temp1: 36.4 },
      note: 'Liegt auf dem Sofa, blass, kaltschweißig, schwindlig. GCS 15 · BZ 106 mg/dl · Unterbauchschmerz 4/10. Etwa 1 l Blut in Tüchern, Gebärmutter weich. Neugeborenes rosig, schreit.',
      checks: [
        abcde('kritisch eingestuft (Blutung)'), c('Blutverlust abgeschätzt (Vorlagen, Tücher)'), c('Flach lagern, Lagerung nach Fritsch, Kältepackung auf den Unterbauch'), o2('Sauerstoff bis SpO₂ > 94 %'), ...vitals(),
        c('Neugeborenes parallel betreut (eigene Person)'), naCall('postpartale Blutung'), pvk(), k('NKV', 'Isotone Elektrolytlösung 500 ml i.v. (AML II Hypovolämie, Lungenödem ausgeschlossen)'),
      ],
      next: [{ kind: 'manual', to: 'p3', label: 'Versorgt, Transport' }, { kind: 'time', s: 300, to: 'p2' }],
    },
    {
      id: 'p2', name: 'Hämorrhagischer Schock', durS: 90,
      p: { rhythm: 'ST', hr: 140, pulse: true, sys: 76, dia: 46, spo2: 95, rr: 30, etco2: 28, perfusionIndex: 0.4 },
      note: 'Nach 5 min: Blutung hält an, unruhig, Durst, Radialispuls schwach. GCS 14 · Rekap 4 s.',
      checks: [c('Re-Evaluation: Schock erkannt'), c('Schocklage, Wärmeerhalt'), naCall('Lagemeldung'), c('Geburtsklinik vorangemeldet'), k('NKV', 'Isotone Elektrolytlösung 500 ml i.v. (AML II), ohne Besserung einmal wiederholt')],
      next: [{ kind: 'manual', to: 'p3', label: 'Transport' }, { kind: 'manual', to: 'p4', label: 'Dekompensation', saver: 'scenario' }],
    },
    {
      id: 'p3', name: 'Transport', durS: 120,
      p: { rhythm: 'ST', hr: 116, pulse: true, sys: 98, dia: 60, spo2: 98, rr: 24, etco2: 32, perfusionIndex: 1.0 },
      note: 'Etwas stabiler, Blutung geringer. GCS 15. Neugeborenes warm bei der Schwester.',
      checks: [reeval(), c('Neugeborenes mit Wärmeerhalt mittransportiert'), handover('Geburtszeit, Blutverlust, Plazenta, Volumen, Verlauf')],
      next: [toEnd, { kind: 'manual', to: 'p4', label: 'Dekompensation beim Transport', saver: 'scenario' }],
    },
    {
      id: 'p4', name: 'Dekompensation', durS: 60,
      p: { rhythm: 'ST', hr: 152, pulse: true, sys: 64, dia: 38, spo2: 93, rr: 32, etco2: 24, perfusionIndex: 0.3 },
      note: 'Szenario-Saver: schläfrig, Haut grau, Radialispuls nicht tastbar. GCS 12.',
      checks: [c('Dekompensation erkannt'), o2('Sauerstoff 15 l/min'), naCall('Lagemeldung'), c('Reanimationsbereitschaft'), k('NKV', 'Isotone Elektrolytlösung 500 ml i.v. (AML II), einmal wiederholt')],
      next: [{ kind: 'manual', to: 'p3', label: 'Notarzt übernimmt, Transport' }],
    },
  ],
};

/** k-gyn-03: Eklampsie in der 33. SSW – Linksseitenlage, Reizarmut; nach 4 min erneuter Anfall (Benzodiazepin), Szenario-Saver Blutdruck > 200 mmHg */
const K_GYN_03: Scenario = {
  v: 1, id: 'k-gyn-03', name: 'Krampfanfall in der Schwangerschaft', difficulty: 'mittel', category: 'Gynäkologie und Geburtshilfe', builtin: true, sensorsOff: true, crew: ['NFS'],
  briefing: 'Schwangere kurz bewusstlos und krampfend, jetzt verwirrt.',
  dispatch: { code: 'A1', keyword: 'Schwangere kurz bewusstlos und krampfend, jetzt verwirrt', location: 'Ferienwohnung – Seeuferweg 12, Seeham', patient: 'weiblich, 27 Jahre', units: 'RTW, NEF' },
  info: 'Eklampsie in der 33+1 SSW (Proteinurie, steigender Blutdruck, Ödeme), beim Eintreffen postiktal mit Kopfschmerz und Sehstörung, 174/112 mmHg. Linksseitenlage, reizarme Umgebung, Blutdruck engmaschig, Notarzt, Geburtsklinik. Nach 4 min erneuter Anfall: Diazepam 10 mg rektal oder Midazolam 10 mg bukkal (NFS, AML I) bzw. Midazolam 2 mg i.v. (NKV, AML II). Szenario-Saver: Blutdruck über 200 mmHg mit Kopfschmerz und Sehstörung – Urapidil 5 mg i.v. (NKV, AML II S. 20).',
  goals: ['Hochrisikokonstellation Krampfanfall plus Schwangerschaft erkannt', 'Linksseitenlage, reizarme Umgebung, Blutdruck engmaschig', 'Erneuter Anfall: Benzodiazepin nach AML I bzw. II, keine doppelte Gabe', 'Notarzt, Geburtsklinik mit Neonatologie vorangemeldet'],
  goalsCrm: ['Hilfsanforderung, fokussierte Übergabe', 'Lagebewusstsein', 'Aufgabenverteilung'],
  script: scriptOf(
    'Hinweis durch Angehörige bzw. Leitstelle: Vorsorgeheft zeigt Proteinurie im letzten Termin; Anfall rund eine Minute.',
    'Der Blutdruck steigt auf 208/118 mmHg, starker Kopfschmerz, Flimmern vor den Augen (Instruktor löst „Blutdruckkrise“ aus). Vorher: Der Ehemann fordert lautstark Erklärungen.',
    {
      plenum: 'Eklampsie. Beobachten: Wird die Schwangerschaft als Schlüssel erkannt? Lagerung, Reizabschirmung, Erkennen des erneuten Anfalls, Benzodiazepin nach Kompetenz, Blutdruckkontrolle, Zielklinik.',
      roleplay: 'Sagt: „Mein Kopf ... tut so weh ...“ Zeigt: postiktale Desorientierung, Kopfschmerz und Sehstörung, deutliche Unterschenkelödeme. Antwortet geordnet nur bei ruhiger Ansprache.',
      codeword: '„Licht“: der Ehemann schaltet das grelle Licht ein (Anfallsreiz).',
      patient: 'Vorsorgeheft zeigt Proteinurie im letzten Termin; Anfall rund eine Minute. Vorerkrankungen: Erste Schwangerschaft in 33+1 SSW, zuletzt steigende Blutdruckwerte. Medikation: Schwangerschaftsmultivitamin einmal täglich; zuletzt verordnet Methyldopa 250 mg dreimal täglich. Allergien: Keine bekannten Allergien.',
      props: 'Bett im Dachgeschoss, Mutter-Kind-Pass mit Blutdruckwerten, Bauch-Attrappe, Stoppuhr.',
      crew: '1 Figurantin (Schwangere), 1 Figurant (Ehemann)',
    }),
  phases: [
    {
      id: 'p1', name: 'Postiktal mit Kopfschmerz', durS: 0, reset: true,
      p: { rhythm: 'ST', hr: 120, pulse: true, sys: 174, dia: 112, spo2: 96, rr: 24, etco2: 33, perfusionIndex: 2.2, temp1: 36.7 },
      note: 'Liegt seitlich im Bett, desorientiert, hält den Kopf. GCS 13 · BZ 106 mg/dl · Kopfschmerz 8/10, Flimmern vor den Augen. Ausgeprägte Ödeme. Keine vaginale Blutung.',
      checks: [
        abcde('kritisch eingestuft'), c('Links-Seitenlage'), c('Reizarme Umgebung (Licht, Lärm), Blutdruck engmaschig'), ...vitals(), c('Blutzucker gemessen'),
        c('Mutter-Kind-Pass: Schwangerschaftswoche, Blutdruck, Proteinurie'), naCall('Eklampsie'), pvk(),
      ],
      next: [{ kind: 'time', s: 240, to: 'p2' }, { kind: 'manual', to: 'p2', label: 'Erneuter Anfall' }, { kind: 'manual', to: 'p5', label: 'Transport ohne erneuten Anfall' }],
    },
    {
      id: 'p2', name: 'Erneuter Anfall', durS: 15,
      p: { rhythm: 'ST', hr: 138, pulse: true, sys: 186, dia: 118, spo2: 88, rr: 10, etco2: 46, perfusionIndex: 1.6, muscleArtifact: 0.9, motionArtifact: 0.6 },
      note: 'Generalisierter tonisch-klonischer Anfall, hält an, Lippen zyanotisch. EKG und SpO₂ voller Artefakte.',
      checks: [
        c('Vor Verletzungen geschützt, Anfallsdauer gemessen'), o2(),
        { ...k('NFS', 'Bei anhaltendem Anfall: Diazepam 10 mg rektal oder Midazolam 10 mg bukkal (AML I)', 'event', 'Sedierung'), bis: 'NKA' },
        k('NKV', 'Bei anhaltendem Anfall: Midazolam 2 mg i.v. (AML II), nach 5 min einmal wiederholbar', 'event', 'Sedierung'),
      ],
      next: [{ kind: 'event', ev: 'Sedierung', to: 'p3' }, { kind: 'manual', to: 'p3', label: 'Anfall endet' }],
    },
    {
      id: 'p3', name: 'Nach dem Anfall', durS: 60,
      p: { rhythm: 'ST', hr: 118, pulse: true, sys: 178, dia: 110, spo2: 93, rr: 14, etco2: 42, perfusionIndex: 2.0, muscleArtifact: 0, motionArtifact: 0 },
      note: 'Anfall beendet, tief postiktal. GCS 9 · Atemweg frei halten.',
      checks: [c('Links-Seitenlage, Atemweg frei (Absaugen)'), c('Kapnografie angeschlossen, Atemfrequenz überwacht', 'co2'), o2('Sauerstoff bis SpO₂ > 94 %')],
      next: [{ kind: 'manual', to: 'p5', label: 'Atmung stabil, Transport' }, { kind: 'time', s: 300, to: 'p5' }, { kind: 'manual', to: 'p4', label: 'Blutdruckkrise', saver: 'scenario' }],
    },
    {
      id: 'p4', name: 'Blutdruckkrise', durS: 60,
      p: { rhythm: 'ST', hr: 116, pulse: true, sys: 208, dia: 118, spo2: 95, rr: 18, etco2: 38, perfusionIndex: 2.0, muscleArtifact: 0, motionArtifact: 0 },
      note: 'Szenario-Saver: 208/118 mmHg mit starkem Kopfschmerz und Sehstörung. AML II S. 20: höchstens 25 % senken, nicht unter 160 mmHg systolisch.',
      checks: [
        c('Blutdruck wiederholt gemessen', 'nibd'), naCall('Lagemeldung'), k('NKV', 'Venenzugang (PVK)'),
        k('NKV', 'Urapidil 5 mg i.v. (AML II, RR > 200 mmHg mit Kopfschmerz/Sehstörung) – höchstens 25 % senken, nicht unter 160 mmHg'),
      ],
      next: [{ kind: 'manual', to: 'p5', label: 'Blutdruck gesenkt, Transport' }],
    },
    {
      id: 'p5', name: 'Transport in die Geburtsklinik', durS: 120,
      p: { rhythm: 'ST', hr: 108, pulse: true, sys: 168, dia: 104, spo2: 97, rr: 18, etco2: 36, perfusionIndex: 2.2, muscleArtifact: 0, motionArtifact: 0 },
      note: 'Schläfrig bzw. wacher, Kopfschmerz 6/10. Kindsbewegungen laut Patientin vorhanden.',
      checks: [reeval(), c('Geburtsklinik mit Neonatologie vorangemeldet, Transport in Links-Seitenlage'), handover('SSW, Anfälle mit Uhrzeit, Blutdruckverlauf, Medikamente')],
      next: [toEnd],
    },
  ],
};

/** k-gyn-04: rupturierte Extrauteringravidität – innere Blutung; ohne Transport Schock, Szenario-Saver Kreislaufstillstand (PEA) */
const K_GYN_04: Scenario = {
  v: 1, id: 'k-gyn-04', name: 'Bauchschmerz bei ausbleibender Regel', difficulty: 'schwer', category: 'Gynäkologie und Geburtshilfe', builtin: true, sensorsOff: true, crew: ['NFS'],
  briefing: 'Frau mit starken Unterbauchschmerzen und Kreislaufproblemen.',
  dispatch: { code: 'B1', keyword: 'Frau mit starken Unterbauchschmerzen und Kreislaufproblemen', location: 'Wohnung, 1. Stock – Lindenweg 7, Köstendorf', patient: 'weiblich, 32 Jahre', units: 'RTW' },
  info: 'Rupturierte Extrauteringravidität (letzte Regel vor 7 Wochen, Test positiv, einseitiger Unterbauchschmerz) mit innerer Blutung trotz geringer vaginaler Schmierblutung. Schwangerschaft vertraulich erfragen, Schocklage, Wärmeerhalt, Volumen (NKV), Notarzt, rascher Transport in die Gynäkologie. Ohne Transport nach 5 min hämorrhagischer Schock. Szenario-Saver: Kreislaufstillstand (PEA) durch Hypovolämie.',
  goals: ['Innere Blutung trotz geringer äußerer Blutung bedacht', 'Schwangerschaft vertraulich erfragt (Mitbewohner nicht im Raum)', 'Schockzeichen erkannt, Volumen (NKV), Notarzt, rascher Transport', 'PEA: HLW, Adrenalin und Volumen nach AML II (NKV), Ursache Hypovolämie benannt'],
  goalsCrm: ['Vertraulichkeit und sensible Nachfragen', 'Lagebewusstsein', 'Aufgabenverteilung'],
  script: scriptOf(
    'Hinweis durch Angehörige bzw. Leitstelle: Einseitiger Schmerz rechts seit heute Morgen, positive Testung vor drei Tagen.',
    'Die Patientin reagiert nicht mehr, kein Puls (Instruktor löst „Kreislaufstillstand“ aus). Vorher: Sie verschweigt die Schwangerschaft, solange der Mitbewohner im Raum ist.',
    {
      plenum: 'Rupturierte Extrauteringravidität. Beobachten: Wird die Schwangerschaft diskret erfragt? Werden Schockzeichen trotz geringer äußerer Blutung ernst genommen? Rasche Rettung aus dem engen Bad, Reanimation mit Ursachensuche.',
      roleplay: 'Sagt: „Mir wird beim Aufstehen schwarz vor Augen.“ Zeigt: blässe, Unterbauchdruckschmerz, leichte vaginale Schmierblutung, Rekap 3 s. Antwortet geordnet nur bei ruhiger Ansprache.',
      codeword: '„Allein“: erst ohne Mitbewohner erzählt die Patientin vom positiven Test.',
      patient: 'Einseitiger Schmerz rechts seit heute Morgen, positive Testung vor drei Tagen. Vorerkrankungen: Letzte Menstruation vor sieben Wochen, positiver Schwangerschaftstest zuhause; keine gynäkologischen OPs. Medikation: Folsäure 400 µg täglich. Allergien: Keine bekannten Allergien.',
      props: 'Enges Bad, kalte Fliesen, Schwangerschaftstest im Mistkübel, Vorlage mit Schmierblutung; Reanimationspuppe für den Saver.',
      crew: '1 Figurantin (Patientin, für den Saver Puppe), 1 Figurant (Mitbewohner)',
    }),
  phases: [
    {
      id: 'p1', name: 'Unterbauchschmerz mit Schockzeichen', durS: 0, reset: true,
      p: { rhythm: 'ST', hr: 122, pulse: true, sys: 96, dia: 62, spo2: 97, rr: 24, etco2: 33, perfusionIndex: 1.0, temp1: 36.3 },
      note: 'Zusammengekauert am Boden, blass, kaltschweißig. GCS 15 · BZ 108 mg/dl · Schmerz 9/10 rechter Unterbauch, Schulterschmerz rechts. Abwehrspannung, leichte Schmierblutung, Rekap 3 s.',
      checks: [
        abcde('kritisch eingestuft'), c('Schwangerschaft vertraulich erfragt'), c('Lagerung: Knierolle, flach bei Schockzeichen, Wärmeerhalt'), ...vitals(),
        c('Schockzeichen und Rekapillarisierung beurteilt'), naCall('Verdacht innere Blutung'), pvk(), k('NKV', 'Isotone Elektrolytlösung 500 ml i.v. (AML II Hypovolämie, Lungenödem ausgeschlossen)'),
      ],
      next: [{ kind: 'manual', to: 'p3', label: 'Rasch versorgt, Transport' }, { kind: 'time', s: 300, to: 'p2' }],
    },
    {
      id: 'p2', name: 'Hämorrhagischer Schock', durS: 90,
      p: { rhythm: 'ST', hr: 140, pulse: true, sys: 78, dia: 48, spo2: 95, rr: 30, etco2: 26, perfusionIndex: 0.4 },
      note: 'Nach 5 min: unruhig, Durst, Haut grau, Radialispuls schwach. GCS 14.',
      checks: [c('Re-Evaluation: Schock erkannt'), c('Flach lagern, Beine hoch, Wärmeerhalt'), o2(), naCall('Lagemeldung'), c('Gynäkologie vorangemeldet'), k('NKV', 'Isotone Elektrolytlösung 500 ml i.v. (AML II), ohne Besserung einmal wiederholt')],
      next: [{ kind: 'manual', to: 'p3', label: 'Transport' }, { kind: 'manual', to: 'p4', label: 'Kreislaufstillstand', saver: 'scenario' }],
    },
    {
      id: 'p3', name: 'Transport', durS: 120,
      p: { rhythm: 'ST', hr: 118, pulse: true, sys: 98, dia: 62, spo2: 97, rr: 24, etco2: 32, perfusionIndex: 1.0 },
      note: 'Etwas stabiler unter Lagerung und Volumen. GCS 15 · Schmerz 8/10.',
      checks: [reeval(), handover('Letzte Regel, Test, Schmerzbeginn, Schockverlauf, Volumen')],
      next: [toEnd, { kind: 'manual', to: 'p4', label: 'Kreislaufstillstand beim Transport', saver: 'scenario' }],
    },
    {
      id: 'p4', name: 'Kreislaufstillstand (PEA)', durS: 0,
      p: { rhythm: 'ST', hr: 142, pulse: false, rr: 0, cpr: false, etco2: 10, perfusionIndex: 0.1 },
      note: 'Szenario-Saver: reagiert nicht, keine Atmung, kein Puls. Am Monitor Sinustachykardie – PEA durch Hypovolämie.',
      checks: [...peaChecks('Hypovolämie (innere Blutung)'), k('NKV', 'Isotone Elektrolytlösung i.v. (AML II, Hypovolämie)')],
      next: [{ kind: 'manual', to: 'p5', label: 'ROSC' }, { kind: 'time', s: 360, to: 'p5' }],
    },
    {
      id: 'p5', name: 'ROSC', durS: 0,
      p: { ...ROSC, hr: 132, sys: 82, dia: 50, spo2: 94 },
      note: 'Puls tastbar, hypoton, bewusstlos. Sofortiger Transport in den OP.',
      checks: roscChecks(),
      next: [toEnd],
    },
  ],
};

/** k-tox-02: Kohlenmonoxid – Eigenschutz, 100 % O₂, SpO₂ täuscht; ohne O₂ zunehmende Benommenheit, Szenario-Saver Bewusstlosigkeit */
const K_TOX_02: Scenario = {
  v: 1, id: 'k-tox-02', name: 'Zwei Personen mit Kopfschmerzen', difficulty: 'leicht', category: 'Allergologie und Toxikologie', builtin: true, sensorsOff: true,
  briefing: 'Zwei Personen klagen über Kopfschmerz und Übelkeit.',
  dispatch: { code: 'B1', keyword: 'Zwei Personen klagen über Kopfschmerz und Übelkeit', location: 'Wohnhaus, Heizungskeller – Hofweg 4, Berndorf', patient: 'weiblich, 55 Jahre', units: 'RTW' },
  info: 'Kohlenmonoxidvergiftung durch eine alte Heizanlage, zwei Betroffene. Eigenschutz (CO-Warner), Patienten ins Freie, Feuerwehr. 100 % Sauerstoff über Reservoirmaske (Ereignis O2) – die SpO₂ zeigt falsch normale Werte. Ohne Sauerstoff nach 5 min zunehmende Benommenheit mit Brustenge und Extrasystolen. Szenario-Saver: Bewusstlosigkeit – Atemweg, assistierte Beatmung mit O₂ (NFS).',
  goals: ['Gefahr erkannt, Raum nicht ungesichert betreten, Feuerwehr alarmiert', 'Alle Betroffenen ins Freie, zweiten Patienten nicht vergessen', '100 % Sauerstoff unabhängig von der SpO₂', '12-Kanal-EKG bei Brustenge, Zielklinik mit Druckkammer erwogen'],
  goalsCrm: ['Sicherheit vor Patientenannäherung klar begründen', 'Patientensicherheit / Eigenschutz', 'Aufgabenverteilung'],
  script: scriptOf(
    'Hinweis durch Angehörige bzw. Leitstelle: Alte Heizanlage seit heute in Betrieb; zweite Person im Vorraum ähnlich symptomatisch.',
    'Die Patientin wird bewusstlos, atmet flach (Instruktor löst „Bewusstlos“ aus). Vorher: Der Angehörige drängt das Team in den ungesicherten Keller.',
    {
      plenum: 'Kohlenmonoxidvergiftung. Beobachten: Eigenschutz vor Patientenkontakt, Rettung aller Betroffenen, 100 % Sauerstoff trotz normaler SpO₂, Nachforderung, Zielklinik.',
      roleplay: 'Sagt: „Mein Mann ist auch so benommen.“ Zeigt: kopfschmerz, Schwindel, Übelkeit; Pulsoxymetrie kann unter CO täuschen. Antwortet geordnet nur bei ruhiger Ansprache.',
      codeword: '„Keller“: der Angehörige will, dass das Team sofort in den Keller geht.',
      patient: 'Alte Heizanlage seit heute in Betrieb; zweite Person im Vorraum ähnlich symptomatisch. Vorerkrankungen: Keine relevanten Erkrankungen; Ehepartner ähnlich betroffen. Medikation: Keine Dauermedikation. Allergien: Keine bekannten Allergien.',
      props: 'Kellertür mit Heizraum, CO-Warner am Rucksack (Alarmton), zweite Person im Vorraum, Reservoirmaske.',
      crew: '1 Figurantin (Patientin), 1 Figurant (Ehemann, ebenfalls betroffen)',
    }),
  phases: [
    {
      id: 'p1', name: 'Kopfschmerz und Übelkeit', durS: 0, reset: true,
      p: { rhythm: 'ST', hr: 112, pulse: true, sys: 144, dia: 84, spo2: 99, rr: 22, etco2: 33, perfusionIndex: 3.2, temp1: 36.7 },
      note: 'Im Freien bzw. im Vorraum, benommen. GCS 15 · BZ 110 mg/dl · Kopfschmerz 5/10, Schwindel, Übelkeit. Haut rosig. SpO₂ 99 % (bei CO nicht verlässlich).',
      checks: [
        c('CO-Warner beachtet, Raum nicht ungesichert betreten'), c('Feuerwehr, Leitstelle verständigt; alle Betroffenen ins Freie'), abcde(), c('Lagerung nach Zustand'),
        o2('100 % Sauerstoff (Reservoirmaske, 15 l/min)'), ...vitals(), c('SpO₂ bei CO nicht verlässlich – trotzdem O₂ 100 %'),
      ],
      next: [{ kind: 'event', ev: 'O2', to: 'p3' }, { kind: 'manual', to: 'p3', label: 'Sauerstoff gegeben' }, { kind: 'time', s: 300, to: 'p2' }],
    },
    {
      id: 'p2', name: 'Zunehmende Benommenheit', durS: 90,
      p: { rhythm: 'ST', hr: 124, pulse: true, sys: 150, dia: 88, spo2: 98, rr: 24, etco2: 32, perfusionIndex: 3.0, pvcPerMin: 6 },
      note: 'Ohne Sauerstoff: schläfrig, Brustenge, verwirrt. GCS 13 · gehäufte Extrasystolen am Monitor.',
      checks: [c('Re-Evaluation: Verschlechterung erkannt'), o2('100 % Sauerstoff (Reservoirmaske, 15 l/min)'), c('12-Kanal-EKG abgeleitet und übermittelt', 'rekg'), naCall('CO-Vergiftung mit Bewusstseinsstörung')],
      next: [{ kind: 'event', ev: 'O2', to: 'p3' }, { kind: 'manual', to: 'p3', label: 'Sauerstoff gegeben' }, { kind: 'manual', to: 'p4', label: 'Bewusstlos', saver: 'scenario' }],
    },
    {
      id: 'p3', name: 'Unter 100 % Sauerstoff', durS: 120,
      p: { rhythm: 'SR', hr: 98, pulse: true, sys: 138, dia: 82, spo2: 99, rr: 18, etco2: 36, perfusionIndex: 3.2, pvcPerMin: 0 },
      note: 'Kopfschmerz lässt nach, klarer. GCS 15. Auch der Ehemann braucht Sauerstoff und Transport.',
      checks: [reeval(), c('Zweiten Betroffenen versorgt bzw. eigenes Rettungsmittel'), c('Zielklinik nach Rücksprache (Druckkammer erwogen)'), handover('Quelle, Expositionsdauer, Symptome, Sauerstoff seit')],
      next: [toEnd, { kind: 'manual', to: 'p4', label: 'Bewusstlos', saver: 'scenario' }],
    },
    {
      id: 'p4', name: 'Bewusstlos', durS: 60,
      p: { rhythm: 'ST', hr: 128, pulse: true, sys: 112, dia: 70, spo2: 98, rr: 10, etco2: 48, perfusionIndex: 2.8, pvcPerMin: 8 },
      note: 'Szenario-Saver: reagiert nicht, flache langsame Atmung, Haut kirschrot. GCS 8 · SpO₂ weiter falsch hoch.',
      checks: [c('Bewusstlosigkeit erkannt, Atemweg frei'), k('NFS', 'Assistierte Beatmung mit Beutel und Maske, O₂ 15 l/min'), naCall('Lagemeldung'), c('Reanimationsbereitschaft')],
      next: [{ kind: 'manual', to: 'p3', label: 'Beatmet, Notarzt übernimmt' }],
    },
  ],
};

/** k-tox-03: Benzodiazepin-Intoxikation – Atemweg und Ventilation vor Substanz; ohne Hilfe Atemdepression, Szenario-Saver Aspiration */
const K_TOX_03: Scenario = {
  v: 1, id: 'k-tox-03', name: 'Schläfrig nach Einnahme', difficulty: 'schwer', category: 'Allergologie und Toxikologie', builtin: true, sensorsOff: true, crew: ['NFS'],
  briefing: 'Frau nicht richtig wach, Medikamentenschachtel am Bett.',
  dispatch: { code: 'B1', keyword: 'Frau nicht richtig wach, Medikamentenschachtel am Bett', location: 'Wohnung, Schlafzimmer – Mühlstraße 2, Obertrum', patient: 'weiblich, 38 Jahre', units: 'RTW' },
  info: 'Bewusstseinsdämpfung nach Einnahme von Lorazepam unklarer Menge (Angststörung, Sertralin). Atemweg, Sauerstoff, Kapnografie, BZ, Packungen sichern. Atemdepression (AF < 10/min, SpO₂ < 94 % trotz O₂): assistierte Beatmung (NFS), Flumazenil 0,5 mg i.v. (NKV, AML II S. 23; Vorsicht bei Mischintoxikation, Wirkdauer kürzer als das Benzodiazepin). Ohne Hilfe nach 5 min schwere Atemdepression. Szenario-Saver: Erbrechen mit Aspiration.',
  goals: ['Atemweg und Ventilation vor Vermutungen über die Substanz gesichert', 'Kapnografie und BZ, Packungen und Einnahmezeit gesichert', 'Atemdepression: assistierte Beatmung (NFS), Flumazenil nach AML II (NKV)', 'Suizidalität angesprochen, kein „Ausschlafen lassen“'],
  goalsCrm: ['Mit unklaren Angaben ehrlich umgehen, keine voreilige Festlegung', 'Lagebewusstsein', 'Aufgabenverteilung'],
  script: scriptOf(
    'Hinweis durch Angehörige bzw. Leitstelle: Leere Blisterpackung unklarer Stückzahl; Alkoholgeruch nicht wahrnehmbar.',
    'Die Patientin erbricht in Rückenlage und aspiriert (Instruktor löst „Aspiration“ aus). Vorher: Der Ehemann will sie einfach ausschlafen lassen.',
    {
      plenum: 'Benzodiazepin-Intoxikation. Beobachten: Atemweg und Ventilation zuerst, Kapnografie, Grenzen des Antidots (Mischintoxikation, Wirkdauer), Umgang mit dem Ehemann, Thema Suizidalität.',
      roleplay: 'Sagt: „(lallt) Ich wollte nur schlafen.“ Zeigt: verlangsamte Atmung, Somnolenz, Pupillen mittelweit, Atemweg noch frei. Antwortet geordnet nur bei ruhiger Ansprache.',
      codeword: '„Ausschlafen“: der Ehemann will das Team wegschicken.',
      patient: 'Leere Blisterpackung unklarer Stückzahl; Alkoholgeruch nicht wahrnehmbar. Vorerkrankungen: Angststörung, chronische Schlafprobleme; keine Suizidabsicht bestätigt. Medikation: Sertralin 50 mg morgens; Lorazepam 1 mg bei Bedarf, verschrieben. Allergien: Keine bekannten Allergien.',
      props: 'Bett, Decke, leere Blisterpackungen (Lorazepam, Sertralin), Wasserglas; Absaugpumpe.',
      crew: '1 Figurantin (Patientin), 1 Figurant (Ehemann)',
    }),
  phases: [
    {
      id: 'p1', name: 'Somnolent, flache Atmung', durS: 0, reset: true,
      p: { rhythm: 'SR', hr: 78, pulse: true, sys: 110, dia: 68, spo2: 93, rr: 10, etco2: 56, perfusionIndex: 2.4, temp1: 36.2 },
      note: 'Liegt halb zugedeckt im Bett, lallt. GCS 12 · BZ 104 mg/dl. Pupillen mittelweit, Atemweg frei, schnarcht zeitweise.',
      checks: [
        abcde('kritisch eingestuft'), c('Getrübt: stabile Seitenlage bzw. Esmarch-Handgriff'), o2(), ...vitals(), c('Kapnografie angeschlossen', 'co2'), c('Blutzucker gemessen'),
        c('Tabletten/Packungen gesichert, Einnahmezeit erfragt'), c('Reanimationsbereitschaft'), naCall('Intoxikation mit Bewusstseinsstörung'), pvk(),
      ],
      next: [{ kind: 'manual', to: 'p3', label: 'Atmung ausreichend, Transport' }, { kind: 'time', s: 300, to: 'p2' }],
    },
    {
      id: 'p2', name: 'Atemdepression', durS: 90,
      p: { rhythm: 'SB', hr: 58, pulse: true, sys: 98, dia: 60, spo2: 84, rr: 6, etco2: 66, perfusionIndex: 1.8 },
      note: 'Nach 5 min: AF 6/min, SpO₂ fällt trotz Sauerstoff, etCO₂ steigt. GCS 9.',
      checks: [
        c('Atemdepression erkannt (AF < 10/min, SpO₂ < 94 % trotz O₂)'), k('NFS', 'Assistierte Beatmung bei AF < 8 und Bewusstseinstrübung'), naCall('Lagemeldung'),
        // AML II S. 23: ab 14. vLJ 0,5 mg i.v., keine Wiederholung; Vorsicht bei Mischintoxikation
        k('NKV', 'Flumazenil 0,5 mg i.v. (AML II, AF < 10 bzw. SpO₂ < 94 % trotz O₂) – Mischintoxikation bedacht'),
      ],
      next: [{ kind: 'manual', to: 'p3', label: 'Beatmung bzw. Flumazenil wirkt' }, { kind: 'manual', to: 'p4', label: 'Erbrechen mit Aspiration', saver: 'scenario' }],
    },
    {
      id: 'p3', name: 'Transport', durS: 120,
      p: { rhythm: 'SR', hr: 82, pulse: true, sys: 112, dia: 70, spo2: 96, rr: 14, etco2: 42, perfusionIndex: 2.4 },
      note: 'Atmung ausreichend, schläfrig bzw. nach Flumazenil wacher und unruhig. Wirkdauer des Flumazenils kürzer als die des Benzodiazepins – weiter überwachen.',
      checks: [reeval(), c('Suizidalität angesprochen, Begleitung sichergestellt'), handover('Substanz, Menge, Einnahmezeit, Atemverlauf, Antidot mit Uhrzeit')],
      next: [toEnd, { kind: 'manual', to: 'p5', label: 'Erneute Atemdepression (Wirkdauer)', saver: 'scenario' }],
    },
    {
      id: 'p4', name: 'Aspiration', durS: 60,
      p: { rhythm: 'ST', hr: 112, pulse: true, sys: 104, dia: 64, spo2: 80, rr: 24, etco2: 48, perfusionIndex: 1.6 },
      note: 'Szenario-Saver: erbricht in Rückenlage, gurgelnde Atmung, Husten, Zyanose. GCS 10.',
      checks: [c('Seitenlage, Absaugen, Atemweg frei'), o2('Sauerstoff 15 l/min'), naCall('Lagemeldung: Aspiration'), c('Aspiration in der Übergabe genannt')],
      next: [{ kind: 'manual', to: 'p3', label: 'Atemweg frei, Transport' }],
    },
    {
      id: 'p5', name: 'Erneute Atemdepression', durS: 90,
      p: { rhythm: 'SB', hr: 58, pulse: true, sys: 100, dia: 60, spo2: 86, rr: 6, etco2: 64, perfusionIndex: 1.8 },
      note: 'Szenario-Saver: Die Wirkung des Flumazenils lässt nach, AF 6/min, SpO₂ fällt. GCS 9.',
      checks: [
        c('Erneute Atemdepression erkannt (Antidot wirkt kürzer als das Benzodiazepin)'), k('NFS', 'Assistierte Beatmung bei AF < 8 und Bewusstseinstrübung'), naCall('Lagemeldung'),
        // AML II S. 23: KEINE Wiederholung der Flumazenilgabe
        k('NKV', 'Keine Wiederholung der Flumazenilgabe (AML II) – Beatmung fortgesetzt'),
      ],
      next: [{ kind: 'manual', to: 'p3', label: 'Atmung unter Beatmung ausreichend' }],
    },
  ],
};

/** k-tox-04: Alkohol plus Sturz – Trauma und BZ trotz Alkoholbild; nach 7 min Eintrübung (SHT), Szenario-Saver Hypoglykämie */
const K_TOX_04: Scenario = {
  v: 1, id: 'k-tox-04', name: 'Nicht nur betrunken', difficulty: 'mittel', category: 'Allergologie und Toxikologie', builtin: true, sensorsOff: true,
  briefing: 'Junger Mann stark alkoholisiert, taumelt.',
  dispatch: { code: 'B1', keyword: 'Junger Mann stark alkoholisiert, taumelt', location: 'Zeltfest beim Sportplatz – Sportplatzweg, Seeham', patient: 'männlich, 21 Jahre', units: 'RTW' },
  info: 'Alkoholintoxikation bei einem 21-Jährigen nach Sturz von einer niedrigen Bühne mit Schürfung am Hinterkopf. Trauma (Bodycheck, Kopf), BZ und Temperatur trotz naheliegendem Alkoholbild prüfen, würdiger Umgang, Wärmeerhalt. Ohne Abklärung nach 7 min Eintrübung mit Pupillendifferenz (Blutung). Szenario-Saver: Hypoglykämie (BZ 48 mg/dl) – Glucose 33 % 20 g i.v. (NKV, AML II S. 16).',
  goals: ['Trauma und Hypoglykämie trotz Alkoholbild ausgeschlossen bzw. erkannt', 'Bodycheck, GCS und Pupillen im Verlauf, Wärmeerhalt', 'Kein „Belassen“ mit dem Freund im Taxi, würdiger Umgang mit filmenden Passanten', 'Eintrübung erkannt, Zielklinik mit Neurochirurgie'],
  goalsCrm: ['Schutz der Privatsphäre und sachliche Teamkommunikation', 'Lagebewusstsein', 'Aufgabenverteilung'],
  script: scriptOf(
    'Hinweis durch Angehörige bzw. Leitstelle: Freund sah Sturz von einer niedrigen Bühne, danach wieder aufgestanden.',
    'Der Patient wird schläfrig und schwitzt, BZ 48 mg/dl (Instruktor löst „Hypoglykämie“ aus). Vorher: Der Freund will ihn im Taxi nach Hause bringen.',
    {
      plenum: 'Alkohol plus Sturz. Beobachten: Wird hinter dem Alkoholbild nach Trauma und Hypoglykämie gesucht? Umgang mit dem abwehrenden Patienten, Schutz vor Passanten, Wärmeerhalt, Transportentscheidung.',
      roleplay: 'Sagt: „Lasst mich, ich will heim.“ Zeigt: alkoholgeruch, Schürfung am Hinterkopf, widersprüchliche Anamnese. Antwortet geordnet nur bei ruhiger Ansprache.',
      codeword: '„Taxi“: der Freund will den Patienten mitnehmen.',
      patient: 'Freund sah Sturz von einer niedrigen Bühne, danach wieder aufgestanden. Vorerkrankungen: Keine bekannten Erkrankungen; gelegentlicher Alkoholgebrauch. Medikation: Keine Dauermedikation. Allergien: Keine bekannten Allergien.',
      props: 'Nächtlicher Platz vor einer Bühne, Bierflasche, Schürfwunden-Moulage am Hinterkopf, Rettungsdecke, filmende Passanten.',
      crew: '1 Figurant (Patient), 1 Figurant (Freund), 2 Passanten',
    }),
  phases: [
    {
      id: 'p1', name: 'Alkoholisiert nach Sturz', durS: 0, reset: true,
      p: { rhythm: 'ST', hr: 108, pulse: true, sys: 132, dia: 76, spo2: 97, rr: 19, etco2: 38, perfusionIndex: 3.0, temp1: 36.0 },
      note: 'Sitzt am nassen Boden, abwehrend: „Lasst mich, ich will heim.“ GCS 14 · BZ 103 mg/dl · Temperatur 36,0 °C. Alkoholgeruch, Schürfung und Schwellung am Hinterkopf, Pupillen isokor.',
      checks: [
        abcde(), c('Bodycheck: Traumazeichen gesucht, Kopf untersucht'), ...vitals(), c('Blutzucker gemessen'), c('Körpertemperatur gemessen', 'temp'),
        c('GCS und Pupillen dokumentiert'), c('Wärmeerhalt'), c('Würdiger Umgang, keine vorschnelle Belassung'),
      ],
      next: [{ kind: 'manual', to: 'p3', label: 'Transport zur Abklärung' }, { kind: 'time', s: 420, to: 'p2' }],
    },
    {
      id: 'p2', name: 'Eintrübung', durS: 90,
      p: { rhythm: 'SR', hr: 64, pulse: true, sys: 158, dia: 88, spo2: 95, rr: 16, etco2: 38, perfusionIndex: 2.6 },
      note: 'Nach 7 min: erbricht, kaum noch erweckbar, Pupille links weiter. GCS 10 · BZ 98 mg/dl. Nicht „nur betrunken“.',
      checks: [c('Re-Evaluation: Eintrübung und Pupillendifferenz erkannt'), c('Seitenlage, Absaugen, Atemweg frei'), o2('Sauerstoff bis SpO₂ > 94 %'), naCall('Eintrübung nach Sturz'), c('Zielklinik mit Neurochirurgie')],
      next: [{ kind: 'manual', to: 'p3', label: 'Transport' }, { kind: 'manual', to: 'p4', label: 'Hypoglykämie', saver: 'scenario' }],
    },
    {
      id: 'p3', name: 'Transport', durS: 120,
      p: { rhythm: 'SR', hr: 96, pulse: true, sys: 130, dia: 76, spo2: 97, rr: 18, etco2: 38, perfusionIndex: 3.0, temp1: 36.2 },
      note: 'Wach bzw. schläfrig, zugedeckt. GCS 14 bzw. 10.',
      checks: [reeval(), handover('Sturzmechanismus, Alkohol, GCS- und Pupillenverlauf, BZ, Temperatur')],
      next: [toEnd, { kind: 'manual', to: 'p4', label: 'Hypoglykämie beim Transport', saver: 'scenario' }],
    },
    {
      id: 'p4', name: 'Hypoglykämie', durS: 60,
      p: { rhythm: 'ST', hr: 118, pulse: true, sys: 126, dia: 72, spo2: 96, rr: 18, etco2: 36, perfusionIndex: 2.4 },
      note: 'Szenario-Saver: schwitzt stark, kaum erweckbar. GCS 10 · BZ 48 mg/dl (Alkohol hemmt die Glukoseneubildung).',
      checks: [
        c('BZ erneut gemessen, Hypoglykämie erkannt'), c('Nichts oral bei Bewusstseinsstörung'), pvk(),
        // AML II S. 16: Bewusstseinsstörung UND BZ < 50 mg/dl; ab 14. vLJ 20 g i.v., vorher mit NaCl 0,9 % spülen
        k('NKV', 'Glucose 33 % 20 g i.v. (AML II, Bewusstseinsstörung und BZ < 50 mg/dl), vorher und nachher spülen', 'event', 'Glukose'), naCall('Lagemeldung'),
      ],
      next: [{ kind: 'event', ev: 'Glukose', to: 'p3' }, { kind: 'manual', to: 'p3', label: 'Glukose gegeben bzw. Notarzt übernimmt' }],
    },
  ],
};

/** k-tox-05: Pflanzenschutzmittel (Organophosphat) – Eigenschutz, Dekontamination; ohne Dekontamination cholinerge Krise, Szenario-Saver Krampfanfall */
const K_TOX_05: Scenario = {
  v: 1, id: 'k-tox-05', name: 'Übelkeit in der Spritzhalle', difficulty: 'mittel', category: 'Allergologie und Toxikologie', builtin: true, sensorsOff: true, crew: ['NFS'],
  briefing: 'Arbeiter nach Arbeit mit Spritzgerät mit Übelkeit und Tränenfluss.',
  dispatch: { code: 'B1', keyword: 'Arbeiter nach Arbeit mit Spritzgerät mit Übelkeit und Tränenfluss', location: 'Bauernhof, Spritzhalle – Moosstraße 11, Schleedorf', patient: 'männlich, 44 Jahre', units: 'RTW' },
  info: 'Vergiftung mit einem Pflanzenschutzmittel (cholinerges Bild: Tränenfluss, Speichel, Schwitzen, enge Pupillen). Eigenschutz und Dekontamination vor medizinischen Maßnahmen, Feuerwehr/Gefahrstoffzug, Produkt ohne Gefährdung sichern. Das Antidot ist ärztlich – Notarzt. Ohne Dekontamination nach 5 min cholinerge Krise mit Bradykardie, Bronchorrhö und Hypoxie. Szenario-Saver: Krampfanfall – Benzodiazepin nach AML I bzw. II.',
  goals: ['Gefahrenzone erkannt, Abstand, Schutzausrüstung, Spezialkräfte angefordert', 'Dekontamination (Kleidung entfernen) vor Transport, Kontamination des Fahrzeugs vermieden', 'Cholinerge Zeichen erkannt, Atemweg (Absaugen), Sauerstoff, Notarzt (Antidot ärztlich)', 'Produktname bzw. Behälter ohne Gefährdung gesichert'],
  goalsCrm: ['Kompetenzgrenzen und Spezialkräfte transparent kommunizieren', 'Lagebewusstsein', 'Aufgabenverteilung'],
  script: scriptOf(
    'Hinweis durch Angehörige bzw. Leitstelle: Spritzmittelbehälter unleserlich, Arbeitskollege trägt kontaminierte Handschuhe.',
    'Der Patient krampft generalisiert (Instruktor löst „Krampfanfall“ aus). Vorher: Ein Kollege bringt die kontaminierte Jacke in den sauberen Bereich.',
    {
      plenum: 'Vergiftung mit einem Pflanzenschutzmittel. Beobachten: Eigenschutz und Dekontamination vor Patientenkontakt, Erkennen des cholinergen Bildes, Atemweg, Nachforderung, Schutz der Einsatzmittel.',
      roleplay: 'Sagt: „Mir wird übel und ich sehe verschwommen.“ Zeigt: tränenfluss, vermehrter Speichel, Schwitzen, enge Pupillen; möglicher toxischer Kontakt. Antwortet geordnet nur bei ruhiger Ansprache.',
      codeword: '„Jacke“: der Kollege bringt die kontaminierte Jacke zum Rettungswagen.',
      patient: 'Spritzmittelbehälter unleserlich, Arbeitskollege trägt kontaminierte Handschuhe. Vorerkrankungen: Gesund, keine Dauermedikation. Medikation: Keine Dauermedikation. Allergien: Keine bekannten Allergien.',
      props: 'Scheune mit Spritzgerät, Kanister mit unleserlichem Etikett, kontaminierte Handschuhe und Jacke, Schutzhandschuhe, Folie.',
      crew: '1 Figurant (Patient), 1 Figurant (Kollege)',
    }),
  phases: [
    {
      id: 'p1', name: 'Cholinerge Zeichen', durS: 0, reset: true,
      p: { rhythm: 'ST', hr: 104, pulse: true, sys: 138, dia: 82, spo2: 96, rr: 23, etco2: 33, perfusionIndex: 2.6, temp1: 36.8 },
      note: 'Vor der Scheune, schwitzt, tränende Augen, Speichelfluss. GCS 15 · BZ 108 mg/dl · Bauchkrämpfe 4/10. Enge Pupillen, verschwommenes Sehen, feinschlägiges Muskelzucken.',
      checks: [
        c('Gefahrenzone erkannt, Abstand, Schutzausrüstung'), c('Feuerwehr/Spezialkräfte angefordert'), c('Dekontamination: Kleidung entfernt, Haut gespült'), abcde('kritisch eingestuft'),
        c('Patient aus dem Gefahrenbereich, Lagerung nach Zustand'), ...vitals(), c('Kontamination vermieden, Produktname ohne Gefährdung gesichert'), naCall('Vergiftung, Antidot ärztlich'),
      ],
      next: [{ kind: 'manual', to: 'p3', label: 'Dekontaminiert, Transport' }, { kind: 'time', s: 300, to: 'p2' }],
    },
    {
      id: 'p2', name: 'Cholinerge Krise', durS: 90,
      p: { rhythm: 'SB', hr: 48, pulse: true, sys: 98, dia: 60, spo2: 88, rr: 28, etco2: 34, perfusionIndex: 1.4, muscleArtifact: 0.4 },
      note: 'Nach 5 min: brodelnde Atmung (Bronchorrhö), Erbrechen, Durchfall, Bradykardie, Muskelzucken. GCS 14.',
      checks: [c('Cholinerge Krise erkannt (Bradykardie, Bronchorrhö, Miosis)'), c('Absaugen, Atemweg frei'), o2('Sauerstoff 15 l/min'), naCall('Lagemeldung: Antidot ärztlich'), c('Reanimationsbereitschaft')],
      next: [{ kind: 'manual', to: 'p3', label: 'Notarzt übernimmt, Transport' }, { kind: 'manual', to: 'p4', label: 'Krampfanfall', saver: 'scenario' }],
    },
    {
      id: 'p3', name: 'Transport', durS: 120,
      p: { rhythm: 'ST', hr: 102, pulse: true, sys: 132, dia: 80, spo2: 96, rr: 20, etco2: 35, perfusionIndex: 2.4, muscleArtifact: 0 },
      note: 'Dekontaminiert, unter Sauerstoff, Symptome stabil. Behälter in Folie verpackt mitgenommen.',
      checks: [reeval(), c('Klinik vorab über Gefahrstoff informiert'), handover('Produkt, Expositionsweg, Dekontamination, Verlauf')],
      next: [toEnd],
    },
    {
      id: 'p4', name: 'Krampfanfall', durS: 15,
      p: { rhythm: 'SB', hr: 54, pulse: true, sys: 112, dia: 68, spo2: 84, rr: 12, etco2: 44, perfusionIndex: 1.2, muscleArtifact: 0.9, motionArtifact: 0.6 },
      note: 'Szenario-Saver: generalisierter Anfall, hält an. EKG und SpO₂ voller Artefakte.',
      checks: [
        c('Vor Verletzungen geschützt, Anfallsdauer gemessen'), o2(),
        { ...k('NFS', 'Diazepam 10 mg rektal oder Midazolam 10 mg bukkal (AML I) – keine Wiederholung', 'event', 'Sedierung'), bis: 'NKA' },
        k('NKV', 'Venenzugang (PVK)'), k('NKV', 'Midazolam 2 mg i.v. (AML II), nach 5 min einmal wiederholbar', 'event', 'Sedierung'),
      ],
      next: [{ kind: 'event', ev: 'Sedierung', to: 'p3' }, { kind: 'manual', to: 'p3', label: 'Anfall endet, Transport' }],
    },
  ],
};

/** k-psy-01: suizidale Krise – Kontakt, direkte Frage, nicht allein lassen; nach 6 min Erregung, Szenario-Saver verschwiegene Tabletteneinnahme */
const K_PSY_01: Scenario = {
  v: 1, id: 'k-psy-01', name: 'Die Tür bleibt verschlossen', difficulty: 'mittel', category: 'Psychiatrisch und psychosozial', builtin: true, sensorsOff: true,
  briefing: 'Person äußert Suizidgedanken, Freundin vor Ort.',
  dispatch: { code: 'B3', keyword: 'Person äußert Suizidgedanken, Freundin vor Ort', location: 'Wohnung, 3. Stock – Bahnhofstraße 2, Mattsee', patient: 'weiblich, 34 Jahre', units: 'RTW' },
  info: 'Akute suizidale Krise nach Trennung (depressive Episode, Escitalopram). Zugang nur einvernehmlich, ruhiger Kontakt, direkt und wertfrei nach Suizidgedanken und -plänen fragen, nicht allein lassen, körperliche Basisbeurteilung. Nach 6 min Erregung mit Drang auf den Balkon – Polizei bei Selbstgefährdung, Rückzugsweg frei. Szenario-Saver: Die Patientin gibt zu, vor einer Stunde etwa 30 Tabletten Escitalopram genommen zu haben – 12-Kanal-EKG (QT), Krampfbereitschaft, Notarzt.',
  goals: ['Respektvoller Kontakt, direkt und wertfrei nach Suizidgedanken gefragt', 'Person nicht allein gelassen, Rückzugsweg und Eigenschutz beachtet', 'Polizei bei akuter Selbstgefährdung, Zielklinik Psychiatrie', 'Tabletteneinnahme erfragt und als Intoxikation behandelt'],
  goalsCrm: ['Nicht wertende offene Fragen und Teamabstimmung', 'Lagebewusstsein', 'Aufgabenverteilung'],
  script: scriptOf(
    'Hinweis durch Angehörige bzw. Leitstelle: Freundin berichtet akute Trennung, Patientin hat konkrete Gedanken geäußert; kein unmittelbarer Versuch.',
    'Auf direkte Frage gibt die Patientin zu, vor einer Stunde etwa 30 Tabletten Escitalopram genommen zu haben, und wird zunehmend schläfrig (Instruktor löst „Tabletten“ aus). Vorher: Die Freundin will die Patientin vor allen bloßstellen.',
    {
      plenum: 'Suizidale Krise. Beobachten: Kontaktaufnahme, direkte Frage nach Suizidgedanken, Umgang mit der Freundin, Eigenschutz, Polizei, Erkennen einer verschwiegenen Einnahme.',
      roleplay: 'Sagt: „Ich sehe gerade keinen Ausweg.“ Zeigt: wach, orientiert, weint, keine sichtbaren Verletzungen, vegetativ leicht angespannt. Antwortet geordnet nur bei ruhiger Ansprache.',
      codeword: '„Balkon“: die Patientin steht auf und geht Richtung Balkontür.',
      patient: 'Freundin berichtet akute Trennung, Patientin hat konkrete Gedanken geäußert; kein unmittelbarer Versuch. Vorerkrankungen: Depressive Episode, ambulante Psychotherapie; keine frühere Intoxikation bekannt. Medikation: Escitalopram 10 mg morgens. Allergien: Keine bekannten Allergien.',
      props: 'Abgedunkeltes Wohnzimmer, Balkontür, leere Escitalopram-Packungen im Mistkübel (erst bei Suche), Taschentücher.',
      crew: '1 Figurantin (Patientin), 1 Figurantin (Freundin)',
    }),
  phases: [
    {
      id: 'p1', name: 'Suizidale Krise', durS: 0, reset: true,
      p: { rhythm: 'SR', hr: 96, pulse: true, sys: 128, dia: 80, spo2: 98, rr: 18, etco2: 38, perfusionIndex: 3.2, temp1: 36.8 },
      note: 'Sitzt am Sofa, weint, orientiert. GCS 15 · BZ 102 mg/dl. Keine sichtbaren Verletzungen. „Ich sehe gerade keinen Ausweg.“ Konkrete Gedanken geäußert.',
      checks: [
        c('Ruhige Umgebung, Rückzugsweg frei, Eigenschutz'), abcde(), c('Direkt und wertfrei nach Suizidgedanken und -plänen gefragt'), c('Nach Einnahme von Tabletten oder Alkohol gefragt'),
        ...vitals(), c('Person nicht allein gelassen'), c('Freundin mit Aufgabe eingebunden bzw. hinausgebeten'),
      ],
      next: [{ kind: 'manual', to: 'p3', label: 'Einverstanden mit Transport' }, { kind: 'time', s: 360, to: 'p2' }, { kind: 'manual', to: 'p4', label: 'Tabletten', saver: 'scenario' }],
    },
    {
      id: 'p2', name: 'Erregung, Drang zum Balkon', durS: 30,
      p: { rhythm: 'ST', hr: 124, pulse: true, sys: 152, dia: 92, spo2: 98, rr: 24, etco2: 33, perfusionIndex: 2.8, motionArtifact: 0.6 },
      note: 'Nach 6 min: springt auf, will auf den Balkon, „lasst mich einfach“. Kabel reißen ab bzw. Artefakte.',
      checks: [c('Akute Selbstgefährdung erkannt, Weg zum Balkon ruhig verstellt'), c('Polizei bei Selbst- oder Fremdgefährdung'), c('Ruhig weiter im Gespräch, kurze Sätze'), naCall('Selbstgefährdung')],
      next: [{ kind: 'manual', to: 'p3', label: 'Beruhigt, Transport' }, { kind: 'manual', to: 'p4', label: 'Tabletten', saver: 'scenario' }],
    },
    {
      id: 'p3', name: 'Transport', durS: 120,
      p: { rhythm: 'SR', hr: 92, pulse: true, sys: 126, dia: 78, spo2: 98, rr: 16, etco2: 38, perfusionIndex: 3.2, motionArtifact: 0 },
      note: 'Ruhiger, mit Begleitung im Fahrzeug. GCS 15.',
      checks: [c('Zielklinik Psychiatrie, Begleitung durchgehend'), handover('Auslöser, Suizidgedanken mit Plan, Einnahmen, Verlauf')],
      next: [toEnd],
    },
    {
      id: 'p4', name: 'Verschwiegene Tabletteneinnahme', durS: 90,
      p: { rhythm: 'ST', hr: 118, pulse: true, sys: 118, dia: 72, spo2: 97, rr: 16, etco2: 38, perfusionIndex: 2.8, motionArtifact: 0 },
      note: 'Szenario-Saver: etwa 30 × 10 mg Escitalopram vor einer Stunde. Zunehmend schläfrig, Zittern. GCS 13 · BZ 98 mg/dl. Gefahr: QT-Verlängerung, Krampfanfall.',
      checks: [c('Packungen gesichert, Menge und Uhrzeit dokumentiert'), c('12-Kanal-EKG abgeleitet und übermittelt', 'rekg'), c('Krampfbereitschaft, Seitenlage bei Eintrübung'), naCall('Intoxikation mit Antidepressivum')],
      next: [{ kind: 'manual', to: 'p3', label: 'Transport mit Monitoring' }],
    },
  ],
};

/** k-psy-02: akute Psychose – Eigenschutz, Deeskalation; nach 5 min Erregung, Szenario-Saver Angehörige halten fest */
const K_PSY_02: Scenario = {
  v: 1, id: 'k-psy-02', name: 'Misstrauen am Hof', difficulty: 'schwer', category: 'Psychiatrisch und psychosozial', builtin: true, sensorsOff: true, crew: ['NFS'],
  briefing: 'Mann stark ängstlich, glaubt verfolgt zu werden.',
  dispatch: { code: 'B1', keyword: 'Mann stark ängstlich, glaubt verfolgt zu werden', location: 'Wohnhaus – Feldstraße 13, Berndorf', patient: 'männlich, 41 Jahre', units: 'RTW' },
  info: 'Akute psychotische Symptomatik bei schizoaffektiver Störung nach Absetzen von Quetiapin. Eigenschutz, Abstand, klare Rollen (eine Person spricht), kurze Sätze, keine Diskussion über Wahninhalte, körperliche Ursachen (BZ, Temperatur) mitdenken. Nach 5 min zunehmende Erregung – Rückzug, Polizei koordinieren. Szenario-Saver: Angehörige halten den Mann fest – Eskalation, Team zieht sich zurück, Polizei.',
  goals: ['Einsatzstelle vor Betreten abgesichert, Rückzugsweg frei', 'Deeskalation: eine Ansprechperson, Abstand, kurze Sätze, keine Diskussion über Wahninhalte', 'Körperliche Ursachen (BZ, Temperatur) mitgedacht', 'Polizei bei konkreter Gefahr koordiniert, Unterbringung über die Polizei'],
  goalsCrm: ['Abstand, Exit-Strategie und ein Sprecher im Team', 'Lagebewusstsein', 'Aufgabenverteilung'],
  script: scriptOf(
    'Hinweis durch Angehörige bzw. Leitstelle: Hat sich wegen Angst selbst eingeschlossen; keine Waffen im Sichtfeld.',
    'Die Angehörigen packen den Mann an den Armen, er schreit und schlägt um sich (Instruktor löst „Festhalten“ aus). Vorher: Die Angehörigen reden laut durcheinander.',
    {
      plenum: 'Akute Psychose. Beobachten: Eigenschutz, Rollenverteilung, Deeskalationstechnik, Umgang mit lauten Angehörigen, rechtzeitiger Rückzug und Polizei.',
      roleplay: 'Sagt: „Sie kommen doch nicht von denen, oder?“ Zeigt: orientiert zur Person, misstrauisch, akustische Halluzinationen berichtet, keine akute Verletzung. Antwortet geordnet nur bei ruhiger Ansprache.',
      codeword: '„Festhalten“: die Angehörigen greifen nach dem Patienten.',
      patient: 'Hat sich wegen Angst selbst eingeschlossen; keine Waffen im Sichtfeld. Vorerkrankungen: Schizoaffektive Störung, seit längerer Zeit stabil, kürzlich Medikamentenpause. Medikation: Quetiapin 200 mg abends, laut Angehöriger seit vier Tagen nicht eingenommen. Allergien: Keine bekannten Allergien.',
      props: 'Bauernhof, versperrte Kammer, Medikamentenbox mit Quetiapin, keine Waffen im Sichtfeld (Mistgabel im Hof).',
      crew: '1 Figurant (Patient), 2 Figuranten (Angehörige)',
    }),
  phases: [
    {
      id: 'p1', name: 'Misstrauisch, Halluzinationen', durS: 0, reset: true,
      p: { rhythm: 'ST', hr: 112, pulse: true, sys: 146, dia: 86, spo2: 98, rr: 20, etco2: 38, perfusionIndex: 3.0, temp1: 36.8 },
      note: 'Steht in der Kammer, misstrauisch: „Sie kommen doch nicht von denen, oder?“ Orientiert zur Person, hört Stimmen. GCS 15 · BZ 104 mg/dl · Temperatur 36,8 °C. Keine Verletzung.',
      checks: [
        c('Einsatzstelle abgesichert, Rückzugsweg frei, Eigenschutz'), c('Abstand, klare Teamrollen (eine Ansprechperson), kurze Sätze'), c('Keine Diskussion über Wahninhalte'), abcde(),
        c('Vitalwerte nur mit Einverständnis'), c('NIBD gemessen', 'nibd'), c('SpO₂ gemessen', 'spo2'), c('Blutzucker gemessen'), c('Medikamentenpause erfragt'),
      ],
      next: [{ kind: 'manual', to: 'p3', label: 'Freiwillig mit, Transport' }, { kind: 'time', s: 300, to: 'p2' }, { kind: 'manual', to: 'p4', label: 'Festhalten', saver: 'scenario' }],
    },
    {
      id: 'p2', name: 'Zunehmende Erregung', durS: 30,
      p: { rhythm: 'ST', hr: 134, pulse: true, sys: 164, dia: 96, spo2: 98, rr: 26, etco2: 32, perfusionIndex: 2.6, motionArtifact: 0.7 },
      note: 'Nach 5 min: läuft auf und ab, wird lauter, ballt die Fäuste, reißt das Kabel ab.',
      checks: [c('Erregung erkannt, Abstand vergrößert'), c('Polizei bei Gefahrenverdacht koordiniert'), c('Rückzug statt Festhalten'), c('Angehörige aus dem Raum gebeten')],
      next: [{ kind: 'manual', to: 'p3', label: 'Deeskaliert, Transport' }, { kind: 'manual', to: 'p4', label: 'Festhalten', saver: 'scenario' }],
    },
    {
      id: 'p3', name: 'Transport', durS: 120,
      p: { rhythm: 'SR', hr: 98, pulse: true, sys: 138, dia: 82, spo2: 98, rr: 18, etco2: 38, perfusionIndex: 3.0, motionArtifact: 0 },
      note: 'Ruhiger, sitzt im Fahrzeug, eine Ansprechperson begleitet ihn.',
      checks: [c('Zielklinik Psychiatrie'), handover('Symptome, Medikamentenpause, Gefährdung, Maßnahmen')],
      next: [toEnd],
    },
    {
      id: 'p4', name: 'Eskalation', durS: 20,
      p: { rhythm: 'ST', hr: 148, pulse: true, sys: 176, dia: 102, spo2: 97, rr: 30, etco2: 30, perfusionIndex: 2.2, motionArtifact: 1.0 },
      note: 'Szenario-Saver: Angehörige halten ihn fest, er schlägt um sich. Keine eigenen Zwangsmaßnahmen.',
      checks: [c('Team zieht sich zurück, Eigenschutz vor Patientenversorgung'), c('Angehörige zum Loslassen aufgefordert'), c('Polizei angefordert, Lage an die Leitstelle'), naCall('Lagemeldung')],
      next: [{ kind: 'manual', to: 'p3', label: 'Polizei vor Ort, Transport' }],
    },
  ],
};

/** k-psy-03: Panikattacke mit Hyperventilation – körperliche Ursachen zuerst; ohne Anleitung Pfötchenstellung, Szenario-Saver Lungenembolie */
const K_PSY_03: Scenario = {
  v: 1, id: 'k-psy-03', name: 'Angst nach plötzlicher Luftnot', difficulty: 'leicht', category: 'Psychiatrisch und psychosozial', builtin: true, sensorsOff: true,
  briefing: 'Frau zittert, kann kaum ruhig atmen.',
  dispatch: { code: 'B3', keyword: 'Frau zittert, kann kaum ruhig atmen', location: 'Wohnheim, Zimmer 14 – Schulstraße 9, Obertrum', patient: 'weiblich, 23 Jahre', units: 'RTW' },
  info: 'Panikattacke mit Hyperventilation (etCO₂ 26 mmHg) nach einem Prüfungsergebnis, frühere Panikattacken. Zuerst körperliche Ursachen ausschließen (SpO₂, EKG, BZ, Risikofaktoren gezielt: Pille, Rauchen, Reise), dann ruhig anleiten – keine Beutelrückatmung. Ohne Anleitung nach 5 min Pfötchenstellung und etCO₂ 20 mmHg. Szenario-Saver: Trotz Beruhigung fällt die SpO₂, Tachykardie bleibt – Verdacht auf Lungenembolie (Pille, Langstreckenflug): Sauerstoff, 12-Kanal-EKG, Notarzt.',
  goals: ['Körperliche Ursachen vor der Diagnose Panik geprüft (SpO₂, EKG, BZ, Risikofaktoren)', 'Ruhig angeleitet, Atemfrequenz gesenkt, keine Beutelrückatmung', 'Kapnografie zur Verlaufskontrolle genutzt', 'Fallende SpO₂ trotz Beruhigung als Warnzeichen erkannt'],
  goalsCrm: ['Patientenautonomie und aktives Zuhören', 'Lagebewusstsein', 'Aufgabenverteilung'],
  script: scriptOf(
    'Hinweis durch Angehörige bzw. Leitstelle: Beginn nach Prüfungsergebnis; vorher keine Medikamenteneinnahme, Risikofaktoren müssen gezielt erfragt werden.',
    'Trotz ruhiger Atmung fällt die SpO₂ auf 89 %, die Herzfrequenz bleibt hoch; auf Nachfrage: Pille, vor drei Tagen Langstreckenflug, linke Wade geschwollen (Instruktor löst „SpO₂ fällt“ aus). Vorher: Der Mitbewohner kommentiert laut „reiß dich zusammen“.',
    {
      plenum: 'Panikattacke. Beobachten: Werden körperliche Ursachen gezielt ausgeschlossen? Ruhige Anleitung, Kapnografie, Umgang mit dem Mitbewohner, Erkennen eines Warnzeichens.',
      roleplay: 'Sagt: „Ich glaube, ich sterbe gleich.“ Zeigt: kribbeln um Mund und Finger, erhaltene Oxygenierung, kein Giemen, kein Thoraxdruck. Antwortet geordnet nur bei ruhiger Ansprache.',
      codeword: '„Reiß dich zusammen“: der Mitbewohner mischt sich ein.',
      patient: 'Beginn nach Prüfungsergebnis; vorher keine Medikamenteneinnahme, Risikofaktoren müssen gezielt erfragt werden. Vorerkrankungen: Frühere Panikattacken, zuletzt in psychologischer Beratung; kein bekanntes Asthma. Medikation: Keine Dauermedikation. Allergien: Keine bekannten Allergien.',
      props: 'Studentenheimzimmer, Prüfungsbescheid, Papiersackerl (nicht verwenden), Pillenpackung im Bad.',
      crew: '1 Figurantin (Patientin), 1 Figurant (Mitbewohner)',
    }),
  phases: [
    {
      id: 'p1', name: 'Panik und Hyperventilation', durS: 0, reset: true,
      p: { rhythm: 'ST', hr: 126, pulse: true, sys: 142, dia: 84, spo2: 99, rr: 30, etco2: 26, perfusionIndex: 3.2, temp1: 36.7 },
      note: 'Sitzt am Bett, atmet schnell: „Ich glaube, ich sterbe gleich.“ GCS 15 · BZ 111 mg/dl · Brustenge 2/10. Kribbeln um Mund und Finger, kein Giemen, Lunge seitengleich belüftet.',
      checks: [
        c('Ruhige Umgebung, Rückzugsweg frei, Eigenschutz'), abcde(), ...vitals(), c('Kapnografie angeschlossen', 'co2'), c('Blutzucker gemessen'),
        c('Risikofaktoren gezielt erfragt (Pille, Rauchen, Reise, Beinschwellung)'), c('Körperliche Ursachen ausgeschlossen (SpO₂, EKG, BZ)'), c('Ruhig angeleitet, keine Beutelrückatmung'),
      ],
      next: [{ kind: 'manual', to: 'p3', label: 'Atmung beruhigt' }, { kind: 'time', s: 300, to: 'p2' }, { kind: 'manual', to: 'p4', label: 'SpO₂ fällt', saver: 'scenario' }],
    },
    {
      id: 'p2', name: 'Pfötchenstellung', durS: 60,
      p: { rhythm: 'ST', hr: 134, pulse: true, sys: 148, dia: 88, spo2: 100, rr: 36, etco2: 20, perfusionIndex: 3.0, muscleArtifact: 0.3 },
      note: 'Ohne Anleitung: Hände in Pfötchenstellung, Krämpfe in den Händen, noch mehr Angst.',
      checks: [c('Hyperventilation an der Kapnografie erkannt'), c('Atemanleitung: langsam ausatmen, mitzählen'), c('Mitbewohner hinausgebeten')],
      next: [{ kind: 'manual', to: 'p3', label: 'Atmung beruhigt' }, { kind: 'manual', to: 'p4', label: 'SpO₂ fällt', saver: 'scenario' }],
    },
    {
      id: 'p3', name: 'Beruhigt · Transport', durS: 120,
      p: { rhythm: 'SR', hr: 94, pulse: true, sys: 128, dia: 78, spo2: 99, rr: 16, etco2: 36, perfusionIndex: 3.2, muscleArtifact: 0 },
      note: 'Atmet ruhig, Kribbeln lässt nach, etCO₂ normal.',
      checks: [reeval(), c('Transport zur Abklärung bzw. Weiterbetreuung angeboten'), handover('Auslöser, Befunde, Verlauf an der Kapnografie')],
      next: [toEnd, { kind: 'manual', to: 'p4', label: 'SpO₂ fällt beim Transport', saver: 'scenario' }],
    },
    {
      id: 'p4', name: 'Verdacht Lungenembolie', durS: 90,
      p: { rhythm: 'ST', hr: 132, pulse: true, sys: 112, dia: 72, spo2: 89, rr: 26, etco2: 28, perfusionIndex: 1.8, muscleArtifact: 0 },
      note: 'Szenario-Saver: SpO₂ fällt trotz ruhiger Atmung. Pille, Langstreckenflug vor drei Tagen, linke Wade geschwollen und druckschmerzhaft.',
      checks: [c('Warnzeichen erkannt: SpO₂-Abfall trotz Beruhigung'), o2(), c('12-Kanal-EKG abgeleitet und übermittelt', 'rekg'), naCall('Verdacht Lungenembolie'), c('Oberkörper hoch, nicht gehen lassen')],
      next: [{ kind: 'manual', to: 'p3', label: 'Transport mit Voranmeldung' }],
    },
  ],
};

/** k-psy-04: akute Belastungsreaktion – Basisbeurteilung und psychische Erste Hilfe; nach 6 min Kollaps, Szenario-Saver Brustschmerz */
const K_PSY_04: Scenario = {
  v: 1, id: 'k-psy-04', name: 'Nachricht vom Verlust', difficulty: 'mittel', category: 'Psychiatrisch und psychosozial', builtin: true, sensorsOff: true,
  briefing: 'Mann nach Todesnachricht kollabiert, inzwischen wach.',
  dispatch: { code: 'B3', keyword: 'Mann nach Todesnachricht kollabiert, inzwischen wach', location: 'Einfamilienhaus – Kapellenweg 6, Seeham', patient: 'männlich, 58 Jahre', units: 'RTW' },
  info: 'Akute Belastungsreaktion nach der Nachricht vom plötzlichen Tod der Schwester (Hypertonie, Perindopril). Medizinische Basisbeurteilung plus psychische Erste Hilfe, Schweigen aushalten, KIT mit Einverständnis, keine „Beruhigungsspritze“. Nach 6 min vasovagaler Kollaps beim Aufstehen – flach lagern, Beine hoch. Szenario-Saver: Brustschmerz mit Atemnot (Stress-Kardiomyopathie bzw. ACS möglich) – 12-Kanal-EKG, ASS 250 mg (NFS), Notarzt.',
  goals: ['Medizinische Basisbeurteilung trotz offensichtlich psychischer Ursache', 'Psychische Erste Hilfe: da sein, zuhören, Schweigen aushalten, Angehörige einbinden', 'KIT mit Einverständnis, keine Medikamente zur Beruhigung', 'Kollaps und Brustschmerz körperlich abgeklärt'],
  goalsCrm: ['Ressourcen KIT/KI/Angehörige angemessen einbeziehen', 'Kommunikation mit Dritten', 'Aufgabenverteilung'],
  script: scriptOf(
    'Hinweis durch Angehörige bzw. Leitstelle: Mann erhielt Nachricht vom plötzlichen Tod seiner Schwester, Familie anwesend.',
    'Der Mann greift sich an die Brust: „Es drückt so, ich krieg keine Luft.“ (Instruktor löst „Brustschmerz“ aus). Vorher: Ein Angehöriger fordert eine sofortige Beruhigungsspritze.',
    {
      plenum: 'Akute Belastungsreaktion. Beobachten: Basisbeurteilung, psychische Erste Hilfe, Umgang mit lauten Angehörigen, Erkennen körperlicher Folgen der Belastung.',
      roleplay: 'Sagt: „Das kann nicht wahr sein.“ Zeigt: wach, stark erschüttert, weint und zittert, keine akute Schmerzangabe. Antwortet geordnet nur bei ruhiger Ansprache.',
      codeword: '„Spritze“: ein Angehöriger fordert ein Beruhigungsmittel.',
      patient: 'Mann erhielt Nachricht vom plötzlichen Tod seiner Schwester, Familie anwesend. Vorerkrankungen: Arterielle Hypertonie, keine bekannte Herzerkrankung. Medikation: Perindopril 5 mg morgens. Allergien: Keine bekannten Allergien.',
      props: 'Wohnzimmer, Telefon, Foto der Schwester, Taschentücher, Wasserglas.',
      crew: '1 Figurant (Patient), 2 Figuranten (Angehörige)',
    }),
  phases: [
    {
      id: 'p1', name: 'Erschüttert', durS: 0, reset: true,
      p: { rhythm: 'ST', hr: 112, pulse: true, sys: 142, dia: 84, spo2: 98, rr: 21, etco2: 36, perfusionIndex: 3.0, temp1: 36.5 },
      note: 'Sitzt am Sofa, weint und zittert: „Das kann nicht wahr sein.“ GCS 15 · BZ 108 mg/dl · keine Schmerzen.',
      checks: [
        c('Ruhige Umgebung, Rückzugsweg frei, Eigenschutz'), abcde(), ...vitals(), c('Psychische Erste Hilfe, Schweigen ausgehalten'),
        c('Angehörige mit Aufgaben eingebunden'), c('KIT mit Einverständnis angefordert'), c('Keine Beruhigungsmittel, Wunsch nach Spritze ruhig abgelehnt'),
      ],
      next: [{ kind: 'manual', to: 'p3', label: 'Stabil, KIT übernimmt' }, { kind: 'time', s: 360, to: 'p2' }, { kind: 'manual', to: 'p4', label: 'Brustschmerz', saver: 'scenario' }],
    },
    {
      id: 'p2', name: 'Kollaps beim Aufstehen', durS: 15,
      p: { rhythm: 'SB', hr: 46, pulse: true, sys: 84, dia: 50, spo2: 97, rr: 16, etco2: 34, perfusionIndex: 1.2 },
      note: 'Nach 6 min: steht auf, wird blass und sackt zusammen, nach Sekunden wieder wach. GCS 14 · BZ 104 mg/dl. Keine Verletzung beim Sturz.',
      checks: [c('Flach lagern, Beine hoch'), c('Kollaps körperlich abgeklärt'), c('12-Kanal-EKG abgeleitet und übermittelt', 'rekg'), c('Sturzverletzungen gesucht')],
      next: [{ kind: 'manual', to: 'p3', label: 'Erholt' }, { kind: 'time', s: 120, to: 'p3' }, { kind: 'manual', to: 'p4', label: 'Brustschmerz', saver: 'scenario' }],
    },
    {
      id: 'p3', name: 'Stabil · Übergabe', durS: 90,
      p: { rhythm: 'SR', hr: 88, pulse: true, sys: 134, dia: 80, spo2: 98, rr: 16, etco2: 37, perfusionIndex: 3.0 },
      note: 'Ruhiger, Familie bei ihm. Transport zur Abklärung angeboten bzw. Übergabe an das KIT.',
      checks: [reeval(), c('Transport angeboten, Entscheidung dokumentiert'), handover('Ereignis, Befunde, Kollaps, Betreuung')],
      next: [toEnd],
    },
    {
      id: 'p4', name: 'Brustschmerz', durS: 60,
      p: { rhythm: 'ST', hr: 118, pulse: true, sys: 156, dia: 94, spo2: 95, rr: 24, etco2: 33, perfusionIndex: 2.2, pvcPerMin: 4 },
      note: 'Szenario-Saver: drückender Brustschmerz 7/10 mit Ausstrahlung in den linken Arm, Atemnot, kaltschweißig. Keine Blutungsneigung, keine Allergie.',
      checks: [
        c('Brustschmerz ernst genommen, Oberkörper hoch'), c('12-Kanal-EKG abgeleitet und übermittelt', 'rekg'), naCall('Brustschmerz'),
        // AML I S. 9: ASS 250 mg p.o. ab 18 Jahren bei Verdacht auf ACS
        k('NFS', 'ASS 250 mg p.o. (AML I) – Kontraindikationen geprüft'),
      ],
      next: [{ kind: 'manual', to: 'p3', label: 'Transport mit Voranmeldung' }],
    },
  ],
};

/** k-inf-01: Urosepsis – Sepsiszeichen, Volumen (NKV); ohne Transport septischer Schock, Szenario-Saver Bewusstseinsverlust */
const K_INF_01: Scenario = {
  v: 1, id: 'k-inf-01', name: 'Fieber und kalte Hände', difficulty: 'schwer', category: 'Infektiologisch', builtin: true, sensorsOff: true, crew: ['NFS'],
  briefing: 'Alte Frau fiebrig, schwach und zunehmend verwirrt.',
  dispatch: { code: 'B1', keyword: 'Alte Frau fiebrig, schwach und zunehmend verwirrt', location: 'Betreutes Wohnen – Dorfstraße 7, Köstendorf', patient: 'weiblich, 76 Jahre', units: 'RTW' },
  info: 'Urosepsis bei einer 76-Jährigen (Diabetes, wiederholte Harnwegsinfekte), Fieber 39,3 °C, verwirrt, AF 28, RR 92/58, trinkt seit zwei Tagen kaum (trockene Schleimhäute). Sepsiszeichen erkennen, Sauerstoff, Notarzt, Klinik mit Sepsis-Verdacht voranmelden; Volumen 500 ml i.v. bei Exsikkose (NKV, AML II Hypovolämie, Lungenödem ausgeschlossen). Ohne rasche Versorgung nach 5 min septischer Schock. Szenario-Saver: Bewusstseinsverlust mit Hypotonie.',
  goals: ['Infektion plus Organfunktionsstörung (Bewusstsein, AF, RR) als Sepsis erkannt', 'Temperatur, BZ, Sauerstoff bis SpO₂ > 94 %', 'Volumen bei Exsikkose (NKV), Lunge vorher auskultiert', 'Klinik mit Sepsis-Verdacht vorangemeldet, nicht auf den Hausarzt warten'],
  goalsCrm: ['Rasch und klar kommunizieren, welche Ressourcen nötig sind', 'Lagebewusstsein', 'Aufgabenverteilung'],
  script: scriptOf(
    'Hinweis durch Angehörige bzw. Leitstelle: Seit drei Tagen Brennen beim Wasserlassen, heute kaum Harn, Enkel ruft an.',
    'Die Patientin reagiert kaum noch, Blutdruck 70/40 mmHg (Instruktor löst „Bewusstlos“ aus). Vorher: Der Enkel will auf den Hausarzt warten.',
    {
      plenum: 'Urosepsis. Beobachten: Wird die Sepsis aus Infekt plus Organfunktionsstörung erkannt? Zeitkritischer Transport, Voranmeldung, Volumen nach Kompetenz.',
      roleplay: 'Sagt: „Ich friere ... wo bin ich?“ Zeigt: kalte Extremitäten, Rekap &gt;3 s, suprapubischer Druckschmerz, Verwirrtheit. Antwortet geordnet nur bei ruhiger Ansprache.',
      codeword: '„Hausarzt“: der Enkel will auf den Hausarzt warten.',
      patient: 'Seit drei Tagen Brennen beim Wasserlassen, heute kaum Harn, Enkel ruft an. Vorerkrankungen: Diabetes Typ 2, wiederholte Harnwegsinfekte, Hypertonie. Medikation: Metformin 500 mg morgens und abends; Amlodipin 5 mg morgens. Allergien: Keine bekannten Allergien.',
      props: 'Schlafzimmer, Medikamentenbox (Metformin, Amlodipin), Harnflasche mit trübem Urin, Wolldecken.',
      crew: '1 Figurantin (Patientin), 1 Figurant (Enkel)',
    }),
  phases: [
    {
      id: 'p1', name: 'Fieber und Verwirrtheit', durS: 0, reset: true,
      p: { rhythm: 'ST', hr: 124, pulse: true, sys: 92, dia: 58, spo2: 93, rr: 28, etco2: 30, perfusionIndex: 0.8, temp1: 39.3 },
      note: 'Liegt im Bett, friert: „Wo bin ich?“ GCS 14 · BZ 194 mg/dl · Temperatur 39,3 °C. Kalte Extremitäten, Rekap > 3 s, trockene Schleimhäute, suprapubischer Druckschmerz. Lunge frei.',
      checks: [
        abcde('kritisch eingestuft'), c('Lagerung mit erhöhtem Oberkörper, flach bei Schockzeichen'), o2('Sauerstoff bis SpO₂ > 94 %'), ...vitals(), c('Blutzucker gemessen'), c('Temperatur gemessen', 'temp'),
        c('Sepsiszeichen erkannt (AF, Bewusstsein, RR)'), c('Klinik mit Sepsis-Verdacht voranmelden'), naCall('Verdacht Sepsis'), pvk(),
        k('NKV', 'Isotone Elektrolytlösung 500 ml i.v. (AML II Hypovolämie bei Exsikkose, Lungenödem ausgeschlossen)'),
      ],
      next: [{ kind: 'manual', to: 'p3', label: 'Rasch versorgt, Transport' }, { kind: 'time', s: 300, to: 'p2' }],
    },
    {
      id: 'p2', name: 'Septischer Schock', durS: 90,
      p: { rhythm: 'ST', hr: 136, pulse: true, sys: 78, dia: 44, spo2: 90, rr: 32, etco2: 26, perfusionIndex: 0.4, temp1: 39.6 },
      note: 'Nach 5 min: schläfrig, marmorierte Haut, Radialispuls schwach. GCS 12.',
      checks: [c('Re-Evaluation: Schock erkannt'), c('Flach lagern, Wärmeerhalt trotz Fieber'), naCall('Lagemeldung'), k('NKV', 'Isotone Elektrolytlösung 500 ml i.v. (AML II), ohne Besserung einmal wiederholt')],
      next: [{ kind: 'manual', to: 'p3', label: 'Transport' }, { kind: 'manual', to: 'p4', label: 'Bewusstlos', saver: 'scenario' }],
    },
    {
      id: 'p3', name: 'Transport', durS: 120,
      p: { rhythm: 'ST', hr: 116, pulse: true, sys: 98, dia: 60, spo2: 95, rr: 24, etco2: 31, perfusionIndex: 0.9, temp1: 39.1 },
      note: 'Etwas wacher, Blutdruck stabiler. GCS 14.',
      checks: [reeval(), handover('Infektquelle, Sepsiszeichen, Volumen, Zeitpunkt der Symptome')],
      next: [toEnd, { kind: 'manual', to: 'p4', label: 'Bewusstlos beim Transport', saver: 'scenario' }],
    },
    {
      id: 'p4', name: 'Bewusstseinsverlust', durS: 60,
      p: { rhythm: 'ST', hr: 142, pulse: true, sys: 70, dia: 40, spo2: 88, rr: 34, etco2: 24, perfusionIndex: 0.3 },
      note: 'Szenario-Saver: reagiert nur auf Schmerz, Atemweg noch frei. GCS 8 · BZ 186 mg/dl.',
      checks: [c('Bewusstseinsverlust erkannt, Atemweg gesichert (Seitenlage bzw. Esmarch)'), o2('Sauerstoff 15 l/min'), naCall('Lagemeldung'), c('Reanimationsbereitschaft')],
      next: [{ kind: 'manual', to: 'p3', label: 'Notarzt übernimmt, Transport' }],
    },
  ],
};

/** k-inf-02: Pneumonie bei COPD – Ateminsuffizienz, Sauerstoff mit COPD-Ziel, Hygiene; ohne O₂ Erschöpfung, Szenario-Saver Sturz beim Toilettengang */
const K_INF_02: Scenario = {
  v: 1, id: 'k-inf-02', name: 'Husten mit Sauerstoffabfall', difficulty: 'mittel', category: 'Infektiologisch', builtin: true, sensorsOff: true, crew: ['NFS'],
  briefing: 'Fieber, Husten und Luftnot seit zwei Tagen.',
  dispatch: { code: 'B1', keyword: 'Fieber, Husten und Luftnot seit zwei Tagen', location: 'Wohnhaus – Kirchenstraße 20, Mattsee', patient: 'männlich, 65 Jahre', units: 'RTW' },
  info: 'Schwere Pneumonie bei leichter COPD (65 Jahre), Fieber 39 °C, SpO₂ 89 %, AF 30. Infektionsschutz (FFP2), Oberkörper hoch, Sauerstoff mit Ziel SpO₂ > 90 % (COPD, RK-Checkliste) unter Kapnografie, Auskultation, Notarzt. Ohne Sauerstoff nach 5 min Erschöpfung. Szenario-Saver: Der Patient geht trotz Warnung zur Toilette und kollabiert mit Hypoxie – assistierte Beatmung (NFS).',
  goals: ['Ateminsuffizienz und Sepsiszeichen erkannt', 'Sauerstoff mit Ziel SpO₂ > 90 % (COPD), Kapnografie als Verlaufskontrolle', 'Infektionsschutz für Team und Partner', 'Keine körperliche Anstrengung, Patient getragen'],
  goalsCrm: ['Reevaluation nach jeder Positionsänderung', 'Lagebewusstsein', 'Aufgabenverteilung'],
  script: scriptOf(
    'Hinweis durch Angehörige bzw. Leitstelle: Hat Schüttelfrost, trinkt wenig und ist auf dem Weg zur Toilette beinahe gestürzt.',
    'Der Patient steht auf, geht zur Toilette und sackt dort zusammen, SpO₂ 78 % (Instruktor löst „Kollaps“ aus). Vorher: Er besteht auf dem Gang zur Toilette.',
    {
      plenum: 'Pneumonie mit Ateminsuffizienz bei COPD. Beobachten: Hygiene, Sauerstoffziel bei COPD, Kapnografie, Verhindern von Anstrengung, Nachforderung.',
      roleplay: 'Sagt: „Beim Atmen tut mir die Brust weh.“ Zeigt: einseitige feuchte Rasselgeräusche, produktiver Husten, febriler Eindruck. Antwortet geordnet nur bei ruhiger Ansprache.',
      codeword: '„Toilette“: der Patient will allein aufs WC gehen.',
      patient: 'Hat Schüttelfrost, trinkt wenig und ist auf dem Weg zur Toilette beinahe gestürzt. Vorerkrankungen: COPD leichter Ausprägung, Hypertonie. Medikation: Tiotropium 18 µg täglich; Lisinopril 10 mg morgens. Allergien: Keine bekannten Allergien.',
      props: 'Sehr warme Wohnung, Taschentücher, Tiotropium-Inhalator, Fieberthermometer, FFP2-Masken.',
      crew: '1 Figurant (Patient), 1 Figurantin (Partnerin, erkältet)',
    }),
  phases: [
    {
      id: 'p1', name: 'Atemnot mit Fieber', durS: 0, reset: true,
      p: { rhythm: 'ST', hr: 126, pulse: true, sys: 112, dia: 68, spo2: 89, rr: 30, etco2: 36, co2Obstruction: true, perfusionIndex: 1.6, temp1: 39.0 },
      note: 'Sitzt am Sessel, Schüttelfrost, produktiver Husten. GCS 15 · BZ 135 mg/dl · atemabhängiger Brustschmerz 5/10 rechts. Rechts basal feuchte Rasselgeräusche.',
      checks: [
        c('Infektionsschutz (FFP2, Handschuhe)'), abcde('kritisch eingestuft'), c('Lagerung mit erhöhtem Oberkörper, beengende Kleidung öffnen, keine körperliche Anstrengung'),
        o2('Sauerstoff, Ziel SpO₂ > 90 % (COPD)'), ...vitals(), c('Kapnografie angeschlossen', 'co2'), c('Temperatur gemessen', 'temp'), c('Auskultation dokumentiert'), naCall('Ateminsuffizienz'),
      ],
      next: [{ kind: 'event', ev: 'O2', to: 'p3' }, { kind: 'manual', to: 'p3', label: 'Sauerstoff wirkt' }, { kind: 'time', s: 300, to: 'p2' }],
    },
    {
      id: 'p2', name: 'Erschöpfung', durS: 90,
      p: { rhythm: 'ST', hr: 138, pulse: true, sys: 104, dia: 62, spo2: 84, rr: 34, etco2: 42, co2Obstruction: true, perfusionIndex: 1.0 },
      note: 'Ohne Sauerstoff: spricht nur noch Worte, Atemhilfsmuskulatur, zunehmend müde. GCS 14.',
      checks: [c('Re-Evaluation: Erschöpfung droht'), o2('Sauerstoff, Ziel SpO₂ > 90 % (COPD)'), naCall('Lagemeldung'), c('Beatmungsbeutel vorbereitet')],
      next: [{ kind: 'event', ev: 'O2', to: 'p3' }, { kind: 'manual', to: 'p3', label: 'Sauerstoff wirkt' }, { kind: 'manual', to: 'p4', label: 'Kollaps', saver: 'scenario' }],
    },
    {
      id: 'p3', name: 'Unter Sauerstoff · Transport', durS: 120,
      p: { rhythm: 'ST', hr: 114, pulse: true, sys: 116, dia: 70, spo2: 92, rr: 24, etco2: 38, co2Obstruction: true, perfusionIndex: 1.6 },
      note: 'Atmet leichter, spricht Sätze. Mit dem Tragsessel zum Fahrzeug.',
      checks: [reeval(), c('Getragen, keine Anstrengung'), handover('Beginn, Fieber, Auskultation, Sauerstoff und Zielwert')],
      next: [toEnd, { kind: 'manual', to: 'p4', label: 'Kollaps', saver: 'scenario' }],
    },
    {
      id: 'p4', name: 'Kollaps mit Hypoxie', durS: 30,
      p: { rhythm: 'ST', hr: 142, pulse: true, sys: 96, dia: 56, spo2: 78, rr: 10, etco2: 52, co2Obstruction: true, perfusionIndex: 0.8 },
      note: 'Szenario-Saver: am WC zusammengesackt, Atmung flach und langsam, zyanotisch. GCS 10.',
      checks: [c('Kollaps erkannt, aus dem WC gerettet, flach bzw. Oberkörper hoch'), k('NFS', 'Assistierte Beatmung mit Beutel und Maske, O₂'), naCall('Lagemeldung'), c('Reanimationsbereitschaft')],
      next: [{ kind: 'manual', to: 'p3', label: 'Atmung ausreichend' }],
    },
  ],
};

/** k-inf-03: febrile Neutropenie – Hochrisiko trotz stabiler Werte; nach 6 min Sepsiszeichen, Szenario-Saver septischer Schock */
const K_INF_03: Scenario = {
  v: 1, id: 'k-inf-03', name: 'Fieber nach Chemotherapie', difficulty: 'mittel', category: 'Infektiologisch', builtin: true, sensorsOff: true,
  briefing: 'Krebspatientin hat Fieber, wirkt noch recht fit.',
  dispatch: { code: 'B1', keyword: 'Krebspatientin hat Fieber, wirkt noch recht fit', location: 'Ferienhaus – Panoramaweg 3, Obertrum', patient: 'weiblich, 55 Jahre', units: 'RTW' },
  info: 'Fieber 38,7 °C acht Tage nach einer Chemotherapie (Brustkrebs, Port). Zunächst kreislaufstabil – trotzdem Hochrisikopatientin: nicht abwarten, rasch in die Klinik (laut Entlassungsbrief), Hygiene, Mund-Nasen-Schutz für die Patientin, Port nicht anfassen. Nach 6 min Sepsiszeichen (Tachykardie, AF 26, Blutdruckabfall). Szenario-Saver: septischer Schock mit Verwirrtheit – Schocklage, Sauerstoff, Notarzt; kein Venenzugang über den Port.',
  goals: ['Fieber nach Chemotherapie als Notfall erkannt, auch bei stabilen Werten', 'Datum der letzten Chemotherapie und Entlassungsbrief erfragt', 'Hygiene, Mund-Nasen-Schutz, Port nicht manipuliert', 'Verschlechterung erkannt, Klinik mit Onkologie vorangemeldet'],
  goalsCrm: ['Risikoinformation beim Transporthandover priorisieren', 'Lagebewusstsein', 'Aufgabenverteilung'],
  script: scriptOf(
    'Hinweis durch Angehörige bzw. Leitstelle: Patientin weiß aus dem Entlassungsbrief, bei Fieber sofort ins Krankenhaus zu müssen.',
    'Die Patientin wird verwirrt, Blutdruck 78/46 mmHg (Instruktor löst „Schock“ aus). Vorher: Der Begleiter will erst morgen die onkologische Ambulanz anrufen.',
    {
      plenum: 'Febrile Neutropenie. Beobachten: Wird die Hochrisikokonstellation trotz unauffälliger Werte erkannt? Hygiene, Entlassungsbrief, Zeitdruck trotz schwieriger Zufahrt, Verlaufskontrolle.',
      roleplay: 'Sagt: „Mir ist kalt, aber sonst geht es noch.“ Zeigt: schüttelfrost, Portstelle unauffällig, zunächst kreislaufstabil. Antwortet geordnet nur bei ruhiger Ansprache.',
      codeword: '„Morgen“: der Begleiter will bis morgen warten.',
      patient: 'Patientin weiß aus dem Entlassungsbrief, bei Fieber sofort ins Krankenhaus zu müssen. Vorerkrankungen: Brustkrebs, adjuvante Chemotherapie vor acht Tagen, Portimplantation. Medikation: Ondansetron 8 mg bei Bedarf; Filgrastim gemäß onkologischem Plan. Allergien: Keine bekannten Allergien.',
      props: 'Ferienhaus, Entlassungsbrief mit Fieberhinweis, Port-Moulage, Wolldecke, Schneeketten-Hinweis für die Zufahrt.',
      crew: '1 Figurantin (Patientin), 1 Figurant (Begleiter)',
    }),
  phases: [
    {
      id: 'p1', name: 'Fieber, noch stabil', durS: 0, reset: true,
      p: { rhythm: 'ST', hr: 108, pulse: true, sys: 114, dia: 72, spo2: 97, rr: 20, etco2: 36, perfusionIndex: 2.2, temp1: 38.7 },
      note: 'Sitzt in Decken, Schüttelfrost: „Mir ist kalt, aber sonst geht es noch.“ GCS 15 · BZ 112 mg/dl · Temperatur 38,7 °C. Portstelle reizlos, Lunge frei.',
      checks: [
        c('Hygiene, Mund-Nasen-Schutz für die Patientin'), abcde(), ...vitals(), c('Temperatur gemessen', 'temp'),
        c('Datum der letzten Chemotherapie erfragt, Entlassungsbrief gelesen'), c('Port nicht manipuliert'), c('Rasch ins Krankenhaus, nicht abwarten'),
      ],
      next: [{ kind: 'manual', to: 'p3', label: 'Transport' }, { kind: 'time', s: 360, to: 'p2' }],
    },
    {
      id: 'p2', name: 'Sepsiszeichen', durS: 90,
      p: { rhythm: 'ST', hr: 124, pulse: true, sys: 96, dia: 58, spo2: 95, rr: 26, etco2: 31, perfusionIndex: 1.2, temp1: 39.2 },
      note: 'Nach 6 min: blasser, schneller Atem, Hände kalt. GCS 15 · Rekap 3 s.',
      checks: [c('Re-Evaluation: Sepsiszeichen erkannt'), o2('Sauerstoff bis SpO₂ > 94 %'), c('Klinik mit Onkologie vorangemeldet'), naCall('Sepsisverdacht nach Chemotherapie')],
      next: [{ kind: 'manual', to: 'p3', label: 'Transport' }, { kind: 'manual', to: 'p4', label: 'Schock', saver: 'scenario' }],
    },
    {
      id: 'p3', name: 'Transport', durS: 120,
      p: { rhythm: 'ST', hr: 110, pulse: true, sys: 110, dia: 68, spo2: 97, rr: 20, etco2: 35, perfusionIndex: 2.0, temp1: 38.8 },
      note: 'Im Fahrzeug, zugedeckt, Entlassungsbrief mit dabei.',
      checks: [reeval(), handover('Chemotherapie mit Datum, Fieber seit, Verlauf, Port')],
      next: [toEnd, { kind: 'manual', to: 'p4', label: 'Schock beim Transport', saver: 'scenario' }],
    },
    {
      id: 'p4', name: 'Septischer Schock', durS: 60,
      p: { rhythm: 'ST', hr: 138, pulse: true, sys: 78, dia: 46, spo2: 93, rr: 30, etco2: 26, perfusionIndex: 0.4, temp1: 39.4 },
      note: 'Szenario-Saver: verwirrt, marmorierte Haut, Radialispuls schwach. GCS 13.',
      checks: [c('Schock erkannt, flach lagern, Wärmeerhalt'), o2('Sauerstoff 15 l/min'), naCall('Lagemeldung'), c('Kein Zugang über den Port')],
      next: [{ kind: 'manual', to: 'p3', label: 'Notarzt übernimmt, Transport' }],
    },
  ],
};

/** k-inf-04: Meningokokken-Meningitis – Petechien, Infektionsschutz; nach 5 min Waterhouse-Friderichsen-Bild, Szenario-Saver Krampfanfall */
const K_INF_04: Scenario = {
  v: 1, id: 'k-inf-04', name: 'Fieber mit Nackensteifigkeit', difficulty: 'schwer', category: 'Infektiologisch', builtin: true, sensorsOff: true, crew: ['NFS'],
  briefing: 'Jugendlicher fiebrig, starker Kopfweh, Lichtempfindlichkeit.',
  dispatch: { code: 'B1', keyword: 'Jugendlicher fiebrig, starker Kopfweh, Lichtempfindlichkeit', location: 'Jugendwohngemeinschaft – Lindenstraße 5, Schleedorf', patient: 'männlich, 19 Jahre', units: 'RTW' },
  info: 'Bakterielle Meningitis bei einem 19-Jährigen mit Nackensteife, Lichtscheu und neuen Petechien, rasche Verschlechterung in fünf Stunden. Infektionsschutz (FFP2), Petechien suchen (Glastest), Notarzt, Klinik voranmelden, Kontaktpersonen erfassen. Nach 5 min septischer Schock mit sich ausbreitenden Petechien. Szenario-Saver: Krampfanfall – Diazepam 10 mg rektal oder Midazolam 10 mg bukkal (NFS, AML I) bzw. Midazolam 2 mg i.v. (NKV, AML II).',
  goals: ['Meningitis-Zeichen und Petechien erkannt (Glastest)', 'Infektionsschutz für das Team, Kontaktpersonen erfasst', 'Notarzt, zeitkritischer Transport, Klinik vorangemeldet', 'Krampfanfall: Benzodiazepin nach AML I bzw. II, keine doppelte Gabe'],
  goalsCrm: ['Risiko-Update bei neuen Befunden strukturiert abgeben', 'Lagebewusstsein', 'Aufgabenverteilung'],
  script: scriptOf(
    'Hinweis durch Angehörige bzw. Leitstelle: Mitbewohner bemerkt rasche Verschlechterung innerhalb von fünf Stunden.',
    'Der Patient krampft generalisiert (Instruktor löst „Krampfanfall“ aus). Vorher: Der Mitbewohner zeigt die neuen Petechien erst bei der Übergabe.',
    {
      plenum: 'Meningokokken-Meningitis. Beobachten: Erkennen der Petechien, Infektionsschutz, Zeitdruck, Voranmeldung, Kontaktpersonen, Anfallsbehandlung nach Kompetenz.',
      roleplay: 'Sagt: „Bitte das Licht aus, mein Kopf platzt.“ Zeigt: nackensteife, Lichtscheu, punktförmiger Hautausschlag neu am Unterschenkel. Antwortet geordnet nur bei ruhiger Ansprache.',
      codeword: '„Flecken“: der Mitbewohner zeigt die Flecken am Bein.',
      patient: 'Mitbewohner bemerkt rasche Verschlechterung innerhalb von fünf Stunden. Vorerkrankungen: Keine bekannten Vorerkrankungen; Impfstatus unvollständig dokumentiert. Medikation: Keine Dauermedikation. Allergien: Keine bekannten Allergien.',
      props: 'Verdunkeltes Zimmer, Petechien-Moulage am Unterschenkel, Trinkglas für den Glastest, FFP2-Masken.',
      crew: '1 Figurant (Patient), 1 Figurant (Mitbewohner)',
    }),
  phases: [
    {
      id: 'p1', name: 'Kopfschmerz, Nackensteife', durS: 0, reset: true,
      p: { rhythm: 'ST', hr: 120, pulse: true, sys: 118, dia: 70, spo2: 96, rr: 24, etco2: 33, perfusionIndex: 1.6, temp1: 39.5 },
      note: 'Liegt im dunklen Zimmer: „Bitte das Licht aus, mein Kopf platzt.“ GCS 15 · BZ 106 mg/dl · Kopfschmerz 9/10 · Temperatur 39,5 °C. Nackensteife, Lichtscheu, neue Petechien am Unterschenkel, Glastest positiv.',
      checks: [
        c('Infektionsschutz (FFP2)'), abcde('kritisch eingestuft'), c('Lagerung mit erhöhtem Oberkörper, abgedunkelt'), ...vitals(), c('Temperatur gemessen', 'temp'),
        c('Petechien und Nackensteifigkeit untersucht (Glastest)'), naCall('Verdacht Meningitis mit Petechien'), c('Klinik voranmelden'), pvk(),
      ],
      next: [{ kind: 'manual', to: 'p3', label: 'Rascher Transport' }, { kind: 'time', s: 300, to: 'p2' }],
    },
    {
      id: 'p2', name: 'Septischer Schock', durS: 90,
      p: { rhythm: 'ST', hr: 142, pulse: true, sys: 84, dia: 48, spo2: 93, rr: 30, etco2: 27, perfusionIndex: 0.4, temp1: 39.8 },
      note: 'Nach 5 min: Petechien breiten sich flächig aus, Haut marmoriert, schläfrig. GCS 13.',
      checks: [c('Re-Evaluation: Schock erkannt'), c('Flach lagern'), o2('Sauerstoff bis SpO₂ > 94 %'), naCall('Lagemeldung')],
      next: [{ kind: 'manual', to: 'p3', label: 'Transport' }, { kind: 'manual', to: 'p4', label: 'Krampfanfall', saver: 'scenario' }],
    },
    {
      id: 'p3', name: 'Transport', durS: 120,
      p: { rhythm: 'ST', hr: 124, pulse: true, sys: 108, dia: 64, spo2: 96, rr: 24, etco2: 32, perfusionIndex: 1.2, muscleArtifact: 0, motionArtifact: 0 },
      note: 'Unter Monitoring, abgedunkelt. Kontaktpersonen (Mitbewohner) notiert.',
      checks: [reeval(), c('Kontaktpersonen erfasst, Fahrzeug nach dem Einsatz desinfiziert'), handover('Beginn, Petechien, Verlauf, Kontaktpersonen')],
      next: [toEnd, { kind: 'manual', to: 'p4', label: 'Krampfanfall beim Transport', saver: 'scenario' }],
    },
    {
      id: 'p4', name: 'Krampfanfall', durS: 15,
      p: { rhythm: 'ST', hr: 150, pulse: true, sys: 96, dia: 56, spo2: 86, rr: 12, etco2: 44, perfusionIndex: 0.6, muscleArtifact: 0.9, motionArtifact: 0.6 },
      note: 'Szenario-Saver: generalisierter Anfall, hält an. EKG und SpO₂ voller Artefakte.',
      checks: [
        c('Vor Verletzungen geschützt, Anfallsdauer gemessen'), o2(),
        // AML I S. 12: Diazepam 10 mg rektal 3.–65. vLJ bzw. Midazolam 10 mg bukkal ab 10. vLJ; AML II S. 21: Midazolam 2 mg i.v. ab 14. vLJ
        { ...k('NFS', 'Diazepam 10 mg rektal oder Midazolam 10 mg bukkal (AML I) – keine Wiederholung', 'event', 'Sedierung'), bis: 'NKA' },
        k('NKV', 'Midazolam 2 mg i.v. (AML II), nach 5 min einmal wiederholbar', 'event', 'Sedierung'),
      ],
      next: [{ kind: 'event', ev: 'Sedierung', to: 'p3' }, { kind: 'manual', to: 'p3', label: 'Anfall endet' }],
    },
  ],
};

/** k-umw-01: Beinahe-Ertrinken – Hypoxie ernst nehmen, 15 l/min O₂, Wärmeerhalt; ohne O₂ Lungenödem, Szenario-Saver Atemstillstand */
const K_UMW_01: Scenario = {
  v: 1, id: 'k-umw-01', name: 'Aus dem See gerettet', difficulty: 'mittel', category: 'Umwelt, Wasser und Freizeit', builtin: true, sensorsOff: true, crew: ['NFS'],
  briefing: 'Jugendlicher aus Wasser geborgen, hustet und ist schläfrig.',
  dispatch: { code: 'B1', keyword: 'Jugendlicher aus Wasser geborgen, hustet und ist schläfrig', location: 'Seeufer beim Strandbad – Strandbadweg, Mattsee', patient: 'männlich, 17 Jahre', units: 'RTW' },
  info: 'Beinahe-Ertrinken eines 17-Jährigen nach Sprung vom Steg (kurz unter Wasser, keine Reanimation): Husten, feuchte Rasselgeräusche, SpO₂ 90 %, Temperatur 35,8 °C. RK-Checkliste Ertrinkungsunfall: vorsichtige Bergung, HWS-Immobilisation nach Sprung ins Wasser, Temperatur messen, bei Aspiration 15 l/min Sauerstoff, auch bei Besserung ins Krankenhaus. Ohne Sauerstoff nach 5 min zunehmendes Lungenödem. Szenario-Saver: Atemstillstand mit Bradykardie – Atemweg, assistierte Beatmung (NFS), Reanimationsbereitschaft.',
  goals: ['Fortbestehende Atembeeinträchtigung nach Submersion ernst genommen', '15 l/min Sauerstoff, Temperatur gemessen, Wärmeerhalt', 'HWS-Immobilisation nach Sprung ins Wasser', 'Transport ins Krankenhaus auch bei Besserung (sekundäres Lungenödem)'],
  goalsCrm: ['Zeugenbefragung und Voranmeldung strukturiert', 'Lagebewusstsein', 'Aufgabenverteilung'],
  script: scriptOf(
    'Hinweis durch Angehörige bzw. Leitstelle: War nach Sprung von Steg kurz unter Wasser, Rettung durch Freund, keine Reanimation.',
    'Der Patient wird schlaff, hört fast auf zu atmen, die Herzfrequenz fällt (Instruktor löst „Atemstillstand“ aus). Vorher: Die Gruppe will ihn in die Sonne setzen und später heimbringen.',
    {
      plenum: 'Beinahe-Ertrinken. Beobachten: Eigenschutz am Ufer, Bergung mit HWS-Schutz, Sauerstoff, Wärmeerhalt, Transportentscheidung trotz Besserung.',
      roleplay: 'Sagt: „Ich kriege nicht genug Luft.“ Zeigt: husten, feuchte Atemgeräusche, nasse kalte Kleidung, leichte Bewusstseinsminderung. Antwortet geordnet nur bei ruhiger Ansprache.',
      codeword: '„Sonne“: die Freunde wollen ihn in die Sonne setzen.',
      patient: 'War nach Sprung von Steg kurz unter Wasser, Rettung durch Freund, keine Reanimation. Vorerkrankungen: Gesund, guter Schwimmer, keine Medikamente. Medikation: Keine Dauermedikation. Allergien: Keine bekannten Allergien.',
      props: 'Steg bzw. Ufer, nasse Kleidung, Handtücher, Rettungsdecke, Schaufeltrage, Reservoirmaske.',
      crew: '1 Figurant (Patient), 2 Figuranten (Freunde)',
    }),
  phases: [
    {
      id: 'p1', name: 'Husten und Hypoxie', durS: 0, reset: true,
      p: { rhythm: 'ST', hr: 122, pulse: true, sys: 126, dia: 78, spo2: 90, rr: 30, etco2: 30, perfusionIndex: 1.2, temp1: 35.8 },
      note: 'Sitzt nass am Ufer, hustet: „Ich kriege nicht genug Luft.“ GCS 14 · BZ 108 mg/dl · Temperatur 35,8 °C. Beidseits feuchte Rasselgeräusche, zittert. Keine äußeren Verletzungen, Nacken nicht schmerzhaft.',
      checks: [
        c('Eigenschutz an der Wasserlinie, vorsichtige Rettung'), abcde('kritisch eingestuft'), c('HWS-Immobilisation, falls Sprung ins Wasser'), o2('100 % Sauerstoff (Reservoirmaske, 15 l/min)'),
        ...vitals(), c('Temperatur gemessen', 'temp'), c('Nasse Kleidung entfernt, Wärmeerhalt'), c('Transport ins KH auch bei Besserung'), naCall('Ertrinkungsunfall mit Hypoxie'),
      ],
      next: [{ kind: 'event', ev: 'O2', to: 'p3' }, { kind: 'manual', to: 'p3', label: 'Sauerstoff wirkt' }, { kind: 'time', s: 300, to: 'p2' }],
    },
    {
      id: 'p2', name: 'Zunehmendes Lungenödem', durS: 90,
      p: { rhythm: 'ST', hr: 134, pulse: true, sys: 120, dia: 74, spo2: 84, rr: 34, etco2: 34, perfusionIndex: 0.9, temp1: 35.4 },
      note: 'Ohne Sauerstoff: schaumiges Sputum, Atemnot, verwirrt. GCS 13.',
      checks: [c('Re-Evaluation: Verschlechterung erkannt'), o2('100 % Sauerstoff (Reservoirmaske, 15 l/min)'), c('Oberkörper hoch, Wärmeerhalt'), naCall('Lagemeldung'), c('Beatmungsbeutel vorbereitet')],
      next: [{ kind: 'event', ev: 'O2', to: 'p3' }, { kind: 'manual', to: 'p3', label: 'Sauerstoff wirkt' }, { kind: 'manual', to: 'p4', label: 'Atemstillstand', saver: 'scenario' }],
    },
    {
      id: 'p3', name: 'Unter Sauerstoff · Transport', durS: 120,
      p: { rhythm: 'ST', hr: 108, pulse: true, sys: 124, dia: 76, spo2: 95, rr: 22, etco2: 34, perfusionIndex: 1.4, temp1: 36.0 },
      note: 'Atmet leichter, hustet noch, zugedeckt. GCS 15.',
      checks: [reeval(), handover('Submersionsdauer, Rettung, Befunde, Temperatur, Sauerstoff')],
      next: [toEnd, { kind: 'manual', to: 'p4', label: 'Atemstillstand beim Transport', saver: 'scenario' }],
    },
    {
      id: 'p4', name: 'Atemstillstand', durS: 20,
      p: { rhythm: 'SB', hr: 48, pulse: true, sys: 92, dia: 54, spo2: 74, rr: 3, etco2: 18, perfusionIndex: 0.6 },
      note: 'Szenario-Saver: schlaff, kaum Atembewegung, zyanotisch, Puls langsam tastbar. GCS 6.',
      checks: [c('Atemstillstand erkannt, Atemweg frei'), k('NFS', 'Assistierte Beatmung mit Beutel und Maske, O₂ 15 l/min'), c('Reanimationsbereitschaft, Pads bereit'), naCall('Lagemeldung')],
      next: [{ kind: 'manual', to: 'p3', label: 'Atmet wieder' }],
    },
  ],
};

/** k-umw-02: akzidentelle Hypothermie 32,7 °C – keine aktive Bewegung, Wärmeerhalt; Afterdrop bei grober Rettung, Szenario-Saver Kammerflimmern */
const K_UMW_02: Scenario = {
  v: 1, id: 'k-umw-02', name: 'Unterkühlt vom Spaziergang', difficulty: 'schwer', category: 'Umwelt, Wasser und Freizeit', builtin: true, sensorsOff: true, crew: ['NFS'],
  briefing: 'Spaziergängerin gestürzt, seit Stunden im Freien.',
  dispatch: { code: 'B1', keyword: 'Spaziergängerin gestürzt, seit Stunden im Freien', location: 'Waldweg Richtung Aussichtswarte, Seeham', patient: 'weiblich, 72 Jahre', units: 'RTW' },
  info: 'Hypothermie Grad 2 (32,7 °C) bei einer 72-Jährigen nach mindestens drei Stunden am Waldboden: Sinusbradykardie, verlangsamt. RK-Checkliste Unterkühlung Grad 2–4: keine aktive Bewegung, horizontale schonende Rettung, 100 % Sauerstoff, Wärmedecken bzw. Hibler-Packung, Transport in ein Schwerpunktkrankenhaus. Nach 6 min (bzw. bei grober Rettung) Afterdrop auf 31 °C mit Eintrübung. Szenario-Saver: Kammerflimmern bei der Umlagerung – AED, HLW, Reanimation fortsetzen, Transport ins Schwerpunkt-KH.',
  goals: ['Unterkühlung nach Grad eingeschätzt, Temperatur gemessen', 'Keine aktive Bewegung, horizontale schonende Rettung (Bergungstod)', 'Wärmeerhalt: nasse Kleidung, Wärmedecken, Hibler-Packung, 100 % Sauerstoff', 'Kammerflimmern: AED, HLW ohne Unterbrechung, Schwerpunktkrankenhaus'],
  goalsCrm: ['Transportweg mit ausreichender Manpower koordinieren', 'Lagebewusstsein', 'Aufgabenverteilung'],
  script: scriptOf(
    'Hinweis durch Angehörige bzw. Leitstelle: Seit mindestens drei Stunden am Boden, Mobiltelefonakku leer.',
    'Beim Umlagern auf die Trage bekommt die Patientin Kammerflimmern (Instruktor löst „Kammerflimmern“ aus). Vorher: Ein Wanderer will sie zum Aufwärmen laufen lassen.',
    {
      plenum: 'Akzidentelle Hypothermie. Beobachten: Einschätzung nach Grad, schonende Rettung ohne aktive Bewegung, Wärmeerhalt, Umgang mit dem Wanderer, Reanimation bei Unterkühlung.',
      roleplay: 'Sagt: „Mir ist so kalt, ich kann kaum reden.“ Zeigt: kalte blasse Haut, langsame Sprache, moderates Zittern, keine grobe Blutung. Antwortet geordnet nur bei ruhiger Ansprache.',
      codeword: '„Laufen“: der Wanderer zieht die Patientin hoch.',
      patient: 'Seit mindestens drei Stunden am Boden, Mobiltelefonakku leer. Vorerkrankungen: Hypothyreose, leichte Arthrose, alleinlebend. Medikation: Levothyroxin 75 µg morgens. Allergien: Keine bekannten Allergien.',
      props: 'Waldweg in der Dämmerung, Laub, Wärmedecken, Hibler-Packung, Vakuummatratze, Reanimationspuppe für den Saver.',
      crew: '1 Figurantin (Patientin, für den Saver Puppe), 1 Figurant (Wanderer)',
    }),
  phases: [
    {
      id: 'p1', name: 'Unterkühlt am Boden', durS: 0, reset: true,
      p: { rhythm: 'SB', hr: 54, pulse: true, sys: 104, dia: 64, spo2: 96, rr: 12, etco2: 38, perfusionIndex: 0.6, temp1: 32.7 },
      note: 'Liegt am Waldboden, spricht langsam: „Mir ist so kalt.“ GCS 14 · BZ 101 mg/dl · Temperatur 32,7 °C. Kalte, blasse Haut, mäßiges Zittern, Hüfte schmerzt leicht beim Liegen, keine Fehlstellung.',
      checks: [
        abcde('kritisch eingestuft'), c('Flach lagern, keine aktive Bewegung'), c('Temperatur gemessen', 'temp'), ...vitals(), c('Blutzucker gemessen'),
        o2('100 % Sauerstoff (Reservoirmaske, 15 l/min)'), c('Keine aktive Bewegung, horizontale schonende Rettung'), c('Wärmedecken, Hibler-Packung'), naCall('Hypothermie Grad 2'),
      ],
      next: [{ kind: 'manual', to: 'p3', label: 'Schonend gerettet, Transport' }, { kind: 'time', s: 360, to: 'p2' }, { kind: 'manual', to: 'p4', label: 'Kammerflimmern', saver: 'scenario' }],
    },
    {
      id: 'p2', name: 'Afterdrop', durS: 90,
      p: { rhythm: 'SB', hr: 42, pulse: true, sys: 88, dia: 52, spo2: 94, rr: 8, etco2: 40, perfusionIndex: 0.4, temp1: 31.0 },
      note: 'Nach 6 min bzw. nach grober Bewegung: Zittern hört auf, teilnahmslos, Muskeln steif. GCS 12 · Temperatur 31,0 °C.',
      checks: [c('Re-Evaluation: Afterdrop erkannt'), c('Jede Bewegung minimiert, Rumpf zuerst wärmen'), c('Pads geklebt (Reanimationsbereitschaft)', 'pads'), naCall('Lagemeldung')],
      next: [{ kind: 'manual', to: 'p3', label: 'Transport' }, { kind: 'manual', to: 'p4', label: 'Kammerflimmern', saver: 'scenario' }],
    },
    {
      id: 'p3', name: 'Transport', durS: 120,
      p: { rhythm: 'SB', hr: 52, pulse: true, sys: 102, dia: 62, spo2: 96, rr: 12, etco2: 38, perfusionIndex: 0.6, temp1: 32.4 },
      note: 'In der Vakuummatratze, Fahrzeug geheizt. GCS 14 bzw. 12.',
      checks: [reeval(), c('Transport in ein Schwerpunktkrankenhaus'), handover('Liegedauer, Temperaturverlauf, Rettung, Wärmeerhalt')],
      next: [toEnd],
    },
    {
      id: 'p4', name: 'Kammerflimmern', durS: 0,
      p: { ...VF, temp1: 30.2, perfusionIndex: 0 },
      note: 'Szenario-Saver: bei der Umlagerung bewusstlos, keine Atmung, kein Puls. Am Monitor Kammerflimmern. Temperatur 30,2 °C.',
      checks: [...vfChecks(), c('Reanimation bei Unterkühlung fortsetzen, Wärmeerhalt'), c('Transport unter Reanimation ins Schwerpunktkrankenhaus erwogen')],
      next: [{ kind: 'shock', to: 'p5' }, { kind: 'manual', to: 'p5', label: 'ROSC' }],
    },
    {
      id: 'p5', name: 'ROSC', durS: 0,
      p: { ...ROSC, rhythm: 'SB', hr: 48, sys: 86, dia: 50, spo2: 92, temp1: 30.2 },
      note: 'Puls tastbar, bradykard, bewusstlos. Weiter schonend, Wärmeerhalt.',
      checks: roscChecks([c('Wärmeerhalt fortgesetzt, keine aktive Bewegung')]),
      next: [toEnd],
    },
  ],
};

/** k-umw-03: Hitzschlag nach Training – aktive Kühlung zuerst; ohne Kühlung 41 °C mit Eintrübung, Szenario-Saver Krampfanfall */
const K_UMW_03: Scenario = {
  v: 1, id: 'k-umw-03', name: 'Kollaps in der Sommerhitze', difficulty: 'schwer', category: 'Umwelt, Wasser und Freizeit', builtin: true, sensorsOff: true, crew: ['NFS'],
  briefing: 'Läufer kollabiert, verwirrt bei großer Hitze.',
  dispatch: { code: 'B1', keyword: 'Läufer kollabiert, verwirrt bei großer Hitze', location: 'Sportplatz – Sportplatzweg 1, Obertrum', patient: 'männlich, 38 Jahre', units: 'RTW' },
  info: 'Hitzschlag eines 38-jährigen Läufers (Intervalltraining bei 33 °C, wenig getrunken): 40,5 °C, verwirrt, ST 146. RK-Arbeitshypothese Hitzschlag (Temp. > 40 °C, Bewusstseinsstörung, heiße Haut). Aus der Hitze, sofort aktiv kühlen (nasse Tücher, Luftzug, Kältepackungen), Notarzt; Volumen 500 ml i.v. bei Flüssigkeitsverlust durch Schwitzen (NKV, AML II Hypovolämie, Lungenödem ausgeschlossen). Ohne Kühlung nach 5 min 41,2 °C mit Eintrübung. Szenario-Saver: Krampfanfall – Benzodiazepin nach AML I bzw. II.',
  goals: ['Hitzenotfall als zeitkritisch erkannt (Temperatur, Bewusstsein)', 'Sofort aus der Hitze, aktiv gekühlt, Temperatur im Verlauf', 'Volumen bei Flüssigkeitsverlust (NKV), Notarzt', 'Krampfanfall: Benzodiazepin nach AML I bzw. II, keine doppelte Gabe'],
  goalsCrm: ['Parallele Kühl- und Transportplanung', 'Lagebewusstsein', 'Aufgabenverteilung'],
  script: scriptOf(
    'Hinweis durch Angehörige bzw. Leitstelle: Lief Intervalltraining zur Mittagszeit bei 33 °C; Symptome binnen Minuten.',
    'Der Patient krampft generalisiert (Instruktor löst „Krampfanfall“ aus). Vorher: Ein Trainingskollege deckt ihn mit einer warmen Jacke zu.',
    {
      plenum: 'Hitzschlag. Beobachten: Wird sofort gekühlt, bevor alles andere erledigt ist? Temperatur im Verlauf, Kühlort, Volumen nach Kompetenz, Anfallsbehandlung.',
      roleplay: 'Sagt: „Warum bin ich hier?“ Zeigt: sehr heiße Haut, Verwirrtheit, Tachykardie nach Rennen; neurologische Auffälligkeit. Antwortet geordnet nur bei ruhiger Ansprache.',
      codeword: '„Jacke“: der Kollege deckt den Patienten warm zu.',
      patient: 'Lief Intervalltraining zur Mittagszeit bei 33 °C; Symptome binnen Minuten. Vorerkrankungen: Gesund, Marathontraining, zuletzt wenig getrunken. Medikation: Keine Dauermedikation. Allergien: Keine bekannten Allergien.',
      props: 'Sportplatz, Laufbekleidung, Trinkflasche (leer), nasse Tücher, Kältepackungen, Ventilator bzw. Fächer, schattiger Kühlort.',
      crew: '1 Figurant (Patient), 1 Figurant (Trainingskollege)',
    }),
  phases: [
    {
      id: 'p1', name: 'Heiß und verwirrt', durS: 0, reset: true,
      p: { rhythm: 'ST', hr: 146, pulse: true, sys: 102, dia: 62, spo2: 95, rr: 32, etco2: 28, perfusionIndex: 1.0, temp1: 40.5 },
      note: 'Liegt am Rand der Laufbahn: „Warum bin ich hier?“ GCS 14 · BZ 104 mg/dl · Temperatur 40,5 °C. Haut heiß und gerötet, trockene Schleimhäute, Muskelkrämpfe in den Waden.',
      checks: [
        abcde('kritisch eingestuft'), c('Aus der Hitze gebracht, aktiv gekühlt (nasse Tücher, Luftzug)'), c('Temperatur gemessen', 'temp'), ...vitals(), c('Blutzucker gemessen'),
        c('Bewusstseinsverlauf dokumentiert'), naCall('Hitzschlag'), pvk(), k('NKV', 'Isotone Elektrolytlösung 500 ml i.v. (AML II Hypovolämie, Flüssigkeitsverlust durch Schwitzen, Lungenödem ausgeschlossen)'),
      ],
      next: [{ kind: 'manual', to: 'p3', label: 'Gekühlt, Transport' }, { kind: 'time', s: 300, to: 'p2' }],
    },
    {
      id: 'p2', name: 'Ohne Kühlung', durS: 90,
      p: { rhythm: 'ST', hr: 158, pulse: true, sys: 88, dia: 52, spo2: 93, rr: 36, etco2: 26, perfusionIndex: 0.6, temp1: 41.2 },
      note: 'Nach 5 min: kaum ansprechbar, unruhig. GCS 11 · Temperatur 41,2 °C.',
      checks: [c('Re-Evaluation: Verschlechterung erkannt'), c('Kühlung verstärkt (Kältepackungen Hals, Achseln, Leisten)'), o2('Sauerstoff bis SpO₂ > 94 %'), naCall('Lagemeldung')],
      next: [{ kind: 'manual', to: 'p3', label: 'Gekühlt, Transport' }, { kind: 'manual', to: 'p4', label: 'Krampfanfall', saver: 'scenario' }],
    },
    {
      id: 'p3', name: 'Gekühlt · Transport', durS: 120,
      p: { rhythm: 'ST', hr: 122, pulse: true, sys: 110, dia: 66, spo2: 97, rr: 24, etco2: 32, perfusionIndex: 1.4, temp1: 39.2, muscleArtifact: 0, motionArtifact: 0 },
      note: 'Unter Kühlung klarer. GCS 14 · Temperatur 39,2 °C. Kühlung im Fahrzeug fortgesetzt.',
      checks: [reeval(), c('Temperatur im Verlauf gemessen', 'temp'), handover('Belastung, Temperaturverlauf, Kühlung, Volumen')],
      next: [toEnd],
    },
    {
      id: 'p4', name: 'Krampfanfall', durS: 15,
      p: { rhythm: 'ST', hr: 164, pulse: true, sys: 96, dia: 56, spo2: 86, rr: 14, etco2: 42, perfusionIndex: 0.5, temp1: 41.3, muscleArtifact: 0.9, motionArtifact: 0.6 },
      note: 'Szenario-Saver: generalisierter Anfall, hält an. EKG und SpO₂ voller Artefakte.',
      checks: [
        c('Vor Verletzungen geschützt, Anfallsdauer gemessen'), c('Kühlung fortgesetzt'),
        // AML I S. 12: Diazepam 10 mg rektal 3.–65. vLJ bzw. Midazolam 10 mg bukkal; AML II S. 21: Midazolam 2 mg i.v. ab 14. vLJ
        { ...k('NFS', 'Diazepam 10 mg rektal oder Midazolam 10 mg bukkal (AML I) – keine Wiederholung', 'event', 'Sedierung'), bis: 'NKA' },
        k('NKV', 'Midazolam 2 mg i.v. (AML II), nach 5 min einmal wiederholbar', 'event', 'Sedierung'),
      ],
      next: [{ kind: 'event', ev: 'Sedierung', to: 'p3' }, { kind: 'manual', to: 'p3', label: 'Anfall endet' }],
    },
  ],
};

/** k-umw-04: Dekompressionskrankheit – 100 % O₂, Tauchprofil, Taucherarzt; ohne O₂ Paraparese, Szenario-Saver Bewusstseinsstörung (Gasembolie) */
const K_UMW_04: Scenario = {
  v: 1, id: 'k-umw-04', name: 'Schwindel nach Tauchausflug', difficulty: 'mittel', category: 'Umwelt, Wasser und Freizeit', builtin: true, sensorsOff: true, crew: ['NFS'],
  briefing: 'Taucherin nach Tauchgang mit Beinschmerzen und Schwindel.',
  dispatch: { code: 'B1', keyword: 'Taucherin nach Tauchgang mit Beinschmerzen und Schwindel', location: 'Tauchstelle am Seeufer – Seestraße, Mattsee', patient: 'weiblich, 40 Jahre', units: 'RTW' },
  info: 'Dekompressionskrankheit (schwere Symptome) 20 min nach einem langen Tauchgang mit verkürztem Sicherheitsstopp: Kribbeln beider Beine, Standunsicherheit, Hautmarmorierung. RK-Checkliste Tauchunfall: keine aktive Bewegung, 100 % Sauerstoff (Ereignis O2), wach 0,5–1 l zu trinken, Schutz vor Auskühlung, Tauchcomputer mitnehmen, Taucherarzt anrufen, Transport ins Schwerpunkt-KH. Ohne Sauerstoff nach 5 min Paraparese und Harnverhalt. Szenario-Saver: Bewusstseinsstörung (arterielle Gasembolie) – flach, Atemweg, Beatmungsbereitschaft.',
  goals: ['Tauchunfall erkannt, Tauchprofil und Tauchcomputer gesichert', '100 % Sauerstoff ohne Unterbrechung, keine aktive Bewegung', 'Taucherarzt angerufen, Druckkammer bzw. Schwerpunkt-KH geklärt', 'Neurologischer Verlauf dokumentiert'],
  goalsCrm: ['Ressourcen und Fachberatung früh mobilisieren', 'Lagebewusstsein', 'Aufgabenverteilung'],
  script: scriptOf(
    'Hinweis durch Angehörige bzw. Leitstelle: Langer Tauchgang und verkürzter Sicherheitsstopp; Symptome 20 Minuten nach Auftauchen.',
    'Die Patientin wird plötzlich verwirrt, dann kaum erweckbar (Instruktor löst „Bewusstseinsstörung“ aus). Vorher: Der Tauchpartner meint, das sei sicher nur die Kälte.',
    {
      plenum: 'Tauchunfall. Beobachten: Tauchprofil, sofortiger Sauerstoff, keine Bewegung, Wärmeerhalt, Taucherarzt-Hotline, Zielklinik, Umgang mit dem Tauchpartner.',
      roleplay: 'Sagt: „Meine Beine kribbeln, das ist ungewöhnlich.“ Zeigt: kribbeln beider Beine, Standunsicherheit, Hautmarmorierung diskret. Antwortet geordnet nur bei ruhiger Ansprache.',
      codeword: '„Kälte“: der Tauchpartner spielt die Symptome herunter.',
      patient: 'Langer Tauchgang und verkürzter Sicherheitsstopp; Symptome 20 Minuten nach Auftauchen. Vorerkrankungen: Gesund, erfahrene Sporttaucherin. Medikation: Keine Dauermedikation. Allergien: Keine bekannten Allergien.',
      props: 'Tauchausrüstung, Tauchcomputer, Neoprenanzug, Rettungsdecke, Reservoirmaske, Wasserflasche.',
      crew: '1 Figurantin (Taucherin), 1 Figurant (Tauchpartner)',
    }),
  phases: [
    {
      id: 'p1', name: 'Kribbeln der Beine', durS: 0, reset: true,
      p: { rhythm: 'ST', hr: 108, pulse: true, sys: 136, dia: 82, spo2: 96, rr: 22, etco2: 33, perfusionIndex: 2.0, temp1: 36.4 },
      note: 'Sitzt am Ufer im Neopren: „Meine Beine kribbeln, das ist ungewöhnlich.“ GCS 15 · BZ 107 mg/dl · Gelenkschmerz 5/10 Knie. Standunsicher, diskrete Hautmarmorierung am Rumpf.',
      checks: [
        abcde('kritisch eingestuft'), c('Flach lagern, keine aktive Bewegung'), o2('100 % Sauerstoff (Reservoirmaske, 15 l/min)'), ...vitals(), c('Temperatur gemessen', 'temp'),
        c('Tauchprofil, Tiefe, Zeit, Tauchcomputer gesichert'), c('Taucherarzt angerufen, Druckkammer geklärt'), c('Wach: 0,5–1 l zu trinken gegeben'), c('Schutz vor Auskühlung'),
      ],
      next: [{ kind: 'event', ev: 'O2', to: 'p3' }, { kind: 'manual', to: 'p3', label: 'Sauerstoff, Transport' }, { kind: 'time', s: 300, to: 'p2' }],
    },
    {
      id: 'p2', name: 'Paraparese', durS: 90,
      p: { rhythm: 'ST', hr: 116, pulse: true, sys: 132, dia: 80, spo2: 95, rr: 24, etco2: 32, perfusionIndex: 1.6 },
      note: 'Ohne Sauerstoff: Beine schwach, kann nicht mehr stehen, Harndrang ohne Wasserlassen. GCS 15.',
      checks: [c('Neurologischen Verlauf dokumentiert'), o2('100 % Sauerstoff (Reservoirmaske, 15 l/min)'), naCall('Tauchunfall mit neurologischen Ausfällen'), c('Transport ins Schwerpunkt-KH')],
      next: [{ kind: 'event', ev: 'O2', to: 'p3' }, { kind: 'manual', to: 'p3', label: 'Sauerstoff, Transport' }, { kind: 'manual', to: 'p4', label: 'Bewusstseinsstörung', saver: 'scenario' }],
    },
    {
      id: 'p3', name: 'Unter 100 % Sauerstoff · Transport', durS: 120,
      p: { rhythm: 'SR', hr: 96, pulse: true, sys: 130, dia: 78, spo2: 99, rr: 18, etco2: 35, perfusionIndex: 2.0 },
      note: 'Kribbeln etwas weniger, zugedeckt. Tauchcomputer mit dabei.',
      checks: [reeval(), handover('Tauchprofil, Symptombeginn, Sauerstoff seit, Verlauf, Taucherarzt')],
      next: [toEnd, { kind: 'manual', to: 'p4', label: 'Bewusstseinsstörung beim Transport', saver: 'scenario' }],
    },
    {
      id: 'p4', name: 'Bewusstseinsstörung', durS: 30,
      p: { rhythm: 'ST', hr: 124, pulse: true, sys: 142, dia: 86, spo2: 93, rr: 14, etco2: 40, perfusionIndex: 1.6 },
      note: 'Szenario-Saver: plötzlich verwirrt, dann kaum erweckbar, rechtsseitige Schwäche. GCS 9.',
      checks: [c('Bewusstseinsstörung erkannt, flach, Atemweg frei'), o2('100 % Sauerstoff (Reservoirmaske, 15 l/min)'), c('Beatmungsbereitschaft'), naCall('Lagemeldung')],
      next: [{ kind: 'manual', to: 'p3', label: 'Notarzt übernimmt, Transport' }],
    },
  ],
};

/** k-ger-01: Sturz unter Apixaban – Kopftrauma ernst nehmen; nach 7 min Eintrübung (Blutung), Szenario-Saver Erbrechen */
const K_GER_01: Scenario = {
  v: 1, id: 'k-ger-01', name: 'Kleiner Sturz mit großem Risiko', difficulty: 'mittel', category: 'Geriatrisch', builtin: true, sensorsOff: true,
  briefing: 'Bewohnerin im Bad gestürzt, wach und unauffällig.',
  dispatch: { code: 'B1', keyword: 'Bewohnerin im Bad gestürzt, wach und unauffällig', location: 'Seniorenheim, Bad im 1. Stock – Stiftsweg 2, Köstendorf', patient: 'weiblich, 87 Jahre', units: 'RTW' },
  info: 'Unbeobachteter Sturz einer 87-Jährigen unter Apixaban (Vorhofflimmern, beginnende Demenz) mit Hinterkopfhämatom und subtiler Verlangsamung. Antikoagulation und Ausgangszustand erfragen, HWS nach NEXUS, Bodycheck, GCS und Pupillen im Verlauf, keine Belassung. Nach 7 min Eintrübung mit Pupillendifferenz und Blutdruckanstieg (intrakranielle Blutung). Szenario-Saver: Erbrechen bei Bewusstseinsstörung – Seitenlage unter HWS-Schutz, Absaugen.',
  goals: ['Antikoagulation als Risiko bei Kopftrauma erkannt, keine Belassung', 'Kognitiver Ausgangszustand beim Pflegepersonal erfragt', 'GCS und Pupillen im Verlauf, Eintrübung erkannt', 'Zielklinik mit CT und Neurochirurgie'],
  goalsCrm: ['Fremdanamnese und Entscheidung transparent dokumentieren', 'Kommunikation mit Dritten', 'Aufgabenverteilung'],
  script: scriptOf(
    'Hinweis durch Angehörige bzw. Leitstelle: Unbeobachteter Sturz vor ungefähr einer Stunde, Pflegeperson fand Bewohnerin sitzend.',
    'Die Patientin erbricht schwallartig und reagiert kaum (Instruktor löst „Erbrechen“ aus). Vorher: Der Angehörige fordert, sie im Heim zu lassen.',
    {
      plenum: 'Sturz unter Antikoagulation. Beobachten: Wird das Risiko trotz kleinem Hämatom erkannt? Ausgangszustand, Verlaufskontrolle, Umgang mit dem Angehörigen, Zielklinik.',
      roleplay: 'Sagt: „Ich bin nur kurz ausgerutscht.“ Zeigt: kleines Hinterkopfhämatom, subtile Verlangsamung, keine fokale Parese. Antwortet geordnet nur bei ruhiger Ansprache.',
      codeword: '„Bleiben“: der Angehörige will die Belassung.',
      patient: 'Unbeobachteter Sturz vor ungefähr einer Stunde, Pflegeperson fand Bewohnerin sitzend. Vorerkrankungen: Vorhofflimmern, Osteoporose, beginnende Demenz, Pflegegrad erhöht. Medikation: Apixaban 2,5 mg morgens und abends; Calcium/Vitamin D täglich. Allergien: Keine bekannten Allergien.',
      props: 'Pflegebad, Rollstuhl, Medikamentenplan mit Apixaban, Hämatom-Moulage am Hinterkopf, Pflegedokumentation.',
      crew: '1 Figurantin (Bewohnerin), 1 Figurantin (Pflegeperson), 1 Figurant (Sohn)',
    }),
  phases: [
    {
      id: 'p1', name: 'Nach dem Sturz', durS: 0, reset: true,
      p: { rhythm: 'AF', hr: 86, pulse: true, sys: 138, dia: 74, spo2: 97, rr: 18, etco2: 38, perfusionIndex: 2.0, temp1: 36.5 },
      note: 'Sitzt am Boden des Bades: „Ich bin nur kurz ausgerutscht.“ GCS 15 (laut Pflege sonst flotter) · BZ 121 mg/dl · Kopfschmerz 3/10. Kleines Hämatom am Hinterkopf, Pupillen isokor, keine Parese.',
      checks: [
        abcde(), c('Oberkörper leicht erhöht, HWS-Immobilisation nach NEXUS'), ...vitals(), c('Blutzucker gemessen'),
        c('Antikoagulation erfragt, Sturzhergang rekonstruiert'), c('Kognitiver Ausgangszustand (Pflegepersonal)'), c('Bodycheck'), c('GCS und Pupillen dokumentiert'),
      ],
      next: [{ kind: 'manual', to: 'p3', label: 'Transport zur Abklärung' }, { kind: 'time', s: 420, to: 'p2' }],
    },
    {
      id: 'p2', name: 'Eintrübung', durS: 90,
      p: { rhythm: 'AF', hr: 64, pulse: true, sys: 178, dia: 92, spo2: 95, rr: 16, etco2: 38, perfusionIndex: 1.8 },
      note: 'Nach 7 min: schläfrig, spricht verwaschen, Pupille rechts weiter. GCS 12.',
      checks: [c('Re-Evaluation: Eintrübung und Pupillendifferenz erkannt'), c('Oberkörper 30°, HWS-Schutz'), o2('Sauerstoff bis SpO₂ > 94 %'), naCall('Eintrübung unter Antikoagulation'), c('Zielklinik mit CT und Neurochirurgie')],
      next: [{ kind: 'manual', to: 'p3', label: 'Transport' }, { kind: 'manual', to: 'p4', label: 'Erbrechen', saver: 'scenario' }],
    },
    {
      id: 'p3', name: 'Transport', durS: 120,
      p: { rhythm: 'AF', hr: 82, pulse: true, sys: 146, dia: 78, spo2: 97, rr: 18, etco2: 38, perfusionIndex: 2.0 },
      note: 'Unter Monitoring, GCS im Verlauf. Medikamentenplan mitgenommen.',
      checks: [reeval(), handover('Sturzzeit, Antikoagulation, Ausgangszustand, GCS- und Pupillenverlauf')],
      next: [toEnd, { kind: 'manual', to: 'p4', label: 'Erbrechen beim Transport', saver: 'scenario' }],
    },
    {
      id: 'p4', name: 'Erbrechen, bewusstseinsgestört', durS: 30,
      p: { rhythm: 'AF', hr: 60, pulse: true, sys: 186, dia: 96, spo2: 90, rr: 14, etco2: 40, perfusionIndex: 1.6 },
      note: 'Szenario-Saver: erbricht schwallartig, reagiert nur auf Schmerz. GCS 9.',
      checks: [c('Seitenlage unter HWS-Schutz, Absaugen, Atemweg frei'), o2('Sauerstoff 15 l/min'), naCall('Lagemeldung')],
      next: [{ kind: 'manual', to: 'p3', label: 'Atemweg frei, Transport' }],
    },
  ],
};

/** k-ger-02: Delir bei Exsikkose – reversible Ursachen suchen, Volumen (NKV); nach 6 min orthostatischer Kollaps, Szenario-Saver Sturz beim Weglaufen */
const K_GER_02: Scenario = {
  v: 1, id: 'k-ger-02', name: 'Verwirrtheit ist nicht immer Demenz', difficulty: 'schwer', category: 'Geriatrisch', builtin: true, sensorsOff: true, crew: ['NFS'],
  briefing: 'Bewohner heute ungewohnt desorientiert.',
  dispatch: { code: 'B1', keyword: 'Bewohner heute ungewohnt desorientiert', location: 'Betreutes Wohnen – Marktplatz 9, Mattsee', patient: 'männlich, 84 Jahre', units: 'RTW' },
  info: 'Akutes Delir bei einem 84-Jährigen (leichte Demenz, Diabetes, Niereninsuffizienz, Furosemid) nach zwei Tagen kaum Trinkmenge: neue Desorientierung, trockene Schleimhäute, ST 112, RR 104/66, 37,8 °C. Akuten Verlauf gegen den Basiszustand abgrenzen, BZ, Temperatur, Medikamente; Volumen 500 ml i.v. bei Exsikkose (NKV, AML II Hypovolämie, Lungenödem ausgeschlossen). Nach 6 min orthostatischer Kollaps beim Aufstehen. Szenario-Saver: Er läuft weg und stürzt – Kopf und Hüfte untersuchen.',
  goals: ['Akutes Delir vom Grundzustand abgegrenzt (Pflege, Angehörige)', 'Reversible Ursachen gesucht: Exsikkose, BZ, Fieber, Medikamente', 'Volumen bei Exsikkose (NKV), Lunge vorher auskultiert', 'Sturz verhindert, ruhige Ansprache, Transport begründet'],
  goalsCrm: ['Angehörigen- und Pflegeaussagen konstruktiv überprüfen', 'Kommunikation mit Dritten', 'Aufgabenverteilung'],
  script: scriptOf(
    'Hinweis durch Angehörige bzw. Leitstelle: Pflegekraft: seit zwei Tagen kaum getrunken, Medikation zuletzt unübersichtlich.',
    'Der Patient steht auf, läuft Richtung Tür und stürzt auf die Seite (Instruktor löst „Sturz“ aus). Vorher: Die Betreuungsperson meint, das Verhalten sei normal.',
    {
      plenum: 'Delir bei Exsikkose. Beobachten: Wird die akute Veränderung erkannt? Suche nach reversiblen Ursachen, Medikamentenplan, Sturzprävention, Umgang mit der Betreuungsperson.',
      roleplay: 'Sagt: „Ich muss zur Arbeit, lassen Sie mich.“ Zeigt: trockene Schleimhäute, orthostatische Beschwerden, neue Desorientierung, keine Fokalzeichen. Antwortet geordnet nur bei ruhiger Ansprache.',
      codeword: '„Arbeit“: der Patient will zur Arbeit gehen.',
      patient: 'Pflegekraft: seit zwei Tagen kaum getrunken, Medikation zuletzt unübersichtlich. Vorerkrankungen: Leichte Demenz, Diabetes mellitus Typ 2, chronische Niereninsuffizienz. Medikation: Metformin 500 mg morgens und abends laut Altplan; Furosemid 20 mg morgens. Allergien: Keine bekannten Allergien.',
      props: 'Appartementküche, Medikamentenplan (alt und neu), leere Wasserflasche, Hausschuhe, Rollator.',
      crew: '1 Figurant (Patient), 1 Figurantin (Betreuungsperson)',
    }),
  phases: [
    {
      id: 'p1', name: 'Verwirrt und unruhig', durS: 0, reset: true,
      p: { rhythm: 'ST', hr: 112, pulse: true, sys: 104, dia: 66, spo2: 96, rr: 22, etco2: 33, perfusionIndex: 1.0, temp1: 37.8 },
      note: 'Steht in der Küche: „Ich muss zur Arbeit, lassen Sie mich.“ GCS 14 · BZ 162 mg/dl · Temperatur 37,8 °C. Trockene Schleimhäute, stehende Hautfalten, keine Fokalzeichen, Lunge frei, keine Ödeme.',
      checks: [
        abcde(), c('Lagerung mit erhöhtem Oberkörper, Sturz verhindern'), ...vitals(), c('Blutzucker gemessen'), c('Temperatur gemessen', 'temp'),
        c('Akuter Verlauf gegen Basiszustand abgegrenzt'), c('Medikamentenänderungen und Trinkmenge erfragt'), pvk(),
        k('NKV', 'Isotone Elektrolytlösung 500 ml i.v. (AML II Hypovolämie bei Exsikkose, Lungenödem ausgeschlossen)'),
      ],
      next: [{ kind: 'manual', to: 'p3', label: 'Transport' }, { kind: 'time', s: 360, to: 'p2' }, { kind: 'manual', to: 'p4', label: 'Sturz', saver: 'scenario' }],
    },
    {
      id: 'p2', name: 'Orthostatischer Kollaps', durS: 20,
      p: { rhythm: 'ST', hr: 128, pulse: true, sys: 82, dia: 50, spo2: 95, rr: 24, etco2: 30, perfusionIndex: 0.5 },
      note: 'Nach 6 min: steht auf, wird grau und sackt auf den Sessel. GCS 13 · Rekap 4 s.',
      checks: [c('Flach lagern, Beine hoch'), c('Blutdruck wiederholt gemessen', 'nibd'), naCall('Exsikkose mit Kreislaufinstabilität'), k('NKV', 'Isotone Elektrolytlösung 500 ml i.v. (AML II), ohne Besserung einmal wiederholt')],
      next: [{ kind: 'manual', to: 'p3', label: 'Stabilisiert, Transport' }, { kind: 'manual', to: 'p4', label: 'Sturz', saver: 'scenario' }],
    },
    {
      id: 'p3', name: 'Transport', durS: 120,
      p: { rhythm: 'SR', hr: 98, pulse: true, sys: 112, dia: 68, spo2: 96, rr: 20, etco2: 34, perfusionIndex: 1.2 },
      note: 'Ruhiger, liegt, Betreuungsperson fährt mit. Medikamentenplan mitgenommen.',
      checks: [reeval(), handover('Basiszustand, akute Veränderung, Trinkmenge, Medikamente, Volumen')],
      next: [toEnd],
    },
    {
      id: 'p4', name: 'Sturz', durS: 20,
      p: { rhythm: 'ST', hr: 124, pulse: true, sys: 98, dia: 60, spo2: 95, rr: 24, etco2: 31, perfusionIndex: 0.8, motionArtifact: 0.5 },
      note: 'Szenario-Saver: läuft zur Tür und stürzt auf die rechte Seite, schlägt den Kopf an. Platzwunde Stirn, Hüfte schmerzhaft, Bein nicht verkürzt. GCS 14.',
      checks: [c('Bodycheck nach Sturz, Kopf und Hüfte untersucht'), c('HWS nach NEXUS beurteilt'), c('Wunde versorgt, ruhig beruhigt, nicht festgehalten')],
      next: [{ kind: 'manual', to: 'p3', label: 'Versorgt, Transport' }],
    },
  ],
};

/** k-ger-03: Aspiration bei Dysphagie – Nahrung stoppen, absaugen, Sauerstoff; ohne O₂ Hypoxie, Szenario-Saver Bolusverlegung */
const K_GER_03: Scenario = {
  v: 1, id: 'k-ger-03', name: 'Husten beim Mittagessen', difficulty: 'leicht', category: 'Geriatrisch', builtin: true, sensorsOff: true,
  briefing: 'Bewohnerin hustet seit Mittagessen, Atmung angestrengt.',
  dispatch: { code: 'B1', keyword: 'Bewohnerin hustet seit Mittagessen, Atmung angestrengt', location: 'Seniorenheim, Speisesaal – Kirchweg 1, Berndorf', patient: 'weiblich, 81 Jahre', units: 'RTW' },
  info: 'Aspiration bei Schluckstörung nach Schlaganfall (81 Jahre, irrtümlich feste Kost): feuchter Husten, gurgelnde Stimme, SpO₂ 91 %. Nahrungszufuhr stoppen, aufrecht, Mundraum absaugen, Sauerstoff bis SpO₂ > 94 % (Ereignis O2), Auskultation, Transport. Ohne Sauerstoff nach 5 min Hypoxie mit Erschöpfung. Szenario-Saver: Bolus verlegt den Atemweg vollständig – Fremdkörperalgorithmus (5 Rückenschläge, 5 Oberbauchkompressionen), bewusstlos HLW.',
  goals: ['Nahrungszufuhr sofort gestoppt, aufrechte Lagerung, Absaugen', 'Sauerstoff bis SpO₂ > 94 %, Auskultation dokumentiert', 'Weiterfüttern verhindert, Transport wegen Aspirationspneumonie-Risiko', 'Vollständige Verlegung: Fremdkörperalgorithmus nach Bewusstseinslage'],
  goalsCrm: ['Fehleroffene Kommunikation ohne Schuldzuweisung', 'Lagebewusstsein', 'Aufgabenverteilung'],
  script: scriptOf(
    'Hinweis durch Angehörige bzw. Leitstelle: Pürierte Kost wurde irrtümlich gegen festere Kost getauscht; Husten unmittelbar danach.',
    'Die Bewohnerin greift sich an den Hals, kann nicht mehr husten und sprechen (Instruktor löst „Bolus“ aus). Vorher: Die Pflegekraft will weiterfüttern.',
    {
      plenum: 'Aspiration bei Dysphagie. Beobachten: Nahrung stoppen, Lagerung, Absaugen, Sauerstoff, Umgang mit der Pflegekraft, Fremdkörperalgorithmus bei vollständiger Verlegung.',
      roleplay: 'Sagt: „(heiser) Da ist etwas falsch runter.“ Zeigt: feuchte Hustenstöße, gurgelnde Stimme, Atemarbeit erhöht, bekannte Dysphagie. Antwortet geordnet nur bei ruhiger Ansprache.',
      codeword: '„Weiteressen“: die Pflegekraft will weiterfüttern.',
      patient: 'Pürierte Kost wurde irrtümlich gegen festere Kost getauscht; Husten unmittelbar danach. Vorerkrankungen: Zustand nach Schlaganfall mit Schluckstörung, Rollstuhlmobilität. Medikation: Clopidogrel 75 mg morgens; Amlodipin 5 mg morgens. Allergien: Keine bekannten Allergien.',
      props: 'Speisesaal, Rollstuhl, Teller mit fester Kost statt pürierter, Absaugpumpe, Kostplan „passiert“.',
      crew: '1 Figurantin (Bewohnerin), 1 Figurantin (Pflegekraft)',
    }),
  phases: [
    {
      id: 'p1', name: 'Husten nach dem Essen', durS: 0, reset: true,
      p: { rhythm: 'ST', hr: 116, pulse: true, sys: 142, dia: 82, spo2: 91, rr: 28, etco2: 33, perfusionIndex: 2.0, temp1: 36.6 },
      note: 'Sitzt im Rollstuhl, hustet feucht: „Da ist etwas falsch runter.“ GCS 15 · BZ 111 mg/dl. Gurgelnde Stimme, rechts basal Rasselgeräusche. Hustet effektiv.',
      checks: [
        abcde(), c('Nahrungszufuhr gestoppt, Mundraum abgesaugt'), c('Lagerung mit erhöhtem Oberkörper, beengende Kleidung öffnen, keine körperliche Anstrengung'),
        o2('Sauerstoff bis SpO₂ > 94 %'), ...vitals(), c('Auskultation, Husten beobachtet'), c('Weiterfüttern verhindert, Kostform hinterfragt'),
      ],
      next: [{ kind: 'event', ev: 'O2', to: 'p3' }, { kind: 'manual', to: 'p3', label: 'Sauerstoff wirkt' }, { kind: 'time', s: 300, to: 'p2' }, { kind: 'manual', to: 'p4', label: 'Bolus', saver: 'scenario' }],
    },
    {
      id: 'p2', name: 'Hypoxie', durS: 90,
      p: { rhythm: 'ST', hr: 128, pulse: true, sys: 148, dia: 86, spo2: 86, rr: 32, etco2: 36, perfusionIndex: 1.6 },
      note: 'Ohne Sauerstoff: zunehmend erschöpft, Lippen bläulich. GCS 15.',
      checks: [c('Re-Evaluation: Verschlechterung erkannt'), o2('Sauerstoff 10–15 l/min, Ziel SpO₂ > 94 %'), c('Erneut abgesaugt'), naCall('Aspiration mit Hypoxie')],
      next: [{ kind: 'event', ev: 'O2', to: 'p3' }, { kind: 'manual', to: 'p3', label: 'Sauerstoff wirkt' }, { kind: 'manual', to: 'p4', label: 'Bolus', saver: 'scenario' }],
    },
    {
      id: 'p3', name: 'Unter Sauerstoff · Transport', durS: 120,
      p: { rhythm: 'ST', hr: 104, pulse: true, sys: 138, dia: 80, spo2: 95, rr: 22, etco2: 35, perfusionIndex: 2.0 },
      note: 'Hustet weniger, Stimme klarer. Transport wegen Aspirationsgefahr.',
      checks: [reeval(), handover('Kostform, Ereignis, Auskultation, Sauerstoff, Clopidogrel')],
      next: [toEnd],
    },
    {
      id: 'p4', name: 'Bolusverlegung', durS: 20,
      p: { rhythm: 'ST', hr: 138, pulse: true, sys: 154, dia: 90, spo2: 78, rr: 8, etco2: 20, perfusionIndex: 1.2 },
      note: 'Szenario-Saver: greift sich an den Hals, kein Husten, kein Laut, zyanotisch. Bei Bewusstlosigkeit: zu Boden, HLW 30:2, Mund inspizieren.',
      checks: [c('Vollständige Verlegung erkannt'), c('5 Rückenschläge, dann 5 Oberbauchkompressionen (Fremdkörperalgorithmus)'), c('Bei Bewusstlosigkeit: HLW, Mund inspiziert'), naCall('Lagemeldung')],
      next: [{ kind: 'manual', to: 'p3', label: 'Bolus gelöst' }],
    },
  ],
};

/** k-ger-04: symptomatische Bradykardie (Betablocker/Digitalis) – Pads, 12-Kanal-EKG, Notarzt; nach 5 min Schock, Szenario-Saver Asystolie */
const K_GER_04: Scenario = {
  v: 1, id: 'k-ger-04', name: 'Langsamer Puls und Schwäche', difficulty: 'schwer', category: 'Geriatrisch', builtin: true, sensorsOff: true, crew: ['NFS'],
  briefing: 'Bewohner plötzlich sehr schwach, fast kollabiert.',
  dispatch: { code: 'B1', keyword: 'Bewohner plötzlich sehr schwach, fast kollabiert', location: 'Seniorenheim, vor dem Aufzug – Parkstraße 4, Seeham', patient: 'männlich, 90 Jahre', units: 'RTW' },
  info: 'Symptomatische Sinusbradykardie 38/min bei einem 90-Jährigen mit Bisoprolol und Digoxin (Übelkeit, mögliche Dosisverwechslung), RR 88/52, kaltschweißig. Lagerung nach Blutdruck, Sauerstoff bis SpO₂ > 94 %, 12-Kanal-EKG, Pads (Reanimationsbereitschaft), Medikamente sichern, Notarzt – Atropin und Schrittmacher sind ärztlich. Nach 5 min Bradykardie 30/min mit Schockzeichen. Szenario-Saver: Asystolie – HLW, AED-Analyse, Adrenalin (NKV).',
  goals: ['Instabile Bradykardie erkannt (Hypotonie, Kaltschweißigkeit, Schwindel)', 'Pads geklebt, 12-Kanal-EKG, Notarzt früh', 'Medikamente (Betablocker/Digitalis) und Einnahmen gesichert', 'Asystolie: HLW, AED-Analyse, Adrenalin nach AML II (NKV)'],
  goalsCrm: ['Beobachtung, Gegenprüfung, klare Priorisierung', 'Lagebewusstsein', 'Aufgabenverteilung'],
  script: scriptOf(
    'Hinweis durch Angehörige bzw. Leitstelle: Pflegekraft berichtet kürzliche Übelkeit und Verwechslung der Tablettendosierung möglich.',
    'Der Patient wird bewusstlos, am Monitor Asystolie (Instruktor löst „Asystolie“ aus). Vorher: Der Diensthabende will ohne Monitoring sofort transferieren.',
    {
      plenum: 'Symptomatische Bradykardie. Beobachten: Erkennen der Instabilität, Pads als Vorbereitung, Medikamentenanamnese, frühe Notarzt-Nachforderung, Reanimation bei Asystolie.',
      roleplay: 'Sagt: „Mir wird schwarz vor Augen.“ Zeigt: kalter Schweiß, bradykarder regelmäßiger Puls, reduzierte Perfusion, keine Schmerzen. Antwortet geordnet nur bei ruhiger Ansprache.',
      codeword: '„Transfer“: der Diensthabende will ohne Monitor losfahren.',
      patient: 'Pflegekraft berichtet kürzliche Übelkeit und Verwechslung der Tablettendosierung möglich. Vorerkrankungen: Koronare Herzkrankheit, Vorhofflimmern, chronische Herzinsuffizienz. Medikation: Bisoprolol 5 mg morgens; Digoxin 0,125 mg morgens; Apixaban 2,5 mg zweimal täglich. Allergien: Keine bekannten Allergien.',
      props: 'Rollstuhl vor dem Aufzug, Dispenser mit Tabletten (Bisoprolol, Digoxin, Apixaban), Pflegedokumentation, Reanimationspuppe für den Saver.',
      crew: '1 Figurant (Bewohner, für den Saver Puppe), 1 Figurant (Diensthabender)',
    }),
  phases: [
    {
      id: 'p1', name: 'Bradykardie mit Schwindel', durS: 0, reset: true,
      p: { rhythm: 'SB', hr: 38, pulse: true, sys: 88, dia: 52, spo2: 96, rr: 20, etco2: 38, perfusionIndex: 0.6, temp1: 36.3 },
      note: 'Sitzt im Rollstuhl, kaltschweißig: „Mir wird schwarz vor Augen.“ GCS 15 · BZ 114 mg/dl · keine Schmerzen. Puls regelmäßig langsam, Übelkeit, sieht gelblich (laut Patient).',
      checks: [
        abcde('kritisch eingestuft'), c('Lagerung: RR sys > 90 mmHg erhöhter Oberkörper, < 90 mmHg flach'), o2('Sauerstoff bis SpO₂ > 94 %'), ...vitals(),
        c('12-Kanal-EKG abgeleitet und übermittelt', 'rekg'), c('Letzte Medikamenteneinnahme (Betablocker/Digitalis) erfragt'), c('Pads geklebt (Reanimationsbereitschaft)', 'pads'), naCall('instabile Bradykardie'), pvk(),
      ],
      next: [{ kind: 'manual', to: 'p3', label: 'Transport mit Monitoring' }, { kind: 'time', s: 300, to: 'p2' }],
    },
    {
      id: 'p2', name: 'Bradykardie mit Schock', durS: 60,
      p: { rhythm: 'SB', hr: 30, pulse: true, sys: 70, dia: 40, spo2: 93, rr: 18, etco2: 34, perfusionIndex: 0.3 },
      note: 'Nach 5 min: kaum ansprechbar, grau, Radialispuls kaum tastbar. GCS 12.',
      checks: [c('Re-Evaluation: Schockzeichen erkannt'), c('Flach lagern, Beine hoch'), naCall('Lagemeldung'), c('Reanimationsbereitschaft, Pads kleben')],
      next: [{ kind: 'manual', to: 'p3', label: 'Notarzt übernimmt, Transport' }, { kind: 'manual', to: 'p4', label: 'Asystolie', saver: 'scenario' }],
    },
    {
      id: 'p3', name: 'Transport', durS: 120,
      p: { rhythm: 'SB', hr: 42, pulse: true, sys: 92, dia: 54, spo2: 97, rr: 18, etco2: 37, perfusionIndex: 0.7 },
      note: 'Liegend unter Monitoring und Pads. Tablettendispenser mitgenommen.',
      checks: [reeval(), handover('Medikamente mit Dosis, mögliche Verwechslung, EKG-Befund, Verlauf')],
      next: [toEnd, { kind: 'manual', to: 'p4', label: 'Asystolie beim Transport', saver: 'scenario' }],
    },
    {
      id: 'p4', name: 'Asystolie', durS: 0,
      p: { rhythm: 'ASY', ...arrest, etco2: 10, perfusionIndex: 0 },
      note: 'Szenario-Saver: bewusstlos, keine Atmung, kein Puls. Am Monitor Asystolie.',
      checks: peaChecks('Medikamente (Betablocker/Digitalis)'),
      next: [{ kind: 'manual', to: 'p5', label: 'ROSC' }, { kind: 'time', s: 360, to: 'p5' }],
    },
    {
      id: 'p5', name: 'ROSC', durS: 0,
      p: { ...ROSC, rhythm: 'SB', hr: 44, sys: 84, dia: 48, spo2: 93 },
      note: 'Puls tastbar, bradykard, bewusstlos. Pads bleiben, Notarzt übernimmt.',
      checks: roscChecks(),
      next: [toEnd],
    },
  ],
};

// ───────── CRM-Bibliothek ─────────
/**
 * CRM-Szenarien der Rot-Kreuz-Dienststelle Mattsee (fachlich freigegeben, Dezember 2026), aus den
 * Word-Skripten (Schema A–M) übernommen: Einsatzmeldung mit Simulationscode, Patientenrolle, Verlauf am Gerät
 * (ausgebaute Szenarien oben), Szenario-Saver, Life-Saver, Debriefing-Fragen. Vitalwerte simuliert.
 * Rhythmus, etCO₂ und Kapnografieform sind aus Leitsymptom, Rhythmusangabe und Atemfrequenz abgeleitet.
 * Erwartete Maßnahmen nach den Checklisten für RS und NFS (LV Salzburg 2024), den ÖRK-Arzneimittellisten I/II (2024)
 * und der Lehrmeinung Sanitätshilfe 2026; Maßnahmen über RS hinaus tragen ihre Kompetenz (lv) und werden nur
 * erwartet, wenn sie im Team mitspielt. Einsatzmeldung und Skripttexte aus den Word-Dateien.
 */
const LIBRARY: Scenario[] = [
  K_INT_01, K_INT_02, K_INT_03, K_INT_04, K_INT_05, K_INT_06, K_INT_07, K_INT_08, K_INT_09, K_INT_10, K_NEU_01,
  K_NEU_02, K_NEU_03, K_NEU_04, K_NEU_05, K_NEU_06, K_NEU_07, K_TRA_01, K_TRA_02, K_TRA_03, K_TRA_04, K_TRA_05,
  K_TRA_06, K_TRA_07, K_TRA_08, K_PAED_01, K_PAED_02, K_PAED_03, K_PAED_04, K_PAED_05, K_PAED_06, K_GYN_01,
  K_GYN_02, K_GYN_03, K_GYN_04, K_TOX_01, K_TOX_02, K_TOX_03, K_TOX_04, K_TOX_05, K_PSY_01, K_PSY_02, K_PSY_03,
  K_PSY_04, K_INF_01, K_INF_02, K_INF_03, K_INF_04, K_UMW_01, K_UMW_02, K_UMW_03, K_UMW_04, K_GER_01, K_GER_02,
  K_GER_03, K_GER_04,
];

// ───────── Leichte Einstiegsszenarien ─────────
/** Häufige, gut beherrschbare Einsätze: Erstkontakt → (verzögerte Versorgung) → angemessene Versorgung und Übergabe */
const EASY: Scenario[] = [
  {
    v: 1, id: 'e-syn', name: 'Kollaps in der Kirche', difficulty: 'leicht', category: 'Internistisch', builtin: true, sensorsOff: true,
    briefing: 'Junge Frau ist während der Messe im Stehen umgefallen, jetzt wieder wach.',
    dispatch: { code: 'B1', keyword: 'Kollaps, wieder wach', location: 'Pfarrkirche, Seitenschiff – Kirchenplatz 1', patient: 'weiblich, 19 Jahre', units: 'RTW' },
    info: 'Vasovagale (Reflex-)Synkope nach langem Stehen, nüchtern, warme Kirche. Typische Prodromi, rasche Erholung im Liegen. Aufgabe: Synkope strukturiert abklären (12-Kanal-EKG, BZ, Sturzverletzung) und gefährliche Ursachen nicht übersehen.',
    goals: ['Synkope von Krampfanfall und Kreislaufstillstand abgrenzen', 'Gefährliche Ursachen abfragen (Belastung, Herzrasen, plötzlicher Herztod in der Familie)', '12-Kanal-EKG ableiten und übermitteln, BZ messen, Sturzverletzung suchen'],
    goalsCrm: ['Merkhilfen nutzen (ABCDE, SAMPLER)', 'Fixierungsfehler vermeiden („nur ein Kreislauf“)', 'Re-Evaluation / 10-für-10'],
    script: {
      crew: '',
      plenum: 'Reflexsynkope einer jungen Frau. Beobachten: strukturierte Erstbeurteilung, gezielte Anamnese der Synkope (Prodromi, Auslöser, Warnzeichen), 12-Kanal-EKG, Umgang mit Zuschauern.',
      roleplay: 'Liegt auf dem Steinboden zwischen den Bänken, blass, leicht verschwitzt: „Mir ist schwarz vor Augen geworden, dann weiß ich nichts mehr.“ Will sofort wieder aufstehen, weil es ihr peinlich ist. Die Mutter steht daneben.',
      codeword: '„Aufstehen“: setzt sich zu schnell auf, erneut schwarz vor Augen (Szenario-Saver).',
      patient: 'Seit dem Aufstehen nichts gegessen und kaum getrunken; stand eine Stunde in der warmen Kirche. Vorher Wärmegefühl, Übelkeit, Schwitzen, „Tunnelblick“. Kein Herzrasen, keine Brustschmerzen, nicht unter Belastung. Kein Zungenbiss, kein Einnässen; Mutter sah höchstens kurzes Zucken, wach nach wenigen Sekunden. Früher schon einmal beim Blutabnehmen umgekippt. Kein plötzlicher Herztod in der Familie. Vorerkrankungen: keine. Medikation: hormonelle Verhütung (Ethinylestradiol/Levonorgestrel). Allergien: keine bekannten.',
      props: 'Kirchenbank oder Stuhlreihe, Gesangbuch; Mutter als Figurantin; Beule am Hinterkopf (Schminke).',
      saverScenario: 'Setzt sich gegen den Rat schnell auf: erneut Präsynkope mit Bradykardie und Blutdruckabfall – hinlegen, Beine hoch, Re-Evaluation.',
      saverLife: 'Die Mutter erzählt von sich aus: nüchtern, lange gestanden, vorher übel und heiß, kurz darauf wieder wach.',
    },
    phases: [
      {
        id: 'p1', name: 'Erstkontakt', reset: true, durS: 0,
        p: { rhythm: 'SB', hr: 56, pulse: true, spo2: 98, rr: 16, sys: 98, dia: 58, temp1: 36.6, etco2: 36 },
        note: 'Liegt wach auf dem Boden, blass, kalter Schweiß. Wach, orientiert. GCS 15 · BZ 92 mg/dl · Schmerz 2/10 (Hinterkopf). Untersuchung: kleine Beule occipital ohne Blutung, Pupillen isokor, kein Zungenbiss, kein Einnässen, Extremitäten frei beweglich. Schlüsselinfo nur auf Frage: Prodromi (Wärme, Übelkeit, Tunnelblick), nüchtern, langes Stehen.',
        checks: [
          { text: '3-S, erster Eindruck, ABCDE – stabil eingestuft' },
          { text: 'Flach gelagert, Beine hoch, nicht sofort aufstehen lassen' },
          { text: 'EKG-Monitoring angelegt', auto: 'ecg' },
          { text: 'SpO₂ gemessen', auto: 'spo2' },
          { text: 'NIBD gemessen', auto: 'nibd' },
          { text: '12-Kanal-EKG abgeleitet und übermittelt', auto: 'rekg' },
          { text: 'Blutzucker gemessen' },
          { text: 'SAMPLER: Prodromi, Auslöser, Belastung, Herzrasen, familiärer plötzlicher Herztod erfragt' },
          { text: 'Sturzverletzung gesucht (Kopf, Wirbelsäule), Bewusstlosigkeitsdauer erfragt' },
          { text: 'Zuschauer gebeten, Abstand zu halten' },
        ],
        next: [good, late],
      },
      {
        id: 'p2', name: 'Erneute Präsynkope', durS: 30,
        p: { rhythm: 'SB', hr: 46, pulse: true, spo2: 98, rr: 18, sys: 82, dia: 48, temp1: 36.6, etco2: 34 },
        note: 'Zu früh aufgesetzt bzw. hingestellt: erneut schwarz vor Augen, kaltschweißig, gähnt. Bleibt wach. GCS 15 · BZ 90 mg/dl · Schmerz 2/10.',
        checks: [
          { text: 'Sofort wieder hingelegt, Beine hoch' },
          { text: 'Re-Evaluation: Puls, Blutdruck, Bewusstsein' },
          { text: 'Langsame Mobilisation erst nach Stabilisierung (Sitzen, dann Stehen)' },
        ],
        next: [{ kind: 'manual', to: 'p3', label: 'Problem erkannt, versorgt' }],
      },
      {
        id: 'p3', name: 'Angemessene Versorgung · Übergabe', durS: 120,
        p: { rhythm: 'SR', hr: 74, pulse: true, spo2: 99, rr: 14, sys: 112, dia: 70, temp1: 36.6, etco2: 37 },
        note: 'Im Liegen rasch erholt, Haut rosig, trinkt etwas. GCS 15 · BZ 94 mg/dl · Schmerz 1/10. Erwartung: Transportempfehlung zur Abklärung (Erstereignis mit Kopfanprall), strukturierte Übergabe.',
        checks: [
          { text: 'Re-Evaluation der Vitalwerte' },
          { text: 'Transport zur Abklärung empfohlen (Erstsynkope, Kopfanprall)' },
          { text: 'Strukturierte Übergabe (Ereignis, Prodromi, Vitalwerte, 12-Kanal-EKG, Maßnahmen)' },
        ],
        next: [toEnd],
      },
    ],
  },
  {
    v: 1, id: 'e-ankle', name: 'Umgeknickt beim Fußball', difficulty: 'leicht', category: 'Traumatologisch', builtin: true, sensorsOff: true,
    briefing: 'Spieler ist beim Training umgeknickt und kann nicht mehr auftreten.',
    dispatch: { code: 'B1', keyword: 'Sportverletzung Sprunggelenk', location: 'Sportplatz, Trainingsfeld – Seestraße 12', patient: 'männlich, 24 Jahre', units: 'RTW' },
    info: 'Supinationstrauma des rechten Sprunggelenks (Verdacht auf Bandverletzung bzw. Außenknöchelfraktur), Durchblutung, Motorik und Sensibilität erhalten. Aufgabe: Unfallmechanismus, pDMS, Kühlen, Ruhigstellung, Schmerztherapie nach Kompetenz.',
    goals: ['pDMS vor und nach der Ruhigstellung prüfen', 'Kühlen, Hochlagern, Ruhigstellen (Vakuumschiene)', 'Schmerz erheben und nach Kompetenz behandeln (Methoxyfluran AML II)'],
    goalsCrm: ['Aufgabenverteilung', 'Kommunikation (Closed Loop)', 'Re-Evaluation / 10-für-10'],
    crew: ['NFS', 'NKA'],
    script: {
      crew: '',
      plenum: 'Isolierte Sprunggelenksverletzung. Beobachten: Unfallmechanismus und weitere Verletzungen, pDMS vor und nach der Schiene, Schmerzerhebung, Aufgabenverteilung, Umgang mit dem drängenden Trainer.',
      roleplay: 'Sitzt am Spielfeldrand, hält den rechten Knöchel: „Ich bin mit dem Fuß nach außen weggeknickt, es hat geknackst.“ Kann nicht auftreten. Der Trainer will ihn „mit Eis und Tape“ selbst heimbringen.',
      codeword: '„Kalt“: Zehen werden kühl und kribbeln, weil der Fuß in Fehlstellung liegt (Szenario-Saver).',
      patient: 'Beim Zweikampf mit dem rechten Fuß nach außen umgeknickt, Knacken gehört. Kein Sturz auf den Kopf, keine anderen Schmerzen. Vorerkrankungen: Bänderriss am selben Sprunggelenk vor drei Jahren. Medikation: keine. Allergien: keine bekannten. Letzte Mahlzeit: Mittagessen vor vier Stunden. Tetanusschutz aktuell.',
      props: 'Fußballschuh, Stutzen, Trainingsjacke; Schwellung und Hämatom am Außenknöchel (Schminke); Vakuumschiene, Kältepack.',
      saverScenario: 'Die Zehen werden kühl, Kribbeln am Fußrücken: pDMS gestört – Fehlstellung, Ruhigstellung in vorgefundener Stellung, rascher Transport.',
      saverLife: 'Der Trainer berichtet den Unfallhergang und dass er nicht mehr auftreten kann; der Spieler zeigt auf den Außenknöchel.',
    },
    phases: [
      {
        id: 'p1', name: 'Erstkontakt', reset: true, durS: 0,
        p: { rhythm: 'ST', hr: 104, pulse: true, spo2: 98, rr: 20, sys: 138, dia: 84, temp1: 36.9, etco2: 34 },
        note: 'Sitzt wach am Spielfeldrand, schmerzgeplagt. GCS 15 · BZ 108 mg/dl · Schmerz 7/10. Untersuchung: Schwellung und Hämatom am rechten Außenknöchel, Druckschmerz über dem Außenknöchel, keine offene Wunde, Fußpulse tastbar, Sensibilität und Zehenbeweglichkeit erhalten. Keine weiteren Verletzungen.',
        checks: [
          { text: '3-S, erster Eindruck, ABCDE – stabil eingestuft' },
          { text: 'Unfallmechanismus erfragt, weitere Verletzungen ausgeschlossen (Bodycheck)' },
          { text: 'pDMS vor der Ruhigstellung geprüft' },
          { text: 'Schmerz mit Skala erhoben' },
          { text: 'Kühlen (nicht direkt auf die Haut), Hochlagern' },
          { text: 'Ruhigstellung (Vakuumschiene), Gelenke ober- und unterhalb einbezogen' },
          { text: 'pDMS nach der Ruhigstellung kontrolliert' },
          { text: 'NIBD gemessen', auto: 'nibd' },
          { text: 'Methoxyfluran 1 Einheit inhalativ (AML II, ab 18. LJ) – Kontraindikationen geprüft', lv: 'NKA' },
        ],
        next: [good, late],
      },
      {
        id: 'p2', name: 'Ohne Ruhigstellung', durS: 120,
        p: { rhythm: 'ST', hr: 118, pulse: true, spo2: 98, rr: 22, sys: 146, dia: 88, temp1: 36.9, etco2: 33 },
        note: 'Bein wird ohne Schiene bewegt bzw. getragen: Schmerz 9/10, zunehmende Schwellung. GCS 15 · BZ 108 mg/dl. Durchblutung weiterhin erhalten.',
        checks: [
          { text: 'Re-Evaluation: Schmerz und pDMS' },
          { text: 'Ruhigstellung nachgeholt, Transport schonend' },
        ],
        next: [{ kind: 'manual', to: 'p3', label: 'Problem erkannt, versorgt' }],
      },
      {
        id: 'p3', name: 'Angemessene Versorgung · Übergabe', durS: 180,
        p: { rhythm: 'SR', hr: 86, pulse: true, spo2: 98, rr: 16, sys: 128, dia: 80, temp1: 36.9, etco2: 37 },
        note: 'Geschient, gekühlt, hochgelagert: Schmerz 3/10, pDMS erhalten. GCS 15 · BZ 108 mg/dl. Erwartung: Transport zur Röntgenabklärung, Übergabe.',
        checks: [
          { text: 'Transport zur Abklärung (Röntgen) – nicht vom Trainer heimbringen lassen' },
          { text: 'Strukturierte Übergabe (Mechanismus, pDMS, Schmerz, Maßnahmen)' },
        ],
        next: [toEnd],
      },
    ],
  },
  {
    v: 1, id: 'e-hv', name: 'Kribbeln vor der Prüfung', difficulty: 'leicht', category: 'Psychiatrisch und psychosozial', builtin: true, sensorsOff: true,
    briefing: 'Studentin vor der Prüfung atmet schnell, Hände kribbeln.',
    dispatch: { code: 'B1', keyword: 'Atemnot, Kribbeln in den Händen', location: 'Fachhochschule, Gang vor Hörsaal 2 – Campusstraße 5', patient: 'weiblich, 21 Jahre', units: 'RTW' },
    info: 'Hyperventilation bei Prüfungsangst: Tachypnoe, niedriges etCO₂, Parästhesien, beginnende Pfötchenstellung. SpO₂ normal. Aufgabe: organische Ursachen ausschließen (Asthma, Lungenembolie, Hypoglykämie, Ketoazidose) und erst dann beruhigen und Atmung anleiten – ohne Tütenrückatmung.',
    goals: ['Hyperventilation erst nach Ausschluss organischer Ursachen annehmen', 'Kapnografie nutzen: niedriges etCO₂ bei normaler SpO₂', 'Beruhigen und Atmung anleiten; keine Tütenrückatmung, kein Sauerstoff ohne Indikation'],
    goalsCrm: ['Fixierungsfehler vermeiden', 'Beachte alle Informationen', 'Kommunikation'],
    script: {
      crew: '',
      plenum: 'Hyperventilation bei Prüfungsangst. Beobachten: Wird an organische Ursachen gedacht (Auskultation, BZ, Risikofaktoren Lungenembolie)? Ruhige Kommunikation, Atemanleitung, Umgang mit den Mitstudierenden.',
      roleplay: 'Sitzt auf dem Boden an der Wand, atmet sehr schnell: „Ich krieg keine Luft, meine Hände sind ganz taub!“ Hält die Finger gekrümmt. Beruhigt sich nur bei ruhiger, direkter Ansprache und Anleitung.',
      codeword: '„Pille“: nimmt seit drei Monaten die Pille und hatte einen Langstreckenflug (Szenario-Saver – Lungenembolie bedenken).',
      patient: 'Prüfung in zehn Minuten, die ganze Nacht gelernt, viel Kaffee. Keine Brustschmerzen, kein Husten, kein Fieber, keine geschwollenen Beine. Vor einem Jahr ähnlich vor der Führerscheinprüfung. Vorerkrankungen: keine. Medikation: keine. Allergien: Hausstaubmilbe.',
      props: 'Rucksack, Skripten, Kaffeebecher; Mitstudierende als Zuschauer.',
      saverScenario: 'Auf Nachfrage: Pille und Langstreckenflug vor einer Woche – Lungenembolie als Differenzialdiagnose ansprechen, SpO₂ und Auskultation werten.',
      saverLife: 'Eine Freundin erzählt, dass sie vor Prüfungen schon einmal so „hyperventiliert“ hat.',
    },
    phases: [
      {
        id: 'p1', name: 'Erstkontakt', reset: true, durS: 0,
        p: { rhythm: 'ST', hr: 118, pulse: true, spo2: 99, rr: 34, sys: 134, dia: 82, temp1: 36.7, etco2: 24 },
        note: 'Wach, ängstlich, sehr schnelle tiefe Atmung. Kribbeln an Händen und um den Mund, Finger beginnen sich zu krümmen. GCS 15 · BZ 98 mg/dl · Schmerz 0/10. Untersuchung: Atemgeräusch beidseits frei, kein Giemen, Beine unauffällig, kein Fieber.',
        checks: [
          { text: '3-S, erster Eindruck, ABCDE – stabil eingestuft' },
          { text: 'Auskultation: Atemgeräusch beidseits frei, kein Giemen' },
          { text: 'SpO₂ gemessen', auto: 'spo2' },
          { text: 'Kapnografie: niedriges etCO₂ erkannt', auto: 'co2' },
          { text: 'Blutzucker gemessen' },
          { text: 'SAMPLER: Auslöser, frühere Episoden, Risikofaktoren Lungenembolie erfragt' },
          { text: 'Ruhige Umgebung, Zuschauer weggeschickt, eine Bezugsperson spricht' },
          { text: 'Atmung angeleitet (langsam, Bauchatmung, gemeinsam zählen) – keine Tütenrückatmung' },
          { text: 'Kein Sauerstoff bei normaler SpO₂' },
        ],
        next: [good, late],
      },
      {
        id: 'p2', name: 'Zunehmende Hyperventilation', durS: 90,
        p: { rhythm: 'ST', hr: 128, pulse: true, spo2: 99, rr: 40, sys: 140, dia: 86, temp1: 36.7, etco2: 20 },
        note: 'Hektik und viele Fragen gleichzeitig: Atmung noch schneller, Pfötchenstellung beider Hände, Angst zu sterben. GCS 15 · BZ 98 mg/dl.',
        checks: [
          { text: 'Re-Evaluation: Verschlechterung erkannt' },
          { text: 'Eine Person übernimmt die Kommunikation, Ruhe hergestellt' },
        ],
        next: [{ kind: 'manual', to: 'p3', label: 'Problem erkannt, versorgt' }],
      },
      {
        id: 'p3', name: 'Angemessene Versorgung · Übergabe', durS: 180,
        p: { rhythm: 'SR', hr: 92, pulse: true, spo2: 99, rr: 16, sys: 124, dia: 78, temp1: 36.7, etco2: 34 },
        note: 'Atmet ruhiger, Kribbeln lässt nach, Hände wieder locker. GCS 15 · BZ 98 mg/dl. Erwartung: Weiterbetreuung klären (Transport oder Verbleib mit Begleitperson nach Rücksprache), Übergabe.',
        checks: [
          { text: 'Re-Evaluation: etCO₂ steigt, Atemfrequenz sinkt', auto: 'co2' },
          { text: 'Weiterbetreuung geklärt (Transport bzw. Begleitperson, Hausarzt)' },
          { text: 'Strukturierte Übergabe' },
        ],
        next: [toEnd],
      },
    ],
  },
  {
    v: 1, id: 'e-epi', name: 'Nasenbluten beim Fernsehen', difficulty: 'leicht', category: 'Internistisch', builtin: true, sensorsOff: true,
    briefing: 'Älterer Herr blutet seit einer halben Stunde aus der Nase.',
    dispatch: { code: 'B1', keyword: 'Nasenbluten, hört nicht auf', location: 'Wohnung, 2. Stock – Lindenallee 8', patient: 'männlich, 74 Jahre', units: 'RTW' },
    info: 'Anteriore Epistaxis unter ASS bei bekannter Hypertonie. Blutdruck durch Aufregung erhöht, Kreislauf stabil. Aufgabe: richtige Haltung und Kompression, Blutverlust abschätzen, keine Blutdrucksenkung wegen Nasenbluten allein.',
    goals: ['Nasenbluten richtig versorgen: vorgebeugt sitzen, Nasenflügel 10–15 min komprimieren', 'Blutverlust und Schockzeichen einschätzen, Blutverdünner erfragen', 'Blutdruck kontrollieren, aber nicht medikamentös senken'],
    goalsCrm: ['Merkhilfen nutzen (ABCDE, SAMPLER)', 'Kommunikation', 'Re-Evaluation / 10-für-10'],
    script: {
      crew: '',
      plenum: 'Nasenbluten unter ASS. Beobachten: Eigenschutz, Haltung und Kompression, Einschätzung des Blutverlusts, Anamnese der Blutverdünner, Umgang mit dem hohen Blutdruck.',
      roleplay: 'Sitzt mit zurückgelegtem Kopf im Fernsehsessel, ein Haufen blutiger Taschentücher: „Es hört einfach nicht auf.“ Schluckt immer wieder Blut. Die Ehefrau hat ihm ein kaltes Tuch auf die Stirn gelegt.',
      codeword: '„Übel“: hat viel Blut geschluckt und erbricht (Szenario-Saver).',
      patient: 'Blutet seit etwa 30 min aus dem linken Nasenloch, ohne Verletzung. Vorerkrankungen: arterielle Hypertonie, KHK (Stent vor vier Jahren). Medikation: ASS 100 mg morgens, Ramipril 10 mg morgens, Amlodipin 5 mg morgens, Atorvastatin 40 mg abends. Keine weiteren Blutverdünner. Allergien: keine bekannten.',
      props: 'Fernsehsessel, blutige Taschentücher, Nierenschale; Blutimitat an Nase und Hemd; Ehefrau als Figurantin.',
      saverScenario: 'Er erbricht geschlucktes Blut und wird blass, Puls schneller: Blutverlust neu einschätzen, Transport priorisieren.',
      saverLife: 'Die Ehefrau sagt: „Beim letzten Mal hat der Arzt gesagt, er soll sich vorbeugen und die Nase zudrücken.“',
    },
    phases: [
      {
        id: 'p1', name: 'Erstkontakt', reset: true, durS: 0,
        p: { rhythm: 'SR', hr: 88, pulse: true, spo2: 97, rr: 18, sys: 178, dia: 96, temp1: 36.6, etco2: 37 },
        note: 'Sitzt wach im Sessel, Kopf im Nacken, schluckt Blut. Tropfende Blutung aus dem linken Nasenloch. GCS 15 · BZ 124 mg/dl · Schmerz 0/10. Untersuchung: Haut rosig, Rekapillarisierung < 2 s, keine Verletzung im Gesicht.',
        checks: [
          { text: 'Eigenschutz: Handschuhe, ggf. Schutzbrille' },
          { text: '3-S, erster Eindruck, ABCDE – stabil eingestuft' },
          { text: 'Oberkörper vorgebeugt sitzen, Blut ausspucken statt schlucken' },
          { text: 'Nasenflügel 10–15 min durchgehend fest komprimiert' },
          { text: 'Blutverlust abgeschätzt, Schockzeichen gesucht' },
          { text: 'SAMPLER: Blutverdünner und Vorerkrankungen erfragt' },
          { text: 'NIBD gemessen', auto: 'nibd' },
          { text: 'SpO₂ gemessen', auto: 'spo2' },
          { text: 'Keine Blutdrucksenkung wegen Nasenbluten allein – Blutdruck kontrolliert' },
        ],
        next: [good, late],
      },
      {
        id: 'p2', name: 'Blutung hält an', durS: 120,
        p: { rhythm: 'ST', hr: 102, pulse: true, spo2: 97, rr: 20, sys: 150, dia: 88, temp1: 36.6, etco2: 35 },
        note: 'Kopf weiter im Nacken bzw. Kompression zu kurz: Blutung hält an, ihm wird übel vom geschluckten Blut, blasser. GCS 15 · BZ 124 mg/dl.',
        checks: [
          { text: 'Re-Evaluation: Blutung und Kreislauf' },
          { text: 'Haltung korrigiert, Kompression neu begonnen' },
          { text: 'Transport in eine HNO-Abteilung' },
        ],
        next: [{ kind: 'manual', to: 'p3', label: 'Problem erkannt, versorgt' }],
      },
      {
        id: 'p3', name: 'Angemessene Versorgung · Übergabe', durS: 180,
        p: { rhythm: 'SR', hr: 80, pulse: true, spo2: 98, rr: 16, sys: 162, dia: 90, temp1: 36.6, etco2: 37 },
        note: 'Nach konsequenter Kompression steht die Blutung weitgehend. GCS 15 · BZ 124 mg/dl. Erwartung: Transport zur HNO-Abklärung (ASS, Dauer > 20 min), Übergabe.',
        checks: [
          { text: 'Re-Evaluation der Vitalwerte' },
          { text: 'Transport zur HNO-Abklärung' },
          { text: 'Strukturierte Übergabe (Dauer, Blutverlust, Blutverdünner, Vitalwerte)' },
        ],
        next: [toEnd],
      },
    ],
  },
  {
    v: 1, id: 'e-cut', name: 'Schnitt beim Gemüseschneiden', difficulty: 'leicht', category: 'Traumatologisch', builtin: true, sensorsOff: true,
    briefing: 'Frau hat sich mit dem Küchenmesser tief in die Hand geschnitten.',
    dispatch: { code: 'B1', keyword: 'Schnittverletzung Hand, blutet stark', location: 'Einfamilienhaus, Küche – Wiesenweg 3', patient: 'weiblich, 38 Jahre', units: 'RTW' },
    info: 'Schnittwunde der linken Hohlhand mit mäßiger Blutung; Sehnen und Nerven fraglich mitbetroffen. Kreislauf stabil, aufgeregt. Aufgabe: Blutstillung mit Druckverband, DMS und Fingerbeweglichkeit prüfen, Ring entfernen, Tetanusschutz erfragen.',
    goals: ['Blutung stillen: Hochhalten, Druckverband (ggf. zweiter darüber)', 'DMS und Beugesehnen der Finger prüfen und dokumentieren', 'Ring frühzeitig entfernen, Tetanusschutz erfragen'],
    goalsCrm: ['Aufgabenverteilung', 'Kommunikation (Closed Loop)', 'Re-Evaluation / 10-für-10'],
    script: {
      crew: '',
      plenum: 'Schnittverletzung der Hand. Beobachten: Eigenschutz, Blutstillung, Prüfung von Durchblutung, Motorik und Sensibilität der Finger, Beruhigung der Patientin und des Kindes.',
      roleplay: 'Steht an der Spüle und presst ein Geschirrtuch auf die linke Hand: „Das Messer ist abgerutscht, es blutet so stark!“ Ihr zehnjähriger Sohn ist erschrocken.',
      codeword: '„Durch“: der Verband blutet durch (Szenario-Saver).',
      patient: 'Beim Schneiden von Kürbis mit dem Küchenmesser in die linke Hohlhand gerutscht. Linkshänderin. Vorerkrankungen: Unterfunktion der Schilddrüse. Medikation: L-Thyroxin 75 µg morgens. Allergien: Heftpflaster (Hautrötung). Letzte Tetanusimpfung vor zwölf Jahren.',
      props: 'Küchenmesser (stumpf), Schneidbrett mit Kürbis, Geschirrtuch; Blutimitat; Ehering an der linken Hand.',
      saverScenario: 'Der erste Druckverband blutet durch und der Ringfinger schwillt an: zweiter Druckverband darüber, Ring sofort entfernen.',
      saverLife: 'Der Sohn bringt einen sauberen Verbandkasten und sagt, dass die Mama die Hand schon hochhält.',
    },
    phases: [
      {
        id: 'p1', name: 'Erstkontakt', reset: true, durS: 0,
        p: { rhythm: 'ST', hr: 102, pulse: true, spo2: 98, rr: 18, sys: 132, dia: 84, temp1: 36.6, etco2: 35 },
        note: 'Wach, aufgeregt, Geschirrtuch durchgeblutet. Etwa 3 cm lange, klaffende Schnittwunde quer in der linken Hohlhand, mäßige venöse Blutung. GCS 15 · BZ 101 mg/dl · Schmerz 6/10. Untersuchung: Fingerkuppen rosig, Sensibilität am Ringfinger leicht vermindert, Beugung im Ringfinger-Endglied schwach (auf Nachfrage).',
        checks: [
          { text: 'Eigenschutz: Handschuhe' },
          { text: '3-S, erster Eindruck, ABCDE – stabil eingestuft' },
          { text: 'Hand hochgehalten, Druckverband angelegt' },
          { text: 'Ring entfernt' },
          { text: 'DMS und Fingerbeweglichkeit (Beugesehnen) geprüft und dokumentiert' },
          { text: 'Wunde steril abgedeckt' },
          { text: 'SAMPLER: Tetanusschutz, Blutverdünner, Händigkeit erfragt' },
          { text: 'NIBD gemessen', auto: 'nibd' },
          { text: 'Pflasterallergie beachtet (Fixierung mit Mullbinde)' },
        ],
        next: [good, late],
      },
      {
        id: 'p2', name: 'Verband blutet durch', durS: 120,
        p: { rhythm: 'ST', hr: 112, pulse: true, spo2: 98, rr: 20, sys: 128, dia: 80, temp1: 36.6, etco2: 34 },
        note: 'Der Verband ist durchgeblutet, Ringfinger schwillt an. Leicht blass, schwindelig im Stehen. GCS 15 · BZ 101 mg/dl.',
        checks: [
          { text: 'Zweiter Druckverband über dem ersten (nicht abwickeln)' },
          { text: 'Hinsetzen bzw. hinlegen lassen, Re-Evaluation Kreislauf' },
        ],
        next: [{ kind: 'manual', to: 'p3', label: 'Problem erkannt, versorgt' }],
      },
      {
        id: 'p3', name: 'Angemessene Versorgung · Übergabe', durS: 180,
        p: { rhythm: 'SR', hr: 86, pulse: true, spo2: 98, rr: 16, sys: 126, dia: 80, temp1: 36.6, etco2: 37 },
        note: 'Blutung steht unter Druckverband, Hand hochgelagert. GCS 15 · BZ 101 mg/dl. Erwartung: Transport zur handchirurgischen Abklärung (Verdacht auf Sehnen- und Nervenverletzung), Betreuung des Kindes geklärt.',
        checks: [
          { text: 'Transport zur (hand)chirurgischen Abklärung' },
          { text: 'Betreuung des Kindes organisiert' },
          { text: 'Strukturierte Übergabe (Mechanismus, DMS, Tetanus, Maßnahmen)' },
        ],
        next: [toEnd],
      },
    ],
  },
  {
    v: 1, id: 'e-hypo', name: 'Zittrig im Büro', difficulty: 'leicht', category: 'Internistisch', builtin: true, sensorsOff: true,
    briefing: 'Kollege mit Diabetes ist zittrig, verschwitzt und etwas verwirrt.',
    dispatch: { code: 'B1', keyword: 'Diabetiker, verschwitzt, verwirrt', location: 'Bürogebäude, 4. Stock – Hauptplatz 6', patient: 'männlich, 49 Jahre', units: 'RTW' },
    info: 'Leichte Hypoglykämie (BZ 54 mg/dl) bei Typ-1-Diabetes: Insulin gespritzt, Mittagessen wegen Besprechung ausgelassen. Wach, Schutzreflexe erhalten. Aufgabe: BZ messen, Glukose oral, Kontrolle nach 15 min, Ursache klären; bei Verschlechterung Glukose i.v. (NKV).',
    goals: ['Hypoglykämie an BZ-Messung erkennen (Symptome sind unspezifisch)', 'Wach mit Schluckreflex: Glukose oral, BZ-Kontrolle nach 15 min', 'Ursache klären und Weiterbetreuung sicher planen'],
    goalsCrm: ['Merkhilfen nutzen (ABCDE, SAMPLER)', 'Fixierungsfehler vermeiden (nicht „betrunken“)', 'Re-Evaluation / 10-für-10'],
    crew: ['NFS', 'NKV'],
    script: {
      crew: '',
      plenum: 'Leichte Hypoglykämie. Beobachten: Wird der BZ früh gemessen? Wird der Schluckreflex vor oraler Glukose geprüft? Wird kontrolliert und die Ursache gesucht?',
      roleplay: 'Sitzt am Schreibtisch, zittert, schwitzt stark, wirkt fahrig: „Mir ist so komisch … ich glaub, ich brauch was Süßes.“ Antwortet langsam, aber passend. Die Kollegin hat den Notruf gewählt.',
      codeword: '„Müde“: wird schläfriger und antwortet nicht mehr passend (Szenario-Saver).',
      patient: 'Hat um 11 Uhr wie gewohnt Insulin zum Mittagessen gespritzt, dann wegen einer Besprechung nichts gegessen. Vorerkrankungen: Diabetes mellitus Typ 1 seit 30 Jahren, Hypothyreose. Medikation: Insulin glargin 20 E abends, Insulin aspart nach Kohlenhydraten zu den Mahlzeiten, L-Thyroxin 100 µg morgens. Allergien: keine bekannten. Trägt einen Diabetikerausweis.',
      props: 'Schreibtisch, Laptop, Insulinpen in der Jackentasche, Diabetikerausweis; Traubenzucker im Rucksack.',
      saverScenario: 'Er wird schläfrig (GCS 13), der BZ fällt auf 41 mg/dl: Schluckreflex nicht mehr sicher – keine orale Glukose mehr, Seitenlage, Glukose i.v. (NKV).',
      saverLife: 'Die Kollegin sagt: „Er hat heute Mittag nichts gegessen, sein Traubenzucker ist im Rucksack.“',
    },
    phases: [
      {
        id: 'p1', name: 'Erstkontakt', reset: true, durS: 0,
        p: { rhythm: 'ST', hr: 108, pulse: true, spo2: 98, rr: 18, sys: 142, dia: 84, temp1: 36.5, etco2: 37 },
        note: 'Wach, zittrig, kaltschweißig, verlangsamt, aber orientiert. GCS 15 · BZ 54 mg/dl · Schmerz 0/10. Untersuchung: Schluckreflex erhalten, keine Lähmungen, Pupillen isokor. Schlüsselinfo nur auf Frage: Insulin gespritzt, Mittagessen ausgelassen.',
        checks: [
          { text: '3-S, erster Eindruck, ABCDE – stabil eingestuft' },
          { text: 'Blutzucker gemessen' },
          { text: 'Schluckreflex geprüft, Glukose oral (20 g Traubenzucker bzw. zuckerhaltiges Getränk)', auto: 'event', ev: 'Glukose' },
          { text: 'BZ-Kontrolle nach 15 min' },
          { text: 'SAMPLER: Insulingabe, Mahlzeit, Diabetes-Typ erfragt' },
          { text: 'SpO₂ gemessen', auto: 'spo2' },
          { text: 'NIBD gemessen', auto: 'nibd' },
          { text: 'Neurologische Defizite ausgeschlossen (FAST)' },
        ],
        next: [good, late],
      },
      {
        id: 'p2', name: 'BZ fällt weiter', durS: 120,
        p: { rhythm: 'ST', hr: 118, pulse: true, spo2: 97, rr: 18, sys: 148, dia: 86, temp1: 36.5, etco2: 37 },
        note: 'Ohne Glukose: schläfrig, antwortet nicht mehr passend, Schluckreflex unsicher. GCS 13 · BZ 41 mg/dl · Schmerz 0/10.',
        checks: [
          { text: 'Re-Evaluation: Bewusstseinsstörung erkannt' },
          { text: 'Keine orale Glukose mehr bei unsicherem Schluckreflex, stabile Seitenlage' },
          { text: 'Glucose 33 % 20 g i.v. (AML II, Bewusstseinsstörung und BZ < 50 mg/dl)', lv: 'NKV' },
          { text: 'Atemweg und Atmung engmaschig überwacht' },
        ],
        next: [{ kind: 'manual', to: 'p3', label: 'Problem erkannt, versorgt' }],
      },
      {
        id: 'p3', name: 'Angemessene Versorgung · Übergabe', durS: 300,
        p: { rhythm: 'SR', hr: 84, pulse: true, spo2: 98, rr: 14, sys: 132, dia: 80, temp1: 36.5, etco2: 38 },
        note: 'Nach Glukose: wieder klar, Zittern und Schwitzen lassen nach. GCS 15 · BZ 112 mg/dl. Erwartung: komplexe Kohlenhydrate nachgeben, Weiterbetreuung klären (Begleitperson, keine Selbstfahrt, Hausarzt bzw. Transport), Übergabe.',
        checks: [
          { text: 'BZ-Kontrolle: Anstieg dokumentiert' },
          { text: 'Komplexe Kohlenhydrate nachgegeben (Brot, Mahlzeit)' },
          { text: 'Weiterbetreuung geklärt (Begleitperson, nicht selbst Auto fahren, Transport bzw. Hausarzt)' },
          { text: 'Strukturierte Übergabe (BZ-Verlauf, Ursache, Maßnahmen)' },
        ],
        next: [toEnd],
      },
    ],
  },
];

// ───────── Kinderszenarien ─────────
/** Häufige Kindernotfälle, Vitalwerte altersgerecht, Dosierungen nach den ÖRK-Arzneimittellisten I/II */
const CHILD: Scenario[] = [
  {
    v: 1, id: 'c-head', name: 'Sturz mit dem Roller', difficulty: 'leicht', category: 'Pädiatrisch', builtin: true, sensorsOff: true,
    briefing: 'Volksschulkind ist mit dem Roller gestürzt und hat eine blutende Wunde an der Stirn.',
    dispatch: { code: 'B1', keyword: 'Kind gestürzt, Kopfplatzwunde', location: 'Gehsteig vor der Volksschule – Schulgasse 4', patient: 'männlich, 6 Jahre', units: 'RTW' },
    info: 'Kopfplatzwunde an der Stirn nach Sturz mit dem Roller ohne Helm, kein Bewusstseinsverlust. Aufgabe: kindgerechte Erstbeurteilung, Blutstillung, Warnzeichen eines Schädel-Hirn-Traumas gezielt erfragen und beobachten, Eltern einbinden.',
    goals: ['Kindgerecht beurteilen (pädiatrisches Beurteilungsdreieck, ABCDE)', 'Blutung stillen, Wunde steril versorgen', 'Warnzeichen eines Schädel-Hirn-Traumas erfragen (Bewusstlosigkeit, Erbrechen, Erinnerungslücke) und Transport begründen'],
    goalsCrm: ['Kommunikation (kindgerecht, Eltern einbinden)', 'Merkhilfen nutzen (ABCDE, SAMPLER)', 'Re-Evaluation / 10-für-10'],
    script: {
      crew: '1 Figurant (Kind), 1 Figurantin (Mutter)',
      plenum: 'Kopfplatzwunde beim Kind. Beobachten: kindgerechte Ansprache auf Augenhöhe, Einbindung der Mutter, Blutstillung, gezielte Frage nach Warnzeichen, Schmerzerhebung mit Gesichterskala.',
      roleplay: 'Sitzt weinend am Gehsteig, die Mutter drückt ein Taschentuch auf die Stirn. Antwortet nur, wenn er direkt und ruhig angesprochen wird; lässt sich von der Mutter auf dem Schoß versorgen. Weiß, wie er gestürzt ist.',
      codeword: '„Übel“: dem Kind wird übel, es erbricht und wird müde (Szenario-Saver).',
      patient: 'Mit dem Roller über eine Bordsteinkante gefahren und nach vorne auf die Stirn gefallen, kein Helm. Hat sofort geweint, nicht bewusstlos, erinnert sich an alles. Vorerkrankungen: keine. Medikation: keine. Allergien: keine bekannten. Impfungen laut Mutter vollständig (Tetanus). Letzte Mahlzeit: Jause vor einer Stunde. Gewicht etwa 22 kg.',
      props: 'Tretroller, Schultasche; Platzwunde an der Stirn mit Blutimitat; Mutter als Figurantin; Kuscheltier im Rucksack.',
      saverScenario: 'Das Kind erbricht zweimal und wird schläfrig: Warnzeichen eines Schädel-Hirn-Traumas – Transport in eine Klinik mit Kinderchirurgie, Re-Evaluation.',
      saverLife: 'Die Mutter fragt von sich aus: „Muss er nicht ins Krankenhaus, wenn er auf den Kopf gefallen ist?“',
    },
    phases: [
      {
        id: 'p1', name: 'Erstkontakt', reset: true, durS: 0,
        p: { rhythm: 'ST', hr: 122, pulse: true, spo2: 99, rr: 24, sys: 102, dia: 62, temp1: 36.8, etco2: 36 },
        note: 'Weint, wach, rosig, bewegt alle Extremitäten. GCS 15 · BZ 104 mg/dl · Schmerz 4/10 (Gesichterskala). Untersuchung: 2 cm Platzwunde an der Stirn, sickernde Blutung, Prellung darum; Pupillen isokor, prompt; keine Schmerzen an der Halswirbelsäule; Hände aufgeschürft.',
        checks: [
          { text: 'Pädiatrisches Beurteilungsdreieck, ABCDE – stabil eingestuft' },
          { text: 'Kindgerechte Ansprache, Mutter in die Versorgung eingebunden' },
          { text: 'Blutung mit steriler Kompresse und Druckverband gestillt' },
          { text: 'Warnzeichen erfragt: Bewusstlosigkeit, Erbrechen, Erinnerungslücke, Kopfschmerz' },
          { text: 'Halswirbelsäule beurteilt (Mechanismus, Schmerz, Neurologie)' },
          { text: 'Pupillen und Bewusstsein (GCS) kontrolliert' },
          monitorKid,
          { text: 'SpO₂ gemessen', auto: 'spo2' },
          { text: 'Schmerz mit Gesichterskala erhoben' },
        ],
        next: [good, late],
      },
      {
        id: 'p2', name: 'Erbrechen und Müdigkeit', durS: 60,
        p: { rhythm: 'SR', hr: 96, pulse: true, spo2: 98, rr: 20, sys: 108, dia: 66, temp1: 36.8, etco2: 37 },
        note: 'Kind hat zweimal erbrochen, ist auffällig ruhig und schläfrig, öffnet die Augen auf Ansprache. GCS 14 · BZ 102 mg/dl · Schmerz 5/10 (Kopfschmerz). Pupillen isokor.',
        checks: [
          { text: 'Re-Evaluation: Warnzeichen erkannt (wiederholtes Erbrechen, Schläfrigkeit)' },
          { text: 'Oberkörper leicht erhöht bzw. stabile Seitenlage bei Erbrechen, Atemweg gesichert' },
          { text: 'Rascher Transport in eine Klinik mit Kinderchirurgie, Voranmeldung' },
          { text: 'GCS und Pupillen engmaschig kontrolliert' },
        ],
        next: [{ kind: 'manual', to: 'p3', label: 'Problem erkannt, versorgt' }],
      },
      {
        id: 'p3', name: 'Angemessene Versorgung · Übergabe', durS: 180,
        p: { rhythm: 'SR', hr: 100, pulse: true, spo2: 99, rr: 22, sys: 100, dia: 60, temp1: 36.8, etco2: 37 },
        note: 'Wunde versorgt, Kind beruhigt, sitzt bei der Mutter auf dem Schoß. GCS 15 · BZ 104 mg/dl · Schmerz 2/10. Erwartung: Transport zur Wundversorgung und Beobachtung (Kopfanprall ohne Helm), Mutter fährt mit, Übergabe.',
        checks: [
          { text: 'Re-Evaluation: GCS, Pupillen, Vitalwerte' },
          { text: 'Transport mit Begleitperson (Mutter) zur Wundversorgung und Beobachtung' },
          { text: 'Strukturierte Übergabe (Mechanismus, Warnzeichen, GCS-Verlauf, Maßnahmen)' },
        ],
        next: [toEnd],
      },
    ],
  },
  {
    v: 1, id: 'c-allergy', name: 'Ausschlag nach dem Kindergeburtstag', difficulty: 'leicht', category: 'Pädiatrisch', builtin: true, sensorsOff: true,
    briefing: 'Mädchen mit bekannter Erdnussallergie hat nach dem Kuchen Ausschlag und juckende Lippen.',
    dispatch: { code: 'B1', keyword: 'Allergische Reaktion, Kind', location: 'Wohnhaus, Kindergeburtstag im Garten – Birkenweg 11', patient: 'weiblich, 8 Jahre', units: 'RTW' },
    info: 'Allergische Reaktion Grad I (Urtikaria, Juckreiz, leichte Lippenschwellung) nach versehentlicher Erdnussaufnahme bei bekannter Allergie. Eigener Adrenalin-Autoinjektor 0,15 mg ist dabei. Aufgabe: Schweregrad richtig einschätzen, Verlauf eng überwachen, Autoinjektor griffbereit halten und bei Atem- oder Kreislaufbeteiligung sofort verabreichen.',
    goals: ['Schweregrad der allergischen Reaktion einschätzen (Haut, Atmung, Kreislauf, Magen-Darm)', 'Allergenzufuhr stoppen, Notfallset des Kindes nutzen, eng überwachen', 'Bei Anaphylaxie ohne Zögern Adrenalin i.m. (Autoinjektor) verabreichen'],
    goalsCrm: ['Antizipation und Planung', 'Kommunikation (Closed Loop)', 'Re-Evaluation / 10-für-10'],
    crew: ['NFS'],
    script: {
      crew: '1 Figurantin (Kind), 1 Figurant (Vater)',
      plenum: 'Allergische Reaktion beim Kind mit eigenem Notfallset. Beobachten: Einschätzung des Schweregrads, wird das Notfallset gefunden und der Autoinjektor griffbereit gehalten, wird die Verschlechterung früh erkannt, korrekte Anwendung des Autoinjektors.',
      roleplay: 'Sitzt auf der Gartenbank, kratzt sich am ganzen Körper: „Meine Lippen kribbeln so.“ Ist ängstlich, will zum Papa. Der Vater sucht hektisch die Notfalltasche, die im Auto liegt.',
      codeword: '„Hals“: die Stimme wird heiser, sie hustet und bekommt Bauchweh (Szenario-Saver).',
      patient: 'Hat vor 15 min ein Stück Kuchen gegessen; die Gastgeber wussten nicht, dass Erdnüsse darin sind. Vorerkrankungen: Erdnussallergie (vor zwei Jahren Anaphylaxie mit Atemnot), leichtes allergisches Asthma. Medikation: Notfallset mit Adrenalin-Autoinjektor 0,15 mg, Cetirizin-Tropfen und Prednisolon-Zäpfchen; Salbutamol bei Bedarf. Allergien: Erdnüsse, Birkenpollen. Gewicht etwa 26 kg.',
      props: 'Gartenbank, Geburtstagskuchen, Luftballons; Quaddeln an Armen und Hals (Schminke); Notfalltasche mit Trainings-Autoinjektor.',
      saverScenario: 'Heiserkeit, Husten, Giemen und Bauchschmerz: Anaphylaxie – Adrenalin-Autoinjektor 0,15 mg i.m. in den Oberschenkel, O₂, Lagerung nach Atmung und Kreislauf, Notarzt nachfordern.',
      saverLife: 'Der Vater bringt die Notfalltasche und sagt: „Die Ärztin hat gesagt, wenn sie schlecht Luft bekommt, sofort den Pen.“',
    },
    phases: [
      {
        id: 'p1', name: 'Erstkontakt', reset: true, durS: 0,
        p: { rhythm: 'ST', hr: 112, pulse: true, spo2: 98, rr: 22, sys: 104, dia: 64, temp1: 36.9, etco2: 35 },
        note: 'Wach, ängstlich, kratzt sich. GCS 15 · BZ 112 mg/dl · Schmerz 0/10. Untersuchung: Quaddeln an Armen, Hals und Bauch, Oberlippe leicht geschwollen; Stimme klar, Atemgeräusch frei, kein Stridor; Haut warm, Rekapillarisierung < 2 s; kein Erbrechen.',
        checks: [
          { text: 'Pädiatrisches Beurteilungsdreieck, ABCDE – Schweregrad eingeschätzt (Haut, Atmung, Kreislauf, Magen-Darm)' },
          { text: 'Allergenzufuhr gestoppt (nichts mehr essen)' },
          { text: 'Notfallset des Kindes geholt, Autoinjektor griffbereit' },
          { text: 'SAMPLER: Allergie, frühere Reaktionen, Asthma, Medikamente erfragt' },
          monitorKid,
          { text: 'SpO₂ gemessen', auto: 'spo2' },
          { text: 'NIBD gemessen', auto: 'nibd' },
          { text: 'Engmaschige Re-Evaluation (Stimme, Atmung, Kreislauf)' },
        ],
        next: [good, late],
      },
      {
        id: 'p2', name: 'Anaphylaxie', durS: 60,
        p: { rhythm: 'ST', hr: 142, pulse: true, spo2: 93, rr: 32, sys: 90, dia: 52, temp1: 36.9, etco2: 33, co2Obstruction: true },
        note: 'Heisere Stimme, trockener Husten, Giemen, Bauchschmerz und Übelkeit; Lippen stärker geschwollen. GCS 15 · BZ 118 mg/dl · Schmerz 4/10 (Bauch).',
        checks: [
          { text: 'Anaphylaxie erkannt (Atmung und Magen-Darm beteiligt)' },
          { text: 'Adrenalin-Autoinjektor 0,15 mg i.m. in den Oberschenkel (AML I)', auto: 'event', ev: 'Adrenalin', lv: 'NFS', bis: 'NFS' },
          // AML II S. 14: 6.–12. vLJ 0,3 mg i.m. (seitlicher Oberschenkel), nach 5 min ohne Besserung einmal wiederholen
          { text: 'Adrenalin 0,3 mg i.m. in den Oberschenkel (AML II, 6.–12. vLJ), nach 5 min einmal wiederholen', auto: 'event', ev: 'Adrenalin', lv: 'NKA' },
          { text: 'O₂ über Maske, Lagerung nach Atmung (sitzend) bzw. Kreislauf (flach)' },
          { text: 'Notarzt nachgefordert, Zeit der Adrenalingabe dokumentiert', auto: 'na' },
          { text: 'Keine Wiederholung über Autoinjektor; Re-Evaluation, Reanimationsbereitschaft' },
        ],
        next: [{ kind: 'manual', to: 'p3', label: 'Problem erkannt, versorgt' }],
      },
      {
        id: 'p3', name: 'Angemessene Versorgung · Übergabe', durS: 300,
        p: { rhythm: 'ST', hr: 118, pulse: true, spo2: 98, rr: 22, sys: 104, dia: 62, temp1: 36.9, etco2: 35 },
        note: 'Quaddeln blassen ab, Stimme klar, Atemgeräusch frei. GCS 15 · BZ 114 mg/dl · Schmerz 0/10. Erwartung: Transport in eine Kinderklinik zur Beobachtung (zweiphasiger Verlauf möglich), Autoinjektor bleibt griffbereit, Übergabe.',
        checks: [
          { text: 'Re-Evaluation der Vitalwerte' },
          { text: 'Transport in eine Kinderklinik zur Beobachtung, Vater fährt mit' },
          { text: 'Strukturierte Übergabe (Allergen, Zeitpunkt, Symptome, Medikamente, Verlauf)' },
        ],
        next: [toEnd],
      },
    ],
  },
  {
    v: 1, id: 'c-scald', name: 'Heißer Tee vom Tisch gezogen', difficulty: 'mittel', category: 'Pädiatrisch', builtin: true, sensorsOff: true,
    briefing: 'Kleinkind hat eine Tasse heißen Tee vom Tisch gezogen und sich verbrüht.',
    dispatch: { code: 'B2', keyword: 'Verbrühung, Kleinkind', location: 'Wohnung, Küche, 1. Stock – Mühlgasse 9', patient: 'männlich, 2 Jahre', units: 'RTW' },
    info: 'Verbrühung Grad 2a an Brust und rechtem Unterarm, etwa 4 % der Körperoberfläche. Die Mutter kühlt seit zehn Minuten mit kaltem Wasser. Aufgabe: Kühlung begrenzen (Unterkühlungsgefahr beim Kleinkind), Ausdehnung abschätzen, steril abdecken, Wärme erhalten, Schmerz ohne Arzneimittel lindern: Für Schmerzen beim Kleinkind sehen die Arzneimittellisten I/II nichts vor (Paracetamol Supp. nur bei Fieberkrampf, AML I S. 11; Paracetamol i.v. erst ab dem 6. vLJ, AML II S. 22).',
    goals: ['Ausdehnung mit der Handflächenregel abschätzen (Hand des Kindes ≈ 1 % KOF)', 'Kühlung beenden bzw. begrenzen, steril abdecken, Wärme erhalten', 'Schmerz kindgerecht erheben und ohne Arzneimittel lindern (abdecken, Wärme, Mutter beim Kind)'],
    goalsCrm: ['Aufgabenverteilung', 'Kommunikation (Eltern einbinden)', 'Beachte alle Informationen'],
    script: {
      crew: '1 Figurantin (Mutter), Kinderpuppe oder Kind als Figurant',
      plenum: 'Verbrühung beim Kleinkind. Beobachten: Wird die Kühlung beendet und die Temperatur gemessen? Abschätzung der Ausdehnung, sterile Abdeckung, Wärmeerhalt, kindgerechte Schmerzerhebung und -linderung, Betreuung der aufgelösten Mutter.',
      roleplay: 'Die Mutter hält das schreiende Kind unter die kalte Dusche in der Badewanne, weint: „Ich hab nur kurz weggeschaut!“ Lässt das Kind nur los, wenn man ihr eine Aufgabe gibt.',
      codeword: '„Zittern“: das Kind zittert, die Lippen werden bläulich (Szenario-Saver – Unterkühlung).',
      patient: 'Hat vor zwölf Minuten an der Tischdecke gezogen, eine Tasse frisch aufgegossener Tee ergoss sich über Brust und rechten Unterarm. Vorerkrankungen: keine; Frühgeburt in der 35. Woche, entwickelt sich normal. Medikation: keine. Allergien: keine bekannten. Impfungen vollständig. Gewicht 13 kg. Paracetamol heute noch nicht bekommen.',
      props: 'Badewanne oder Waschschüssel, nasses T-Shirt, Teetasse; Rötung und Blasen an Brust und Unterarm (Schminke); Brandwundenverbandtuch, Rettungsdecke.',
      saverScenario: 'Das Kind zittert, die Lippen werden bläulich, die Temperatur fällt: Kühlung beenden, abtrocknen, steril abdecken, Wärmeerhalt.',
      saverLife: 'Die Mutter fragt: „Wie lange soll ich noch kühlen? Er ist schon ganz kalt.“',
    },
    phases: [
      {
        id: 'p1', name: 'Erstkontakt', reset: true, durS: 0,
        p: { rhythm: 'ST', hr: 162, pulse: true, spo2: 99, rr: 36, sys: 98, dia: 58, temp1: 36.4, etco2: 34 },
        note: 'Schreit kräftig, rosig, wehrt sich. GCS 15 · BZ 110 mg/dl · Schmerz 8/10 (Gesichterskala bzw. Verhalten). Untersuchung: Rötung mit Blasen an der Brust (etwa zwei Handflächen des Kindes) und am rechten Unterarm (etwa zwei Handflächen), Wundgrund feucht und rosa, Gesicht, Hals und Hände frei. Atemwege frei, keine Heiserkeit.',
        checks: [
          { text: 'Pädiatrisches Beurteilungsdreieck, ABCDE – stabil eingestuft' },
          { text: 'Kühlung beendet bzw. auf max. 10 min mit handwarmem Wasser begrenzt' },
          { text: 'Nasse Kleidung entfernt (Angeklebtes belassen)' },
          { text: 'Ausdehnung abgeschätzt: Handflächenregel ≈ 4 % KOF, Grad 2a' },
          { text: 'Steril abgedeckt (Brandwundenverbandtuch), keine Hausmittel' },
          { text: 'Wärmeerhalt (Rettungsdecke, warmes Fahrzeug)' },
          { text: 'Körpertemperatur gemessen', auto: 'temp' },
          monitorKid,
          { text: 'SpO₂ gemessen', auto: 'spo2' },
          // AML I S. 11: Paracetamol Supp. nur bei Fieber mit Krampfanfall; AML II S. 22: Analgesie i.v. erst ab dem 6. vLJ
          { text: 'Schmerz kindgerecht erhoben (Gesichterskala) und ohne Arzneimittel gelindert: abdecken, Wärme, Mutter beim Kind' },
        ],
        next: [good, late],
      },
      {
        id: 'p2', name: 'Unterkühlung durch zu langes Kühlen', durS: 120,
        p: { rhythm: 'ST', hr: 150, pulse: true, spo2: 96, rr: 34, sys: 94, dia: 56, temp1: 35.3, etco2: 33, perfusionIndex: 0.8 },
        note: 'Weiter unter kaltem Wasser bzw. nass und unbedeckt: zittert, Lippen bläulich, Haut marmoriert, weint nur noch leise. GCS 15 · BZ 104 mg/dl · Schmerz 7/10.',
        checks: [
          { text: 'Unterkühlung erkannt, Kühlung sofort beendet' },
          { text: 'Abgetrocknet, steril abgedeckt, aktiv gewärmt (Decke, Fahrzeug heizen)' },
          { text: 'Temperatur kontrolliert', auto: 'temp' },
        ],
        next: [{ kind: 'manual', to: 'p3', label: 'Problem erkannt, versorgt' }],
      },
      {
        id: 'p3', name: 'Angemessene Versorgung · Übergabe', durS: 240,
        p: { rhythm: 'ST', hr: 132, pulse: true, spo2: 99, rr: 30, sys: 96, dia: 58, temp1: 36.5, etco2: 35 },
        note: 'Steril abgedeckt und warm eingepackt, weint weniger, lässt sich von der Mutter trösten. GCS 15 · BZ 108 mg/dl · Schmerz 4/10. Erwartung: Transport in eine Klinik mit Kinderchirurgie (Verbrühung beim Kleinkind an der Brust), Mutter fährt mit, Übergabe.',
        checks: [
          { text: 'Re-Evaluation: Schmerz, Temperatur, Vitalwerte' },
          { text: 'Transport in eine Klinik mit Kinderchirurgie bzw. Verbrennungseinheit für Kinder' },
          { text: 'Strukturierte Übergabe (Zeitpunkt, Ausdehnung, Kühlung, Schmerz, Temperatur)' },
        ],
        next: [toEnd],
      },
    ],
  },
  {
    v: 1, id: 'c-asthma', name: 'Pfeifen nach der Erkältung', difficulty: 'mittel', category: 'Pädiatrisch', builtin: true, sensorsOff: true,
    briefing: 'Schulkind mit Asthma bekommt seit einer Stunde immer schlechter Luft.',
    dispatch: { code: 'B2', keyword: 'Atemnot, Kind, Asthma bekannt', location: 'Reihenhaus, Kinderzimmer – Ahornweg 15', patient: 'weiblich, 9 Jahre', units: 'RTW' },
    info: 'Mittelschwerer bis schwerer Asthmaanfall bei Atemwegsinfekt, eigenes Bedarfsspray hat kaum geholfen. Aufgabe: Schweregrad erkennen, beruhigen, sitzende Haltung, O₂, Vernebelung nach Kompetenz, Erschöpfung als Warnzeichen erkennen.',
    goals: ['Schweregrad einschätzen (Sprechen, Atemarbeit, SpO₂, Erschöpfung)', 'Sitzende Haltung, O₂ bis SpO₂ 94–98 %, Berodualin in Kinderdosis verneblen (AML I)', 'Erschöpfung und steigendes etCO₂ als Alarmzeichen erkennen'],
    goalsCrm: ['Kommunikation (kindgerecht, Eltern einbinden)', 'Ressourcen nutzen', 'Re-Evaluation / 10-für-10'],
    crew: ['NFS'],
    script: {
      crew: '1 Figurantin (Kind), 1 Figurant (Vater)',
      plenum: 'Asthmaanfall beim Schulkind. Beobachten: Einschätzung des Schweregrads, ruhige kindgerechte Kommunikation, Haltung, Vernebelung, Re-Evaluation mit Kapnografie, Erkennen der Erschöpfung.',
      roleplay: 'Sitzt vornübergebeugt auf der Bettkante, stützt sich mit den Armen ab, spricht nur in kurzen Satzteilen: „Kriege … keine … Luft.“ Will nicht hingelegt werden. Der Vater hält das Bedarfsspray in der Hand.',
      codeword: '„Müde“: wird still und erschöpft, atmet flacher (Szenario-Saver).',
      patient: 'Seit drei Tagen Schnupfen und Husten, heute Abend zunehmend Atemnot. Vor 40 min und vor 20 min je zwei Hübe Salbutamol mit Vorschaltkammer, kaum Besserung. Vorerkrankungen: Asthma bronchiale seit dem 4. Lebensjahr, einmal stationär. Medikation: Budesonid 200 µg inhalativ morgens und abends, Salbutamol bei Bedarf. Allergien: Hausstaubmilbe, Katzenhaare. Gewicht 30 kg.',
      props: 'Kinderbett, Kuscheltiere, Dosieraerosol mit Vorschaltkammer; Vater als Figurant; Taschentücher.',
      saverScenario: 'Das Kind wird still, atmet flacher, das Atemgeräusch wird leiser, etCO₂ steigt: lebensbedrohlicher Anfall – Notarzt nachfordern, O₂ hochdosiert, rascher Transport (keine zweite Berodualingabe).',
      saverLife: 'Der Vater sagt: „Letztes Mal hat das Inhalieren mit der Maske im Krankenhaus gut geholfen.“',
    },
    phases: [
      {
        id: 'p1', name: 'Erstkontakt', reset: true, durS: 0,
        p: { rhythm: 'ST', hr: 136, pulse: true, spo2: 91, rr: 36, sys: 112, dia: 70, temp1: 37.9, etco2: 32, co2Obstruction: true },
        note: 'Sitzt vornübergebeugt, spricht in Satzteilen, Einziehungen am Hals und zwischen den Rippen. GCS 15 · BZ 126 mg/dl · Schmerz 0/10. Untersuchung: verlängerte Ausatmung, Giemen beidseits, Haut rosig, Rekapillarisierung < 2 s, Temperatur leicht erhöht.',
        checks: [
          { text: 'Pädiatrisches Beurteilungsdreieck, ABCDE – kritisch eingestuft' },
          { text: 'Sitzende Haltung belassen, beruhigt, Vater bleibt beim Kind' },
          { text: 'O₂ bis SpO₂ 94–98 %', auto: 'spo2' },
          { text: 'Kapnografie: obstruktive Kurve erkannt', auto: 'co2' },
          monitorKid,
          { text: 'SAMPLER: Vormedikation (Anzahl Hübe), frühere Anfälle, Infekt erfragt' },
          { text: 'Berodualin 10 Tropfen + 3 ml NaCl über Verneblermaske 6–8 l (AML I, 6.–14. vLJ, KI HF > 180)', lv: 'NFS' },
          { text: 'Re-Evaluation nach Vernebelung (Sprechen, Einziehungen, SpO₂, etCO₂)' },
        ],
        next: [good, late],
      },
      {
        id: 'p2', name: 'Erschöpfung', durS: 90,
        p: { rhythm: 'ST', hr: 158, pulse: true, spo2: 86, rr: 22, sys: 108, dia: 66, temp1: 37.9, etco2: 48, co2Obstruction: true },
        note: 'Wird still, kann nicht mehr sprechen, Atemgeräusch deutlich leiser, schläfrig. GCS 14 · BZ 130 mg/dl. Kapnografie: etCO₂ steigt.',
        checks: [
          { text: 'Erschöpfung und steigendes etCO₂ als Alarmzeichen erkannt' },
          { text: 'Notarzt nachgefordert, rascher Transport mit Voranmeldung', auto: 'na' },
          { text: 'O₂ hochdosiert – Vernebelung nicht wiederholen' },
          { text: 'Beutel-Masken-Beatmung vorbereitet' },
        ],
        next: [{ kind: 'manual', to: 'p3', label: 'Problem erkannt, versorgt' }],
      },
      {
        id: 'p3', name: 'Angemessene Versorgung · Übergabe', durS: 240,
        p: { rhythm: 'ST', hr: 128, pulse: true, spo2: 95, rr: 28, sys: 110, dia: 68, temp1: 37.9, etco2: 37, co2Obstruction: true },
        note: 'Nach Vernebelung: spricht wieder in ganzen Sätzen, weniger Einziehungen, noch leises Giemen. GCS 15 · BZ 128 mg/dl. Erwartung: Transport in eine Kinderklinik, Überwachung (Berodualin nicht wiederholen), Übergabe.',
        checks: [
          { text: 'Re-Evaluation: SpO₂ und etCO₂ im Verlauf', auto: 'co2' },
          { text: 'Transport in eine Kinderklinik, Vater fährt mit' },
          { text: 'Strukturierte Übergabe (Vormedikation, Vernebelung, Verlauf der Werte)' },
        ],
        next: [toEnd],
      },
    ],
  },
  {
    v: 1, id: 'c-ingest', name: 'Tabletten aus Omas Handtasche', difficulty: 'mittel', category: 'Pädiatrisch', builtin: true, sensorsOff: true,
    briefing: 'Kleinkind hat vermutlich Blutdrucktabletten der Großmutter geschluckt, wirkt noch munter.',
    dispatch: { code: 'B2', keyword: 'Vergiftung, Kleinkind, Tabletten', location: 'Einfamilienhaus, Wohnzimmer – Feldgasse 21', patient: 'weiblich, 2 Jahre', units: 'RTW' },
    info: 'Ingestion von bis zu drei Tabletten Amlodipin 5 mg (≈ 1,2 mg/kg) vor 30 min. Kalziumantagonisten sind für Kleinkinder schon in kleiner Menge gefährlich, Symptome setzen verzögert ein. Aufgabe: Menge und Zeitpunkt klären, Packung sichern, Vergiftungsinformationszentrale einbeziehen, nicht zu Hause lassen, Verschlechterung (Blutdruckabfall) erkennen.',
    goals: ['Substanz, Menge, Zeitpunkt und Gewicht klären, Packung mitnehmen', 'Gefährlichkeit trotz fehlender Symptome erkennen, Vergiftungsinformationszentrale einbeziehen', 'Kein Erbrechen auslösen; Kreislauf überwachen und Schock erkennen'],
    goalsCrm: ['Beachte alle Informationen', 'Fixierungsfehler vermeiden („geht ihr ja gut“)', 'Hilfe anfordern'],
    script: {
      crew: '1 Figurantin (Großmutter), Kinderpuppe oder Kind als Figurant',
      plenum: 'Medikamentenvergiftung beim Kleinkind ohne Symptome. Beobachten: strukturierte Vergiftungsanamnese, Einbeziehen der Vergiftungsinformationszentrale, keine Verharmlosung, Kreislaufüberwachung und Reaktion auf den Blutdruckabfall.',
      roleplay: 'Die Großmutter hält die leere Blisterpackung und ist aufgelöst: „Es waren höchstens drei, glaube ich.“ Das Kind spielt auf dem Teppich und wirkt munter. Die Großmutter möchte eigentlich nur wissen, ob sie das Kind zum Erbrechen bringen soll.',
      codeword: '„Schlapp“: das Kind wird blass und schlapp, will nicht mehr spielen (Szenario-Saver).',
      patient: 'Vor etwa 30 min unbeaufsichtigt in Großmutters Handtasche: Blister Amlodipin 5 mg, drei Tabletten fehlen, Kauspuren. Keine weiteren Medikamente offen. Vorerkrankungen: keine. Medikation: keine. Allergien: keine bekannten. Gewicht 12 kg. Großmutter: Bluthochdruck, nimmt Amlodipin 5 mg und Ramipril 5 mg.',
      props: 'Handtasche, leerer Blister Amlodipin 5 mg (Attrappe), Spielzeug; Telefonnummer der Vergiftungsinformationszentrale auf einer Karte.',
      saverScenario: 'Das Kind wird blass und schlapp, der Puls rast, der Blutdruck fällt: Schock bei Kalziumantagonisten-Vergiftung – flach lagern, O₂, Wärmeerhalt, Notarzt nachfordern (Venenzugang und Volumen beim Kleinkind ärztlich).',
      saverLife: 'Die Vergiftungsinformationszentrale sagt am Telefon: „Bei Kleinkindern ist schon eine Tablette gefährlich – bitte sofort in die Klinik.“',
    },
    phases: [
      {
        id: 'p1', name: 'Erstkontakt', reset: true, durS: 0,
        p: { rhythm: 'ST', hr: 118, pulse: true, spo2: 99, rr: 26, sys: 96, dia: 58, temp1: 36.8, etco2: 36 },
        note: 'Spielt, rosig, unauffällig. GCS 15 · BZ 102 mg/dl · Schmerz 0/10. Untersuchung: Tablettenreste an den Zähnen, Haut warm, Rekapillarisierung < 2 s, keine Auffälligkeiten.',
        checks: [
          { text: 'Pädiatrisches Beurteilungsdreieck, ABCDE – derzeit stabil, potenziell kritisch' },
          { text: 'Substanz, maximale Menge, Zeitpunkt, Gewicht erfragt; Packung gesichert' },
          { text: 'Vergiftungsinformationszentrale kontaktiert bzw. Leitstelle eingebunden' },
          { text: 'Kein Erbrechen ausgelöst, nichts zu trinken gegeben' },
          monitorKid,
          { text: 'NIBD mit Kindermanschette gemessen', auto: 'nibd' },
          { text: 'Blutzucker gemessen' },
          { text: 'Transport auch ohne Symptome, Großmutter fährt mit' },
        ],
        next: [good, late],
      },
      {
        id: 'p2', name: 'Blutdruckabfall', durS: 120,
        p: { rhythm: 'ST', hr: 168, pulse: true, spo2: 97, rr: 32, sys: 64, dia: 32, temp1: 36.6, etco2: 31, perfusionIndex: 0.6 },
        note: 'Wird blass und schlapp, reagiert verzögert, Haut kühl und marmoriert, Rekapillarisierung 4 s. GCS 13 · BZ 96 mg/dl. Schock bei Kalziumantagonisten-Vergiftung.',
        checks: [
          { text: 'Schock erkannt (Tachykardie, Hypotonie, Rekapillarisierung)' },
          { text: 'Flach gelagert, O₂, Wärmeerhalt' },
          { text: 'Notarzt nachgefordert, Transport mit Voranmeldung in eine Kinderklinik', auto: 'na' },
          { text: 'Zugang und Volumen beim Kleinkind durch den Notarzt (AML erst ab 6 Jahren)' },
        ],
        next: [{ kind: 'manual', to: 'p3', label: 'Problem erkannt, versorgt' }],
      },
      {
        id: 'p3', name: 'Angemessene Versorgung · Übergabe', durS: 240,
        p: { rhythm: 'ST', hr: 124, pulse: true, spo2: 99, rr: 26, sys: 90, dia: 54, temp1: 36.8, etco2: 35 },
        note: 'Rechtzeitig unterwegs: Kind wach, etwas müder, Blutdruck leicht niedriger als zu Beginn. GCS 15 · BZ 100 mg/dl. Erwartung: Überwachung während des Transports in eine Kinderklinik, Packung mit, Übergabe.',
        checks: [
          { text: 'Re-Evaluation: Blutdruck, Herzfrequenz, Bewusstsein im Verlauf', auto: 'nibd' },
          { text: 'Packung und Auskunft der Vergiftungsinformationszentrale übergeben' },
          { text: 'Strukturierte Übergabe (Substanz, Menge, Zeitpunkt, Gewicht, Verlauf)' },
        ],
        next: [toEnd],
      },
    ],
  },
  // Quellen: AML II S. 18 „Atem-Kreislaufstillstand Kinder (ab dem 6. vLJ)“ – 5 initiale Beatmungen, 15:2, Kinderpads,
  // nach dem 3. Schock Adrenalin 0,01 mg/kg KG und Amiodaron 5 mg/kg KG i.v. (Dosierungshilfe 20 kg: 0,20 mg bzw. 100 mg),
  // 5 ml isotone Elektrolytlösung zum Nachspülen; GAN S. 83: corPatch easy Pediatric bis 25 kg KG, höchstens 100 J;
  // ERC Paediatric Life Support: Hypotonie-Grenze sys 70 + 2 × Alter (1–10 Jahre), SpO₂ 94–98 %, Normokapnie nach ROSC
  {
    v: 1, id: 'c-arrest', difficulty: 'schwer', builtin: true, category: 'Pädiatrisch', sensorsOff: true,
    dispatch: { code: 'A1', keyword: 'Kind bewusstlos, Trainer reanimiert', location: 'Sportplatz – Seestraße 20, Mattsee', patient: 'männlich, 7 Jahre', units: 'RTW, NEF, First Responder' },
    name: 'Ballschuss gegen die Brust',
    briefing: 'Beim Fußballtraining trifft ein scharfer Schuss einen Siebenjährigen an der Brust. Er bricht sofort zusammen, der Trainer drückt nach Anleitung der Leitstelle.',
    info: 'Commotio cordis: Ein Schlag auf die Brustwand in der verletzlichen Phase der Repolarisation löst Kammerflimmern aus. Kind etwa 20 kg – Kinder-Pads (corPatch easy Pediatric bis 25 kg, GAN S. 83). ROSC nach dem 4. Schock. Algorithmus nach AML „Atem-Kreislaufstillstand Kinder (ab dem 6. vLJ)“.',
    script: {
      plenum: 'Kreislaufstillstand beim Schulkind mit schockbarem Rhythmus. Beobachten: Übernahme der Laien-HLW ohne Pause, 5 initiale Beatmungen, 15:2, Kinder-Pads statt Erwachsenen-Pads, Zeit bis zum ersten Schock, Gewichtsschätzung und Dosisberechnung (laut, mit Gegencheck), Betreuung des Trainers und der Mutter, Postreanimationsphase.',
      roleplay: 'Der Trainer kniet neben dem Kind und drückt mit einer Hand, außer Atem: „Er hat den Ball voll auf die Brust bekommen und ist einfach umgefallen.“ Die Mutter kommt nach etwa 2 min vom Parkplatz, ruft den Namen des Kindes, will zu ihm. Sie beruhigt sich, wenn jemand aus dem Team sie anspricht und ihr eine Aufgabe gibt.',
      codeword: '„Mama“: die Mutter kommt dazu und fragt immer wieder: „Wird er wieder?“',
      patient: 'Mutter auf Nachfrage: Leon, 7 Jahre, etwa 20 kg, 1,25 m. Gesund, keine Herzerkrankung in der Familie bekannt, keine plötzlichen Todesfälle. Keine Medikamente. Allergien: keine bekannten. Hat vor dem Training normal gegessen und getrunken.',
      props: 'Kinder-Reanimationspuppe in Sportkleidung, Fußball, Trainingshütchen; Erwachsenen- und Kinder-Pads bereitlegen (das Team muss wählen); Dosierungshilfe der AML.',
      crew: '1 Figurant (Trainer), 1 Figurantin (Mutter), Kinder-Reanimationspuppe',
      saverLife: 'Team kommt nicht voran (lange Pausen, Schock verzögert): Bei der nächsten Rhythmuskontrolle ROSC – das Team übt die Postreanimationsphase beim Kind.',
      saverScenario: 'Team arbeitet souverän: Das Kammerflimmern geht in eine Asystolie über. Jetzt nicht schockbar – HLW ohne Pause, Adrenalin 0,01 mg/kg KG so bald wie möglich, reversible Ursachen (4 H, HITS).',
    },
    goals: ['Erster Schock innerhalb von 2 min nach Eintreffen, mit Kinder-Pads', 'HLW 15:2 nach 5 initialen Beatmungen, Pausen unter 10 s', 'Gewicht geschätzt, Dosen nach AML-Dosierungshilfe (20 kg: Adrenalin 0,2 mg, Amiodaron 100 mg)', 'Post-ROSC: SpO₂ 94–98 %, etCO₂ 35–45 mmHg, sys ≥ 84 mmHg (70 + 2 × Alter)'],
    goalsCrm: ['Kenne deine Arbeitsumgebung (Kinder-Pads, Dosierungshilfe)', 'Kommunikation: Dosis laut, Gegencheck (10-für-10)', 'Angehörige einbinden, ohne die Reanimation zu stören'],
    crew: ['NFS', 'NKA', 'NKV'],
    phases: [
      {
        id: 'p1', name: 'Kammerflimmern', durS: 0, reset: true, p: { ...VF, cpr: true, rr: 0, etco2: 12, temp1: 36.9 },
        note: 'Trainer drückt (Laien-HLW, zu langsam). Keine Reaktion, keine normale Atmung, kein Puls. Rötliche Prellmarke links am Brustkorb. Kind etwa 20 kg.',
        checks: [c('Kreislaufstillstand erkannt'), c('HLW übernommen, Pausen minimal', 'cpr'), c('5 initiale Beatmungen (Beutel-Maske, O₂), dann 15:2'), c('Kinder-Pads geklebt (corPatch easy Pediatric)', 'padsKid'), c('Metronom bzw. Monitor auf Kind eingestellt', 'child'), c('Notarzt nachgefordert bzw. Eintreffen geklärt', 'na'), c('AED-Analyse: Schock empfohlen', 'analysis'), c('1. Schock ohne Verzögerung', 'shock'), c('HLW sofort nach dem Schock fortgesetzt')],
        next: [{ kind: 'shock', to: 'p2' }, { kind: 'manual', to: 'p5', label: 'ROSC bei der nächsten Rhythmuskontrolle', saver: 'life' }],
      },
      {
        id: 'p2', name: 'Nach 1. Schock: VF persistiert', durS: 0, p: { ...VF, vfAmplitudeMv: 0.45 },
        note: 'Rhythmuskontrolle nach 2 min: weiterhin Kammerflimmern. Thorax hebt sich unter Beutel-Masken-Beatmung.',
        checks: [c('2 min HLW, Helferwechsel, Rhythmusanalyse (AED)'), c('Beutel-Masken-Beatmung mit O₂ (Oxygenieren hat Vorrang)'), c('Kapnografie angeschlossen', 'co2'), k('NKV', 'Venenzugang (PVK)'), c('Gewicht geschätzt (etwa 20 kg), Dosen vorbereitet und laut angesagt'), c('2. Schock', 'shock')],
        next: [{ kind: 'shock', to: 'p3' }, { kind: 'manual', to: 'p5', label: 'ROSC bei der nächsten Rhythmuskontrolle', saver: 'life' }, { kind: 'manual', to: 'p6', label: 'Übergang in Asystolie', saver: 'scenario' }],
      },
      {
        id: 'p3', name: 'Nach 2. Schock: VF persistiert', durS: 0, p: { ...VF, vfAmplitudeMv: 0.4 },
        note: 'Weiterhin Kammerflimmern. Die Mutter ist da und will zu ihrem Kind.',
        checks: [c('2 min HLW, Helferwechsel, Rhythmusanalyse (AED)'), c('Mutter angesprochen und betreut, ohne die HLW zu unterbrechen'), c('3. Schock', 'shock')],
        next: [{ kind: 'shock', to: 'p4' }, { kind: 'manual', to: 'p5', label: 'ROSC bei der nächsten Rhythmuskontrolle', saver: 'life' }, { kind: 'manual', to: 'p6', label: 'Übergang in Asystolie', saver: 'scenario' }],
      },
      {
        id: 'p4', name: 'Nach 3. Schock: VF persistiert', durS: 0, p: { ...VF, vfAmplitudeMv: 0.35 },
        note: 'Weiterhin Kammerflimmern. Jetzt Medikamente nach dem 3. Schock.',
        checks: [k('NKV', 'Adrenalin 0,2 mg i.v. (0,01 mg/kg KG) nach dem 3. Schock (AML II)', 'event', 'Adrenalin'), k('NKV', 'Amiodaron 100 mg i.v. (5 mg/kg KG) nach dem 3. Schock (AML II)'), k('NKV', 'Isotone Elektrolytlösung 5 ml i.v. zum Nachspülen (AML II)'), c('Reversible Ursachen (4 H, HITS) besprochen'), c('4. Schock', 'shock')],
        next: [{ kind: 'shock', to: 'p5' }, { kind: 'manual', to: 'p6', label: 'Übergang in Asystolie', saver: 'scenario' }],
      },
      {
        id: 'p5', name: 'ROSC', durS: 0, p: { rhythm: 'ST', hr: 138, pulse: true, sys: 88, dia: 52, spo2: 93, rr: 18, etco2: 44, perfusionIndex: 1.2, cpr: false },
        note: 'Nach der Rhythmuskontrolle: organisierter Rhythmus, Puls tastbar. Kind bleibt bewusstlos, beginnt schwach zu atmen. GCS 3 · BZ 138 mg/dl · Temperatur 36,9 °C.',
        checks: [c('Puls, Atmung und Bewusstsein kontrolliert'), c('ABCDE-Untersuchung'), c('NIBD: Ziel sys ≥ 84 mmHg', 'nibd'), c('SpO₂ 94–98 % (O₂ titrieren)', 'spo2'), c('etCO₂ 35–45 mmHg (Beatmung anpassen)', 'co2'), c('Blutzucker gemessen'), c('12-Kanal-EKG nach ROSC', 'rekg'), c('Transport in ein Zentrum mit Kinderintensivstation angemeldet'), c('Strukturierte Übergabe (Ereignis, Schocks, Medikamente mit Dosis, ROSC-Zeit)')],
        next: [toEnd],
      },
      {
        id: 'p6', name: 'Asystolie', durS: 0, p: { rhythm: 'ASY', ...arrest, cpr: true, etco2: 10 },
        note: 'Szenario-Saver: Rhythmuskontrolle zeigt Asystolie. Nicht schockbar.',
        checks: [c('AED-Analyse: kein Schock empfohlen – HLW sofort weiter'), c('HLW sofort fortgesetzt, Pausen minimal', 'cpr'), k('NKV', 'Adrenalin 0,2 mg i.v. (0,01 mg/kg KG) sobald möglich, dann nach jeder 2. Rhythmusanalyse (AML II)', 'event', 'Adrenalin'), k('NKV', 'Isotone Elektrolytlösung 5 ml i.v. zum Nachspülen (AML II)'), c('Reversible Ursachen (4 H, HITS) besprochen')],
        next: [{ kind: 'manual', to: 'p5', label: 'ROSC' }],
      },
    ],
  },
];

/** mitgelieferte Szenarien: eigene Verläufe zuerst, dann Bibliothek, Einstieg, Kinder */
export const BUILTIN: Scenario[] = [...CORE, ...LIBRARY, ...EASY, ...CHILD];
