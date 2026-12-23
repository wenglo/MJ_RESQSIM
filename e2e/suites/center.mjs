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
  await sleep(200);
  const wide = await c.eval(CHECK);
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
  ok(await m.eval(`const t = document.querySelector('.pis .pi')?.textContent ?? ''; return t.includes('nicht angesteckt') && t.includes('bcm2835 Headphones') && t.includes('Unterspannung')`), 'Zustand des Pi mit Geräten');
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
    s.pis[0].state = 'ready'; s.pis[0].status.undervoltage = false;`);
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
    for (const c of cards) if ([...c.querySelectorAll('b, .sub, .pill')].some((e) => e.scrollWidth > e.clientWidth + 1 && getComputedStyle(e).display !== 'inline')) bad.push(c.dataset.node + ' text cut off');
    const via = document.querySelector('.stage .via');
    if (via.hidden || via.textContent !== 'Netz · PoE') bad.push('camera label');
    if (!q('pi').textContent.includes('bereit')) bad.push('state of the Pi');
    return bad;`);
  ok(!layout.length, `Lageplan mit Pi: ${layout.join(', ')}`);
  await m.shot('center_lageplan_pi.png', await m.eval(`const b = document.querySelector('.planwrap').getBoundingClientRect(); return { x: Math.round(b.left), y: Math.round(b.top), width: Math.round(b.width), height: Math.round(b.height) }`));
  const vis = `const v = (s) => !!document.querySelector('#mikrofone ' + s)?.offsetParent; return [document.querySelector('#mikrofone h2 span').textContent, v('.pis .pi'), v('.list'), v('.talk')].join()`;
  await m.eval(`document.querySelector('[data-node="pi"]').click()`);
  ok(await m.eval(vis) === 'Raspberry Pi,true,false,false', 'Pi angetippt: nur der Pi');
  await m.eval(`document.querySelector('[data-node="speaker"]').click()`);
  ok(await m.eval(vis) === 'Lautsprecher,false,false,true', 'Lautsprecher angetippt: nur die Durchsage');
  await m.eval(`document.querySelector('[data-node="mics"]').click()`);
  ok(await m.eval(vis) === 'Mikrofone,false,true,false', 'Mikrofone angetippt: nur die Mikrofone');
  ok(await m.eval(`return !document.querySelector('.piline').offsetParent`), 'Pi in Ordnung: keine Zeile bei den Mikrofonen');
  // the name of a microphone was 4 px wide in the narrow area
  await m.eval(`if (!document.querySelector('.item.microw')) document.querySelector('#mikrofone .list').innerHTML = '<div class="item microw net"><i class="dot ok"></i><div class="meta"><b>Funk Teamleiter</b><small>Netz</small></div><div class="meter"><i></i></div><select class="ch"><option>beide Kanäle</option></select><div class="acts"><button class="icon">✎</button><button class="icon">✕</button></div></div>'`);
  ok(await m.eval(`return document.querySelector('.item.microw .meta').clientWidth > 150`), 'Name des Mikrofons hat Platz');
  const desc = `return !!document.querySelector('.dhead .desc').offsetParent`;
  ok(!(await m.eval(desc)), 'Erklärung zuerst eingeklappt');
  await m.shot('center_mikrofone_kurz.png', await m.eval(`const b = document.querySelector('.detail').getBoundingClientRect(); return { x: Math.round(b.left), y: Math.round(b.top), width: Math.round(b.width), height: Math.round(Math.min(b.height, 890 - b.top)) }`));
  await m.eval(`document.querySelector('.dhead .help').click()`);
  ok(await m.eval(desc), '„?“ zeigt die Erklärung');

  console.log(`center: ${passes} ok, ${fails} Fehler`);
  if (fails) console.log('FAIL center');
};
