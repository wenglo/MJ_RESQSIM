// Neues Ziel während eines laufenden Übergangs: geht vom aktuellen Stand weiter und erreicht das neue Ziel
export default async ({ page, sleep }) => {
  let fails = 0;
  const ok = (c, m) => { console.log(c ? 'ok  ' : 'FAIL', m); if (!c) fails++; };
  const dev = await page('/monitor', { w: 1180, h: 820 });
  const ins = await page('/instructor.html?start=frei', { w: 1180, h: 820, touch: true });
  await dev.eval(`const t=performance.now(); __sim.feed({kind:'down',control:'POWER',t,source:'mouse'}); __sim.feed({kind:'up',control:'POWER',t:t+150,source:'mouse'});`);
  await sleep(4000);
  await ins.eval(`const r = document.querySelector('.trans input'); r.value = '4'; r.dispatchEvent(new Event('input'));`); // 30 s
  const st = () => dev.eval(`const p=__sim.device.physio, n=performance.now()/1000; const q=p.beatsBetween(n-2.5,n).filter(b=>b.kind!=='Pblocked').map(b=>b.t); return {hr:p.state.hr, mon: __sim.device.monitor.measured.hf, maxGap:+Math.max(0,...q.slice(1).map((x,i)=>x-q[i])).toFixed(2)}`);
  const tile = () => ins.eval(`return document.querySelector('.tile.hf .val').textContent + ' / ' + document.querySelector('.tile.hf .now').textContent`);
  await ins.eval(`__instr.setDraft('hr', 102)`); await ins.tap('#send');
  const seq = [];
  for (let i = 0; i < 5; i++) { await sleep(2000); seq.push(await st()); }
  console.log('Ziel 102:', seq.map((x) => x.hr).join(' '), '| Instruktor', await tile());
  await ins.eval(`__instr.setDraft('hr', 115)`);
  ok(await ins.eval(`return __instr.draft.d.hr`) === 115, 'Entwurf HF 115');
  await ins.tap('#send');
  const seq2 = [];
  for (let i = 0; i < 17; i++) { await sleep(2000); seq2.push(await st()); }
  console.log('Ziel 115:', seq2.map((x) => x.hr).join(' '), '| Monitor', seq2.map((x) => x.mon).join(' '));
  console.log('Instruktor', await tile());
  const all = [...seq, ...seq2].map((x) => x.hr);
  ok(all.every((v, i) => i === 0 || v >= all[i - 1]), 'HF steigt durchgehend, kein Sprung zurück');
  ok(seq2[0].hr > seq[seq.length - 1].hr - 1 && seq2[0].hr < 102, `geht vom aktuellen Stand weiter (${seq2[0].hr})`);
  ok(seq2[seq2.length - 1].hr === 115, `erreicht 115 (${seq2[seq2.length - 1].hr})`);
  ok([...seq, ...seq2].every((x) => x.maxGap < 1), 'EKG ohne Lücke');
  ok(Math.abs(seq2[seq2.length - 1].mon - 115) <= 3, `Monitor zeigt ${seq2[seq2.length - 1].mon}`);
  if (fails) throw new Error(fails + ' failed');
};
