// Neuladen von Gerät und Instruktor: Ausgangszustand, Abschließen auch ohne verbundenes Gerät
export default async ({ page, sleep }) => {
  let dev = await page('/monitor', { w: 1180, h: 820 });
  const ins = await page('/instructor.html?start=frei', { w: 1180, h: 820, touch: true });
  await ins.eval(`localStorage.clear(); location.reload()`); await sleep(1500);
  await dev.eval(`__sim.feed({kind:'down',control:'POWER',t:performance.now(),source:'mouse'}); __sim.feed({kind:'up',control:'POWER',t:performance.now()+150,source:'mouse'})`);
  await sleep(7000);
  await ins.tap('#main .tabs button[data-tab=scen]'); await sleep(300);
  await ins.tap(`$[...document.querySelectorAll('.libRow')].find(c => c.querySelector('b').textContent.startsWith('Bradykardie'))`); await sleep(300);
  await ins.tap(`$[...document.querySelectorAll('.startBtn')].find(b => b.offsetParent)`); await sleep(1500);
  const a = await dev.eval(`return __sim.device.physio.state.rhythm + ' ' + __sim.device.physio.state.hr`);
  await dev.eval(`location.reload()`); await sleep(4000);
  await dev.eval(`__sim.feed({kind:'down',control:'POWER',t:performance.now(),source:'mouse'}); __sim.feed({kind:'up',control:'POWER',t:performance.now()+150,source:'mouse'})`);
  await sleep(8000);
  const b = await dev.eval(`return __sim.device.physio.state.rhythm + ' ' + __sim.device.physio.state.hr`);
  console.log('vor Neuladen', a, '· danach', b);
  if (b !== 'AVB3 32') throw new Error('Phase nicht wiederhergestellt');

  // Übung abschließen, während das Gerät nicht erreichbar ist: Zurücksetzen beim nächsten Kontakt nachholen
  await dev.eval(`window.__send = WebSocket.prototype.send; WebSocket.prototype.send = function () {};`);
  await sleep(4500);
  if (await ins.eval(`return __instr.online()`)) throw new Error('Gerät sollte nicht erreichbar sein');
  // run header: one „Ende …“ → „Übung abschließen …“ → confirm
  await ins.eval(`[...document.querySelectorAll('.runHead .chip')].find(b => b.textContent.startsWith('Ende')).click()`); await sleep(300);
  await ins.eval(`[...document.querySelectorAll('#modal .mbtn')].find(b => b.textContent.startsWith('Übung abschließen')).click()`); await sleep(300);
  await ins.eval(`[...document.querySelectorAll('#modal .mbtn')].find(b => b.textContent === 'Abschließen').click()`); await sleep(1200);
  const c = await dev.eval(`return __sim.device.physio.state.rhythm + ' ' + __sim.device.physio.state.hr`);
  await dev.eval(`WebSocket.prototype.send = window.__send;`);
  await sleep(3000);
  const d = await dev.eval(`return __sim.device.physio.state.rhythm + ' ' + __sim.device.physio.state.hr`);
  console.log('abgeschlossen ohne Gerät:', c, '· nach Wiederverbindung', d);
  if (c !== 'AVB3 32' || d !== 'SR 72') throw new Error('Zurücksetzen nach Wiederverbindung fehlt');
};
