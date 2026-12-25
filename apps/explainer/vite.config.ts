// Builds the explainer as one offline file (opens with a double click): dist/explainer/index.html
import { defineConfig } from 'vite';
import { viteSingleFile } from 'vite-plugin-singlefile';

export default defineConfig({
  root: import.meta.dirname,
  plugins: [viteSingleFile()],
  assetsInclude: ['**/*.bin'], // the figures
  build: { target: 'es2022', outDir: '../../dist/explainer', emptyOutDir: true, chunkSizeWarningLimit: 8000 },
  server: { port: 5180 },
});
