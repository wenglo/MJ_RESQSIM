/** Metronom und CPR-Auswertung (CPR summary). Teil der Device State Engine (device.ts). */
import type { Device } from '../device';
import { cprStrength } from '../artifacts';
import { MetronomeMode } from './types';
import { hhmm } from './util';

export class CprUnit {
  constructor(private readonly d: Device) {}

  // ════════════════════ Metronom (GAN S. 93–94) ════════════════════
  setMetronome(m: MetronomeMode, t: number) {
    this.d.s.metronome.mode = m;
    this.d.s.metronome.startedAt = t;
    this.d.s.metronome.lastIdx = -1;
    this.d.log.add(t, 'metronome', { mode: m });
  }

  /** Zeitplan einer Periode: Liste von [Zeit ms, Tonart] */
  metronomeSchedule(): { period: number; ticks: [number, 'comp' | 'compHigh' | 'ventIn' | 'ventOut'][] } {
    const m = this.d.s.metronome.mode;
    const child = m.startsWith('Kind');
    const rate = Number(this.d.cfg.get(child ? 'Defi.CPR.compChild' : 'Defi.CPR.compAdult')) || 100;
    const iv = 60_000 / rate;
    const ticks: [number, 'comp' | 'compHigh' | 'ventIn' | 'ventOut'][] = [];
    if (m.endsWith('kont.')) {
      // kontinuierlich: Kompressionen + Beatmung alle 6 s (ANNAHME, 10/min)
      const n = Math.round(6000 / iv);
      for (let i = 0; i < n; i++) ticks.push([i * iv, 'comp']);
      ticks.push([0, 'ventIn']);
      ticks.push([1000, 'ventOut']);
      return { period: n * iv, ticks };
    }
    const comps = m.includes('15:2') ? 15 : 30;
    for (let i = 0; i < comps; i++) ticks.push([i * iv, i >= comps - 5 ? 'compHigh' : 'comp']); // letzte 5 höher
    const ventS = Number(this.d.cfg.get(m.includes('15:2') ? 'Defi.CPR.vent15Child' : child ? 'Defi.CPR.vent30Child' : 'Defi.CPR.vent30Adult')) || 4;
    const vStart = comps * iv;
    const each = (ventS * 1000) / 2;
    for (let b = 0; b < 2; b++) {
      ticks.push([vStart + b * each, 'ventIn']);
      ticks.push([vStart + b * each + each * 0.5, 'ventOut']);
    }
    return { period: vStart + ventS * 1000, ticks };
  }

  tickMetronome(t: number) {
    const m = this.d.s.metronome;
    if (m.mode === 'Aus' || !this.d.defibMode()) return;
    const { period, ticks } = this.metronomeSchedule();
    const el = (t - m.startedAt) % period;
    const cycle = Math.floor((t - m.startedAt) / period);
    ticks.forEach(([at, type], i) => {
      const id = cycle * 1000 + i;
      if (el >= at && el < at + 120 && id > m.lastIdx) {
        m.lastIdx = id;
        this.d.cue({ k: 'metro', type });
      }
    });
  }

  /** jede Sekunde: CPR-Feedback-Sensor misst Frequenz und Tiefe */
  tickCprStats(t: number) {
    const st = this.d.cprStats;
    const ts = t / 1000;
    if (st.lastSample !== null && ts - st.lastSample < 1) return;
    const dt = st.lastSample === null ? 0 : Math.min(2, ts - st.lastSample);
    st.lastSample = ts;
    const rate = this.d.monitor.cprRate();
    if (rate !== null) {
      if (st.first === null) st.first = ts;
      if (st.pauseFrom !== null) { st.pauses.push(ts - st.pauseFrom); st.pauseFrom = null; }
      st.last = ts;
      st.handsOnS += dt;
      st.compressions += (rate * dt) / 60;
      const p = this.d.physio.state;
      const depth = p.cprDepthCm + (cprStrength(ts, p.cprRate) - 0.85) / 0.3;
      st.depthSum += depth * dt;
      if (depth >= 5 && depth <= 6) st.inDepth += dt;
      if (rate >= 100 && rate <= 120) st.inRate += dt;
    } else if (st.first !== null && st.pauseFrom === null) st.pauseFrom = ts;
  }

  /** Auswertung als Druckzeilen; null ohne CPR-Daten. Inhalt ANNAHME (GAN nennt nur „CPR-Auswertung“) */
  cprSummaryLines(t: number): string[] | null {
    const st = this.d.cprStats;
    if (st.first === null || st.last === null || st.handsOnS < 1) return null;
    const span = Math.max(1, (st.pauseFrom !== null ? t / 1000 : st.last) - st.first);
    const pct = (x: number) => `${Math.round((100 * x) / st.handsOnS)} %`;
    const mmss = (x: number) => `${Math.floor(x / 60)}:${String(Math.round(x % 60)).padStart(2, '0')}`;
    const pauses = [...st.pauses, ...(st.pauseFrom !== null ? [t / 1000 - st.pauseFrom] : [])];
    return [
      `Beginn: ${hhmm(this.d.clockDate(st.first * 1000))}   Ende: ${hhmm(this.d.clockDate(st.last * 1000))}`,
      `Dauer Reanimation: ${mmss(span)} min`,
      `Kompressionsanteil (CCF): ${Math.min(100, Math.round((100 * st.handsOnS) / span))} %`,
      `Kompressionen: ${Math.round(st.compressions)}`,
      `Mittlere Frequenz: ${Math.round((st.compressions * 60) / st.handsOnS)} /min   im Zielbereich 100-120: ${pct(st.inRate)}`,
      `Mittlere Tiefe: ${(st.depthSum / st.handsOnS).toFixed(1).replace('.', ',')} cm   im Zielbereich 5-6 cm: ${pct(st.inDepth)}`,
      `Pausen > 10 s: ${pauses.filter((x) => x > 10).length}   längste Pause: ${pauses.length ? Math.round(Math.max(...pauses)) : 0} s`,
    ];
  }

}
