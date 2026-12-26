// Entwurf und Übergang: geänderte Werte springen nicht auf den alten Gerätewert zurück; der laufende Wert steht beim Monitor
export default async ({ page, sleep }) => {
  let fails = 0;
  const ok = (c, m) => { console.log(c ? 'ok  ' : 'FAIL', m); if (!c) fails++; };
  const dev = await page('/monitor', { w: 1180, h: 820 });
  const ins = await page('/instructor.html?start=frei', { w: 1180, h: 820, touch: true });
  await dev.eval(`const t=performance.now(); __sim.feed({kind:'down',control:'POWER',t,source:'mouse'}); __sim.feed({kind:'up',control:'POWER',t:t+150,source:'mouse'});`);
  await sleep(3000);
  const watch = () => ins.eval(`window.__vals = []; const el = document.querySelector('.v[data-key=hr] b'); const sp = document.querySelector('.v[data-key=spo2] b');
    window.__mo?.disconnect(); window.__mo = new MutationObserver(() => __vals.push(el.textContent + '|' + sp.textContent)); __mo.observe(el, {childList:true,characterData:true,subtree:true}); __mo.observe(sp, {childList:true,characterData:true,subtree:true});`);
  const hr = () => ins.eval(`return document.querySelector('.v[data-key=hr] b').textContent`);
  const up = '.v[data-key=hr] button:nth-of-type(2)';
  for (const [trans, name] of [['Sofort', 'sofort'], ['30 s', '30 s']]) {
    await ins.press('.freeWork .trans button', trans);
    const before = await hr();
    for (let i = 0; i < 6; i++) await ins.tap(up);
    await ins.eval(`__instr.setDraft('spo2', 88)`);
    const target = await hr();
    await sleep(200);
    await watch();
    await ins.tap('.go.send');
    await sleep(2500);
    const vals = await ins.eval(`return __vals`);
    const after = await ins.eval(`return document.querySelector('.v[data-key=hr] b').textContent + '|' + document.querySelector('.v[data-key=spo2] b').textContent`);
    ok(target !== before, `${name}: Entwurf HF ${before} → ${target}`);
    ok(vals.every((v) => v === `${target}|88`), `${name}: Anzeige springt nicht zurück (${JSON.stringify(vals)})`);
    ok(after === `${target}|88`, `${name}: bleibt auf ${after}`);
    if (trans !== 'Sofort') {
      const now = Number(await ins.eval(`return document.querySelector('.mon .vals b').textContent`));
      ok(now >= Number(before) && now < Number(target), `${name}: beim Monitor steht der laufende Wert (${now})`);
      ok(/^Übergang läuft, noch \d+ s$/.test(await ins.eval(`return document.querySelector('.go.send small').textContent`)), `${name}: Taste nennt den laufenden Übergang`);
      ok((await ins.eval(`return __instr.draft.count()`)) === 0, `${name}: kein Entwurf offen`);
    }
    await ins.tap(up); await ins.tap('.go.discard'); await sleep(200);
    ok(await hr() === target, `${name}: Verwerfen führt zum gesendeten Wert zurück`);
  }
  if (fails) throw new Error(fails + ' failed');
};
