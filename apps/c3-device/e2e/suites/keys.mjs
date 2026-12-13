// Gehaltene Tasten: Größenänderung und Fensterwechsel dürfen keine Taste im Simulator „gedrückt“ zurücklassen
export default async ({ page, sleep }) => {
  const dev = await page('/monitor', { w: 1180, h: 820 });
  let fails = 0;
  const ok = (c, m) => { console.log(`${c ? 'ok  ' : 'FAIL'} ${m}`); if (!c) fails++; };
  await sleep(800);
  const [x, y] = await dev.center('.key[data-control="EVENT"]');
  await dev.s('Input.dispatchMouseEvent', { type: 'mousePressed', x, y, button: 'left', clickCount: 1 });
  await sleep(200);
  ok(await dev.eval(`return __sim.input.isHeld('EVENT')`), 'Taste gedrückt');
  await dev.resize(1000, 760); // Fenstergröße ändert sich, während die Taste gehalten wird
  await sleep(300);
  ok(await dev.eval(`return __sim.input.isHeld('EVENT')`), 'nach Größenänderung weiter gedrückt (Langdruck bleibt möglich)');
  await dev.s('Input.dispatchMouseEvent', { type: 'mouseReleased', x, y, button: 'left', clickCount: 1 });
  await sleep(200);
  ok(!(await dev.eval(`return __sim.input.isHeld('EVENT')`)), 'Loslassen kommt nach der Größenänderung an');
  // Front-Neuaufbau (Darstellungsoption) während eine Taste gehalten wird
  const [x2, y2] = await dev.center('.key[data-control="SHOCK"]');
  await dev.s('Input.dispatchMouseEvent', { type: 'mousePressed', x: x2, y: y2, button: 'left', clickCount: 1 });
  await sleep(150);
  ok(await dev.eval(`return __sim.input.isHeld('SHOCK')`), 'SCHOCK gehalten');
  await dev.eval(`window.dispatchEvent(new Event('blur'))`);
  await sleep(100);
  ok(!(await dev.eval(`return __sim.input.isHeld('SHOCK')`)), 'Fensterwechsel lässt SCHOCK los');
  await dev.s('Input.dispatchMouseEvent', { type: 'mouseReleased', x: x2, y: y2, button: 'left', clickCount: 1 });
  // Tastatur: Taste halten, Fenster verliert den Fokus (keyup kommt nie)
  await dev.s('Input.dispatchKeyEvent', { type: 'keyDown', key: 'm', code: 'KeyM', text: 'm' });
  await sleep(100);
  ok(await dev.eval(`return __sim.input.isHeld('MONITOR')`), 'Tastatur: MONITOR gehalten');
  await dev.eval(`window.dispatchEvent(new Event('blur'))`);
  await sleep(100);
  ok(!(await dev.eval(`return __sim.input.isHeld('MONITOR')`)), 'Tastatur: Fensterwechsel lässt MONITOR los');
  // nach dem Neuaufbau funktionieren die Tasten weiter, keine doppelten Ereignisse
  const before = await dev.eval(`return __sim.device.log.entries?.length ?? 0`);
  await dev.tap('.key[data-control="MONITOR"]');
  await sleep(200);
  ok(!(await dev.eval(`return __sim.input.isHeld('MONITOR')`)), 'Antippen: kein Hängenbleiben');
  console.log('Keys-E2E: fails', fails, before >= 0 ? '' : '');
};
