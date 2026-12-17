// Start über das Startmenü: die Weboberfläche wird nur neu gebaut, wenn sich eine Eingabe geändert hat (scripts/build-web.mjs)
import { mkdirSync, mkdtempSync, rmSync, utimesSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { INPUTS, needsBuild, webStamp } from '../../../scripts/build-web.mjs';

let dir = '';
const make = () => {
  dir = mkdtempSync(join(tmpdir(), 'resqsim-web-'));
  mkdirSync(join(dir, 'apps', 'center', 'src'), { recursive: true });
  mkdirSync(join(dir, 'apps', 'center', 'node_modules'), { recursive: true });
  mkdirSync(join(dir, 'apps', 'center', 'test'), { recursive: true });
  writeFileSync(join(dir, 'apps', 'center', 'src', 'a.ts'), 'eins');
  writeFileSync(join(dir, 'vite.config.ts'), 'cfg');
  return dir;
};
const IN = ['apps/center', 'vite.config.ts'];
afterEach(() => { if (dir) rmSync(dir, { recursive: true, force: true }); });

describe('Weboberfläche nur bei Änderungen bauen', () => {
  it('gleiche Dateien → gleicher Stempel; Änderung, neue oder gelöschte Datei → anderer', () => {
    const d = make();
    const s0 = webStamp(d, IN);
    expect(webStamp(d, IN)).toBe(s0);
    writeFileSync(join(d, 'apps', 'center', 'src', 'a.ts'), 'zwei!');
    const s1 = webStamp(d, IN);
    expect(s1).not.toBe(s0);
    writeFileSync(join(d, 'apps', 'center', 'src', 'b.ts'), 'neu');
    const s2 = webStamp(d, IN);
    expect(s2).not.toBe(s1);
    rmSync(join(d, 'apps', 'center', 'src', 'b.ts'));
    expect(webStamp(d, IN)).toBe(s1);
    utimesSync(join(d, 'vite.config.ts'), new Date(2020, 0, 1), new Date(2020, 0, 1)); // gleicher Inhalt, andere Zeit
    expect(webStamp(d, IN)).not.toBe(s1);
  });

  it('node_modules und Tests zählen nicht', () => {
    const d = make();
    const s = webStamp(d, IN);
    writeFileSync(join(d, 'apps', 'center', 'node_modules', 'x.js'), 'x');
    writeFileSync(join(d, 'apps', 'center', 'test', 'x.test.ts'), 'x');
    expect(webStamp(d, IN)).toBe(s);
  });

  it('bauen, wenn kein Bau oder ein veralteter Stempel da ist', () => {
    const d = make();
    const out = join(d, 'dist', 'web');
    expect(needsBuild(out, 'abc')).toBe(true);
    mkdirSync(out, { recursive: true });
    writeFileSync(join(out, 'center.html'), '<html>');
    expect(needsBuild(out, 'abc')).toBe(true);           // ohne Stempel
    writeFileSync(join(out, '.build-stamp'), 'alt');
    expect(needsBuild(out, 'abc')).toBe(true);
    writeFileSync(join(out, '.build-stamp'), 'abc\n');
    expect(needsBuild(out, 'abc')).toBe(false);
  });

  it('alle Apps mit Browser-Seiten und die gemeinsamen Pakete gehen ein', () => {
    for (const p of ['apps/monitor', 'apps/instructor', 'apps/center', 'apps/audience', 'packages/web-shared', 'packages/sim-core', 'vite.config.ts', 'package-lock.json'])
      expect(INPUTS).toContain(p);
  });
});
