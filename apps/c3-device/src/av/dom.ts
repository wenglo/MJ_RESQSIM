/** Kleine DOM-Helfer für Publikum und Zentrale */
export type Attrs = Record<string, string | boolean | undefined>;
export function h<K extends keyof HTMLElementTagNameMap>(tag: K, attrs: Attrs = {}, ...kids: (Node | string | null)[]): HTMLElementTagNameMap[K] {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs)) {
    if (v === undefined || v === false) continue;
    el.setAttribute(k, v === true ? '' : v);
  }
  for (const k of kids) if (k !== null) el.append(k);
  return el;
}
export const btn = (label: string, onClick: () => void, cls = 'btn', title?: string) => {
  const b = h('button', { class: cls, title }, label);
  b.addEventListener('click', onClick);
  return b;
};
