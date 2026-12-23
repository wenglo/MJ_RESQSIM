// Center · state of the Raspberry Pi in the simulation room
import { describe, expect, it } from 'vitest';
import type { PiInfo } from '@resqsim/web-shared/hub';
import { piView, uptimeText } from '../src/piModel';

const status: NonNullable<PiInfo['status']> = { uptime_s: 725, temp_c: 48.7, booting: false, undervoltage: false, service: 'active', message: '',
  mic_connected: true, speaker_connected: true,
  devices: [{ name: 'USB PnP Sound Device', kind: 'capture', active: true }, { name: 'bcm2835 Headphones', kind: 'playback', active: false }] };
const pi = (state: PiInfo['state'], s: Partial<typeof status> | null = {}): PiInfo =>
  ({ host: '192.168.1.36', state, status: s && { ...status, ...s } });

describe('Raspberry Pi', () => {
  it('ready: devices, use and uptime', () => {
    expect(piView(pi('ready'))).toEqual({ dot: 'ok', title: 'Raspberry Pi: bereit', warnings: [],
      lines: ['Aufnahme: USB PnP Sound Device (nimmt auf)', 'Wiedergabe: bcm2835 Headphones', '192.168.1.36 · seit 12 min an · 49 °C'] });
  });
  it('undervoltage and heat are not green', () => {
    const v = piView(pi('ready', { undervoltage: true, temp_c: 82 }));
    expect(v.dot).toBe('wait');
    expect(v.warnings).toHaveLength(2);
  });
  it('message of the service only when something is wrong', () => {
    expect(piView(pi('ready', { message: 'x' })).warnings).toEqual([]);
    expect(piView(pi('stuck', { message: 'x' })).warnings).toEqual(['Meldung: x']);
  });
  it('older setup script or not reachable', () => {
    expect(piView(pi('ready', null)).lines[0]).toContain('Setup-Skript');
    expect(piView(pi('off', null))).toMatchObject({ dot: 'bad', lines: ['192.168.1.36'] });
    expect(piView(pi('no_mic', { devices: [] })).lines[0]).toBe('Aufnahme: nichts angeschlossen');
  });
  it('uptime', () => {
    expect([20, 3599, 7200, 260000].map(uptimeText)).toEqual(['seit unter 1 min an', 'seit 59 min an', 'seit 2 h an', 'seit 3 Tagen an']);
  });
});
