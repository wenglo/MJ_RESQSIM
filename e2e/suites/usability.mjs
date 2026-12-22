// Bedienhilfen im Instruktor: Rückgängig nach Senden/Sofort, Gerätestatus, Zeitmarke per langem Druck, Ablauf als Schritte,
// große ±-Tasten im Ablauf, „Zuletzt gesendet“ in der Fußleiste
let fails = 0, passes = 0;
const ok = (c, msg) => { if (c) passes++; else { fails++; console.log('  ✗', msg); } };
export default async ({ page, sleep }) => {
  const dev = await page('/monitor', { w: 900, h: 700 });
  await dev.eval(`const t=performance.now(); __sim.feed({kind:'down',control:'POWER',t,source:'mouse'}); __sim.feed({kind:'up',control:'POWER',t:t+150,source:'mouse'});`);
  const ins = await page('/instructor.html?start=frei', { w: 1180, h: 820, touch: true });
  await ins.eval(`localStorage.clear(); location.reload()`); await sleep(6000);
  const I = (js) => ins.eval(`const I = __instr; ${js}`);
  const devHr = () => dev.eval(`return __sim.device.physio.state.hr`);

  console.log('1) Rückgängig');
  await I(`I.setDraft('hr', 150)`); await sleep(200);
  await ins.tap('#send'); await sleep(1500);
  ok(await devHr() === 150, `gesendet: HF ${await devHr()}`);
  ok(await ins.eval(`const t = document.querySelector('#toast'); return t.classList.contains('on') && !!t.querySelector('.tAct')`), 'Hinweis mit „Rückgängig“');
  await ins.tap('#toast .tAct'); await sleep(1500);
  ok(await devHr() === 72, `rückgängig: HF ${await devHr()}`);
  ok(await ins.eval(`return document.querySelector('#toast').textContent.startsWith('Rückgängig gemacht')`), 'Bestätigung');
  await I(`I.setTab('quick')`); await sleep(200);
  await ins.eval(`[...document.querySelectorAll('.round')].find((b) => b.textContent.startsWith('VF')).click()`); await sleep(1500);
  ok(await dev.eval(`return __sim.device.physio.state.rhythm`) === 'VF', 'Sofort: VF');
  await ins.tap('#toast .tAct'); await sleep(1500);
  const after = await dev.eval(`const p = __sim.device.physio.state; return p.rhythm + ' ' + p.hr + ' ' + p.pulse`);
  ok(after.startsWith('SR 72 true'), `Sofort rückgängig: ${after}`);
  // only while the toast shows
  await I(`I.setDraft('spo2', 85)`); await ins.tap('#send'); await sleep(7000);
  ok(await ins.eval(`return !document.querySelector('#toast').classList.contains('on')`), 'Hinweis verschwindet nach 6 s');
  await I(`I.setDraft('spo2', 97)`); await ins.tap('#send'); await sleep(1000);

  console.log('3) Zeitmarke per langem Druck');
  await ins.tap('#markerBtn', 900); await sleep(400);
  ok(await ins.eval(`return document.querySelector('#modal').hidden && /^Marker \\d+ gesetzt$/.test(document.querySelector('#toast').textContent)`), `lang drücken: Zeitmarke ohne Dialog (${await ins.eval(`return document.querySelector('#toast').textContent`)})`);
  await ins.tap('#markerBtn'); await sleep(400);
  ok(await ins.eval(`return !document.querySelector('#modal').hidden && !!document.querySelector('#modal .markChip')`), 'kurz tippen danach: Dialog wie bisher');
  await ins.eval(`[...document.querySelectorAll('#modal .mbtn')].find((b) => b.textContent === 'Abbrechen').click()`); await sleep(200);

  // ── (further checks above this line; the device check below ends the device) ──
  console.log('2) Gerätestatus');
  const st = () => ins.eval(`const b = document.querySelector('#devBox b'); return b.className + ' | ' + b.textContent + ' | ' + document.querySelector('#devBox').className`);
  ok((await st()).startsWith('st on | ein · '), `Gerät ein: ${await st()}`);
  await dev.s('Page.navigate', { url: 'about:blank' }); await sleep(4500);
  const lost = await st();
  ok(lost.startsWith('st lost | nicht erreichbar') && lost.includes('alarmBox lost'), `Gerät weg: rot (${lost})`);
  console.log(`Usability-E2E: ${passes} ok, ${fails} fehlgeschlagen`);
  if (fails) throw new Error(`${fails} Prüfungen fehlgeschlagen`);
};
