// Oberfläche nach Umbau: keine Kopfleiste, Fußleiste ohne Überlappung, Regler groß, Tasten am Regler, Ablauf sichtbar
let fails = 0, passes = 0;
const ok = (c, msg) => { if (c) passes++; else { fails++; console.log('  ✗', msg); } };
export default async ({ page, sleep }) => {
  const dev = await page('/', { w: 900, h: 700 });
  await dev.eval(`const t=performance.now(); __sim.feed({kind:'down',control:'POWER',t,source:'mouse'}); __sim.feed({kind:'up',control:'POWER',t:t+150,source:'mouse'});`);
  const ins = await page('/instructor.html', { w: 1180, h: 820, touch: true });
  await ins.eval(`localStorage.clear(); location.reload()`); await sleep(4000);
  const sizes = [[1180, 820, 'wide', 150], [1180, 740, 'wide', 135], [820, 1180, 'tall', 140], [1440, 900, 'wide', 190], [390, 844, 'phone', 90]];
  for (const [w, hgt, lay, minDial] of sizes) {
    await ins.resize(w, hgt); await sleep(700);
    const tag = `${w}x${hgt}`;
    if (lay === 'phone') await ins.eval(`[...document.querySelectorAll('#nav button')][1].click()`);
    await sleep(200);
    const r = await ins.eval(`
      const R = (e) => e.getBoundingClientRect();
      const o = { layout: document.body.dataset.layout, top: !!document.querySelector('#top, .brand, #libBtn, #scenarioPill') };
      // Fußleiste: sichtbare Elemente überlappen nicht und bleiben im Bild
      const kids = [...document.querySelector('#bottom').children].filter((e) => e.offsetParent);
      o.botOut = kids.filter((e) => R(e).right > innerWidth + 1 || R(e).left < -1).map((e) => e.id || e.className);
      o.botOverlap = [];
      for (let i = 1; i < kids.length; i++) if (R(kids[i]).left < R(kids[i - 1]).right - 1) o.botOverlap.push((kids[i - 1].id || kids[i - 1].className) + '/' + (kids[i].id || kids[i].className));
      // Inhalte in der Fußleiste abgeschnitten/überlappend?
      for (const k of kids) for (const c of k.querySelectorAll('*')) { if (!c.offsetParent || !c.textContent.trim() || c.children.length) continue; const a = R(c), b = R(k); if (a.right > b.right + 2 && getComputedStyle(c).textOverflow !== 'ellipsis' && getComputedStyle(c.parentElement).textOverflow !== 'ellipsis') o.botOverlap.push('Text ragt: ' + c.textContent.trim().slice(0, 20)); }
      const hf = document.querySelector('.tile.hf'); const dial = hf.querySelector('.dial');
      const plus = [...hf.querySelectorAll('.steps button')][1], minus = [...hf.querySelectorAll('.steps button')][0];
      o.dial = Math.round(R(dial).width);
      o.dialInTile = R(dial).top >= R(hf).top - 1 && R(dial).bottom <= R(hf).bottom + 1 && R(dial).left >= R(hf).left - 1 && R(dial).right <= R(hf).right + 1;
      o.gap = Math.round(Math.min(Math.abs(R(plus).left - R(dial).right), Math.abs(R(plus).top - R(dial).bottom)));
      o.plusAbove = R(plus).top < R(minus).top;
      o.pair = Math.round(Math.hypot(R(plus).left - R(minus).left, R(plus).top - R(minus).top));
      o.btn = Math.round(Math.min(R(plus).width, R(plus).height));
      const bp = document.querySelector('.tile.bp');
      o.bpDial = Math.round(R(bp.querySelector('.dial')).width);
      o.bpInTile = [...bp.querySelectorAll('.steps button, .dial')].every((e) => R(e).right <= R(bp).right + 1 && R(e).bottom <= R(bp).bottom + 1);
      const m = document.querySelector('#main'); o.mainScroll = m.scrollHeight - m.clientHeight;
      const db = document.querySelector('#drawerBtn'); o.drawerVis = !!db.offsetParent; o.drawerTxt = db.textContent;
      o.navDot = !!document.querySelector('#nav .pwr'); o.navTxt = [...document.querySelectorAll('#nav button')].map((b) => b.textContent.trim()).join('|');
      return o;`);
    ok(r.layout === lay, `${tag}: Layout ${r.layout}`);
    ok(!r.top, `${tag}: keine Kopfleiste`);
    ok(!r.botOut.length, `${tag}: Fußleiste im Bild ${r.botOut}`);
    ok(!r.botOverlap.length, `${tag}: Fußleiste ohne Überlappung ${r.botOverlap.join(', ')}`);
    ok(r.dial >= minDial, `${tag}: HF-Regler groß genug (${r.dial} ≥ ${minDial})`);
    ok(r.dialInTile && r.bpInTile, `${tag}: Regler und Tasten in der Kachel`);
    ok(r.btn >= 40, `${tag}: Tasten groß genug (${r.btn})`);
    if (lay !== 'phone') {
      ok(r.gap <= 24, `${tag}: Tasten dicht am Regler (${r.gap} px)`);
      ok(r.plusAbove && r.pair <= 90, `${tag}: + über −, dicht beieinander (${r.pair} px)`);
      ok(r.mainScroll <= 2, `${tag}: Vitalwerte ohne Scrollen (${r.mainScroll} px)`);
      ok(r.bpDial >= minDial - 45, `${tag}: Blutdruck-Regler (${r.bpDial})`);
    } else {
      ok(r.pair <= 160, `${tag}: − und + nicht weit auseinander (${r.pair} px)`);
      ok(r.navDot && r.navTxt.startsWith('Zustände|Patient|'), `${tag}: Navigation ${r.navTxt}`);
    }
    ok(r.drawerVis === (lay === 'tall'), `${tag}: Zustände-Knopf nur hochkant (${r.drawerVis})`);
    if (lay === 'tall') ok(r.drawerTxt.includes('Ausgangszustand'), `${tag}: Zustände-Knopf zeigt Zustand: ${r.drawerTxt}`);
    await ins.shot(`L_${tag}.png`);
  }
  // Zustände-Knopf (hochkant): Seitenleiste öffnen, Zustand wählen → Knopf zeigt Entwurf
  await ins.resize(820, 1180); await sleep(600);
  await ins.tap('#drawerBtn'); await sleep(400);
  ok(await ins.eval(`return document.body.classList.contains('drawer')`), 'Seitenleiste offen');
  await ins.tap(`$[...document.querySelectorAll('.card')].find(c => c.textContent.includes('Hypoxie'))`); await sleep(500);
  ok(!(await ins.eval(`return document.body.classList.contains('drawer')`)), 'Seitenleiste nach Wahl zu');
  ok((await ins.eval(`return document.querySelector('#drawerBtn').textContent`)).includes('→ Hypoxie'), 'Knopf zeigt Entwurf');
  await ins.tap('#discard'); await sleep(300);
  // Szenarien-Knopf in der Fußleiste
  for (const [w, hgt] of [[1180, 740], [820, 1180], [390, 844]]) {
    await ins.resize(w, hgt); await sleep(600);
    ok((await ins.eval(`return document.querySelector('#scenBtn').textContent`)).includes('Szenarien') , `${w}x${hgt}: Szenarien-Knopf`);
    await ins.tap('#scenBtn'); await sleep(400);
    ok(await ins.eval(`return !document.querySelector('#modal').hidden && document.querySelectorAll('.scCard').length >= 6`), `${w}x${hgt}: Bibliothek öffnet`);
    await ins.eval(`document.querySelector('#modal .actions .mbtn, #modal h2 .iconBtn')?.click()`); await ins.eval(`window.__instr && document.querySelector('#modal').hidden || document.querySelector('#modal').click()`); await sleep(300);
  }
  // Szenario starten: Fußleiste zeigt Phase; Ablauf: nächster Schritt ohne Scrollen sichtbar
  await ins.resize(1180, 740); await sleep(600);
  if (await ins.eval(`return !document.querySelector('#modal').hidden`)) await ins.eval(`document.querySelector('#modal').dispatchEvent(new MouseEvent('click', {bubbles:true}))`);
  await sleep(300);
  await ins.eval(`return __instr.scen.openLibrary()`); await sleep(300);
  await ins.tap(`$[...document.querySelectorAll('.scCard')].find(c => c.querySelector('b').textContent.startsWith('Kammerflimmern nach')).querySelector('.mbtn.primary')`); await sleep(300);
  await ins.tap(`$[...document.querySelectorAll('.nextStep')].find(b => b.offsetParent)`); await sleep(300);
  await ins.tap(`$[...document.querySelectorAll('.startBtn')].find(b => b.offsetParent)`); await sleep(1500);
  const sb = await ins.eval(`return document.querySelector('#scenBtn').textContent`);
  ok(sb.includes('Phase 1/6') && sb.includes('Brustschmerz'), `Fußleiste zeigt Phase: ${sb}`);
  const rr = await ins.eval(`
    const R = (e) => e.getBoundingClientRect();
    const body = document.querySelector('#quick'), nb = document.querySelector('.nextBox'), line = document.querySelector('.phaseLine');
    return { right: Math.round(R(body).width), nextVisible: R(nb).bottom <= R(body).bottom + 1 && R(nb).top >= R(body).top - 1,
      dots: line.querySelectorAll('.dot').length, lines: line.querySelectorAll('.ln').length, on: line.querySelector('.dot.on')?.textContent,
      lineFits: R(line).right <= R(body).right + 1 };`);
  ok(rr.right >= 320, `Ablauf links breit genug (${rr.right})`);
  ok(rr.nextVisible, 'nächster Schritt ohne Scrollen sichtbar');
  ok(rr.dots === 6 && rr.lines === 5 && rr.on === '1' && rr.lineFits, `Zeitstrahl ${JSON.stringify(rr)}`);
  await ins.shot('L_run.png');
  // Bibliothek aus dem Ablauf, Szenario läuft weiter
  await ins.tap('.runHead .infoChip'); await sleep(300);
  await ins.tap(`$[...document.querySelectorAll('#modal .infoBtns .mbtn')].find(b => b.textContent.startsWith('Bibliothek'))`); await sleep(300);
  ok(await ins.eval(`return document.querySelectorAll('#modal .scCard').length >= 6`), 'Bibliothek aus dem Ablauf');
  await ins.eval(`document.querySelector('#modal').dispatchEvent(new MouseEvent('click', {bubbles:true}))`); await sleep(300);
  ok(await ins.eval(`return __instr.scen.running()`), 'Szenario läuft weiter');
  // Fußleiste antippen → Ablauf
  await ins.eval(`__instr.setRTab('mon')`); await sleep(200);
  await ins.tap('#scenBtn'); await sleep(300);
  ok(await ins.eval(`return !!document.querySelector('#quick .runBox').offsetParent`), 'Fußleiste zeigt Ablauf');
  // Weiter → Zeitstrahl rückt
  await ins.tap(`$[...document.querySelectorAll('.nextBtn')].find(b => b.textContent.includes('Kollaps'))`); await sleep(1200);
  ok(await ins.eval(`return document.querySelector('.phaseLine .dot.on').textContent === '2' && document.querySelector('.phaseLine .ln').classList.contains('past')`), 'Zeitstrahl Phase 2');
  ok((await ins.eval(`return document.querySelector('#scenBtn').textContent`)).includes('Phase 2/6'), 'Fußleiste Phase 2');
  for (const [w, hgt] of [[820, 1180], [390, 844]]) {
    await ins.resize(w, hgt); await sleep(600);
    if (hgt === 844) await ins.tap('#scenBtn'); await sleep(400);
    const v = await ins.eval(`const R = (e) => e.getBoundingClientRect(); const l = document.querySelector('.phaseLine'); return { fits: R(l).right <= innerWidth + 1 && R(l).left >= -1, vis: !!l.offsetParent }`);
    ok(v.vis && v.fits, `${w}x${hgt}: Zeitstrahl passt ${JSON.stringify(v)}`);
    const nv = await ins.eval(`const R = (e) => e.getBoundingClientRect(); const b = document.querySelector('#quick'), n = document.querySelector('.nextBox'); return R(n).top >= R(b).top - 1 && R(n).top < R(b).bottom - 40 && R(n).bottom <= R(b).bottom + 1`);
    ok(nv, `${w}x${hgt}: nächster Schritt sichtbar`);
    // Phasenname bleibt dabei sichtbar (nicht von der angehefteten Box verdeckt)
    const pv = await ins.eval(`const R = (e) => e.getBoundingClientRect(); const n = document.querySelector('.phName'), b = document.querySelector('.nextBox'), body = document.querySelector('#quick'); return R(n).bottom <= R(b).top + 1 && R(n).top >= R(body).top - 1`);
    ok(pv, `${w}x${hgt}: Phasenname sichtbar`);
    if (w === 820) { const ms = await ins.eval(`const m = document.querySelector('#main'); const d = document.querySelector('.tile.hf .dial').getBoundingClientRect().width; return [m.scrollHeight - m.clientHeight, Math.round(d)]`); ok(ms[0] <= 2 && ms[1] >= 100, `820x1180 im Szenario: Vitalwerte ohne Scrollen, Regler ${ms[1]} (${ms[0]})`); }
    const fb = await ins.eval(`
      const R = (e) => e.getBoundingClientRect();
      const kids = [...document.querySelector('#bottom').children].filter((e) => e.offsetParent);
      const bad = [];
      for (let i = 1; i < kids.length; i++) if (R(kids[i]).left < R(kids[i - 1]).right - 1) bad.push(kids[i].id || kids[i].className);
      for (const k of kids) for (const c of k.querySelectorAll('*')) { if (!c.offsetParent || !c.textContent.trim() || c.children.length) continue; if (R(c).right > R(k).right + 2 && getComputedStyle(c.parentElement).textOverflow !== 'ellipsis' && getComputedStyle(c).textOverflow !== 'ellipsis') bad.push('Text ragt: ' + c.textContent.trim()); }
      return [bad, document.querySelector('#scenBtn').innerText.trim()];`);
    ok(!fb[0].length, `${w}x${hgt}: Fußleiste im Szenario ohne Überlappung ${fb[0]} (${fb[1]})`);
    if (hgt === 844) ok(fb[1].includes('2/6'), `iPhone: Fußleiste zeigt 2/6 (${fb[1]})`);
    await ins.shot(`L_run_${w}x${hgt}.png`);
  }
  // Abbruch in Phase 2: Schockreaktion des Szenarios (VF bleibt) gilt danach nicht weiter
  await ins.resize(1180, 820); await sleep(500);
  ok(await dev.eval(`return JSON.stringify(__sim.device.shockOutcome)`) !== 'null', 'Szenario setzt Schockreaktion');
  await ins.tap(`$[...document.querySelectorAll('.endBtn')].find(b => b.offsetParent)`); await sleep(300);
  await ins.tap(`$[...document.querySelectorAll('#modal .mbtn')].find(b => b.textContent === 'Beenden')`); await sleep(1200);
  ok(await dev.eval(`return __sim.device.shockOutcome`) === null, 'nach Abbruch: Schockreaktion zurückgesetzt');
  ok((await ins.eval(`return document.querySelector('#scenBtn').textContent`)).includes('beendet'), 'Fußleiste: beendet');
  await ins.eval(`__instr.scen.close()`); await sleep(300);
  ok((await ins.eval(`return document.querySelector('#scenBtn').textContent`)).includes('Szenarien'), 'Fußleiste wieder Szenarien');
  console.log(`Layout-E2E: ${passes} ok, ${fails} fehlgeschlagen`);
  if (fails) throw new Error(`${fails} Prüfungen fehlgeschlagen`);
};
