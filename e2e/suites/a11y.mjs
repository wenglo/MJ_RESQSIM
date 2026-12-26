// Tastatur und Vorlesen im Instruktor: Werte, Schublade und Dialog mit Fokus, Zustände der Schalter
export default async ({ page, sleep }) => {
  let fails = 0;
  const ok = (c, m) => { console.log(c ? 'ok  ' : 'FAIL', m); if (!c) fails++; };
  await page('/monitor', { w: 900, h: 700 }); // a scenario starts only with a monitor
  const ins = await page('/instructor.html?start=frei', { w: 1180, h: 820 });
  await sleep(1500);
  const key = async (k, code = k) => { const p = { key: k, code, windowsVirtualKeyCode: { Escape: 27, Enter: 13, Tab: 9 }[k] ?? 0 }; await ins.s('Input.dispatchKeyEvent', { type: 'keyDown', ...p, ...(k === 'Enter' ? { text: '\r' } : {}) }); await ins.s('Input.dispatchKeyEvent', { type: 'keyUp', ...p }); await sleep(150); };
  const focused = () => ins.eval(`const e = document.activeElement; return e?.id || e?.getAttribute('aria-label') || e?.textContent.trim()`);
  // values
  for (let i = 0; i < 60 && !(await ins.eval(`return !!document.querySelector('.v[data-key=hr]')`)); i++) await sleep(250); // slow start under load
  await ins.eval(`document.querySelector('.v[data-key=hr] button[aria-label="HF höher"]').focus()`);
  await key('Enter'); await key('Enter');
  ok(await ins.eval(`return document.querySelector('.v[data-key=hr] b').textContent`) === '82', 'HF höher ×2 per Enter → 82');
  // drawer: focus goes in, Escape closes it, focus comes back; a way back inside
  await ins.eval(`[...document.querySelectorAll('.freeWork .key')].find(b => b.textContent === 'Selten gebraucht').focus()`);
  await key('Enter');
  ok(await ins.eval(`const s = document.querySelector('#sheet'); return !s.hidden && s.contains(document.activeElement)`), 'Schublade per Enter, Fokus darin');
  ok(await ins.eval(`const b = document.querySelector('#sheet [role=dialog]'); return document.getElementById(b.getAttribute('aria-labelledby')).textContent`) === 'Selten gebraucht', 'Schublade benannt');
  await ins.press('#sheet .key', 'EKG');
  ok(await ins.eval(`return document.querySelector('#sheetTitle').textContent === 'EKG' && !document.querySelector('.shBack').hidden && document.querySelector('.shBack').getAttribute('aria-label') === 'Zurück'`), 'nächste Ebene mit „Zurück“');
  await key('Escape');
  ok(await ins.eval(`return document.querySelector('#sheet').hidden`), 'Escape schließt die Schublade');
  ok(await focused() === 'Selten gebraucht', `Fokus zurück auf der Taste (${await focused()})`);
  // rhythm by keyboard
  await ins.press('.freeWork .key', 'Rhythmus');
  await ins.eval(`document.querySelector('#sheet [data-rhythm=SB]').focus()`);
  await key('Enter');
  ok(await ins.eval(`return document.querySelector('#sheet [data-rhythm=SB]').getAttribute('aria-pressed') === 'true' && document.activeElement.dataset.rhythm === 'SB'`), 'Rhythmus per Enter gewählt, Fokus bleibt darauf');
  await key('Escape');
  ok(await ins.eval(`return document.querySelector('.v[data-key=hr] b').textContent`) === '45', 'Sinusbradykardie als Entwurf (HF 45)');
  // marking: one key, the meaning as switches, what happened is read out
  await ins.eval(`document.querySelector('#markerBtn').focus()`);
  await key('Enter');
  ok(await ins.eval(`const s = document.querySelector('.strip'); return s.getAttribute('role') === 'status' && s.dataset.show === 'mark' && s.textContent.includes('gemerkt')`), 'Merken per Enter, Bestätigung als Statusmeldung');
  await ins.eval(`[...document.querySelectorAll('.strip .pill')].find(b => b.textContent === 'Gut').focus()`); await key('Enter');
  ok(await ins.eval(`return document.querySelector('.strip .pill').getAttribute('aria-pressed')`) === 'true', '„Gut“ als gedrückter Schalter');
  // dialog
  await ins.finishExercise('Szenariotraining');
  await ins.press('.libRow', 'Bradykardie');
  const rows = await ins.eval(`return [...document.querySelectorAll('.libRow')].map(b => b.getAttribute('aria-pressed'))`);
  ok(rows.length > 50 && rows.filter((x) => x === 'true').length === 1 && rows.every(Boolean), 'Liste: genau ein Szenario gewählt');
  await ins.eval(`[...document.querySelectorAll('.filter .key')].find(b => b.textContent === 'Verwalten').focus()`); await key('Enter');
  ok(await ins.eval(`const m = document.querySelector('#modal:not([hidden]), #sheet:not([hidden])'); return !!m && m.contains(document.activeElement)`), 'Verwalten: Fokus darin');
  await key('Escape');
  ok(await ins.eval(`return document.querySelector('#modal').hidden && document.querySelector('#sheet').hidden`), 'Escape schließt');
  ok((await focused())?.startsWith('Szenarien anlegen'), `Fokus zurück (${(await focused())?.slice(0, 40)})`);
  // every control has a name
  const nameless = async () => ins.eval(`return [...document.querySelectorAll('button, select, input, textarea')].filter(e => e.offsetParent && !(e.textContent.trim() || e.getAttribute('aria-label') || e.labels?.length || e.placeholder)).map(e => e.outerHTML.slice(0, 80))`);
  const bad = [...await nameless()];
  await ins.startCase('Bradykardie'); bad.push(...await nameless());
  ok(!bad.length, `jedes Bedienelement hat einen Namen: ${bad.join(' | ')}`);
  await ins.eval(`document.querySelector('.chk').focus()`); await key('Enter');
  ok(await ins.eval(`return document.querySelector('.chk').getAttribute('aria-pressed') === 'true' && document.activeElement.classList.contains('chk')`), 'Maßnahme per Enter abgehakt, Fokus bleibt');
  ok((await ins.eval(`return document.querySelector('#head .sr').textContent`)).startsWith('Phase 1 von '), 'Phase wird vorgelesen');
  console.log(`A11y-E2E: fails ${fails}`);
  if (fails) throw new Error(fails + ' failed');
};
