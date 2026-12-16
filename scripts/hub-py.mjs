// Startet Python aus der Hub-venv (Windows oder Unix) im Hub-Ordner, z. B.:
//   node scripts/hub-py.mjs -m ruff check .
//   node scripts/hub-py.mjs -m unittest discover -s tests
import { spawnSync } from 'node:child_process';
import { existsSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const hub = join(dirname(fileURLToPath(import.meta.url)), '..', 'apps', 'resqsim-hub');
const py = [join(hub, '.venv', 'Scripts', 'python.exe'), join(hub, '.venv', 'bin', 'python')].find(existsSync);
if (!py) {
  console.error('Hub-venv fehlt: einmal "npm start" ausführen oder in apps/resqsim-hub "python -m venv .venv" und\n'
    + '".venv\\Scripts\\python -m pip install -r requirements.txt -r requirements-dev.txt".');
  process.exit(1);
}
const r = spawnSync(py, process.argv.slice(2), { cwd: hub, stdio: 'inherit' });
process.exit(r.status ?? 1);
