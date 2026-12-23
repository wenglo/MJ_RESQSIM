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
      net: { ssid: 'iPhone', link: null, hints: [], foreign } };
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
  const box = `const b = document.querySelector('#mikrofone').getBoundingClientRect(); return { x: Math.round(b.left), y: Math.round(b.top), width: Math.round(b.width), height: Math.round(b.height) }`;
  await m.shot('center_anderes_netz.png', await m.eval(box));
  await m.eval(`${notice}.querySelector('button').click()`);
  await sleep(2600);
  ok(await m.eval(`return window.__calls[0] === 'POST' && document.querySelector('.otherMsg').textContent.includes('172.20.10.5')`), 'neue Adresse übernommen und gemeldet');
  ok(await m.eval(`return !${notice}.offsetParent`), 'Hinweis danach weg');
  await m.eval(`[...document.querySelectorAll('.talk .acts button')].find((b) => b.textContent === 'Im Netz suchen').click()`);
  await sleep(400);
  await m.eval(`document.querySelector('.talk .found .hit').click()`);
  await sleep(300);
  ok(await m.eval(`return window.__calls[1] === JSON.stringify({ target: 'rtsp://172.20.10.5:8554/vog' })`), 'gefundener Lautsprecher gespeichert');
  await m.shot('center_lautsprecher.png', await m.eval(box));

  console.log(`center: ${passes} ok, ${fails} Fehler`);
  if (fails) console.log('FAIL center');
};
