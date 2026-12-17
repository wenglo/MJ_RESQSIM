// Startskript: scripts/check-node.mjs erkennt eine zu alte Node-Version, bevor der Build mit einer unklaren Meldung abbricht
// (Node 20.0: „does not provide an export named 'styleText'“ in Rolldown). Mindestversion: engines.node in package.json.
import { spawnSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

const root = fileURLToPath(new URL('../../../', import.meta.url));
const check = (version?: string) => spawnSync(process.execPath, ['scripts/check-node.mjs'], {
  cwd: root, encoding: 'utf8', env: { ...process.env, RESQSIM_NODE_VERSION: version ?? '' },
});
const engine = (file: string) => JSON.parse(readFileSync(root + file, 'utf8')).engines.node as string;

describe('Node-Version beim Start', () => {
  it('Node 20.0.0 ist zu alt, mit Hinweis auf die Mindestversion', () => {
    const r = check('20.0.0');
    expect(r.status).toBe(1);
    expect(r.stderr).toMatch(/22\.12\.0 oder neuer/);
  });
  it('Mindestversion und neuere passen, auch die laufende', () => {
    for (const v of ['22.12.0', '22.24.0', '24.0.0', undefined]) expect(check(v).status).toBe(0);
    expect(check('22.11.9').status).toBe(1);
  });
  it('Mindestversion deckt Vite, Rolldown und Vitest ab', () => {
    expect(engine('package.json')).toBe('>=22.12.0');
    for (const p of ['vite', 'rolldown', 'vitest']) expect(engine(`node_modules/${p}/package.json`)).toMatch(/(^|\|\|\s*)\^?(>=)?22\.12\.0/);
  });
});
