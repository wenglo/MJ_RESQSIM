/**
 * Debriefing · Video: Zeitleiste des Durchlaufs mit Markern (Symbol je wichtiger Geräteaktion, Blitz = Schock;
 * Marker des Instruktors; Phasen) und Szenen, Wiedergabe am Beamer, Szenenliste mit Vorschlägen aus dem Verlauf.
 *  - Vorschläge mit Bewertung sind vorgewählt; ✕ verwirft, ＋ übernimmt ein Angebot (Schocks). Die Wahl gilt je Durchlauf.
 *  - Ist die Aufnahme fertig, werden die gewählten Szenen in ihr gespeichert (Export und Bibliothek in der Zentrale);
 *    verworfene werden dort wieder entfernt.
 *  - Ohne Aufnahme bleiben Zeitleiste und Szenen als Gesprächshilfe – nur ohne Abspielen.
 * Feste Höhen: Wiedergabeleiste und Zeitleiste verschieben beim Antippen nichts.
 */
import { api } from '@resqsim/web-shared/hub';
import { btn, h, icon, setCls, setText } from './dom';
import type { DebriefData } from './debriefModel';
import { mmss } from './instructorModel';
import type { Rec, RecSession } from './recUi';
import { devToRec, lanes, recFor, sceneSuggestions, videoMarks, type SceneSug } from './sceneModel';

export interface VideoCtx {
  rec: Rec;
  /** Wahl je Szene: '+' übernommen, '-' verworfen (in den Debriefing-Notizen) */
  choice(key: string): '+' | '-' | '';
  setChoice(key: string, v: '+' | '-' | ''): void;
}
/** Vorlauf/Nachlauf beim Antippen eines Markers (s) */
const AROUND = { before: 10, after: 10 };

export function initVideo(ctx: VideoCtx) {
  const { rec } = ctx;
  const status = h('small', {}, '');
  const head = h('div', { class: 'secHead vHead' }, h('b', {}, 'Video'), status);
  const strip = h('div', { class: 'vStrip', role: 'group', 'aria-label': 'Zeitleiste des Durchlaufs' });
  // ── Wiedergabeleiste (immer da, feste Höhe) ──
  const playIco = icon('play');
  const playBtn = btn(playIco, 'vBtn', () => { const r = rec.replay(); if (r) void rec.patch(r.playing && rec.pos(r) < (r.end ?? Infinity) ? { playing: false } : { playing: true, ...(r.end !== null && rec.pos(r) >= r.end ? { g0: r.start ?? 0 } : {}) }); }, 'Pause/Weiter');
  const backBtn = btn(icon('back'), 'vBtn', () => { const r = rec.replay(); if (r) void rec.patch({ g0: Math.max(r.start ?? 0, rec.pos(r) - 10) }); }, '10 s zurück');
  const liveBtn = btn(h('span', {}, icon('stop'), h('span', {}, 'Live')), 'vBtn live', () => void rec.live(), 'Beamer wieder live');
  const pTitle = h('b', {}, '');
  const pTime = h('small', {}, '');
  const pFill = h('i');
  const pBar = h('div', { class: 'vProg' }, pFill);
  const cams = h('div', { class: 'vCams', role: 'group', 'aria-label': 'Kamera am Beamer' });
  const player = h('div', { class: 'vPlayer' }, playBtn, backBtn, h('div', { class: 'vNow' }, h('div', { class: 'vNowT' }, pTitle, pTime), pBar), liveBtn);
  const list = h('ol', { class: 'vScenes' });
  const el = h('div', { class: 'vBox' }, head, strip, player, cams, list);

  let d: DebriefData | null = null;
  let sugs: SceneSug[] = [];
  let S: RecSession | null = null;
  let recState = '';
  let renderKey = '';
  let lookKey = '';
  let looking = false;
  let synced = '';

  const chosen = (s: SceneSug) => { const c = ctx.choice(s.key); return c === '+' || (s.pick && c !== '-'); };
  const playable = () => !!S && recState === 'ready';
  const hubScene = (key: string) => S?.scenes?.find((x) => x.key === key) ?? null;
  const span = () => { const a = d!.startedAt; const b = Math.max(a + 1000, d!.endedAt ?? Math.max(a, ...d!.vitals.map((v) => v.t), ...d!.events.map((e) => e.at))); return { a, b }; };
  const audioOf = (s: RecSession) => { const mics = s.tracks.filter((t) => t.audio_only).map((t) => t.id); return mics.length ? mics.join(',') : s.tracks.some((t) => t.id === 'monitor') ? 'monitor' : null; };

  function play(title: string, fromDev: number, toDev: number, scene: string | null = null) {
    if (!S || !playable()) return;
    const start = Math.max(0, devToRec(S, fromDev));
    const end = Math.max(start + 1, devToRec(S, toDev));
    const cur = rec.replay();
    void rec.play({ rec: S.id, title, start, end, scene, ...(cur?.rec === S.id ? {} : { focus: null, audio: audioOf(S) }) });
  }
  const playAt = (title: string, at: number) => play(title, at - AROUND.before * 1000, at + AROUND.after * 1000);

  /** Aufnahme zum Durchlauf suchen und laden (asynchron; höchstens eine Suche gleichzeitig) */
  async function look(force = false) {
    if (!d || !rec.hub || looking) return;
    looking = true;
    try {
      const { a, b } = span();
      const r = recFor(await rec.list(force), a, d.endedAt ?? rec.serverNow(), rec.serverNow());
      if (!r || (r.stopped_ms === null && r.started_ms > b)) { S = null; recState = ''; }
      else { S = await rec.session(r.id, r.state, force); recState = r.state; }
    } catch { /* Hub kurz weg: beim nächsten Mal */ } finally { looking = false; renderKey = ''; }
    await sync();
  }
  /** gewählte Szenen in der fertigen Aufnahme speichern, verworfene dort entfernen (Schlüssel: kein Doppeltes) */
  async function sync() {
    if (!S || recState !== 'ready' || !d) return;
    const want = sugs.filter(chosen);
    const sig = `${S.id}|${want.map((s) => `${s.key}@${s.from}-${s.to}`).join(',')}|${sugs.filter((s) => !chosen(s)).map((s) => s.key).join(',')}`;
    if (sig === synced) return;
    synced = sig;
    try {
      for (const s of want) {
        const old = hubScene(s.key);
        const a = Math.round(Math.max(0, devToRec(S, s.from)) * 100) / 100;
        if (old && Math.abs(old.start_s - a) < 0.5 && old.title === s.title) continue;
        await api(`/api/recordings/${encodeURIComponent(S.id)}/scenes`, 'POST', { title: s.title, dev_start: s.from, dev_end: s.to, key: s.key, tone: s.tone });
      }
      for (const s of sugs.filter((x) => !chosen(x))) {
        const old = hubScene(s.key);
        if (old) await api(`/api/recordings/${encodeURIComponent(S.id)}/scenes/${encodeURIComponent(old.id)}`, 'DELETE');
      }
      S = await rec.session(S.id, recState, true);
    } catch { synced = ''; }
    renderKey = '';
  }

  function render() {
    if (!d) { strip.replaceChildren(); list.replaceChildren(); return; }
    const { a, b } = span();
    const x = (t: number) => `${(Math.min(1, Math.max(0, (t - a) / (b - a))) * 100).toFixed(2)}%`;
    // Zeitleiste: Szenen als Bänder, darüber die Marker
    const on = sugs.filter(chosen).sort((p, q) => p.from - q.from);
    const lane = lanes(on);
    const bands = on.map((s, i) => {
      const band = btn('', `vBand ${s.tone}`, () => play(s.title, s.from, s.to, hubScene(s.key)?.id ?? null), `${s.title} · ${mmss(Math.max(0, s.from - a))}–${mmss(Math.max(0, s.to - a))}`);
      band.style.left = x(s.from);
      band.style.top = `${lane[i] * 4}px`;
      band.style.width = `max(6px, calc(${x(s.to)} - ${x(s.from)}))`;
      band.disabled = !playable();
      return band;
    });
    const marks = videoMarks(d).map((m) => {
      const b2 = btn(icon(m.icon), `vMark ${m.kind} ${m.icon}`, () => playAt(m.text, m.at), `${mmss(Math.max(0, m.at - a))} · ${m.text}`);
      b2.style.left = x(m.at);
      b2.disabled = !playable();
      return b2;
    });
    strip.replaceChildren(h('div', { class: 'vTrack' }, ...bands), ...marks, h('small', { class: 'vT0' }, '0:00'), h('small', { class: 'vT1' }, mmss(b - a)));
    // Kamerawahl (fest je Aufnahme)
    const tracks = S?.tracks.filter((t) => !t.audio_only) ?? [];
    cams.replaceChildren(...(tracks.length > 1 ? [h('small', {}, 'Beamer:'), btn('Alle', 'chip vCam', () => void rec.patch({ focus: null })), ...tracks.map((t) => {
      const c = btn(t.name, 'chip vCam', () => void rec.patch({ focus: t.id }));
      c.dataset.id = t.id;
      return c;
    })] : []));
    // Szenenliste
    list.replaceChildren(...(sugs.length ? sugs.map((s) => {
      const on = chosen(s);
      const pl = btn(icon('play'), 'vBtn sm', () => play(s.title, s.from, s.to, hubScene(s.key)?.id ?? null), 'Am Beamer abspielen');
      pl.disabled = !playable();
      const tog = btn(icon(on ? 'close' : 'plus'), 'vBtn sm ghost', () => { ctx.setChoice(s.key, on ? (s.pick ? '-' : '') : (s.pick ? '' : '+')); renderKey = ''; refresh(d); }, on ? 'Szene verwerfen' : 'Als Szene übernehmen');
      return h('li', { class: `${s.tone}${on ? '' : ' off'}` }, h('i', { class: 'tone' }),
        h('div', { class: 'vsT' }, h('b', {}, s.title), h('small', {}, `${mmss(Math.max(0, s.from - a))}–${mmss(Math.max(0, s.to - a))} · ${s.why}${on && hubScene(s.key) ? ' · gespeichert' : ''}`)), pl, tog);
    }) : [h('li', { class: 'dbEmpty' }, 'Keine Szenen – Marker „Gut gemacht“ / „Nachbesprechen“ während des Szenarios ergeben hier Szenen, ebenso offene Maßnahmen.')]));
  }

  function refreshPlayer() {
    const r = rec.replay();
    const mine = !!(r && S && r.rec === S.id);
    if (r) {
      const g = rec.pos(r);
      const s0 = r.start ?? 0, s1 = r.end ?? g;
      setText(pTitle, `Am Beamer: ${r.title || 'Wiederholung'}`);
      setText(pTime, `${mmss((g - s0) * 1000)} / ${mmss((s1 - s0) * 1000)}`);
      pFill.style.width = `${s1 > s0 ? Math.min(100, ((g - s0) / (s1 - s0)) * 100) : 0}%`;
      playIco.set(r.playing && g < s1 ? 'pause' : 'play');
    } else {
      setText(pTitle, playable() ? (rec.audience() ? 'Beamer: live' : 'Beamer: Publikumsansicht nicht geöffnet') : '');
      setText(pTime, playable() ? 'Szene oder Marker antippen' : '');
      pFill.style.width = '0%';
      playIco.set('play');
    }
    playBtn.disabled = backBtn.disabled = liveBtn.disabled = !r;
    setCls(player, `vPlayer${r ? ' on' : ''}${playable() ? '' : ' off'}`);
    for (const c of Array.from(cams.querySelectorAll<HTMLElement>('.vCam'))) c.classList.toggle('on', mine && (r!.focus ?? null) === (c.dataset.id ?? null));
  }

  function refresh(data: DebriefData | null) {
    d = data;
    if (!d) { S = null; recState = ''; sugs = []; render(); setText(status, ''); refreshPlayer(); return; }
    sugs = sceneSuggestions(d);
    // Aufnahme suchen: beim neuen Durchlauf sofort, sonst alle paar Sekunden, solange sie läuft oder fertig wird
    const lk = `${d.scId}|${d.startedAt}|${d.endedAt}`;
    if (rec.hub && (lk !== lookKey || recState !== 'ready')) { const force = lk !== lookKey; lookKey = lk; void look(force); }
    else void sync();
    setText(status, !rec.hub ? 'nur über den Hub' : !S ? (rec.active() ? 'Aufnahme läuft' : 'keine Aufnahme zu diesem Durchlauf') : recState === 'ready' ? `Aufnahme: ${S.title}` : recState === 'recording' ? 'Aufnahme läuft – abspielbar nach dem Ende' : 'Aufnahme wird fertiggestellt …');
    const k = `${lk}|${sugs.map((s) => `${s.key}${ctx.choice(s.key)}${s.from}-${s.to}`).join(',')}|${videoMarks(d).length}|${S?.id}|${recState}|${S?.scenes?.length}`;
    if (k !== renderKey) { renderKey = k; render(); }
    refreshPlayer();
  }

  return { el, refresh, playAt, reset() { d = null; S = null; recState = ''; lookKey = ''; renderKey = ''; synced = ''; render(); } };
}
