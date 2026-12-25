/**
 * Observer page (phones of the audience, /observer.html): the hub hands out a role for the scenario; „Gelungen“ and
 * „Ansprechen“ with an optional keyword, or the CPR clock. Only the instructor sees the notes. No live picture and no
 * scenario name on purpose: eyes on the team, and the name often gives the diagnosis away.
 */
import { authClosed, authLost } from '@resqsim/web-shared/auth';
import { h } from '@resqsim/web-shared/dom';
import { roleInfo, type ObsKind } from '@resqsim/web-shared/observers';
import { keepScreenAwake } from '@resqsim/web-shared/wake';
import { ObserverModel, type LocalItem } from './observerModel';

const main = document.getElementById('main')!;
const conn = document.getElementById('conn')!;
const storage = (() => {
  try { localStorage.setItem('resqsim.t', '1'); localStorage.removeItem('resqsim.t'); return localStorage; } catch { return sessionStorage; }
})();
const model = new ObserverModel(storage, () => Date.now());

// ── connection ──
const ACK_MS = 8000;
let ws: WebSocket | null = null;
let ready = false;
/** opened in another tab: do not fight for the connection */
let replaced = false;
let sentAt = 0;
let retryTimer = 0;
function connect() {
  clearTimeout(retryTimer);
  if (ws) { const old = ws; ws = null; old.close(); }
  ready = false;
  model.retry();
  const s = new WebSocket(`${location.protocol === 'https:' ? 'wss' : 'ws'}://${location.host}/observe`);
  ws = s;
  s.onopen = () => s.send(JSON.stringify(model.hello()));
  s.onmessage = (e) => {
    if (ws !== s) return;
    let m: unknown;
    try { m = JSON.parse(String(e.data)); } catch { return; }
    model.receive(m);
    if (m && typeof m === 'object' && 'you' in m) ready = true;
    pump();
    render();
  };
  s.onclose = (e) => {
    if (ws !== s) return;
    ws = null; ready = false;
    model.retry();
    if (authClosed(e.code)) { authLost(); }
    replaced = e.code === 4409;
    if (!replaced) retryTimer = window.setTimeout(connect, model.full ? 15_000 : 2000);
    render();
  };
  s.onerror = () => s.close();
}
function pump() {
  if (!ready || !ws || ws.readyState !== WebSocket.OPEN) return;
  const m = model.next();
  if (m) { ws.send(JSON.stringify(m)); sentAt = Date.now(); }
}
setInterval(() => { if (ready && ws?.readyState === WebSocket.OPEN) ws.send('ping'); }, 25_000);
// a locked phone keeps a dead connection for a long time: start afresh when it is back
document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') connect(); });
window.addEventListener('online', connect);

// ── view ──
const LABEL: Record<ObsKind, string> = { good: 'Gelungen', improve: 'Ansprechen', note: 'Notiz', on: 'Hände drauf', off: 'Hände weg' };
const mmss = (ms: number) => { const s = Math.max(0, Math.floor(ms / 1000)); return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`; };
const button = (text: string, cls: string, fn: () => void) => { const b = h('button', { type: 'button', class: cls }, text); b.addEventListener('click', fn); return b; };
const notes = () => model.items.filter((i) => i.kind !== 'on' && i.kind !== 'off');

/** note the text field belongs to */
let selected: string | null = null;
let editTimer = 0;
const input = h('input', { type: 'text', maxlength: '200', autocomplete: 'off', enterkeyhint: 'done' }) as HTMLInputElement;
const flushEdit = () => { clearTimeout(editTimer); if (selected) model.edit(selected, input.value.trim()); pump(); };
input.addEventListener('input', () => { clearTimeout(editTimer); editTimer = window.setTimeout(() => { flushEdit(); render(); }, 700); });
input.addEventListener('blur', () => { flushEdit(); render(); });
input.addEventListener('keydown', (e) => { if (e.key === 'Enter') input.blur(); });
function select(id: string | null) {
  flushEdit();
  selected = id;
  input.value = model.items.find((i) => i.id === id)?.text ?? '';
}
function tap(kind: ObsKind) {
  const id = model.add(kind);
  if (!id) return;
  navigator.vibrate?.(30);
  if (kind !== 'on' && kind !== 'off') select(id);
  pump();
  render();
}

const list = h('ol');
const field = h('label', {}, h('span', {}, 'Stichwort (freiwillig)'), input);
const tapText = h('span');
const tapSub = h('small');
const tapBtn = h('button', { type: 'button', class: 'tap' }, tapText, tapSub);
tapBtn.addEventListener('click', () => tap(model.clock().on ? 'off' : 'on'));
const undoBtn = button('Letzten Tipp zurücknehmen', '', () => {
  const last = model.items.filter((i) => i.kind === 'on' || i.kind === 'off').pop();
  if (last) { model.remove(last.id); pump(); render(); }
});
const taps = [button(LABEL.good, 'good', () => tap('good')), button(LABEL.improve, 'improve', () => tap('improve'))];
const noteBtn = button('Notiz', '', () => { tap('note'); input.focus(); });
const privacy = h('p', { class: 'hint priv' }, 'Nur der Instruktor sieht deine Einträge.');
const stateHint = h('p', { class: 'hint state', role: 'status' });

const message = (title: string, text: string, ...more: Node[]) => main.replaceChildren(h('div', { class: 'card big' }, h('h1', {}, title), h('p', {}, text), ...more));
/** pages are only built anew when role or round change – never while someone types */
let pageKey = '';
function buildPage() {
  const you = model.you;
  const page = replaced ? 'tab' : model.full ? 'full' : !you?.role ? 'idle' : `${you.round}|${you.role}`;
  if (page === pageKey) return;
  pageKey = page;
  if (page === 'tab') { message('Schon geöffnet', 'Diese Seite ist in einem anderen Tab offen.', button('Hier weitermachen', '', () => { replaced = false; connect(); render(); })); return; }
  if (page === 'full') { message('Alle Plätze sind belegt.', 'Sobald jemand aufhört, geht es hier von selbst weiter.'); return; }
  if (!you?.role) { message('Gleich geht es los', 'Du bekommst deine Rolle automatisch, sobald das nächste Szenario vorbereitet wird. Lass die Seite offen.'); return; }
  selected = null;
  input.value = '';
  const r = roleInfo(you.role);
  const clock = you.role === 'clock';
  main.replaceChildren(
    h('section', { class: 'card' }, h('small', {}, 'Deine Rolle'), h('h1', {}, r.role), h('p', {}, r.task), h('ul', {}, ...r.look.map((l) => h('li', { style: 'display:list-item' }, l)))),
    stateHint,
    ...(clock ? [tapBtn, h('div', { class: 'pair small' }, undoBtn, noteBtn)] : [h('div', { class: 'pair' }, ...taps)]),
    field, list, h('p', { class: 'say' }, `Im Debriefing: ${r.say}`), privacy,
  );
}
let listKey = '';
function renderList() {
  const xs = notes().slice().reverse();
  const key = JSON.stringify([selected, xs, model.elapsed(0) === null]);
  if (key === listKey) return;
  listKey = key;
  list.replaceChildren(...xs.map((i: LocalItem) => {
    const at = model.elapsed(i.at);
    const pick = h('button', { type: 'button', class: `pick${i.id === selected ? ' sel' : ''}` },
      h('time', {}, at === null ? '' : mmss(at)), `${LABEL[i.kind]}${i.text ? `: ${i.text}` : ''}${i.sent ? '' : ' · wird gesendet'}`);
    pick.addEventListener('click', () => { select(i.id); render(); });
    const del = button('✕', 'del', () => { if (selected === i.id) { clearTimeout(editTimer); selected = null; input.value = ''; } model.remove(i.id); pump(); render(); });
    del.setAttribute('aria-label', 'Eintrag löschen');
    return h('li', {}, pick, del);
  }));
}
function render() {
  if (selected && !model.items.some((i) => i.id === selected)) { selected = null; input.value = ''; }
  buildPage();
  conn.textContent = ready ? (model.waiting ? 'wird gesendet …' : 'verbunden') : replaced || model.full ? '' : model.waiting ? `offline · ${model.waiting} warten` : 'verbindet …';
  const you = model.you;
  if (!you?.role) return;
  const run = you.state === 'run';
  stateHint.textContent = you.state === 'prep' ? 'Lies deine Aufgabe. Die Tasten sind frei, sobald das Szenario beginnt.'
    : run ? 'Szenario läuft.' : 'Szenario beendet. Du kannst deine Stichwörter noch ergänzen.';
  for (const b of [...taps, noteBtn, tapBtn]) b.disabled = !run;
  input.disabled = !selected;
  input.placeholder = selected ? 'zum gewählten Eintrag' : 'zuerst eine Taste antippen';
  const c = model.clock();
  undoBtn.disabled = !run || c.on === null;
  tapText.textContent = c.on === null ? 'Erste Kompression' : c.on ? 'Hände weg' : 'Hände drauf';
  tapBtn.classList.toggle('run', c.on === true);
  tapSub.textContent = !run ? '' : c.on === null ? 'antippen, sobald gedrückt wird' : c.on ? 'antippen bei jeder Unterbrechung' : `Pause ${mmss(Date.now() - (c.since ?? 0))}`;
  renderList();
}
setInterval(() => {
  if (sentAt && model.waiting && ready && Date.now() - sentAt > ACK_MS) { sentAt = Date.now(); connect(); }
  render();
}, 500);

keepScreenAwake();
connect();
render();
