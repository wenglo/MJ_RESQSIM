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
