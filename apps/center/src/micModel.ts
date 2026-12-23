/**
 * Zentrale · Mikrofone: am Laptop (Funkempfänger/USB, Windows-Aufnahmegerät) oder aus dem Netz – Ton-Stream eines
 * anderen Geräts, z. B. Raspberry Pi mit MediaMTX im Simulationsraum oder ein Audio-over-IP-Encoder (Hub: kind „mic“
 * mit rtsp_live). Reine Funktionen für Formular und Zeile.
 */
import type { CameraInfo, ForeignDevice, NameInfo } from '@resqsim/web-shared/hub';

/** Beispiel im Adressfeld: das Pi-Skript (scripts/pi/setup-audio.sh) bietet den Ton unter …:8554/mic1 an. Mit IP-Adresse,
 *  nicht mit Namen: „….local“ findet der Laptop am Router ohne Internet nicht immer (names.py im Hub). */
export const NET_MIC_EXAMPLE = 'rtsp://192.168.1.50:8554/mic1';

export function isNetMic(c: Pick<CameraInfo, 'kind' | 'rtsp_live'>): boolean {
  return c.kind === 'mic' && !!c.rtsp_live;
}

/** Plausible URL? (the hub checks the same: a scheme MediaMTX can pull, a host, and a valid port if one is given –
 *  "rtsp://192.168.1.36::8554/mic1" used to be accepted and MediaMTX then failed with "no such host") */
export function netMicUrlOk(url: string): boolean {
  const m = /^(rtsps?|rtmps?|srt|udp\+mpegts|https?):\/\/[^/:?#\s]+(?::(\d{1,5}))?(?=$|[/?#])/i.exec(url.trim());
  return !!m && (m[2] === undefined || Number(m[2]) <= 65535);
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

/** Notice above the microphones when network mics or the speaker were set up in another network; null: nothing to say */
export function otherNetText(foreign: readonly ForeignDevice[] | undefined): string | null {
  const audio = (foreign ?? []).filter((d) => d.kind !== 'camera');
  if (!audio.length) return null;
  const names = audio.map((d) => (d.kind === 'mic' ? `Mikrofon „${d.name}“` : d.name)).join(', ');
  const homes = [...new Set(audio.map((d) => d.home || `Adresse ${d.host}`))].join(', ');
  return `${names} – eingerichtet: ${homes}. Der Laptop ist jetzt in einem anderen Netz.`;
}

/** Hit of "Im Netz suchen" (hub: GET /api/mics/discover) – a live audio stream, e.g. from the Pi script */
export interface NetMicHit { url: string; host: string; port: number; path: string; used_by: string; link?: PiLink }
/** How the found address of a Pi is connected (hub: pi_status.one_per_pi); empty: unknown, e.g. another device */
export type PiLink = 'cable' | 'wlan' | '';

/** Address of a hit with its connection, e.g. "192.168.1.36 (Netzwerkkabel)" */
export const hitAddress = (host: string, link: PiLink | undefined) => host + (link ? ` (${link === 'cable' ? 'Netzwerkkabel' : 'WLAN'})` : '');

export function netMicHitTitle(d: NetMicHit): string {
  return `Mikrofon ${d.path} · ${hitAddress(d.host, d.link)}`;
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
