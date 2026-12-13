/**
 * Reiter „Debriefing“: links die Gesprächsstruktur (Auffangen → Hauptproblem → Analyse → offene Fragen →
 * Take-Home-Message) mit Fragehilfen und Notizen, rechts die Daten aus dem Szenario (Kennzahlen, Vitalverlauf,
 * offene Maßnahmen, Zeitachse). Teilnehmeransicht im Vollbild, Debriefing-Uhr, Protokoll mit Notizen (PDF).
 */
import { btn, h, setCls, setText, svgEl } from './dom';
import { markerTone, mmss } from './instructorModel';
import {
  CRM, crmFocus, debriefTargetMs, durationMs, emptyNotes, facts, loadNotes, OBSERVERS, openChecks, STEPS, THREE_B, timeline,
  type DebriefData, type DebriefNotes, type Moment, type VitalSample,
} from './debriefModel';

export interface DebriefCtx {
  refreshers: (() => void)[];
  tNow(): number;
  /** Daten des laufenden/letzten Szenarios bzw. der freien Übung */
  data(): DebriefData | null;
  /** Protokoll (PDF) mit Debriefing-Notizen */
  exportPdf(notes: { title: string; lines: string[] }[]): void;
  /** Übung abschließen (mit Rückfrage) */
  finish(): void;
}

const NOTES_KEY = 'resqsim.instructor.debrief';
const KIND_LABEL: Record<Moment['kind'], string> = { phase: 'Phase', check: 'Maßnahme', therapy: 'Gerät', alarm: 'Alarm', marker: 'Marker', instr: 'Instruktor', info: 'Gerät' };

export function initDebrief(ctx: DebriefCtx) {
  const page = h('div', { class: 'page dbPage' });
  let notes: DebriefNotes = emptyNotes('');
  let step = 0;
  let showInstr = false;
  const persist = () => { try { localStorage.setItem(NOTES_KEY, JSON.stringify(notes)); } catch { /* voll/privat */ } };
  const keyOf = (d: DebriefData | null) => (d ? `${d.scId}|${d.startedAt}` : 'none');

  // ── Kopf: Titel, Dauer, Debriefing-Uhr, Teilnehmeransicht, PDF ──
  const title = h('b');
  const sub = h('small');
  const clockT = h('b');
  const clockS = h('small');
  const clockBtn = btn(h('span', {}, clockS, clockT), 'dbClock', () => {
    const now = ctx.tNow();
    if (notes.clockAt === null) notes.clockAt = now;
    else { notes.clockAcc += now - notes.clockAt; notes.clockAt = null; }
    persist();
    refreshClock();
  }, 'Debriefing-Uhr starten/anhalten');
  const showBtn = btn('Teilnehmern zeigen', 'mbtn', () => present(), 'Ablauf und Zeitachse im Vollbild – ohne Instruktor-Informationen');
  const pdfBtn = btn('Protokoll (PDF)', 'mbtn', () => ctx.exportPdf(noteSections()), 'Übungsprotokoll mit Debriefing-Notizen');
  const finBtn = btn('Abschließen …', 'mbtn', () => ctx.finish(), 'Szenario, Debriefing und Patient zurücksetzen – zurück zum Start');
  page.appendChild(h('div', { class: 'dbHead' }, h('div', { class: 'lt' }, title, sub), clockBtn, showBtn, pdfBtn, finBtn));

  // ── links: Gesprächsstruktur ──
  const stepper = h('ol', { class: 'dbStepper' });
  const stepBox = h('div', { class: 'dbStep' });
  const left = h('div', { class: 'dbLeft' }, stepper, stepBox);
  // ── rechts: Daten ──
  const factBox = h('div', { class: 'dbFacts' });
  const chartBox = h('div', { class: 'dbChart' });
  const openBox = h('div', { class: 'dbOpen' });
  const tlBox = h('ol', { class: 'dbTimeline' });
  const instrSw = h('input', { type: 'checkbox' }) as HTMLInputElement;
  instrSw.addEventListener('change', () => { showInstr = instrSw.checked; dataKey = ''; refreshData(); });
  const empty = h('p', { class: 'dbEmpty' }, 'Noch keine Daten. Nach einem Szenario – oder einer freien Übung – stehen hier Phasen, Maßnahmen, Ereignisse des Geräts und der Vitalverlauf.');
  const right = h('div', { class: 'dbRight' },
    h('div', { class: 'secHead' }, h('b', {}, 'Daten'), h('small', {}, 'aus Gerät und Ablauf')),
    empty, factBox, chartBox, openBox,
    h('div', { class: 'secHead' }, h('b', {}, 'Zeitachse'), h('small', {}),
      h('label', { class: 'mini' }, instrSw, h('span', {}, 'Instruktor-Eingriffe'))),
    tlBox);
  page.appendChild(h('div', { class: 'dbWrap' }, left, right));

  const tick = (id: string, text: string, hint?: string) => {
    const el = btn(h('span', { class: 'box' }), `chk${notes.ticks[id] ? ' done' : ''}`, () => {
      notes.ticks[id] = !notes.ticks[id];
      el.classList.toggle('done', !!notes.ticks[id]);
      persist();
      renderStepper();
    });
    el.append(h('span', { class: 'txt' }, text), hint ? h('small', {}, hint) : '');
    return el;
  };
  const noteField = (id: string, label: string, placeholder: string, rows = 4) => {
    const ta = h('textarea', { rows: String(rows), placeholder, maxlength: '4000', 'aria-label': label }) as HTMLTextAreaElement;
    ta.value = notes.text[id] ?? '';
    ta.addEventListener('input', () => { notes.text[id] = ta.value; persist(); });
    return h('label', { class: 'field dbNote' }, h('span', {}, label), ta);
  };

  function renderStepper() {
    stepper.innerHTML = '';
    STEPS.forEach((s, i) => {
      // erledigt: mit „Weiter“ abgeschlossen oder alle Punkte abgehakt
      const done = !!notes.ticks[`step:${s.id}`] || s.prompts.every((p) => notes.ticks[`${s.id}:${p.id}`]);
      const b = btn(h('span', {}, h('b', {}, done ? '✓' : String(i + 1)), h('span', {}, s.title)), '', () => { step = i; renderStep(); renderStepper(); }, `${i + 1}. ${s.title}`);
      stepper.appendChild(h('li', { class: `${i === step ? 'on' : ''}${done ? ' done' : ''}` }, b));
    });
  }

  function go(i: number) {
    step = i;
    renderStep();
    renderStepper();
    // nur den Inhaltsbereich an den Anfang – scrollIntoView verschob auch die (nicht scrollbare) Seite samt Reiterleiste
    const sc = page.closest('#main');
    if (sc) sc.scrollTop = 0;
  }
  function renderStep() {
    const s = STEPS[step];
    const d = ctx.data();
    stepBox.innerHTML = '';
    // Zurück/Weiter oben neben der Überschrift: ohne Scrollen zum nächsten Schritt
    const nav = h('div', { class: 'dbNav' });
    // immer beide, feste Beschriftung und Breite (Ziel im Tooltip) – die Knöpfe bleiben beim Blättern an derselben Stelle
    const back = btn('‹ Zurück', 'mbtn', () => go(step - 1), step > 0 ? `Zurück: ${STEPS[step - 1].title}` : 'erster Schritt');
    back.disabled = step === 0;
    nav.appendChild(back);
    if (step < STEPS.length - 1) nav.appendChild(btn('Weiter ›', 'mbtn primary', () => { notes.ticks[`step:${s.id}`] = true; persist(); go(step + 1); }, `Weiter: ${STEPS[step + 1].title}`));
    else nav.appendChild(btn('Abschließen …', 'mbtn primary', () => { notes.ticks[`step:${s.id}`] = true; persist(); renderStepper(); ctx.finish(); }, 'Protokoll vorher sichern – danach ist alles im Ausgangszustand'));
    stepBox.append(h('div', { class: 'dbStepHead' }, h('div', { class: 'lt' }, h('b', {}, `${step + 1}. ${s.title}`), h('small', {}, s.sub)), nav));
    stepBox.appendChild(h('div', { class: 'checks' }, ...s.prompts.map((p) => tick(`${s.id}:${p.id}`, p.text, p.hint))));
    if (s.id === 'problem' && d && (d.problem || d.goalsMed.length)) {
      const det = h('details', { class: 'instrInfo' }, h('summary', {}, 'Auflösung (nur Instruktor)'),
        d.problem ? h('p', {}, d.problem) : '',
        d.goalsMed.length ? h('div', { class: 'sectionTitle' }, 'Medizinische Lernziele') : '',
        d.goalsMed.length ? h('ul', { class: 'goals' }, ...d.goalsMed.map((g) => h('li', {}, g))) : '');
      stepBox.appendChild(det);
    }
    if (s.id === 'analysis') {
      stepBox.appendChild(h('div', { class: 'dbBox' },
        h('div', { class: 'sectionTitle' }, '3B-Fragetechnik'),
        h('dl', { class: 'threeB' }, ...THREE_B.flatMap((x) => [h('dt', {}, h('b', {}, x.b), h('small', {}, x.what)), h('dd', {}, x.say)]))));
      const goalsCrm = d?.goalsCrm ?? [];
      const fokus = crmFocus(goalsCrm);
      stepBox.appendChild(h('div', { class: 'dbBox' },
        h('div', { class: 'sectionTitle' }, 'CRM-Leitsätze', h('small', {}, 'antippen = besprochen')),
        goalsCrm.length ? h('p', { class: 'hint' }, `Lernziele dieses Szenarios: ${goalsCrm.join(' · ')}`) : '',
        h('div', { class: 'crmChips' }, ...CRM.map((c, i) => {
          const id = `crm:${i}`;
          const focus = fokus.has(i);
          const b = btn(`${i + 1}. ${c}`, `chip${notes.ticks[id] ? ' on' : ''}${focus ? ' focus' : ''}`, () => { notes.ticks[id] = !notes.ticks[id]; b.classList.toggle('on', !!notes.ticks[id]); persist(); });
          return b;
        }))));
      stepBox.appendChild(h('div', { class: 'dbBox' },
        h('div', { class: 'sectionTitle' }, 'Beobachter aus dem Plenum'),
        h('div', { class: 'obsGrid' }, ...OBSERVERS.map((o) => h('div', { class: 'obs' },
          h('b', {}, o.role), h('small', {}, o.task),
          h('ul', {}, ...o.look.map((l) => h('li', {}, l))),
          h('p', { class: 'say' }, o.say),
          noteField(`obs:${o.id}`, `Rückmeldung ${o.role}`, 'Stichworte …', 2))))));
    }
    if (s.note) stepBox.appendChild(noteField(s.note.id, s.note.label, s.note.placeholder));
  }

  // ── Daten ──
  let dataKey = '';
  function refreshData() {
    const d = ctx.data();
    const now = ctx.tNow();
    const k = keyOf(d);
    if (k !== notes.key) {
      notes = loadNotes(localStorage.getItem(NOTES_KEY), k);
      renderStepper();
      renderStep();
    }
    setText(title, d ? d.title : 'Debriefing');
    setText(sub, d ? `${d.endedAt ? 'Dauer' : 'läuft seit'} ${mmss(durationMs(d, now))}${d.phases.length ? ` · ${d.phases.length} Phase${d.phases.length === 1 ? '' : 'n'}` : ''}` : 'noch keine Übung');
    showBtn.disabled = pdfBtn.disabled = !d;
    empty.hidden = !!d;
    // nur neu aufbauen, wenn sich etwas geändert hat (Ereignisse, Phasen, Maßnahmen, Vitalwerte im 10-s-Raster)
    const dk = d ? `${k}|${d.events.length}|${d.phases.length}|${d.checks.filter((c) => c.at).length}|${d.endedAt}|${Math.floor(d.vitals.length / 2)}|${showInstr}` : 'none';
    if (dk === dataKey) return;
    dataKey = dk;
    factBox.innerHTML = '';
    chartBox.innerHTML = '';
    openBox.innerHTML = '';
    tlBox.innerHTML = '';
    if (!d) return;
    for (const f of facts(d, now)) factBox.appendChild(h('div', { class: 'fact' }, h('small', {}, f.label), h('b', {}, f.value), f.hint ? h('span', {}, f.hint) : ''));
    if (d.vitals.length >= 2) chartBox.appendChild(chart(d));
    const open = openChecks(d);
    if (open.length) openBox.append(h('div', { class: 'sectionTitle' }, 'Nicht erledigt', h('small', {}, `${open.length}`)), h('ul', {}, ...open.map((c) => h('li', {}, h('span', {}, c.text), h('small', {}, c.phase)))));
    for (const m of timeline(d, { instr: showInstr })) tlBox.appendChild(h('li', { class: `m ${m.kind}${m.kind === 'marker' ? ` ${markerTone(m.text)}` : ''}` }, h('time', {}, m.rel), h('i', {}, KIND_LABEL[m.kind]), h('span', {}, m.text)));
    if (!tlBox.children.length) tlBox.appendChild(h('li', { class: 'dbEmpty' }, 'keine Ereignisse'));
  }
  function refreshClock() {
    const d = ctx.data();
    const now = ctx.tNow();
    const run = notes.clockAt !== null;
    const ms = notes.clockAcc + (run ? now - notes.clockAt! : 0);
    const target = d ? debriefTargetMs(d, now) : 0;
    setText(clockS, run ? 'Debriefing läuft ■' : ms ? 'Debriefing ▶ (pausiert)' : 'Debriefing starten ▶');
    setText(clockT, `${mmss(ms)}${target ? ` / ${Math.round(target / 60_000)} min` : ''}`);
    setCls(clockBtn, `dbClock${run ? ' on' : ''}${target && ms > target ? ' over' : ''}`);
    clockBtn.title = `Richtwert: mindestens doppelte Szenariodauer${target ? ` (${Math.round(target / 60_000)} min)` : ''}`;
  }
  // nur sichtbar aktualisieren (die Daten werden aus dem ganzen Verlauf aufbereitet)
  ctx.refreshers.push(() => { if (page.hidden && dataKey !== '') return; refreshData(); refreshClock(); });

  /** Vitalverlauf: HF, SpO₂, RR sys, etCO₂ übereinander, Phasenwechsel als Linien */
  function chart(d: DebriefData) {
    const v = d.vitals;
    const t0 = d.startedAt, t1 = Math.max(d.endedAt ?? v[v.length - 1].t, t0 + 1000);
    const W = 600, ROW = 44, GAP = 10, L = 58;
    const rows: { label: string; unit: string; lo: number; hi: number; get: (s: VitalSample) => number | null; cls: string }[] = [
      { label: 'HF', unit: '/min', lo: 0, hi: 200, get: (s) => (s.pulse ? s.hr : null), cls: 'hr' },
      { label: 'SpO₂', unit: '%', lo: 60, hi: 100, get: (s) => (s.pulse ? s.spo2 : null), cls: 'sp' },
      { label: 'RR sys', unit: 'mmHg', lo: 0, hi: 220, get: (s) => (s.pulse ? s.sys : null), cls: 'bp' },
      { label: 'etCO₂', unit: 'mmHg', lo: 0, hi: 80, get: (s) => s.etco2, cls: 'co2' },
    ];
    const H = rows.length * (ROW + GAP) + 14;
    const svg = svgEl('svg', { viewBox: `0 0 ${W} ${H}`, class: 'vitChart', role: 'img', 'aria-label': 'Vitalverlauf' });
    const x = (t: number) => L + Math.max(0, Math.min(1, (t - t0) / (t1 - t0))) * (W - L - 6);
    // Phasenwechsel
    for (const p of d.phases) {
      const xx = x(p.at);
      svg.appendChild(svgEl('line', { x1: xx, x2: xx, y1: 12, y2: H, class: 'ph' }));
      if (p.no) { const tx = svgEl('text', { x: xx + 3, y: 10, class: 'phn' }); tx.textContent = String(p.no); svg.appendChild(tx); }
    }
    rows.forEach((r, i) => {
      const top = 14 + i * (ROW + GAP);
      const y = (val: number) => top + ROW - ((Math.max(r.lo, Math.min(r.hi, val)) - r.lo) / (r.hi - r.lo)) * ROW;
      svg.appendChild(svgEl('rect', { x: L, y: top, width: W - L - 6, height: ROW, class: 'bg' }));
      const lab = svgEl('text', { x: 4, y: top + 16, class: 'lab' }); lab.textContent = r.label; svg.appendChild(lab);
      const last = [...v].reverse().find((s) => r.get(s) !== null);
      const val = svgEl('text', { x: 4, y: top + 34, class: `val ${r.cls}` }); val.textContent = last ? `${r.get(last)}` : '–'; svg.appendChild(val);
      // Linie mit Lücken (ohne Puls keine Messwerte)
      let dPath = '';
      let pen = false;
      for (const s of v) {
        const g = r.get(s);
        if (g === null) { pen = false; continue; }
        dPath += `${pen ? 'L' : 'M'}${x(s.t).toFixed(1)} ${y(g).toFixed(1)}`;
        pen = true;
      }
      if (dPath) svg.appendChild(svgEl('path', { d: dPath, class: `ln ${r.cls}` }));
    });
    // HLW als Band unten
    let cprStart: number | null = null;
    const band = (a: number, b: number) => svg.appendChild(svgEl('rect', { x: x(a), y: H - 6, width: Math.max(1, x(b) - x(a)), height: 5, class: 'cpr' }));
    for (const s of v) {
      if (s.cpr && cprStart === null) cprStart = s.t;
      if (!s.cpr && cprStart !== null) { band(cprStart, s.t); cprStart = null; }
    }
    if (cprStart !== null) band(cprStart, v[v.length - 1].t);
    return h('figure', {}, svg, h('figcaption', {}, 'Vitalverlauf (Simulation) · senkrechte Linien = Phasenwechsel', v.some((s) => s.cpr) ? ' · rotes Band = HLW' : ''));
  }

  // ── Teilnehmeransicht ──
  const pres = h('div', { class: 'present dbPresent', hidden: '', role: 'dialog', 'aria-modal': 'true', 'aria-labelledby': 'dbPresTitle' });
  document.body.appendChild(pres);
  const closePresent = () => { pres.hidden = true; };
  pres.addEventListener('keydown', (e) => { if (e.key === 'Escape') { e.stopPropagation(); closePresent(); } }, true);
  function present() {
    const d = ctx.data();
    if (!d) return;
    const now = ctx.tNow();
    pres.innerHTML = '';
    pres.append(
      h('h1', { id: 'dbPresTitle' }, d.title),
      h('p', { class: 'dbPresSub' }, `Dauer ${mmss(durationMs(d, now))}`),
      d.phases.length ? h('ol', { class: 'dbPresPhases' }, ...d.phases.map((p) => h('li', {}, h('time', {}, mmss(Math.max(0, p.at - d.startedAt))), h('b', {}, p.name)))) : '',
      d.vitals.length >= 2 ? chart(d) : '',
      h('ol', { class: 'dbTimeline big' }, ...timeline(d).filter((m) => m.kind !== 'phase').map((m) => h('li', { class: `m ${m.kind}${m.kind === 'marker' ? ` ${markerTone(m.text)}` : ''}` }, h('time', {}, m.rel), h('i', {}, KIND_LABEL[m.kind]), h('span', {}, m.text)))),
      h('div', { class: 'presActs' }, btn('Schließen', 'mbtn primary', closePresent)),
    );
    pres.hidden = false;
    (pres.querySelector('.presActs .mbtn') as HTMLElement).focus({ preventScroll: true });
    pres.scrollTop = 0;
  }

  /** Notizen für das Protokoll */
  function noteSections() {
    const out: { title: string; lines: string[] }[] = [];
    for (const s of STEPS) {
      const ticked = s.prompts.filter((p) => notes.ticks[`${s.id}:${p.id}`]).map((p) => `✓ ${p.text}`);
      const text = (s.note ? notes.text[s.note.id] ?? '' : '').split('\n').map((l) => l.trim()).filter(Boolean);
      const extra: string[] = [];
      if (s.id === 'analysis') {
        const crm = CRM.filter((_, i) => notes.ticks[`crm:${i}`]);
        if (crm.length) extra.push(`CRM besprochen: ${crm.join(' ')}`);
        for (const o of OBSERVERS) { const t = (notes.text[`obs:${o.id}`] ?? '').trim(); if (t) extra.push(`${o.role}: ${t.replace(/\s*\n\s*/g, ' · ')}`); }
      }
      if (ticked.length || text.length || extra.length) out.push({ title: s.title, lines: [...text, ...extra, ...ticked] });
    }
    return out;
  }

  renderStepper();
  renderStep();
  return {
    page,
    present,
    /** Übung abgeschlossen: Notizen, Uhr und Ansicht zurück */
    reset() {
      notes = emptyNotes('');
      try { localStorage.removeItem(NOTES_KEY); } catch { /* privat */ }
      step = 0;
      showInstr = false;
      instrSw.checked = false;
      dataKey = '';
      closePresent();
      renderStepper();
      renderStep();
      refreshData();
      refreshClock();
    },
    /** für Tests */
    get notes() { return notes; },
  };
}
