/** The one drawer of the app: slides over the right edge, one content at a time. Content that belongs together opens in the
 *  same drawer with a way back; Escape, the key above or a tap beside it close it and the focus returns. */
import { btn, h, icon, setText } from './dom';
import { modal } from './modal';

type Kids = (Node | string)[];
export interface Sheet { id: string; title: string; body: () => Kids; /** 'wide': over the whole page in large type, for showing to others */ cls?: string; /** drawer this one was opened from */ back?: () => void; onClose?: () => void }
const titleEl = h('h2', { id: 'sheetTitle' });
const backBtn = btn(icon('left'), 'shBack', () => { const b = cur?.back; if (b) b(); }, 'Zurück');
const body = h('div', { class: 'shBody' });
const box = h('div', { class: 'shBox', role: 'dialog', 'aria-modal': 'true', 'aria-labelledby': 'sheetTitle', tabindex: '-1' },
  h('div', { class: 'shHead' }, backBtn, titleEl, btn(icon('close'), 'shClose', () => closeSheet(), 'Schließen')), body);
export const sheetEl = h('div', { id: 'sheet', hidden: '' }, box);
let cur: Sheet | null = null;
let from: HTMLElement | null = null;

export const sheetId = () => cur?.id ?? '';
export function openSheet(s: Sheet) {
  if (!cur) from = document.activeElement instanceof HTMLElement ? document.activeElement : null;
  const old = cur;
  cur = s;
  if (old && old.id !== s.id) old.onClose?.();
  setText(titleEl, s.title);
  backBtn.hidden = !s.back;
  body.replaceChildren(...s.body());
  body.scrollTop = 0;
  box.className = `shBox ${s.cls ?? ''}`.trim();
  sheetEl.hidden = false;
  box.focus({ preventScroll: true });
}
/** the content has changed: build it again, place and focus stay */
export function redrawSheet(id: string) {
  if (cur?.id !== id) return;
  const y = body.scrollTop;
  const f = document.activeElement instanceof HTMLElement && body.contains(document.activeElement) ? document.activeElement.dataset.k : undefined;
  body.replaceChildren(...cur.body());
  body.scrollTop = y;
  if (f) body.querySelector<HTMLElement>(`[data-k="${CSS.escape(f)}"]`)?.focus({ preventScroll: true });
}
export function closeSheet() {
  if (!cur) return;
  const s = cur;
  cur = null;
  sheetEl.hidden = true;
  body.replaceChildren();
  s.onClose?.();
  if (from?.isConnected) from.focus({ preventScroll: true });
  from = null;
}
sheetEl.addEventListener('click', (e) => { if (e.target === sheetEl) closeSheet(); });
document.addEventListener('keydown', (e) => { if (e.key === 'Escape' && cur && modal.hidden) { e.preventDefault(); closeSheet(); } });

/** key of a drawer: what it does and, small, what is behind it */
export const item = (label: string, sub: string, on: () => void, k = label) => {
  const b = btn(h('span', {}, h('b', {}, label), sub ? h('small', {}, sub) : ''), 'key it', on);
  b.dataset.k = k;
  return b;
};
/** choice of one among a few */
export function choice<T extends string>(label: string, opts: readonly (readonly [T, string])[], get: () => T, set: (v: T) => void, cls = '') {
  const el = h('div', { class: `seg ${cls}`.trim(), role: 'group', 'aria-label': label });
  const sync = () => el.querySelectorAll<HTMLButtonElement>('button').forEach((b) => { const on = b.dataset.v === get(); b.classList.toggle('on', on); b.setAttribute('aria-pressed', String(on)); });
  for (const [v, l] of opts) { const b = btn(l, '', () => { set(v); sync(); }); b.dataset.v = b.dataset.k = v; el.appendChild(b); }
  sync();
  return Object.assign(el, { sync });
}
