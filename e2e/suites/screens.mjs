// Bildvergleich des Gerätebildschirms: feste Abläufe (__still: eigene Simulation, feste Zeit, feste Uhr) gegen Sollbilder
// in e2e/screens/. Fängt ungewollte Änderungen an Layout, Schrift und Farben ab. Neue oder bewusst geänderte Bilder:
// E2E_UPDATE=1 npm run e2e -- screens (schreibt die Sollbilder neu – danach im Diff ansehen und committen).
// Liegen Original-Screenshots lokal in reference/gan-screenshots/<name>.png (nie committen), wird zusätzlich die
// Abweichung zum Original gemessen und als Differenzbild nach e2e/out/screens/ geschrieben – nur zur Information.
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const HERE = dirname(fileURLToPath(import.meta.url));
// wie harness.mjs (nicht importieren: dessen Top-Level-await wartet auf die Suite)
const OUT = process.env.E2E_OUT || join(HERE, '..', 'out');
const BASELINE = join(HERE, '..', 'screens');
const REFERENCE = join(HERE, '..', '..', 'reference', 'gan-screenshots');
const UPDATE = process.env.E2E_UPDATE === '1';
/** Kanalabweichung, ab der ein Bildpunkt als verschieden gilt, und erlaubter Anteil verschiedener Bildpunkte */
const CHANNEL_TOL = 24;
const MAX_SHARE = 0.002;

// Abläufe: [Zeit ms, Taste oder { js: Funktion(sim) als Quelltext }], Bild bei END ms. Einschalten bei 0, betriebsbereit nach ≈ 6 s.
const END = 12_000;
const on = [[0, 'POWER']];
const pads = (o = {}) => ({ js: `(sim) => sim.device.monitor.setSensors(${JSON.stringify({ pads: 'corpatch', padsContact: true, ...o })}, 7)` });
const unlock = { js: '(sim) => { sim.device.s.unlocked.manDefi = true; }' };
/** Konfigurationsdialog wie über Hauptmenü ► <menu> ► <item> */
const dialog = (menu, item) => ({ js: `(sim) => sim.device.menus.openSubmenu(${JSON.stringify(menu)}, ${JSON.stringify(item)}, 8000)` });
const physio = (p) => ({ js: `(sim) => sim.device.physio.set(${JSON.stringify(p)}, 0.1)` });
/** Taste lange halten (Langdruck-Funktion, GAN S. 37–38: 3 s) */
const hold = (key, at, ms = 3200) => [
  [at, { js: `(sim) => sim.feed({ kind: 'down', control: '${key}', t: ${at}, source: 'test' })` }],
  [at + ms, { js: `(sim) => sim.feed({ kind: 'up', control: '${key}', t: ${at + ms}, source: 'test' })` }],
];
const manual = [...on, [7000, pads()], [7100, unlock], [8000, 'MANUAL']];
const STATES = {
  'monitor-ansicht1': [...on],
  'hauptmenue': [...on, [8000, 'ENC']],
  'aed-pads-lose': [...on, [8000, 'AED']],
  'aed': [...on, [7000, pads()], [8000, 'AED']],
  'aed-kinderpads': [...on, [7000, pads({ padsPed: true })], [8000, 'AED']],
  'manuell': [...on, [7000, pads()], [7100, unlock], [8000, 'MANUAL']],
  'manuell-kinderpads': [...on, [7000, pads({ padsPed: true })], [7100, unlock], [8000, 'MANUAL']],
  'schrittmacher': [...on, [7000, pads()], [8000, 'PACER'], [9000, 'SK4']],
  'nibd': [...on, [8000, 'SK6']],
  'trend': [...on, [8000, 'SK3']],
  'alarm-tachykardie': [...on, [100, { js: "(sim) => sim.device.physio.set({ rhythm: 'ST', hr: 165 }, 0.1)" }]],
  // Ansichten und Listen im Monitorbetrieb
  'invertiert': [...on, ...hold('MONITOR', 7000)],
  'ansichten-liste': [...on, [10500, 'SK2'], [11000, 'SK2']],
  'ansicht2': [...on, [7000, 'SK2'], [7400, 'SK2']],
  'lz-ekg': [...on, [8000, 'SK4']],
  'rekg-start': [...on, [8000, 'SK5']],
  'alarmhistorie': [...on, [100, physio({ rhythm: 'ST', hr: 165 })], [11000, 'ALARM']],
  'alarm-kammerflimmern': [...on, [100, physio({ rhythm: 'VF', pulse: false, rr: 0 })]],
  'einsatz': [...on, ...hold('EINSATZ', 7000)],
  'ereignisse': [...on, ...hold('EVENT', 7000)],
  // Konfigurationsdialoge (Layouts teils ANNAHME: Oximetrie, CO2, Defi, System, Patient)
  'dialog-alarmgrenzen': [...on, [8000, dialog('Alarme', 'Grenzen')]],
  'dialog-ekg': [...on, [8000, dialog('EKG', 'Einstellungen')]],
  'dialog-oximetrie': [...on, [8000, dialog('Oximetrie', 'Einstellungen')]],
  'dialog-co2': [...on, [8000, dialog('CO2', 'Einstellungen')]],
  'dialog-nibd': [...on, [8000, dialog('NIBD', 'Einstellungen')]],
  'dialog-defi': [...on, [8000, dialog('Defi', 'Einstellungen')]],
  'dialog-system': [...on, [8000, dialog('System', 'Einstellungen')]],
  'dialog-patient': [...on, [8000, dialog('Patient', 'Einstellungen')]],
  // Therapie
  'manuell-code': [...on, [7000, pads()], [8000, 'MANUAL']],
  'manuell-sync': [...manual, [9000, 'SK2']],
  'manuell-schockbereit': [...manual, [9000, 'CHARGE']],
  'aed-schock-empfohlen': [...on, [100, physio({ rhythm: 'VF', pulse: false, rr: 0 })], [7000, pads()], [8000, 'AED'], [9000, 'ANALYSE']],
  'schrittmacher-modus': [...on, [7000, pads()], [8000, 'PACER'], [9000, 'SK4'], [10000, 'SK4']],
};
/** Bildzeitpunkt, wo END nicht reicht (Laden, Analyse) */
const ENDS = { 'manuell-schockbereit': 18_000, 'aed-schock-empfohlen': 24_000 };

let fails = 0, passes = 0;
const ok = (c, msg) => { if (c) { passes++; console.log('  ok ', msg); } else { fails++; console.log('  ✗', msg); } };

export default async ({ page }) => {
  const dev = await page('/monitor', { w: 900, h: 700 });
  mkdirSync(join(OUT, 'screens'), { recursive: true });
  mkdirSync(BASELINE, { recursive: true });
  // Vergleich im Browser: beide Bilder auf eine Canvas, Bildpunkte mit Abweichung zählen, Differenzbild (rot) zurück
  const compare = (a, b) => dev.eval(`
    const load = (src) => new Promise((r, j) => { const i = new Image(); i.onload = () => r(i); i.onerror = j; i.src = src; });
    const [A, B] = await Promise.all([load(${JSON.stringify(a)}), load(${JSON.stringify(b)})]);
    const W = 640, H = 480, px = (img) => { const c = document.createElement('canvas'); c.width = W; c.height = H; const g = c.getContext('2d'); g.drawImage(img, 0, 0, W, H); return g.getImageData(0, 0, W, H); };
    const pa = px(A), pb = px(B), out = new ImageData(W, H);
    let diff = 0;
    for (let i = 0; i < pa.data.length; i += 4) {
      const d = Math.max(Math.abs(pa.data[i] - pb.data[i]), Math.abs(pa.data[i + 1] - pb.data[i + 1]), Math.abs(pa.data[i + 2] - pb.data[i + 2]));
      const hit = d > ${CHANNEL_TOL};
      if (hit) diff++;
      out.data[i] = hit ? 255 : pa.data[i] / 3; out.data[i + 1] = hit ? 0 : pa.data[i + 1] / 3; out.data[i + 2] = hit ? 0 : pa.data[i + 2] / 3; out.data[i + 3] = 255;
    }
    const c = document.createElement('canvas'); c.width = W; c.height = H; c.getContext('2d').putImageData(out, 0, 0);
    return { share: diff / (W * H), img: c.toDataURL('image/png'), size: [A.naturalWidth, A.naturalHeight, B.naturalWidth, B.naturalHeight] };`);
  const png = (url) => Buffer.from(url.split(',')[1], 'base64');
  const asUrl = (file) => `data:image/png;base64,${readFileSync(file).toString('base64')}`;

  for (const [name, steps] of Object.entries(STATES)) {
    const code = steps.map(([t, w]) => `[${t}, ${typeof w === 'string' ? JSON.stringify(w) : w.js}]`).join(',');
    const end = ENDS[name] ?? END;
    const url = await dev.eval(`return __still([${code}], ${end})`);
    const again = await dev.eval(`return __still([${code}], ${end})`);
    if (url !== again) { const r = await compare(url, again); ok(r.share === 0, `${name}: zweimal gleich gezeichnet (Abweichung ${(r.share * 100).toFixed(3)} %)`); }
    writeFileSync(join(OUT, 'screens', `${name}.png`), png(url));
    const base = join(BASELINE, `${name}.png`);
    if (UPDATE || !existsSync(base)) {
      writeFileSync(base, png(url));
      console.log(`  neu  ${name}: Sollbild geschrieben (e2e/screens/${name}.png)`);
    } else {
      const r = await compare(url, asUrl(base));
      if (r.share > MAX_SHARE) writeFileSync(join(OUT, 'screens', `${name}.diff.png`), png(r.img));
      ok(r.share <= MAX_SHARE, `${name}: Abweichung zum Sollbild ${(r.share * 100).toFixed(3)} % (höchstens ${MAX_SHARE * 100} %)${r.share > MAX_SHARE ? ` – Differenzbild e2e/out/screens/${name}.diff.png` : ''}`);
    }
    const ref = join(REFERENCE, `${name}.png`);
    if (existsSync(ref)) {
      const r = await compare(url, asUrl(ref));
      writeFileSync(join(OUT, 'screens', `${name}.original.diff.png`), png(r.img));
      console.log(`  info ${name}: Abweichung zum Original-Screenshot ${(r.share * 100).toFixed(1)} % (Differenzbild e2e/out/screens/${name}.original.diff.png)`);
    }
  }
  if (!existsSync(REFERENCE)) console.log('  info Original-Screenshots nicht gefunden (reference/gan-screenshots/<name>.png) – nur Vergleich mit den Sollbildern');
  console.log(`${passes} bestanden, ${fails} fehlgeschlagen`);
};
