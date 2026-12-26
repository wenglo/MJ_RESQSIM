// Takes the pictures for the tablet of the instructor from the real app: node apps/explainer/tools/make-screens.mjs
// Starts its own dev server (without a hub, so nothing is recorded) and drives device and instructor app like the
// browser tests do. Writes src/instructor/*.webp and src/instructor/spots.json (where values and buttons are).
import { spawn } from 'node:child_process';
import { mkdirSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { createServer } from 'node:net';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const HERE = dirname(fileURLToPath(import.meta.url)), REPO = join(HERE, '../../..'), OUT = join(HERE, '../src/instructor');
const W = 1180, H = 820, DPR = 1.25;
const SCENARIO = 'Kammerflimmern';
const PART = process.env.PART; // values | scenario: the two halves run side by side, each with its own server and device

export default async ({ page, sleep }) => {
  mkdirSync(OUT, { recursive: true });
  const dev = await page('/monitor', { w: W, h: H });
  const ins = await page('/instructor.html?start=frei', { w: W, h: H, touch: true, dpr: DPR });
  await ins.eval(`localStorage.clear(); location.reload()`); await sleep(2500);
  const shot = async (name) => {
    const r = await ins.s('Page.captureScreenshot', { format: 'webp', quality: 82 });
    writeFileSync(join(OUT, `${name}.webp`), Buffer.from(r.data, 'base64')); console.log(name, Math.round(r.data.length * 0.75 / 1024), 'kB');
  };
  const key = async (c, hold = 120) => { for (const kind of ['down', 'up']) { await dev.eval(`__sim.feed({kind:'${kind}',control:'${c}',t:performance.now(),source:'mouse'})`); await sleep(hold); } };
  await key('POWER', 150); await sleep(7500);
  // cuff on, one measured blood pressure: every value beside the exercise is known to the monitor
  await ins.drawer('Sensoren anlegen'); await ins.eval(`const l = [...document.querySelectorAll('#sheet .sw')].find((e) => e.textContent.startsWith('NIBD-Manschette')); if (!l.querySelector('input').checked) l.click()`); await sleep(400); await ins.closeDrawer();
  await dev.eval(`const d = __sim.device; d.monitor.nibdStart(d.nowMs / 1000)`);
  for (let i = 0; i < 60 && !(await dev.eval(`return !!__sim.device.monitor.nibd.last`)); i++) await sleep(1000);
  await sleep(1500);
  const at = (sel) => ins.eval(`const r = document.querySelector(${JSON.stringify(sel)}).getBoundingClientRect(); return [r.x / ${W}, r.y / ${H}, r.width / ${W}, r.height / ${H}].map((v) => +v.toFixed(4))`);

  if (PART !== 'scenario') {
    await shot('vital');
    const values = {}; for (const k of ['sys', 'dia', 'hr', 'etco2', 'rr']) values[k] = await at(`.v[data-key=${k}]`);
    const send = await at('.go.send');
    await ins.press('.mon', '', 2500); await shot('live');
    const spots = { values, send, mirror: await at('#sheet .screen canvas') };
    writeFileSync(join(OUT, 'spots.json'), JSON.stringify(spots, null, 1) + '\n'); console.log(JSON.stringify(spots));
    await ins.closeDrawer(); await ins.press('.freeWork .key', 'Rhythmus', 600); await shot('rhythm'); await ins.closeDrawer();
    for (const [i, hr] of [80, 90, 100, 110].entries()) { await ins.eval(`__instr.setDraft('hr', ${hr})`); await sleep(250); await shot(`draft${i + 1}`); }
    await ins.press('.go.send'); await sleep(9000); // until the note with “Rückgängig” is gone
    await shot('sent'); return;
  }

  await ins.finishExercise('Szenariotraining'); await sleep(4000); // until the note „Übung abgeschlossen“ is gone
  await ins.press('.libRow', SCENARIO, 500); await shot('library');
  await ins.press('.lib .key', 'Vorbereiten', 700); await shot('prepare');
  await ins.press('#startScenario', '', 9000); await shot('run1');
  for (let i = 0; i < 2; i++) await ins.press('.chk:not(.done):not([aria-pressed=true]):not([aria-checked=true])', '', 500);
  await shot('run2');
  for (let i = 0; i < 8 && (await ins.mode()) === 'run'; i++) { await ins.press('.ways .go', '', 2500); if (i === 0) await shot('run3'); } // through all phases up to ROSC and the end
  if ((await ins.mode()) !== 'check') throw new Error('scenario did not end');
  await ins.press('.foot .go', 'Zur Nachbesprechung', 9000); await shot('debrief1'); // until the note about the end is gone
  for (let i = 2; i <= 3; i++) { await ins.press('.foot .go', 'Weiter', 700); await shot(`debrief${i}`); }
};

async function run(part) {
  const port = await new Promise((res) => { const s = createServer(); s.listen(0, () => { const p = s.address().port; s.close(() => res(p)); }); });
  const vite = join(dirname(createRequire(join(REPO, 'package.json')).resolve('vite/package.json')), 'bin/vite.js'), base = `http://localhost:${port}`;
  const server = spawn(process.execPath, [vite, '--port', String(port), '--strictPort', '--bypass-lock'], { cwd: REPO, env: { ...process.env, RESQSIM_HUB: 'http://127.0.0.1:9' }, stdio: 'ignore' });
  for (let i = 0; i < 150; i++) { try { if ((await fetch(base + '/')).ok) break; } catch { await new Promise((r) => setTimeout(r, 200)); } }
  const child = spawn(process.execPath, [join(REPO, 'e2e/harness.mjs'), fileURLToPath(import.meta.url)], { env: { ...process.env, BASE: base, PART: part }, stdio: 'inherit' });
  const code = await new Promise((res) => child.on('exit', (c) => res(c ?? 1)));
  server.kill(); return code;
}
if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) process.exit(Math.max(...await Promise.all([run('values'), run('scenario')])));
