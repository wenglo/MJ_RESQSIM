/** Ruhe-EKG (GAN 6.4.3) und Langzeit-EKG (GAN 6.5): Aufzeichnung, Ansicht, Softkeys. Teil der Device State Engine (device.ts). */
import type { Device } from '../device';
import { RekgSnap } from './types';
import type { Lead } from '../physio';

// R-EKG-Aufzeichnung: alle 12 Ableitungen werden während der Vorschau laufend mitgeschrieben (je Abtastung der
// gerade aktuelle Wert). [Start] speichert genau diesen Abschnitt – Anzeige und Ausdruck zeigen, was vermessen wurde.
export const REKG_LEADS: Lead[] = ['I', 'II', 'III', 'aVR', 'aVL', 'aVF', 'V1', 'V2', 'V3', 'V4', 'V5', 'V6'];
export const REKG_RATE = 250;
/** Verstärkung der R-EKG-Vorschau: x2, x1, x0,5, x0,25 (GAN S. 120) */
export const REKG_AMPS = [2, 1, 0.5, 0.25];
/** Zoomstufen des Langzeit-EKG in mm/s */
export const LZ_SPEEDS = [3.125, 6.25, 12.5, 25, 50];
/** Dauer eines Kurvenfelds der Kaskade (160 mm Breite) */
export const lzRowS = (speed: number) => 160 / speed;

export class RekgUnit {
  constructor(private readonly d: Device) {}

  rekgRecord(ts: number) {
    const rate = REKG_RATE;
    const b = this.d.rekgBuf;
    if (!b) { this.d.rekgBuf = { t0: ts, data: REKG_LEADS.map(() => []) }; return; }
    const n = b.data[0].length;
    const until = Math.floor((ts - b.t0) * rate);
    for (let k = n; k <= until; k++) {
      // Ruhe-EKG in Diagnosebandbreite (Tiefpass Diagnose, GAN S. 167)
      REKG_LEADS.forEach((l, i) => { const v = this.d.monitor.ecg(l, ts - (until - k) / rate, true); b.data[i].push(v === null ? NaN : v); });
    }
    // nur die letzten 12 s behalten
    const keep = 12 * rate, over = b.data[0].length - keep;
    if (over > 0) { b.data.forEach((a) => a.splice(0, over)); b.t0 += over / rate; }
  }

  /** aufgezeichneter Wert einer Ableitung: gespeichertes R-EKG (nach [Start]) oder laufende Vorschau */
  rekgValue(lead: Lead, ts: number): number | null {
    const r = this.d.s.rekg;
    const snap = r.state !== 'preview' ? this.rekgSnap(this.d.einsaetze[0]?.id ?? '', r.nr) : null;
    const src = snap ? { t0: snap.t0, data: snap.data } : this.d.rekgBuf;
    if (!src) return null;
    const i = REKG_LEADS.indexOf(lead);
    const v = src.data[i]?.[Math.round((ts - src.t0) * REKG_RATE)];
    return v === undefined || Number.isNaN(v) ? null : v;
  }

  /** gespeichertes R-EKG (10 s, 12 Ableitungen) */
  rekgSnap(einsatzId: string, nr: number): RekgSnap | null { return this.d.rekgSnaps.get(`${einsatzId}:${nr}`) ?? null; }

  openLz(einsatz = 0) {
    this.d.lzEinsatz = einsatz;
    this.d.s.panel = 'lz';
    this.d.s.lz = { speed: 25, t0: null, active: true };
    this.d.s.focus = null;
  }

  /** Zeitbereich des Einsatzes: frühester und spätester Beginn der Kaskade */
  lzRange(t: number) {
    const e = this.d.einsaetze[this.d.lzEinsatz] ?? this.d.einsaetze[0];
    const from = e?.startMs ?? 0;
    const to = e?.endMs ?? t;
    const latest = Math.max(from, to - 4 * lzRowS(this.d.s.lz.speed) * 1000);
    return { from, latest, to };
  }

  lzZoom(speed: number, t: number) {
    const lz = this.d.s.lz;
    if (lz.t0 !== null) {
      // Zeitpunkt (Beginn der Kaskade) bleibt erhalten
      lz.speed = speed;
      const { latest } = this.lzRange(t);
      if (lz.t0 >= latest) lz.t0 = null;
    } else lz.speed = speed;
  }

  openRekg(t: number) {
    const r = this.d.s.rekg;
    this.d.s.panel = 'rekg';
    r.state = 'preview'; r.since = t; r.amp = 1; r.filter = false; r.editing = false; r.field = 0; this.d.rekgBuf = null;
  }

  /** Vorschau läuft lange genug und das EKG-Kabel liegt an → „Bereit für R-EKG“, [Start] aktiv */
  rekgReady(t: number): boolean {
    const r = this.d.s.rekg;
    return this.d.s.panel === 'rekg' && r.state === 'preview' && this.d.monitor.leadAvailable('II') && t - r.since >= 10_000;
  }

  /** grau dargestellte Softkeys der R-EKG-Ansicht */
  rekgKeyDisabled(label: string, t: number): boolean {
    const o = this.d.s.overlay;
    if (!o && label === 'Verbinden' && this.d.defibMode()) return this.d.comms.btLinks.some((l) => l.kind === 'cpr');
    if (o?.k === 'rekgList') return label === 'ECGmax'; // Option ECGmax nicht freigeschaltet
    if (o?.k === 'list' && o.id === 'webMsg') return (label === '◄' && o.idx <= 0) || (label === '►' && o.idx >= this.d.comms.webMessages.length - 1);
    if (o) return false;
    if (this.d.s.panel !== 'rekg') return false;
    if (label === 'Start') return !this.rekgReady(t);
    return label === 'ECGmax';
  }

  softkeyRekg(label: string, t: number) {
    const s = this.d.s, r = s.rekg;
    if (r.state === 'preview') {
      const i = REKG_AMPS.indexOf(r.amp);
      // geänderte Verstärkung startet die Vorschau erneut (GAN S. 120)
      if (label === 'Ampl+' && i > 0) { r.amp = REKG_AMPS[i - 1]; r.since = t; this.d.rekgBuf = null; }
      if (label === 'Ampl-' && i < REKG_AMPS.length - 1) { r.amp = REKG_AMPS[i + 1]; r.since = t; this.d.rekgBuf = null; }
      if (label === 'Filter') r.filter = !r.filter;
      if (label === 'Abbr.') s.panel = null;
      if (label === 'Start') {
        if (!this.d.monitor.leadAvailable('II')) return this.d.msg(t, 'EKG-Kabel prüf.');
        if (!this.rekgReady(t)) return;
        // das in der Vorschau sichtbare EKG wird angehalten und gespeichert
        const twelve = this.d.monitor.leadAvailable('V1');
        r.frozenAt = t;
        r.nr = (this.d.einsatzInfo(0)?.rekgs.length ?? 0) + 1;
        this.rekgRecord(t / 1000);
        const b = this.d.rekgBuf!, len = 10 * REKG_RATE, from = Math.max(0, b.data[0].length - len);
        this.d.rekgSnaps.set(`${this.d.einsaetze[0]?.id ?? ''}:${r.nr}`, { t0: b.t0 + from / REKG_RATE, rate: REKG_RATE, leads: REKG_LEADS, data: b.data.map((a) => a.slice(from)),
          truth: { rhythm: this.d.physio.state.rhythm, pvcPerMin: this.d.physio.state.pvcPerMin, paced: this.d.physio.capture() } });
        this.d.log.add(t, 'rekg.start', { leads: twelve ? 12 : 6, filter: r.filter ? '0,05 - 40 Hz' : '0,05 - 150 Hz' });
        r.state = 'patient'; r.field = 0; r.editing = false;
      }
      return;
    }
    if (r.state === 'patient') {
      if (label === 'OK') {
        r.editing = false;
        r.state = 'measuring';
        this.d.log.add(t, 'rekg.patient', { nr: r.nr, sex: r.sex, age: r.age });
        this.d.later(t + 2_500, () => { if (s.panel === 'rekg' && r.state === 'measuring') r.state = 'done'; });
      }
      return;
    }
    if (r.state === 'done') {
      if (label === 'Drucken') this.d.print(t, 'R-EKG', this.rekgDetail(r.nr));
      if (label === 'Forts.') { r.state = 'preview'; r.since = t; this.d.rekgBuf = null; } // erneutes Schreiben eines Ruhe-EKG
      if (label === 'Abbr.') s.panel = null;
      if (label === 'Senden') { this.d.sendRekg = { nr: r.nr, einsatz: 0 }; this.d.lists.openList('tmTarget', t); }
      if (label === 'Einst.') {
        // Format und Dauer des Ausdrucks (GAN S. 121): Druckereinstellungen R-EKG
        this.d.cfgBackup = this.d.cfg.snapshot();
        this.d.limitsBackup = JSON.parse(JSON.stringify(this.d.alarms.limits));
        s.overlay = { k: 'config', id: 'Drucker.Kurven', tab: 2, field: 0, editing: false, scroll: 0 };
      }
    }
  }

  /** Druckauftrag für R-EKG Nr. nr des laufenden Einsatzes */
  rekgDetail(nr: number, einsatz = 0): string {
    const e = this.d.einsaetze[einsatz];
    const r = this.d.einsatzInfo(einsatz)?.rekgs.find((x) => x.nr === nr);
    const fmt = r?.leads === 6 ? '12-Kanal, 2x6 (ohne V1-V6)' : '12-Kanal, 2x6';
    return `${einsatz ? 'Kopie · ' : ''}Einsatz ${e?.id ?? ''} · R-EKG ${nr} · ${fmt}, 50 mm/s`;
  }

}
