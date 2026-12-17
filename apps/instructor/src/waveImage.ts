/** Kurven-Vorschaubilder für Drehregler, Zustandskarten und Rhythmus-Auswahl: kurzer Ausschnitt aus der Physiologie,
 *  als Bild-URL zwischengespeichert. */
import { Physiology, rhythmDef } from '@resqsim/sim-core';
import type { P } from './instructorModel';

export type Wave = 'ecg' | 'pleth' | 'co2' | 'art';
const waveCache = new Map<string, string>();
export function waveImage(kind: Wave, st: P, w = 300, hgt = 110): string {
  const key = `${kind}|${st.rhythm}|${st.hr}|${st.pulse}|${st.vfAmplitudeMv}|${st.pvcPerMin}|${st.stElevationMv}|${st.rr}|${st.etco2}|${st.co2Obstruction}|${st.cpr}|${st.cprRate}|${st.cprDepthCm}|${st.sys}|${st.dia}|${st.implantedPacer}|${w}|${hgt}`;
  const hit = waveCache.get(key);
  if (hit) return hit;
  const ph = new Physiology();
  ph.set({ ...st, muscleArtifact: 0, motionArtifact: 0 }, 0);
  const span = kind === 'co2' ? 12 : 3.2;
  ph.advance(0, span + 4);
  const c = document.createElement('canvas');
  c.width = w; c.height = hgt;
  const x = c.getContext('2d')!;
  x.fillStyle = '#141414';
  x.fillRect(0, 0, w, hgt);
  x.strokeStyle = kind === 'ecg' ? '#3ccf5e' : kind === 'pleth' ? '#e8d27a' : kind === 'art' ? '#ff6b6b' : '#e9e9e9';
  x.lineWidth = 2;
  x.lineJoin = 'round';
  x.beginPath();
  const organized = rhythmDef(st.rhythm).organized;
  for (let i = 0; i <= w; i++) {
    const t = 1 + (i / w) * span;
    let y: number;
    if (kind === 'ecg') y = hgt * 0.62 - ph.ecg('II', t) * hgt * 0.32;
    else if (kind === 'pleth') y = hgt * 0.85 - (st.pulse && organized ? ph.pleth(t) : 0) * hgt * 0.6;
    else if (kind === 'art') y = hgt * 0.85 - (ph.art(t) / 180) * hgt * 0.7;
    else y = hgt * 0.85 - (ph.co2(t) / 60) * hgt * 0.7;
    if (i === 0) x.moveTo(i, y); else x.lineTo(i, y);
  }
  x.stroke();
  const url = c.toDataURL();
  if (waveCache.size > 400) waveCache.clear();
  waveCache.set(key, url);
  return url;
}
