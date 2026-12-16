/**
 * Monitor-Spiegelung: das Display (Canvas) samt Gerätetönen an den Hub senden. Abschalten mit ?mirror=0.
 * Feste Auflösung 800×600, 15 Bilder/s – unabhängig von der Bildschirmgröße des Tablets. ?mirror=ws erzwingt den Tunnel-Weg.
 *  - Lokales Netz: WHIP/WebRTC (< 1 s Verzögerung).
 *  - Über den Tunnel (öffentliche Adresse): WebRTC kommt von außen nicht zum Laptop durch. Stattdessen nimmt
 *    MediaRecorder das Bild auf und schickt alle 100 ms ein Stück per WebSocket; der Hub wandelt es mit ffmpeg um
 *    (ca. 0,5 s bis zum Hub; 250-ms-Stücke kosteten gemessen ca. 0,2 s mehr). Für Publikum und Aufnahme ist es derselbe Stream „monitor“.
 */
import type { AudioEngine } from '../device/audio';
import { publish } from './stream';
import { every } from '../device/ticker';

/** Abgleich (flash.ts): solange gesetzt, zeigt das Spiegelbild diese Farbe statt des Displays */
let flashColor: string | null = null;
let redraw: (() => void) | null = null;
export function mirrorFlash(color: string | null) {
  flashColor = color;
  redraw?.(); // sofort, nicht erst beim nächsten Takt – sonst wäre die Messung bis zu 1/15 s ungenau
}

export async function startMirror(screen: HTMLCanvasElement, audio: AudioEngine) {
  if (location.protocol === 'file:' || new URLSearchParams(location.search).get('mirror') === '0') return;
  if (!('captureStream' in HTMLCanvasElement.prototype)) return;
  let info: { remote?: boolean } | null = null;
  try {
    const r = await fetch('/api/info');
    info = r.ok ? await r.json() : null;
  } catch { /* kein Hub */ }
  if (!info) return;

  const c = document.createElement('canvas');
  c.width = 800;
  c.height = 600;
  const ctx = c.getContext('2d')!;
  ctx.imageSmoothingQuality = 'high';
  // every statt setInterval: auch bei verdecktem Tab 15 Bilder/s (setInterval wird dort auf 1/s gedrosselt)
  const draw = () => {
    if (flashColor) { ctx.fillStyle = flashColor; ctx.fillRect(0, 0, c.width, c.height); } else ctx.drawImage(screen, 0, 0, c.width, c.height);
  };
  redraw = draw;
  every(1000 / 15, draw);
  // Safari übernimmt nachträglich per addTrack angehängte Spuren eines Canvas-Streams nicht → neuer Stream aus beiden
  const video = c.captureStream(15).getVideoTracks();
  const sound = audio.tap()?.getAudioTracks() ?? [];

  // ?mirror=ws: Tunnel-Weg auch im lokalen Netz erzwingen (zum Testen)
  if (info.remote || new URLSearchParams(location.search).get('mirror') === 'ws') {
    tunnelMirror(video, sound, audio);
    return;
  }
  const stream = new MediaStream([...video, ...sound]);
  if (!('RTCPeerConnection' in window)) return;
  // Monitorbild: Schärfe vor Bildrate, Bitrate begrenzt (schwache WLANs/Hotspots)
  publish(stream, 'monitor', undefined, { maxBitrate: 700_000, degradation: 'maintain-resolution' });
}

/** Containerformat, das der Browser aufnehmen kann: WebM (Chrome, Firefox, Android) oder MP4 (Safari/iPad) */
export function pickMime(withSound = true): string | null {
  if (typeof MediaRecorder === 'undefined') return null;
  const all = withSound
    ? ['video/webm;codecs=vp8,opus', 'video/webm;codecs=h264,opus', 'video/webm', 'video/mp4;codecs=avc1,mp4a', 'video/mp4']
    : ['video/webm;codecs=vp8', 'video/webm;codecs=h264', 'video/webm', 'video/mp4;codecs=avc1', 'video/mp4'];
  return all.find((m) => MediaRecorder.isTypeSupported(m)) ?? null;
}

/** Ab so viel ungesendeten Daten (langsamer Upload) neu beginnen, statt die Verzögerung immer weiter wachsen zu lassen */
const MAX_BUFFERED = 3_000_000;

/**
 * Wichtig: Solange der Ton gesperrt ist (noch kein Tippen am Monitor), liefert MediaRecorder mit Tonspur gar nichts –
 * auch kein Bild. Deshalb erst nur mit Bild senden und neu verbinden, sobald der Ton freigegeben ist.
 */
function tunnelMirror(video: MediaStreamTrack[], sound: MediaStreamTrack[], audio: AudioEngine) {
  let withSound = audio.running && sound.length > 0;
  let restartNow: (() => void) | null = null;
  audio.onRunning(() => {
    if (withSound || !sound.length) return;
    withSound = true;
    restartNow?.(); // jetzt mit Ton neu verbinden
  });
  const key = new URLSearchParams(location.search).get('key');

  const go = () => {
    const mime = pickMime(withSound);
    if (!mime) { console.warn('[Spiegelung] MediaRecorder nicht verfügbar – keine Spiegelung über den Tunnel'); return; }
    const stream = new MediaStream(withSound ? [...video, ...sound] : video);
    const ws = new WebSocket(`${location.protocol === 'https:' ? 'wss' : 'ws'}://${location.host}/media/ingest/monitor`
      + `?mime=${encodeURIComponent(mime)}${key ? `&key=${encodeURIComponent(key)}` : ''}`);
    ws.binaryType = 'arraybuffer';
    let rec: MediaRecorder | null = null;
    let done = false;
    const stop = (delay = 3000) => {
      if (done) return;
      done = true;
      restartNow = null;
      if (rec && rec.state !== 'inactive') { try { rec.stop(); } catch { /* egal */ } }
      if (ws.readyState <= WebSocket.OPEN) ws.close();
      setTimeout(go, delay); // neuer Rekorder = neuer Dateikopf, der Hub startet ffmpeg neu
    };
    restartNow = () => stop(300);
    ws.onopen = () => {
      try {
        rec = new MediaRecorder(stream, { mimeType: mime, videoBitsPerSecond: 900_000, audioBitsPerSecond: 64_000 });
      } catch (e) {
        console.warn('[Spiegelung] MediaRecorder:', e);
        done = true;
        ws.close();
        return;
      }
      rec.ondataavailable = (e) => {
        if (done || !e.data.size || ws.readyState !== WebSocket.OPEN) return;
        if (ws.bufferedAmount > MAX_BUFFERED) { stop(); return; }
        ws.send(e.data);
      };
      rec.onerror = () => stop();
      rec.start(100);
    };
    ws.onclose = () => stop();
    ws.onerror = () => ws.close();
  };
  go();
}
