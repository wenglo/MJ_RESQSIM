/**
 * Zentrale · „Mikrofone“: Funkempfänger und USB-Mikrofone am Laptop (Windows-Aufnahmegeräte), eine Zeile je Mikrofon.
 * Jedes Mikrofon ist eine eigene Tonquelle: live hörbar, eigene Spur in der Aufnahme, im Export mischbar.
 * Zwei Sender an einem Stereo-Empfänger: zweimal anlegen, einmal „links“, einmal „rechts“.
 * Live-Pegel je Mikrofon (stumm abgespielt): „Bitte einmal reinsprechen“ – schlägt der Balken aus, stimmt die Zuordnung.
 */
import { btn, h } from '@resqsim/web-shared/dom';
import { api, CameraInfo, HubState } from '@resqsim/web-shared/hub';
import { LevelMeter } from '@resqsim/web-shared/sound';
import { play, Player } from '@resqsim/web-shared/stream';
import { askText, confirmDo, modal, toast } from './ui';

interface AudioDevice { name: string; device: string; used_by: string }
const MAX = 4;
const CH: Record<string, string> = { '': 'beide Kanäle', left: 'nur links', right: 'nur rechts' };

export function buildMics() {
  const count = h('span', { class: 'count' });
  const addBtn = btn('＋ Mikrofon', () => openForm(), 'btn small', 'Mikrofon hinzufügen');
  const list = h('div', { class: 'list' });
  const el = h('section', { id: 'mikrofone' }, h('h2', {}, h('span', {}, 'Mikrofone'), count, h('span', { class: 'sp' }), addBtn), list);

  function openForm() {
    const fDev = h('select') as HTMLSelectElement;
    const fName = h('input', { placeholder: 'z. B. Teamleiter, Funk 1' }) as HTMLInputElement;
    let channel: '' | 'left' | 'right' = '';
    const chSeg = h('div', { class: 'seg' });
    const setCh = (c: typeof channel) => {
      channel = c;
      for (const b of Array.from(chSeg.children)) b.classList.toggle('on', (b as HTMLElement).dataset.c === c);
    };
    for (const [c, label] of [['', 'Beide'], ['left', 'Links'], ['right', 'Rechts']] as const) {
      const b = btn(label, () => setCh(c));
      b.dataset.c = c;
      chSeg.append(b);
    }
    setCh('');
    const msg = h('div', { class: 'msg' });
    const field = (label: string, inp: HTMLElement) => h('label', { class: 'field' }, h('span', {}, label), inp);

    async function loadDevices() {
      fDev.replaceChildren(h('option', { value: '' }, 'suche …'));
      try {
        const devs = await api<AudioDevice[]>('/api/audio-devices');
        fDev.replaceChildren(...(devs.length
          ? devs.map((d) => h('option', { value: d.device }, `${d.name}${d.used_by ? ` (schon: ${d.used_by})` : ''}`))
          : [h('option', { value: '' }, 'kein Aufnahmegerät gefunden')]));
        // Funkempfänger/USB bevorzugt vor dem eingebauten Mikrofon
        const pick = devs.find((d) => !d.used_by && !/array|intern|built-?in|realtek/i.test(d.name)) ?? devs.find((d) => !d.used_by);
        if (pick) fDev.value = pick.device;
        msg.replaceChildren(devs.length ? '' : h('div', { class: 'err' }, 'Empfänger angesteckt? Danach „Neu suchen“.'));
      } catch (e) { msg.replaceChildren(h('div', { class: 'err' }, (e as Error).message)); }
    }

    async function save() {
      if (!fDev.value) { msg.replaceChildren(h('div', { class: 'err' }, 'Bitte ein Gerät wählen.')); return false; }
      try {
        await api('/api/cameras', 'POST', { kind: 'mic', device: fDev.value, channel, name: fName.value.trim() });
        toast('Mikrofon gespeichert');
        return true;
      } catch (e) { msg.replaceChildren(h('div', { class: 'err' }, (e as Error).message)); return false; }
    }

    modal('Mikrofon hinzufügen', [
      h('div', { class: 'pairWide' }, field('Gerät', fDev), btn('↻ Neu suchen', () => void loadDevices(), 'btn small')),
      field('Name', fName),
      h('div', { class: 'field' }, h('span', {}, 'Kanal'), chSeg),
      h('p', { class: 'note' }, '„Beide“ für ein Mikrofon. Liefert ein Empfänger zwei Sender als Stereo, das Gerät zweimal anlegen – „Links“ und „Rechts“.'),
      msg,
    ], [{ label: 'Abbrechen' }, { label: 'Speichern', kind: 'primary', run: save }]);
    void loadDevices();
  }

  // Pegel: je Mikrofon ein stummes <video> mit dem Ton aus MediaMTX und ein Pegelbalken; bleibt über Neuzeichnungen erhalten
  const meters = new Map<string, { video: HTMLVideoElement; player: Player; meter: LevelMeter }>();
  function meter(id: string) {
    let m = meters.get(id);
    if (!m) {
      const video = h('video', { muted: true, playsinline: true, hidden: true }) as HTMLVideoElement;
      const lm = new LevelMeter();
      lm.watch(video);
      m = { video, meter: lm, player: play(video, id, () => {}, false, true) };
      meters.set(id, m);
    }
    return m;
  }
  // Browser geben Ton (auch für die Pegelmessung) erst nach einer Benutzergeste frei
  let unlocked = false;
  const unlockNote = h('p', { class: 'note unlock' }, 'Für die Pegelanzeige einmal irgendwo in die Seite klicken.');
  const unlock = () => { unlocked = true; unlockNote.remove(); };
  document.addEventListener('pointerdown', unlock, { once: true });
  document.addEventListener('keydown', unlock, { once: true });

  function row(c: CameraInfo, st: HubState) {
    const ok = !!st.streams[c.id]?.ready;
    const m = meter(c.id);
    const chSel = h('select', { class: 'ch', 'aria-label': `Kanal von ${c.name}` }, ...Object.entries(CH).map(([v, l]) => h('option', { value: v }, l))) as HTMLSelectElement;
    chSel.value = c.channel ?? '';
    chSel.addEventListener('change', () => void api('/api/cameras', 'POST', { id: c.id, kind: 'mic', device: c.device, channel: chSel.value, name: c.name })
      .catch((e) => toast((e as Error).message)));
    // Klasse „microw“, nicht „mic“: die ist in av.css die dunkle Mikrofon-Pille der Publikumsansicht
    return h('div', { class: `item microw${ok ? '' : ' off'}`, title: c.info.model ?? '' },
      h('i', { class: `dot ${ok ? 'ok' : 'bad'}` }),
      h('div', { class: 'meta' }, h('b', {}, c.name), h('small', {}, ok ? `${c.info.model ?? 'live'}` : 'Empfänger angesteckt und an?')),
      ok ? m.meter.el : h('span', { class: 'nosig' }, 'Kein Signal'), m.video, chSel,
      h('div', { class: 'acts' },
        btn('✎', () => askText('Mikrofon umbenennen', 'Name', c.name, (n) => api(`/api/cameras/${c.id}`, 'PATCH', { name: n })), 'icon', 'umbenennen'),
        btn('✕', () => confirmDo('Mikrofon entfernen?', `„${c.name}“ wird aus der Liste entfernt.`, 'Entfernen', () => api(`/api/cameras/${c.id}`, 'DELETE')), 'icon del', 'entfernen')));
  }

  let sig = '';
  return {
    el,
    update(st: HubState) {
      const mics = st.cameras.filter((c) => c.kind === 'mic');
      const k = JSON.stringify([mics, mics.map((m) => st.streams[m.id]?.ready)]);
      if (k === sig) return;
      sig = k;
      const live = mics.filter((m) => st.streams[m.id]?.ready).length;
      count.textContent = mics.length ? `${live}/${mics.length} live` : '';
      for (const [id, x] of [...meters]) {
        if (!mics.some((m) => m.id === id)) { x.player.close(); x.meter.stop(); meters.delete(id); }
      }
      addBtn.hidden = !mics.length;
      addBtn.disabled = mics.length >= MAX;
      list.replaceChildren(...(mics.length ? [...mics.map((m) => row(m, st)), ...(unlocked ? [] : [unlockNote])] : [h('div', { class: 'empty' },
        h('b', {}, 'Noch kein Mikrofon'),
        h('p', {}, 'Funkempfänger oder USB-Mikrofon am Laptop anstecken.'),
        btn('Mikrofon hinzufügen', () => openForm(), 'btn primary'))]));
    },
  };
}
