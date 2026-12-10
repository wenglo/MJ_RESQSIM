/**
 * Messfunktionen des Geräts (Monitoring, GAN Kap. 6): Aus dem wahren Patientenzustand werden
 * die ANGEZEIGTEN Werte – abhängig von Sensoren, Mittelung, Messabläufen und Fehlern.
 */
import { Lead, Physiology } from './physio';

export type PadsType = 'none' | 'corpatch' | 'paddles';
export interface Sensors {
  /** 4-poliges Monitoring-EKG-Kabel an der P-Box */
  ecg4: boolean;
  /** lose Elektroden des 4-pol. Kabels (RA, LA, LL, RL / bzw. R, L, F, N) */
  electrodesOff: string[];
  /** 6-poliges Diagnose-Ergänzungskabel (V1–V6) */
  ecg6: boolean;
  /** Therapieelektroden am Therapiestammkabel */
  pads: PadsType;
  /** Therapieelektroden am Patienten angelegt, mit Hautkontakt (Instruktor hakt an). Das Therapiekabel ist immer gesteckt. */
  padsContact: boolean;
  spo2: boolean;
  co2: boolean;
  /** NIBD-Schlauch ist immer gesteckt; true = Manschette am Patienten angelegt (Instruktor hakt an) */
  nibdCuff: boolean;
  temp1: boolean;
  temp2: boolean;
  cprSensor: boolean;
}

export const DEFAULT_SENSORS: Sensors = {
  ecg4: true, electrodesOff: [], ecg6: false, pads: 'corpatch', padsContact: false,
  spo2: true, co2: true, nibdCuff: false, temp1: false, temp2: false, cprSensor: false,
};

export type NibdMode = 'Erw.' | 'Kind' | 'Neonat';
export interface NibdResult { sys: number; dia: number; map: number; t: number; quality: number; clock: string }
export interface NibdState {
  phase: 'idle' | 'inflating' | 'deflating';
  cuff: number;
  mode: NibdMode;
  initial: number;
  auto: boolean;
  intervalMin: number;
  nextAt: number | null;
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
/** ANNAHME (nicht dokumentiert): Aufpump- und Ablassrate */
export const NIBD_RATES = { inflateMmHgPerS: 18, deflateMmHgPerS: 6, source: 'ANNAHME – Messdauer nicht in GAN dokumentiert' };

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
}

export interface TrendSample { t: number; hf: number | null; spo2: number | null; pp: number | null; etco2: number | null; af: number | null; sys: number | null; dia: number | null; map: number | null }

export class Monitor {
  sensors: Sensors = { ...DEFAULT_SENSORS };
  nibd: NibdState = {
    phase: 'idle', cuff: 0, mode: 'Erw.', initial: NIBD_INITIAL['Erw.'].def, auto: false, intervalMin: 5,
    nextAt: null, last: null, history: [], lockUntil: 0, error: null,
  };
  measured: Measured = { hf: null, hfSource: null, spo2: null, pp: null, pi: null, etco2: null, af: null, t1: null, t2: null, spo2Quality: 0 };
  trend: TrendSample[] = [];
  private spo2Avg: number | null = null;
  private lastTick = 0;
  private lastTrend = -Infinity;
  private sensorSince: Partial<Record<'spo2' | 'co2', number>> = {};
  onNibd?: (r: NibdResult | null, err: string | null) => void;

  constructor(private physio: Physiology, private clock: () => string = () => '') {}

  /** CPR-Sensor: Kompressionsfrequenz (null ohne Sensor oder ohne Kompressionen) */
  cprRate(): number | null {
    const p = this.physio.state;
    return this.sensors.cprSensor && p.cpr ? Math.round(p.cprRate) : null;
  }
  /** CPR-Sensor: Kompressionstiefe in cm (null ohne Sensor oder ohne Kompressionen); Tiefe 5,5 cm ANNAHME */
  cprDepth(t: number): number | null {
    const p = this.physio.state;
    if (!this.sensors.cprSensor || !p.cpr) return null;
    return 5.5 * (0.5 - 0.5 * Math.cos(2 * Math.PI * (p.cprRate / 60) * t));
  }
  /** Gerätedaten verwerfen (NIBD, Trends, Messwerte); Sensoren gibt der Instruktor vor und bleiben. */
  reset() {
    this.nibd = {
      phase: 'idle', cuff: 0, mode: 'Erw.', initial: NIBD_INITIAL['Erw.'].def, auto: false, intervalMin: 5,
      nextAt: null, last: null, history: [], lockUntil: 0, error: null,
    };
    this.measured = { hf: null, hfSource: null, spo2: null, pp: null, pi: null, etco2: null, af: null, t1: null, t2: null, spo2Quality: 0 };
    this.trend = [];
    this.spo2Avg = null;
    this.lastTrend = -Infinity;
    this.lastNibdT = null;
  }

  /** Therapieelektroden gesteckt und am Patienten angelegt */
  padsOn() {
    return this.sensors.pads !== 'none' && this.sensors.padsContact;
  }
  /** Meldung, wenn die Therapieelektroden fehlen (null = angelegt) */
  padsProblem(): string | null {
    return this.sensors.pads === 'none' ? 'Therapieelektr. anschl.' : this.sensors.padsContact ? null : 'Therapieelektroden lose';
  }
  setSensors(p: Partial<Sensors>, t: number) {
    if (p.spo2 && !this.sensors.spo2) this.sensorSince.spo2 = t;
    if (p.co2 && !this.sensors.co2) this.sensorSince.co2 = t;
    this.sensors = { ...this.sensors, ...p };
  }

  /** Ist ein EKG über diese Ableitung verfügbar? */
  leadAvailable(lead: Lead): boolean {
    const s = this.sensors;
    if (lead === 'DE') return s.pads !== 'none' && s.padsContact;
    if (lead.startsWith('V')) return s.ecg6 && s.ecg4 && s.electrodesOff.length === 0;
    return s.ecg4 && s.electrodesOff.length === 0;
  }

  /** II/DE auto: DE bevorzugt, sobald gültiges Signal über Therapieelektroden (GAN S. 71) */
  autoLead(): Lead {
    if (this.leadAvailable('DE')) return 'DE';
    return 'II';
  }

  /** EKG-Wert für die Darstellung inkl. Filter-Bandbreite (hier: keine echte Filterung, Monitoring-Modus) */
  ecg(lead: Lead, t: number): number | null {
    if (!this.leadAvailable(lead)) return null;
    return this.physio.ecg(lead, t);
  }

  pleth(t: number): number | null {
    if (!this.sensors.spo2) return null;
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
    const ppRate = s.spo2 && perfused ? this.physio.detectedRate(t, 8, true) : null;
    if (ecgOk) {
      // Asystolie ohne Schläge ergibt 0; stimulierte Schläge mit Capture werden mitgezählt
      m.hf = this.physio.detectedRate(t, 8);
      m.hfSource = 'EKG';
    } else if (ppRate !== null) {
      m.hf = ppRate;
      m.hfSource = 'PP';
    } else {
      m.hf = null;
      m.hfSource = null;
    }
    // SpO2: Mittelung (Werkseinstellung 8 s, GAN Anhang D) – exponentiell angenähert
    const spo2Ready = s.spo2 && t - (this.sensorSince.spo2 ?? -99) > 6;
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
    if (s.co2 && t - (this.sensorSince.co2 ?? -99) > 3) {
      m.etco2 = Math.round(this.physio.etco2());
      m.af = Math.round(p.rr);
    } else {
      m.etco2 = null;
      m.af = null;
    }
    m.t1 = s.temp1 ? Math.round(p.temp1 * 10) / 10 : null;
    m.t2 = s.temp2 ? Math.round(p.temp2 * 10) / 10 : null;

    this.lastTick = t;
    this.tickNibd(t);
    if (t - this.lastTrend >= 5) {
      this.lastTrend = t;
      const n = this.nibd.last;
      this.trend.push({ t, hf: m.hf, spo2: m.spo2, pp: m.pp, etco2: m.etco2, af: m.af, sys: n?.sys ?? null, dia: n?.dia ?? null, map: n?.map ?? null });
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
    return true;
  }
  nibdStop(t: number) {
    const n = this.nibd;
    if (n.phase === 'idle') return;
    n.phase = 'idle';
    n.cuff = 0;
    n.lockUntil = t + 5;
  }
  /** Intervallmessung ein/aus. Start der ersten Messung erfolgt über [Start] (GAN S. 149). */
  nibdSetAuto(on: boolean) {
    this.nibd.auto = on;
    this.nibd.nextAt = null;
  }

  private tickNibd(t: number) {
    const n = this.nibd;
    const dt = this.lastNibdT === null ? 0 : Math.min(0.5, t - this.lastNibdT);
    this.lastNibdT = t;
    // Manschette während der Messung abgenommen: kein Druckaufbau, Messung bricht ab
    if (n.phase !== 'idle' && !this.sensors.nibdCuff) return this.nibdFinish(t, null, 'NIBD aufpumpen unmöglich');
    if (n.phase === 'inflating') {
      n.cuff = Math.min(n.initial, n.cuff + NIBD_RATES.inflateMmHgPerS * dt);
      if (n.cuff >= n.initial) n.phase = 'deflating';
    } else if (n.phase === 'deflating') {
      n.cuff = Math.max(0, n.cuff - NIBD_RATES.deflateMmHgPerS * dt);
      const p = this.physio.state;
      const perfused = this.physio.circulation();
      const sysAboveCuff = p.sys > n.initial;
      if (!perfused && n.cuff < 40) return this.nibdFinish(t, null, 'Kein NIBD-Signal');
      if (sysAboveCuff && perfused) return this.nibdFinish(t, null, 'NIBD außerhalb Meßbereich');
      if (perfused && n.cuff < p.dia - 8) {
        const map = Math.round(p.dia + (p.sys - p.dia) / 3);
        const quality = p.motionArtifact > 0.5 ? 1 : p.motionArtifact > 0.2 ? 2 : 3;
        return this.nibdFinish(t, { sys: Math.round(p.sys), dia: Math.round(p.dia), map, t, quality, clock: this.clock() }, null);
      }
    } else if (n.auto && n.nextAt !== null && t >= n.nextAt) {
      this.nibdStart(t);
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
      // Initialdruck passt sich an (GAN S. 145) – ANNAHME: sys + 30 mmHg, innerhalb des Bereichs
      const lim = NIBD_INITIAL[n.mode];
      n.initial = Math.max(lim.min, Math.min(lim.max, Math.round((r.sys + 30) / 5) * 5));
    }
    if (n.auto) n.nextAt = t + n.intervalMin * 60;
    this.onNibd?.(r, err);
  }
}
