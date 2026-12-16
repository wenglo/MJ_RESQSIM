/** Konfigurationsdialoge und Kontextmenüs der Parameter- und Kurvenfelder (GAN S. 51–52, Kap. 10). Teil der Device State Engine (device.ts). */
import type { Device } from '../device';
import { AlarmEngine, LimitKey } from '../alarms';
import { IBP_SCALES, LIMIT_RANGES, VIEWS, ViewDef, dialogById } from '../config';
import { CURVE_SIGNALS, CtxRow, ECG_LEADS, IBP_LABELS, PARAM_POOL, ctxRows, curveSignal, ibpChannel, paramLimitKey } from './contextMenu';
import { FocusItem, Overlay } from './types';
import { wrap } from './util';

export class DialogUnit {
  constructor(private readonly d: Device) {}

  configFields(o: Extract<Overlay, { k: 'config' }>): { group: string; locked: boolean; disabled?: boolean; field: import('../config').FieldDef; key: string }[] {
    const d = dialogById(o.id)!;
    if (d.layout === 'limits' && o.tab === 0) {
      return Object.keys(LIMIT_RANGES).flatMap((k) => (['low', 'high'] as const).map((side) => ({
        group: k, locked: false, key: `limit.${k}.${side}`,
        field: { id: `${k}.${side}`, label: side === 'low' ? 'unten' : 'oben', kind: { k: 'num' as const, min: LIMIT_RANGES[k][side][0], max: LIMIT_RANGES[k][side][1], step: LIMIT_RANGES[k].step, coarse: LIMIT_RANGES[k].coarse, allowOff: true }, def: null },
      })));
    }
    if (d.layout === 'views' && o.tab === 2) {
      return VIEWS.map((v, i) => ({ group: v.name, locked: false, key: `view.${i}`, field: { id: `view${i}`, label: v.name, kind: { k: 'check' as const }, def: i === 0 } }));
    }
    const tab = d.tabs[o.tab];
    const groups = [...tab.groups].sort((a, b) => a.col - b.col);
    return groups.flatMap((g) => g.fields.map((f) => ({ group: g.title, locked: !!g.locked, disabled: !!g.license && !this.d.licenses[g.license], field: f, key: `${g.ns ?? d.id}.${f.id}` })));
  }

  configValue(key: string): string | number | boolean | null {
    if (key.startsWith('limit.')) {
      const [, k, side] = key.split('.');
      return this.d.alarms.limits[k as LimitKey][side as 'low' | 'high'];
    }
    if (key.startsWith('view.')) return Number(key.slice(5)) === this.d.s.view;
    return this.d.cfg.get(key);
  }

  configPress(o: Extract<Overlay, { k: 'config' }>, t: number) {
    const f = this.configFields(o)[o.field];
    if (!f) return;
    if (f.locked && this.d.s.user !== 'BETREIBER') return this.d.msg(t, 'Nur für Anwender BETREIBER');
    if (f.disabled) return this.d.msg(t, 'Option nicht freigeschaltet');
    if (f.key.startsWith('view.')) { this.d.s.view = Number(f.key.slice(5)); return; }
    if (f.field.kind.k === 'check') { this.d.cfg.set(f.key, !this.d.cfg.get(f.key)); return; }
    if (f.field.kind.k === 'action') {
      if (f.field.id === 'reset') this.d.msg(t, 'Kurven zurückgesetzt');
      return;
    }
    o.editing = !o.editing;
  }

  configRotate(o: Extract<Overlay, { k: 'config' }>, delta: number, t: number) {
    const fields = this.configFields(o);
    if (!o.editing) { o.field = wrap(o.field + delta, fields.length); return; }
    const f = fields[o.field];
    const k = f.field.kind;
    const cur = this.configValue(f.key);
    if (k.k === 'enum') {
      const i = k.options.indexOf(String(cur));
      this.d.cfg.set(f.key, k.options[Math.max(0, Math.min(k.options.length - 1, i + delta))]);
    } else if (k.k === 'num') {
      // grober Schritt oberhalb einer Schwelle (z. B. IBD: 1 mmHg bis 30, darüber 5 mmHg; GAN Tab. 7-13)
      const c = Number(cur);
      const step = k.coarse && (delta > 0 ? c >= k.coarse[0] : c > k.coarse[0]) ? k.coarse[1] : k.step;
      let v: number | null = cur === null ? (delta > 0 ? k.min : null) : c + delta * step;
      if (v !== null && v < k.min) v = k.allowOff ? null : k.min;
      if (v !== null) v = Math.min(k.max, Math.round(v * 10) / 10);
      if (f.key.startsWith('limit.')) {
        const [, lk, side] = f.key.split('.');
        const lim = this.d.alarms.limits[lk as LimitKey];
        // Grenzen dürfen sich nicht überschneiden (GAN S. 174)
        if (v !== null && side === 'low' && lim.high !== null && v >= lim.high) return;
        if (v !== null && side === 'high' && lim.low !== null && v <= lim.low) return;
        lim[side as 'low' | 'high'] = v;
      } else this.d.cfg.set(f.key, v);
    }
    void t;
  }

  configClose(ok: boolean, t: number) {
    const o = this.d.s.overlay;
    if (o?.k !== 'config') return;
    if (!ok) {
      if (this.d.cfgBackup) this.d.cfg.restore(this.d.cfgBackup);
      if (this.d.limitsBackup) this.d.alarms.limits = this.d.limitsBackup as AlarmEngine["limits"];
    } else {
      this.d.log.add(t, 'config.ok', { dialog: o.id });
      this.applyConfig();
    }
    this.d.s.overlay = null;
  }

  applyConfig() {
    const c = String(this.d.cfg.get('System.Einstellungen.colors'));
    if (c === 'Standard' || c === 'Invertiert' || c === 'Nacht') this.d.s.colors = c;
    this.d.monitor.nibd.intervalMin = parseInt(String(this.d.cfg.get('NIBD.Einstellungen.interval'))) || 5;
  }

  // ════════════════════ Kontextmenüs ════════════════════
  ctxTarget(o: Extract<Overlay, { k: 'ctx' }>): FocusItem {
    const [kind, id] = o.target.split(':');
    return { kind: kind as 'param' | 'curve', id };
  }

  ctxRowsFor(o: Extract<Overlay, { k: 'ctx' }>): CtxRow[] {
    if (o.target === 'param:Stoppuhr') return [{ label: 'Stoppuhr', kind: 'signal', editable: false }, { label: this.d.s.stopwatch.running ? 'Stopp' : 'Start', kind: 'swToggle', editable: false }, { label: 'Zurücksetzen', kind: 'swReset', editable: false }];
    return ctxRows(this.ctxTarget(o), this.d.cfg, this.d.alarms, this.d.ibpLabels);
  }

  ctxList(o: Extract<Overlay, { k: 'ctx' }>) {
    return this.ctxRowsFor(o).map((r) => r.label);
  }

  ctxPress(o: Extract<Overlay, { k: 'ctx' }>, t: number) {
    const target = this.ctxTarget(o);
    const row = this.ctxRowsFor(o)[o.idx];
    if (!row) return;
    // veränderbare Zeile: Drücken startet/beendet die Änderung mit dem Drehrad (GAN S. 52)
    if (row.editable) { o.editing = !o.editing; return; }
    const sw = this.d.s.stopwatch;
    switch (row.kind) {
      case 'swToggle':
        if (sw.running) { sw.accMs += t - sw.startedAt; sw.running = false; } else { sw.running = true; sw.startedAt = t; }
        this.d.log.add(t, 'stopwatch', { action: row.label });
        break;
      case 'swReset': sw.accMs = 0; sw.startedAt = t; this.d.log.add(t, 'stopwatch', { action: row.label }); break;
      case 'alarm': {
        const lk = paramLimitKey(target.id === 'MAD' ? 'NIBD' : target.id);
        if (lk) {
          // NIBD- und IBD-Feld: systolische und diastolische Grenze gemeinsam
          const keys: LimitKey[] = lk.endsWith('sys') ? [lk, lk.replace('sys', 'dia') as LimitKey] : [lk];
          this.d.alarms.setParamAlarm(keys, !this.d.alarms.limits[lk].on);
          this.d.log.add(t, 'alarm.paramToggle', { param: target.id, on: this.d.alarms.limits[lk].on });
        }
        break;
      }
      case 'autoLimits': this.d.alarms.autoLimits(this.d.monitor.measured); this.d.msg(t, 'Alarmgrenzen gesetzt'); break;
      case 'ibpCal': this.d.ibpCalibrate(Number(target.id[1]), t); break;
      case 'vtvf': {
        const on = !this.d.cfg.get('Alarme.Einstellungen.vtvf');
        this.d.cfg.set('Alarme.Einstellungen.vtvf', on);
        this.d.log.add(t, 'alarm.vtvf', { on });
        break;
      }
      case 'f20': this.d.cfg.set('EKG.Einstellungen.f20', !this.d.cfg.get('EKG.Einstellungen.f20')); break;
      case 'autoCurve': this.d.cfg.set('Oximetrie.Einstellungen.autoCurve', !this.d.cfg.get('Oximetrie.Einstellungen.autoCurve')); break;
    }
    this.d.s.overlay = null;
  }

  /** Kurve/Parameter im Feld ersetzen (Anwendereinstellung, gilt für den laufenden Einsatz) */
  replaceField(o: Extract<Overlay, { k: 'ctx' }>, next: string, t: number) {
    const target = this.ctxTarget(o);
    const v = { ...this.d.view() };
    const arr = target.kind === 'param' ? [...v.params] : [...v.curves];
    const pos = arr.indexOf(target.id);
    if (pos < 0 || next === target.id) return;
    arr[pos] = next;
    if (target.kind === 'param') v.params = arr; else v.curves = arr;
    this.applyView(v);
    o.target = `${target.kind}:${next}`;
    this.d.log.add(t, 'view.fieldChange', { from: target.id, to: next });
  }

  ctxRotate(o: Extract<Overlay, { k: 'ctx' }>, delta: number, t: number) {
    const rows = this.ctxRowsFor(o);
    if (!o.editing) { o.idx = wrap(o.idx + delta, rows.length); return; }
    const target = this.ctxTarget(o);
    const step = <T extends string>(opts: readonly T[], cur: string) => opts[(Math.max(0, opts.indexOf(cur as T)) + delta + opts.length * 4) % opts.length];
    const cycle = (key: string, opts: string[]) => this.d.cfg.set(key, step(opts, String(this.d.cfg.get(key))));
    // Werte, die schon in einem anderen Feld der Ansicht stehen, überspringen – sonst stünde z. B. SpO2 doppelt
    // und spätere Änderungen träfen das andere Feld
    const v = this.d.view();
    const taken = new Set((target.kind === 'param' ? [...v.params, ...(v.vparams ?? [])] : v.curves).filter((x) => x !== target.id));
    const stepFree = <T extends string>(opts: readonly T[], cur: string, map: (x: T) => string = (x) => x): T | null => {
      const dir = Math.sign(delta);
      let i = Math.max(0, opts.indexOf(cur as T));
      for (let n = Math.abs(delta), guard = 0; n > 0 && guard < opts.length * Math.abs(delta) + opts.length; guard++) {
        i = (i + dir + opts.length) % opts.length;
        if (opts[i] === cur) return null;
        if (!taken.has(map(opts[i]))) n--;
      }
      return taken.has(map(opts[i])) ? null : opts[i];
    };
    const sig = curveSignal(target.id);
    switch (rows[o.idx]?.kind) {
      case 'signal':
        if (target.kind === 'param') { const n = stepFree(PARAM_POOL, target.id); return n ? this.replaceField(o, n, t) : undefined; }
        {
          const asCurve = (x: string) => (x === 'EKG' ? 'II/DE' : x);
          // EKG ist frei, solange irgendeine Ableitung frei ist; dann die erste freie nehmen
          const freeLead = ECG_LEADS.find((l) => !taken.has(l));
          const next = stepFree(CURVE_SIGNALS, sig, (x) => (x === 'EKG' ? (freeLead ?? 'II/DE') : x));
          if (!next) return;
          return this.replaceField(o, next === 'EKG' ? (freeLead ?? asCurve(next)) : next, t);
        }
      case 'lead': { const n = stepFree(ECG_LEADS, target.id); return n ? this.replaceField(o, n, t) : undefined; }
      case 'speed':
        if (ibpChannel(sig)) return cycle('IBD.Einstellungen.speed', ['12,5 mm/s', '25 mm/s', '50 mm/s']);
        if (sig === 'CO2') return cycle('CO2.Einstellungen.speed', ['3,13 mm/s', '6,25 mm/s', '12,5 mm/s']);
        return cycle(sig === 'Pleth' ? 'Oximetrie.Einstellungen.speed' : 'EKG.Einstellungen.speed', ['12,5 mm/s', '25 mm/s', '50 mm/s']);
      case 'amp': return cycle('EKG.Einstellungen.amp', ['x0,5', 'x1', 'x2', 'x4']);
      case 'scale':
        if (ibpChannel(target.id)) return cycle(`IBD.Einstellungen.scale${target.id[1]}`, IBP_SCALES);
        return cycle('CO2.Einstellungen.scale', ['0 - 40', '0 - 60', '0 - 80', '0 - 100']);
      case 'ibpLabel': {
        const i = Number(target.id[1]) - 1;
        this.d.ibpLabels[i] = step(IBP_LABELS, this.d.ibpLabels[i]);
        return void this.d.log.add(t, 'ibp.label', { ch: i + 1, label: this.d.ibpLabels[i] });
      }
    }
  }

  /** Einstellungen des Anwenders gelten nur für den laufenden Einsatz (GAN S. 31) */
  applyView(v: ViewDef) {
    if (this.d.s.mode === 'monitor') this.d.views[this.d.s.view] = v;
    else if (this.d.s.mode === 'pacer') this.d.viewPacer = v;
    else this.d.viewDefi = v;
  }

}
