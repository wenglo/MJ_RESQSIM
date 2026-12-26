/** The exercise: what the instructor needs right now, on one page. Left the phase and its measures (free exercise: the
 *  values), right monitor, CPR and „Patient ändern“, below the ways on. Everything rare is in drawers. */
import { rhythmDef } from '@resqsim/sim-core';
import { clock, draft, hooks, online, powered, refresh, refreshers, saveSession, snap, store, tNow, val } from './app';
import { ibpBox, journalBox, messageBox, modulesBox, monitorBox, radioBox, sensorsBox } from './deviceUi';
import { altLabel, btn, h, setText, show } from './dom';
import type { Foot } from './foot';
import { alarmParams, mmss, perfused, type P } from './instructorModel';
import { confirmDo } from './modal';
import { measures, phaseText, SEEN_SHORT, ways, type Way } from './runModel';
import { AUTO_LABEL, seenByDevice, type Item, type Scenario } from './scenarioModel';
import type { Run } from './scenarioRun';
import { choice, closeSheet, item, openSheet, redrawSheet, sheetId } from './sheet';
import { cprKey, cprOn, discardKey, openRhythm, rareItems, rhythmBody, sendBox, sendKey, transitionSeg, valueRows } from './values';
import { waveImage } from './waveImage';

export interface RunViewCtx { scen: Run; foot: Foot; talk: HTMLElement; recKey: HTMLElement; endFree(): void }
/** a phase that has just begun: a second tap on the same place does not skip it */
const GUARD_MS = 700;

export function initRunView(ctx: RunViewCtx) {
  const { scen, foot } = ctx;

  // ───────── measures ─────────
  /** every row is built once per measure and only changes its state: a tap never meets a row that is being replaced */
  const rows = new Map<string, { el: HTMLButtonElement; set(): void }>();
  let rowsOf: unknown = null;
  function row(x: Item, where: string) {
    const run = scen.run!;
    if (rowsOf !== run) { rows.clear(); rowsOf = run; }
    const k = `${where}${x.phase}#${x.i}`;
    let r = rows.get(k);
    if (!r) {
      const time = h('time');
      const el = btn('', 'chk', () => scen.tick(x), x.c.auto && x.c.auto !== 'event' ? AUTO_LABEL[x.c.auto] : '');
      el.append(h('i', { class: 'box' }), h('span', {}, x.c.text), time);
      el.dataset.k = k;
      r = { el, set() {
        const d = run.st.checks[run.checkKey(x.i, x.phase)];
        el.setAttribute('aria-pressed', String(!!d));
        setText(time, d ? mmss(Math.max(0, d.at - run.st.startedAt)) : '');
      } };
      rows.set(k, r);
    }
    r.set();
    return r.el;
  }
  /** put nodes in place only when the order changed */
  const fill = (el: HTMLElement, l: Node[]) => { if (l.length !== el.childNodes.length || l.some((n, i) => el.childNodes[i] !== n)) el.replaceChildren(...l); };

  const phName = h('h2'), phText = h('p'), phFacts = h('ul', { class: 'facts' });
  const say = h('div', { class: 'say' }, phName, phText, phFacts);
  const list = h('div', { class: 'list' });
  const oldHead = h('p', { class: 'old' }, 'Noch offen aus früheren Phasen');
  let devOpen = false;
  const devLine = btn('', 'line', () => { devOpen = !devOpen; refresh(); }, 'Was der Monitor von selbst erkennt');
  const devTx = h('span'), devMore = h('small');
  devLine.append(devTx, devMore);
  const lateLine = btn('', 'line', () => openSheet({ id: 'late', title: 'Früher offen', body: lateBody }));
  const lateBody = () => [h('p', { class: 'q' }, 'Abhaken geht auch jetzt noch. Die Zeit wird mit gespeichert.'), h('div', { class: 'list' }, ...(scen.run ? measures(scen.run).allLate.map((x) => row(x, 'late:')) : []))];
  const lines = h('div', { class: 'lines' }, devLine, lateLine);
  const course = h('div', { class: 'work' }, say, list, lines);
  let phaseKey = '';
  refreshers.push(() => {
    const run = scen.run;
    if (!run || run.ended) { phaseKey = ''; return; }
    const ph = run.phase;
    const key = `${run.st.startedAt}|${run.st.path.length}|${ph.id}`;
    if (key !== phaseKey) {
      phaseKey = key; devOpen = false;
      const t = phaseText(ph.note);
      setText(phName, ph.name); setText(phText, t.text);
      phFacts.replaceChildren(...t.facts.map((f) => h('li', {}, f)));
    }
    const m = measures(run);
    fill(list, [...m.own.map((x) => row(x, '')), ...(m.late.length ? [oldHead, ...m.late.map((x) => row(x, ''))] : [])]);
    list.classList.toggle('two', m.own.length + m.late.length > 5);
    show(devLine, m.device.length > 0);
    if (m.device.length) {
      const seen = m.device.filter(run.isDone);
      setText(devTx, `Vom Monitor erkannt: ${seen.length} von ${m.device.length}`);
      const names = (l: Item[]) => l.map((x) => SEEN_SHORT[x.c.auto!] ?? x.c.text).join(', ');
      const open = m.device.filter((x) => !run.isDone(x));
      setText(devMore, devOpen ? [seen.length ? `Erkannt: ${names(seen)}` : '', open.length ? `Offen: ${names(open)}` : ''].filter(Boolean).join('. ') : '');
      devLine.setAttribute('aria-expanded', String(devOpen));
    }
    const rest = m.allLate.filter((x) => !run.isDone(x)).length;
    show(lateLine, m.allLate.length > m.late.length);
    setText(lateLine, `Früher offen: ${rest}`);
    if (sheetId() === 'late') for (const x of m.allLate) row(x, 'late:');
  });

  // ───────── free exercise: the values are the page ─────────
  const freeRhythm = btn('', 'key', openRhythm);
  refreshers.push(() => { setText(freeRhythm, `Rhythmus: ${rhythmDef(val('rhythm')).label}`); freeRhythm.classList.toggle('pend', draft.pending('rhythm') || draft.pending('pulse')); });
  const freeWork = h('div', { class: 'work freeWork' },
    h('div', { class: 'say' }, h('h2', {}, 'Patient'), h('p', {}, 'Werte wählen, dann unten rechts senden.')),
    valueRows(), h('div', { class: 'two' }, freeRhythm, btn('Selten gebraucht', 'key', () => openRare())), transitionSeg());
  const openRare = () => openSheet({ id: 'rare', title: 'Selten gebraucht', body: () => rareItems(openRare, () => ibpBox) });

  // ───────── monitor at a glance ─────────
  const wave = h('img', { class: 'wave', alt: '' });
  const cell = (name: string) => { const b = h('b'); const el = h('div', {}, h('small', {}, name), b); return { el, set(v: string, on: boolean, alarm: boolean) { setText(b, v); el.classList.toggle('off', !on); el.classList.toggle('al', on && alarm); } }; };
  const cells = { hr: cell('HF'), spo2: cell('SpO₂'), nibd: cell('RR'), etco2: cell('etCO₂') };
  const monLine = h('p');
  const mini = btn('', 'mon', () => openSheet({ id: 'monitor', title: 'Monitor', body: () => [monitorBox] }), 'Monitorbild und Alarme zeigen');
  mini.append(wave, h('div', { class: 'vals' }, cells.hr.el, cells.spo2.el, cells.nibd.el, cells.etco2.el), monLine);
  let waveKey = '';
  refreshers.push(() => {
    if (!mini.isConnected) return;
    const st: P = powered() && snap ? snap.patient : draft.base;
    const d = snap?.display, on = powered();
    const puls = perfused(st), org = rhythmDef(st.rhythm).organized;
    const seen = { hr: on && !!snap && (snap.sensors.ecg4 || snap.sensors.ecg6 || snap.sensors.padsContact), spo2: on && !!snap?.sensors.spo2, nibd: on && !!d?.nibd, etco2: on && !!snap?.sensors.co2 };
    const al = alarmParams(on ? d?.alarms : undefined);
    cells.hr.set(org ? String(st.hr) : '--', seen.hr, al.has('hr'));
    cells.spo2.set(puls ? String(st.spo2) : '--', seen.spo2, al.has('spo2'));
    cells.nibd.set(puls ? `${st.sys}/${st.dia}` : '--', seen.nibd, al.has('sys') || al.has('dia'));
    cells.etco2.set(String(st.etco2), seen.etco2, al.has('etco2'));
    // the picture follows slow transitions in steps, it does not need every beat
    const w = { ...st, hr: Math.round(st.hr / 5) * 5, muscleArtifact: 0, motionArtifact: 0 };
    const k = [w.rhythm, w.hr, w.pulse, w.cpr, w.vfAmplitudeMv, w.pvcPerMin, w.stElevationMv, w.implantedPacer].join('|');
    if (k !== waveKey) { waveKey = k; wave.src = waveImage('ecg', { ...w, rr: 0, etco2: 0, sys: 120, dia: 80 }, 460, 96); }
    wave.classList.toggle('off', !seen.hr);
    const label = `${rhythmDef(st.rhythm).label}${org && !st.pulse ? ' ohne Puls' : ''}`;
    setText(monLine, !online() ? `${label}. Kein Monitor verbunden` : !on ? `${label}. Monitor ist aus` : Object.values(seen).every(Boolean) ? label : `${label}. Grau: am Monitor noch nicht gemessen`);
  });
  const hlw = cprKey();
  const patKey = btn('Patient ändern', 'key pat', () => { tab = 'course'; openPatient(); });
  const side = h('div', { class: 'side' }, mini, hlw, patKey);
  refreshers.push(() => {
    const st = draft.current();
    side.classList.toggle('noHlw', scen.stage() === 'run' && perfused(st) && !cprOn());
  });

  // ───────── foot: ways on, or „Senden“ in a free exercise ─────────
  const waysEl = h('div', { class: 'ways' });
  let waysKey = '', waysAt = 0, wayRows: { l: HTMLElement; s: HTMLElement; b: HTMLButtonElement }[] = [];
  refreshers.push(() => {
    const run = scen.run;
    if (!run || run.ended) { waysKey = ''; return; }
    const l: Way[] = ways(run, scen.obsNow());
    const key = `${run.st.startedAt}|${run.st.path.length}|${l.map((w) => w.to).join()}`;
    if (key !== waysKey) {
      waysKey = key; waysAt = performance.now();
      wayRows = l.map((w) => {
        const t = h('b'), s = h('small');
        const b = btn(h('span', {}, t, s), 'go', () => { if (performance.now() - waysAt > GUARD_MS) scen.advance(w.to, w.label === t.textContent && w.sub.startsWith('dann') ? w.label : 'Instruktor'); });
        b.dataset.to = w.to;
        return { l: t, s, b };
      });
      waysEl.replaceChildren(...wayRows.map((r) => r.b));
    }
    l.forEach((w, i) => { const r = wayRows[i]; setText(r.l, w.label); setText(r.s, w.sub); r.b.classList.toggle('hot', w.hot); });
  });
  const freeWays = h('div', { class: 'ways' }, discardKey('go discard'), sendKey('go send'));
  const footEl = h('footer', { class: 'foot' }, foot.merk, foot.strip, waysEl);

  // ───────── drawer „Patient ändern“ ─────────
  type Tab = 'course' | 'values' | 'rhythm' | 'rare';
  let tab: Tab = 'course';
  const sheetValues = valueRows();
  function openPatient() { openSheet({ id: 'patient', title: 'Patient ändern', body: patientBody }); }
  const tabs = choice<Tab>('Patient ändern', [['course', 'Verlauf'], ['values', 'Werte'], ['rhythm', 'Rhythmus'], ['rare', 'Selten']], () => tab, (v) => { tab = v; redrawSheet('patient'); }, 'tabs');
  function saver(kind: 'life' | 'scenario'): Node[] {
    const run = scen.run!;
    const script = run.sc.script;
    const idea = kind === 'life' ? script?.saverLife : script?.saverScenario;
    const ts = run.phase.next.filter((t) => t.saver === kind);
    return [
      h('h3', {}, kind === 'life' ? 'Leichter' : 'Schwerer'),
      ...ts.map((t) => { const label = t.label?.trim() || run.sc.phases.find((p) => p.id === t.to)?.name || 'Weiter'; return item(label, 'sofort, mit Rückgängig', () => { closeSheet(); scen.advance(t.to, label); }); }),
      ...(idea ? [h('p', { class: 'q' }, idea)] : ts.length ? [] : [h('p', { class: 'q' }, 'Für diesen Fall nicht vorgesehen.')]),
      ...(idea && !ts.length ? [btn('Als eingesetzt notieren', 'key', () => { store.instr(tNow(), `${kind === 'life' ? 'Hilfe' : 'Erschwernis'} eingesetzt: ${idea}`); saveSession(); closeSheet(); hooks.say('Im Journal notiert'); })] : []),
    ];
  }
  const patientBody = (): Node[] => [tabs, ...(tab === 'course' ? (scen.run && !scen.run.ended ? [...saver('life'), ...saver('scenario')] : []) : tab === 'values' ? [sheetValues, sendBox()] : tab === 'rhythm' ? [...rhythmBody(), sendBox()] : rareItems(openPatient, () => ibpBox))];

  // ───────── drawer „Mehr“ ─────────
  const free = () => scen.stage() === 'none';
  function openMore() { openSheet({ id: 'more', title: 'Mehr', body: moreBody }); }
  const clockLbl = altLabel(['Uhr anhalten', 'Uhr weiterlaufen lassen']);
  const clockSub = h('small');
  const clockKey = btn(h('span', {}, h('b', {}, clockLbl.el), clockSub), 'key it', () => { clock.toggle(tNow()); saveSession(); refresh(); });
  refreshers.push(() => { clockLbl.set(clock.running ? 'Uhr anhalten' : 'Uhr weiterlaufen lassen'); setText(clockSub, clock.running ? 'läuft' : 'steht'); });
  const moreBody = (): Node[] => [
    ...(free() ? [] : [
      item('Fall nachlesen', 'Lage, Figurant, Antworten auf Nachfrage', () => openCase(scen.run!.sc, openMore)),
      item('Phase wählen', 'springen, Zeitautomatik anhalten', openPhases)]),
    item('Störung einspielen', 'Elektrode lose, Akku leer, Nachricht der Leitstelle', openFaults),
    item('Sensoren anlegen', 'was das Team am Patienten anbringt', () => openSheet({ id: 'sensors', title: 'Sensoren', back: openMore, body: () => [sensorsBox] })),
    item('Journal und Ausdrucke', 'alles seit dem Start', () => openSheet({ id: 'journal', title: 'Journal', back: openMore, body: () => [journalBox] })),
    ctx.talk, ctx.recKey,
    ...(free() ? [clockKey, item('Uhr auf null stellen', '', () => confirmDo('Uhr auf null stellen?', 'Die Übungszeit beginnt wieder bei 0:00. Journal und Patient bleiben.', 'Auf null stellen', () => { clock.reset(); clock.start(tNow()); saveSession(); refresh(); }))] : []),
    item(free() ? 'Übung beenden' : 'Szenario beenden', 'weiter zur Nachbesprechung', () => {
      closeSheet();
      if (free()) ctx.endFree(); else scen.advance('end', 'Instruktor');
    }),
  ];
  const openPhases = () => openSheet({ id: 'phase', title: 'Phase wählen', back: openMore, body: () => {
    const run = scen.run!;
    const seen = new Set(run.visited().map((p) => p.id));
    return [
      ...run.sc.phases.map((p) => { const cur = p.id === run.phase.id; const b = item(p.name, cur ? 'läuft gerade' : seen.has(p.id) ? 'schon gespielt' : 'noch nicht gespielt', () => { closeSheet(); scen.advance(p.id, 'Sprung'); }, p.id); b.disabled = cur; return b; }),
      ...(run.phase.next.some((t) => t.kind === 'time') ? [btn(run.held ? 'Zeitautomatik fortsetzen' : 'Zeitautomatik anhalten', 'key', () => { scen.hold(!run.held); closeSheet(); })] : []),
    ];
  } });
  const openFaults = () => openSheet({ id: 'fault', title: 'Störung einspielen', back: openMore, body: () => [
    item('Sensor oder Elektrode lose', 'EKG, SpO₂, CO₂, Manschette, Pads, Temperatur', () => openSheet({ id: 'fault:sensor', title: 'Sensor oder Elektrode', back: openFaults, body: () => [sensorsBox] })),
    item('Module, Akku, Papier', 'Funkverbindung, Ladestand, Netzbetrieb, Druckerpapier', () => openSheet({ id: 'fault:module', title: 'Module, Akku, Papier', back: openFaults, body: () => [modulesBox] })),
    item('Kein Funknetz', 'Übertragung des 12-Kanal-EKG schlägt fehl', () => openSheet({ id: 'fault:radio', title: 'Funknetz', back: openFaults, body: () => [radioBox] })),
    item('Nachricht der Leitstelle', 'Vorlagen oder eigener Text', () => openSheet({ id: 'fault:msg', title: 'Nachricht der Leitstelle', back: openFaults, body: () => [messageBox] })),
  ] });

  // ───────── after the end: what is still open ─────────
  const ckHead = h('p'), ckMarks = h('div', { class: 'abs' }), ckMarksH = h('h3', {}, 'Marken einordnen'), ckList = h('div', { class: 'abs' }), ckDev = h('p', { class: 'q' });
  const ckCount = h('span');
  const checkBody = h('div', { class: 'body checkBody' }, h('div', { class: 'work' }, h('div', { class: 'say' }, h('h2', {}, 'Kurz abgleichen'), ckHead), ckMarksH, ckMarks, ckList, ckDev));
  const checkFoot = h('footer', { class: 'foot' },
    btn('Zurück', 'merk', () => confirmDo('Szenario fortsetzen?', 'Das Szenario läuft in der letzten Phase weiter.', 'Fortsetzen', () => setTimeout(scen.resume, 0)), 'Szenario fortsetzen'),
    h('div', { class: 'strip' }, ckCount), h('div', { class: 'ways' }, btn(h('span', {}, h('b', {}, 'Zur Nachbesprechung'), h('small', {}, 'geht jederzeit')), 'go hot', () => scen.review(true))));
  const answerRow = (text: string, sub: string, opts: [string, () => boolean, () => void][]) => {
    const bs = opts.map(([l, on, set]) => { const b = btn(l, 'pill', () => { set(); refresh(); }); return { b, on }; });
    const el = h('div', { class: 'ab' }, h('span', {}, text, sub ? h('small', {}, sub) : ''), ...bs.map((x) => x.b));
    return { el, set() { for (const { b, on } of bs) { const v = on(); b.classList.toggle('on', v); b.setAttribute('aria-pressed', String(v)); } } };
  };
  let ckKey = '', ckRows: { set(): void }[] = [];
  refreshers.push(() => {
    const run = scen.run;
    if (scen.stage() !== 'check' || !run) { ckKey = ''; return; }
    const key = `${run.st.startedAt}|${run.st.endedAt}`;
    if (key !== ckKey) {
      ckKey = key;
      const marks = store.openMarks().filter((m) => m.at >= run.st.startedAt), asked = run.asked();
      const phaseAt = (at: number) => { const p = [...run.st.path].reverse().find((x) => x.phase !== 'end' && x.at <= at); return run.sc.phases.find((x) => x.id === p?.phase)?.name ?? ''; };
      const mk = marks.map((m) => { const t = (tone: 'pos' | 'neg'): [string, () => boolean, () => void] => [tone === 'pos' ? 'Gut' : 'Ansprechen', () => store.get(m.key)?.mark?.tone === tone, () => { const i = store.get(m.key)?.mark ?? {}; store.classify(m.key, { ...i, tone: i.tone === tone ? undefined : tone }); saveSession(); }]; return answerRow(`Marke ${mmss(Math.max(0, m.at - run.st.startedAt))}`, phaseAt(m.at), [t('pos'), t('neg')]); });
      const as = asked.map((x) => { const a = (v: 'done' | 'missed'): [string, () => boolean, () => void] => [v === 'done' ? 'Gemacht' : 'Nicht gemacht', () => run.st.answers?.[run.checkKey(x.i, x.phase)] === v, () => scen.answer(x.phase, x.i, run.st.answers?.[run.checkKey(x.i, x.phase)] === v ? null : v)]; return answerRow(x.c.text, '', [a('done'), a('missed')]); });
      ckRows = [...mk, ...as];
      ckMarks.replaceChildren(...mk.map((r) => r.el)); ckList.replaceChildren(...as.map((r) => r.el));
      show(ckMarksH, mk.length > 0);
      setText(ckHead, as.length ? 'Was haben Sie nicht abgehakt, aber gesehen? Unbeantwortetes gilt als nicht beobachtet und kommt nicht als Kritik in die Nachbesprechung.' : 'Alle Maßnahmen sind abgehakt.');
      const dev = [...new Set(run.visited().flatMap((p) => run.items(p)).filter((x) => seenByDevice(x.c) && !run.isDone(x)).map((x) => SEEN_SHORT[x.c.auto!] ?? x.c.text))];
      setText(ckDev, dev.length ? `Am Monitor nicht erfolgt: ${dev.join(', ')}` : '');
    }
    for (const r of ckRows) r.set();
    const n = run.asked().length;
    setText(ckCount, n ? `${n - run.unanswered().length} von ${n} beantwortet` : '');
  });

  return {
    /** content between head and foot */
    page: (mode: 'run' | 'free' | 'check'): HTMLElement[] => {
      if (mode === 'check') return [checkBody, checkFoot];
      footEl.replaceChildren(foot.merk, foot.strip, mode === 'free' ? freeWays : waysEl);
      patKey.hidden = mode === 'free';
      return [h('div', { class: `body run ${mode}` }, mode === 'free' ? freeWork : course, side), footEl];
    },
    openMore,
  };
}
/** everything there is to read about a case */
export function openCase(sc: Scenario, back?: () => void) { openSheet({ id: 'case', title: 'Fall nachlesen', body: () => caseBody(sc), ...(back ? { back } : {}) }); }
export function caseBody(sc: Scenario): Node[] {
  const s = sc.script;
  const part = (t: string, x: string | string[] | undefined) => { const l = (Array.isArray(x) ? x : [x ?? '']).filter(Boolean); return l.length ? [h('h3', {}, t), l.length > 1 ? h('ul', {}, ...l.map((y) => h('li', {}, y))) : h('p', { class: 'q' }, l[0])] : []; };
  return [
    ...part('Lage', sc.info), ...part('Figurant', s?.roleplay), ...part('Patient auf Nachfrage', s?.patient), ...part('Codewort', s?.codeword),
    ...part('Lernziele', sc.goals), ...part('Lernziele Team', sc.goalsCrm), ...part('Wenn es zu schwer ist', s?.saverLife), ...part('Wenn es zu leicht ist', s?.saverScenario),
    ...part('Requisiten und Vorbereitung', s?.props), ...part('Besetzung', s?.crew),
  ];
}
