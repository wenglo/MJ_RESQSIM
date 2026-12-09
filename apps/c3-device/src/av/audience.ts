/**
 * Publikumsansicht (Beamer/TV, auch über den Tunnel): zeigt die Bühne so, wie der Debriefer sie einstellt.
 * Keine Bedienelemente; ein Klick gibt den Ton frei, Doppelklick schaltet Vollbild.
 */
import './av.css';
import { connect, Snapshot } from '../control';
import { connectHub, getInfo } from './hub';
import { Stage } from './stage';

const app = document.getElementById('app')!;
const soundBtn = document.getElementById('sound')!;
const conn = document.getElementById('conn')!;

async function main() {
  const info = await getInfo().catch(() => null);
  const stage = new Stage(app, { remote: info?.remote ?? false });
  if (info) stage.update(info);

  const recEl = document.getElementById('rec')!;
  connectHub((h) => { stage.update(h); recEl.hidden = !h.recording?.active; }, (ok) => {
    conn.innerHTML = ok ? '<i class="dot ok"></i> live' : '<i class="dot bad"></i> getrennt';
  });
  connect('viewer', (m) => {
    const msg = m as { snapshot?: Snapshot };
    if (msg.snapshot) stage.showSnapshot(msg.snapshot);
  });

  soundBtn.addEventListener('click', () => { stage.enableSound(true); soundBtn.hidden = true; });
  document.addEventListener('dblclick', () => {
    if (document.fullscreenElement) void document.exitFullscreen();
    else void document.documentElement.requestFullscreen?.().catch(() => {});
  });
  // Mauszeiger nach 3 s ausblenden (Beamer)
  let idle: ReturnType<typeof setTimeout>;
  const wake = () => { document.body.classList.remove('idle'); clearTimeout(idle); idle = setTimeout(() => document.body.classList.add('idle'), 3000); };
  document.addEventListener('mousemove', wake);
  wake();
}
void main();
