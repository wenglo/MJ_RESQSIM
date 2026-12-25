// Zwei Geräteseiten am Relay: der Instruktor bleibt bei einem Gerät, Hinweis auf das zweite, Befehle wirken nur dort
export default async ({ page, sleep }) => {
  let fails = 0;
  const ok = (c, m) => { console.log(c ? 'ok  ' : 'FAIL', m); if (!c) fails++; };
  const d1 = await page('/monitor', { w: 900, h: 700 });
  await sleep(1500);
  const ins = await page('/instructor.html?start=frei', { w: 1180, h: 820, touch: true });
  await sleep(1500);
  const d2 = await page('/monitor', { w: 900, h: 700 });
  const on = (d) => d.eval(`const t=performance.now(); __sim.feed({kind:'down',control:'POWER',t,source:'mouse'}); __sim.feed({kind:'up',control:'POWER',t:t+150,source:'mouse'});`);
  await on(d1); await on(d2); await sleep(3000);
  await d2.eval(`__sim.device.physio.set({rhythm:'VF', pulse:false, rr:0}, performance.now()/1000)`);
  await ins.eval(`window.__vals=[]; const el=document.querySelector('.v[data-key=hr] b'); new MutationObserver(()=>__vals.push(el.textContent)).observe(el,{childList:true,characterData:true,subtree:true});`);
  await sleep(2500);
  const vals = await ins.eval(`return __vals`);
  ok(vals.length === 0, `kein Hin- und Herspringen zwischen den Geräten: ${JSON.stringify(vals)}`);
  ok(await ins.eval(`return document.querySelector('.v[data-key=hr] b').textContent`) === '72', 'Instruktor zeigt Gerät 1 (72)');
  ok((await ins.eval(`return document.querySelector('#toast')?.textContent || ''`)).includes('Weiterer Monitor'), 'Hinweis auf weiteres Gerät');
  await ins.eval(`__instr.setDraft('hr', 120)`); await ins.tap('.go.send'); await sleep(1200);
  ok(await d1.eval(`return __sim.device.physio.state.hr`) === 120, 'Befehl wirkt auf Gerät 1');
  ok(await d2.eval(`return __sim.device.physio.state.rhythm`) === 'VF', 'Gerät 2 unberührt');
  // Gerät 1 neu laden: gleiche Kennung, Instruktor bleibt dabei
  await d1.eval(`location.reload()`); await sleep(2500);
  await on(d1); await sleep(2500);
  ok(await ins.eval(`return document.querySelector('.v[data-key=hr] b').textContent`) !== '–', 'nach Neuladen weiter Gerät 1 (nicht VF von Gerät 2)');
  // Gerät 1 weg: nach 3 s Wechsel auf Gerät 2
  await d1.eval(`location.href='about:blank'`); await sleep(4500);
  ok(await ins.eval(`return document.querySelector('.v[data-key=hr] b').textContent`) === '–', 'nach Verstummen von Gerät 1: Gerät 2 (VF)');
  await ins.eval(`__instr.setDraft('rhythm', 'SR')`); await ins.tap('.go.send'); await sleep(1200);
  ok(await d2.eval(`return __sim.device.physio.state.rhythm`) === 'SR', 'Befehle gehen jetzt an Gerät 2');
  if (fails) throw new Error(fails + ' failed');
};
