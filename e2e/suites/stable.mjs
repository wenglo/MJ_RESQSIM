// Ruhiges Layout im Instruktor: ein Tipp auf irgendeinen Knopf darf andere Leisten, Knöpfe, Kacheln oder Zeilen
// weder in der Größe noch in der Lage verändern. Die Suite tippt jeden ungefährlichen Knopf in allen Ansichten an
// (Vitalwerte, Schnellwahl, Regler, Szenarien-Bibliothek, Vorbereitung, laufendes Szenario, Debriefing, rechte Spalte)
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
  SEL: 'button, select, input, textarea, .chip, .tabs, .colHead, .libHead, .libFilter, .libTools, .seg, .tile, .card, .row, .sw, .trig, .chk, .phaseBox, .nextBox, .track, .runHead, .prepHead, .dbHead, .dbStepHead, .dbStepper, .libRow, .rhythmBtn, .steps, .ev, .al, .monVals > div, #bottom > *, .runVitals .tile, .round, .prepTile, .teamBox, .fact',
  key(el) {
    const p = [];
    for (let e = el; e && e !== document.body; e = e.parentElement) {
      const cls = [...e.classList].filter((c) => !/^(on|sel|active|pend|hot|done|cur|next|seen|off|warn|armed|offDev|running|focus|dis|disabled|pos|neg|time|read|editing|over|poor|limb|user|idle|alarming)$/.test(c)).sort().join('.');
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
  snap() {
    const m = new Map();
    const roots = [...document.querySelectorAll('#main, #right, #bottom, #nav')];
    for (const r of roots) for (const el of r.querySelectorAll(this.SEL)) {
      if (!this.vis(el) || el.closest('#modal, .present') || (this.ignore && el.closest(this.ignore))) continue;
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
const UNSAFE = /Beenden|„Ende|Abschließen|Abbrechen|Löschen|Importieren|exportieren|Exportieren|Herunterladen|PDF|Senden|senden|Übernehmen|Neue Übung|↺|Zurücksetzen|Starten|Szenario starten|＋ Neu|Neu$|Verwerfen|Teilnehmer|Vollbild|Präsentieren|Zeigen|anzeigen auf|Ausschalten|Einschalten|ROSC|Schock/;

export default async ({ page, sleep }) => {
  const dev = await page('/monitor', { w: 900, h: 700 });
  await dev.eval(`const t=performance.now(); __sim.feed({kind:'down',control:'POWER',t,source:'mouse'}); __sim.feed({kind:'up',control:'POWER',t:t+150,source:'mouse'});`);
  const ins = await page('/instructor.html?start=frei', { w: 1180, h: 820, touch: true });
  await ins.eval(`localStorage.clear(); location.reload()`); await sleep(3000);
  await sleep(5000); // Gerät startet
  const inj = () => ins.eval(PROBE);
  await inj();

  /** Alle Knöpfe der aktuellen Ansicht antippen und Sprünge melden. scope: CSS-Selektor des Bereichs */
  async function sweep(tag, scope, setup, ignore = null, nav = null) {
    await ins.eval(`__probe.ignore = ${JSON.stringify(ignore)}`);
    if (setup) await setup();
    await sleep(400);
    const n = await ins.eval(`return [...document.querySelectorAll(${JSON.stringify(scope)})].filter(e => __probe.vis(e)).length`);
    // Kandidaten einmal erfassen, dann einzeln über ihren Schlüssel wiederfinden
    const keys = await ins.eval(`
      const els = [...document.querySelectorAll(${JSON.stringify(scope)})].flatMap(r => [...r.querySelectorAll('button, .chip, .card, .libRow, [role=button], input[type=checkbox], .dial')]);
      return els.filter(e => __probe.vis(e) && !e.disabled && !e.closest('#modal')).map(e => [__probe.key(e), __probe.label(e)]);`);
    console.log(`${tag}: ${keys.length} Bedienelemente (${n} Bereiche)`);
    for (const [k, label] of keys) {
      if (UNSAFE.test(label)) continue;
      if (setup) { await setup(); await sleep(150); }
      let r;
      try { r = await ins.eval(`
        __probe.ignore = null;
        const hit = __probe.snap().get(${JSON.stringify(k)});
        if (!hit) return { missing: true };
        const el = hit.el;
        // Blättern (Phase, Gesprächsschritt): der neue Inhalt darf anders sein, alles andere bleibt stehen
        const nav = ${JSON.stringify(nav)};
        __probe.ignore = nav && el.matches(nav[0]) ? [${JSON.stringify(ignore)}, nav[1]].filter(Boolean).join(', ') : ${JSON.stringify(ignore)};
        const a = __probe.snap();
        if (el.classList.contains('dial')) return { skip: true };
        el.click();
        await new Promise(r => setTimeout(r, 250));
        const modal = !document.querySelector('#modal').hidden;
        const b = __probe.snap();
        const d = __probe.diff(a, b, null);
        if (modal) document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
        const s = __probe.summarize(d.out);
        return { modal, same: d.same, gone: d.gone, added: d.added, sized: s.sized.slice(0, 6), moved: s.moved.length, movedEx: s.moved.slice(0, 3) };`);
      } catch (e) {
        // Seite neu geladen (z. B. Download-Link): Prüfhilfe neu einsetzen, weiter
        console.log(`  (${tag}: ${label} lädt die Seite neu – ${String(e.message).slice(0, 60)})`);
        await sleep(2500); await inj();
        continue;
      }
      if (r.missing || r.skip) continue;
      // Seitenwechsel (viel verschwindet/erscheint): kein Sprung im Sinne dieser Prüfung
      const pageChange = r.gone + r.added > Math.max(12, r.same * 0.35);
      if (pageChange) { if (setup) await setup(); continue; }
      const bad = r.sized.length || r.moved;
      ok(!bad, `${tag}: Tipp auf ${label} → ${r.sized.map((o) => `${o.label} ${o.dw ? `Breite ${o.dw > 0 ? '+' : ''}${o.dw}` : ''}${o.dh ? ` Höhe ${o.dh > 0 ? '+' : ''}${o.dh}` : ''}`).join('; ')}${r.moved ? ` · ${r.moved} verschoben, z. B. ${r.movedEx.map((o) => `${o.label} (${o.dx},${o.dy})`).join(', ')}` : ''}`);
      await sleep(60);
    }
  }

  /** Nichts antippen: verändert sich etwas von selbst (Uhr, Werte, Zähler)? */
  async function idle(tag) {
    const r = await ins.eval(`
      const a = __probe.snap(); await new Promise(r => setTimeout(r, 2600)); const b = __probe.snap();
      const d = __probe.diff(a, b, null); const s = __probe.summarize(d.out);
      return { sized: s.sized.slice(0, 6), moved: s.moved.length, movedEx: s.moved.slice(0, 3) };`);
    ok(!r.sized.length && !r.moved, `${tag}: ohne Tippen ändert sich ${r.sized.map((o) => `${o.label} (${o.dw}×${o.dh})`).join('; ')}${r.moved ? ` · ${r.moved} verschoben, z. B. ${r.movedEx.map((o) => `${o.label} (${o.dx},${o.dy})`).join(', ')}` : ''}`);
  }

  // Schalter im Reiter Sensoren/Gerät: nach dem Umschalten nie kurz zurück auf den alten Stand
  await ins.eval(`__instr.setRTab('dev')`); await sleep(300);
  for (let i = 0; i < 4; i++) {
    const seq = await ins.eval(`
      const inp = [...document.querySelectorAll('#right label.sw input')].find(e => e.offsetParent && e.closest('label').textContent.includes('EKG-Kabel 4-polig'));
      inp.click();
      const want = inp.checked, seen = [];
      for (let t = 0; t < 1500; t += 20) { await new Promise(r => setTimeout(r, 20)); seen.push(inp.checked); }
      return { want, flips: seen.filter(x => x !== want).length };`);
    ok(seq.flips === 0, `Schalter EKG-Kabel → ${seq.want ? 'an' : 'aus'}: ${seq.flips}× kurz zurückgesprungen`);
  }
  const layouts = (process.env.STABLE_SIZES ?? '1180x820,820x1180,390x844').split(',').map((s) => s.split('x').map(Number));
  for (const [w, hgt] of layouts) {
    await ins.resize(w, hgt); await sleep(600);
    const T = `${w}x${hgt}`;
    const phone = w < 600;
    const mainView = async () => { if (phone) await ins.eval(`document.body.dataset.view !== 'main' && [...document.querySelectorAll('#nav button')][0].click()`); };
    const rightView = async () => { if (phone) await ins.eval(`document.body.dataset.view !== 'right' && [...document.querySelectorAll('#nav button')][1].click()`); };
    for (const tab of ['vital', 'quick', 'ext']) {
      const setup = async () => { await mainView(); await ins.eval(`__instr.tab !== '${tab}' && __instr.setTab('${tab}')`); };
      await setup(); await idle(`${T} ${tab}`);
      await sweep(`${T} ${tab}`, phone ? '#main, #bottom' : '#main, #bottom, #right', setup);
      await ins.eval(`document.querySelector('#discard') && !document.querySelector('#discard').disabled && document.querySelector('#discard').click()`); await sleep(300);
    }
    for (const rt of ['mon', 'ev', 'dev']) {
      const setup = async () => { await rightView(); await ins.eval(`__instr.setRTab('${rt}')`); };
      await setup(); await idle(`${T} rechts ${rt}`);
      await sweep(`${T} rechts ${rt}`, '#right', setup);
      await ins.eval(`document.querySelector('#discard') && !document.querySelector('#discard').disabled && document.querySelector('#discard').click()`); await sleep(300);
    }
    // Bibliothek
    const lib = async () => { await mainView(); await ins.eval(`__instr.setTab('scen')`); await ins.eval(`for (let i = 0; i < 2; i++) { const b = document.querySelector('.prepPage .backBtn'); b && b.offsetParent && b.click(); }`); };
    await lib(); await idle(`${T} Bibliothek`);
    await sweep(`${T} Bibliothek`, '.libHead', lib, '.libBody');
    await ins.eval(`const b = [...document.querySelectorAll('.libReset')].find(b => b.offsetParent); b && b.click()`);
    // Vorbereitung
    const prep = async () => {
      await mainView(); await ins.eval(`__instr.setTab('scen')`);
      await ins.eval(`if (!document.querySelector('.prepPage')?.offsetParent) [...document.querySelectorAll('.libRow')].find(c => c.querySelector('b').textContent.startsWith('Kammerflimmern nach')).click()`);
    };
    await prep(); await idle(`${T} Vorbereitung`);
    // two steps: „Infos und Ablauf“ changes the page (new content on purpose), head and back button stay
    const step1 = async () => { await prep(); await ins.eval(`const s = document.querySelector('.prepStep[data-step="2"]'); s.offsetParent && document.querySelector('.prepHead .backBtn').click()`); };
    const step2 = async () => { await step1(); await ins.eval(`document.querySelector('.prepMore').click()`); };
    await sweep(`${T} Vorbereitung`, '.prepPage', step1, null, ['.prepMore', '.prepStep']);
    await step2(); await idle(`${T} Infos und Ablauf`);
    await sweep(`${T} Infos und Ablauf`, '.prepStep[data-step="2"]', step2);
    await step1();
    // Zeigen (Einsatzmeldung, Figurant, Plenum): Zurück-Knopf, Titel und Alarmkarte an derselben Stelle wie auf der Startseite
    for (const kind of ['info', 'dispatch', 'figurant', 'plenum']) {
      await prep(); await sleep(150);
      const r = await ins.eval(`
        const R = (e) => { const r = e.getBoundingClientRect(); return [Math.round(r.left), Math.round(r.top), Math.round(r.width), Math.round(r.height)]; };
        const pp = document.querySelector('.prepPage');
        const a = { back: R(pp.querySelector('.prepHead .backBtn')), title: R(pp.querySelector('.prepHead .lt b')).slice(0, 2), card: R(pp.querySelector('.alarm')).slice(0, 2) };
        document.querySelector('.prepTile[data-kind=${kind}]').click();
        await new Promise(r => setTimeout(r, 300));
        const p = document.querySelector('.present:not([hidden])');
        const b = { back: R(p.querySelector('.presHead .backBtn')), title: R(p.querySelector('.presHead .lt b')).slice(0, 2), card: p.querySelector('.alarm') ? R(p.querySelector('.alarm')).slice(0, 2) : a.card };
        p.querySelector('.presHead .backBtn').click();
        await new Promise(r => setTimeout(r, 200));
        return { a, b };`);
      const same = (x, y) => x.every((v, i) => Math.abs(v - y[i]) <= 1);
      ok(same(r.a.back, r.b.back) && same(r.a.title, r.b.title) && same(r.a.card, r.b.card), `${T} Zeigen ${kind}: Zurück ${r.a.back} → ${r.b.back}, Titel ${r.a.title} → ${r.b.title}, Karte ${r.a.card} → ${r.b.card}`);
    }
    // Szenario läuft
    await prep(); await sleep(200);
    await ins.eval(`[...document.querySelectorAll('.startBtn')].find(b => b.offsetParent).click()`); await sleep(1500);
    const run = async () => { await mainView(); await ins.eval(`__instr.tab !== 'scen' && __instr.setTab('scen')`); };
    await run(); await idle(`${T} Ablauf`);
    await sweep(`${T} Ablauf`, '.runWrap', run, null, ['.goBtn, .trig .chip, .track .node', '.runSide, .run > *']);
    // Debriefing nach dem Ende
    await run();
    await ins.eval(`[...document.querySelectorAll('.endBtn')].find(b => b.offsetParent).click()`); await sleep(300);
    await ins.eval(`[...document.querySelectorAll('#modal .mbtn')].find(b => b.textContent === 'Beenden').click()`); await sleep(1500);
    const deb = async () => { await mainView(); await ins.eval(`__instr.tab !== 'debrief' && __instr.setTab('debrief')`); };
    await deb(); await idle(`${T} Debriefing`);
    // Gesprächsschritt wechseln = neuer Inhalt; im Hochformat steht der Datenbereich darunter und rutscht mit (gewollt)
    await sweep(`${T} Debriefing`, '.dbPage', deb, null, ['.dbStepper button, .dbNav button', '.dbStep > :not(.dbStepHead), .dbRight']);
    await ins.eval(`__probe.ignore = null`);
    // Übung abschließen → frei steuern, für die nächste Größe
    await ins.finishExercise();
    await ins.eval(`!document.querySelector('#modal').hidden && document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }))`);
  }
  console.log(`Stabilität: ${passes} ok, ${fails} ${REPORT ? 'gemeldet' : 'fehlgeschlagen'}`);
  if (fails && !REPORT) throw new Error(`${fails} Sprünge`);
};
