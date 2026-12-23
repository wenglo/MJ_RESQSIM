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
  ok(tabs.join('|') === 'Vitalwerte|EKG|Szenarien|Debriefing', `Reiter oben: ${tabs.join('|')}`);
  ok(await ins.eval(`const b = [...document.querySelectorAll('#main > .tabs > button')]; const sp = document.querySelector('#main > .tabs .spacer').getBoundingClientRect(); return b.filter(x => ['scen', 'debrief'].includes(x.dataset.tab)).every(x => x.getBoundingClientRect().left >= sp.right - 1) && b.filter(x => ['vital', 'quick', 'ext'].includes(x.dataset.tab)).every(x => x.getBoundingClientRect().right <= sp.left + 1)`), 'Patient links, Szenarien/Debriefing rechts');
  // Start ohne ?start=frei: Auswahl Szenariotraining / frei steuern
  await ins.eval(`location.href = '/instructor.html'`); await sleep(2500);
  ok(await ins.eval(`return !document.querySelector('#modal').hidden && document.querySelectorAll('#modal .startChoice').length === 2`), 'Start: Szenariotraining oder frei steuern');
  await ins.tap(`$[...document.querySelectorAll('#modal .startChoice')].find(b => b.textContent.includes('Szenariotraining'))`); await sleep(400);
  ok(await I(`I.tab`) === 'scen' && await ins.eval(`return document.querySelector('#modal').hidden`), 'Szenariotraining öffnet Reiter „Szenarien“');
  await ins.eval(`location.href = '/instructor.html?start=frei'`); await sleep(2500);
  ok(await ins.eval(`return !document.querySelector('#scenBtn')`), 'kein Szenario-Knopf in der Fußleiste');
  // freie Übung (kein Szenario): Medikamente wirken auf die Vitalwerte
  {
    const sys0 = await D(`d.physio.state.sys`), hr0 = await D(`d.physio.state.hr`);
    await I(`I.setRTab('mon')`); await sleep(200);
    await ins.tap('#markerBtn'); await sleep(300); await ins.tap(`$[...document.querySelectorAll('#modal .markGrp.quick .markChip')].find(b => b.textContent === 'Adrenalin 1 mg')`); await sleep(1500);
    ok(await I(`I.store.list('instr').some(e => e.text.startsWith('Wirkung Adrenalin'))`), 'freie Übung: Adrenalin-Wirkung im Journal');
    await sleep(45000);
    const sys1 = await D(`d.physio.state.sys`), hr1 = await D(`d.physio.state.hr`);
    ok(sys1 > sys0 + 15 && hr1 > hr0 + 3, `freie Übung: Adrenalin wirkt (sys ${sys0} → ${sys1}, HF ${hr0} → ${hr1})`);
    // Übung abschließen setzt den Patienten samt Medikamentenwirkung zurück (sonst startet die Bibliothek mit Tachykardie)
    await ins.finishExercise();
    const post = { hr: await D(`d.physio.state.hr`), rhythm: await D(`d.physio.state.rhythm`) };
    ok(post.hr === 72 && post.rhythm === 'SR', `freie Übung abschließen: Medikamentenwirkung zurückgesetzt ${JSON.stringify(post)}`);
    await I(`I.setRTab('mon')`);
  }
  await I(`I.setTab('vital')`); await ins.tap('#main .tabs button[data-tab=scen]'); await sleep(300);
  ok(await ins.eval(`return [...document.querySelectorAll('.libRow')].filter(r => r.offsetParent).length`) >= 6, 'mitgelieferte Szenarien');
  await ins.shot('sc_lib.png');
  // Filter nach Kategorie und Einsatzcode
  const visRows = () => ins.eval(`return [...document.querySelectorAll('.libRow')].filter(r => r.offsetParent).map(r => r.querySelector('b').textContent)`);
  const nAll = (await visRows()).length;
  ok(nAll >= 60, `Bibliothek: ${nAll} Szenarien`);
  const heads = await ins.eval(`return [...document.querySelectorAll('.libCat b')].filter(g => g.offsetParent).map(g => g.textContent)`);
  ok(heads[0] === 'Internistisch' && heads.includes('Pädiatrisch') && heads.includes('Geriatrisch') && heads[heads.length - 1] === 'Eigene Szenarien', `Kategorien geordnet (${heads.join(' | ')})`);
  await ins.eval(`const s = document.querySelectorAll('.libFilter select')[0]; s.value = 'Pädiatrisch'; s.dispatchEvent(new Event('change'))`); await sleep(300);
  let rows = await visRows();
  ok(rows.length === 12 && rows.includes('Bellender Husten in der Nacht') && !rows.some((r) => /^[A-ZÄ]{3}-\d/.test(r)), `Filter Kategorie: ${rows.length} Kinder-Szenarien, Titel ohne Kennung`);
  await ins.eval(`const s = document.querySelectorAll('.libFilter select')[1]; s.value = 'B3'; s.dispatchEvent(new Event('change'))`); await sleep(300);
  rows = await visRows();
  ok(rows.length === 1 && rows[0] === 'Seit gestern nichts behalten', `Filter Kategorie + Code B3: ${rows.join()}`);
  await tapText('.libReset', 'Filter aufheben'); await sleep(300);
  ok((await visRows()).length === nAll, 'Filter aufgehoben');
  await ins.eval(`const s = document.querySelectorAll('.libFilter select')[1]; s.value = 'A1'; s.dispatchEvent(new Event('change'))`); await sleep(300);
  rows = await visRows();
  ok(rows.length >= 5 && rows.includes('Wehen schneller als erwartet') && rows.some((r) => r.startsWith('Kammerflimmern')), `Filter Code A1: ${rows.length}`);
  await tapText('.libReset', 'Filter aufheben'); await sleep(300);
  // Schwierigkeit (Segmentschalter) und Suche
  await ins.tap('.diffSeg button[data-diff=leicht]'); await sleep(300);
  rows = await visRows();
  ok(rows.length >= 6 && rows.some((r) => r.startsWith('Apfelbaum')) && await ins.eval(`return [...document.querySelectorAll('.libRow')].filter(r => r.offsetParent).every(r => r.classList.contains('leicht'))`), `Filter Schwierigkeit leicht: ${rows.length}`);
  await ins.tap('.diffSeg button[data-diff=""]'); await sleep(300);
  ok((await visRows()).length === nAll, 'Schwierigkeit: alle');
  await ins.eval(`const s = document.querySelector('.libSearch'); s.value = 'wespe'; s.dispatchEvent(new Event('input'))`); await sleep(300);
  rows = await visRows();
  ok(rows.length === 1 && rows[0] === 'Wespenstich beim Kaffee' && await ins.eval(`return document.activeElement !== null`), `Suche „wespe“: ${rows.join()}`);
  await tapText('.libReset', 'Filter aufheben'); await sleep(300);
  ok((await visRows()).length === nAll && await ins.eval(`return document.querySelector('.libSearch').value === ''`), 'Suche aufgehoben');
  ok(await ins.eval(`const R = (e) => e.getBoundingClientRect(); const r = [...document.querySelectorAll('.libRow')].filter(x => x.offsetParent); return R(r[1]).top === R(r[0]).top`), 'Karten nebeneinander');
  await ins.shot('sc_lib2.png');
  await ins.tap(`$[...document.querySelectorAll('.libRow')].find(c => c.querySelector('b').textContent.startsWith('Kammerflimmern nach'))`); await sleep(300);
  console.log('1b) Startseite: Einsatzmeldung, Kacheln zum Zeigen, Start (Gerät bleibt unverändert)');
  ok(await ins.eval(`return document.querySelector('#modal').hidden && !!document.querySelector('.prepPage').offsetParent && !document.querySelector('.scenLib').offsetParent`), 'Startseite im Reiter statt Fenster');
  ok(await has('.prepHead .lt b', 'Kammerflimmern nach') && await has('.prepHead .lt small', 'mittel · 7 Phasen'), 'Kopf: Name, Kategorie, Schwierigkeit, Phasen');
  ok(await ins.eval(`return [...document.querySelectorAll('.prepTile')].map(b => b.dataset.kind).join()`) === 'info,dispatch,figurant,plenum', 'vier Kacheln: Instruktor-Infos, Einsatzmeldung, Figurant, Plenum');
  ok(!(await has('.prepPage', 'Briefing')) && !(await has('.prepPage', 'Closed Loop')), 'kein Briefing im Szenario');
  ok(await ins.eval(`const m = document.querySelector('#main'); return m.scrollHeight <= m.clientHeight + 1`), 'Startseite ohne Scrollen (1180×820)');
  ok(await I(`I.scen.stage()`) === 'prep', 'Szenario vorbereitet');
  // Team: nichts vorbelegt – Instruktor wählt jedes Mal selbst; Segment RS | NFS | NKA | NKV (Stufen bauen aufeinander auf)
  const pressed = () => ins.eval(`return [...document.querySelectorAll('.teamPick button[aria-pressed=true]')].map(b => b.dataset.lv || 'RS').join()`);
  ok(await ins.eval(`return [...document.querySelectorAll('.teamPick button')].map(b => b.textContent).join()`) === 'RS,NFS,NKA,NKV', 'Stufen: RS, NFS, NKA, NKV');
  ok(await pressed() === 'RS' && await has('.teamNotes', '5 Maßnahmen') && await has('.teamNotes', 'vorgesehen: RS + NFS (NKA, NKV)'), 'kein Team vorbelegt: RS, 5 Maßnahmen nicht erwartet, Hinweis auf vorgesehene Besetzung');
  await ins.tap('.teamPick button[data-lv=NKV]'); await sleep(200);
  ok(await pressed() === 'NKV' && await has('.teamNotes', 'alle Maßnahmen'), 'NKV gewählt: alle Maßnahmen');
  await ins.tap('.teamPick button[data-lv=NKA]'); await sleep(200);
  ok(await pressed() === 'NKA' && await has('.teamNotes', '4 Maßnahmen'), 'NKA: 4 i.v.-Maßnahmen nicht erwartet');
  await ins.tap('.teamPick button[data-lv=NFS]'); await sleep(200);
  ok(await pressed() === 'NFS' && await has('.teamNotes', '4 Maßnahmen'), 'NFS: ASS erwartet, i.v. nicht');
  await ins.tap('.teamPick button[data-lv=""]'); await sleep(200);
  ok(await pressed() === 'RS' && await has('.teamNotes', '5 Maßnahmen'), 'zurück auf RS');
  ok(await ins.eval(`return [...document.querySelectorAll('.rtabs > button')].map(b => b.textContent.trim()).join('|') === 'Monitor|Journal|Gerät'`), 'rechts drei Reiter: Monitor, Journal, Gerät');
  ok(!(await ins.eval(`return !!document.querySelector('#main > .tabs .resetBtn')`)), 'kein ↺ zwischen den Reitern (Ausgangszustand: Karte in der Schnellwahl)');
  const pre = { hr: await D(`d.physio.state.hr`), rhythm: await D(`d.physio.state.rhythm`) };
  ok(pre.hr === 72 && pre.rhythm === 'SR', `Gerät vor dem Start unverändert: ${JSON.stringify(pre)}`);
  // two steps: 1 = dispatch, team, sensors, start; 2 = infos and course behind it
  const step = () => ins.eval(`return [...document.querySelectorAll('.prepStep')].filter(e => e.offsetParent).map(e => e.dataset.step).join()`);
  ok(await step() === '1' && await ins.eval(`return !!document.querySelector('.startBtn').offsetParent && !document.querySelector('.prepTile').offsetParent && !document.querySelector('.prepFlow').offsetParent`), 'Schritt 1: Team und Start, ohne Kacheln und Ablauf');
  await ins.tap('.prepMore'); await sleep(300);
  ok(await step() === '2' && await ins.eval(`const m = document.querySelector('#main'); return !!document.querySelector('.prepTile').offsetParent && !!document.querySelector('.prepFlow').offsetParent && m.scrollHeight <= m.clientHeight + 1`), 'Schritt 2: Kacheln und Ablauf, ohne Scrollen');
  await ins.tap('.prepHead .backBtn'); await sleep(200);
  ok(await step() === '1' && await I(`I.scen.stage()`) === 'prep' && await pressed() === 'RS', '‹ aus Schritt 2 führt zu Schritt 1, nicht zur Liste');
  await ins.tap('.prepMore'); await sleep(200);
  await ins.tap('.prepTile[data-kind=info]'); await sleep(300);
  ok(await has('.present:not([hidden]) .instrInfo .flow li', 'Kollaps: Kammerflimmern') && await ins.eval(`return document.querySelector('#modal').hidden && !!document.querySelector('.present .presHead .backBtn')`), '„Instruktor-Infos“: in derselben Ansicht mit Zurück, kein eigenes Fenster');
  await ins.tap('.present .presHead .backBtn'); await sleep(200);
  await ins.tap('.prepTile[data-kind=dispatch]'); await sleep(300);
  ok(await has('.present .alarm.big .kw', 'Brustschmerz, kaltschweißig'), 'Alarmkarte gezeigt');
  ok(await ins.eval(`const p = document.querySelector('.present:not([hidden])'), r = p.getBoundingClientRect(), s = document.querySelector('.scenPage').getBoundingClientRect(), rt = document.querySelector('#right').getBoundingClientRect();
    return !!p.closest('.scenPage') && r.right <= rt.left + 1 && Math.abs(r.left - s.left) < 2 && Math.abs(r.top - s.top) < 2 && !!document.querySelector('#bottom').offsetParent`), 'Alarmkarte nur im Szenarien-Reiter (rechte Spalte und Fußleiste frei)');
  await ins.shot('sc_present_tab.png');
  ok(await ins.eval(`const p = document.querySelector('.present:not([hidden])'), b = p.querySelector('.presHead .backBtn'), a = p.querySelector('.alarm.big'); return !!b && !p.querySelector('.presActs') && a.getBoundingClientRect().top - p.getBoundingClientRect().top < 120`), 'Zurück-Knopf oben links, Alarmkarte oben, kein „Schließen“');
  ok(await ins.eval(`return document.querySelectorAll('.prepFlow > ol > li').length`) === 7, 'Startseite: Ablauf mit 7 Phasen');
  await ins.tap('.present .presHead .backBtn'); await sleep(300);
  ok(await ins.eval(`return document.querySelector('.present').hidden && !!document.querySelector('.prepPage').offsetParent`), 'Zurück schließt die Ansicht');
  await ins.tap(`$document.querySelector('.prepTile[data-kind=dispatch]')`); await sleep(400);
  await ins.shot('sc_alarm.png');
  await ins.s('Input.dispatchKeyEvent', { type: 'keyDown', key: 'Escape', code: 'Escape', windowsVirtualKeyCode: 27 }); await ins.s('Input.dispatchKeyEvent', { type: 'keyUp', key: 'Escape', code: 'Escape' }); await sleep(200);
  ok(await ins.eval(`return document.querySelector('.present').hidden && !!document.querySelector('.prepPage').offsetParent`), 'Escape schließt die Ansicht, Startseite bleibt');
  ok(await ins.eval(`return [...document.querySelectorAll('.prepTile.done')].map(b => b.dataset.kind).join()`) === 'dispatch', 'gezeigt: Einsatzmeldung mit ✓');
  await ins.tap('.prepHead .backBtn'); await sleep(200);
  ok(await has('.prepPage .alarm dd', 'Lindenweg 4') && await has('.alarm dd', 'männlich, 58 Jahre') && await has('.alarm dd', 'RTW, NEF'), 'Alarmkarte: Ort, Patient, Kräfte');
  await ins.eval(`location.reload()`); await sleep(2500);
  ok(await I(`I.scen.stage()`) !== 'prep' && await I(`I.tab`) === 'vital', 'Neustart des Instruktors: keine Vorbereitung, Reiter Vitalparameter');
  await I(`I.setTab('scen')`); await sleep(300);
  await ins.tap(`$[...document.querySelectorAll('.libRow')].find(c => c.querySelector('b').textContent.startsWith('Kammerflimmern nach'))`); await sleep(300);
  ok(await ins.eval(`return document.querySelectorAll('.prepTile.done').length`) === 0 && await step() === '1', 'neue Vorbereitung: nichts gezeigt, Schritt 1');
  await ins.tap('.prepHead .backBtn'); await sleep(300);
  ok(await I(`I.scen.stage()`) === 'none' && await ins.eval(`return !!document.querySelector('.scenLib').offsetParent`), '‹ zurück zur Liste');
  await ins.tap(`$[...document.querySelectorAll('.libRow')].find(c => c.querySelector('b').textContent.startsWith('Kammerflimmern nach'))`); await sleep(300);
  await ins.shot('sc_preview.png');
  ok(await ins.eval(`return document.querySelector('.teamPick button[aria-pressed=true]').dataset.lv`) === '', 'nach ‹ zurück wieder kein Team vorbelegt'); // nur RS übt
  await tapText('.startBtn', 'Szenario starten'); await sleep(1500);

  console.log('2) Start');
  ok(await ins.eval(`return document.querySelector('#modal').hidden && !document.querySelector('.prepPage').offsetParent`), 'Startseite weg, Ablauf da');
  ok(await D(`d.physio.state.rhythm`) === 'SR' && await D(`d.physio.state.hr`) === 94 && await D(`d.physio.state.stElevationMv`) === 0.25, 'Phase 1 am Gerät');
  ok(await D(`d.monitor.sensors.ecg4`) === false && await D(`d.monitor.sensors.spo2`) === false, 'Sensoren abgenommen');
  ok(await I(`I.scen.run?.phase.id`) === 'p1', 'Phase 1');
  ok(await ins.eval(`return document.querySelector('#main .tabs button[data-tab=scen]').textContent`).then((t) => t.includes('1/7')), 'Reiter zeigt Phase 1/7');
  ok(await I(`I.clock.running`), 'Szenariouhr läuft');
  ok(await I(`I.tab`) === 'scen' && await ins.eval(`return !!document.querySelector('.runWrap .runBox').offsetParent && !document.querySelector('.scenLib').offsetParent`), 'Reiter „Szenarien“ zeigt den Ablauf');
  ok(await ins.eval(`return !!document.querySelector('.runSide .runChecks .chk').offsetParent`), 'erwartete Maßnahmen rechts');
  ok(await ins.eval(`const R = (e) => e.getBoundingClientRect(); const t = R(document.querySelector('.track')), m = R(document.querySelector('#main .page.scenPage')); return t.width > m.width * 0.9`), 'Phasenleiste über die ganze Breite');
  ok(await ins.eval(`const R = (e) => e.getBoundingClientRect(); return R(document.querySelector('.runChecks')).left > R(document.querySelector('.nextBox')).right - 1`), 'Maßnahmen neben dem nächsten Schritt');
  await ins.tap('.runHead .infoChip'); await sleep(300);
  ok(await has('.present .infoBtns', 'Einsatzmeldung') && !(await has('.present .infoBtns', 'Briefing')) && await ins.eval(`return document.querySelector('#modal').hidden && !!document.querySelector('.present .presHead .backBtn')`), 'Infos: in derselben Ansicht mit Zurück, Einsatzmeldung jederzeit, kein Briefing');
  await ins.tap('.present .presHead .backBtn'); await sleep(200);
  const pc = await ins.eval(`return [...document.querySelectorAll('.track .node')].map(c => c.className)`);
  ok(pc.length === 8 && pc[0].includes('cur') && pc[1].includes('next') && pc[7].includes('end'), `Phasenleiste: 7 Phasen + Ende, 1 aktuell, 2 möglich (${pc.join(' | ')})`);
  ok(await ins.eval(`return !!document.querySelector('#main .tabs .live.on')`), 'Punkt am Reiter: Szenario läuft');
  // minimal UI: run header = name, Infos, Ende; HLW with the patient values; phase bar shows only the current name
  ok(await ins.eval(`const h = document.querySelector('.runHead'); return !h.querySelector('.runHlw') && !h.querySelector('.finBtn') && h.querySelector('.endBtn').textContent.trim() === 'Ende …'`), 'Kopf des Ablaufs: nur Infos und „Ende …“');
  ok(await ins.eval(`return !!document.querySelector('.runVitals .secHead .runHlw').offsetParent`), 'HLW-Taste bei den Vitalwerten des Ablaufs');
  ok(await ins.eval(`const n = [...document.querySelectorAll('.track .node:not(.end)')]; return n.filter(x => x.querySelector('.nl b').offsetParent).length === 1 && !!n[0].querySelector('.nl b').offsetParent && n.every(x => x.title.includes(x.querySelector('.nl b').textContent))`), 'Phasenleiste: Name nur der aktuellen Phase, alle im Tooltip');
  await ins.tap('.runHead .endBtn'); await sleep(300);
  ok(await ins.eval(`const t = [...document.querySelectorAll('#modal .actions .mbtn')].map(b => b.textContent); return t.join('|') === 'Abbrechen|Übung abschließen …|Beenden'`), '„Ende …“: Abbrechen, Übung abschließen, Beenden');
  await ins.tap(`$[...document.querySelectorAll('#modal .mbtn')].find(b => b.textContent === 'Abbrechen')`); await sleep(300);
  ok(await I(`I.scen.stage()`) === 'run', 'Abbrechen: Szenario läuft weiter');
  // Team legt EKG an → automatisch abgehakt
  await I(`I.setRTab('sen')`); await sleep(200);
  await ins.tap(`$[...document.querySelectorAll('.sw')].find(l => l.textContent.trim() === 'EKG-Kabel 4-polig').querySelector('input')`); await sleep(1500);
  ok(await I(`!!I.scen.run.st.checks['p1#1']?.auto`), 'EKG automatisch erkannt');
  ok(await ins.eval(`return document.querySelectorAll('.chk.done').length`) === 1, 'Häkchen sichtbar');
  // von Hand abhaken
  await ins.tap(`$[...document.querySelectorAll('.chk')][6]`); await sleep(200);
  ok(await I(`!!I.scen.run.st.checks['p1#6'] && !I.scen.run.st.checks['p1#6'].auto`), 'von Hand abgehakt');
  ok(await ins.eval(`return document.querySelectorAll('.runChecks .chk').length`) === 7 && !(await has('.runChecks', 'ASS 250')), 'RS-Team: ASS (NFS) wird nicht erwartet');
  // Maßnahme ↔ Sensor: „SpO₂ messen“ abhaken legt den Sensor am Gerät an, zurücknehmen nimmt ihn ab
  await ins.tap(`$[...document.querySelectorAll('.chk')][2]`); await sleep(1500);
  ok(await D(`d.monitor.sensors.spo2`) === true && await I(`!!I.scen.run.st.checks['p1#2']`), 'Maßnahme abgehakt → SpO₂-Sensor angelegt');
  ok(await I(`I.store.list('instr').some(e => e.text.includes('SpO₂-Sensor angelegt'))`), 'im Journal vermerkt');
  await ins.tap(`$[...document.querySelectorAll('.chk')][2]`); await sleep(1500);
  ok(await D(`d.monitor.sensors.spo2`) === false && await I(`!I.scen.run.st.checks['p1#2']`), 'zurückgenommen → Sensor abgenommen, bleibt offen');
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

  console.log('2c) Medikamentenwirkung');
  const hrA = await D(`d.physio.state.hr`), sysA = await D(`d.physio.state.sys`);
  await I(`I.setRTab('mon')`); await sleep(200);
  await ins.tap('#markerBtn'); await sleep(300); await ins.tap(`$[...document.querySelectorAll('#modal .markGrp.quick .markChip')].find(b => b.textContent === 'Adrenalin 1 mg')`); await sleep(1500);
  ok(await I(`I.store.list('instr').some(e => e.text.startsWith('Wirkung Adrenalin: Bolus bei erhaltenem Kreislauf'))`), 'Adrenalin-Marker: Wirkung im Journal');
  ok(await D(`d.physio.state.hr`) === hrA, 'Wirkung noch nicht sofort (Kreislaufzeit)');
  await sleep(40000);
  const hrB = await D(`d.physio.state.hr`), sysB = await D(`d.physio.state.sys`);
  ok(hrB > hrA + 12 && sysB > sysA + 18, `nach ~40 s Anstieg zur Spitze (HF ${hrA} → ${hrB}, sys ${sysA} → ${sysB})`);
  console.log('3) Kollaps (Weiter)');
  await ins.tap(`$[...document.querySelectorAll('.trig.man')].find(r => r.textContent.includes('Kollaps auslösen')).querySelector('.goBtn')`); await sleep(1500);
  // Kammerflimmern: regulär „nach Schock“, Abkürzungen nur als Rettungsanker (nicht groß, nicht „möglich“ in der Leiste)
  ok(await ins.eval(`return !document.querySelector('.nextBox .trig.man') && document.querySelector('.nextBox .trig .tt b').textContent === 'Nach Schock'`), 'Wie geht es weiter: nur der reguläre Weg');
  ok(await ins.eval(`return [...document.querySelectorAll('.track .node.next b')].map(e => e.textContent).join() === 'Nach 1. Schock: VF persistiert'`), 'Phasenleiste: nur reguläres Ziel „möglich“');
  ok(await ins.eval(`const b = [...document.querySelectorAll('.nextBox .saver')]; return b.length === 2 && b[0].title.includes('ROSC') && b[1].title.includes('Asystolie') && b.every(x => !x.disabled)`), 'Rettungsanker: Life-Saver ROSC, Szenario-Saver Asystolie');
  ok(await ins.eval(`const m = document.querySelector('#main').getBoundingClientRect(); return [...document.querySelectorAll('.nextBox .savers *')].every(e => !e.offsetParent || e.getBoundingClientRect().right <= m.right + 1)`), 'Rettungsanker passen in die Spalte');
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
  await ins.tap(`$[...document.querySelectorAll('.trig.man')].find(r => r.textContent.includes('Szenario beenden')).querySelector('.goBtn')`); await sleep(800);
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
  await tapText('.runHead .chip', 'Ende'); await sleep(300);
  await tapText('#modal .mbtn', 'Übung abschließen'); await sleep(400);
  await tapText('#modal .mbtn', 'Abschließen'); await sleep(1500);
  await ins.tap(`$[...document.querySelectorAll('#modal .startChoice')].find(b => b.textContent.includes('Frei steuern'))`); await sleep(400);
  ok(!(await I(`I.scen.active()`)) && await I(`I.scen.stage()`) !== 'prep', 'kein Szenario mehr');
  ok(await D(`d.physio.state.rhythm`) === 'SR' && await D(`d.physio.state.hr`) === 72 && await D(`d.monitor.sensors.ecg4`) === true, `Gerät im Ausgangszustand (${await D('d.physio.state.rhythm')} ${await D('d.physio.state.hr')})`);
  ok(await I(`I.clock.elapsed(I.tNow())`) < 1500 && await I(`I.clock.running`), 'Szenariouhr zurückgesetzt, läuft ab „Frei steuern“ neu');
  ok(await I(`I.active`) === 'Ausgangszustand' && await I(`I.draft.count()`) === 0, 'Instruktor wie beim ersten Start');

  console.log('4c) Monitor und Marker → Maßnahmen (Team NKV)');
  await ins.tap('#main .tabs button[data-tab=scen]'); await sleep(300);
  await ins.tap(`$[...document.querySelectorAll('.libRow')].find(c => c.querySelector('b').textContent.startsWith('Asystolie'))`); await sleep(300);
  ok(await ins.eval(`return document.querySelector('.teamPick button[aria-pressed=true]').dataset.lv`) === '', 'neues Szenario: kein Team vorbelegt');
  await ins.tap('.teamPick button[data-lv=NKV]'); await sleep(200);
  await tapText('.startBtn', 'Szenario starten'); await sleep(1500);
  ok(await I(`I.scen.run.team.join()`) === 'NFS,NKA,NKV' && await ins.eval(`return document.querySelectorAll('.runChecks .chk').length`) === 7, 'NKV-Team: Venenzugang und Adrenalin i.v. erwartet');
  // HLW (Instruktor) → „HLW übernommen“
  await ins.tap('.runHlw'); await sleep(1200);
  ok(await I(`!!I.scen.run.st.checks['p1#0']?.auto`), 'HLW → Maßnahme abgehakt');
  // Marker „i.v.-Zugang“ → „Venenzugang (PVK)“; „Supraglottischer Atemweg“ → „SGA bzw. Beutel-Maske“
  for (const m of ['i.v.-Zugang', 'Supraglottischer Atemweg']) {
    await ins.tap('#markerBtn'); await sleep(300);
    await ins.tap(`$[...document.querySelectorAll('#modal .markChip')].find(b => b.textContent === ${JSON.stringify(m)})`); await sleep(1200);
  }
  ok(await I(`!!I.scen.run.st.checks['p1#5']?.auto`), 'Marker i.v.-Zugang → Venenzugang abgehakt');
  ok(await I(`!!I.scen.run.st.checks['p1#4']?.auto`), 'Marker SGA → Atemweg-Maßnahme abgehakt');
  ok(await ins.eval(`return [...document.querySelectorAll('.runChecks .chk.done')].some(c => c.textContent.includes('Venenzugang') && c.title.includes('am Gerät erkannt'))`), 'Häkchen sichtbar mit Hinweis');
  ok(!(await I(`!!I.scen.run.st.checks['p1#6']`)), 'Adrenalin noch offen');
  // Ereignistaste am Monitor: lang drücken → Liste → Adrenalin → bestätigen
  await key('EVENT', 3500); await sleep(300); // Langdruck 3 s (GAN S. 37–38)
  ok(await D(`d.s.overlay?.k`) === 'eventList', 'Ereignisliste am Gerät offen');
  await dev.eval(`__sim.feed({kind:'rotate',delta:1,t:performance.now(),source:'mouse'})`); await sleep(200);
  await key('ENC'); await sleep(1800);
  ok(await I(`!!I.scen.run.st.checks['p1#6']?.auto`), `Ereignis „Adrenalin“ am Gerät → Maßnahme abgehakt (${await D('d.s.overlay?.k')})`);
  // Analyse am Gerät → „Pads geklebt, Rhythmusanalyse“
  await I(`I.setRTab('sen')`); await sleep(200);
  await ins.tap(`$[...document.querySelectorAll('.sw')].find(l => l.textContent.trim().startsWith('Pads am Patienten')).querySelector('input')`); await sleep(1000);
  await ins.tap('.runHlw'); await sleep(800);
  await key('AED'); await sleep(800); await key('ANALYSE'); await sleep(2500);
  ok(await D(`d.s.defi.phase`) !== 'idle' || await D(`d.s.mode`) === 'aed', `Gerät im AED-Modus (${await D('d.s.mode')} ${await D('d.s.defi.phase')})`);
  ok(await I(`!!I.scen.run.st.checks['p1#1']?.auto`), 'Analyse am Gerät → Maßnahme abgehakt');
  // von Hand zurückgenommen: dasselbe alte Ereignis hakt nicht wieder ab
  await ins.tap(`$[...document.querySelectorAll('.runChecks .chk')][6]`); await sleep(1500);
  ok(!(await I(`!!I.scen.run.st.checks['p1#6']`)), 'zurückgenommen bleibt offen (altes Ereignis zählt nicht erneut)');
  await tapText('.runHead .chip', 'Ende'); await sleep(300);
  await tapText('#modal .mbtn', 'Übung abschließen'); await sleep(400);
  await tapText('#modal .mbtn', 'Abschließen'); await sleep(1500);
  await ins.tap(`$[...document.querySelectorAll('#modal .startChoice')].find(b => b.textContent.includes('Frei steuern'))`); await sleep(400);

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
      const lt = document.querySelector('.libTools .lt');
      if (lt && lt.scrollWidth > lt.clientWidth + 1) out.push('abgeschnitten: ' + lt.textContent.trim().slice(0, 30));
      return [...new Set(out)].slice(0, 6);`);
    ok(!bad.length, `${w}x${h} Bibliothek: ${bad.join(' | ')}`);
    await ins.shot(`sc_lib_${w}x${h}.png`);
  }
  console.log(`Szenario-E2E: ${passes} ok, ${fails} fehlgeschlagen`);
  if (fails) throw new Error(`${fails} Prüfungen fehlgeschlagen`);
};
