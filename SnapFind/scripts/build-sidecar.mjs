// build-sidecar.mjs
//
// Builds the SnapFind QR sidecar (TypeScript -> JS) and stages it where
// Tauri's `externalBin` expects it.
//
// WHY a launcher instead of copying dist/index.js straight to the binary name:
// `externalBin` in tauri.conf.json is `binaries/snapfind-qr-sidecar`, and
// tauri-build resolves it to `binaries/snapfind-qr-sidecar-<target-triple>`
// (with `.exe` appended on Windows). A Node ESM script is NOT a native
// executable, so we cannot just copy it there. Instead we write a tiny
// shell/batch launcher at that exact path that execs `node` with the copied
// `index.js`, and we copy the whole compiled dist tree to
// `binaries/sidecar-dist/`. Tauri only checks for the file's existence and
// copies it into the bundle; the filesystem-level check is satisfied, and the
// launcher makes the file actually runnable as the sidecar process.
//
// Dependency-free: Node builtins only, no npm packages, no global tsc.

import { spawnSync } from 'node:child_process';
import { cpSync, chmodSync, existsSync, mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const scriptsDir = dirname(fileURLToPath(import.meta.url));
const root = join(scriptsDir, '..');
const sidecarDir = join(root, 'sidecar');
const binariesDir = join(root, 'src-tauri', 'binaries');
const sidecarDistDir = join(binariesDir, 'sidecar-dist');

// --- Target triple detection -------------------------------------------------
// Tauri appends `.exe` to the sidecar name on Windows; the triples below are
// the ones Tauri produces for the current platform/arch.
function targetTriple() {
  const { platform, arch } = process;
  if (platform === 'win32')
    return arch === 'arm64' ? 'aarch64-pc-windows-msvc' : 'x86_64-pc-windows-msvc';
  if (platform === 'darwin')
    return arch === 'arm64' ? 'aarch64-apple-darwin' : 'x86_64-apple-darwin';
  if (platform === 'linux')
    return arch === 'arm64' ? 'aarch64-unknown-linux-gnu' : 'x86_64-unknown-linux-gnu';
  throw new Error(`Unsupported platform/arch: ${platform}/${arch}`);
}

// --- Stub mode ---------------------------------------------------------------
// `--stub` writes ONLY the launcher, and does not compile anything.
//
// WHY this mode has to exist: Tauri's build script validates `bundle.externalBin`
// at *compile* time, so `cargo check`, `cargo test` and `cargo clippy` all fail
// with "resource path `binaries/snapfind-qr-sidecar-<triple>` doesn't exist"
// unless the file is present. The real artifact is a build output and must not
// be committed, and requiring a full sidecar `npm ci` + `tsc` just to run
// `cargo check` is unreasonable. This writes an inert placeholder with the exact
// name tauri-build looks for, so Rust-only work needs no sidecar toolchain.
// Never bundle from a stub: `build:nsis`/`build:portable`/`build:release` always
// run the real build, which overwrites this file.
const stubOnly = process.argv.includes('--stub');

function writeLauncher(launcherPath) {
  let launcher;
  if (process.platform === 'win32') {
    launcher = [
      '@echo off',
      'setlocal',
      'node "%~dp0sidecar-dist\\index.js" %*',
      'exit /b %errorlevel%',
      '',
    ].join('\r\n');
  } else {
    launcher = ['#!/bin/sh', 'exec node "$(dirname "$0")/sidecar-dist/index.js" "$@"', ''].join(
      '\n',
    );
  }
  writeFileSync(launcherPath, launcher);
  if (process.platform !== 'win32') chmodSync(launcherPath, 0o755);
}

function launcherPath() {
  const triple = targetTriple();
  const name = `snapfind-qr-sidecar-${triple}${process.platform === 'win32' ? '.exe' : ''}`;
  return join(binariesDir, name);
}

if (stubOnly) {
  mkdirSync(binariesDir, { recursive: true });
  const target = launcherPath();
  writeLauncher(target);
  // `bundle.resources` is ALSO validated at compile time:
  //   glob pattern ../sidecar/dist/**/* path not found or didn't match any files.
  // So the glob has to resolve too, not just `externalBin`.
  mkdirSync(join(sidecarDir, 'dist'), { recursive: true });
  const resourcePlaceholder = join(sidecarDir, 'dist', '.gitkeep');
  if (!existsSync(resourcePlaceholder)) writeFileSync(resourcePlaceholder, '');
  console.log(`build-sidecar: STUB written -> ${target}`);
  console.log('  (placeholder only -- run without --stub before building a bundle)');
  process.exit(0);
}

// --- Guard: node_modules must exist ------------------------------------------
// tsc lives inside node_modules, so a missing install fails loudly here with a
// clear message instead of a cryptic spawn error later.
if (!existsSync(join(sidecarDir, 'node_modules'))) {
  console.error(
    `build-sidecar: ${join(sidecarDir, 'node_modules')} is missing. Run \`npm install\` in sidecar/ first.`,
  );
  process.exit(1);
}

// --- Build with the local tsc ------------------------------------------------
// Use the project-local typescript binary via `node` so no global tsc is
// required (mirrors the npm script `tsc -p tsconfig.json`).
const tsc = join(sidecarDir, 'node_modules', 'typescript', 'bin', 'tsc');
const build = spawnSync(process.execPath, [tsc, '-p', 'tsconfig.json'], {
  cwd: sidecarDir,
  stdio: 'inherit',
  shell: false,
});
if (build.status !== 0) {
  console.error(
    `build-sidecar: tsc failed (exit ${build.status ?? build.error?.message ?? 'unknown'})`,
  );
  process.exit(build.status ?? 1);
}

// --- Stage the dist tree ------------------------------------------------------
// Copy the ENTIRE compiled tree (index.js + port/ + vendor/), because index.js
// imports sibling modules relative to itself at runtime; copying only index.js
// would break on import.
mkdirSync(binariesDir, { recursive: true });
// Clean first: cpSync merges, so a deleted source file would otherwise keep
// shipping inside the bundle's resources forever.
rmSync(sidecarDistDir, { recursive: true, force: true });
cpSync(join(sidecarDir, 'dist'), sidecarDistDir, { recursive: true });
// Drop the stub-mode marker so it never ships inside a real bundle.
const placeholder = join(sidecarDistDir, '.gitkeep');
if (existsSync(placeholder)) rmSync(placeholder);

// --- Write the launcher ---------------------------------------------------------
// Named exactly what tauri-build resolves for the current triple so the
// existence check passes. On Windows the file gets a `.exe` suffix (the name
// Tauri expects); inside it is a batch launcher that forwards to `node`.
const target = launcherPath();
writeLauncher(target);

// --- Summary ----------------------------------------------------------------------
console.log(`build-sidecar: OK`);
console.log(`  compiled: tsc -p sidecar/tsconfig.json (exit 0)`);
console.log(`  copied dist tree -> ${sidecarDistDir}`);
console.log(
  `  launcher wrote -> ${target} (${process.platform === 'win32' ? 'batch' : 'sh'} launcher for node)`,
);
