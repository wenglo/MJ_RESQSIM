/** Foot of the exercise: „Merken“ on the left, what just happened (with a way back) in the middle, the way on at the right.
 *  A mark is set with one tap; its meaning can be added while it stands in the middle, or after the exercise. */
import { clock, hooks, refresh, refreshers, saveSession, store, tNow } from './app';
import { btn, h, setText } from './dom';
import { DRUGS, markerTone, MARKER_SUGGESTIONS, mmss, type MarkInfo } from './instructorModel';
import { toast } from './modal';
import type { Rec } from './recUi';
import type { Run } from './scenarioRun';
import { closeSheet, openSheet } from './sheet';

/** how long a message stays: with a way back long enough to notice the mistake */
const SAY_MS = 8000, UNDO_MS = 45_000, MARK_MS = 60_000;
/** the time automatic announces itself this early (s); a fresh message is read first */
const SOON_S = 30, FRESH_MS = 5000, LAST_S = 10;

export interface FootCtx { scen: Run; rec: Rec; /** seconds until the phase goes on by itself, and where to */ soon(): { left: number; name: string } | null }
/** a long pair of names may break after its slash, not inside a word */
const slash = (s: string) => h('span', {}, ...s.split('/').flatMap((x, i) => (i ? ['/', h('wbr'), x] : [x])));

export function initFoot(ctx: FootCtx) {
  const { scen, rec } = ctx;
  let msg: { text: string; undo?: () => void; at: number } | null = null;
  let mark: { key: string; at: number; until: number } | null = null;
  const strip = h('div', { class: 'strip', role: 'status', 'aria-live': 'polite' });
  const text = h('span');
  let shown = '';

  /** recording: the mark goes into the running recording once its meaning is known */
  function closeMark() {
    if (!mark) return;
    const e = store.get(mark.key);
    if (e) { const m = e.mark ?? {}; rec.mark([m.drug, m.note].filter(Boolean).join(', '), m.tone ?? '', mark.at); }
    mark = null;
  }
  const info = (): MarkInfo => (mark && store.get(mark.key)?.mark) || {};
  function classify(m: MarkInfo) {
    if (!mark) return;
    const before = info().drug;
    if (before && before !== m.drug) scen.dropDose(mark.key);
    store.classify(mark.key, m);
    mark.until = Date.now() + MARK_MS;
    saveSession();
    scen.marked();
    refresh();
  }
  function setMark() {
    closeMark();
    const at = tNow();
    mark = { key: store.mark(at), at, until: Date.now() + MARK_MS };
    msg = null;
    saveSession();
    refresh();
  }
  const stampOf = (at: number) => mmss(Math.max(0, clock.started ? clock.elapsed(at) : 0));
  const tone = (t: 'pos' | 'neg', label: string) => {
    const b = btn(label, 'pill', () => { const i = info(); classify({ ...i, tone: i.tone === t ? undefined : t }); });
    refreshers.push(() => { const on = info().tone === t; b.classList.toggle('on', on); b.setAttribute('aria-pressed', String(on)); });
    return b;
  };
  const good = tone('pos', 'Gut'), bad = tone('neg', 'Ansprechen');
  const drugB = btn('Gabe', 'pill', () => openSheet({
    id: 'drug', title: 'Was wurde gegeben?',
    body: () => [
      h('p', { class: 'q' }, `Gilt ab ${stampOf(mark?.at ?? tNow())}. Der Patient reagiert auf die Gabe wie im echten Verlauf.`),
      h('div', { class: 'grid2' }, ...DRUGS.map((d) => { const b = btn(slash(d), 'key', () => { classify({ ...info(), drug: d }); closeSheet(); }); b.setAttribute('aria-pressed', String(info().drug === d)); return b; })),
      ...(info().drug ? [btn('Keine Gabe', 'key', () => { classify({ ...info(), drug: undefined }); closeSheet(); })] : []),
    ],
  }), 'Medikament oder Sauerstoff gegeben');
  const noteB = btn('Text', 'pill', () => {
    const inp = h('input', { type: 'text', maxlength: '80', id: 'markText' });
    inp.value = info().note ?? '';
    const save = (v: string) => { const i = info(); classify({ ...i, note: v.trim() || undefined, tone: i.tone ?? (markerTone(v) || undefined) }); closeSheet(); };
    inp.addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); save(inp.value); } });
    openSheet({
      id: 'text', title: 'Notiz zur Marke',
      body: () => [
        h('label', { class: 'field' }, h('span', {}, 'Was ist Ihnen aufgefallen?'), inp),
        btn('Notiz speichern', 'key hot', () => save(inp.value)),
        ...MARKER_SUGGESTIONS.map((g) => h('section', { class: 'sugg' }, h('h3', {}, g.group), h('div', { class: 'grid2' }, ...g.items.map((it) => btn(it, 'key', () => save(it)))))),
      ],
    });
    inp.focus();
  }, 'Notiz zur Marke');
  const undoB = btn('Rückgängig', 'pill', () => { const u = msg?.undo; msg = null; u?.(); refresh(); });
  const holdB = btn('Anhalten', 'pill', () => scen.hold(true), 'Zeitautomatik anhalten');
  const goOnB = btn('Fortsetzen', 'pill', () => scen.hold(false), 'Zeitautomatik fortsetzen');
  const live = () => scen.stage() === 'run';

  refreshers.push(() => {
    const now = Date.now();
    if (mark && (now > mark.until || !store.get(mark.key))) closeMark();
    if (msg && now - msg.at > (msg.undo ? UNDO_MS : SAY_MS)) msg = null;
    const soon = live() ? ctx.soon() : null;
    const due = !!soon && soon.left <= SOON_S * 1000 && soon.left > 0 && !scen.run?.held;
    const fresh = !!msg && now - msg.at < FRESH_MS && !(due && soon!.left <= LAST_S * 1000);
    const [key, line, keys]: [string, string, HTMLElement[]] =
      mark ? ['mark', `${stampOf(mark.at)} gemerkt`, [good, bad, drugB, noteB]]
        : due && !fresh ? ['soon', `In ${mmss(soon.left + 999)} von selbst: ${soon.name}`, [holdB]]
          : msg ? [msg.undo ? 'undo' : 'msg', msg.text, msg.undo ? [undoB] : []]
            : live() && scen.run!.held ? ['held', 'Zeitautomatik angehalten', [goOnB]] : ['', '', []];
    setText(text, line);
    if (key !== shown) { shown = key; strip.dataset.show = key; strip.replaceChildren(...(key ? [text, ...keys] : [])); }
    const i = info();
    setText(drugB, i.drug ?? 'Gabe'); drugB.classList.toggle('on', !!i.drug);
    setText(noteB, i.note ?? 'Text'); noteB.classList.toggle('on', !!i.note);
  });
  hooks.say = (t, undo) => {
    // outside the exercise there is no foot to read it in
    if (!strip.isConnected) { toast(t); return; }
    msg = { text: t, at: Date.now(), ...(undo ? { undo } : {}) };
    // the way back matters more than classifying the mark before it (that can be done after the exercise)
    if (undo) closeMark();
    refresh();
  };
  const merk = btn('Merken', 'merk', setMark, 'Zeitpunkt merken, Bedeutung danach wählen');
  merk.id = 'markerBtn';
  return { strip, merk, flush: closeMark, clear() { closeMark(); msg = null; } };
}
export type Foot = ReturnType<typeof initFoot>;
