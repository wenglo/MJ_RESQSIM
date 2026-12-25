import { describe, expect, it } from 'vitest';
import { apart, type Label } from '../src/labels';
import { rate } from '../src/light';

describe('names in the picture', () => {
  const touching = (l: Label[], up: number[]) => l.some((a, i) => l.some((b, k) => k > i && Math.abs(a.x - b.x) < a.half + b.half && Math.abs(a.y - up[i] - b.y + up[k]) < 35.9));
  it('stay where they are when there is room', () => expect(apart([{ x: 0, y: 0, half: 40 }, { x: 200, y: 5, half: 40 }, { x: 0, y: 90, half: 40 }])).toEqual([0, 0, 0]));
  it('move up instead of covering each other, also in a pile', () => {
    const pile = [{ x: 100, y: 200, half: 60 }, { x: 150, y: 190, half: 60 }, { x: 120, y: 170, half: 30 }, { x: 230, y: 205, half: 50 }], up = apart(pile);
    expect(touching(pile, pile.map(() => 0))).toBe(true); expect(touching(pile, up)).toBe(false); expect(Math.min(...up)).toBe(0);
  });
});
it('phones and tablets redraw displays half as often, but never let them stand still', () => {
  expect(rate(30, false)).toBe(30); expect(rate(30, true)).toBe(15); expect(rate(4, true)).toBe(2); expect(rate(1, true)).toBe(1);
});
