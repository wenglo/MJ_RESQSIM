// Barrierefreiheit: Drehregler im Instruktor per Tastatur (Pfeile, Bild auf/ab, Pos1/Ende) bedienbar, mit Rolle und Wertangaben
export default async ({ page, sleep }) => {
  let fails = 0;
  const ok = (c, m) => { console.log(c ? 'ok  ' : 'FAIL', m); if (!c) fails++; };
  const ins = await page('/instructor.html?start=frei', { w: 1180, h: 820 });
  await sleep(1500);
  const key = async (k, code = k) => { await ins.s('Input.dispatchKeyEvent', { type: 'keyDown', key: k, code, ...(k === 'Enter' ? { text: '\r' } : {}), windowsVirtualKeyCode: { ArrowUp: 38, ArrowDown: 40, PageUp: 33, End: 35, Escape: 27, Enter: 13, ' ': 32 }[k] ?? 0 }); await ins.s('Input.dispatchKeyEvent', { type: 'keyUp', key: k, code }); await sleep(120); };
  // Regler: Wert und Tastatur
  for (let i = 0; i < 60 && !(await ins.eval(`return !!document.querySelector('.tile.sp .dial')`)); i++) await sleep(250); // slow start under load
  await ins.eval(`document.querySelector('.tile.sp .dial').focus()`);
  const a = await ins.eval(`const d = document.querySelector('.tile.sp .dial'); return [d.getAttribute('aria-valuenow'), d.getAttribute('aria-valuetext'), d.getAttribute('tabindex')]`);
  ok(a[0] === '97' && a[1] === '97 %' && a[2] === '0', `SpO₂-Regler: ${JSON.stringify(a)}`);
  await key('ArrowUp'); await key('ArrowUp');
  ok(await ins.eval(`return document.querySelector('.tile.sp .val').textContent`) === '99', 'Pfeil hoch ×2 → 99');
  await key('PageDown');
  ok(await ins.eval(`return document.querySelector('.tile.sp .dial').getAttribute('aria-valuenow')`) === '89', 'Bild ab → 89');
  await key('End');
  ok(await ins.eval(`return document.querySelector('.tile.sp .val').textContent`) === '100', 'Ende → 100');
  const bp = await ins.eval(`return document.querySelector('.tile.bp .dial').getAttribute('aria-valuetext')`);
  ok(bp === '128 mmHg / 82 mmHg', `Blutdruck: ${bp}`);
  // Dialog: Escape schließt, Fokus zurück
  await ins.eval(`document.querySelector('#markerBtn').focus()`);
  await key('Enter'); await sleep(200);
  ok(!(await ins.eval(`return document.querySelector('#modal').hidden`)), 'Marker-Dialog per Enter');
  ok(await ins.eval(`return document.querySelector('#modal').contains(document.activeElement)`), 'Fokus im Dialog');
  ok(await ins.eval(`return document.querySelector('#modal .box').getAttribute('aria-labelledby') === 'modalTitle'`), 'Dialog benannt');
  await key('Escape');
  ok(await ins.eval(`return document.querySelector('#modal').hidden`), 'Escape schließt');
  ok(await ins.eval(`return document.activeElement?.id`) === 'markerBtn', 'Fokus zurück auf Marker');
  // Rhythmus-Karte per Tastatur
  await ins.eval(`__instr.setTab('quick')`); await sleep(250);
  await ins.eval(`[...document.querySelectorAll('.qRhythm')].find(c => c.textContent.startsWith('Sinusbrady')).focus()`);
  await key('Enter'); await sleep(300);
  ok(await ins.eval(`return document.querySelector('.tile.hf .val').textContent`) === '45', 'Rhythmus „Sinusbrady“ per Enter als Entwurf (HF 45)');
  // Reiter
  const tabs = await ins.eval(`return [...document.querySelectorAll('.rtabs > button')].map(b => b.getAttribute('role') + ':' + b.getAttribute('aria-selected'))`);
  ok(tabs.every((t) => t.startsWith('tab:')) && tabs.filter((t) => t.endsWith('true')).length === 1, `Reiter: ${tabs.join(' ')}`);
  console.log(`A11y-E2E: fails ${fails}`);
};
