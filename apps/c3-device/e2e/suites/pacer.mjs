// Schrittmacher am Gerät: Demand-Modus, Spikes im EKG, Capture an der Reizschwelle (AV-Block III)
export default async ({ page, sleep }) => {
  const dev = await page('/monitor', { w: 1180, h: 820 });
  const key = (c) => dev.eval(`const t=performance.now(); __sim.feed({kind:'down',control:'${c}',t,source:'mouse'}); __sim.feed({kind:'up',control:'${c}',t:t+120,source:'mouse'});`);
  await key('POWER'); await sleep(7500);
  await dev.eval(`const d = __sim.device, t = performance.now(); d.monitor.setSensors({ pads: 'corpatch', padsContact: true }, t/1000); d.physio.set({ rhythm: 'AVB3', hr: 35, pacingThresholdMa: 50 }, t/1000);`);
  await sleep(500);
  await key('PACER'); await sleep(400); await key('SK4'); await sleep(300); await key('SK3'); await sleep(300);
  await dev.eval(`__sim.feed({kind:'rotate',delta:18,t:performance.now(),source:'mouse'})`);
  await sleep(7000);
  const r = await dev.eval(`const d = __sim.device, t = performance.now()/1000; const b = d.physio.beatsBetween(t-6, t); return { mode: d.s.mode, pacer: d.s.pacer, kinds: b.map(x=>x.kind), spikes: d.physio.spikesBetween(t-6,t).length }`);
  console.log(JSON.stringify(r));
  // AV-Block III mit HF 35, Demand 70/min, 50 mA = Reizschwelle: jeder Impuls fasst (Capture)
  const paced = r.kinds.filter((k) => k === 'Paced').length;
  console.log(`${r.mode === 'pacer' && r.pacer.on ? 'ok  ' : 'FAIL'} Schrittmacher an (${r.mode}, ${r.pacer.mode}, ${r.pacer.intensityMa} mA)`);
  console.log(`${r.spikes >= 6 ? 'ok  ' : 'FAIL'} Impulse in 6 s: ${r.spikes} (70/min ≈ 7)`);
  console.log(`${paced >= 6 && paced >= r.spikes - 1 ? 'ok  ' : 'FAIL'} Capture: ${paced} stimulierte Kammerkomplexe bei ${r.spikes} Impulsen`);
  await dev.shot('pacer.png');
};
