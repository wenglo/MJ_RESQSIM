/**
 * Zentrale · Abgleich Monitor ↔ Kamera: Monitor-Spiegelbild und Kamerabild nebeneinander.
 *  - „Automatisch messen“: der Monitor blinkt ~10 s schwarz/weiß (flash.ts), die Kamera muss das iPad sehen.
 *    Aus beiden Bildern errechnet syncCalc.estimateLag, wie viel später die Kamera dasselbe zeigt.
 *  - Regler: Wert von Hand; die Vorschau verzögert dabei schon wie beim Publikum (gemeinsamer Takt).
 * Gespeichert wird „delay_ms“ der Kamera; das Publikum richtet danach alle Quellen auf die späteste aus (stage.ts).
 */
import { btn, h } from '@resqsim/web-shared/dom';
import { api, CameraInfo, SystemInfo } from '@resqsim/web-shared/hub';
import { canDelayWebRtc, play, Player } from '@resqsim/web-shared/stream';
import { estimateLag, GridSample, holdBack, LumaSample } from '@resqsim/web-shared/syncCalc';
import { modal, toast } from './ui';

const FLASH_S = 10;
const GRID_W = 8;
const GRID_H = 6;

type FrameCb = (now: number, meta: { expectedDisplayTime: number }) => void;
type RvfcVideo = HTMLVideoElement & { requestVideoFrameCallback?: (cb: FrameCb) => number; cancelVideoFrameCallback?: (id: number) => void };

/** Helligkeit je Bild sammeln: grid=1 → ganzes Bild, sonst Raster GRID_W×GRID_H */
function sampler(video: RvfcVideo, grid: boolean) {
  const cv = document.createElement('canvas');
  cv.width = grid ? GRID_W * 4 : 16;
  cv.height = grid ? GRID_H * 4 : 12;
  const cx = cv.getContext('2d', { willReadFrequently: true })!;
  const out: GridSample[] = [];
  let id = 0;
  let on = false;
  const frame: FrameCb = (_now, meta) => {
    if (!on) return;
    if (video.videoWidth) {
      cx.drawImage(video, 0, 0, cv.width, cv.height);
      const d = cx.getImageData(0, 0, cv.width, cv.height).data;
      const cells = new Array<number>(grid ? GRID_W * GRID_H : 1).fill(0);
      const count = new Array<number>(cells.length).fill(0);
      for (let y = 0; y < cv.height; y++) {
        for (let x = 0; x < cv.width; x++) {
          const i = (y * cv.width + x) * 4;
          const c = grid ? Math.floor(y / 4) * GRID_W + Math.floor(x / 4) : 0;
          cells[c] += 0.299 * d[i] + 0.587 * d[i + 1] + 0.114 * d[i + 2];
          count[c]++;
        }
      }
      out.push({ t: meta.expectedDisplayTime, cells: cells.map((v, k) => v / count[k]) });
    }
    id = video.requestVideoFrameCallback!(frame);
  };
  return {
    start() { out.length = 0; on = true; id = video.requestVideoFrameCallback!(frame); },
    stop() { on = false; video.cancelVideoFrameCallback?.(id); return out; },
  };
}

export function openSync(cam: CameraInfo, sys: SystemInfo | null, onSaved: () => void) {
  let value = cam.delay_ms ?? 0;
  const players: Player[] = [];
  const pane = (label: string, path: string) => {
    const video = h('video', { muted: true, playsinline: true, autoplay: true }) as RvfcVideo;
    const st = h('span', { class: 'st' }, 'verbinde …');
    players.push(play(video, path, (s) => { st.textContent = s === 'live' ? '' : s === 'connecting' ? 'verbinde …' : 'kein Bild'; }));
    return { el: h('figure', { class: 'syncPane' }, video, st, h('figcaption', {}, label)), video };
  };
  const mon = pane('Monitor', 'monitor');
  const cv = pane(cam.name, cam.id);
  const [pMon, pCam] = players;

  const num = h('input', { type: 'number', step: '10', min: '-1000', max: '4000', 'aria-label': 'Verzögerung in Millisekunden' }) as HTMLInputElement;
  const range = h('input', { type: 'range', step: '10', min: '-1000', max: '4000', 'aria-label': 'Verzögerung' }) as HTMLInputElement;
  const explain = h('b', {});
  const msg = h('div', { class: 'msg' });
  const say = (text: string, cls = 'note') => msg.replaceChildren(text ? h('div', { class: cls }, text) : '');
  const set = (v: number, from?: HTMLElement) => {
    value = Math.max(-1000, Math.min(4000, Math.round(v / 10) * 10));
    if (from !== num) num.value = String(value);
    if (from !== range) range.value = String(value);
    explain.textContent = value === 0 ? 'Kamera und Monitor gleichzeitig'
      : value > 0 ? `Kamera zeigt alles ${value} ms später als der Monitor` : `Kamera zeigt alles ${-value} ms früher als der Monitor`;
    // Vorschau wie beim Publikum: die schnellere Seite wartet
    const hb = holdBack({ monitor: 0, cam: value });
    pMon.setDelay(hb.monitor);
    pCam.setDelay(hb.cam);
  };
  num.addEventListener('input', () => set(Number(num.value) || 0, num));
  range.addEventListener('input', () => set(Number(range.value), range));

  const measureBtn = btn('Automatisch messen', () => void measure(), 'btn primary');
  async function measure() {
    // frischer Stand (die Kachel zeigt einen älteren)
    const now = await api<SystemInfo>('/api/system').catch(() => sys);
    if (!now?.streams.monitor?.ready) { say('Kein Monitorbild – erst den Monitor verbinden.', 'err'); return; }
    if (!('requestVideoFrameCallback' in HTMLVideoElement.prototype)) { say('Dieser Browser kann nicht messen – bitte Chrome oder Edge verwenden, oder den Regler nutzen.', 'err'); return; }
    measureBtn.disabled = true;
    pMon.setDelay(0);
    pCam.setDelay(0);
    const a = sampler(mon.video, false);
    const b = sampler(cv.video, true);
    try {
      a.start(); b.start();
      await api('/api/sync/flash', 'POST', { s: FLASH_S });
      for (let s = FLASH_S + 1; s > 0; s--) { say(`Der Monitor blinkt … noch ${s} s. Die Kamera muss das iPad sehen.`); await new Promise((r) => setTimeout(r, 1000)); }
      await new Promise((r) => setTimeout(r, 1500)); // Nachlauf: die Kamera kommt ja später
      const m: LumaSample[] = a.stop().map((x) => ({ t: x.t, v: x.cells[0] }));
      const r = estimateLag(m, b.stop());
      if (!r) {
        say('Das Blinken war im Kamerabild nicht eindeutig zu sehen. Kamera auf das Monitor-iPad richten (es darf klein im Bild sein, '
          + 'aber nicht verdeckt oder spiegelnd) und nochmal messen – oder den Wert mit dem Regler einstellen.', 'err');
        set(value);
        return;
      }
      set(r.lagMs);
      say(`Gemessen: ${r.lagMs} ms (Übereinstimmung ${Math.round(r.corr * 100)} %). Mit „Speichern“ übernehmen.`, 'ok');
    } catch (e) {
      a.stop(); b.stop();
      say((e as Error).message, 'err');
      set(value);
    } finally { measureBtn.disabled = false; }
  }

  const noDelay = !canDelayWebRtc
    ? [h('div', { class: 'note' }, 'Hinweis: Dieser Browser kann die Vorschau nicht verzögern. Das Publikum sollte Chrome oder Edge verwenden.')]
    : [];
  const closeAll = () => { for (const p of players) p.close(); };
  modal(`Abgleich: ${cam.name}`, [
    h('p', { class: 'note' }, 'Damit das Publikum Monitor und Video im selben Moment sieht, wartet die schnellere Quelle auf die langsamere. '
      + 'Am einfachsten: Kamera auf das Monitor-iPad richten und „Automatisch messen“ – der Monitor blinkt dazu 10 s schwarz/weiß.'),
    h('div', { class: 'syncPanes' }, mon.el, cv.el),
    h('div', { class: 'syncCtl' }, h('label', { class: 'field' }, h('span', {}, 'Kamera später als Monitor (ms)'), num), range, measureBtn),
    explain, msg, ...noDelay,
  ], [
    { label: 'Abbrechen', run: () => { closeAll(); } },
    { label: 'Speichern', kind: 'primary', run: async () => {
      try {
        await api(`/api/cameras/${cam.id}`, 'PATCH', { delay_ms: value });
        toast(`Abgleich gespeichert: ${value} ms`);
        closeAll();
        onSaved();
        return true;
      } catch (e) { say((e as Error).message, 'err'); return false; }
    } },
  ], true);
  // Schließen über Esc/Hintergrund: Player trotzdem beenden
  const box = document.querySelector('.modal');
  const obs = new MutationObserver(() => { if (box && !box.isConnected) { closeAll(); obs.disconnect(); } });
  obs.observe(document.body, { childList: true });
  set(value);
}
