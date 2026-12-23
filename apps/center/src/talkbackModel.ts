/**
 * Center · announcements (voice of god): the instructor speaks, a speaker at the Raspberry Pi in the simulation room
 * plays it (hub: talkback.py, Pi: scripts/pi/setup-audio.sh, path "vog"). Pure functions for the form.
 */
import type { CameraInfo, ReachStats } from '@resqsim/web-shared/hub';
import { hitAddress, type PiLink } from './micModel';

export const TALKBACK_EXAMPLE = 'rtsp://192.168.1.36:8554/vog';

/** Same check as the hub (talkback.valid_target): rtsp://, a host, a valid port if given, and a path */
export function talkbackUrlOk(url: string): boolean {
  const m = /^rtsp:\/\/[^/:?#\s]+(?::(\d{1,5}))?\/[^\s]+$/i.exec(url.trim());
  return !!m && (m[1] === undefined || Number(m[1]) <= 65535);
}

/** Hit of "Im Netz suchen" (hub: GET /api/speakers/discover) – a Pi with a speaker for announcements */
export interface SpeakerHit { url: string; host: string; port: number; path: string; current: boolean; link?: PiLink;
  /** the target set up now is this other address of the same Pi */
  other?: string }

export const speakerHitTitle = (d: SpeakerHit) => `Lautsprecher · ${hitAddress(d.host, d.link)}`;

export function speakerHitStatus(d: SpeakerHit): string {
  if (d.current) return 'schon eingetragen';
  return d.other ? `eingetragen mit ${d.other} · auf diese Adresse umstellen` : 'bereit · übernehmen';
}

/** Does the speaker answer? undefined: not measured yet – right after a change the hub still reports the old address
 *  (only comparable for IP addresses: for a name the hub measures the address it resolved) */
export function speakerAnswers(target: string | null, r: ReachStats | undefined): boolean | undefined {
  if (!target || !r?.samples) return undefined;
  const ip = /^rtsp:\/\/(\d+\.\d+\.\d+\.\d+)[:/]/i.exec(target)?.[1];
  if (ip && r.target?.split(':')[0] !== ip) return undefined;
  return r.last_ms != null;
}

/** State line; answers: does the speaker's address answer (undefined: not measured yet) */
export function talkbackState(target: string | null, answers: boolean | undefined): { dot: 'ok' | 'wait' | 'bad'; text: string } {
  if (!target) return { dot: 'wait', text: 'Noch kein Lautsprecher eingetragen – Durchsagen aus' };
  if (answers === undefined) return { dot: 'wait', text: `Durchsagen gehen an ${target} – wird geprüft …` };
  return answers ? { dot: 'ok', text: `Durchsagen gehen an ${target}` }
    : { dot: 'bad', text: `Lautsprecher antwortet nicht (${target}) – Pi an und im selben Netz?` };
}

/** Suggestion while no target is set: the Pi that already sends a network mic usually also has the speaker */
export function suggestTalkback(cameras: Pick<CameraInfo, 'kind' | 'rtsp_live'>[]): string {
  for (const c of cameras) {
    if (c.kind !== 'mic' || !c.rtsp_live) continue;
    const m = /^rtsp:\/\/([^/:?#\s]+)(?::(\d+))?\//i.exec(c.rtsp_live);
    if (m) return `rtsp://${m[1]}:${m[2] ?? '8554'}/vog`;
  }
  return '';
}
