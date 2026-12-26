// Aufbau des Instruktors: Kopf, Inhalt und Fußleiste je Seite in allen Größen, eine Hauptaktion je Ansicht, Monitorbild so groß
// wie möglich, Farben des Logos; Frontplatte des Monitors bleibt beim Umbau der Seite deckungsgleich
let fails = 0, passes = 0;
const ok = (c, msg) => { if (c) passes++; else { fails++; console.log('  ✗', msg); } };
export default async ({ page, sleep }) => {
  const dev = await page('/monitor', { w: 900, h: 700 });
  await dev.eval(`const t=performance.now(); __sim.feed({kind:'down',control:'POWER',t,source:'mouse'}); __sim.feed({kind:'up',control:'POWER',t:t+150,source:'mouse'});`);
  const ins = await page('/instructor.html', { w: 1180, h: 820, touch: true });
  await ins.eval(`localStorage.clear(); location.reload()`); await sleep(6000);
  await ins.eval(`window.__check = () => { const out = [], R = (e) => e.getBoundingClientRect(), W = innerWidth, H = innerHeight;
    const vis = (e) => e.offsetParent && getComputedStyle(e).visibility === 'visible';
    // parts beside each other do not overlap and stay in the picture
    const groups = [document.querySelector('#head'), ...document.querySelectorAll('.foot, .foot .ways, .strip, .body, .side, .freeWork, .v')].filter(Boolean);
    for (const g of groups) { const k = [...g.children].filter((e) => vis(e) && R(e).width > 1);
      for (const e of k) if (R(e).right > W + 1 || R(e).left < -1) out.push('außerhalb: ' + (e.className || e.id));
      for (let i = 0; i < k.length; i++) for (let j = i + 1; j < k.length; j++) { const a = R(k[i]), b = R(k[j]); if (a.left < b.right - 1 && b.left < a.right - 1 && a.top < b.bottom - 1 && b.top < a.bottom - 1) out.push('überdeckt: ' + (k[i].className || k[i].tagName) + ' / ' + (k[j].className || k[j].tagName)); } }
    // words cut off (phone: only the long name of a case in the head)
    for (const e of document.querySelectorAll('#head *, #main *')) { if (!vis(e) || !e.textContent.trim() || e.closest('select, .sr' + (W < 600 ? ', .name b' : '')) || e.querySelector('.alt')) continue; const s = getComputedStyle(e); if ((s.overflowX === 'hidden' || s.textOverflow === 'ellipsis') && e.scrollWidth > e.clientWidth + 1) out.push('gekürzt: ' + e.textContent.trim().slice(0, 30)); }
    // one main action at most on the page (orange), and it says what it does
    const main = [...document.querySelectorAll('#head button, #main button')].filter((b) => vis(b) && !b.disabled && getComputedStyle(b).backgroundColor === 'rgb(254, 110, 1)');
    if (main.length > 1) out.push('mehrere Hauptaktionen: ' + main.map((b) => b.textContent).join(' / '));
    return [...new Set(out)].slice(0, 5).join(', '); }`);
  const head = () => ins.eval(`return [...document.querySelectorAll('#head > *')].filter(e => e.offsetParent && e.getBoundingClientRect().width > 1).map(e => e.className.split(' ')[0]).join('|')`);
  const sizes = [[1180, 820, 'wide'], [1180, 690, 'wide'], [820, 1180, 'tall'], [1440, 900, 'wide'], [390, 844, 'phone']];
  const everywhere = async (what, more) => {
    for (const [w, h, lay] of sizes) {
      await ins.resize(w, h); await sleep(350);
      const tag = `${what} ${w}x${h}`;
      ok(await ins.eval(`return document.body.dataset.layout`) === lay, `${tag}: Layout ${lay}`);
      const o = await ins.eval(`return __check()`);
      ok(!o, `${tag}: ${o}`);
      const hh = await ins.eval(`return Math.round(document.querySelector('#head').getBoundingClientRect().height)`);
      ok(hh <= 74, `${tag}: Kopf bleibt schmal (${hh} px)`);
      if (more) await more(tag, w, h, lay);
      await ins.shot(`L_${what}_${w}x${h}.png`);
    }
    await ins.resize(1180, 820); await sleep(300);
  };
  await everywhere('Liste', async (tag) => {
    // text of the closed lists fits beside the arrow
    ok(await ins.eval(`const c = document.createElement('canvas').getContext('2d'); return [...document.querySelectorAll('.filter select')].every(e => { const s = getComputedStyle(e); c.font = s.fontWeight + ' ' + s.fontSize + ' ' + s.fontFamily; return c.measureText(e.selectedOptions[0].text).width <= e.clientWidth - parseFloat(s.paddingLeft) - parseFloat(s.paddingRight); })`), tag + ': Filter ganz zu lesen');
  });
  await ins.prepare('Kammerflimmern nach'); await everywhere('Vorbereitung');
  await ins.press('.prep .seg button', 'NKV', 200);
  await ins.press('#startScenario', '', 1500);
  ok(await head() === 'name|clock|hd', `Kopf im Szenario: Fall mit Fortschritt, Uhr, Mehr (${await head()})`);
  await everywhere('Szenario', async (tag, w, h, lay) => {
    const v = await ins.eval(`const R = (e) => e.getBoundingClientRect(), s = R(document.querySelector('.say h2')), g = R(document.querySelector('.ways .go')); return { say: s.top >= 0 && s.bottom < innerHeight, ways: g.top > 0 && g.bottom <= innerHeight }`);
    ok(v.say && v.ways, `${tag}: Phase und Weg ohne Scrollen sichtbar`);
    if (lay !== 'phone') ok(await ins.eval(`return [...document.querySelectorAll('#main, .body, .work, .list')].every(e => e.scrollHeight <= e.clientHeight + 1)`), `${tag}: ohne Scrollen`);
  });
  await ins.press('.ways .go', 'Kollaps', 1200);
  ok(await ins.eval(`const i = [...document.querySelectorAll('.prog i')]; return i.length === 7 && i[0].className === 'd' && i[1].className === 'c'`), 'Fortschritt: Phase 1 erledigt, 2 aktuell, 7 insgesamt');
  ok(await dev.eval(`return JSON.stringify(__sim.device.shockOutcome)`) !== 'null', 'Szenario setzt die Reaktion auf den Schock');
  // monitor drawer: picture as large as the drawer allows, 4 : 3
  for (const [w, h] of [[1180, 820], [820, 1180], [390, 844]]) {
    await ins.resize(w, h); await sleep(300); await ins.press('.mon', '', 700);
    const g = await ins.eval(`const s = document.querySelector('.live .screen').getBoundingClientRect(), b = document.querySelector('#sheet .shBody'), c = b.clientWidth - parseFloat(getComputedStyle(b).paddingLeft) * 2; return { w: Math.round(s.width), ratio: s.width / s.height, full: Math.abs(s.width - c) < 3, inside: s.right <= innerWidth && s.bottom <= innerHeight }`);
    ok(g.full && g.inside && Math.abs(g.ratio - 4 / 3) < 0.02, `${w}x${h}: Monitorbild so breit wie die Schublade (${JSON.stringify(g)})`);
    await ins.closeDrawer();
  }
  await ins.resize(1180, 820);
  await ins.drawer('Szenario beenden'); await sleep(900);
  ok(await dev.eval(`return __sim.device.shockOutcome`) === null, 'nach dem Ende: Reaktion auf den Schock zurückgesetzt');
  await everywhere('Abgleich');
  await ins.press('.foot .go', 'Zur Nachbesprechung'); await everywhere('Nachbesprechung');
  await ins.finishExercise(); await everywhere('Frei');
  ok(await head() === 'name|clock|hd', `Kopf der freien Übung (${await head()})`);
  // through the hub the drawer also has recording and announcement, the head the recording sign: everything still fits
  await ins.eval(`document.querySelector('.recOn').style.cssText = 'display: block; visibility: visible'; document.querySelector('.linkSt').textContent = 'Monitor antwortet nicht'`);
  for (const [w, h] of sizes) { await ins.resize(w, h); await sleep(200); const o = await ins.eval(`const k = [...document.querySelectorAll('#head > *')].filter(e => e.offsetParent && e.getBoundingClientRect().width > 1).map(e => e.getBoundingClientRect()); return k.every(r => r.right <= innerWidth + 1) && k.every((a, i) => k.slice(i + 1).every(b => a.right <= b.left + 1 || b.right <= a.left + 1 || a.bottom <= b.top + 1 || b.bottom <= a.top + 1))`); ok(o, `${w}x${h}: Kopf mit Aufnahme und Hinweis passt`); }
  await ins.resize(1180, 820); await ins.eval(`document.querySelector('.recOn').style.cssText = ''`);
  // colours: orange main action with navy text, readable; seconds do not move the clock
  await ins.eval(`__instr.setDraft('hr', 90)`); await sleep(200);
  const col = await ins.eval(`const L = (c) => { const v = c.match(/[\\d.]+/g).slice(0, 3).map((x) => { x /= 255; return x <= .03928 ? x / 12.92 : ((x + .055) / 1.055) ** 2.4; }); return .2126 * v[0] + .7152 * v[1] + .0722 * v[2]; };
    const s = getComputedStyle(document.querySelector('.go.send')), [x, y] = [L(s.backgroundColor), L(s.color)].sort((p, q) => q - p); return [s.backgroundColor, (x + .05) / (y + .05)]`);
  ok(col[0] === 'rgb(254, 110, 1)' && col[1] >= 4.5, `Hauptaktion orange, lesbar (${col[0]}, ${col[1].toFixed(1)} : 1)`);
  const wob = await ins.eval(`const b = document.querySelector('#head .clock'), t0 = b.textContent; const w = ['0:00', '0:01', '0:07', '0:11'].map(t => { b.textContent = t; return b.getBoundingClientRect().left; }); b.textContent = t0; return Math.max(...w) - Math.min(...w)`);
  ok(wob < 0.05, `Uhr steht still, während die Zeit läuft (${wob} px)`);
  await ins.eval(`document.querySelector('.go.discard').click()`);
  // rhythms with full name and their ECG picture
  await ins.press('.freeWork .key', 'Rhythmus');
  const q = await ins.eval(`const b = [...document.querySelectorAll('#sheet .rk')]; return { names: b.map(x => x.querySelector('b').textContent), img: b.every(x => x.querySelector('img').naturalWidth > 0), cut: b.filter(x => x.querySelector('b').scrollWidth > x.querySelector('b').clientWidth + 1).length }`);
  ok(q.names.includes('AV-Block II° Wenckebach') && q.names.includes('Supraventrikuläre Tachykardie') && q.names.includes('Kammerflimmern') && q.names.includes('Ausgangszustand') && new Set(q.names).size === q.names.length && q.img && !q.cut, `Rhythmen mit vollem Namen und EKG-Bild: ${q.names.join(', ')}`);
  await ins.closeDrawer();
  // Monitor: display stays on the front when the page lays out anew without a window resize (fullscreen → body[data-fs]
  // keeps Safari's ✕ clear); a mouse click on a laptop does not switch to fullscreen at all
  const scrOff = () => dev.eval(`const a = document.querySelector('#screenRect').getBoundingClientRect(), b = document.querySelector('#screen').getBoundingClientRect();
    return Math.max(...['left', 'top', 'width', 'height'].map((k) => Math.abs(a[k] - b[k])))`);
  await dev.s('Page.bringToFront'); await sleep(500); // a page in the background draws no frames (requestAnimationFrame)
  ok(await scrOff() < 1.5, `Monitor: Display auf der Front (${await scrOff()} px)`);
  await dev.eval(`document.body.toggleAttribute('data-fs', true)`); await sleep(400);
  ok(await scrOff() < 1.5, `Monitor im Vollbild-Rand (data-fs): Display bleibt auf der Front (${await scrOff()} px daneben)`);
  await dev.eval(`document.body.toggleAttribute('data-fs', false)`); await sleep(400);
  ok(await scrOff() < 1.5, `Monitor zurück: Display auf der Front (${await scrOff()} px)`);
  for (const type of ['mousePressed', 'mouseReleased']) await dev.s('Input.dispatchMouseEvent', { type, x: 20, y: 20, button: 'left', clickCount: 1 });
  await sleep(400);
  ok(await dev.eval(`return !document.fullscreenElement && !('fs' in document.body.dataset)`), 'Mausklick am Laptop: kein Vollbild');
  console.log(`Layout-E2E: ${passes} ok, ${fails} fehlgeschlagen`);
  if (fails) throw new Error(`${fails} Prüfungen fehlgeschlagen`);
};
