/**
 * Center · announcements (voice of god): the instructor speaks, a speaker at the Raspberry Pi in the simulation room
 * plays it (hub: talkback.py, Pi: scripts/pi/setup-audio.sh, path "vog"). Pure functions for the form.
 */
import type { CameraInfo } from '@resqsim/web-shared/hub';

export const TALKBACK_EXAMPLE = 'rtsp://192.168.1.36:8554/vog';

/** Same check as the hub (talkback.valid_target): rtsp://, a host, a valid port if given, and a path */
export function talkbackUrlOk(url: string): boolean {
  const m = /^rtsp:\/\/[^/:?#\s]+(?::(\d{1,5}))?\/[^\s]+$/i.exec(url.trim());
  return !!m && (m[1] === undefined || Number(m[1]) <= 65535);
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
