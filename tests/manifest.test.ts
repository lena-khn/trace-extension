import { describe, expect, it } from 'vitest';
import { existsSync, readFileSync } from 'node:fs';
import manifest from '../public/manifest.json';

describe('manifest', () => {
  it('is Manifest V3 with a module service worker', () => {
    expect(manifest.manifest_version).toBe(3);
    expect(manifest.background).toEqual({ service_worker: 'background.js', type: 'module' });
  });

  it('grants no website access at install; merchant sites are asked for one at a time', () => {
    expect(manifest).not.toHaveProperty('host_permissions');
    expect(manifest).not.toHaveProperty('content_scripts');
    expect(manifest.optional_host_permissions).toEqual(['https://*/*']);
    // notifications + alarms: Chrome notifications checked on an alarm (no website access).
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
