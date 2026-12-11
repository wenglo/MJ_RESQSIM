import { WebSocketServer, WebSocket } from 'ws';
import type { IncomingMessage, Server } from 'node:http';

/** Größte Nachricht: Ausdrucke (lange Streifen als JPEG) bis einige MB; Standard von ws wären 100 MiB */
export const MAX_PAYLOAD = 16 * 1024 * 1024;
const ROLES = new Set(['device', 'instructor']);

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
export function attachRelay(server: Server | null) {
  if (!server) return;
  const wss = new WebSocketServer({ noServer: true, maxPayload: MAX_PAYLOAD });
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
      ws.on('message', (raw) => {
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
          if (m.hello === 'instructor' && lastSnapshot) ws.send(lastSnapshot);
          return;
        }
        // to: Zielgerät (mehrere Geräteseiten offen) – jedes Gerät nimmt nur eigene Befehle an
        if (m.cmd && roles.get(ws) === 'instructor') send('device', { cmd: m.cmd, ...(typeof m.to === 'string' ? { to: m.to } : {}) });
        const dev = typeof m.dev === 'string' ? { dev: m.dev } : {};
        if (m.snapshot && roles.get(ws) === 'device') { lastSnapshot = JSON.stringify({ snapshot: m.snapshot }); send('instructor', { snapshot: m.snapshot }); }
        if (typeof m.screen === 'string' && roles.get(ws) === 'device') send('instructor', { screen: m.screen, ...dev });
        if (m.printout && roles.get(ws) === 'device') {
          printouts = [m.printout, ...printouts].slice(0, 30);
          send('instructor', { printout: m.printout, ...dev });
        }
      });
      ws.on('close', () => { if (roles.get(ws) === 'device') lastSnapshot = ''; roles.delete(ws); peers(); });
    });
  });
}
