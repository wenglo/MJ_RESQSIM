// Values of the patient on the page: −/+ change by one step per tap, held they repeat, drafts stay marked until they are sent,
// and nothing on the page moves or changes its size while values change
export default async ({ page, sleep }) => {
  let fails = 0;
  const ok = (c, m) => { console.log(c ? 'ok  ' : 'FAIL', m); if (!c) fails++; };
  const ins = await page('/instructor.html?start=frei', { w: 1180, h: 820, touch: true });
  await ins.eval(`localStorage.clear(); location.reload()`); await sleep(2000);
  const val = (k) => ins.eval(`return document.querySelector('.v[data-key=${k}] b').textContent`);
  const pend = (k) => ins.eval(`return document.querySelector('.v[data-key=${k}]').classList.contains('pend')`);
  const step = (k, up) => `.v[data-key=${k}] button:nth-of-type(${up ? 2 : 1})`;
  const rects = () => ins.eval(`return JSON.stringify([...document.querySelectorAll('.v, .v button, .v b, .freeWork > *, .foot > *, .side > *')].map(e => { const r = e.getBoundingClientRect(); return [r.left, r.top, r.width, r.height].map(Math.round); }))`);
  // the first touch switches to fullscreen on purpose: measure the resting position only after that
  await ins.tap('.say h2'); await sleep(500);
  ok(await ins.eval(`return 'fs' in document.body.dataset`), 'erster Tipp: Vollbild');
  const r0 = await rects();
  ok(await val('hr') === '72' && !(await pend('hr')), 'Ausgangswert HF 72, nichts vorgemerkt');
  await ins.tap(step('hr', true)); await ins.tap(step('hr', true));
  ok(await val('hr') === '82' && await pend('hr'), `zweimal + : HF ${await val('hr')}, vorgemerkt`);
  await ins.tap(step('hr', false));
  ok(await val('hr') === '77', `einmal − : HF ${await val('hr')}`);
  await ins.tap(step('hr', false));
  ok(await val('hr') === '72' && !(await pend('hr')), 'zurück auf dem Gerätewert: nicht mehr vorgemerkt');
  await ins.tap(step('sys', true), 1300);
  const held = Number(await val('sys'));
  ok(held >= 150 && await val('dia') !== '–', `+ gehalten: Wert läuft weiter (RR ${held})`);
  await sleep(400);
  ok(Number(await val('sys')) === held, 'nach dem Loslassen steht er');
  await ins.tap(step('spo2', true), 1500);
  ok(await val('spo2') === '100', 'endet am größten möglichen Wert (SpO₂ 100)');
  ok(await rects() === r0, 'nichts verschiebt sich, während Werte sich ändern');
  // a rhythm without a pulse: pressure and SpO₂ cannot be chosen
  await ins.eval(`__instr.loadPreset('Asystolie')`); await sleep(300);
  ok(await val('hr') === '–' && await ins.eval(`return document.querySelector('${step('spo2', true)}').disabled`), 'Asystolie: HF und SpO₂ ohne Wert, Tasten gesperrt');
  ok(await rects() === r0, 'auch dabei bleibt alles an seinem Platz');
  await ins.eval(`document.querySelector('.go.discard').click()`); await sleep(200);
  ok(await val('hr') === '72' && await val('sys') === '128' && await ins.eval(`return __instr.draft.count()`) === 0, 'Verwerfen: alles wie am Gerät');
  await ins.shot('values.png');
  // rarely changed: not on the page, but in the drawer
  const shown = await ins.eval(`return document.querySelector('.freeWork').textContent`);
  ok(!/Temperatur|Perfusion|Obstruktion/.test(shown), 'Temperatur, Perfusion und Obstruktion nicht auf der Seite');
  await ins.press('.freeWork .key', 'Selten gebraucht'); await sleep(300);
  await ins.press('#sheet .it', 'Temperatur, Atemweg, Perfusion'); await sleep(300);
  const t0 = await val('temp1');
  await ins.tap(step('temp1', true));
  ok(/^\d\d,\d$/.test(t0) && await val('temp1') !== t0 && await pend('temp1'), `Temperatur unter „Selten gebraucht“, mit einer Kommastelle, vorgemerkt (${t0} → ${await val('temp1')})`);
  ok(await ins.eval(`const t = document.querySelector('#sheet').textContent; return t.includes('Perfusionsindex') && t.includes('Atemwegsobstruktion')`), 'daneben Obstruktion und Perfusion');
  await ins.shot('values_rare.png');
  if (fails) throw new Error(fails + ' failed');
};
