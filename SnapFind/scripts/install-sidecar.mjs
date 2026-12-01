#!/usr/bin/env node
/**
 * install-sidecar.mjs — install the vendored QR sidecar's own dependencies.
 *
 * WHY this exists: `sidecar/` is a separate npm package with its own
 * `package-lock.json`. `tauri.conf.json` lists
 * `bundle.externalBin: ["binaries/snapfind-qr-sidecar"]`, and that file is
 * produced by `scripts/build-sidecar.mjs`, which needs
 * `sidecar/node_modules/typescript`. Nothing installed it, so a fresh clone
 * could install the app and still fail to produce a bundle.
 *
 * Runs from the app's `postinstall` hook. Deliberately non-fatal: a failure
 * here only means the QR sidecar cannot be built, and that must not break
 * `npm ci` for the rest of the app (tests, typecheck, web-only builds).
 */

import { spawnSync } from 'node:child_process';
import { existsSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const scriptDir = dirname(fileURLToPath(import.meta.url));
const sidecarDir = join(scriptDir, '..', 'sidecar');

function warn(message) {
  console.warn(`install-sidecar: ${message}`);
  console.warn('install-sidecar: QR sidecar will not be buildable (npm run build:sidecar).');
}

// `npm ci` inside a lifecycle script recurses; skip when we are already in one.
if (
  process.env.npm_lifecycle_event === 'postinstall' &&
  process.env.SNAPFIND_SKIP_SIDECAR === '1'
) {
  process.exit(0);
}

if (!existsSync(join(sidecarDir, 'package.json'))) {
  warn(`${sidecarDir}/package.json not found — nothing to install.`);
  process.exit(0);
}

// Already installed? Reuse the lockfile-verified tree instead of reinstalling on
// every `npm ci` of the parent package.
if (existsSync(join(sidecarDir, 'node_modules', 'typescript'))) {
  console.log('install-sidecar: sidecar/node_modules already present, skipping.');
  process.exit(0);
}

const hasLock = existsSync(join(sidecarDir, 'package-lock.json'));
const args = hasLock ? ['ci', '--no-audit', '--no-fund'] : ['install', '--no-audit', '--no-fund'];

const result = spawnSync('npm', args, {
  cwd: sidecarDir,
  stdio: 'inherit',
  shell: process.platform === 'win32',
});

if (result.error) {
  warn(`could not run npm (${result.error.message}).`);
  process.exit(0);
}

if (result.status !== 0) {
  warn(`npm ${args.join(' ')} exited ${result.status ?? 'unknown'}.`);
  process.exit(0);
}

console.log('install-sidecar: OK');
