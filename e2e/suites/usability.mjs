// Bedienhilfen im Instruktor: Rückgängig nach Senden/Sofort, Gerätestatus, Zeitmarke per langem Druck, Ablauf als Schritte,
// große ±-Tasten im Ablauf, „Zuletzt gesendet“ in der Fußleiste
let fails = 0, passes = 0;
const ok = (c, msg) => { if (c) passes++; else { fails++; console.log('  ✗', msg); } };
export default async ({ page, sleep }) => {
  const dev = await page('/monitor', { w: 900, h: 700 });
  await dev.eval(`const t=performance.now(); __sim.feed({kind:'down',control:'POWER',t,source:'mouse'}); __sim.feed({kind:'up',control:'POWER',t:t+150,source:'mouse'});`);
  const ins = await page('/instructor.html?start=frei', { w: 1180, h: 820, touch: true });
  await ins.eval(`localStorage.clear(); location.reload()`); await sleep(6000);
  const I = (js) => ins.eval(`const I = __instr; ${js}`);
  const devHr = () => dev.eval(`return __sim.device.physio.state.hr`);

  console.log('1) Rückgängig');
  await I(`I.setDraft('hr', 150)`); await sleep(200);
  await ins.tap('#send'); await sleep(1500);
  ok(await devHr() === 150, `gesendet: HF ${await devHr()}`);
  ok(await ins.eval(`const t = document.querySelector('#toast'); return t.classList.contains('on') && !!t.querySelector('.tAct')`), 'Hinweis mit „Rückgängig“');
  await ins.tap('#toast .tAct'); await sleep(1500);
  ok(await devHr() === 72, `rückgängig: HF ${await devHr()}`);
  ok(await ins.eval(`return document.querySelector('#toast').textContent.startsWith('Rückgängig gemacht')`), 'Bestätigung');
  await I(`I.setTab('quick')`); await sleep(200);
  await ins.eval(`[...document.querySelectorAll('.round')].find((b) => b.textContent.startsWith('VF')).click()`); await sleep(1500);
  ok(await dev.eval(`return __sim.device.physio.state.rhythm`) === 'VF', 'Sofort: VF');
  await ins.tap('#toast .tAct'); await sleep(1500);
  const after = await dev.eval(`const p = __sim.device.physio.state; return p.rhythm + ' ' + p.hr + ' ' + p.pulse`);
  ok(after.startsWith('SR 72 true'), `Sofort rückgängig: ${after}`);
  // only while the toast shows
  await I(`I.setDraft('spo2', 85)`); await ins.tap('#send'); await sleep(7000);
  ok(await ins.eval(`return !document.querySelector('#toast').classList.contains('on')`), 'Hinweis verschwindet nach 6 s');
  await I(`I.setDraft('spo2', 97)`); await ins.tap('#send'); await sleep(1000);

  console.log('3) Zeitmarke per langem Druck');
  await ins.tap('#markerBtn', 900); await sleep(400);
  ok(await ins.eval(`return document.querySelector('#modal').hidden && /^Marker \\d+ gesetzt$/.test(document.querySelector('#toast').textContent)`), `lang drücken: Zeitmarke ohne Dialog (${await ins.eval(`return document.querySelector('#toast').textContent`)})`);
  await ins.tap('#markerBtn'); await sleep(400);
  ok(await ins.eval(`return !document.querySelector('#modal').hidden && !!document.querySelector('#modal .markChip')`), 'kurz tippen danach: Dialog wie bisher');
  await ins.eval(`[...document.querySelectorAll('#modal .mbtn')].find((b) => b.textContent === 'Abbrechen').click()`); await sleep(200);

  console.log('Reiter EKG ohne Scrollen');
  for (const [w, hh] of [[1180, 820], [1180, 740], [1180, 690], [820, 1180]]) {
    await ins.resize(w, hh); await sleep(600);
    // 690/740 px = Safari with its bars, never fullscreen (which keeps room at the top for Safari's ✕)
    await ins.eval(`document.body.toggleAttribute('data-fs', ${hh > 740} && document.body.hasAttribute('data-fs'))`);
    await I(`I.setTab('quick')`); await sleep(300);
    // sliders below each other: the knobs never touch (the knob is always 36 px unless --thumb says otherwise)
    const gap = await ins.eval(`let g = 99; for (const box of document.querySelectorAll('.quickPage .ext .rows')) { const y = [...box.querySelectorAll('input[type=range]')].filter(e => e.offsetParent).map(e => { const r = e.getBoundingClientRect(); return [r.top + r.height / 2, parseFloat(getComputedStyle(e).getPropertyValue('--thumb')) || 36]; });
      for (let i = 1; i < y.length; i++) g = Math.min(g, y[i][0] - y[i - 1][0] - y[i][1]); } return Math.round(g)`);
    ok(gap >= 6 && gap < 99, `${w}x${hh}: Schieberegler berühren sich nicht (Abstand ${gap} px)`);
    const o = await ins.eval(`const m = document.querySelector('#main'); return [m.scrollHeight, m.clientHeight, document.querySelectorAll('.quickPage .qRhythm').length]`);
    await ins.shot(`quick_${w}x${hh}.png`);
    // no text cut off or running under its slider
    const cut = await ins.eval(`const out = [...document.querySelectorAll('.quickPage *')].filter(e => e.offsetParent && !e.closest('select') && getComputedStyle(e).textOverflow === 'ellipsis' && e.scrollWidth > e.clientWidth + 1).map(e => e.textContent);
      for (const r of document.querySelectorAll('.ext .row')) { const l = r.querySelector('span'), i = r.querySelector('input'); if (!i || !r.offsetParent) continue; const g = document.createRange(); g.selectNodeContents(l); if (g.getBoundingClientRect().right > i.getBoundingClientRect().left + 1) out.push('unter dem Regler: ' + l.textContent); }
      return out.join(' | ')`);
    ok(!cut, `${w}x${hh}: Reiter EKG ohne abgeschnittene Texte: ${cut}`);
    ok(o[0] <= o[1] + 1 && o[2] === 12, `${w}x${hh}: Reiter EKG mit ${o[2]} Rhythmen und allen Reglern ohne Scrollen (${o[0]} / ${o[1]} px)`);
  }
  await ins.resize(1180, 820); await sleep(600);

  console.log('Journal: Werteänderungen kurz hintereinander in einer Zeile');
  for (const v of [94, 92, 90]) { await I(`I.setDraft('spo2', ${v})`); await ins.tap('#send'); await sleep(700); }
  await I(`I.setRTab('ev')`); await sleep(500);
  const row = await ins.eval(`return [...document.querySelectorAll('.evPage .feed:not(.docs) .ev')].slice(0, 2).map((e) => e.textContent)`);
  ok(row[0]?.includes('SpO₂ 94 → 92 → 90') && !row[1]?.includes('SpO₂ 92'), `eine Zeile: ${row[0]}`);
  await I(`I.setRTab('mon')`);
  await I(`I.setDraft('spo2', 97)`); await ins.tap('#send'); await sleep(700);

  console.log('6) Zuletzt gesendet');
  // send bar always visible: transition, discard and send also without a draft; the last send below the transition
  const bar = `const v = (q) => { const e = document.querySelector(q); return getComputedStyle(e).visibility === 'visible' && e.getBoundingClientRect().width > 0; }; const R = (q) => { const r = document.querySelector(q).getBoundingClientRect(); return [r.x, r.y, r.width, r.height].map(Math.round).join(); }; return { vis: ['#bottom .trans input', '#discard', '#send', '#bottom .lastSent'].every(v), last: document.querySelector('#bottom .lastSent').textContent, send: document.querySelector('#send').disabled, pos: ['#bottom .trans', '#discard', '#send', '#bottom .lastSent'].map(R).join('|') }`;
  const last = await ins.eval(bar);
  ok(last.vis && last.send && /^Zuletzt gesendetvor \d+:\d\d · .*SpO₂ 97/.test(last.last), `ohne Entwurf: Übergang, Verwerfen, Senden (gesperrt) und „Zuletzt gesendet“ sichtbar: ${last.last}`);
  await I(`I.setDraft('hr', 90)`); await sleep(300);
  const withDraft = await ins.eval(bar);
  ok(withDraft.vis && !withDraft.send && withDraft.pos === last.pos, `mit Entwurf: Senden frei, nichts verschiebt sich (${last.pos} → ${withDraft.pos})`);
  await ins.tap('#discard'); await sleep(300);

  console.log('Debriefing ohne Szenario: erst mit Szenariozeit, Dauer läuft mit');
  await I(`I.setTab('debrief')`); await sleep(400);
  const free = () => ins.eval(`const f = [...document.querySelectorAll('.fact')].find((e) => e.querySelector('small')?.textContent === 'Dauer'); const s = (t) => t.split(':').reduce((a, x) => a * 60 + Number(x), 0);
    return f ? [s(f.querySelector('b').textContent), s(document.querySelector('#bottom .clock b').textContent)] : null`);
  ok(!(await free()), 'ohne Szenario und ohne Szenariozeit: keine Daten, obwohl rechts getippt wurde');
  await ins.tap('#bottom .clock'); await sleep(1500);
  const f1 = await free(); await sleep(2500); const f2 = await free();
  ok(f1 && Math.abs(f1[0] - f1[1]) <= 1 && f2[0] > f1[0], `freie Übung: Dauer ${f1?.[0]} s = Szenariozeit ${f1?.[1]} s, dann ${f2?.[0]} s`);

  console.log('4/5) Ablauf als Schritte, große ±-Tasten');
  ok(await ins.eval(`return !document.querySelector('#main .tabs .stepNo') && !!document.querySelector('#main .tabs .stepArrow')`), 'Reiter Szenarien › Debriefing (ohne Nummern)');
  await I(`I.setTab('scen')`); await sleep(300);
  await ins.eval(`document.querySelector('.libRow').click()`); await sleep(500);
  await ins.eval(`document.querySelector('.startBtn').click()`); await sleep(1500);
  ok((await ins.eval(`return document.querySelector('#bottom .lastSent b').textContent`)).includes('Szenario: '), 'Szenariostart: „Zuletzt gesendet“ nennt die Phase, nicht den Zustand davor');
  await I(`I.setRTab('ev')`); await sleep(400);
  ok(await ins.eval(`return [...document.querySelectorAll('.evPage .feed:not(.docs) .ev.scen')].some((e) => e.textContent.includes('Phase 1'))`), 'Journal: Phasenwechsel hervorgehoben');
  await I(`I.setRTab('mon')`);
  const pm = await ins.eval(`return [...document.querySelectorAll('.runVitals .steps button')].filter((b) => b.offsetParent).map((b) => Math.round(b.getBoundingClientRect().height))`);
  ok(pm.length >= 8 && Math.min(...pm) >= 32, `±-Tasten im Ablauf mindestens 32 px hoch (${pm.join(',')})`);

  console.log('Debriefing: Dauer läuft mit');
  await I(`I.setTab('debrief')`); await sleep(400);
  const dur = () => ins.eval(`const f = [...document.querySelectorAll('.fact')].find((e) => e.querySelector('small')?.textContent === 'Dauer'); return f ? f.querySelector('b').textContent : null`);
  const d1 = await dur(); await sleep(2500); const d2 = await dur();
  ok(d1 && d2 && d1 !== d2, `Dauer zählt ohne Tippen weiter (${d1} → ${d2})`);

  // ── (further checks above this line; the device check below ends the device) ──
  console.log('2) Gerätestatus');
  const st = () => ins.eval(`const b = document.querySelector('#devBox b'); return b.className + ' | ' + b.textContent + ' | ' + document.querySelector('#devBox').className`);
  ok((await st()).startsWith('st on | ein | '), `Monitor ein: ${await st()}`);
  ok(await ins.eval(`return document.querySelector('#devBox small').textContent`) === 'Monitor', 'Beschriftung „Monitor“');
  const rgb = () => ins.eval(`return getComputedStyle(document.querySelector('#devBox b')).color.match(/\\d+/g).map(Number)`);
  const [r1, g1] = await rgb();
  ok(g1 > r1, `„ein“ grün (${r1}, ${g1})`);
  await dev.s('Page.navigate', { url: 'about:blank' }); await sleep(4500);
  const lost = await st();
  const [r2, g2] = await rgb();
  ok(lost.startsWith('st lost | aus') && lost.includes('alarmBox lost') && r2 > g2 && await ins.eval(`return document.querySelector('#devBox small').textContent`) === 'Monitor\ngetrennt', `Monitor weg: „aus“ rot (${lost})`);
  console.log(`Usability-E2E: ${passes} ok, ${fails} fehlgeschlagen`);
  if (fails) throw new Error(`${fails} Prüfungen fehlgeschlagen`);
};
