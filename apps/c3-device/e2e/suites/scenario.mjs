// E2E Szenariotraining (iPad quer, Touch)
let fails = 0, passes = 0;
const ok = (c, msg) => { if (c) passes++; else { fails++; console.log('  ✗', msg); } };
export default async ({ page, sleep }) => {
  const dev = await page('/', { w: 1180, h: 820 });
  const ins = await page('/instructor.html', { w: 1180, h: 820, touch: true });
  await ins.eval(`localStorage.clear(); location.reload()`); await sleep(1500);
  const D = (expr) => dev.eval(`const d = __sim.device; return ${expr};`);
  const I = (expr) => ins.eval(`const I = __instr; return ${expr};`);
  const key = async (c, hold = 120) => { await dev.eval(`__sim.feed({kind:'down',control:'${c}',t:performance.now(),source:'mouse'})`); await sleep(hold); await dev.eval(`__sim.feed({kind:'up',control:'${c}',t:performance.now(),source:'mouse'})`); };
  const tapText = (sel, text) => ins.tap(`$[...document.querySelectorAll(${JSON.stringify(sel)})].find(e => e.textContent.trim().startsWith(${JSON.stringify(text)}) && e.offsetParent)`);
  const has = (sel, text) => ins.eval(`return [...document.querySelectorAll(${JSON.stringify(sel)})].some(e => e.textContent.includes(${JSON.stringify(text)}) && e.offsetParent)`);
  await key('POWER', 150);
  await sleep(7000);

  console.log('1) Bibliothek');
  await ins.tap('#scenBtn'); await sleep(300);
  ok(await ins.eval(`return !document.querySelector('#modal').hidden`), 'Bibliothek offen');
  ok(await ins.eval(`return document.querySelectorAll('.scCard').length`) >= 6, 'mitgelieferte Szenarien');
  await ins.shot('sc_lib.png');
  await ins.tap(`$[...document.querySelectorAll('.scCard')].find(c => c.querySelector('b').textContent.startsWith('Kammerflimmern nach')).querySelector('.mbtn.primary')`); await sleep(300);
  console.log('1b) Vorbereitung: Briefing, Einsatzmeldung (Gerät bleibt unverändert)');
  ok(await ins.eval(`return !document.querySelector('#modal').hidden && !!document.querySelector('#modal .box.prepBox')`), 'großes Fenster: Vorbereitung');
  ok(await I(`I.scen.stage()`) === 'prep', 'Szenario vorbereitet');
  ok(await ins.eval(`return document.querySelectorAll('.rtabs > button').length === 5 && ![...document.querySelectorAll('.rtabs > button')].some(b => b.textContent.includes('Ablauf'))`), 'kein Reiter „Ablauf“ rechts');
  ok(await has('.scSteps li.on', 'Briefing'), 'Schritt 1: Briefing');
  ok(await has('.brief .role', 'RTW-Team'), 'Briefing: Rolle');
  ok(await has('.brief section', 'Closed Loop'), 'Briefing: Teamregeln');
  ok(await D(`d.physio.state.hr`) === 72 && await D(`d.physio.state.rhythm`) === 'SR', 'Gerät vor dem Start unverändert');
  ok(await has('.instrInfo .flow li', 'Kollaps: Kammerflimmern'), 'Ablauf für den Instruktor');
  await tapText('.runBtns .mbtn', 'Teilnehmern zeigen'); await sleep(300);
  ok(await ins.eval(`return !document.querySelector('.present').hidden && !!document.querySelector('.present .brief.big')`), 'Briefing im Vollbild');
  await ins.shot('sc_brief.png');
  await tapText('.present .mbtn', 'Weiter: Einsatzmeldung'); await sleep(300);
  ok(await has('.present .alarm.big .kw', 'Brustschmerz, kaltschweißig'), 'Alarmkarte im Vollbild');
  await ins.shot('sc_alarm.png');
  await ins.s('Input.dispatchKeyEvent', { type: 'keyDown', key: 'Escape', code: 'Escape', windowsVirtualKeyCode: 27 }); await ins.s('Input.dispatchKeyEvent', { type: 'keyUp', key: 'Escape', code: 'Escape' }); await sleep(200);
  ok(await ins.eval(`return document.querySelector('.present').hidden && !document.querySelector('#modal').hidden`), 'Escape schließt nur das Vollbild');
  ok(await has('.scSteps li.on', 'Einsatzmeldung'), 'Schritt 2: Einsatzmeldung');
  ok(await has('.alarm dd', 'Lindenweg 4') && await has('.alarm dd', 'männlich, 58 Jahre') && await has('.alarm dd', 'RTW, NEF'), 'Alarmkarte: Ort, Patient, Kräfte');
  await ins.eval(`location.reload()`); await sleep(2500);
  ok(await I(`I.scen.stage()`) === 'prep' && (await ins.eval(`return document.querySelector('#scenBtn').textContent`)).includes('Briefing'), 'Vorbereitung übersteht Neuladen (Fußleiste)');
  await ins.tap('#scenBtn'); await sleep(400);
  ok(await has('#modal .scSteps li.on', 'Einsatzmeldung'), 'Fußleiste öffnet die Vorbereitung wieder');
  await ins.shot('sc_preview.png');
  await tapText('.startBtn', 'Szenario starten'); await sleep(1500);

  console.log('2) Start');
  ok(await ins.eval(`return document.querySelector('#modal').hidden`), 'Dialog zu');
  ok(await D(`d.physio.state.rhythm`) === 'SR' && await D(`d.physio.state.hr`) === 94 && await D(`d.physio.state.stElevationMv`) === 0.25, 'Phase 1 am Gerät');
  ok(await D(`d.monitor.sensors.ecg4`) === false && await D(`d.monitor.sensors.spo2`) === false, 'Sensoren abgenommen');
  ok(await I(`I.scen.run?.phase.id`) === 'p1', 'Phase 1');
  ok(await ins.eval(`return document.querySelector('#scenBtn').textContent`).then((t) => t.includes('Phase 1/6')), 'Fußleiste zeigt Phase');
  ok(await I(`I.clock.running`), 'Szenariouhr läuft');
  ok(await ins.eval(`return !!document.querySelector('#quick .runBox').offsetParent && !document.querySelector('.quickBtns').offsetParent`), 'Ablauf links statt Schnellwahl');
  await ins.tap('.runHead .infoChip'); await sleep(300);
  ok(await has('#modal .infoBtns', 'Einsatzmeldung') && await has('#modal .infoBtns', 'Briefing'), 'Infos: Briefing und Einsatzmeldung jederzeit');
  await tapText('#modal .mbtn', 'Schließen'); await sleep(200);
  const pc = await ins.eval(`return [...document.querySelectorAll('#left .phaseCards .card')].filter(c => c.offsetParent).map(c => c.className)`);
  ok(pc.length === 6 && pc[0].includes('active'), `links: Phasen statt Vorlagen (${pc.length})`);
  ok(await ins.eval(`return !document.querySelector('#left .cards:not(.phaseCards)').offsetParent`), 'Vorlagen ausgeblendet');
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

  console.log('3) Kollaps (Weiter)');
  await tapText('.nextBtn', 'Kollaps auslösen'); await sleep(1500);
  ok(await D(`d.physio.state.rhythm`) === 'VF' && !(await D(`d.physio.state.pulse`)), 'VF am Gerät');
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
  await ins.tap(`$[...document.querySelectorAll('#left .phaseCards .card')][5]`); await sleep(300);
  await tapText('#modal .mbtn', 'Springen'); await sleep(1500);
  ok(await D(`d.physio.state.rhythm`) === 'ST' && await D(`d.physio.state.pulse`) && await D(`d.physio.state.sys`) === 96, 'ROSC am Gerät (sofort)');
  ok(await D(`d.physio.state.stElevationMv`) === 0.25, 'ST-Hebung bleibt');
  await ins.shot('sc_run6.png');
  // Neuladen mitten im Ablauf
  await ins.eval(`location.reload()`); await sleep(2500);
  ok(await I(`I.scen.run?.phase.id`) === 'p6', 'Ablauf übersteht Neuladen');
  await tapText('.nextBtn', 'Szenario beenden'); await sleep(800);
  ok(await I(`I.scen.run.ended`), 'beendet');
  ok(await has('.runEnd .score', 'erwartete Maßnahmen'), 'Auswertung');
  ok((await ins.eval(`return document.querySelector('.summary').textContent`)).includes('Phase 6: ROSC'), 'Zusammenfassung');
  await ins.eval(`window.__dl = []; HTMLAnchorElement.prototype.click = function () { window.__dl.push(this.download); };`);
  await tapText('.runBtns .mbtn', 'Protokoll (PDF)'); await sleep(500);
  ok((await ins.eval(`return window.__dl`)).some((n) => /^uebungsprotokoll-.*\.pdf$/.test(n)), 'PDF');
  await ins.shot('sc_end.png');
  ok(await has('.scSteps li.on', 'Auswertung'), 'Schritt 4: Auswertung');
  ok(await ins.eval(`return !document.querySelector('#left .phaseCards').offsetParent && !!document.querySelector('#left .cards:not(.phaseCards)').offsetParent`), 'links wieder Vorlagen');
  await tapText('.runBtns .mbtn', 'Ablauf schließen'); await sleep(300);
  await tapText('#modal .mbtn', 'Schließen'); await sleep(400);
  ok(await ins.eval(`return !document.querySelector('#quick .runBox').offsetParent && !!document.querySelector('.quickBtns').offsetParent`), 'danach links wieder Schnellwahl');

  console.log('5) Editor');
  await ins.tap('#scenBtn'); await sleep(300);
  await tapText('#modal .chip', '＋ Neues Szenario'); await sleep(300);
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
  ok(await has('.scCard b', 'Testszenario Hypoxie'), 'gespeichert in Bibliothek');
  await ins.eval(`location.reload()`); await sleep(2000);
  await ins.tap('#scenBtn'); await sleep(300);
  ok(await has('.scCard b', 'Testszenario Hypoxie'), 'nach Neuladen vorhanden');
  // Export
  await ins.eval(`window.__dl = []; HTMLAnchorElement.prototype.click = function () { window.__dl.push(this.download); };`);
  await ins.tap(`$[...document.querySelectorAll('.scCard')].find(c => c.querySelector('b').textContent === 'Testszenario Hypoxie').querySelectorAll('.mbtn')[2]`); await sleep(300);
  ok((await ins.eval(`return window.__dl`)).includes('szenario-Testszenario_Hypoxie.json'), `Export ${await ins.eval('return window.__dl')}`);
  // Löschen
  await ins.tap(`$[...document.querySelectorAll('.scCard')].find(c => c.querySelector('b').textContent === 'Testszenario Hypoxie').querySelector('.mbtn.danger')`); await sleep(200);
  await tapText('#modal .mbtn', 'Löschen'); await sleep(400);
  ok(!(await has('.scCard b', 'Testszenario Hypoxie')), 'gelöscht');

  console.log('6) Layouts');
  for (const [w, h] of [[1180, 740], [820, 1180], [390, 844]]) {
    await ins.resize(w, h); await sleep(600);
    const bad = await ins.eval(`
      const out = [];
      for (const el of document.querySelectorAll('#modal button, #modal input, #modal select')) {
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
