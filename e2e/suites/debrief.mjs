// E2E Nachbesprechung: Szenario „Apfelbaum“ durchspielen, abgleichen, dann fünf Schritte, Notizen, Ansicht für die Teilnehmenden, PDF
let fails = 0, passes = 0;
const ok = (c, msg) => { if (c) passes++; else { fails++; console.log('  ✗', msg); } };
export default async ({ page, sleep }) => {
  const dev = await page('/monitor', { w: 1180, h: 820 });
  const ins = await page('/instructor.html', { w: 1180, h: 820, touch: true });
  await ins.eval(`localStorage.clear(); location.reload()`); await sleep(1500);
  const I = (expr) => ins.eval(`const I = __instr; return ${expr};`);
  const key = async (c, hold = 120) => { await dev.eval(`__sim.feed({kind:'down',control:'${c}',t:performance.now(),source:'mouse'})`); await sleep(hold); await dev.eval(`__sim.feed({kind:'up',control:'${c}',t:performance.now(),source:'mouse'})`); };
  const has = (sel, text) => ins.eval(`return [...document.querySelectorAll(${JSON.stringify(sel)})].some(e => e.textContent.includes(${JSON.stringify(text)}) && e.offsetParent)`);
  const txt = (sel) => ins.eval(`return [...document.querySelectorAll(${JSON.stringify(sel)})].filter(e => e.offsetParent).map(e => e.textContent).join(' | ')`);
  const noScroll = () => ins.eval(`return [...document.querySelectorAll('#main, .body, .work')].every(m => m.scrollHeight <= m.clientHeight + 1)`);
  await key('POWER', 150);
  await sleep(7000);

  console.log('1) Vorbereitung mit Skript, Hilfen im Verlauf');
  await ins.prepare('Apfelbaum');
  await ins.press('.prep .key', 'Alles zum Fall lesen');
  ok(await has('#sheet .shBody', 'Biene'), 'Alles zum Fall: Skript mit Codewort'); await ins.closeDrawer();
  await ins.press('.briefs .key', 'Plenum');
  ok(await ins.eval(`return document.querySelectorAll('#sheet .roles section').length`) === 3, 'Plenum: drei Beobachterrollen');
  ok(await has('#sheet .shBody', 'Fixierungsfehler'), 'Plenum: Fallbriefing');
  await ins.shot('brief_plenum.png');
  await ins.eval(`document.activeElement.dispatchEvent(new KeyboardEvent('keydown', {key: 'Escape', bubbles: true}))`); await sleep(200);
  ok(await ins.eval(`return document.querySelector('#sheet').hidden`), 'Plenum: Escape schließt');
  ok((await txt('.briefs .key')).includes('✓ Plenum'), 'Plenum: als gezeigt markiert');
  await ins.press('#startScenario', '', 1500);
  ok(await ins.mode() === 'run', 'Szenario läuft');
  const p = await dev.eval(`return __sim.device.physio.state`);
  ok(p.hr === 120 && p.spo2 === 90 && p.rr === 29 && p.co2Obstruction === true, `Phase 1 am Monitor: HF ${p.hr}, SpO₂ ${p.spo2}, AF ${p.rr}`);
  // „Verschlechterung“ is a way of the instructor to make it harder: not among the regular ways
  ok(await ins.eval(`const g = [...document.querySelectorAll('.ways .go')]; return g[0].textContent.startsWith('Therapie wirkt') && !g.slice(1).some(b => b.classList.contains('hot'))`), `regulärer Weg zuerst (${await txt('.ways .go')})`);
  await ins.press('.pat');
  const c = await txt('#sheet .shBody');
  ok(c.includes('Leichter') && c.includes('Schwerer') && c.includes('Biene'), 'Patient ändern › Verlauf: Leichter und Schwerer mit Skripttext');
  await ins.closeDrawer();
  await sleep(9000);
  await ins.tap(`$[...document.querySelectorAll('.chk')].find(b => !b.title)`); await sleep(200);
  await ins.press('.pat'); await ins.press('#sheet .key', 'Verschlechterung', 11000);
  ok((await txt('.say h2')).includes('Verschlechterung'), 'Schwerer führt in die Verschlechterung');
  await ins.press('.ways .go', 'Therapie wirkt', 6000);
  await ins.press('#markerBtn'); await ins.press('.strip .pill', 'Gut');
  await ins.press('#markerBtn');
  const end = await ins.eval(`return [...document.querySelectorAll('.ways .go')].find(b => b.dataset.to === 'end').textContent`);
  await ins.press('.ways .go', end, 800);

  console.log('2) Abgleichen');
  ok(await ins.mode() === 'check', 'nach dem Ende: kurz abgleichen');
  ok(await has('.checkBody h3', 'Marken einordnen') && await has('.checkBody .ab', 'gemerkt') || (await txt('.checkBody .ab')).includes(':'), 'offene Marke kann eingeordnet werden');
  const nAsk = await ins.eval(`return [...document.querySelectorAll('.checkBody .ab')].filter(e => e.textContent.includes('Nicht gemacht')).length`);
  ok(nAsk > 3 && (await txt('.foot .strip')).startsWith(`0 von ${nAsk}`), `${nAsk} Maßnahmen offen (${await txt('.foot .strip')})`);
  const miss = await ins.eval(`const r = [...document.querySelectorAll('.checkBody .ab')].filter(e => e.textContent.includes('Nicht gemacht')); const b = (e, t) => [...e.querySelectorAll('.pill')].find(x => x.textContent === t).click();
    b(r[0], 'Gemacht'); b(r[1], 'Nicht gemacht'); b(r[2], 'Nicht gemacht'); return [r[1], r[2]].map(e => e.querySelector('span').firstChild.textContent)`); await sleep(300);
  const rest = await ins.eval(`return [...document.querySelectorAll('.checkBody .ab')].filter(e => e.textContent.includes('Nicht gemacht') && !e.querySelector('.pill.on')).map(e => e.querySelector('span').firstChild.textContent)`);
  ok((await txt('.foot .strip')).startsWith(`3 von ${nAsk}`), 'drei beantwortet');
  await ins.shot('db_check.png');
  await ins.press('.foot .go', 'Zur Nachbesprechung', 600);

  console.log('3) Schritt für Schritt');
  ok(await ins.mode() === 'debrief' && (await txt('#head .name b')).includes('Apfelbaum'), 'Nachbesprechung mit dem Namen des Falls');
  ok(await has('.foot .strip', 'Schritt 1 von 5: Auffangen'), 'beginnt mit Auffangen');
  ok(await ins.eval(`return document.querySelectorAll('.dbGuide li').length === 5 && !document.querySelector('.dbGuide button')`), 'Leitfragen als Hinweise, nicht abzuhaken');
  ok(await noScroll(), 'ohne Scrollen');
  const facts = await txt('.fact');
  ok(/Maßnahmen\s*\d+\/\d+/.test(facts) && /SpO₂ min\.\s*\d+ %/.test(facts), `Kennzahlen: ${facts}`);
  await ins.eval(`const t = document.querySelector('.dbNote textarea'); t.value = 'Team war nervös'; t.dispatchEvent(new Event('input'))`);
  await ins.tap('.dbClock'); await sleep(1200);
  ok(await ins.eval(`return document.querySelector('.dbClock').classList.contains('on')`) && (await txt('.dbClock b')).includes('/ 10 min'), `Uhr läuft, Richtwert 10 min (${await txt('.dbClock b')})`);
  const foot = () => ins.eval(`return JSON.stringify([...document.querySelectorAll('.foot .merk, .foot .strip, .foot .go')].map(b => { const r = b.getBoundingClientRect(); return [r.left, r.top, r.width].map(Math.round); }))`);
  const pos0 = await foot();
  await ins.press('.foot .go', 'Weiter');
  ok(await foot() === pos0, 'Zurück und Weiter bleiben an derselben Stelle');
  ok(await has('.dbSide', 'Auflösung, nur für Sie') && await has('.dbSide', 'Asthma'), 'Hauptproblem: Auflösung nur für den Instruktor');
  await ins.press('.foot .go', 'Weiter');
  const tps = await ins.eval(`return [...document.querySelectorAll('.dbTopics li')].map(l => l.className + ':' + l.querySelector('b').textContent + ' / ' + l.querySelector('dd').textContent)`);
  ok(tps.length >= 1 && tps.length <= 3 && tps.some((t) => t.startsWith('neg:')) && await ins.eval(`return [...document.querySelectorAll('.dbTopics li')].every(l => l.querySelectorAll('dt').length === 3) && ![...document.querySelectorAll('.dbSide details')].some(d => d.open)`), `Analyse: Gesprächsthemen in 3B-Form, zugeklappt (${tps.join(' | ')})`);
  const open = await txt('.dbOpen');
  ok(miss.every((m) => open.includes(m)) && !rest.some((m) => open.includes(m)), `„Nicht gemacht“ steht als offen da, Unbeantwortetes nicht (${open})`);
  ok(await ins.eval(`return document.querySelectorAll('.crmChips .key').length`) === 15 && await ins.eval(`return [...document.querySelectorAll('.crmChips .focus')].map(c => c.textContent).join('|')`) === '9. Verhindere und erkenne Fixierungsfehler.|11. Verwende Merkhilfen und schlage nach.|13. Achte auf gute Teamarbeit – andere unterstützen und sich koordinieren.', '15 CRM-Leitsätze, Lernziele hervorgehoben');
  await ins.eval(`document.querySelector('.crmSec').open = true; document.querySelectorAll('.crmChips .key')[8].click()`);
  await ins.shot('db_analysis.png');
  await ins.press('.deb .seg button', 'Zeitachse');
  ok(await ins.eval(`return document.querySelectorAll('.dbTimeline li.phase').length`) === 3 && !(await txt('.dbTimeline')).includes('Übergang'), 'Zeitachse: drei Phasen, ohne Eingriffe des Instruktors');
  await ins.eval(`document.querySelector('.dbSide label.sw input').click()`); await sleep(300);
  ok((await txt('.dbTimeline li.instr')).includes('Szenario'), 'Eingriffe zuschaltbar');
  await ins.shot('db_time.png');
  await ins.press('.deb .seg button', 'Beobachter');
  await ins.eval(`document.querySelectorAll('.dbHost details').forEach(d => { d.open = true; }); const t = document.querySelector('.dbHost textarea'); t.value = 'Rollen klar verteilt'; t.dispatchEvent(new Event('input'))`);
  ok(await ins.eval(`return document.querySelectorAll('.dbHost textarea').length`) === 3, 'Beobachter: drei Rollen mit Notizfeld');

  console.log('4) Ansicht für die Teilnehmenden');
  await ins.drawer('Teilnehmenden zeigen');
  const pres = await ins.eval(`return document.querySelector('.dbPresent').hidden ? '' : document.querySelector('.dbPresent').textContent`);
  ok(pres.includes('Apfelbaum') && pres.includes('Besserung'), 'Titel und Phasen');
  ok(!pres.includes('Auflösung') && !pres.includes('Fixierungsfehler') && !pres.includes('Szenario gestartet') && !pres.includes('Rollen klar') && !pres.includes('nervös'), 'keine Auflösung, keine Eingriffe, keine Notizen');
  await ins.shot('db_present.png');
  await ins.eval(`document.activeElement.dispatchEvent(new KeyboardEvent('keydown', {key: 'Escape', bubbles: true}))`); await sleep(200);
  ok(await ins.eval(`return document.querySelector('.dbPresent').hidden`), 'Escape schließt'); await ins.closeDrawer();

  console.log('5) Protokoll mit Notizen');
  await ins.eval(`window.__blobs = []; const o = URL.createObjectURL; URL.createObjectURL = (b) => { window.__blobs.push(b); return o.call(URL, b); }`);
  await ins.drawer('Protokoll (PDF)'); await sleep(1200); await ins.closeDrawer();
  const pdf = await ins.eval(`const b = window.__blobs.at(-1); return b ? await b.text() : ''`);
  ok(pdf.startsWith('%PDF') && pdf.includes('Team war n') && pdf.includes('Regie: Rollen klar verteilt') && pdf.includes('Verhindere und erkenne Fixierungsfehler.'), 'PDF: Notizen, Beobachter, CRM');

  console.log('6) Zurück zum Abgleich, Abschließen');
  await ins.press('.foot .merk', 'Zurück'); await ins.press('.foot .merk', 'Zurück');
  ok(await ins.eval(`return document.querySelector('.dbNote textarea').value`) === 'Team war nervös', 'zurück in Schritt 1: Notizen noch da');
  await ins.press('.foot .merk', 'Zurück');
  ok(await ins.mode() === 'check' && (await txt('.foot .strip')).startsWith('3 von'), 'Zurück im ersten Schritt: wieder im Abgleich, Antworten noch da');
  await ins.press('.foot .go', 'Zur Nachbesprechung');
  for (let i = 0; i < 4; i++) { ok(!(await has('.foot .go', 'Übung abschließen')), `Schritt ${i + 1}: noch nicht „Übung abschließen“`); await ins.press('.foot .go', 'Weiter'); }
  ok(await ins.eval(`return document.querySelectorAll('.dbTake li').length`) >= 1, 'Take-Home: Vorschläge aus den Gesprächsthemen');
  await ins.shot('db_take.png');
  await ins.press('.foot .go', 'Übung abschließen');
  ok((await txt('#modal p')).includes('Notizen'), 'Rückfrage nennt die Notizen');
  await ins.press('#modal .mbtn', 'Abschließen', 1500);
  ok(await ins.mode() === 'lib' && await I(`I.scen.stage()`) === 'none', 'zurück bei der Auswahl');
  ok(await dev.eval(`return __sim.device.physio.state.rhythm + ' ' + __sim.device.physio.state.hr`) === 'SR 72', 'Gerät im Ausgangszustand');

  console.log('7) Freie Übung');
  await ins.startFree(); await I(`I.store.marker(I.tNow(), 'frei')`); await sleep(11500);
  ok((await txt('#head .clock')) !== '0:00', `Uhr läuft (${await txt('#head .clock')})`);
  await ins.drawer('Übung beenden');
  const fr = await I(`(() => { const d = I.scen.debriefData(); return d ? { t: d.title, v: d.vitals.length } : null; })()`);
  ok(fr && fr.t === 'Freie Übung' && fr.v >= 2, `Nachbesprechung der freien Übung mit Verlauf (${JSON.stringify(fr)})`);
  ok(await ins.eval(`return document.querySelector('.dbNote textarea').value`) === '' && !(await ins.eval(`return document.querySelector('.dbClock').classList.contains('on')`)) && await has('.foot .strip', 'Schritt 1 von 5'), 'Notizen leer, Uhr steht, Schritt 1');
  ok(await ins.eval(`return document.querySelector('.foot .merk').disabled`), 'erster Schritt ohne Abgleich: Zurück gesperrt');

  await ins.eval(`const t = document.querySelector('.dbNote textarea'); t.value = 'frei'; t.dispatchEvent(new Event('input')); location.reload()`); await sleep(2500);
  ok(await ins.mode() === 'lib' && await I(`I.scen.stage()`) === 'none' && !(await I(`I.store.list().some(e => e.src === 'instr' || e.type === 'marker')`)), 'Neustart der Seite: Auswahl, keine alte Übung');
  await ins.startFree(); await sleep(500); await ins.drawer('Übung beenden');
  ok(await ins.eval(`return document.querySelector('.dbNote textarea').value`) === '', 'Neustart: keine alten Notizen');

  console.log('8) Layout');
  for (const [w, h] of [[1180, 690], [820, 1180], [390, 844]]) {
    await ins.resize(w, h); await sleep(600);
    const bad = await ins.eval(`const out = [], w = innerWidth; for (const e of document.querySelectorAll('.deb *, .foot *, #head *')) { if (!e.offsetParent) continue; const b = e.getBoundingClientRect(); if (b.width && (b.right > w + 1 || b.left < -1)) out.push((e.className || e.tagName) + ' ' + Math.round(b.left) + '..' + Math.round(b.right)); } return [...new Set(out)].slice(0, 6);`);
    ok(!bad.length, `${w}x${h}: ${bad.join(' | ')}`);
    await ins.shot(`db_${w}x${h}.png`);
  }
  console.log(`Debriefing-E2E: ${passes} ok, ${fails} fehlgeschlagen`);
  if (fails) throw new Error(`${fails} Prüfungen fehlgeschlagen`);
};
