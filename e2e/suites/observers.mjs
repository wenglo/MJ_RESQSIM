// E2E observer roles against a real hub: roles on two phones, notes, CPR clock, lost connection, reload, debriefing,
// finish – and the text of a note shows up nowhere but in the instructor. Needs no camera and no ffmpeg.
//   BASE=http://127.0.0.1:8123 npm run e2e -- observers      (hub with its own data folder, no training running)
let fails = 0, passes = 0;
const ok = (c, msg) => { if (c) { passes++; console.log('  ✓', msg); } else { fails++; console.log('  ✗', msg); } };
const SECRET = 'geheim-42';
export default async ({ page, sleep }) => {
  if (!process.env.BASE || !(await fetch(`${process.env.BASE}/api/info`).then((r) => r.ok).catch(() => false))) { console.log('übersprungen: nur gegen einen Hub (BASE=…)'); return; }
  // the instructor of a run just before still holds the control for 30 s
  await fetch(`${process.env.BASE}/api/control/release`, { method: 'POST' });
  const dev = await page('/monitor', { w: 1180, h: 820 });
  const ins = await page('/instructor.html?start=frei', { w: 1180, h: 820, touch: true });
  await ins.eval(`Object.keys(localStorage).filter(k => k.startsWith('resqsim.instructor')).forEach(k => localStorage.removeItem(k)); location.reload()`); await sleep(2500);
  const aud = await page('/audience.html', { w: 1280, h: 720 });
  // both phones share the storage of this browser → the second one would take over the first: own key per page
  const phone = async () => {
    const p = await page('/api/info', { w: 390, h: 844, touch: true });
    const box = `o${Math.random().toString(36).slice(2)}`;
    await p.s('Page.addScriptToEvaluateOnNewDocument', { source: `{ const own = (k) => k === 'resqsim.observer' ? '${box}' : k; for (const f of ['getItem', 'setItem', 'removeItem']) { const o = Storage.prototype[f]; Storage.prototype[f] = function (k, ...a) { return o.call(this, own(k), ...a); }; } }
      { const W = WebSocket; window.__ws = []; window.WebSocket = class extends W { constructor(...a) { if (window.__off) a[0] = 'ws://127.0.0.1:9/'; super(...a); window.__ws.push(this); } }; }` });
    await p.s('Page.navigate', { url: `${process.env.BASE}/observer.html` });
    await sleep(1500);
    return p;
  };
  const a = await phone(), b = await phone();
  const text = (p) => p.eval(`return document.body.innerText`);
  const role = (p) => p.eval(`return document.querySelector('.card h1')?.textContent`);
  const press = async (p, label) => { await p.tap(`$[...document.querySelectorAll('main button')].find(x => x.textContent.startsWith(${JSON.stringify(label)}))`); await sleep(150); };
  const items = (p) => p.eval(`return [...document.querySelectorAll('li .pick')].map(x => x.textContent)`);
  const I = (expr) => ins.eval(`const I = __instr; return ${expr};`);
  const tapText = (sel, t) => ins.tap(`$[...document.querySelectorAll(${JSON.stringify(sel)})].find(e => e.textContent.includes(${JSON.stringify(t)}) && e.offsetParent)`);
  await dev.eval(`__sim.feed({kind:'down',control:'POWER',t:performance.now(),source:'mouse'})`); await sleep(150);
  await dev.eval(`__sim.feed({kind:'up',control:'POWER',t:performance.now(),source:'mouse'})`); await sleep(7000);

  console.log('1) Vorbereitung');
  ok((await text(a)).includes('Gleich geht es los') && (await text(b)).includes('Gleich geht es los'), 'vor dem Szenario: noch keine Rolle');
  await I(`I.setTab('scen')`); await sleep(300);
  await ins.tap(`$[...document.querySelectorAll('.libRow')].find(c => c.querySelector('b').textContent.startsWith('Kammerflimmern nach'))`); await sleep(1500);
  const roles = [await role(a), await role(b)];
  ok(roles.filter((r) => r === 'HLW-Uhr').length === 1 && roles.includes('Regie'), `genau eine HLW-Uhr (${roles.join(', ')})`);
  const clock = roles[0] === 'HLW-Uhr' ? a : b, lead = clock === a ? b : a;
  ok(await lead.eval(`return document.querySelector('.good').disabled`) && await clock.eval(`return document.querySelector('.tap').disabled`), 'Tasten in der Vorbereitung gesperrt');
  ok(!(await text(a) + await text(b) + await a.eval(`return document.title`)).includes('Kammerflimmern'), 'kein Szenarioname am Handy');
  await ins.tap('.prepPage .infoTabs [data-kind=plenum]'); await sleep(400);
  ok((await ins.eval(`return document.querySelector('.present').textContent`)).includes('Beobachter am Handy: Regie 1 · HLW-Uhr 1'), 'Plenum: verbundene Beobachter je Rolle');
  await ins.shot('obs_plenum.png');
  await ins.eval(`document.querySelector('.present .backBtn').click()`); await sleep(300);

  console.log('2) Szenario');
  await tapText('.startBtn', 'Szenario starten'); await sleep(2000);
  await press(lead, 'Gelungen');
  await lead.eval(`const i = document.querySelector('input'); i.focus(); i.value = '${SECRET}'; i.dispatchEvent(new Event('input')); i.blur()`); await sleep(400);
  await ins.tap(`$[...document.querySelectorAll('.trig.man')].find(r => r.textContent.includes('Kollaps')).querySelector('.goBtn')`); await sleep(6000);
  await press(clock, 'Erste Kompression'); await sleep(5000);
  await press(clock, 'Hände weg'); await sleep(3000);
  await press(clock, 'Hände drauf');
  // connection lost: tap now, sent later
  await lead.eval(`window.__off = true; window.__ws.at(-1).close()`); await sleep(300);
  const tapAt = Math.round((await I(`I.tNow()`) - await I(`I.scen.run.st.startedAt`)) / 1000);
  await press(lead, 'Ansprechen'); await sleep(4000);
  ok((await text(lead)).includes('wird gesendet') && (await text(lead)).includes('offline'), 'ohne Verbindung: Eintrag wartet');
  await lead.eval(`window.__off = false`); await sleep(3500);
  ok(!(await text(lead)).includes('wird gesendet'), 'nach dem Verbinden nachgesendet');
  const before = await items(lead);
  await lead.eval(`location.reload()`); await sleep(2000);
  ok(await role(lead) === 'Regie' && JSON.stringify(await items(lead)) === JSON.stringify(before) && before.length === 2, `nach dem Neuladen gleiche Rolle und Einträge (${before.join(' | ')})`);
  await sleep(3000);
  await ins.tap(`$document.querySelector('.endBtn')`); await sleep(400);
  await tapText('#modal button', 'Beenden'); await sleep(1500);
  ok(await I(`I.scen.stage()`) === 'ended' && await lead.eval(`return document.querySelector('.good').disabled`), 'Szenario beendet, Tasten wieder gesperrt');

  const late0 = await phone();
  ok((await text(late0)).includes('Gleich geht es los'), 'neues Handy nach dem Ende: keine Rolle');
  ok(await role(lead) === 'Regie', 'wer dabei war, behält seine Rolle');

  console.log('3) Debriefing');
  const view = async (v) => { await ins.tap(`.dbView [data-view=${v}]`); await sleep(300); };
  await I(`I.setTab('debrief')`); await sleep(300);
  await ins.tap(`$[...document.querySelectorAll('.dbStepper button')].find(x => x.textContent.includes('Analyse'))`); await sleep(300);
  await ins.eval(`document.querySelector('.obsSec > summary').click()`); await sleep(300);
  const seen = await ins.eval(`return document.querySelector('.dbObs').innerText`);
  ok(seen.includes(`Gelungen: ${SECRET}`) && seen.includes('Regie') && seen.includes('Ansprechen'), 'Beobachtungen im Debriefing');
  const rel = await ins.eval(`return [...document.querySelectorAll('.obsNote')].find(n => n.textContent.includes('Ansprechen')).querySelector('small').textContent`);
  const late = rel.split(':').reduce((a, x) => a * 60 + Number(x), 0) - tapAt;
  ok(Math.abs(late) <= 1, `Zeitpunkt des Tipps, nicht des Sendens (${rel}, Abweichung ${late} s)`);
  await ins.eval(`document.querySelector('.obsSec').scrollIntoView()`); await ins.shot('obs_debrief.png');
  await view('data');
  const facts = () => ins.eval(`return document.querySelector('.dbFacts').innerText.replace(/\\n/g, ' ')`);
  const f = await facts();
  ok(/HLW-Pausen 1 längste 0:0[2-4]/.test(f) && f.includes('von Hand gestoppt'), `HLW-Zeiten von Hand gestoppt: ${f.slice(f.indexOf('HLW'))}`);
  await ins.shot('obs_data.png');
  await tapText('.dbPage button', 'HLW-Uhr verwerfen'); await sleep(300);
  ok((await facts()).includes('laut Instruktor-Schalter') && !(await facts()).includes('von Hand'), 'verworfen: laut Instruktor-Schalter');
  await tapText('.dbPage button', 'HLW-Uhr verwenden'); await sleep(300);
  ok((await facts()).includes('von Hand gestoppt'), 'wieder verwendet');
  await view('time');
  const tl = () => ins.eval(`return document.querySelector('.dbTime .dbTimeline').innerText`);
  ok(!(await tl()).includes(SECRET), 'Zeitachse: Beobachter zuerst aus');
  await tapText('.dbTime label.mini', 'Beobachter'); await sleep(300);
  ok((await tl()).includes(SECRET), 'Zeitachse: auf Wunsch mit Beobachtungen');
  await ins.shot('obs_time.png');

  console.log('4) nur der Instruktor sieht sie');
  await ins.tap('.dbMore'); await sleep(300);
  await tapText('#modal button', 'Teilnehmern zeigen'); await sleep(300);
  const pres = await ins.eval(`return document.querySelector('.dbPresent').innerText`);
  ok(pres.includes('Kammerflimmern') && !pres.includes(SECRET), 'nicht in der Teilnehmeransicht');
  await ins.eval(`document.querySelector('.dbPresent .backBtn').click()`);
  ok(!(await aud.eval(`return document.documentElement.outerHTML`)).includes(SECRET), 'nicht beim Publikum');
  ok(!(await text(clock)).includes(SECRET), 'nicht auf dem anderen Handy');
  ok(!(await fetch(`${process.env.BASE}/api/system`).then((r) => r.text())).includes(SECRET), 'nicht im Zustand des Hubs');

  console.log('5) Abschluss');
  await ins.tap(`$[...document.querySelectorAll('.dbView [data-view=talk]')][0]`); await sleep(200);
  await ins.eval(`[...document.querySelectorAll('.dbStepper button')].at(-1).click()`); await sleep(300);
  await tapText('.dbPage button', 'Abschließen'); await sleep(300);
  await tapText('#modal button', 'Abschließen'); await sleep(1500);
  ok((await text(a)).includes('Gleich geht es los') && !(await a.eval(`return JSON.stringify(localStorage)`)).includes(SECRET), 'Handys zurück am Anfang, Einträge gelöscht');
  ok(!(await ins.eval(`return JSON.stringify(localStorage)`)).includes(SECRET), 'beim Instruktor gelöscht');

  console.log('6) Instruktor lädt die Seite neu');
  await ins.eval(`document.querySelector('#modal .close').click()`); // „Übung beginnen“
  await I(`I.setTab('scen')`); await sleep(300);
  await ins.tap(`$[...document.querySelectorAll('.libRow')].find(c => c.querySelector('b').textContent.startsWith('Kammerflimmern nach'))`); await sleep(1000);
  await tapText('.startBtn', 'Szenario starten'); await sleep(2000);
  const talk = (await role(a)) === 'HLW-Uhr' ? b : a, was = await role(talk);
  await press(talk, 'Gelungen'); await sleep(300);
  await ins.eval(`location.reload()`); await sleep(4000);
  ok(await role(talk) === was && (await items(talk)).length === 1, `Handys behalten Rolle und Einträge (${was})`);
  await I(`I.setTab('scen')`); await sleep(300);
  await ins.tap(`$[...document.querySelectorAll('.libRow')].find(c => c.querySelector('b').textContent.startsWith('Kammerflimmern nach'))`); await sleep(1500);
  ok((await items(talk)).length === 0, 'nächste Vorbereitung: neue Runde, leere Liste');
  await ins.tap('.prepPage .backBtn'); await sleep(1500);
  ok((await text(talk)).includes('Gleich geht es los'), 'Vorbereitung abgebrochen: zurück am Anfang');
  console.log(`\n${passes} bestanden, ${fails} fehlgeschlagen`);
};
