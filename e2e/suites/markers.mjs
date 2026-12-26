// „Merken“: ein Tipp hält den Zeitpunkt fest, die Bedeutung (Gut, Ansprechen, Gabe, Text) kommt danach oder nach der Übung
export default async ({ page, sleep }) => {
  let fails = 0;
  const ok = (c, m) => { console.log(c ? 'ok  ' : 'FAIL', m); if (!c) fails++; };
  const ins = await page('/instructor.html?start=frei', { w: 1180, h: 820, touch: true });
  await ins.eval(`localStorage.clear(); location.reload()`); await sleep(2000);
  const marks = () => ins.eval(`return __instr.store.list().filter(i => i.type === 'marker')`);
  const strip = () => ins.eval(`const s = document.querySelector('.strip'); return [s.dataset.show, s.querySelector('span')?.textContent ?? '', [...s.querySelectorAll('.pill')].map(b => b.textContent).join('|')]`);
  const footPos = () => ins.eval(`return JSON.stringify([...document.querySelectorAll('.merk, .strip, .ways')].map(e => { const r = e.getBoundingClientRect(); return [r.left, r.top, r.width, r.height].map(Math.round); }))`);
  await ins.tap('.say h2'); await sleep(900); // first touch: fullscreen
  const p0 = await footPos();

  const t = await ins.eval(`return __instr.tNow()`);
  await ins.tap('#markerBtn'); await sleep(500);
  ok((await marks()).length === 1 && Math.abs((await marks())[0].at - t) < 800, 'ein Tipp: Marke mit diesem Zeitpunkt');
  let s = await strip();
  ok(s[0] === 'mark' && /^\d+:\d\d gemerkt$/.test(s[1]) && s[2] === 'Gut|Ansprechen|Gabe|Text', `Leiste: ${s.join(' / ')}`);
  ok(await ins.eval(`return document.querySelector('#modal').hidden && document.querySelector('#sheet').hidden`), 'kein Fenster im Weg');
  ok(await footPos() === p0, 'Fußleiste bleibt an ihrem Platz');
  await ins.shot('mark.png');
  await sleep(1200);
  await ins.press('.strip .pill', 'Gabe');
  ok(await ins.eval(`return document.querySelector('#sheet p').textContent.startsWith('Gilt ab ')`), 'Gabe: Schublade nennt den Zeitpunkt der Marke');
  const drugs = await ins.eval(`return [...document.querySelectorAll('#sheet .grid2 .key')].map(b => b.textContent)`);
  ok(drugs.length >= 6 && new Set(drugs).size === drugs.length, `Gaben: ${drugs.length}`);
  await ins.press('#sheet .key', drugs[0]);
  let m = (await marks())[0];
  ok(m.text.includes(drugs[0]) && Math.abs(m.at - t) < 800, `Gabe zur Marke, Zeitpunkt bleibt (${m.text})`);
  ok((await strip())[2].includes(drugs[0]), 'Leiste zeigt die Gabe');
  await ins.press('.strip .pill', 'Gut');
  ok((await marks()).length === 1 && await ins.eval(`return document.querySelector('.strip .pill').getAttribute('aria-pressed')`) === 'true', 'Gut dazu: weiter dieselbe Marke');

  // own text and ready-made notes
  await ins.tap('#markerBtn'); await ins.press('.strip .pill', 'Text');
  ok(await ins.eval(`return document.activeElement?.id`) === 'markText', 'Text: Eingabefeld hat den Fokus');
  await ins.type('Thoraxdrainage'); await sleep(100); await ins.press('#sheet .key', 'Notiz speichern');
  await ins.note('Rhythmuskontrolle');
  await ins.tap('#markerBtn'); await sleep(500);
  await ins.press('.strip .pill', 'Ansprechen');
  const l = (await marks()).sort((a, b) => a.at - b.at).map((x) => x.text);
  ok(l.length === 4 && l[1].includes('Thoraxdrainage') && l[2].includes('Rhythmuskontrolle'), `Journal: ${JSON.stringify(l)}`);
  const sug = await ins.eval(`document.querySelectorAll('.strip .pill')[3].click(); const t = [...document.querySelectorAll('#sheet .sugg .key')].map(b => b.textContent); document.querySelector('.shClose').click(); return t`);
  ok(sug.length >= 15 && new Set(sug).size === sug.length, `Vorschläge: ${sug.length}, jeder genau einmal`);
  // emergency doctor called is a note like any other
  await ins.note('Notarzt alarmiert');
  ok(await ins.eval(`return __instr.store.doctorCall()?.type === 'marker'`), 'Notarzt als Notiz erkannt');

  // journal: tone as colour
  await ins.drawer('Journal und Ausdrucke');
  ok(await ins.eval(`const e = [...document.querySelectorAll('#sheet .ev.marker')]; const pos = e.find(x => x.classList.contains('pos')), neg = e.find(x => x.classList.contains('neg')); return !!pos && !!neg && getComputedStyle(pos).backgroundColor !== getComputedStyle(neg).backgroundColor`), `Journal ${await ins.eval(`return [...document.querySelectorAll('#sheet .ev.marker')].map(e => e.className + ':' + e.textContent).join(' | ')`)}: gut und ansprechen in eigener Farbe`);
  await ins.closeDrawer();

  // own states: save, rename, delete
  await ins.press('.freeWork .key', 'Rhythmus');
  ok(!(await ins.eval(`return [...document.querySelectorAll('#sheet .key')].some(b => b.textContent === 'Eigene bearbeiten')`)), 'ohne eigene Zustände kein „Eigene bearbeiten“');
  await ins.press('#sheet .key', 'Zustand speichern'); await ins.press('#modal .mbtn', 'OK');
  await ins.press('#sheet .key', 'Eigene bearbeiten'); await ins.press('#sheet .key', 'Eigener Zustand 1');
  await ins.eval(`const i = document.querySelector('#modal input[type=text]'); i.value = 'Mein Zustand'; i.dispatchEvent(new Event('input'))`);
  await ins.press('#modal .mbtn', 'Speichern');
  ok(await ins.eval(`return [...document.querySelectorAll('#sheet .key b')].map(x => x.textContent).join()`) === 'Mein Zustand', 'eigener Zustand umbenannt');
  await ins.press('#sheet .key', 'Mein Zustand'); await ins.press('#modal .mbtn', 'Löschen'); await ins.press('#modal .mbtn', 'Löschen');
  await ins.closeDrawer();
  await ins.press('.freeWork .key', 'Rhythmus');
  ok(!(await ins.eval(`return document.querySelector('#sheet').textContent.includes('Mein Zustand')`)), 'gelöscht');
  await ins.closeDrawer();
  console.log(`Marken-E2E: fails ${fails}`);
  if (fails) throw new Error(fails + ' failed');
};
