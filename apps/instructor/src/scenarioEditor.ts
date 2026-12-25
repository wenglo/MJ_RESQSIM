/**
 * Scenario editor in four steps: case, phases, measures, trial run. One step fits on the page; the check runs with every
 * change (checkScenario). Saves to the own scenarios of this device.
 */
import { DEFAULT_PATIENT, normalizePatient, RHYTHMS, rhythmDef, type PatientState as P, type RhythmId } from '@resqsim/sim-core';
import { draft, online, snap, users } from './app';
import { btn, h, icon, setText } from './dom';
import { diffState, fmt, full, PRESETS, SPEC, type NumKey } from './instructorModel';
import { openModal, toast } from './modal';
import {
  AUTO_LABEL, checkScenario, DIFFICULTIES, DISPATCH_CODES, emptyPhase, EVENT_KINDS, LEVEL_RANGES, LEVEL_SHORT, LEVELS, newId, nextGroups, nextText,
  sanitizeScenario, SCRIPT_FIELDS, stateLine, TRIGGER_LABEL,
  type Auto, type Difficulty, type Issue, type Level, type Phase, type Scenario, type Script, type TriggerKind,
} from './scenarioModel';
import { choice } from './sheet';

/** what the editor needs from the library */
export interface EditorEnv {
  /** delivered and own scenarios (for the categories) */
  all(): Scenario[];
  own(): readonly Scenario[];
  /** replace and save the own scenarios; `id`: shown in the list afterwards */
  setOwn(list: Scenario[], id?: string): void;
  /** choice of the highest competence, the same as before the start */
  teamSeg(label: string, get: () => readonly Level[], set: (t: Level[]) => void): HTMLElement;
}
const SCRIPT_HINT: Record<keyof Script, string> = {
  crew: 'z. B. 1 NFS, 2 RS, 1 Figurant:in',
  plenum: 'Worum es geht und worauf das Plenum achten soll, darf mehr verraten als die Einsatzmeldung',
  roleplay: 'Aufenthaltsort, Verhalten, Text',
  codeword: 'z. B. „Biene“: gibt zusätzlich eine Allergie an',
  patient: 'Antworten auf Nachfrage (Anamnese)',
  props: 'Requisiten, Raum, Vorbereitung des Simulators',
  saverScenario: 'Wendung, wenn das Szenario zu leicht läuft',
  saverLife: 'Hilfe zum positiven Abschluss, wenn es zu schwer wird',
};
const SCRIPT_LABEL = Object.fromEntries(SCRIPT_FIELDS.map(([k, l]) => [k, l])) as Record<keyof Script, string>;
const SCRIPT_MAX = Object.fromEntries(SCRIPT_FIELDS.map(([k, , n]) => [k, n])) as Record<keyof Script, number>;
const BOOLS: [keyof P, string][] = [['co2Obstruction', 'Atemwegsobstruktion'], ['implantedPacer', 'Implantierter Schrittmacher'], ['pacingMechanicalCapture', 'Mechanische Antwort auf Stimulation']];
const MAIN_KEYS: NumKey[] = ['hr', 'sys', 'dia', 'spo2', 'etco2', 'rr', 'temp1'];
const OWN = 'Eigene Szenarien';
type Step = 'case' | 'phases' | 'checks' | 'trial';
type CasePage = 'alarm' | 'self' | 'roles';
type PhasePage = 'state' | 'next' | 'more';

export function openScenarioEditor(env: EditorEnv, src: Scenario, isNew: boolean) {
  const w = JSON.parse(JSON.stringify(src)) as Scenario;
  delete w.builtin;
  let step: Step = 'case', casePage: CasePage = 'alarm', phasePage: PhasePage = 'state';
  let sel = w.phases[0].id;
  let issues: Issue[] = [];
  let saveBtn: HTMLButtonElement | null = null;
  const cur = () => w.phases.find((p) => p.id === sel) ?? w.phases[0];
  const page = h('div', { class: 'edPage' });
  const status = h('p', { class: 'edStatus', role: 'status' });

  // ───────── fields ─────────
  const field = (label: string, el: HTMLElement, cls = '') => h('label', { class: `field ${cls}`.trim() }, h('span', {}, label), el);
  const text = (label: string, get: () => string, set: (v: string) => void, o: { rows?: number; max?: number; hint?: string } = {}) => {
    const a = { maxlength: String(o.max ?? 4000), placeholder: o.hint ?? '' };
    const inp = o.rows ? h('textarea', { rows: String(o.rows), ...a }) : h('input', { type: 'text', ...a });
    inp.value = get();
    inp.addEventListener('input', () => { set(inp.value); validate(); });
    return field(label, inp, o.rows ? 'grow' : '');
  };
  const select = <T extends string>(label: string, opts: readonly (readonly [T, string])[], value: T, on: (v: T) => void) => {
    const s = h('select', { 'aria-label': label }, ...opts.map(([v, l]) => { const o = h('option', { value: v }, l); o.selected = v === value; return o; }));
    s.addEventListener('change', () => on(s.value as T));
    return s;
  };
  const tick = (label: string, on: boolean, set: (v: boolean) => void) => {
    const c = h('input', { type: 'checkbox' });
    c.checked = on;
    c.addEventListener('change', () => set(c.checked));
    return h('label', { class: 'sw' }, h('span', {}, label), c);
  };
  const lineList = (label: string, get: () => string[], set: (l: string[]) => void, hint = '') => text(label, () => get().join('\n'), (v) => set(v.split('\n').map((x) => x.trim()).filter(Boolean)), { rows: 4, hint });
  const remove = (label: string, on: () => void) => btn(icon('close'), 'sq', on, label);

  // ───────── check, with every change ─────────
  function validate(): Issue[] {
    issues = checkScenario(w);
    const bad = issues.filter((i) => i.level === 'error').length, warn = issues.length - bad;
    setText(status, bad ? `${bad === 1 ? 'Ein Fehler' : `${bad} Fehler`}, siehe Probelauf` : warn ? `${warn === 1 ? 'Ein Hinweis' : `${warn} Hinweise`}, siehe Probelauf` : 'Keine Fehler, keine medizinischen Hinweise');
    status.className = `edStatus ${bad ? 'error' : warn ? 'warn' : 'ok'}`;
    if (saveBtn) saveBtn.disabled = bad > 0;
    page.querySelectorAll<HTMLElement>('.edPhase').forEach((b) => b.classList.toggle('warn', issues.some((i) => i.phase === b.dataset.id)));
    return issues;
  }

  // ───────── step 1: case ─────────
  const setScript = (k: keyof Script, v: string) => {
    const s = (w.script ??= { plenum: '', roleplay: '', codeword: '', patient: '', props: '', saverScenario: '', saverLife: '', crew: '' });
    s[k] = v;
    if (!Object.values(s).some((x) => x.trim())) delete w.script;
  };
  const script = (k: keyof Script, rows?: number) => text(SCRIPT_LABEL[k], () => w.script?.[k] ?? '', (v) => setScript(k, v), { max: SCRIPT_MAX[k], hint: SCRIPT_HINT[k], ...(rows ? { rows } : {}) });
  function caseView(): Node[] {
    const d = () => (w.dispatch ??= { keyword: '', location: '', patient: '', units: '' });
    const dField = (label: string, k: 'keyword' | 'location' | 'patient' | 'units', hint: string, max: number) => text(label, () => w.dispatch?.[k] ?? '', (v) => { d()[k] = v; }, { max, hint });
    const NEW = '\u0000new';
    const cats = [...new Set(env.all().map((s) => s.category).concat(OWN, w.category).filter(Boolean))].sort((a, b) => a.localeCompare(b, 'de'));
    const catNew = h('input', { type: 'text', maxlength: '40', placeholder: 'Name der neuen Kategorie', 'aria-label': 'Neue Kategorie', hidden: '' });
    catNew.addEventListener('input', () => { w.category = catNew.value.trim() || OWN; validate(); });
    const cat = select('Kategorie', [...cats.map((c) => [c, c] as const), [NEW, 'Neue Kategorie …'] as const], w.category, (v) => { catNew.hidden = v !== NEW; if (v === NEW) { catNew.value = ''; catNew.focus(); } else w.category = v; validate(); });
    const pages: Record<CasePage, () => Node[]> = {
      alarm: () => [
        h('div', { class: 'edGrid' },
          text('Name', () => w.name, (v) => { w.name = v; }, { max: 80 }),
          h('div', { class: 'field' }, h('span', {}, 'Kategorie'), h('div', { class: 'catPick' }, cat, catNew)),
          field('Schwierigkeit', select<string>('Schwierigkeit', [['', '–'], ...DIFFICULTIES.map((x) => [x, x] as const)], w.difficulty ?? '', (v) => { if (v) w.difficulty = v as Difficulty; else delete w.difficulty; })),
          field('Einsatzcode', select<string>('Einsatzcode', [['', 'ohne Code'], ...DISPATCH_CODES.map((c) => [c[1], `${c[1]} – ${c[2]}`] as const)], w.dispatch?.code ?? '', (v) => { if (v) d().code = v; else if (w.dispatch) delete w.dispatch.code; validate(); })),
          dField('Stichwort', 'keyword', 'z. B. Brustschmerz, kaltschweißig', 120), dField('Einsatzort', 'location', 'z. B. Wohnung, 2. Stock, Lindenweg 4', 160),
          dField('Patient', 'patient', 'z. B. männlich, 58 Jahre', 120), dField('Alarmiert', 'units', 'z. B. RTW, NEF', 120)),
        text('Meldebild (wird vorgelesen)', () => w.briefing, (v) => { w.briefing = v; }, { rows: 3 }),
        h('div', { class: 'edGrid two' }, tick('Sensoren zu Beginn abgenommen', w.sensorsOff, (v) => { w.sensorsOff = v; }),
          h('div', { class: 'segRow' }, h('span', {}, 'Vorgesehenes Team'), env.teamSeg('Vorgesehenes Team', () => w.crew ?? [], (t) => { if (t.length) w.crew = t; else delete w.crew; })))],
      self: () => [
        text('Hintergrund und Lösung', () => w.info, (v) => { w.info = v; }, { rows: 4 }),
        h('div', { class: 'edGrid two grow' }, lineList('Lernziele medizinisch (eines je Zeile)', () => w.goals, (l) => { w.goals = l; }),
          lineList('Lernziele Team, CRM (eines je Zeile)', () => w.goalsCrm ?? [], (l) => { if (l.length) w.goalsCrm = l; else delete w.goalsCrm; }, 'z. B. Fixierungsfehler vermeiden'),
          script('saverLife', 3), script('saverScenario', 3))],
      roles: () => [h('div', { class: 'edGrid two grow' }, script('roleplay', 4), script('patient', 4), script('plenum', 4), script('props', 4)), h('div', { class: 'edGrid two' }, script('codeword'), script('crew'))],
    };
    return [choice<CasePage>('Teil des Falls', [['alarm', 'Einsatzmeldung'], ['self', 'Nur für Sie'], ['roles', 'Für die Rollen']], () => casePage, (v) => { casePage = v; render(); }), ...pages[casePage]()];
  }

  // ───────── list of the phases, beside steps 2 and 3 ─────────
  function phaseList(extra: Node[] = []) {
    return h('div', { class: 'edList' }, ...w.phases.map((p, i) => {
      const b = btn(h('span', {}, h('b', {}, `${i + 1}. ${p.name || 'ohne Namen'}`), h('small', {}, step === 'checks' ? `${p.checks.length === 1 ? 'eine Maßnahme' : `${p.checks.length} Maßnahmen`}` : stateLine(normalizePatient(full(p.p))))), 'key edPhase', () => { sel = p.id; render(); });
      b.dataset.id = p.id;
      b.setAttribute('aria-pressed', String(p.id === sel));
      return b;
    }), ...extra);
  }

  // ───────── step 2: phases ─────────
  function phasesView(): Node[] {
    const ph = cur(), idx = w.phases.indexOf(ph);
    const move = (d: number) => { const j = idx + d; [w.phases[idx], w.phases[j]] = [w.phases[j], w.phases[idx]]; render(); };
    const up = btn('↑', 'sq', () => move(-1), 'Phase nach oben'), down = btn('↓', 'sq', () => move(1), 'Phase nach unten');
    up.disabled = idx === 0; down.disabled = idx === w.phases.length - 1;
    const name = h('input', { type: 'text', maxlength: '80', 'aria-label': 'Name der Phase', placeholder: 'Name der Phase' });
    name.value = ph.name;
    name.addEventListener('input', () => { ph.name = name.value; setText(page.querySelector<HTMLElement>(`.edPhase[data-id="${CSS.escape(ph.id)}"] b`)!, `${idx + 1}. ${ph.name || 'ohne Namen'}`); validate(); });
    const del = remove('Phase löschen', () => {
      if (w.phases.length <= 1) { toast('Ein Szenario braucht mindestens eine Phase'); return; }
      w.phases.splice(idx, 1);
      for (const p of w.phases) p.next = p.next.filter((t) => t.to !== ph.id);
      sel = w.phases[Math.max(0, idx - 1)].id;
      render();
    });
    const copy = btn('Kopie', 'sq wide', () => { const c = JSON.parse(JSON.stringify(ph)) as Phase; c.id = newId('p'); c.name = `${ph.name} (Kopie)`; w.phases.splice(idx + 1, 0, c); sel = c.id; render(); }, 'Phase duplizieren');
    const pages: Record<PhasePage, () => Node[]> = { state: () => stateView(ph), next: () => nextView(ph, idx), more: () => moreView(ph) };
    const add = btn('Phase hinzufügen', 'key', () => { const p = emptyPhase(w.phases.length + 1); w.phases.push(p); sel = p.id; render(); });
    return [h('div', { class: 'edCols' }, phaseList([add]), h('div', { class: 'edMain' },
      h('div', { class: 'edHead' }, name, up, down, copy, del),
      choice<PhasePage>('Teil der Phase', [['state', 'Patient'], ['more', 'Selten gebraucht'], ['next', 'Wie es weitergeht']], () => phasePage, (v) => { phasePage = v; render(); }),
      ...pages[phasePage]()))];
  }
  const num = (ph: Phase, k: NumKey) => {
    const s = SPEC[k]!;
    const inp = h('input', { type: 'number', inputmode: 'decimal', min: String(s.min), max: String(s.max), step: String(s.step), placeholder: fmt(k, DEFAULT_PATIENT[k] as number) });
    if (ph.p[k] !== undefined) inp.value = String(ph.p[k]);
    inp.addEventListener('change', () => {
      const v = inp.value.trim() === '' ? NaN : Number(inp.value.replace(',', '.'));
      if (Number.isFinite(v)) (ph.p as Record<string, unknown>)[k] = Math.max(s.min, Math.min(s.max, v));
      else delete ph.p[k];
      if (k === 'temp1') { if (ph.p.temp1 !== undefined) ph.p.temp2 = Math.round((ph.p.temp1 - 0.2) * 10) / 10; else delete ph.p.temp2; }
      render();
    });
    return field(`${s.label.replace(/\s*\(.*\)$/, '')}${s.unit ? `, ${s.unit}` : ''}`, inp);
  };
  /** without circulation nobody breathes; etCO₂ is what CPR moves */
  const noCirculation = (p: Phase['p']) => { p.rr = 0; if (p.etco2 === undefined || p.etco2 > 20) p.etco2 = 12; };
  function stateView(ph: Phase): Node[] {
    const st = normalizePatient(full(ph.p));
    const presets = [...PRESETS, ...users];
    const from = select<string>('Zustand übernehmen', [['', 'Zustand übernehmen …'], ...(online() && snap ? [['@device', 'vom Monitor'] as const] : []), ...(draft.count() ? [['@draft', 'aus dem Entwurf'] as const] : []), ...presets.map((p) => [p.name, p.name] as const)], '', (v) => {
      const p = presets.find((x) => x.name === v);
      if (v === '@device' && snap) ph.p = diffState(snap.patient, DEFAULT_PATIENT);
      else if (v === '@draft') ph.p = diffState(draft.current(), DEFAULT_PATIENT);
      else if (p) { ph.p = { ...p.p }; if (p.reset) ph.reset = true; }
      render();
    });
    const rh = select<RhythmId>('Rhythmus', RHYTHMS.map((r) => [r.id, r.label] as const), st.rhythm, (v) => {
      const r = rhythmDef(v);
      ph.p.rhythm = v;
      if (!r.organized) { ph.p.pulse = false; noCirculation(ph.p); delete ph.p.hr; }
      else ph.p.hr = r.defaultHr;
      render();
    });
    const DUR = [0, 10, 30, 60, 120, 300];
    const durName = (s: number) => (s ? (s < 60 ? `${s} s` : `${s / 60} min`.replace('.', ',')) : 'sofort');
    const dur = select<string>('Übergang', [...new Set([...DUR, ph.durS])].sort((a, b) => a - b).map((s) => [String(s), durName(s)] as const), String(ph.durS), (v) => { ph.durS = Number(v); });
    return [
      h('div', { class: 'edGrid' }, field('Rhythmus', rh), field('Übergang', dur), field('Vorlage', from)),
      h('div', { class: 'edGrid nums' }, ...MAIN_KEYS.map((k) => num(ph, k))),
      h('div', { class: 'edGrid' },
        tick('Puls tastbar', st.pulse, (v) => { ph.p.pulse = v; if (!v) { ph.p.cpr = false; noCirculation(ph.p); } render(); }),
        tick('HLW läuft', !!ph.p.cpr, (v) => { ph.p.cpr = v; if (v && !ph.p.rr) ph.p.rr = 10; render(); }),
        tick('Ganzen Zustand ersetzen', !!ph.reset, (v) => { ph.reset = v; validate(); })),
      text('Lage und Befunde für Sie', () => ph.note, (v) => { ph.note = v; }, { rows: 3 }),
    ];
  }
  const moreView = (ph: Phase): Node[] => [
    h('div', { class: 'edGrid nums' }, ...(Object.keys(SPEC) as NumKey[]).filter((k) => !MAIN_KEYS.includes(k) && k !== 'temp2').map((k) => num(ph, k))),
    h('div', { class: 'edGrid' }, ...BOOLS.map(([k, l]) => tick(l, !!full(ph.p)[k], (v) => { (ph.p as Record<string, unknown>)[k] = v; validate(); }))),
  ];
  function nextView(ph: Phase, idx: number): Node[] {
    const targets: (readonly [string, string])[] = [...w.phases.filter((p) => p.id !== ph.id).map((p) => [p.id, `${w.phases.indexOf(p) + 1}. ${p.name || 'ohne Namen'}`] as const), ['end', 'Ende des Szenarios'] as const];
    const number = (label: string, value: number, min: number, max: number, set: (v: number) => void) => {
      const i = h('input', { type: 'number', min: String(min), max: String(max), step: '1', inputmode: 'numeric', 'aria-label': label });
      i.value = String(value);
      i.addEventListener('change', () => { const v = Math.max(min, Math.min(max, Math.round(Number(i.value) || min))); i.value = String(v); set(v); validate(); });
      return h('label', { class: 'unit' }, i, label);
    };
    return [
      h('p', { class: 'q' }, ph.next.length ? 'Der erste erfüllte Auslöser gilt.' : 'Ohne Auslöser endet das Szenario in dieser Phase.'),
      h('div', { class: 'edRows' }, ...ph.next.map((t, i) => {
        const kind = select<TriggerKind>('Auslöser', (Object.keys(TRIGGER_LABEL) as TriggerKind[]).map((k) => [k, TRIGGER_LABEL[k]] as const), t.kind, (v) => {
          t.kind = v;
          if (v !== 'manual') delete t.saver;
          if (v === 'time' && !t.s) t.s = 120;
          if (v === 'event' && !t.ev) t.ev = EVENT_KINDS[1];
          render();
        });
        const mid: Node[] = [];
        if (t.kind === 'manual') {
          const l = h('input', { type: 'text', maxlength: '60', placeholder: 'Beschriftung, z. B. Hilfe kommt', 'aria-label': 'Beschriftung' });
          l.value = t.label ?? '';
          l.addEventListener('input', () => { if (l.value.trim()) t.label = l.value; else delete t.label; });
          mid.push(l, select<string>('Weg', [['', 'regulär'], ['life', 'macht es leichter'], ['scenario', 'macht es schwerer']], t.saver ?? '', (v) => { if (v === 'life' || v === 'scenario') t.saver = v; else delete t.saver; validate(); }));
        } else if (t.kind === 'time') mid.push(number('Sekunden', t.s ?? 120, 5, 3600, (v) => { t.s = v; }));
        else if (t.kind === 'event') mid.push(select<string>('Ereignis', EVENT_KINDS.map((e) => [e, e] as const), t.ev ?? '', (v) => { t.ev = v; }));
        else if (['shock', 'analysis', 'rekg', 'syncShock', 'asyncShock'].includes(t.kind)) mid.push(number('Mal', t.n ?? 1, 1, 20, (v) => { if (v > 1) t.n = v; else delete t.n; }));
        return h('div', { class: 'edRow' }, kind, ...mid, h('span', { class: 'unit' }, 'dann'), select<string>('Nächste Phase', targets, t.to, (v) => { t.to = v; validate(); }), remove('Auslöser entfernen', () => { ph.next.splice(i, 1); render(); }));
      })),
      btn('Auslöser hinzufügen', 'key', () => { ph.next.push({ kind: 'manual', to: w.phases[idx + 1]?.id ?? 'end' }); render(); }),
    ];
  }

  // ───────── step 3: measures ─────────
  function checksView(): Node[] {
    const ph = cur();
    const autos: (readonly [string, string])[] = [['', 'hake ich ab'], ...(Object.keys(AUTO_LABEL) as Auto[]).map((a) => [a, `von selbst: ${AUTO_LABEL[a]}`] as const)];
    // level and upper limit in one choice: „nur NFS“ = alternative that is replaced from NKA on by the dose of list II
    const levels: (readonly [string, string])[] = [['', 'RS'], ...LEVELS.map((l) => [l, `ab ${LEVEL_SHORT[l]}`] as const), ...LEVEL_RANGES.map(([a, b]) => [`${a}|${b}`, a === b ? `nur ${LEVEL_SHORT[a]}` : `${LEVEL_SHORT[a]} bis ${LEVEL_SHORT[b]}`] as const)];
    const rows = ph.checks.map((c, i) => {
      const t = h('input', { type: 'text', maxlength: '200', 'aria-label': 'Maßnahme', placeholder: 'Maßnahme' });
      t.value = c.text;
      t.addEventListener('input', () => { c.text = t.value; validate(); });
      return h('div', { class: 'edRow ck' }, t,
        select<string>('Ab welcher Kompetenz', levels, c.bis ? `${c.lv ?? ''}|${c.bis}` : c.lv ?? '', (v) => { const [a, b] = v.split('|'); if (a) c.lv = a as Level; else delete c.lv; if (b) c.bis = b as Level; else delete c.bis; }),
        select<string>('Wer erkennt sie', autos, c.auto ?? '', (v) => { if (v) c.auto = v as Auto; else delete c.auto; if (v === 'event' && !c.ev) c.ev = EVENT_KINDS[1]; render(); }),
        ...(c.auto === 'event' ? [select<string>('Ereignis', EVENT_KINDS.map((e) => [e, e] as const), c.ev ?? '', (v) => { c.ev = v; })] : []),
        remove('Maßnahme entfernen', () => { ph.checks.splice(i, 1); render(); }));
    });
    return [h('div', { class: 'edCols' }, phaseList(), h('div', { class: 'edMain' },
      h('h3', {}, ph.name || 'ohne Namen'), h('p', { class: 'q' }, 'Was das Team in dieser Phase tun soll. Dosierungen nur nach den Arzneimittellisten.'),
      h('div', { class: 'edRows' }, ...rows),
      btn('Maßnahme hinzufügen', 'key', () => { ph.checks.push({ text: '' }); render(); page.querySelector<HTMLInputElement>('.edRow.ck:last-child input')?.focus(); })))];
  }

  // ───────── step 4: trial run ─────────
  let trail: string[] = [];
  function trialView(): Node[] {
    trail = trail.filter((id) => w.phases.some((p) => p.id === id));
    if (!trail.length) trail = [w.phases[0].id];
    const ph = w.phases.find((p) => p.id === trail.at(-1))!;
    const name = (id: string) => (id === 'end' ? 'Ende, dann Nachbesprechung' : w.phases.find((p) => p.id === id)?.name || 'ohne Namen');
    const savers = ph.next.filter((t) => t.saver);
    const go = (to: string, sub: string) => { const b = btn(h('span', {}, h('b', {}, name(to)), h('small', {}, sub)), 'key it', () => { trail.push(to); render(); }); b.disabled = to === 'end'; return b; };
    const back = btn('Schritt zurück', 'key', () => { trail.pop(); render(); });
    back.disabled = trail.length < 2;
    const fix = (i: Issue) => { const b = btn(i.text, `edIssue ${i.level}`, () => { if (i.phase) { sel = i.phase; step = 'phases'; } else step = 'case'; render(); }); return b; };
    return [h('div', { class: 'edCols trial' }, h('div', { class: 'edMain' },
      h('h2', {}, ph.name || 'ohne Namen'), h('p', { class: 'q' }, stateLine(normalizePatient(full(ph.p)))), h('p', {}, ph.note),
      ...(ph.checks.length ? [h('ul', {}, ...ph.checks.map((c) => h('li', {}, `${c.text || 'ohne Text'}${c.lv ? ` (ab ${LEVEL_SHORT[c.lv]})` : ''}`)))] : []),
      h('div', { class: 'grid2' }, ...(nextGroups(ph).length ? nextGroups(ph).map((g) => go(g.to, nextText(g, name(g.to)))) : [h('p', { class: 'q' }, 'Hier endet das Szenario.')]), ...savers.map((t) => go(t.to, t.saver === 'life' ? 'macht es leichter' : 'macht es schwerer'))),
      h('div', { class: 'two' }, back, btn('Von vorne', 'key', () => { trail = []; render(); }))),
    h('div', { class: 'edList' }, h('h3', {}, 'Prüfung'), ...(issues.length ? issues.map(fix) : [h('p', { class: 'q' }, 'Keine Fehler, keine medizinischen Hinweise.')])))];
  }

  // ───────── frame ─────────
  const STEPS: [Step, string][] = [['case', '1. Fall'], ['phases', '2. Phasen'], ['checks', '3. Maßnahmen'], ['trial', '4. Probelauf']];
  const steps = choice<Step>('Schritt', STEPS, () => step, (v) => { step = v; if (v === 'trial') trail = []; render(); }, 'edSteps');
  function render() {
    validate();
    const lists = ['.edList', '.edRows'].map((s) => page.querySelector(s)?.scrollTop ?? 0);
    page.dataset.step = step;
    page.replaceChildren(...{ case: caseView, phases: phasesView, checks: checksView, trial: trialView }[step]());
    ['.edList', '.edRows'].forEach((s, i) => { const e = page.querySelector(s); if (e) e.scrollTop = lists[i]; });
    steps.sync();
    validate();
  }
  const save = () => {
    w.name = w.name.trim();
    for (const p of w.phases) p.checks = p.checks.filter((c) => c.text.trim());
    if (validate().some((i) => i.level === 'error')) { step = 'trial'; render(); toast('Bitte zuerst die Fehler beheben'); return false; }
    const clean = sanitizeScenario(w);
    if (!clean) { toast('Szenario ungültig'); return false; }
    clean.id = w.id;
    const list = [...env.own()], i = list.findIndex((x) => x.id === clean.id);
    if (i >= 0) list[i] = clean; else list.push(clean);
    env.setOwn(list, clean.id);
    toast(`„${clean.name}“ gespeichert`);
  };
  const head = openModal(isNew && !src.name ? 'Neues Szenario' : isNew ? 'Eigene Kopie bearbeiten' : 'Szenario bearbeiten', [steps, page], [['Abbrechen', '', () => {}], ['Speichern', 'primary', save]], 'edBox');
  const bar = head.parentElement!.querySelector('.actions')!;
  bar.prepend(status);
  saveBtn = bar.querySelector('.primary');
  render();
}
