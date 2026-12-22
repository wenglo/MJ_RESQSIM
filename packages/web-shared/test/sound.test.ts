// Voice of god: while the instructor talks, only the monitor's own sound stays on (no feedback via the room sound)
import { describe, expect, it } from 'vitest';
import { audibleWhileTalking } from '../src/sound';

describe('room sound during an announcement', () => {
  it('mutes microphones and cameras, keeps the monitor', () => {
    expect(audibleWhileTalking(['monitor', 'mic1', 'cam1'], true)).toEqual(['monitor']);
    expect(audibleWhileTalking(['mic1'], true)).toEqual([]);
  });
  it('changes nothing when nobody talks', () => {
    expect(audibleWhileTalking(['monitor', 'mic1', 'cam1'], false)).toEqual(['monitor', 'mic1', 'cam1']);
  });
});
