/**
 * Monitor-Spiegelung: das Display (Canvas) samt Gerätetönen an den Hub senden. Abschalten mit ?mirror=0.
 * Feste Auflösung 800×600, 15 Bilder/s – unabhängig von der Bildschirmgröße des Tablets.
 *  - Lokales Netz: WHIP/WebRTC (< 1 s Verzögerung).
 *  - Über den Tunnel (öffentliche Adresse): WebRTC kommt von außen nicht zum Laptop durch. Stattdessen nimmt
 *    MediaRecorder das Bild auf und schickt alle 250 ms ein Stück per WebSocket; der Hub wandelt es mit ffmpeg um
 *    (ca. 1–3 s Verzögerung). Für Publikum, Debriefer und Aufnahme ist es derselbe Stream „monitor“.
 */
import type { AudioEngine } from '../audio';
import { publish } from './stream';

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
  setInterval(() => ctx.drawImage(screen, 0, 0, c.width, c.height), 1000 / 15);
  // Safari übernimmt nachträglich per addTrack angehängte Spuren eines Canvas-Streams nicht → neuer Stream aus beiden
  const video = c.captureStream(15).getVideoTracks();
  const stream = new MediaStream([...video, ...(audio.tap()?.getAudioTracks() ?? [])]);

  if (info.remote) {
    tunnelMirror(stream);
    return;
  }
  if (!('RTCPeerConnection' in window)) return;
  // Monitorbild: Schärfe vor Bildrate, Bitrate begrenzt (schwache WLANs/Hotspots)
  publish(stream, 'monitor', undefined, { maxBitrate: 700_000, degradation: 'maintain-resolution' });
}

/** Containerformat, das der Browser aufnehmen kann: WebM (Chrome, Firefox, Android) oder MP4 (Safari/iPad) */
function pickMime(): string | null {
  if (typeof MediaRecorder === 'undefined') return null;
  const all = ['video/webm;codecs=vp8,opus', 'video/webm;codecs=h264,opus', 'video/webm', 'video/mp4;codecs=avc1,mp4a', 'video/mp4'];
  return all.find((m) => MediaRecorder.isTypeSupported(m)) ?? null;
}

/** Ab so viel ungesendeten Daten (langsamer Upload) neu beginnen, statt die Verzögerung immer weiter wachsen zu lassen */
const MAX_BUFFERED = 3_000_000;

function tunnelMirror(stream: MediaStream) {
  const mime = pickMime();
  if (!mime) { console.warn('[Spiegelung] MediaRecorder nicht verfügbar – keine Spiegelung über den Tunnel'); return; }
  const key = new URLSearchParams(location.search).get('key');
  const url = `${location.protocol === 'https:' ? 'wss' : 'ws'}://${location.host}/media/ingest/monitor?mime=${encodeURIComponent(mime)}${key ? `&key=${encodeURIComponent(key)}` : ''}`;

  const go = () => {
    const ws = new WebSocket(url);
    ws.binaryType = 'arraybuffer';
    let rec: MediaRecorder | null = null;
    let done = false;
    const stop = () => {
      if (done) return;
      done = true;
      if (rec && rec.state !== 'inactive') { try { rec.stop(); } catch { /* egal */ } }
      if (ws.readyState <= WebSocket.OPEN) ws.close();
      setTimeout(go, 3000); // neuer Rekorder = neuer Dateikopf, der Hub startet ffmpeg neu
    };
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
      rec.onerror = stop;
      rec.start(250);
    };
    ws.onclose = stop;
    ws.onerror = () => ws.close();
  };
  go();
}
