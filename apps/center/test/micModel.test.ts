// Zentrale · Mikrofone: am Laptop oder aus dem Netz (Raspberry Pi, Audio-over-IP-Encoder)
import { describe, expect, it } from 'vitest';
import { isNetMic, micHint, NET_MIC_EXAMPLE, NetMicHit, netMicHitStatus, netMicHitTitle, netMicUrlOk, otherNetText, sortNetMicHits } from '../src/micModel';

describe('Netz-Mikrofon', () => {
  it('erkennt Mikrofone aus dem Netz an der Stream-Adresse', () => {
    expect(isNetMic({ kind: 'mic', rtsp_live: NET_MIC_EXAMPLE })).toBe(true);
    expect(isNetMic({ kind: 'mic', rtsp_live: '' })).toBe(false);
    expect(isNetMic({ kind: 'rtsp', rtsp_live: NET_MIC_EXAMPLE })).toBe(false);
  });

  it('Adresse: Schema, das MediaMTX abholen kann, und ein Host', () => {
    expect(netMicUrlOk(NET_MIC_EXAMPLE)).toBe(true);
    expect(netMicUrlOk(' srt://192.168.1.30:9000 ')).toBe(true);
    expect(netMicUrlOk('udp+mpegts://239.0.0.1:1234')).toBe(true);
    expect(netMicUrlOk('resqsim-pi.local:8554/mic1')).toBe(false);
    expect(netMicUrlOk('rtsp://')).toBe(false);
    expect(netMicUrlOk('file:///x')).toBe(false);
    // Cause: a double colon was accepted and the mic stayed silent ("no such host" in MediaMTX)
    expect(netMicUrlOk('rtsp://192.168.1.36::8554/mic1')).toBe(false);
    expect(netMicUrlOk('rtsp://192.168.1.36:99999/mic1')).toBe(false);
    expect(netMicUrlOk('rtsp://192.168.1.36:8554')).toBe(true);
    expect(netMicUrlOk('srt://192.168.1.30:9000?streamid=read:mic')).toBe(true);
  });

  it('ohne Signal: Abhilfe je nach Quelle', () => {
    const net = { kind: 'mic' as const, rtsp_live: NET_MIC_EXAMPLE, info: { model: 'Netz · resqsim-pi.local' } };
    expect(micHint(net, false)).toBe('Netz · resqsim-pi.local – Gerät an und im Netz?');
    expect(micHint({ kind: 'mic', rtsp_live: '', info: {} }, false)).toBe('Empfänger angesteckt und an?');
    expect(micHint(net, true)).toBe('Netz · resqsim-pi.local');
  });

  it('Name nicht auffindbar (Router ohne Internet): zuletzt bekannte Adresse bzw. IP eintragen', () => {
    const net = { kind: 'mic' as const, rtsp_live: 'rtsp://resqsim-av-pi.local:8554/mic1', info: { model: 'Netz · resqsim-av-pi.local' } };
    const known = { name: 'resqsim-av-pi.local', ip: '192.168.1.36' };
    expect(micHint(net, true, { ...known, state: 'cached' })).toBe('Netz · resqsim-av-pi.local · Name nicht auffindbar, läuft über 192.168.1.36');
    expect(micHint(net, false, { ...known, state: 'cached' })).toBe('Netz · resqsim-av-pi.local · Name nicht auffindbar, versuche 192.168.1.36');
    expect(micHint(net, false, { ...known, ip: null, state: 'unknown' })).toBe('„resqsim-av-pi.local“ nicht auffindbar – IP-Adresse statt Name eintragen');
    expect(micHint(net, true, { ...known, state: 'ok' })).toBe('Netz · resqsim-av-pi.local');
  });

  it('Beispieladresse mit IP – Namen sind ohne Internet am Router unzuverlässig', () => {
    expect(NET_MIC_EXAMPLE).toMatch(/^rtsp:\/\/\d+\.\d+\.\d+\.\d+:8554\/mic1$/);
  });
});

// Cause: laptop on another router – the mic was silent and nothing said that it belongs to another network
describe('set up in another network', () => {
  const mic = { id: 'mic1', kind: 'mic' as const, name: 'Funk', host: '192.168.1.36', home: 'WLAN „RESQSIM“ (192.168.1.x)' };
  it('names devices and their network', () => {
    const text = otherNetText([mic, { ...mic, id: 'vog', kind: 'speaker', name: 'Lautsprecher' }]);
    expect(text).toContain('Mikrofon „Funk“, Lautsprecher – eingerichtet: WLAN „RESQSIM“ (192.168.1.x).');
    expect(otherNetText([{ ...mic, home: '' }])).toContain('Adresse 192.168.1.36');
  });
  it('nothing to say: no audio device affected', () => {
    expect(otherNetText(undefined)).toBeNull();
    expect(otherNetText([{ ...mic, kind: 'camera' }])).toBeNull();
  });
});

// Cause: the center did not find the Pi in the simulation room – the stream URL had to be typed in by hand
describe('network mic search', () => {
  const hit = (host: string, path: string, used_by = ''): NetMicHit => ({ url: `rtsp://${host}:8554/${path}`, host, port: 8554, path, used_by });

  it('sorts new streams first, then by address (numeric) and path', () => {
    const res = sortNetMicHits([hit('192.168.1.36', 'mic1', 'Funk'), hit('192.168.1.100', 'mic1'), hit('192.168.1.9', 'mic2'), hit('192.168.1.9', 'mic1')]);
    expect(res.map(netMicHitTitle)).toEqual(['Mikrofon mic1 · 192.168.1.9', 'Mikrofon mic2 · 192.168.1.9', 'Mikrofon mic1 · 192.168.1.100', 'Mikrofon mic1 · 192.168.1.36']);
    expect(netMicHitTitle({ ...hit('192.168.1.36', 'mic1'), link: 'cable' })).toBe('Mikrofon mic1 · 192.168.1.36 (Netzwerkkabel)');
  });

  it('shows what is already added and which channel mic2 is', () => {
    expect(netMicHitStatus(hit('192.168.1.36', 'mic1', 'Funk Teamleiter'))).toBe('schon eingetragen als „Funk Teamleiter“');
    expect(netMicHitStatus(hit('192.168.1.36', 'mic2'))).toContain('rechter Kanal');
    expect(netMicHitStatus(hit('192.168.1.36', 'mic1'))).toContain('Ton läuft');
  });
});
