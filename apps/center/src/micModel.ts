/**
 * Zentrale · Mikrofone: am Laptop (Funkempfänger/USB, Windows-Aufnahmegerät) oder aus dem Netz – Ton-Stream eines
 * anderen Geräts, z. B. Raspberry Pi mit MediaMTX im Simulationsraum oder ein Audio-over-IP-Encoder (Hub: kind „mic“
 * mit rtsp_live). Reine Funktionen für Formular und Zeile.
 */
import type { CameraInfo, NameInfo } from '@resqsim/web-shared/hub';

/** Beispiel im Adressfeld: das Pi-Skript (scripts/pi/setup-audio.sh) bietet den Ton unter …:8554/mic1 an. Mit IP-Adresse,
 *  nicht mit Namen: „….local“ findet der Laptop am Router ohne Internet nicht immer (names.py im Hub). */
export const NET_MIC_EXAMPLE = 'rtsp://192.168.1.50:8554/mic1';

export function isNetMic(c: Pick<CameraInfo, 'kind' | 'rtsp_live'>): boolean {
  return c.kind === 'mic' && !!c.rtsp_live;
}

/** Adresse plausibel? (Hub prüft genauso: Schema, das MediaMTX abholen kann, und ein Host) */
export function netMicUrlOk(url: string): boolean {
  return /^(rtsps?|rtmps?|srt|udp\+mpegts|https?):\/\/[^/:?#\s]+/i.test(url.trim());
}

/** Zweite Zeile eines Mikrofons: Gerät bzw. Quelle, ohne Signal mit der passenden Abhilfe.
 *  name: was der Hub zum Rechnernamen in der Adresse gefunden hat (nur Netz-Mikrofone mit Namen) */
export function micHint(c: Pick<CameraInfo, 'kind' | 'rtsp_live' | 'info'>, live: boolean, name?: NameInfo): string {
  if (!isNetMic(c)) return live ? (c.info.model ?? 'live') : 'Empfänger angesteckt und an?';
  const model = c.info.model ?? 'Netz';
  if (name?.state === 'unknown') return `„${name.name}“ nicht auffindbar – IP-Adresse statt Name eintragen`;
  if (name?.state === 'cached') return `${model} · Name nicht auffindbar, ${live ? 'läuft über' : 'versuche'} ${name.ip}`;
  return live ? model : `${model} – Gerät an und im Netz?`;
}

/** Hit of "Im Netz suchen" (hub: GET /api/mics/discover) – a live audio stream, e.g. from the Pi script */
export interface NetMicHit { url: string; host: string; port: number; path: string; used_by: string }

export function netMicHitTitle(d: NetMicHit): string {
  return `${d.host} · ${d.path}`;
}

/** Paths of the Pi script: mic1 = full audio or left channel, mic2 = right channel (only with --split) */
export function netMicHitStatus(d: NetMicHit): string {
  if (d.used_by) return `schon eingetragen als „${d.used_by}“`;
  return d.path === 'mic2' ? 'Ton läuft · rechter Kanal (Pi mit --split)' : 'Ton läuft · übernehmen';
}

/** New streams first, then by address (numeric) and path */
export function sortNetMicHits(hits: NetMicHit[]): NetMicHit[] {
  return [...hits].sort((a, b) => Number(!!a.used_by) - Number(!!b.used_by)
    || a.host.localeCompare(b.host, undefined, { numeric: true }) || a.path.localeCompare(b.path));
}
