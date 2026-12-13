/**
 * Video/Audio über den Hub (MediaMTX dahinter):
 *  - Lesen: WebRTC/WHEP (lokales Netz, < 1 s Verzögerung); scheitert das (z. B. über den Tunnel), Low-Latency-HLS.
 *  - Senden: WHIP (Monitor-Spiegelung des Displays).
 * Alle Verbindungen bauen sich selbst wieder auf.
 */
import type Hls from 'hls.js';

const BASE = '/media';

function iceGathered(pc: RTCPeerConnection, maxMs = 1500) {
  if (pc.iceGatheringState === 'complete') return Promise.resolve();
  return new Promise<void>((res) => {
    const t = setTimeout(res, maxMs);
    pc.addEventListener('icegatheringstatechange', () => {
      if (pc.iceGatheringState === 'complete') { clearTimeout(t); res(); }
    });
  });
}

/** SDP-Austausch nach WHIP/WHEP: Offer posten, Answer setzen. Gibt die Sitzungs-URL (zum Beenden) zurück. */
async function negotiate(pc: RTCPeerConnection, url: string): Promise<string | null> {
  await pc.setLocalDescription(await pc.createOffer());
  await iceGathered(pc);
  const r = await fetch(url, { method: 'POST', headers: { 'Content-Type': 'application/sdp' }, body: pc.localDescription!.sdp });
  if (r.status !== 201) throw new Error(`HTTP ${r.status}`);
  const loc = r.headers.get('Location');
  await pc.setRemoteDescription({ type: 'answer', sdp: await r.text() });
  return loc;
}

/** Wartet, bis die Verbindung steht; false bei Fehlschlag/Zeitüberschreitung */
function connected(pc: RTCPeerConnection, maxMs: number) {
  return new Promise<boolean>((res) => {
    const t = setTimeout(() => res(false), maxMs);
    const check = () => {
      if (pc.connectionState === 'connected') { clearTimeout(t); res(true); }
      if (pc.connectionState === 'failed' || pc.connectionState === 'closed') { clearTimeout(t); res(false); }
    };
    pc.addEventListener('connectionstatechange', check);
    check();
  });
}

export type StreamState = 'connecting' | 'live' | 'offline';
export interface Player { close(): void; readonly mode: 'webrtc' | 'hls' | null }

/**
 * Stream eines MediaMTX-Pfads in ein <video> spielen.
 * preferHls: über den Tunnel gleich HLS nehmen (WebRTC-Medien erreichen das lokale Netz von außen nicht).
 */
export function play(video: HTMLVideoElement, path: string, onState: (s: StreamState) => void, preferHls = false, audioOnly = false): Player {
  let closed = false;
  let pc: RTCPeerConnection | null = null;
  let session: string | null = null;
  let hls: Hls | null = null;
  let mode: Player['mode'] = null;
  let webrtcFailures = preferHls ? 99 : 0;
  let retry: ReturnType<typeof setTimeout> | undefined;
  video.muted = true;
  video.playsInline = true;
  video.autoplay = true;

  const cleanup = () => {
    if (pc) { pc.close(); pc = null; }
    if (session) { void fetch(session, { method: 'DELETE' }).catch(() => {}); session = null; }
    if (hls) { hls.destroy(); hls = null; }
    video.srcObject = null;
    video.removeAttribute('src');
  };
  const again = (ms = 3000) => {
    cleanup();
    if (!closed) { onState('offline'); retry = setTimeout(start, ms); }
  };

  async function startWebRtc() {
    mode = 'webrtc';
    const p = new RTCPeerConnection();
    pc = p;
    // Nur-Ton-Quellen (Mikrofone) ohne Videospur: ein <video> wartet sonst auf das erste Bild und spielt auch keinen Ton
    if (!audioOnly) p.addTransceiver('video', { direction: 'recvonly' });
    p.addTransceiver('audio', { direction: 'recvonly' });
    const ms = new MediaStream();
    p.ontrack = (e) => { ms.addTrack(e.track); video.srcObject = ms; void video.play().catch(() => {}); };
    session = await negotiate(p, `${BASE}/webrtc/${path}/whep`);
    if (!(await connected(p, 6000))) throw new Error('ICE');
    webrtcFailures = 0;
    onState('live');
    p.addEventListener('connectionstatechange', () => {
      if (pc === p && (p.connectionState === 'failed' || p.connectionState === 'disconnected')) again(1500);
    });
  }

  async function startHls() {
    mode = 'hls';
    const src = `${BASE}/hls/${path}/index.m3u8`;
    const { default: Hls } = await import('hls.js'); // nur bei Bedarf laden (groß; der Monitor braucht es nie)
    if (closed) return;
    if (Hls.isSupported()) {
      // Low-Latency-HLS (Teilstücke von 200 ms, siehe media.py): kein liveSyncDurationCount – der hält ganze Segmente
      // Abstand (gemessen 2–3 s statt ca. 1 s über den Tunnel)
      const h = new Hls({ lowLatencyMode: true, manifestLoadingMaxRetry: 2, backBufferLength: 10 });
      hls = h;
      h.loadSource(src);
      h.attachMedia(video);
      h.on(Hls.Events.MANIFEST_PARSED, () => { onState('live'); void video.play().catch(() => {}); });
      h.on(Hls.Events.ERROR, (_e, d) => { if (d.fatal) again(4000); });
    } else if (video.canPlayType('application/vnd.apple.mpegurl')) {
      video.src = src; // Safari spielt HLS selbst
      video.onloadedmetadata = () => onState('live');
      video.onerror = () => again(4000);
    } else {
      again(10000);
    }
  }

  async function start() {
    if (closed) return;
    onState('connecting');
    if (webrtcFailures < 2) {
      try { await startWebRtc(); return; } catch (e) {
        cleanup();
        // 404 = Stream (noch) nicht da → später erneut; sonst Netzproblem → HLS versuchen
        if (String(e).includes('HTTP 404')) { onState('offline'); retry = setTimeout(start, 3000); return; }
        webrtcFailures++;
      }
    }
    await startHls();
  }

  void start();
  return {
    close() { closed = true; clearTimeout(retry); cleanup(); },
    get mode() { return mode; },
  };
}

/** MediaStream per WHIP auf einen Pfad veröffentlichen (H.264 bevorzugt → später verlustfrei aufzeichenbar). */
export interface PublishOptions { maxBitrate?: number; degradation?: RTCDegradationPreference }

export function publish(stream: MediaStream, path: string, onState?: (ok: boolean) => void, opts: PublishOptions = {}) {
  let closed = false;
  let pc: RTCPeerConnection | null = null;
  let session: string | null = null;

  async function start() {
    if (closed) return;
    const p = new RTCPeerConnection();
    pc = p;
    const videoSenders: RTCRtpSender[] = [];
    for (const track of stream.getTracks()) {
      const tr = p.addTransceiver(track, { direction: 'sendonly', streams: [stream] });
      if (track.kind === 'video' && 'setCodecPreferences' in tr && RTCRtpSender.getCapabilities) {
        const codecs = RTCRtpSender.getCapabilities('video')?.codecs ?? [];
        const h264 = codecs.filter((c) => c.mimeType === 'video/H264');
        if (h264.length) tr.setCodecPreferences([...h264, ...codecs.filter((c) => c.mimeType !== 'video/H264')]);
      }
      if (track.kind === 'video' && (opts.maxBitrate || opts.degradation)) videoSenders.push(tr.sender);
    }
    try {
      session = await negotiate(p, `${BASE}/webrtc/${path}/whip`);
      if (!(await connected(p, 8000))) throw new Error('ICE');
      for (const sender of videoSenders) {
        try {
          const prm = sender.getParameters();
          if (!prm.encodings?.length) prm.encodings = [{}];
          if (opts.maxBitrate) prm.encodings[0].maxBitrate = opts.maxBitrate;
          if (opts.degradation) (prm as RTCRtpSendParameters & { degradationPreference?: string }).degradationPreference = opts.degradation;
          await sender.setParameters(prm);
        } catch { /* Browser kann es nicht – Standard behalten */ }
      }
      onState?.(true);
      p.addEventListener('connectionstatechange', () => {
        if (pc === p && (p.connectionState === 'failed' || p.connectionState === 'disconnected')) restart();
      });
    } catch {
      restart(5000);
    }
  }
  function restart(ms = 2000) {
    onState?.(false);
    pc?.close();
    pc = null;
    if (session) { void fetch(session, { method: 'DELETE' }).catch(() => {}); session = null; }
    if (!closed) setTimeout(start, ms);
  }
  void start();
  return { close() { closed = true; restart(); } };
}
