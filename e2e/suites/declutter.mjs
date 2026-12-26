// Übersicht: nichts abgeschnitten, Fußleiste nur mit dem Nötigen, jede Bedienung an einer Stelle, Debriefing über die ganze Breite
let fails = 0, passes = 0;
const ok = (c, msg) => { if (c) passes++; else fails++; console.log(c ? '  ✓' : '  ✗', msg); };
export default async ({ page, sleep }) => {
  const dev = await page('/monitor', { w: 900, h: 700 });
  await dev.eval(`const t=performance.now(); __sim.feed({kind:'down',control:'POWER',t,source:'mouse'}); __sim.feed({kind:'up',control:'POWER',t:t+150,source:'mouse'});`);
  const ins = await page('/instructor.html?start=frei', { w: 1180, h: 820, touch: true });
  await ins.eval(`localStorage.clear(); location.reload()`); await sleep(6000);
  const I = (js) => ins.eval(`const I = __instr; ${js}`);
  const seen = (q) => ins.eval(`const e = document.querySelector(${JSON.stringify(q)}); return !!e && !!e.offsetParent && getComputedStyle(e).visibility === 'visible'`);
  // text wider or higher than its box, or a chip whose label reaches its edge
  const cut = (root) => ins.eval(`const out = []; for (const e of document.querySelectorAll(${JSON.stringify(root)} + ' :is(b, span, small, div, button, option)')) { if (!e.offsetParent || !e.textContent.trim() || e.querySelector('svg, img')) continue; const s = getComputedStyle(e);
    if (s.visibility !== 'visible') continue; const hid = s.overflowX !== 'visible' || s.textOverflow === 'ellipsis'; if (hid && s.overflowX !== 'auto' && (e.scrollWidth > e.clientWidth + 1 || e.scrollHeight > e.clientHeight + 3)) out.push(e.className + ' „' + e.textContent.trim().slice(0, 30) + '“ ' + e.scrollWidth + '/' + e.clientWidth); } return [...new Set(out)].join(' | ')`);

  console.log('1) Fußleiste: Übergang und Senden nur mit Entwurf');
  const BAR = ['#bottom .trans input', '#discard', '#send'];
  const pos = () => ins.eval(`return [...document.querySelectorAll('.barL > *, .barR > *')].filter(e => getComputedStyle(e).display !== 'none').map(e => { const r = e.getBoundingClientRect(); return Math.round(r.x) + ',' + Math.round(r.width); }).join('|')`);
  ok(!(await Promise.all(BAR.map(seen))).some(Boolean) && await seen('#bottom .lastSent'), 'ohne Entwurf: nur „Zuletzt gesendet“');
  const p0 = await pos();
  // swiping over the empty bar must not trigger the browser's „back“
  const touch = (type, x, y) => ins.s('Input.dispatchTouchEvent', { type, touchPoints: type === 'touchEnd' ? [] : [{ x, y }] });
  await touch('touchStart', 400, 780); await touch('touchMove', 600, 774); await sleep(60); await touch('touchMove', 900, 760); await touch('touchEnd'); await sleep(500);
  ok(await ins.eval(`return location.pathname`) === '/instructor.html', 'Wischen über die leere Leiste verlässt die App nicht');
  await I(`I.setDraft('hr', 90)`); await sleep(300);
  ok((await Promise.all(BAR.map(seen))).every(Boolean), 'mit Entwurf: Übergang, Verwerfen, Senden');
  ok(await pos() === p0, 'nichts verschiebt sich');
  await ins.tap('#send'); await sleep(900);
  ok(!(await seen('#send')), 'gesendet: wieder leer');
  ok(await seen('#themeBtn') === false && !(await ins.eval(`return !!document.querySelector('#bottom #themeBtn')`)), 'Darstellung nicht mehr in der Fußleiste');
  await I(`I.setRTab('tech')`); await sleep(300);
  await ins.tap(`$document.querySelector('.themeSeg [data-theme-choice=dark]')`); await sleep(200);
  ok(await ins.eval(`return document.documentElement.dataset.theme`) === 'dark', 'Einstellungen → Technik: Dunkel');
  await ins.tap(`$document.querySelector('.themeSeg [data-theme-choice=light]')`); await sleep(200);

  console.log('2) Vitalwerte und EKG: jede Bedienung nur einmal');
  await I(`I.setRTab('sen')`); await sleep(200);
  ok(!(await cut('#rightBody')), `Einstellungen ohne gekürzte Wörter: ${await cut('#rightBody')}`);
  const names = async (t) => { await I(`I.setTab('${t}')`); await sleep(300); return ins.eval(`return [...document.querySelectorAll('#main > .page:not([hidden]) :is(.ttl, .row > span, .sw > span, .chip, .sectionTitle)')].filter(e => e.offsetParent).map(e => e.textContent)`); };
  const vital = await names('vital'), ekg = await names('quick');
  const has = (l, w) => l.some((x) => x.includes(w));
  // rarely changed: neither on the start page nor on the ECG page itself, only in the dialog „Weitere Werte“
  await ins.tap('.rareBtn'); await sleep(300);
  const rare = await ins.eval(`return [...document.querySelectorAll('.rareModal :is(.ttl, .row > span, .sw > span, .chip)')].filter(e => e.offsetParent).map(e => e.textContent)`);
  for (const w of ['Temperatur', 'Perfusion', 'Obstruktion']) ok(has(rare, w) && !has(vital, w) && !has(ekg, w), `${w} nur unter „Weitere Werte“`);
  for (const [w, h] of [[1180, 820], [1180, 690], [820, 1180], [390, 844]]) {
    await ins.resize(w, h); await sleep(300);
    ok(await ins.eval(`const b = document.querySelector('.rareModal'); return !!b && b.scrollHeight <= b.clientHeight + 1`), `${w}x${h}: „Weitere Werte“ ohne Scrollen`);
    ok(!(await cut('.rareModal')), `${w}x${h}: „Weitere Werte“ nicht abgeschnitten: ${await cut('.rareModal')}`);
  }
  await ins.resize(1180, 820); await sleep(300);
  await ins.shot('declutter_rare.png');
  if (has(rare, 'Temperatur')) await ins.tap(`$[...document.querySelectorAll('.rareModal .tile')].find(t => t.textContent.startsWith('Temperatur')).querySelector('.steps button:last-child')`);
  await ins.tap('#modal .actions button'); await sleep(200);
  ok(await ins.eval(`return document.querySelector('.rareBtn').classList.contains('pend')`), 'Temperatur vorgemerkt: Taste „Weitere Werte“ gelb');
  await ins.tap('#send'); await sleep(900);
  ok(await dev.eval(`return Math.round(__sim.device.physio.state.temp1 * 10)`) === 369, 'Temperatur aus „Weitere Werte“ am Monitor');
  for (const w of ['VES', 'ST-Hebung']) ok(!has(vital, w) && has(ekg, w), `${w} nur im EKG`);
  ok(!has(ekg, 'Thoraxkompressionen laufen'), 'EKG: HLW nur als Taste');
  ok(!(await cut('.quickPage')), `EKG ohne gekürzte Wörter: ${await cut('.quickPage')}`);
  const heads = await ins.eval(`return [...document.querySelectorAll('.quickPage > .secHead')].map(e => e.textContent).join(' ')`);
  ok(heads.includes('ohne „Senden“') && heads.includes('wird vorgemerkt'), `EKG: Wirkung steht dabei (${heads})`);
  await ins.resize(390, 844); await sleep(500);
  ok(await ins.eval(`return [...document.querySelectorAll('.quickPage > .secHead > *')].every(e => e.getBoundingClientRect().right <= document.querySelector('.quickPage').getBoundingClientRect().right)`), 'Handy: Überschriften im EKG passen');
  await ins.resize(1180, 820); await sleep(500);
  await I(`I.setTab('vital')`); await sleep(300);
  ok(!(await cut('.page.vital')), `Vitalwerte ohne gekürzte Wörter: ${await cut('.page.vital')}`);
  const g = await ins.eval(`const R = (q) => document.querySelector(q).getBoundingClientRect(); return [R('.tile.hf .dial').width, R('.tile.hf .steps button').height].map(Math.round)`);
  ok(g[0] <= 150 && g[1] >= 56, `kleinere Ringe, größere Tasten (${g.join(' / ')} px)`);
  await I(`I.setTab('quick')`); await ins.tap(`$[...document.querySelectorAll('.round')].find(b => b.textContent.startsWith('HLW'))`); await sleep(1200);
  const hlw = () => ins.eval(`return [...document.querySelectorAll('.round, .runHlw')].filter(b => b.textContent.startsWith('HLW')).map(b => b.querySelector('.alt .on').textContent + b.classList.contains('hot')).join('|')`);
  ok(await hlw() === 'läufttrue|läufttrue', `HLW: beide Tasten mit demselben Zustand (${await hlw()})`);
  await ins.tap(`$[...document.querySelectorAll('.round')].find(b => b.textContent.startsWith('HLW'))`); await sleep(1200);

  console.log('3) Ablauf');
  await I(`I.setTab('scen')`); await sleep(300);
  await ins.eval(`[...document.querySelectorAll('.libRow')].find(r => r.textContent.startsWith('Kammerflimmern nach')).click()`); await sleep(500);
  await ins.eval(`document.querySelector('.startBtn').click()`); await sleep(2500);
  for (const [w, h] of [[1180, 820], [1180, 740], [820, 1180], [1366, 1024], [390, 844]]) {
    await ins.resize(w, h); await sleep(500);
    const c = `${await cut('.runVitals')}${w > 700 ? await cut('#bottom') : ''}`;
    ok(!c, `${w}x${h}: Werte und Fußleiste nicht abgeschnitten: ${c}`);
    if (w === 1180) await ins.shot(`declutter_run_${h}.png`);
  }
  await ins.resize(1180, 820); await sleep(500);
  ok(/^Zuletzt gesendetvor \d+:\d\d$/.test(await ins.eval(`return document.querySelector('#bottom .lastSent').textContent`)), 'Zuletzt gesendet: nur die Zeit');
  const bg = (q) => ins.eval(`return getComputedStyle(document.querySelector('${q}')).backgroundColor`);
  ok(await bg('.goBtn') === 'rgb(254, 110, 1)', `„Weiter“ ist die Hauptaktion (${await bg('.goBtn')})`);
  ok(await bg('.endBtn') === await bg('.infoChip'), '„Ende …“ ist ruhig wie „Infos …“');
  ok((await ins.eval(`return [...document.querySelectorAll('.savers button')].map(b => b.textContent).join('|')`)) === 'Leichter|Schwerer', 'Rettungsanker nach ihrer Wirkung benannt');
  const top0 = await ins.eval(`return document.querySelector('.runVitals .secHead').getBoundingClientRect().top`);
  await ins.tap('.rvFold'); await sleep(300);
  ok(!(await seen('.rvCols')) && await seen('.runHlw') && await ins.eval(`return document.querySelector('.runVitals .secHead').getBoundingClientRect().top`) === top0, 'Vitalwerte eingeklappt, HLW bleibt, Kopf steht still');
  await ins.tap('.rvFold'); await sleep(300);
  ok(await seen('.rvCols'), 'wieder aufgeklappt');

  console.log('4) Ende und Debriefing');
  await ins.tap('.runHead .endBtn'); await sleep(300);
  await ins.eval(`[...document.querySelectorAll('#modal .mbtn')].find(b => b.textContent === 'Beenden').click()`); await sleep(700);
  ok(!(await ins.eval(`const t = document.querySelector('#toast'); return t.classList.contains('on') && t.textContent.includes('Szenario beendet')`)), 'keine Meldung über dem Notizfeld');
  const t1 = await ins.eval(`return document.querySelector('#bottom .clock b').textContent`); await sleep(2500);
  ok(await ins.eval(`return document.querySelector('#bottom .clock b').textContent`) === t1, 'Szenariozeit steht nach dem Ende');
  const wide = () => ins.eval(`const R = (q) => document.querySelector(q).getBoundingClientRect(); return { page: Math.round(R('.dbPage').width), body: !!document.querySelector('#rightBody').offsetParent, tab: Math.round(R('#main .tabs button[data-tab=debrief]').left), rt: Math.round(R('.rtabs button').left), on: document.querySelectorAll('.rtabs .on').length, scroll: document.querySelector('#main').scrollHeight - document.querySelector('#main').clientHeight }`);
  const w1 = await wide();
  await ins.shot('declutter_debrief.png');
  ok(w1.page > 1120 && !w1.body && w1.on === 0, `Debriefing über die ganze Breite (${JSON.stringify(w1)})`);
  await ins.tap(`$document.querySelectorAll('.rtabs button')[1]`); await sleep(300);
  const w2 = await wide();
  ok(w2.body && w2.page < 800 && w2.tab === w1.tab && w2.rt === w1.rt, `Journal antippen: rechte Spalte wieder da, Reiter stehen still (${JSON.stringify(w2)})`);
  await ins.tap(`$document.querySelectorAll('.rtabs button')[1]`); await sleep(300);
  ok((await wide()).page > 1120, 'nochmal antippen: wieder zu');
  await I(`I.setTab('scen')`); await sleep(300);
  ok((await wide()).body, 'anderer Reiter: rechte Spalte immer da');
  console.log(`${passes} bestanden, ${fails} fehlgeschlagen`);
  if (fails) throw new Error(`${fails} Prüfungen fehlgeschlagen`);
};
