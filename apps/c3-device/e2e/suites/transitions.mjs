// Übergänge mit Übergangszeit: Werte laufen linear, mehrere Entwürfe hintereinander, EKG ohne Lücke
export default async ({ page, sleep }) => {
  let fails = 0;
  const ok = (c, m) => { console.log(c ? 'ok  ' : 'FAIL', m); if (!c) fails++; };
  const dev = await page('/monitor', { w: 1180, h: 820 });
  const ins = await page('/instructor.html?start=frei', { w: 1180, h: 820, touch: true });
  await dev.eval(`const t=performance.now(); __sim.feed({kind:'down',control:'POWER',t,source:'mouse'}); __sim.feed({kind:'up',control:'POWER',t:t+150,source:'mouse'});`);
  await sleep(4000);
  const setTrans = (i) => ins.eval(`const r = document.querySelector('.trans input'); r.value = '${i}'; r.dispatchEvent(new Event('input'));`);
  const st = () => dev.eval(`const p=__sim.device.physio, n=performance.now()/1000; const q=p.beatsBetween(n-3,n).filter(b=>b.kind!=='Pblocked').map(b=>b.t); return {hr:p.state.hr, spo2:p.state.spo2, sys:p.state.sys, maxGap:+Math.max(0,...q.slice(1).map((x,i)=>x-q[i])).toFixed(2), shownHf: __sim.device.monitor.measured.hf}`);
  const tile = (k) => ins.eval(`return document.querySelector('.tile.${k} .val').textContent + ' / ' + document.querySelector('.tile.${k} .now').textContent`);
  // 1. Übergang: HF 72 → 150 in 30 s
  await setTrans(4);
  await ins.eval(`__instr.setDraft('hr', 150)`); await ins.tap('#send');
  await sleep(8000);
  const a = await st();
  console.log('nach 8 s', JSON.stringify(a), await tile('hf'));
  ok(a.hr > 80 && a.hr < 150, `HF läuft: ${a.hr}`);
  // 2. während des ersten: SpO₂ 85 und Blutdruck in 20 s
  await setTrans(3);
  await ins.eval(`__instr.setDraft('spo2', 85); __instr.setDraft('sys', 90)`);
  ok((await ins.eval(`return __instr.draft.count()`)) >= 2 && !(await ins.eval(`return 'hr' in __instr.draft.d`)), 'zweiter Entwurf enthält HF nicht (Ziel 150 bleibt)');
  await ins.tap('#send');
  const samples = [];
  for (let i = 0; i < 6; i++) { await sleep(2000); samples.push(await st()); }
  console.log(samples.map((x) => JSON.stringify(x)).join('\n'));
  ok(samples.every((x, i) => i === 0 || x.hr >= samples[i - 1].hr), 'HF steigt weiter');
  ok(samples.every((x) => x.maxGap < 1.0), `EKG ohne Lücke (max RR ${Math.max(...samples.map((x) => x.maxGap))} s)`);
  console.log('Instruktor', await tile('hf'), '|', await tile('sp'));
  await sleep(12000);
  const e = await st();
  console.log('Ende', JSON.stringify(e));
  ok(e.hr === 150 && e.spo2 === 85 && e.sys === 90, 'alle Ziele erreicht');
  ok(Math.abs(e.shownHf - 150) <= 3, `Monitor zeigt HF ${e.shownHf}`);
  // 3. derselbe Wert erneut während des Übergangs: läuft vom aktuellen Stand zum neuen Ziel
  await ins.eval(`__instr.setDraft('hr', 60)`); await ins.tap('#send'); await sleep(6000);
  await ins.eval(`__instr.setDraft('hr', 100)`); await ins.tap('#send'); await sleep(1000);
  const m = await st(); await sleep(20000); const z = await st();
  console.log('neu', m.hr, '→', z.hr);
  ok(m.hr < 150 && m.hr > 60 && z.hr === 100, 'neues Ziel derselben Größe übernommen');
  await dev.shot('trend2.png');
  if (fails) throw new Error(fails + ' failed');
};
