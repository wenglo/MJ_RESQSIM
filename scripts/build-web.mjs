// Weboberfläche für den Hub bauen (dist/web) – aber nur, wenn sich seit dem letzten Bau etwas geändert hat.
// Der Stempel (dist/web/.build-stamp) fasst Pfad, Größe und Änderungszeit aller Eingaben zusammen; stimmt er, entfällt der Bau
// und RESQSIM startet sofort. Aufruf: node scripts/build-web.mjs [--force]
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { existsSync, readdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = fileURLToPath(new URL('..', import.meta.url));
/** Alles, was in den Bau eingeht (Ordner rekursiv, ohne node_modules und Tests) */
export const INPUTS = [
  'apps/monitor', 'apps/instructor', 'apps/center', 'apps/audience',
  'packages/web-shared', 'packages/sim-core',
  'vite.config.ts', 'package.json', 'package-lock.json', 'tsconfig.base.json',
];
const SKIP = new Set(['node_modules', 'test', 'dist']);

function walk(root, rel, out) {
  const abs = join(root, rel);
  if (!existsSync(abs)) return;
  const st = statSync(abs);
  if (st.isDirectory()) {
    for (const e of readdirSync(abs)) if (!SKIP.has(e)) walk(root, join(rel, e), out);
  } else out.push(`${relative(root, abs).replaceAll('\\', '/')}\t${st.size}\t${Math.round(st.mtimeMs)}`);
}

/** Fingerabdruck der Eingaben: ändert sich, sobald eine Datei dazukommt, wegfällt oder geändert wird */
export function webStamp(root = ROOT, inputs = INPUTS) {
  const lines = [];
  for (const i of inputs) walk(root, i, lines);
  lines.sort();
  return createHash('sha1').update(lines.join('\n')).digest('hex');
}

/** Muss gebaut werden? (kein Bau vorhanden oder Stempel veraltet) */
export function needsBuild(outDir, stamp) {
  const f = join(outDir, '.build-stamp');
  return !existsSync(join(outDir, 'center.html')) || !existsSync(f) || readFileSync(f, 'utf8').trim() !== stamp;
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  const out = join(ROOT, 'dist', 'web');
  const stamp = webStamp();
  if (!process.argv.includes('--force') && !needsBuild(out, stamp)) {
    console.log('Weboberfläche ist aktuell – kein Neubau nötig.');
    process.exit(0);
  }
  console.log('Weboberfläche wird gebaut …');
  const r = spawnSync(process.execPath, [join(ROOT, 'node_modules', 'vite', 'bin', 'vite.js'), 'build', '--mode', 'web', '--logLevel', 'warn'],
    { cwd: ROOT, stdio: 'inherit' });
  if (r.status !== 0) process.exit(r.status ?? 1);
  writeFileSync(join(out, '.build-stamp'), stamp);
}
