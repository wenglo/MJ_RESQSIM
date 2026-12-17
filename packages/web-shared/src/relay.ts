import { WebSocketServer, WebSocket } from 'ws';
import type { IncomingMessage, Server } from 'node:http';

/** Größte Nachricht: Ausdrucke (lange Streifen als JPEG) bis einige MB; Standard von ws wären 100 MiB */
export const MAX_PAYLOAD = 16 * 1024 * 1024;
/** viewer: das Publikum liest den Gerätezustand mit, dürfen aber nichts senden (wie im Hub, relay.py) */
const ROLES = new Set(['device', 'instructor', 'viewer']);

/**
 * Nur Seiten desselben Servers dürfen sich verbinden. Browser erlauben WebSockets zu fremden Adressen: ohne diese
 * Prüfung könnte jede Webseite, die jemand im selben WLAN öffnet, Befehle an das Gerät senden (Cross-Site WebSocket
 * Hijacking). Ohne Origin-Kopf (keine Browser-Verbindung, z. B. Tests) ist die Verbindung erlaubt.
 */
export function originAllowed(req: Pick<IncomingMessage, 'headers'>): boolean {
  const origin = req.headers.origin;
  if (!origin) return true;
  try { return new URL(origin).host === req.headers.host; } catch { return false; }
}

/**
 * Lokaler Relay für die Instruktorensteuerung (Masterprompt §8/§22):
 * Gerät und Instruktor-Geräte verbinden sich per WebSocket auf /sim desselben Servers.
 * Befehle gehen Instruktor → Gerät, Zustandsmeldungen Gerät → Instruktoren. Keine Cloud.
 */
/** Lebenszeichen-Takt (ms). Zwei verpasste Takte = Verbindung tot. */
export const HEARTBEAT_MS = 4000;

export function attachRelay(server: Server | null, opts: { heartbeatMs?: number } = {}) {
  if (!server) return;
  const wss = new WebSocketServer({ noServer: true, maxPayload: MAX_PAYLOAD });
  // Halboffene Verbindungen (WLAN kurz weg, iPad schläft – ohne TCP-Abbau) bleiben sonst minutenlang „verbunden“:
  // Gerät und Instruktor sähen einander nicht, der Instruktorzähler am Gerät stimmte nicht. Der Server pingt jede
  // Verbindung (Browser antworten selbst mit Pong) und trennt stumme; zusätzlich ein Lebenszeichen { hb } für die
  // Seiten, damit sie ihrerseits eine tote Verbindung erkennen und neu verbinden (control.ts connect).
  const alive = new WeakMap<WebSocket, boolean>();
  const hb = JSON.stringify({ hb: 1 });
  const beat = setInterval(() => {
    for (const ws of wss.clients) {
      if (alive.get(ws) === false) { ws.terminate(); continue; }
      alive.set(ws, false);
      try { ws.ping(); if (ws.readyState === WebSocket.OPEN) ws.send(hb); } catch { /* Verbindung schließt gerade */ }
    }
  }, opts.heartbeatMs ?? HEARTBEAT_MS);
  beat.unref?.();
  server.on('close', () => clearInterval(beat));
  const roles = new Map<WebSocket, string>();
  /** Ausdrucke der Sitzung (Dokumente für den Instruktor), auch für später verbundene Instruktor-Geräte */
  let printouts: unknown[] = [];
  let lastSnapshot = '';
  const send = (role: string, msg: unknown) => {
    const data = JSON.stringify(msg);
    for (const [ws, r] of roles) if (r === role && ws.readyState === WebSocket.OPEN) ws.send(data);
  };
  const peers = () => send('device', { peers: [...roles.values()].filter((r) => r === 'instructor').length });
  server.on('upgrade', (req, socket, head) => {
    if (req.url !== '/sim') return; // HMR-WebSocket von Vite nicht anfassen
    if (!originAllowed(req)) {
      socket.write('HTTP/1.1 403 Forbidden\r\nConnection: close\r\n\r\n');
      socket.destroy();
      return;
    }
    wss.handleUpgrade(req, socket, head, (ws) => {
      // Protokollfehler eines Clients (übergroße Nachricht, ungültiger Frame): nur diese Verbindung schließen.
      // Ohne Handler wäre das ein unbehandeltes 'error'-Ereignis – es beendet den ganzen Server-Prozess.
      // (ws schließt die Verbindung danach selbst, mit passendem Code, z. B. 1009 = zu groß)
      ws.on('error', () => {});
      alive.set(ws, true);
      ws.on('pong', () => alive.set(ws, true));
      ws.on('message', (raw) => {
        alive.set(ws, true);
        let m: { hello?: unknown; cmd?: unknown; to?: unknown; dev?: unknown; snapshot?: unknown; printout?: unknown; screen?: unknown };
        try { m = JSON.parse(String(raw)); } catch { return; }
        if (!m || typeof m !== 'object') return;
        if (m.hello !== undefined) {
          // Rolle einmal je Verbindung: ein Instruktor kann sich nicht nachträglich als Gerät ausgeben
          if (typeof m.hello !== 'string' || !ROLES.has(m.hello) || roles.has(ws)) return;
          roles.set(ws, m.hello);
          peers();
          if (m.hello === 'instructor' && printouts.length) ws.send(JSON.stringify({ printouts }));
          // letzter Gerätezustand sofort, nicht erst mit der nächsten Meldung
          if ((m.hello === 'instructor' || m.hello === 'viewer') && lastSnapshot) ws.send(lastSnapshot);
          return;
        }
        // to: Zielgerät (mehrere Geräteseiten offen) – jedes Gerät nimmt nur eigene Befehle an
        if (m.cmd && roles.get(ws) === 'instructor') send('device', { cmd: m.cmd, ...(typeof m.to === 'string' ? { to: m.to } : {}) });
        const dev = typeof m.dev === 'string' ? { dev: m.dev } : {};
        if (m.snapshot && roles.get(ws) === 'device') { lastSnapshot = JSON.stringify({ snapshot: m.snapshot }); send('instructor', { snapshot: m.snapshot }); send('viewer', { snapshot: m.snapshot }); }
        if (typeof m.screen === 'string' && roles.get(ws) === 'device') {
          // Spiegelbild: einem Instruktor mit voller Leitung kein weiteres Bild aufstauen (nur das jeweils aktuelle zählt)
          const data = JSON.stringify({ screen: m.screen, ...dev });
          for (const [w, r] of roles) if (r === 'instructor' && w.readyState === WebSocket.OPEN && w.bufferedAmount < 256 * 1024) w.send(data);
        }
        if (m.printout && roles.get(ws) === 'device') {
          printouts = [m.printout, ...printouts].slice(0, 30);
          send('instructor', { printout: m.printout, ...dev });
        }
      });
      ws.on('close', () => { if (roles.get(ws) === 'device') lastSnapshot = ''; roles.delete(ws); peers(); });
    });
  });
}
