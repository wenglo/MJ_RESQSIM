// E2E Szenariotraining (iPad quer, Touch)
let fails = 0, passes = 0;
const ok = (c, msg) => { if (c) passes++; else { fails++; console.log('  ✗', msg); } };
export default async ({ page, sleep }) => {
  const dev = await page('/monitor', { w: 1180, h: 820 });
  const ins = await page('/instructor.html?start=frei', { w: 1180, h: 820, touch: true });
  await ins.eval(`localStorage.clear(); location.reload()`); await sleep(1500);
  const D = (expr) => dev.eval(`const d = __sim.device; return ${expr};`);
  const I = (expr) => ins.eval(`const I = __instr; return ${expr};`);
  const key = async (c, hold = 120) => { await dev.eval(`__sim.feed({kind:'down',control:'${c}',t:performance.now(),source:'mouse'})`); await sleep(hold); await dev.eval(`__sim.feed({kind:'up',control:'${c}',t:performance.now(),source:'mouse'})`); };
  const tapText = (sel, text) => ins.tap(`$[...document.querySelectorAll(${JSON.stringify(sel)})].find(e => e.textContent.trim().startsWith(${JSON.stringify(text)}) && e.offsetParent)`);
  const has = (sel, text) => ins.eval(`return [...document.querySelectorAll(${JSON.stringify(sel)})].some(e => e.textContent.includes(${JSON.stringify(text)}) && e.offsetParent)`);
  await key('POWER', 150);
  await sleep(7000);

  console.log('1) Bibliothek');
  const tabs = await ins.eval(`return [...document.querySelectorAll('#main > .tabs > button[data-tab]')].map(b => b.querySelector('.long')?.textContent.trim() ?? '')`);
  ok(tabs.join('|') === 'Vitalparameter|Schnellwahl|EKG · HLW · Schrittmacher|Szenarien|Debriefing', `Reiter oben: ${tabs.join('|')}`);
  ok(await ins.eval(`const b = [...document.querySelectorAll('#main > .tabs > button')]; const sp = document.querySelector('#main > .tabs .spacer').getBoundingClientRect(); return b.filter(x => ['scen', 'debrief'].includes(x.dataset.tab)).every(x => x.getBoundingClientRect().left >= sp.right - 1) && b.filter(x => ['vital', 'quick', 'ext'].includes(x.dataset.tab)).every(x => x.getBoundingClientRect().right <= sp.left + 1)`), 'Patient links, Szenarien/Debriefing rechts');
  // Start ohne ?start=frei: Auswahl Szenariotraining / frei steuern
  await ins.eval(`location.href = '/instructor.html'`); await sleep(2500);
  ok(await ins.eval(`return !document.querySelector('#modal').hidden && document.querySelectorAll('#modal .startChoice').length === 2`), 'Start: Szenariotraining oder frei steuern');
  await ins.tap(`$[...document.querySelectorAll('#modal .startChoice')].find(b => b.textContent.includes('Szenariotraining'))`); await sleep(400);
  ok(await I(`I.tab`) === 'scen' && await ins.eval(`return document.querySelector('#modal').hidden`), 'Szenariotraining öffnet Reiter „Szenarien“');
  await ins.eval(`location.href = '/instructor.html?start=frei'`); await sleep(2500);
  ok(await ins.eval(`return !document.querySelector('#scenBtn')`), 'kein Szenario-Knopf in der Fußleiste');
  await I(`I.setTab('vital')`); await ins.tap('#main .tabs button[data-tab=scen]'); await sleep(300);
  ok(await ins.eval(`return [...document.querySelectorAll('.libRow')].filter(r => r.offsetParent).length`) >= 6, 'mitgelieferte Szenarien');
  await ins.shot('sc_lib.png');
  await ins.tap(`$[...document.querySelectorAll('.libRow')].find(c => c.querySelector('b').textContent.startsWith('Kammerflimmern nach'))`); await sleep(300);
  console.log('1b) Startseite: Einsatzmeldung, Kacheln zum Zeigen, Start (Gerät bleibt unverändert)');
  ok(await ins.eval(`return document.querySelector('#modal').hidden && !!document.querySelector('.prepPage').offsetParent && !document.querySelector('.scenLib').offsetParent`), 'Startseite im Reiter statt Fenster');
  ok(await has('.prepHead .lt b', 'Kammerflimmern nach') && await has('.prepHead .lt small', '6 Phasen'), 'Kopf: Name, Kategorie, Phasen');
  ok(await ins.eval(`return [...document.querySelectorAll('.prepTile')].map(b => b.dataset.kind).join()`) === 'briefing,dispatch,plenum', 'drei Kacheln: Briefing, Einsatzmeldung, Plenum');
  ok(!(await has('.prepPage', 'Closed Loop')), 'Spielregeln nur im Vollbild, nicht auf der Startseite');
  ok(await ins.eval(`const m = document.querySelector('#main'); return m.scrollHeight <= m.clientHeight + 1`), 'Startseite ohne Scrollen (1180×820)');
  ok(await I(`I.scen.stage()`) === 'prep', 'Szenario vorbereitet');
  ok(await ins.eval(`return document.querySelectorAll('.rtabs > button').length === 5 && ![...document.querySelectorAll('.rtabs > button')].some(b => b.textContent.includes('Ablauf'))`), 'kein Reiter „Ablauf“ rechts');
  ok(await D(`d.physio.state.hr`) === 72 && await D(`d.physio.state.rhythm`) === 'SR', 'Gerät vor dem Start unverändert');
  await tapText('.prepHead .chip', 'Für dich'); await sleep(300);
  ok(await has('#modal .instrInfo .flow li', 'Kollaps: Kammerflimmern'), '„Für dich“: Ablauf für den Instruktor');
  await tapText('#modal .mbtn', 'Schließen'); await sleep(200);
  await ins.tap('.prepTile[data-kind=briefing]'); await sleep(300);
  ok(await ins.eval(`return !document.querySelector('.present').hidden && !!document.querySelector('.present .brief.big')`), 'Briefing im Vollbild');
  ok(await has('.present .brief .role', 'RTW-Team') && await has('.present .brief section', 'Closed Loop'), 'Briefing: Rolle und Teamregeln');
  await ins.shot('sc_brief.png');
  await tapText('.present .mbtn', 'Weiter: Einsatzmeldung'); await sleep(300);
  ok(await has('.present .alarm.big .kw', 'Brustschmerz, kaltschweißig'), 'Alarmkarte im Vollbild');
  await ins.shot('sc_alarm.png');
  await ins.s('Input.dispatchKeyEvent', { type: 'keyDown', key: 'Escape', code: 'Escape', windowsVirtualKeyCode: 27 }); await ins.s('Input.dispatchKeyEvent', { type: 'keyUp', key: 'Escape', code: 'Escape' }); await sleep(200);
  ok(await ins.eval(`return document.querySelector('.present').hidden && !!document.querySelector('.prepPage').offsetParent`), 'Escape schließt das Vollbild, Startseite bleibt');
  ok(await ins.eval(`return [...document.querySelectorAll('.prepTile.done')].map(b => b.dataset.kind).join()`) === 'briefing,dispatch', 'gezeigt: Briefing und Einsatzmeldung mit ✓');
  ok(await has('.prepPage .alarm dd', 'Lindenweg 4') && await has('.alarm dd', 'männlich, 58 Jahre') && await has('.alarm dd', 'RTW, NEF'), 'Alarmkarte: Ort, Patient, Kräfte');
  await ins.eval(`location.reload()`); await sleep(2500);
  ok(await I(`I.scen.stage()`) !== 'prep' && await I(`I.tab`) === 'vital', 'Neustart des Instruktors: keine Vorbereitung, Reiter Vitalparameter');
  await I(`I.setTab('scen')`); await sleep(300);
  await ins.tap(`$[...document.querySelectorAll('.libRow')].find(c => c.querySelector('b').textContent.startsWith('Kammerflimmern nach'))`); await sleep(300);
  ok(await ins.eval(`return document.querySelectorAll('.prepTile.done').length`) === 0, 'neue Vorbereitung: nichts gezeigt');
  await ins.tap('.prepHead .backBtn'); await sleep(300);
  ok(await I(`I.scen.stage()`) === 'none' && await ins.eval(`return !!document.querySelector('.scenLib').offsetParent`), '‹ zurück zur Liste');
  await ins.tap(`$[...document.querySelectorAll('.libRow')].find(c => c.querySelector('b').textContent.startsWith('Kammerflimmern nach'))`); await sleep(300);
  await ins.shot('sc_preview.png');
  await tapText('.startBtn', 'Szenario starten'); await sleep(1500);

  console.log('2) Start');
  ok(await ins.eval(`return document.querySelector('#modal').hidden && !document.querySelector('.prepPage').offsetParent`), 'Startseite weg, Ablauf da');
  ok(await D(`d.physio.state.rhythm`) === 'SR' && await D(`d.physio.state.hr`) === 94 && await D(`d.physio.state.stElevationMv`) === 0.25, 'Phase 1 am Gerät');
  ok(await D(`d.monitor.sensors.ecg4`) === false && await D(`d.monitor.sensors.spo2`) === false, 'Sensoren abgenommen');
  ok(await I(`I.scen.run?.phase.id`) === 'p1', 'Phase 1');
  ok(await ins.eval(`return document.querySelector('#main .tabs button[data-tab=scen]').textContent`).then((t) => t.includes('1/6')), 'Reiter zeigt Phase 1/6');
  ok(await I(`I.clock.running`), 'Szenariouhr läuft');
  ok(await I(`I.tab`) === 'scen' && await ins.eval(`return !!document.querySelector('.runWrap .runBox').offsetParent && !document.querySelector('.scenLib').offsetParent`), 'Reiter „Szenarien“ zeigt den Ablauf');
  ok(await ins.eval(`return !!document.querySelector('.runSide .runChecks .chk').offsetParent`), 'erwartete Maßnahmen rechts');
  ok(await ins.eval(`const R = (e) => e.getBoundingClientRect(); const t = R(document.querySelector('.track')), m = R(document.querySelector('#main .page.scenPage')); return t.width > m.width * 0.9`), 'Phasenleiste über die ganze Breite');
  ok(await ins.eval(`const R = (e) => e.getBoundingClientRect(); return R(document.querySelector('.runChecks')).left > R(document.querySelector('.nextBox')).right - 1`), 'Maßnahmen neben dem nächsten Schritt');
  await ins.tap('.runHead .infoChip'); await sleep(300);
  ok(await has('#modal .infoBtns', 'Einsatzmeldung') && await has('#modal .infoBtns', 'Briefing'), 'Infos: Briefing und Einsatzmeldung jederzeit');
  await tapText('#modal .mbtn', 'Schließen'); await sleep(200);
  const pc = await ins.eval(`return [...document.querySelectorAll('.track .node')].map(c => c.className)`);
  ok(pc.length === 7 && pc[0].includes('cur') && pc[1].includes('next') && pc[6].includes('end'), `Phasenleiste: 6 Phasen + Ende, 1 aktuell, 2 möglich (${pc.join(' | ')})`);
  ok(await ins.eval(`return !!document.querySelector('#main .tabs .live.on')`), 'Punkt am Reiter: Szenario läuft');
  // Team legt EKG an → automatisch abgehakt
  await I(`I.setRTab('sen')`); await sleep(200);
  await ins.tap(`$[...document.querySelectorAll('.sw')].find(l => l.textContent.trim() === 'EKG-Kabel 4-polig').querySelector('input')`); await sleep(1500);
  ok(await I(`!!I.scen.run.st.checks['p1#0']?.auto`), 'EKG automatisch erkannt');
  ok(await ins.eval(`return document.querySelectorAll('.chk.done').length`) === 1, 'Häkchen sichtbar');
  // von Hand abhaken
  await ins.tap(`$[...document.querySelectorAll('.chk')][3]`); await sleep(200);
  ok(await I(`!!I.scen.run.st.checks['p1#3'] && !I.scen.run.st.checks['p1#3'].auto`), 'von Hand abgehakt');
  // Zeit-Auslöser zeigt Restzeit
  ok((await ins.eval(`return document.querySelector('.trig small').textContent`)).startsWith('noch 4:5'), 'Restzeit');
  await ins.shot('sc_run1.png');

  console.log('2b) Vitalwerte im Ablauf frei ändern');
  ok(await ins.eval(`return [...document.querySelectorAll('.runVitals .tile.mini')].filter(t => t.offsetParent).length`) === 8, 'Ablauf: Rhythmus und Vitalwerte sichtbar');
  ok(await ins.eval(`const t = [...document.querySelectorAll('.runVitals .tile.mini')]; const g = (n) => t.find(x => x.textContent.startsWith(n)).getBoundingClientRect(); const a = g('RR sys'), b = g('RR dia'); return Math.abs(a.left - b.left) < 2 && b.top >= a.bottom - 1 && b.top - a.bottom < 12`), 'RR sys und dia untereinander');
  ok(await ins.eval(`const m = document.querySelector('#main'); return m.scrollHeight <= m.clientHeight + 1`), `Ablauf auf einen Blick, ohne Scrollen (1180×820): ${await ins.eval("const m = document.querySelector('#main'); return m.scrollHeight + '/' + m.clientHeight")}`);
  const hr0 = await I(`I.draft.val('hr')`);
  await ins.tap(`$[...document.querySelectorAll('.runVitals .tile.mini')].find(t => t.textContent.startsWith('HF')).querySelector('.steps button:last-child')`); await sleep(300);
  ok(await I(`I.draft.val('hr')`) === hr0 + 1 && await I(`I.draft.count()`) === 1, `HF im Ablauf +1 als Entwurf (${hr0} → ${await I("I.draft.val('hr')")})`);
  ok(await I(`I.tab`) === 'scen', 'bleibt im Reiter Szenarien');
  await ins.tap('#discard'); await sleep(300);
  ok(await I(`I.draft.count()`) === 0, 'Entwurf verworfen');
  await ins.tap(`$document.querySelector('.runVitals .rhythmBtn')`); await sleep(300);
  ok(await ins.eval(`return document.querySelector('#modalTitle').textContent.includes('Rhythmus')`), 'Rhythmus wählen aus dem Ablauf');
  await ins.eval(`document.querySelector('#modal .close').click()`); await sleep(200);

  console.log('3) Kollaps (Weiter)');
  await tapText('.nextBtn', 'Kollaps auslösen'); await sleep(1500);
  ok(await D(`d.physio.state.rhythm`) === 'VF' && !(await D(`d.physio.state.pulse`)), 'VF am Gerät');
  ok(await ins.eval(`const t = [...document.querySelectorAll('.runVitals .tile.mini')].find(x => x.textContent.startsWith('HF')); return t.querySelector('.val').textContent === '–' && [...t.querySelectorAll('.steps button')].every(b => b.disabled)`), 'Ablauf bei VF: HF „–“, ± gesperrt');
  ok(await D(`d.shockOutcome && d.shockOutcome.rhythm`) === 'VF', 'Schockreaktion gesetzt');
  ok(await I(`I.store.list('instr').some(e => e.text.startsWith('Szenario: Phase 2'))`), 'Phasenwechsel im Verlauf');
  // HLW (Schnellwahl) → Beatmung dazu
  await ins.tap('.runHlw'); await sleep(1200);
  ok(await D(`d.physio.state.cpr`) && await D(`d.physio.state.rr`) === 10, 'HLW mit Beatmung');
  ok(await I(`!!I.scen.run.st.checks['p2#1']`), 'HLW erkannt');
  // Pads, Analyse ohne HLW, Schock
  await I(`I.setRTab('sen')`); await sleep(200);
  await ins.tap(`$[...document.querySelectorAll('.sw')].find(l => l.textContent.trim().startsWith('Pads am Patienten')).querySelector('input')`); await sleep(1000);
  await ins.tap('.runHlw'); await sleep(1000); // Pause für Analyse
  ok(await D(`d.physio.state.cpr`) === false && await D(`d.physio.state.rhythm`) === 'VF', 'HLW pausiert, weiter VF');
  await key('AED'); await sleep(800); await key('ANALYSE'); await sleep(13000);
  ok(await D(`d.s.defi.phase`) === 'ready', `geladen: ${await D('d.s.defi.phase')}`);
  await key('SHOCK', 400); await sleep(2000);
  ok(await D(`d.s.defi.shocks`) === 1, 'Schock');
  ok(await I(`I.scen.run.phase.id`) === 'p3', `nach Schock Phase 3: ${await I('I.scen.run.phase.id')}`);
  ok(await D(`d.physio.state.rhythm`) === 'VF', 'weiter VF');
  ok(await I(`!!I.scen.run.st.checks['p2#3']?.auto`), 'Schock erkannt');

  console.log('4) Sprung, Ende, Auswertung');
  await ins.tap(`$[...document.querySelectorAll('.track .node')][5]`); await sleep(300);
  await tapText('#modal .mbtn', 'Springen'); await sleep(1500);
  ok(await D(`d.physio.state.rhythm`) === 'ST' && await D(`d.physio.state.pulse`) && await D(`d.physio.state.sys`) === 96, 'ROSC am Gerät (sofort)');
  ok(await D(`d.physio.state.stElevationMv`) === 0.25, 'ST-Hebung bleibt');
  await ins.shot('sc_run6.png');
  ok(await I(`I.scen.run?.phase.id`) === 'p6' && await I(`I.tab`) === 'scen', 'Phase 6 im Reiter Szenarien');
  ok(await ins.eval(`const n = [...document.querySelectorAll('.track .node')]; return n[0].classList.contains('done') && n[1].classList.contains('done') && n[2].classList.contains('done') && n[5].classList.contains('cur') && !n[3].classList.contains('done')`), 'Phasenleiste: 1–3 erledigt, 6 aktuell, 4–5 übersprungen');
  await ins.tap('.track .node.end'); await sleep(300);
  ok(await has('#modalTitle', 'Szenario beenden'), 'Ende in der Phasenleiste fragt nach');
  await tapText('#modal .mbtn', 'Abbrechen'); await sleep(200);
  ok(!(await I(`I.scen.run.ended`)), 'Abbrechen: läuft weiter');
  await tapText('.nextBtn', 'Szenario beenden'); await sleep(800);
  ok(await I(`I.scen.run.ended`), 'beendet');
  ok(await I(`I.tab`) === 'debrief' && (await ins.eval(`return document.querySelector('.dbHead .lt b').textContent`)).includes('Kammerflimmern'), 'Ende: automatisch im Reiter Debriefing mit den Daten des Szenarios');
  await I(`I.setTab('scen')`); await sleep(300);
  ok(await has('.runEnd .score', 'erwartete Maßnahmen'), 'Reiter Szenarien: Auswertung');
  ok((await ins.eval(`return document.querySelector('.summary').textContent`)).includes('Phase 6: ROSC'), 'Zusammenfassung');
  await ins.eval(`window.__dl = []; HTMLAnchorElement.prototype.click = function () { window.__dl.push(this.download); };`);
  await tapText('.runBtns .mbtn', 'Protokoll (PDF)'); await sleep(500);
  ok((await ins.eval(`return window.__dl`)).some((n) => /^uebungsprotokoll-.*\.pdf$/.test(n)), 'PDF');
  await ins.shot('sc_end.png');
  ok(await ins.eval(`return [...document.querySelectorAll('.track .node')].pop().classList.contains('done')`), 'Phasenleiste: Ende erreicht');
  ok(!(await ins.eval(`return !!document.querySelector('#main .tabs .live.on')`)), 'Punkt am Reiter aus nach dem Ende');
  ok(!(await has('.runBtns .mbtn', 'Nochmal')) && !(await has('.runBtns .mbtn', 'Verlassen')), 'Ende: kein Nebenweg (Nochmal/Verlassen)');
  await ins.tap('.toDebrief'); await sleep(500);
  ok(await I(`I.tab`) === 'debrief', 'Weiter: Debriefing');
  await tapText('.dbHead .mbtn', 'Abschließen'); await sleep(300);
  await tapText('#modal .mbtn', 'Abschließen'); await sleep(1500);
  ok(await I(`I.scen.stage()`) === 'none', 'Abschließen: kein Szenario');
  ok(await D(`d.physio.state.rhythm`) === 'SR' && await D(`d.physio.state.hr`) === 72, 'Abschließen: Gerät im Ausgangszustand');
  ok(await ins.eval(`return !!document.querySelector('#modal .startChoices')`), 'Abschließen: zurück zum Start');
  await ins.tap(`$[...document.querySelectorAll('#modal .startChoice')].find(b => b.textContent.includes('Szenariotraining'))`); await sleep(400);
  await I(`I.setTab('debrief')`); await sleep(400);
  ok(!(await ins.eval(`return document.querySelector('.dbHead .lt b').textContent`)).includes('Kammerflimmern'), 'Abschließen: Debriefing leer');
  await I(`I.setTab('scen')`); await sleep(300);

  console.log('4b) Abschließen mitten im Szenario → Ausgangszustand wie beim ersten Start');
  await ins.tap(`$[...document.querySelectorAll('.libRow')].find(c => c.querySelector('b').textContent.startsWith('Asystolie'))`); await sleep(300);
  await tapText('.startBtn', 'Szenario starten'); await sleep(1500);
  ok(await I(`I.scen.active()`) && !(await I(`I.scen.run.ended`)), 'zweites Szenario läuft');
  await tapText('.runHead .chip', 'Abschließen'); await sleep(300);
  await tapText('#modal .mbtn', 'Abschließen'); await sleep(1500);
  await ins.tap(`$[...document.querySelectorAll('#modal .startChoice')].find(b => b.textContent.includes('Frei steuern'))`); await sleep(400);
  ok(!(await I(`I.scen.active()`)) && await I(`I.scen.stage()`) !== 'prep', 'kein Szenario mehr');
  ok(await D(`d.physio.state.rhythm`) === 'SR' && await D(`d.physio.state.hr`) === 72 && await D(`d.monitor.sensors.ecg4`) === true, `Gerät im Ausgangszustand (${await D('d.physio.state.rhythm')} ${await D('d.physio.state.hr')})`);
  ok(await I(`I.clock.elapsed(I.tNow())`) < 1000 && !(await I(`I.clock.running`)), 'Szenariouhr zurückgesetzt');
  ok(await I(`I.active`) === 'Ausgangszustand' && await I(`I.draft.count()`) === 0, 'Instruktor wie beim ersten Start');

  console.log('5) Editor');
  await ins.tap('#main .tabs button[data-tab=scen]'); await sleep(300);
  await tapText('.libTools .chip', '＋ Neu'); await sleep(300);
  ok(await ins.eval(`return !document.querySelector('#modal .actions .primary').disabled`) === false, 'Speichern gesperrt ohne Name');
  await ins.tap(`$document.querySelector('.scEd .field input')`); await ins.type('Testszenario Hypoxie');
  await sleep(200);
  ok(await ins.eval(`return !document.querySelector('#modal .actions .primary').disabled`), 'Speichern frei');
  await ins.eval(`const s = document.querySelector('.phEd select'); s.value = 'Hypoxie'; s.dispatchEvent(new Event('change'))`); await sleep(200);
  ok((await ins.eval(`return document.querySelector('.phEd .target').textContent`)).includes('SpO₂ 82'), 'Vorlage übernommen');
  await tapText('.scEd .addCard', '＋ Phase'); await sleep(200);
  await ins.eval(`const s = [...document.querySelectorAll('.phEd')][1].querySelector('.nf.wide select'); s.value = 'VF'; s.dispatchEvent(new Event('change'))`); await sleep(200);
  ok((await ins.eval(`return [...document.querySelectorAll('.phEd')][1].querySelector('.target').textContent`)).includes('kein Puls'), 'VF ohne Puls');
  await ins.tap(`$[...document.querySelectorAll('.phEd')][0].querySelectorAll('.chip')[[...document.querySelectorAll('.phEd')][0].querySelectorAll('.chip').length - 1]`); await sleep(200); // + Auslöser
  const nTr = await ins.eval(`return [...document.querySelectorAll('.phEd')][0].querySelectorAll('.edRow').length`);
  ok(nTr === 1, `Auslöser angelegt (${nTr})`);
  // Warnung: Zeitauslöser + medizinisch
  await ins.eval(`const p = [...document.querySelectorAll('.phEd')][1]; const n = p.querySelector('.nfGrid input[type=number]'); n.value = '35'; n.dispatchEvent(new Event('change'))`); await sleep(200);
  await ins.shot('sc_editor.png');
  await tapText('#modal .actions .mbtn', 'Speichern'); await sleep(600);
  ok(await has('.libRow b', 'Testszenario Hypoxie'), 'gespeichert in der Liste');
  await ins.eval(`location.reload()`); await sleep(2000);
  ok(await I(`I.tab`) === 'vital' && await I(`I.scen.stage()`) === 'none', `Neustart: Ausgangszustand (${await I('I.scen.stage()')})`);
  await I(`I.setTab('scen')`); await sleep(300);
  ok(await has('.libRow b', 'Testszenario Hypoxie'), 'eigenes Szenario bleibt nach Neustart');
  // Bearbeiten: Abschnitte zu, Phasen zugeklappt mit Zusammenfassung
  const own = `[...document.querySelectorAll('.libRow')].find(c => c.querySelector('b').textContent === 'Testszenario Hypoxie')`;
  await ins.tap(`$${own}.querySelector('.edit')`); await sleep(400);
  ok(await ins.eval(`return [...document.querySelectorAll('#modal details.phEd')].length === 2 && [...document.querySelectorAll('#modal details.phEd')].every(d => !d.open)`), 'Phasen zugeklappt');
  ok((await ins.eval(`return document.querySelector('.phEd summary').textContent`)).includes('SpO₂ 82'), 'Zusammenfassung im Kopf der Phase');
  // Einsatzmeldung im Editor
  await ins.tap(`$[...document.querySelectorAll('.edSec summary')].find(s => s.textContent.startsWith('Einsatzmeldung'))`); await sleep(200);
  await ins.tap(`$[...document.querySelectorAll('.edSec input')].find(i => i.placeholder.startsWith('z. B. Brustschmerz'))`); await ins.type('Atemnot');
  await sleep(100);
  await tapText('#modal .actions .mbtn', 'Speichern'); await sleep(600);
  ok(await has('.libRow small', 'Atemnot'), 'Stichwort gespeichert und in der Liste');
  // Export
  await ins.eval(`window.__dl = []; HTMLAnchorElement.prototype.click = function () { window.__dl.push(this.download); };`);
  await ins.tap(`$${own}.querySelector('.edit')`); await sleep(400);
  await tapText('.edMore .textBtn', 'Exportieren'); await sleep(300);
  ok((await ins.eval(`return window.__dl`)).includes('szenario-Testszenario_Hypoxie.json'), `Export ${await ins.eval('return window.__dl')}`);
  // Löschen
  await tapText('.edMore .textBtn', 'Löschen'); await sleep(200);
  await tapText('#modal .mbtn', 'Löschen'); await sleep(400);
  ok(!(await has('.libRow b', 'Testszenario Hypoxie')), 'gelöscht');

  console.log('6) Layouts');
  for (const [w, h] of [[1180, 740], [820, 1180], [390, 844]]) {
    await ins.resize(w, h); await sleep(600);
    const bad = await ins.eval(`
      const out = [];
      for (const el of document.querySelectorAll('#main button, #main input, #main select')) {
        if (!el.offsetParent) continue;
        const r = el.getBoundingClientRect();
        if (r.right > innerWidth + 1 || r.left < -1) out.push('außerhalb: ' + (el.textContent || el.tagName).trim().slice(0, 30));
      }
      return [...new Set(out)].slice(0, 6);`);
    ok(!bad.length, `${w}x${h} Bibliothek: ${bad.join(' | ')}`);
    await ins.shot(`sc_lib_${w}x${h}.png`);
  }
  console.log(`Szenario-E2E: ${passes} ok, ${fails} fehlgeschlagen`);
  if (fails) throw new Error(`${fails} Prüfungen fehlgeschlagen`);
};
