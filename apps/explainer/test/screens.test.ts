// The pages of the instructor app shown on the tablet: every page the script asks for has been taken
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { contain, instructorPage, mirroredState, TILES } from '../src/screens';
import { said } from '../src/narration';
import spots from '../src/instructor/spots.json';

const SRC = join(import.meta.dirname, '../src');
describe('instructor pages', () => {
  const code = readFileSync(join(SRC, 'screens.ts'), 'utf8'), part = code.slice(code.indexOf('function instructorPage'), code.indexOf('export const SENT_AT'));
  const names = [...part.matchAll(/, '(\w+)'\]/g)].map((m) => m[1]);
  it('are all there', () => {
    expect(names.length).toBeGreaterThan(10);
    expect(names.filter((n) => !existsSync(join(SRC, `instructor/${n}.webp`)))).toEqual([]);
  });
  it('know where the values, the mirrored monitor and the send button are', () => {
    for (const n of ['hf', 'bp', 'co2']) expect(spots.tiles.some((t) => t.name.split(' ').includes(n))).toBe(true);
    for (const r of [spots.send, spots.mirror]) expect(r[0] + r[2] <= 1.001 && r[1] + r[3] <= 1.001 && r[2] > 0).toBe(true);
    expect((spots.mirror[2] * 1180) / (spots.mirror[3] * 820)).toBeCloseTo(4 / 3, 1); // display of the device: 4 : 3
  });
});

describe('mirrored monitor', () => {
  it('shows the same patient as the page around it', () => {
    const at = (stage: number, u: number) => mirroredState(instructorPage({ stage, u }));
    expect([at(0, 0), at(1, 9), at(2, 9), at(3, 0)]).toEqual(['normal', 'normal', 'normal', 'normal']);
    expect(at(3, said('instructor', 3, 'Schritt') + 1.2)).toBe('nothing attached');
    expect(at(3, 9)).toBe('VF');
    expect([at(4, 0), at(4, 9)]).toEqual(['ROSC', 'ROSC']);
  });
});

describe('screen for the audience', () => {
  it('shows every camera picture whole: the tiles have the shape of the cameras', () => {
    for (const [x, y, w, h] of TILES) {
      expect(x >= 0 && y >= 0 && x + w <= 1600 && y + h <= 900).toBe(true);
      const [dx, dy, dw, dh] = contain(960, 540, x, y, w, h);
      expect(dw / dh).toBeCloseTo(16 / 9, 5); expect(dw * dh).toBeGreaterThan(w * h * 0.99); // neither cropped nor with wide borders
      expect(dx >= x - 1e-6 && dy >= y - 1e-6 && dx + dw <= x + w + 1e-6 && dy + dh <= y + h + 1e-6).toBe(true);
    }
  });
});
