/**
 * Zentrale · Mikrofone: am Laptop (Funkempfänger/USB, Windows-Aufnahmegerät) oder aus dem Netz – Ton-Stream eines
 * anderen Geräts, z. B. Raspberry Pi mit MediaMTX im Simulationsraum oder ein Audio-over-IP-Encoder (Hub: kind „mic“
 * mit rtsp_live). Reine Funktionen für Formular und Zeile.
 */
import type { CameraInfo } from '@resqsim/web-shared/hub';

/** Vorschlag im Adressfeld: Adresse, unter der das Pi-Skript (scripts/pi/setup-audio.sh) den Ton anbietet */
export const NET_MIC_EXAMPLE = 'rtsp://resqsim-pi.local:8554/mic1';

export function isNetMic(c: Pick<CameraInfo, 'kind' | 'rtsp_live'>): boolean {
  return c.kind === 'mic' && !!c.rtsp_live;
}

/** Adresse plausibel? (Hub prüft genauso: Schema, das MediaMTX abholen kann, und ein Host) */
export function netMicUrlOk(url: string): boolean {
  return /^(rtsps?|rtmps?|srt|udp\+mpegts|https?):\/\/[^/:?#\s]+/i.test(url.trim());
}

/** Zweite Zeile eines Mikrofons: Gerät bzw. Quelle, ohne Signal mit der passenden Abhilfe */
export function micHint(c: Pick<CameraInfo, 'kind' | 'rtsp_live' | 'info'>, live: boolean): string {
  if (live) return c.info.model ?? 'live';
  return isNetMic(c) ? `${c.info.model ?? 'Netz'} – Gerät an und im Netz?` : 'Empfänger angesteckt und an?';
}
