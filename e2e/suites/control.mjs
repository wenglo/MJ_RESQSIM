// End-to-End: Instruktor (iPad, Touch) steuert das Gerät über den Relay.
let fails = 0, passes = 0;
const ok = (c, msg) => { if (c) passes++; else { fails++; console.log('  ✗', msg); } };
export default async ({ page, sleep }) => {
  const dev = await page('/monitor', { w: 1180, h: 820 });
  const ins = await page('/instructor.html?start=frei', { w: 1180, h: 820, touch: true });
  await ins.eval(`localStorage.clear(); location.reload()`); await sleep(1500);
  const D = (expr) => dev.eval(`const d = __sim.device; return ${expr};`);
  const I = (expr) => ins.eval(`const I = __instr; return ${expr};`);
  const power = async () => dev.eval(`const t=performance.now(); __sim.feed({kind:'down',control:'POWER',t,source:'mouse'}); __sim.feed({kind:'up',control:'POWER',t:t+150,source:'mouse'});`);
  const sendLbl = () => ins.eval(`return document.querySelector('#send').textContent`);
  const sendDis = () => ins.eval(`return document.querySelector('#send').disabled`);
  const tapText = (sel, text) => ins.tap(`$[...document.querySelectorAll(${JSON.stringify(sel)})].find(e => e.textContent.trim().startsWith(${JSON.stringify(text)}) && e.offsetParent)`);
  await sleep(1500);

  console.log('1) Gerät aus: nichts wird gesendet');
  ok(await D(`d.s.power`) === 'off', 'Gerät aus');
  ok(await I(`I.online()`) === true, 'Instruktor sieht Gerät');
  ok((await sendLbl()).includes('Monitor aus') && await sendDis(), `Senden gesperrt, Text „Monitor aus“: ${await sendLbl()}`);
  await tapText('.steps button', '+'); // HF +1
  await tapText('.steps button', '+');
  ok(await I(`I.draft.count()`) === 1, 'Entwurf HF');
  ok((await sendLbl()).includes('Beim Einschalten senden'), `Senden-Text bei Entwurf: ${await sendLbl()}`);
  await ins.tap('#send');
  ok(await D(`d.physio.state.hr`) === 72, 'kein Senden an ausgeschaltetes Gerät');
  ok(await I(`I.armed`) === true, 'vorgemerkt');
  ok((await sendLbl()).includes('Beim Einschalten ✓'), 'Anzeige vorgemerkt');
  // Schnellwahl bei ausgeschaltetem Gerät: nur Entwurf
  await ins.eval(`__instr.setTab('quick')`); await sleep(250);
  await tapText('.round', 'VF');
  ok(await D(`d.physio.state.rhythm`) === 'SR', 'Schnellwahl sendet nicht an ausgeschaltetes Gerät');
  ok(await I(`I.draft.current().rhythm`) === 'VF', 'Schnellwahl → Entwurf VF');
  ok(await ins.eval(`return document.querySelector('#toast').textContent`) === 'Monitor ist aus – als Entwurf vorgemerkt', 'Hinweis');
  // webMessage bei ausgeschaltetem Gerät gesperrt
  await I(`I.setRTab('web')`); await sleep(300);
  ok(await ins.eval(`return [...document.querySelectorAll('.mbtn')].find(b=>b.textContent==='webMessage senden').disabled`), 'webMessage gesperrt (aus)');
  ok((await ins.eval(`return document.querySelector('.warnText').textContent`)).includes('nicht eingeschaltet'), 'Grund angezeigt');
  // Einschalten → vorgemerkter Entwurf wird gesendet, Uhr startet
  await power();
  await sleep(2500);
  ok(await D(`d.physio.state.rhythm`) === 'VF', `beim Einschalten gesendet: ${await D('d.physio.state.rhythm')}`);
  ok(await I(`I.draft.count()`) === 0, 'Entwurf leer');
  ok(await I(`I.clock.running`) === true, 'Szenariouhr läuft ab Einschalten');
  await sleep(6000);

  console.log('2) Gerät an: Entwurf, Senden mit Übergang, Schnellwahl');
  await I(`I.setTab('quick')`); await sleep(250);
  await ins.tap(`$[...document.querySelectorAll('.qRhythm')].find(c => c.querySelector('b').textContent === 'Sinustachykardie')`);
  ok(await I(`I.draft.d.rhythm`) === 'ST' && await I(`I.draft.d.pulse`) === true, 'Rhythmus-Karte: Sinustachykardie mit Puls als Entwurf');
  ok(await I(`I.draft.count()`) >= 2, 'Entwurf Rhythmus, Frequenz, Puls');
  ok(await D(`d.physio.state.rhythm`) === 'VF', 'noch nicht gesendet');
  ok((await sendLbl()).includes('Senden') && !(await sendDis()) && !(await sendLbl()).includes('Einschalten'), `Senden bereit: ${await sendLbl()}`);
  await ins.tap('#send');
  await sleep(1200);
  ok(await D(`d.physio.state.rhythm`) === 'ST' && (await D(`d.physio.state.pulse`)) === true, 'Sinustachykardie mit Puls am Monitor');
  ok(await I(`I.store.list('instr').some(e => e.text.startsWith('Instruktor: Sinustachykardie'))`), 'Eingriff im Verlauf');
  // Übergangszeit 10 s, SpO2 per Stepper
  await ins.eval(`const r = document.querySelector('.trans input'); r.value = '2'; r.dispatchEvent(new Event('input'));`);
  await ins.eval(`__instr.setTab('vital')`); await sleep(250);
  const sp0 = await I(`I.draft.val('spo2')`);
  for (let i = 0; i < 5; i++) await ins.tap(`$[...document.querySelectorAll('.tile.sp .steps button')][0]`);
  const sp = await I(`I.draft.val('spo2')`);
  ok(sp === sp0 - 5, `SpO₂ − 5: ${sp0} → ${sp}`);
  await ins.tap('#send');
  await sleep(4000);
  const mid = await D(`d.physio.state.spo2`);
  ok(mid < sp0 && mid > sp, `Übergang läuft: ${mid}`);
  ok((await sendLbl()).includes('Übergang'), `Fortschritt: ${await sendLbl()}`);
  await sleep(7000);
  ok(await D(`d.physio.state.spo2`) === sp, 'Übergang am Ziel');
  await ins.eval(`const r = document.querySelector('.trans input'); r.value = '0'; r.dispatchEvent(new Event('input'));`);
  // HLW sofort
  await ins.eval(`__instr.setTab('quick')`); await sleep(250);
  await tapText('.round', 'HLW');
  await sleep(800);
  ok(await D(`d.physio.state.cpr`) === true, 'HLW sofort an');
  await tapText('.round', 'HLW');
  await sleep(800);
  ok(await D(`d.physio.state.cpr`) === false, 'HLW sofort aus');
  await tapText('.round', 'ASY');
  await sleep(800);
  ok(await D(`d.physio.state.rhythm`) === 'ASY', 'Schnellwahl Asystolie sofort');
  // Rhythmus-Auswahl
  await ins.eval(`__instr.setTab('vital')`); await sleep(250);
  await ins.tap('.tile.hf .rhythmBtn');
  ok(await ins.eval(`return !document.querySelector('#modal').hidden`), 'Rhythmus-Dialog offen');
  await ins.tap(`$[...document.querySelectorAll('.rcard')].find(c => c.querySelector('b').textContent.startsWith('AV-Block III'))`);
  ok(await ins.eval(`return document.querySelector('#modal').hidden`), 'Dialog geschlossen');
  ok(await I(`I.draft.val('rhythm')`) === 'AVB3', 'Entwurf AV-Block III°');
  // HF-Regler ziehen: Bereich des Rhythmus begrenzt
  const [cx, cy, w] = await ins.center('.tile.hf .dial');
  const pts = []; for (let a = 135; a <= 400; a += 15) pts.push([cx + Math.cos(a * Math.PI / 180) * w * 0.42, cy + Math.sin(a * Math.PI / 180) * w * 0.42]);
  await ins.drag(pts);
  ok(await I(`I.draft.val('hr')`) === 50, `HF-Regler bei AV-Block III° max. 50: ${await I(`I.draft.val('hr')`)}`);
  ok(await I(`I.draft.val('rhythm')`) === 'AVB3', 'Rhythmus bleibt');
  await ins.tap('#discard');
  ok(await I(`I.draft.count()`) === 0, 'verworfen');

  console.log('3) Rechte Spalte springt nicht (stabile Liste, Scrollposition)');
  await I(`I.setRTab('ev')`); await sleep(400);
  // viele Ereignisse erzeugen: Marker
  for (let i = 0; i < 30; i++) await ins.eval(`document.querySelector('#markerBtn').click(); [...document.querySelectorAll('#modal .mbtn')].find(b => b.textContent === 'Nur Zeitmarke').click()`);
  await sleep(1200);
  await ins.eval(`const b = document.querySelector('#rightBody'); b.scrollTop = 600; window.__anchor = [...document.querySelectorAll('.feed .ev')][12]; window.__anchor.dataset.probe = '1';`);
  const pos0 = await ins.eval(`return [document.querySelector('#rightBody').scrollTop, window.__anchor.getBoundingClientRect().top]`);
  const tops = [];
  for (let i = 0; i < 10; i++) { await sleep(500); tops.push(await ins.eval(`return [document.querySelector('#rightBody').scrollTop, window.__anchor.getBoundingClientRect().top, window.__anchor.isConnected]`)); }
  ok(tops.every((t) => t[2] && Math.abs(t[1] - pos0[1]) < 1), `Eintrag bleibt an seiner Stelle: ${pos0} → ${tops.map((t) => t[1].toFixed(0)).join(',')}`);
  // neues Ereignis oben (Alarm am Gerät) verschiebt die sichtbare Stelle nicht
  await D(`d.physio.set({ spo2: 80 }, performance.now()/1000)`);
  await ins.eval(`document.querySelector('#markerBtn').click(); [...document.querySelectorAll('#modal .mbtn')].find(b => b.textContent === 'Nur Zeitmarke').click()`);
  await sleep(1500);
  const after = await ins.eval(`return [document.querySelector('#rightBody').scrollTop, window.__anchor.getBoundingClientRect().top]`);
  ok(Math.abs(after[1] - pos0[1]) < 2, `nach neuem Eintrag oben: ${pos0[1]} → ${after[1]}`);
  // Monitor-Seite: Alarmliste und Werte springen nicht
  await I(`I.setRTab('mon')`); await sleep(2500);
  const monH = [];
  for (let i = 0; i < 6; i++) { await sleep(500); monH.push(await ins.eval(`return document.querySelector('#rightBody').scrollHeight`)); }
  ok(new Set(monH).size === 1, `Monitor-Seite Höhe stabil: ${monH}`);
  ok(await ins.eval(`const c = document.querySelector('.mon .screen canvas'); return Number(c.dataset.frame) > 0 && c.style.visibility === 'visible'`), 'Live-Bild des Monitors');

  console.log('4) Sensoren, Gerät, Telemetrie, webMessage');
  await I(`I.setRTab('sen')`); await sleep(300);
  const swTap = async (label) => ins.tap(`$[...document.querySelectorAll('.sw')].find(l => l.textContent.trim() === ${JSON.stringify(label)}).querySelector('input')`);
  await swTap('SpO₂-Sensor'); await sleep(900);
  ok(await D(`d.monitor.sensors.spo2`) === false, 'SpO₂-Sensor entfernt');
  await swTap('SpO₂-Sensor'); await sleep(900);
  ok(await D(`d.monitor.sensors.spo2`) === true, 'SpO₂-Sensor wieder');
  await swTap('Pads am Patienten (Hautkontakt)'); await sleep(900);
  ok(await D(`d.monitor.sensors.padsContact`) === true, 'Pads angelegt');
  await tapText('.seg button', 'Paddles'); await sleep(900);
  ok(await D(`d.monitor.sensors.pads`) === 'paddles', 'Paddles');
  await tapText('.seg button', 'Klebe-Pads'); await sleep(900);
  await tapText('.elGrid .el', 'R'); await sleep(900);
  ok(await D(`d.monitor.sensors.electrodesPoor.includes('R')`), 'R schlechter Kontakt');
  await tapText('.elGrid .el', 'R'); await sleep(900);
  ok(await D(`d.monitor.sensors.electrodesOff.includes('R')`), 'R lose');
  await tapText('.elGrid .el', 'R'); await sleep(900);
  ok(await D(`!d.monitor.sensors.electrodesOff.includes('R') && !d.monitor.sensors.electrodesPoor.includes('R')`), 'R gut');
  ok(await ins.eval(`return [...document.querySelectorAll('.elGrid .el')].find(e=>e.textContent==='V1').disabled`), 'V1 ohne 6-pol. Kabel gesperrt');
  await I(`I.setRTab('ibp')`); await sleep(200);
  await ins.tap(`$[...document.querySelectorAll('.ibpRow')][0].querySelectorAll('button')[1]`); await sleep(900);
  ok(await D(`d.monitor.sensors.ibp[0]`) === 'art', 'P1 arteriell');
  await ins.eval(`const s = [...document.querySelectorAll('.ibpRow select')][0]; s.value = '10'; s.dispatchEvent(new Event('change'));`); await sleep(900);
  ok(await D(`d.monitor.sensors.ibpHeightCm[0]`) === 10, 'P1 Höhe +10 cm');
  await I(`I.setRTab('tech')`); await sleep(300);
  await tapText('.seg button', 'Funk'); await sleep(900);
  ok(await D(`d.s.modules.pbox`) === 'radio', 'P-Box Funk');
  await tapText('.seg button', 'gesteckt'); await sleep(900);
  await ins.eval(`const r = [...document.querySelectorAll('#rightBody input[type=range]')].find(x => x.getAttribute('aria-label') === 'Akku Patientenbox'); r.value = '15'; r.dispatchEvent(new Event('input'));`); await sleep(900);
  ok(await D(`d.s.modules.batt.pbox`) === 15, 'Akku P-Box 15 %');
  await tapText('.seg button', 'HES Pro'); await sleep(900);
  ok(await D(`d.licenses.hesPro`) === true, 'Lizenz HES');
  await tapText('.seg button', 'Glasgow'); await sleep(600);
  await I(`I.setRTab('web')`); await sleep(200);
  await swTap('Funknetz verfügbar (Mobilfunk/WLAN)'); await sleep(900);
  ok(await D(`d.comms.network`) === false, 'Funknetz aus');
  ok((await ins.eval(`return document.querySelector('.warnText').textContent`)).includes('Funknetz'), 'webMessage: Grund Funknetz');
  await swTap('Funknetz verfügbar (Mobilfunk/WLAN)'); await sleep(900);
  await swTap('Bluetooth-Geräte in Reichweite'); await sleep(900);
  ok(await D(`d.comms.btRange`) === false, 'BT außer Reichweite');
  await swTap('Bluetooth-Geräte in Reichweite'); await sleep(900);
  await ins.tap(`$[...document.querySelectorAll('.chip.tpl')][2]`);
  ok(await ins.eval(`return document.querySelector('#rightBody textarea').value`) === 'Bitte 12-Kanal-EKG senden.', 'Vorlage übernommen');
  await tapText('.mbtn', 'webMessage senden'); await sleep(1200);
  ok(await D(`d.comms.webMessages.length`) === 1, 'webMessage am Monitor');
  ok(await D(`d.s.overlay?.k`) === 'prompt', 'Eingangsdialog am Monitor');
  ok((await ins.eval(`return document.querySelector('.webList').textContent`)).includes('ungelesen'), 'Status ungelesen beim Instruktor');

  console.log('5) Verlauf: Notiz, PDF, Filter');
  await I(`I.setRTab('ev')`); await sleep(300);
  await tapText('.chip', '＋ Notiz'); await sleep(200);
  await ins.type('Intubation erfolgt');
  await tapText('.mbtn', 'OK'); await sleep(500);
  ok(await I(`I.store.list('instr').some(e => e.text.endsWith('Intubation erfolgt'))`), 'Notiz im Verlauf');
  await tapText('.seg button', 'Alarme'); await sleep(500);
  ok(await ins.eval(`return [...document.querySelectorAll('.evPage .feed:not(.docs) .ev')].every(e => e.classList.contains('alarm'))`), 'Filter Alarme: ' + await ins.eval(`return [...document.querySelectorAll('.evPage .feed:not(.docs) .ev')].filter(e => !e.classList.contains('alarm')).map(e => e.className + ' ' + e.textContent).join(' | ') + ' / on=' + [...document.querySelectorAll('.feedBar .seg button.on')].map(b=>b.textContent)`));
  await tapText('.seg button', 'Alle'); await sleep(300);
  await ins.eval(`window.__dl = []; const o = HTMLAnchorElement.prototype.click; HTMLAnchorElement.prototype.click = function () { window.__dl.push(this.download); };`);
  await tapText('.chip', 'Protokoll (PDF)'); await sleep(500);
  ok((await ins.eval(`return window.__dl`)).some((n) => /^uebungsprotokoll-\d{8}-\d{6}\.pdf$/.test(n)), 'PDF-Download');

  console.log('6) Neustart des Instruktors: Ausgangszustand');
  const nEv = await I(`I.store.size`);
  await ins.eval(`location.reload()`); await sleep(2500);
  ok(await I(`I.store.size`) < nEv, `Verlauf leer nach Neustart (${nEv} → ${await I('I.store.size')})`);
  ok(!(await I(`I.clock.started`)), 'Uhr steht nach Neustart');
  ok(await I(`I.tab`) === 'vital', 'Reiter Vitalparameter nach Neustart');

  console.log('7) Übung abschließen (Gerät-Reiter)');
  await I(`I.setRTab('tech')`); await sleep(300);
  await tapText('.mbtn', 'Übung abschließen'); await sleep(200);
  await tapText('#modal .mbtn', 'Abschließen'); await sleep(1500);
  ok(await D(`d.physio.state.rhythm`) === 'SR' && await D(`d.monitor.sensors.ibp[0]`) === 'none', 'Gerät im Ausgangszustand');
  ok(await I(`I.store.size`) <= 3, 'Verlauf geleert');
  ok(await ins.eval(`return !document.querySelector('#modal').hidden && !!document.querySelector('#modal .startChoices')`), 'danach: Start – Szenariotraining oder frei steuern');
  await tapText('#modal .startChoice', 'Frei steuern'); await sleep(300);
  ok(await ins.eval(`return document.querySelector('#modal').hidden`) && await I(`I.tab`) === 'vital', 'Frei steuern → Vitalparameter');

  console.log('8) Layout: nichts ragt aus dem Bildschirm, Ziele groß genug');
  const CHK = `
        const out = [];
        if (document.documentElement.scrollWidth > innerWidth + 1) out.push('horizontal ' + document.documentElement.scrollWidth);
        if (document.documentElement.scrollHeight > innerHeight + 1) out.push('vertikal ' + document.documentElement.scrollHeight);
        for (const el of document.querySelectorAll('button, input, select, textarea')) {
          if (!el.offsetParent || getComputedStyle(el).visibility === 'hidden') continue;
          const r = el.getBoundingClientRect();
          if (!el.closest('.libNav') && (r.right > innerWidth + 1 || r.left < -1)) out.push('außerhalb: ' + (el.textContent || el.getAttribute('aria-label') || el.tagName).trim().slice(0, 30));
          const small = el.closest('#modal') ? false : (r.height < 30 && el.type !== 'checkbox' && el.type !== 'range');
          if (small && r.width > 0) out.push('klein ' + Math.round(r.width) + 'x' + Math.round(r.height) + ': ' + (el.textContent || el.getAttribute('aria-label') || '').trim().slice(0, 30));
        }
        return [...new Set(out)].slice(0, 8);`;
  for (const [w, h, name] of [[1180, 820, 'iPad quer'], [1180, 740, 'iPad quer Safari'], [820, 1180, 'iPad hoch'], [820, 1100, 'iPad hoch Safari'], [390, 844, 'iPhone'], [1366, 900, 'Desktop']]) {
    await ins.resize(w, h); await sleep(700);
    for (const t of ['mon', 'ev', 'sen', 'dev', 'pr']) {
      await I(`I.setRTab('${t}')`); await sleep(150);
      const bad = await ins.eval(CHK);
      ok(!bad.length, `${name} (${t}): ${bad.join(' | ')}`);
    }
    await I(`I.setRTab('mon')`); await sleep(300);
    for (const t of ['quick', 'scen', 'debrief', 'ext', 'vital']) {
      await I(`I.setTab('${t}')`); await sleep(200);
      const bad = await ins.eval(CHK);
      ok(!bad.length, `${name} (Reiter ${t}): ${bad.join(' | ')}`);
    }
    await ins.shot(`e2e_${w}x${h}.png`);
  }
  console.log(`E2E: ${passes} ok, ${fails} fehlgeschlagen`);
  if (fails) throw new Error(`${fails} Prüfungen fehlgeschlagen`);
};
