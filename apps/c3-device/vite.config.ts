import { defineConfig, Plugin } from 'vite';
import { viteSingleFile } from 'vite-plugin-singlefile';
import { WebSocketServer, WebSocket } from 'ws';
import type { Server } from 'node:http';

/**
 * Lokaler Relay für die Instruktorensteuerung (Masterprompt §8/§22):
 * Gerät und Instruktor-Geräte verbinden sich per WebSocket auf /sim desselben Servers.
 * Befehle gehen Instruktor → Gerät, Zustandsmeldungen Gerät → Instruktoren. Keine Cloud.
 */
function simRelay(): Plugin {
  const attach = (server: Server | null) => {
    if (!server) return;
    const wss = new WebSocketServer({ noServer: true });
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
      wss.handleUpgrade(req, socket, head, (ws) => {
        ws.on('message', (raw) => {
          let m: { hello?: string; cmd?: unknown; to?: unknown; dev?: unknown; snapshot?: unknown; printout?: unknown; screen?: unknown };
          try { m = JSON.parse(String(raw)); } catch { return; }
          if (m.hello) {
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
  };
  return {
    name: 'sim-relay',
    configureServer: (s) => attach(s.httpServer as Server | null),
    configurePreviewServer: (s) => attach(s.httpServer as Server | null),
  };
}

// Build: Geräteseite als Einzeldatei (läuft offline, auch per Doppelklick); instructor.html braucht den Server.
export default defineConfig(({ command }) => ({
  plugins: command === 'build' ? [viteSingleFile()] : [simRelay()],
  // allowedHosts: Zugriff über einen Tunnel (z. B. Cloudflare Quick Tunnel) für Tests außerhalb des WLANs
  server: { host: true, port: 5173, allowedHosts: ['.trycloudflare.com'] },
  preview: { host: true, port: 4173, allowedHosts: ['.trycloudflare.com'] },
}));
