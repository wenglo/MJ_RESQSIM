// Center · state of the Raspberry Pi in the simulation room
import { describe, expect, it } from 'vitest';
import type { PiInfo } from '@resqsim/web-shared/hub';
import { piStats, piSummary, piView, uptimeText } from '../src/piModel';

const status: NonNullable<PiInfo['status']> = { uptime_s: 725, temp_c: 48.7, booting: false, undervoltage: false, service: 'active', message: '',
  mic_connected: true, speaker_connected: true,
  devices: [{ name: 'USB PnP Sound Device', kind: 'capture', active: true }, { name: 'bcm2835 Headphones', kind: 'playback', active: false }] };
const pi = (state: PiInfo['state'], s: Partial<typeof status> | null = {}): PiInfo =>
  ({ host: '192.168.1.36', state, status: s && { ...status, ...s } });

describe('Raspberry Pi', () => {
  it('ready: every value on its own', () => {
    const v = piView({ ...pi('ready', { wired: ['192.168.1.36'] }), hosts: ['192.168.1.36', '192.168.1.37'] });
    expect([v.dot, v.title, v.warnings, v.note]).toEqual(['ok', 'Raspberry Pi: bereit', [], '']);
    expect(v.facts.map((f) => [f.label, f.value, f.led])).toEqual([['Audio-Dienst', 'läuft', 'ok'], ['Funkempfänger', 'angesteckt', 'ok'], ['Lautsprecher', 'angesteckt', 'ok'],
      ['Adresse (Kabel)', '192.168.1.36', undefined], ['Adresse (WLAN)', '192.168.1.37', undefined]]);
    expect(v.devices).toEqual([{ name: 'USB PnP Sound Device', use: 'nimmt auf', active: true }, { name: 'bcm2835 Headphones', use: 'frei', active: false }]);
  });
  it('an acknowledged hint is no longer yellow, a fault stays', () => {
    const seen = (key: string) => key === 'pi 192.168.1.36|power';
    expect(piView(pi('ready', { undervoltage: true }), seen)).toMatchObject({ dot: 'ok', warnings: [{ acked: true }] });
    expect(piSummary([pi('ready', { undervoltage: true, temp_c: 82 })], seen)).toMatchObject({ dot: 'wait', ack: 'pi 192.168.1.36|hot' });
    expect(piSummary([pi('stuck', { undervoltage: true })], () => true)).toMatchObject({ dot: 'bad', ack: undefined });
  });
  it('values for the card, each with its LED', () => {
    const leds = (s: Partial<typeof status>) => piStats(pi('ready', s)).map((x) => [x.value, x.led]);
    expect(leds({})).toEqual([['49 °C', 'ok'], ['12 min', undefined], ['in Ordnung', 'ok']]);
    expect(leds({ temp_c: 84, undervoltage: true })).toEqual([['84 °C', 'bad'], ['12 min', undefined], ['zu schwach', 'bad']]);
    expect(piStats(pi('off', null))).toEqual([]);
  });
  it('lists the built-in HDMI outputs only while in use', () => {
    const names = (active: boolean) => piView(pi('ready', { devices: [{ name: 'vc4-hdmi-0', kind: 'playback', active }] })).devices?.length;
    expect([names(false), names(true)]).toEqual([0, 1]);
  });
  it('undervoltage and heat are not green', () => {
    const v = piView(pi('ready', { undervoltage: true, temp_c: 82 }));
    expect(v.dot).toBe('wait');
    expect(v.warnings).toHaveLength(2);
  });
  it('message of the service only when something is wrong', () => {
    expect(piView(pi('ready', { message: 'x' })).warnings).toEqual([]);
    expect(piView(pi('stuck', { message: 'x' })).warnings).toMatchObject([{ text: 'Meldung: x' }]);
  });
  it('older setup script or not reachable', () => {
    expect(piView(pi('ready', null)).note).toContain('Setup-Skript');
    expect(piView(pi('off', null))).toMatchObject({ dot: 'bad', note: '', devices: null, facts: [{ label: 'Adresse', value: '192.168.1.36' }] });
    expect(piView(pi('no_mic', { mic_connected: false })).facts).toContainEqual(expect.objectContaining({ label: 'Funkempfänger', value: 'fehlt', led: 'bad' }));
  });
  it('uptime', () => {
    expect([20, 3599, 7200, 260000].map(uptimeText)).toEqual(['unter 1 min', '59 min', '2 h', '3 Tagen']);
  });
});
