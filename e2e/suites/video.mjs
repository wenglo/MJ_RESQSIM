// E2E Video-Debriefing gegen einen echten Hub (ffmpeg, MediaMTX, mindestens eine Kamera – z. B. Testbild):
// Szenario „Kammerflimmern“ mit Aufnahme ab Szenariostart, Marker, Schock; Szenarioende beendet die Aufnahme;
// Debriefing: Szenen-Vorschläge, Blitz für den Schock, Szenen in der Aufnahme gespeichert, Wiedergabe am Beamer, Live.
// Nur mit BASE auf einen Hub, der nicht für ein Training läuft (legt eine Aufnahme an und löscht sie am Ende wieder):
//   BASE=http://127.0.0.1:8123 npm run e2e -- video
// Ohne BASE wird die Suite übersprungen: der eigene Server der Tests (run.mjs) ist mit keinem Hub verbunden.
let fails = 0;
const ok = (c, msg) => { console.log(c ? '  ✓' : '  ✗', msg); if (!c) fails++; };
export default async ({ page, sleep }) => {
  if (!process.env.BASE) { console.log('übersprungen: nur gegen einen Hub (BASE=…)'); return; }
  const info = await fetch(`${process.env.BASE}/api/info`).then((r) => (r.ok ? r.json() : null)).catch(() => null);
  if (!info?.tools?.ffmpeg || !Object.values(info.streams ?? {}).some((s) => s.ready)) { console.log('übersprungen: Hub ohne ffmpeg oder ohne Quelle live'); return; }
  if (info.recording?.active) { console.log('FEHLER: im Hub läuft schon eine Aufnahme'); return; }
  const dev = await page('/monitor', { w: 1180, h: 820 });
  const aud = await page('/audience.html', { w: 1280, h: 720 });
  const ins = await page('/instructor.html', { w: 1366, h: 1024, touch: true });
  await ins.eval(`Object.keys(localStorage).filter(k => k.startsWith('resqsim.instructor')).forEach(k => localStorage.removeItem(k)); location.reload()`); await sleep(2500);
  const I = (expr) => ins.eval(`const I = __instr; return ${expr};`);
  const D = (expr) => dev.eval(`const d = __sim.device; return ${expr};`);
  const key = async (c, hold = 120) => { await dev.eval(`__sim.feed({kind:'down',control:'${c}',t:performance.now(),source:'mouse'})`); await sleep(hold); await dev.eval(`__sim.feed({kind:'up',control:'${c}',t:performance.now(),source:'mouse'})`); };
  await key('POWER', 150); await sleep(7000);
  ok(await ins.eval(`return document.body.classList.contains('hub')`), 'Hub erkannt');
  await ins.shot('video_foot.png');
  await ins.startCase('Kammerflimmern nach'); await sleep(3000);
  ok(await ins.eval(`return !!document.querySelector('.recOn').offsetParent`), 'Aufnahme startet mit dem Szenario');
  await sleep(8000);
  await ins.press('.ways .go', 'Kollaps', 36000);
  await ins.note('Nachbesprechen');
  await ins.tap('.hlw'); await sleep(15000);
  await ins.drawer('Sensoren anlegen');
  await ins.eval(`[...document.querySelectorAll('#sheet .sw')].find(l => l.textContent.trim().startsWith('Pads am Patienten')).querySelector('input').click()`); await sleep(1000); await ins.closeDrawer();
  await ins.tap('.hlw'); await sleep(1000);
  await key('AED'); await sleep(800); await key('ANALYSE'); await sleep(13000);
  await key('SHOCK', 400); await sleep(2000);
  ok(await D(`d.s.defi.shocks`) === 1, 'Schock');
  await ins.tap('.hlw'); await sleep(8000);
  await ins.note('Gut gemacht'); await sleep(3000);
  await ins.shot('video_run.png');
  await ins.drawer('Szenario beenden'); await sleep(2000);
  ok(await I(`I.scen.stage()`) === 'check', 'Szenario beendet');
  await sleep(1500);
  ok(!(await ins.eval(`return !!document.querySelector('.recOn').offsetParent`)), 'Aufnahme endet mit dem Szenario');
  await ins.press('.foot .go', 'Zur Nachbesprechung'); await ins.press('.deb .seg button', 'Zeitachse');
  // warten, bis die Aufnahme fertig ist und gefunden wurde
  for (let i = 0; i < 30 && !(await ins.eval(`return (document.querySelector('.vHead small')?.textContent ?? '').startsWith('Aufnahme:')`)); i++) await sleep(1000);
  console.log('  Status:', await ins.eval(`return document.querySelector('.vHead small').textContent`));
  const scenes = await ins.eval(`return [...document.querySelectorAll('.vScenes li')].map(l => l.className + ' | ' + l.textContent)`);
  console.log(scenes.join('\n'));
  ok(scenes.some((s) => s.includes('Nachbesprechen')) && scenes.some((s) => s.includes('Gut gemacht')), 'Szenen aus Markern');
  ok(await ins.eval(`return !!document.querySelector('.vMark.shock')`), 'Blitz für den Schock auf der Zeitleiste');
  await sleep(2500);
  ok(scenes.length && (await ins.eval(`return [...document.querySelectorAll('.vScenes li')].some(l => l.textContent.includes('gespeichert'))`)), 'Szenen in der Aufnahme gespeichert');
  await ins.shot('video_debrief.png');
  // Szene am Beamer abspielen
  await ins.tap(`$[...document.querySelectorAll('.vScenes li')].find(l => l.textContent.includes('Nachbesprechen')).querySelector('.vBtn')`); await sleep(3000);
  ok(await ins.eval(`return document.querySelector('.vPlayer').classList.contains('on')`), 'Wiedergabeleiste aktiv');
  ok(await aud.eval(`return !document.querySelector('.replay-badge').hidden`), 'Publikum zeigt die Wiederholung');
  await aud.shot('video_audience.png');
  await ins.shot('video_playing.png');
  await ins.tap(`$document.querySelector('.vPlayer .live')`); await sleep(1500);
  ok(await aud.eval(`return document.querySelector('.replay-badge').hidden`), 'Zurück live');
  // Schock-Szene übernehmen
  await ins.tap(`$[...document.querySelectorAll('.vScenes li.off')].find(l => l.textContent.includes('Schock')).querySelector('.ghost')`); await sleep(3000);
  ok(await ins.eval(`return [...document.querySelectorAll('.vScenes li')].some(l => l.textContent.includes('Schock') && !l.classList.contains('off') && l.textContent.includes('gespeichert'))`), 'Schock-Szene übernommen und gespeichert');
  // aufräumen: Wiedergabe beenden, Testaufnahme löschen
  await ins.eval(`const S = await (await fetch('/api/recordings')).json(); const h = { 'X-Resqsim-Client': localStorage.getItem('resqsim.clientId') };
    const r = S.items.find(x => x.title.startsWith('Kammerflimmern nach') && Date.now() - x.started_ms < 10 * 60_000);
    if (r) await fetch('/api/recordings/' + r.id, { method: 'DELETE', headers: h }); return !!r`);
  if (fails) console.log(`FAIL ${fails}`);
};
