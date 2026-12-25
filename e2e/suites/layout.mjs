// Oberfläche nach Umbau: keine Kopfleiste, Fußleiste ohne Überlappung, Regler groß, Tasten am Regler, Ablauf sichtbar
let fails = 0, passes = 0;
const ok = (c, msg) => { if (c) passes++; else { fails++; console.log('  ✗', msg); } };
export default async ({ page, sleep }) => {
  const dev = await page('/monitor', { w: 900, h: 700 });
  await dev.eval(`const t=performance.now(); __sim.feed({kind:'down',control:'POWER',t,source:'mouse'}); __sim.feed({kind:'up',control:'POWER',t:t+150,source:'mouse'});`);
  const ins = await page('/instructor.html?start=frei', { w: 1180, h: 820, touch: true });
  await ins.eval(`localStorage.clear(); location.reload()`); await sleep(4000);
  const sizes = [[1180, 820, 'wide', 150], [1180, 740, 'wide', 135], [820, 1180, 'tall', 140], [1440, 900, 'wide', 190], [390, 844, 'phone', 90]];
  for (const [w, hgt, lay, minDial] of sizes) {
    await ins.resize(w, hgt); await sleep(700);
    const tag = `${w}x${hgt}`;
    if (lay === 'phone') await ins.eval(`[...document.querySelectorAll('#nav button')][0].click()`);
    await sleep(200);
    const r = await ins.eval(`
      const R = (e) => e.getBoundingClientRect();
      const o = { layout: document.body.dataset.layout, top: !!document.querySelector('#top, .brand, #libBtn, #scenarioPill') };
      // Fußleiste: sichtbare Elemente überlappen nicht und bleiben im Bild
      const kids = [...document.querySelectorAll('#bottom > :not(.barL, .barR), .barL > *, .barR > *')].filter((e) => e.offsetParent);
      o.botOut = kids.filter((e) => R(e).right > innerWidth + 1 || R(e).left < -1).map((e) => e.id || e.className);
      o.botOverlap = [];
      // je zwei Elemente überlappen sich nicht (auch bei zweizeiliger Fußleiste am Handy)
      const hit = (x, y) => { const a = R(x), b = R(y); return a.left < b.right - 1 && b.left < a.right - 1 && a.top < b.bottom - 1 && b.top < a.bottom - 1; };
      for (let i = 0; i < kids.length; i++) for (let j = i + 1; j < kids.length; j++) if (hit(kids[i], kids[j])) o.botOverlap.push((kids[i].id || kids[i].className) + '/' + (kids[j].id || kids[j].className));
      // Inhalte in der Fußleiste abgeschnitten/überlappend?
      for (const k of kids) for (const c of k.querySelectorAll('*')) { if (!c.offsetParent || !c.textContent.trim() || c.children.length) continue; const a = R(c), b = R(k); if (a.right > b.right + 2 && getComputedStyle(c).textOverflow !== 'ellipsis' && getComputedStyle(c.parentElement).textOverflow !== 'ellipsis') o.botOverlap.push('Text ragt: ' + c.textContent.trim().slice(0, 20)); }
      const hf = document.querySelector('.tile.hf'); const dial = hf.querySelector('.dial');
      const plus = [...hf.querySelectorAll('.steps button')][1], minus = [...hf.querySelectorAll('.steps button')][0];
      o.dial = Math.round(R(dial).width);
      o.dialInTile = R(dial).top >= R(hf).top - 1 && R(dial).bottom <= R(hf).bottom + 1 && R(dial).left >= R(hf).left - 1 && R(dial).right <= R(hf).right + 1;
      o.gap = Math.round(R(hf.querySelector('.steps')).left - R(dial).right);
      o.plusRight = R(plus).left > R(minus).right && Math.abs(R(plus).top - R(minus).top) < 2;
      o.pair = Math.round(Math.hypot(R(plus).left - R(minus).left, R(plus).top - R(minus).top));
      o.btn = Math.round(Math.min(R(plus).width, R(plus).height));
      const bp = document.querySelector('.tile.bp');
      o.bpDial = Math.round(R(bp.querySelector('.dial')).width);
      o.bpInTile = [...bp.querySelectorAll('.steps button, .dial')].every((e) => R(e).right <= R(bp).right + 1 && R(e).bottom <= R(bp).bottom + 1);
      const m = document.querySelector('#main'); o.mainScroll = m.scrollHeight - m.clientHeight;
      o.leftEdge = Math.round(R(m).left); o.noSide = !document.querySelector('#left, #quick, #drawerBtn');
      const tb = document.querySelector('#main > .tabs'); o.tabsFit = tb.scrollWidth <= tb.clientWidth + 1;
      o.navDot = !!document.querySelector('#nav .pwr'); o.navTxt = [...document.querySelectorAll('#nav button')].map((b) => b.textContent.trim()).join('|');
      return o;`);
    ok(r.layout === lay, `${tag}: Layout ${r.layout}`);
    ok(!r.top, `${tag}: keine Kopfleiste`);
    ok(!r.botOut.length, `${tag}: Fußleiste im Bild ${r.botOut}`);
    ok(!r.botOverlap.length, `${tag}: Fußleiste ohne Überlappung ${r.botOverlap.join(', ')}`);
    ok(r.dial >= minDial, `${tag}: HF-Regler groß genug (${r.dial} ≥ ${minDial})`);
    ok(r.dialInTile && r.bpInTile, `${tag}: Regler und Tasten in der Kachel`);
    ok(r.btn >= (lay === 'phone' ? 38 : 44), `${tag}: Tasten groß genug (${r.btn})`);
    if (lay !== 'phone') {
      ok(r.gap <= 24, `${tag}: Tasten dicht am Regler (${r.gap} px)`);
      ok(r.plusRight && r.pair <= 90, `${tag}: − und + nebeneinander, dicht beieinander (${r.pair} px)`);
      ok(r.mainScroll <= 2, `${tag}: Vitalwerte ohne Scrollen (${r.mainScroll} px)`);
      ok(r.bpDial >= minDial - 45, `${tag}: Blutdruck-Regler (${r.bpDial})`);
    } else {
      ok(r.pair <= 160, `${tag}: − und + nicht weit auseinander (${r.pair} px)`);
      ok(r.navDot && r.navTxt.startsWith('Patient|'), `${tag}: Navigation ${r.navTxt}`);
    }
    ok(r.leftEdge === 0 && r.noSide, `${tag}: Hauptbereich bis zum linken Rand (${r.leftEdge})`);
    ok(r.tabsFit, `${tag}: Reiter passen in eine Zeile`);
    await ins.shot(`L_${tag}.png`);
  }
  // mirrored device screen: whole width of the column (landscape) or whole height (portrait), never cut off, alarms visible
  for (const [w, hgt] of [[1180, 820], [1180, 690], [820, 1180], [820, 1049]]) {
    await ins.resize(w, hgt); await sleep(500);
    await ins.eval(`__instr.setRTab('mon')`); await sleep(300);
    const g = await ins.eval(`const R = (e) => e.getBoundingClientRect(); const s = R(document.querySelector('.mon .screen')), b = document.querySelector('#rightBody'), r = R(b), al = R(document.querySelector('.monAlarms'));
      return { w: Math.round(s.width), ratio: s.width / s.height, wide: Math.abs(s.width - r.width) < 2, high: Math.abs(s.height - r.height) < 3, inside: s.bottom <= r.bottom + 1 && s.right <= r.right + 1 && al.top < r.bottom - 20, scroll: b.scrollHeight - b.clientHeight }`);
    ok((w > hgt ? g.wide && g.w >= 370 : g.high) && Math.abs(g.ratio - 4 / 3) < 0.02 && g.inside && g.scroll <= 1, `${w}x${hgt}: Gerätebild so groß wie möglich und ganz sichtbar ${JSON.stringify(g)}`);
  }
  // Szenario starten: Reiter „Szenarien“ zeigt Ablauf; nächster Schritt ohne Scrollen sichtbar
  await ins.resize(1180, 740); await sleep(600);
  await ins.tap('#main .tabs button[data-tab=scen]'); await sleep(300);
  await ins.tap(`$[...document.querySelectorAll('.libRow')].find(c => c.querySelector('b').textContent.startsWith('Kammerflimmern nach'))`); await sleep(300);
  await ins.tap(`$[...document.querySelectorAll('.startBtn')].find(b => b.offsetParent)`); await sleep(1500);
  const sb = await ins.eval(`const b = document.querySelector('#main .tabs button[data-tab=scen]'); return b.textContent + ' | ' + b.title`);
  ok(sb.includes('1/7') && sb.includes('Phase 1'), `Reiter zeigt Phase: ${sb}`);
  const vis = () => ins.eval(`
    const R = (e) => e.getBoundingClientRect();
    const m = document.querySelector('#main'), nb = document.querySelector('.nextBox'), n = document.querySelector('.phName');
    return { tab: __instr.tab, next: R(nb).top >= R(m).top - 1 && R(nb).top < R(m).bottom - 60, name: R(n).top >= R(m).top - 1 && R(n).bottom <= R(nb).top + 1,
      fits: [...document.querySelectorAll('.runWrap *')].every((e) => !e.offsetParent || R(e).right <= innerWidth + 1) };`);
  let v = await vis();
  ok(v.tab === 'scen' && v.next && v.name && v.fits, `1180x740: Phase und nächster Schritt sichtbar ${JSON.stringify(v)}`);
  await ins.shot('L_run.png');
  // Vitalwerte ansehen, Fußleiste antippen → zurück zum Ablauf
  await ins.eval(`__instr.setTab('vital')`); await sleep(200);
  await ins.tap('#main .tabs button[data-tab=scen]'); await sleep(300);
  ok(await ins.eval(`return __instr.tab === 'scen' && !!document.querySelector('.runWrap').offsetParent`), 'Reiter zeigt Ablauf');
  await ins.tap(`$[...document.querySelectorAll('.trig.man')].find(r => r.textContent.includes('Kollaps')).querySelector('.goBtn')`); await sleep(1200);
  ok(await ins.eval(`return document.querySelector('.track .node.cur i').textContent === '2' && document.querySelector('.track .node i').textContent === '✓'`), 'Phasenleiste: Phase 2 aktuell, 1 erledigt');
  ok((await ins.eval(`return document.querySelector('#main .tabs button[data-tab=scen]').textContent`)).includes('2/7'), 'Reiter: Phase 2');
  for (const [w, hgt] of [[820, 1180], [390, 844]]) {
    await ins.resize(w, hgt); await sleep(600);
    if (hgt === 844) { await ins.eval(`[...document.querySelectorAll('#nav button')][0].click()`); await sleep(200); await ins.tap('#main .tabs button[data-tab=scen]'); await sleep(400); }
    v = await vis();
    ok(v.next && v.name && v.fits, `${w}x${hgt}: Phase und nächster Schritt sichtbar ${JSON.stringify(v)}`);
    const fb = await ins.eval(`
      const R = (e) => e.getBoundingClientRect();
      const kids = [...document.querySelectorAll('#bottom > :not(.barL, .barR), .barL > *, .barR > *')].filter((e) => e.offsetParent);
      const bad = [];
      const hit = (x, y) => { const a = R(x), b = R(y); return a.left < b.right - 1 && b.left < a.right - 1 && a.top < b.bottom - 1 && b.top < a.bottom - 1; };
      for (let i = 0; i < kids.length; i++) for (let j = i + 1; j < kids.length; j++) if (hit(kids[i], kids[j])) bad.push(kids[j].id || kids[j].className);
      for (const k of kids) for (const c of k.querySelectorAll('*')) { if (!c.offsetParent || !c.textContent.trim() || c.children.length) continue; if (R(c).right > R(k).right + 2 && getComputedStyle(c.parentElement).textOverflow !== 'ellipsis' && getComputedStyle(c).textOverflow !== 'ellipsis') bad.push('Text ragt: ' + c.textContent.trim()); }
      return [bad, document.querySelector('#main .tabs').innerText.trim()];`);
    ok(!fb[0].length, `${w}x${hgt}: Fußleiste im Szenario ohne Überlappung ${fb[0]} (${fb[1]})`);
    if (hgt === 844) ok(fb[1].includes('2/7'), `iPhone: Fußleiste zeigt 2/7 (${fb[1]})`);
    await ins.shot(`L_run_${w}x${hgt}.png`);
    if (w === 820) {
      await ins.eval(`__instr.setTab('vital')`); await sleep(300);
      const ms = await ins.eval(`const m = document.querySelector('#main'); const d = document.querySelector('.tile.hf .dial').getBoundingClientRect().width; return [m.scrollHeight - m.clientHeight, Math.round(d)]`);
      ok(ms[0] <= 2 && ms[1] >= 140, `820x1180 im Szenario: Vitalwerte ohne Scrollen, Regler ${ms[1]} (${ms[0]})`);
      await ins.eval(`__instr.setTab('scen')`); await sleep(300);
    }
  }
  // Abbruch in Phase 2: Schockreaktion des Szenarios (VF bleibt) gilt danach nicht weiter
  await ins.resize(1180, 820); await sleep(500);
  ok(await dev.eval(`return JSON.stringify(__sim.device.shockOutcome)`) !== 'null', 'Szenario setzt Schockreaktion');
  await ins.tap(`$[...document.querySelectorAll('.endBtn')].find(b => b.offsetParent)`); await sleep(300);
  await ins.tap(`$[...document.querySelectorAll('#modal .mbtn')].find(b => b.textContent === 'Beenden')`); await sleep(1200);
  ok(await dev.eval(`return __sim.device.shockOutcome`) === null, 'nach Abbruch: Schockreaktion zurückgesetzt');
  ok((await ins.eval(`return document.querySelector('#main .tabs button[data-tab=scen]').textContent`)).includes('✓'), 'Reiter: beendet ✓');
  ok(await ins.eval(`return __instr.tab`) === 'debrief', 'nach dem Ende: Reiter Debriefing');
  await ins.eval(`__instr.setTab('scen')`); await sleep(300);
  await ins.tap(`$[...document.querySelectorAll('.runHead .chip')].find(b => b.textContent.startsWith('Abschließen') && b.offsetParent)`); await sleep(300);
  await ins.tap(`$[...document.querySelectorAll('#modal .mbtn')].find(b => b.textContent === 'Abschließen')`); await sleep(1200);
  ok(await ins.eval(`return !!document.querySelector('#modal .startChoices')`), 'Abschließen → Start');
  await ins.tap(`$[...document.querySelectorAll('#modal .startChoice')].find(b => b.textContent.includes('Frei steuern'))`); await sleep(400);
  ok((await ins.eval(`return document.querySelector('#main .tabs button[data-tab=scen]').textContent.trim()`)) === 'SzenarienSzenario', 'Reiter wieder ohne Stand');
  // iPad hoch: langer Gerätestatus darf den Übergangsregler nicht verdrängen („Sofort“ ragte je nach Status hinaus)
  await ins.resize(820, 1180); await sleep(500);
  for (const t of ['nicht erreichbar', 'Gerät aus · keine Verbindung zum Hub']) {
    const r = await ins.eval(`document.querySelector('#devBox small span').textContent = ${JSON.stringify(t)}; document.querySelector('#devBox b').textContent = 'Asystolie · Alarm hoch · Akku schwach'; await new Promise((r) => requestAnimationFrame(r));
      const R = (e) => e.getBoundingClientRect(); const tr = document.querySelector('#bottom .trans'); return [R(tr.querySelector(':scope > b')).right, R(tr).right]`);
    ok(r[0] <= r[1] + 2, `820x1180: „Sofort“ bleibt im Regler bei Status „${t}“ (${Math.round(r[0])} > ${Math.round(r[1])})`);
  }
  // logo colours: navy bars, orange main actions with readable (navy) text – contrast at least 4.5 : 1
  const col = await ins.eval(`const L = (c) => { const v = c.match(/[\\d.]+/g).slice(0, 3).map((x) => { x /= 255; return x <= .03928 ? x / 12.92 : ((x + .055) / 1.055) ** 2.4; }); return .2126 * v[0] + .7152 * v[1] + .0722 * v[2]; };
    const cr = (a, b) => { const [x, y] = [L(a), L(b)].sort((p, q) => q - p); return (x + .05) / (y + .05); };
    const out = {}; for (const [k, cls] of [['primary', 'mbtn primary'], ['end', 'chip endBtn']]) { const b = document.createElement('button'); b.className = cls; b.textContent = 'x'; document.body.appendChild(b); const st = getComputedStyle(b); out[k] = [st.backgroundColor, cr(st.backgroundColor, st.color)]; b.remove(); }
    out.bar = getComputedStyle(document.querySelector('#bottom')).backgroundColor; return out;`);
  ok(col.primary[0] === 'rgb(254, 110, 1)' && col.primary[1] >= 4.5, `Hauptaktion orange, lesbar (${col.primary[0]}, ${col.primary[1].toFixed(1)} : 1)`);
  ok(col.end[1] >= 4.5 && !col.end[0].startsWith('rgb(214, 40'), `„Ende …“ nicht rot, lesbar (${col.end[0]})`);
  ok(col.bar === 'rgb(1, 21, 42)', `Fußleiste im Logo-Dunkelblau (${col.bar})`);
  // bottom bar: keys are filled or outlined, display is plain text; the slider fills the space between monitor and „Verwerfen“, the last send stands centred above it
  await ins.resize(1180, 820); await sleep(300);
  const keys = await ins.eval(`const st = (q) => { const c = getComputedStyle(document.querySelector(q)); return [c.backgroundColor !== 'rgba(0, 0, 0, 0)', c.boxShadow !== 'none']; };
    const R = (q) => document.querySelector(q).getBoundingClientRect(), L = R('.lastSent'), S = R('.trans input'); return { gapL: S.left - R('#devBox').right, gapR: R('#discard').left - S.right, above: L.bottom <= S.top + 1, clock: st('#bottom .clock'), marker: st('#markerBtn'), dev: st('#devBox'), last: st('.lastSent'), send: st('#send'), mid: Math.abs((L.left + L.right) / 2 - (S.left + S.right) / 2) }`);
  ok(keys.clock[0] && keys.clock[1] && keys.marker[0] && keys.marker[1], 'Fußleiste: Szenariozeit und Marker als Knöpfe erkennbar');
  ok(!keys.dev[0] && !keys.dev[1] && !keys.last[0] && !keys.last[1], 'Fußleiste: Monitor-Status und „Zuletzt gesendet“ ohne Knopfrahmen');
  ok(!keys.send[0] && keys.send[1], 'Fußleiste: gesperrtes „Senden“ nur als Umriss');
  ok(keys.mid <= 2 && keys.above, `„Zuletzt gesendet“ mittig über dem Regler (${keys.mid} px daneben)`);
  ok(keys.gapL >= 0 && keys.gapL <= 24 && keys.gapR >= 0 && keys.gapR <= 24, `Regler reicht von Monitor bis Verwerfen (${keys.gapL} / ${keys.gapR} px)`);
  // both tab rows on one strip (same height and colour), the right column set apart by a divider in the same colour
  const strip = await ins.eval(`const L = document.querySelector('#main > .tabs'), R = document.querySelector('.rtabs'), l = L.getBoundingClientRect(), r = R.getBoundingClientRect(), c = getComputedStyle(document.querySelector('#right')); return { y: [l.top, l.bottom, r.top, r.bottom], col: [getComputedStyle(L).backgroundColor, getComputedStyle(R).backgroundColor, c.borderLeftColor], w: parseFloat(c.borderLeftWidth) }`);
  ok(strip.y[0] === strip.y[2] && strip.y[1] === strip.y[3] && new Set(strip.col).size === 1 && strip.w >= 4, `Reiterstreifen durchgehend, rechte Spalte abgetrennt (${JSON.stringify(strip)})`);
  // through the hub the bar also has recording and announcement: everything still fits, the slider stays usable
  await ins.eval(`const st = document.createElement('style'); st.id = 'hubKeys'; st.textContent = '#bottom #recBtn, #bottom #talkBtn { display: flex !important; }'; document.head.appendChild(st)`);
  for (const [w, h] of [[1180, 820], [820, 1180], [390, 844]]) {
    await ins.resize(w, h); await sleep(300); await ins.shot(`bar_hub_${w}.png`);
    const b = await ins.eval(`const e0 = [...document.querySelectorAll('.barL > *, .barR > *')].filter(e => e.offsetParent), k = e0.map(e => e.getBoundingClientRect()), row = e0.filter(e => !e.matches('.trans')).map(e => e.getBoundingClientRect().top); const t = document.querySelector('.trans input').getBoundingClientRect(); return { hub: ['#recBtn', '#talkBtn'].every(q => document.querySelector(q).offsetParent), right: Math.max(...k.map(r => r.right)), bottom: Math.max(...k.map(r => r.bottom)), rows: Math.max(...row) - Math.min(...row), cut: [...document.querySelectorAll('.barL > button, .barR > button')].filter(e => e.offsetParent && e.scrollWidth > e.clientWidth + 1).map(e => e.id || e.className), over: k.some((a, i) => k.some((c, j) => j > i && a.left < c.right - 1 && c.left < a.right - 1 && a.top < c.bottom - 1 && c.top < a.bottom - 1)), slider: t.width }`);
    ok(b.hub && b.right <= w + 1 && b.bottom <= h + 1 && !b.over && !b.cut.length && b.rows < 40 && b.slider >= 56, `${w}x${h}: Fußleiste mit Aufnahme und Durchsage passt (${JSON.stringify(b)})`);
  }
  await ins.eval(`document.querySelector('#hubKeys').remove()`);
  // the counting seconds must not move the centred „Zuletzt gesendet“
  const wob = await ins.eval(`const b = document.querySelector('.lastSent b'), t0 = b.textContent; const w = ['0:00', '0:01', '0:07', '0:11'].map(t => { b.textContent = 'vor ' + t + ' · SpO₂ 97 %'; return b.getBoundingClientRect().width; }); b.textContent = t0; return Math.max(...w) - Math.min(...w)`);
  ok(wob < 0.05, `„Zuletzt gesendet“ steht still, während die Zeit läuft (${wob} px)`);
  // two lines at most: the space for descenders must not show the top of a cut third line
  const third = await ins.eval(`const b = document.querySelector('.lastSent b'), c = getComputedStyle(b), g = document.createElement('canvas').getContext('2d'); g.font = c.fontWeight + ' ' + c.fontSize + ' ' + c.fontFamily;
    const f = g.measureText('x'), lh = parseFloat(c.lineHeight), base = lh / 2 + (f.fontBoundingBoxAscent - f.fontBoundingBoxDescent) / 2; return { pad: parseFloat(c.paddingBottom), top: base - g.measureText('K').actualBoundingBoxAscent, low: base + g.measureText('g').actualBoundingBoxDescent - lh }`);
  ok(third.pad <= third.top && third.pad >= third.low - 0.25, `„Zuletzt gesendet“: dritte Zeile ganz verdeckt, Unterlängen ganz (${JSON.stringify(third)})`);
  // tab EKG: one page (no segment) with the Sofort keys, the rhythms with their ECG picture and the EKG/HLW/pacer controls
  await ins.resize(1180, 820); await sleep(500);
  await ins.tap('#main .tabs button[data-tab=quick]'); await sleep(300);
  const q = await ins.eval(`const p = document.querySelector('.page.quickPage'); return { seg: !!document.querySelector('.subTabs'), ext: !!p.querySelector('.ext input[type=range]'), rh: [...p.querySelectorAll('.qRhythm')].map((b) => b.querySelector('b').textContent), img: p.querySelectorAll('.qRhythm img').length, states: [...p.querySelectorAll('.cards.states .card')].map((c) => c.textContent) }`);
  ok(!q.seg && q.ext, 'Reiter EKG: Schnellwahl und EKG · HLW · Schrittmacher auf einer Seite, ohne Umschalter');
  ok(q.rh.includes('AV-Block II° Wenckebach') && q.rh.includes('AV-Block II° Mobitz (2:1)') && q.rh.includes('Supraventrikuläre Tachykardie') && q.rh.includes('Sinusbradykardie') && q.rh.length === 12 && q.img === 12, `Rhythmen mit vollem Namen und EKG-Bild: ${q.rh.join(', ')}`);
  ok(await ins.eval(`return [...document.querySelectorAll('.qRhythm')].every((c) => { const b = c.querySelector('b'), w = c.querySelector('.w').getBoundingClientRect(), s = c.querySelector('small').getBoundingClientRect(); return b.scrollWidth <= b.clientWidth + 1 && s.bottom <= w.bottom + 1 && s.top >= w.top; })`), 'Namen nicht abgeschnitten, Frequenz im EKG-Bild');
  ok(q.states.join('|') === 'Ausgangszustand', `keine klinischen Zustände mehr, nur Ausgangszustand (${q.states.join('|')})`);
  await ins.tap(`$[...document.querySelectorAll('.qRhythm')].find((b) => b.textContent.includes('Wenckebach'))`); await sleep(300);
  ok(await ins.eval(`return __instr.draft.d.rhythm === 'AVB2W' && document.querySelector('.qRhythm.sel b').textContent === 'AV-Block II° Wenckebach'`), 'Rhythmus antippen: Entwurf Wenckebach (gelb umrandet)');
  await ins.tap('#discard'); await sleep(200);
  ok(await ins.eval(`return __instr.setTab('ext'), !document.querySelector('.page.quickPage').hidden`), 'alter Seitenname ext öffnet den Reiter EKG');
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
