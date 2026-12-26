/** Changing the patient freely: the same rows, rhythms and rare values in a scenario and in a free exercise. Everything is
 *  a draft and applies with „Senden“; only the reaction to the next shock and CPR act at once. */
import { RHYTHMS, rhythmDef, type RhythmId } from '@resqsim/sim-core';
import { act, commit, current, draft, loadPreset, now, online, pending, powered, refresh, refreshers, setDraft, setUsers, snap, ui, users, val } from './app';
import { altLabel, btn, h, setText } from './dom';
import { clampKey, cprToggle, fmt, full, hasRate, hrRange, perfused, preset, PRESETS, presetFrom, QUICK, SPEC, type NumKey, type P, type Preset } from './instructorModel';
import { askText, closeModal, confirmDo, openModal, toast } from './modal';
import { choice, closeSheet, item, openSheet, redrawSheet } from './sheet';
import { waveImage } from './waveImage';

const hasRateNow = () => hasRate(current());
const perfusedNow = () => perfused(current());

// ───────── value rows ─────────
const ROWS: [NumKey, string, number, (() => boolean)?][] = [
  ['hr', 'HF', 5, hasRateNow], ['sys', 'RR systolisch', 5, perfusedNow], ['dia', 'RR diastolisch', 5, perfusedNow], ['spo2', 'SpO₂', 1, perfusedNow],
  ['etco2', 'etCO₂', 2], ['rr', 'AF', 2], // temperature changes rarely: in RARE
];
/** − and + with one step per tap, held they repeat (own handling instead of click: no double step) */
function stepKey(sign: string, label: string, step: () => void) {
  const b = btn(sign, '', () => {}, label);
  let timer = 0;
  const stop = () => { clearTimeout(timer); timer = 0; };
  b.addEventListener('pointerdown', (e) => {
    if (b.disabled) return;
    e.preventDefault();
    step();
    timer = window.setTimeout(function rep() { step(); timer = window.setTimeout(rep, 110); }, 450);
  });
  for (const ev of ['pointerup', 'pointerleave', 'pointercancel']) b.addEventListener(ev, stop);
  b.addEventListener('keydown', (e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); step(); } });
  return b;
}
function valueRow(k: NumKey, name: string, step: number, enabled: () => boolean = () => true) {
  const { unit } = SPEC[k]!;
  const by = (d: number) => () => { if (enabled()) setDraft(k, clampKey(k, (val(k) as number) + d * step) as P[typeof k]); };
  const minus = stepKey('−', `${name} niedriger`, by(-1)), plus = stepKey('+', `${name} höher`, by(1));
  const b = h('b');
  const row = h('div', { class: 'v', 'data-key': k }, h('span', {}, name, h('small', {}, unit)), b, minus, plus);
  refreshers.push(() => {
    const on = enabled();
    setText(b, on ? fmt(k, val(k) as number) : '–');
    row.classList.toggle('pend', on && pending(k));
    minus.disabled = plus.disabled = !on;
  });
  return row;
}
export const valueRows = () => h('div', { class: 'vs' }, ...ROWS.map(([k, n, s, on]) => valueRow(k, n, s, on)));

// ───────── transition and send ─────────
export const STEPS: [string, string][] = [['0', 'Sofort'], ['10', '10 s'], ['30', '30 s'], ['60', '1 min'], ['120', '2 min']];
export const transitionName = () => STEPS.find(([s]) => Number(s) === ui.transitionS)?.[1] ?? 'Sofort';
export function transitionSeg() {
  const el = choice('Übergang', STEPS, () => String(ui.transitionS), (v) => { ui.transitionS = Number(v); refresh(); });
  refreshers.push(el.sync);
  return h('div', { class: 'trans' }, h('small', {}, 'Übergang'), el);
}
/** label and state of the send key, in the drawer and in the foot of a free exercise */
export function sendState(): { label: string; sub: string; on: boolean; armed: boolean } {
  const n = draft.count(), tr = snap?.trend;
  if (!online()) return { label: 'Senden', sub: 'kein Monitor verbunden', on: false, armed: false };
  if (!powered()) return n ? { label: ui.armed ? 'Vorgemerkt' : 'Vormerken', sub: 'Monitor ist aus, gesendet wird beim Einschalten', on: true, armed: ui.armed } : { label: 'Senden', sub: 'Monitor ist aus', on: false, armed: false };
  if (n) return { label: 'Senden', sub: ui.transitionS ? `Übergang: ${transitionName()}` : 'gilt sofort', on: true, armed: false };
  return { label: 'Senden', sub: tr ? `Übergang läuft, noch ${Math.ceil(tr.remainingS)} s` : 'nichts geändert', on: false, armed: false };
}
export function sendKey(cls: string, done?: () => void) {
  const l = h('b'), s = h('small');
  const b = btn(h('span', {}, l, s), cls, () => { const live = powered(); commit(); if (live) done?.(); });
  refreshers.push(() => {
    const x = sendState();
    setText(l, x.label); setText(s, x.sub);
    b.disabled = !x.on;
    b.classList.toggle('hot', x.on);
    b.classList.toggle('armed', x.armed);
  });
  return b;
}
export function discardDraft() { draft.clear(); ui.selected = null; ui.armed = false; refresh(); }
export function discardKey(cls: string) {
  const b = btn('Verwerfen', cls, discardDraft, 'Änderungen verwerfen');
  refreshers.push(() => { b.disabled = !draft.count(); });
  return b;
}

// ───────── CPR: at once, one name everywhere ─────────
export const cprOn = () => !!snap?.patient.cpr && online();
export const toggleCpr = () => now(cprToggle(powered() ? draft.base : current()));
export function cprKey() {
  const l = altLabel(['aus', 'läuft']);
  const b = btn(h('span', {}, h('b', {}, 'HLW'), l.el), 'key hlw', toggleCpr, 'Thoraxkompressionen beginnen oder beenden, wirkt sofort');
  refreshers.push(() => { const on = cprOn(); l.set(on ? 'läuft' : 'aus'); b.classList.toggle('on', on); b.setAttribute('aria-pressed', String(on)); });
  return b;
}

// ───────── rhythms and states ─────────
const rhythmKey = (label: string, k: string, st: P, on: () => boolean, pick: () => void, sub = '') => {
  const b = btn(h('span', {}, h('b', {}, label), h('span', { class: 'w' }, h('img', { src: waveImage('ecg', st, 300, 40), alt: '' }), sub ? h('small', {}, sub) : '')), 'key rk', () => { pick(); redrawSheet('rhythm'); redrawSheet('patient'); });
  b.dataset.k = b.dataset.rhythm = k;
  b.setAttribute('aria-pressed', String(on()));
  return b;
};
const NO_PULSE = QUICK.map((q) => preset(q.preset));
/** chosen in the draft, or with nothing chosen what the patient has */
export function rhythmBody(): Node[] {
  const st = current();
  const arrest = NO_PULSE.map((p) => ({ p, st: full(p.p) }));
  return [
    h('div', { class: 'grid2' }, ...RHYTHMS.filter((r) => r.organized).map((r) => {
      const [lo, hi] = hrRange(r.id) ?? [0, 0];
      return rhythmKey(r.label, r.id, full({ rhythm: r.id, hr: r.defaultHr }), () => st.rhythm === r.id && st.pulse, () => { setDraft('rhythm', r.id as RhythmId); if (!val('pulse')) setDraft('pulse', true); }, `${lo}–${hi}/min`);
    })),
    h('h3', {}, 'Kreislaufstillstand und ROSC'),
    h('div', { class: 'grid2' }, ...arrest.map(({ p, st: s }) => rhythmKey(p.name, p.name, s, () => ui.selected === p.name || (!ui.selected && ui.active === p.name), () => loadPreset(p)))),
    h('h3', {}, 'Zustände'),
    h('div', { class: 'grid2' }, ...[...PRESETS.filter((p) => p.name === 'Ausgangszustand'), ...users].map((p) => rhythmKey(p.name, `state:${p.name}`, full(p.p), () => ui.selected === p.name || (!ui.selected && ui.active === p.name), () => loadPreset(p)))),
    h('div', { class: 'two' }, btn('Zustand speichern', 'key', saveState), ...(users.length ? [btn('Eigene bearbeiten', 'key', () => openSheet({ id: 'states', title: 'Eigene Zustände', back: openRhythm, body: () => users.map((u) => item(u.name, 'umbenennen, ersetzen, löschen', () => editState(u))) }))] : [])),
  ];
}
const push = () => h('div', { class: 'push' }, sheetTrans, h('div', { class: 'two' }, sheetDiscard, sheetSend));
const sheetTrans = transitionSeg(), sheetSend = sendKey('key send', closeSheet), sheetDiscard = discardKey('key');
export const sendBox = push;
export function openRhythm() { openSheet({ id: 'rhythm', title: 'Rhythmus', body: () => [...rhythmBody(), sendBox()] }); }
function saveState() {
  askText('Zustand speichern', 'Name', `Eigener Zustand ${users.length + 1}`, (name) => {
    if (PRESETS.some((p) => p.name === name)) { toast('Name einer Vorlage, bitte anderen Namen wählen'); return; }
    const pr = presetFrom(name, current());
    setUsers(users.some((u) => u.name === name) ? users.map((u) => (u.name === name ? pr : u)) : [...users, pr]);
    redrawSheet('rhythm'); redrawSheet('patient');
    toast(`„${name}“ gespeichert`);
  });
}
function editState(pr: Preset) {
  const inp = h('input', { type: 'text', maxlength: '60' });
  inp.value = pr.name;
  const upd = h('input', { type: 'checkbox' });
  const save = () => {
    const name = inp.value.trim();
    if (!name) { inp.focus(); return false; }
    if (PRESETS.some((p) => p.name === name) || users.some((u) => u !== pr && u.name === name)) { toast('Name schon vergeben, bitte anderen Namen wählen'); inp.focus(); return false; }
    setUsers(users.map((u) => (u === pr ? (upd.checked ? presetFrom(name, current()) : { ...pr, name }) : u)));
    if (ui.active === pr.name) ui.active = name;
    if (ui.selected === pr.name) ui.selected = name;
    redrawSheet('states');
    toast(`„${name}“ gespeichert`);
  };
  inp.addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); if (save() !== false) closeModal(); } });
  openModal('Zustand bearbeiten', [
    h('label', { class: 'field' }, h('span', {}, 'Name'), inp),
    h('label', { class: 'sw' }, h('span', {}, 'Werte durch den aktuellen Zustand ersetzen'), upd),
  ], [
    ['Löschen', 'danger', () => { confirmDo('Zustand löschen?', `„${pr.name}“ wird gelöscht.`, 'Löschen', () => { setUsers(users.filter((u) => u !== pr)); redrawSheet('states'); }); return false; }],
    ['Abbrechen', '', () => {}],
    ['Speichern', 'primary', save],
  ]);
  setTimeout(() => { inp.focus(); inp.select(); }, 50);
}

// ───────── rarely needed values ─────────
export const section = (title: string, note: string, ...kids: Node[]) => h('div', { class: 'group' }, h('div', { class: 'sectionTitle' }, title, note ? h('small', {}, note) : ''), h('div', { class: 'rows' }, ...kids));
/** label: shorter text where the heading already says the rest (the full name stays for screen readers) */
function slideRow(k: NumKey, enabled: () => boolean = () => true, label = SPEC[k]!.label) {
  const s = SPEC[k]!;
  const inp = h('input', { type: 'range', min: String(s.min), max: String(s.max), step: String(s.step), 'aria-label': s.label });
  const out = h('output');
  inp.addEventListener('input', () => setDraft(k, clampKey(k, Number(inp.value)) as P[typeof k]));
  const row = h('div', { class: 'row' }, h('span', { title: s.label }, label), inp, out);
  refreshers.push(() => {
    const v = val(k) as number;
    if (document.activeElement !== inp && inp.value !== String(v)) inp.value = String(v);
    setText(out, `${fmt(k, v)}${s.unit ? ` ${s.unit}` : ''}`);
    out.classList.toggle('pend', pending(k));
    const on = enabled();
    inp.disabled = !on;
    row.classList.toggle('dis', !on);
  });
  return row;
}
function boolRow(label: string, k: 'pacingMechanicalCapture' | 'implantedPacer' | 'co2Obstruction' | 'pulse', enabled: () => boolean = () => true) {
  const inp = h('input', { type: 'checkbox' });
  inp.addEventListener('change', () => setDraft(k, inp.checked));
  const lab = h('label', { class: 'sw' }, h('span', {}, label), inp);
  refreshers.push(() => { if (inp.checked !== val(k)) inp.checked = val(k); inp.disabled = !enabled(); lab.classList.toggle('pend', pending(k)); });
  return lab;
}
const OUTCOMES: [string, string][] = [['', 'unverändert'], ['SR|1', 'ROSC'], ['SR|0', 'PEA'], ['ASY|0', 'Asystolie'], ['VF|0', 'Kammerflimmern']];
const outSel = h('select', { 'aria-label': 'Reaktion auf den nächsten Schock' }, ...OUTCOMES.map(([v, t]) => h('option', { value: v }, t)));
outSel.addEventListener('change', () => {
  const v = outSel.value;
  act({ t: 'shockOutcome', v: v ? { rhythm: v.split('|')[0] as RhythmId, pulse: v.split('|')[1] === '1' } : null }, `nach Schock: ${OUTCOMES.find((o) => o[0] === v)?.[1]}`);
});
refreshers.push(() => {
  outSel.disabled = !online();
  if (snap && document.activeElement !== outSel) { const v = snap.shockOutcome ? `${snap.shockOutcome.rhythm}|${snap.shockOutcome.pulse ? 1 : 0}` : ''; if (outSel.value !== v) outSel.value = v; }
});
const organized = () => rhythmDef(val('rhythm')).organized;
const drafted = 'Gilt wie alle Werte erst mit „Senden“.';
/** title, what is in it, content, whether it belongs to the draft */
const RARE: [string, string, Node[], boolean][] = [
  ['EKG', 'VF-Amplitude, Extrasystolen, ST-Hebung, Puls', [section('EKG', '', slideRow('vfAmplitudeMv', () => val('rhythm') === 'VF'), slideRow('pvcPerMin', hasRateNow), slideRow('stElevationMv', hasRateNow), boolRow('Puls tastbar (aus: PEA)', 'pulse', organized))], true],
  ['Kompressionen', 'Frequenz und Tiefe für die Kurve am Monitor', [section('Kompressionen', 'ERC: 100–120/min, 5–6 cm', slideRow('cprRate', undefined, 'Frequenz'), slideRow('cprDepthCm', undefined, 'Tiefe'))], true],
  ['Nach dem nächsten Schock', 'unverändert, ROSC, PEA, Asystolie, Kammerflimmern', [section('Nächster Schock', 'wirkt sofort, ohne „Senden“', h('div', { class: 'row sel' }, h('span', {}, 'Danach'), outSel))], false],
  ['Schrittmacher', 'Reizschwelle, mechanische Antwort, Implantat', [section('Schrittmacher', '', slideRow('pacingThresholdMa', undefined, 'Reizschwelle'), boolRow('Mechanische Antwort (Puls bei Stimulation)', 'pacingMechanicalCapture'), boolRow('Implantierter Schrittmacher', 'implantedPacer'))], true],
  ['Temperatur, Atemweg, Perfusion', 'Temperatur, Obstruktion, Perfusionsindex', [h('div', { class: 'vs' }, valueRow('temp1', 'Temperatur', 0.2)), section('Atemweg und Perfusion', '', boolRow('Atemwegsobstruktion (Kapnogramm ohne Plateau)', 'co2Obstruction'), slideRow('perfusionIndex'))], true],
  ['Störsignale und Hirndruck', 'Muskelzittern, Bewegung, ZVD, Hirndruck', [section('Störungen im EKG', '', slideRow('muscleArtifact'), slideRow('motionArtifact')), section('Invasive Drücke', 'arteriell = RR', slideRow('cvp'), slideRow('icp'))], true],
];
/** list of the rarely needed values; `ibp`: page of the invasive pressure measurement */
export function rareItems(back: () => void, ibp: () => Node): Node[] {
  return [
    ...RARE.map(([title, sub, body, draftToo]) => item(title, sub, () => openSheet({ id: `rare:${title}`, title, back, body: () => [...body, ...(draftToo ? [h('p', { class: 'hint' }, drafted), sendBox()] : [])] }))),
    item('Invasive Druckmessung', 'vier Kanäle, Höhe, Nullabgleich', () => openSheet({ id: 'rare:ibp', title: 'Invasive Druckmessung', back, body: () => [ibp()] })),
  ];
}
