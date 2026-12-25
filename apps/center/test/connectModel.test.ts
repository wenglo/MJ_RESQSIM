// Center · open the views on the laptop itself via localhost (microphone for announcements needs a secure page)
import { describe, expect, it } from 'vitest';
import { isPublicRole, openHere, visibleRoles, type Role } from '../src/connectModel';

const LAN = 'http://192.168.1.212:8000';
const local = { origin: 'http://localhost:8000', hostname: 'localhost' };

describe('open a view on this computer', () => {
  it('uses localhost when the center itself runs on localhost', () => {
    expect(openHere(`${LAN}/instructor.html?t=abc`, LAN, local)).toBe('http://localhost:8000/instructor.html?t=abc');
    expect(openHere(`${LAN}/monitor`, LAN, { origin: 'http://127.0.0.1:8000', hostname: '127.0.0.1' })).toBe('http://127.0.0.1:8000/monitor');
  });

  it('keeps the link on another device, for public links and when nothing is known yet', () => {
    expect(openHere(`${LAN}/instructor.html`, LAN, { origin: LAN, hostname: '192.168.1.212' })).toBe(`${LAN}/instructor.html`);
    expect(openHere('https://abc.trycloudflare.com/instructor.html', LAN, local)).toBe('https://abc.trycloudflare.com/instructor.html');
    expect(openHere('', LAN, local)).toBe('');
    expect(openHere(`${LAN}/x`, '', local)).toBe(`${LAN}/x`);
  });
});

describe('rows and QR codes per view', () => {
  const ALL: Role[] = ['monitor', 'instructor', 'audience', 'observer', 'center'];
  it('shows the observers together with the audience', () => {
    expect(visibleRoles('audience', ALL)).toEqual(['audience', 'observer']);
    expect(visibleRoles('monitor', ALL)).toEqual(['monitor']);
    expect(visibleRoles(null, ALL)).toEqual(ALL);
  });
  it('only audience and observers may be shown to the whole room', () => {
    expect(ALL.filter(isPublicRole)).toEqual(['audience', 'observer']);
  });
});
