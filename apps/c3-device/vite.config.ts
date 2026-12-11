import { defineConfig, Plugin } from 'vite';
import { viteSingleFile } from 'vite-plugin-singlefile';
import type { Server } from 'node:http';
import { attachRelay } from './relay.ts';

/** Relay für die Instruktorensteuerung (relay.ts) im Entwicklungs- und Vorschauserver */
function simRelay(): Plugin {
  return {
    name: 'sim-relay',
    configureServer: (s) => attachRelay(s.httpServer as Server | null),
    configurePreviewServer: (s) => attachRelay(s.httpServer as Server | null),
  };
}

// Build: Geräteseite als Einzeldatei (läuft offline, auch per Doppelklick); instructor.html braucht den Server.
export default defineConfig(({ command }) => ({
  plugins: command === 'build' ? [viteSingleFile()] : [simRelay()],
  // Bisheriges Ziel aus Vite 5 beibehalten, damit die Offline-Datei auch auf älteren iPads (Safari 14) läuft
  build: { target: ['es2020', 'edge88', 'firefox78', 'chrome87', 'safari14'] },
  // allowedHosts: Zugriff über einen Tunnel (z. B. Cloudflare Quick Tunnel) für Tests außerhalb des WLANs
  server: { host: true, port: 5173, allowedHosts: ['.trycloudflare.com'] },
  preview: { host: true, port: 4173, allowedHosts: ['.trycloudflare.com'] },
}));
