// Zentrale · Netzwerk-Band: Felder überlappen nicht – in voller Breite (drei Felder nebeneinander) und im schmalen
// Seitenbereich neben dem Lageplan (Felder untereinander). Anlass: im Seitenbereich (≈ 480 px) liefen „antwortet nicht“,
// WLAN-Name, Signal und „Geräte im Netz“ ineinander, weil das Band nur auf die Fensterbreite reagierte.
// Läuft ohne Hub: das Band wird mit dem Markup von network.ts (cell()) und langen Werten gefüllt.
let fails = 0, passes = 0;
const ok = (c, msg) => { if (c) passes++; else { fails++; console.log('  ✗', msg); } };

const FILL = `
  const nc = (l, v, s, x = '') => '<div class="nc"><span class="nl">' + l + '</span><span class="nv">' + v + '</span><small>' + s + '</small>' + x + '</div>';
  const net = document.querySelector('#netzwerk');
  net.querySelector('.cells').innerHTML =
    nc('Router', '<i class="dot bad"></i><span class="ell">antwortet nicht</span>', '10.44.214.1 · Schwankung 12 ms · 100 % Aussetzer', '<a class="icon" href="#">↗</a>') +
    nc('Laptop', '<i class="dot ok"></i><span class="ell">WLAN „RK-Dienststelle-Mattsee-Schulung“</span><span class="reach l3"><span class="bars l3"><i></i><i></i><i></i></span>94 %</span>', '5 GHz · Kanal 44 · 866 Mbit/s') +
    nc('Geräte im Netz', '<i class="dot ok"></i>12', '3 Kameras · 2 Ansichten · 7 weitere', '<button class="btn small">Details</button>');
`;

const CHECK = `
  const R = (e) => e.getBoundingClientRect();
  const hit = (a, b) => a.left < b.right - 1 && b.left < a.right - 1 && a.top < b.bottom - 1 && b.top < a.bottom - 1;
  const cells = [...document.querySelectorAll('#netzwerk .nc')];
  const bad = [];
  // Felder überlappen sich nicht
  for (let i = 0; i < cells.length; i++) for (let j = i + 1; j < cells.length; j++) if (hit(R(cells[i]), R(cells[j]))) bad.push('Feld ' + i + '/' + j);
  for (const [i, c] of cells.entries()) {
    const kids = [...c.children].filter((e) => e.offsetParent);
    // Teile eines Felds (Beschriftung, Wert, Zeile darunter, Knopf) überlappen sich nicht und bleiben im Feld
    for (let a = 0; a < kids.length; a++) for (let b = a + 1; b < kids.length; b++) if (hit(R(kids[a]), R(kids[b]))) bad.push('Feld ' + i + ': ' + kids[a].className + '/' + kids[b].className);
    for (const k of kids) if (R(k).right > R(c).right + 1 || R(k).left < R(c).left - 1) bad.push('Feld ' + i + ': ' + (k.className || k.tagName) + ' ragt heraus');
    // Text ragt nicht über seinen Wert hinaus (lange Texte werden mit … gekürzt)
    for (const t of c.querySelectorAll('.nv > *, .nv')) if (t.scrollWidth > t.clientWidth + 1 && getComputedStyle(t).textOverflow !== 'ellipsis') bad.push('Feld ' + i + ': Text ragt in ' + t.className);
  }
  return { bad, cols: new Set(cells.map((c) => Math.round(R(c).top))).size === 1 ? 'nebeneinander' : 'untereinander', w: Math.round(R(document.querySelector('#netzwerk')).width) };
`;

export default async ({ page, sleep }) => {
  const c = await page('/center.html', { w: 1400, h: 900 });
  await sleep(1500);
  // strip with the steps can be folded to one line
  const strip = `const s = document.querySelector('#startklar'); return { h: s.offsetHeight, chips: [...s.querySelectorAll('.chip')].filter((x) => x.offsetParent).map((x) => x.innerText.trim()), go: !!s.querySelector('.go:not([hidden])').offsetParent }`;
  const full = await c.eval(strip);
  await c.eval(`document.querySelector('#startklar .fold').click()`);
  const slim = await c.eval(strip);
  const goCol = await c.eval(`const b = document.createElement('button'); b.className = 'btn primary go'; document.querySelector('#startklar').appendChild(b); const v = getComputedStyle(b).backgroundColor; b.remove(); return v`);
  ok(goCol === 'rgb(254, 110, 1)', `Hauptaktion orange, Rot nur für Gefahr und Fehler (${goCol})`);
  ok(full.chips.length > 4 && slim.chips.length === 1 && /^\S+\s+\S/.test(slim.chips[0]) && slim.go && slim.h <= 64 && slim.h < full.h, `Startklar-Leiste eingeklappt: nur der aktuelle Schritt (${slim.chips.join(', ')}; ${full.h} → ${slim.h} px)`);
  await c.shot('center_leiste_eingeklappt.png');
  await c.eval(`document.querySelector('#startklar .fold').click()`);
  ok((await c.eval(strip)).h === full.h, 'Startklar-Leiste wieder ausgeklappt');
  // Lageplan: Router antippen → Bereich „Netzwerk“ öffnet sich im Seitenbereich
  await c.eval(`document.querySelector('button.node[data-node="router"]').click()`);
  await sleep(500);
  ok(await c.eval(`return !!document.querySelector('#netzwerk .cells')?.offsetParent`), 'Netzwerk-Band nach Antippen des Routers sichtbar');
  await c.eval(FILL);
  await sleep(200);

  // echter Seitenbereich neben dem Lageplan (Fenster breit, Bereich schmal): Felder untereinander
  const side = await c.eval(CHECK);
  console.log(`  Seitenbereich (${side.w} px): ${side.cols}`);
  ok(side.w <= 760 ? side.cols === 'untereinander' : side.cols === 'nebeneinander', `Seitenbereich ${side.w} px: Felder ${side.cols}`);
  ok(!side.bad.length, `Seitenbereich: ${side.bad.join(', ')}`);
  const r = await c.eval(`const b = document.querySelector('#netzwerk').getBoundingClientRect(); return { x: Math.round(b.left), y: Math.round(b.top), width: Math.round(b.width), height: Math.round(b.height) }`);
  await c.shot('center_netz_seitenbereich.png', r);

  // breiter Bereich (z. B. Band über die ganze Breite): drei Felder nebeneinander, ebenfalls ohne Überlappung
  await c.eval(`const box = document.createElement('div'); box.style.cssText = 'width:1200px;position:fixed;left:0;top:0;background:#fff;z-index:99';
    document.body.append(box); box.append(document.querySelector('#netzwerk'));`);
  let wide = await c.eval(CHECK);
  for (let i = 0; i < 20 && wide.cols !== 'nebeneinander'; i++) { await sleep(200); wide = await c.eval(CHECK); } // container query applies with the next layout
  console.log(`  breit (${wide.w} px): ${wide.cols}`);
  ok(wide.cols === 'nebeneinander', `breit: Felder nebeneinander (${wide.cols})`);
  ok(!wide.bad.length, `breit: ${wide.bad.join(', ')}`);

  // Laptop in another network: notice above the microphones, one click takes over the new addresses; speaker search.
  // Cause: mic and speaker still had addresses of the old network and nothing said so. The hub's answers are faked here.
  const m = await page('/center.html', { w: 1400, h: 900 });
  await sleep(1000);
  await m.eval(`
    window.__calls = [];
    const foreign = [{ id: 'mic1', kind: 'mic', name: 'Funk Teamleiter', host: '192.168.1.36', home: 'WLAN „RESQSIM“ (192.168.1.x)' },
      { id: 'vog', kind: 'speaker', name: 'Lautsprecher', host: '192.168.1.36', home: '' }];
    const sys = { hub: { started_ms: 0, port: 8000, lan: [] }, accessKey: null, tools: { ffmpeg: true, mediamtx: true, cloudflared: true },
      media: { available: true, running: true, restarts: 0, started_ms: 0 }, tunnel: { url: null, links: null, running: false, restarts: 0 },
      disk: { free_gb: 500, total_gb: 1000 }, settings: { retention_days: 30 }, presence: {}, clients: [], cameras: [], streams: {}, reach: {},
      stage: { layout: 'grid', focus: null, banner: '', audio: null }, events: [], profile: { id: null, name: null }, access: null,
      pis: [{ host: '172.20.10.5', state: 'no_mic', status: { uptime_s: 725, temp_c: 48, booting: false, undervoltage: true, service: 'active', message: '',
        mic_connected: false, speaker_connected: true, devices: [{ name: 'bcm2835 Headphones', kind: 'playback', active: false }] } }],
      net: { ssid: 'iPhone', link: null, hints: [], foreign } };
    window.__sys = sys;
    const json = (d) => new Response(JSON.stringify(d), { headers: { 'content-type': 'application/json' } });
    const real = window.fetch;
    window.fetch = async (url, o) => {
      const p = String(url);
      if (p === '/api/system') return json(sys);
      if (p === '/api/audio/relocate') { window.__calls.push(o.method); sys.net.foreign = []; return json({ moved: ['Mikrofon „Funk Teamleiter“: 172.20.10.5'], open: ['Lautsprecher'] }); }
      if (p === '/api/speakers/discover') return json([{ url: 'rtsp://172.20.10.5:8554/vog', host: '172.20.10.5', port: 8554, path: 'vog', current: false }]);
      if (p === '/api/talkback') { window.__calls.push(o.body); return json({ target: 'rtsp://172.20.10.5:8554/vog', live: false }); }
      return real(url, o);
    };
    document.querySelector('button.node[data-node="mics"]').click();
  `);
  await sleep(2600);   // the page asks for /api/system every 2 s
  const notice = `document.querySelector('#mikrofone .nethints .hint')`;
  ok(await m.eval(`return !!${notice}?.offsetParent && ${notice}.textContent.includes('Funk Teamleiter')`), 'Hinweis „Anderes Netz“ bei den Mikrofonen');
  ok(await m.eval(`const s = document.querySelector('#mikrofone'); return s.scrollWidth <= s.clientWidth + 1`), 'Mikrofone: nichts ragt heraus');
  ok(await m.eval(`const t = document.querySelector('.pis .pi')?.textContent ?? ''; return t.includes('Funkempfängerfehlt') && t.includes('bcm2835 Headphones') && t.includes('Unterspannung')`), 'Zustand des Pi mit Geräten');
  const box = `const b = document.querySelector('#mikrofone').getBoundingClientRect(); return { x: Math.round(b.left), y: Math.round(b.top), width: Math.round(b.width), height: Math.round(b.height) }`;
  await m.shot('center_anderes_netz.png', await m.eval(box));
  await m.eval(`${notice}.querySelector('button').click()`);
  await sleep(2600);
  ok(await m.eval(`return window.__calls[0] === 'POST' && document.querySelector('.otherMsg').textContent.includes('172.20.10.5')`), 'neue Adresse übernommen und gemeldet');
  ok(await m.eval(`return !${notice}.offsetParent`), 'Hinweis danach weg');
  ok(await m.eval(`const b = document.querySelector('.piline'); const seen = !!b.offsetParent && b.textContent.includes('Empfänger fehlt'); b.click(); return seen && !!document.querySelector('.pis .pi').offsetParent`), 'Hinweis zum Pi bei den Mikrofonen öffnet die Pi-Karte');
  await m.eval(`document.querySelector('[data-node="speaker"]').click()`);
  await m.eval(`[...document.querySelectorAll('.talk .acts button')].find((b) => b.textContent === 'Im Netz suchen').click()`);
  await sleep(400);
  await m.eval(`document.querySelector('.talk .found .hit').click()`);
  await sleep(300);
  ok(await m.eval(`return window.__calls[1] === JSON.stringify({ target: 'rtsp://172.20.10.5:8554/vog' })`), 'gefundener Lautsprecher gespeichert');
  await m.shot('center_lautsprecher.png', await m.eval(box));

  // Plan: Raspberry Pi as a frame around microphones and speaker; cards, frame and labels do not overlap other cards
  await m.eval(`const s = window.__sys; s.reach = { vog: { target: '172.20.10.5:8554', last_ms: 2, avg_ms: 2, max_ms: 3, loss_pct: 0, samples: 5 } };
    s.talkback = { target: 'rtsp://172.20.10.5:8554/vog', live: false };
    s.cameras = [1, 2, 3].map((i) => ({ id: 'cam' + i, name: 'Kamera ' + i, kind: 'onvif', ip: '', onvif_port: 80, user: '', rtsp_live: '', rtsp_record: '', info: {} }))
      .concat([1, 2, 3].map((i) => ({ id: 'mic' + i, name: 'Funk ' + i, kind: 'mic', ip: '', onvif_port: 80, user: '', rtsp_live: 'rtsp://172.20.10.5:8554/mic' + i, rtsp_record: '', info: {} })));
    for (const c of s.cameras) s.streams[c.id] = { ready: true };
    s.pis[0].state = 'ready'; s.pis[0].status.uptime_s = 260000; s.pis[0].status.temp_c = 84;
    s.net = { ssid: 'RK-Dienststelle-Mattsee-Schulung', link: { gateway: '172.20.10.1', iface: null, type: 'wlan', speed_mbps: null, adapter: null, ip: '172.20.10.2' },
      wlan: { ssid: 'RK-Dienststelle-Mattsee-Schulung', band: '5', channel: 44, radio: '802.11ax', signal: 94, rssi: -48, rx_mbps: 866, tx_mbps: 866 },
      gateway: { ip: '172.20.10.1', last_ms: 3, avg_ms: 3, jitter_ms: 1, loss_pct: 0, samples: 10 }, hints: [],
      devices: Array.from({ length: 12 }, (_, i) => ({ ip: '172.20.10.' + (i + 3), mac: null, kind: 'other', name: '' })) };`);
  await sleep(2600);
  const layout = await m.eval(`
    const R = (e) => e.getBoundingClientRect(), q = (id) => document.querySelector('.stage [data-node="' + id + '"]');
    const inside = (a, b) => a.left >= b.left && a.right <= b.right && a.top >= b.top && a.bottom <= b.bottom;
    const hit = (a, b) => a.left < b.right && b.left < a.right && a.top < b.bottom && b.top < a.bottom;
    const pi = R(q('pi')), cards = [...document.querySelectorAll('.stage .node')], bad = [];
    for (const id of ['mics', 'speaker']) if (!inside(R(q(id)), pi)) bad.push(id + ' not in the frame');
    for (const c of cards) if (!['mics', 'speaker'].includes(c.dataset.node) && hit(R(c), pi)) bad.push(c.dataset.node + ' in the frame');
    for (let i = 0; i < cards.length; i++) for (let j = i + 1; j < cards.length; j++) if (hit(R(cards[i]), R(cards[j]))) bad.push(cards[i].dataset.node + '/' + cards[j].dataset.node);
    for (const l of document.querySelectorAll('.stage .layer')) if (!l.hidden && hit(R(l), R(q('speaker')))) bad.push('stack over the speaker');
    for (const c of cards) if ([...c.querySelectorAll('b:not(.sr), .pill:not(.only)' + (c.dataset.node === 'router' ? '' : ', .sub:not([hidden])'))].some((e) => e.scrollWidth > e.clientWidth + 1 && getComputedStyle(e).display !== 'inline')) bad.push(c.dataset.node + ' text cut off');
    // the frame is the state, no LED beside the name or the text
    const FRAME = { 'lv-ok': 'rgb(31, 157, 85)', 'lv-todo': 'rgb(224, 160, 0)', 'lv-warn': 'rgb(224, 160, 0)' };
    for (const c of document.querySelectorAll('.stage .node, .stage .pibox')) {
      const want = FRAME[[...c.classList].find((x) => x.startsWith('lv-'))];
      if (want && getComputedStyle(c).borderTopColor !== want) bad.push(c.dataset.node + ' frame ' + getComputedStyle(c).borderTopColor);
      for (const e of c.querySelectorAll('.pill, b')) if (getComputedStyle(e, '::before').content !== 'none') bad.push(c.dataset.node + ' still has an LED');
    }
    if (getComputedStyle(q('hub').querySelector('.pill')).color !== 'rgb(255, 255, 255)') bad.push('state of the hub not readable');
    const zf = R(document.querySelector('.stage .zframe'));
    for (const c of cards) if (inside(R(c), zf) !== ['hub', 'rec'].includes(c.dataset.node) || (!['hub', 'rec'].includes(c.dataset.node) && hit(R(c), zf))) bad.push(c.dataset.node + ' and the laptop');
    for (const l of document.querySelectorAll('.stage .blabel, .stage .legend')) for (const c of cards) if (hit(R(l), R(c))) bad.push(l.className + ' over ' + c.dataset.node);
    // labels stand beside their line, not on it
    for (const v of document.querySelectorAll('.stage .via')) if (!v.hidden) for (const l of document.querySelectorAll('.stage .ln')) if (getComputedStyle(l).display !== 'none') {
      const m = l.getScreenCTM(), n = l.getTotalLength(), r = R(v);
      for (let i = 0; i <= n; i += 4) { const p = l.getPointAtLength(i).matrixTransform(m); if (p.x > r.left && p.x < r.right && p.y > r.top && p.y < r.bottom) { bad.push(v.textContent + ' covers a line'); break; } }
    }
    const via = document.querySelector('.stage .via');
    if (via.hidden || via.textContent !== 'Netz · PoE') bad.push('camera label');
    if (!q('pi').textContent.includes('84 °C')) bad.push('values of the Pi');
    if (!q('pi').querySelector(':scope > img')) bad.push('symbol of the Pi');
    const st = R(q('pi').querySelector('.stats')), k = pi.width / q('pi').offsetWidth;
    if (st.top - R(q('mics')).bottom < 7 * k || pi.bottom - st.bottom < 7 * k || st.height < 36 * k) bad.push('values of the Pi squeezed');
    if (Math.abs(st.left - R(q('mics')).left) > 3 || Math.abs(st.right - R(q('speaker')).right) > 3) bad.push('values of the Pi not as wide as the cards');
    if (!q('router').textContent.includes('94 %')) bad.push('values of the router');
    for (const e of [...q('pi').children, ...document.querySelectorAll('.stage .stat')]) {
      const host = e.closest('[data-node]');
      const box = R(host);
      if (!inside(R(e), { left: box.left, right: box.right, top: box.top, bottom: box.bottom - 4 })) bad.push(host.dataset.node + ': ' + e.textContent + ' sticks out');
      if ([...e.querySelectorAll('b:not(.sr)')].some((x) => x.scrollWidth > x.clientWidth + 1)) bad.push(host.dataset.node + ': ' + e.textContent + ' cut off');
    }
    for (const id of ['mics', 'speaker']) if (hit(R(q(id)), R(q('pi').querySelector('.stats')))) bad.push(id + ' over the values');
    return bad;`);
  ok(!layout.length, `Lageplan mit Pi: ${layout.join(', ')}`);
  await m.shot('center_lageplan_pi.png', await m.eval(`const b = document.querySelector('.planwrap').getBoundingClientRect(); return { x: Math.round(b.left), y: Math.round(b.top), width: Math.round(b.width), height: Math.round(b.height) }`));
  ok(new Set(await m.eval(`return [...document.querySelectorAll('.stage .legend > *')].map((e) => Math.round(e.getBoundingClientRect().top))`)).size === 1, 'Legende in einer Zeile');
  // USB devices are plugged into the laptop: their line does not end at the router
  const lines = `return [...document.querySelectorAll('.stage .ln')].filter((l) => getComputedStyle(l).display !== 'none').length + ',' + !!document.querySelectorAll('.stage .via.quiet')[1].offsetParent`;
  const before = await m.eval(lines);
  await m.eval(`const c = window.__sys.cameras; c[2].kind = 'usb'; c[5].rtsp_live = '';`);
  await sleep(2600);
  const withUsb = await m.eval(lines);
  ok(before === '9,false' && withUsb === '11,true', `USB-Geräte: eigene Leitung zum Laptop (${before} → ${withUsb})`);
  await m.shot('center_lageplan_usb.png', await m.eval(`const b = document.querySelector('.planwrap').getBoundingClientRect(); return { x: Math.round(b.left), y: Math.round(b.top), width: Math.round(b.width), height: Math.round(b.height) }`));
  await m.eval(`const c = window.__sys.cameras; c[2].kind = 'onvif'; c[5].rtsp_live = 'rtsp://172.20.10.5:8554/mic3';`);
  await sleep(2600);
  const vis = `const v = (s) => !!document.querySelector('#mikrofone ' + s)?.offsetParent; return [document.querySelector('#mikrofone h2 span').textContent, v('.pis .pi'), v('.list'), v('.talk')].join()`;
  await m.eval(`document.querySelector('[data-node="pi"]').click()`);
  ok(await m.eval(vis) === 'Raspberry Pi,true,false,false', 'Pi angetippt: nur der Pi');
  const detailBox = `const b = document.querySelector('.detail').getBoundingClientRect(); return { x: Math.round(b.left), y: Math.round(b.top), width: Math.round(b.width), height: Math.round(Math.min(b.height, 890 - b.top)) }`;
  ok(await m.eval(`const p = document.querySelector('.pis'); return p.querySelectorAll('.stat').length === 3 && p.querySelectorAll('.fact').length >= 2 && !p.textContent.includes('84 °C') && p.scrollWidth <= p.clientWidth + 1`), 'Pi rechts: Symbole und Zeilen, ohne die Werte vom Lageplan');
  await m.shot('center_pi.png', await m.eval(detailBox));
  await m.eval(`document.querySelector('[data-node="speaker"]').click()`);
  ok(await m.eval(vis) === 'Lautsprecher,false,false,true', 'Lautsprecher angetippt: nur die Durchsage');
  await m.eval(`document.querySelector('[data-node="mics"]').click()`);
  ok(await m.eval(vis) === 'Mikrofone,false,true,false', 'Mikrofone angetippt: nur die Mikrofone');
  ok(await m.eval(`return !!document.querySelector('.piline').offsetParent`), 'Pi zu heiß: Zeile bei den Mikrofonen');
  await m.eval(`const p = window.__sys.pis[0].status; p.temp_c = 48; p.undervoltage = false;`);
  await sleep(2600);
  ok(await m.eval(`return !document.querySelector('.piline').offsetParent`), 'Pi in Ordnung: keine Zeile bei den Mikrofonen');
  // the name of a microphone was 4 px wide in the narrow area
  await m.eval(`if (!document.querySelector('.item.microw')) document.querySelector('#mikrofone .list').innerHTML = '<div class="item microw net"><i class="dot ok"></i><div class="meta"><b>Funk Teamleiter</b><small>Netz</small></div><div class="meter"><i></i></div><select class="ch"><option>beide Kanäle</option></select><div class="acts"><button class="icon">✎</button><button class="icon">✕</button></div></div>'`);
  ok(await m.eval(`return document.querySelector('.item.microw .meta').clientWidth > 150`), 'Name des Mikrofons hat Platz');
  const desc = `return !!document.querySelector('.dhead .desc').offsetParent`;
  ok(!(await m.eval(desc)), 'Erklärung zuerst eingeklappt');
  await m.shot('center_mikrofone_kurz.png', await m.eval(`const b = document.querySelector('.detail').getBoundingClientRect(); return { x: Math.round(b.left), y: Math.round(b.top), width: Math.round(b.width), height: Math.round(Math.min(b.height, 890 - b.top)) }`));
  await m.eval(`document.querySelector('.dhead .help').click()`);
  ok(await m.eval(desc), '„?“ zeigt die Erklärung');
  await m.eval(`document.querySelector('[data-node="router"]').click()`);
  ok(await m.eval(`const k = document.querySelector('.symkey'); return !!k.offsetParent && k.textContent.includes('WLAN-Signal')`), '„?“ erklärt die Symbole');

  await m.eval(`document.querySelector('[data-node="router"]').click()`);
  await sleep(200);
  await m.shot('center_router.png', await m.eval(detailBox));
  // a click on free space takes the selection away, one in the area on the right does not
  const chosen = `return [document.querySelectorAll('.stage .sel').length, !!document.querySelector('.dhead').offsetParent, !!document.querySelector('.dnone').offsetParent].join()`;
  await m.eval(`document.querySelector('.detail .dhead h3').click()`);
  ok(await m.eval(chosen) === '1,true,false', 'Klick im rechten Bereich: Auswahl bleibt');
  await m.eval(`document.querySelector('.stage .band.bottom').click()`);
  ok(await m.eval(chosen) === '0,false,true', 'Klick in den freien Raum: Auswahl weg');
  await sleep(2300);
  ok(await m.eval(chosen) === '0,false,true', 'Auswahl bleibt weg nach neuen Werten');
  await m.shot('center_ohne_auswahl.png');
  await m.eval(`document.querySelector('[data-node="router"]').click()`);
  ok(await m.eval(chosen) === '1,true,false', 'Karte wieder ausgewählt');
  // yellow hint: acknowledged it stays readable, but the card is green again, also after new values from the hub
  const router = `return [document.querySelector('.stage [data-node="router"]').className.includes('lv-ok'), !!document.querySelector('.dhead .todo .btn')?.offsetParent, !!document.querySelector('#netzwerk .acked')].join()`;
  await m.eval(`window.__sys.net.hints = [{ id: 'band24', level: 'warn', text: 'Laptop im 2,4-GHz-Band', fix: '5 GHz ist deutlich schneller: das 5-GHz-WLAN wählen – oder per Kabel.' }]`);
  await sleep(2600);
  ok(await m.eval(router) === 'false,true,false', 'gelber Hinweis lässt sich quittieren');
  ok(await m.eval(`const c = document.querySelector('.stage [data-node="router"]'), r = (e) => e.getBoundingClientRect(), p = c.querySelector('.pill'), st = r(c.querySelector('.stats'));
    return p.offsetParent && p.textContent === 'Hinweis' && r(c).bottom - st.bottom >= 7 && st.left > r(p).right && r(p).left > r(c.querySelector('.txt b')).left + 80`), 'Router mit Hinweis: Werte haben Platz');
  await m.shot('center_hinweis.png', await m.eval(detailBox));
  await m.shot('center_hinweis_karte.png', await m.eval(`const b = document.querySelector('.planwrap').getBoundingClientRect(); return { x: Math.round(b.left), y: Math.round(b.top), width: Math.round(b.width), height: Math.round(b.height) }`));
  await m.eval(`document.querySelector('.dhead .todo .btn').click()`);
  await sleep(2600);
  ok(await m.eval(router) === 'true,false,true', 'quittierter Hinweis: Karte grün, Hinweis nachlesbar');
  await m.shot('center_hinweis_quittiert.png', await m.eval(detailBox));
  await m.eval(`document.querySelector('#netzwerk .acked button').click()`);
  ok(await m.eval(router) === 'false,true,false', '„Wieder anzeigen“ holt den Hinweis zurück');
  await m.eval(`document.querySelector('.dhead .todo .btn').click(); window.__sys.net.hints = [];`);
  await sleep(2600);
  await m.eval(`[...document.querySelectorAll('#netzwerk button')].find((b) => b.textContent === 'Details').click()`);
  await sleep(300);
  ok(await m.eval(`return document.querySelectorAll('.netdetails .fact').length >= 10`), 'Netzwerk-Details als einzelne Zeilen');
  await m.shot('center_netz_details.png');

  console.log(`center: ${passes} ok, ${fails} Fehler`);
  if (fails) console.log('FAIL center');
};
