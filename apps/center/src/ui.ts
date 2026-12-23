/**
 * Dialoge der Zentrale im Stil der Instruktor-Ansicht (docs/STYLEGUIDE.md, #modal): Titel, Inhalt, Aktionen rechts unten.
 * Ersetzt confirm()/prompt() des Browsers – gleich aussehend auf Laptop, Tablet und Handy.
 */
import type { IconName, Stat } from './piModel';
import { h } from '@resqsim/web-shared/dom';
import { searchFraction, searchLabel } from './progressModel';

export interface Action { label: string; kind?: 'primary' | 'danger' | ''; run?: () => unknown | Promise<unknown>; keepOpen?: boolean }

let current: { el: HTMLElement; close: () => void } | null = null;

/** Dialog öffnen. Eine Aktion mit keepOpen bleibt offen (z. B. „Prüfen“); gibt run false zurück, bleibt er ebenfalls offen. */
export function modal(title: string, body: (Node | string)[], actions: Action[], wide: boolean | 'xl' = false) {
  current?.close();
  const box = h('div', { class: `box${wide === 'xl' ? ' xl' : wide ? ' wide' : ''}`, role: 'dialog', 'aria-modal': 'true', 'aria-label': title });
  const el = h('div', { class: 'modal' }, box);
  const close = () => {
    el.remove();
    document.removeEventListener('keydown', onKey);
    if (current?.el === el) current = null;
  };
  const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') close(); };
  el.addEventListener('pointerdown', (e) => { if (e.target === el) close(); });
  document.addEventListener('keydown', onKey);
  const acts = h('div', { class: 'actions' }, ...actions.map((a) => {
    const b = h('button', { class: `btn${a.kind ? ` ${a.kind}` : ''}`, type: 'button' }, a.label) as HTMLButtonElement;
    b.addEventListener('click', async () => {
      if (!a.run) { close(); return; }
      b.disabled = true;
      try {
        const r = await a.run();
        if (r !== false && !a.keepOpen) close();
      } finally { b.disabled = false; }
    });
    return b;
  }));
  box.append(h('h2', {}, title), h('div', { class: 'body' }, ...body), acts);
  document.body.append(el);
  current = { el, close };
  (box.querySelector('input, select') as HTMLElement | null)?.focus();
  return close;
}

/** Rückfrage vor einer folgenreichen Aktion */
export function confirmDo(title: string, text: string, label: string, run: () => unknown, kind: Action['kind'] = 'danger') {
  modal(title, [h('p', {}, text)], [{ label: 'Abbrechen' }, { label, kind, run }]);
}

/** Einzeiligen Text abfragen (z. B. Umbenennen); Enter bestätigt */
export function askText(title: string, label: string, value: string, run: (v: string) => unknown) {
  const inp = h('input', { value, maxlength: '60' }) as HTMLInputElement;
  const ok = () => { const v = inp.value.trim(); if (!v) { inp.focus(); return false; } return run(v); };
  inp.addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); if (ok() !== false) current?.close(); } });
  modal(title, [h('label', { class: 'field' }, h('span', {}, label), inp)], [{ label: 'Abbrechen' }, { label: 'Speichern', kind: 'primary', run: ok }]);
  inp.select();
}

/** Symbols of the values; the name is the tooltip and is explained behind "?" */
const ICONS: Record<IconName, string> = {
  temp: '<path d="M10 13.5V5a2 2 0 1 1 4 0v8.5a4 4 0 1 1-4 0z"/>',
  clock: '<circle cx="12" cy="12" r="8.5"/><path d="M12 7v5l3 2"/>',
  plug: '<path d="M9 3v5M15 3v5M6 8h12v3a6 6 0 0 1-12 0zM12 17v4"/>',
  power: '<path d="M12 3v9M7 6a8 8 0 1 0 10 0"/>',
  mic: '<rect x="9" y="3" width="6" height="11" rx="3"/><path d="M5.5 11a6.5 6.5 0 0 0 13 0M12 17.5V21"/>',
  speaker: '<path d="M4 9v6h4l5 4V5L8 9zM16.5 9a4 4 0 0 1 0 6"/>',
  pulse: '<path d="M4 12h4l2-5 4 10 2-5h4"/>',
  wifi: '<path d="M3 9a13 13 0 0 1 18 0M6.5 13a8 8 0 0 1 11 0M10 17a3 3 0 0 1 4 0"/>',
  cable: '<path d="M6 4h12v9H6zM9 4v3M12 4v3M15 4v3M12 13v8"/>',
  devices: '<rect x="3" y="5" width="18" height="12" rx="2"/><path d="M8 21h8"/>',
};
const symbol = (name: IconName) => {
  const s = h('span', { class: 'sym', 'aria-hidden': 'true' });
  s.innerHTML = `<svg width="16" height="16" viewBox="0 0 24 24">${ICONS[name]}</svg>`;
  return s;
};
const led = (s: Stat) => s.led ? [h('i', { class: `dot ${s.led}`, 'aria-hidden': 'true' })] : [];
/** plain state while green: the LED is enough, the text stays for screen readers */
const text = (s: Stat) => h('b', { class: s.state && s.led === 'ok' ? 'sr' : '' }, s.value);

/** Values in one line: symbol, value, LED */
export const statLine = (stats: readonly Stat[]) => stats.map((s) => h('span', { class: `stat ${s.led ?? ''}`, title: `${s.label}: ${s.value}` },
  ...(s.icon ? [symbol(s.icon)] : []), h('span', { class: 'sr' }, s.label), text(s), ...led(s)));

/** Values of an area: states with a symbol in one line, everything else as rows (label left, LED and value right) */
export function factItems(stats: readonly Stat[]): HTMLElement[] {
  const line = stats.filter((s) => s.icon);
  return [...(line.length ? [h('div', { class: 'stats' }, ...statLine(line))] : []),
    ...stats.filter((s) => !s.icon).map((s) => h('div', { class: 'fact', title: `${s.label}: ${s.value}` }, h('span', {}, s.label), h('span', { class: 'val' }, ...led(s), text(s))))];
}
export const facts = (stats: readonly Stat[]) => h('div', { class: 'facts' }, ...factItems(stats));

/** What the symbols of a card mean */
export const symbolKey = (stats: readonly Stat[]) => stats.filter((s) => s.icon).map((s) => h('span', {}, symbol(s.icon!), s.label));

/** Rewrites the values of an element only when they changed; hidden without values */
export function setStats(el: HTMLElement, stats: readonly Stat[] = [], items: (stats: readonly Stat[]) => HTMLElement[] = statLine) {
  const k = JSON.stringify(stats);
  if (el.dataset.k === k) return;
  el.dataset.k = k;
  el.hidden = !stats.length;
  el.replaceChildren(...items(stats));
}

/** Collapsed help text: only the summary shows until it is opened */
export const fold = (summary: string, ...body: HTMLElement[]) => h('details', { class: 'fold' }, h('summary', {}, summary), ...body);

/** Progress of a network search: spinner, text, elapsed seconds and a bar (progressModel.ts). Stops by itself once
 *  the element has left the page (dialog closed). expectedMs: usual duration, sets the pace of the bar. */
export function searchProgress(text: string, expectedMs: number) {
  const bar = h('i');
  const time = h('span', { class: 'time' });
  const el = h('div', { class: 'progress', role: 'status' },
    h('div', { class: 'line' }, h('div', { class: 'spinner' }), h('span', { class: 'txt' }, text), time),
    h('div', { class: 'bar' }, bar));
  const t0 = performance.now();
  const tick = () => {
    const ms = performance.now() - t0;
    time.textContent = searchLabel(ms);
    bar.style.width = `${(searchFraction(ms, expectedMs) * 100).toFixed(1)}%`;
  };
  tick();
  const timer = window.setInterval(() => { if (el.isConnected || performance.now() - t0 < 1000) tick(); else clearInterval(timer); }, 250);
  return { el, stop: () => clearInterval(timer) };
}

/** Kurzmeldung unten in der Mitte */
let toastTimer = 0;
export function toast(text: string) {
  let el = document.getElementById('toast');
  if (!el) { el = h('div', { id: 'toast', role: 'status', 'aria-live': 'polite' }); document.body.append(el); }
  el.textContent = text;
  el.classList.add('on');
  clearTimeout(toastTimer);
  toastTimer = window.setTimeout(() => el!.classList.remove('on'), 2600);
}
