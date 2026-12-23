/**
 * Center · Raspberry Pi in the simulation room: state line above the microphones (hub: pi_status.py, Pi:
 * scripts/pi/pi_status.py). Pure functions; status is null for a Pi whose setup script is older (coarse states only).
 */
import type { PiInfo } from '@resqsim/web-shared/hub';

type Dot = 'ok' | 'wait' | 'bad';

const STATE: Record<PiInfo['state'], [Dot, string]> = {
  off: ['bad', 'nicht erreichbar – ausgeschaltet, kein Netz oder startet gerade erst'],
  starting: ['wait', 'fährt hoch …'],
  stuck: ['bad', 'an, aber der Audio-Dienst läuft nicht'],
  no_mic: ['bad', 'gestartet, aber der Funkempfänger ist nicht angesteckt'],
  no_sound: ['wait', 'gestartet, aber ein Mikrofon sendet keinen Ton'],
  ready: ['ok', 'bereit'],
};

/** Short state for the frame in the plan */
const SHORT: Record<PiInfo['state'], string> = {
  off: 'nicht erreichbar', starting: 'fährt hoch …', stuck: 'Audio-Dienst aus', no_mic: 'Empfänger fehlt', no_sound: 'kein Ton', ready: 'bereit',
};

export function uptimeText(s: number): string {
  if (s < 60) return 'seit unter 1 min an';
  const min = Math.floor(s / 60);
  if (min < 60) return `seit ${min} min an`;
  const hours = Math.floor(min / 60);
  return hours < 48 ? `seit ${hours} h an` : `seit ${Math.floor(hours / 24)} Tagen an`;
}

/** Raspberry Pi slows down from 80 °C on */
const HOT_C = 80;

export interface PiView { dot: Dot; title: string; lines: string[]; warnings: string[] }

export function piView(p: PiInfo): PiView {
  const [dot, text] = STATE[p.state];
  const s = p.status;
  const lines: string[] = [];
  const warnings: string[] = [];
  if (s) {
    const list = (kind: 'capture' | 'playback', active: string) => s.devices.filter((d) => d.kind === kind)
      .map((d) => d.name + (d.active ? ` (${active})` : '')).join(', ') || 'nichts angeschlossen';
    lines.push(`Aufnahme: ${list('capture', 'nimmt auf')}`, `Wiedergabe: ${list('playback', 'spielt ab')}`);
    if (s.speaker_connected === false) warnings.push('Der eingerichtete Lautsprecher-Ausgang fehlt.');
    if (s.undervoltage) warnings.push('Unterspannung – Netzteil des Pi prüfen (Ursache für Aussetzer).');
    if (s.temp_c != null && s.temp_c >= HOT_C) warnings.push('Der Pi ist zu heiß und wird langsamer – besser belüften.');
    if (s.message && (p.state === 'stuck' || p.state === 'no_sound')) warnings.push(`Meldung: ${s.message}`);
  } else if (p.state === 'ready' || p.state === 'no_sound') {
    lines.push('Angeschlossene Geräte: erst nach erneutem Ausführen des Setup-Skripts am Pi sichtbar.');
  }
  const facts = [(p.hosts ?? [p.host]).join(' / '), s?.uptime_s != null && uptimeText(s.uptime_s), s?.temp_c != null && `${Math.round(s.temp_c)} °C`];
  lines.push(facts.filter(Boolean).join(' · '));
  return { dot: dot === 'ok' && warnings.length ? 'wait' : dot, title: `Raspberry Pi: ${text}`, lines, warnings };
}

/** Host of a stream address (rtsp://host:port/path) */
export const streamHost = (url: string) => /^rtsp:\/\/(?:[^/@]*@)?([^/:?#\s]+)/i.exec(url)?.[1]?.toLowerCase() ?? '';

/** All Pis together for the plan: the worst state wins (null: no Pi set up) */
export function piSummary(pis: PiInfo[]): { dot: Dot; pill: string; todo: string } | null {
  if (!pis.length) return null;
  const rank: Record<Dot, number> = { bad: 0, wait: 1, ok: 2 };
  const [p, v] = pis.map((x) => [x, piView(x)] as const).reduce((a, b) => rank[b[1].dot] < rank[a[1].dot] ? b : a);
  const hint = p.state === 'ready' && v.dot !== 'ok';
  return { dot: v.dot, pill: hint ? 'Hinweis' : SHORT[p.state], todo: v.dot === 'ok' ? '' : hint ? v.warnings[0] : `${v.title} (${p.host})` };
}
