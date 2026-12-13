/**
 * Abgleich Monitor ↔ Kamera: Der Monitor blinkt in unregelmäßigem Takt schwarz/weiß (flash.ts). Die Zentrale misst die
 * Helligkeit des gespiegelten Monitorbilds und – in einem Raster – die des Kamerabilds, das den Monitor filmt.
 * Gesucht ist die Verschiebung, bei der beide Verläufe am besten übereinstimmen: so viel später zeigt die Kamera dasselbe
 * Ereignis. Das Raster findet den Bildbereich mit dem iPad von selbst; die Belichtungsautomatik der Kamera stört kaum,
 * weil die Korrelation nur auf den Verlauf (nicht auf die absolute Helligkeit) schaut.
 */
export interface LumaSample { t: number; v: number }
export interface GridSample { t: number; cells: number[] }
export interface LagResult { lagMs: number; corr: number; cell: number }

const STEP = 10; // ms Raster
const MIN_CORR = 0.55;

/** Abtastwerte auf ein festes Zeitraster bringen (Wert gilt bis zum nächsten Bild) */
function resample(ts: number[], vs: number[], t0: number, n: number): Float64Array {
  const out = new Float64Array(n);
  let j = 0;
  for (let i = 0; i < n; i++) {
    const t = t0 + i * STEP;
    while (j + 1 < ts.length && ts[j + 1] <= t) j++;
    out[i] = vs[j];
  }
  return out;
}

function corrAt(a: Float64Array, b: Float64Array, lag: number): number {
  // a[i] ↔ b[i + lag]
  const from = Math.max(0, -lag);
  const to = Math.min(a.length, b.length - lag);
  const n = to - from;
  if (n < 100) return 0; // weniger als 1 s Überlappung: nicht aussagekräftig
  let sa = 0, sb = 0;
  for (let i = from; i < to; i++) { sa += a[i]; sb += b[i + lag]; }
  const ma = sa / n, mb = sb / n;
  let num = 0, da = 0, db = 0;
  for (let i = from; i < to; i++) {
    const x = a[i] - ma, y = b[i + lag] - mb;
    num += x * y; da += x * x; db += y * y;
  }
  return da > 0 && db > 0 ? num / Math.sqrt(da * db) : 0;
}

/**
 * Verzögerung der Kamera gegenüber dem Monitor (ms, positiv = Kamera später) oder null, wenn das Blinken im
 * Kamerabild nicht eindeutig zu finden ist. minLag/maxLag: Suchbereich.
 */
export function estimateLag(mon: LumaSample[], cam: GridSample[], minLag = -1000, maxLag = 4000): LagResult | null {
  if (mon.length < 20 || cam.length < 20) return null;
  const t0 = Math.max(mon[0].t, cam[0].t);
  const t1 = Math.min(mon[mon.length - 1].t, cam[cam.length - 1].t);
  const n = Math.floor((t1 - t0) / STEP);
  if (n < 200) return null;
  const m = resample(mon.map((s) => s.t), mon.map((s) => s.v), t0, n);
  // Monitor muss wirklich geblinkt haben (Spannweite der Helligkeit)
  let lo = Infinity, hi = -Infinity;
  for (const x of m) { lo = Math.min(lo, x); hi = Math.max(hi, x); }
  if (hi - lo < 40) return null;
  const cells = cam[0].cells.length;
  const camT = cam.map((s) => s.t);
  let best: LagResult | null = null;
  for (let c = 0; c < cells; c++) {
    const x = resample(camT, cam.map((s) => s.cells[c]), t0, n);
    for (let lag = Math.ceil(minLag / STEP); lag <= Math.floor(maxLag / STEP); lag++) {
      const r = corrAt(m, x, lag);
      if (!best || r > best.corr) best = { lagMs: lag * STEP, corr: r, cell: c };
    }
  }
  return best && best.corr >= MIN_CORR ? best : null;
}

/**
 * Blinkmuster des Monitors aus einem Startwert: abwechselnd schwarz/weiß, Dauer je Phase 200–700 ms – also höchstens
 * 2,5 Hell-Dunkel-Wechsel pro Sekunde (unter der Grenze von 3/s für Lichtempfindliche, WCAG 2.3.1).
 */
export function flashPattern(seed: number, totalMs: number): number[] {
  let s = (seed >>> 0) || 1;
  const rnd = () => { s ^= s << 13; s >>>= 0; s ^= s >>> 17; s ^= s << 5; s >>>= 0; return s / 4294967296; };
  const out: number[] = [];
  let sum = 0;
  while (sum < totalMs) {
    const d = Math.round(200 + rnd() * 500);
    out.push(d);
    sum += d;
  }
  return out;
}

/**
 * Zusätzliche Verzögerung je Quelle für den gemeinsamen Takt: die späteste Quelle gibt den Takt vor, alle anderen
 * warten entsprechend. delays: Quelle → „so viel später als der Monitor“ (Monitor und Mikrofone 0).
 */
export function holdBack(delays: Record<string, number>, max = 4000): Record<string, number> {
  const vals = Object.values(delays);
  const top = Math.max(0, ...vals);
  const out: Record<string, number> = {};
  for (const [id, d] of Object.entries(delays)) out[id] = Math.min(max, Math.max(0, top - d));
  return out;
}
