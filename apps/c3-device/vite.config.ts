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
    const send = (role: string, msg: unknown) => {
      const data = JSON.stringify(msg);
      for (const [ws, r] of roles) if (r === role && ws.readyState === WebSocket.OPEN) ws.send(data);
    };
    const peers = () => send('device', { peers: [...roles.values()].filter((r) => r === 'instructor').length });
    server.on('upgrade', (req, socket, head) => {
      if (req.url !== '/sim') return; // HMR-WebSocket von Vite nicht anfassen
      wss.handleUpgrade(req, socket, head, (ws) => {
        ws.on('message', (raw) => {
          let m: { hello?: string; cmd?: unknown; snapshot?: unknown; printout?: unknown };
          try { m = JSON.parse(String(raw)); } catch { return; }
          if (m.hello) {
            roles.set(ws, m.hello);
            peers();
            if (m.hello === 'instructor' && printouts.length) ws.send(JSON.stringify({ printouts }));
            return;
          }
          if (m.cmd && roles.get(ws) === 'instructor') send('device', { cmd: m.cmd });
          if (m.snapshot && roles.get(ws) === 'device') send('instructor', { snapshot: m.snapshot });
          if (m.printout && roles.get(ws) === 'device') {
            printouts = [m.printout, ...printouts].slice(0, 30);
            send('instructor', { printout: m.printout });
          }
        });
        ws.on('close', () => { roles.delete(ws); peers(); });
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
