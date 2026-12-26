// Browser-Testumgebung: Gerät + Instruktor in Headless-Chrome über das DevTools-Protokoll (iPad-Viewport, Touch).
// Aufruf über run.mjs; direkt: BASE=http://localhost:5173 node e2e/harness.mjs e2e/suites/<suite>.mjs
//
// Eine Suite exportiert `default async ({ page, sleep, errors, BASE }) => { … }`.
// Sie gilt als fehlgeschlagen, wenn sie wirft, wenn eine Ausgabezeile „FAIL“ oder „✗“ enthält
// oder wenn in einer Seite eine JS-Ausnahme bzw. console.error auftritt.
import { spawn, execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, isAbsolute, join, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const HERE = dirname(fileURLToPath(import.meta.url));
export const OUT = process.env.E2E_OUT || join(HERE, 'out');

/** Chrome/Chromium/Edge finden: $CHROME, sonst übliche Installationsorte. */
export function findChrome() {
  if (process.env.CHROME) return process.env.CHROME;
  const cands = process.platform === 'win32'
    ? [process.env.PROGRAMFILES, process.env['PROGRAMFILES(X86)'], process.env.LOCALAPPDATA].filter(Boolean).flatMap((d) => [
        join(d, 'Google/Chrome/Application/chrome.exe'), join(d, 'Chromium/Application/chrome.exe'), join(d, 'Microsoft/Edge/Application/msedge.exe')])
    : process.platform === 'darwin'
      ? ['/Applications/Google Chrome.app/Contents/MacOS/Google Chrome', '/Applications/Chromium.app/Contents/MacOS/Chromium']
      : [];
  for (const c of cands) if (existsSync(c)) return c;
  if (process.platform !== 'win32') {
    for (const n of ['google-chrome', 'google-chrome-stable', 'chromium', 'chromium-browser']) {
      try { return execFileSync('which', [n], { encoding: 'utf8' }).trim(); } catch { /* weiter */ }
    }
  }
  throw new Error('Chrome nicht gefunden – Pfad in der Umgebungsvariable CHROME angeben');
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function main() {
  const BASE = process.env.BASE || 'http://localhost:5173';
  const scen = resolve(process.argv[2]);
  mkdirSync(OUT, { recursive: true });

  // Ausgaben mit „FAIL“/„✗“ markieren die Suite als fehlgeschlagen
  let failed = false;
  for (const k of ['log', 'error']) {
    const orig = console[k].bind(console);
    console[k] = (...a) => { if (a.some((x) => typeof x === 'string' && /\bFAIL\b|✗/.test(x))) failed = true; orig(...a); };
  }

  const port = 9333 + Math.floor(Math.random() * 2000);
  const dir = mkdtempSync(join(tmpdir(), 'c3sim-e2e-'));
  const chrome = spawn(findChrome(), ['--headless=new', '--disable-gpu', '--hide-scrollbars', `--remote-debugging-port=${port}`, `--user-data-dir=${dir}`,
    '--disable-background-timer-throttling', '--disable-renderer-backgrounding', '--disable-backgrounding-occluded-windows', '--no-first-run',
    '--no-default-browser-check', ...(process.env.CI ? ['--no-sandbox'] : []),
    // z. B. simulierte Kamera: CHROME_ARGS="--use-fake-device-for-media-stream --use-fake-ui-for-media-stream"
    ...(process.env.CHROME_ARGS ?? '').split(' ').filter(Boolean), 'about:blank'], { stdio: 'ignore' });
  let ver;
  for (let i = 0; i < 75 && !ver; i++) { try { ver = await (await fetch(`http://127.0.0.1:${port}/json/version`)).json(); } catch { await sleep(200); } }
  if (!ver) { chrome.kill(); throw new Error('Chrome startet nicht (DevTools-Port antwortet nicht)'); }
  const ws = new WebSocket(ver.webSocketDebuggerUrl);
  await new Promise((r, j) => { ws.addEventListener('open', r); ws.addEventListener('error', j); });
  let id = 0;
  const pend = new Map();
  const listeners = [];
  ws.addEventListener('message', (e) => {
    const m = JSON.parse(e.data);
    if (m.id && pend.has(m.id)) { const p = pend.get(m.id); pend.delete(m.id); if (m.error) p.rej(new Error(JSON.stringify(m.error))); else p.res(m.result); }
    else for (const l of listeners) l(m);
  });
  const send = (method, params = {}, sessionId) => new Promise((res, rej) => { const i = ++id; pend.set(i, { res, rej }); ws.send(JSON.stringify({ id: i, method, params, sessionId })); });

  // Keine Dateien im Downloads-Ordner: Tests tippen auf „Protokoll (PDF)“, „Exportieren“ usw. – den Inhalt prüfen sie
  // über den Blob, die Datei selbst verwirft der Browser
  await send('Browser.setDownloadBehavior', { behavior: 'deny' });
  const errors = [];
  /** Neue Seite; url relativ zu BASE oder absolut (z. B. file://…). */
  async function page(url, { w = 1180, h = 820, touch = false, dpr = 1 } = {}) {
    const { targetId } = await send('Target.createTarget', { url: 'about:blank' });
    const { sessionId } = await send('Target.attachToTarget', { targetId, flatten: true });
    const s = (m, p) => send(m, p, sessionId);
    await s('Runtime.enable'); await s('Page.enable'); await s('Log.enable');
    listeners.push((m) => {
      if (m.sessionId !== sessionId) return;
      if (m.method === 'Runtime.exceptionThrown') errors.push(`[${url}] ${m.params.exceptionDetails.exception?.description ?? m.params.exceptionDetails.text}`);
      if (m.method === 'Runtime.consoleAPICalled' && m.params.type === 'error') errors.push(`[${url}] console.error ${m.params.args.map((a) => a.value ?? a.description).join(' ')}`);
    });
    await s('Emulation.setDeviceMetricsOverride', { width: w, height: h, deviceScaleFactor: dpr, mobile: touch });
    if (touch) await s('Emulation.setTouchEmulationEnabled', { enabled: true, maxTouchPoints: 5 });
    await s('Emulation.setFocusEmulationEnabled', { enabled: true });
    await s('Page.navigate', { url: /^[a-z]+:/i.test(url) ? url : BASE + url });
    await sleep(1500);
    // Kalter Dev-Server (erste Suite, leerer Vite-Cache): Module werden erst beim Laden übersetzt – bis die Seite
    // fertig ist (Modulskripte ausgeführt, z. B. __sim gesetzt), dauert es länger als die feste Wartezeit.
    for (let i = 0; i < 300; i++) { // up to 60 s: several cold dev servers side by side
      const r = await s('Runtime.evaluate', { expression: 'document.readyState', returnByValue: true });
      if (r.result?.value === 'complete') break;
      await sleep(200);
    }
    // the monitor sets __sim (the instructor __instr) only after a top-level await (fonts): readyState 'complete' may come
    // first, and a suite evaluating at once failed with "__sim is not defined"
    // (also: on a cold dev server about:blank still answers 'complete' while the navigation is pending)
    const ready = `location.href === 'about:blank' ? false : (location.pathname.startsWith('/monitor') || location.pathname === '/') ? typeof __sim !== 'undefined' : location.pathname.startsWith('/instructor') ? typeof __instr !== 'undefined' : true`;
    for (let i = 0; i < 300; i++) { // up to 60 s: several cold dev servers side by side
      const r = await s('Runtime.evaluate', { expression: ready, returnByValue: true });
      if (r.result?.value !== false) break;
      await sleep(200);
    }
    const api = {
      s,
      async eval(expr) {
        const r = await s('Runtime.evaluate', { expression: `(async()=>{ ${expr} })()`, awaitPromise: true, returnByValue: true });
        if (r.exceptionDetails) throw new Error(`eval: ${r.exceptionDetails.exception?.description ?? r.exceptionDetails.text}\n${expr}`);
        return r.result.value;
      },
      /** Bildschirmfoto nach e2e/out (relativer Name) */
      async shot(file, clip) {
        const r = await s('Page.captureScreenshot', { format: 'png', ...(clip ? { clip: { ...clip, scale: 1 } } : {}) });
        writeFileSync(isAbsolute(file) ? file : join(OUT, file), Buffer.from(r.data, 'base64'));
      },
      async resize(nw, nh) { await s('Emulation.setDeviceMetricsOverride', { width: nw, height: nh, deviceScaleFactor: dpr, mobile: touch }); await sleep(300); },
      /** Mittelpunkt eines Elements (CSS-Selektor oder `$`+JS-Ausdruck, der ein Element liefert) */
      async center(sel) {
        const r = await api.eval(`const el = ${sel.startsWith('$') ? sel.slice(1) : `document.querySelector(${JSON.stringify(sel)})`}; if (!el) return null; el.scrollIntoView({block:'nearest'}); const b = el.getBoundingClientRect(); return [b.left + b.width/2, b.top + b.height/2, b.width, b.height];`);
        if (!r) throw new Error(`kein Element: ${sel}`);
        return r;
      },
      async tap(sel, holdMs = 60) {
        const [x, y] = await api.center(sel);
        await api.tapXY(x, y, holdMs);
      },
      async tapXY(x, y, holdMs = 60) {
        if (touch) {
          await s('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x, y }] });
          await sleep(holdMs);
          await s('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
        } else {
          await s('Input.dispatchMouseEvent', { type: 'mousePressed', x, y, button: 'left', clickCount: 1 });
          await sleep(holdMs);
          await s('Input.dispatchMouseEvent', { type: 'mouseReleased', x, y, button: 'left', clickCount: 1 });
        }
        await sleep(80);
      },
      async drag(points, stepMs = 16) {
        await s('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x: points[0][0], y: points[0][1] }] });
        for (const [x, y] of points.slice(1)) { await sleep(stepMs); await s('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ x, y }] }); }
        await s('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
        await sleep(80);
      },
      async type(text) { await s('Input.insertText', { text }); },
      // ───────── instructor app ─────────
      /** click the first visible element whose text starts with `text` (throws when there is none) */
      async press(sel, text = '', wait = 300) {
        const find = `[...document.querySelectorAll(${JSON.stringify(sel)})].find(e => e.offsetParent && !e.disabled && e.textContent.trim().startsWith(${JSON.stringify(text)}))`;
        // slow machine: give the page up to 3 s to draw it
        await api.eval(`let b; for (let i = 0; i < 60 && !(b = ${find}); i++) await new Promise((r) => setTimeout(r, 50)); if (!b) throw new Error('not visible: ' + ${JSON.stringify(`${sel} „${text}“`)}); b.click();`);
        await sleep(wait);
      },
      mode: () => api.eval('return __instr.mode'),
      /** drawer „Mehr“ (or „Einrichten“ before the exercise), then the given entries in it */
      async drawer(...items) {
        await api.closeDrawer();
        await api.press('#head .hd', ['lib', 'prep'].includes(await api.mode()) ? 'Einrichten' : 'Mehr');
        for (const i of items) await api.press('#sheet .key', i);
      },
      async closeDrawer() { await api.eval(`const b = document.querySelector('#sheet:not([hidden]) .shClose'); if (b) b.click();`); await sleep(120); },
      /** free exercise from the list */
      async startFree() { await api.press('.lib .key', 'Ohne Szenario üben', 500); },
      /** list → preparation of the first scenario whose name starts with `name` */
      async prepare(name) { await api.press('.libRow', name); await api.press('.lib .key', 'Vorbereiten', 400); },
      /** list → running scenario; `team`: highest competence (RS, NFS, NKA, NKV) */
      async startCase(name, team = 'RS') { await api.prepare(name); await api.press('.prep .seg button', team, 200); await api.press('#startScenario', '', 1200); },
      /** press „Merken“ and say which drug was given */
      async dose(drug) { await api.press('#markerBtn'); await api.press('.strip .pill', 'Gabe'); await api.press('#sheet .key', drug); },
      /** press „Merken“ and choose a ready-made note */
      async note(text) { await api.press('#markerBtn'); await api.press('.strip .pill', 'Text'); await api.press('#sheet .key', text); },
      /** close the exercise the way the instructor does it, from every page; then a free exercise or the list
       *  („Szenariotraining“). Resets patient, drug effects, scenario, journal and clock: no section leaves state for the next. */
      async finishExercise(start = 'Frei steuern') {
        if (await api.mode() === 'prep') await api.press('#head .hd', 'Zurück');
        if (await api.mode() === 'lib') await api.startFree();
        if (await api.mode() === 'run') await api.drawer('Szenario beenden');
        if (await api.mode() === 'free') await api.drawer('Übung beenden');
        if (await api.mode() === 'check') await api.press('.foot .go', 'Zur Nachbesprechung');
        for (let i = 0; i < 4 && !(await api.eval(`return document.querySelector('.foot .go').textContent.startsWith('Übung abschließen')`)); i++) await api.press('.foot .go', 'Weiter', 150);
        await api.press('.foot .go', 'Übung abschließen');
        await api.press('#modal .mbtn', 'Abschließen', 1300);
        if (await api.mode() !== 'lib') throw new Error('finishExercise: not back at the list');
        if (start === 'Frei steuern') await api.startFree();
      },
    };
    return api;
  }

  let code = 0;
  try {
    const mod = await import(pathToFileURL(scen).href);
    await mod.default({ page, sleep, errors, BASE });
  } catch (e) { console.error('FEHLER', e.message); code = 1; }
  if (errors.length) { console.log('JS-Fehler:\n' + errors.join('\n')); code = 1; }
  if (failed) code = 1;
  try { await send('Browser.close'); } catch { /* schon zu */ }
  chrome.kill();
  await sleep(300);
  try { rmSync(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 }); } catch { /* Windows hält Dateien evtl. noch */ }
  process.exit(code);
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) await main();
