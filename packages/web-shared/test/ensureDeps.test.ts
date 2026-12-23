// Startskript: npm install runs not only when node_modules is missing but also when it is outdated (scripts/ensure-deps.mjs).
// Regression: node_modules from before the split into monitor/instructor/center/audience lacked the @resqsim/web-shared
// link, and the build failed with "failed to resolve import @resqsim/web-shared/av.css".
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { depsStamp, needsInstall, workspaces, writeStamp } from '../../../scripts/ensure-deps.mjs';

let dir = '';
const pkg = (rel: string, name: string) => {
  mkdirSync(join(dir, rel), { recursive: true });
  writeFileSync(join(dir, rel, 'package.json'), JSON.stringify({ name }));
};
/** Repo with two workspaces and a node_modules that matches it */
const make = () => {
  dir = mkdtempSync(join(tmpdir(), 'resqsim-deps-'));
  writeFileSync(join(dir, 'package.json'), JSON.stringify({ name: 'root', workspaces: ['packages/*', 'apps/*'] }));
  writeFileSync(join(dir, 'package-lock.json'), '{"lockfileVersion":3}');
  pkg('packages/sim-core', '@resqsim/sim-core');
  pkg('apps/monitor', '@resqsim/monitor');
  pkg('node_modules/@resqsim/sim-core', '@resqsim/sim-core');
  pkg('node_modules/@resqsim/monitor', '@resqsim/monitor');
  writeStamp(dir);
  return dir;
};
afterEach(() => { if (dir) rmSync(dir, { recursive: true, force: true }); });

describe('Node-Pakete beim Start aktuell halten', () => {
  it('passendes node_modules → kein npm install', () => {
    const d = make();
    expect(workspaces(d).map((w) => w.name)).toEqual(['@resqsim/monitor', '@resqsim/sim-core']);
    expect(needsInstall(d)).toBe(false);
  });

  it('kein node_modules oder kein Stempel → npm install', () => {
    const d = make();
    rmSync(join(d, 'node_modules', '.resqsim-deps'));
    expect(needsInstall(d)).toBe(true);
    rmSync(join(d, 'node_modules'), { recursive: true });
    expect(needsInstall(d)).toBe(true);
  });

  it('neues Workspace-Paket ohne Link in node_modules → npm install (der gemeldete Build-Fehler)', () => {
    const d = make();
    pkg('packages/web-shared', '@resqsim/web-shared');
    expect(needsInstall(d)).toBe(true);
    // even with an up-to-date stamp the missing link alone triggers the install
    expect(needsInstall(d, depsStamp(d))).toBe(true);
    pkg('node_modules/@resqsim/web-shared', '@resqsim/web-shared');
    writeStamp(d);
    expect(needsInstall(d)).toBe(false);
  });

  it('geänderte package-lock.json oder package.json → npm install', () => {
    const d = make();
    writeFileSync(join(d, 'package-lock.json'), '{"lockfileVersion":3,"x":1}');
    expect(needsInstall(d)).toBe(true);
    writeStamp(d);
    writeFileSync(join(d, 'apps', 'monitor', 'package.json'), JSON.stringify({ name: '@resqsim/monitor', dependencies: { a: '1' } }));
    expect(needsInstall(d)).toBe(true);
  });

  it('das echte Repo: alle Apps und Pakete sind Workspaces', () => {
    const names = workspaces().map((w) => w.name);
    for (const n of ['@resqsim/sim-core', '@resqsim/web-shared', '@resqsim/monitor', '@resqsim/instructor', '@resqsim/center', '@resqsim/audience'])
      expect(names).toContain(n);
  });
});
