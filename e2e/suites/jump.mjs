// Entwurf und Übergang: geänderte Werte springen nicht auf den alten Gerätewert zurück; „Gerät: …“ zeigt den laufenden Wert
export default async ({ page, sleep }) => {
  let fails = 0;
  const ok = (c, m) => { console.log(c ? 'ok  ' : 'FAIL', m); if (!c) fails++; };
  const dev = await page('/monitor', { w: 1180, h: 820 });
  const ins = await page('/instructor.html?start=frei', { w: 1180, h: 820, touch: true });
  await dev.eval(`const t=performance.now(); __sim.feed({kind:'down',control:'POWER',t,source:'mouse'}); __sim.feed({kind:'up',control:'POWER',t:t+150,source:'mouse'});`);
  await sleep(3000);
  await ins.eval(`__instr.newExercise ? 0 : 0`);
  const watch = () => ins.eval(`window.__vals = []; const el = document.querySelector('.tile.hf .val'); const sp = document.querySelector('.tile.sp .val');
    window.__mo?.disconnect(); window.__mo = new MutationObserver(() => __vals.push(el.textContent + '|' + sp.textContent)); __mo.observe(el, {childList:true,characterData:true,subtree:true}); __mo.observe(sp, {childList:true,characterData:true,subtree:true});`);
  const setTrans = (i) => ins.eval(`const r = document.querySelector('.trans input'); r.value = '${i}'; r.dispatchEvent(new Event('input'));`);
  const dragHr = async (deg) => { const [cx, cy, w] = await ins.center('.tile.hf .dial'); const pts = []; for (let a = 140; a <= deg; a += 10) pts.push([cx + Math.cos(a * Math.PI / 180) * w * 0.42, cy + Math.sin(a * Math.PI / 180) * w * 0.42]); await ins.drag(pts); };
  for (const [ti, name, deg] of [[0, 'sofort', 300], [3, '20 s', 230]]) {
    await setTrans(ti);
    const before = await ins.eval(`return document.querySelector('.tile.hf .val').textContent`);
    await dragHr(deg);
    await ins.eval(`__instr.setDraft('spo2', 88)`);
    const target = await ins.eval(`return document.querySelector('.tile.hf .val').textContent`);
    await sleep(200);
    await watch();
    await ins.tap('#send');
    await sleep(2500);
    const vals = await ins.eval(`return __vals`);
    const after = await ins.eval(`return document.querySelector('.tile.hf .val').textContent + '|' + document.querySelector('.tile.sp .val').textContent`);
    ok(target !== before, `${name}: Entwurf HF ${before} → ${target}`);
    ok(vals.every((v) => v === `${target}|88`), `${name}: Anzeige springt nicht zurück (${JSON.stringify(vals)})`);
    ok(after === `${target}|88`, `${name}: bleibt auf ${after}`);
    if (ti) {
      const now = await ins.eval(`return document.querySelector('.tile.hf .now').textContent`);
      ok(/^jetzt \d+$/.test(now), `${name}: Übergang zeigt aktuellen Gerätewert: "${now}"`);
      ok((await ins.eval(`return __instr.draft.count()`)) === 0, `${name}: kein Entwurf offen`);
    }
    await dragHr(200); await ins.tap('#discard'); await sleep(200);
  }
  // Schnellwahl (sofort)
  await watch();
  await ins.tap(`$[...document.querySelectorAll('button')].find(b => b.textContent.trim().startsWith('VF') || b.title?.includes('Kammerflimmern'))`);
  await sleep(1500);
  console.log('Schnellwahl VF:', JSON.stringify(await ins.eval(`return __vals`)));
  if (fails) throw new Error(fails + ' failed');
};
