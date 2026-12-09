/**
 * Monitor-Spiegelung: das Display (Canvas) samt Gerätetönen per WHIP an den Hub senden.
 * Nur wenn die Seite vom Hub im lokalen Netz kommt; abschalten mit ?mirror=0.
 * Feste Auflösung 800×600, 15 Bilder/s – unabhängig von der Bildschirmgröße des Tablets.
 */
import type { AudioEngine } from '../audio';
import { publish } from './stream';

export async function startMirror(screen: HTMLCanvasElement, audio: AudioEngine) {
  if (location.protocol === 'file:' || new URLSearchParams(location.search).get('mirror') === '0') return;
  if (!('captureStream' in HTMLCanvasElement.prototype) || !('RTCPeerConnection' in window)) return;
  let info: { remote?: boolean } | null = null;
  try {
    const r = await fetch('/api/info');
    info = r.ok ? await r.json() : null;
  } catch { /* kein Hub */ }
  if (!info || info.remote) return;

  const c = document.createElement('canvas');
  c.width = 800;
  c.height = 600;
  const ctx = c.getContext('2d')!;
  ctx.imageSmoothingQuality = 'high';
  setInterval(() => ctx.drawImage(screen, 0, 0, c.width, c.height), 1000 / 15);
  const stream = c.captureStream(15);
  for (const t of audio.tap()?.getAudioTracks() ?? []) stream.addTrack(t);
  publish(stream, 'monitor');
}
