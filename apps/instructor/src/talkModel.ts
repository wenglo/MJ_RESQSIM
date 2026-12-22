/**
 * Instructor · push-to-talk (voice of god): state of the talk button. The voice goes via the hub (path "vog") to the
 * speaker at the Raspberry Pi in the simulation room (resqsim_hub/talkback.py). Pure function, tested.
 *
 * Phases: idle (no microphone open) → connecting (microphone allowed, WebRTC session being set up) → ready (session
 * open, microphone muted) ⇄ live (button held: microphone on) · error (microphone not allowed or not available).
 */
export type TalkPhase = 'idle' | 'connecting' | 'ready' | 'live' | 'error';

/** All labels the button can show – reserved together (altLabel), so the button never changes width */
export const TALK_LABELS = ['Durchsage', 'Verbinde …', 'Spricht', 'Kein Mikro'] as const;
export type TalkLabel = (typeof TALK_LABELS)[number];

export interface TalkInput {
  /** speaker set up in the center (hub status talkback.target) */
  target: string | null;
  /** browsers give the microphone only to secure pages: the laptop itself (localhost) or https (tunnel) */
  secure: boolean;
  /** another device controls the scenario – only the controlling device may speak (hub guard) */
  watching: boolean;
  phase: TalkPhase;
}

export interface TalkView { disabled: boolean; label: TalkLabel; cls: string; title: string }

export function talkView(i: TalkInput): TalkView {
  const off = (title: string): TalkView => ({ disabled: true, label: 'Durchsage', cls: 'btn talk', title });
  if (!i.target) return off('Kein Lautsprecher eingerichtet – Zentrale → Mikrofone → Durchsage');
  if (!i.secure) return off('Mikrofon gesperrt: Browser geben es nur über https oder am Laptop mit RESQSIM über http://localhost frei – Instruktor dort öffnen');
  if (i.watching) return off('Durchsagen nur vom steuernden Gerät');
  switch (i.phase) {
    case 'connecting': return { disabled: false, label: 'Verbinde …', cls: 'btn talk wait', title: 'Mikrofon wird verbunden – gleich sprechen' };
    case 'live': return { disabled: false, label: 'Spricht', cls: 'btn talk live', title: 'Durchsage läuft – loslassen zum Beenden' };
    case 'error': return { disabled: false, label: 'Kein Mikro', cls: 'btn talk err', title: 'Mikrofon nicht freigegeben – im Browser erlauben, dann erneut drücken' };
    default: return { disabled: false, label: 'Durchsage', cls: 'btn talk', title: 'Gedrückt halten und sprechen – Lautsprecher im Simulationsraum' };
  }
}

/** close the microphone after this long without talking (no permanent "microphone in use" indicator) – ANNAHME */
export const TALK_IDLE_MS = 5 * 60_000;

/** repeat "talking" to the hub this often while held – well below the hub's LIVE_TTL (5 s, talkback.py) */
export const TALK_BEAT_MS = 2000;
