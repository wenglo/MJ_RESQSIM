/**
 * Geräteprofil corpuls3 – nur Daten, keine Logik.
 *
 * Jede Konstante hat eine Quelle. `verified: false` heißt: aus der Gebrauchsanweisung (GAN V4.3)
 * oder einer Annahme, noch NICHT am Originalgerät geprüft (siehe docs/VALIDATION_MATRIX.md).
 */

export interface Sourced<T> {
  value: T;
  source: string;
  verified: boolean;
}

const gan = <T>(value: T, page: string): Sourced<T> => ({ value, source: `GAN V4.3 ${page}`, verified: false });
const assumption = <T>(value: T, openPoint: string): Sourced<T> => ({ value, source: `ANNAHME – offen: ${openPoint}`, verified: false });

export const TIMING = {
  /** Langdruck für Alarm, Ereignis, Monitor, Einsatz, Drucken */
  longPressMs: gan(3000, 'S. 37–38'),
  /** Notabschaltung bei Systemabsturz: Ein/Aus mindestens 8 s */
  emergencyOffMs: gan(8000, 'S. 49'),
  /** Home „gedrückt halten“ → Eingabesperre; Dauer nicht dokumentiert */
  homeHoldMs: assumption(3000, 'Dauer Home-Halten (V-INP-HOME)'),
  /** Ausschalt-Sicherheitsabfrage verschwindet nach ca. 10 s */
  powerOffConfirmTimeoutMs: gan(10_000, 'S. 48'),
  /** Ladevorgang „ca. 5 s“, abhängig von der Energie */
  chargeMs: gan(5000, 'S. 80 (ca.-Wert, energieabhängig → R-02)'),
  /** Schockbereitschaft nach dem Laden */
  readyHoldMs: gan(30_000, 'S. 74, 80'),
  /** Abfrage „In Schrittmacher-Modus FIX wechseln?“ verschwindet nach 10 s */
  pacerFixPromptTimeoutMs: gan(10_000, 'S. 88'),
  /** Status-/Alarmzeile wechselt Uhrzeit/Einsatzzeit */
  clockAlternateMs: gan(5000, 'S. 39'),
  /** Ausschaltbildschirm „Shutdown…“ bis das Display dunkel wird – Dauer nicht dokumentiert */
  shutdownMs: assumption(3000, 'Dauer Herunterfahren'),
  /** Meldungen in der Nachrichtenzeile – Anzeigedauer nicht dokumentiert */
  messageMs: assumption(3000, 'Anzeigedauer Hinweistexte'),
} as const;

/** Manuelle Energiestufen: 2, 3, 4, 5, 10, 15 … 200 J (GAN S. 315, S. 9 Abs. Energiewahl) */
export const ENERGY_STEPS_J: Sourced<number[]> = gan(
  [2, 3, 4, 5, ...Array.from({ length: 39 }, (_, i) => 10 + i * 5)],
  'S. 315',
);

/** Werkseinstellung Auto-Energie manuell, Erwachsene (Anhang D) */
export const DEFAULT_MANUAL_ENERGY_J = gan(200, 'S. 303 (Anhang D)');

/** Schrittmacher (GAN S. 86, 89) */
export const PACER = {
  defaults: gan({ mode: 'DEMAND' as const, intensityMa: 0, rate: 70 }, 'S. 86'),
  rate: gan({ min: 30, max: 150, step: 5 }, 'S. 89'),
  /** 0–10 mA (Schrittweite 1 mA = ANNAHME), danach 5-mA-Schritte bis 150 mA */
  intensityLowStepMa: assumption(1, 'Schrittweite 0–10 mA'),
  intensity: gan({ lowMax: 10, max: 150, highStep: 5 }, 'S. 89'),
};

/** Hauptmenü Ebene 1 (GAN S. 52, Bild 4-17) und Ebene 2 (SW 3.1-Schulung „Menüführung“ + GAN) */
export const MAIN_MENU: Sourced<{ label: string; children: string[] }[]> = {
  value: [
    { label: 'Alarme', children: ['Grenzen', 'Auto. Grenzen', 'Einstellungen'] },
    { label: 'Signale', children: ['Kurven', 'Parameter', 'Ansichten', 'Ans. bearb.', 'Trend', 'Aufzeichnung'] },
    { label: 'Drucker', children: ['Kurven', 'Trend', 'R-EKG', 'Einstellungen', 'Patientendaten', 'Trendseite', 'Bluetooth-Seite', 'webMessage', 'CPR summary'] },
    { label: 'Telemetrie', children: ['Verbinden', 'Verbindung trennen', 'Einstellungen', 'Dienste', 'Netzwerke', 'Verbindungen', 'Einsatz-Upload', 'Offline-Modus'] },
    { label: 'Bluetooth', children: ['Verbinden', 'Verbindung trennen', 'Einstellungen', 'Verbindungen', 'Erkennung', 'Offline-Modus'] },
    { label: 'EKG', children: ['Einstellungen'] },
    { label: 'Oximetrie', children: ['Einstellungen'] },
    { label: 'CO2', children: ['Einstellungen'] },
    { label: 'NIBD', children: ['Start', 'Einstellungen', 'Test'] },
    { label: 'IBD', children: ['Kalibrierung P1', 'Kalibrierung P2', 'Kalibrierung P3', 'Kalibrierung P4', 'Einstellungen'] },
    { label: 'Defi', children: ['Einstellungen', 'CPR', 'CPR-Test'] },
    { label: 'Patient', children: ['Daten bearbeiten', 'Einstellungen', 'Daten löschen'] },
    { label: 'System', children: ['Einstellungen', 'Info', 'Ereignisse', 'Demo', 'Anmelden', 'Pairing starten'] },
  ],
  source: 'GAN V4.3 S. 52 + SW3.1-Schulung (Ebene 2: Version und Optionen offen, Q-001/Q-003)',
  verified: false,
};

/**
 * Softkey-Belegung je Modus. Die BESCHRIFTUNGEN sind belegt, die POSITIONEN sind teils Annahme
 * (V-SK-01). Leerer String = Softkey unbelegt.
 */
export const SOFTKEYS = {
  monitor: gan(['QRS/PT', 'Ansichten', 'Trend', 'LZ-EKG', 'R-EKG', 'NIBD', ''], 'S. 52 Bild 4-17 (7. Softkey offen)'),
  aed: assumption(['', 'Metronom', '', '', '', '', 'Abbr.'], 'Positionen V-SK-01 (GAN S. 70 Bild 5-3)'),
  manual: assumption(['Sync', 'Metronom', '', '', 'CPR fort.', '', 'Abbr.'], 'Positionen V-SK-01 (GAN S. 77 Bild 5-8)'),
  pacer: assumption(['Modus', 'Freq.', 'Intens.', '', 'Pause', '', 'Aus'], 'Positionen V-SK-01 (GAN S. 89 Bild 5-15)'),
  confirmOkCancel: gan(['OK', '', '', '', '', '', 'Abbr.'], 'S. 48 Bild 4-10 (Positionen offen)'),
  confirmYesNo: gan(['Ja', '', '', '', '', '', 'Nein'], 'S. 90 (Positionen offen)'),
};
