/**
 * Zentrale: Bildquellen (Monitor-Spiegel + Kameras) mit Live-Werten und Verwaltung.
 *  - Tabelle: Signal, Auflösung/Codec, Datenrate, Empfang (Antwortzeit/Aussetzer), online seit, Zuschauer, Bildfehler.
 *  - Kamera hinzufügen (ONVIF per IP, Suche im Netz, RTSP-Adresse, Testbild; max. 5), umbenennen, sortieren, entfernen.
 * Formular und Liste waren vorher in der Debriefer-Ansicht.
 */
import { btn, h } from '../av/dom';
import { api, CameraInfo, ReachStats, StreamStats, SystemInfo } from '../av/hub';

const MAX_CAMS = 5;

export const fmtRate = (kbps: number | null | undefined) =>
  kbps == null ? '–' : kbps >= 1000 ? `${(kbps / 1000).toLocaleString('de-AT', { maximumFractionDigits: 1 })} Mbit/s` : `${kbps} kbit/s`;

export function fmtSince(iso: string | number | null | undefined) {
  if (!iso) return '–';
  const t = typeof iso === 'number' ? iso : Date.parse(iso);
  if (!Number.isFinite(t) || t < 946684800000) return '–'; // MediaMTX meldet „0001-01-01“ für „nie“
  const s = Math.max(0, Math.round((Date.now() - t) / 1000));
  if (s < 60) return `${s} s`;
  if (s < 3600) return `${Math.floor(s / 60)} min`;
  const hh = Math.floor(s / 3600);
  return hh < 48 ? `${hh} h ${Math.floor((s % 3600) / 60)} min` : `${Math.floor(hh / 24)} Tage`;
}

/** Empfangsqualität aus Antwortzeit und Aussetzern: 3 = gut, 2 = mittel, 1 = schwach, 0 = keine Antwort */
export function reachLevel(r: ReachStats | undefined): number | null {
  if (!r || !r.samples) return null;
  if (r.avg_ms == null) return 0;
  const loss = r.loss_pct ?? 0;
  if (loss >= 25 || r.avg_ms > 150) return 1;
  if (loss > 0 || r.avg_ms > 40 || (r.max_ms ?? 0) > 200) return 2;
  return 3;
}
const REACH_TEXT = ['keine Antwort', 'schwach', 'mittel', 'gut'];

function bars(level: number | null) {
  const el = h('span', { class: `bars l${level ?? 'x'}` }, h('i'), h('i'), h('i'));
  return el;
}

function videoText(s: StreamStats | undefined) {
  if (!s?.ready) return '–';
  const v = s.video;
  const a = s.audio;
  const parts = [];
  if (v) parts.push(v.width ? `${v.width}×${v.height} · ${v.codec}` : v.codec);
  if (a) parts.push(`${a.codec}${a.channels === 2 ? ' Stereo' : ''}`);
  return parts.join(' + ') || '–';
}

export function buildSources() {
  const count = h('span', { class: 'note' });
  const tbody = h('tbody');
  const table = h('table', { class: 'tbl' },
    h('thead', {}, h('tr', {},
      h('th', {}, ''), h('th', {}, 'Quelle'), h('th', {}, 'Bild / Ton'), h('th', {}, 'Datenrate'),
      h('th', { title: 'Antwortzeit der Kamera im Netz und Aussetzer der letzten Minute' }, 'Empfang'),
      h('th', {}, 'Online seit'), h('th', { title: 'Wie viele Ansichten das Bild gerade abrufen' }, 'Zuschauer'), h('th', {}, ''))),
    tbody);
  const camMsg = h('div');
  const el = h('section', { id: 'quellen', class: 'wide' },
    h('h2', {}, 'Bildquellen', count, h('span', { class: 'sp' })),
    h('div', { class: 'tbl-wrap' }, table), camMsg);

  let sys: SystemInfo | null = null;
  // Die Werte kommen alle 2 s neu – nicht neu zeichnen, während ein Knopf gedrückt wird (Klick ginge verloren)
  let pressing = false;
  table.addEventListener('pointerdown', () => { pressing = true; });
  for (const ev of ['pointerup', 'pointercancel', 'pointerleave'] as const) table.addEventListener(ev, () => { pressing = false; });

  function msg(target: HTMLElement, text: string, kind: 'err' | 'ok' | 'note' = 'note') {
    target.replaceChildren(text ? h('div', { class: kind }, text) : '');
  }

  function row(id: string, name: string, detail: string, cam: CameraInfo | null, i = 0, all: CameraInfo[] = []) {
    const s = sys!.streams[id];
    const r = sys!.reach[id];
    const hq = cam ? sys!.streams[`${id}_hq`] : undefined;
    const ok = !!s?.ready;
    const errs = s?.errors_recent ?? 0;
    const lvl = cam && cam.kind !== 'test' ? reachLevel(r) : null;

    const rate = h('td', { class: 'num' }, ok ? fmtRate(s!.kbps) : '–');
    if (ok && errs > 0) rate.append(h('div', { class: 'warn' }, `⚠ ${errs} fehlerhafte Bilder`));
    if (hq?.ready) rate.append(h('div', { class: 'note' }, `Aufnahme: ${fmtRate(hq.kbps)}`));

    const reach = h('td', {});
    if (cam?.kind === 'test') reach.append(h('span', { class: 'note' }, 'lokal (Testbild)'));
    else if (!cam) reach.append(h('span', { class: 'note' }, sys!.ingest?.[id]
      ? `über den Tunnel (WebSocket, ${sys!.ingest[id].mime.split(';')[0].replace('video/', '').toUpperCase()})` : ok ? 'WebRTC (lokales Netz)' : '–'));
    else if (!r?.samples) reach.append(h('span', { class: 'note' }, 'wird gemessen …'));
    else {
      reach.append(bars(lvl), ' ', h('span', { class: `reach l${lvl}` }, REACH_TEXT[lvl ?? 0]));
      const parts = [
        r.avg_ms != null ? `Ø ${Math.round(r.avg_ms)} ms · max ${Math.round(r.max_ms ?? 0)} ms` : '',
        r.loss_pct ? `${r.loss_pct} % Aussetzer` : '',
      ].filter(Boolean);
      reach.append(h('div', { class: 'note', title: `gemessen an ${r.target} (letzte Minute)` }, parts.join(' · ')));
    }

    const video = h('td', {}, videoText(s));
    if (hq?.ready && hq.video?.width) video.append(h('div', { class: 'note' }, `Aufnahme: ${hq.video.width}×${hq.video.height}`));

    const viewers = h('td', { class: 'num' }, ok ? String(s!.readers) : '–');
    const types = Object.entries(s?.reader_types ?? {}).map(([k, n]) => `${k} ${n}`).join(', ');
    if (ok && types) viewers.title = types;

    const acts = h('td', { class: 'acts' });
    if (cam) {
      const move = (d: number) => {
        const ids = sys!.cameras.map((x) => x.id);
        const a = ids.indexOf(cam.id);
        const b = ids.indexOf(all[i + d]?.id ?? '');
        if (a < 0 || b < 0) return;
        [ids[a], ids[b]] = [ids[b], ids[a]];
        void api('/api/cameras/order', 'POST', ids).then(refresh);
      };
      acts.append(
        btn('↑', () => move(-1), 'btn small', 'nach vorn'),
        btn('↓', () => move(1), 'btn small', 'nach hinten'),
        btn('✎', () => {
          const n = prompt('Name der Kamera', cam.name);
          if (n && n.trim()) void api(`/api/cameras/${cam.id}`, 'PATCH', { name: n.trim() }).then(refresh);
        }, 'btn small', 'umbenennen'),
        btn('✕', () => { if (confirm(`„${cam.name}“ entfernen?`)) void api(`/api/cameras/${cam.id}`, 'DELETE').then(refresh); }, 'btn small danger', 'entfernen'));
    }

    const state = ok ? 'live' : cam ? 'kein Signal' : 'keine Spiegelung';
    return h('tr', { class: ok ? '' : 'off' },
      h('td', {}, h('i', { class: `dot ${ok ? (errs > 0 || lvl === 1 ? 'wait' : 'ok') : 'bad'}`, title: state })),
      h('td', {}, h('b', {}, name), h('div', { class: 'note' }, detail)),
      video, rate, reach,
      h('td', {}, ok ? fmtSince(s!.ready_since) : h('span', { class: 'note' }, state)),
      viewers, acts);
  }

  function render() {
    if (!sys || pressing) return;
    const cams = sys.cameras.filter((c) => c.kind !== 'mic');
    count.textContent = `${cams.length}/${MAX_CAMS} Kameras`;
    addBtn.disabled = cams.length >= MAX_CAMS;
    const monitorPeers = sys.presence.monitor ?? 0;
    const rows = [row('monitor', 'Monitor-Spiegel', monitorPeers ? `Monitor verbunden (${monitorPeers})` : 'Monitor nicht verbunden', null)];
    cams.forEach((c, i) => {
      const detail = c.kind === 'test' ? 'Testbild' : c.kind === 'rtsp' ? `RTSP · ${c.ip || new URL(c.rtsp_live.replace(/^rtsp/, 'http')).hostname}`
        : `${[c.info.manufacturer, c.info.model].filter(Boolean).join(' ') || 'ONVIF'}${c.ip ? ` · ${c.ip}` : ''}`;
      rows.push(row(c.id, c.name, detail, c, i, cams));
    });
    tbody.replaceChildren(...rows);
    if (!cams.length) tbody.append(h('tr', {}, h('td', { colspan: '8', class: 'note' }, 'Noch keine Kamera. Unten hinzufügen.')));
  }

  // ───────── Kamera hinzufügen ─────────
  const form = h('div', { class: 'form', hidden: true });
  const addBtn = btn('＋ Kamera hinzufügen', () => { form.hidden = !form.hidden; }, 'btn');
  const findBtn = btn('🔍 Im Netz suchen', () => void discover(), 'btn');
  const found = h('div');
  el.append(h('div', { class: 'row' }, addBtn, findBtn), found, form);

  let kind: 'onvif' | 'rtsp' | 'test' = 'onvif';
  const kindSeg = h('div', { class: 'seg' });
  const fName = h('input', { placeholder: 'z. B. Totale, Kopfende' }) as HTMLInputElement;
  const fIp = h('input', { placeholder: '192.168.0.139', inputmode: 'decimal' }) as HTMLInputElement;
  const fPort = h('input', { placeholder: '80', inputmode: 'numeric', value: '80' }) as HTMLInputElement;
  const fUser = h('input', { placeholder: 'admin', autocomplete: 'off' }) as HTMLInputElement;
  const fPass = h('input', { type: 'password', autocomplete: 'new-password' }) as HTMLInputElement;
  const fRtsp = h('input', { placeholder: 'rtsp://192.168.0.10:554/stream1' }) as HTMLInputElement;
  const fLive = h('select');
  const fRec = h('select');
  const formMsg = h('div');
  const rowIp = h('label', { class: 'f' }, h('span', {}, 'IP-Adresse'), fIp);
  const rowPort = h('label', { class: 'f' }, h('span', {}, 'ONVIF-Port'), fPort);
  const rowRtsp = h('label', { class: 'f' }, h('span', {}, 'RTSP-Adresse'), fRtsp);
  const rowUser = h('label', { class: 'f' }, h('span', {}, 'Benutzer'), fUser);
  const rowPass = h('label', { class: 'f' }, h('span', {}, 'Passwort'), fPass);
  const rowProfiles = h('div', { hidden: true },
    h('label', { class: 'f' }, h('span', {}, 'Live-Bild'), fLive),
    h('label', { class: 'f' }, h('span', {}, 'Aufnahme'), fRec));
  const probeBtn = btn('Verbinden & prüfen', () => void probe(), 'btn');
  const saveBtn = btn('Speichern', () => void save(), 'btn primary');

  function setKind(k: typeof kind) {
    kind = k;
    for (const b of Array.from(kindSeg.children)) b.classList.toggle('on', (b as HTMLElement).dataset.k === k);
    rowIp.hidden = rowPort.hidden = probeBtn.hidden = k !== 'onvif';
    rowProfiles.hidden = k !== 'onvif' || !fLive.options.length;
    rowRtsp.hidden = k !== 'rtsp';
    rowUser.hidden = rowPass.hidden = k === 'test';
    msg(formMsg, k === 'onvif' ? 'IP und ONVIF-Port der Kamera (oft 80, 8000 oder 8080). Die Stream-Adressen werden automatisch ermittelt.'
      : k === 'rtsp' ? 'Für Kameras ohne ONVIF: RTSP-Adresse aus dem Handbuch/der Kamera-App.' : 'Testbild mit Ton (ffmpeg) – zum Ausprobieren ohne Kamera.');
  }
  for (const [k, label] of [['onvif', 'IP-Kamera (ONVIF)'], ['rtsp', 'RTSP-Adresse'], ['test', 'Testbild']] as const) {
    const b = btn(label, () => setKind(k));
    b.dataset.k = k;
    kindSeg.append(b);
  }
  form.append(
    h('div', { class: 'row' }, kindSeg),
    h('label', { class: 'f' }, h('span', {}, 'Name'), fName),
    rowIp, rowPort, rowRtsp, rowUser, rowPass, rowProfiles, formMsg,
    h('div', { class: 'row' }, probeBtn, saveBtn, btn('Abbrechen', () => { form.hidden = true; })),
  );
  setKind('onvif');

  interface Profile { name: string; uri?: string; width?: number; height?: number; encoding?: string; audio?: boolean; error?: string }
  async function probe() {
    msg(formMsg, 'Frage Kamera ab …');
    probeBtn.disabled = true;
    try {
      const r = await api<{ info: Record<string, string>; profiles: Profile[]; live: Profile; record: Profile }>('/api/cameras/probe', 'POST',
        { ip: fIp.value.trim(), port: Number(fPort.value) || 80, user: fUser.value, password: fPass.value });
      const opts = (sel: HTMLSelectElement, pick: Profile) => {
        sel.replaceChildren(...r.profiles.filter((p) => p.uri).map((p) => {
          const o = h('option', { value: p.uri! }, `${p.name} · ${p.width}×${p.height} ${p.encoding ?? ''}${p.audio ? ' · Ton' : ''}`);
          if (p.uri === pick.uri) o.selected = true;
          return o;
        }));
      };
      opts(fLive, r.live);
      opts(fRec, r.record);
      rowProfiles.hidden = false;
      if (!fName.value) fName.value = r.info.model || '';
      msg(formMsg, `✓ ${r.info.manufacturer} ${r.info.model} (Firmware ${r.info.firmware}) – ${r.profiles.length} Profil(e). Speichern übernimmt die Kamera.`, 'ok');
    } catch (e) {
      msg(formMsg, (e as Error).message, 'err');
    } finally {
      probeBtn.disabled = false;
    }
  }

  async function save() {
    saveBtn.disabled = true;
    msg(formMsg, kind === 'onvif' ? 'Verbinde und speichere …' : 'Speichere …');
    try {
      const body: Record<string, unknown> = { kind, name: fName.value.trim() };
      if (kind === 'onvif') Object.assign(body, { ip: fIp.value.trim(), port: Number(fPort.value) || 80, user: fUser.value, password: fPass.value, live: fLive.value || undefined, record: fRec.value || undefined });
      if (kind === 'rtsp') Object.assign(body, { rtsp_live: fRtsp.value.trim(), user: fUser.value, password: fPass.value });
      await api('/api/cameras', 'POST', body);
      form.hidden = true;
      for (const i of [fName, fIp, fPass, fRtsp]) i.value = '';
      fLive.replaceChildren();
      fRec.replaceChildren();
      setKind(kind);
      msg(camMsg, 'Kamera gespeichert – das Bild erscheint in wenigen Sekunden.', 'ok');
      setTimeout(() => msg(camMsg, ''), 6000);
      void refresh();
    } catch (e) {
      msg(formMsg, (e as Error).message, 'err');
    } finally {
      saveBtn.disabled = false;
    }
  }

  async function discover() {
    findBtn.disabled = true;
    found.replaceChildren(h('div', { class: 'note' }, 'Suche ONVIF-Kameras im Netz (ca. 3–6 s) …'));
    try {
      const list = await api<{ host: string; port: number; name: string; hardware: string; known: boolean }[]>('/api/cameras/discover');
      found.replaceChildren(...(list.length ? list.map((d) => h('div', { class: 'found' },
        h('span', {}, `${d.host}:${d.port} ${[d.name, d.hardware].filter(Boolean).join(' ')}${d.known ? ' (schon eingerichtet)' : ''}`),
        btn('übernehmen', () => {
          setKind('onvif');
          fIp.value = d.host; fPort.value = String(d.port || 80);
          if (!fName.value) fName.value = d.name || d.hardware || '';
          form.hidden = false;
          fUser.focus();
        }, 'btn small'),
      )) : [h('div', { class: 'note' }, 'Keine Kamera gefunden. Manche Kameras antworten nicht auf die Suche – dann IP von Hand eintragen.')]));
    } catch (e) {
      msg(found, (e as Error).message, 'err');
    } finally {
      findBtn.disabled = false;
    }
  }

  let refresh: () => Promise<void> = async () => {};
  return {
    el,
    /** refresh: neuen Gesamtstatus holen (nach Änderungen sofort statt erst beim nächsten Abfragen) */
    setRefresh(fn: () => Promise<void>) { refresh = fn; },
    update(s: SystemInfo) { sys = s; render(); },
  };
}
