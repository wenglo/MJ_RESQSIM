/**
 * „Identifizieren“ aus der Zentrale: das Gerät leuchtet einige Sekunden gelb auf und zeigt, welche Ansicht es ist –
 * damit man im Raum sieht, welches iPad bzw. welcher Bildschirm gemeint ist. Eigenständig (Inline-Stile),
 * damit es auf Monitor und Publikum gleich aussieht.
 */
export interface IdentifyMsg { role?: string; s?: number }

const NAMES: Record<string, string> = { monitor: 'Monitor', audience: 'Publikum' };
let current: HTMLElement | null = null;
let timer = 0;

export function showIdentify(msg: IdentifyMsg) {
  const secs = Math.min(15, Math.max(2, Number(msg.s) || 5));
  current?.remove();
  clearTimeout(timer);
  const el = document.createElement('div');
  el.setAttribute('role', 'status');
  el.style.cssText = 'position:fixed;inset:0;z-index:2147483647;display:grid;place-items:center;pointer-events:none;'
    + 'box-shadow:inset 0 0 0 28px #f2c94c;background:rgba(242,201,76,.18);font-family:system-ui,-apple-system,"Segoe UI",sans-serif';
  const card = document.createElement('div');
  card.style.cssText = 'background:#fff;color:#23272b;border-radius:18px;padding:28px 44px;text-align:center;box-shadow:0 20px 60px rgba(0,0,0,.35)';
  card.innerHTML = '<div style="font-size:15px;color:#5a6168">Diese Ansicht</div>'
    + `<div style="font-size:44px;font-weight:800;margin:4px 0">${NAMES[msg.role ?? ''] ?? 'Gerät'}</div>`
    + '<div style="font-size:15px;color:#5a6168">aus der Zentrale identifiziert</div>';
  el.append(card);
  // sanftes Pulsieren (bei „weniger Bewegung“ ruhig)
  if (!matchMedia('(prefers-reduced-motion: reduce)').matches) {
    el.animate([{ opacity: 1 }, { opacity: 0.55 }, { opacity: 1 }], { duration: 1200, iterations: Infinity });
  }
  document.body.append(el);
  current = el;
  timer = window.setTimeout(() => { el.remove(); if (current === el) current = null; }, secs * 1000);
}
