import { defineConfig } from 'vite';
import { viteSingleFile } from 'vite-plugin-singlefile';

// Einzeldatei-Build: läuft offline, ohne Server, auch direkt per Doppelklick.
export default defineConfig({ plugins: [viteSingleFile()] });
