// Center: progress of a network search – the user could not tell whether the search was still running
import { describe, expect, it } from 'vitest';
import { searchFraction, searchLabel } from '../src/progressModel';

describe('search progress', () => {
  it('fills linearly up to 90 % at the usual duration', () => {
    expect(searchFraction(0, 13000)).toBe(0);
    expect(searchFraction(6500, 13000)).toBeCloseTo(0.45);
    expect(searchFraction(13000, 13000)).toBeCloseTo(0.9);
  });

  it('keeps rising afterwards, but never shows done while running', () => {
    const a = searchFraction(15000, 13000), b = searchFraction(30000, 13000), c = searchFraction(600000, 13000);
    expect(a).toBeGreaterThan(0.9);
    expect(b).toBeGreaterThan(a);
    expect(c).toBeLessThan(0.99);
  });

  it('is robust against odd input', () => {
    expect(searchFraction(-5, 13000)).toBe(0);
    expect(searchFraction(1000, 0)).toBe(0);
    expect(searchFraction(Number.NaN, 13000)).toBe(0);
  });

  it('shows whole elapsed seconds', () => {
    expect(searchLabel(7999, 'meist ~13 s')).toBe('7 s · meist ~13 s');
    expect(searchLabel(-1, 'meist bis 30 s')).toBe('0 s · meist bis 30 s');
  });
});
