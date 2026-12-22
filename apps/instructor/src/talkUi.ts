/**
 * Instructor · push-to-talk (voice of god) in the footer. Hold the button and speak: the laptop microphone goes via
 * the hub (WHIP, path "vog") to the speaker at the Pi in the simulation room (resqsim_hub/talkback.py).
 *  - First press: ask for the microphone and open the WebRTC session (~1 s, "Verbinde …"); held until connected →
 *    talks as soon as the session is up.
 *  - The session stays open while in use, the microphone is only switched on while held (track.enabled), so later
 *    presses talk immediately. After TALK_IDLE_MS without talking it closes (browser "microphone in use" goes away).
 *  - Pointer capture: sliding off the button while holding does not cut the announcement.
 *  - While held, the hub knows "talking" (PUT /api/talkback/live, repeated): the audience mutes the room sound.
 */
import { clientId } from '@resqsim/web-shared/auth';
import { api, type HubState } from '@resqsim/web-shared/hub';
import { publish } from '@resqsim/web-shared/stream';
import { altLabel, h, icon, setCls } from './dom';
import { TALK_BEAT_MS, TALK_IDLE_MS, TALK_LABELS, type TalkPhase, talkView } from './talkModel';

export interface TalkCtx {
  state(): HubState | null;
  watching(): boolean;
}

export function initTalk(ctx: TalkCtx) {
  const lbl = altLabel([...TALK_LABELS]);
  const b = h('button', { id: 'talkBtn', class: 'btn talk', type: 'button' }, h('i', {}, icon('mic')), h('span', {}, lbl.el)) as HTMLButtonElement;
  let phase: TalkPhase = 'idle';
  let held = false;
  let connected = false;
  let stream: MediaStream | null = null;
  let pub: { close(): void } | null = null;
  let idle = 0;
  /** repeats "talking" to the hub while held (the hub drops it after LIVE_TTL, talkback.py) */
  let beat = 0;
  /** tell the hub: pages mute the room sound while talking (else: speaker → room mics → audience room → feedback) */
  const report = (live: boolean) => { void api('/api/talkback/live', 'PUT', { live }).catch(() => {}); };

  const target = () => ctx.state()?.talkback?.target ?? null;
  const mic = (on: boolean) => { for (const t of stream?.getAudioTracks() ?? []) t.enabled = on; };

  async function open() {
    phase = 'connecting';
    refresh();
    try {
      stream = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true } });
    } catch {
      phase = 'error';
      refresh();
      return;
    }
    mic(false);
    pub = publish(stream, 'vog', (ok) => {
      connected = ok;
      if (ok) { mic(held); phase = held ? 'live' : 'ready'; } else if (stream) { mic(false); phase = 'connecting'; }
      refresh();
    }, { headers: { 'X-Resqsim-Client': clientId() } });
  }

  function close() {
    clearTimeout(idle);
    if (beat) { clearInterval(beat); beat = 0; report(false); }
    pub?.close();
    pub = null;
    for (const t of stream?.getTracks() ?? []) t.stop();
    stream = null;
    connected = false;
    held = false;
    phase = 'idle';
    refresh();
  }

  function press() {
    if (b.disabled || held) return;
    held = true;
    clearTimeout(idle);
    // mute the room first: the voice reaches the speaker only after the connection is up
    report(true);
    clearInterval(beat);
    beat = window.setInterval(() => report(true), TALK_BEAT_MS);
    if (!stream) void open();
    else if (connected) { mic(true); phase = 'live'; }
    refresh();
  }

  function release() {
    if (!held) return;
    held = false;
    clearInterval(beat);
    beat = 0;
    report(false);
    mic(false);
    if (phase === 'live') phase = 'ready';
    clearTimeout(idle);
    if (stream) idle = window.setTimeout(close, TALK_IDLE_MS);
    refresh();
  }

  b.addEventListener('pointerdown', (e) => {
    if (b.disabled) return;
    e.preventDefault();
    try { b.setPointerCapture(e.pointerId); } catch { /* no capture (e.g. pointer already gone) – still talk */ }
    press();
  });
  for (const ev of ['pointerup', 'pointercancel', 'lostpointercapture']) b.addEventListener(ev, release);
  b.addEventListener('keydown', (e) => { if ((e.key === ' ' || e.key === 'Enter') && !e.repeat) { e.preventDefault(); press(); } });
  b.addEventListener('keyup', (e) => { if (e.key === ' ' || e.key === 'Enter') { e.preventDefault(); release(); } });
  b.addEventListener('blur', release);
  b.addEventListener('contextmenu', (e) => e.preventDefault()); // long press on the iPad: no menu

  function refresh() {
    const v = talkView({ target: target(), secure: window.isSecureContext && !!navigator.mediaDevices?.getUserMedia, watching: ctx.watching(), phase });
    // no target any more or another device took over: hang up
    if (v.disabled && stream) { close(); return; }
    if (b.disabled !== v.disabled) b.disabled = v.disabled;
    if (b.title !== v.title) b.title = v.title;
    setCls(b, v.cls);
    lbl.set(v.label);
  }

  return { el: b, refresh };
}
