#!/usr/bin/env node
/**
 * build-all.mjs — Build SnapFind for Android (APK) and Windows (NSIS installer +
 * portable-capable release binary), then stage everything into the repository
 * `Release/` folder. Each package is staged under one canonical name:
 * `snapfind.exe` (release binary) and `snapfind_<version>_x64-setup.exe`
 * (installer).
 *
 * This is a thin orchestrator: it delegates to the single-purpose scripts
 * so there is exactly one implementation of each build:
 *   - Windows: `npm run build:release`
 *     (sidecar + `tauri build --bundles nsis` + allow-listed copy to Release/
 *     with SHA256SUMS.txt)
 *   - Android: `npm run build:apk`
 *     (Supabase env + keystore signing when configured +
 *     `tauri android build --apk --target aarch64 --ci`, then copies the
 *     signed APK to Release/SnapFind-v<version>-arm64.apk)
 *
 * Any failed step aborts with a non-zero exit — artifacts from a previous
 * build are never reported as this run's output.
 *
 * Prerequisites (install once):
 *   - Node.js + npm: `npm ci` (run in SnapFind/)
 *   - Rust 1.85+ with Android targets:
 *       rustup target add aarch64-linux-android armv7-linux-androideabi x86_64-linux-android
 *   - Android SDK: ANDROID_HOME / ANDROID_SDK_ROOT set, JDK 17+
 *   - Windows: Visual Studio Build Tools (MSVC + Windows SDK) for link.exe/rc.exe
 *
 * Usage (from SnapFind/):
 *   node scripts/build-all.mjs
 *
 * Environment overrides:
 *   SKIP_ANDROID       — set to "1" to skip the APK build
 *   SKIP_WINDOWS       — set to "1" to skip the Windows builds
 */

import { execSync } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, readdirSync, statSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const scriptDir = dirname(fileURLToPath(import.meta.url));
const appDir = resolve(scriptDir, '..');
const repoRoot = resolve(appDir, '..');
const releaseDir = join(repoRoot, 'Release');

const skipAndroid = process.env.SKIP_ANDROID === '1';
const skipWindows = process.env.SKIP_WINDOWS === '1';

function sh(cmd) {
  console.log(`$ ${cmd}`);
  execSync(cmd, { stdio: 'inherit', cwd: appDir, shell: true });
}

function sha256(p) {
  return createHash('sha256').update(readFileSync(p)).digest('hex');
}
function sizeMb(p) {
  return (statSync(p).size / (1024 * 1024)).toFixed(2) + ' MiB';
}

function listRelease() {
  console.log(`\n== Artifacts in ${releaseDir} ==`);
  if (!existsSync(releaseDir)) return;
  for (const f of readdirSync(releaseDir)
    .filter((n) => /\.(apk|exe)$/i.test(n))
    .sort()) {
    const p = join(releaseDir, f);
    console.log(`  ${f}  (${sizeMb(p)})  sha256: ${sha256(p)}`);
  }
}

function main() {
  mkdirSync(releaseDir, { recursive: true });

  if (!skipWindows) {
    console.log('\n== Building Windows NSIS installer + release binary ==');
    sh('npm run build:release');
  } else {
    console.log('\n== Skipping Windows builds (SKIP_WINDOWS=1) ==');
  }

  if (!skipAndroid) {
    console.log('\n== Building Android APK ==');
    sh('npm run build:apk');
  } else {
    console.log('\n== Skipping Android APK (SKIP_ANDROID=1) ==');
  }

  listRelease();
}

try {
  main();
} catch (err) {
  console.error(`\nbuild-all: FAILED: ${err.message}`);
  process.exit(1);
}
