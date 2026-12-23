// Center · announcements (voice of god) to the speaker at the Pi
import { describe, expect, it } from 'vitest';
import { speakerAnswers, speakerHitStatus, speakerHitTitle, suggestTalkback, TALKBACK_EXAMPLE, talkbackState, talkbackUrlOk } from '../src/talkbackModel';

describe('announcement target', () => {
  it('accepts what the hub accepts', () => {
    expect(talkbackUrlOk(TALKBACK_EXAMPLE)).toBe(true);
    expect(talkbackUrlOk(' rtsp://resqsim-av-pi.local:8554/vog ')).toBe(true);
    for (const bad of ['', '192.168.1.36:8554/vog', 'rtsp://192.168.1.36::8554/vog', 'rtsp://192.168.1.36:8554',
      'srt://192.168.1.36:9000/vog', 'rtsp://192.168.1.36:99999/vog']) expect(talkbackUrlOk(bad), bad).toBe(false);
  });

  it('shows whether the speaker answers (it used to be green for an address of another network)', () => {
    expect(talkbackState(null, undefined).dot).toBe('wait');
    expect(talkbackState(TALKBACK_EXAMPLE, undefined).dot).toBe('wait');
    expect(talkbackState(TALKBACK_EXAMPLE, true)).toEqual({ dot: 'ok', text: `Durchsagen gehen an ${TALKBACK_EXAMPLE}` });
    expect(talkbackState(TALKBACK_EXAMPLE, false).dot).toBe('bad');
    expect(talkbackState(TALKBACK_EXAMPLE, false).text).toContain('antwortet nicht');
  });

  it('ignores the measurement of the previous address', () => {
    const r = (target: string, last_ms: number | null) => ({ target, last_ms, avg_ms: last_ms, max_ms: last_ms, loss_pct: 0, samples: 1 });
    expect(speakerAnswers(TALKBACK_EXAMPLE, r('192.168.1.36:8554', 3))).toBe(true);
    expect(speakerAnswers(TALKBACK_EXAMPLE, r('192.168.1.36:8554', null))).toBe(false);
    expect(speakerAnswers(TALKBACK_EXAMPLE, r('10.0.0.5:8554', null))).toBeUndefined();
    expect(speakerAnswers('rtsp://pi.local:8554/vog', r('10.0.0.5:8554', 3))).toBe(true);
    expect(speakerAnswers(TALKBACK_EXAMPLE, undefined)).toBeUndefined();
  });

  it('marks the speaker already in use', () => {
    const hit = { url: TALKBACK_EXAMPLE, host: '192.168.1.36', port: 8554, path: 'vog' };
    expect(speakerHitStatus({ ...hit, current: true })).toBe('schon eingetragen');
    expect(speakerHitStatus({ ...hit, current: false })).toContain('übernehmen');
    expect(speakerHitStatus({ ...hit, current: false, other: '192.168.1.37' })).toContain('eingetragen mit 192.168.1.37');
    expect(speakerHitTitle({ ...hit, current: false, link: 'wlan' })).toBe('Lautsprecher · 192.168.1.36 (WLAN)');
  });

  it('suggests the Pi that already sends a network mic', () => {
    expect(suggestTalkback([{ kind: 'onvif', rtsp_live: 'rtsp://192.168.1.50:554/s1' },
      { kind: 'mic', rtsp_live: '' }, { kind: 'mic', rtsp_live: 'rtsp://192.168.1.36:8554/mic1' }])).toBe(TALKBACK_EXAMPLE);
    expect(suggestTalkback([{ kind: 'mic', rtsp_live: 'rtsp://pi.local/mic1' }])).toBe('rtsp://pi.local:8554/vog');
    expect(suggestTalkback([{ kind: 'mic', rtsp_live: 'srt://192.168.1.36:9000' }])).toBe('');
    expect(suggestTalkback([])).toBe('');
  });
});
