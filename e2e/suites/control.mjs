// End-to-End: Instruktor (iPad, Touch) steuert das Gerät über den Relay: Entwurf, Senden, Übergang, Sensoren, Störungen, Journal
let fails = 0, passes = 0;
const ok = (c, msg) => { if (c) passes++; else { fails++; console.log('  ✗', msg); } };
export default async ({ page, sleep }) => {
  const dev = await page('/monitor', { w: 1180, h: 820 });
  const ins = await page('/instructor.html', { w: 1180, h: 820, touch: true });
  await ins.eval(`localStorage.clear(); location.reload()`); await sleep(2500);
  const D = (expr) => dev.eval(`const d = __sim.device; return ${expr};`);
  const I = (expr) => ins.eval(`const I = __instr; return ${expr};`);
  const until = async (f) => { for (let i = 0; i < 30 && !(await f()); i++) await sleep(100); return f(); };
  const power = async () => dev.eval(`const t=performance.now(); __sim.feed({kind:'down',control:'POWER',t,source:'mouse'}); __sim.feed({kind:'up',control:'POWER',t:t+150,source:'mouse'});`);
  const send = () => ins.eval(`const b = document.querySelector('.freeWork .go.send') ?? document.querySelector('.go.send'); return { text: b.textContent, off: b.disabled }`);
  const step = (k, up, n = 1) => (async () => { for (let i = 0; i < n; i++) await ins.tap(`.freeWork .v[data-key=${k}] button:nth-of-type(${up ? 2 : 1})`); })();
  const rhythm = async (r) => { await ins.press('.freeWork .key', 'Rhythmus'); await ins.tap(`#sheet [data-rhythm="${r}"]`); await sleep(250); };
  const trans = (t) => ins.press('.freeWork .trans button', t, 150);

  console.log('1) Gerät aus: nichts wird gesendet');
  await ins.startFree();
  ok(await D(`d.s.power`) === 'off' && await I(`I.online()`) === true, 'Gerät aus, Instruktor sieht es');
  ok((await send()).text.includes('Monitor') && (await send()).off, `Senden gesperrt (${(await send()).text})`);
  await step('hr', true, 2);
  ok(await I(`I.draft.count()`) === 1 && !(await send()).off && (await send()).text.includes('Einschalten'), `Entwurf: beim Einschalten senden (${(await send()).text})`);
  await rhythm('Kammerflimmern'); if (!(await ins.eval(`return document.querySelector('#sheet').hidden`))) await ins.closeDrawer();
  await ins.tap('.go.send'); await sleep(300);
  ok(await I(`I.armed`) === true && await D(`d.physio.state.rhythm`) === 'SR', `vorgemerkt, nichts an das ausgeschaltete Gerät gesendet (${(await send()).text})`);
  await ins.drawer('Störung einspielen', 'Nachricht der Leitstelle');
  ok(await ins.eval(`return [...document.querySelectorAll('#sheet .key')].find(b=>b.textContent==='webMessage senden').disabled && document.querySelector('#sheet .warnText').textContent.includes('nicht eingeschaltet')`), 'webMessage gesperrt, mit Grund');
  await ins.closeDrawer();
  await power();
  ok(await until(async () => await D(`d.physio.state.rhythm`) === 'VF'), 'beim Einschalten gesendet');
  await sleep(1000);
  ok(await I(`I.draft.count()`) === 0 && await I(`I.clock.running`) === true, 'Entwurf leer, Übungsuhr läuft');
  await sleep(5000);

  console.log('2) Entwurf, Senden, Übergang');
  await rhythm('ST');
  ok(await I(`I.draft.d.rhythm`) === 'ST' && await I(`I.draft.d.pulse`) === true && await D(`d.physio.state.rhythm`) === 'VF', 'Sinustachykardie mit Puls als Entwurf, noch nicht gesendet');
  if (!(await ins.eval(`return document.querySelector('#sheet').hidden`))) await ins.closeDrawer();
  await ins.tap('.go.send');
  ok(await until(async () => await D(`d.physio.state.rhythm`) === 'ST' && await D(`d.physio.state.pulse`)), 'gesendet: Sinustachykardie mit Puls');
  ok(await until(() => I(`I.store.list('instr').some(e => e.text.startsWith('Instruktor: ') && e.text.includes('Sinustachykardie'))`)), 'Eingriff im Journal');
  await trans('10 s');
  const sp0 = await I(`I.draft.val('spo2')`);
  await step('spo2', false, 5);
  const sp = await I(`I.draft.val('spo2')`);
  ok(sp < sp0, `SpO₂ − 5 Tipps: ${sp0} → ${sp}`);
  await ins.tap('.go.send'); await sleep(4000);
  const mid = await D(`d.physio.state.spo2`);
  ok(mid < sp0 && mid > sp, `Übergang läuft: ${sp0} → ${mid} → ${sp}`);
  await sleep(7500);
  ok(await D(`d.physio.state.spo2`) === sp, 'Übergang am Ziel');
  // a value the device is alarming on is red at a glance, all others stay neutral
  const red = () => ins.eval(`return [...document.querySelectorAll('.vals .al')].map(e => e.querySelector('small').textContent).join()`);
  await step('spo2', false, 40); await ins.press('.ways .go', 'Senden');
  let r = ''; for (let i = 0; i < 60 && !r.includes('SpO₂'); i++) { await sleep(500); r = await red(); }
  ok(r.includes('SpO₂') && !r.includes('etCO₂'), `Alarm am Monitor: Wert im Patientenfeld rot (${r})`);
  await trans('Sofort');
  await rhythm('AVB3'); if (!(await ins.eval(`return document.querySelector('#sheet').hidden`))) await ins.closeDrawer();
  ok(await I(`I.draft.val('rhythm')`) === 'AVB3', 'Entwurf AV-Block III°');
  await step('hr', true, 14);
  ok(await I(`I.draft.val('hr')`) === 50 && await I(`I.draft.val('rhythm')`) === 'AVB3', `HF bei AV-Block III° höchstens 50 (${await I(`I.draft.val('hr')`)}), Rhythmus bleibt`);
  await ins.tap('.go.discard'); await sleep(150);
  ok(await I(`I.draft.count()`) === 0, 'verworfen');

  console.log('3) HLW im Kreislaufstillstand');
  await rhythm('Asystolie'); if (!(await ins.eval(`return document.querySelector('#sheet').hidden`))) await ins.closeDrawer();
  await ins.tap('.go.send'); await until(async () => await D(`d.physio.state.rhythm`) === 'ASY'); await sleep(900);
  await ins.tap('.hlw'); ok(await until(() => D(`d.physio.state.cpr`)), 'HLW sofort an'); await sleep(400);
  await ins.tap('.hlw'); ok(await until(async () => !(await D(`d.physio.state.cpr`))), 'HLW sofort aus');

  console.log('4) Journal springt nicht');
  for (let i = 0; i < 30; i++) await ins.eval(`document.querySelector('#markerBtn').click()`);
  await ins.drawer('Journal und Ausdrucke'); await sleep(600);
  const at = () => ins.eval(`return [document.querySelector('#sheet .shBody').scrollTop, window.__anchor.getBoundingClientRect().top, window.__anchor.isConnected]`);
  await ins.eval(`const b = document.querySelector('#sheet .shBody'); b.scrollTop = 500; window.__anchor = [...document.querySelectorAll('.feed .ev')][12];`);
  const pos0 = await at(), tops = [];
  for (let i = 0; i < 6; i++) { await sleep(400); tops.push(await at()); }
  ok(pos0[0] > 100 && tops.every((t) => t[2] && Math.abs(t[1] - pos0[1]) < 1), `Eintrag bleibt an seiner Stelle: ${pos0} → ${tops.map((t) => t[1].toFixed(0)).join(',')}`);
  await ins.eval(`__instr.store.marker(__instr.tNow(), 'von einem anderen Gerät'); __instr.refreshNow()`); await sleep(600);
  ok(Math.abs((await at())[1] - pos0[1]) < 2, `neuer Eintrag oben verschiebt nichts: ${pos0[1]} → ${(await at())[1]}`);

  console.log('5) Journal: Notiz, Filter, PDF');
  await ins.eval(`document.querySelector('#sheet .shBody').scrollTop = 0`);
  await ins.press('#sheet .key', 'Notiz'); await ins.type('Intubation erfolgt'); await ins.press('#modal .mbtn', 'OK', 500);
  ok(await I(`I.store.list().some(e => e.text.endsWith('Intubation erfolgt'))`), 'Notiz im Journal');
  await ins.press('#sheet .seg button', 'Alarme', 500);
  ok(await ins.eval(`const e = [...document.querySelectorAll('#sheet .feed:not(.docs) .ev')].filter(x => x.offsetParent); return e.length > 0 && e.every(x => x.classList.contains('alarm'))`), 'Filter Alarme');
  ok(await ins.eval(`return [...document.querySelectorAll('#sheet .ev')].every(x => getComputedStyle(x).borderRightWidth === '0px')`), 'Alarmzeilen ohne den Rahmen der Einsatzmeldung');
  await ins.press('#sheet .seg button', 'Alle');
  await ins.eval(`window.__dl = []; HTMLAnchorElement.prototype.click = function () { window.__dl.push(this.download); };`);
  await ins.press('#sheet .key', 'Protokoll (PDF)', 500);
  ok((await ins.eval(`return window.__dl`)).some((n) => /^uebungsprotokoll-\d{8}-\d{6}\.pdf$/.test(n)), 'PDF');
  await ins.closeDrawer();

  console.log('6) Sensoren, Störungen, Gerät');
  const sw = async (label) => ins.eval(`[...document.querySelectorAll('#sheet .sw')].find(l => l.textContent.trim() === ${JSON.stringify(label)}).querySelector('input').click()`);
  const is = async (expr, msg) => ok(await until(() => D(expr)), msg);
  await ins.drawer('Sensoren anlegen');
  // a switch never falls back for a moment to its old state
  for (let i = 0; i < 2; i++) {
    const flips = await ins.eval(`const inp = [...document.querySelectorAll('#sheet .sw')].find(l => l.textContent.trim() === 'EKG-Kabel 4-polig').querySelector('input'); inp.click(); const want = inp.checked; let n = 0; for (let t = 0; t < 1200; t += 20) { await new Promise(r => setTimeout(r, 20)); if (inp.checked !== want) n++; } return n;`);
    ok(!flips, `Schalter flackert nicht (${flips}×)`);
  }
  await sw('SpO₂-Sensor'); await is(`d.monitor.sensors.spo2 === false`, 'SpO₂-Sensor entfernt');
  await sw('SpO₂-Sensor'); await is(`d.monitor.sensors.spo2 === true`, 'SpO₂-Sensor wieder');
  await sw('Pads am Patienten (Hautkontakt)'); await is(`d.monitor.sensors.padsContact === true`, 'Pads angelegt');
  await ins.press('#sheet .seg button', 'Paddles'); await is(`d.monitor.sensors.pads === 'paddles'`, 'Paddles');
  await ins.press('#sheet .seg button', 'Klebe-Pads', 900);
  const el = async () => { await ins.eval(`document.querySelector('#sheet .elGrid .el').click()`); await sleep(700); };
  await el(); await is(`d.monitor.sensors.electrodesPoor.includes('R')`, 'R schlechter Kontakt');
  await el(); await is(`d.monitor.sensors.electrodesOff.includes('R')`, 'R lose');
  await el(); await is(`!d.monitor.sensors.electrodesOff.includes('R') && !d.monitor.sensors.electrodesPoor.includes('R')`, 'R gut');
  ok(await ins.eval(`return [...document.querySelectorAll('.elGrid .el')].find(e=>e.textContent==='V1').disabled`), 'V1 ohne 6-pol. Kabel gesperrt');
  await ins.closeDrawer();
  await ins.drawer('Störung einspielen', 'Module, Akku, Papier');
  await ins.press('#sheet .seg button', 'Funk'); await is(`d.s.modules.pbox === 'radio'`, 'P-Box Funk');
  await ins.press('#sheet .seg button', 'gesteckt', 600);
  await ins.eval(`const r = [...document.querySelectorAll('#sheet input[type=range]')].find(x => x.getAttribute('aria-label') === 'Akku Patientenbox'); r.value = '15'; r.dispatchEvent(new Event('input'));`); await is(`d.s.modules.batt.pbox === 15`, 'Akku P-Box 15 %');
  await ins.closeDrawer();
  await ins.drawer('Störung einspielen', 'Kein Funknetz');
  await sw('Funknetz verfügbar (Mobilfunk/WLAN)'); await is(`d.comms.network === false`, 'Funknetz aus');
  await sw('Bluetooth-Geräte in Reichweite'); await is(`d.comms.btRange === false`, 'BT außer Reichweite'); await sw('Bluetooth-Geräte in Reichweite');
  await ins.tap('#sheet .shBack'); await sleep(300); await ins.press('#sheet .key', 'Nachricht der Leitstelle');
  ok((await ins.eval(`return document.querySelector('#sheet .warnText').textContent`)).includes('Funknetz'), 'webMessage: Grund Funknetz');
  await ins.tap('#sheet .shBack'); await sleep(300); await ins.press('#sheet .key', 'Kein Funknetz'); await sw('Funknetz verfügbar (Mobilfunk/WLAN)'); await sleep(800);
  await ins.tap('#sheet .shBack'); await sleep(300); await ins.press('#sheet .key', 'Nachricht der Leitstelle');
  await ins.press('#sheet .tpl', 'Bitte 12-Kanal-EKG senden.');
  ok(await ins.eval(`return document.querySelector('#sheet textarea').value`) === 'Bitte 12-Kanal-EKG senden.', 'Vorlage übernommen');
  await ins.press('#sheet .key', 'webMessage senden', 1000);
  ok(await D(`d.comms.webMessages.length`) === 1 && await D(`d.s.overlay?.k`) === 'prompt', 'webMessage am Monitor, Eingangsdialog');
  ok((await ins.eval(`return document.querySelector('.webList').textContent`)).includes('ungelesen'), 'Status ungelesen beim Instruktor');
  await ins.closeDrawer();
  await ins.press('.freeWork .key', 'Selten gebraucht'); await ins.press('#sheet .key', 'Invasive Druckmessung');
  await ins.eval(`[...document.querySelectorAll('#sheet .ibpRow')][0].querySelectorAll('button')[1].click()`); await is(`d.monitor.sensors.ibp[0] === 'art'`, 'P1 arteriell'); await sleep(500);
  await ins.eval(`const s = document.querySelector('#sheet .ibpRow select'); s.value = '10'; s.dispatchEvent(new Event('change'));`); await is(`d.monitor.sensors.ibpHeightCm[0] === 10`, 'P1 Höhe +10 cm');
  await ins.closeDrawer();

  console.log('7) Übung abschließen, Neustart, Einrichten');
  await ins.finishExercise('Szenariotraining');
  ok(await D(`d.physio.state.rhythm`) === 'SR' && await D(`d.monitor.sensors.ibp[0]`) === 'none' && await I(`I.store.list('instr').length`) <= 1, 'Gerät im Ausgangszustand, Journal geleert');
  await ins.press('#head .hd', 'Einrichten'); await ins.press('#sheet .key', 'Monitor');
  await ins.press('#sheet .seg button', 'HES Pro'); await is(`d.licenses.hesPro === true`, 'Lizenz HES'); await ins.press('#sheet .seg button', 'Glasgow');
  await ins.closeDrawer();
  await ins.eval(`location.reload()`); await sleep(2500);
  ok(await ins.mode() === 'lib' && !(await I(`I.clock.started`)), 'Neustart: Auswahl, Uhr steht');
  console.log(`E2E: ${passes} ok, ${fails} fehlgeschlagen`);
  if (fails) throw new Error(`${fails} Prüfungen fehlgeschlagen`);
};
