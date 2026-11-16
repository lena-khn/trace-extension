import { readFileSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { loadEnv, type Plugin } from 'vite';
import { defineConfig } from 'vitest/config';
import react from '@vitejs/plugin-react';
import { externallyConnectable } from './src/lib/webApp';

/** Same default as src/lib/config.ts: the production Web App. */
const PRODUCTION_APP_URL = 'https://tracemoney.app';

const src = resolve(import.meta.dirname, 'src');
const outDir = resolve(import.meta.dirname, 'dist');

/**
 * Lets the Trace Web App (VITE_TRACE_APP_URL in .env, else https://tracemoney.app) message this extension, for "Continue as" on
 * its sign-in page. Written into dist/manifest.json at build time, so one source manifest serves the
 * local and production addresses.
 */
function webAppManifest(): Plugin {
  let mode = 'production';
  return {
    name: 'trace-web-app-manifest',
    apply: 'build',
    configResolved(config) {
      mode = config.mode;
    },
    closeBundle() {
      const env = loadEnv(mode, import.meta.dirname, 'VITE_');
      const connect = externallyConnectable(env.VITE_TRACE_APP_URL?.trim() || PRODUCTION_APP_URL);
      if (!connect) return;
      const file = resolve(outDir, 'manifest.json');
      const manifest = JSON.parse(readFileSync(file, 'utf8')) as Record<string, unknown>;
      writeFileSync(file, `${JSON.stringify({ ...manifest, externally_connectable: connect }, null, 2)}
`);
    },
  };
}

// Chrome loads dist/ as an unpacked extension. public/manifest.json is copied as is.
export default defineConfig({
  root: src,
  publicDir: resolve(import.meta.dirname, 'public'),
  // .env lives next to package.json, not in src/.
  envDir: import.meta.dirname,
  plugins: [react(), webAppManifest()],
  build: {
    outDir,
    emptyOutDir: true,
    target: 'chrome121',
    modulePreload: { polyfill: false },
    rollupOptions: {
      input: {
        popup: resolve(src, 'popup/index.html'),
        sidepanel: resolve(src, 'sidepanel/index.html'),
        admin: resolve(src, 'admin/index.html'),
        cancel: resolve(src, 'cancel/auto/index.html'),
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
