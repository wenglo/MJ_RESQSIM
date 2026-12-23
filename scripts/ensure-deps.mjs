// Ensure node_modules matches the repo before starting: runs `npm install` when node_modules is missing, outdated
// (package-lock.json or any package.json changed, e.g. after a pull that adds an app) or lacks a workspace link.
// Without this check a stale node_modules broke the build with "failed to resolve import @resqsim/web-shared/...".
// The stamp (node_modules/.resqsim-deps) is a hash over those files' contents. Usage: node scripts/ensure-deps.mjs
// Only Node built-ins: runs before the packages are installed.
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { existsSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = fileURLToPath(new URL('..', import.meta.url));
const STAMP = '.resqsim-deps';

/** Workspace packages from the root package.json ("dir/*" patterns or plain dirs): their folder and package name */
export function workspaces(root = ROOT) {
  const pkg = JSON.parse(readFileSync(join(root, 'package.json'), 'utf8'));
  const out = [];
  for (const pattern of pkg.workspaces ?? []) {
    const dirs = pattern.endsWith('/*')
      ? (existsSync(join(root, pattern.slice(0, -2)))
        ? readdirSync(join(root, pattern.slice(0, -2)), { withFileTypes: true })
          .filter((e) => e.isDirectory()).map((e) => `${pattern.slice(0, -2)}/${e.name}`)
        : [])
      : [pattern];
    for (const dir of dirs) {
      const file = join(root, dir, 'package.json');
      if (existsSync(file)) out.push({ dir, name: JSON.parse(readFileSync(file, 'utf8')).name });
    }
  }
  return out.sort((a, b) => a.dir.localeCompare(b.dir));
}

/** Hash over the contents of package.json, package-lock.json and every workspace package.json */
export function depsStamp(root = ROOT) {
  const h = createHash('sha1');
  for (const f of ['package.json', 'package-lock.json', ...workspaces(root).map((w) => `${w.dir}/package.json`)]) {
    const abs = join(root, f);
    h.update(`${f}\n${existsSync(abs) ? readFileSync(abs, 'utf8') : '-'}\n`);
  }
  return h.digest('hex');
}

/** Must `npm install` run? (no node_modules, stamp missing or outdated, or a workspace link missing) */
export function needsInstall(root = ROOT, stamp = depsStamp(root)) {
  const nm = join(root, 'node_modules');
  const f = join(nm, STAMP);
  if (!existsSync(f) || readFileSync(f, 'utf8').trim() !== stamp) return true;
  return workspaces(root).some((w) => !existsSync(join(nm, ...w.name.split('/'), 'package.json')));
}

/** Record the current state after a successful install */
export function writeStamp(root = ROOT, stamp = depsStamp(root)) {
  writeFileSync(join(root, 'node_modules', STAMP), stamp);
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  if (!needsInstall()) {
    console.log('Node-Pakete sind aktuell.');
    process.exit(0);
  }
  console.log('Node-Pakete werden installiert/aktualisiert (npm install) …');
  // via the shell: on Windows npm is npm.cmd; one command string avoids Node's DEP0190 warning about shell args
  const r = spawnSync('npm install', { cwd: ROOT, stdio: 'inherit', shell: true });
  if (r.status !== 0) process.exit(r.status ?? 1);
  writeStamp();   // after the install: npm may have rewritten package-lock.json
}
