/** Observer roles: shared by the phone page and the instructor. */
import { describe, expect, it } from 'vitest';
import { CPR_CLOCK, OBSERVERS, roleInfo } from '../src/observers';

describe('observer roles', () => {
  it('offers three roles for every scenario; the CPR clock is extra', () => {
    expect(OBSERVERS.map((o) => o.id)).toEqual(['lead', 'good', 'talk']);
  });
  it('finds every role by its id', () => {
    expect(roleInfo('good').role).toBe('Gute Fee');
    expect(roleInfo('clock')).toBe(CPR_CLOCK);
    expect(CPR_CLOCK.role).toBe('HLW-Uhr');
  });
});
