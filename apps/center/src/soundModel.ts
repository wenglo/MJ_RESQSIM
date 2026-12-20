/**
 * Zentrale · Publikum · „Ton am Beamer“: welche Quellen das Publikum live hört (Hub: stage.audio, z. B. "monitor,mic1";
 * mehrere werden gemischt). Reine Funktionen für die Schalterreihe in connect.ts.
 * Anlass: Mit der alten Debriefer-Seite (be00597) verschwand die einzige Stelle, an der man das einstellen konnte –
 * ein Funkmikrofon ließ sich dem Publikum nicht mehr hörbar schalten.
 */
import type { CameraInfo } from '@resqsim/web-shared/hub';

export interface SoundSource { id: string; name: string; mic?: boolean }

/** Monitor (Gerätetöne), dann die Mikrofone, dann die Kameras – in der Reihenfolge der Zentrale */
export function soundSources(cameras: Pick<CameraInfo, 'id' | 'name' | 'kind'>[]): SoundSource[] {
  const mics = cameras.filter((c) => c.kind === 'mic').map((c) => ({ id: c.id, name: c.name, mic: true }));
  const cams = cameras.filter((c) => c.kind !== 'mic').map((c) => ({ id: c.id, name: c.name }));
  return [{ id: 'monitor', name: 'Monitor' }, ...mics, ...cams];
}

/** Hinweis unter den Schaltern: was das Publikum gerade hört */
export function soundSummary(sources: SoundSource[], audio: string | null | undefined): string {
  const on = (audio ?? '').split(',').filter(Boolean);
  const names = sources.filter((s) => on.includes(s.id)).map((s) => s.name);
  return names.length ? `Das Publikum hört: ${names.join(' + ')}` : 'Das Publikum hört nichts';
}
