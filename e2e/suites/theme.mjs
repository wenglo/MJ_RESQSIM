// Darstellung des Instruktors: Hell (Standard), Dunkel, Systemeinstellungen – Umschalten, Merken, Kontrast aller Ansichten in beiden Designs
export default async ({ page, sleep }) => {
  let fails = 0, passes = 0;
  const ok = (c, m) => { if (c) passes++; else { fails++; console.log('  ✗', m); } };
  const dev = await page('/monitor', { w: 1180, h: 820 });
  for (const k of ['down', 'up']) { await dev.eval(`__sim.feed({kind:'${k}',control:'POWER',t:performance.now(),source:'mouse'})`); await sleep(150); }
  const ins = await page('/instructor.html?start=frei', { w: 1180, h: 820, touch: true });
  const theme = () => ins.eval(`return document.documentElement.dataset.theme ?? 'light'`);
  const pick = async (t) => { await ins.eval(`const b = document.querySelector('#themeBtn'); for (let i = 0; i < 3 && b.dataset.choice !== '${t}'; i++) b.click();`); await sleep(150); };
  const system = (v) => ins.s('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-color-scheme', value: v }] });

  console.log('1) Auswahl');
  await system('dark'); await sleep(200);
  ok(await theme() === 'light', 'Standard hell, auch wenn das System dunkel ist');
  const label = () => ins.eval(`return document.querySelector('#themeBtn .alt .on').textContent`);
  ok(await label() === 'Hell', '„Hell“ vorausgewählt');
  // key in the bottom bar: one tap = next, no menu, nothing in the bar moves
  const seen = [], pos = [];
  for (let i = 0; i < 4; i++) { seen.push(await label()); pos.push(await ins.eval(`return [...document.querySelectorAll('.barL > *, .barR > *')].map(e => Math.round(e.getBoundingClientRect().x)).join()`)); await ins.tap('#themeBtn'); await sleep(150); }
  ok(seen.join('|') === 'Hell|Dunkel|System|Hell' && await ins.eval(`return document.querySelector('#modal').hidden`), `Durchschalten ohne Fenster (${seen.join('|')})`);
  ok(new Set(pos).size === 1, `Leiste bleibt beim Umschalten stehen (${pos.join(' / ')})`);
  await pick('system');
  ok(await theme() === 'dark', 'Systemeinstellungen: dunkel wie das System');
  await system('light'); await sleep(200);
  ok(await theme() === 'light', 'System wechselt auf hell: Instruktor folgt sofort');
  await pick('dark');
  ok(await theme() === 'dark' && await ins.eval(`return document.querySelector('meta[name=theme-color]').content === getComputedStyle(document.documentElement).getPropertyValue('--strip').trim()`), 'Dunkel, auch die Statusleiste');
  await ins.eval(`location.reload()`); await sleep(2500);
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
      if (!(word ? [12, 13, 14, 16, 18] : [12, 13, 14, 15, 16, 17, 18, 20, 22, 26, 28]).includes(px) || Number(cs.fontWeight) > 700) out.add(px + '/' + cs.fontWeight + ' „' + t.slice(0, 24) + '“ ' + (e.className || e.tagName) + ' < ' + (e.parentElement.className || e.parentElement.tagName));
    }
    return [...out].slice(0, 25);`);
  const check = async (name) => { await sleep(350); await ins.shot(`dark_${name}.png`); const bad = await contrast(); const D = 'document.documentElement'; await ins.eval(`delete ${D}.dataset.theme`); await sleep(60); bad.push(...(await contrast()).map((x) => 'hell: ' + x)); await ins.eval(`${D}.dataset.theme = 'dark'`); ok(!bad.length, `${name}: zu wenig Kontrast\n      ${bad.join('\n      ')}`); if (name !== 'handy') { const odd = await sizes(); ok(!odd.length, `${name}: Schrift außerhalb der Größenstufen\n      ${odd.join('\n      ')}`); } };
  console.log('2) Kontrast dunkel und hell');
  await sleep(3000);
  const I = (x) => ins.eval(`__instr.${x}`);
  const click = (sel) => ins.eval(`document.querySelector(${JSON.stringify(sel)}).click()`);
  await I(`setTab('vital')`); await check('vital_dev');
  // „Einstellungen“ in short pages: nothing to scroll on a tablet, so nothing can move under the finger
  for (const d of ['sen', 'ibp', 'tech', 'web']) {
    await I(`setRTab('${d}')`); await check(`geraet_${d}`);
    ok(await ins.eval(`const b = document.querySelector('#rightBody'); return b.scrollHeight <= b.clientHeight + 1`), `Einstellungen/${d} ohne Scrollen`);
  }
  await I(`setTab('quick')`); await I(`setRTab('mon')`); await check('ekg');
  await click('.rareBtn'); await check('weitere'); await click('#modal .actions button');
  await click('#markerBtn'); await check('marker'); ok(await ins.eval(`const b = document.querySelector('#modal .box'); return b.scrollHeight <= b.clientHeight + 1`), 'Marker-Fenster ohne Scrollen'); await click('#modal .actions button');
  await I(`setTab('scen')`); await check('bibliothek');
  await ins.eval(`[...document.querySelectorAll('.libRow')][0].click()`); await check('start');
  for (const k of ['info', 'dispatch', 'figurant', 'plenum']) { await ins.eval(`[...document.querySelectorAll('.infoTabs [data-kind=${k}]')].at(-1).click()`); await check(k); }
  await click('.present .backBtn'); await click('.startBtn'); await sleep(1500);
  await ins.eval(`document.querySelectorAll('.chk')[0].click()`); await check('ablauf');
  await ins.eval(`document.querySelector('.goBtn').click()`); await sleep(1200); await I(`setRTab('ev')`); await check('ablauf2_journal');
  await click('.nextBox .saver.life'); await check('saver'); await click('.present .backBtn');
  await click('.runHead .endBtn'); await sleep(200); await ins.eval(`[...document.querySelectorAll('#modal .mbtn')].find(b => b.textContent === 'Beenden').click()`); await sleep(700);
  await I(`setTab('debrief')`); await check('debriefing');
  for (let i = 0; i < 40 && !(await ins.eval(`return document.querySelectorAll('.ev.alarm, .dbTimeline li.alarm').length`)); i++) await sleep(250); // first alarm
  ok(await ins.eval(`const a = [...document.querySelectorAll('.ev.alarm, .dbTimeline li.alarm')]; return a.length > 0 && a.every(e => getComputedStyle(e).borderRightWidth === '0px')`), 'Alarmzeilen ohne den roten Rahmen der Alarmkarte');
  await ins.eval(`document.querySelectorAll('.dbStepper button')[2].click()`); await sleep(200);
  const more = await ins.eval(`const m = document.querySelector('#main'); return m.scrollHeight - m.clientHeight`); ok(more <= 1, `Analyse ohne Scrollen (${more} px)`);
  for (const i of [1, 2, 4]) { await ins.eval(`document.querySelectorAll('.dbStepper button')[${i}].click()`); await check(`debriefing${i + 1}`); }
  await ins.eval(`document.querySelectorAll('.dbStepper button')[2].click(); document.querySelectorAll('.dbStep .dbFold').forEach((d) => { d.open = true; })`); await check('debriefing3_offen');
  await click('.dbView [data-view=data]'); await check('daten');
  await click('.dbView [data-view=time]'); await check('zeitachse');
  await click('.dbMore'); await check('debriefing_menue');
  await ins.eval(`[...document.querySelectorAll('button')].find(b => b.textContent.startsWith('Teilnehmern zeigen')).click()`); await check('teilnehmer'); await ins.eval(`document.querySelector('.dbPresent .backBtn').click()`);
  await I(`setTab('scen')`); await check('auswertung');
  await I(`scen.reset()`); await I(`setTab('scen')`); await sleep(300);
  await click('.libMore'); await sleep(200); await click('#modal .newSc'); await sleep(400); await ins.eval(`document.querySelectorAll('.scEd details').forEach(d => { d.open = true; })`); await check('editor');
  await ins.resize(390, 844); await ins.eval(`location.reload()`); await sleep(2500); await check('handy');
  console.log(`theme: ${passes} ok, ${fails} fehlgeschlagen`);
  if (fails) throw new Error(`${fails} Prüfungen fehlgeschlagen`);
};
