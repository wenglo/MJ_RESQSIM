// Prüft, ob die laufende Node-Version reicht (Mindestversion: "engines.node" in package.json, Form ">=X.Y.Z").
// Ohne diese Prüfung bricht der Build mit Node 20.0 erst in Rolldown mit „does not provide an export named 'styleText'“ ab.
// Aufruf: node scripts/check-node.mjs   → Exit 0 = passt, 1 = zu alt (mit Hinweis). Nur einfaches JS: muss auch auf alten Versionen laufen.
// RESQSIM_NODE_VERSION ersetzt die laufende Version (für den Test).
import { readFileSync } from 'node:fs';

const pkg = JSON.parse(readFileSync(new URL('../package.json', import.meta.url), 'utf8'));
const range = (pkg.engines && pkg.engines.node) || '';
const m = /^>=\s*(\d+)\.(\d+)\.(\d+)$/.exec(range.trim());
if (!m) {
  console.error(`package.json: "engines.node" muss die Form ">=X.Y.Z" haben (ist: "${range}")`);
  process.exit(2);
}
const min = m.slice(1).map(Number);
const have = (process.env.RESQSIM_NODE_VERSION || process.versions.node).split('.').map(Number);
let ok = true;
for (let i = 0; i < 3; i++) {
  if ((have[i] || 0) !== min[i]) { ok = (have[i] || 0) > min[i]; break; }
}
if (!ok) {
  console.error(`Node ${have.join('.')} ist zu alt – MJ_RESQSIM braucht Node ${min.join('.')} oder neuer.`);
  process.exit(1);
}
