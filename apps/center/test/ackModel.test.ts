import { describe, expect, it } from 'vitest';
import { ACK_MS, ackKey, isAcked, prune } from '../src/ackModel';

describe('acknowledged hints', () => {
  const band = ackKey('Home', 'band24'), slow = ackKey('Home', 'slow');
  const a = { [band]: 1000, [slow]: 1000 };
  it('measured hints come back later, the choice of the band stays', () => {
    expect([isAcked(a, band, 2000), isAcked(a, slow, 2000)]).toEqual([true, true]);
    expect(prune(a, 1000 + ACK_MS)).toEqual({ [band]: 1000 });
  });
  it('another network tells again', () => {
    expect(isAcked(a, ackKey('Office', 'band24'), 2000)).toBe(false);
  });
});
