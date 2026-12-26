// Alle mitgelieferten Szenarien passen ohne Scrollen auf das Tablet: Vorbereitung und jede Phase des Ablaufs (Team NKV, damit alle
// Maßnahmen erwartet werden, dazu der „früher offen“-Rest), iPad 10,9"/11" quer und hoch, als App vom Home-Bildschirm (volle Höhe
// abzüglich Statusleiste) und in Safari mit Adress- und Tableiste (≈ 130 pt weniger). FIT_SIZES überschreibt die Größen.
let fails = 0, passes = 0;
const ok = (c, msg) => { if (c) passes++; else { fails++; console.log('  ✗', msg); } };
export default async ({ page, sleep }) => {
  const dev = await page('/monitor', { w: 1180, h: 820 });
  for (const k of ['down', 'up']) { await dev.eval(`__sim.feed({kind:'${k}',control:'POWER',t:performance.now(),source:'mouse'})`); await sleep(150); }
  await sleep(7000);
  // size ending „fs“ (e.g. 1180x820fs): full screen of Safari (body[data-fs] keeps ✕ and status bar clear)
  const sizes = (process.env.FIT_SIZES ?? '1180x820,820x1180,1180x690,820x1049,1180x820fs').split(',').map((s) => [...s.replace('fs', '').split('x').map(Number), s.endsWith('fs')]);
  for (const [w, hgt, fs] of sizes) {
    const ins = await page('/instructor.html', { w, h: hgt, touch: true });
    await ins.eval(`localStorage.clear(); location.reload()`); await sleep(2500);
    await ins.s('Emulation.setSafeAreaInsetsOverride', { insets: { bottom: 20 } }); // home indicator of the iPad
    if (fs) { await ins.eval(`document.dispatchEvent(new Event('fullscreenchange')); document.body.toggleAttribute('data-fs', true); dispatchEvent(new Event('resize'))`); await sleep(300); }
    // every area that scrolls or clips, everything outside the window, every text that is cut
    await ins.eval(`window.__over = () => { const out = [], W = innerWidth, H = innerHeight;
      for (const e of document.querySelectorAll('#head, #head *, #main, #main *')) { if (!e.offsetParent || e.closest('.sr, select')) continue; const cs = getComputedStyle(e), r = e.getBoundingClientRect();
        const n = () => (e.className || e.id || e.tagName) + ' „' + e.textContent.trim().slice(0, 30) + '“';
        if (/auto|scroll|hidden/.test(cs.overflowY) && e.clientHeight > 20 && e.scrollHeight > e.clientHeight + 2) out.push(n() + ' ' + (e.scrollHeight - e.clientHeight) + ' px zu hoch');
        if (r.width && (r.right > W + 1 || r.left < -1 || r.bottom > H + 1 || r.top < -1)) out.push(n() + ' außerhalb');
        if (cs.overflowX !== 'visible' && e.scrollWidth > e.clientWidth + 1 && !e.querySelector('.alt')) out.push(n() + ' gekürzt'); }
      const f = document.querySelector('.foot'), b = document.querySelector('.body'); if (f && b && b.getBoundingClientRect().bottom > f.getBoundingClientRect().top + 1) out.push('Fuß überdeckt Inhalt');
      for (const g of document.querySelectorAll('.foot .go, .chk')) { if (!g.offsetParent) continue; const o = g.getBoundingClientRect(); for (const c of g.querySelectorAll('span, b, small')) { const r = c.getBoundingClientRect(); if (r.bottom > o.bottom + 1 || r.right > o.right + 1) { out.push('Text ragt aus Taste: ' + g.textContent.slice(0, 40)); break; } } }
      return [...new Set(out)].slice(0, 4).join(', '); }`);
    const names = await ins.eval(`return __instr.library.all().map(s => s.name)`);
    console.log(`${w}x${hgt}${fs ? ' Vollbild' : ''}: ${names.length} Szenarien`);
    for (const name of names) {
      const r = await ins.eval(`const I = __instr, wait = (ms) => new Promise(r => setTimeout(r, ms)), out = [];
        I.scen.reset(); I.refreshNow(); await wait(40);
        [...document.querySelectorAll('.libRow')].find(r => r.querySelector('b').textContent === ${JSON.stringify(name)}).click();
        [...document.querySelectorAll('.lib .key')].find(b => b.textContent === 'Vorbereiten').click(); await wait(80);
        out.push(['Vorbereitung', __over()]);
        document.querySelector('.prep .seg button[data-v=NKV]').click(); document.querySelector('#startScenario').click(); await wait(350);
        if (I.mode !== 'run') return [['Start', 'fehlgeschlagen']];
        const ps = I.scen.run.sc.phases;
        for (let i = 0; i < ps.length; i++) { if (i) { I.scen.advance(ps[i].id, 'Sprung'); await wait(160); }
          // a message with a way back is the longest the foot shows
          out.push(['Phase ' + (i + 1) + '/' + ps.length + ' ' + ps[i].name, __over()]); }
        return out;`);
      for (const [where, o] of r) ok(!o, `${w}x${hgt}${fs ? 'fs' : ''} ${name} · ${where}: ${o}`);
    }
    await ins.eval(`__instr.scen.reset()`);
    await ins.s('Page.navigate', { url: 'about:blank' });
  }
  console.log(`${passes} bestanden, ${fails} fehlgeschlagen`);
  if (fails) throw new Error(`${fails} Prüfungen fehlgeschlagen`);
};
