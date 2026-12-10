import { defineConfig, Plugin } from 'vite';
import { viteSingleFile } from 'vite-plugin-singlefile';
import { WebSocketServer, WebSocket } from 'ws';
import type { Server } from 'node:http';
import { resolve } from 'node:path';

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

/** Seiten für den Hub (apps/resqsim-hub) bzw. Cloudflare: alle Seiten, normale Assets */
const PAGES = {
  index: resolve(__dirname, 'index.html'),
  instructor: resolve(__dirname, 'instructor.html'),
  audience: resolve(__dirname, 'audience.html'),
  debrief: resolve(__dirname, 'debrief.html'),
  review: resolve(__dirname, 'review.html'),
  center: resolve(__dirname, 'center.html'),
};
/** Im Dev-Modus Medien/API/Bühne an einen laufenden Hub weiterreichen (python -m resqsim_hub) */
const HUB = process.env.RESQSIM_HUB ?? 'http://localhost:8000';
const hubProxy = { '/media': HUB, '/api': HUB, '/hub': { target: HUB.replace(/^http/, 'ws'), ws: true } };

// Build: Geräteseite als Einzeldatei (läuft offline, auch per Doppelklick); instructor.html braucht den Server.
// build:web (--mode web): alle Seiten nach dist-web – die liefert der Hub aus.
export default defineConfig(({ command, mode }) => ({
  plugins: command === 'build' ? (mode === 'web' ? [] : [viteSingleFile()]) : [simRelay()],
  build: mode === 'web' ? { outDir: 'dist-web', emptyOutDir: true, chunkSizeWarningLimit: 700, rollupOptions: { input: PAGES } } : {},
  // allowedHosts: Zugriff über einen Tunnel (z. B. Cloudflare Quick Tunnel) für Tests außerhalb des WLANs
  server: { host: true, port: 5173, allowedHosts: ['.trycloudflare.com'], proxy: hubProxy },
  preview: { host: true, port: 4173, allowedHosts: ['.trycloudflare.com'] },
}));
