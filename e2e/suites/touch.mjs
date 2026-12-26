// Instruktor am iPad: Tippflächen groß genug, Safaris ✕ und die Wischzone am unteren Rand frei, Wischen verlässt die App nicht
export default async ({ page, sleep }) => {
  let fails = 0, passes = 0;
  const ok = (c, m) => { if (c) passes++; else { fails++; console.log('  ✗', m); } };
  const dev = await page('/monitor', { w: 1180, h: 820 });
  for (const k of ['down', 'up']) { await dev.eval(`__sim.feed({kind:'${k}',control:'POWER',t:performance.now(),source:'mouse'})`); await sleep(150); }
  const ins = await page('/instructor.html?start=frei', { w: 1180, h: 820, touch: true });
  await ins.eval(`document.body.classList.add('hub')`); await sleep(3000);
  await ins.s('Emulation.setSafeAreaInsetsOverride', { insets: { bottom: 20 } }); // home indicator of the iPad
  const touch = (type, x, y) => ins.s('Input.dispatchTouchEvent', { type, touchPoints: type === 'touchEnd' ? [] : [{ x, y }] });
  for (const [w, h, fs] of [[1180, 820, true], [820, 1180, true], [1180, 690, false], [390, 844, false]]) {
    const tag = `${w}x${h}${fs ? ' Vollbild' : ''}`;
    await ins.resize(w, h); await ins.eval(`document.body.toggleAttribute('data-fs', ${fs}); dispatchEvent(new Event('resize'))`); await sleep(400);
    // checkboxes count with their whole row, sliders with their row
    const small = async (name, min = 44) => { await sleep(200); const bad = await ins.eval(`const out = new Set(); for (const e of document.querySelectorAll('button, select, summary, label.sw, textarea, input:not([type=checkbox]):not([type=file])')) {
      if (!e.offsetParent || getComputedStyle(e).visibility !== 'visible' || (!document.querySelector('#sheet').hidden && !e.closest('#sheet'))) continue; const r = e.getBoundingClientRect(); if (r.width < 2 || r.bottom < 0 || r.top > innerHeight) continue; if (r.height < ${min} - .5 || r.width < 40) out.add((e.className || e.id || e.tagName) + ' „' + e.textContent.trim().slice(0, 16) + '“ ' + Math.round(r.width) + '×' + Math.round(r.height)); } return [...out]`);
      ok(!bad.length, `${tag} ${name}: Tippflächen unter ${min} px: ${bad.slice(0, 8).join(', ')}`);
      const low = await ins.eval(`return [...document.querySelectorAll('.foot button')].filter(e => e.offsetParent && innerHeight - e.getBoundingClientRect().bottom < 20).map(e => e.textContent.slice(0, 20) + ' ' + Math.round(innerHeight - e.getBoundingClientRect().bottom)).join(', ')`);
      if (w > 500) ok(!low, `${tag} ${name}: Tasten in der Wischzone: ${low}`);
      if (fs) ok(await ins.eval(`return [...document.querySelectorAll('button, select')].filter(e => e.offsetParent && document.querySelector('#sheet').hidden).every(e => { const r = e.getBoundingClientRect(); return r.left >= 82 || r.top >= 74 || r.bottom <= 26; })`), `${tag} ${name}: Platz für Safaris ✕ bleibt frei`); };
    await small('freie Übung');
    await ins.press('.freeWork .key', 'Rhythmus'); await small('Rhythmus'); await ins.closeDrawer();
    for (const p of [['Störung einspielen', 'Sensor'], ['Störung einspielen', 'Module'], ['Störung einspielen', 'Nachricht'], ['Journal']]) { await ins.drawer(...p); await small(p.join(' › '), 40); }
    await ins.closeDrawer();
    await ins.press('#markerBtn'); await small('Merken'); await ins.press('.strip .pill', 'Gabe'); await small('Gabe'); await ins.closeDrawer();
    await ins.finishExercise('Szenariotraining'); await small('Liste');
    await ins.prepare('Kammerflimmern nach'); await small('Vorbereitung');
    await ins.press('#startScenario', '', 1200); await small('Szenario');
    await ins.press('.pat'); await small('Patient ändern'); await ins.press('#sheet .seg button', 'Werte'); await small('Werte'); await ins.closeDrawer();
    await ins.drawer('Szenario beenden'); await small('Abgleich');
    await ins.press('.foot .go', 'Zur Nachbesprechung'); await small('Nachbesprechung');
    await ins.finishExercise();
  }
  // swiping over the foot must not trigger the browser's „back“
  await ins.resize(1180, 820);
  await touch('touchStart', 400, 780); await touch('touchMove', 600, 774); await sleep(60); await touch('touchMove', 900, 760); await touch('touchEnd'); await sleep(500);
  ok(await ins.eval(`return location.pathname`) === '/instructor.html' && await ins.mode() === 'free', 'Wischen über die Fußleiste verlässt die App nicht');
  console.log(`touch: ${passes} ok, ${fails} Fehler`);
  if (fails) throw new Error(`${fails} Prüfungen fehlgeschlagen`);
};
