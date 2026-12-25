// Darstellung des Instruktors: Hell (Standard), Dunkel, Systemeinstellungen – Umschalten, Merken, Kontrast aller Ansichten in beiden Designs
export default async ({ page, sleep }) => {
  let fails = 0, passes = 0;
  const ok = (c, m) => { if (c) passes++; else { fails++; console.log('  ✗', m); } };
  const dev = await page('/monitor', { w: 1180, h: 820 });
  for (const k of ['down', 'up']) { await dev.eval(`__sim.feed({kind:'${k}',control:'POWER',t:performance.now(),source:'mouse'})`); await sleep(150); }
  const ins = await page('/instructor.html', { w: 1180, h: 820, touch: true });
  const theme = () => ins.eval(`return document.documentElement.dataset.theme ?? 'light'`);
  const pick = async (t) => { await ins.eval(`document.querySelector('.themeSeg button[data-v=${t}]').click()`); await sleep(150); };
  const system = (v) => ins.s('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-color-scheme', value: v }] });

  console.log('1) Auswahl');
  await system('dark'); await sleep(200);
  ok(await theme() === 'light', 'Standard hell, auch wenn das System dunkel ist');
  const label = () => ins.eval(`return document.querySelector('.themeSeg [aria-pressed=true]').textContent`);
  await ins.press('#head .hd', 'Einrichten'); // every choice at one tap
  ok(await label() === 'Hell', '„Hell“ vorausgewählt');
  const seen = [];
  for (const t of ['dark', 'system', 'light']) { await ins.tap(`.themeSeg button[data-v=${t}]`); await sleep(150); seen.push(await label()); }
  ok(seen.join('|') === 'Dunkel|System|Hell', `alle drei zur Wahl (${seen.join('|')})`);
  await pick('system');
  ok(await theme() === 'dark', 'Systemeinstellungen: dunkel wie das System');
  await system('light'); await sleep(200);
  ok(await theme() === 'light', 'System wechselt auf hell: Instruktor folgt sofort');
  await pick('dark');
  ok(await theme() === 'dark' && await ins.eval(`return document.querySelector('meta[name=theme-color]').content === getComputedStyle(document.documentElement).getPropertyValue('--strip').trim()`), 'Dunkel, auch die Statusleiste');
  await ins.eval(`location.reload()`); await sleep(2500);
  await ins.press('#head .hd', 'Einrichten');
  ok(await theme() === 'dark' && await label() === 'Dunkel', 'nach Neuladen weiter dunkel');

  // every visible text against what is really behind it (nearest opaque background, translucent layers mixed in)
  const contrast = () => ins.eval(`
    const rgb = (c) => { const m = c.match(/[\\d.]+/g).map(Number); return [m[0], m[1], m[2], m[3] ?? 1]; };
    const lum = (c) => { const f = c.slice(0, 3).map((v) => { v /= 255; return v <= .03928 ? v / 12.92 : ((v + .055) / 1.055) ** 2.4; }); return .2126 * f[0] + .7152 * f[1] + .0722 * f[2]; };
    const mix = (a, b) => [0, 1, 2].map((i) => a[i] * a[3] + b[i] * (1 - a[3])).concat(1);
    const out = new Set();
    const w = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
    while (w.nextNode()) {
      const t = w.currentNode.textContent.trim(), e = w.currentNode.parentElement;
      if (!t || !e.offsetParent || e.closest('svg, option, .mon, video, script, style') || e.closest(':disabled, [aria-disabled=true], .dis, .off')) continue;
      const r = e.getBoundingClientRect();
      if (r.width < 2 || r.right < 0 || r.left > innerWidth || r.bottom < 0 || r.top > innerHeight) continue;
      const cs = getComputedStyle(e);
      if (cs.visibility === 'hidden') continue;
      let op = 1; const layers = []; let image = false;
      for (let x = e; x; x = x.parentElement) { const c = getComputedStyle(x); op *= Number(c.opacity); if (c.backgroundImage !== 'none') image = true; const b = rgb(c.backgroundColor); if (b[3] > 0) { layers.push(b); if (b[3] === 1) break; } }
      if (op < 1 || image) continue;
      let bg = [255, 255, 255, 1]; for (const l of layers.reverse()) bg = mix(l, bg);
      const fg = mix(rgb(cs.color), bg), a = lum(fg), b = lum(bg), k = (Math.max(a, b) + .05) / (Math.min(a, b) + .05);
      const px = parseFloat(cs.fontSize), need = px >= 24 || (px >= 18.6 && Number(cs.fontWeight) >= 700) ? 3 : 4.5;
      if (k < need - .05) out.add(k.toFixed(1) + ' „' + t.slice(0, 24) + '“ ' + (e.className || e.tagName) + ' < ' + (e.parentElement.className || e.parentElement.tagName));
    }
    return [...out].slice(0, 25);`);
  // type scale of index.html: words only in these sizes, larger ones only for measured values and signs; no weight above 700
  const sizes = () => ins.eval(`
    const out = new Set(), w = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
    while (w.nextNode()) {
      const t = w.currentNode.textContent.trim(), e = w.currentNode.parentElement;
      if (!t || !e.offsetParent || e.closest('svg, option, script, style')) continue;
      const cs = getComputedStyle(e), px = parseFloat(cs.fontSize), word = /\\p{L}{2}/u.test(t);
      if (!(word && !e.closest('.shBox.wide, .present') ? [12, 13, 14, 15, 16, 17, 18, 20, 22, 26] : [12, 13, 14, 15, 16, 17, 18, 20, 22, 26, 28]).includes(px) || Number(cs.fontWeight) > 700) out.add(px + '/' + cs.fontWeight + ' „' + t.slice(0, 24) + '“ ' + (e.className || e.tagName) + ' < ' + (e.parentElement.className || e.parentElement.tagName));
    }
    return [...out].slice(0, 25);`);
  const check = async (name) => {
    await sleep(350); await ins.shot(`dark_${name}.png`);
    const D = 'document.documentElement', bad = await contrast();
    await ins.eval(`delete ${D}.dataset.theme`); await sleep(60);
    bad.push(...(await contrast()).map((x) => 'hell ' + x), ...(await sizes()).map((x) => 'Schriftgröße ' + x));
    await ins.eval(`${D}.dataset.theme = 'dark'`);
    ok(!bad.length, `${name}: ${bad.join(' | ')}`);
  };

  console.log('2) Kontrast dunkel und hell');
  await sleep(2500); await ins.closeDrawer();
  await check('liste');
  await ins.press('.libRow'); await check('liste_gewaehlt');
  await ins.press('.filter .key', 'Verwalten'); await check('verwalten');
  await ins.press('#sheet .key', 'Neues Szenario');
  for (const n of ['1', '2', '3', '4']) { await ins.press('.edSteps button', n); await check(`editor${n}`); }
  await ins.eval(`document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }))`); await sleep(300);
  await ins.eval(`location.reload()`); await sleep(2500);
  await ins.prepare('Kammerflimmern nach'); await check('vorbereitung');
  for (const k of ['Figurant', 'Plenum', 'Einsatzmeldung']) { await ins.press('.briefs .key', k); await check(`zeigen_${k}`); await ins.closeDrawer(); }
  await ins.press('.prep .key', 'Alles zum Fall'); await check('fall'); await ins.closeDrawer();
  await ins.press('#startScenario', '', 1500);
  await ins.tap('.list .chk'); await check('ablauf');
  await ins.press('#markerBtn'); await check('merken'); await ins.press('.strip .pill', 'Gabe'); await check('gabe'); await ins.closeDrawer();
  await ins.press('.ways .go', 'Kollaps', 1200); await check('ablauf2');
  await ins.press('.pat');
  for (const t of await ins.eval(`return [...document.querySelectorAll('#sheet .shBody > .seg button')].map(b => b.textContent)`)) { await ins.press('#sheet .shBody > .seg button', t); await check(`patient_${t}`); }
  await ins.closeDrawer();
  await ins.press('.mon', '', 800); await check('monitorbild'); await ins.closeDrawer();
  for (const path of [['Fall nachlesen'], ['Phase wählen'], ['Störung einspielen'], ['Störung einspielen', 'Module, Akku, Papier'], ['Störung einspielen', 'Nachricht der Leitstelle'], ['Sensoren anlegen'], ['Journal und Ausdrucke']]) {
    await ins.drawer(...path); await check(path.at(-1).split(/[ ,]/)[0]); await ins.closeDrawer();
  }
  await ins.drawer('Szenario beenden'); await sleep(500); await check('abgleich');
  await ins.press('.foot .go', 'Zur Nachbesprechung');
  for (let i = 1; i <= 5; i++) { await check(`nachbesprechung${i}`); if (i < 5) await ins.press('.foot .go', 'Weiter'); }
  await ins.eval(`document.querySelectorAll('.deb .dbFold').forEach((d) => { d.open = true; })`); await check('nachbesprechung_offen');
  for (const t of await ins.eval(`return [...document.querySelectorAll('.deb .seg button')].filter(b => b.offsetParent).map(b => b.textContent)`)) { await ins.press('.deb .seg button', t); await check(`neben_${t}`); }
  await ins.press('.deb .seg button', 'Zeitachse');
  ok(await ins.eval(`const a = [...document.querySelectorAll('.dbTimeline li.alarm')]; return a.length > 0 && a.every(e => getComputedStyle(e).borderRightWidth === '0px')`), 'Alarmzeilen ohne den Rahmen der Alarmkarte');
  await ins.press('#head .hd', 'Mehr'); await check('mehr_nach'); await ins.press('#sheet .key', 'Teilnehmenden zeigen', 500); await check('teilnehmer');
  await ins.eval(`document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }))`); await sleep(300);
  await ins.finishExercise(); await check('frei');
  await ins.eval(`__instr.setDraft('hr', 90)`); await check('frei_entwurf');
  await ins.press('.freeWork .key', 'Rhythmus'); await check('rhythmus'); await ins.closeDrawer();
  await ins.press('.freeWork .key', 'Selten gebraucht'); await check('selten'); await ins.closeDrawer();
  await ins.resize(390, 844); await check('handy_frei');
  await ins.finishExercise('Szenariotraining'); await check('handy');
  console.log(`theme: ${passes} ok, ${fails} fehlgeschlagen`);
  if (fails) throw new Error(`${fails} Prüfungen fehlgeschlagen`);
};
