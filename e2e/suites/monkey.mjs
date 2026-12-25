// Zufallsbedienung im Browser: Gerät (Tasten, Drehrad, lange Drücke) und Instruktor (zufällige Bedienelemente)
// gleichzeitig, mit Rendering, Drucker und Relay. Prüft: keine JS-Fehler, Gerät zeichnet weiter, Messwerte gültig.
const SEED = Number(process.env.SEED || 7);
const DUR = Number(process.env.DUR || 90) * 1000;
export default async ({ page, sleep, errors }) => {
  const dev = await page('/monitor', { w: 1180, h: 820 });
  const ins = await page('/instructor.html?start=frei', { w: 1180, h: 820, touch: true });
  await dev.eval(`const t=performance.now(); __sim.feed({kind:'down',control:'POWER',t,source:'mouse'}); __sim.feed({kind:'up',control:'POWER',t:t+150,source:'mouse'});`);
  await sleep(7500);
  // Gerät: Zufallseingaben im Seitenkontext (deterministischer Zufall)
  await dev.eval(`
    let s = ${SEED}; const rnd = () => (s = (s * 1103515245 + 12345) % 2147483648) / 2147483648;
    const C = ['ALARM','EVENT','AED','ANALYSE','MANUAL','CHARGE','SHOCK','MONITOR','PACER','EINSATZ','BACK','HOME','PRINT','SK1','SK2','SK3','SK4','SK5','SK6','SK7','ENC'];
    window.__mk = { n: 0, stop: false, frames: 0 };
    const f = () => { __mk.frames++; if (!__mk.stop) requestAnimationFrame(f); }; requestAnimationFrame(f);
    const step = () => {
      if (__mk.stop) return;
      const t = performance.now(), r = rnd();
      if (r < 0.35) __sim.feed({ kind: 'rotate', delta: rnd() < 0.5 ? -1 : 1 + Math.floor(rnd() * 3), t, source: 'test' });
      else {
        const c = C[Math.floor(rnd() * C.length)];
        const hold = rnd() < 0.15 ? 1200 + rnd() * 2000 : 80;
        __sim.feed({ kind: 'down', control: c, t, source: 'test' });
        setTimeout(() => __sim.feed({ kind: 'up', control: c, t: performance.now(), source: 'test' }), hold);
      }
      // Gerät nie dauerhaft aus lassen
      if (__sim.device.s.power === 'off' && rnd() < 0.5) { const t2 = performance.now(); __sim.feed({kind:'down',control:'POWER',t:t2,source:'test'}); setTimeout(() => __sim.feed({kind:'up',control:'POWER',t:performance.now(),source:'test'}), 150); }
      __mk.n++;
      setTimeout(step, 60 + rnd() * 200);
    };
    step();
  `);
  // Instruktor: zufällige sichtbare Bedienelemente klicken, Regler, Auswahlen und ±-Tasten
  await ins.eval(`
    let s = ${SEED + 1}; const rnd = () => (s = (s * 1103515245 + 12345) % 2147483648) / 2147483648;
    window.__mk = { n: 0, stop: false, last: [] };
    const vis = (e) => { const b = e.getBoundingClientRect(); return b.width > 0 && b.height > 0 && !e.closest('[hidden]') && !e.disabled; };
    const step = () => {
      if (__mk.stop) return;
      const els = [...document.querySelectorAll('button, select, input')].filter(vis);
      const e = els[Math.floor(rnd() * els.length)];
      if (e) {
        __mk.last.push((e.id || e.className || e.tagName) + ':' + (e.textContent || '').trim().slice(0, 20)); if (__mk.last.length > 15) __mk.last.shift();
        if (e.matches('select')) { e.selectedIndex = Math.floor(rnd() * e.options.length); e.dispatchEvent(new Event('change', { bubbles: true })); }
        else if (e.matches('input[type=range]')) { e.value = String(Number(e.min) + rnd() * (Number(e.max) - Number(e.min))); e.dispatchEvent(new Event('input', { bubbles: true })); }
        else if (e.matches('.v button')) { for (const t of ['pointerdown', 'pointerup']) e.dispatchEvent(new PointerEvent(t, { bubbles: true, cancelable: true })); }
        else e.click();
      }
      if (rnd() < 0.05) document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
      __mk.n++;
      setTimeout(step, 150 + rnd() * 400);
    };
    step();
  `);
  const t0 = Date.now();
  let lastFrames = 0;
  while (Date.now() - t0 < DUR) {
    await sleep(10000);
    const st = await dev.eval(`const d=__sim.device, m=d.monitor.measured; const bad=Object.entries(m).filter(([k,v])=>typeof v==='number'&&!Number.isFinite(v)).map(([k])=>k); return {n:__mk.n, frames:__mk.frames, power:d.s.power, mode:d.s.mode, overlay:d.s.overlay?.k??null, bad}`);
    const si = await ins.eval(`return {n:__mk.n, last:__mk.last.slice(-3), mode: __instr.mode}`);
    const stuck = st.frames === lastFrames;
    lastFrames = st.frames;
    console.log(`${Math.round((Date.now() - t0) / 1000)} s  Gerät ${st.n} Eingaben, ${st.frames} Frames, ${st.power}/${st.mode}/${st.overlay}${st.bad.length ? ' NaN:' + st.bad : ''}${stuck ? ' FAIL keine Frames' : ''} | Instruktor ${si.n} Klicks ${JSON.stringify(si.last)} (${si.mode})`);
    if (errors.length) { console.log('FAIL JS-Fehler nach', Math.round((Date.now() - t0) / 1000), 's'); break; }
  }
  await dev.eval('__mk.stop = true'); await ins.eval('__mk.stop = true');
  console.log(`Monkey seed ${SEED}: ${errors.length ? 'FAIL' : 'ok'}`);
};
