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
  // jedes angezeigte Bild zählen (Bildnummer am Canvas der Monitoransicht), 20 s lang
  await ins.eval(`window.__mir = { n: 0, gaps: [], last: performance.now() }; const c = document.querySelector('.mon .screen canvas');
    new MutationObserver(() => { const t = performance.now(); __mir.gaps.push(t - __mir.last); __mir.last = t; __mir.n++; }).observe(c, { attributes: true, attributeFilter: ['data-frame'] });
    window.__lum = () => { const x = document.createElement('canvas'); x.width = 40; x.height = 30; const g = x.getContext('2d'); g.drawImage(c, 0, 0, 40, 30); const d = g.getImageData(0, 0, 40, 30).data; let s = 0; for (let i = 0; i < d.length; i += 4) s += d[i] + d[i+1] + d[i+2]; return s / (d.length / 4) / 3; };
    window.__sig = () => { const x = document.createElement('canvas'); x.width = 64; x.height = 48; const g = x.getContext('2d'); g.drawImage(c, 0, 0, 64, 48); const d = g.getImageData(0, 0, 64, 48).data; let h = 0; for (let i = 0; i < d.length; i += 4) h = (h * 31 + d[i] + 7 * d[i+1]) >>> 0; return h; };`);
  await sleep(20000);
  const r = await ins.eval(`const g = __mir.gaps.slice(1); return { n: __mir.n, maxGap: Math.round(Math.max(0, ...g, performance.now() - __mir.last)), vis: document.querySelector('.mon .screen canvas').style.visibility, note: document.querySelector('.mon .screen').textContent.trim() }`);
  console.log(JSON.stringify(r));
  // Bild für Bild mit Rückmeldung, höchstens 15/s (früher fest 4/s)
  ok(r.n >= 160, `Monitorbild flüssig: ${r.n} Bilder in 20 s (${(r.n / 20).toFixed(1)}/s)`);
  ok(r.maxGap < 600, `keine Pause: längste Lücke ${r.maxGap} ms`);
  ok(r.vis === 'visible' && r.note === '', `Bild sichtbar, kein Hinweis („${r.note}“)`);
  // Verzögerung: Farben am Gerät umschalten, bis das Spiegelbild umschlägt (früher ≈ 320 ms bei 4 Bildern/s)
  const lags = [];
  for (let k = 0; k < 4; k++) {
    const before = await ins.eval(`return __lum()`);
    await dev.eval(`const s = __sim.device.s; s.colors = s.colors === 'Standard' ? 'Invertiert' : 'Standard';`);
    const t0 = Date.now();
    lags.push(await ins.eval(`const t0 = ${t0}; for (;;) { if (Math.abs(__lum() - ${before}) > 40) return Date.now() - t0; if (Date.now() - t0 > 3000) return 9999; await new Promise((r) => requestAnimationFrame(r)); }`));
    await sleep(800);
  }
  lags.sort((a, b) => a - b);
  ok(lags[1] < 200 && lags[3] < 600, `geringe Verzögerung: ${lags.join(', ')} ms`);
  // Geräteseite im Hintergrund (Tab verdeckt): requestAnimationFrame ruht – Simulation und Spiegelbild laufen weiter
  await dev.eval(`window.requestAnimationFrame = () => 0`); await sleep(500);
  const t0 = await dev.eval(`return __sim.device.physio.beatsBetween(0, performance.now() / 1000).length`);
  await ins.eval(`__mir.n = 0; __mir.sigs = new Set(); __mir.timer = setInterval(() => __mir.sigs.add(__sig()), 300);`);
  await sleep(10000);
  const b = await ins.eval(`clearInterval(__mir.timer); return { n: __mir.n, distinct: __mir.sigs.size, note: document.querySelector('.mon .screen').textContent.trim() }`);
  const t1 = await dev.eval(`return { beats: __sim.device.physio.beatsBetween(0, performance.now() / 1000).length, hf: __sim.device.monitor.measured.hf }`);
  console.log('Hintergrund:', JSON.stringify(b), JSON.stringify(t1));
  ok(b.n >= 50 && b.distinct >= 20, `Hintergrund-Tab: Monitorbild läuft weiter (${b.n} Bilder, ${b.distinct} verschiedene Stichproben in 10 s)`);
  ok(t1.beats > t0 + 8 && t1.hf > 0, `Hintergrund-Tab: Simulation läuft weiter (${t1.beats - t0} Schläge, HF ${t1.hf})`);
  if (fails) throw new Error(fails + ' failed');
};
