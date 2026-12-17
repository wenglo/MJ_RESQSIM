/**
 * Instruktor-Oberfläche. Wird auf der Geräteseite (lokal) und auf instructor.html (Handy/Tablet)
 * gleich aufgebaut; nur die Anbindung (api) unterscheidet sich.
 */
import { RHYTHMS, RhythmId } from '@resqsim/sim-core';
import type { Command, Snapshot } from '@resqsim/web-shared/control';
import { padsChoice, padsCommand } from '@resqsim/web-shared/control';

export interface PanelApi {
  get(): Snapshot | null;
  send(c: Command): void;
}

export function buildPanel(root: HTMLElement, api: PanelApi, opts: { compact?: boolean } = {}) {
  const refreshers: (() => void)[] = [];
  const h = <K extends keyof HTMLElementTagNameMap>(tag: K, attrs: Record<string, string> = {}, ...kids: (Node | string)[]) => {
    const el = document.createElement(tag);
    for (const [k, v] of Object.entries(attrs)) el.setAttribute(k, v);
    el.append(...kids);
    return el;
  };
  const section = (title: string, open = true) => {
    const s = h('details', open ? { open: '' } : {}, h('summary', {}, title));
    root.appendChild(s);
    return s;
  };
  const S = () => api.get();
  /** Wert nicht überschreiben, während der Instruktor das Element bedient */
  const busy = (el: Element) => document.activeElement === el;

  const slider = (parent: HTMLElement, label: string, min: number, max: number, step: number, get: (s: Snapshot) => number, set: (v: number) => Command) => {
    const inp = h('input', { type: 'range', min: String(min), max: String(max), step: String(step) }) as HTMLInputElement;
    const out = h('output');
    inp.addEventListener('input', () => { out.textContent = inp.value; api.send(set(Number(inp.value))); });
    parent.appendChild(h('label', {}, h('span', {}, label), inp, out));
    refreshers.push(() => { const s = S(); if (!s || busy(inp)) return; const v = get(s); inp.value = String(v); out.textContent = String(Math.round(v * 100) / 100); });
  };
  const check = (parent: HTMLElement, label: string, get: (s: Snapshot) => boolean, set: (v: boolean) => Command) => {
    const inp = h('input', { type: 'checkbox' }) as HTMLInputElement;
    inp.addEventListener('change', () => api.send(set(inp.checked)));
    parent.appendChild(h('label', { class: 'chk' }, inp, label));
    refreshers.push(() => { const s = S(); if (s && !busy(inp)) inp.checked = get(s); });
  };
  const select = (parent: HTMLElement, label: string, options: [string, string][], get: (s: Snapshot) => string, set: (v: string) => Command) => {
    const sel = h('select') as HTMLSelectElement;
    for (const [v, t] of options) sel.appendChild(h('option', { value: v }, t));
    sel.addEventListener('change', () => api.send(set(sel.value)));
    parent.appendChild(h('label', {}, h('span', {}, label), sel));
    refreshers.push(() => { const s = S(); if (s && !busy(sel)) sel.value = get(s); });
  };
  const buttons = (parent: HTMLElement, items: [string, () => Command][]) => {
    const row = h('div', { class: 'btns' });
    for (const [label, cmd] of items) {
      const b = h('button', {}, label);
      b.addEventListener('click', () => api.send(cmd()));
      row.appendChild(b);
    }
    parent.appendChild(row);
  };

  // ─── Status des Geräts (was die Teilnehmer gerade sehen) ───
  const stat = section('Gerätestatus');
  const statBox = h('div', { class: 'stat' });
  stat.appendChild(statBox);
  refreshers.push(() => {
    const s = S();
    if (!s) { statBox.textContent = 'Keine Verbindung zum Gerät'; return; }
    const d = s.display;
    const v = (x: number | null) => (x === null ? '--' : String(x));
    statBox.innerHTML = '';
    statBox.append(
      h('div', {}, h('b', {}, d.power === 'off' ? 'AUS' : d.mode.toUpperCase()), d.alarm ? h('span', { class: 'alarm' }, ` ⚠ ${d.alarm}`) : ''),
      h('div', {}, `HF ${v(d.hf)} · SpO2 ${v(d.spo2)} · PP ${v(d.pp)} · CO2 ${v(d.etco2)} · AF ${v(d.af)}`),
      h('div', {}, `NIBD ${d.nibd ?? '--'}`),
      h('div', {}, d.mode === 'pacer' ? `Pacer ${d.pacer.mode} ${d.pacer.rate}/min ${d.pacer.ma} mA` : `Defi ${d.energy} J · ${d.defiPhase} · Schocks ${d.shocks} · Metronom ${d.metronome}`),
    );
  });

  // ─── Schnellwahl ───
  const quick = section('Schnellwahl Szenario');
  buttons(quick, [
    ['Normal', () => ({ t: 'patientReset' })],
    ['VF', () => ({ t: 'patient', p: { rhythm: 'VF', pulse: false, spo2: 70, etco2: 12, rr: 0 } })],
    ['pVT', () => ({ t: 'patient', p: { rhythm: 'VT', hr: 200, pulse: false, rr: 0, etco2: 15 } })],
    ['Asystolie', () => ({ t: 'patient', p: { rhythm: 'ASY', pulse: false, rr: 0, etco2: 8 } })],
    ['PEA', () => ({ t: 'patient', p: { rhythm: 'SR', hr: 55, pulse: false, rr: 0, etco2: 10 } })],
    ['ROSC', () => ({ t: 'patient', p: { rhythm: 'ST', hr: 110, pulse: true, spo2: 92, etco2: 45, rr: 12, sys: 95, dia: 60, cpr: false } })],
    ['Brady AVB III', () => ({ t: 'patient', p: { rhythm: 'AVB3', hr: 32, pulse: true, sys: 75, dia: 45, spo2: 90 } })],
    ['CPR an/aus', () => ({ t: 'patient', p: { cpr: !(S()?.patient.cpr ?? false) } })],
  ]);

  // ─── Patient ───
  const pat = section('Patient', !opts.compact);
  select(pat, 'Rhythmus', RHYTHMS.map((r) => [r.id, r.label]), (s) => s.patient.rhythm, (v) => ({ t: 'patient', p: { rhythm: v as RhythmId } }));
  check(pat, 'Puls tastbar (aus = PEA)', (s) => s.patient.pulse, (v) => ({ t: 'patient', p: { pulse: v } }));
  slider(pat, 'Frequenz', 20, 250, 1, (s) => s.patient.hr, (v) => ({ t: 'patient', p: { hr: v } }));
  slider(pat, 'VF-Amplitude mV', 0.05, 1.2, 0.05, (s) => s.patient.vfAmplitudeMv, (v) => ({ t: 'patient', p: { vfAmplitudeMv: v } }));
  slider(pat, 'VES/min', 0, 20, 1, (s) => s.patient.pvcPerMin, (v) => ({ t: 'patient', p: { pvcPerMin: v } }));
  slider(pat, 'ST-Hebung mV', 0, 0.4, 0.05, (s) => s.patient.stElevationMv, (v) => ({ t: 'patient', p: { stElevationMv: v } }));
  slider(pat, 'SpO2 %', 50, 100, 1, (s) => s.patient.spo2, (v) => ({ t: 'patient', p: { spo2: v } }));
  slider(pat, 'Perfusion PI', 0.2, 10, 0.1, (s) => s.patient.perfusionIndex, (v) => ({ t: 'patient', p: { perfusionIndex: v } }));
  slider(pat, 'etCO2 mmHg', 0, 80, 1, (s) => s.patient.etco2, (v) => ({ t: 'patient', p: { etco2: v } }));
  slider(pat, 'AF 1/min', 0, 40, 1, (s) => s.patient.rr, (v) => ({ t: 'patient', p: { rr: v } }));
  slider(pat, 'RR sys', 40, 260, 1, (s) => s.patient.sys, (v) => ({ t: 'patient', p: { sys: v } }));
  slider(pat, 'RR dia', 20, 150, 1, (s) => s.patient.dia, (v) => ({ t: 'patient', p: { dia: v } }));
  slider(pat, 'Temp °C', 20, 42, 0.1, (s) => s.patient.temp1, (v) => ({ t: 'patient', p: { temp1: v, temp2: Math.round((v - 0.2) * 10) / 10 } }));
  slider(pat, 'Muskelzittern', 0, 1, 0.1, (s) => s.patient.muscleArtifact, (v) => ({ t: 'patient', p: { muscleArtifact: v } }));
  slider(pat, 'Bewegung/Transport', 0, 1, 0.1, (s) => s.patient.motionArtifact, (v) => ({ t: 'patient', p: { motionArtifact: v } }));
  check(pat, 'Thoraxkompressionen (CPR)', (s) => s.patient.cpr, (v) => ({ t: 'patient', p: { cpr: v } }));
  slider(pat, 'Pacing-Schwelle mA', 10, 150, 5, (s) => s.patient.pacingThresholdMa, (v) => ({ t: 'patient', p: { pacingThresholdMa: v } }));
  check(pat, 'Mechanische Capture', (s) => s.patient.pacingMechanicalCapture, (v) => ({ t: 'patient', p: { pacingMechanicalCapture: v } }));
  const outcomes: [string, string][] = [['', 'unverändert'], ['SR|1', 'Sinusrhythmus mit Puls'], ['SR|0', 'Sinusrhythmus ohne Puls (PEA)'], ['ASY|0', 'Asystolie'], ['VF|0', 'Kammerflimmern']];
  select(pat, 'Nach Schock', outcomes, (s) => (s.shockOutcome ? `${s.shockOutcome.rhythm}|${s.shockOutcome.pulse ? 1 : 0}` : ''), (v) => ({ t: 'shockOutcome', v: v ? { rhythm: v.split('|')[0] as RhythmId, pulse: v.split('|')[1] === '1' } : null }));

  // ─── Sensoren ───
  const sen = section('Sensoren / Kabel', !opts.compact);
  check(sen, 'EKG 4-polig', (s) => s.sensors.ecg4, (v) => ({ t: 'sensors', p: { ecg4: v } }));
  check(sen, 'Elektrode R lose', (s) => s.sensors.electrodesOff.includes('R'), (v) => ({ t: 'sensors', p: { electrodesOff: v ? ['R'] : [] } }));
  check(sen, 'IBD P1 arteriell', (s) => s.sensors.ibp[0] === 'art', (v) => ({ t: 'sensors', p: { ibp: [v ? 'art' : 'none', 'none', 'none', 'none'] } }));
  check(sen, 'Elektrode F schlechter Kontakt', (s) => s.sensors.electrodesPoor.includes('F'), (v) => ({ t: 'sensors', p: { electrodesPoor: v ? ['F'] : [] } }));
  check(sen, 'SpO2 Umgebungslicht', (s) => s.sensors.spo2Light, (v) => ({ t: 'sensors', p: { spo2Light: v } }));
  check(sen, 'EKG 6-polig (V1–V6)', (s) => s.sensors.ecg6, (v) => ({ t: 'sensors', p: { ecg6: v } }));
  select(sen, 'Therapieelektroden', [['none', 'keine'], ['corpatch', 'corPatch'], ['corpatchPed', 'corPatch Pediatric'], ['paddles', 'Schockpaddles']], padsChoice, padsCommand);
  check(sen, 'Pads angelegt', (s) => s.sensors.padsContact, (v) => ({ t: 'sensors', p: { padsContact: v } }));
  check(sen, 'SpO2-Sensor', (s) => s.sensors.spo2, (v) => ({ t: 'sensors', p: { spo2: v } }));
  check(sen, 'CO2-Sensor', (s) => s.sensors.co2, (v) => ({ t: 'sensors', p: { co2: v } }));
  check(sen, 'NIBD-Manschette angelegt', (s) => s.sensors.nibdCuff, (v) => ({ t: 'sensors', p: { nibdCuff: v } }));
  check(sen, 'Temperatur T1', (s) => s.sensors.temp1, (v) => ({ t: 'sensors', p: { temp1: v } }));
  check(sen, 'Temperatur T2', (s) => s.sensors.temp2, (v) => ({ t: 'sensors', p: { temp2: v } }));
  check(sen, 'CPR-Sensor', (s) => s.sensors.cprSensor, (v) => ({ t: 'sensors', p: { cprSensor: v } }));

  // ─── Module ───
  const mod = section('Module / Gerät', !opts.compact);
  const links: [string, string][] = [['ir', 'mechanisch (IR)'], ['radio', 'Funk'], ['none', 'keine Verbindung']];
  select(mod, 'P-Box', links, (s) => s.modules.pbox, (v) => ({ t: 'modules', p: { pbox: v as 'ir' } }));
  select(mod, 'Defibrillator', links, (s) => s.modules.defi, (v) => ({ t: 'modules', p: { defi: v as 'ir' } }));
  slider(mod, 'Akku Monitor %', 0, 100, 1, (s) => s.modules.batt.mon, (v) => ({ t: 'battery', k: 'mon', v }));
  slider(mod, 'Akku Defi %', 0, 100, 1, (s) => s.modules.batt.defi, (v) => ({ t: 'battery', k: 'defi', v }));
  check(mod, 'Netzbetrieb', (s) => s.modules.mains, (v) => ({ t: 'modules', p: { mains: v } }));
  check(mod, 'Druckerpapier vorhanden', (s) => s.paper, (v) => ({ t: 'paper', v }));

  return { refresh: () => refreshers.forEach((r) => r()), section, h };
}
