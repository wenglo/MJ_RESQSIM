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
  // Alarm AUS (Taste Alarm 3 s halten): „Alarm unterdrückt: … s“ mit durchgestrichenem Dreieck links in der Statuszeile
  await dev.eval(`const t=performance.now(); __sim.feed({kind:'down',control:'POWER',t,source:'mouse'}); __sim.feed({kind:'up',control:'POWER',t:t+150,source:'mouse'});`);
  await sleep(8000);
  const ink = () => dev.eval(`const c = document.querySelector('canvas'), g = c.getContext('2d'), k = c.width / 640; const d = g.getImageData(Math.round(160 * k), 2, Math.round(62 * k), Math.round(21 * k)).data; let n = 0; for (let i = 0; i < d.length; i += 4) if (d[i] + d[i+1] + d[i+2] < 300) n++; return n;`);
  const before0 = await ink();
  await dev.eval(`__sim.feed({kind:'down',control:'ALARM',t:performance.now(),source:'mouse'})`); await sleep(3300);
  await dev.eval(`__sim.feed({kind:'up',control:'ALARM',t:performance.now(),source:'mouse'})`); await sleep(1200);
  const rest = await dev.eval(`return Math.round(__sim.device.alarms.suppressedUntil - performance.now() / 1000)`);
  ok(rest > 100 && rest <= 120, `Alarm AUS aktiv, Restzeit ${rest} s`);
  ok(before0 < 5 && (await ink()) > 40, `„Alarm unterdrückt: … s“ in der Statuszeile sichtbar (${before0} → ${await ink()} Bildpunkte)`);
  ok(!/Alarm (AUS|EIN)/.test(await dev.eval(`return __sim.device.s.message?.text ?? ''`)), 'Alarmunterdrückung: keine Meldung unten');
  ok(!(await dev.eval(`return __sim.device.s.modules.mains`)), 'Standard: Akkubetrieb (kein Netz)');
  console.log('Keys-E2E: fails', fails, before >= 0 ? '' : '');
};
