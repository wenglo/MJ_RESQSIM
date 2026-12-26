// Ruhiges Layout im Instruktor: ein Tipp auf irgendeinen Knopf darf andere Leisten, Knöpfe, Kacheln oder Zeilen
// weder in der Größe noch in der Lage verändern. Die Suite tippt jeden ungefährlichen Knopf in allen Ansichten an
// (Liste, Vorbereitung, laufendes Szenario, freie Übung, Abgleich, Nachbesprechung, alle Schubladen)
// und vergleicht danach die Rechtecke aller sichtbaren Bedienelemente. Inhalt, der sich ändern soll (Listen nach einem
// Filter, eine neue Seite), ist ausgenommen: verglichen wird nur, was vorher und nachher an derselben Stelle steht.
//
// STABLE_REPORT=1: nur berichten, nicht fehlschlagen.
let fails = 0, passes = 0;
const REPORT = !!process.env.STABLE_REPORT;
const ok = (c, msg) => { if (c) passes++; else { fails++; console.log(REPORT ? '  !' : '  ✗', msg); } };

const PROBE = `
window.__probe = {
  // Bedienelemente und Gerüst, deren Lage sich nicht ändern darf
  SEL: '#head > *, .foot, .foot > *, .strip, .body, .work, .side, .work > *, .side > *, button, select, input:not([type=file]), textarea, .chk, .v, .sw, .row, .group, .libRow, .key, .pill, .seg, h2, h3, .shHead > *, .edBar > *, .dbStep > *',
  key(el) {
    const p = [];
    for (let e = el; e && e !== document.body; e = e.parentElement) {
      const cls = [...e.classList].filter((c) => !/^(on|sel|active|pend|hot|done|cur|next|seen|off|warn|armed|offDev|running|focus|dis|disabled|pos|neg|time|read|editing|over|poor|limb|user|idle|alarming|auto|old|big|taken|pulse|noHlw|go|key|hd)$/.test(c)).sort().join('.');
      let i = 0; for (let s = e.previousElementSibling; s; s = s.previousElementSibling) if (s.tagName === e.tagName) i++;
      p.unshift(e.tagName.toLowerCase() + (e.id ? '#' + e.id : '') + (cls ? '.' + cls : '') + ':' + i);
    }
    return p.join('>');
  },
  label(el) {
    const t = (el.getAttribute('aria-label') || el.textContent || '').trim().replace(/\\s+/g, ' ').slice(0, 32);
    return (el.id ? '#' + el.id : el.tagName.toLowerCase() + (el.classList.length ? '.' + [...el.classList].join('.') : '')) + (t ? ' „' + t + '“' : '');
  },
  vis(el) { if (!el.getClientRects().length) return false; for (let e = el; e; e = e.parentElement) { const cs = getComputedStyle(e); if (cs.visibility === 'hidden' || cs.display === 'none') return false; } return true; },
  ignore: null,
  roots: '#head, #main',
  snap() {
    const m = new Map();
    const roots = [...document.querySelectorAll(this.roots)];
    for (const r of roots) for (const el of r.querySelectorAll(this.SEL)) {
      if (!this.vis(el) || el.closest('#modal') || (this.ignore && el.closest(this.ignore))) continue;
      const b = el.getBoundingClientRect();
      // Lage im Inhalt (Scrollen herausrechnen)
      let sx = 0, sy = 0; for (let e = el.parentElement; e; e = e.parentElement) { sx += e.scrollLeft; sy += e.scrollTop; }
      m.set(this.key(el), { el, x: b.left + sx, y: b.top + sy, w: b.width, h: b.height, label: this.label(el) });
    }
    return m;
  },
  diff(a, b, skip) {
    const out = [];
    let same = 0, gone = 0;
    for (const [k, r] of a) {
      const s = b.get(k);
      if (!s) { gone++; continue; }
      same++;
      if (skip && (skip.contains(r.el) || skip === r.el)) continue;
      const dw = s.w - r.w, dh = s.h - r.h, dx = s.x - r.x, dy = s.y - r.y;
      if (Math.abs(dw) > 0.6 || Math.abs(dh) > 0.6 || Math.abs(dx) > 0.6 || Math.abs(dy) > 0.6) out.push({ k, label: r.label, dw: Math.round(dw), dh: Math.round(dh), dx: Math.round(dx), dy: Math.round(dy), depth: k.split('>').length });
    }
    const added = [...b.keys()].filter((k) => !a.has(k)).length;
    return { out, same, gone, added };
  },
  // Ursachen zuerst: Elemente, die selbst die Größe ändern (tiefste zuerst); reine Verschiebungen danach
  summarize(out) {
    const sized = out.filter((o) => o.dw || o.dh).sort((x, y) => y.depth - x.depth);
    const moved = out.filter((o) => !o.dw && !o.dh);
    return { sized, moved };
  },
};`;

/** Ungefährlich: nichts, das die Übung beendet, Daten löscht, Dateien öffnet oder an das Gerät sendet */
// matched against the name for screen readers, e.g. „Szenario vorbereiten“
const UNSAFE = /beenden|Beenden|Löschen|Importieren|exportieren|PDF|Senden|senden|Vormerken|Verwerfen|[Vv]orbereiten|Ohne Szenario|Teilnehmer|Zurück|Weiter|Zur Nachbesprechung|Fortsetzen|Szenario starten|Abschließen|Aufnahme|Steuerung/;


export default async ({ page, sleep }) => {
  const dev = await page('/monitor', { w: 900, h: 700 });
  await dev.eval(`const t=performance.now(); __sim.feed({kind:'down',control:'POWER',t,source:'mouse'}); __sim.feed({kind:'up',control:'POWER',t:t+150,source:'mouse'});`);
  const ins = await page('/instructor.html', { w: 1180, h: 820, touch: true });
  await ins.eval(`localStorage.clear(); location.reload()`); await sleep(7000);
  await ins.eval(PROBE);

  const say = (r) => `${r.sized.map((o) => `${o.label} ${o.dw ? `Breite ${o.dw > 0 ? '+' : ''}${o.dw}` : ''}${o.dh ? ` Höhe ${o.dh > 0 ? '+' : ''}${o.dh}` : ''}`).join('; ')}${r.moved ? ` · ${r.moved} verschoben, z. B. ${r.movedEx.map((o) => `${o.label} (${o.dx},${o.dy})`).join(', ')}` : ''}`;
  /** tap every harmless key within `scope` and report what jumped in `roots`; `ignore`: content meant to change */
  async function sweep(tag, scope, { roots = '#head, #main', ignore = null, setup = null } = {}) {
    if (setup) await setup();
    await ins.eval(`__probe.roots = ${JSON.stringify(roots)}; __probe.ignore = null`); await sleep(300);
    const keys = await ins.eval(`return [...document.querySelectorAll(${JSON.stringify(scope)})].flatMap(r => [...r.querySelectorAll('button, input[type=checkbox], summary')])
      .filter(e => __probe.vis(e) && !e.disabled && !e.matches('.ways .go')).map(e => [__probe.key(e), __probe.label(e)])`);
    let n = 0;
    for (const [k, label] of keys) {
      if (UNSAFE.test(label)) continue;
      n++;
      if (setup) await setup();
      const r = await ins.eval(`
        const all = [...document.querySelectorAll(${JSON.stringify(scope)})].flatMap(r => [...r.querySelectorAll('button, input[type=checkbox], summary')]);
        const el = all.find(e => __probe.key(e) === ${JSON.stringify(k)});
        if (!el || !__probe.vis(el) || el.disabled) return { missing: true };
        __probe.ignore = ${JSON.stringify([ignore, '.strip > *'].filter(Boolean).join(', '))};
        const title = document.querySelector('#sheetTitle')?.textContent, m = __instr.mode, a = __probe.snap();
        el.click(); await new Promise(r => setTimeout(r, 220));
        const other = m !== __instr.mode || (${JSON.stringify(roots)} === '#sheet' && title !== document.querySelector('#sheetTitle')?.textContent) || document.querySelector('#sheet').hidden && ${JSON.stringify(roots)} === '#sheet';
        const s = __probe.summarize(__probe.diff(a, __probe.snap(), el.matches('.line') ? el : null).out); // „Vom Monitor erkannt“ opens in its own room
        if (!document.querySelector('#modal').hidden) document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
        if (${JSON.stringify(roots)} !== '#sheet') __instr.closeSheet();
        return { other, sized: s.sized.slice(0, 5), moved: s.moved.length, movedEx: s.moved.slice(0, 3) };`);
      if (r.missing || r.other) continue; // another page: not a jump
      ok(!r.sized.length && !r.moved, `${tag}: Tipp auf ${label} → ${say(r)}`);
    }
    console.log(`${tag}: ${n} Bedienelemente`);
  }
  /** nobody taps: does anything move by itself (clock, values, counters)? */
  async function idle(tag, roots = '#head, #main') {
    const r = await ins.eval(`__probe.roots = ${JSON.stringify(roots)}; __probe.ignore = null; const a = __probe.snap(); await new Promise(r => setTimeout(r, 2400));
      const s = __probe.summarize(__probe.diff(a, __probe.snap(), null).out); return { sized: s.sized.slice(0, 6), moved: s.moved.length, movedEx: s.moved.slice(0, 3) };`);
    ok(!r.sized.length && !r.moved, `${tag}: ohne Tippen ändert sich ${say(r)}`);
  }
  const drawer = async (tag, ...path) => {
    const open = async () => { if (await ins.eval(`return document.querySelector('#sheetTitle')?.textContent`) !== tag.title || await ins.eval(`return document.querySelector('#sheet').hidden`)) { await ins.closeDrawer(); if (/^[.#]/.test(path[0])) await ins.press(path[0], path[1] ?? '', 250); else await ins.drawer(...path); } };
    await open(); tag.title = await ins.eval(`return document.querySelector('#sheetTitle').textContent`);
    await idle(tag.name, '#sheet'); await sweep(tag.name, '#sheet .shBody', { roots: '#sheet', setup: open, ignore: tag.ignore ?? null }); await ins.closeDrawer();
  };

  for (const [w, hgt] of (process.env.STABLE_SIZES ?? '1180x820,820x1180,390x844').split(',').map((s) => s.split('x').map(Number))) {
    await ins.resize(w, hgt); await sleep(500);
    const T = `${w}x${hgt}`;
    // list: a chosen case shows beside it, everything else stays
    await idle(`${T} Liste`);
    await sweep(`${T} Liste`, '.lib .filter, .lib .side'); // the rows: one is enough
    await ins.eval(`__probe.ignore = '.sideText, .sideText *'`);
    const row = await ins.eval(`const a = __probe.snap(); document.querySelectorAll('.libRow')[2].click(); await new Promise(r => setTimeout(r, 250)); const s = __probe.summarize(__probe.diff(a, __probe.snap(), null).out); return { sized: s.sized.slice(0, 5), moved: s.moved.length, movedEx: s.moved.slice(0, 3) }`);
    if (w >= 600) ok(!row.sized.length && !row.moved, `${T} Liste: Szenario gewählt → ${say(row)}`);
    await drawer({ name: `${T} Einrichten` }, '#head .hd', 'Einrichten');
    await ins.prepare('Kammerflimmern nach'); await ins.eval(PROBE);
    await idle(`${T} Vorbereitung`); await sweep(`${T} Vorbereitung`, '.prep');
    // course: ticking, marking, notes; the frame stays when the phase changes
    await ins.press('#startScenario', '', 1500);
    for (const phase of [1, 2]) {
      await idle(`${T} Szenario ${phase}`);
      await sweep(`${T} Szenario ${phase}`, '#main, #head');
      if (phase === 1) {
        await sleep(800);
        const r = await ins.eval(`__probe.roots = '#head, #main'; __probe.SEL0 = __probe.SEL; __probe.SEL = '#head > *, .foot, .foot > *, .foot .merk, .body, .work, .side, .mon, .pat, .hlw'; const a = __probe.snap(); document.querySelector('.ways .go').click(); await new Promise(r => setTimeout(r, 900)); const s = __probe.summarize(__probe.diff(a, __probe.snap(), null).out); __probe.SEL = __probe.SEL0; return { sized: s.sized.slice(0, 5), moved: s.moved.length, movedEx: s.moved.slice(0, 3) }`);
        if (w >= 600) ok(!r.sized.length && !r.moved, `${T}: Phasenwechsel → ${say(r)}`);
      }
    }
    await drawer({ name: `${T} Patient`, ignore: '.shBody > :not(.seg)' }, '.pat');
    for (const p of [['Phase wählen'], ['Störung einspielen', 'Module, Akku, Papier'], ['Störung einspielen', 'Nachricht der Leitstelle'], ['Sensoren anlegen'], ['Journal und Ausdrucke']]) await drawer({ name: `${T} ${p.at(-1)}`, ignore: p[0].startsWith('Journal') ? '.feed' : null }, ...p);
    await ins.drawer('Szenario beenden'); await sleep(600);
    await idle(`${T} Abgleich`); await sweep(`${T} Abgleich`, '#main');
    await ins.press('.foot .go', 'Zur Nachbesprechung');
    for (let i = 1; i <= 5; i++) {
      await idle(`${T} Nachbesprechung ${i}`);
      // topics, folded parts and the page beside the talk open their own content
      await sweep(`${T} Nachbesprechung ${i}`, '.deb', { ignore: `.dbHost *, .dbSide *${w < 600 ? ', .dbHost, .deb .side' : ''}` });
      if (i < 5) await ins.press('.foot .go', 'Weiter');
    }
    await ins.finishExercise();
    await idle(`${T} frei`); await sweep(`${T} frei`, '#main');
    await ins.eval(`document.querySelector('.go.discard:not(:disabled)')?.click()`); await sleep(200);
    await drawer({ name: `${T} Rhythmus` }, '.freeWork .key', 'Rhythmus');
    await ins.eval(`document.querySelector('.go.discard:not(:disabled)')?.click()`); await sleep(200);
    await ins.finishExercise('Szenariotraining');
  }
  console.log(`Stabilität: ${passes} ok, ${fails} ${REPORT ? 'gemeldet' : 'fehlgeschlagen'}`);
  if (fails && !REPORT) throw new Error(`${fails} Sprünge`);
};
