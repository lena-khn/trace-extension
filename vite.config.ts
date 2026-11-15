import { resolve } from 'node:path';
import { defineConfig } from 'vitest/config';
import react from '@vitejs/plugin-react';

const src = resolve(import.meta.dirname, 'src');

// Chrome loads dist/ as an unpacked extension. public/manifest.json is copied as is.
export default defineConfig({
  root: src,
  publicDir: resolve(import.meta.dirname, 'public'),
  // .env lives next to package.json, not in src/.
  envDir: import.meta.dirname,
  plugins: [react()],
  build: {
    outDir: resolve(import.meta.dirname, 'dist'),
    emptyOutDir: true,
    target: 'chrome121',
    modulePreload: { polyfill: false },
    rollupOptions: {
      input: {
        popup: resolve(src, 'popup/index.html'),
        sidepanel: resolve(src, 'sidepanel/index.html'),
        admin: resolve(src, 'admin/index.html'),
        background: resolve(src, 'background/index.ts'),
      },
      output: {
        // The manifest points at background.js, so it needs a stable name.
        entryFileNames: (chunk) =>
          chunk.name === 'background' ? 'background.js' : 'assets/[name]-[hash].js',
      },
    },
  },
  test: {
    root: import.meta.dirname,
    include: ['tests/**/*.test.ts'],
  },
});
