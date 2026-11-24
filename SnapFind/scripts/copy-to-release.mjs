#!/usr/bin/env node
/**
 * Copies built SnapFind executables to the repository's `Release/` folder.
 *
 * Run after `npm run build:nsis` or `npm run build:portable` (or use the
 * `build:release` / `build:portable` npm scripts, which call this file).
 *
 * `Release/` is the one fixed place where a built `.exe` lives, so the user
 * never has to dig through `src-tauri/target/release/` for it. The folder is
 * git-ignored: binaries are build outputs, not source.
 *
 * Usage: node scripts/copy-to-release.mjs
 */

import { existsSync, mkdirSync, copyFileSync, readdirSync, readFileSync, statSync } from 'node:fs';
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

/** Where a built executable can be, relative to `target/release`. */
const SOURCES = [
  join(buildDir, 'bundle', 'nsis'),
  join(buildDir, 'bundle', 'portable'),
  join(buildDir, 'bundle', 'msi'),
  buildDir,
];

/**
 * Cargo writes the compiled binary to `target/release/build/<crate>/<hash>/out/`
 * and hard-links it to `target/release/<crate>.exe`. The hard link is missing
 * when the build was interrupted or the target directory was pruned, so the
 * per-crate output directory is scanned as well.
 */
const CRATE_NAME = 'snapfind';
const CRATE_OUT_DIR = join(buildDir, 'build', CRATE_NAME);

/** Only these are copied; the rest of a build directory is not an app. */
const isExecutable = (name) => /\.(exe|msi)$/i.test(name);

/** Every executable directly inside `dir` (non-recursive). */
function executablesIn(dir) {
  if (!existsSync(dir)) return [];
  return readdirSync(dir)
    .filter((name) => isExecutable(name))
    .map((name) => join(dir, name))
    .filter((path) => statSync(path).isFile());
}

/**
 * The compiled app binary from `target/release/build/<crate>/<hash>/out/`.
 *
 * That directory also holds cargo's own machinery (`build_script_build.exe`)
 * and the test harnesses (`<crate>-<hash>.exe`), which are not the app. Only
 * the binary named exactly after the crate is copied.
 */
function appBinaryFromCrateOut() {
  if (!existsSync(CRATE_OUT_DIR)) return [];
  const found = [];
  for (const hash of readdirSync(CRATE_OUT_DIR)) {
    const candidate = join(CRATE_OUT_DIR, hash, 'out', `${CRATE_NAME}.exe`);
    if (existsSync(candidate) && statSync(candidate).isFile()) {
      found.push(candidate);
    }
  }
  return found;
}

if (!existsSync(releaseDir)) {
  mkdirSync(releaseDir, { recursive: true });
  console.log(`Created Release directory: ${releaseDir}`);
}

if (!existsSync(buildDir)) {
  console.error(`Build directory not found: ${buildDir}`);
  console.error('Run `npm run build:nsis` (or `npm run build:release`) first.');
  process.exit(1);
}

const sha256 = (path) => createHash('sha256').update(readFileSync(path)).digest('hex');

let copied = 0;
const candidates = [
  ...SOURCES.flatMap((dir) => executablesIn(dir)),
  ...appBinaryFromCrateOut(),
];

// The same binary can be found twice (once as the hard link in
// `target/release`, once in the crate output directory); handle each
// destination name once.
const handled = new Set();

for (const src of candidates) {
  const name = src.split(/[\\/]/).pop();
  // `target/release` also holds build intermediates (`*.exe` for the
  // bundler). Only a real file is worth copying.
  if (!statSync(src).isFile()) continue;
  if (handled.has(name)) continue;
  handled.add(name);
  // The NSIS installer is already named `*-setup.exe`; keep every name as
  // it is so the user can tell the installer from the app.
  const dest = join(releaseDir, name);
  // Compare the content, not the size. Bundling patches the bundle-type
  // information into the binary in place, so the file can keep its length
  // while every byte after the patch differs — a size check called that
  // "unchanged" and left the previous build in place.
  const sourceHash = sha256(src);
  if (existsSync(dest) && sha256(dest) === sourceHash) {
    console.log(`Unchanged: ${name}`);
    continue;
  }
  try {
    copyFileSync(src, dest);
    const stats = statSync(dest);
    console.log(
      `Copied: ${name} (${(stats.size / 1024 / 1024).toFixed(2)} MB)\n  sha256: ${sourceHash}`,
    );
    copied += 1;
  } catch (err) {
    console.error(`Failed to copy ${name}: ${err.message}`);
  }
}

if (copied === 0) {
  if (handled.size > 0) {
    // Everything was already in place — that is a success, not a failure.
    console.log(`\nDone. ${handled.size} executable(s) already up to date in ${releaseDir}`);
    process.exit(0);
  }
  console.error('No .exe or .msi files found to copy.');
  console.error('Run `npm run build:nsis` (or `npm run build:release`) first.');
  process.exit(1);
}

console.log(`\nDone. ${copied} executable(s) copied to ${releaseDir}`);
