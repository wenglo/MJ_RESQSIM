// Bedienhilfen im Instruktor: Rückgängig nach dem Senden, Hinweis bei Verbindungsverlust, Reaktion auf den Schock, Journal,
// Ende einer freien Übung mit Nachbesprechung
let fails = 0, passes = 0;
const ok = (c, msg) => { if (c) passes++; else { fails++; console.log('  ✗', msg); } };
export default async ({ page, sleep }) => {
  const dev = await page('/monitor', { w: 900, h: 700 });
  await dev.eval(`const t=performance.now(); __sim.feed({kind:'down',control:'POWER',t,source:'mouse'}); __sim.feed({kind:'up',control:'POWER',t:t+150,source:'mouse'});`);
  const ins = await page('/instructor.html?start=frei', { w: 1180, h: 820, touch: true });
  await ins.eval(`localStorage.clear(); location.reload()`); await sleep(6000);
  const I = (js) => ins.eval(`const I = __instr; ${js}`);
  const devHr = () => dev.eval(`return __sim.device.physio.state.hr`);
  const strip = () => ins.eval(`const s = document.querySelector('.strip'); return s.dataset.show + ' | ' + s.textContent`);
  const link = () => ins.eval(`const e = document.querySelector('.linkSt'); return e.textContent + ' | ' + e.classList.contains('bad')`);

  console.log('1) Senden und Rückgängig');
  ok(await link() === ' | false', `Verbindung in Ordnung: kein Hinweis (${await link()})`);
  await I(`I.setDraft('hr', 150)`); await sleep(200);
  await ins.tap('.go.send'); await sleep(1500);
  ok(await devHr() === 150, `gesendet: HF ${await devHr()}`);
  ok((await strip()).startsWith('undo | ') && (await strip()).includes('Rückgängig'), `Leiste mit „Rückgängig“ (${await strip()})`);
  await ins.press('.strip .pill', 'Rückgängig', 1500);
  ok(await devHr() === 72, `rückgängig: HF ${await devHr()}`);
  await ins.press('.freeWork .key', 'Rhythmus'); await ins.press('#sheet .key', 'Kammerflimmern (VF)'.slice(0, 14));
  ok(await dev.eval(`return __sim.device.physio.state.rhythm`) === 'SR', 'Rhythmus gewählt: noch nicht am Monitor');
  await ins.press('#sheet .send', '', 1500);
  ok(await dev.eval(`return __sim.device.physio.state.rhythm`) === 'VF' && await ins.eval(`return document.querySelector('#sheet').hidden`), 'gesendet: VF, Schublade zu');
  await ins.press('.strip .pill', 'Rückgängig', 1500);
  const after = await dev.eval(`const p = __sim.device.physio.state; return p.rhythm + ' ' + p.hr + ' ' + p.pulse`);
  ok(after === 'SR 72 true', `zurück im Rhythmus: ${after}`);

  console.log('2) HLW und nächster Schock wirken sofort');
  await ins.tap('.hlw'); await sleep(1200);
  ok(await dev.eval(`return __sim.device.physio.state.cpr`) && await ins.eval(`const b = document.querySelector('.hlw'); return b.getAttribute('aria-pressed') === 'true' && b.querySelector('.on').textContent === 'läuft'`), 'HLW läuft');
  await ins.tap('.hlw'); await sleep(1200);
  ok(!(await dev.eval(`return __sim.device.physio.state.cpr`)), 'HLW beendet');
  await ins.press('.freeWork .key', 'Selten gebraucht'); await ins.press('#sheet .key', 'Nach dem nächsten Schock');
  await ins.eval(`const s = document.querySelector('#sheet select'); s.value = 'VF|0'; s.dispatchEvent(new Event('change'))`); await sleep(900);
  ok(await dev.eval(`return __sim.device.shockOutcome?.rhythm`) === 'VF', 'Reaktion auf den Schock am Monitor');
  await ins.eval(`const s = document.querySelector('#sheet select'); s.value = ''; s.dispatchEvent(new Event('change'))`); await sleep(500);
  await ins.closeDrawer();

  console.log('3) Schieberegler in den Schubladen ohne Berührung und ohne abgeschnittene Texte');
  for (const [w, hh] of [[1180, 820], [1180, 690], [820, 1180], [390, 844]]) {
    await ins.resize(w, hh); await sleep(500);
    for (const p of ['EKG', 'Kompressionen', 'Schrittmacher', 'Temperatur, Atemweg, Perfusion', 'Störsignale und Hirndruck', 'Invasive Druckmessung']) {
      await ins.press('.freeWork .key', 'Selten gebraucht'); await ins.press('#sheet .key', p);
      const r = await ins.eval(`const b = document.querySelector('#sheet .shBody'), out = [];
        const y = [...b.querySelectorAll('input[type=range]')].map(e => { const r = e.getBoundingClientRect(); return [r.top + r.height / 2, r.left]; });
        for (let i = 1; i < y.length; i++) if (y[i][1] === y[i - 1][1] && y[i][0] - y[i - 1][0] < 42) out.push('Regler zu dicht ' + Math.round(y[i][0] - y[i - 1][0]));
        for (const e of b.querySelectorAll('*')) { if (!e.offsetParent || e.closest('select')) continue; const r = e.getBoundingClientRect(); if (r.right > innerWidth + 1) out.push('ragt hinaus: ' + e.textContent.slice(0, 20)); if (getComputedStyle(e).textOverflow === 'ellipsis' && e.scrollWidth > e.clientWidth + 1) out.push('gekürzt: ' + e.textContent); }
        return out.join(' | ')`);
      ok(!r, `${w}x${hh} ${p}: ${r}`);
      await ins.closeDrawer();
    }
  }
  await ins.resize(1180, 820); await sleep(500);

  console.log('4) Journal');
  for (const v of [94, 92, 90]) { await I(`I.setDraft('spo2', ${v})`); await ins.tap('.go.send'); await sleep(700); }
  await ins.drawer('Journal und Ausdrucke');
  const row = await ins.eval(`return [...document.querySelectorAll('.evPage .feed:not(.docs) .ev')].slice(0, 2).map((e) => e.textContent)`);
  ok(row[0]?.includes('SpO₂ 94 → 92 → 90') && !row[1]?.includes('SpO₂ 92'), `Änderungen kurz hintereinander in einer Zeile: ${row.join(' // ')}`);
  await ins.closeDrawer();

  console.log('5) Uhr der freien Übung, Ende und Nachbesprechung');
  const clock = () => ins.eval(`return document.querySelector('#head .clock').textContent.split(':').reduce((a, x) => a * 60 + Number(x), 0)`);
  const c0 = await clock(); await sleep(2500);
  ok(await clock() > c0, 'Uhr läuft von selbst');
  await ins.drawer('Uhr anhalten'); await ins.closeDrawer(); const c1 = await clock(); await sleep(2000);
  ok(await clock() === c1, 'angehalten');
  await ins.drawer('Uhr anhalten'); await ins.closeDrawer(); await sleep(1500);
  ok(await clock() > c1, 'läuft weiter');
  await ins.drawer('Übung beenden');
  ok(await ins.mode() === 'debrief', 'Übung beenden: Nachbesprechung');
  const dur = await ins.eval(`return document.querySelector('.dbPage, .dbBody, #main').textContent`);
  ok(dur.includes('Freie Übung') || (await ins.eval(`return document.querySelector('#head .name b').textContent`)) === 'Freie Übung', 'Kopf nennt die freie Übung');
  await ins.finishExercise();

  console.log('6) Monitor weg');
  ok(await ins.mode() === 'free', 'wieder freie Übung');
  await dev.s('Page.navigate', { url: 'about:blank' }); await sleep(4500);
  ok(/Monitor.* \| true$/.test(await link()), `Monitor weg: Hinweis im Kopf (${await link()})`);
  ok(await ins.eval(`return document.querySelector('.go.send').disabled && document.querySelector('.go.send small').textContent`) === 'kein Monitor verbunden', 'Senden gesperrt, mit Grund');
  const col = await ins.eval(`const [r, g] = getComputedStyle(document.querySelector('.linkSt')).color.match(/\\d+/g).map(Number); const [r2, g2] = getComputedStyle(document.querySelector('.linkSt')).backgroundColor.match(/\\d+/g).map(Number); return [r, g, r2, g2]`);
  ok(col[0] > col[1] || col[2] > col[3], `Hinweis rot (${col})`);
  console.log(`Usability-E2E: ${passes} ok, ${fails} fehlgeschlagen`);
  if (fails) throw new Error(`${fails} Prüfungen fehlgeschlagen`);
};
