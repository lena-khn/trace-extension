// Builds the Chrome Web Store upload: `npm run store` (after `npm run check`).
//
// 1. Production build with the existing Vite pipeline (dist/).
// 2. Copies dist/ to release/store/ and removes the development "key" from manifest.json: the store
//    gives the item its own ID; after the first upload its public key goes into public/manifest.json
//    so local builds keep that same ID (developer.chrome.com/docs/extensions/reference/manifest/key).
// 3. Checks what the store requires (manifest at the root, name, version, description ≤ 132
//    characters, a 128 px icon, no source maps, no preview pages) and zips release/store/.
import { execFileSync } from 'node:child_process';
import { cpSync, existsSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';

const root = resolve(import.meta.dirname, '..');
const dist = join(root, 'dist');
const out = join(root, 'release', 'store');

execFileSync(process.platform === 'win32' ? 'npm.cmd' : 'npm', ['run', 'build'], { cwd: root, stdio: 'inherit', shell: process.platform === 'win32' });

// Only this script's own output: release/ also keeps the store screenshots.
rmSync(out, { recursive: true, force: true });
cpSync(dist, out, { recursive: true });

const manifestPath = join(out, 'manifest.json');
const manifest = JSON.parse(readFileSync(manifestPath, 'utf8'));
delete manifest.key;
writeFileSync(manifestPath, `${JSON.stringify(manifest, null, 2)}\n`);

const problems = [];
if (manifest.manifest_version !== 3) problems.push('manifest_version is not 3');
for (const field of ['name', 'version', 'description', 'icons']) if (!manifest[field]) problems.push(`manifest has no ${field}`);
if ((manifest.description ?? '').length > 132) problems.push('description is over 132 characters');
if (!manifest.icons?.['128'] || !existsSync(join(out, manifest.icons['128']))) problems.push('no 128 px icon file');
// The store build must point at the production Web App (VITE_TRACE_APP_URL), never a local server.
const connect = manifest.externally_connectable?.matches ?? [];
if (connect.length === 0) problems.push('no Web App address (set VITE_TRACE_APP_URL to the production https address)');
if (connect.some((m) => !m.startsWith('https://'))) problems.push(`Web App address is not https: ${connect.join(', ')}`);
const files = [];
const walk = (dir) => {
  for (const name of readdirSync(dir)) {
    const path = join(dir, name);
    if (statSync(path).isDirectory()) walk(path);
    else files.push(path.slice(out.length + 1).replaceAll('\\', '/'));
  }
};
walk(out);
if (files.some((f) => f.endsWith('.map'))) problems.push('source maps in the package');
if (files.some((f) => f.startsWith('preview/'))) problems.push('design preview pages in the package');
if (problems.length) {
  console.error(`Not packaged:\n- ${problems.join('\n- ')}`);
  process.exit(1);
}

const zip = join(root, 'release', `trace-extension-${manifest.version}.zip`);
rmSync(zip, { force: true });
if (process.platform === 'win32') {
  // Windows' own bsdtar writes a standard zip with forward-slash paths. PowerShell 5's
  // Compress-Archive writes backslashes, which the Chrome Web Store can't read.
  const tar = join(process.env.SystemRoot ?? 'C:\\Windows', 'System32', 'tar.exe');
  // Top-level names, not '.', so entries read "manifest.json" rather than "./manifest.json".
  execFileSync(tar, ['-a', '-c', '-f', zip, '-C', out, ...readdirSync(out)], { stdio: 'inherit' });
} else {
  execFileSync('zip', ['-qr', zip, '.'], { cwd: out, stdio: 'inherit' });
}
const size = (statSync(zip).size / 1024).toFixed(0);
console.log(`Store package: ${zip} (${size} KB, ${files.length} files, version ${manifest.version}, no key)`);
