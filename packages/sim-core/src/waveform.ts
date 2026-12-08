/**
 * Waveform Engine – PLATZHALTER für M1.
 *
 * ⚠ Diese Kurven sind Demo-Signale, damit die Darstellung getestet werden kann.
 * Sie sind NICHT fachlich validiert und ersetzen nicht die Physiological/Waveform Engine aus M4.
 * Alle Funktionen sind rein: Wert = f(Zeit, Parameter). Damit sind sie unabhängig von der Bildrate.
 */

export interface DemoVitals {
  hr: number; // 1/min
  spo2: number; // %
  etco2: number; // mmHg
  rr: number; // 1/min
}

export const DEMO_VITALS: DemoVitals = { hr: 72, spo2: 97, etco2: 38, rr: 14 };

const g = (x: number, mu: number, sigma: number, a: number) => a * Math.exp(-((x - mu) ** 2) / (2 * sigma ** 2));

/** Ableitung-II-artiger Sinusschlag als Summe von Gauß-Kurven, Amplitude in mV. */
export function demoEcg(tS: number, hr: number): number {
  if (hr <= 0) return 0;
  const rr = 60 / hr;
  const xs = tS % rr; // Sekunden seit Schlagbeginn; Komplexdauer fix, nur die Pause skaliert
  return (
    g(xs, 0.1, 0.025, 0.12) + // P
    g(xs, 0.2, 0.008, -0.1) + // Q
    g(xs, 0.22, 0.01, 1.1) + // R
    g(xs, 0.24, 0.01, -0.25) + // S
    g(xs, 0.45, 0.045, 0.3) // T
  );
}

/** Plethysmogramm, normiert 0..1, Pulswelle verzögert zur R-Zacke. */
export function demoPleth(tS: number, hr: number): number {
  if (hr <= 0) return 0;
  const rr = 60 / hr;
  const xs = ((tS - 0.22 - 0.2 + rr * 10) % rr);
  return g(xs, 0.15, 0.07, 1) + g(xs, 0.38, 0.06, 0.35);
}

/** Kapnogramm in mmHg (Rechteck-ähnliches Plateau). */
export function demoCo2(tS: number, rr: number, etco2: number): number {
  if (rr <= 0) return 0;
  const period = 60 / rr;
  const x = (tS % period) / period;
  if (x < 0.4) return 0;
  if (x < 0.47) return etco2 * ((x - 0.4) / 0.07);
  if (x < 0.85) return etco2 * (0.94 + 0.06 * ((x - 0.47) / 0.38));
  if (x < 0.9) return etco2 * (1 - (x - 0.85) / 0.05);
  return 0;
}
