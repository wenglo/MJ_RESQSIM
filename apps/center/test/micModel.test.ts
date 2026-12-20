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
});
