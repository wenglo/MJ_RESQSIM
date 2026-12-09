/**
 * Aufnahme & Marker in der Debriefer-Ansicht:
 * Start/Stopp (alle Quellen mit Bild), Live-Marker per Knopf oder Taste, Liste der Aufnahmen → Review-Seite.
 * Tasten (wenn kein Eingabefeld aktiv): M = Marker, G = Gut, V = Verbessern, F = Frage.
 */
import { api, RecordingState } from './hub';
import { btn, h } from './dom';

export interface MarkerInfo { id: string; t: number; label: string; kind: 'manual' | 'device'; level: string }
interface RecSummary {
  id: string; title: string; started_ms: number; stopped_ms: number | null; state: string; duration_s: number; tracks: string[];
  markers: number; scenes: number; library: boolean; description: string; expires_ms: number | null; size_mb?: number;
}

export const MARKER_TYPES: Record<string, { label: string; icon: string; key?: string }> = {
  info: { label: 'Marker', icon: '◆', key: 'm' },
  good: { label: 'Gut', icon: '👍', key: 'g' },
  improve: { label: 'Verbessern', icon: '⚠', key: 'v' },
  question: { label: 'Frage', icon: '?', key: 'f' },
};

export const fmtDur = (s: number) => {
  const neg = s < 0;
  s = Math.abs(Math.floor(s));
  const hh = Math.floor(s / 3600), mm = Math.floor((s % 3600) / 60), ss = s % 60;
  return (neg ? '−' : '') + (hh ? `${hh}:${String(mm).padStart(2, '0')}` : String(mm)) + ':' + String(ss).padStart(2, '0');
};

export function buildRecording(recPill: HTMLElement) {
  const el = h('section', { class: 'rec' }, h('h2', {}, 'Aufnahme'));
  const title = h('input', { placeholder: 'Titel, z. B. „VF-Reanimation Gruppe A“', maxlength: '80' }) as HTMLInputElement;
  const startBtn = btn('● Aufnahme starten', () => void start(), 'btn rec-start');
  const stopBtn = btn('■ Stoppen', () => void stop(), 'btn rec-stop');
  const timer = h('span', { class: 'rec-timer' });
  const tracks = h('div', { class: 'note' });
  const msg = h('div');
  const markerRow = h('div', { class: 'row markers-btns' });
  const freeText = h('input', { placeholder: 'Marker mit Text … (Enter)', maxlength: '120' }) as HTMLInputElement;
  const live = h('div', { class: 'mlist' });
  const listEl = h('div');
  const disk = h('span', { class: 'note' });
  let onlyLib = false;
  const fAll = btn('Alle', () => { onlyLib = false; void refreshList(); });
  const fLib = btn('★ Bibliothek', () => { onlyLib = true; void refreshList(); });
  const retention = h('input', { type: 'number', min: '0', max: '3650', class: 'days' }) as HTMLInputElement;
  const retentionMsg = h('div');
  retention.addEventListener('change', async () => {
    try {
      const r = await api<{ retention_days: number; removed: string[] }>('/api/settings', 'PATCH', { retention_days: Number(retention.value) });
      retentionMsg.replaceChildren(r.removed.length ? h('div', { class: 'ok' }, `Gelöscht: ${r.removed.join(', ')}`) : '');
      void refreshList();
    } catch (e) { retentionMsg.replaceChildren(h('div', { class: 'err' }, (e as Error).message)); }
  });

  for (const [level, m] of Object.entries(MARKER_TYPES)) {
    markerRow.append(btn(`${m.icon} ${m.label}`, () => void mark(level), `btn mk mk-${level}`, `Taste ${m.key?.toUpperCase()}`));
  }
  freeText.addEventListener('keydown', (e) => {
    if (e.key === 'Enter' && freeText.value.trim()) { void mark('info', freeText.value.trim()); freeText.value = ''; }
  });
  const liveBox = h('div', { hidden: true }, markerRow, h('div', { class: 'row' }, freeText), live);
  el.append(
    h('div', { class: 'row' }, title),
    h('div', { class: 'row' }, startBtn, stopBtn, timer),
    tracks, msg, liveBox,
    h('h2', { class: 'sub' }, 'Aufnahmen', h('span', { class: 'sp' }), disk),
    h('div', { class: 'row' }, h('div', { class: 'seg' }, fAll, fLib)),
    listEl,
    h('label', { class: 'note retention' }, 'Automatisch löschen nach ', retention, ' Tagen (0 = nie) · ★ Bibliothek ausgenommen'),
    retentionMsg,
  );

  let rec: RecordingState = { active: false };
  let markers: MarkerInfo[] = [];
  let poll: ReturnType<typeof setInterval> | undefined;

  const show = (t: string, kind = 'note') => msg.replaceChildren(t ? h('div', { class: kind }, t) : '');

  async function start() {
    startBtn.disabled = true;
    try {
      await api('/api/recording/start', 'POST', { title: title.value });
      show('');
    } catch (e) { show((e as Error).message, 'err'); }
    startBtn.disabled = false;
  }
  async function stop() {
    if (!confirm('Aufnahme stoppen?')) return;
    try { await api('/api/recording/stop', 'POST'); title.value = ''; } catch (e) { show((e as Error).message, 'err'); }
  }
  async function mark(level: string, label?: string) {
    if (!rec.active) return;
    try {
      const m = await api<MarkerInfo>('/api/recording/marker', 'POST', { level, label: label ?? MARKER_TYPES[level]?.label ?? 'Marker' });
      markers.push(m);
      renderMarkers();
      recPill.classList.remove('flash'); void recPill.offsetWidth; recPill.classList.add('flash');
    } catch (e) { show((e as Error).message, 'err'); }
  }

  document.addEventListener('keydown', (e) => {
    const tag = (e.target as HTMLElement).tagName;
    if (!rec.active || e.ctrlKey || e.metaKey || e.altKey || tag === 'INPUT' || tag === 'SELECT' || tag === 'TEXTAREA') return;
    const lvl = Object.entries(MARKER_TYPES).find(([, m]) => m.key === e.key.toLowerCase())?.[0];
    if (lvl) { e.preventDefault(); void mark(lvl); }
  });

  function renderMarkers() {
    const t0 = rec.started_ms ?? 0;
    live.replaceChildren(...markers.slice().reverse().slice(0, 30).map((m) =>
      h('div', { class: `m m-${m.level} ${m.kind}` }, h('time', {}, fmtDur((m.t - t0) / 1000)),
        m.kind === 'device' ? '⚡ ' : `${MARKER_TYPES[m.level]?.icon ?? '◆'} `, m.label)));
  }

  async function refreshLive() {
    try {
      const r = await api<{ markers: MarkerInfo[] }>('/api/recording');
      markers = r.markers;
      renderMarkers();
    } catch { /* nächster Versuch */ }
  }

  async function refreshList() {
    try {
      const r = await api<{ items: RecSummary[]; disk: { free_gb: number }; retention_days: number }>('/api/recordings');
      disk.textContent = `${r.disk.free_gb} GB frei`;
      if (document.activeElement !== retention) retention.value = String(r.retention_days);
      fAll.classList.toggle('on', !onlyLib);
      fLib.classList.toggle('on', onlyLib);
      const items = r.items.filter((x) => !onlyLib || x.library);
      listEl.replaceChildren(...(items.length ? items.map(item)
        : [h('div', { class: 'note' }, onlyLib ? 'Noch nichts in der Bibliothek – in der Aufnahme „☆ Zur Bibliothek“ wählen.' : 'Noch keine Aufnahmen.')]));
    } catch { /* ignorieren */ }
  }

  function item(r: RecSummary) {
    const date = new Date(r.started_ms).toLocaleString('de-AT', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' });
    const state = r.state === 'recording' ? '● läuft' : r.state === 'finalizing' ? 'wird fertiggestellt …'
      : `${fmtDur(r.duration_s)} · ${r.scenes ? `${r.scenes} Szene${r.scenes === 1 ? '' : 'n'} · ` : ''}${r.markers} Marker${r.size_mb ? ` · ${r.size_mb >= 1000 ? `${(r.size_mb / 1000).toFixed(1)} GB` : `${Math.round(r.size_mb)} MB`}` : ''}`;
    const daysLeft = r.expires_ms ? Math.ceil((r.expires_ms - Date.now()) / 86400_000) : null;
    const expiry = daysLeft !== null && daysLeft <= 7
      ? h('small', { class: 'expiry' }, ` · wird ${daysLeft <= 0 ? 'heute' : daysLeft === 1 ? 'morgen' : `in ${daysLeft} Tagen`} gelöscht`) : null;
    const star = btn(r.library ? '★' : '☆', () => void api(`/api/recordings/${r.id}`, 'PATCH', { library: !r.library }).then(refreshList),
      `btn small star${r.library ? ' on' : ''}`, r.library ? 'aus der Bibliothek nehmen' : 'in die Bibliothek (wird nie automatisch gelöscht)');
    const open = h('a', { class: 'btn small', href: `/review.html?id=${encodeURIComponent(r.id)}`, target: '_blank', rel: 'noopener' }, 'Ansehen');
    if (r.state !== 'ready') open.setAttribute('aria-disabled', 'true');
    return h('div', { class: 'cam' }, h('span', {}, '🎬'),
      h('div', { class: 'meta', title: r.description || '' }, h('b', {}, r.title), h('small', {}, `${date} · ${state} · ${r.tracks.join(', ')}`), expiry),
      h('div', { class: 'acts' }, star, open,
        btn('✕', () => {
          if (confirm(`Aufnahme „${r.title}“ endgültig löschen?`)) void api(`/api/recordings/${r.id}`, 'DELETE').then(refreshList).catch((e) => alert(e.message));
        }, 'btn small danger', 'löschen')));
  }

  setInterval(() => {
    if (rec.active && rec.started_ms) {
      const d = fmtDur((Date.now() - rec.started_ms) / 1000);
      timer.textContent = d;
      recPill.textContent = `● REC ${d}`;
    }
  }, 500);

  let lastState = '';
  void refreshList();
  return {
    el,
    update(r: RecordingState | undefined) {
      rec = r ?? { active: false };
      startBtn.hidden = rec.active || rec.state === 'finalizing';
      stopBtn.hidden = !rec.active;
      liveBox.hidden = !rec.active;
      recPill.hidden = !rec.active;
      if (!rec.active) timer.textContent = rec.state === 'finalizing' ? 'wird fertiggestellt …' : '';
      tracks.textContent = rec.tracks?.length
        ? rec.tracks.map((t) => `${t.ok ? '●' : '○'} ${t.name}${t.parts > 1 ? ` (${t.parts} Teile)` : ''}`).join('  ')
        : '';
      if (rec.active && document.activeElement !== title && rec.title) title.value = rec.title;
      if (rec.active && !poll) { void refreshLive(); poll = setInterval(refreshLive, 1500); }
      if (!rec.active && poll) { clearInterval(poll); poll = undefined; markers = []; renderMarkers(); }
      const st = `${rec.active}|${rec.state}|${rec.id}`;
      if (st !== lastState) { lastState = st; void refreshList(); }
    },
  };
}
