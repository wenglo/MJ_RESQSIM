// Drehregler im Instruktor: Griff anfassen darf den Wert nicht verändern (Finger trifft meist etwas unterhalb),
// Ziehen am Griff verschiebt relativ, Tippen auf eine andere Stelle des Rings springt dorthin.
export default async ({ page, sleep }) => {
  let fails = 0;
  const ok = (c, m) => { console.log(c ? 'ok  ' : 'FAIL', m); if (!c) fails++; };
  const ins = await page('/instructor.html?start=frei', { w: 1180, h: 820, touch: true });
  await ins.eval(`localStorage.clear(); location.reload()`); await sleep(2000);
  const hr = () => ins.eval(`return Number(document.querySelector('.tile.hf .dial').getAttribute('aria-valuenow'))`);
  const drafts = () => ins.eval(`return __instr.draft.count()`);
  /** Bildschirmpunkt auf dem Ring für einen Winkel (Grad, 0 = rechts, im Uhrzeigersinn) und Radius im 200er-Raster */
  const ringXY = (sel, deg, r = 83) => ins.eval(`const b = document.querySelector(${JSON.stringify(sel)}).getBoundingClientRect(), k = b.width / 200;
    return [b.left + b.width / 2 + Math.cos(${deg} * Math.PI / 180) * ${r} * k, b.top + b.height / 2 + Math.sin(${deg} * Math.PI / 180) * ${r} * k];`);
  const knobXY = (sel, i = -1) => ins.eval(`const ks = document.querySelectorAll(${JSON.stringify(sel)} + ' .knob'); const b = ks[(ks.length + ${i}) % ks.length].getBoundingClientRect(); return [b.left + b.width / 2, b.top + b.height / 2, b.width];`);
  const touch = async (pts, holdMs = 80) => {
    await ins.s('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x: pts[0][0], y: pts[0][1] }] });
    for (const [x, y] of pts.slice(1)) { await sleep(16); await ins.s('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ x, y }] }); }
    await sleep(holdMs);
    await ins.s('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
    await sleep(150);
  };
  const D = '.tile.hf .dial';
  const rect = (sel) => ins.eval(`const b = document.querySelector(${JSON.stringify(sel)}).getBoundingClientRect(); return [b.left, b.top, b.width].map(Math.round)`);
  // the first touch switches to fullscreen on purpose (fullscreenOnTouch, like Safari on the iPad) and the page lays out once
  // anew: measure the resting position only after that, otherwise the fullscreen change looks like a moving dial
  await touch([await ins.center('.tile.hf .ttl')]); await sleep(400);
  ok(await ins.eval(`return 'fs' in document.body.dataset`), 'erster Tipp: Vollbild');
  const r0 = await rect(D), rb0 = await rect('.tile.bp .dial');
  const v0 = await hr();
  const imgs = () => ins.eval(`return [...document.querySelectorAll('.tile .dial image')].map(i => i.getAttribute('href')).join('|')`);
  const img0 = await imgs();
  const [kx, ky] = await knobXY(D);
  const sw = await ins.eval(`return Number(document.querySelector('${D} .knob').getAttribute('stroke-width'))`);
  ok(sw >= 30, `Griff dick genug: ${sw} (200er-Raster)`);
  // 1) Griff antippen, Finger 12 px unterhalb und 8 px seitlich der Griffmitte
  for (const [dx, dy] of [[0, 12], [8, 10], [-8, 10], [0, -10]]) {
    await touch([[kx + dx, ky + dy]]);
    ok(await hr() === v0 && await drafts() === 0, `Griff antippen (${dx}/${dy} px): HF bleibt ${v0} (jetzt ${await hr()})`);
  }
  // 2) am Griff ziehen: Wert ändert sich um die Fingerbewegung (Ring 270° = Bereich)
  const spec = await ins.eval(`const d = document.querySelector('${D}'); return [Number(d.getAttribute('aria-valuemin')), Number(d.getAttribute('aria-valuemax'))]`);
  const a0 = 135 + 270 * (v0 - spec[0]) / (spec[1] - spec[0]);
  const pts = [];
  for (let a = a0 + 6; a <= a0 + 36; a += 3) pts.push(await ringXY(D, a, 76)); // greift 6° neben der Mitte, etwas innen
  await touch(pts);
  const expect = v0 + (30 / 270) * (spec[1] - spec[0]);
  const v1 = await hr();
  ok(await imgs() === img0, 'Kurvenbilder in den Reglern bleiben beim Verstellen gleich');
  ok(Math.abs(v1 - expect) <= 2, `Ziehen am Griff um 30°: HF ${v0} → ${v1} (erwartet ≈ ${Math.round(expect)}, ohne Sprung um die Greifposition)`);
  // Entwurf offen („Gerät: 72“ erscheint im Kopf): Regler darf dabei nicht verrutschen oder schrumpfen
  const r1 = await rect(D);
  ok(JSON.stringify(r1) === JSON.stringify(r0), `Regler bleibt an seinem Platz: vorher ${r0} · mit Entwurf ${r1}`);
  // 3) Tippen auf eine freie Stelle des Rings springt dorthin
  await touch([await ringXY(D, 135 + 270 * 0.1)]);
  const v2 = await hr();
  const want = spec[0] + 0.1 * (spec[1] - spec[0]);
  ok(Math.abs(v2 - want) <= 2, `Tippen auf den Ring bei 10 %: HF ${v2} (erwartet ≈ ${Math.round(want)})`);
  // 4) Blutdruck: zwei Griffe, Antippen des unteren lässt beide Werte stehen
  const B = '.tile.bp .dial';
  const bp0 = await ins.eval(`return document.querySelector('${B}').getAttribute('aria-valuetext')`);
  const [dx2, dy2] = await knobXY(B, 0);
  await touch([[dx2, dy2 + 10]]);
  ok(await ins.eval(`return document.querySelector('${B}').getAttribute('aria-valuetext')`) === bp0, `Blutdruck: Griff antippen ändert nichts (${bp0})`);
  await ins.eval(`__instr.setDraft('sys', 150)`); await sleep(200);
  const rb1 = await rect('.tile.bp .dial');
  ok(JSON.stringify(rb1) === JSON.stringify(rb0), `Blutdruck-Regler bleibt an seinem Platz: vorher ${rb0} · mit Entwurf ${rb1}`);
  await ins.shot('dial.png');
  console.log(`Dial-E2E: fails ${fails}`);
};
