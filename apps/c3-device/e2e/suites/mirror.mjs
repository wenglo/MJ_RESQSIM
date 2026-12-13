// Monitoransicht im Instruktor: Bild des Geräts muss laufend aktualisiert werden (live, nicht stehend)
export default async ({ page, sleep }) => {
  let fails = 0;
  const ok = (c, m) => { console.log(c ? 'ok  ' : 'FAIL', m); if (!c) fails++; };
  const dev = await page('/monitor', { w: 1180, h: 820 });
  const ins = await page('/instructor.html?start=frei', { w: 1180, h: 820, touch: true });
  await ins.eval(`localStorage.clear(); location.reload()`); await sleep(1500);
  await dev.eval(`const t=performance.now(); __sim.feed({kind:'down',control:'POWER',t,source:'mouse'}); __sim.feed({kind:'up',control:'POWER',t:t+150,source:'mouse'});`);
  await sleep(8000);
  await ins.eval(`__instr.setRTab('mon')`);
  // jede Bildänderung zählen (src-Attribut der Monitoransicht), 20 s lang
  await ins.eval(`window.__mir = { n: 0, gaps: [], last: performance.now() }; const img = document.querySelector('.mon .screen img');
    new MutationObserver(() => { const t = performance.now(); __mir.gaps.push(t - __mir.last); __mir.last = t; __mir.n++; }).observe(img, { attributes: true, attributeFilter: ['src'] });`);
  await sleep(20000);
  const r = await ins.eval(`const g = __mir.gaps.slice(1); return { n: __mir.n, maxGap: Math.round(Math.max(0, ...g, performance.now() - __mir.last)), vis: document.querySelector('.mon .screen img').style.visibility, note: document.querySelector('.mon .screen').textContent.trim() }`);
  console.log(JSON.stringify(r));
  ok(r.n >= 60, `Monitorbild aktualisiert sich laufend: ${r.n} Bilder in 20 s`);
  ok(r.maxGap < 1000, `keine Pause: längste Lücke ${r.maxGap} ms`);
  ok(r.vis === 'visible' && r.note === '', `Bild sichtbar, kein Hinweis („${r.note}“)`);
  // Geräteseite im Hintergrund (Tab verdeckt): requestAnimationFrame ruht – Simulation und Spiegelbild laufen weiter
  await dev.eval(`window.requestAnimationFrame = () => 0`); await sleep(500);
  const t0 = await dev.eval(`return __sim.device.physio.beatsBetween(0, performance.now() / 1000).length`);
  await ins.eval(`__mir.n = 0; __mir.srcs = new Set(); const img = document.querySelector('.mon .screen img'); new MutationObserver(() => __mir.srcs.add(img.src)).observe(img, { attributes: true, attributeFilter: ['src'] });`);
  await sleep(10000);
  const b = await ins.eval(`return { n: __mir.n, distinct: __mir.srcs.size, note: document.querySelector('.mon .screen').textContent.trim() }`);
  const t1 = await dev.eval(`return { beats: __sim.device.physio.beatsBetween(0, performance.now() / 1000).length, hf: __sim.device.monitor.measured.hf }`);
  console.log('Hintergrund:', JSON.stringify(b), JSON.stringify(t1));
  ok(b.distinct >= 20, `Hintergrund-Tab: Monitorbild läuft weiter (${b.distinct} verschiedene Bilder in 10 s)`);
  ok(t1.beats > t0 + 8 && t1.hf > 0, `Hintergrund-Tab: Simulation läuft weiter (${t1.beats - t0} Schläge, HF ${t1.hf})`);
  if (fails) throw new Error(fails + ' failed');
};
