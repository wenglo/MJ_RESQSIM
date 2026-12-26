/**
 * Messfunktionen des Geräts (Monitoring, GAN Kap. 6): Aus dem wahren Patientenzustand werden
 * die ANGEZEIGTEN Werte – abhängig von Sensoren, Mittelung, Messabläufen und Fehlern.
 */
import { Lead, Physiology } from './physio';
import { cprCompression, cprStrength, ELECTRODES, leadElectrodes, LIMB_ELECTRODES, type ArtifactInput } from './artifacts';
import type { TechState } from './alarms';

export type PadsType = 'none' | 'corpatch' | 'paddles';
/** Was am Transducer des IBD-Kanals hängt: nichts (kein Kabel), arterieller Katheter, ZVK, Hirndrucksonde */
export type IbpSite = 'none' | 'art' | 'cvp' | 'icp';
/** IBD-Kanäle P1–P4 (Buchse „P1 P2“ und „P3 P4“, Doppelkanal mit Y-Adapter; GAN Tab. 6-4) */
export const IBP_CHANNELS = [1, 2, 3, 4] as const;
/** Dauer der Nullkalibrierung (GAN S. 151: „nach ca. 5 Sekunden abgeschlossen“) */
export const IBP_CAL_S = 5;
export interface IbpValue { sys: number; dia: number; mean: number }
export interface Sensors {
  /** 4-poliges Monitoring-EKG-Kabel an der P-Box */
  ecg4: boolean;
  /** lose Elektroden (IEC: R rot, L gelb, F grün, N schwarz am 4-pol. Kabel; V1–V6 am 6-pol. Kabel) */
  electrodesOff: string[];
  /** Elektroden mit schlechtem Hautkontakt (ausgetrocknet, Haare, Schweiß): Störungen, Netzbrumm */
  electrodesPoor: string[];
  /** 6-poliges Diagnose-Ergänzungskabel (V1–V6) */
  ecg6: boolean;
  /** Therapieelektroden am Therapiestammkabel */
  pads: PadsType;
  /** Therapieelektroden am Patienten angelegt, mit Hautkontakt (Instruktor hakt an). Das Therapiekabel ist immer gesteckt. */
  padsContact: boolean;
  /** corPatch easy Pediatric bzw. Pediatric Extended (nur mit pads 'corpatch'): Das Gerät erkennt sie an der Codierung und
   *  begrenzt die Energie auf 100 J (GAN S. 65, S. 83, Tab. A-23) */
  padsPed: boolean;
  spo2: boolean;
  /** starkes Umgebungslicht auf dem Oxi-Sensor (Sonne, OP-Leuchte; GAN Tab. 11-7) */
  spo2Light: boolean;
  co2: boolean;
  /** NIBD-Schlauch ist immer gesteckt; true = Manschette am Patienten angelegt (Instruktor hakt an) */
  nibdCuff: boolean;
  temp1: boolean;
  temp2: boolean;
  cprSensor: boolean;
  /** IBD-Transducer je Kanal P1–P4 */
  ibp: IbpSite[];
  /** Höhe des Transducers (Zweiwegeventil) über dem Referenzpunkt in cm (rechter Vorhof, bei ICP oberer Ohrrand,
   *  GAN S. 151): positiv = zu hoch → Messwert zu niedrig */
  ibpHeightCm: number[];
  /** Instruktor: nächste Nullkalibrierung schlägt fehl (z. B. Transducer nicht zur Atmosphäre geöffnet) */
  ibpCalFail: boolean;
}

export const DEFAULT_SENSORS: Sensors = {
  ecg4: true, electrodesOff: [], electrodesPoor: [], ecg6: false, pads: 'corpatch', padsContact: false, padsPed: false,
  spo2: true, spo2Light: false, co2: true, nibdCuff: false, temp1: false, temp2: false, cprSensor: false,
  ibp: ['none', 'none', 'none', 'none'], ibpHeightCm: [0, 0, 0, 0], ibpCalFail: false,
};

const PADS: PadsType[] = ['none', 'corpatch', 'paddles'];
const IBP_SITES: IbpSite[] = ['none', 'art', 'cvp', 'icp'];
/** Sensorangaben von außen (Instruktor-Befehl, Szenario): nur bekannte Schlüssel mit gültigem Typ und Wertebereich.
 *  Ein Text statt einer Liste bei `electrodesOff` brachte sonst jede Bildschirmaktualisierung zum Absturz. */
export function validSensorsPartial(x: unknown, cur: Sensors = DEFAULT_SENSORS): Partial<Sensors> {
  const out: Partial<Sensors> = {};
  if (!x || typeof x !== 'object') return out;
  const o = x as Record<string, unknown>;
  for (const k of Object.keys(DEFAULT_SENSORS) as (keyof Sensors)[]) {
    if (!(k in o)) continue;
    const v = o[k];
    if (k === 'electrodesOff' || k === 'electrodesPoor') {
      if (Array.isArray(v)) out[k] = [...new Set(v.filter((e): e is string => ELECTRODES.includes(e as never)))];
    } else if (k === 'ibp') {
      if (Array.isArray(v)) out.ibp = cur.ibp.map((c, i) => (i < v.length ? (IBP_SITES.includes(v[i] as IbpSite) ? (v[i] as IbpSite) : 'none') : c));
    } else if (k === 'ibpHeightCm') {
      if (Array.isArray(v)) out.ibpHeightCm = cur.ibpHeightCm.map((c, i) => (i < v.length ? (typeof v[i] === 'number' && Number.isFinite(v[i]) ? Math.max(-100, Math.min(100, v[i] as number)) : 0) : c));
    } else if (k === 'pads') {
      if (PADS.includes(v as PadsType)) out.pads = v as PadsType;
    } else if (typeof v === 'boolean') (out as Record<string, unknown>)[k] = v;
  }
  return out;
}

export type NibdMode = 'Erw.' | 'Kind' | 'Neonat';
export interface NibdResult { sys: number; dia: number; map: number; t: number; quality: number; clock: string }
export interface NibdState {
  phase: 'idle' | 'inflating' | 'deflating';
  cuff: number;
  /** Zieldruck des laufenden Aufpumpens (Initialdruck, nach Nachpumpen höher) */
  target?: number;
  mode: NibdMode;
  initial: number;
  auto: boolean;
  intervalMin: number;
  nextAt: number | null;
  /** schon einmal nachgepumpt (sys über Aufpumpdruck) */
  reinflated?: boolean;
  /** Funktionstest (Hauptmenü „NIBD“ ► „Test“): Aufpumpen, Halten, Ablassen ohne Messung; Ende der Haltezeit in s */
  test?: { holdUntil: number | null };
  last: NibdResult | null;
  history: NibdResult[];
  lockUntil: number;
  error: string | null;
}

/** GAN S. 143–149: Initialdruck je Modus und Einstellbereiche */
export const NIBD_INITIAL: Record<NibdMode, { def: number; min: number; max: number }> = {
  'Erw.': { def: 160, min: 120, max: 280 }, // Initialdruck Erwachsene 160 mmHg (Foto Mattsee)
  Kind: { def: 120, min: 80, max: 170 },
  Neonat: { def: 90, min: 60, max: 140 },
};
/** Messbereich NIBD je Patientengruppe in mmHg (GAN Anhang, SunTech) – außerhalb: „NIBD außerhalb Meßbereich“ */
export const NIBD_RANGE: Record<NibdMode, { sys: [number, number]; dia: [number, number]; map: [number, number] }> = {
  'Erw.': { sys: [40, 260], dia: [20, 200], map: [26, 220] },
  Kind: { sys: [40, 160], dia: [20, 120], map: [26, 133] },
  Neonat: { sys: [40, 130], dia: [20, 100], map: [26, 110] },
};
/** Messbereich des Druckaufnehmers (GAN Anhang): bis 300 mmHg */
export const NIBD_MAX_CUFF = 300;
/** ANNAHME: Liegt der systolische Druck über dem Aufpumpdruck (keine Oszillationen beim Ablassen oberhalb sys),
 *  pumpt das Gerät einmal um 50 mmHg nach (übliches Verhalten oszillometrischer Module, IEC 80601-2-30). */
export const NIBD_REINFLATE_MMHG = 50;
/** Anzeigebereiche (GAN Anhang): HF 18–300/min, PP 25–240/min, CPR-Frequenz 70–150/min, etCO2 1–100 mmHg,
 *  AF (CO2) 3–150/min. Außerhalb: „--“. */
export const DISPLAY_RANGE = { hf: [18, 300], pp: [25, 240], cpr: [70, 150], etco2: [1, 100], af: [3, 150] } as const;
/** CO2-Sensor: Bereitschaftszeit ca. 5 s (GAN Anhang) */
export const CO2_READY_S = 5;
const inRange = (v: number | null, r: readonly [number, number]) => (v !== null && v >= r[0] && v <= r[1] ? v : null);
/** Aufpumpen gemessen: Pumpe läuft 13,2 s (Aufnahme NIBD.m4a, Gerät Mattsee 2026-12-09) – bei Initialdruck 160 mmHg
 *  ≈ 12 mmHg/s (ANNAHME: erste Messung, also Werkseinstellung 160). Ablassen: GAN Tab. A-36 „variiert abhängig von
 *  Herzfrequenz, Manschettendruck und Manschettenvolumen“, in der Aufnahme nicht mehr enthalten – 6 mmHg/s ANNAHME. */
export const NIBD_RATES = { inflateMmHgPerS: 12, deflateMmHgPerS: 6, source: 'Aufpumpen gemessen (NIBD.m4a); Ablassen ANNAHME' };

export interface Measured {
  hf: number | null;
  hfSource: 'EKG' | 'PP' | null;
  spo2: number | null;
  pp: number | null;
  pi: number | null;
  etco2: number | null;
  af: number | null;
  t1: number | null;
  t2: number | null;
  /** Signalqualität SpO2-Balken 0..1 */
  spo2Quality: number;
  /** IBD P1–P4: null ohne Transducer oder nicht kalibriert */
  ibp: (IbpValue | null)[];
}

/** EKG-Filter laut Konfiguration (GAN S. 167, 176): Monitoring-Tiefpass, 20-Hz-Filter, Diagnose-Tiefpass, Netzfilter */
export interface EcgFilter { lp: number; f20: boolean; dlp: number; mainsHz: number }
/** Netzfrequenz des Stromnetzes (Europa) */
export const GRID_HZ = 50;
/** ANNAHME: Schwelle der Meldung „Oxi: niedrige Perfusion“ (Pi in %); Masimo misst bis 0,02 %, unter ≈ 0,3 % gilt
 *  das Signal als schwach */
export const LOW_PERFUSION_PI = 0.3;

export interface TrendSample { t: number; hf: number | null; spo2: number | null; pp: number | null; etco2: number | null; af: number | null; sys: number | null; dia: number | null; map: number | null; t1: number | null; t2: number | null;
  /** IBD P1–P4 (nur kalibrierte Kanäle, GAN S. 151); fehlt in alten Aufzeichnungen */
  ibp?: (IbpValue | null)[] }
/** Messbereich Temperatur in °C (GAN S. 153) */
export const TEMP_RANGE = [12, 50] as const;

export class Monitor {
  sensors: Sensors = { ...DEFAULT_SENSORS };
  nibd: NibdState = {
    phase: 'idle', cuff: 0, mode: 'Erw.', initial: NIBD_INITIAL['Erw.'].def, auto: false, intervalMin: 5,
    nextAt: null, last: null, history: [], lockUntil: 0, error: null,
  };
  measured: Measured = { hf: null, hfSource: null, spo2: null, pp: null, pi: null, etco2: null, af: null, t1: null, t2: null, spo2Quality: 0, ibp: [null, null, null, null] };
  trend: TrendSample[] = [];
  private spo2Avg: number | null = null;
  /** geglättete Pulsfrequenz der Pulsoximetrie (eigene Mittelung, unabhängig von der EKG-HF) */
  private ppAvg: number | null = null;
  private lastTick = 0;
  private lastTrend = -Infinity;
  private sensorSince: Partial<Record<'spo2' | 'co2', number>> = {};
  filter: EcgFilter = { lp: 25, f20: true, dlp: 150, mainsHz: 50 };
  /** IBD-Kanäle: Nullkalibrierung, laufende Kalibrierung, Kalibrierversuch ohne Kabel */
  ibpCal: { calibrated: boolean; until: number | null; noCable: boolean; failed: boolean }[] = IBP_CHANNELS.map(() => ({ calibrated: false, until: null, noCable: false, failed: false }));
  /** Kabel/Sensoren, die seit dem Einschalten angeschlossen waren (für „… lose“-Alarme) */
  private seen = { ecg4: true, ecg6: false, temp1: false, temp2: false, cprSensor: false, spo2: true, co2: true };
  onNibd?: (r: NibdResult | null, err: string | null) => void;

  constructor(private physio: Physiology, private clock: () => string = () => '') {}

  /** CPR-Sensor: Kompressionsfrequenz (null ohne Sensor oder ohne Kompressionen) */
  cprRate(): number | null {
    const p = this.physio.state;
    // außerhalb des Messbereichs 70–150/min: „--“ (GAN Anhang)
    return this.sensors.cprSensor && p.cpr ? inRange(Math.round(p.cprRate), DISPLAY_RANGE.cpr) : null;
  }
  /** CPR-Sensor: Kompressionstiefe in cm (null ohne Sensor oder ohne Kompressionen). Mittlere Tiefe gibt der Instruktor vor (cprDepthCm)
   *  ± 0,5 cm, synchron zu Druck-, Pleth- und EKG-Störung */
  cprDepth(t: number): number | null {
    const p = this.physio.state;
    if (!this.sensors.cprSensor || !p.cpr) return null;
    // Stärke 0,7–1,0 → Tiefe ± 0,5 cm um die vom Instruktor vorgegebene mittlere Tiefe
    const a = cprStrength(t, p.cprRate);
    return (cprCompression(t, p.cprRate) / a) * (p.cprDepthCm + (a - 0.85) / 0.3);
  }
  /** Gerätedaten verwerfen (NIBD, Trends, Messwerte); Sensoren gibt der Instruktor vor und bleiben. */
  reset() {
    this.nibd = {
      phase: 'idle', cuff: 0, mode: 'Erw.', initial: NIBD_INITIAL['Erw.'].def, auto: false, intervalMin: 5,
      nextAt: null, last: null, history: [], lockUntil: 0, error: null,
    };
    this.measured = { hf: null, hfSource: null, spo2: null, pp: null, pi: null, etco2: null, af: null, t1: null, t2: null, spo2Quality: 0, ibp: [null, null, null, null] };
    this.trend = [];
    this.spo2Avg = null;
    this.ppAvg = null;
    this.lastTrend = -Infinity;
    this.lastNibdT = null;
    const s = this.sensors;
    this.seen = { ecg4: s.ecg4, ecg6: s.ecg6, temp1: s.temp1, temp2: s.temp2, cprSensor: s.cprSensor, spo2: s.spo2, co2: s.co2 };
    this.ibpCal = IBP_CHANNELS.map(() => ({ calibrated: false, until: null, noCable: false, failed: false }));
  }

  // ───────────── IBD (GAN Kap. 6.9) ─────────────
  /** Druck am Transducer des Kanals (1–4) in mmHg; null ohne Transducer */
  private ibpRaw(ch: number, t: number): number | null {
    const site = this.sensors.ibp[ch - 1];
    // hydrostatischer Fehler: 1 cm Wassersäule = 0,74 mmHg
    const off = -0.74 * (this.sensors.ibpHeightCm[ch - 1] ?? 0);
    if (site === 'art') return this.physio.art(t) + off;
    if (site === 'cvp') return this.physio.cvp(t) + off;
    if (site === 'icp') return this.physio.icp(t) + off;
    return null;
  }
  /** Kurve: nur kalibrierte Kanäle („NON CAL“ sonst, GAN S. 151) */
  ibp(ch: number, t: number): number | null {
    return this.ibpCal[ch - 1]?.calibrated ? this.ibpRaw(ch, t) : null;
  }
  /** Kanalzustand für die Anzeige */
  ibpStatus(ch: number): 'none' | 'noncal' | 'cal' | 'ok' {
    const c = this.ibpCal[ch - 1];
    if (this.sensors.ibp[ch - 1] === 'none') return 'none';
    if (c.until !== null) return 'cal';
    return c.calibrated ? 'ok' : 'noncal';
  }
  /** Nullkalibrierung starten (Hauptmenü IBD → Kalibrierung P[n] oder Parameterkontextmenü). Ohne Kabel: Alarm
   *  „IBD-P[n]-Kabel lose“. ANNAHME: Der Transducer ist dabei zur Atmosphäre geöffnet (wird nicht simuliert). */
  ibpCalibrate(ch: number, t: number): boolean {
    const c = this.ibpCal[ch - 1];
    if (!c) return false;
    if (this.sensors.ibp[ch - 1] === 'none') { c.noCable = true; return false; }
    c.until = t + IBP_CAL_S;
    c.noCable = false;
    c.failed = false;
    return true;
  }
  private ibpUpdated = [0, 0, 0, 0];
  private tickIbp(t: number) {
    const m = this.measured;
    IBP_CHANNELS.forEach((ch, i) => {
      const c = this.ibpCal[i];
      if (this.sensors.ibp[i] !== 'none') c.noCable = false;
      if (c.until !== null && t >= c.until) {
        c.until = null;
        // Fehlerfall: technischer Alarm, Kanal bleibt unkalibriert (GAN S. 151)
        c.failed = this.sensors.ibpCalFail || this.sensors.ibp[i] === 'none';
        c.calibrated = !c.failed;
      }
      // Werte aus der Kurve der letzten 4 s: Maximum = systolisch, Minimum = diastolisch, zeitliches Mittel;
      // Aktualisierung einmal pro Sekunde
      if (!c.calibrated || this.sensors.ibp[i] === 'none') { m.ibp[i] = null; return; }
      if (m.ibp[i] && t - this.ibpUpdated[i] < 1) return;
      this.ibpUpdated[i] = t;
      let mx = -Infinity, mn = Infinity, sum = 0;
      const n = 200;
      for (let k = 0; k < n; k++) { const v = this.ibpRaw(ch, t - 4 + (k * 4) / n)!; mx = Math.max(mx, v); mn = Math.min(mn, v); sum += v; }
      m.ibp[i] = { sys: Math.round(mx), dia: Math.round(mn), mean: Math.round(sum / n) };
    });
  }

  /** Therapieelektroden gesteckt und am Patienten angelegt */
  padsOn() {
    return this.sensors.pads !== 'none' && this.sensors.padsContact;
  }
  /** Kinder-Klebeelektroden (corPatch easy Pediatric) gesteckt: Kinderenergien, höchstens 100 J */
  padsChild() {
    return this.sensors.pads === 'corpatch' && this.sensors.padsPed;
  }
  /** Meldung, wenn die Therapieelektroden fehlen (null = angelegt) */
  padsProblem(): string | null {
    return this.sensors.pads === 'none' ? 'Therapieelektr. anschl.' : this.sensors.padsContact ? null : 'Therapieelektroden lose';
  }
  setSensors(raw: Partial<Sensors>, t: number) {
    const p = validSensorsPartial(raw, this.sensors);
    if (p.spo2 && !this.sensors.spo2) this.sensorSince.spo2 = t;
    if (p.co2 && !this.sensors.co2) this.sensorSince.co2 = t;
    this.sensors = { ...this.sensors, ...p, ...(p.ibp ? { ibp: [...p.ibp] } : {}), ...(p.ibpHeightCm ? { ibpHeightCm: [...p.ibpHeightCm] } : {}) };
    for (const k of ['ecg4', 'ecg6', 'temp1', 'temp2', 'cprSensor', 'spo2', 'co2'] as const) if (this.sensors[k]) this.seen[k] = true;
    // Manschette angelegt: Ursache von „NIBD aufpumpen unmöglich“ behoben → Alarm erlischt (nicht erst bei der nächsten Messung)
    if (p.nibdCuff && this.nibd.error === 'NIBD aufpumpen unmöglich') this.nibd.error = null;
  }

  /** Technische Zustände für die Alarme (GAN Tab. 11-1) */
  techState(): TechState {
    const s = this.sensors;
    const p = this.physio.state;
    const off = s.ecg4 ? s.electrodesOff.filter((e) => LIMB_ELECTRODES.includes(e as never) || (s.ecg6 && e.startsWith('V'))) : [];
    return {
      electrodesOff: off,
      oxiLost: this.seen.spo2 && !s.spo2,
      co2Lost: this.seen.co2 && !s.co2,
      ecg4Lost: this.seen.ecg4 && !s.ecg4,
      ecg6Lost: this.seen.ecg6 && !s.ecg6,
      cprLost: this.seen.cprSensor && !s.cprSensor,
      // gelöst nach vorherigem Anschluss, oder Messwert < 12 °C (GAN S. 153: „unter Umständen … T[X]-Sensor lose“)
      tempLost: [
        ...((this.seen.temp1 && !s.temp1) || (s.temp1 && p.temp1 < TEMP_RANGE[0]) ? [1 as const] : []),
        ...((this.seen.temp2 && !s.temp2) || (s.temp2 && p.temp2 < TEMP_RANGE[0]) ? [2 as const] : []),
      ],
      spo2Interference: s.spo2 && s.spo2Light,
      spo2LowPerf: s.spo2 && !s.spo2Light && this.physio.circulation() && p.perfusionIndex < LOW_PERFUSION_PI,
      nibdError: this.nibd.error,
      // „IBD-[X]-Sensor lose“ nur, wenn der Transducer schon einmal angeschlossen und kalibriert war (GAN S. 151)
      ibpLost: IBP_CHANNELS.filter((ch) => this.ibpCal[ch - 1].calibrated && s.ibp[ch - 1] === 'none'),
      ibpNoCable: IBP_CHANNELS.filter((ch) => this.ibpCal[ch - 1].noCable),
      ibpCalError: IBP_CHANNELS.some((ch) => this.ibpCal[ch - 1].failed),
      pacerNoEcg: false,
    };
  }

  /** Ist ein EKG über diese Ableitung verfügbar? */
  leadAvailable(lead: Lead): boolean {
    const s = this.sensors;
    if (lead === 'DE') return s.pads !== 'none' && s.padsContact;
    if (!s.ecg4 || (lead.startsWith('V') && !s.ecg6)) return false;
    // eine Ableitung fällt nur aus, wenn eine ihrer Elektroden lose ist (R lose: III bleibt; GAN Tab. 11-6).
    // ANNAHME: Ist nur N (Bezug) lose, bleiben die Ableitungen sichtbar, aber stark gestört (Netzbrumm).
    return leadElectrodes(lead).every((e) => e === 'N' || !s.electrodesOff.includes(e));
  }

  /** II/DE auto: DE bevorzugt, sobald gültiges Signal über Therapieelektroden (GAN S. 71).
   *  Bei laufender Stimulation führen die Therapieelektroden den Schrittmacherstrom: das EKG kommt dann über das
   *  EKG-Kabel (DEMAND braucht es ohnehin, GAN S. 88) – nur dort sind Spikes und stimulierte Komplexe zu sehen
   *  (in DE nicht darstellbar, GAN S. 85). */
  autoLead(): Lead {
    if (this.physio.pacingActive() && this.leadAvailable('II')) return 'II';
    if (this.leadAvailable('DE')) return 'DE';
    return 'II';
  }

  /** EKG für Anzeige/Ausdruck inkl. Störsignalen in der Bandbreite der Betriebsart: Monitoring (Tiefpass 25/40/150 Hz,
   *  20-Hz-Filter) oder Diagnose (R-EKG, 150 Hz). */
  ecg(lead: Lead, t: number, diag = false): number | null {
    if (!this.leadAvailable(lead)) return null;
    return this.physio.ecg(lead, t, this.artifactInput(diag, t));
  }
  private artCache: { key: string; mon: ArtifactInput; diag: ArtifactInput } | null = null;
  private artifactInput(diag: boolean, t: number): ArtifactInput {
    // Störsignale (Muskelzittern, Bewegung, CPR) zum Zeitpunkt t – im Langzeit-EKG die damaligen
    const p = this.physio.stateAt(t), s = this.sensors, f = this.filter;
    const poor = s.electrodesOff.includes('N') ? [...s.electrodesPoor, 'N'] : s.electrodesPoor;
    const key = `${p.muscleArtifact}|${p.motionArtifact}|${p.cpr}|${p.cprRate}|${poor.join()}|${f.lp}|${f.f20}|${f.dlp}|${f.mainsHz}`;
    if (this.artCache?.key !== key) {
      const base = { muscle: p.muscleArtifact, motion: p.motionArtifact, cpr: p.cpr, cprRate: p.cprRate, poor, notchOk: f.mainsHz === GRID_HZ };
      this.artCache = { key, mon: { ...base, bandwidthHz: f.f20 ? Math.min(20, f.lp) : f.lp }, diag: { ...base, bandwidthHz: f.dlp } };
    }
    return diag ? this.artCache.diag : this.artCache.mon;
  }

  pleth(t: number): number | null {
    // Umgebungslicht: der Sensor liefert kein verwertbares Signal (Meldung „Oxi: Interferenz“)
    if (!this.sensors.spo2 || this.sensors.spo2Light) return null;
    const pi = this.physio.state.perfusionIndex;
    return this.physio.pleth(t) * Math.min(1.2, 0.35 + pi / 5);
  }

  co2(t: number): number | null {
    return this.sensors.co2 ? this.physio.co2(t) : null;
  }

  tick(t: number) {
    const p = this.physio.state;
    const s = this.sensors;
    const m = this.measured;
    const ecgOk = this.leadAvailable('II') || this.leadAvailable('DE');
    // HF: aus EKG, sonst aus Pulsoximetrie (PP). SpO2/PP nur bei eigenem Kreislauf: unter Thoraxkompressionen ohne
    // ROSC liefert die Pulsoximetrie keinen verlässlichen Wert (ERC 2021) – die Plethkurve zeigt dann nur die Kompressionen
    const perfused = this.physio.circulation();
    const oxiOk = s.spo2 && !s.spo2Light;
    // PP aus der Pulswelle mit eigener Glättung (≈ 1 s): nahe an der HF, aber nicht identisch (siehe physio.pulseRate)
    const ppRaw = oxiOk && perfused ? this.physio.pulseRate(t) : null;
    const dtPp = Math.max(0, Math.min(1, t - this.lastTick));
    if (ppRaw === null || ppRaw === 0) this.ppAvg = ppRaw === 0 ? 0 : this.ppAvg;
    else this.ppAvg = this.ppAvg === null || this.ppAvg === 0 || Math.abs(ppRaw - this.ppAvg) > 40 ? ppRaw : this.ppAvg + (ppRaw - this.ppAvg) * Math.min(1, dtPp / 0.8);
    const ppRate = oxiOk && perfused ? inRange(this.ppAvg === null ? null : Math.round(this.ppAvg), DISPLAY_RANGE.pp) : null;
    if (!oxiOk || !perfused) this.ppAvg = null;
    if (ecgOk) {
      // Asystolie ohne Schläge ergibt 0; stimulierte Schläge mit Capture werden mitgezählt
      // Anzeigebereich 18–300/min; Asystolie (keine Schläge) zeigt 0
      const r = this.physio.detectedRate(t, 8);
      m.hf = r === 0 ? 0 : inRange(r, DISPLAY_RANGE.hf);
      m.hfSource = 'EKG';
    } else if (ppRate !== null) {
      m.hf = ppRate;
      m.hfSource = 'PP';
    } else {
      m.hf = null;
      m.hfSource = null;
    }
    // SpO2: Mittelung (Werkseinstellung 8 s, GAN Anhang D) – exponentiell angenähert
    const spo2Ready = oxiOk && t - (this.sensorSince.spo2 ?? -99) > 6;
    if (spo2Ready && perfused) {
      const target = p.spo2;
      const dt = Math.max(0, Math.min(1, t - this.lastTick));
      this.spo2Avg = this.spo2Avg === null ? target : this.spo2Avg + (target - this.spo2Avg) * Math.min(1, dt / 8);
      m.spo2 = Math.round(this.spo2Avg);
      m.pp = ppRate;
      m.pi = Math.round(p.perfusionIndex * 10) / 10;
      m.spo2Quality = Math.min(1, p.perfusionIndex / 4) * (1 - p.motionArtifact);
    } else {
      if (!s.spo2) this.spo2Avg = null;
      m.spo2 = null;
      m.pp = null;
      m.pi = null;
      m.spo2Quality = 0;
    }
    // CO2: endtidal + AF aus Kapnografie (Priorität CO2, Anhang D)
    if (s.co2 && t - (this.sensorSince.co2 ?? -99) > CO2_READY_S) {
      // Anzeigebereich etCO2 1–100 mmHg; AF 3–150/min, darunter „--“ (Apnoe: eigener Alarm)
      m.etco2 = inRange(Math.round(this.physio.etco2()), DISPLAY_RANGE.etco2);
      m.af = inRange(Math.round(p.rr), DISPLAY_RANGE.af);
    } else {
      m.etco2 = null;
      m.af = null;
    }
    // Messbereich 12,0–50,0 °C, außerhalb „--,-“ (GAN S. 153)
    const temp = (on: boolean, v: number) => (on && v >= TEMP_RANGE[0] && v <= TEMP_RANGE[1] ? Math.round(v * 10) / 10 : null);
    m.t1 = temp(s.temp1, p.temp1);
    m.t2 = temp(s.temp2, p.temp2);

    this.lastTick = t;
    this.tickIbp(t);
    this.tickNibd(t);
    if (t - this.lastTrend >= 5) {
      this.lastTrend = t;
      const n = this.nibd.last;
      this.trend.push({ t, hf: m.hf, spo2: m.spo2, pp: m.pp, etco2: m.etco2, af: m.af, sys: n?.sys ?? null, dia: n?.dia ?? null, map: n?.map ?? null, t1: m.t1, t2: m.t2, ibp: m.ibp.map((v) => (v ? { ...v } : null)) });
      if (this.trend.length > 8 * 720) this.trend.shift(); // 8 h bei 5-s-Raster
    }
  }

  // ───────────── NIBD (GAN S. 143–149) ─────────────
  nibdStart(t: number): boolean {
    const n = this.nibd;
    if (n.phase !== 'idle' || t < n.lockUntil) return false;
    n.error = null;
    if (!this.sensors.nibdCuff) {
      n.error = 'NIBD aufpumpen unmöglich';
      this.onNibd?.(null, n.error);
      return false;
    }
    n.phase = 'inflating';
    n.reinflated = false;
    n.target = n.initial;
    return true;
  }
  /** NIBD-Funktionstest (Hauptmenü „NIBD“ ► „Test“, Schulung SW 3.1). ANNAHME (im GAN nicht beschrieben): Manschette
   *  auf den Initialdruck aufpumpen, 5 s halten (Dichtigkeit), ablassen; Ergebnis über onNibdTest. */
  nibdTest(t: number): boolean {
    const n = this.nibd;
    if (n.phase !== 'idle' || t < n.lockUntil) return false;
    if (!this.sensors.nibdCuff) { this.onNibdTest?.(false); return false; }
    n.error = null;
    n.phase = 'inflating';
    n.target = n.initial;
    n.reinflated = true;
    n.test = { holdUntil: null };
    return true;
  }
  onNibdTest?: (ok: boolean) => void;
  nibdStop(t: number) {
    const n = this.nibd;
    if (n.phase === 'idle') return;
    n.phase = 'idle';
    n.cuff = 0;
    n.test = undefined;
    n.lockUntil = t + 5;
  }
  /** Intervallmessung ein/aus. Start der ersten Messung erfolgt über [Start] (GAN S. 149). */
  /** new patient: nothing measured yet, no measurement running; patient category, inflation pressure and interval stay as set */
  nibdClear() {
    Object.assign(this.nibd, { phase: 'idle', cuff: 0, auto: false, nextAt: null, last: null, history: [], lockUntil: 0, error: null });
  }
  nibdSetAuto(on: boolean) {
    this.nibd.auto = on;
    this.nibd.nextAt = null;
  }

  private tickNibd(t: number) {
    const n = this.nibd;
    const dt = this.lastNibdT === null ? 0 : Math.min(0.5, t - this.lastNibdT);
    this.lastNibdT = t;
    // Manschette während der Messung abgenommen: kein Druckaufbau, Messung bricht ab
    if (n.phase !== 'idle' && !this.sensors.nibdCuff) {
      if (n.test) { n.test = undefined; n.phase = 'idle'; n.cuff = 0; n.lockUntil = t + 5; this.onNibdTest?.(false); return; }
      return this.nibdFinish(t, null, 'NIBD aufpumpen unmöglich');
    }
    if (n.test && n.phase !== 'idle') {
      // Test: aufpumpen → halten → ablassen, keine Oszillometrie
      if (n.phase === 'inflating') {
        n.cuff = Math.min(n.target ?? n.initial, n.cuff + NIBD_RATES.inflateMmHgPerS * dt);
        if (n.cuff >= (n.target ?? n.initial)) { n.phase = 'deflating'; n.test.holdUntil = t + 5; }
      } else if (n.test.holdUntil !== null && t < n.test.holdUntil) {
        // Druck halten
      } else {
        n.cuff = Math.max(0, n.cuff - 3 * NIBD_RATES.deflateMmHgPerS * dt);
        if (n.cuff <= 0) { n.test = undefined; n.phase = 'idle'; n.lockUntil = t + 5; this.onNibdTest?.(true); }
      }
      return;
    }
    if (n.phase === 'inflating') {
      const target = n.target ?? n.initial;
      n.cuff = Math.min(target, n.cuff + NIBD_RATES.inflateMmHgPerS * dt);
      if (n.cuff >= target) n.phase = 'deflating';
    } else if (n.phase === 'deflating') {
      n.cuff = Math.max(0, n.cuff - NIBD_RATES.deflateMmHgPerS * dt);
      const p = this.physio.state;
      const perfused = this.physio.circulation();
      if (!perfused && n.cuff < 40) return this.nibdFinish(t, null, 'Kein NIBD-Signal');
      // gleich zu Beginn des Ablassens Oszillationen → sys liegt über dem Aufpumpdruck: einmal nachpumpen
      if (perfused && p.sys > (n.target ?? n.initial)) {
        if (!n.reinflated && (n.target ?? n.initial) < NIBD_MAX_CUFF) {
          n.reinflated = true;
          n.target = Math.min(NIBD_MAX_CUFF, (n.target ?? n.initial) + NIBD_REINFLATE_MMHG);
          n.phase = 'inflating';
          return;
        }
        return this.nibdFinish(t, null, 'NIBD außerhalb Meßbereich');
      }
      // Bewegung/Erschütterung überlagert die Oszillationen (GAN Tab. 11-1: „Patient ruhig … keine Fahrzeugerschütterungen“)
      if (perfused && p.motionArtifact >= 0.5 && n.cuff < p.sys) return this.nibdFinish(t, null, 'NIBD-Signal gestört');
      // ANNAHME: sehr kleine Oszillationen bei Schock (sys < 50 mmHg oder Blutdruckamplitude < 15 mmHg)
      if (perfused && (p.sys < 50 || p.sys - p.dia < 15) && n.cuff < p.dia) return this.nibdFinish(t, null, 'NIBD-Signal schwach');
      if (perfused && n.cuff < p.dia - 8) {
        const map = Math.round(p.dia + (p.sys - p.dia) / 3);
        // Werte außerhalb des Messbereichs der Patientengruppe werden nicht angezeigt (GAN Tab. 11-1, Anhang)
        const rg = NIBD_RANGE[n.mode];
        if (!inRange(p.sys, rg.sys) || !inRange(p.dia, rg.dia) || !inRange(map, rg.map)) return this.nibdFinish(t, null, 'NIBD außerhalb Meßbereich');
        const quality = p.motionArtifact > 0.5 ? 1 : p.motionArtifact > 0.2 ? 2 : 3;
        return this.nibdFinish(t, { sys: Math.round(p.sys), dia: Math.round(p.dia), map, t, quality, clock: this.clock() }, null);
      }
    } else if (n.auto && n.nextAt !== null && t >= n.nextAt) {
      // Start nicht möglich (z. B. Manschette nicht angelegt): Fehler einmal melden, nächster Versuch nach dem
      // Intervall – nicht in jedem Takt erneut
      if (!this.nibdStart(t)) n.nextAt = t + n.intervalMin * 60;
    }
  }
  private lastNibdT: number | null = null;

  private nibdFinish(t: number, r: NibdResult | null, err: string | null) {
    const n = this.nibd;
    n.phase = 'idle';
    n.cuff = 0;
    n.lockUntil = t + 5; // erneute Messung erst nach 5 s (GAN S. 148)
    n.error = err;
    if (r) {
      n.last = r;
      n.history.unshift(r);
      n.history = n.history.slice(0, 5);
      // Initialdruck passt sich nach der Messung an (GAN S. 145): ca. 30 mmHg über systolisch, wie GAN Kap. 6.8.3 für die
      // Einstellung von Hand empfiehlt; Rundung auf 5 mmHg ANNAHME
      const lim = NIBD_INITIAL[n.mode];
      n.initial = Math.max(lim.min, Math.min(lim.max, Math.round((r.sys + 30) / 5) * 5));
    }
    if (n.auto) n.nextAt = t + n.intervalMin * 60;
    this.onNibd?.(r, err);
  }
}
