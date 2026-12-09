/**
 * Export (Review-Seite): Szene oder ganze Aufnahme als MP4 – Kachelbild aller gewählten Spuren oder eine einzelne Spur,
 * Ton aus einer Spur. Fortschritt über den Hub, fertige Dateien zum Herunterladen.
 * Dazu: Bibliothek (★, Beschreibung) – Bibliotheks-Aufnahmen werden nie automatisch gelöscht.
 */
import { api } from './hub';
import { btn, h } from './dom';
import type { Session } from './replay';
import { audioToggles } from './sound';

export interface ExportJob { id: string; rec: string; title: string; file: string; state: 'running' | 'done' | 'error'; progress: number; error: string }
interface ExportFile { file: string; size_mb: number; created: number }

export function buildExport(S: Session) {
  const what = h('select');
  const trackBox = h('div', { class: 'row tracks' });
  const audioBox = h('div');
  let audioOn: string | null = S.tracks.filter((t) => t.id === 'monitor' || t.audio_only).map((t) => t.id).join(',') || null;
  const renderAudio = () => audioBox.replaceChildren(audioToggles(
    S.tracks.map((t) => ({ id: t.id, name: t.name, mic: !!t.audio_only })), audioOn, (n) => { audioOn = n; renderAudio(); }));
  renderAudio();
  const go = btn('⤓ Als MP4 exportieren', () => void start(), 'btn primary');
  const msg = h('div');
  const jobsEl = h('div');
  const filesEl = h('div');
  const checks = S.tracks.filter((t) => !t.audio_only).map((t) => {
    const c = h('input', { type: 'checkbox', checked: true, value: t.id }) as HTMLInputElement;
    trackBox.append(h('label', { class: 'note' }, c, ` ${t.name}`));
    return c;
  });
  const fillScenes = () => {
    const cur = what.value;
    what.replaceChildren(h('option', { value: '' }, 'Gesamte Aufnahme'),
      ...S.scenes.map((sc, i) => h('option', { value: sc.id }, `Szene ${i + 1}: ${sc.title}`)));
    what.value = S.scenes.some((x) => x.id === cur) ? cur : '';
  };
  fillScenes();

  const el = h('div', {},
    h('h2', {}, 'Export'),
    h('label', { class: 'f' }, h('span', {}, 'Abschnitt'), what),
    h('div', { class: 'note' }, 'Bild (mehrere = Kachelbild):'), trackBox,
    h('div', { class: 'note' }, 'Ton (mehrere werden gemischt):'), audioBox,
    h('div', { class: 'row' }, go), msg, jobsEl, filesEl,
  );

  async function start() {
    const tracks = checks.filter((c) => c.checked).map((c) => c.value);
    if (!tracks.length) { msg.replaceChildren(h('div', { class: 'err' }, 'Mindestens eine Bildspur wählen.')); return; }
    go.disabled = true;
    try {
      await api(`/api/recordings/${S.id}/export`, 'POST', {
        scene: what.value || null, tracks, audio: audioOn ? audioOn.split(',') : [],
      });
      msg.replaceChildren(h('div', { class: 'note' }, 'Export läuft im Hintergrund – die Seite kann offen bleiben oder geschlossen werden.'));
      void refresh();
    } catch (e) { msg.replaceChildren(h('div', { class: 'err' }, (e as Error).message)); }
    go.disabled = false;
  }

  function renderJobs(jobs: ExportJob[]) {
    jobsEl.replaceChildren(...jobs.filter((j) => j.rec === S.id && j.state !== 'done').map((j) => h('div', { class: 'job' },
      h('div', { class: 'note' }, j.title),
      j.state === 'running'
        ? h('div', { class: 'row' }, h('div', { class: 'bar' }, (() => { const i = h('i'); i.style.width = `${Math.round(j.progress * 100)}%`; return i; })()),
          h('span', { class: 'note' }, `${Math.round(j.progress * 100)} %`),
          btn('Abbrechen', () => void api(`/api/exports/${j.id}/cancel`, 'POST'), 'btn small'))
        : h('div', { class: 'err' }, `Fehlgeschlagen: ${j.error}`))));
  }

  async function refresh() {
    try {
      const r = await api<{ files: ExportFile[]; jobs: ExportJob[] }>(`/api/recordings/${S.id}/exports`);
      renderJobs(r.jobs);
      filesEl.replaceChildren(...r.files.map((f) => h('div', { class: 'file' },
        h('a', { href: `/api/recordings/${S.id}/exports/${f.file}`, download: f.file, title: 'herunterladen' }, `⤓ ${f.file}`),
        h('span', { class: 'note' }, `${f.size_mb} MB`),
        btn('✕', () => { if (confirm('Exportierte Datei löschen?')) void api(`/api/recordings/${S.id}/exports/${f.file}`, 'DELETE').then(refresh); }, 'mini del', 'löschen'))));
    } catch { /* später erneut */ }
  }
  void refresh();

  let lastSig = '';
  return {
    el,
    /** Szenenliste geändert */
    scenesChanged: fillScenes,
    /** Vorauswahl einer Szene (⤓ an der Szene) */
    select(sceneId: string) { fillScenes(); what.value = sceneId; el.scrollIntoView({ behavior: 'smooth', block: 'nearest' }); },
    /** Exportstatus vom Hub */
    onJobs(jobs: ExportJob[] | undefined) {
      const mine = (jobs ?? []).filter((j) => j.rec === S.id);
      const sig = mine.map((j) => `${j.id}:${j.state}:${Math.round(j.progress * 20)}`).join();
      if (sig === lastSig) return;
      const finished = mine.some((j) => j.state !== 'running' && !lastSig.includes(`${j.id}:${j.state}`));
      lastSig = sig;
      renderJobs(mine);
      if (finished) void refresh();
    },
  };
}

/** ★ Bibliothek + Beschreibung */
export function buildLibrary(S: Session & { library?: boolean; description?: string }) {
  const star = btn('', () => void toggle(), 'btn star', 'In die Bibliothek (Vorzeige-Szenario, wird nie automatisch gelöscht)');
  const desc = h('textarea', { rows: '2', maxlength: '500', placeholder: 'Beschreibung, z. B. Lernziel, Besonderheiten …' }) as HTMLTextAreaElement;
  desc.value = S.description ?? '';
  const render = () => { star.textContent = S.library ? '★ In der Bibliothek' : '☆ Zur Bibliothek'; star.classList.toggle('on', !!S.library); };
  async function toggle() {
    S.library = !S.library;
    render();
    await api(`/api/recordings/${S.id}`, 'PATCH', { library: S.library }).catch((e) => alert(e.message));
  }
  desc.addEventListener('change', () => void api(`/api/recordings/${S.id}`, 'PATCH', { description: desc.value }));
  render();
  return { star, el: h('div', {}, h('h2', {}, 'Bibliothek'), h('div', { class: 'row' }, star), desc,
    h('div', { class: 'note' }, 'Bibliotheks-Aufnahmen bleiben dauerhaft (kein automatisches Löschen).')) };
}
