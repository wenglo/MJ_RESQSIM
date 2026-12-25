// Browser-Systemtests ausführen: startet einen eigenen Vite-Dev-Server (mit Relay) auf einem freien Port
// und lässt die Suites nacheinander in Headless-Chrome laufen. Nacheinander, weil alle Seiten am selben
// Relay hängen und sich sonst gegenseitig steuern würden.
//
//   npm run e2e                 alle Suites
//   npm run e2e -- keys rekg    nur diese
//   BASE=http://localhost:5199 npm run e2e -- layout   gegen einen laufenden Server (dort keine weiteren Seiten offen!)
//
// The own server does not pass /api on to the hub on port 8000: a scenario would start a real recording there (camera,
// microphone). A suite that needs a hub gets it on purpose, with BASE or RESQSIM_HUB=http://127.0.0.1:8123.
//
// Umgebung: CHROME (Pfad zum Browser), SEED/DUR (monkey), PERF_MIN_FPS (perf), E2E_OUT (Bildschirmfotos).
import { execFileSync, spawn } from 'node:child_process';
import { createRequire } from 'node:module';
import { createServer } from 'node:net';
import { dirname, join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const HERE = dirname(fileURLToPath(import.meta.url));
const APP = join(HERE, '..'); // Repo-Wurzel (vite.config.ts)
const VITE = join(dirname(createRequire(join(APP, 'package.json')).resolve('vite/package.json')), 'bin/vite.js');

/** Reihenfolge: schnelle Einzelprüfungen zuerst, lange Läufe am Ende. */
const ALL = ['dial', 'mirror', 'keys', 'rekg', 'pacer', 'a11y', 'markers', 'usability', 'declutter', 'theme', 'touch', 'jump', 'restart', 'two-devices', 'printouts', 'retarget', 'transitions',
  'control', 'screens', 'scenario', 'debrief', 'observers', 'video', 'layout', 'center', 'stable', 'fit', 'perf', 'monkey', 'built'];
const TIMEOUT_MS = 10 * 60_000;
/** longer runs: fit checks every phase of all scenarios in four window sizes; stable taps every control (≈ 10 min) */
const TIMEOUT_OF = { fit: 25 * 60_000, stable: 15 * 60_000 };

const sel = process.argv.slice(2);
const unknown = sel.filter((s) => !ALL.includes(s) && !s.startsWith('_')); // _name: lokale Hilfsskripte
if (unknown.length) { console.error(`Unbekannte Suite: ${unknown.join(', ')}\nVorhanden: ${ALL.join(', ')}`); process.exit(2); }
const suites = sel.length ? [...ALL.filter((s) => sel.includes(s)), ...sel.filter((s) => s.startsWith('_'))] : ALL;

const freePort = () => new Promise((res, rej) => { const s = createServer(); s.unref(); s.on('error', rej); s.listen(0, () => { const { port } = s.address(); s.close(() => res(port)); }); });
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

let vite = null;
let base = process.env.BASE;
if (!base) {
  const port = await freePort();
  base = `http://localhost:${port}`;
  const RESQSIM_HUB = process.env.RESQSIM_HUB ?? 'http://127.0.0.1:9'; // nothing answers there
  // --bypass-lock: Vite 8 erlaubt sonst keinen zweiten Dev-Server neben einem laufenden (z. B. Port 5199)
  vite = spawn(process.execPath, [VITE, '--port', String(port), '--strictPort', '--bypass-lock'], { cwd: APP, env: { ...process.env, RESQSIM_HUB }, stdio: ['ignore', 'pipe', 'pipe'] });
  let log = '';
  vite.stdout.on('data', (d) => { log += d; });
  vite.stderr.on('data', (d) => { log += d; });
  let up = false;
  for (let i = 0; i < 150 && !up; i++) { try { up = (await fetch(base + '/')).ok; } catch { await sleep(200); } }
  if (!up) { console.error('Vite-Server startet nicht:\n' + log); vite.kill(); process.exit(1); }
}
const stop = () => { if (vite && vite.exitCode === null) vite.kill(); };
process.on('exit', stop);
process.on('SIGINT', () => { stop(); process.exit(130); });

const env = { ...process.env, BASE: base };
if (suites.includes('built')) {
  console.log('Build für Suite „built“ …');
  execFileSync(process.execPath, [VITE, 'build', '--logLevel', 'warn'], { cwd: APP, stdio: 'inherit' });
  env.BUILT_URL = pathToFileURL(join(APP, 'dist/monitor/index.html')).href;
}

console.log(`Server ${base} · ${suites.length} Suites\n`);
const results = [];
/** fehlgeschlagene Prüfungen je Suite (Zeilen mit ✗, FAIL, FEHLER) für die Zusammenfassung */
const fails = new Map();
for (const name of suites) {
  const t0 = Date.now();
  console.log(`── ${name}`);
  const code = await new Promise((res) => {
    const p = spawn(process.execPath, [join(HERE, 'harness.mjs'), join(HERE, 'suites', `${name}.mjs`)], { env, stdio: ['ignore', 'pipe', 'pipe'] });
    const lines = [];
    let rest = '';
    const pass = (out) => (d) => {
      out.write(d);
      const parts = (rest + d).split('\n');
      rest = parts.pop();
      for (const l of parts) if (/✗|FAIL|FEHLER|JS-Fehler/.test(l)) lines.push(l.trim());
    };
    p.stdout.on('data', pass(process.stdout));
    p.stderr.on('data', pass(process.stderr));
    fails.set(name, lines);
    const ms = TIMEOUT_OF[name] ?? TIMEOUT_MS;
    const to = setTimeout(() => { const m = `FAIL Zeitüberschreitung nach ${ms / 60_000} min`; console.log(m); lines.push(m); p.kill(); }, ms);
    p.on('exit', (c) => { clearTimeout(to); if (/✗|FAIL|FEHLER/.test(rest)) lines.push(rest.trim()); res(c ?? 1); });
  });
  results.push([name, code, Math.round((Date.now() - t0) / 1000)]);
  console.log(`   ${code === 0 ? 'bestanden' : 'FEHLGESCHLAGEN'} (${results.at(-1)[2]} s)\n`);
}
stop();

const failed = results.filter((r) => r[1] !== 0);
console.log('Ergebnis:');
for (const [n, c, s] of results) console.log(`  ${c === 0 ? '✓' : '✗'} ${n.padEnd(12)} ${String(s).padStart(4)} s`);
for (const [n] of failed) {
  const l = fails.get(n) ?? [];
  if (!l.length) continue;
  console.log(`\n${n}:`);
  for (const x of l.slice(0, 20)) console.log(`  ${x}`);
  if (l.length > 20) console.log(`  … und ${l.length - 20} weitere`);
}
console.log(failed.length ? `\n${failed.length} von ${results.length} Suites fehlgeschlagen` : `\nAlle ${results.length} Suites bestanden`);
process.exit(failed.length ? 1 : 0);
