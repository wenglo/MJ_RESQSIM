/** Before the exercise: list of the scenarios with the case beside it, preparation, pages to show to others, own scenarios. */
import { normalizePatient } from '@resqsim/sim-core';
import { OBSERVERS } from '@resqsim/web-shared/observers';
import { download, online, refresh, refreshers, snap } from './app';
import { btn, h, setText } from './dom';
import { full } from './instructorModel';
import { confirmDo, toast } from './modal';
import { caseBody } from './runView';
import { openScenarioEditor, type EditorEnv } from './scenarioEditor';
import {
  BUILTIN, CATEGORIES, checkScenario, copyScenario, DIFFICULTIES, dispatchCode, emptyScenario, expected, exportScenarios, importScenarios, isChildScenario,
  LEVELS, loadScenarios, newId, nextGroups, nextText, normTeam, saveScenarios, SCENARIO_KEY, stateLine, type Level, type Scenario,
} from './scenarioModel';
import type { Run } from './scenarioRun';
import { choice, closeSheet, item, openSheet } from './sheet';

export interface LibraryCtx { scen: Run; startFree(): void; observers(): string | null }
const OWN = 'Eigene Szenarien', RECENT = '@recent';
const catOf = (sc: Scenario) => (sc.builtin ? sc.category : OWN);
/** everything a scenario is found by */
const haystack = (sc: Scenario) => [sc.name, catOf(sc), sc.briefing, sc.difficulty, sc.dispatch?.keyword, sc.dispatch?.patient, sc.dispatch?.code, dispatchCode(sc.dispatch?.code), isChildScenario(sc) ? 'Kind Kinder' : ''].join(' ').toLowerCase();
export function findScenarios(list: readonly Scenario[], f: { q: string; cat: string; diff: string }, recent: readonly string[] = []): Scenario[] {
  const words = f.q.toLowerCase().split(/\s+/).filter(Boolean);
  const l = f.cat === RECENT ? recent.map((id) => list.find((s) => s.id === id)).filter((s): s is Scenario => !!s) : list.filter((s) => !f.cat || catOf(s) === f.cat);
  return l.filter((s) => { if (f.diff && s.difficulty !== f.diff) return false; const t = haystack(s); return words.every((w) => t.includes(w)); });
}
const phasesText = (n: number) => `${n} Phase${n === 1 ? '' : 'n'}`;
const ul = (l: readonly string[]) => h('ul', {}, ...l.map((x) => h('li', {}, x)));

/** alarm card of the dispatch centre */
function alarmCard(sc: Scenario) {
  const d = sc.dispatch;
  const row = (k: string, v: string | undefined, wide = false) => (v ? [h('dt', {}, k), h('dd', wide ? { class: 'w' } : {}, v)] : []);
  return h('div', { class: 'alarm' },
    h('div', { class: 'alarmTop' }, h('span', {}, d?.code ? h('b', { class: 'code' }, d.code) : '', d?.code ? ` ${dispatchCode(d.code).split(' · ')[1]}` : 'Einsatz')),
    h('div', { class: 'kw' }, d?.keyword || 'Einsatzmeldung'),
    h('dl', {}, ...row('Einsatzort', d?.location, true), ...row('Meldebild', sc.briefing && sc.briefing.replace(/\.$/, '') !== d?.keyword ? sc.briefing : undefined, true), ...row('Patient', d?.patient), ...row('Alarmiert', d?.units)));
}
const TOP: readonly (readonly [Level | '', string])[] = [['', 'RS'], ...LEVELS.map((l) => [l, l] as const)];
/** highest competence in the team: each one includes those below it */
const teamSeg = (label: string, get: () => readonly Level[], set: (t: Level[]) => void) => choice<Level | ''>(label, TOP, () => normTeam(get()).at(-1) ?? '', (v) => set(v ? normTeam([v]) : []));

export function initLibrary(ctx: LibraryCtx) {
  const { scen } = ctx;
  let own = loadScenarios(localStorage.getItem(SCENARIO_KEY));
  const all = () => [...BUILTIN, ...own];
  const saveOwn = () => { try { localStorage.setItem(SCENARIO_KEY, saveScenarios(own)); } catch { toast('Speicher voll, Szenario nicht gespeichert'); } };

  // ───────── list ─────────
  const f = { q: '', cat: '', diff: '' };
  let picked: Scenario | null = null;
  const select = (label: string, on: (v: string) => void) => { const s = h('select', { 'aria-label': label }); s.addEventListener('change', () => on(s.value)); return s; };
  const options = (s: HTMLSelectElement, l: [string, string][], cur: string) => s.replaceChildren(...l.map(([v, t]) => { const o = h('option', { value: v }, t); o.selected = v === cur; return o; }));
  const q = h('input', { type: 'search', placeholder: 'Suchen: Titel, Stichwort, Patient', 'aria-label': 'Szenarien suchen', id: 'libSearch' });
  q.addEventListener('input', () => { f.q = q.value; list(); });
  const cat = select('Fachgebiet', (v) => { f.cat = v; list(); }), diff = select('Schwierigkeit', (v) => { f.diff = v; list(); });
  options(diff, [['', 'Jede Schwierigkeit'], ...DIFFICULTIES.map((d): [string, string] => [d, d])], '');
  const rows = h('div', { class: 'libRows' });
  const work = h('div', { class: 'work' }, h('div', { class: 'filter' }, q, cat, diff, btn('Verwalten', 'key', manage, 'Szenarien anlegen, bearbeiten, importieren, exportieren')), rows);
  const side = h('div', { class: 'side pre' });
  const libPage = h('div', { class: 'body lib' }, work, side);
  function list() {
    const present = new Set(all().map(catOf));
    options(cat, [['', 'Alle Fachgebiete'], ...(scen.recent().length ? [[RECENT, 'Zuletzt geübt'] as [string, string]] : []), ...[...CATEGORIES.filter((c) => present.has(c)), ...[...present].filter((c) => !CATEGORIES.includes(c) && c !== OWN), ...(own.length ? [OWN] : [])].map((c): [string, string] => [c, c])], f.cat);
    const l = findScenarios(all(), f, scen.recent());
    rows.replaceChildren(...l.map((sc) => {
      const b = btn('', 'libRow', () => { picked = sc; detail(); rows.querySelectorAll('[aria-pressed]').forEach((x) => x.setAttribute('aria-pressed', String(x === b))); });
      b.append(h('b', {}, sc.name), h('small', {}, [sc.dispatch?.patient, sc.difficulty, phasesText(sc.phases.length)].filter(Boolean).join(', ')));
      b.dataset.id = sc.id;
      b.setAttribute('aria-pressed', String(sc.id === picked?.id));
      return b;
    }));
    if (!l.length) rows.append(h('p', { class: 'q' }, 'Kein Szenario passt. Suche oder Auswahl ändern.'));
    detail();
  }
  const libDetail = h('div', { class: 'sideText' }), prepB = btn('Vorbereiten', 'key hot', () => { if (picked) scen.prepare(picked); }, 'Szenario vorbereiten');
  side.append(libDetail, prepB, btn('Ohne Szenario üben', 'key', ctx.startFree));
  function detail() {
    prepB.disabled = !picked;
    libDetail.replaceChildren(...(picked ? [h('h2', {}, picked.name), h('p', {}, picked.briefing), ...(picked.goals.length ? [h('h3', {}, 'Lernziele'), ul(picked.goals.slice(0, 4))] : [])]
      : [h('h2', {}, 'Szenario wählen'), h('p', {}, 'Antippen zeigt den Fall und die Lernziele.')]));
  }

  // ───────── own scenarios ─────────
  const file = h('input', { type: 'file', accept: '.json,application/json', hidden: '', 'aria-label': 'Szenariodatei' });
  document.body.appendChild(file);
  file.addEventListener('change', () => {
    const x = file.files?.[0];
    file.value = '';
    if (!x) return;
    if (x.size > 2_000_000) { toast('Datei zu groß'); return; }
    void x.text().then((t) => {
      const l = importScenarios(t);
      if (!l.length) { toast('Keine Szenarien in der Datei gefunden'); return; }
      for (const sc of l) {
        if (all().some((o) => o.id === sc.id)) sc.id = newId();
        if (all().some((o) => o.name === sc.name)) sc.name = `${sc.name} (Import)`;
        own.push(sc);
      }
      saveOwn();
      closeSheet();
      showOwn();
      toast(`${l.length === 1 ? 'Ein Szenario' : `${l.length} Szenarien`} importiert`);
    });
  });
  function showOwn(id?: string) {
    f.q = f.diff = ''; f.cat = own.length ? OWN : ''; q.value = ''; diff.value = '';
    picked = all().find((s) => s.id === (id ?? picked?.id)) ?? null;
    list();
  }
  const env: EditorEnv = {
    all, own: () => own, teamSeg,
    setOwn(l, id) { own = l; saveOwn(); if (scen.prep) scen.unprepare(); showOwn(id); },
  };
  const edit = (src: Scenario) => { closeSheet(); openScenarioEditor(env, src.builtin ? copyScenario(src, src.name) : src, !!src.builtin); };
  function manage() {
    openSheet({ id: 'manage', title: 'Szenarien verwalten', body: () => [
      item('Neues Szenario', 'in vier Schritten', () => { closeSheet(); openScenarioEditor(env, emptyScenario(), true); }),
      ...(picked ? [item(`„${picked.name}“ bearbeiten`, picked.builtin ? 'legt eine eigene Kopie an, das Original bleibt' : 'eigenes Szenario', () => edit(picked!), 'edit')] : [h('p', { class: 'q' }, 'Zum Bearbeiten zuerst ein Szenario in der Liste antippen.')]),
      ...(picked && !picked.builtin ? [
        item('Duplizieren', 'zweite Fassung zum Ändern', () => { const c = copyScenario(picked!); closeSheet(); env.setOwn([...own, c], c.id); toast('Kopie angelegt'); }),
        item('Löschen', `„${picked.name}“ von diesem Gerät entfernen`, () => { const s = picked!; confirmDo('Szenario löschen?', `„${s.name}“ wird von diesem Gerät gelöscht.`, 'Löschen', () => { closeSheet(); picked = null; env.setOwn(own.filter((x) => x.id !== s.id)); }); })] : []),
      item('Importieren', 'aus einer Datei', () => file.click()),
      ...(own.length ? [item('Eigene exportieren', `${own.length === 1 ? 'ein Szenario' : `${own.length} Szenarien`} in eine Datei`, () => download(new Blob([exportScenarios(own)], { type: 'application/json' }), 'szenarien.json'))] : []),
    ] });
  }

  // ───────── preparation ─────────
  const shown = new Set<string>();
  let shownFor = '';
  const alarm = h('div'), teamBox = h('div'), teamNote = h('p', { class: 'q' }), briefs = h('div', { class: 'briefs' });
  const info = h('div', { class: 'sideText' });
  const sensors = h('input', { type: 'checkbox' });
  sensors.addEventListener('change', () => scen.setPrep({ sensorsOff: sensors.checked }));
  const startL = h('small');
  const startB = btn(h('span', {}, h('b', {}, 'Szenario starten'), startL), 'key hot big', () => { if (scen.prep) scen.start(scen.prep); });
  startB.id = 'startScenario';
  const issues = h('div', { class: 'issues' });
  const prepPage = h('div', { class: 'body prep' },
    h('div', { class: 'work' }, alarm, h('h3', {}, 'Höchste Kompetenz im Team'), teamBox, teamNote, h('h3', {}, 'Vor dem Start zeigen'), briefs,
      h('label', { class: 'sw' }, h('span', {}, 'Start ohne Sensoren', h('small', {}, 'das Team legt sie selbst an')), sensors)),
    h('div', { class: 'side pre' }, info, issues, startB));
  const BRIEFS: [string, string, (sc: Scenario) => Node[]][] = [
    ['Figurant', 'Rolle, Antworten, Codewort', (sc) => {
      const s = sc.script;
      return [...([['Rolle und Verhalten', s?.roleplay], ['Antworten auf Nachfrage', s?.patient], ['Codewort', s?.codeword]] as const).filter((x) => x[1]).flatMap(([t, x]) => [h('h3', {}, t), h('p', {}, x!)]),
        h('p', { class: 'q' }, 'Nur für die darstellende Person, nicht für das Team. Befunde und Antworten erst auf gezielte Frage geben.')];
    }],
    ['Plenum', 'Lage und Beobachtungsaufgaben', (sc) => [
      ...(sc.script?.plenum ? [h('p', {}, sc.script.plenum)] : []), h('p', {}, 'Beobachten Sie das Team mit einer dieser Aufgaben. In der Nachbesprechung fragen wir danach.'),
      h('div', { class: 'grid2 roles' }, ...OBSERVERS.map((o) => h('section', {}, h('h3', {}, o.role), h('p', { class: 'q' }, o.task), ul(o.look), h('p', { class: 'q' }, o.say)))),
      ...(ctx.observers() ? [h('p', { class: 'q' }, ctx.observers()!)] : [])]],
    ['Einsatzmeldung', 'Alarmkarte für das Team', (sc) => [alarmCard(sc)]],
  ];
  const course = (sc: Scenario) => h('ol', { class: 'flow' }, ...sc.phases.map((p) => h('li', {}, p.name)));
  function openCourse(sc: Scenario) {
    const name = (id: string) => (id === 'end' ? 'Ende' : sc.phases.find((p) => p.id === id)?.name ?? '');
    openSheet({ id: 'case', title: sc.name, body: () => [...caseBody(sc), h('h3', {}, 'Verlauf im Einzelnen'), h('ol', { class: 'flow full' }, ...sc.phases.map((p) => h('li', {}, h('b', {}, p.name), h('small', {}, stateLine(normalizePatient(full(p.p)))), ...nextGroups(p).map((g) => h('small', {}, `Weiter zu ${name(g.to)}: ${nextText(g, name(g.to))}`)))))] });
  }
  let prepKey = '';
  function renderPrep() {
    const p = scen.prep!;
    const sc = p.sc;
    if (shownFor !== sc.id) { shownFor = sc.id; shown.clear(); }
    alarm.replaceChildren(alarmCard(sc));
    teamBox.replaceChildren(teamSeg('Höchste Kompetenz im Team', () => scen.prep?.team ?? [], (team) => scen.setPrep({ team })));
    briefs.replaceChildren(...BRIEFS.map(([t, sub, body]) => {
      const b = item(`${shown.has(t) ? '✓ ' : ''}${t}`, sub, () => { shown.add(t); b.querySelector('b')!.textContent = `✓ ${t}`; openSheet({ id: `brief:${t}`, title: t, cls: 'wide', body: () => body(sc) }); }, t);
      return b;
    }));
    info.replaceChildren(...(sc.info ? [h('h3', {}, 'Nur für Sie'), h('p', { class: 'q' }, sc.info)] : []), h('h3', {}, 'So kann es laufen'), course(sc), btn('Alles zum Fall lesen', 'key', () => openCourse(sc)));
    const bad = checkScenario(sc).filter((x) => x.level === 'error');
    issues.replaceChildren(...bad.map((x) => h('p', { class: 'err' }, x.phase ? `${x.phase}: ${x.text}` : x.text)));
  }
  refreshers.push(() => {
    const p = scen.prep;
    if (scen.stage() !== 'prep' || !p) { prepKey = ''; return; }
    const key = JSON.stringify([p.sc.id, p.sc.name, p.sc.phases.length]);
    if (key !== prepKey) { prepKey = key; renderPrep(); }
    if (sensors.checked !== p.sensorsOff) sensors.checked = p.sensorsOff;
    const off = p.sc.phases.flatMap((x) => x.checks).filter((c) => !expected(c, p.team)).length;
    setText(teamNote, off ? `${off === 1 ? 'Eine Maßnahme wird' : `${off} Maßnahmen werden`} von diesem Team nicht erwartet.` : 'Alle Maßnahmen werden erwartet.');
    const why = issues.childElementCount ? 'Szenario hat Fehler, bitte bearbeiten' : !online() ? 'kein Monitor verbunden' : '';
    startB.disabled = !!why;
    setText(startL, why || (snap?.display.power === 'off' ? 'Monitor ist aus, das Team schaltet ihn ein' : 'Monitor und Journal beginnen neu'));
  });
  list();
  return { libPage, prepPage, all, /** back to the list, the scenario stays chosen */ show() { picked = all().find((s) => s.id === (scen.prep?.sc.id ?? picked?.id)) ?? null; list(); refresh(); } };
}
