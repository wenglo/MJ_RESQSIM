/**
 * Abgleich Monitor ↔ Kamera (Zentrale, syncCalc.ts): der Monitor blinkt einige Sekunden schwarz/weiß in unregelmäßigem
 * Takt – bildschirmfüllend auf dem Display (die Kamera filmt es) und gleichzeitig im Spiegelbild (mirror.ts).
 * Unregelmäßig, damit sich die Verschiebung eindeutig bestimmen lässt (ein gleichmäßiger Takt passt bei jeder Periode).
 */
import { mirrorFlash } from './mirror';
import { flashPattern } from '@resqsim/web-shared/syncCalc';

export interface FlashMsg { s?: number; seed?: number }

const BLACK = '#000000';
const WHITE = '#ffffff';
let running: { stop(): void } | null = null;

export function runFlash(msg: FlashMsg) {
  running?.stop();
  const total = Math.min(20, Math.max(4, Number(msg.s) || 10)) * 1000;
  const pattern = flashPattern(Number(msg.seed) || Date.now(), total - 1000);
  const el = document.createElement('div');
  el.setAttribute('role', 'status');
  el.setAttribute('aria-label', 'Abgleich mit der Kamera');
  el.style.cssText = 'position:fixed;inset:0;z-index:2147483647;background:#000;pointer-events:none';
  document.body.append(el);
  let i = 0;
  let timer = 0;
  const set = (color: string) => { el.style.background = color; mirrorFlash(color); };
  const stop = () => { clearTimeout(timer); el.remove(); mirrorFlash(null); if (running === handle) running = null; };
  const handle = { stop };
  running = handle;
  set(BLACK);
  // erst 500 ms schwarz (Kamera stellt sich ein), dann das Muster: abwechselnd weiß/schwarz
  const next = () => {
    if (i >= pattern.length) { stop(); return; }
    set(i % 2 ? BLACK : WHITE);
    timer = window.setTimeout(next, pattern[i++]);
  };
  timer = window.setTimeout(next, 500);
}
