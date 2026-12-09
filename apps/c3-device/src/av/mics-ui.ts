/**
 * Debriefer: Mikrofone / Funkempfänger am Laptop (Windows-Aufnahmegeräte).
 * Jedes Mikrofon wird eine eigene Tonquelle: live hörbar, eigene Spur in der Aufnahme, im Export mischbar.
 * Zwei Sender an einem Stereo-Empfänger: zweimal anlegen, einmal „links“, einmal „rechts“.
 */
import { api, CameraInfo, HubState } from './hub';
import { btn, h } from './dom';

interface AudioDevice { name: string; device: string; used_by: string }
const MAX = 4;
const CH: Record<string, string> = { '': 'beide Kanäle', left: 'nur links', right: 'nur rechts' };

export function buildMics() {
  const count = h('span', { class: 'note' });
  const list = h('div');
  const msgEl = h('div');
  const form = h('div', { class: 'form', hidden: true });
  const addBtn = btn('＋ Mikrofon hinzufügen', () => { form.hidden = !form.hidden; if (!form.hidden) void loadDevices(); }, 'btn');
  const el = h('section', {}, h('h2', {}, 'Mikrofone', count, h('span', { class: 'sp' })), list, h('div', { class: 'row' }, addBtn), msgEl, form);

  const fDev = h('select') as HTMLSelectElement;
  const fName = h('input', { placeholder: 'z. B. Teamleiter, Funk-Mikro 1' }) as HTMLInputElement;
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
  const formMsg = h('div');
  const saveBtn = btn('Speichern', () => void save(), 'btn primary');
  form.append(
    h('label', { class: 'f' }, h('span', {}, 'Gerät'), fDev),
    h('div', { class: 'row' }, btn('↻ Geräte neu suchen', () => void loadDevices(), 'btn small')),
    h('label', { class: 'f' }, h('span', {}, 'Name'), fName),
    h('label', { class: 'f' }, h('span', {}, 'Kanal'), chSeg),
    h('div', { class: 'note' }, 'Kanal: „Beide“ für ein Mikrofon. Liefert der Empfänger zwei Sender als Stereo (links/rechts), das Gerät zweimal anlegen – einmal „Links“, einmal „Rechts“.'),
    formMsg,
    h('div', { class: 'row' }, saveBtn, btn('Abbrechen', () => { form.hidden = true; })),
  );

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
      formMsg.replaceChildren(devs.length ? '' : h('div', { class: 'err' }, 'Empfänger angesteckt? Danach „Geräte neu suchen“.'));
    } catch (e) {
      formMsg.replaceChildren(h('div', { class: 'err' }, (e as Error).message));
    }
  }

  async function save() {
    if (!fDev.value) { formMsg.replaceChildren(h('div', { class: 'err' }, 'Bitte ein Gerät wählen.')); return; }
    saveBtn.disabled = true;
    try {
      await api('/api/cameras', 'POST', { kind: 'mic', device: fDev.value, channel, name: fName.value.trim() });
      form.hidden = true;
      fName.value = '';
      msgEl.replaceChildren(h('div', { class: 'ok' }, 'Mikrofon gespeichert – es erscheint gleich unten im Bild mit Pegelanzeige.'));
      setTimeout(() => msgEl.replaceChildren(), 6000);
    } catch (e) {
      formMsg.replaceChildren(h('div', { class: 'err' }, (e as Error).message));
    } finally {
      saveBtn.disabled = false;
    }
  }

  function row(c: CameraInfo, st: HubState) {
    const s = st.streams[c.id];
    const dot = h('i', { class: `dot ${s?.ready ? 'ok' : 'bad'}`, title: s?.ready ? 'live' : 'kein Signal – Empfänger angesteckt?' });
    const ch = (next: '' | 'left' | 'right') => void api(`/api/cameras`, 'POST', { id: c.id, kind: 'mic', device: c.device, channel: next, name: c.name })
      .catch((e) => alert(e.message));
    const chSel = h('select', { class: 'ch', title: 'Kanal' }, ...Object.entries(CH).map(([v, l]) => h('option', { value: v }, l))) as HTMLSelectElement;
    chSel.value = c.channel ?? '';
    chSel.addEventListener('change', () => ch(chSel.value as '' | 'left' | 'right'));
    return h('div', { class: 'cam' }, dot,
      h('div', { class: 'meta' }, h('b', {}, `🎙 ${c.name}`), h('small', {}, c.info.model ?? '')),
      h('div', { class: 'acts' }, chSel,
        btn('✎', () => {
          const n = prompt('Name des Mikrofons', c.name);
          if (n && n.trim()) void api(`/api/cameras/${c.id}`, 'PATCH', { name: n.trim() });
        }, 'btn small', 'umbenennen'),
        btn('✕', () => { if (confirm(`„${c.name}“ entfernen?`)) void api(`/api/cameras/${c.id}`, 'DELETE'); }, 'btn small danger', 'entfernen')));
  }

  let sig = '';
  return {
    el,
    update(st: HubState) {
      const mics = st.cameras.filter((c) => c.kind === 'mic');
      const k = JSON.stringify([mics, mics.map((m) => st.streams[m.id]?.ready)]);
      if (k === sig) return;
      sig = k;
      count.textContent = `${mics.length}/${MAX}`;
      addBtn.disabled = mics.length >= MAX;
      list.replaceChildren(...(mics.length ? mics.map((m) => row(m, st))
        : [h('div', { class: 'note' }, 'Funkempfänger oder USB-Mikrofon am Laptop anstecken und hier hinzufügen.')]));
    },
  };
}
