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
/** Schlichte einfarbige Strich-Symbole (folgen der Textfarbe) – im Instruktor keine Emojis */
const ICONS: Record<string, string> = {
  sun: 'M12 8a4 4 0 1 0 0 8 4 4 0 0 0 0-8zM12 2.5v2M12 19.5v2M2.5 12h2M19.5 12h2M5.3 5.3l1.4 1.4M17.3 17.3l1.4 1.4M5.3 18.7l1.4-1.4M17.3 6.7l1.4-1.4',
  moon: 'M20 14.5A8.5 8.5 0 0 1 9.5 4a8.5 8.5 0 1 0 10.5 10.5z',
  half: 'M12 3.5a8.5 8.5 0 1 0 0 17 8.5 8.5 0 0 0 0-17zM12 3.5v17M12 8h6.5M12 12h8.5M12 16h6.5',
  flag: 'M6 21V4M6 4h11l-2.5 4.5L17 13H6',
  mic: 'M12 3a3 3 0 0 0-3 3v5a3 3 0 0 0 6 0V6a3 3 0 0 0-3-3zM5.5 11a6.5 6.5 0 0 0 13 0M12 17.5V21M8.5 21h7',
  send: 'M4 12h14M13 6l6 6-6 6',
  power: 'M12 3v8M6.6 6.6a8 8 0 1 0 10.8 0',
  swap: 'M4 8h14l-4-4M20 16H6l4 4',
  // Video-Debriefing: Marker wichtiger Geräteaktionen und Wiedergabe
  shock: 'M13 2 4 14h7l-1 8 9-12h-7l1-8z',
  analysis: 'M12 4a8 8 0 1 0 0 16a8 8 0 1 0 0-16M12 9a3 3 0 1 0 0 6a3 3 0 1 0 0-6',
  pacer: 'M3 12h5l2-5 4 10 2-5h5',
  ecg12: 'M3 5h18v14H3zM5 12h3l2-4 2 8 2-4h5',
  event: 'M12 5v14M5 12h14',
  pos: 'M5 15l7-7 7 7',
  neg: 'M5 9l7 7 7-7',
  marker: 'M6 21V4M6 4h11l-2.5 4.5L17 13H6',
  phase: 'M12 3v18',
  play: 'M7 5l12 7-12 7z',
  pause: 'M8 5v14M16 5v14',
  left: 'M15 5l-7 7 7 7',
  back: 'M11 7l-5 5 5 5M18 7l-5 5 5 5',
  stop: 'M6 6h12v12H6z',
  rec: 'M12 6a6 6 0 1 0 0 12a6 6 0 1 0 0-12',
  close: 'M6 6l12 12M18 6 6 18',
  plus: 'M12 5v14M5 12h14',
};
export const icon = (name: keyof typeof ICONS | string) => {
  const s = svgEl('svg', { viewBox: '0 0 24 24', width: '1em', height: '1em', fill: 'none', stroke: 'currentColor', 'stroke-width': 2.2, 'stroke-linecap': 'round', 'stroke-linejoin': 'round', class: 'ico', 'aria-hidden': 'true' });
  const set = (n: string) => { s.replaceChildren(svgEl('path', { d: ICONS[n] ?? '' })); };
  set(name);
  return Object.assign(s, { set });
};
