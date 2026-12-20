// Zentrale · Mikrofone: am Laptop oder aus dem Netz (Raspberry Pi, Audio-over-IP-Encoder)
import { describe, expect, it } from 'vitest';
import { isNetMic, micHint, NET_MIC_EXAMPLE, netMicUrlOk } from '../src/micModel';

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
