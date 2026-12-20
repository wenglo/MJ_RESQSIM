// Zentrale · Publikum · „Ton am Beamer“. Anlass (Fehler): seit dem Entfernen der Debriefer-Seite gab es keine Stelle
// mehr, an der man ein Funkmikrofon dem Publikum hörbar schalten konnte.
import { toggleAudio } from '@resqsim/web-shared/sound';
import { describe, expect, it } from 'vitest';
import { soundSources, soundSummary } from '../src/soundModel';

const cams = [
  { id: 'cam1', name: 'Raum', kind: 'onvif' as const },
  { id: 'mic1', name: 'Funk Pi', kind: 'mic' as const },
  { id: 'cam2', name: 'Handy', kind: 'browser' as const },
  { id: 'mic2', name: 'Teamleiter', kind: 'mic' as const },
];

describe('Ton am Beamer', () => {
  it('jede Quelle hat einen Schalter: Monitor, dann Mikrofone, dann Kameras', () => {
    expect(soundSources(cams).map((s) => s.id)).toEqual(['monitor', 'mic1', 'mic2', 'cam1', 'cam2']);
    expect(soundSources(cams).filter((s) => s.mic).map((s) => s.name)).toEqual(['Funk Pi', 'Teamleiter']);
    expect(soundSources([])).toEqual([{ id: 'monitor', name: 'Monitor' }]);   // ohne Kameras: nur die Gerätetöne
  });

  it('ein Mikrofon dazuschalten und wieder weg – der Monitor bleibt', () => {
    const on = toggleAudio('monitor', 'mic1');
    expect(on).toBe('monitor,mic1');
    expect(toggleAudio(on, 'mic1')).toBe('monitor');
    expect(toggleAudio('mic1', 'mic1')).toBeNull();
  });

  it('sagt, was das Publikum gerade hört', () => {
    const s = soundSources(cams);
    expect(soundSummary(s, 'monitor,mic1')).toBe('Das Publikum hört: Monitor + Funk Pi');
    expect(soundSummary(s, null)).toBe('Das Publikum hört nichts');
    expect(soundSummary(s, 'mic9')).toBe('Das Publikum hört nichts');           // entferntes Mikrofon zählt nicht
  });
});
