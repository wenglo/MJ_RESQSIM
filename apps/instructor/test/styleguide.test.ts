import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

// docs/UI_INSTRUKTOR.md is the binding reference for the look of the instructor: colours and scales must match the code
const read = (f: string) => readFileSync(new URL(f, import.meta.url), 'utf8').replace(/\r\n/g, '\n');
const html = read('../index.html');
const doc = read('../../../docs/UI_INSTRUKTOR.md');
const css = html.slice(html.indexOf('<style>') + 7, html.indexOf('</style>')).replace(/\/\*[\s\S]*?\*\//g, '');
const darkAt = css.indexOf(':root[data-theme=dark] {');
const darkEnd = css.indexOf('}', darkAt);
const SIZES = ['stripH', 'dial', 'botH', 'arrow']; // no colours
const vars = (t: string) => Object.fromEntries([...t.matchAll(/--(\w+):\s*((?:url\("[^"]*"\)|[^;])+);/g)].map((m) => [m[1], m[2].trim()]).filter(([k]) => !SIZES.includes(k)));
const light = vars(css.slice(0, darkAt)), dark = vars(css.slice(darkAt, darkEnd));
const rules = [...css.slice(darkEnd + 1).matchAll(/([^{}]+)\{([^{}]*)\}/g)].map((m) => [m[1].trim().replace(/\s+/g, ' '), m[2]] as const);
/** values of a property outside a list of allowed ones, with their selector */
const odd = (prop: string, allowed: RegExp) => rules.flatMap(([sel, body]) => [...body.matchAll(new RegExp(`(?:^|[;\\s])${prop}:\\s*([^;]+)`, 'g'))].map((m) => m[1].replace('!important', '').trim()).filter((v) => !allowed.test(v)).map((v) => `${sel}: ${v}`));

describe('Aussehen laut docs/UI_INSTRUKTOR.md', () => {
  it('Farbtabellen stimmen mit dem Code überein (hell und dunkel)', () => {
    const both = Object.fromEntries([...doc.matchAll(/^\| `--(\w+)` \| `([^`]+)` \| `([^`]+)` \|/gm)].map((m) => [m[1], [m[2], m[3]]]));
    const fixed = Object.fromEntries([...doc.matchAll(/^\| `--(\w+)` \| `([^`]+)` \| (?!`)/gm)].map((m) => [m[1], m[2]]));
    expect(both).toEqual(Object.fromEntries(Object.keys(dark).map((k) => [k, [light[k], dark[k]]])));
    expect(fixed).toEqual(Object.fromEntries(Object.entries(light).filter(([k]) => !(k in dark))));
  });
  it('Farben nur als Variable', () => {
    expect(rules.flatMap(([sel, body]) => (body.match(/#[0-9a-f]{3,8}\b/gi) ?? []).filter((c) => c.toLowerCase() !== '#fff').map((c) => `${sel}: ${c}`))).toEqual([]);
  });
  it('Schriftgrößen, Stärken und Radien nur aus den Stufen', () => {
    expect(odd('font-size', /^(12|13|14|15|16|17|18|20|22|26|28)px$/)).toEqual([]);
    expect(odd('font-weight', /^(400|600|700|inherit)$/)).toEqual([]);
    expect(odd('border-radius', /^(0|2px|4px|5px|6px|12px|16px|50%|inherit|6px 6px 0 0)$/)).toEqual([]);
  });
});
