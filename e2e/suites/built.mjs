// Offline-Einzeldatei (dist/monitor/index.html, file://): startet, zeichnet und läuft ohne Server
export default async ({ page, sleep }) => {
  const dev = await page(process.env.BUILT_URL || '/', { w: 1180, h: 820 }); // Einzeldatei aus dist (file://), wie offline genutzt
  await dev.eval(`const t=performance.now(); __sim.feed({kind:'down',control:'POWER',t,source:'mouse'}); __sim.feed({kind:'up',control:'POWER',t:t+150,source:'mouse'});`);
  await sleep(8000);
  const r = await dev.eval(`const c=document.querySelector('canvas'); const d=c.getContext('2d').getImageData(0,0,c.width,c.height).data; let n=0; for(let i=0;i<d.length;i+=4) if(d[i]+d[i+1]+d[i+2]>60) n++; return [c.width,c.height,n, typeof __sim]`);
  console.log('Build-Datei:', JSON.stringify(r), r[2] > 1000 ? 'ok' : 'FAIL');
};
