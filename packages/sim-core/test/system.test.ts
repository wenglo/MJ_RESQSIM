/**
 * Systemtest: jede Funktion über den echten Bedienweg (Drehrad, Softkeys, Tasten) und Randfälle.
 * Nach jedem Schritt wird geprüft, dass der Gerätezustand gültig bleibt (keine Ausnahme, keine NaN-Messwerte,
 * Menüindizes im Bereich, keine doppelten Felder in der Ansicht).
 */
import { describe, expect, it } from 'vitest';
import {
  Simulator, MAIN_MENU, DIALOGS, dialogById, ctxRows, PARAM_POOL, CURVE_SIGNALS, ECG_LEADS, RHYTHMS, CONTROLS,
  DEFAULT_SENSORS, type Device, type Lead,
} from '../src';

type Sim = Simulator;
let T = 0;
const tick = (sim: Sim, ms: number, step = 50) => { const end = T + ms; for (; T < end; T += step) sim.tick(T); sim.tick(T); };
const down = (sim: Sim, c: any) => sim.feed({ kind: 'down', control: c, t: T, source: 'test' });
const up = (sim: Sim, c: any) => sim.feed({ kind: 'up', control: c, t: T, source: 'test' });
const press = (sim: Sim, c: any, holdMs = 100) => { down(sim, c); tick(sim, holdMs); up(sim, c); tick(sim, 100); };
const rot = (sim: Sim, delta: number) => { sim.feed({ kind: 'rotate', delta, t: T, source: 'test' }); tick(sim, 60); };
function boot(): Sim {
  T = 0;
  const sim = new Simulator();
  press(sim, 'POWER', 150);
  tick(sim, 6500, 100);
  return sim;
}
const MENU = MAIN_MENU.value;

/** Gerätezustand gültig? */
function check(sim: Sim, where: string) {
  const d: Device = sim.device;
  const m = d.monitor.measured;
  for (const [k, v] of Object.entries(m)) {
    if (typeof v === 'number') expect(Number.isFinite(v), `${where}: measured.${k}=${v}`).toBe(true);
  }
  for (const v of m.ibp) if (v) expect(Number.isFinite(v.sys + v.dia + v.mean), `${where}: ibp`).toBe(true);
  const o = d.s.overlay;
  if (o?.k === 'ctx') expect(o.idx, `${where}: ctx idx`).toBeLessThan(Math.max(1, d.ctxRowsFor(o).length));
  if (o?.k === 'config') {
    const dlg = dialogById(o.id);
    expect(dlg, `${where}: dialog ${o.id}`).toBeTruthy();
    expect(o.tab, `${where}: tab`).toBeLessThan(dlg!.tabs.length);
    const n = d.configFields(o).length;
    if (n) expect(o.field, `${where}: field`).toBeLessThan(n);
  }
  if (o?.k === 'list') {
    const n = d.listRows(o).length;
    if (n) expect(o.idx, `${where}: list idx`).toBeLessThan(n);
    if (o.edit) expect(o.edit.value.length).toBeLessThanOrEqual(o.edit.max);
    expect(d.listKeys(o)).toHaveLength(7);
  }
  if (o?.k === 'mainMenu') {
    expect(o.idx).toBeLessThan(MENU.length);
    if (o.sub !== null) expect(o.subIdx).toBeLessThan(MENU[o.sub].children.length);
  }
  const v = d.view();
  expect(new Set(v.curves).size, `${where}: doppelte Kurve ${v.curves}`).toBe(v.curves.length);
  expect(new Set(v.params).size, `${where}: doppelter Parameter ${v.params}`).toBe(v.params.length);
  expect(d.softkeyLabels()).toHaveLength(7);
  expect(['monitor', 'aed', 'manual', 'pacer']).toContain(d.s.mode);
  expect(d.alarms.history.length).toBeLessThanOrEqual(256);
  if (d.s.power === 'on') for (const l of ['I', 'II', 'III', 'aVR', 'V1', 'DE'] as Lead[]) {
    const e = d.monitor.ecg(l, T / 1000);
    if (e !== null) expect(Number.isFinite(e), `${where}: ecg ${l}`).toBe(true);
  }
  for (const id of v.curves) expect(typeof d.curveHasSignal(id, T / 1000)).toBe('boolean');
}

describe('Hauptmenü: jeder Menüpunkt über das Drehrad', () => {
  for (const [i, menu] of MENU.entries()) {
    for (const [j, item] of menu.children.entries()) {
      it(`${menu.label} ► ${item}`, () => {
        const sim = boot();
        const d = sim.device;
        press(sim, 'ENC');
        expect(d.s.overlay).toMatchObject({ k: 'mainMenu' });
        rot(sim, i);
        press(sim, 'ENC');
        expect(d.s.overlay).toMatchObject({ k: 'mainMenu', sub: i });
        if (j) rot(sim, j);
        const commsState = () => JSON.stringify([d.comms.tm, d.comms.bt, d.comms.offline, d.comms.rekgTx, d.comms.btLinks.length])
        const before = { panel: d.s.panel, msg: d.s.message?.text, prints: d.s.printer.jobs.length, nibd: d.monitor.nibd.phase, comms: commsState() };
        press(sim, 'ENC');
        check(sim, `${menu.label}.${item}`);
        // sichtbare Wirkung: Dialog/Abfrage/Anzeige, Meldung, Ausdruck, Messung oder Kalibrierung
        const o = d.s.overlay;
        const effect = (o && o.k !== 'mainMenu') || d.s.panel !== before.panel || (d.s.message && d.s.message.text !== before.msg)
          || d.monitor.nibd.phase !== before.nibd || d.s.printer.jobs.length !== before.prints || d.s.printer.running
          || /Kalibrierung/.test(item) || (menu.label === 'NIBD' && item === 'Start') || commsState() !== before.comms;
        expect(effect, `${menu.label} ► ${item}: keine sichtbare Wirkung`).toBeTruthy();
        // jede Funktion ist nach Handbuch umgesetzt – kein Platzhalter
        expect(d.s.message?.text ?? '', `${menu.label} ► ${item}`).not.toMatch(/nicht nachgebildet/);
        expect(d.log.all().filter((e) => e.type === 'sim.unhandledMenu').map((e) => (e.data as { what: string }).what), `${menu.label} ► ${item}`).toEqual([]);
        if (o?.k === 'config') expect(dialogById(o.id), o.id).toBeTruthy();
        tick(sim, 1500);
        check(sim, `${menu.label}.${item} +1,5 s`);
        // was auch immer offen ist: HOME führt zurück auf den Startbildschirm, ohne Fehler
        press(sim, 'HOME');
        tick(sim, 500);
        check(sim, `${menu.label}.${item} HOME`);
      });
    }
  }
});

describe('Konfigurationsdialoge: jedes Feld jedes Reiters', () => {
  it('keine doppelten Feldkennungen innerhalb eines Dialogs (sonst überschreiben sich die Werte)', () => {
    for (const dlg of DIALOGS) {
      // gespeichert wird unter <Namensraum der Gruppe oder Dialog>.<Feld>
      const ids = dlg.tabs.flatMap((t) => t.groups.flatMap((g) => g.fields.map((f) => `${(g as { ns?: string }).ns ?? dlg.id}.${f.id}`)));
      const dup = ids.filter((x, i) => ids.indexOf(x) !== i);
      expect(dup, dlg.id).toEqual([]);
    }
  });
  for (const dlg of DIALOGS) {
    it(`${dlg.id}: alle Felder ändern, [Abbr.] stellt alles wieder her`, () => {
      const sim = boot();
      const d = sim.device;
      d.s.user = 'BETREIBER'; // auch gesperrte Felder bearbeiten
      const before = JSON.stringify([...d.cfg.snapshot()]);
      const limitsBefore = JSON.stringify(d.alarms.limits);
      for (let tab = 0; tab < dlg.tabs.length; tab++) {
        d.s.overlay = { k: 'config', id: dlg.id, tab, field: 0, editing: false, scroll: 0 };
        (d as any).cfgBackup ??= d.cfg.snapshot();
        (d as any).limitsBackup ??= JSON.parse(limitsBefore);
        const fields = d.configFields(d.s.overlay as any);
        for (let f = 0; f < fields.length; f++) {
          const o = d.s.overlay as Extract<typeof d.s.overlay, { k: 'config' }>;
          if (o?.k !== 'config') break;
          o.field = f;
          press(sim, 'ENC'); // bearbeiten
          rot(sim, 1); rot(sim, 1); rot(sim, -1);
          press(sim, 'ENC'); // übernehmen
          const fd = fields[f];
          const val = (d as any).configValue(fd.key);
          if (fd.field.kind.k === 'enum' && val !== null && val !== undefined) expect(fd.field.kind.options, `${fd.key}=${val}`).toContain(String(val));
          if (fd.field.kind.k === 'num' && val !== null && val !== undefined) {
            expect(Number(val), fd.key).toBeGreaterThanOrEqual(fd.field.kind.min);
            expect(Number(val), fd.key).toBeLessThanOrEqual(fd.field.kind.max);
          }
          check(sim, `${dlg.id} tab ${tab} field ${f}`);
        }
      }
      // [Abbr.] = Softkey 5 im Konfigurationsdialog
      expect(d.softkeyLabels()[4]).toBe('Abbr.');
      press(sim, 'SK5');
      expect(d.s.overlay).toBeNull();
      expect(JSON.stringify([...d.cfg.snapshot()])).toBe(before);
      expect(JSON.stringify(d.alarms.limits)).toBe(limitsBefore);
    });
  }
  it('Alarmgrenzen: untere Grenze kann die obere nicht überholen; [OK] übernimmt', () => {
    const sim = boot();
    const d = sim.device;
    (d as any).openSubmenu('Alarme', 'Grenzen', T);
    const o = d.s.overlay as any;
    const fields = d.configFields(o);
    o.field = fields.findIndex((f) => f.key === 'limit.HF.low');
    press(sim, 'ENC');
    for (let k = 0; k < 60; k++) rot(sim, 1);
    press(sim, 'ENC');
    expect(d.alarms.limits.HF.low!).toBeLessThan(d.alarms.limits.HF.high!);
    const low = d.alarms.limits.HF.low;
    press(sim, 'SK6'); // OK
    expect(d.s.overlay).toBeNull();
    expect(d.alarms.limits.HF.low).toBe(low);
    // ganz nach unten: Grenze aus („--“)
    (d as any).openSubmenu('Alarme', 'Grenzen', T);
    const o2 = d.s.overlay as any;
    o2.field = d.configFields(o2).findIndex((f) => f.key === 'limit.SpO2.low');
    press(sim, 'ENC');
    for (let k = 0; k < 60; k++) rot(sim, -1);
    press(sim, 'ENC');
    expect(d.alarms.limits.SpO2.low).toBeNull();
  });
});

describe('Kontextmenüs: jeder Parameter und jede Kurve, jede Zeile', () => {
  const ids = [...PARAM_POOL.map((p) => ['param', p] as const), ...[...CURVE_SIGNALS.filter((c) => c !== 'EKG'), ...ECG_LEADS].map((c) => ['curve', c] as const)];
  for (const [kind, id] of ids) {
    it(`${kind} ${id}`, () => {
      const sim = boot();
      const d = sim.device;
      d.monitor.setSensors({ ibp: ['art', 'cvp', 'icp', 'art'], cprSensor: true, temp1: true, temp2: true }, T / 1000);
      // Feld in die Ansicht bringen
      const v = d.view();
      if (kind === 'param' && !v.params.includes(id)) (d as any).applyView({ ...v, params: [id, ...v.params.filter((x) => x !== id).slice(1)] });
      if (kind === 'curve' && !v.curves.includes(id)) (d as any).applyView({ ...v, curves: [v.curves[0] === id ? v.curves[0] : id, ...v.curves.filter((x) => x !== id).slice(1)] });
      const target = `${kind}:${id}`;
      const rows = ctxRows({ kind, id }, d.cfg, d.alarms, d.ibpLabels);
      expect(rows.length).toBeGreaterThan(0);
      for (let r = 0; r < rows.length; r++) {
        d.s.overlay = { k: 'ctx', target, idx: r, editing: false };
        const row = d.ctxRowsFor(d.s.overlay as any)[r];
        press(sim, 'ENC');
        check(sim, `${target} row ${row.label}`);
        const o = d.s.overlay as any;
        if (row.editable && o?.k === 'ctx' && o.editing) {
          rot(sim, 1); check(sim, `${target} ${row.label} +1`);
          rot(sim, -1); check(sim, `${target} ${row.label} -1`);
          rot(sim, 3); check(sim, `${target} ${row.label} +3`);
          press(sim, 'ENC');
        }
        press(sim, 'HOME');
        check(sim, `${target} row ${r} HOME`);
      }
    });
  }
});

describe('Modi und Softkeys', () => {
  for (const mode of ['MONITOR', 'AED', 'MANUAL', 'PACER'] as const) {
    it(`${mode}: jeder Softkey zweimal, dann HOME`, () => {
      const sim = boot();
      const d = sim.device;
      d.monitor.setSensors({ padsContact: true }, T / 1000);
      press(sim, mode);
      tick(sim, 1000);
      // Zugangscode Manuell / Bestätigungen: mit Ziffern-Softkeys durchtippen
      if (d.s.overlay?.k === 'pin') for (let k = 0; k < 4; k++) press(sim, 'SK1');
      if (d.s.overlay?.k === 'image') press(sim, d.softkeyLabels().indexOf('OK') >= 0 ? `SK${d.softkeyLabels().indexOf('OK') + 1}` : 'ENC');
      for (let k = 1; k <= 7; k++) {
        for (let rep = 0; rep < 2; rep++) {
          press(sim, `SK${k}`);
          tick(sim, 300);
          check(sim, `${mode} SK${k} #${rep}`);
          rot(sim, 1);
          check(sim, `${mode} SK${k} #${rep} rot`);
        }
        tick(sim, 2500);
        press(sim, 'HOME');
        tick(sim, 200);
        check(sim, `${mode} SK${k} HOME`);
      }
    });
  }
  it('alle Tasten kurz und lang in jedem Modus', () => {
    const sim = boot();
    for (const mode of ['MONITOR', 'AED', 'MANUAL', 'PACER', 'MONITOR'] as const) {
      press(sim, mode);
      tick(sim, 500);
      for (const c of CONTROLS) {
        if (c === 'POWER' || c === 'SHOCK') continue;
        press(sim, c);
        tick(sim, 200);
        check(sim, `${mode} ${c} kurz`);
        if (['ALARM', 'EVENT', 'MONITOR', 'EINSATZ', 'HOME'].includes(c)) {
          press(sim, c, 3300);
          check(sim, `${mode} ${c} lang`);
        }
        press(sim, 'HOME');
        if (sim.device.s.locked) press(sim, 'HOME', 3300); // Eingabesperre per HOME lang wieder lösen
      }
    }
  });
});

describe('Rhythmen × Modi', () => {
  for (const r of RHYTHMS) {
    it(`${r.id}: Monitor, AED, Schrittmacher – Messwerte gültig`, () => {
      const sim = boot();
      const d = sim.device;
      d.monitor.setSensors({ padsContact: true, ibp: ['art', 'cvp', 'none', 'none'], cprSensor: true }, T / 1000);
      d.monitor.ibpCalibrate(1, T / 1000); d.monitor.ibpCalibrate(2, T / 1000);
      d.physio.set({ rhythm: r.id }, T / 1000);
      tick(sim, 12000, 100);
      check(sim, `${r.id} monitor`);
      d.physio.set({ cpr: true }, T / 1000);
      tick(sim, 4000, 100);
      check(sim, `${r.id} CPR`);
      d.physio.set({ cpr: false }, T / 1000);
      press(sim, 'AED');
      tick(sim, 15000, 100);
      check(sim, `${r.id} AED`);
      press(sim, 'PACER');
      tick(sim, 3000, 100);
      check(sim, `${r.id} pacer`);
    });
  }
});

describe('Randfälle', () => {
  it('alle Sensoren ab und wieder an, mitten in laufenden Messungen', () => {
    const sim = boot();
    const d = sim.device;
    d.monitor.setSensors({ nibdCuff: true, ibp: ['art', 'none', 'none', 'none'], temp1: true, cprSensor: true }, T / 1000);
    d.monitor.ibpCalibrate(1, T / 1000);
    d.monitor.nibdStart(T / 1000);
    tick(sim, 3000);
    d.monitor.setSensors({ ecg4: false, ecg6: false, spo2: false, co2: false, nibdCuff: false, temp1: false, cprSensor: false, ibp: ['none', 'none', 'none', 'none'], pads: 'none' }, T / 1000);
    tick(sim, 40000, 100);
    check(sim, 'alles ab');
    expect(d.monitor.measured.hf).toBeNull();
    expect(d.monitor.measured.spo2).toBeNull();
    expect(d.monitor.measured.etco2).toBeNull();
    d.monitor.setSensors({ ...DEFAULT_SENSORS, nibdCuff: true }, T / 1000);
    tick(sim, 15000, 100);
    check(sim, 'alles wieder an');
    expect(d.monitor.measured.hf).not.toBeNull();
    expect(d.monitor.measured.spo2).not.toBeNull();
  });
  it('Extremwerte des Instruktors bleiben physiologisch begrenzt und brechen nichts', () => {
    const sim = boot();
    const d = sim.device;
    for (const p of [
      { hr: 0, sys: 0, dia: 0, spo2: 0, etco2: 0, rr: 0, temp1: 5 },
      { hr: 400, sys: 400, dia: 300, spo2: 150, etco2: 200, rr: 200, temp1: 60, perfusionIndex: 50 },
      { hr: -10, sys: -50, dia: -50, cvp: -50, icp: -10, temp1: -20 },
    ]) {
      d.physio.set(p as any, T / 1000);
      tick(sim, 12000, 100);
      check(sim, JSON.stringify(p));
    }
  });
  it('Alarmhistorie läuft bei vielen Alarmen nicht über (max. 256 Einträge, GAN S. 29)', () => {
    const sim = boot();
    const d = sim.device;
    for (let k = 0; k < 150; k++) {
      d.monitor.setSensors({ spo2: k % 2 === 0, co2: k % 3 === 0 }, T / 1000);
      tick(sim, 6000, 200);
      d.alarms.acknowledgeTop();
    }
    expect(d.alarms.history.length).toBeLessThanOrEqual(256);
    check(sim, 'viele Alarme');
  });
  it('Aus- und Einschalten mitten in Laden, NIBD und Kalibrierung', () => {
    const sim = boot();
    const d = sim.device;
    d.monitor.setSensors({ padsContact: true, nibdCuff: true, ibp: ['art', 'none', 'none', 'none'] }, T / 1000);
    press(sim, 'MANUAL'); tick(sim, 300);
    if (d.s.overlay?.k === 'pin') for (let k = 0; k < 4; k++) press(sim, 'SK1');
    press(sim, 'CHARGE');
    d.monitor.nibdStart(T / 1000);
    d.monitor.ibpCalibrate(1, T / 1000);
    tick(sim, 1000);
    down(sim, 'POWER'); tick(sim, 8500, 100); up(sim, 'POWER'); tick(sim, 4000, 100); // Notabschaltung
    expect(d.s.power).toBe('off');
    press(sim, 'POWER', 150); tick(sim, 7000, 100);
    expect(d.s.power).toBe('on');
    expect(d.s.mode).toBe('monitor');
    expect(d.monitor.nibd.phase).toBe('idle');
    expect(d.monitor.ibpStatus(1)).toBe('noncal');
    check(sim, 'nach Neustart');
  });
  it('Zufallsbedienung (4 × 1500 Schritte) mit Instruktor-Eingriffen: Zustand bleibt gültig', () => {
    for (const seed of [1, 7, 42, 1234]) {
      const sim = boot();
      const d = sim.device;
      let x = seed;
      const rnd = () => ((x = (Math.imul(x, 1103515245) + 12345) >>> 0) / 4294967296);
      const pick = <U>(a: readonly U[]) => a[Math.floor(rnd() * a.length)];
      const keys = CONTROLS.filter((c) => c !== 'POWER');
      for (let step = 0; step < 1500; step++) {
        const r = rnd();
        if (r < 0.3) rot(sim, pick([-3, -2, -1, 1, 1, 2, 3]));
        else if (r < 0.45) press(sim, 'ENC');
        else if (r < 0.7) press(sim, `SK${1 + Math.floor(rnd() * 7)}`);
        else if (r < 0.82) press(sim, pick(keys), rnd() < 0.15 ? 3300 : 100);
        else if (r < 0.9) d.physio.set({ rhythm: pick(RHYTHMS).id, hr: 20 + rnd() * 200, sys: 50 + rnd() * 180, cpr: rnd() < 0.2 } as any, T / 1000);
        else if (r < 0.97) d.monitor.setSensors({
          ecg4: rnd() < 0.8, spo2: rnd() < 0.8, co2: rnd() < 0.8, nibdCuff: rnd() < 0.6, padsContact: rnd() < 0.6,
          electrodesOff: rnd() < 0.2 ? [pick(['R', 'L', 'F', 'N'])] : [], ibp: [pick(['none', 'art', 'cvp', 'icp'] as const), 'none', 'none', 'none'],
        }, T / 1000);
        else if (rnd() < 0.5) press(sim, 'POWER', 150);
        else { d.monitor.ibpCalibrate(1, T / 1000); d.monitor.nibdStart(T / 1000); }
        tick(sim, 50 + Math.floor(rnd() * 600));
        if (d.s.power === 'off' && rnd() < 0.5) { tick(sim, 3500); press(sim, 'POWER', 150); tick(sim, 6500, 100); }
        if (d.s.locked) press(sim, 'HOME', 3300);
        check(sim, `seed ${seed} step ${step}`);
      }
    }
  }, 120_000);
});
