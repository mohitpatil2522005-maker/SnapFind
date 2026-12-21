// Produces `portable.exe` from the release build produced by the repo's existing
// Tauri bundle configuration.
//
// Tauri v2 has no "portable" bundle target (`--bundles` only accepts `msi` and
// `nsis`), so a portable build is the release binary itself: the frontend assets
// and icons are embedded into the executable by `tauri-build`, and there are no
// `bundle.resources` entries, so the exe runs from any folder with no
// installation step.
//
// Usage: node scripts/build-portable.mjs

import { copyFileSync, existsSync, mkdirSync, readFileSync, readdirSync, statSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const scriptDir = dirname(fileURLToPath(import.meta.url));
const appDir = resolve(scriptDir, '..');
const targetDir = process.env.CARGO_TARGET_DIR
  ? resolve(appDir, process.env.CARGO_TARGET_DIR)
  : join(appDir, 'src-tauri', 'target');
const releaseDir = join(targetDir, 'release');
const sourceExe = join(releaseDir, 'snapfind.exe');
const outDir = join(releaseDir, 'bundle', 'portable');
const outExe = join(outDir, 'portable.exe');

if (!existsSync(sourceExe)) {
  console.error(
    `Missing ${sourceExe}.\n` +
      'Run the release build first:  npm run tauri build -- --bundles nsis',
  );
  process.exit(1);
}

mkdirSync(outDir, { recursive: true });
copyFileSync(sourceExe, outExe);

const sha256 = (p) => createHash('sha256').update(readFileSync(p)).digest('hex');
const sizeMb = (p) => (statSync(p).size / (1024 * 1024)).toFixed(2);

console.log(`portable.exe written: ${outExe}`);
console.log(`  size:   ${sizeMb(outExe)} MiB`);
console.log(`  sha256: ${sha256(outExe)}`);
console.log(`  source: ${sourceExe} (${sizeMb(sourceExe)} MiB)`);

// Also find the NSIS setup executable and copy it to setup.exe.
// The name carries the version and the target architecture
// ("snapfind_0.2.0_x64-setup.exe"), so it is looked up instead of hardcoded —
// a version bump used to silently skip this step. The installer matching the
// package.json version wins; with several candidates and no version match,
// fail loudly instead of staging a stale installer under the new name.
const nsisDir = join(releaseDir, 'bundle', 'nsis');
const outSetup = join(releaseDir, 'bundle', 'setup.exe');
const portableSetup = join(outDir, 'setup.exe');
const version = JSON.parse(readFileSync(join(appDir, 'package.json'), 'utf8')).version;

const setups = existsSync(nsisDir)
  ? readdirSync(nsisDir)
      .filter((name) => name.toLowerCase().endsWith('-setup.exe'))
      .map((name) => join(nsisDir, name))
      .filter((path) => statSync(path).isFile())
      .sort()
  : [];
const nsisSetup =
  setups.find((path) => path.includes(`_${version}_`)) ??
  (setups.length === 1 ? setups[0] : undefined);

if (nsisSetup) {
  copyFileSync(nsisSetup, outSetup);
  copyFileSync(nsisSetup, portableSetup);
  console.log(`setup.exe written:    ${outSetup}`);
  console.log(`  source:  ${nsisSetup}`);
  console.log(`  size:   ${sizeMb(outSetup)} MiB`);
  console.log(`  sha256: ${sha256(outSetup)}`);
} else {
  console.error(
    `  error:  no snapfind_${version}_x64-setup.exe in the NSIS bundle (${nsisDir}) — run the NSIS build first.`,
  );
  process.exit(1);
}

console.log(
  '  note:   user data is still written to %APPDATA%\\com.mohit.snapfind (relative-config portable mode is not implemented).',
);
