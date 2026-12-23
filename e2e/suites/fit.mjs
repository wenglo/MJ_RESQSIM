// Alle mitgelieferten Szenarien passen ohne Scrollen auf das Tablet: Startseite und jede Phase des Ablaufs
// (Team NKV, damit alle Maßnahmen erwartet werden), iPad 10,9"/11" quer und hoch – als App vom Home-Bildschirm (volle
// Höhe abzüglich Statusleiste) und in Safari mit Adress- und Tableiste (≈ 130 pt weniger). FIT_SIZES überschreibt die Größen.
let fails = 0, passes = 0;
const ok = (c, msg) => { if (c) passes++; else { fails++; console.log('  ✗', msg); } };
export default async ({ page, sleep }) => {
  const dev = await page('/monitor', { w: 1180, h: 820 });
  await dev.eval(`__sim.feed({kind:'down',control:'POWER',t:performance.now(),source:'mouse'})`); await sleep(150);
  await dev.eval(`__sim.feed({kind:'up',control:'POWER',t:performance.now(),source:'mouse'})`);
  await sleep(7000);
  // Größe mit Endung „fs“ (z. B. 1180x820fs): Safari-Vollbild nachgestellt (body[data-fs] hält oben ✕ und Statusleiste frei)
  const sizes = (process.env.FIT_SIZES ?? '1180x820,820x1180,1180x690,820x1049,1180x820fs').split(',').map((s) => [...s.replace('fs', '').split('x').map(Number), s.endsWith('fs')]);
  for (const [w, hgt, fs] of sizes) {
    const ins = await page('/instructor.html?start=frei', { w, h: hgt, touch: true });
    await ins.eval(`localStorage.clear(); location.reload()`); await sleep(2500);
    if (fs) { await ins.eval(`document.dispatchEvent(new Event('fullscreenchange')); document.body.toggleAttribute('data-fs', true); dispatchEvent(new Event('resize'))`); await sleep(300); }
    await ins.eval(`__instr.setTab('scen')`); await sleep(300);
    await ins.eval(`document.querySelector('.libNav button[data-cat=""]').click()`); await sleep(200);
    const names = await ins.eval(`return [...document.querySelectorAll('.libRow b')].map(b => b.textContent)`);
    console.log(`${w}x${hgt}${fs ? ' Vollbild' : ''}: ${names.length} Szenarien`);
    // Überlauf: #main und jede sichtbare scrollbare oder abgeschnittene Fläche darin
    const over = () => ins.eval(`const M = document.querySelector('#main'); const out = [];
      if (M.scrollHeight > M.clientHeight + 1) out.push('Seite ' + (M.scrollHeight - M.clientHeight) + ' px');
      for (const e of M.querySelectorAll('*')) { if (!e.offsetParent || e.clientHeight < 20) continue; const cs = getComputedStyle(e);
        if (!/auto|scroll|hidden/.test(cs.overflowY) || e.closest('.dial,.libPage,select')) continue;
        if (e.scrollHeight > e.clientHeight + 2) out.push((e.className || e.tagName) + ' ' + (e.scrollHeight - e.clientHeight) + ' px'); }
      return out.join(', ')`);
    for (const name of names) {
      await ins.eval(`__instr.scen.reset(); __instr.setTab('scen')`); await sleep(150);
      await ins.eval(`[...document.querySelectorAll('.libRow')].find(r => r.querySelector('b').textContent === ${JSON.stringify(name)}).click()`);
      // gleich nach dem Antippen messen: die Startseite muss sofort eingepasst sein (kein Umspringen, auch im Hintergrund)
      const o0 = await over();
      ok(!o0, `${w}x${hgt} ${name} · Startseite: ${o0}`);
      const cutPrep = await ins.eval(`return [...document.querySelectorAll('.prepPage *')].filter(e => e.offsetParent && !e.matches('.prepFlow .st') && getComputedStyle(e).textOverflow === 'ellipsis' && e.scrollWidth > e.clientWidth + 1).map(e => e.textContent).join(' | ')`);
      ok(!cutPrep, `${w}x${hgt} ${name} · Startseite abgeschnitten: ${cutPrep}`);
      await ins.eval(`document.querySelector('.teamPick button[data-lv=NKV]').click()`); await sleep(100);
      await ins.eval(`document.querySelector('.startBtn').click()`); await sleep(700);
      if (await ins.eval(`return __instr.scen.stage()`) !== 'run') { ok(false, `${name}: Start fehlgeschlagen`); continue; }
      const ids = await ins.eval(`return __instr.scen.run.sc.phases.map(p => p.id)`);
      for (let i = 0; i < ids.length; i++) {
        if (i) {
          await ins.eval(`__instr.scen.jumpTo(${JSON.stringify(ids[i])})`); await sleep(150);
          await ins.eval(`[...document.querySelectorAll('#modal button')].find(b => b.textContent.trim() === 'Springen').click()`); await sleep(450);
        }
        const o = await over();
        ok(!o, `${w}x${hgt} ${name} · Phase ${i + 1}/${ids.length}: ${o}`);
        // nothing cut off with „…“ (the measures may shorten in Safari with its bars, full text in the tooltip)
        const cutOff = await ins.eval(`return [...document.querySelectorAll('.runTop *, .run *')].filter(e => e.offsetParent && !e.closest('select') && getComputedStyle(e).textOverflow === 'ellipsis' && e.scrollWidth > e.clientWidth + 1).map(e => e.textContent).join(' | ')`);
        ok(!cutOff, `${w}x${hgt} ${name} · Phase ${i + 1}: abgeschnitten: ${cutOff}`);
      }
    }
    await ins.close?.();
  }
  console.log(`${passes} bestanden, ${fails} fehlgeschlagen`);
  if (fails) { console.log(`FEHLER ${fails} Prüfungen fehlgeschlagen`); process.exitCode = 1; }
};
