// Browser check of the built page (dist/explainer/index.html) with real mouse clicks and running sound.
//   npm run check:explainer            all parts, three browsers side by side
//   node tools/check.mjs monitor core  only these parts
// Uses the graphics card (the software renderer of the e2e harness is too slow for this scene). CHROME = path to the browser.
import { spawn } from 'node:child_process';
import { existsSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { findChrome } from '../../../e2e/harness.mjs';

const APP = join(import.meta.dirname, '..'), PAGE = join(APP, '../../dist/explainer/index.html');
const SCRIPT = JSON.parse(readFileSync(join(APP, 'src/script.json'), 'utf8'));
const SPOTS = JSON.parse(readFileSync(join(APP, 'src/instructor/spots.json'), 'utf8'));
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
if (!existsSync(PAGE)) { console.error('Erst bauen: npm run build:explainer'); process.exit(2); }

const args = process.argv.slice(2), ids = args.filter((a) => !a.startsWith('--')), SMOOTH = args.includes('--smooth'), DEVICE = args.find((a) => a.startsWith('--device='))?.slice(9);
/** touch screens: width, height, pixels per unit */
const DEVICES = { 'phone upright': [390, 760, 3], 'phone on its side': [800, 350, 3], 'tablet upright': [820, 1106, 2], 'tablet on its side': [1180, 746, 2] };
if (!args.includes('--one')) {
  const all = ids.length ? ids : SCRIPT.map((s) => s.id), groups = [0, 1, 2].map((k) => all.filter((_, i) => i % 3 === k)).filter((g) => g.length);
  const run = (more) => new Promise((r) => spawn(process.execPath, [fileURLToPath(import.meta.url), '--one', ...more], { stdio: 'inherit' }).on('exit', r));
  // time is measured alone: three browsers on one graphics card slow each other down
  const codes = [await run(['--smooth']), ...await Promise.all(groups.map(run))], names = Object.keys(DEVICES);
  for (let i = 0; i < names.length; i += 2) codes.push(...await Promise.all(names.slice(i, i + 2).map((d) => run([`--device=${d}`]))));
  const bad = codes.some((c) => c !== 0);
  console.log(bad ? '✗ Erklärseite: Fehler' : `✓ Erklärseite: ${all.length} Teile geprüft`); process.exit(bad ? 1 : 0);
}

const dir = mkdtempSync(join(tmpdir(), 'explainer-')); // the browser picks a free port itself and writes it down there: a guessed one may be taken
const chrome = spawn(findChrome(), ['--headless=new', '--enable-gpu', '--ignore-gpu-blocklist', '--mute-audio', '--autoplay-policy=user-gesture-required', '--no-first-run', '--remote-debugging-port=0', `--user-data-dir=${dir}`, 'about:blank'], { stdio: 'ignore' });
let version; for (let i = 0; i < 150 && !version; i++) { try { version = await (await fetch(`http://127.0.0.1:${readFileSync(join(dir, 'DevToolsActivePort'), 'utf8').split('\n')[0]}/json/version`)).json(); } catch { await sleep(200); } }
if (!version) { console.error('✗ browser did not start'); chrome.kill(); process.exit(1); }
const ws = new WebSocket(version.webSocketDebuggerUrl); await new Promise((r) => ws.addEventListener('open', r));
let seq = 0, failed = 0; const pend = new Map(), errors = [];
ws.addEventListener('message', (e) => {
  const m = JSON.parse(e.data);
  if (m.id) { pend.get(m.id)?.(m); pend.delete(m.id); return; }
  if (m.method === 'Runtime.exceptionThrown') errors.push(m.params.exceptionDetails.exception?.description ?? m.params.exceptionDetails.text);
  if (m.method === 'Runtime.consoleAPICalled' && m.params.type === 'error') errors.push(m.params.args.map((a) => a.value ?? a.description).join(' '));
  if (m.method === 'Network.requestWillBeSent' && !/^(data|file|blob|about):/.test(m.params.request.url)) errors.push(`network request: ${m.params.request.url}`);
});
const send = (method, params = {}, sessionId) => new Promise((res, rej) => { const id = ++seq; pend.set(id, (m) => (m.error ? rej(new Error(m.error.message)) : res(m.result))); ws.send(JSON.stringify({ id, method, params, sessionId })); });
const { targetId } = await send('Target.createTarget', { url: 'about:blank' }), { sessionId } = await send('Target.attachToTarget', { targetId, flatten: true });
const s = (m, p) => send(m, p, sessionId);
const ev = async (x) => { const r = await s('Runtime.evaluate', { expression: `(async()=>{const X=__explainer;${x}})()`, awaitPromise: true, returnByValue: true }); if (r.exceptionDetails) throw new Error(r.exceptionDetails.exception?.description); return r.result.value; };
const until = async (x, ms = 6000) => { const t = Date.now(); while (Date.now() - t < ms) { if (await ev(`return ${x}`)) return true; await sleep(60); } return false; };
/** back at the start view: waits until the camera really stands still, a thin edge would slip away under the pointer otherwise */
const settled = async () => { ok(await ev(`const p=()=>[...X.camera.position.toArray(),...X.orbit.target.toArray()], t=performance.now(); let a=p(), calm=0; while (performance.now()-t<6000) { await new Promise(r=>setTimeout(r,60)); const b=p(); calm=Math.hypot(...a.map((v,i)=>v-b[i]))<0.004 && Object.values(X.home()).every(v=>v===1) ? calm+1 : 0; a=b; if (calm>3) return true; } return false`), 'camera comes to rest'); };
const mouse = (type, x, y, o = {}) => s('Input.dispatchMouseEvent', { type, x, y, button: 'left', clickCount: 1, ...o });
const click = async (x, y) => { await mouse('mouseMoved', x, y, { button: 'none' }); await mouse('mousePressed', x, y); await mouse('mouseReleased', x, y); };
const clickEl = async (q) => { const p = await ev(`const b=document.querySelector(${JSON.stringify(q)}).getBoundingClientRect();const x=b.x+b.width/2,y=b.y+b.height/2;return document.elementFromPoint(x,y)?.closest(${JSON.stringify(q)})?[x,y]:null`); if (!p) { ok(false, `${q} is covered`); return; } await click(...p); };
const ok = (v, what) => { if (!v) { failed++; console.log(`✗ ${what}`); } };

await s('Runtime.enable'); await s('Page.enable'); await s('Network.enable');
const [W, H, dpr] = DEVICES[DEVICE] ?? [1440, 860, 1];
await s('Emulation.setDeviceMetricsOverride', { width: W, height: H, deviceScaleFactor: dpr, mobile: !!DEVICE }); if (DEVICE) await s('Emulation.setTouchEmulationEnabled', { enabled: true, maxTouchPoints: 5 });
await s('Page.navigate', { url: pathToFileURL(PAGE).href });
for (let i = 0; i < 150; i++) { if (await ev(`return document.body.classList.contains('ready')`).catch(() => false)) break; await sleep(200); }

const end = async () => {
  for (const e of errors) ok(false, e.slice(0, 400));
  try { await send('Browser.close'); } catch { /* closed */ }
  chrome.kill(); await sleep(300); try { rmSync(dir, { recursive: true, force: true }); } catch { /* Windows may still hold files */ }
  process.exit(failed ? 1 : 0);
};
if (SMOOTH) {
  await sleep(4000);
  // the first part ever opened: the picture must not stand still (it did for about a second, because the shaders for fading were missing)
  const stall = await ev(`let last=performance.now(), max=0, on=true; const f=()=>{const n=performance.now(); max=Math.max(max,n-last); last=n; if (on) requestAnimationFrame(f);}; requestAnimationFrame(f); X.focus("router"); await new Promise(r=>setTimeout(r,1500)); on=false; return Math.round(max)`);
  ok(stall < 600, `first part opens without a stall (${stall} ms)`);
  if (!failed) console.log(`✓ smooth (longest picture ${stall} ms)`); await end();
}
if (DEVICE) { // nothing covers anything else, on phones and tablets
  const say = (v, what) => ok(v, `${DEVICE}: ${what}`), grid = Math.round(Math.sqrt(W * H) / 40); // as many points on every screen
  say(await ev('return X.light'), 'runs in the light mode');
  /** buttons in the picture that do not get the tap in their middle */
  const covered = (q) => ev(`return [...document.querySelectorAll(${JSON.stringify(q)})].filter((b)=>{const r=b.getBoundingClientRect(), x=r.x+r.width/2, y=r.y+r.height/2, row=b.parentElement.getBoundingClientRect(); return b.closest('#parts') && (x<row.left||x>row.right) ? false : document.elementFromPoint(x,y)?.closest('button')!==b;}).map((b)=>b.textContent.trim())`);
  /** points of a part, how many of them lie under the text, and points of the speaker under the list */
  const hidden = (id, by) => ev(`const box=(q)=>document.querySelector(q).getBoundingClientRect(), text=box('#panel'), list=box('#parts'), under=(r,x,y)=>x>r.left&&x<r.right&&y>r.top&&y<r.bottom, n=[0,0,0]; for (let y=2;y<${H};y+=${grid}) for (let x=2;x<${W};x+=${grid}) { const hit=X.pick(x,y); if (hit==='${id}') { n[0]++; if (under(text,x,y)) n[1]++; } else if (hit==='${by}' && under(list,x,y)) n[2]++; } return n`);
  await ev('X.state.intro=false; document.querySelector("#apart").click()'); say(await until('X.state.explode > 0.99', 12000), 'comes apart'); await sleep(2500);
  say((await covered('#parts button, #together, #apart')).length === 0, `buttons free (${await covered('#parts button, #together, #apart')})`);
  const seen = await ev(`const n={}; for (let y=4;y<${H};y+=${grid * 0.7}) for (let x=4;x<${W};x+=${grid * 0.7}) if (document.elementFromPoint(x,y)?.id==='stage') { const id=X.pick(x,y); if (id) n[id]=(n[id]??0)+1; } return n`);
  for (const id of [...SCRIPT.map((p) => p.id), 'jakob', 'markus']) say(seen[id] >= 3, `${id} can be tapped (${seen[id] ?? 0})`);
  for (const { id, by } of SCRIPT) {
    await ev(`X.focus('${id}')`); say(await until(`X.crew()['${by}'] > 0.99`), `${id}: ${by} is there`); await sleep(1700);
    const [all, hid, list] = await hidden(id, by), names = await covered('#parts button, #controls button, #back');
    say(all >= 5 && (hid <= all * 0.04 || id === 'camera'), // its mast goes on downwards behind the text
      `${id}: clear of the text (${hid} of ${all})`); if (H > 500 && W >= 900) say(list === 0, `${by} stands clear of the list at ${id} (${list})`);
    say(names.length === 0, `${id}: buttons free (${names})`);
  }
  // the words stay inside their buttons, whichever word is shown; also in small windows
  if (DEVICE === 'phone upright') for (const [w, h] of [[320, 568], [360, 740], [390, 760], [568, 320], [667, 375], [900, 560], [1024, 768], [1100, 800], [1180, 746], [1280, 720], [1440, 860]]) {
    await s('Emulation.setDeviceMetricsOverride', { width: w, height: h, deviceScaleFactor: 1, mobile: false }); await sleep(250);
    const out = await ev(`const words={play:['Pause','Weiter'],replay:['Von vorn'],mute:['Stumm','Ton an']}, bad=[]; for (const b of document.querySelectorAll('#controls button')) { const t=b.querySelector('span'), keep=t.textContent; for (const word of words[b.id]) { t.textContent=word; const g=document.createRange(); g.selectNodeContents(t); const r=g.getBoundingClientRect(), o=b.getBoundingClientRect(); if (r.left<o.left+3||r.right>o.right-3) bad.push(word); } t.textContent=keep; } return bad`);
    ok(out.length === 0, `${w}x${h}: words inside their buttons (${out})`);
  }
  if (!failed) console.log(`✓ ${DEVICE}`); await end();
}
ok(await ev('return X.state.explode < 0.05'), 'starts assembled');
ok(await until('X.state.explode > 0.98', 12000), 'comes apart by itself');
// slider: both ways, with the mouse
const [sx, sy, sw] = await ev(`const b=document.querySelector('#explode').getBoundingClientRect();return [b.x,b.y+b.height/2,b.width]`);
await mouse('mousePressed', sx + sw - 13, sy); await mouse('mouseMoved', sx + sw / 2, sy, { buttons: 1 }); ok(await until('Math.abs(X.state.explode - 0.5) < 0.05'), 'slider to the middle');
await mouse('mouseMoved', sx + 2, sy, { buttons: 1 }); await mouse('mouseReleased', sx + 2, sy); ok(await until('X.state.explode < 0.01'), 'slider puts it together');
await clickEl('#apart'); ok(await until('X.state.explode > 0.99'), 'button takes it apart');
// free rotation and zoom, on the empty floor
const cam = () => ev('const p=X.camera.position,t=X.orbit.target;return [Math.atan2(p.x-t.x,p.z-t.z),p.distanceTo(t)]');
await sleep(1200); const c0 = await cam();
await mouse('mousePressed', 330, 640); for (let i = 1; i <= 8; i++) await mouse('mouseMoved', 330 + i * 20, 640, { buttons: 1 }); await mouse('mouseReleased', 490, 640); await sleep(500);
const c1 = await cam(); ok(Math.abs(c1[0] - c0[0]) > 0.1, 'drag rotates'); ok(await ev('return X.state.focus===null'), 'dragging does not open a part');
await s('Input.dispatchMouseEvent', { type: 'mouseWheel', x: 330, y: 640, deltaX: 0, deltaY: -400 }); await sleep(600); ok((await cam())[1] < c1[1] - 1, 'wheel zooms');
await ev('X.focus("router")'); await sleep(1200); await ev('X.back()'); await settled(); // back to the start view
// Jakob and Markus: a click on the figure or its label goes close, the same again, Escape or the slider leads back; a part in focus stands alone
const CREW = await ev('return X.people'), near = () => ev('return X.camera.position.distanceTo(X.orbit.target)'); ok(CREW.join() === 'jakob,markus', 'both figures are there');
for (const id of ids.includes(SCRIPT[0].id) || ids.length < 3 ? CREW : []) {
  const spot = await ev(`const hit=[]; for (let y=20;y<750;y+=10) for (let x=200;x<1430;x+=10) if (document.elementFromPoint(x,y)?.id==='stage' && X.pick(x,y)==='${id}') hit.push([x,y]); return hit.length > 30 ? hit[hit.length>>1] : null`);
  ok(spot, `${id}: visible and clickable in 3D`); if (!spot) continue;
  const wide = await near(); await click(...spot); ok(await until(`X.state.who==='${id}' && X.state.focus===null`, 1500), `${id}: click goes close`); await sleep(1600); ok(await near() < wide * 0.6, `${id}: camera is close`);
  await s('Input.dispatchKeyEvent', { type: 'keyDown', key: 'Escape' }); ok(await until('X.state.who===null', 1500), `${id}: Escape leads back`); await sleep(1800);
  await clickEl(`[data-mark=${id}] span`); ok(await until(`X.state.who==='${id}'`, 1500), `${id}: label goes close`); await clickEl('#apart'); ok(await until('X.state.who===null', 1500), `${id}: button leads back`); await sleep(1800);
}

for (const id of ids) {
  const { text, scene, by } = SCRIPT.find((p) => p.id === id), t0 = failed;
  // 1. click on the 3D object itself: look for a free spot that belongs to the part
  //    (first and last hit are thin edges: they must not slip away when the pointer arrives;
  //    the cube of the core turns, so its edges move on by themselves: keep a margin there)
  const spots = await ev(`const hit=[], m=${id === 'core' ? 16 : 0}; for (let y=20;y<840;y+=12) for (let x=200;x<1430;x+=12) if (document.elementFromPoint(x,y)?.id==='stage' && [[0,0],[-m,0],[m,0],[0,-m],[0,m]].every(([a,b])=>X.pick(x+a,y+b)==='${id}')) hit.push([x,y]); return hit.length ? [hit[0], hit.at(-1), hit[hit.length>>1]] : []`);
  ok(spots.length, `${id}: visible and clickable in 3D`);
  for (const [i, spot] of spots.entries()) {
    await mouse('mouseMoved', ...spot, { button: 'none' }); await sleep(150);
    await click(...spot); ok(await until(`X.state.focus==='${id}'`, 1500), `${id}: click on the object at ${spot} opens it (now there: ${await ev(`return X.pick(${spot})`)}, open: ${await ev('return X.state.focus')})`);
    if (i < spots.length - 1) { await ev('X.back()'); await settled(); }
  }
  if (await ev(`return X.state.focus!=='${id}'`)) { await clickEl(`[data-part=${id}]`); await sleep(300); }
  ok(await until('X.nar.playing && X.nar.time > 0.1'), `${id}: voice starts by itself`);
  ok(await until(`Object.entries(X.alpha()).every(([k,a])=>k==='${id}'?a>0.99:a===0) && X.crew()['${by}'] > 0.99 && Object.values(X.crew()).filter(a=>a>0).length === 1 && Object.values(X.home()).every(a=>a===0)`), `${id}: isolated, only ${by} beside it`);
  ok((await ev(`return document.querySelector('#by').textContent`)).toLowerCase() === `${by} erklärt`, `${id}: says who is speaking`);
  // the speaker: inside the picture, left of the text, clear of the list; the mouth moves with the voice and rests in a pause
  const face = `const f=X.figures.find(q=>q.id==='${by}'); f.root.updateMatrixWorld(); const at=(x,y)=>{const v=X.camera.position.clone().set(x,y,0).applyMatrix4(f.root.matrixWorld).project(X.camera); return [(v.x+1)/2*innerWidth,(1-v.y)/2*innerHeight];};`;
  const [[hx, hy], [lx], [rx]] = await ev(`${face} return [at(0,7.4),at(-1.1,5.6),at(1.1,5.6)]`), panel = await ev(`return document.querySelector('#panel').getBoundingClientRect().left`);
  ok(hy > 60 && hy < 260 && lx > 175 && rx < panel && hx > 200, `${id}: ${by} stands beside the part (${[hx, hy, lx, rx].map(Math.round)})`);
  const lips = `const f=X.figures.find(q=>q.id==='${by}').face, n=[]; for (let i=0;i<14;i++) { n.push(f.open+f.round+f.wide); await new Promise(r=>setTimeout(r,60)); } return Math.max(...n)-Math.min(...n)`;
  const talk = await ev(`X.nar.seek(X.track('${id}').sentences[0].start + 0.1); X.nar.play(); await new Promise(r=>setTimeout(r,250)); ${lips}`); ok(talk > 0.12, `${id}: mouth of ${by} moves (${talk.toFixed(2)})`);
  ok(await ev(`return [...document.querySelectorAll('#script p')].map(p=>p.textContent.trim()).join('|')`) === text.join('|'), `${id}: text on screen = script`);
  ok(await ev(`return Math.abs(X.nar.audio.duration - X.track('${id}').duration) < 0.15`), `${id}: sound file fits the timing`);
  // 2. every sentence: line and word highlighted = what is being said, animation at the same sentence
  for (let i = 0; i < text.length; i++) {
    const r = await ev(`const tr=X.track('${id}').sentences, w=tr[${i}].words, k=w.length>>1; X.nar.seek(w[k][1]+0.01); X.nar.play(); await new Promise(r=>setTimeout(r,170));
      const now=X.nar.time, line=[...document.querySelectorAll('#script p')].findIndex(p=>p.classList.contains('on')), word=document.querySelector('#script .now')?.textContent;
      const near=tr.flatMap(q=>q.words).filter(q=>q[1]<=now+0.02 && q[2]>=now-0.12).map(q=>q[0]); return {line, stage:X.nar.stage.stage, word, near}`);
    ok(r.line === i && r.stage === scene[i] && r.near.includes(r.word), `${id}: sentence ${i + 1} in step (${JSON.stringify(r)})`);
  }
  // the small monitor on the tablet and on the screen for the audience keeps running (it stood still while the real one was hidden)
  const mirror = { instructor: SPOTS.mirror, audience: [0.012, 0.012, 0.48, 0.48] }[id];
  for (let i = 0; mirror && i < text.length; i++) {
    if (id === 'audience' ? i >= scene.indexOf(4) : !text[i].includes('Monitorbild')) continue; // audience, last sentence: replay of a camera; tablet: only while the drawer with the monitor is open
    const changed = await ev(`const c=X.display('${id}'), g=c.getContext('2d'), [x,y,w,h]=${JSON.stringify(mirror)}, shot=()=>g.getImageData(x*c.width,(y+0.03)*c.height,w*c.width,h*0.5*c.height).data;
      X.nar.seek(X.track('${id}').sentences[${i}].words.at(${id === 'audience' ? -1 : 0})[1]); X.nar.play(); await new Promise(r=>setTimeout(r,400)); const a=shot(); await new Promise(r=>setTimeout(r,400)); const b=shot();
      let n=0; for (let k=0;k<a.length;k+=4) if (Math.abs(a[k]-b[k])>40) n++; return n`);
    ok(changed > 60, `${id}: small monitor runs in sentence ${i + 1} (${changed} pixels changed)`);
  }
  // 3. controls
  await clickEl('#play'); ok(await until('!X.nar.playing', 1000), `${id}: pause`); const at = await ev('return X.nar.time'); await sleep(250); ok(await ev('return X.nar.time') === at, `${id}: pause holds`);
  await sleep(700); const still = await ev(lips); ok(still < 0.02, `${id}: mouth of ${by} rests in the pause (${still.toFixed(3)})`);
  await clickEl('#play'); ok(await until(`X.nar.playing && X.nar.time > ${at}`, 2000), `${id}: goes on`);
  await clickEl('#replay'); ok(await ev('return X.nar.time < 1.2'), `${id}: replay`);
  await clickEl('#mute'); ok(await ev('return X.nar.audio.muted && X.nar.playing'), `${id}: mute`); await clickEl('#mute'); ok(await ev('return !X.nar.audio.muted'), `${id}: sound on`);
  await ev('X.nar.seek(X.nar.duration - 0.25)'); ok(await until('X.nar.ended', 3000), `${id}: ends`); await sleep(100); ok(await ev(`return document.querySelectorAll('#script .said').length === document.querySelectorAll('#script span').length`), `${id}: text complete at the end`);
  await clickEl('#play'); ok(await until('X.nar.playing && X.nar.time < 1.5', 2000), `${id}: plays again after the end`);
  await clickEl('#back'); ok(await until(`X.state.focus===null && !X.nar.playing && Object.values(X.alpha()).every(a=>a===1) && Object.values(X.home()).every(a=>a===1)`), `${id}: back`);
  // 4. the other two ways in: label and list
  await settled(); await clickEl(`[data-mark=${id}] span`); ok(await until(`X.state.focus==='${id}'`, 1500), `${id}: label opens it`);
  await s('Input.dispatchKeyEvent', { type: 'keyDown', key: 'Escape' }); ok(await until('X.state.focus===null', 1500), `${id}: Escape`);
  await sleep(450); await clickEl(`[data-part=${id}]`); ok(await until(`X.state.focus==='${id}'`, 1500), `${id}: list opens it`); await sleep(450); await clickEl('#back'); await settled();
  if (failed === t0) console.log(`✓ ${id}`);
}
await end();
