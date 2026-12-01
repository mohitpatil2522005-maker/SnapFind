#!/usr/bin/env node
/**
 * build-all.mjs — Build SnapFind for Android (APK), Windows NSIS installer
 * (setup.exe), and Windows portable executable (portable.exe), then copy all
 * artifacts into the repository Release/ folder.
 *
 * Prerequisites (install once):
 *   - Node.js + npm: npm ci  (run in SnapFind/)
 *   - Rust 1.85+ with Android targets:
 *       rustup target add aarch64-linux-android armv7-linux-androideabi x86_64-linux-android
 *   - Android SDK: ANDROID_HOME / ANDROID_SDK_ROOT set, JDK 17+
 *
 * Usage (from SnapFind/):
 *   node scripts/build-all.mjs
 *
 * Environment overrides:
 *   CARGO_TARGET_DIR   — alternate Cargo target directory
 *   SKIP_ANDROID       — set to "1" to skip the APK build
 *   SKIP_WINDOWS       — set to "1" to skip the Windows builds
 */

import { execSync } from 'node:child_process';
import { copyFileSync, existsSync, mkdirSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const scriptDir = dirname(fileURLToPath(import.meta.url));
const appDir = resolve(scriptDir, '..');
const repoRoot = resolve(appDir, '..');
const releaseDir = join(repoRoot, 'Release');

const skipAndroid = process.env.SKIP_ANDROID === '1';
const skipWindows = process.env.SKIP_WINDOWS === '1';

function sh(cmd, opts = {}) {
  console.log(`$ ${cmd}`);
  return execSync(cmd, { stdio: 'inherit', cwd: appDir, shell: true, ...opts });
}

function sha256(p) {
  return createHash('sha256').update(readFileSync(p)).digest('hex');
}
function sizeMb(p) {
  return (statSync(p).size / (1024 * 1024)).toFixed(2) + ' MiB';
}

function ensureDir(p) {
  if (!existsSync(p)) mkdirSync(p, { recursive: true });
}

function copyToRelease(src) {
  const name = src.split(/[\\/]/).pop();
  const dest = join(releaseDir, name);
  if (existsSync(dest) && statSync(dest).size === statSync(src).size) {
    console.log(`  unchanged: ${name}`);
    return;
  }
  copyFileSync(src, dest);
  console.log(`  copied: ${name} (${sizeMb(src)})  sha256: ${sha256(dest)}`);
}

async function main() {
  ensureDir(releaseDir);

  // 1. Frontend (required by all targets)
  console.log('\n== Building frontend ==');
  sh('npm run build');

  // 2. Android APK
  if (!skipAndroid) {
    console.log('\n== Building Android APK ==');
    try {
      sh('npx tauri android build');

      // Find the release APK
      const apkDir = join(
        appDir,
        'src-tauri',
        'gen',
        'android',
        'app',
        'build',
        'outputs',
        'apk',
        'release',
      );
      let apk = null;
      if (existsSync(apkDir)) {
        for (const f of readdirSync(apkDir)) {
          if (f.endsWith('.apk')) {
            apk = join(apkDir, f);
            break;
          }
        }
      }

      if (apk && existsSync(apk)) {
        console.log(`APK built: ${apk} (${sizeMb(apk)})`);
        copyToRelease(apk);
      } else {
        console.error('  warning: no release APK found after build');
      }
    } catch (err) {
      console.error(`  Android build failed: ${err.message}`);
      console.error('  (Set SKIP_ANDROID=1 to skip Android builds)');
    }
  } else {
    console.log('\n== Skipping Android APK (SKIP_ANDROID=1) ==');
  }

  // 3. Windows NSIS installer + portable
  if (!skipWindows) {
    console.log('\n== Building Windows NSIS installer ==');
    try {
      sh('npm run build:nsis');

      const targetDir = process.env.CARGO_TARGET_DIR
        ? resolve(appDir, process.env.CARGO_TARGET_DIR)
        : join(appDir, 'src-tauri', 'target');
      const releaseBundle = join(targetDir, 'release', 'bundle');
      const nsisDir = join(releaseBundle, 'nsis');

      let setupExe = null;
      if (existsSync(nsisDir)) {
        for (const f of readdirSync(nsisDir)) {
          if (/-setup\.exe$/i.test(f)) {
            setupExe = join(nsisDir, f);
            break;
          }
        }
      }

      if (setupExe && existsSync(setupExe)) {
        console.log(`NSIS installer: ${setupExe} (${sizeMb(setupExe)})`);
        copyToRelease(setupExe);
        // Also stage as setup.exe
        const setupCopy = join(releaseDir, 'setup.exe');
        if (!existsSync(setupCopy) || statSync(setupCopy).size !== statSync(setupExe).size) {
          copyFileSync(setupExe, setupCopy);
          console.log(
            `  staged as: setup.exe (${sizeMb(setupCopy)})  sha256: ${sha256(setupCopy)}`,
          );
        }
      } else {
        console.error('  warning: no NSIS setup.exe found after build');
      }

      console.log('\n== Building Windows portable executable ==');
      sh('node scripts/build-portable.mjs');

      const portableDir = join(releaseBundle, 'portable');
      const portableExe = join(portableDir, 'portable.exe');
      if (existsSync(portableExe)) {
        console.log(`Portable: ${portableExe} (${sizeMb(portableExe)})`);
        copyToRelease(portableExe);
        // Also stage as portable.exe
        const portableCopy = join(releaseDir, 'portable.exe');
        if (
          !existsSync(portableCopy) ||
          statSync(portableCopy).size !== statSync(portableExe).size
        ) {
          copyFileSync(portableExe, portableCopy);
          console.log(
            `  staged as: portable.exe (${sizeMb(portableCopy)})  sha256: ${sha256(portableCopy)}`,
          );
        }
      } else {
        console.error('  warning: no portable.exe found after build');
      }
    } catch (err) {
      console.error(`  Windows build failed: ${err.message}`);
      console.error('  (Set SKIP_WINDOWS=1 to skip Windows builds)');
    }
  } else {
    console.log('\n== Skipping Windows builds (SKIP_WINDOWS=1) ==');
  }

  console.log(`\n== All artifacts staged in ${releaseDir} ==`);
  for (const f of readdirSync(releaseDir).filter((n) => /\.(apk|exe)$/i.test(n))) {
    const p = join(releaseDir, f);
    console.log(`  ${f}  (${sizeMb(p)})  sha256: ${sha256(p)}`);
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
