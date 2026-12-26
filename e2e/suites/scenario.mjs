// E2E Szenariotraining (iPad quer, Touch): Liste, Vorbereitung, Ablauf mit Gerät, Gaben und ihre Wirkung, Schock, Sprung, Ende,
// Erkennung am Monitor, Editor
let fails = 0, passes = 0;
const ok = (c, msg) => { if (c) passes++; else { fails++; console.log('  ✗', msg); } };
export default async ({ page, sleep }) => {
  const dev = await page('/monitor', { w: 1180, h: 820 });
  const ins = await page('/instructor.html', { w: 1180, h: 820, touch: true });
  await ins.eval(`localStorage.clear(); location.reload()`); await sleep(1500);
  const D = (expr) => dev.eval(`const d = __sim.device; return ${expr};`);
  const I = (expr) => ins.eval(`const I = __instr; return ${expr};`);
  const key = async (c, hold = 120) => { await dev.eval(`__sim.feed({kind:'down',control:'${c}',t:performance.now(),source:'mouse'})`); await sleep(hold); await dev.eval(`__sim.feed({kind:'up',control:'${c}',t:performance.now(),source:'mouse'})`); };
  const has = (sel, text) => ins.eval(`return [...document.querySelectorAll(${JSON.stringify(sel)})].some(e => e.textContent.includes(${JSON.stringify(text)}) && e.offsetParent)`);
  const txt = (sel) => ins.eval(`return [...document.querySelectorAll(${JSON.stringify(sel)})].filter(e => e.offsetParent).map(e => e.textContent).join(' | ')`);
  // device and instructor exchange messages: wait for the result, not a fixed time (slow under load)
  const until = async (f) => { for (let i = 0; i < 40 && !(await f()); i++) await sleep(200); };
  const done = (k) => I(`I.scen.run.st.checks['${k}'] ?? null`);
  const sensor = async (label) => { await ins.drawer('Sensoren anlegen'); await ins.eval(`[...document.querySelectorAll('#sheet .sw')].find(l => l.textContent.trim().startsWith(${JSON.stringify(label)})).querySelector('input').click()`); await sleep(1200); await ins.closeDrawer(); };
  await key('POWER', 150);
  await sleep(7000);

  console.log('1) Liste');
  ok(await ins.mode() === 'lib' && await ins.eval(`return document.querySelector('#modal').hidden && document.querySelector('#sheet').hidden`), 'Start: Liste, kein Fenster davor');
  const rows = () => ins.eval(`return [...document.querySelectorAll('.libRow')].map(r => r.querySelector('b').textContent)`);
  const pick = async (i, v) => { await ins.eval(`const s = document.querySelectorAll('.filter select')[${i}]; s.value = ${JSON.stringify(v)}; s.dispatchEvent(new Event('change'))`); await sleep(200); };
  const search = async (v) => { await ins.eval(`const s = document.querySelector('#libSearch'); s.value = ${JSON.stringify(v)}; s.dispatchEvent(new Event('input'))`); await sleep(200); };
  const nAll = (await rows()).length;
  ok(nAll >= 60, `${nAll} Szenarien`);
  const cats = await ins.eval(`return [...document.querySelectorAll('.filter select')[0].options].map(o => o.textContent)`);
  ok(cats[0] === 'Alle Fachgebiete' && cats[1] === 'Internistisch' && cats.includes('Pädiatrisch') && cats.includes('Geriatrisch') && !cats.includes('Zuletzt geübt'), `Fachgebiete geordnet, noch nichts geübt (${cats.join(' | ')})`);
  ok(await ins.eval(`return [...document.querySelectorAll('.lib .key')].find(b => b.textContent === 'Vorbereiten').disabled`), 'nichts gewählt: Vorbereiten gesperrt');
  await pick(0, 'Pädiatrisch');
  let r = await rows();
  ok(r.length === 12 && r.includes('Bellender Husten in der Nacht') && !r.some((x) => /^[A-ZÄ]{3}-\d/.test(x)), `Pädiatrisch: ${r.length}, Titel ohne Kennung`);
  await pick(0, ''); await pick(1, 'leicht');
  r = await rows();
  ok(r.length >= 6 && r.some((x) => x.startsWith('Apfelbaum')) && await ins.eval(`return [...document.querySelectorAll('.libRow small')].every(e => e.textContent.includes('leicht'))`), `leicht: ${r.length}`);
  await pick(1, ''); ok((await rows()).length === nAll, 'Schwierigkeit: alle');
  await search('wespe'); r = await rows();
  ok(r.length === 1 && r[0] === 'Wespenstich beim Kaffee', `Suche „wespe“: ${r.join()}`);
  await search('A1'); r = await rows();
  ok(r.length >= 5 && r.includes('Wehen schneller als erwartet') && r.some((x) => x.startsWith('Kammerflimmern')), `Suche nach dem Einsatzcode A1: ${r.length}`);
  await search('gibtesnicht'); ok(!(await rows()).length && await has('.libRows', 'Kein Szenario passt'), 'nichts gefunden: Hinweis');
  await search(''); ok((await rows()).length === nAll, 'Suche leer: alle');
  await ins.press('.libRow', 'Kammerflimmern nach');
  ok(await has('.lib .side h2', 'Kammerflimmern nach') && await has('.lib .side', 'Lernziele'), 'Antippen zeigt Fall und Lernziele daneben');
  await ins.shot('sc_lib.png');

  console.log('1a) Freie Übung: Gabe wirkt auf die Vitalwerte');
  {
    await ins.startFree();
    const sys0 = await D(`d.physio.state.sys`), hr0 = await D(`d.physio.state.hr`);
    await ins.dose('Adrenalin 1 mg'); await sleep(1200);
    ok(await I(`I.store.list('instr').some(e => e.text.startsWith('Wirkung Adrenalin'))`), 'Adrenalin-Wirkung im Journal');
    await sleep(45000);
    const sys1 = await D(`d.physio.state.sys`), hr1 = await D(`d.physio.state.hr`);
    ok(sys1 > sys0 + 15 && hr1 > hr0 + 3, `Adrenalin wirkt (sys ${sys0} → ${sys1}, HF ${hr0} → ${hr1})`);
    await ins.finishExercise('Szenariotraining');
    ok(await D(`d.physio.state.hr`) === 72 && await D(`d.physio.state.rhythm`) === 'SR', 'Abschließen setzt die Wirkung zurück');
  }

  console.log('1b) Vorbereitung: Einsatzmeldung, Team, Zeigen, Start (Gerät bleibt unverändert)');
  await ins.prepare('Kammerflimmern nach');
  ok(await ins.mode() === 'prep' && (await txt('#head .name b')).startsWith('Kammerflimmern nach'), 'Vorbereitung mit Namen im Kopf');
  ok(await has('.prep .dispatch dd', 'Lindenweg 4') && await has('.prep .dispatch dd', 'männlich, 58 Jahre') && await has('.prep .dispatch dd', 'RTW, NEF'), 'Alarmkarte: Ort, Patient, Kräfte');
  ok(await ins.eval(`return document.querySelectorAll('.prep .flow > li').length`) === 7, 'Verlauf mit 7 Phasen');
  const team = async (v) => { await ins.eval(`document.querySelector('.prep .seg button[data-v="${v}"]').click()`); await sleep(200); return txt('.prep .work > .q'); };
  ok(await ins.eval(`return [...document.querySelectorAll('.prep .seg button')].map(b => b.textContent).join()`) === 'RS,NFS,NKA,NKV' && await ins.eval(`return document.querySelector('.prep .seg [aria-pressed=true]').textContent`) === 'RS', 'nichts vorbelegt: RS');
  ok((await txt('.prep .work > .q')).startsWith('5 Maßnahmen'), `RS: 5 Maßnahmen nicht erwartet (${await txt('.prep .work > .q')})`);
  ok((await team('NKV')).startsWith('Alle Maßnahmen'), 'NKV: alle Maßnahmen');
  ok((await team('NKA')).startsWith('4 Maßnahmen'), 'NKA: 4 i.v.-Maßnahmen nicht erwartet');
  ok((await team('NFS')).startsWith('4 Maßnahmen'), 'NFS: ASS erwartet, i.v. nicht');
  ok((await team('')).startsWith('5 Maßnahmen'), 'zurück auf RS');
  for (const [k, t] of [['Figurant', 'Nur für die darstellende Person'], ['Plenum', 'Beobachten Sie das Team'], ['Einsatzmeldung', 'Brustschmerz, kaltschweißig']]) {
    await ins.press('.briefs .key', k); await ins.shot(`sc_brief_${k}.png`);
    ok(await has('#sheet .shBody', t) && await ins.eval(`return document.querySelector('.shBox').classList.contains('wide')`), `${k}: groß zum Herzeigen`);
    ok(k === 'Figurant' || !(await has('#sheet .shBody', 'Nur für Sie')), `${k}: nichts, was nur für den Instruktor ist`);
    await ins.closeDrawer();
  }
  ok((await txt('.briefs .key b')) === '✓ Figurant | ✓ Plenum | ✓ Einsatzmeldung', 'Gezeigtes ist markiert');
  ok(await D(`d.physio.state.hr`) === 72 && await D(`d.physio.state.rhythm`) === 'SR', 'Gerät vor dem Start unverändert');
  await ins.eval(`location.reload()`); await sleep(2500);
  ok(await ins.mode() === 'lib', 'Neustart des Instruktors: Liste, keine Vorbereitung');
  await ins.prepare('Kammerflimmern nach');
  ok(!(await txt('.briefs .key b')).includes('✓'), 'neue Vorbereitung: nichts gezeigt');
  await ins.press('#head .hd', 'Zurück');
  ok(await ins.mode() === 'lib' && await ins.eval(`return document.querySelector('.libRow[aria-pressed=true] b').textContent.startsWith('Kammerflimmern nach')`), 'Zurück zur Liste, Szenario bleibt gewählt');
  await ins.press('.lib .key', 'Vorbereiten'); await ins.press('#startScenario', '', 1500); // nobody chosen: RS

  console.log('2) Start');
  ok(await ins.mode() === 'run' && await I(`I.scen.run.phase.id`) === 'p1', 'Phase 1 läuft');
  ok(await D(`d.physio.state.rhythm`) === 'SR' && await D(`d.physio.state.hr`) === 94 && await D(`d.physio.state.stElevationMv`) === 0.25, 'Phase 1 am Monitor');
  ok(await D(`d.monitor.sensors.ecg4`) === false && await D(`d.monitor.sensors.spo2`) === false, 'Sensoren abgenommen');
  ok(await I(`I.clock.running`) && /^0:0\d$/.test(await txt('#head .clock')), 'Übungsuhr läuft ab 0:00');
  ok(await ins.eval(`return document.querySelectorAll('.prog i').length === 7 && document.querySelector('.prog i').className === 'c'`), 'Kopf: 1 von 7 Phasen');
  const own = await ins.eval(`return [...document.querySelectorAll('.list .chk')].map(b => b.dataset.k + ' ' + b.querySelector('span').textContent)`);
  ok(own.length >= 2 && !own.some((t) => t.includes('ASS 250')), `RS-Team: ASS (NFS) wird nicht erwartet (${own.join(' | ')})`);
  ok(await has('.lines .line', 'Vom Monitor erkannt: 0 von'), 'was der Monitor erkennt, steht in einer Zeile');
  // team connects the ECG → recognised without a tap
  await sensor('EKG-Kabel 4-polig');
  await until(async () => (await done('p1#1'))?.auto);
  ok((await done('p1#1'))?.auto && await has('.lines .line', 'Vom Monitor erkannt: 1 von'), 'EKG automatisch erkannt und gezählt');
  await ins.press('.lines .line', 'Vom Monitor');
  ok(/Erkannt: .+ Offen: .+/.test(await txt('.lines .line small')), `Antippen nennt Erkanntes und Offenes (${await txt('.lines .line small')})`);
  await ins.press('.lines .line', 'Vom Monitor');
  // by hand, and taken back
  await ins.tap('.list .chk'); await sleep(200);
  const k0 = own[0].split(' ')[0];
  ok((await done(k0)) && !(await done(k0)).auto && await ins.eval(`const b = document.querySelector('.list .chk'); return b.getAttribute('aria-pressed') === 'true' && /^\\d+:\\d\\d$/.test(b.querySelector('time').textContent)`), 'von Hand abgehakt, mit Zeit');
  await ins.tap('.list .chk'); await sleep(200);
  ok(!(await done(k0)), 'nochmals antippen nimmt zurück'); await ins.tap('.list .chk'); await sleep(200);
  // time automatic: shows what is left, can be held
  const way = () => txt('.ways .go small');
  ok((await way()).startsWith('von selbst in 4:'), `Weg nennt die Restzeit (${await way()})`);
  ok(await ins.eval(`const g = document.querySelectorAll('.ways .go'); return g.length === 1 && g[0].dataset.to === 'p2'`), 'mehrere Wege zur selben Phase: eine Taste');
  await ins.drawer('Phase wählen', 'Zeitautomatik anhalten'); await sleep(500);
  const s1 = await I(`I.scen.run.obsHeld ?? null`), h1 = await way(); await sleep(1500);
  ok(h1 === 'Automatik angehalten' && await ins.eval(`return document.querySelector('.strip').dataset.show`) !== '', `angehalten (${h1}, ${s1})`);
  await ins.drawer('Phase wählen', 'Zeitautomatik fortsetzen'); await sleep(600);
  ok((await way()).startsWith('von selbst in 4:'), `läuft weiter (${await way()})`);
  await ins.shot('sc_run1.png');

  console.log('2b) Werte im Ablauf frei ändern');
  await ins.press('.pat'); await ins.press('#sheet .seg button', 'Werte');
  const hr0 = await I(`I.draft.val('hr')`);
  await ins.tap('#sheet .v[data-key=hr] button:nth-of-type(2)'); await sleep(200);
  ok(await I(`I.draft.val('hr')`) === hr0 + 5 && await I(`I.draft.count()`) === 1 && await D(`d.physio.state.hr`) === hr0, `HF +5 als Entwurf (${hr0} → ${await I(`I.draft.val('hr')`)})`);
  await ins.press('#sheet .key', 'Verwerfen');
  ok(await I(`I.draft.count()`) === 0, 'Entwurf verworfen');
  await ins.closeDrawer();
  ok(await ins.eval(`return document.querySelector('.side').classList.contains('noHlw')`), 'Patient mit Kreislauf: HLW-Taste nicht zu sehen');

  console.log('2c) Medikamentenwirkung');
  const hrA = await D(`d.physio.state.hr`), sysA = await D(`d.physio.state.sys`);
  await ins.dose('Adrenalin 1 mg'); await sleep(1200);
  ok(await I(`I.store.list('instr').some(e => e.text.startsWith('Wirkung Adrenalin: Bolus bei erhaltenem Kreislauf'))`), 'Wirkung im Journal');
  ok(await D(`d.physio.state.hr`) === hrA, 'noch nicht sofort (Kreislaufzeit)');
  await sleep(40000);
  const hrB = await D(`d.physio.state.hr`), sysB = await D(`d.physio.state.sys`);
  ok(hrB > hrA + 12 && sysB > sysA + 18, `nach ~40 s Anstieg zur Spitze (HF ${hrA} → ${hrB}, sys ${sysA} → ${sysB})`);

  console.log('3) Kollaps, HLW, Schock');
  await ins.press('.ways .go', 'Kollaps', 1500);
  ok(await I(`I.scen.run.phase.id`) === 'p2' && await D(`d.physio.state.rhythm`) === 'VF' && !(await D(`d.physio.state.pulse`)), 'VF am Monitor');
  ok(await ins.eval(`return document.querySelector('.strip').dataset.show`) === 'undo', 'Leiste: Rückgängig nach dem Wechsel');
  await ins.press('.strip .pill', 'Rückgängig', 1500);
  ok(await I(`I.scen.run.phase.id`) === 'p1' && await D(`d.physio.state.rhythm`) === 'ST' && await D(`d.physio.state.pulse`), `Rückgängig: wieder Phase 1 mit Kreislauf, Adrenalin wirkt weiter (${await D(`d.physio.state.rhythm`)} ${await D(`d.physio.state.hr`)}, zuvor ${hrB})`);
  await ins.press('.ways .go', 'Kollaps', 1500);
  ok(await ins.eval(`const g = [...document.querySelectorAll('.ways .go')]; return g.length === 1 && g[0].dataset.to === 'p3' && g[0].querySelector('small').textContent.includes('Schock')`), `nur der reguläre Weg, wartet auf den Schock (${await txt('.ways .go')})`);
  await ins.press('.pat');
  ok((await txt('#sheet .shBody')).includes('ROSC') && (await txt('#sheet .shBody')).includes('Asystolie'), 'Leichter: ROSC, Schwerer: Asystolie');
  await ins.closeDrawer();
  ok(await D(`d.shockOutcome && d.shockOutcome.rhythm`) === 'VF' && await I(`I.store.list('instr').some(e => e.text.startsWith('Szenario: Phase 2'))`), 'Schockreaktion gesetzt, Phasenwechsel im Journal');
  ok(await has('.old', 'Noch offen aus früheren Phasen') || await has('.lines .line', 'Früher offen'), 'Offenes aus Phase 1 bleibt erreichbar');
  await ins.tap('.hlw'); await until(async () => (await done('p2#1')) && await D(`d.physio.state.cpr`));
  ok(await D(`d.physio.state.cpr`) && await D(`d.physio.state.rr`) === 10, 'HLW mit Beatmung');
  ok(!!(await done('p2#1')), 'HLW erkannt');
  await sensor('Pads am Patienten');
  await ins.tap('.hlw'); await sleep(1000); // pause for the analysis
  ok(await D(`d.physio.state.cpr`) === false && await D(`d.physio.state.rhythm`) === 'VF', 'HLW pausiert, weiter VF');
  await key('AED'); await sleep(800); await key('ANALYSE'); await sleep(13000);
  ok(await D(`d.s.defi.phase`) === 'ready', `geladen: ${await D('d.s.defi.phase')}`);
  await key('SHOCK', 400); await until(async () => await I(`I.scen.run.phase.id`) === 'p3'); await sleep(500);
  ok(await D(`d.s.defi.shocks`) === 1 && await I(`I.scen.run.phase.id`) === 'p3', 'Schock → Phase 3');
  ok(await D(`d.physio.state.rhythm`) === 'VF' && (await done('p2#3'))?.auto, 'weiter VF, Schock erkannt');

  console.log('4) Sprung, Ende, Protokoll');
  const p6 = await I(`I.scen.run.sc.phases.find(p => p.id === 'p6').name`);
  await ins.drawer('Phase wählen', p6); await sleep(1300);
  ok(await D(`d.physio.state.rhythm`) === 'ST' && await D(`d.physio.state.pulse`) && await D(`d.physio.state.sys`) === 96 && await D(`d.physio.state.stElevationMv`) === 0.25, 'ROSC am Monitor (sofort), ST-Hebung bleibt');
  ok(await I(`I.scen.run.phase.id`) === 'p6' && await ins.eval(`return [...document.querySelectorAll('.prog i')].map(i => i.className || '-').join('')`) === 'ddd--c-', 'Fortschritt: 1–3 gespielt, 6 aktuell, 4–5 übersprungen');
  await ins.shot('sc_run6.png');
  await ins.press('#markerBtn'); // a mark still without a meaning
  await ins.drawer('Szenario beenden'); await sleep(500);
  ok(await I(`I.scen.run.ended`) && await ins.mode() === 'check', 'beendet: Abgleich');
  await ins.press('.checkBody .pill', 'Ansprechen');
  ok(await I(`I.store.list().find(e => e.type === 'marker' && e.mark?.tone === 'neg') != null`), 'Marke im Abgleich eingeordnet');
  await ins.press('.foot .merk', 'Zurück'); await ins.press('#modal .mbtn', 'Fortsetzen', 800);
  ok(await ins.mode() === 'run' && await I(`I.scen.run.phase.id`) === 'p6' && await I(`I.clock.running`), 'Zurück: Szenario läuft in Phase 6 weiter');
  await ins.drawer('Szenario beenden'); await ins.press('.foot .go', 'Zur Nachbesprechung');
  await ins.eval(`window.__dl = []; HTMLAnchorElement.prototype.click = function () { window.__dl.push(this.download); };`);
  await ins.drawer('Protokoll (PDF)'); await sleep(500);
  ok((await ins.eval(`return window.__dl`)).some((n) => /^uebungsprotokoll-.*\.pdf$/.test(n)), 'PDF');
  await ins.closeDrawer(); await ins.finishExercise('Szenariotraining');
  ok(await I(`I.scen.stage()`) === 'none' && await D(`d.physio.state.rhythm`) === 'SR' && await D(`d.physio.state.hr`) === 72, 'Abschließen: Gerät im Ausgangszustand');

  console.log('4b) Freie Übung nach einem Szenario: nichts von vorher');
  await ins.startCase('Asystolie'); await ins.finishExercise();
  ok(await ins.mode() === 'free' && await D(`d.physio.state.hr`) === 72 && await D(`d.monitor.sensors.ecg4`) === true, 'Gerät im Ausgangszustand, Sensoren angelegt');
  ok(await I(`I.clock.elapsed(I.tNow())`) < 2500 && await I(`I.clock.running`) && await I(`I.active`) === 'Ausgangszustand' && await I(`I.draft.count()`) === 0, 'Uhr neu, Instruktor wie beim ersten Start');
  await ins.finishExercise('Szenariotraining');

  console.log('4c) Monitor und Marken → Maßnahmen (Team NKV)');
  await ins.startCase('Asystolie', 'NKV');
  ok(await I(`I.scen.run.team.join()`) === 'NFS,NKA,NKV', 'NKV-Team');
  await ins.tap('.hlw'); await until(() => done('p1#0'));
  ok((await done('p1#0'))?.auto, 'HLW → Maßnahme erledigt');
  for (const m of ['i.v.-Zugang', 'Supraglottischer Atemweg']) await ins.note(m);
  await sleep(800);
  ok((await done('p1#5'))?.auto, 'Marke „i.v.-Zugang“ → Venenzugang abgehakt');
  ok((await done('p1#4'))?.auto, 'Marke „Supraglottischer Atemweg“ → Atemweg-Maßnahme abgehakt');
  ok(!(await done('p1#6')), 'Adrenalin noch offen');
  // ticking a drug = given: it acts like „Gabe“, and taking it back stops the effect
  const n0 = await I(`I.store.list('instr').filter(e => e.text.startsWith('Wirkung Adrenalin')).length`);
  await ins.eval(`document.querySelector('.chk[data-k="p1#6"]').click()`); await sleep(1200);
  ok(!!(await done('p1#6')) && await I(`I.store.list('instr').filter(e => e.text.startsWith('Wirkung Adrenalin')).length`) > n0, 'Abhaken einer Gabe lässt sie wirken');
  await ins.press('.strip .pill', 'Rückgängig'); await sleep(300);
  ok(!(await done('p1#6')), 'mit „Rückgängig“ zurückgenommen');
  // event key at the monitor: hold → list → adrenaline → confirm
  await key('EVENT', 3500); await sleep(300); // held 3 s (GAN S. 37–38)
  ok(await D(`d.s.overlay?.k`) === 'eventList', 'Ereignisliste am Monitor offen');
  await dev.eval(`__sim.feed({kind:'rotate',delta:1,t:performance.now(),source:'mouse'})`); await sleep(200);
  await key('ENC'); await until(() => done('p1#6'));
  ok((await done('p1#6'))?.auto, 'Ereignis „Adrenalin“ am Monitor → Maßnahme abgehakt');
  await sensor('Pads am Patienten');
  await ins.tap('.hlw'); await sleep(800);
  await key('AED'); await sleep(800); await key('ANALYSE'); await until(() => done('p1#1'));
  ok((await done('p1#1'))?.auto, 'Analyse am Monitor → Maßnahme erledigt');
  // taken back by hand: the same old event does not tick it again
  await ins.eval(`document.querySelector('.chk[data-k="p1#6"]').click()`); await sleep(1500);
  ok(!(await done('p1#6')), 'zurückgenommen bleibt offen (altes Ereignis zählt nicht erneut)');
  await ins.finishExercise('Szenariotraining');

  console.log('5) Eigene Szenarien');
  const cats2 = await ins.eval(`return [...document.querySelectorAll('.filter select')[0].options].map(o => [o.value, o.textContent])`);
  ok(cats2[1][1] === 'Zuletzt geübt', '„Zuletzt geübt“ oben');
  await pick(0, cats2[1][0]); r = await rows();
  ok(r.length === 2 && r[0].startsWith('Asystolie'), `zuletzt gestartetes zuerst (${r.join()})`);
  await pick(0, '');
  const primary = () => ins.eval(`return document.querySelector('#modal .primary').disabled`);
  const stepTo = (t) => ins.press('.edSteps button', t);
  const field = async (label, v) => { await ins.eval(`const f = [...document.querySelectorAll('#modal label, #modal .field')].filter(e => e.offsetParent).find(e => e.textContent.trim().startsWith(${JSON.stringify(label)})), i = f.querySelector('input, textarea, select') ?? f; i.value = ${JSON.stringify(v)}; for (const t of ['input', 'change']) i.dispatchEvent(new Event(t, { bubbles: true }))`); await sleep(200); };
  await ins.press('.filter .key', 'Verwalten'); await ins.press('#sheet .key', 'Neues Szenario');
  ok(await primary(), 'Speichern gesperrt ohne Name');
  await field('Name', 'Testszenario Hypoxie');
  ok(!(await primary()), 'Speichern frei');
  await stepTo('2');
  await ins.eval(`window.__sel = (opt) => { const s = [...document.querySelectorAll('#modal select')].find(e => e.offsetParent && [...e.options].some(o => o.textContent === opt)); s.value = [...s.options].find(o => o.textContent === opt).value; s.dispatchEvent(new Event('change', { bubbles: true })); }`);
  await ins.shot('sc_editor2.png');
  await ins.eval(`__sel('Hypoxie')`); await sleep(200);
  ok((await txt('#modal .edBox, #modal')).includes('82'), 'Vorlage „Hypoxie“ übernommen (SpO₂ 82)');
  await ins.press('#modal button', 'Speichern', 600);
  ok((await rows()).includes('Testszenario Hypoxie'), 'gespeichert in der Liste');
  await ins.eval(`location.reload()`); await sleep(2000);
  await pick(0, 'Eigene Szenarien'); ok((await rows()).join() === 'Testszenario Hypoxie', 'bleibt nach Neustart');
  const manage = async (item) => { await ins.press('.libRow', 'Testszenario Hypoxie'); await ins.press('.filter .key', 'Verwalten'); await ins.press('#sheet .key', item); };
  await manage('„Testszenario Hypoxie“ bearbeiten');
  await field('Stichwort', 'Atemnot'); await ins.press('#modal button', 'Speichern', 600);
  await search('atemnot'); ok((await rows()).includes('Testszenario Hypoxie'), 'Stichwort gespeichert und auffindbar'); await search('');
  await ins.eval(`window.__dl = []; HTMLAnchorElement.prototype.click = function () { window.__dl.push(this.download); };`);
  await manage('Eigene exportieren'); ok((await ins.eval(`return window.__dl`)).includes('szenarien.json'), 'Export'); await ins.closeDrawer();
  await manage('Duplizieren'); ok((await rows()).length === 2, 'Duplizieren');
  await manage('Löschen'); await ins.press('#modal .mbtn', 'Löschen', 400);
  ok(!(await rows()).includes('Testszenario Hypoxie'), 'gelöscht');
  await ins.press('.libRow'); await ins.press('.filter .key', 'Verwalten'); await ins.press('#sheet .key', 'Löschen'); await ins.press('#modal .mbtn', 'Löschen', 400);
  ok((await rows()).length === nAll, 'keine eigenen mehr: wieder die ganze Liste');
  console.log(`Szenario-E2E: ${passes} ok, ${fails} fehlgeschlagen`);
  if (fails) throw new Error(`${fails} Prüfungen fehlgeschlagen`);
};
