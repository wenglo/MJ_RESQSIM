// Design of the instructor: light (default), dark or as set in the operating system. Kept per device, also after a restart.
// The colours are in index.html (:root and :root[data-theme=dark]); a small script there sets the design before the first paint.
export type ThemeChoice = 'system' | 'light' | 'dark';
export const THEMES: readonly (readonly [ThemeChoice, string])[] = [['system', 'Systemeinstellungen'], ['light', 'Hell'], ['dark', 'Dunkel']];
export const THEME_KEY = 'resqsim.instructor.theme';
/** stored value → choice; anything unknown = light */
export const themeChoice = (v: unknown): ThemeChoice => (v === 'system' || v === 'dark' ? v : 'light');
/** design to show */
export const resolveTheme = (c: ThemeChoice, systemDark: boolean): 'light' | 'dark' => (c === 'system' ? (systemDark ? 'dark' : 'light') : c);

const systemDark = () => matchMedia('(prefers-color-scheme: dark)');
let choice: ThemeChoice = 'light';
export const currentTheme = () => choice;
function apply() {
  const t = resolveTheme(choice, systemDark().matches);
  const root = document.documentElement;
  if (t === 'dark') root.dataset.theme = 'dark'; else delete root.dataset.theme;
  // status bar of the iPad / title bar of the installed app
  document.querySelector('meta[name=theme-color]')?.setAttribute('content', getComputedStyle(root).getPropertyValue('--bg').trim());
}
export function setTheme(c: ThemeChoice) {
  choice = c;
  try { localStorage.setItem(THEME_KEY, c); } catch { /* privat */ }
  apply();
}
export function initTheme() {
  try { choice = themeChoice(localStorage.getItem(THEME_KEY)); } catch { choice = 'light'; }
  systemDark().addEventListener('change', apply); // follows the system while the page is open
  apply();
}
