/**
 * Kamera eines anderen Geräts (camera.html): das Gerät sendet seine Kamera samt Mikrofon an den Hub.
 * Geöffnet über den Sende-Link aus der Zentrale (?s=<kamera>.<schlüssel>, danach Cookie) – der erlaubt nur das Senden
 * auf diese eine Kamera.
 *  - Zuerst WebRTC/WHIP (im selben WLAN direkt, < 1 s Verzögerung).
 *  - Kommt das nicht zustande (von außen über den Tunnel): MediaRecorder-Stückchen per WebSocket, der Hub wandelt sie
 *    mit ffmpeg um (1–3 s Verzögerung) – wie die Monitor-Spiegelung (mirror.ts / ingest.py).
 * Browser geben die Kamera nur in einem sicheren Kontext (https bzw. localhost) frei – also über den öffentlichen Link.
 */
import { h } from './av/dom';
import { pickMime } from './av/mirror';
import { publish } from './av/stream';

const main = document.getElementById('main')!;
const KEEP_CAM = 'resqsim.sendCam';
const KEEP_MIC = 'resqsim.sendMic';
/** so lange auf WebRTC warten, bevor über den WebSocket gesendet wird */
const WEBRTC_WAIT_MS = 10_000;
const MAX_BUFFERED = 4_000_000;

function fail(text: string) {
  main.replaceChildren(h('div', { class: 'fail' }, text));
}

type Sender = { close(): void };

/** Über den WebSocket senden (Tunnel); baut sich selbst wieder auf. onLive: erste Daten gesendet. */
function wsSend(stream: MediaStream, path: string, onLive: () => void, onDown: () => void): Sender {
  let closed = false;
  let current: (() => void) | null = null;
  const go = () => {
    if (closed) return;
    const sound = stream.getAudioTracks().length > 0;
    const mime = pickMime(sound);
    if (!mime) { onDown(); return; }
    const ws = new WebSocket(`${location.protocol === 'https:' ? 'wss' : 'ws'}://${location.host}/media/ingest/${path}?mime=${encodeURIComponent(mime)}`);
    ws.binaryType = 'arraybuffer';
    let rec: MediaRecorder | null = null;
    let done = false;
    const stop = (again = true) => {
      if (done) return;
      done = true;
      if (rec && rec.state !== 'inactive') { try { rec.stop(); } catch { /* egal */ } }
      if (ws.readyState <= WebSocket.OPEN) ws.close();
      if (again && !closed) { onDown(); setTimeout(go, 3000); }
    };
    current = () => stop(false);
    ws.onopen = () => {
      try {
        rec = new MediaRecorder(stream, { mimeType: mime, videoBitsPerSecond: 2_500_000, audioBitsPerSecond: 64_000 });
      } catch { stop(); return; }
      let first = true;
      rec.ondataavailable = (e) => {
        if (done || !e.data.size || ws.readyState !== WebSocket.OPEN) return;
        if (ws.bufferedAmount > MAX_BUFFERED) { stop(); return; } // Upload zu langsam: neu beginnen statt Verzögerung aufzustauen
        ws.send(e.data);
        if (first) { first = false; onLive(); }
      };
      rec.onerror = () => stop();
      rec.start(100); // kleine Stücke: gemessen ca. 0,2 s weniger Verzögerung als mit 250 ms
    };
    ws.onclose = () => stop();
    ws.onerror = () => ws.close();
  };
  go();
  return { close() { closed = true; current?.(); } };
}

async function start() {
  let me: { id: string; name: string };
  try {
    const r = await fetch('/api/sender');
    if (!r.ok) {
      fail('Dieser Link gilt nicht (mehr). Bitte in der Zentrale bei der Kamera auf 🔗 tippen und den neuen Link bzw. QR-Code verwenden.');
      return;
    }
    me = await r.json();
  } catch { fail('MJ_RESQSIM ist nicht erreichbar.'); return; }
  document.getElementById('name')!.textContent = me.name;
  document.title = `${me.name} – Kamera senden`;
  if (!window.isSecureContext || !navigator.mediaDevices?.getUserMedia) {
    fail('Der Browser gibt die Kamera hier nicht frei – er verlangt eine sichere https-Adresse. Bitte den öffentlichen Link bzw. '
      + 'QR-Code aus der Zentrale verwenden (beginnt mit https://).');
    return;
  }

  const video = h('video', { autoplay: true, playsinline: true, muted: true }) as HTMLVideoElement;
  video.muted = true;
  const ph = h('div', { class: 'ph' }, 'Noch keine Kamera – unten „Kamera einschalten“ tippen.');
  const tag = h('span', { class: 'tag' }, 'AUS');
  const fCam = h('select', { 'aria-label': 'Kamera' }) as HTMLSelectElement;
  const fMic = h('select', { 'aria-label': 'Ton' }) as HTMLSelectElement;
  const fRes = h('select', { 'aria-label': 'Auflösung' },
    h('option', { value: '720' }, '720p (empfohlen)'), h('option', { value: '1080' }, '1080p'), h('option', { value: '480' }, '480p (schwaches Netz)')) as HTMLSelectElement;
  const go = h('button', { type: 'button' }, 'Kamera einschalten') as HTMLButtonElement;
  const state = h('div', { class: 'state' }, 'Bereit');
  const warn = h('div', { class: 'warn', hidden: true }, 'Seite nicht sichtbar – auf Handy und Tablet hält der Browser die Kamera '
    + 'dann oft an. Bitte diese Seite im Vordergrund lassen.');
  const field = (label: string, el: HTMLElement) => h('label', {}, h('span', {}, label), el);
  main.replaceChildren(
    h('div', { class: 'view' }, video, ph, tag),
    h('div', { class: 'panel' },
      h('div', { class: 'pair' }, field('Kamera', fCam), field('Ton', fMic)),
      field('Auflösung (höchstens)', fRes),
      go, state),
    warn,
    h('p', { class: 'note' }, 'Das Bild erscheint in der Zentrale als Kamera „' + me.name + '“. Solange gesendet wird, diese Seite '
      + 'offen lassen und das Gerät nicht sperren. Es wird nichts auf diesem Gerät gespeichert.'),
  );
  fCam.disabled = fMic.disabled = true;

  let stream: MediaStream | null = null;
  let sender: Sender | null = null;
  let sending = false;
  let wake: { release(): Promise<void> } | null = null;

  const say = (text: string, cls = '') => { state.textContent = text; state.className = `state ${cls}`; };
  const setLive = (live: boolean) => { tag.textContent = live ? 'LIVE' : 'AUS'; tag.classList.toggle('live', live); };

  async function devices() {
    const all = await navigator.mediaDevices.enumerateDevices();
    const cams = all.filter((d) => d.kind === 'videoinput');
    // „Standard“/„Kommunikation“ (Windows) nur, wenn es sonst nichts gibt – sie doppeln ein echtes Mikrofon
    const inputs = all.filter((d) => d.kind === 'audioinput');
    const real = inputs.filter((d) => d.deviceId !== 'default' && d.deviceId !== 'communications');
    const mics = real.length ? real : inputs;
    const curCam = stream?.getVideoTracks()[0]?.getSettings().deviceId;
    const curMic = stream?.getAudioTracks()[0]?.getSettings().deviceId;
    fCam.replaceChildren(...cams.map((d, i) => h('option', { value: d.deviceId }, d.label || `Kamera ${i + 1}`)));
    fMic.replaceChildren(h('option', { value: '' }, 'ohne Ton'), ...mics.map((d, i) => h('option', { value: d.deviceId }, d.label || `Mikrofon ${i + 1}`)));
    if (curCam) fCam.value = curCam;
    // Standard-Mikrofon geöffnet, aber nur echte Geräte gelistet: das mit derselben Gruppe wählen
    const micGroup = stream?.getAudioTracks()[0]?.getSettings().groupId;
    const hit = mics.find((d) => d.deviceId === curMic) ?? mics.find((d) => micGroup && d.groupId === micGroup) ?? (curMic ? mics[0] : undefined);
    fMic.value = hit?.deviceId ?? '';
    fCam.disabled = fMic.disabled = false;
  }

  /** Kamera (neu) öffnen – mit gewählter Kamera, Ton und Auflösung */
  async function open(first = false) {
    stream?.getTracks().forEach((t) => t.stop());
    stream = null;
    const res = Number(fRes.value);
    const camId = first ? localStorage.getItem(KEEP_CAM) : fCam.value;
    const micId = first ? localStorage.getItem(KEEP_MIC) : fMic.value;
    const vid: MediaTrackConstraints = { height: { ideal: res }, width: { ideal: Math.round(res * 16 / 9) }, frameRate: { ideal: 25, max: 30 } };
    if (camId) vid.deviceId = { exact: camId };
    const aud: MediaTrackConstraints | boolean = micId === '' ? false
      : { ...(micId ? { deviceId: { exact: micId } } : {}), echoCancellation: false, noiseSuppression: true, autoGainControl: true };
    try {
      stream = await navigator.mediaDevices.getUserMedia({ video: vid, audio: aud });
    } catch (e) {
      const name = (e as DOMException).name;
      if (first && (camId || micId) && (name === 'OverconstrainedError' || name === 'NotFoundError')) {
        localStorage.removeItem(KEEP_CAM); localStorage.removeItem(KEEP_MIC);
        return open(true); // gemerktes Gerät nicht mehr da
      }
      say(name === 'NotAllowedError' ? 'Kamera nicht erlaubt – in den Browser-Einstellungen für diese Seite freigeben und neu laden.'
        : name === 'NotReadableError' ? 'Kamera wird gerade von einem anderen Programm benutzt (Teams, Zoom …) – dort beenden und nochmal tippen.'
        : name === 'NotFoundError' ? 'Keine Kamera gefunden.' : `Kamera lässt sich nicht öffnen (${name}).`, 'err');
      return false;
    }
    video.srcObject = stream;
    void video.play().catch(() => {});
    ph.hidden = true;
    await devices();
    localStorage.setItem(KEEP_CAM, fCam.value);
    localStorage.setItem(KEEP_MIC, fMic.value);
    const s = stream.getVideoTracks()[0]?.getSettings();
    if (!sending) say(`Bereit · ${s?.width ?? '?'}×${s?.height ?? '?'}${stream.getAudioTracks().length ? ' · mit Ton' : ' · ohne Ton'}`);
    return true;
  }

  function stopSending() {
    sender?.close();
    sender = null;
    sending = false;
    setLive(false);
    void wake?.release().catch(() => {});
    wake = null;
  }

  async function keepAwake() {
    try { wake = await (navigator as Navigator & { wakeLock?: { request(t: 'screen'): Promise<{ release(): Promise<void> }> } }).wakeLock?.request('screen') ?? null; } catch { /* nicht unterstützt */ }
  }

  function startSending() {
    if (!stream) return;
    sending = true;
    void keepAwake();
    say('Verbinde …');
    const s = stream;
    let decided = false;
    // erst WebRTC (direkt im WLAN), sonst über den WebSocket (Tunnel)
    const rtc = publish(s, me.id, (ok) => {
      if (!sending || sender !== holder) return;
      if (ok) { decided = true; setLive(true); say('● Live – direkt im WLAN', 'ok'); }
      else if (decided) { setLive(false); say('Verbindung unterbrochen – verbinde neu …'); }
    }, { maxBitrate: 2_500_000, degradation: 'maintain-resolution' });
    const holder: Sender = { close: () => rtc.close() };
    sender = holder;
    // ?via=ws: gleich den Tunnel-Weg nehmen (zum Testen)
    const wait = new URLSearchParams(location.search).get('via') === 'ws' ? 0 : WEBRTC_WAIT_MS;
    setTimeout(() => {
      if (decided || !sending || sender !== holder) return;
      rtc.close();
      const ws = wsSend(s, me.id,
        () => { setLive(true); say('● Live – über das Internet (1–3 s verzögert)', 'ok'); },
        () => { setLive(false); if (sending) say('Verbindung unterbrochen – verbinde neu …'); });
      sender = { close: () => ws.close() };
    }, wait);
  }

  go.addEventListener('click', async () => {
    go.disabled = true;
    try {
      if (!stream) {
        if (await open(true)) go.textContent = 'Senden';
      } else if (!sending) {
        startSending();
        go.textContent = 'Senden beenden';
        go.classList.add('stop');
      } else {
        stopSending();
        say('Gestoppt');
        go.textContent = 'Senden';
        go.classList.remove('stop');
      }
    } finally { go.disabled = false; }
  });
  const reopen = async () => {
    const was = sending;
    if (was) stopSending();
    if (await open() && was) startSending();
  };
  fCam.addEventListener('change', () => void reopen());
  fMic.addEventListener('change', () => void reopen());
  fRes.addEventListener('change', () => { if (stream) void reopen(); });
  navigator.mediaDevices.addEventListener?.('devicechange', () => { if (stream) void devices(); });
  document.addEventListener('visibilitychange', () => {
    warn.hidden = !(sending && document.hidden);
    if (!document.hidden && sending && !wake) void keepAwake();
    if (!document.hidden) warn.hidden = true;
  });
  window.addEventListener('pagehide', () => stopSending());
}

void start();
