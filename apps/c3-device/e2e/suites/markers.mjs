// Marker: Vorschläge, eigener Text, Dialog schließt nach Auswahl, Chips in der Übersicht und im Journal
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
  ok(JSON.stringify(feed) === JSON.stringify(['Marker 1: Adrenalin 1 mg', 'Marker 2: Thoraxdrainage', 'Marker 3']), `Journal: ${JSON.stringify(feed)}`);
  // Marker direkt in der Übersicht (Reiter Monitor): ein Tippen, ohne Dialog
  ok(await ins.eval(`return document.querySelector('#rTabs, .rTabs, [role=tablist]') ? [...document.querySelectorAll('[role=tab]')].some(b => b.textContent === 'Journal') && ![...document.querySelectorAll('[role=tab]')].some(b => b.textContent.includes('Verlauf')) : false`), 'Reiter heißt „Journal“');
  ok(await ins.eval(`return [...document.querySelectorAll('.quickMarks .qMark')].filter(b => b.offsetParent).length >= 12`), 'Marker-Chips in der Übersicht sichtbar');
  await ins.tap(`$[...document.querySelectorAll('.quickMarks .qMark')].find(b => b.textContent === 'Rhythmuskontrolle')`); await sleep(300);
  await ins.tap('.quickMarks .qMark.time'); await sleep(300);
  ok(await ins.eval(`return document.querySelector('#modal').hidden`), 'Schnell-Marker ohne Dialog');
  const feed2 = await ins.eval(`return __instr.store.list().filter(i => i.type === 'marker').map(i => i.text).sort()`);
  ok(feed2.includes('Marker 4: Rhythmuskontrolle') && feed2.includes('Marker 5'), `Schnell-Marker im Journal: ${JSON.stringify(feed2)}`);
  await ins.tap('.quickMarks .qMark.more'); await sleep(300);
  ok(await ins.eval(`return !document.querySelector('#modal').hidden && document.querySelectorAll('#modal .markChip').length >= 20`), '„Mehr …“ öffnet alle Vorschläge');
  await ins.tap(`$[...document.querySelectorAll('#modal .mbtn')].find(b => b.textContent === 'Abbrechen')`); await sleep(300);
  // Notarzt alarmiert ist ein Marker (kein eigener Knopf mehr); positive Marker grün, negative rot – auch im Journal
  ok(!(await ins.eval(`return !!document.querySelector('#naBtn')`)), 'kein Notarzt-Knopf unten');
  await ins.tap(`$[...document.querySelectorAll('.quickMarks .qMark')].find(b => b.textContent === 'Notarzt alarmiert')`); await sleep(300);
  ok(await ins.eval(`return !!__instr.store.doctorCall() && __instr.store.doctorCall().type === 'marker'`), 'Notarzt als Marker');
  ok(await ins.eval(`const q = (t) => [...document.querySelectorAll('.quickMarks .qMark')].find(b => b.textContent === t).classList; return q('Gut gemacht').contains('pos') && q('Nachbesprechen').contains('neg') && !q('HLW-Beginn').contains('pos') && !q('HLW-Beginn').contains('neg')`), 'Chips: grün/rot/neutral');
  await ins.tap(`$[...document.querySelectorAll('.quickMarks .qMark')].find(b => b.textContent === 'Gut gemacht')`); await sleep(200);
  await ins.tap(`$[...document.querySelectorAll('.quickMarks .qMark')].find(b => b.textContent === 'Nachbesprechen')`); await sleep(200);
  await ins.eval(`__instr.setRTab('ev')`); await sleep(300);
  ok(await ins.eval(`const e = [...document.querySelectorAll('.ev.marker')]; const f = (t) => e.find(x => x.textContent.includes(t)); return f('Gut gemacht')?.classList.contains('pos') && f('Nachbesprechen')?.classList.contains('neg') && getComputedStyle(f('Gut gemacht')).backgroundColor !== getComputedStyle(f('Nachbesprechen')).backgroundColor`), 'Journal: grün und rot');
  await ins.eval(`__instr.setRTab('mon')`); await sleep(200);
  // Senden-Knopf: feste Breite, die Übergangsleiste bleibt gleich lang, egal welche Beschriftung
  const widths = [];
  for (const l of ['Senden', 'Beim Einschalten senden', 'Übergang 120 s']) {
    await ins.eval(`document.querySelector('#send span:not(.badge)').textContent = ${JSON.stringify(l)}`); await sleep(50);
    widths.push(await ins.eval(`return Math.round(document.querySelector('#send').getBoundingClientRect().width) + '/' + Math.round(document.querySelector('#bottom .trans').getBoundingClientRect().width)`));
  }
  ok(new Set(widths).size === 1, `Senden-Knopf fest: ${widths.join(', ')}`);
  // Schnellwahl „Bearbeiten“: nur mit eigenen Zuständen; antippen = umbenennen/überschreiben/löschen
  await ins.eval(`__instr.setTab('quick')`); await sleep(300);
  ok(await ins.eval(`return !document.querySelector('.secHead .textBtn').offsetParent`), 'ohne eigene Zustände kein „Bearbeiten“');
  await ins.tap('.addCard'); await sleep(300);
  await ins.tap(`$[...document.querySelectorAll('#modal .mbtn')].find(b => b.textContent === 'OK')`); await sleep(300);
  await ins.tap(`$[...document.querySelectorAll('.secHead .textBtn')].find(b => b.offsetParent)`); await sleep(300);
  ok(await ins.eval(`return document.querySelector('.quickPage').classList.contains('editing') && getComputedStyle(document.querySelector('.card:not(.user)')).pointerEvents === 'none'`), 'Bearbeiten: Vorlagen gesperrt');
  await ins.tap('.card.user'); await sleep(300);
  await ins.eval(`const i = document.querySelector('#modal input[type=text]'); i.value = 'Mein Zustand'; i.dispatchEvent(new Event('input'))`);
  await ins.tap(`$[...document.querySelectorAll('#modal .mbtn')].find(b => b.textContent === 'Speichern')`); await sleep(300);
  ok(await ins.eval(`return [...document.querySelectorAll('.card.user h3')].map(x => x.textContent).join() === 'Mein Zustand'`), 'eigener Zustand umbenannt');
  await ins.tap('.card.user'); await sleep(300);
  await ins.tap(`$[...document.querySelectorAll('#modal .mbtn')].find(b => b.textContent === 'Löschen')`); await sleep(300);
  await ins.tap(`$[...document.querySelectorAll('#modal .mbtn')].find(b => b.textContent === 'Löschen')`); await sleep(300);
  ok(await ins.eval(`return !document.querySelector('.card.user') && !document.querySelector('.quickPage').classList.contains('editing') && !document.querySelector('.secHead .textBtn').offsetParent`), 'gelöscht: Bearbeiten beendet und ausgeblendet');
  console.log(`Marker-E2E: fails ${fails}`);
};
