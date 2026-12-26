// Ausdrucke: Gerät druckt, der Instruktor bekommt den Ausdruck im Journal, neue sind gezählt, nach dem Ansehen nicht mehr
export default async ({ page, sleep }) => {
  let fails = 0;
  const ok = (c, m) => { console.log(c ? 'ok  ' : 'FAIL', m); if (!c) fails++; };
  const dev = await page('/monitor', { w: 1180, h: 820 });
  const ins = await page('/instructor.html?start=frei', { w: 1180, h: 820, touch: true });
  const key = (c) => dev.eval(`const t=performance.now(); __sim.feed({kind:'down',control:'${c}',t,source:'mouse'}); __sim.feed({kind:'up',control:'${c}',t:t+120,source:'mouse'});`);
  await key('POWER'); await sleep(7500);
  await key('PRINT'); await sleep(14000); // Echtzeit-Ausdruck läuft, danach Dokument
  await key('PRINT'); await sleep(3000);
  // printouts live in the journal (filter „Drucke“), the filter shows how many are new
  await ins.drawer('Journal und Ausdrucke');
  ok(/^Drucke [1-9]/.test(await ins.eval(`return document.querySelector('.feedSeg button[data-f=docs]').textContent`)), 'Filter „Drucke“ zeigt die Zahl neuer Ausdrucke');
  await ins.tap('.feedSeg button[data-f=docs]'); await sleep(400);
  const n = await ins.eval(`return document.querySelectorAll('.feed.docs img[src^="data:image/jpeg"]').length`);
  ok(n >= 1, `Ausdruck beim Instruktor: ${n}`);
  ok((await ins.eval(`return document.querySelector('.feedSeg button[data-f=docs]').textContent`)) === 'Drucke', 'nach dem Ansehen keine Zahl mehr');
  await ins.eval(`document.querySelector('.feed.docs .doc').click()`); await sleep(300);
  ok(await ins.eval(`return !!document.querySelector('#modal:not([hidden]) .docBody img') && document.querySelector('#modal').textContent.includes('Herunterladen (PDF)')`), 'Ausdruck öffnet sich groß, mit PDF');
  console.log(`Docs-E2E: fails ${fails}`);
};
