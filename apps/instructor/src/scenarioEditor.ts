/**
 * Szenario-Editor im Instruktor (Fenster): Einsatzmeldung, Skript, Phasen mit Zustand, Maßnahmen und Auslösern,
 * laufende Prüfung (checkScenario). Speichert in die eigenen Szenarien des Geräts.
 */
import { DEFAULT_PATIENT, normalizePatient, RHYTHMS, rhythmDef, type PatientState as P, type RhythmId } from '@resqsim/sim-core';
import { btn, h, setText } from './dom';
import { diffState, fmt, full, type NumKey, SPEC } from './instructorModel';
import {
  AUTO_LABEL, checkScenario, copyScenario, DIFFICULTIES, DISPATCH_CODES, emptyPhase, EVENT_KINDS, exportScenarios, LEVEL_RANGES, LEVEL_SHORT, LEVELS, newId,
  sanitizeScenario, SCRIPT_FIELDS, stateLine, TRIGGER_LABEL, triggerText,
  type Auto, type Check, type Difficulty, type Issue, type Level, type Phase, type Scenario, type TriggerKind,
} from './scenarioModel';
import type { ScenarioCtx } from './scenarioUi';

/** Was der Editor von der Szenarienseite braucht */
export interface EditorEnv {
  ctx: ScenarioCtx;
  /** mitgelieferte und eigene Szenarien (für die Kategorien) */
  all(): Scenario[];
  own(): readonly Scenario[];
  /** eigene Szenarien ersetzen und speichern */
  setOwn(list: Scenario[]): void;
  openLibrary(): void;
  libSelect(opts: [string, string][], cur: string, on: (v: string) => void): HTMLSelectElement;
  /** vorgesehene Besetzung (dieselbe Stufenwahl wie vor dem Start) */
  crewPick(w: Scenario): HTMLElement;
}

const SCRIPT_HINT: Record<keyof NonNullable<Scenario['script']>, string> = {
  crew: 'z. B. 1 NFS, 2 RS, 1 Figurant:in',
  plenum: 'Worum es geht und worauf das Plenum achten soll – darf mehr verraten als das Briefing',
  roleplay: 'Aufenthaltsort, Verhalten, Text des Figuranten',
  codeword: 'z. B. „Biene“: gibt zusätzlich eine Allergie an',
  patient: 'Antworten auf Nachfrage (Anamnese)',
  props: 'Requisiten, Raum, Vorbereitung des Simulators',
  saverScenario: 'Wendung, wenn das Szenario zu leicht läuft',
  saverLife: 'Hilfe zum positiven Abschluss, wenn es zu schwer wird',
};
const fileName = (s: string) => s.normalize('NFKD').replace(/[^\w-]+/g, '_').replace(/_+/g, '_').slice(0, 40) || 'szenario';

const BOOLS: [keyof P, string][] = [['co2Obstruction', 'Atemwegsobstruktion'], ['implantedPacer', 'Implantierter Schrittmacher'], ['pacingMechanicalCapture', 'Mechanische Capture']];
const MAIN_KEYS: NumKey[] = ['hr', 'sys', 'dia', 'spo2', 'etco2', 'rr', 'temp1'];
export function openScenarioEditor(env: EditorEnv, src: Scenario, isNew: boolean) {
  const { ctx, all, openLibrary, libSelect, crewPick } = env;
  const w = JSON.parse(JSON.stringify(src)) as Scenario;
  delete w.builtin;
  const box = h('div', { class: 'scEd' });
  const issuesBox = h('div', { class: 'issues' });
  let saveBtn: HTMLButtonElement | null = null;
  const validate = () => {
    const l = checkScenario(w);
    issuesBox.innerHTML = '';
    for (const i of l) issuesBox.appendChild(h('div', { class: i.level }, i.text));
    if (!l.length) issuesBox.appendChild(h('div', { class: 'ok' }, 'Keine Fehler, keine medizinischen Warnungen.'));
    if (saveBtn) saveBtn.disabled = l.some((i) => i.level === 'error');
    for (const card of Array.from(box.querySelectorAll<HTMLElement>('.phEd'))) {
      const mine = l.filter((i) => i.phase === card.dataset.id);
      card.classList.toggle('warn', mine.length > 0);
      const sl = card.querySelector('.phIssues');
      if (sl) { sl.innerHTML = ''; for (const i of mine) sl.appendChild(h('div', { class: i.level }, i.text)); }
    }
    return l;
  };
  const text = (label: string, get: () => string, set: (v: string) => void, multi = false, max = 4000, placeholder = '') => {
    const inp = (multi ? h('textarea', { rows: '3', maxlength: String(max), placeholder }) : h('input', { type: 'text', maxlength: String(max), placeholder })) as HTMLInputElement;
    inp.value = get();
    inp.addEventListener('input', () => { set(inp.value); validate(); });
    return h('label', { class: 'field' }, h('span', {}, label), inp);
  };
  const select = <T extends string>(opts: [T, string][], cur: T, on: (v: T) => void, cls = '') => {
    const s = h('select', { class: cls }) as HTMLSelectElement;
    for (const [v, l] of opts) { const o = h('option', { value: v }, l) as HTMLOptionElement; if (v === cur) o.selected = true; s.appendChild(o); }
    s.addEventListener('change', () => on(s.value as T));
    return s;
  };
  /** aufklappbare Abschnitte; offen/zu bleibt beim Neuaufbau erhalten */
  const openSec = new Set<string>(isNew && !src.name ? ['Einsatzmeldung'] : []);
  const openPh = new Set<string>(isNew && !src.name ? [w.phases[0].id] : []);
  const section = (title: string, preview: string, ...kids: (Node | string)[]) => {
    const el = h('details', { class: 'edSec' }, h('summary', {}, h('b', {}, title), h('small', {}, preview)), ...kids) as HTMLDetailsElement;
    el.open = openSec.has(title);
    el.addEventListener('toggle', () => { if (el.open) openSec.add(title); else openSec.delete(title); });
    return el;
  };
  const render = () => {
    const scroller = box.closest('.box') as HTMLElement | null;
    const y = scroller?.scrollTop ?? 0;
    box.innerHTML = '';
    const sw = h('input', { type: 'checkbox' }) as HTMLInputElement;
    sw.checked = w.sensorsOff;
    sw.addEventListener('change', () => { w.sensorsOff = sw.checked; });
    // Kategorie: Auswahlliste (eine <datalist> öffnet Chrome an falscher Stelle und filtert auf den aktuellen Wert)
    const cats = [...new Set(all().map((s) => s.category).concat('Eigene Szenarien', w.category).filter(Boolean))].sort((a, b) => a.localeCompare(b, 'de'));
    const NEW = '\u0000neu';
    const catNew = h('input', { type: 'text', maxlength: '40', placeholder: 'Name der neuen Kategorie', 'aria-label': 'Neue Kategorie' }) as HTMLInputElement;
    catNew.hidden = true;
    catNew.addEventListener('input', () => { w.category = catNew.value.trim() || 'Eigene Szenarien'; validate(); });
    const catSel = libSelect([...cats.map((c) => [c, c] as [string, string]), [NEW, '＋ Neue Kategorie …']], w.category, (v) => {
      catNew.hidden = v !== NEW;
      if (v === NEW) { catNew.value = ''; catNew.focus(); } else w.category = v;
      validate();
    });
    catSel.setAttribute('aria-label', 'Kategorie');
    const catField = h('label', { class: 'field' }, h('span', {}, 'Kategorie'), h('div', { class: 'catPick' }, catSel, catNew));
    const d = () => (w.dispatch ??= { keyword: '', location: '', patient: '', units: '' });
    const dField = (label: string, k: keyof NonNullable<Scenario['dispatch']>, ph: string, max: number) => text(label, () => w.dispatch?.[k] ?? '', (v) => { d()[k] = v; }, false, max, ph);
    box.append(
      h('div', { class: 'edGrid' }, text('Name', () => w.name, (v) => { w.name = v; }, false, 80), catField,
        h('label', { class: 'field' }, h('span', {}, 'Schwierigkeit'), (() => {
          const sel = select<string>([['', '–'], ...DIFFICULTIES.map((x) => [x, x] as [string, string])], w.difficulty ?? '', (v) => { if (v) w.difficulty = v as Difficulty; else delete w.difficulty; });
          sel.setAttribute('aria-label', 'Schwierigkeit');
          return sel;
        })())),
      h('label', { class: 'sw' }, h('span', {}, 'Sensoren zu Beginn abgenommen'), sw),
      section('Einsatzmeldung', w.dispatch?.keyword || (w.briefing ? w.briefing.slice(0, 60) : 'Alarmkarte für die Teilnehmer'),
        h('div', { class: 'edGrid two' },
          h('label', { class: 'field' }, h('span', {}, 'Einsatzcode'), (() => {
            const sel = select([['', 'ohne Code'], ...DISPATCH_CODES.map((c) => [c[1], `${c[1]} – ${c[2]}`] as [string, string])], w.dispatch?.code ?? '', (v) => { if (v) d().code = v; else if (w.dispatch) delete w.dispatch.code; validate(); });
            sel.setAttribute('aria-label', 'Einsatzcode');
            return sel;
          })()),
          dField('Stichwort', 'keyword', 'z. B. Brustschmerz, kaltschweißig', 120), dField('Einsatzort', 'location', 'z. B. Wohnung, 2. Stock – Lindenweg 4', 160),
          dField('Patient', 'patient', 'z. B. männlich, 58 Jahre', 120), dField('Alarmiert', 'units', 'z. B. RTW, NEF', 120)),
        text('Meldebild (wird vorgelesen)', () => w.briefing, (v) => { w.briefing = v; }, true)),
      section('Für den Instruktor', w.goals.length ? `${w.goals.length} Lernziel${w.goals.length === 1 ? '' : 'e'}` : 'Hintergrund, Lösung, Lernziele',
        text('Hintergrund und Lösung', () => w.info, (v) => { w.info = v; }, true),
        text('Lernziele medizinisch (eines je Zeile)', () => w.goals.join('\n'), (v) => { w.goals = v.split('\n').map((x) => x.trim()).filter(Boolean); }, true),
        text('Lernziele CRM und Human Factors (eines je Zeile)', () => (w.goalsCrm ?? []).join('\n'), (v) => { const l = v.split('\n').map((x) => x.trim()).filter(Boolean); if (l.length) w.goalsCrm = l; else delete w.goalsCrm; }, true, 4000, 'z. B. Fixierungsfehler vermeiden')),
      section('Durchführung', w.script?.crew || (w.script ? 'Skript hinterlegt' : 'Plenum, Figurant, Requisiten, Rettungsanker'),
        crewPick(w),
        ...SCRIPT_FIELDS.map(([k, label, max]) => text(label, () => w.script?.[k] ?? '', (v) => {
          const sc = (w.script ??= { plenum: '', roleplay: '', codeword: '', patient: '', props: '', saverScenario: '', saverLife: '', crew: '' });
          sc[k] = v;
          if (!Object.values(sc).some((x) => x.trim())) delete w.script;
        }, max > 300, max, SCRIPT_HINT[k]))),
      h('div', { class: 'sectionTitle' }, 'Phasen', h('small', {}, 'antippen zum Bearbeiten')),
    );
    w.phases.forEach((ph, idx) => box.appendChild(phaseCard(ph, idx)));
    box.appendChild(btn('＋ Phase hinzufügen', 'addCard', () => { const np = emptyPhase(w.phases.length + 1); openPh.add(np.id); w.phases.push(np); render(); }));
    box.appendChild(h('div', { class: 'sectionTitle' }, 'Prüfung'));
    box.appendChild(issuesBox);
    if (!isNew && env.own().some((x) => x.id === src.id)) {
      box.appendChild(h('div', { class: 'edMore' },
        btn('Duplizieren', 'textBtn', () => { env.setOwn([...env.own(), copyScenario(src)]); ctx.toast('Kopie angelegt'); openLibrary(); }),
        btn('Exportieren', 'textBtn', () => ctx.download(new Blob([exportScenarios([src])], { type: 'application/json' }), `szenario-${fileName(src.name)}.json`)),
        btn('Löschen …', 'textBtn danger', () => ctx.confirmDo('Szenario löschen?', `„${src.name}“ wird von diesem Gerät gelöscht.`, 'Löschen', () => { env.setOwn(env.own().filter((x) => x.id !== src.id)); setTimeout(openLibrary, 0); }))));
    }
    validate();
    if (scroller) scroller.scrollTop = y;
  };
  const phaseOpts = (selfId: string): [string, string][] => [...w.phases.filter((p) => p.id !== selfId).map((p) => [p.id, `${w.phases.indexOf(p) + 1}: ${p.name || '(ohne Name)'}`] as [string, string]), ['end', 'Ende des Szenarios']];
  function phaseCard(ph: Phase, idx: number) {
    const nx = ph.next.map((t) => `${triggerText(t)} → ${t.to === 'end' ? 'Ende' : (w.phases.findIndex((p) => p.id === t.to) + 1 || '?')}`).join(' · ');
    // Kopf (immer sichtbar): Nummer, Name, Zustand und Übergänge – aufgeklappt die Felder
    const line = h('small', { class: 'target' });
    const card = h('details', { class: 'phEd' }, h('summary', {}, h('b', { class: 'no' }, String(idx + 1)), h('span', { class: 'nm' }, ph.name || '(ohne Name)'), line)) as HTMLDetailsElement;
    card.open = openPh.has(ph.id);
    card.addEventListener('toggle', () => { if (card.open) openPh.add(ph.id); else openPh.delete(ph.id); });
    card.dataset.id = ph.id;
    const name = h('input', { type: 'text', maxlength: '80', class: 'phNameIn', 'aria-label': 'Name der Phase' }) as HTMLInputElement;
    name.value = ph.name;
    name.addEventListener('input', () => { ph.name = name.value; validate(); });
    name.addEventListener('change', () => render()); // Zielauswahl anderer Phasen aktualisieren
    const move = (d: number) => { const j = idx + d; if (j < 0 || j >= w.phases.length) return; [w.phases[idx], w.phases[j]] = [w.phases[j], w.phases[idx]]; render(); };
    card.appendChild(h('div', { class: 'phEdHead' }, h('b', {}, String(idx + 1)), name,
      btn('↑', 'iconBtn', () => move(-1), 'nach oben'), btn('↓', 'iconBtn', () => move(1), 'nach unten'),
      btn('⧉', 'iconBtn', () => { const c = JSON.parse(JSON.stringify(ph)) as Phase; c.id = newId('p'); c.name = `${ph.name} (Kopie)`; openPh.add(c.id); w.phases.splice(idx + 1, 0, c); render(); }, 'Phase duplizieren'),
      btn('✕', 'iconBtn', () => {
        if (w.phases.length <= 1) { ctx.toast('Mindestens eine Phase'); return; }
        w.phases.splice(idx, 1);
        for (const p of w.phases) p.next = p.next.filter((t) => t.to !== ph.id);
        render();
      }, 'Phase löschen')));
    // Zustand
    const st = () => normalizePatient(full(ph.p));
    const updLine = () => setText(line, `${stateLine(st())}${nx ? ` · weiter: ${nx}` : ' · Ende'}`);
    updLine();
    const fromPreset = select<string>([['', 'Zustand aus Vorlage …'], ...ctx.presets().map((p) => [p.name, `${p.group}: ${p.name}`] as [string, string])], '', (v) => {
      const p = ctx.presets().find((x) => x.name === v);
      if (p) { ph.p = { ...p.p }; if (p.reset) ph.reset = true; render(); }
    });
    const fromDev = btn('Zustand vom Monitor übernehmen', 'chip', () => { const s = ctx.snap(); if (!s) return ctx.toast('Kein Monitor verbunden'); ph.p = diffState(s.patient, DEFAULT_PATIENT); render(); });
    const fromDraft = btn('Entwurf übernehmen', 'chip', () => { ph.p = diffState(ctx.draft.current(), DEFAULT_PATIENT); render(); });
    const num = (k: NumKey) => {
      const s = SPEC[k]!;
      const inp = h('input', { type: 'number', inputmode: 'decimal', min: String(s.min), max: String(s.max), step: String(s.step), placeholder: fmt(k, DEFAULT_PATIENT[k] as number) }) as HTMLInputElement;
      if (ph.p[k] !== undefined) inp.value = String(ph.p[k]);
      inp.addEventListener('change', () => {
        const v = inp.value.trim() === '' ? NaN : Number(inp.value.replace(',', '.'));
        if (Number.isFinite(v)) (ph.p as Record<string, unknown>)[k] = Math.max(s.min, Math.min(s.max, v));
        else delete ph.p[k];
        if (k === 'temp1') { if (ph.p.temp1 !== undefined) ph.p.temp2 = Math.round((ph.p.temp1 - 0.2) * 10) / 10; else delete ph.p.temp2; }
        updLine(); validate();
      });
      return h('label', { class: 'nf' }, h('span', {}, s.label.replace(/\s*\(.*\)$/, '')), inp);
    };
    const rh = select<RhythmId>(RHYTHMS.map((r) => [r.id, r.label] as [RhythmId, string]), st().rhythm, (v) => {
      ph.p.rhythm = v;
      const r = rhythmDef(v);
      if (!r.organized) { ph.p.pulse = false; ph.p.rr = 0; if (ph.p.etco2 === undefined || ph.p.etco2 > 20) ph.p.etco2 = 12; delete ph.p.hr; }
      else if (v !== 'ASY') ph.p.hr = r.defaultHr;
      render();
    });
    const pulse = h('input', { type: 'checkbox' }) as HTMLInputElement;
    pulse.checked = st().pulse;
    pulse.addEventListener('change', () => {
      ph.p.pulse = pulse.checked;
      if (!pulse.checked) { ph.p.rr = 0; ph.p.cpr = false; if (ph.p.etco2 === undefined || ph.p.etco2 > 20) ph.p.etco2 = 12; }
      render();
    });
    const cpr = h('input', { type: 'checkbox' }) as HTMLInputElement;
    cpr.checked = !!ph.p.cpr;
    cpr.addEventListener('change', () => { ph.p.cpr = cpr.checked; if (cpr.checked && !ph.p.rr) ph.p.rr = 10; render(); });
    const reset = h('input', { type: 'checkbox' }) as HTMLInputElement;
    reset.checked = !!ph.reset;
    reset.addEventListener('change', () => { ph.reset = reset.checked; validate(); });
    const dur = select<string>([['0', 'sofort'], ['10', '10 s'], ['30', '30 s'], ['60', '1 min'], ['120', '2 min'], ['300', '5 min']], String(ph.durS), (v) => { ph.durS = Number(v); });
    if (![0, 10, 30, 60, 120, 300].includes(ph.durS)) dur.appendChild(h('option', { value: String(ph.durS), selected: '' }, `${ph.durS} s`));
    const more = h('details', { class: 'more' }, h('summary', {}, 'weitere Werte (EKG, Perfusion, Drücke, Schrittmacher, HLW-Qualität)'),
      h('div', { class: 'nfGrid' }, ...(Object.keys(SPEC) as NumKey[]).filter((k) => !MAIN_KEYS.includes(k) && k !== 'temp2').map(num)),
      h('div', { class: 'chips wrap' }, ...BOOLS.map(([k, l]) => {
        const c = h('input', { type: 'checkbox' }) as HTMLInputElement;
        c.checked = !!st()[k];
        c.addEventListener('change', () => { (ph.p as Record<string, unknown>)[k] = c.checked; updLine(); validate(); });
        return h('label', { class: 'sw small' }, h('span', {}, l), c);
      })));
    card.append(
      h('div', { class: 'sectionTitle' }, 'Patientenzustand'),
      h('div', { class: 'chips wrap' }, fromPreset, fromDev, fromDraft),
      h('div', { class: 'nfGrid' },
        h('label', { class: 'nf wide' }, h('span', {}, 'Rhythmus'), rh),
        ...MAIN_KEYS.map(num),
        h('label', { class: 'nf' }, h('span', {}, 'Übergang'), dur)),
      h('div', { class: 'chips wrap' },
        h('label', { class: 'sw small' }, h('span', {}, 'Puls tastbar'), pulse),
        h('label', { class: 'sw small' }, h('span', {}, 'HLW läuft'), cpr)),
      more,
      h('label', { class: 'sw small' }, h('span', {}, 'Ganzen Zustand ersetzen (sonst bleiben Temperatur, HLW und Beatmung im Stillstand, ST-Hebung erhalten)'), reset),
      text('Hinweis für den Instruktor (Lage, Befunde auf Nachfrage)', () => ph.note, (v) => { ph.note = v; }, true),
    );
    // Maßnahmen
    card.appendChild(h('div', { class: 'sectionTitle' }, 'Erwartete Maßnahmen'));
    const autoOpts: [string, string][] = [['', 'von Hand abhaken'], ...(Object.keys(AUTO_LABEL) as Auto[]).map((a) => [a, `automatisch: ${AUTO_LABEL[a]}`] as [string, string])];
    ph.checks.forEach((c, i) => {
      const t = h('input', { type: 'text', maxlength: '200', value: c.text, 'aria-label': 'Maßnahme' }) as HTMLInputElement;
      t.value = c.text;
      t.addEventListener('input', () => { c.text = t.value; });
      const a = select(autoOpts, c.auto ?? '', (v) => { if (v) c.auto = v as Auto; else delete c.auto; if (v === 'event' && !c.ev) c.ev = EVENT_KINDS[1]; render(); });
      // Stufe und Obergrenze in einer Auswahl: „NFS bis NFS“ = Alternative, die ab NKA durch die AML-II-Gabe ersetzt wird
      const lvOpts: [string, string][] = [['', 'RS'], ...LEVELS.map((l) => [l, LEVEL_SHORT[l]] as [string, string]),
        ...LEVEL_RANGES.map(([a, b]) => [`${a}|${b}`, a === b ? `nur ${LEVEL_SHORT[a]}` : `${LEVEL_SHORT[a]}–${LEVEL_SHORT[b]}`] as [string, string])];
      const lv = select(lvOpts, c.bis ? `${c.lv ?? ''}|${c.bis}` : c.lv ?? '', (v) => {
        const [a, b] = v.split('|');
        if (a) c.lv = a as Level; else delete c.lv;
        if (b) c.bis = b as Level; else delete c.bis;
      });
      lv.title = 'Kompetenz: Maßnahme wird nur erwartet, wenn sie im Team mitspielt; „nur …“ bzw. „…–…“: entfällt, wenn eine höhere Stufe mitspielt (deren Alternative gilt)';
      lv.setAttribute('aria-label', 'Kompetenz');
      const row = h('div', { class: 'edRow' }, t, lv, a);
      if (c.auto === 'event') row.appendChild(select(EVENT_KINDS.map((e) => [e, e] as [string, string]), c.ev ?? '', (v) => { c.ev = v; }));
      row.appendChild(btn('✕', 'iconBtn', () => { ph.checks.splice(i, 1); render(); }, 'Maßnahme entfernen'));
      card.appendChild(row);
    });
    card.appendChild(btn('＋ Maßnahme', 'chip', () => { ph.checks.push({ text: '' } as Check); render(); }));
    // Auslöser
    card.appendChild(h('div', { class: 'sectionTitle' }, 'Weiter zur nächsten Phase', h('small', {}, 'der erste erfüllte Auslöser gilt')));
    ph.next.forEach((t, i) => {
      const kind = select((Object.keys(TRIGGER_LABEL) as TriggerKind[]).map((k) => [k, TRIGGER_LABEL[k]] as [TriggerKind, string]), t.kind, (v) => {
        t.kind = v;
        if (v !== 'manual') delete t.saver;
        if (v === 'time' && !t.s) t.s = 120;
        if (v === 'event' && !t.ev) t.ev = EVENT_KINDS[1];
        render();
      });
      const row = h('div', { class: 'edRow' }, kind);
      if (t.kind === 'manual') {
        const l = h('input', { type: 'text', maxlength: '60', placeholder: 'Beschriftung (z. B. „Atropin gegeben“)' }) as HTMLInputElement;
        l.value = t.label ?? '';
        l.addEventListener('input', () => { if (l.value.trim()) t.label = l.value; else delete t.label; });
        // regulärer Weg oder Rettungsanker (erscheint im Ablauf getrennt unter „Rettungsanker“)
        const way = select([['', 'regulär'], ['life', 'Life-Saver (leichter)'], ['scenario', 'Szenario-Saver (schwerer)']] as [string, string][], t.saver ?? '', (v) => {
          if (v === 'life' || v === 'scenario') t.saver = v; else delete t.saver;
          validate();
        });
        way.setAttribute('aria-label', 'Weg');
        row.append(l, way);
      } else if (t.kind === 'time') {
        const s = h('input', { type: 'number', min: '5', max: '3600', step: '5', inputmode: 'numeric', 'aria-label': 'Sekunden' }) as HTMLInputElement;
        s.value = String(t.s ?? 120);
        s.addEventListener('change', () => { t.s = Math.max(5, Math.min(3600, Math.round(Number(s.value) || 0))); validate(); });
        row.append(s, h('span', { class: 'unit' }, 's'));
      } else if (t.kind === 'event') {
        row.appendChild(select(EVENT_KINDS.map((e) => [e, e] as [string, string]), t.ev ?? '', (v) => { t.ev = v; }));
      } else if (['shock', 'analysis', 'rekg', 'syncShock', 'asyncShock'].includes(t.kind)) {
        const n = h('input', { type: 'number', min: '1', max: '20', step: '1', inputmode: 'numeric', 'aria-label': 'Anzahl' }) as HTMLInputElement;
        n.value = String(t.n ?? 1);
        n.addEventListener('change', () => { const v = Math.max(1, Math.min(20, Math.round(Number(n.value) || 1))); if (v > 1) t.n = v; else delete t.n; validate(); });
        row.append(h('span', { class: 'unit' }, 'Anzahl'), n);
      }
      row.append(h('span', { class: 'unit' }, '→'), select(phaseOpts(ph.id), t.to, (v) => { t.to = v; validate(); }));
      row.appendChild(btn('✕', 'iconBtn', () => { ph.next.splice(i, 1); render(); }, 'Auslöser entfernen'));
      card.appendChild(row);
    });
    card.appendChild(btn('＋ Auslöser', 'chip', () => {
      const nextPh = w.phases[idx + 1];
      ph.next.push({ kind: 'manual', to: nextPh ? nextPh.id : 'end' });
      render();
    }));
    card.appendChild(h('div', { class: 'phIssues' }));
    return card;
  }
  const save = () => {
    w.name = w.name.trim();
    for (const p of w.phases) p.checks = p.checks.filter((c) => c.text.trim());
    const l: Issue[] = validate();
    if (l.some((i) => i.level === 'error')) { ctx.toast('Bitte Fehler beheben'); return false; }
    const clean = sanitizeScenario(w);
    if (!clean) { ctx.toast('Szenario ungültig'); return false; }
    clean.id = w.id;
    const list = [...env.own()];
    const i = list.findIndex((x) => x.id === clean.id);
    if (i >= 0) list[i] = clean; else list.push(clean);
    env.setOwn(list);
    ctx.toast(`Gespeichert: ${clean.name}`);
    setTimeout(openLibrary, 0);
  };
  ctx.openModal(isNew && !src.name ? 'Neues Szenario' : isNew ? 'Szenario als Kopie bearbeiten' : 'Szenario bearbeiten', [box], [['Abbrechen', '', () => { setTimeout(openLibrary, 0); }], ['Speichern', 'primary', save]], 'wideBox tallBox');
  saveBtn = box.closest('.box')?.querySelector('.actions .primary') ?? null;
  render();
}
