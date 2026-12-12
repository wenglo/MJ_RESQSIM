export default async ({ page, sleep }) => {
  let fails = 0;
  const ok = (c, m) => { console.log(c ? 'ok  ' : 'FAIL', m); if (!c) fails++; };
  const ins = await page('/instructor.html?start=frei', { w: 1180, h: 820, touch: true });
  await sleep(1500);
  await ins.eval(`localStorage.clear()`);
  await ins.tap('#markerBtn'); await sleep(300);
  const chips = await ins.eval(`return [...document.querySelectorAll('#modal .markChip')].map(b => b.textContent)`);
  ok(chips.includes('Adrenalin 1 mg') && chips.includes('Intubation') && chips.length >= 20, `Vorschläge: ${chips.length}`);
  await ins.shot('mark.png');
  await sleep(1200); // Zeitpunkt zählt ab dem Tippen auf „Marker“
  await ins.tap(`$[...document.querySelectorAll('#modal .markChip')].find(b => b.textContent === 'Adrenalin 1 mg')`); await sleep(300);
  ok(await ins.eval(`return document.querySelector('#modal').hidden`), 'Dialog schließt nach Auswahl');
  await ins.tap('#markerBtn'); await sleep(300);
  await ins.tap('.markOwn input'); await ins.type('Thoraxdrainage'); await sleep(100);
  await ins.tap(`$[...document.querySelectorAll('#modal .mbtn')].find(b => b.textContent === 'Setzen')`); await sleep(300);
  await ins.tap('#markerBtn'); await sleep(300);
  await ins.tap(`$[...document.querySelectorAll('#modal .mbtn')].find(b => b.textContent === 'Nur Zeitmarke')`); await sleep(300);
  await ins.tap('#markerBtn'); await sleep(300);
  await ins.tap(`$[...document.querySelectorAll('#modal .mbtn')].find(b => b.textContent === 'Abbrechen')`); await sleep(300);
  const feed = await ins.eval(`return JSON.parse(localStorage.getItem(Object.keys(localStorage).find(k => k.includes('session')))).events.items.filter(i => i.type === 'marker').map(i => i.text)`);
  ok(JSON.stringify(feed) === JSON.stringify(['Marker 1: Adrenalin 1 mg', 'Marker 2: Thoraxdrainage', 'Marker 3']), `Verlauf: ${JSON.stringify(feed)}`);
  console.log(`Marker-E2E: fails ${fails}`);
};
