// Bildrate und Speicher des Geräts (dpr 2): Sinus, VF mit HLW und Artefakten, während und nach dem Echtzeitausdruck
export default async ({ page, sleep }) => {
  const dev = await page('/monitor', { w: 1180, h: 820, dpr: 2 });
  await dev.eval(`const t=performance.now(); __sim.feed({kind:'down',control:'POWER',t,source:'mouse'}); __sim.feed({kind:'up',control:'POWER',t:t+150,source:'mouse'});`);
  await sleep(7500);
  const fps = async (label) => {
    const r = await dev.eval(`return await new Promise(res => { const ts=[]; const f=(t)=>{ ts.push(t); if (ts.length<180) requestAnimationFrame(f); else { const d=ts.slice(1).map((x,i)=>x-ts[i]); d.sort((a,b)=>a-b); res([Math.round(1000/(d.reduce((a,b)=>a+b,0)/d.length)), Math.round(d[Math.floor(d.length*0.95)]), Math.round(d[d.length-1])]); } }; requestAnimationFrame(f); })`);
    const min = Number(process.env.PERF_MIN_FPS || 30);
    console.log(r[0] >= min ? 'ok  ' : 'FAIL', label.padEnd(36), 'fps', r[0], ' p95', r[1], 'ms  max', r[2], 'ms', `(mind. ${min})`);
  };
  await fps('Sinus, Standardansicht');
  await dev.eval(`__sim.device.physio.set({rhythm:'VF', pulse:false, cpr:true, muscleArtifact:0.6, motionArtifact:0.5}, performance.now()/1000)`);
  await fps('VF + HLW + Artefakte');
  // Echtzeitausdruck starten (Taste Drucken kurz)
  await dev.eval(`const t=performance.now(); __sim.feed({kind:'down',control:'PRINT',t,source:'test'}); __sim.feed({kind:'up',control:'PRINT',t:t+80,source:'test'});`);
  await sleep(1500);
  await fps('… plus Echtzeitausdruck');
  await sleep(20000);
  await fps('… nach 20 s Druck');
  const mem = await dev.eval(`return performance.memory ? Math.round(performance.memory.usedJSHeapSize/1e6) : null`);
  console.log('JS-Heap MB', mem);
};
