/** Center · acknowledged hints (ackModel.ts), saved in this browser */
import { btn, h } from '@resqsim/web-shared/dom';
import { type Acks, isAcked, prune } from './ackModel';

const KEY = 'resqsim.acks';
const load = (): Acks => {
  try {
    const v: unknown = JSON.parse(localStorage.getItem(KEY) ?? '{}');
    return v && typeof v === 'object' ? prune(v as Acks, Date.now()) : {};
  } catch { return {}; }
};
let acks = load();
let changed: () => void = () => {};
/** Called after every change, to draw the cards again at once */
export const onAckChange = (fn: () => void) => { changed = fn; };

export const acked = (key: string) => isAcked(acks, key, Date.now());
export function setAck(key: string, on: boolean) {
  acks = prune(acks, Date.now());
  if (on) acks[key] = Date.now(); else delete acks[key];
  localStorage.setItem(KEY, JSON.stringify(acks));
  changed();
}

/** Quiet line of an acknowledged hint */
export const ackedRow = (key: string, text: string) => h('div', { class: 'acked' }, h('span', {}, `✓ ${text}`),
  btn('Wieder anzeigen', () => setAck(key, false), 'more', 'Hinweis wieder gelb anzeigen'));
