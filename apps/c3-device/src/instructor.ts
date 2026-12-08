/** Instruktor-Oberfläche für Handy/Tablet: steuert das Gerät über den lokalen Relay. */
import { Command, connect, Snapshot } from './control';
import { buildPanel } from './panel';

let snap: Snapshot | null = null;
const conn = document.getElementById('conn')!;
let deviceSeen = 0;
const link = connect('instructor', (m) => {
  const msg = m as { snapshot?: Snapshot };
  if (msg.snapshot) { snap = msg.snapshot; deviceSeen = Date.now(); panel.refresh(); }
}, (ok) => { conn.textContent = ok ? 'verbunden' : 'getrennt'; conn.className = ok ? 'ok' : 'bad'; });

const panel = buildPanel(document.getElementById('panel')!, {
  get: () => snap,
  send: (c: Command) => { link.send({ cmd: c }); },
}, { compact: true });

setInterval(() => {
  if (deviceSeen && Date.now() - deviceSeen > 3000) { conn.textContent = 'Gerät nicht erreichbar'; conn.className = 'bad'; }
  else if (deviceSeen) { conn.textContent = 'Gerät verbunden'; conn.className = 'ok'; }
}, 1000);
