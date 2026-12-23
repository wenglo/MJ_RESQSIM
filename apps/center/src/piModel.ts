/**
 * Center · Raspberry Pi in the simulation room: state line above the microphones (hub: pi_status.py, Pi:
 * scripts/pi/pi_status.py). Pure functions; status is null for a Pi whose setup script is older (coarse states only).
 */
import type { PiInfo } from '@resqsim/web-shared/hub';
import { ackKey, type IsAcked } from './ackModel';

export type Dot = 'ok' | 'wait' | 'bad';
/** One value: label, optional LED (green, yellow, red) and text. state: a plain state, the text only shows while the LED
 *  is not green (always there as tooltip and for screen readers). icon: symbol instead of the label (ui.ts ICONS) */
export interface Stat { label: string; value: string; led?: Dot; state?: boolean; icon?: IconName }
export type IconName = 'temp' | 'clock' | 'plug' | 'power' | 'mic' | 'speaker' | 'pulse' | 'wifi' | 'cable' | 'devices';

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
  const min = Math.floor(s / 60);
  if (min < 60) return min < 1 ? 'unter 1 min' : `${min} min`;
  const hours = Math.floor(min / 60);
  return hours < 48 ? `${hours} h` : `${Math.floor(hours / 24)} Tagen`;
}

/** Raspberry Pi slows down from 80 °C on */
const HOT_C = 80;
/** ANNAHME: yellow from here on, as an early hint */
const WARM_C = 70;

/** facts: without the values of piStats, which are on the frame in the plan */
export interface PiView { dot: Dot; title: string; facts: Stat[]; devices: { name: string; use: string; active: boolean }[] | null; note: string; warnings: Warning[] }
/** key: can be acknowledged (ackModel.ts) */
export interface Warning { text: string; key: string; acked: boolean }

/** The values shown on the frame in the plan (empty: the Pi does not tell) */
export function piStats(p: PiInfo): Stat[] {
  const s = p.status;
  if (!s) return [];
  const t = s.temp_c;
  return [
    { icon: 'temp', label: 'Temperatur', value: t == null ? '–' : `${Math.round(t)} °C`, led: t == null ? undefined : t >= HOT_C ? 'bad' : t >= WARM_C ? 'wait' : 'ok' },
    { icon: 'clock', label: 'Läuft seit', value: s.uptime_s == null ? '–' : uptimeText(s.uptime_s) },
    ...(s.undervoltage == null ? [] : [{ icon: 'plug', label: 'Strom', value: s.undervoltage ? 'zu schwach' : 'in Ordnung', led: s.undervoltage ? 'bad' : 'ok', state: true } as const]),
  ];
}

export function piView(p: PiInfo, isAcked: IsAcked = () => false): PiView {
  const [dot, text] = STATE[p.state];
  const s = p.status;
  const facts: Stat[] = [];
  const warnings: Warning[] = [];
  const warn = (id: string, text: string) => { const key = ackKey(`pi ${p.host}`, id); warnings.push({ text, key, acked: isAcked(key) }); };
  if (s) {
    const plugged = (icon: IconName, label: string, on: boolean | null): Stat[] => on == null ? [] : [{ icon, label, value: on ? 'angesteckt' : 'fehlt', led: on ? 'ok' : 'bad', state: true }];
    const running = s.service === 'active';
    facts.push({ icon: 'power', label: 'Audio-Dienst', value: running ? 'läuft' : s.service === 'activating' ? 'startet …' : 'aus', led: running ? 'ok' : s.service === 'activating' ? 'wait' : 'bad', state: true },
      ...plugged('mic', 'Funkempfänger', s.mic_connected), ...plugged('speaker', 'Lautsprecher', s.speaker_connected));
    if (s.speaker_connected === false) warn('speaker', 'Der eingerichtete Lautsprecher-Ausgang fehlt.');
    if (s.undervoltage) warn('power', 'Unterspannung – Netzteil des Pi prüfen (Ursache für Aussetzer).');
    if (s.temp_c != null && s.temp_c >= HOT_C) warn('hot', 'Der Pi ist zu heiß und wird langsamer – besser belüften.');
    if (s.message && (p.state === 'stuck' || p.state === 'no_sound')) warn('message', `Meldung: ${s.message}`);
  }
  for (const ip of p.hosts ?? [p.host]) facts.push({ label: !s?.wired ? 'Adresse' : s.wired.includes(ip) ? 'Adresse (Kabel)' : 'Adresse (WLAN)', value: ip });
  return {
    dot: dot === 'ok' && warnings.some((w) => !w.acked) ? 'wait' : dot, title: `Raspberry Pi: ${text}`, facts, warnings,
    // the two HDMI outputs of the Pi itself are always listed, only worth a line while in use
    devices: s && s.devices.filter((d) => d.active || !/^vc4-?hdmi/i.test(d.name)).map((d) => ({ name: d.name, active: d.active,
      use: !d.active ? 'frei' : d.kind === 'capture' ? 'nimmt auf' : 'spielt ab' })),
    note: !s && (p.state === 'ready' || p.state === 'no_sound') ? 'Weitere Werte erst nach erneutem Ausführen des Setup-Skripts am Pi.' : '',
  };
}

/** Host of a stream address (rtsp://host:port/path) */
export const streamHost = (url: string) => /^rtsp:\/\/(?:[^/@]*@)?([^/:?#\s]+)/i.exec(url)?.[1]?.toLowerCase() ?? '';

/** All Pis together for the plan: the worst state wins (null: no Pi set up) */
export function piSummary(pis: PiInfo[], isAcked: IsAcked = () => false): { dot: Dot; pill: string; todo: string; ack?: string; stats: Stat[] } | null {
  if (!pis.length) return null;
  const rank: Record<Dot, number> = { bad: 0, wait: 1, ok: 2 };
  const [p, v] = pis.map((x) => [x, piView(x, isAcked)] as const).reduce((a, b) => rank[b[1].dot] < rank[a[1].dot] ? b : a);
  const hint = p.state === 'ready' && v.dot !== 'ok';
  const open = hint ? v.warnings.find((w) => !w.acked) : undefined;
  return { dot: v.dot, stats: piStats(p), ack: open?.key, pill: hint ? 'Hinweis' : SHORT[p.state], todo: v.dot === 'ok' ? '' : open ? open.text : `${v.title} (${p.host})` };
}
