/**
 * Dialoge der Zentrale im Stil der Instruktor-Ansicht (docs/STYLEGUIDE.md, #modal): Titel, Inhalt, Aktionen rechts unten.
 * Ersetzt confirm()/prompt() des Browsers – gleich aussehend auf Laptop, Tablet und Handy.
 */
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
