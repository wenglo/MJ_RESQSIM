export default async ({ page, sleep }) => {
  const dev = await page('/monitor', { w: 1180, h: 820 });
  const key = (c) => dev.eval(`const t=performance.now(); __sim.feed({kind:'down',control:'${c}',t,source:'mouse'}); __sim.feed({kind:'up',control:'${c}',t:t+120,source:'mouse'});`);
  await key('POWER'); await sleep(7500);
  await dev.eval(`const d = __sim.device, t = performance.now(); d.monitor.setSensors({ ecg4: true, ecg6: true, electrodesOff: [] }, t/1000); d.physio.set({ rhythm: 'SR', hr: 75 }, t/1000); d.openRekg(t);`);
  await sleep(11000);
  const peaks = [];
  for (let f = 0; f < 12; f++) {
    // Ableitung II (Zeile 2, linke Spalte): Höhe der R-Zacken je Komplex
    peaks.push(await dev.eval(`const c = document.querySelector('canvas'); const g = c.getContext('2d'); const sx = c.width / 640, sy = c.height / 480;
      const top = Math.round((73 + 59.67) * sy) + 3, h = Math.round(59.67 * sy) - 6, x0 = Math.round(50 * sx), w = Math.round(255 * sx);
      const im = g.getImageData(x0, top, w, h).data; const bg = [im[0], im[1], im[2]];
      const topY = []; for (let x = 0; x < w; x++) { let y = 0; for (; y < h; y++) { const i = (y * w + x) * 4; if (Math.abs(im[i]-bg[0]) + Math.abs(im[i+1]-bg[1]) + Math.abs(im[i+2]-bg[2]) > 120) break; } topY.push(y); }
      const r = []; for (let x = 2; x < w - 2; x++) if (topY[x] < h * 0.35 && topY[x] <= topY[x-1] && topY[x] <= topY[x+1] && (r.length === 0 || x - r[r.length-1][0] > 10)) r.push([x, topY[x]]);
      return r.map((p) => p[1]).join(',');`));
    await sleep(170);
  }
  console.log(peaks.join('\n'));
  // gleiche Komplexe müssen gleich hoch erscheinen (ohne Randkomplexe)
  const inner = peaks.flatMap((l) => l.split(',').slice(1, -1).map(Number));
  const spread = Math.max(...inner) - Math.min(...inner);
  console.log(`R-Zacken-Spitzen: Streuung ${spread} px ${spread <= 2 ? 'ok' : 'FAIL'}`);
  await dev.shot('rekg.png');
};
