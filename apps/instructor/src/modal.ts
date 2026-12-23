/** Meldungen (Toast) und Dialoge der Instruktor-App: ein Dialog zur Zeit, Escape oder Klick daneben schließt,
 *  der Fokus kehrt danach zum auslösenden Knopf zurück. */
import { btn, h } from './dom';

// ── Meldungen (Toast)
export const toastEl = h('div', { id: 'toast', role: 'status', 'aria-live': 'polite' });
let toastTimer = 0;
/** Toast with one action (e.g. „Rückgängig“); the action is offered only while the toast shows */
export function toastAction(msg: string, label: string, fn: () => void, ms = 6000) {
  toastEl.textContent = msg;
  const b = btn(label, 'tAct', () => { toastEl.classList.remove('on', 'act'); fn(); });
  toastEl.appendChild(b);
  toastEl.classList.add('on', 'act');
  clearTimeout(toastTimer);
  toastTimer = window.setTimeout(() => toastEl.classList.remove('on', 'act'), ms);
}
export function toast(msg: string, ms = 3200) {
  toastEl.textContent = msg;
  toastEl.classList.remove('act');
  toastEl.classList.add('on');
  clearTimeout(toastTimer);
  toastTimer = window.setTimeout(() => toastEl.classList.remove('on'), ms);
}
/** Small „?“ next to a heading: the explanation that used to stand there permanently, shown on demand */
export const helpBtn = (text: string) => {
  const b = btn('?', 'helpBtn', () => toast(text, 6000), text);
  b.setAttribute('aria-label', `Hilfe: ${text}`);
  return b;
};


// ── Dialoge
export const modal = h('div', { id: 'modal', hidden: '' });
export const modalBox = h('div', { class: 'box', role: 'dialog', 'aria-modal': 'true' });
modal.appendChild(modalBox);
modal.addEventListener('click', (e) => { if (e.target === modal) closeModal(); });
let modalReturn: HTMLElement | null = null;
export const closeModal = () => {
  modal.hidden = true; modalBox.innerHTML = ''; modalBox.className = 'box';
  // Fokus zurück zum auslösenden Knopf (Tastatur, Bildschirmleser)
  if (modalReturn?.isConnected) modalReturn.focus({ preventScroll: true });
  modalReturn = null;
};
document.addEventListener('keydown', (e) => { if (e.key === 'Escape' && !modal.hidden) { e.preventDefault(); closeModal(); } });
export function openModal(title: string, body: (Node | string)[], actions: [string, string, () => boolean | void][], cls = '') {
  modalBox.innerHTML = '';
  modalBox.className = `box ${cls}`;
  const head = h('h2', { id: 'modalTitle' }, h('span', {}, title), btn('✕', 'iconBtn close', closeModal, 'Schließen'));
  modalBox.setAttribute('aria-labelledby', 'modalTitle');
  if (modal.hidden) modalReturn = document.activeElement instanceof HTMLElement ? document.activeElement : null;
  modalBox.append(head, ...body);
  if (actions.length) {
    const bar = h('div', { class: 'actions' });
    for (const [label, c, fn] of actions) bar.appendChild(btn(label, `mbtn ${c}`, () => { if (fn() !== false) closeModal(); }));
    modalBox.appendChild(bar);
  }
  modal.hidden = false;
  // Fokus in den Dialog (sofern nicht ein Eingabefeld ihn gleich selbst nimmt)
  setTimeout(() => { if (!modal.hidden && !modalBox.contains(document.activeElement)) (modalBox.querySelector('.actions .primary, .actions button, button') as HTMLElement | null)?.focus({ preventScroll: true }); }, 60);
  return head;
}
export function askText(title: string, label: string, init: string, ok: (v: string) => void, multiline = false) {
  const inp = (multiline ? h('textarea', { rows: '4', maxlength: '500' }) : h('input', { type: 'text', maxlength: '60' })) as HTMLInputElement;
  inp.value = init;
  const go = () => { const v = inp.value.trim(); if (!v) { inp.focus(); return false; } ok(v); };
  inp.addEventListener('keydown', (e) => { if (e.key === 'Enter' && !multiline) { e.preventDefault(); if (go() !== false) closeModal(); } });
  openModal(title, [h('label', { class: 'field' }, h('span', {}, label), inp)], [['Abbrechen', '', () => {}], ['OK', 'primary', go]]);
  setTimeout(() => { inp.focus(); inp.select(); }, 50);
}
export function confirmDo(title: string, text: string, label: string, fn: () => void) {
  openModal(title, [h('p', {}, text)], [['Abbrechen', '', () => {}], [label, 'danger', fn]]);
}
