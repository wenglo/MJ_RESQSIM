/**
 * Aufnahme und Wiedergabe am Beamer aus der Instruktor-Ansicht (nur über den Hub – im reinen Vite-Betrieb ausgeblendet).
 *  - Fußleiste: Aufnahme-Anzeige; Antippen öffnet Start/Stopp und „mit dem Szenario aufnehmen“ (Standard: an).
 *  - Mit dem Szenario: Start beim Szenariostart, Stopp am Szenarioende – nur eine selbst gestartete Aufnahme wird beendet.
 *  - Marker des Instruktors gehen zusätzlich in die laufende Aufnahme (Zeitpunkt des Tippens in Gerätezeit).
 *  - Wiedergabe: Ausschnitt einer Aufnahme in der Publikumsansicht (/api/stage, mode „replay“); Pause, zurück, Kamera, live.
 */
import { api, connectHub, type HubState, type RecSummary, type ReplayState } from '@resqsim/web-shared/hub';
import { btn, h, setCls, setText } from './dom';
import { mmss } from './instructorModel';
import type { RecInfo } from './sceneModel';

export interface RecCtx {
  toast(msg: string): void;
  openModal(title: string, body: (Node | string)[], actions: [string, string, () => boolean | void][], cls?: string): HTMLElement;
  refresh(): void;
}
/** Aufnahme mit Spuren (GET /api/recordings/{id}) */
export interface RecSession extends RecInfo {
  tracks: { id: string; name: string; audio_only?: boolean; parts: { start_ms: number | null; duration_s: number | null }[] }[];
}

const AUTO_KEY = 'resqsim.instructor.autorec';
const OWN_KEY = 'resqsim.instructor.recOwn';
const ls = { get: (k: string) => { try { return localStorage.getItem(k); } catch { return null; } }, set: (k: string, v: string | null) => { try { if (v === null) localStorage.removeItem(k); else localStorage.setItem(k, v); } catch { /* privat */ } } };

export function initRec(ctx: RecCtx) {
  let hub = false;
  let hs: HubState | null = null;
  /** Hub-Uhr − eigene Uhr (ms) */
  let offset = 0;
  let auto = ls.get(AUTO_KEY) !== '0';
  /** mit dem Szenario selbst gestartete Aufnahme: nur diese endet mit dem Szenario */
  let own = ls.get(OWN_KEY);
  let busy = false;
  let lastStage = '';
  let listCache: { at: number; list: RecSummary[] } | null = null;
  const sessions = new Map<string, { state: string; s: RecSession }>();

  fetch('/api/info').then((r) => (r.ok ? r.json() : null)).then((d: unknown) => {
    if (!d) return;
    hub = true;
    document.body.classList.add('hub');
    connectHub((s) => { hs = s; if (typeof s.server_ms === 'number') offset = s.server_ms - Date.now(); ctx.refresh(); });
    ctx.refresh();
  }).catch(() => {});

  const rec = () => hs?.recording;
  const active = () => !!rec()?.active && rec()?.state === 'recording';
  const serverNow = () => Date.now() + offset;
  const fail = (what: string) => (e: unknown) => ctx.toast(`${what}: ${e instanceof Error ? e.message : String(e)}`);

  async function start(title: string, mine: boolean) {
    if (busy || active()) return;
    busy = true;
    try {
      const s = await api<{ id: string }>('/api/recording/start', 'POST', { title });
      own = mine ? s.id : null;
      ls.set(OWN_KEY, own);
      ctx.toast('Aufnahme läuft');
    } catch (e) { fail('Aufnahme nicht gestartet')(e); } finally { busy = false; ctx.refresh(); }
  }
  async function stop() {
    if (busy || !active()) return;
    busy = true;
    try {
      await api('/api/recording/stop', 'POST');
      own = null;
      ls.set(OWN_KEY, null);
      listCache = null;
      ctx.toast('Aufnahme beendet – wird fertiggestellt');
    } catch (e) { fail('Aufnahme nicht beendet')(e); } finally { busy = false; ctx.refresh(); }
  }

  // ── Fußleiste ──
  const recLbl = h('b', {}, 'aus');
  const recSub = h('small', {}, 'Aufnahme');
  const recDot = h('i', { class: 'recDot' });
  const recBtn = btn(h('span', { class: 'recIn' }, recDot, h('span', { class: 'recTx' }, recSub, recLbl)), 'recBox', () => openPanel(), 'Aufnahme: starten, beenden, mit dem Szenario');
  recBtn.id = 'recBtn';
  function openPanel() {
    const r = rec();
    const ready = Object.entries(hs?.streams ?? {}).filter(([, s]) => s.ready).map(([id]) => (id === 'monitor' ? 'Monitor' : hs?.cameras.find((c) => c.id === id)?.name ?? id));
    const sw = h('input', { type: 'checkbox' }) as HTMLInputElement;
    sw.checked = auto;
    sw.addEventListener('change', () => { auto = sw.checked; ls.set(AUTO_KEY, auto ? '1' : '0'); ctx.refresh(); });
    ctx.openModal('Aufnahme', [
      h('p', {}, active() ? `Läuft seit ${mmss(Math.max(0, serverNow() - (r?.started_ms ?? serverNow())))} · ${r?.title ?? ''}` : r?.state === 'finalizing' ? 'Die letzte Aufnahme wird fertiggestellt …' : 'Keine Aufnahme.'),
      h('p', { class: 'hint' }, ready.length ? `Live: ${ready.join(', ')}` : 'Keine Quelle live – Kamera, Mikrofon oder Monitor in der Zentrale verbinden.'),
      h('label', { class: 'mini recAuto' }, sw, h('span', {}, 'Mit dem Szenario aufnehmen (Start und Ende des Szenarios)')),
      h('p', { class: 'hint' }, 'Nur mit Einverständnis der Teilnehmenden aufnehmen. Aufnahmen bleiben auf dem Laptop (Löschfrist in der Zentrale).'),
    ], [['Schließen', '', () => {}], active()
      ? ['Aufnahme beenden', 'primary', () => { void stop(); }]
      : ['Aufnahme starten', 'primary', () => { void start('', false); }]], 'recPanel');
  }
  function refreshFoot() {
    const r = rec();
    const on = active();
    setText(recSub, on ? 'Aufnahme läuft' : auto ? 'Aufnahme · mit Szenario' : 'Aufnahme');
    setText(recLbl, on ? mmss(Math.max(0, serverNow() - (r?.started_ms ?? serverNow()))) : r?.state === 'finalizing' ? 'wird fertig …' : 'aus');
    setCls(recBtn, `recBox${on ? ' on' : ''}`);
  }

  return {
    foot: recBtn,
    get hub() { return hub; },
    get state() { return hs; },
    serverNow,
    active,
    /** jede Aktualisierung: Fußleiste; Szenariostart/-ende → Aufnahme mit dem Szenario */
    follow(stage: string, title: string) {
      if (!hub) return;
      refreshFoot();
      if (stage === lastStage) return;
      const was = lastStage;
      lastStage = stage;
      if (!was) return; // erster Aufruf nach dem Laden: kein Wechsel
      if (stage === 'run' && was !== 'run' && auto && !active() && hs) void start(title, true);
      if (was === 'run' && stage !== 'run' && own && rec()?.id === own) void stop();
    },
    /** Marker in die laufende Aufnahme (Gerätezeit des Tippens) */
    mark(label: string, tone: '' | 'pos' | 'neg', devT: number) {
      if (!hub || !active()) return;
      api('/api/recording/marker', 'POST', { label: label || 'Zeitmarke', level: tone === 'pos' ? 'good' : tone === 'neg' ? 'improve' : 'info', dev_t: devT }).catch(() => {});
    },
    /** Aufnahmeliste (höchstens alle 4 s neu) */
    async list(force = false): Promise<RecSummary[]> {
      if (!hub) return [];
      if (!force && listCache && Date.now() - listCache.at < 4000) return listCache.list;
      const list = (await api<{ items: RecSummary[] }>('/api/recordings')).items;
      listCache = { at: Date.now(), list };
      return list;
    },
    /** eine Aufnahme mit Uhrzuordnung, Spuren und Szenen (neu geladen, wenn sich ihr Zustand ändert) */
    async session(id: string, state: string, force = false): Promise<RecSession> {
      const c = sessions.get(id);
      if (c && c.state === state && !force) return c.s;
      const s = await api<RecSession>(`/api/recordings/${encodeURIComponent(id)}`);
      sessions.set(id, { state, s });
      return s;
    },
    // ── Wiedergabe am Beamer ──
    replay(): ReplayState | null { return hs?.stage.mode === 'replay' ? hs.stage.replay ?? null : null; },
    /** aktuelle Position (s) einer Wiedergabe */
    pos(r: ReplayState) {
      let g = r.g0 + (r.playing ? ((serverNow() - r.wall) / 1000) * r.rate : 0);
      if (r.end !== null && g >= r.end) g = r.end;
      return Math.max(0, g);
    },
    async play(p: { rec: string; title: string; start: number; end: number; scene?: string | null; focus?: string | null; audio?: string | null; g0?: number; playing?: boolean }) {
      const cur = this.replay();
      const replay = {
        rec: p.rec, scene: p.scene ?? null, title: p.title, g0: p.g0 ?? p.start, wall: 0, playing: p.playing ?? true, rate: 1, start: p.start, end: p.end,
        focus: p.focus !== undefined ? p.focus : cur?.rec === p.rec ? cur.focus : null,
        audio: p.audio !== undefined ? p.audio : cur?.rec === p.rec ? cur.audio : null,
      };
      try { await api('/api/stage', 'POST', { mode: 'replay', replay }); } catch (e) { fail('Wiedergabe nicht gestartet')(e); }
    },
    async live() { try { await api('/api/stage', 'POST', { mode: 'live', replay: null }); } catch (e) { fail('Zurück zum Live-Bild')(e); } },
    /** Wiedergabe ändern (Pause, Position, Kamera) – übrige Angaben bleiben */
    async patch(ch: Partial<Pick<ReplayState, 'g0' | 'playing' | 'focus' | 'audio'>>) {
      const r = this.replay();
      if (!r) return;
      try { await api('/api/stage', 'POST', { mode: 'replay', replay: { ...r, g0: this.pos(r), ...ch } }); } catch (e) { fail('Wiedergabe')(e); }
    },
    /** Publikumsansicht offen? */
    audience: () => (hs?.presence?.audience ?? 0) > 0,
  };
}
export type Rec = ReturnType<typeof initRec>;
