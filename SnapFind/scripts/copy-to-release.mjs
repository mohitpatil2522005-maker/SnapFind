#!/usr/bin/env node
/**
 * Copies the built SnapFind Windows executables to the repository's
 * `Release/` folder (the single fixed destination for release binaries).
 *
 * Run after the NSIS build — `npm run build:release` chains sidecar build,
 * `tauri build --bundles nsis`, then this script.
 *
 * Copies an exact allow-list for the version in `package.json` — one file
 * per desktop package, one identity per package:
 *   snapfind.exe                      the release binary (portable-capable)
 *   snapfind_<version>_x64-setup.exe  the NSIS installer, versioned name
 * plus a `SHA256SUMS.txt` covering both. The old `portable.exe` and
 * `setup.exe` aliases were byte-identical duplicates of the two files above
 * (same package, two names, two checksum lines), so they are no longer
 * staged and any leftover copies in `Release/` are removed.
 *
 * Anything else in the target directory (the QR-sidecar launcher stub,
 * bundler intermediates, installers from older versions) is deliberately
 * NOT copied: staging everything `*.exe` used to ship that junk in
 * `Release/` and, from CI, onto the GitHub release. Missing artifacts or
 * failed copies exit non-zero instead of passing silently.
 *
 * Usage: node scripts/copy-to-release.mjs
 */

import {
  existsSync,
  mkdirSync,
  copyFileSync,
  readFileSync,
  rmSync,
  statSync,
  writeFileSync,
} from 'node:fs';
import { createHash } from 'node:crypto';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const scriptDir = dirname(fileURLToPath(import.meta.url));
const appDir = resolve(scriptDir, '..');
const repoRoot = resolve(appDir, '..');
const releaseDir = join(repoRoot, 'Release');
const targetDir = process.env.CARGO_TARGET_DIR
  ? resolve(appDir, process.env.CARGO_TARGET_DIR)
  : join(appDir, 'src-tauri', 'target');
const buildDir = join(targetDir, 'release');

const version = JSON.parse(readFileSync(join(appDir, 'package.json'), 'utf8')).version;
const versionedSetup = `snapfind_${version}_x64-setup.exe`;
const nsisSetup = join(buildDir, 'bundle', 'nsis', versionedSetup);

/** [source, destination basename in Release/] pairs, in release order. */
const PLAN = [
  [join(buildDir, 'snapfind.exe'), 'snapfind.exe'],
  [nsisSetup, versionedSetup],
];

/** Retired duplicate-alias names (same bytes as a canonical artifact). */
const LEGACY_ALIASES = ['portable.exe', 'setup.exe'];

const sha256 = (path) => createHash('sha256').update(readFileSync(path)).digest('hex');

if (!existsSync(buildDir)) {
  console.error(`Build directory not found: ${buildDir}`);
  console.error('Run `npm run build:release` first.');
  process.exit(1);
}

const missing = PLAN.filter(([src]) => !existsSync(src)).map(([src]) => src);
if (missing.length > 0) {
  console.error('Missing release artifact(s):');
  for (const src of missing) console.error(`  ${src}`);
  console.error('Run `npm run build:release` (sidecar + NSIS + portable) before staging.');
  process.exit(1);
}

mkdirSync(releaseDir, { recursive: true });

const sums = [];
for (const [src, name] of PLAN) {
  const dest = join(releaseDir, name);
  const sourceHash = sha256(src);
  if (existsSync(dest) && sha256(dest) === sourceHash) {
    console.log(`Unchanged: ${name}`);
  } else {
    try {
      copyFileSync(src, dest);
    } catch (err) {
      console.error(`Failed to copy ${name}: ${err.message}`);
      process.exit(1);
    }
    const sizeMb = (statSync(dest).size / 1024 / 1024).toFixed(2);
    console.log(`Copied: ${name} (${sizeMb} MB)\n  sha256: ${sourceHash}`);
  }
  sums.push(`${sourceHash}  ${name}`);
}

for (const alias of LEGACY_ALIASES) {
  const stale = join(releaseDir, alias);
  if (existsSync(stale)) {
    rmSync(stale, { force: true });
    console.log(`Removed duplicate alias: ${alias}`);
  }
}

const sumsPath = join(releaseDir, 'SHA256SUMS.txt');
writeFileSync(sumsPath, sums.join('\n') + '\n');
console.log(`Wrote: ${sumsPath}`);
console.log(`\nDone. ${PLAN.length} package(s) staged in ${releaseDir}`);
