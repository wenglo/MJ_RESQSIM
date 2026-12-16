import { defineConfig, Plugin } from 'vite';
import { viteSingleFile } from 'vite-plugin-singlefile';
import type { Server } from 'node:http';
import { resolve } from 'node:path';
import { attachRelay } from './relay.ts';

/** Relay für die Instruktorensteuerung (relay.ts) im Entwicklungs- und Vorschauserver; /monitor wie beim Hub */
function simRelay(): Plugin {
  return {
    name: 'sim-relay',
    configureServer: (s) => {
      attachRelay(s.httpServer as Server | null);
      s.middlewares.use((req, _res, next) => {
        if (req.url && /^\/monitor\/?(\?|$)/.test(req.url)) req.url = '/index.html' + req.url.replace(/^\/monitor\/?/, '');
        next();
      });
    },
    configurePreviewServer: (s) => attachRelay(s.httpServer as Server | null),
  };
}

/** Seiten für den Hub (apps/resqsim-hub) bzw. Cloudflare: alle Seiten, normale Assets */
const PAGES = {
  index: resolve(import.meta.dirname, 'index.html'),
  instructor: resolve(import.meta.dirname, 'instructor.html'),
  audience: resolve(import.meta.dirname, 'audience.html'),
  center: resolve(import.meta.dirname, 'center.html'),
  camera: resolve(import.meta.dirname, 'camera.html'),
};
/** Im Dev-Modus Medien/API/Bühne an einen laufenden Hub weiterreichen (python -m resqsim_hub) */
const HUB = process.env.RESQSIM_HUB ?? 'http://localhost:8000';
const hubProxy = { '/media': HUB, '/api': HUB, '/hub': { target: HUB.replace(/^http/, 'ws'), ws: true } };

// Build: Geräteseite als Einzeldatei (läuft offline, auch per Doppelklick); instructor.html braucht den Server.
// build:web (--mode web): alle Seiten nach dist-web – die liefert der Hub aus.
// Bisheriges Ziel aus Vite 5 beibehalten, damit die Offline-Datei auch auf älteren iPads (Safari 14) läuft
const TARGET = ['es2020', 'edge88', 'firefox78', 'chrome87', 'safari14'];
export default defineConfig(({ command, mode }) => ({
  plugins: command === 'build' ? (mode === 'web' ? [] : [viteSingleFile()]) : [simRelay()],
  build: mode === 'web'
    ? { target: TARGET, outDir: 'dist-web', emptyOutDir: true, chunkSizeWarningLimit: 700, rollupOptions: { input: PAGES } }
    : { target: TARGET },
  // allowedHosts: Zugriff über einen Tunnel (z. B. Cloudflare Quick Tunnel) für Tests außerhalb des WLANs
  server: { host: true, port: 5173, allowedHosts: ['.trycloudflare.com'], proxy: hubProxy },
  preview: { host: true, port: 4173, allowedHosts: ['.trycloudflare.com'] },
}));
