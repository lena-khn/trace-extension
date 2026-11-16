import { resolve } from 'node:path';
import { defineConfig } from 'vite';

// The cancel engine's content script, built on its own: chrome.scripting.executeScript injects files
// as classic scripts, so it must be one self-contained file with no imports (dist/cancel-engine.js).
export default defineConfig({
  // Don't copy public/ again: that would overwrite the manifest the main build finished.
  publicDir: false,
  build: {
    outDir: resolve(import.meta.dirname, 'dist'),
    emptyOutDir: false,
    target: 'chrome121',
    lib: {
      entry: resolve(import.meta.dirname, 'src/cancel/engine/content.ts'),
      formats: ['iife'],
      name: 'TraceCancelEngine',
      fileName: () => 'cancel-engine.js',
    },
  },
});
