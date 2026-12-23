/**
 * Zentrale · „Mikrofone“: Funkempfänger und USB-Mikrofone am Laptop (Windows-Aufnahmegeräte) oder Ton-Streams aus dem
 * Netz (Raspberry Pi im Simulationsraum, Audio-over-IP-Encoder; micModel.ts), eine Zeile je Mikrofon.
 * Jedes Mikrofon ist eine eigene Tonquelle: live hörbar, eigene Spur in der Aufnahme, im Export mischbar.
 * Zwei Sender an einem Stereo-Empfänger: zweimal anlegen, einmal „links“, einmal „rechts“.
 * Live-Pegel je Mikrofon (stumm abgespielt): „Bitte einmal reinsprechen“ – schlägt der Balken aus, stimmt die Zuordnung.
 */
import { btn, h } from '@resqsim/web-shared/dom';
import { api, CameraInfo, HubState, SystemInfo } from '@resqsim/web-shared/hub';
import { LevelMeter } from '@resqsim/web-shared/sound';
import { play, Player } from '@resqsim/web-shared/stream';
import { buildTalkback } from './talkback';
import { isNetMic, micHint, NET_MIC_EXAMPLE, NetMicHit, netMicHitStatus, netMicHitTitle, netMicUrlOk, otherNetText, sortNetMicHits } from './micModel';
import { acked, ackedRow } from './acks';
import { piStats, piSummary, piView } from './piModel';
import { askText, confirmDo, facts, fold, modal, searchProgress, toast } from './ui';

interface AudioDevice { name: string; device: string; used_by: string }
const MAX = 4;
const CH: Record<string, string> = { '': 'beide Kanäle', left: 'nur links', right: 'nur rechts' };

/** openPi: opens the card of the Raspberry Pi in the plan */
export function buildMics(openPi: () => void) {
  const heading = h('span', {}, 'Mikrofone');
  const count = h('span', { class: 'count' });
  const addBtn = btn('＋ Mikrofon', () => openForm(), 'btn small', 'Mikrofon hinzufügen');
  const list = h('div', { class: 'list' });
  // room audio: one area, each card of the plan (microphones, speaker, Raspberry Pi) shows its own part
  const talk = buildTalkback();
  const el = h('section', { id: 'mikrofone' }, h('h2', {}, heading, count, h('span', { class: 'sp' }), addBtn));

  // Laptop in another network than the one the mics and the speaker were set up in: say so and offer the search
  const otherText = h('span');
  const otherBtn = btn('Im aktuellen Netz suchen', () => void relocate(), 'btn small');
  const other = h('div', { class: 'hint bad', role: 'status', hidden: '' }, h('b', {}, 'Anderes Netz als beim Einrichten'), otherText, otherBtn);
  const otherMsg = h('div', { class: 'otherMsg' });
  el.append(h('div', { class: 'nethints' }, other, otherMsg));
  // Raspberry Pis behind the network mics and the speaker: starting, ready, what is plugged in
  const pis = h('div', { class: 'pis' });
  // microphones: only a line when something is wrong with the Pi, everything else is on its own card
  const piLine = btn('', openPi, 'piline');
  piLine.hidden = true;
  el.append(piLine, pis, list, talk.el);
  let pisSig = '';
  function showPis(s: SystemInfo) {
    const views = (s.pis ?? []).map((p) => piView(p, acked));
    const k = JSON.stringify([views, s.pis]);
    if (k === pisSig) return;
    pisSig = k;
    const sum = piSummary(s.pis ?? [], acked);
    piLine.hidden = !sum || sum.dot === 'ok';
    piLine.replaceChildren(h('i', { class: `dot ${sum?.dot ?? 'ok'}` }), h('span', {}, `Raspberry Pi: ${sum?.pill ?? ''}`), h('b', {}, 'Details'));
    // one Pi: name, state and the values of piStats are already on its frame in the plan and in the head of this area
    const one = views.length === 1;
    pis.replaceChildren(...views.map((v, i) => h('div', { class: one ? 'pi one' : 'pi' }, ...(one ? [] : [h('i', { class: `dot ${v.dot}` })]),
      h('div', {}, ...(one ? [] : [h('b', {}, v.title)]), ...v.warnings.filter((w) => !w.acked && (!one || w.text !== sum?.todo)).map((w) => h('small', { class: 'err' }, w.text)),
        facts(one ? v.facts : [...piStats(s.pis![i]), ...v.facts]),
        ...(v.devices ? [facts(v.devices.length ? v.devices.map((d) => ({ label: d.name, value: d.use, led: d.active ? 'ok' : undefined }))
          : [{ label: 'Angeschlossene Geräte', value: 'keine' }])] : []),
        ...v.warnings.filter((w) => w.acked).map((w) => ackedRow(w.key, w.text)),
        ...(v.note ? [h('small', {}, v.note)] : [])))));
  }
  async function relocate() {
    otherBtn.disabled = true;
    const prog = searchProgress('Suche Mikrofone und Lautsprecher im Netz …', 13000);
    otherMsg.replaceChildren(prog.el);
    try {
      const r = await api<{ moved: string[]; open: string[] }>('/api/audio/relocate', 'POST');
      otherMsg.replaceChildren(
        ...(r.moved.length ? [h('div', { class: 'ok' }, `Neue Adresse übernommen – ${r.moved.join(', ')}`)] : []),
        ...(r.open.length ? [h('div', { class: 'err' }, `Nicht eindeutig gefunden: ${r.open.join(', ')}. Pi an und am selben Router? `
          + 'Sonst einzeln suchen: „＋ Mikrofon“ → „Aus dem Netz“, Lautsprecher: eigene Karte im Lageplan.')] : []));
    } catch (e) { otherMsg.replaceChildren(h('div', { class: 'err' }, (e as Error).message)); }
    finally { prog.stop(); otherBtn.disabled = false; }
  }

  function openForm() {
    const fDev = h('select') as HTMLSelectElement;
    const fName = h('input', { placeholder: 'z. B. Teamleiter, Funk 1' }) as HTMLInputElement;
    const fUrl = h('input', { placeholder: NET_MIC_EXAMPLE, spellcheck: 'false', autocomplete: 'off' }) as HTMLInputElement;
    // Quelle: am Laptop (Aufnahmegerät) oder aus dem Netz (Ton-Stream eines anderen Geräts)
    let source: 'laptop' | 'net' = 'laptop';
    const srcSeg = h('div', { class: 'seg' });
    const laptopPart: HTMLElement[] = [];
    const netPart: HTMLElement[] = [];
    const setSrc = (v: typeof source) => {
      source = v;
      for (const b of Array.from(srcSeg.children)) b.classList.toggle('on', (b as HTMLElement).dataset.s === v);
      for (const e of laptopPart) e.hidden = v !== 'laptop';
      for (const e of netPart) e.hidden = v !== 'net';
      msg.replaceChildren();
      if (v === 'net' && !searched && !fUrl.value) void discover();   // search right away the first time
    };
    for (const [v, label] of [['laptop', 'Am Laptop'], ['net', 'Aus dem Netz']] as const) {
      const b = btn(label, () => setSrc(v));
      b.dataset.s = v;
      srcSeg.append(b);
    }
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

    // Find network mics: the hub scans the local network (up to /24) for audio streams like those of the Pi script (mic1, mic2)
    let searched = false;
    const found = h('div', { class: 'found' });
    const findBtn = btn('Im Netz suchen', () => void discover(), 'btn small');
    async function discover() {
      searched = true;
      findBtn.disabled = true;
      // measured on the laptop's WLAN: ~12.5 s (sweep, then calm second pass)
      const prog = searchProgress('Suche Ton-Streams im Netz …', 13000);
      found.replaceChildren(prog.el);
      try {
        const res = sortNetMicHits(await api<NetMicHit[]>('/api/mics/discover'));
        found.replaceChildren(...(res.length ? res.map(hit) : [h('div', { class: 'note' },
          'Nichts gefunden. Pi an und per LAN am selben Router? Sonst die Adresse eintragen (Pi: Router-Geräteliste).')]));
      } catch (e) { found.replaceChildren(h('div', { class: 'err' }, (e as Error).message)); }
      finally { prog.stop(); findBtn.disabled = false; }
    }
    function hit(d: NetMicHit) {
      const b = btn('', () => {
        fUrl.value = d.url;
        found.replaceChildren();
        msg.replaceChildren();
        fName.focus();
      }, 'hit');
      b.replaceChildren(h('b', {}, netMicHitTitle(d)), h('span', {}, netMicHitStatus(d)));
      return b;
    }

    async function save() {
      const err = (t: string) => { msg.replaceChildren(h('div', { class: 'err' }, t)); return false; };
      if (source === 'net' && !netMicUrlOk(fUrl.value)) return err(`Adresse des Ton-Streams, z. B. ${NET_MIC_EXAMPLE}`);
      if (source === 'laptop' && !fDev.value) return err('Bitte ein Gerät wählen.');
      try {
        await api('/api/cameras', 'POST', source === 'net'
          ? { kind: 'mic', source, rtsp_live: fUrl.value.trim(), name: fName.value.trim() }
          : { kind: 'mic', source, device: fDev.value, channel, name: fName.value.trim() });
        toast('Mikrofon gespeichert');
        return true;
      } catch (e) { msg.replaceChildren(h('div', { class: 'err' }, (e as Error).message)); return false; }
    }

    laptopPart.push(
      h('div', { class: 'pairWide' }, field('Gerät', fDev), btn('↻ Neu suchen', () => void loadDevices(), 'btn small')),
      h('div', { class: 'field' }, h('span', {}, 'Kanal'), chSeg),
      h('p', { class: 'note' }, '„Beide“ für ein Mikrofon. Liefert ein Empfänger zwei Sender als Stereo, das Gerät zweimal anlegen – „Links“ und „Rechts“.'));
    netPart.push(
      h('div', { class: 'pairWide' }, field('Adresse', fUrl), findBtn),
      found,
      fold('Hilfe zur Adresse', h('p', { class: 'note' }, 'Ton-Stream eines anderen Geräts im Netz, z. B. Raspberry Pi mit Funkempfänger im Simulationsraum '
        + '(Einrichtung: scripts/pi/README.md) oder ein Audio-over-IP-Encoder. Möglich: rtsp://, srt://, rtmp://, udp+mpegts://.'),
      h('p', { class: 'note' }, 'Am verlässlichsten mit IP-Adresse – dem Gerät im Router eine feste Adresse reservieren. Namen wie '
        + '„resqsim-av-pi.local“ findet der Laptop am Router ohne Internet nicht immer; dann nimmt der Hub die zuletzt gefundene Adresse.')));
    modal('Mikrofon hinzufügen', [
      h('div', { class: 'field' }, h('span', {}, 'Quelle'), srcSeg),
      ...laptopPart, ...netPart,
      field('Name', fName),
      msg,
    ], [{ label: 'Abbrechen' }, { label: 'Speichern', kind: 'primary', run: save }]);
    setSrc('laptop');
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
    const net = isNetMic(c);
    const chSel = h('select', { class: 'ch', 'aria-label': `Kanal von ${c.name}` }, ...Object.entries(CH).map(([v, l]) => h('option', { value: v }, l))) as HTMLSelectElement;
    chSel.value = c.channel ?? '';
    // Netz-Mikrofon: den Kanal wählt das sendende Gerät (Pi: --split) – Feld bleibt als Platzhalter, damit die Zeilen gleich breit sind
    chSel.disabled = net;
    if (net) chSel.title = 'Kanal wählt das sendende Gerät';
    chSel.addEventListener('change', () => void api('/api/cameras', 'POST', { id: c.id, kind: 'mic', device: c.device, channel: chSel.value, name: c.name })
      .catch((e) => toast((e as Error).message)));
    // Klasse „microw“, nicht „mic“: die ist in av.css die dunkle Mikrofon-Pille der Publikumsansicht
    return h('div', { class: `item microw${ok ? '' : ' off'}${net ? ' net' : ''}`, title: c.info.model ?? '' },
      h('i', { class: `dot ${ok ? 'ok' : 'bad'}` }),
      h('div', { class: 'meta' }, h('b', {}, c.name), h('small', { class: st.names?.[c.id]?.state === 'unknown' ? 'err' : '' }, micHint(c, ok, st.names?.[c.id]))),
      ok ? m.meter.el : h('span', { class: 'nosig' }, 'Kein Signal'), m.video, chSel,
      h('div', { class: 'acts' },
        btn('✎', () => askText('Mikrofon umbenennen', 'Name', c.name, (n) => api(`/api/cameras/${c.id}`, 'PATCH', { name: n })), 'icon', 'umbenennen'),
        btn('✕', () => confirmDo('Mikrofon entfernen?', `„${c.name}“ wird aus der Liste entfernt.`, 'Entfernen', () => api(`/api/cameras/${c.id}`, 'DELETE')), 'icon del', 'entfernen')));
  }

  let sig = '';
  return {
    el,
    /** Which card of the plan is open: microphones, speaker or Raspberry Pi */
    show(part: 'mics' | 'speaker' | 'pi') {
      if (el.dataset.part === part) return;
      el.dataset.part = part;
      heading.textContent = { mics: 'Mikrofone', speaker: 'Lautsprecher', pi: 'Raspberry Pi' }[part];
    },
    setSystem(s: SystemInfo) {
      talk.setSystem(s);
      showPis(s);
      const text = otherNetText(s.net?.foreign);
      other.hidden = !text;
      if (text && otherText.textContent !== text) otherText.textContent = text;
    },
    update(st: HubState) {
      talk.update(st);
      const mics = st.cameras.filter((c) => c.kind === 'mic');
      const k = JSON.stringify([mics, mics.map((m) => [st.streams[m.id]?.ready, st.names?.[m.id]])]);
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
        h('p', {}, 'Funkempfänger oder USB-Mikrofon am Laptop anstecken – oder Ton-Stream aus dem Netz (z. B. Raspberry Pi).'),
        btn('Mikrofon hinzufügen', () => openForm(), 'btn primary'))]));
    },
  };
}
