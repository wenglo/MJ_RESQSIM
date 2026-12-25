// Instruktor am iPad: Tippflächen groß genug, Safaris ✕ und die Wischzone am unteren Rand frei, Schieberegler folgen dem Finger
export default async ({ page, sleep }) => {
  let fails = 0, passes = 0;
  const ok = (c, m) => { if (c) passes++; else { fails++; console.log('  ✗', m); } };
  const dev = await page('/monitor', { w: 1180, h: 820 });
  for (const k of ['down', 'up']) { await dev.eval(`__sim.feed({kind:'${k}',control:'POWER',t:performance.now(),source:'mouse'})`); await sleep(150); }
  const ins = await page('/instructor.html?start=frei', { w: 1180, h: 820, touch: true });
  await ins.eval(`document.body.classList.add('hub')`); await sleep(3000);
  const click = (s) => ins.eval(`document.querySelector(${JSON.stringify(s)}).click()`);
  const touch = (type, x, y) => ins.s('Input.dispatchTouchEvent', { type, touchPoints: type === 'touchEnd' ? [] : [{ x, y }] });
  for (const [w, h, fs] of [[1180, 820, true], [820, 1180, true], [1180, 820, false]]) {
    const tag = `${w}x${h}${fs ? ' Vollbild' : ''}`;
    await ins.resize(w, h); await ins.eval(`document.body.toggleAttribute('data-fs', ${fs}); dispatchEvent(new Event('resize'))`); await sleep(400);
    // minimum height; switches count with their whole row, dense lists on low screens may go down to 38 px
    const small = async (name, min) => { await sleep(250); const bad = await ins.eval(`const out = new Set(); for (const e of document.querySelectorAll('.tabs button, #main button, #main select, #main summary, #main label.sw, #right button, #right label.sw, #right select, #bottom button, #modal button')) {
      if (!e.offsetParent) continue; const r = e.getBoundingClientRect(); if (r.width < 2 || r.bottom < 0 || r.top > innerHeight) continue; if (r.height < ${min} - .5 || r.width < 40) out.add((e.className || e.id || e.tagName) + ' „' + e.textContent.trim().slice(0, 16) + '“ ' + Math.round(r.width) + '×' + Math.round(r.height)); } return [...out]`);
      ok(!bad.length, `${tag} ${name}: Tippflächen unter ${min} px: ${bad.slice(0, 8).join(', ')}`); };
    await ins.eval(`__instr.setTab('vital')`); await ins.eval(`__instr.setRTab('mon')`); await small('Vitalwerte', 44);
    for (const d of ['sen', 'ibp', 'tech', 'web', 'ev']) { await ins.eval(`__instr.setRTab('${d}')`); await small(d, 40); }
    await ins.eval(`__instr.setTab('quick')`); await small('EKG', 38);
    await click('#markerBtn'); await small('Marker', 40); await click('#modal .actions button');
    await ins.eval(`__instr.setTab('scen')`); await small('Bibliothek', 38);
    ok(await ins.eval(`return [...document.querySelectorAll('.tabs button')].filter(e => e.offsetParent).every(e => e.getBoundingClientRect().height >= 47)`), `${tag}: Tabs mindestens 47 px hoch`);
    if (fs) ok(await ins.eval(`return [...document.querySelectorAll('button, select')].filter(e => e.offsetParent).every(e => { const r = e.getBoundingClientRect(); return r.left >= 82 || r.top >= 74 || r.bottom <= 26; })`), `${tag}: Platz für Safaris ✕ bleibt frei`);
    // transition slider: above the swipe area of iPadOS, follows the finger from anywhere on the bar
    await ins.eval(`__instr.setTab('vital'); __instr.setDraft('hr', 90); window.__chg = 0; const t = document.querySelector('.trans input'); t.value = '0'; t.dispatchEvent(new Event('input')); t.onchange = () => window.__chg++`); await sleep(150);
    const r = await ins.eval(`const r = document.querySelector('.trans input').getBoundingClientRect(); return { l: r.left, r: r.right, t: r.top, b: r.bottom, h: innerHeight }`);
    ok(r.h - r.b >= 17, `${tag}: Übergangsregler endet über der Wischzone (${Math.round(r.h - r.b)} px)`);
    ok(r.b - r.t >= 40, `${tag}: Übergangsregler hoch genug (${Math.round(r.b - r.t)} px)`);
    const y = (r.t + r.b) / 2, val = () => ins.eval(`return [Number(document.querySelector('.trans input').value), window.__chg, Number(document.querySelector('.trans input').max)]`);
    await touch('touchStart', r.l + 20, y); await touch('touchMove', (r.l + r.r) / 2, y - 6); await sleep(60);
    const mid = await val(); await touch('touchMove', r.r - 4, y - 30); await touch('touchEnd'); await sleep(80); const end = await val();
    ok(mid[0] > 0 && mid[0] < mid[2] && mid[1] === 0, `${tag}: Ziehen folgt dem Finger (${mid})`);
    ok(end[0] === end[2] && end[1] === 1, `${tag}: bis zum Ende gezogen, ein „change“ (${end})`);
    await touch('touchStart', r.l + 20, y); await touch('touchEnd'); await sleep(80);
    ok((await val())[0] === 0, `${tag}: Tippen auf die Leiste setzt den Wert`);
    ok(await ins.eval(`const e = new Event('touchstart', { bubbles: true, cancelable: true }); const i = document.querySelector('.trans input'), b = i.getBoundingClientRect(); Object.defineProperty(e, 'touches', { value: [{ clientX: b.left + 30, clientY: b.top + 10, identifier: 1 }] }); i.dispatchEvent(e); const u = new Event('touchend', { bubbles: true }); Object.defineProperty(u, 'touches', { value: [] }); i.dispatchEvent(u); return e.defaultPrevented`), `${tag}: Berührung bleibt beim Regler (Safari zieht nicht die Seite weg)`);
  }
  console.log(`touch: ${passes} ok, ${fails} Fehler`);
  if (fails) throw new Error(`${fails} Prüfungen fehlgeschlagen`);
};
