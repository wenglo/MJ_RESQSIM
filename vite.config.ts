// Baut und liefert alle Browser-Seiten aus apps/* unter festen Adressen (QR-Codes, Links und der Hub verlassen sich darauf).
//   npm run dev        alle Seiten mit Relay /sim (Entwicklung)
//   npm run build      Monitor als Offline-Einzeldatei → dist/monitor/index.html (läuft auch per Doppelklick)
//   npm run build:web  alle Seiten → dist/web (liefert der Hub aus)
import { defineConfig, Plugin } from 'vite';
import { viteSingleFile } from 'vite-plugin-singlefile';
import type { Server } from 'node:http';
import { cpSync, existsSync, renameSync, rmSync, statSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { attachRelay } from './packages/web-shared/src/relay.ts';

const ROOT = import.meta.dirname;

/** Adresse → Seite im Repo. Die Adressen sind dieselben wie vor der Aufteilung in einzelne Apps. */
const PAGES: Record<string, string> = {
  'index.html': 'apps/monitor/index.html',
  'instructor.html': 'apps/instructor/index.html',
  'center.html': 'apps/center/index.html',
  'audience.html': 'apps/audience/index.html',
  'camera.html': 'apps/audience/camera.html',
  'observer.html': 'apps/audience/observer.html',
};
/** Statische Dateien je App (ohne Verarbeitung, unter / ausgeliefert): Sprachansagen, Home-Bildschirm-Symbole (MJ-Logo mit Band „MONITOR“/„INSTRUKTOR“) */
const PUBLIC = ['apps/monitor/public'];

/**
 * Feste Adressen: im Dev-Server werden /, /monitor, /instructor.html … auf die Seiten der Apps umgeleitet,
 * im Build werden die Seiten unter ihre Adressen verschoben; die Public-Ordner der Apps landen gemeinsam unter /.
 */
function pages(): Plugin {
  const byRepoPath = new Map(Object.entries(PAGES).map(([url, file]) => [file, url]));
  let outDir = '';
  return {
    name: 'resqsim-pages',
    enforce: 'post',
    configResolved: (c) => { outDir = resolve(c.root, c.build.outDir); },
    configureServer: (s) => {
      s.middlewares.use((req, _res, next) => {
        if (!req.url) return next();
        const [path, query] = req.url.split(/(?=\?)/);
        const page = path === '/' || /^\/monitor\/?$/.test(path) ? PAGES['index.html'] : PAGES[path.slice(1)];
        if (page) { req.url = '/' + page + (query ?? ''); return next(); }
        for (const dir of PUBLIC) {
          const file = join(ROOT, dir, decodeURIComponent(path));
          if (file.startsWith(join(ROOT, dir)) && existsSync(file) && statSync(file).isFile()) { req.url = '/' + dir + path; break; }
        }
        next();
      });
    },
    // Rolldown übernimmt umbenannte Einträge im Bundle nicht – daher nach dem Schreiben verschieben
    writeBundle: () => {
      for (const [file, url] of byRepoPath) {
        const from = join(outDir, file);
        if (existsSync(from)) renameSync(from, join(outDir, url));
      }
      rmSync(join(outDir, 'apps'), { recursive: true, force: true });
      for (const dir of PUBLIC) cpSync(join(ROOT, dir), outDir, { recursive: true });
    },
  };
}

/** Relay für die Instruktorensteuerung (relay.ts) im Entwicklungs- und Vorschauserver */
function simRelay(): Plugin {
  return {
    name: 'sim-relay',
    configureServer: (s) => attachRelay(s.httpServer as Server | null),
    configurePreviewServer: (s) => attachRelay(s.httpServer as Server | null),
  };
}

const input = (urls: string[]) => Object.fromEntries(urls.map((u) => [u.replace('.html', ''), resolve(ROOT, PAGES[u])]));

/** Im Dev-Modus Medien/API/Bühne an einen laufenden Hub weiterreichen (python -m resqsim_hub) */
const HUB = process.env.RESQSIM_HUB ?? 'http://localhost:8000';
const wsHub = { target: HUB.replace(/^http/, 'ws'), ws: true };
// „/observe“ als Muster: als einfacher Anfang würde er auch die Seite /observer.html umleiten
const hubProxy = { '/media': HUB, '/api': HUB, '/hub': wsHub, '^/observe(\\?|$)': wsHub };

// Bisheriges Ziel aus Vite 5 beibehalten, damit die Offline-Datei auch auf älteren iPads (Safari 14) läuft
const TARGET = ['es2020', 'edge88', 'firefox78', 'chrome87', 'safari14'];
export default defineConfig(({ command, mode }) => ({
  publicDir: false,
  plugins: command === 'build'
    ? (mode === 'web' ? [pages()] : [viteSingleFile(), pages()])
    : [simRelay(), pages()],
  build: mode === 'web'
    ? { target: TARGET, outDir: 'dist/web', emptyOutDir: true, chunkSizeWarningLimit: 700, rollupOptions: { input: input(Object.keys(PAGES)) } }
    : { target: TARGET, outDir: 'dist/monitor', emptyOutDir: true, rollupOptions: { input: input(['index.html']) } },
  // Nur die Seiten nach Abhängigkeiten durchsuchen (nicht reference/, dist/ …)
  optimizeDeps: { entries: Object.values(PAGES) },
  // allowedHosts: Zugriff über einen Tunnel (z. B. Cloudflare Quick Tunnel) für Tests außerhalb des WLANs
  server: { host: true, port: 5173, allowedHosts: ['.trycloudflare.com'], proxy: hubProxy },
  preview: { host: true, port: 4173, allowedHosts: ['.trycloudflare.com'] },
}));
