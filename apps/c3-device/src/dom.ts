/** DOM-Hilfen der Instruktor-Oberfläche */
export const h = <K extends keyof HTMLElementTagNameMap>(tag: K, attrs: Record<string, string> = {}, ...kids: (Node | string)[]) => {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs)) el.setAttribute(k, v);
  el.append(...kids);
  return el;
};
export const svgEl = <K extends keyof SVGElementTagNameMap>(tag: K, attrs: Record<string, string | number>) => {
  const el = document.createElementNS('http://www.w3.org/2000/svg', tag);
  for (const [k, v] of Object.entries(attrs)) el.setAttribute(k, String(v));
  return el;
};
export const btn = (label: string | Node, cls: string, on: () => void, title = '') => {
  const b = h('button', { class: cls, type: 'button', ...(title ? { title, 'aria-label': title } : {}) }, label) as HTMLButtonElement;
  b.addEventListener('click', on);
  return b;
};
/** DOM nur bei Änderung schreiben (kein Flackern, kein Layout-Springen) */
export const setText = (el: Element, s: string) => { if (el.textContent !== s) el.textContent = s; };
export const setCls = (el: Element, cls: string) => { if (el.getAttribute('class') !== cls) el.setAttribute('class', cls); };
export const show = (el: HTMLElement, on: boolean) => { if (el.hidden === on) el.hidden = !on; };
/** Beschriftung mit fester Breite: alle möglichen Texte liegen übereinander, nur der aktuelle ist sichtbar – die
 *  Breite ist die des längsten. Ein Wechsel (z. B. „Puls tastbar“ → „ohne Puls (PEA)“) verschiebt so nichts daneben. */
export const altLabel = (texts: string[]) => {
  const el = h('span', { class: 'alt' }, ...texts.map((t) => h('span', {}, t)));
  const set = (t: string) => { for (const s of Array.from(el.children)) s.classList.toggle('on', s.textContent === t); };
  set(texts[0]);
  return { el, set };
};
