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
async function negotiate(pc: RTCPeerConnection, url: string, headers: Record<string, string> = {}): Promise<string | null> {
  await pc.setLocalDescription(await pc.createOffer());
  await iceGathered(pc);
  const r = await fetch(url, { method: 'POST', headers: { ...headers, 'Content-Type': 'application/sdp' }, body: pc.localDescription!.sdp });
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
export interface Player {
  close(): void;
  readonly mode: 'webrtc' | 'hls' | null;
  /**
   * Bild und Ton absichtlich so viele ms später zeigen (gemeinsamer Takt mit dem Monitor, syncCalc.holdBack).
   * WebRTC: Empfangspuffer des Browsers (jitterBufferTarget; Chrome/Edge, max. 4 s – sonst ohne Wirkung).
   * HLS: siehe setTargetLag (gemeinsamer Takt über die Zeitstempel); setDelay wirkt dort nur ohne Zeitstempel.
   */
  setDelay(ms: number): void;
  /**
   * HLS: Alter des gezeigten Bilds (ms seit Ankunft am Hub, laut Zeitstempel des Medienservers – mit der Uhrabweichung
   * dieses Geräts, die für alle Kacheln gleich ist) und das kleinste erreichbare Alter (Live-Rand + Puffer des Players).
   */
  timing(): { lag: number; natural: number } | null;
  /** HLS: auf dieses Alter regeln (ms, gleiche Einheit wie timing().lag); null = so früh wie möglich */
  setTargetLag(ms: number | null): void;
}

/** Kann dieser Browser einen WebRTC-Empfang gezielt verzögern? (Chrome/Edge ab 2023; Safari/Firefox teils nicht) */
export const canDelayWebRtc = typeof RTCRtpReceiver !== 'undefined' && 'jitterBufferTarget' in RTCRtpReceiver.prototype;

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
  let delayMs = 0;
  let receivers: RTCRtpReceiver[] = [];
  /** HLS: Zielverzögerung ohne Zusatz (vom Player aus der Playlist bestimmt) */
  let hlsBase: number | null = null;
  let targetLag: number | null = null;
  let hlsTimer: ReturnType<typeof setInterval> | undefined;
  const applyDelay = () => {
    for (const r of receivers) {
      try { (r as RTCRtpReceiver & { jitterBufferTarget: number | null }).jitterBufferTarget = delayMs > 0 ? Math.min(4000, delayMs) : null; } catch { /* nicht unterstützt */ }
    }
    if (hls && hlsBase !== null && targetLag === null) hls.targetLatency = hlsBase + delayMs / 1000;
  };
  /** HLS-Zeitstempel: Ankunftszeit (Hub-Uhr) des gezeigten Bilds und des Live-Rands */
  const hlsTiming = () => {
    const h = hls;
    if (!h || hlsBase === null) return null;
    const pd = h.playingDate;
    const det = h.latestLevelDetails;
    if (!pd || !det || !det.live) return null;
    const now = Date.now();
    const edgeAge = now - (pd.getTime() + (det.edge - video.currentTime) * 1000);
    return { lag: now - pd.getTime(), natural: edgeAge + hlsBase * 1000, edgeAge };
  };
  let holding = false;
  video.muted = true;
  video.playsInline = true;
  video.autoplay = true;

  const cleanup = () => {
    if (pc) { pc.close(); pc = null; }
    if (session) { void fetch(session, { method: 'DELETE' }).catch(() => {}); session = null; }
    if (hls) { hls.destroy(); hls = null; }
    clearInterval(hlsTimer);
    receivers = [];
    hlsBase = null;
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
    p.ontrack = (e) => {
      ms.addTrack(e.track); video.srcObject = ms; void video.play().catch(() => {});
      receivers.push(e.receiver);
      applyDelay(); // Bild und Ton gleich (sonst liefe der Ton dem verzögerten Bild voraus)
    };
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
      // maxLiveSyncPlaybackRate: liegt das Bild zu weit zurück, holt der Player sanft auf (bis 10 % schneller)
      const h = new Hls({ lowLatencyMode: true, manifestLoadingMaxRetry: 2, backBufferLength: 10, maxLiveSyncPlaybackRate: 1.1 });
      hls = h;
      h.loadSource(src);
      h.attachMedia(video);
      h.on(Hls.Events.MANIFEST_PARSED, () => { onState('live'); void video.play().catch(() => {}); });
      h.on(Hls.Events.LEVEL_UPDATED, () => {
        if (hlsBase === null && h.targetLatency !== null) { hlsBase = h.targetLatency; applyDelay(); }
      });
      // Gemeinsamer Takt (setTargetLag): fein nachregeln über die Wiedergabegeschwindigkeit (±10 %, kaum wahrnehmbar),
      // grob durch kurzes Anhalten (zu früh) bzw. Springen (weit zu spät). Der Player selbst regelt dann nicht mit.
      const hold = (ms: number) => {
        holding = true;
        video.pause();
        setTimeout(() => { holding = false; if (hls === h) void video.play().catch(() => {}); }, ms);
      };
      hlsTimer = setInterval(() => {
        if (hls !== h || hlsBase === null || holding || video.paused) return;
        const t = hlsTiming();
        if (targetLag !== null && t) {
          h.config.maxLiveSyncPlaybackRate = 1;
          h.targetLatency = Math.max(hlsBase!, (targetLag - t.edgeAge) / 1000);
          const late = t.lag - targetLag;
          if (late < -400) { video.playbackRate = 1; hold(-late); }
          else if (late > 1500) { video.playbackRate = 1; video.currentTime += (late - 200) / 1000; }
          else if (Math.abs(late) > 30) video.playbackRate = 1 + Math.max(-0.1, Math.min(0.1, late / 2000));
          else video.playbackRate = 1;
        } else {
          h.config.maxLiveSyncPlaybackRate = 1.1;
          if (h.latency !== null) {
            const early = hlsBase + delayMs / 1000 - h.latency;
            if (early > 0.15) hold(early * 1000);
          }
        }
      }, 250);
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
    setDelay(ms: number) {
      const v = Math.max(0, Math.round(ms));
      if (v === delayMs) return;
      delayMs = v;
      applyDelay();
    },
    timing() {
      const t = hlsTiming();
      return t ? { lag: t.lag, natural: t.natural } : null;
    },
    setTargetLag(ms: number | null) {
      targetLag = ms === null ? null : Math.round(ms);
      if (targetLag === null) applyDelay();
    },
  };
}

/** MediaStream per WHIP auf einen Pfad veröffentlichen (H.264 bevorzugt → später verlustfrei aufzeichenbar). */
export interface PublishOptions {
  maxBitrate?: number; degradation?: RTCDegradationPreference;
  /** extra request headers for WHIP, e.g. the device id (the hub lets only the controlling instructor speak on "vog") */
  headers?: Record<string, string>;
}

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
      session = await negotiate(p, `${BASE}/webrtc/${path}/whip`, opts.headers);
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
    if (session) { void fetch(session, { method: 'DELETE', headers: opts.headers }).catch(() => {}); session = null; }
    if (!closed) setTimeout(start, ms);
  }
  void start();
  return { close() { closed = true; restart(); } };
}

/** Containerformat, das der Browser aufnehmen kann: WebM (Chrome, Firefox, Android) oder MP4 (Safari/iPad) */
export function pickMime(withSound = true): string | null {
  if (typeof MediaRecorder === 'undefined') return null;
  const all = withSound
    ? ['video/webm;codecs=vp8,opus', 'video/webm;codecs=h264,opus', 'video/webm', 'video/mp4;codecs=avc1,mp4a', 'video/mp4']
    : ['video/webm;codecs=vp8', 'video/webm;codecs=h264', 'video/webm', 'video/mp4;codecs=avc1', 'video/mp4'];
  return all.find((m) => MediaRecorder.isTypeSupported(m)) ?? null;
}
