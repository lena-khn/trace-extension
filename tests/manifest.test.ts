import { describe, expect, it } from 'vitest';
import { existsSync, readFileSync } from 'node:fs';
import manifest from '../public/manifest.json';

describe('manifest', () => {
  it('is Manifest V3 with a module service worker', () => {
    expect(manifest.manifest_version).toBe(3);
    expect(manifest.background).toEqual({ service_worker: 'background.js', type: 'module' });
  });

  it('asks for no website access up front; merchant sites only when the user starts an automatic cancel', () => {
    expect(manifest).not.toHaveProperty('host_permissions');
    expect(manifest).not.toHaveProperty('content_scripts');
    // Optional, per merchant, requested from the user's click in the Cancel window (src/cancel/auto).
    // The Chrome Web Store rejects unused permissions: release this only with a tested, signed script.
    expect(manifest.optional_host_permissions.length).toBe(14);
    // scripting: injects the bundled cancel engine into the tab Trace opened (no remote code).
    expect([...manifest.permissions].sort()).toEqual(['alarms', 'identity', 'notifications', 'scripting', 'sidePanel', 'storage']);
  });

  it('declares the Trace icon at every size Chrome and the Web Store use, and each file exists', () => {
    expect(Object.keys(manifest.icons)).toEqual(['16', '32', '48', '128']);
    for (const [size, path] of Object.entries(manifest.icons)) {
      const file = new URL(`../public/${path}`, import.meta.url);
      expect(existsSync(file)).toBe(true);
      // PNG width and height are bytes 16-23 of the file.
      const png = readFileSync(file);
      expect([png.readUInt32BE(16), png.readUInt32BE(20)]).toEqual([Number(size), Number(size)]);
    }
    expect(manifest.action.default_icon).toEqual({ '16': 'icons/icon16.png', '32': 'icons/icon32.png' });
  });

  it('keeps the supplied logo file unchanged', () => {
    const logo = readFileSync(new URL('../public/icons/logo.svg', import.meta.url), 'utf8');
    expect(logo).toContain('viewBox="0 0 46 31"');
    expect(logo.match(/<path /g)).toHaveLength(7);
  });
});

describe('Trace Web App messaging', () => {
  it('lets only the Web App’s own https origin (or a local dev server) message the extension', async () => {
    const { externallyConnectable, webAppOrigin, asWebAppMessage } = await import('../src/lib/webApp');
    expect(externallyConnectable('https://app.example.com/some/path')).toEqual({ matches: ['https://app.example.com/*'] });
    expect(externallyConnectable('http://localhost:8082')).toEqual({ matches: ['http://localhost:8082/*'] });
    expect(externallyConnectable('http://app.example.com')).toBeNull();
    expect(externallyConnectable('')).toBeNull();
    expect(webAppOrigin('not a url')).toBeNull();
    expect(asWebAppMessage({ type: 'trace:handoff' })).toEqual({ type: 'trace:handoff' });
    expect(asWebAppMessage({ type: 'trace:check-notifications' })).toBeNull();
    expect(asWebAppMessage(null)).toBeNull();
  });

  it('the source manifest has no externally_connectable; the build adds the configured one', () => {
    expect(manifest).not.toHaveProperty('externally_connectable');
  });
});
