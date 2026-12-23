// E2E Debriefing: Szenario „Apfelbaum“ durchspielen, dann Gesprächsstruktur, Daten, Notizen, Teilnehmeransicht, PDF
let fails = 0, passes = 0;
const ok = (c, msg) => { if (c) passes++; else { fails++; console.log('  ✗', msg); } };
export default async ({ page, sleep }) => {
  const dev = await page('/monitor', { w: 1180, h: 820 });
  const ins = await page('/instructor.html?start=frei', { w: 1180, h: 820, touch: true });
  await ins.eval(`localStorage.clear(); location.reload()`); await sleep(1500);
  const I = (expr) => ins.eval(`const I = __instr; return ${expr};`);
  const key = async (c, hold = 120) => { await dev.eval(`__sim.feed({kind:'down',control:'${c}',t:performance.now(),source:'mouse'})`); await sleep(hold); await dev.eval(`__sim.feed({kind:'up',control:'${c}',t:performance.now(),source:'mouse'})`); };
  const tapText = (sel, text) => ins.tap(`$[...document.querySelectorAll(${JSON.stringify(sel)})].find(e => e.textContent.includes(${JSON.stringify(text)}) && e.offsetParent)`);
  const has = (sel, text) => ins.eval(`return [...document.querySelectorAll(${JSON.stringify(sel)})].some(e => e.textContent.includes(${JSON.stringify(text)}) && e.offsetParent)`);
  const txt = (sel) => ins.eval(`return [...document.querySelectorAll(${JSON.stringify(sel)})].filter(e => e.offsetParent).map(e => e.textContent).join(' | ')`);
  await key('POWER', 150);
  await sleep(7000);

  console.log('1) Reiter und Szenario mit Skript');
  const tabs = await ins.eval(`return [...document.querySelectorAll('#main > .tabs > button[data-tab]')].map(b => b.querySelector('.long')?.textContent.trim() ?? '')`);
  ok(tabs.join('|') === 'Vitalwerte|EKG|Szenarien|Debriefing', `Reiter: ${tabs.join('|')}`);
  await I(`I.setTab('scen')`); await sleep(300);
  await tapText('.libRow', 'Apfelbaum'); await sleep(400);
  await ins.tap('.prepMore'); await sleep(200);
  await ins.tap('.prepTile[data-kind=info]'); await sleep(300);
  ok(await ins.eval(`return document.querySelector('.present:not([hidden])').textContent.includes('Biene')`), 'Startseite → „Instruktor-Infos“: Skript mit Codewort');
  await ins.tap('.present .presHead .backBtn'); await sleep(200);
  await ins.tap('.prepTile[data-kind=plenum]'); await sleep(300);
  ok(await ins.eval(`return document.querySelectorAll('.present:not([hidden]) .obs').length`) === 3, 'Plenum: drei Beobachterrollen');
  ok((await txt('.present:not([hidden]) .presLead')).includes('Fixierungsfehler'), 'Plenum: Fallbriefing');
  await ins.eval(`document.activeElement.dispatchEvent(new KeyboardEvent('keydown', {key: 'Escape', bubbles: true}))`); await sleep(200);
  ok(await ins.eval(`return [...document.querySelectorAll('.present')].every(p => p.hidden)`), 'Plenum: Escape schließt');
  ok(await ins.eval(`return document.querySelector('.prepTile[data-kind=plenum]').classList.contains('done')`), 'Plenum-Kachel: gezeigt ✓');
  await ins.tap('.prepHead .backBtn'); await sleep(200);
  await ins.tap('.startBtn'); await sleep(1500);
  ok(await I(`I.scen.stage()`) === 'run', 'Szenario läuft');
  const p = await dev.eval(`return __sim.device.physio.state`);
  ok(p.hr === 120 && p.spo2 === 90 && p.rr === 29 && p.co2Obstruction === true, `Phase 1 am Gerät: HF ${p.hr}, SpO₂ ${p.spo2}, AF ${p.rr}`);
  await tapText('.runHead .chip', 'Infos'); await sleep(300);
  ok(await ins.eval(`return [...document.querySelectorAll('.present .prepTile')].some(b => b.textContent.includes('Rettungsanker'))`), 'Infos: Rettungsanker');
  await tapText('.present .prepTile', 'Rettungsanker'); await sleep(300);
  ok(await ins.eval(`return document.querySelector('#modal').hidden && document.querySelector('.present').textContent.includes('Life-Saver')`), 'Skript: Life-Saver (ohne Fenster)');
  await ins.eval(`document.querySelector('.present .presHead .backBtn').click()`); await sleep(200);
  await sleep(11000);
  await ins.tap(`$document.querySelector('.runChecks .chk')`); await sleep(200);
  // „Verschlechterung“ ist ein Szenario-Saver: nicht unter „Wie geht es weiter?“, sondern bei den Rettungsankern
  ok(!(await ins.eval(`return [...document.querySelectorAll('.nextBox .trig.man')].some(b => b.textContent.includes('Verschlechterung'))`)), 'Saver nicht als regulärer Weg');
  await ins.tap('.nextBox .saver.scenario'); await sleep(300);
  ok((await ins.eval(`return document.querySelector('.present .saverTxt')?.textContent ?? ''`)).includes('Biene'), 'Szenario-Saver: Skripttext (ohne Fenster)');
  await tapText('.present .saverGo', 'Verschlechterung'); await sleep(11000);
  ok((await txt('.phaseBox .phName')).includes('Verschlechterung'), 'Szenario-Saver führt in die Verschlechterung');
  await ins.tap(`$[...document.querySelectorAll('.trig.man')].find(r => r.textContent.includes('Therapie wirkt')).querySelector('.goBtn')`); await sleep(6000);
  await ins.tap(`$[...document.querySelectorAll('.trig.man')].find(r => r.textContent.includes('Beenden')).querySelector('.goBtn')`); await sleep(800);
  ok(await I(`I.scen.stage()`) === 'ended', 'Szenario beendet');

  console.log('2) Debriefing: Daten');
  ok(await I(`I.tab`) === 'debrief', 'Ende des Szenarios öffnet das Debriefing');
  await sleep(500);
  ok((await txt('.dbHead .lt b')).includes('Apfelbaum'), 'Titel');
  const facts = await txt('.fact');
  ok(/Maßnahmen\s*1\/\d+/.test(facts), `Kennzahl Maßnahmen: ${facts}`);
  ok(/SpO₂ min\.\s*\d+ %/.test(facts), 'Kennzahl SpO₂ min.');
  ok(!(await ins.eval(`return !!document.querySelector('.vitChart')`)), 'kein Vitalverlauf im Debriefing');
  ok(!(await ins.eval(`return !!document.querySelector('.dbRight .dbTopics')`)), 'Gesprächsthemen nicht in der Datenspalte');
  ok(await ins.eval(`return document.querySelectorAll('.dbTimeline li.phase').length`) === 3, 'Zeitachse: drei Phasen');
  ok(!(await txt('.dbTimeline')).includes('Übergang'), 'Zeitachse: ohne Instruktor-Eingriffe');
  ok(await ins.eval(`return document.querySelectorAll('.dbOpen li').length`) > 3, 'offene Maßnahmen');
  await ins.tap(`$document.querySelector('.dbRight label.mini input')`); await sleep(300);
  ok((await txt('.dbTimeline li.instr')).includes('Szenario'), 'Zeitachse: Instruktor-Eingriffe zuschaltbar');

  console.log('3) Gesprächsstruktur, Notizen, Uhr');
  ok(await ins.eval(`return document.querySelectorAll('.dbStepper li').length`) === 5, 'fünf Schritte');
  ok((await txt('.dbStepHead b')).includes('Auffangen'), 'beginnt mit Auffangen');
  ok(await ins.eval(`return document.querySelectorAll('.dbStep .dbGuide li').length === 5 && !document.querySelector('.dbStep .chk, .dbGuide button')`), 'Leitfragen als Hinweisliste, nicht abzuhaken');
  await ins.eval(`const t = document.querySelector('.dbNote textarea'); t.value = 'Team war nervös'; t.dispatchEvent(new Event('input'))`);
  await ins.tap('.dbClock'); await sleep(1200);
  ok(await ins.eval(`return document.querySelector('.dbClock').classList.contains('on')`), 'Debriefing-Uhr läuft');
  ok((await txt('.dbClock b')).includes('/ 10 min'), 'Richtwert 10 min');
  ok(await ins.eval(`return document.querySelector('.dbNav').getBoundingClientRect().bottom <= document.querySelector('.dbStep .dbGuide').getBoundingClientRect().top`), 'Zurück/Weiter oben über den Fragen');
  const navPos = () => ins.eval(`return [...document.querySelectorAll('.dbNav .mbtn')].map(b => { const r = b.getBoundingClientRect(); return Math.round(r.left) + ',' + Math.round(r.top) + ',' + Math.round(r.width) }).join(' ') + ' ' + Math.round(document.querySelector('.dbStep .dbStepHead').getBoundingClientRect().bottom - document.querySelector('.dbStepHead').getBoundingClientRect().top)`);
  await ins.eval(`document.querySelector('#main').scrollTop = 0`); await sleep(100);
  const pos0 = await navPos();
  ok(await ins.eval(`return document.querySelector('.dbNav .mbtn').disabled`), 'erster Schritt: Zurück ausgegraut, aber an seinem Platz');
  await ins.eval(`document.querySelector('#main').scrollTop = 400`);
  await tapText('.dbNav .mbtn', 'Weiter'); await sleep(300);
  const pos1 = await navPos();
  ok(pos1 === pos0, `Zurück/Weiter bleiben an derselben Stelle (${pos0} → ${pos1})`);
  ok(await ins.eval(`const t = document.querySelector('#main > .tabs').getBoundingClientRect(); return t.top >= 0 && document.documentElement.scrollTop === 0 && document.body.scrollTop === 0 && document.querySelector('#main').scrollTop === 0`), `„Weiter“: Reiterleiste bleibt sichtbar (${await ins.eval("return [document.querySelector('#main > .tabs').getBoundingClientRect().top, document.body.scrollTop, document.querySelector('#main').scrollTop].join('/')")})`);
  ok(await ins.eval(`const l = document.querySelectorAll('.dbStepper li'); return l[0].classList.contains('done') && l[1].classList.contains('on')`), '„Weiter“ markiert Auffangen grün (nicht alle Punkte abgehakt)');
  ok(!(await ins.eval(`return document.querySelectorAll('.dbStepper li')[1].classList.contains('done')`)), 'Hauptproblem noch offen');
  await tapText('.dbStepper button', 'Hauptproblem'); await sleep(200);
  ok(await ins.eval(`const d = document.querySelector('.dbStep details.instrInfo'); return !!d && !d.open && d.textContent.includes('Asthma')`), 'Hauptproblem: Auflösung zugeklappt');
  await tapText('.dbStepper button', 'Analyse'); await sleep(200);
  const tps = await ins.eval(`return [...document.querySelectorAll('.dbStep .dbTopics li')].map(l => l.className + ':' + l.querySelector('b').textContent + ' / ' + l.querySelector('dd').textContent)`);
  ok(tps.length >= 1 && tps.length <= 3 && tps.some((t) => t.startsWith('neg:')), `Analyse: Gesprächsthemen aus dem Verlauf (${tps.join(' | ')})`);
  ok(await ins.eval(`return [...document.querySelectorAll('.dbStep .dbTopics li')].every(l => l.querySelectorAll('dt').length === 3)`), 'Analyse: Themen in 3B-Form');
  await ins.shot('db_analysis.png');
  ok(await ins.eval(`return document.querySelector('.dbStep .dbTopics').getBoundingClientRect().bottom <= document.querySelector('.dbStep .dbGuide').getBoundingClientRect().top`), 'Analyse: Themen vor den Leitfragen');
  ok(await ins.eval(`return document.querySelectorAll('.crmChips .chip').length`) === 15, 'Analyse: 15 CRM-Leitsätze');
  ok(await ins.eval(`return [...document.querySelectorAll('.crmChips .chip.focus')].map(c => c.textContent).join('|')`) === '9. Verhindere und erkenne Fixierungsfehler.|11. Verwende Merkhilfen und schlage nach.|13. Achte auf gute Teamarbeit – andere unterstützen und sich koordinieren.', 'Analyse: CRM-Lernziele hervorgehoben');
  await ins.tap(`$[...document.querySelectorAll('.crmChips .chip')][8]`); await sleep(100);
  ok(await ins.eval(`return document.querySelectorAll('.obsGrid .obs textarea').length`) === 3, 'Analyse: Beobachter mit Notizfeld');
  await ins.eval(`const t = document.querySelector('.obsGrid .obs textarea'); t.value = 'Rollen klar verteilt'; t.dispatchEvent(new Event('input'))`);

  console.log('4) Teilnehmeransicht ohne Instruktor-Informationen');
  await tapText('.dbHead .mbtn', 'Teilnehmern zeigen'); await sleep(300);
  const pres = await ins.eval(`return document.querySelector('.dbPresent').hidden ? '' : document.querySelector('.dbPresent').textContent`);
  ok(pres.includes('Apfelbaum') && pres.includes('Besserung'), 'Vollbild: Titel und Phasen');
  ok(!pres.includes('Auflösung') && !pres.includes('Fixierungsfehler') && !pres.includes('Szenario gestartet'), 'Vollbild: keine Auflösung, keine Instruktor-Eingriffe');
  ok(!(await ins.eval(`return !!document.querySelector('.dbPresent .vitChart')`)), 'Vollbild: ohne Vitalverlauf');
  await ins.eval(`document.activeElement.dispatchEvent(new KeyboardEvent('keydown', {key: 'Escape', bubbles: true}))`); await sleep(200);
  ok(await ins.eval(`return document.querySelector('.dbPresent').hidden`), 'Vollbild: Escape schließt');

  console.log('5) Protokoll mit Debriefing-Notizen');
  await ins.eval(`window.__blobs = []; const o = URL.createObjectURL; URL.createObjectURL = (b) => { window.__blobs.push(b); return o.call(URL, b); }`);
  await tapText('.dbHead .mbtn', 'Protokoll'); await sleep(1500);
  const pdf = await ins.eval(`const b = window.__blobs.at(-1); return b ? await b.text() : ''`);
  ok(pdf.startsWith('%PDF'), 'PDF erzeugt');
  ok(pdf.includes('(Debriefing)') && pdf.includes('Team war n') && pdf.includes('Regie: Rollen klar verteilt') && pdf.includes('Verhindere und erkenne Fixierungsfehler.'), 'PDF: Debriefing-Notizen, Beobachter, CRM');

  console.log('6) Übung abschließen: alles zurück, dann Start');
  await tapText('.dbStepper button', 'Take-Home'); await sleep(200);
  ok(await ins.eval(`return document.querySelectorAll('.dbStep .dbTake li').length`) >= 1, 'Take-Home: Vorschläge aus den Gesprächsthemen');
  await ins.shot('db_take.png');
  await ins.eval(`document.querySelector('#main').scrollTop = 0`);
  const posN = await navPos();
  ok(await has('.dbNav .mbtn', 'Abschließen') && posN === pos0, `letzter Schritt: Abschließen, gleiche Stelle (${pos0} → ${posN})`);
  await tapText('.dbNav .mbtn', 'Abschließen'); await sleep(300);
  ok((await txt('#modal p')).includes('Debriefing'), 'Rückfrage nennt Debriefing');
  await tapText('#modal .mbtn', 'Abschließen'); await sleep(1500);
  ok(await I(`I.scen.stage()`) === 'none', 'kein Szenario');
  ok(await I(`I.tab`) === 'vital', 'Reiter wie beim Start: Vitalparameter');
  ok(await dev.eval(`return __sim.device.physio.state.rhythm + ' ' + __sim.device.physio.state.hr`) === 'SR 72', 'Gerät im Ausgangszustand');
  ok(await ins.eval(`return document.querySelectorAll('#modal .startChoice').length`) === 2, 'Start: Szenariotraining oder frei steuern');
  await tapText('#modal .startChoice', 'Frei steuern'); await sleep(300);
  await I(`I.setTab('debrief')`); await sleep(500);
  ok(await ins.eval(`return document.querySelector('#bottom .clock').classList.contains('running')`), '„Frei steuern“ startet die Szenariozeit (Beginn der freien Übung)');
  ok(!(await txt('.dbHead .lt b')).includes('Apfelbaum'), 'Debriefing leer');
  ok(await ins.eval(`return document.querySelector('.dbNote textarea').value`) === '', 'Notizen leer');
  ok(!(await ins.eval(`return document.querySelector('.dbClock').classList.contains('on')`)), 'Debriefing-Uhr steht');
  ok((await txt('.dbStepHead b')).includes('Auffangen'), 'Debriefing beginnt wieder bei Schritt 1');
  // freie Übung: Ereignis und Vitalverlauf im Debriefing (Abtastung alle 5 s bei eingeschaltetem Gerät)
  await I(`I.store.marker(I.tNow(), 'frei')`); await sleep(11500);
  const fr = await I(`(() => { const d = I.scen.debriefData(); return d ? { t: d.title, v: d.vitals.length } : null; })()`);
  ok(fr && fr.t === 'Freie Übung' && fr.v >= 2, `freie Übung: Debriefing mit Vitalverlauf (${JSON.stringify(fr)})`);
  await tapText('.dbStepper button', 'Analyse'); await sleep(300);
  ok(await ins.eval(`return !!document.querySelector('.dbStep .dbTopics')`), 'freie Übung: Gesprächsthemen im Debriefing');
  await tapText('.dbStepper button', 'Auffangen'); await sleep(200);
  // Neustart der Seite: ebenfalls Ausgangszustand
  await ins.eval(`const t = document.querySelector('.dbNote textarea'); t.value = 'frei'; t.dispatchEvent(new Event('input'))`);
  await ins.eval(`location.reload()`); await sleep(2500);
  ok(await I(`I.tab`) === 'vital' && await I(`I.scen.stage()`) === 'none', 'Neustart: Reiter Vitalparameter, kein Szenario');
  await I(`I.setTab('debrief')`); await sleep(500);
  ok(await ins.eval(`return document.querySelector('.dbNote textarea').value`) === '', 'Neustart: keine alten Notizen');

  console.log('7) Layout');
  for (const [w, h] of [[1180, 820], [820, 1180], [390, 844]]) {
    await ins.resize(w, h); await sleep(600);
    if (w === 390) await ins.eval(`document.querySelector('#nav button').click()`);
    await sleep(300);
    const bad = await ins.eval(`
      const out = []; const m = document.querySelector('#main'); const r = m.getBoundingClientRect();
      const tb = m.querySelector('.tabs'); if (tb.scrollWidth > tb.clientWidth + 1) out.push('Reiter passen nicht');
      for (const e of m.querySelectorAll('.dbPage *')) { if (!e.offsetParent) continue; const b = e.getBoundingClientRect(); if (b.width && (b.right > r.right + 1 || b.left < r.left - 1)) out.push((e.className || e.tagName) + ' ' + Math.round(b.left) + '..' + Math.round(b.right)); }
      return [...new Set(out)].slice(0, 6);`);
    ok(!bad.length, `${w}x${h}: ${bad.join(' | ')}`);
    await ins.shot(`db_${w}x${h}.png`);
  }
  console.log(`Debriefing-E2E: ${passes} ok, ${fails} fehlgeschlagen`);
  if (fails) throw new Error(`${fails} Prüfungen fehlgeschlagen`);
};
