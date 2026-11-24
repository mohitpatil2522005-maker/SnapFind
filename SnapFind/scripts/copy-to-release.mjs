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
  buildDir,
];

/** Only these are copied; the rest of a build directory is not an app. */
const isExecutable = (name) => name.toLowerCase().endsWith('.exe');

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
for (const dir of SOURCES) {
  if (!existsSync(dir)) continue;
  for (const name of readdirSync(dir)) {
    if (!isExecutable(name)) continue;
    const src = join(dir, name);
    // `target/release` also holds build intermediates (`*.exe` for the
    // bundler). Only a real file is worth copying.
    if (!statSync(src).isFile()) continue;
    // The NSIS installer is already named `*-setup.exe`; keep every name as
    // it is so the user can tell the installer from the app.
    const dest = join(releaseDir, name);
    if (existsSync(dest) && statSync(dest).size === statSync(src).size) {
      console.log(`Unchanged: ${name}`);
      continue;
    }
    try {
      copyFileSync(src, dest);
      const stats = statSync(dest);
      console.log(
        `Copied: ${name} (${(stats.size / 1024 / 1024).toFixed(2)} MB)\n  sha256: ${sha256(dest)}`,
      );
      copied += 1;
    } catch (err) {
      console.error(`Failed to copy ${name}: ${err.message}`);
    }
  }
}

if (copied === 0) {
  console.error('No .exe files found to copy.');
  console.error('Run `npm run build:nsis` first.');
  process.exit(1);
}

console.log(`\nDone. ${copied} executable(s) copied to ${releaseDir}`);
