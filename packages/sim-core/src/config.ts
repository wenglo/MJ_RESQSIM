/**
 * Konfigurationsdialoge als Daten (GAN Kap. 7 + Bildschirmabbildungen Bild 7-x).
 * Struktur: Dialog → Reiter (Softkey) → Gruppen (Kästen) → Felder.
 * `locked` = Schloss-Symbol: nur Anwender BETREIBER darf ändern.
 */
import { ETHNIES } from './comms';
import { METRONOME_MODES } from './device/types';

export type FieldKind =
  | { k: 'check' }
  | { k: 'enum'; options: string[] }
  | { k: 'num'; min: number; max: number; step: number; unit?: string; decimals?: number; allowOff?: boolean; coarse?: [number, number] }
  | { k: 'action' };

export interface FieldDef { id: string; label: string; kind: FieldKind; def: string | number | boolean | null }
export interface GroupDef {
  title: string; locked?: boolean; col: number; fields: FieldDef[];
  /** Schlüsselraum der Felder, wenn die Gruppe in mehreren Dialogen erscheint (sonst die Dialog-ID) */
  ns?: string;
  /** lizenzpflichtige Option: ohne Lizenz grau mit ✕ (GAN Bild 7-10, „HES Pro“) */
  license?: 'hesPro' | 'glasgowFull';
}
export interface TabDef { label: string; groups: GroupDef[] }
export interface DialogDef { id: string; title: string; tabs: TabDef[]; source: string; layout?: 'limits' | 'views' | 'list' }

const chk = (id: string, label: string, def: boolean): FieldDef => ({ id, label, kind: { k: 'check' }, def });
const en = (id: string, label: string, options: string[], def: string): FieldDef => ({ id, label, kind: { k: 'enum', options }, def });
const num = (id: string, label: string, min: number, max: number, step: number, def: number | null, unit?: string, extra: Partial<{ decimals: number; allowOff: boolean }> = {}): FieldDef => ({ id, label, kind: { k: 'num', min, max, step, unit, ...extra }, def });

const SPEED_ECG = ['12,5 mm/s', '25 mm/s', '50 mm/s'];

/** Druckereinstellungen R-EKG (GAN Bild 7-10, Tabelle 7-5): Reiter „R-EKG“ der Drucker-Dialoge */
const REKG_PRINT: GroupDef[] = [
  { title: 'Format', col: 0, ns: 'Drucker.R-EKG', fields: [
    chk('ecg12', '12-Kanal-EKG', true), chk('rep', 'Rep. Schlag', true), chk('info', 'Allgemeine Info', true),
    en('speed', 'Geschw.', ['25 mm/s', '50 mm/s'], '50 mm/s'), en('format', 'EKG-Format', ['2x6', '4x3'], '2x6'),
    en('dur', 'Dauer', ['3 s', '4 s', '5 s', '6 s', '7 s', '8 s', '9 s', '10 s'], '5 s'), en('view', 'Ansicht', ['klassisch', 'Cabrera'], 'klassisch'),
    chk('copy2', 'Zweitausdruck', false),
  ] },
  { title: 'HES Pro', col: 1, ns: 'Drucker.R-EKG', license: 'hesPro', fields: [chk('hesTable', 'Messtabelle', true), chk('hesProposal', 'Vorschlag', true)] },
  { title: 'Glasgow Full', col: 1, ns: 'Drucker.R-EKG', license: 'glasgowFull', fields: [chk('glasgowTable', 'Messtabelle', true)] },
  { title: 'ECGmax/CEB', col: 2, ns: 'Drucker.R-EKG', fields: [chk('ecgmax', 'ECGmax', false), chk('ceb', 'CEB', false)] },
];
const TONES = ['Ton 1', 'Ton 2', 'Ton 3', 'Ton 4'];

/** NIBD-Messintervall bei automatischer Messung (GAN Anhang): 1, 2, 3, 5, 10, 15, 30, 60 min */
export const NIBD_INTERVALS = ['1 min', '2 min', '3 min', '5 min', '10 min', '15 min', '30 min', '60 min'];
/** Skalierung der IBD-Kurven (GAN Tab. 7-10) */
export const IBP_SCALES = ['Auto', '0 - 30', '0 - 60', '0 - 120', '0 - 180', '0 - 300', '-10 - 10', '-20 - 20', '-30 - 30', '-40 - 40', '-50 - 50'];
export const DIALOGS: DialogDef[] = [
  {
    id: 'Alarme.Grenzen', title: 'Alarme - Grenzen', layout: 'limits', source: 'GAN Bild 7-17 (S. 174), Tab. 7-13',
    tabs: [{ label: 'Grenzen', groups: [] }, { label: 'Einst.', groups: [] }],
  },
  {
    id: 'Alarme.Einstellungen', title: 'Alarme - Einstellungen', source: 'GAN S. 173, 184 (Bild 7-16, 7-26)',
    tabs: [{ label: 'Grenzen', groups: [] }, {
      label: 'Einst.', groups: [
        { title: 'Alarmierung', col: 0, fields: [
          // GAN Tab. 7-17 (S. 173): perm.; 15 s … 120 s; „--“ = nicht konfiguriert, Taste Alarm lang ohne Wirkung (Kap. 7.4.6:
          // Voraussetzung ist die Konfiguration; Darstellung „--“ ANNAHME). 120 s wie am Gerät Mattsee („Alarm unterdrückt: 111 s“)
          en('alarmOffS', 'Alarm AUS', ['--', 'perm.', ...[15, 30, 45, 60, 75, 90, 105, 120].map((s) => `${s} s`)], '120 s'),
          chk('event', 'Ereignis erzeugen', true),
          chk('reminder', 'Erinnerungssignal', true),
          num('volume', 'Lautstärke', 3, 10, 1, 10),
          num('minVolume', 'Min. Lautst.', 3, 10, 1, 3),
        ] },
        { title: 'Alarm System', locked: true, col: 1, fields: [chk('covert', 'Covert Mode', false), chk('clinic', 'Klinik-Modus', false)] },
        { title: 'VT/VF', col: 1, fields: [chk('vtvf', 'Alarm', true)] },
      ],
    }],
  },
  {
    id: 'Signale.Kurven', title: 'Signale - Kurven', source: 'GAN Bild 7-3 (S. 158), Anhang D',
    tabs: [{
      label: 'Kurven', groups: [
        { title: 'EKG', col: 0, fields: ['DE', 'I', 'II', 'II/DE', 'III', 'aVR', 'aVL', 'aVF', '-aVR'].map((l) => chk(l, l, l === 'II/DE' || l === 'III')) },
        { title: 'EKG erweitert', col: 1, fields: ['V1', 'V2', 'V3', 'V4', 'V5', 'V6'].map((l) => chk(l, l, false)) },
        { title: 'Oximetrie', col: 1, fields: [chk('Pleth', 'Pleth', true)] },
        { title: 'CO2', col: 1, fields: [chk('CO2', 'CO2', true)] },
        { title: 'CPR Feedback', col: 2, fields: [chk('CPR', 'CPR', false)] },
        { title: 'IBD', col: 2, fields: ['P1', 'P2', 'P3', 'P4'].map((l) => chk(l, l, false)) },
        { title: 'Einstellungen', col: 2, fields: [num('rows', 'Zeilen', 1, 6, 1, 4), { id: 'reset', label: 'Zurücksetzen', kind: { k: 'action' }, def: null }] },
      ],
    }, { label: 'Param.', groups: [] }, { label: 'Ansichten', groups: [] }],
  },
  {
    id: 'Signale.Ansichten', title: 'Signale - Ansichten', layout: 'views', source: 'GAN Bild 7-5 (S. 160), Tab. A-7',
    tabs: [{ label: 'Kurven', groups: [] }, { label: 'Param.', groups: [] }, { label: 'Ansichten', groups: [] }],
  },
  {
    id: 'Drucker.Kurven', title: 'Drucker - Kurven', source: 'GAN Bild 7-6/7-7 (S. 161–162)',
    tabs: [{
      label: 'Kurven', groups: [
        { title: 'EKG', col: 0, fields: ['DE', 'I', 'II', 'II/DE', 'III', 'aVR', 'aVL', 'aVF', '-aVR'].map((l) => chk(l, l, l === 'II/DE' || l === 'III')) },
        { title: 'EKG erweitert', col: 1, fields: ['V1', 'V2', 'V3', 'V4', 'V5', 'V6'].map((l) => chk(l, l, false)) },
        { title: 'Oximetrie', col: 1, fields: [chk('Pleth', 'Pleth', true)] },
        { title: 'CO2', col: 1, fields: [chk('CO2', 'CO2', true)] },
        { title: 'CPR Feedback', col: 2, fields: [chk('CPR', 'CPR', false)] },
        { title: 'IBD', col: 2, fields: ['P1', 'P2', 'P3', 'P4'].map((l) => chk(l, l, false)) },
        { title: 'Einstellungen', col: 2, fields: [en('speed', 'Geschw.', ['6,25 mm/s', '12,5 mm/s', '25 mm/s', '50 mm/s'], '25 mm/s'), en('autoOff', 'AutoAus', ['Aus', '10 s', '20 s', '30 s', '60 s'], 'Aus'), chk('asScreen', 'Wie Bildschirm', true)] },
      ],
    }, { label: 'Trend', groups: [] }, { label: 'R-EKG', groups: REKG_PRINT }],
  },
  {
    id: 'Drucker.Trend', title: 'Drucker - Trend', source: 'GAN Bild 7-8 (S. 163)',
    tabs: [{ label: 'Kurven', groups: [] }, {
      label: 'Trend', groups: [
        { title: 'EKG', col: 0, fields: [chk('HF', 'HF', true)] },
        { title: 'Oximetrie', col: 0, fields: [chk('SpO2', 'SpO2', true), chk('PP', 'PP', true), chk('PI', 'PI', false), chk('SpCO', 'SpCO', false), chk('SpMet', 'SpMet', false)] },
        { title: 'CO2', col: 0, fields: [chk('CO2', 'CO2', true), chk('AF', 'AF', false)] },
        { title: 'NIBD', col: 1, fields: [chk('NIBD', 'NIBD', true)] },
        { title: 'Temp', col: 1, fields: [chk('T1', 'T1', false), chk('T2', 'T2', false)] },
        { title: 'CPR Feedback', col: 1, fields: [chk('CPRf', 'CPR-Freq.', false)] },
        { title: 'IBD', col: 2, fields: ['P1', 'P2', 'P3', 'P4'].map((l) => chk(l, l, false)) },
        { title: 'Protokoll', col: 2, fields: [chk('table', 'Trendtabelle', true), chk('curve', 'Trendkurve', true)] },
        { title: 'Trends', col: 2, fields: [chk('asScreen', 'Wie Bildschirm', true), en('interval', 'Intervall', ['1 min', '5 min', '10 min', '15 min', '30 min'], '5 min'), en('mean', 'Mittelwert', ['10 s', '30 s', '60 s'], '60 s')] },
      ],
    }, { label: 'R-EKG', groups: REKG_PRINT }],
  },
  {
    id: 'EKG.Einstellungen', title: 'EKG - Einstellungen', source: 'GAN Bild 7-11 / 7-25 (S. 167, 183)',
    tabs: [{
      label: 'Einst.', groups: [
        { title: 'Bildschirm', col: 0, fields: [en('speed', 'Geschw.', SPEED_ECG, '25 mm/s'), en('amp', 'Amplitude', ['x0,5', 'x1', 'x2', 'x4'], 'x1'), chk('qrsMark', 'QRS-Marke', true), chk('autoCurve', 'Auto Kurve', false)] },
        { title: 'QRS-/Pulston', col: 0, fields: [chk('toneOn', 'Aktiv', true), chk('dynamic', 'Dynamisch', false), num('volume', 'Lautstärke', 0, 10, 1, 4), en('tone', 'QRS-Ton', TONES, 'Ton 2')] },
        { title: 'Monitoring', locked: true, col: 1, fields: [en('lp', 'Tiefpass', ['25 Hz', '40 Hz', '150 Hz'], '25 Hz'), en('hp', 'Hochpass', ['0,05 Hz', '0,5 Hz'], '0,5 Hz')] },
        { title: '20-Hz-Filter', col: 1, fields: [chk('f20', 'Aktiv', true)] },
        { title: 'Diagnose', locked: true, col: 1, fields: [en('dlp', 'Tiefpass', ['40 Hz', '150 Hz'], '150 Hz')] },
        { title: 'R-EKG-Vorschau', locked: true, col: 1, fields: [chk('preview', '10-s-Vorschau', true)] },
        { title: 'Therapie', locked: true, col: 1, fields: [en('algo', 'Algo.', ['corpuls ACS', 'corpuls S'], 'corpuls ACS')] },
        { title: 'corpuls ACS', locked: true, col: 2, fields: [chk('nstemi', 'NSTEMI', false)] },
        { title: 'ACS-Alarme', locked: true, col: 2, fields: [chk('stemi', 'STEMI', false), chk('stemiPoss', 'STEMI möglich', false), chk('abn', 'Abnormales EKG', false), chk('nst', 'NSTEMI', false), chk('nstPoss', 'NSTEMI möglich', false)] },
      ],
    }],
  },
  {
    id: 'Oximetrie.Einstellungen', title: 'Oximetrie - Einstellungen', source: 'GAN S. 168, Anhang D (Layout nicht abgebildet → Anordnung geschätzt)',
    tabs: [{
      label: 'Einst.', groups: [
        { title: 'Kurve', col: 0, fields: [en('speed', 'Geschw.', SPEED_ECG, '25 mm/s'), chk('autoCurve', 'Auto Kurve', true)] },
        { title: 'QRS-/Pulston', col: 0, fields: [chk('toneOn', 'Aktiv', true), chk('dynamic', 'Dynamisch', false), num('volume', 'Lautstärke', 0, 10, 1, 4), en('tone', 'Pulston', TONES, 'Ton 4')] },
        { title: 'Atemfrequenz', col: 1, fields: [en('prio', 'Priorität', ['CO2', 'Pleth'], 'CO2'), en('rrAvg', 'Mittelung', ['Schnell', 'Langs.'], 'Langs.')] },
        { title: 'Modus', col: 1, fields: [chk('fastsat', 'FastSat', false), en('avg', 'Mittelung', ['2-4s', '4-6s', '8s', '10s', '12s', '14s', '16s'], '8s'), en('sens', 'Sensitivität', ['Normal', 'Max', 'APOD'], 'Normal')] },
        { title: 'SpHb', col: 2, fields: [en('unit', 'Einheit', ['g/dl', 'mmol/l'], 'g/dl')] },
      ],
    }],
  },
  {
    id: 'CO2.Einstellungen', title: 'CO2 - Einstellungen', source: 'GAN S. 170, Anhang D (Layout geschätzt)',
    tabs: [{
      label: 'Einst.', groups: [
        { title: 'Kurve', col: 0, fields: [en('speed', 'Geschw.', ['3,13 mm/s', '6,25 mm/s', '12,5 mm/s'], '6,25 mm/s'), en('scale', 'Skala', ['0 - 40', '0 - 60', '0 - 80', '0 - 100'], '0 - 60'), chk('autoCurve', 'Auto Kurve', true)] },
        { title: 'Aktuelle Einheit', col: 1, fields: [en('unit', 'Einheit', ['mmHg', 'kPa'], 'mmHg')] },
        { title: 'Atemfrequenz', col: 1, fields: [en('prio', 'Priorität', ['CO2', 'Pleth'], 'CO2')] },
      ],
    }],
  },
  {
    id: 'NIBD.Einstellungen', title: 'NIBD - Einstellungen', source: 'GAN Bild 7-31 (S. 195)',
    tabs: [{
      label: 'Einst.', groups: [
        { title: 'Automatisch', locked: true, col: 0, fields: [en('interval', 'Intervall', NIBD_INTERVALS, '5 min'), chk('active', 'Aktiv', false)] },
        { title: 'Anfangsmodus', col: 0, fields: [en('patient', 'Patient', ['Erw.', 'Kind', 'Neonat'], 'Erw.')] },
        { title: 'Initialdruck', locked: true, col: 1, fields: [num('erw', 'Erw.', 120, 280, 10, 160, 'mmHg'), num('kind', 'Kind', 80, 170, 10, 120, 'mmHg'), num('neo', 'Neonat', 60, 140, 10, 90, 'mmHg')] },
        { title: 'RMT', col: 1, fields: [chk('rmt', 'Aktiv', true)] },
      ],
    }],
  },
  {
    id: 'IBD.Einstellungen', title: 'IBD - Einstellungen', source: 'GAN Bild 7-15 (S. 171)',
    tabs: [{
      label: 'Einst.', groups: [
        { title: 'Allgemein', col: 0, fields: [en('speed', 'Geschw.', SPEED_ECG, '12,5 mm/s')] },
        ...[1, 2, 3, 4].map((i) => ({ title: `P${i}-Kurve`, col: i <= 2 ? 1 : 2, fields: [en(`scale${i}`, 'Skala', IBP_SCALES, 'Auto'), chk(`auto${i}`, 'Auto Kurve', true)] })),
      ],
    }],
  },
  {
    id: 'Defi.Einstellungen', title: 'Defi - Einstellungen', source: 'GAN S. 180–182, Anhang D (Layout nicht abgebildet → Anordnung geschätzt)',
    tabs: [{
      label: 'Einst.', groups: [
        { title: 'Auto Energie Man.', locked: true, col: 0, fields: [num('manErw', 'Erw.', 2, 200, 5, 200, 'J'), num('manKind', 'Kind', 2, 100, 5, 50, 'J')] },
        { title: 'Erinnerung Man.', locked: true, col: 0, fields: [chk('reminder', 'Analyse', true)] },
        { title: 'Sync-Modus', locked: true, col: 0, fields: [chk('autoSync', 'Auto Sync.', true)] },
        { title: 'Auto Energie AED', locked: true, col: 1, fields: [num('aedErw', 'Erw.', 2, 200, 5, 200, 'J'), num('aedKind', 'Kind', 2, 100, 5, 50, 'J'), chk('aedLocked', 'Gesperrt', true)] },
        { title: 'Analyse AED', locked: true, col: 1, fields: [chk('autostart', 'Autostart', false)] },
        { title: 'Schock-Protokoll', locked: true, col: 1, fields: [chk('shockPrint', 'Aktiv', true)] },
        { title: 'Hochladeton', locked: true, col: 2, fields: [chk('chargeToneAed', 'AED', true), chk('chargeToneMan', 'Man. Defi.', true)] /* Gerät Mattsee: Hochladeton an (Aufnahme) */ },
        { title: 'Aufzeichnung', locked: true, col: 2, fields: [chk('recAed', 'AED', false), chk('recMan', 'Man. Defi.', false)] },
        { title: 'Diskonn.-Signal', locked: true, col: 2, fields: [chk('disc', 'Aktiv', false), num('discVol', 'Lautstärke', 0, 10, 1, 7), en('discTone', 'Ton', TONES, 'Ton 1')] },
      ],
    }, { label: 'CPR', groups: [] }],
  },
  {
    id: 'Defi.CPR', title: 'Defi - CPR Feedback', source: 'GAN Bild 7-34 (S. 193)',
    tabs: [{ label: 'Einst.', groups: [] }, {
      label: 'CPR', groups: [
        { title: 'Erwachsener', locked: true, col: 0, fields: [num('compAdult', 'Kompress.', 80, 120, 5, 100, '/min'), num('vent30Adult', 'Beatm. 30:2', 2, 8, 1, 4, 's')] },
        { title: 'Kind', locked: true, col: 0, fields: [num('compChild', 'Kompress.', 80, 120, 5, 100, '/min'), num('vent15Child', 'Beatm. 15:2', 2, 8, 1, 4, 's'), num('vent30Child', 'Beatm. 30:2', 2, 8, 1, 4, 's')] },
        { title: 'Algorithmus', locked: true, col: 1, fields: [en('interval', 'Intervall', ['2 min', '3 min'], '2 min'), chk('cycle', 'CPR-Zyklus', true)] },
        { title: 'CPR-Tiefe', locked: true, col: 1, fields: [en('unit', 'Einheit', ['cm', 'inch'], 'cm'), chk('release', 'Entlasten', true)] },
        { title: 'CPR summary', locked: true, col: 1, fields: [chk('summary', 'Ausdruck', true)] },
        { title: 'Anwend.-Hinweis', locked: true, col: 1, fields: [chk('hint', 'Hinweis anzeigen', false)] },
        { title: 'Audio AAM', locked: true, col: 2, fields: [chk('aamAed', 'AED', true), chk('aamMon', 'CPR Feed. Monitor', true), chk('aamFAed', 'CPR Feed. AED', true), chk('aamFMan', 'CPR Feed. Man.', true), num('aamVol', 'Lautstärke', 0, 10, 1, 10)] },
        { title: 'Audio Metronom', locked: true, col: 2, fields: [num('compVol', 'Kompress.-Ton', 0, 10, 1, 10), num('ventVol', 'Beatm.-Ton', 0, 10, 1, 10)] },
        { title: 'Autostart Metr.', locked: true, col: 2, fields: [en('autoAed', 'AED', METRONOME_MODES, 'Aus'), en('autoMan', 'Man. Defi', METRONOME_MODES, 'Aus')] },
      ],
    }],
  },
  {
    id: 'System.Einstellungen', title: 'System - Einstellungen', source: 'GAN S. 155–157, 176–180, Anhang D (Layout geschätzt)',
    tabs: [{
      label: 'Einst.', groups: [
        { title: 'System', locked: true, col: 0, fields: [en('lang', 'Sprache', ['Deutsch', 'Englisch'], 'Deutsch'), chk('dst', 'Autom. Sommerz.', false)] },
        { title: 'Bildschirm', col: 0, fields: [num('bright', 'Helligkeit', 1, 10, 1, 7), num('save', 'Sparbetrieb', 1, 10, 1, 3), en('saveAfter', 'Sparb. nach', ['1 min', '5 min', '10 min', 'Aus'], '5 min'), en('colors', 'Farben', ['Standard', 'Invertiert', 'Nacht'], 'Standard')] },
        { title: 'Manuelles Ereignis', locked: true, col: 1, fields: [chk('audio', 'Tonaufzeichnung', false), chk('shot', 'Screenshot', false)] },
        { title: 'Zugriffsrecht', locked: true, col: 1, fields: [chk('manDefiPin', 'Man. Defi.', true), chk('pacerPin', 'Schrittm.', false)] },
        { title: 'Netzfilter', locked: true, col: 2, fields: [en('mains', 'Frequenz', ['50 Hz', '60 Hz'], '50 Hz')] },
      ],
    }],
  },
  {
    id: 'Telemetrie.Einstellungen', title: 'Telemetrie - Einstellungen', source: 'GAN Bild 9-x (S. 207)',
    tabs: [{
      label: 'Einst.', groups: [
        { title: 'GSM', locked: true, col: 0, fields: [chk('gsm', 'Aktiv', true), en('pin', 'PIN', ['****'], '****')] },
        { title: 'GPRS', locked: true, col: 0, fields: [en('apn', 'APN', ['--'], '--'), en('user', 'Anwender', ['--'], '--'), en('pw', 'Passwort', ['--'], '--')] },
        { title: '(W)LAN', locked: true, col: 1, fields: [chk('wlan', 'Aktiv', true), en('region', 'Region', ['DE', 'AT'], 'DE'), chk('g24', '2.4 GHz', true), chk('g5', '5 GHz', true)] },
      ],
    }, {
      // Telemetriedienste (GAN 9.2, Schulung SW 3.1 „Telemetrie ► Dienste“)
      label: 'Dienste', groups: [
        { title: 'corpuls.web', locked: true, col: 0, fields: [chk('webOn', 'Aktiv', true), en('webIf', 'Schnittstelle', ['Schnell', 'GSM', 'WLAN', 'LAN'], 'Schnell'), num('webTcp', 'St. TCP-Port', 0, 65535, 1, 0), num('webUdp', 'St. UDP-Port', 0, 65535, 1, 0), en('webConn', 'Verbindung', ['Manuell', 'Auto'], 'Manuell'), en('webRetry', 'Erneut verb.', ['Aus', '1', '2', '3', '5', '10'], 'Aus')] },
        { title: 'R-EKG', locked: true, col: 0, fields: [chk('rekgAuto', 'Autom. Upload', false)] },
        { title: 'Fax', locked: true, col: 1, fields: [chk('faxOn', 'Aktiv', true), en('faxIf', 'Schnittstelle', ['Schnell', 'GSM', 'WLAN', 'LAN'], 'Schnell'), en('faxSpeed', 'Geschw.', ['25 mm/s', '50 mm/s'], '50 mm/s'), en('faxSrv', 'Serveradresse', ['gateway.corpulsmission.com'], 'gateway.corpulsmission.com'), num('faxTcp', 'TCP-Port', 0, 65535, 1, 0)] },
        { title: 'Einsatz-Upload', locked: true, col: 2, fields: [chk('upOn', 'Aktiv', true), en('upIf', 'Schnittstelle', ['Schnell', 'GSM', 'WLAN', 'LAN'], 'Schnell'), en('upSrv', 'Serveradresse', ['--', 'ftp.rettungsdienst.de'], 'ftp.rettungsdienst.de'), en('upPath', 'Zielpfad', ['--', '/einsaetze'], '/einsaetze'), num('upTcp', 'TCP-Port', 0, 65535, 1, 21), num('upRetry', 'Erneut verb.', 0, 10, 1, 3), en('upUser', 'Benutzer', ['--', 'rtw'], 'rtw'), en('upPw', 'Passwort', ['--', '****'], '****'), chk('upPrint', 'Ausdruck', true)] },
      ],
    }],
  },
  {
    id: 'Bluetooth.Einstellungen', title: 'Bluetooth - Einstellungen', source: 'GAN Bild 9-x (S. 221)',
    tabs: [{
      label: 'Einst.', groups: [
        { title: 'Bluetooth', locked: true, col: 0, fields: [chk('bt', 'Aktiv', true), en('pin', 'PIN', ['6673'], '6673'), en('prot', 'Zugr.Schutz', ['--'], '--')] },
        { title: 'Beatmungsgerät', locked: true, col: 1, fields: [chk('ev', 'Ereignisse', true), chk('tr', 'Trends', true)] },
        { title: 'Schnellwahl', locked: true, col: 2, fields: [chk('aed', 'AED', true), chk('man', 'Man. Defi.', true)] },
      ],
    }, { label: 'Verb.', groups: [] }],
  },
  {
    // Aufzeichnung Realtime-Data-Tracks auf der CF-Karte (GAN 8.6.1, Schulung SW 3.1 „Signale ► Aufzeichnung“);
    // grau = immer aufgezeichnet. Empfehlung: höchstens 8 Tracks gleichzeitig (GAN S. 204)
    id: 'Signale.Aufzeichnung', title: 'Signale - Aufzeichnung', source: 'GAN 8.6.1 (S. 204), Schulung SW 3.1 Folie 100',
    tabs: [{
      label: 'Aufzeichnung', groups: [
        { title: 'EKG', locked: true, col: 0, fields: [chk('DE', 'DE', false), chk('III', 'III', false)] },
        { title: 'EKG erweitert', locked: true, col: 0, fields: ['V1', 'V2', 'V3', 'V4', 'V5', 'V6'].map((l) => chk(l, l, false)) },
        { title: 'Oximetrie', locked: true, col: 1, fields: [chk('PI', 'PI', false), chk('SpCO', 'SpCO', false), chk('SpHb', 'SpHb', false), chk('SpMet', 'SpMet', false)] },
        { title: 'Temp', locked: true, col: 2, fields: [chk('T1', 'T1', false), chk('T2', 'T2', false)] },
        { title: 'IBD', locked: true, col: 2, fields: ['P1', 'P2', 'P3', 'P4'].map((l) => chk(l, l, false)) },
      ],
    }],
  },
  {
    id: 'Patient.Einstellungen', title: 'Patient - Einstellungen', source: 'GAN S. 192, Anhang D (Layout geschätzt)',
    tabs: [{
      label: 'Einst.', groups: [
        { title: 'Bildschirm/Ausdruck/Telemetrie', locked: true, col: 0, fields: ['Name, Nachname', 'Adresse', 'Geburtsdatum', 'Status', 'Versicherten-Nr.', 'KK/Kostenträger'].map((l) => chk(l, l, true)) },
        { title: 'Ethnie', locked: true, col: 1, fields: [chk('eth', 'Aktiv', false), en('ethDef', 'Standard', ETHNIES, '--')] },
        { title: 'Datenverwaltung', locked: true, col: 1, fields: [chk('anon', 'Anonymisieren', true)] },
      ],
    }],
  },
];

export const dialogById = (id: string) => DIALOGS.find((d) => d.id === id);

/** Erlaubte Bereiche für Alarmgrenzen (GAN Tab. 7-13) */
/** Wertebereiche der Alarmgrenzen (GAN Tab. 7-13). coarse = [ab Wert, Schrittweite] */
export const LIMIT_RANGES: Record<string, { low: [number, number]; high: [number, number]; step: number; label: string; unit: string; coarse?: [number, number] }> = {
  HF: { low: [25, 150], high: [70, 250], step: 5, label: 'HF', unit: '1/min' },
  SpO2: { low: [65, 98], high: [90, 99], step: 1, label: 'SpO2', unit: '%' },
  PP: { low: [25, 100], high: [70, 235], step: 5, label: 'PP', unit: '1/min' },
  NIBDsys: { low: [50, 150], high: [100, 250], step: 5, label: 'NIBD sys', unit: 'mmHg' },
  NIBDdia: { low: [10, 80], high: [50, 120], step: 5, label: 'NIBD dia', unit: 'mmHg' },
  CO2: { low: [10, 80], high: [15, 100], step: 1, label: 'CO2', unit: 'mmHg' },
  AF: { low: [5, 40], high: [15, 80], step: 1, label: 'AF', unit: '1/min' },
  T1: { low: [30, 40], high: [35, 42], step: 0.1, label: 'T1', unit: '°C' },
  T2: { low: [30, 40], high: [35, 42], step: 0.1, label: 'T2', unit: '°C' },
  // P1–P4: Schrittweite 1 von −50 bis 30, 5 von 30 bis 300 mmHg
  ...Object.fromEntries([1, 2, 3, 4].flatMap((n) => [
    [`P${n}sys`, { low: [-50, 200] as [number, number], high: [0, 300] as [number, number], step: 1, coarse: [30, 5] as [number, number], label: `P${n} sys`, unit: 'mmHg' }],
    [`P${n}dia`, { low: [-50, 200] as [number, number], high: [0, 300] as [number, number], step: 1, coarse: [30, 5] as [number, number], label: `P${n} dia`, unit: 'mmHg' }],
  ])),
};

/**
 * Ansichten. Konfiguration des Geräts Mattsee (Fotos 2026-12): „Standard“ mit zwei Kurven und vier
 * großen Parameterfeldern unten, „Intensiv“ mit vier Kurven und einer Parameterspalte rechts.
 * layout: 'top' = Parameterzeile oben (GAN-Werkseinstellung, Defi/Schrittmacher),
 * 'bottom' = große Felder unten, 'right' = Spalte rechts.
 */
export interface ViewDef { name: string; curves: string[]; params: string[]; vparams?: string[]; layout?: 'top' | 'bottom' | 'right' }
export const VIEWS: ViewDef[] = [
  { name: 'Standard', layout: 'bottom', curves: ['II/DE', 'Pleth'], params: ['HF', 'SpO2', 'PP', 'NIBD'] },
  { name: 'Intensiv', layout: 'right', curves: ['II/DE', 'III', 'Pleth', 'CO2'], params: ['HF', 'SpO2', 'PP', 'CO2', 'AF', 'NIBD', 'MAD', 'Uhrzeit', 'Stoppuhr'] },
];
/** Defi-Modi (AED/Manuell): Foto Mattsee 2026-12 – DEauto, CO2, CPR; HF, SpO2, CO2, AF, CPR-Frequenz */
export const VIEW_DEFI: ViewDef = { name: 'Defibrillator', curves: ['II/DE', 'CO2', 'CPR'], params: ['HF', 'SpO2', 'CO2', 'AF', 'CPR'] };
export const VIEW_PACER: ViewDef = { name: 'Schrittmacher', curves: ['II/DE', 'Pleth', 'CO2'], params: ['HF', 'SpO2', 'PP', 'CO2', 'AF'] }; // Foto Mattsee

/** Vorkonfigurierte Ereignisse (GAN Bild 7-24 S. 180, Beispielkonfiguration) */
export const EVENTS_PRESET = ['Allgemein', 'Adrenalin', 'Intubation', 'O2', 'Sedierung', 'Bikarbonat', 'Morphin', 'Glukose'];

export class ConfigStore {
  private v = new Map<string, string | number | boolean | null>();
  constructor() {
    this.reset();
  }
  /** Werkseinstellungen (Konfiguration wie beim ersten Hochfahren) */
  reset() {
    this.v = new Map();
    for (const d of DIALOGS) for (const t of d.tabs) for (const g of t.groups) for (const f of g.fields) this.v.set(`${g.ns ?? d.id}.${f.id}`, f.def);
  }
  get<T extends string | number | boolean | null>(key: string): T {
    return this.v.get(key) as T;
  }
  set(key: string, val: string | number | boolean | null) {
    this.v.set(key, val);
  }
  snapshot() {
    return new Map(this.v);
  }
  restore(m: Map<string, string | number | boolean | null>) {
    this.v = new Map(m);
  }
}
