// Instructor · push-to-talk (voice of god): button state
import { describe, expect, it } from 'vitest';
import { TALK_LABELS, talkView, type TalkInput } from '../src/talkModel';

const base: TalkInput = { target: 'rtsp://192.168.1.36:8554/vog', secure: true, watching: false, phase: 'idle' };

describe('talk button', () => {
  it('is disabled with a reason when it cannot work', () => {
    expect(talkView({ ...base, target: null })).toMatchObject({ disabled: true, label: 'Durchsage' });
    expect(talkView({ ...base, target: null }).title).toContain('Zentrale');
    expect(talkView({ ...base, secure: false }).title).toContain('https');
    expect(talkView({ ...base, watching: true }).title).toContain('steuernden');
    // even while talking: another device took over → off
    expect(talkView({ ...base, watching: true, phase: 'live' }).disabled).toBe(true);
  });

  it('shows the phases', () => {
    expect(talkView(base)).toMatchObject({ disabled: false, label: 'Durchsage', cls: 'btn talk' });
    expect(talkView({ ...base, phase: 'connecting' })).toMatchObject({ label: 'Verbinde …', cls: 'btn talk wait' });
    expect(talkView({ ...base, phase: 'ready' }).label).toBe('Durchsage');
    expect(talkView({ ...base, phase: 'live' })).toMatchObject({ label: 'Spricht', cls: 'btn talk live' });
    expect(talkView({ ...base, phase: 'error' })).toMatchObject({ label: 'Kein Mikro', disabled: false });
  });

  it('only uses labels that are reserved for the button width', () => {
    for (const phase of ['idle', 'connecting', 'ready', 'live', 'error'] as const) {
      for (const v of [talkView({ ...base, phase }), talkView({ ...base, phase, target: null })]) expect(TALK_LABELS).toContain(v.label);
    }
  });
});
