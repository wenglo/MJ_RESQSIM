// Center · announcements (voice of god) to the speaker at the Pi
import { describe, expect, it } from 'vitest';
import { suggestTalkback, TALKBACK_EXAMPLE, talkbackUrlOk } from '../src/talkbackModel';

describe('announcement target', () => {
  it('accepts what the hub accepts', () => {
    expect(talkbackUrlOk(TALKBACK_EXAMPLE)).toBe(true);
    expect(talkbackUrlOk(' rtsp://resqsim-av-pi.local:8554/vog ')).toBe(true);
    for (const bad of ['', '192.168.1.36:8554/vog', 'rtsp://192.168.1.36::8554/vog', 'rtsp://192.168.1.36:8554',
      'srt://192.168.1.36:9000/vog', 'rtsp://192.168.1.36:99999/vog']) expect(talkbackUrlOk(bad), bad).toBe(false);
  });

  it('suggests the Pi that already sends a network mic', () => {
    expect(suggestTalkback([{ kind: 'onvif', rtsp_live: 'rtsp://192.168.1.50:554/s1' },
      { kind: 'mic', rtsp_live: '' }, { kind: 'mic', rtsp_live: 'rtsp://192.168.1.36:8554/mic1' }])).toBe(TALKBACK_EXAMPLE);
    expect(suggestTalkback([{ kind: 'mic', rtsp_live: 'rtsp://pi.local/mic1' }])).toBe('rtsp://pi.local:8554/vog');
    expect(suggestTalkback([{ kind: 'mic', rtsp_live: 'srt://192.168.1.36:9000' }])).toBe('');
    expect(suggestTalkback([])).toBe('');
  });
});
