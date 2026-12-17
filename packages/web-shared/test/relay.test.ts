import { afterEach, describe, expect, it } from 'vitest';
import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { WebSocket } from 'ws';
import { attachRelay, MAX_PAYLOAD, originAllowed } from '../src/relay';

let server: Server | null = null;
afterEach(() => new Promise<void>((r) => { if (!server) return r(); server.closeAllConnections(); server.close(() => r()); server = null; }));

async function start(heartbeatMs?: number) {
  server = createServer();
  attachRelay(server, heartbeatMs ? { heartbeatMs } : {});
  await new Promise<void>((r) => server!.listen(0, '127.0.0.1', () => r()));
  return (server.address() as AddressInfo).port;
}
const open = (port: number, origin?: string, autoPong = true) => new Promise<WebSocket>((res, rej) => {
  const ws = new WebSocket(`ws://127.0.0.1:${port}/sim`, { autoPong, ...(origin ? { origin } : {}) });
  ws.once('open', () => res(ws));
  ws.once('error', rej);
  ws.once('unexpected-response', (_q, r) => rej(new Error(`HTTP ${r.statusCode}`)));
});
const next = (ws: WebSocket, ms = 400) => new Promise<unknown>((res) => {
  const t = setTimeout(() => res(null), ms);
  const on = (d: unknown) => {
    const m = JSON.parse(String(d));
    if (m && typeof m === 'object' && 'hb' in m) return; // Lebenszeichen überspringen
    clearTimeout(t); ws.off('message', on); res(m);
  };
  ws.on('message', on);
});
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

describe('Relay (Instruktor ↔ Gerät)', () => {
  it('Origin: gleiche Adresse erlaubt, fremde Webseite abgewiesen', () => {
    expect(originAllowed({ headers: { host: '192.168.0.5:5199', origin: 'http://192.168.0.5:5199' } })).toBe(true);
    expect(originAllowed({ headers: { host: '192.168.0.5:5199', origin: 'https://evil.example' } })).toBe(false);
    expect(originAllowed({ headers: { host: '192.168.0.5:5199', origin: 'kaputt' } })).toBe(false);
    expect(originAllowed({ headers: { host: 'x' } })).toBe(true);
  });

  it('fremde Webseite kann sich nicht verbinden (Cross-Site WebSocket Hijacking)', async () => {
    const port = await start();
    await expect(open(port, 'https://evil.example')).rejects.toThrow('403');
    const ok = await open(port, `http://127.0.0.1:${port}`);
    ok.close();
  });

  it('Befehle nur vom Instruktor zum Gerät; Rolle nicht nachträglich wechselbar', async () => {
    const port = await start();
    const dev = await open(port), ins = await open(port), other = await open(port);
    dev.send(JSON.stringify({ hello: 'device' }));
    await next(dev); // peers
    const peers = next(dev);
    ins.send(JSON.stringify({ hello: 'instructor' }));
    expect(await peers).toEqual({ peers: 1 });
    // Instruktor gibt sich als Gerät aus → ignoriert, seine Meldungen erreichen keine Instruktoren
    ins.send(JSON.stringify({ hello: 'device' }));
    other.send(JSON.stringify({ hello: 'instructor' }));
    await next(dev);
    const fake = next(other);
    ins.send(JSON.stringify({ snapshot: { fake: true } }));
    expect(await fake).toBeNull();
    // Befehl erreicht das Gerät, mit Zieladresse
    const got = next(dev);
    ins.send(JSON.stringify({ cmd: { t: 'paper', v: false }, to: 'abc' }));
    expect(await got).toEqual({ cmd: { t: 'paper', v: false }, to: 'abc' });
    // Gerät kann keine Befehle senden
    const none = next(dev);
    dev.send(JSON.stringify({ cmd: { t: 'paper', v: true } }));
    expect(await none).toBeNull();
    // unbekannte Rolle, kaputtes JSON, null: ignoriert, Verbindung bleibt
    const x = await open(port);
    x.send(JSON.stringify({ hello: 'admin' }));
    x.send('{kaputt');
    x.send('null');
    await sleep(100);
    expect(x.readyState).toBe(WebSocket.OPEN);
    for (const w of [dev, ins, other, x]) w.close();
  });

  it('übergroße Nachricht trennt die Verbindung (Speicherschutz)', async () => {
    const port = await start();
    const ws = await open(port);
    const closed = new Promise<number>((r) => ws.once('close', (code) => r(code)));
    ws.send('x'.repeat(MAX_PAYLOAD + 1));
    expect(await closed).toBe(1009);
    // Server läuft weiter: neue Verbindung möglich
    const again = await open(port);
    expect(again.readyState).toBe(WebSocket.OPEN);
    again.close();
  });

  it('ungültiger WebSocket-Frame beendet nur diese Verbindung, nicht den Server', async () => {
    const port = await start();
    const ws = await open(port);
    const closed = new Promise<void>((r) => ws.once('close', () => r()));
    // Rohdaten am WebSocket-Protokoll vorbei: unmaskierter Frame mit reserviertem Opcode
    (ws as unknown as { _socket: import('node:net').Socket })._socket.write(Buffer.from([0x83, 0x00]));
    await closed;
    const again = await open(port);
    expect(again.readyState).toBe(WebSocket.OPEN);
    again.close();
  });

  it('stumme Verbindung (halboffen, antwortet nicht auf Ping) wird getrennt, Instruktorzähler stimmt wieder', async () => {
    const port = await start(60);
    const dev = await open(port);
    dev.send(JSON.stringify({ hello: 'device' }));
    await next(dev);
    const dead = await open(port, undefined, false); // simuliert ein iPad ohne Netz: kein Pong
    const peers1 = next(dev);
    dead.send(JSON.stringify({ hello: 'instructor' }));
    expect(await peers1).toEqual({ peers: 1 });
    const closed = new Promise((r) => dead.once('close', r));
    const peers0 = next(dev, 1000);
    await closed;
    expect(await peers0).toEqual({ peers: 0 });
    expect(dev.readyState).toBe(WebSocket.OPEN); // das antwortende Gerät bleibt verbunden
    dev.close();
  });

  it('Lebenszeichen an alle Seiten (damit sie eine tote Verbindung selbst erkennen)', async () => {
    const port = await start(50);
    const ins = await open(port);
    const hb = await new Promise((r) => ins.once('message', (d) => r(JSON.parse(String(d)))));
    expect(hb).toEqual({ hb: 1 });
    ins.close();
  });
});
