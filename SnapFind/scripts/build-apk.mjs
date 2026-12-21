// build-apk.mjs
//
// Build the signed release APK (arm64) with the right environment:
// 1. Supabase credentials from .env.supabase.local (git-ignored) if present —
//    baked into the Rust binary via option_env! (commands/auth.rs). Without
//    them the build still succeeds; cloud sign-in stays unconfigured and the
//    on-device local account flow is used. Values are never printed.
// 2. Release signing from %LOCALAPPDATA%\Android\snapfind\ (keystore +
//    password file created by the developer machine setup) if present.
// 3. The aarch64 QR-sidecar stub tauri-build validates at compile time.
// Then runs: tauri android build --apk --target aarch64 --ci

import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import {
  copyFileSync,
  existsSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  statSync,
  writeFileSync,
} from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const env = { ...process.env };

// --- 1. Supabase credentials -------------------------------------------------
const envFile = join(root, '.env.supabase.local');
if (existsSync(envFile)) {
  for (const line of readFileSync(envFile, 'utf8').split(/\r?\n/)) {
    const match = /^\s*([A-Za-z_][A-Za-z0-9_]*)\s*=\s*(.*?)\s*$/.exec(line);
    if (!match) continue;
    const [, key, rawValue] = match;
    // Only SnapFind/Supabase settings cross into the build environment; an
    // unrelated variable in this file must not leak into the child process.
    if (!key.startsWith('SNAPFIND_') && !key.startsWith('SUPABASE_')) continue;
    const value = rawValue.replace(/^["']|["']$/g, '');
    if (value) env[key] = value;
  }
  // Alias legacy names so both resolution paths see the same pair.
  if (env.SUPABASE_URL && !env.SNAPFIND_SUPABASE_URL) env.SNAPFIND_SUPABASE_URL = env.SUPABASE_URL;
  if (env.SUPABASE_ANON_KEY && !env.SNAPFIND_SUPABASE_ANON_KEY)
    env.SNAPFIND_SUPABASE_ANON_KEY = env.SUPABASE_ANON_KEY;
  console.log('build-apk: Supabase config loaded from .env.supabase.local');
} else if (env.SNAPFIND_SUPABASE_URL || process.env.SUPABASE_URL) {
  console.log('build-apk: Supabase config from environment');
} else {
  console.log(
    'build-apk: no Supabase credentials found — cloud sign-in unconfigured (local accounts still work).',
  );
  console.log('         copy .env.example to .env.supabase.local to enable it.');
}

// --- 2. Release signing --------------------------------------------------------
const localAppData = process.env.LOCALAPPDATA || '';
const ksDir = join(localAppData, 'Android', 'snapfind');
const keystore = join(ksDir, 'snapfind-release.keystore');
const passwordFile = join(ksDir, 'keystore-password.txt');
if (!env.SNAPFIND_KEYSTORE && existsSync(keystore) && existsSync(passwordFile)) {
  const password = readFileSync(passwordFile, 'utf8').trim();
  env.SNAPFIND_KEYSTORE = keystore;
  env.SNAPFIND_KEYSTORE_PASSWORD = password;
  env.SNAPFIND_KEY_ALIAS = env.SNAPFIND_KEY_ALIAS || 'snapfind';
  env.SNAPFIND_KEY_PASSWORD = env.SNAPFIND_KEY_PASSWORD || password;
  console.log(`build-apk: release signing enabled (${keystore})`);
} else {
  console.log('build-apk: SNAPFIND_KEYSTORE not set — release APK will be unsigned.');
}

// --- 3. Android sidecar stub ---------------------------------------------------
const stub = join(root, 'src-tauri', 'binaries', 'snapfind-qr-sidecar-aarch64-linux-android');
if (!existsSync(stub)) {
  mkdirSync(dirname(stub), { recursive: true });
  writeFileSync(stub, '#!/bin/sh\nexec node "$(dirname "$0")/sidecar-dist/index.js" "$@"\n');
  console.log('build-apk: staged aarch64 sidecar stub');
}
// `bundle.resources` glob (../sidecar/dist/**/*) is also validated at compile
// time. On a fresh checkout/CI runner the real sidecar build never ran, so
// dist/ does not exist and tauri-build fails with "glob pattern
// ../sidecar/dist/**/* path not found" (seen in CI run 50718419454). Stage
// the same .gitkeep placeholder as `build-sidecar --stub` when dist is
// missing/empty; a real dist tree is left untouched.
const sidecarDist = join(root, 'sidecar', 'dist');
if (!existsSync(sidecarDist) || readdirSync(sidecarDist).length === 0) {
  mkdirSync(sidecarDist, { recursive: true });
  writeFileSync(join(sidecarDist, '.gitkeep'), '');
  console.log(
    'build-apk: staged sidecar/dist placeholder (run npm run build:sidecar for the real tree)',
  );
}

// --- 4. Build --------------------------------------------------------------------
const args = ['run', 'tauri', '--', 'android', 'build', '--apk', '--target', 'aarch64', '--ci'];
const result =
  process.platform === 'win32'
    ? spawnSync('cmd.exe', ['/c', 'npm', ...args], { cwd: root, env, stdio: 'inherit' })
    : spawnSync('npm', args, { cwd: root, env, stdio: 'inherit' });
if (result.status !== 0) {
  process.exit(result.status ?? 1);
}

// --- 5. Stage into Release/ ------------------------------------------------------
// `tauri android build` drops the APK deep inside gen/android (path varies
// with ABI/universal layout); staging is what puts it in Release/ under the
// versioned name used for GitHub releases. Without this step CI uploaded
// `Release/*.apk` from an empty folder and stayed green.
function findApks(dir) {
  if (!existsSync(dir)) return [];
  const found = [];
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const path = join(dir, entry.name);
    if (entry.isDirectory()) found.push(...findApks(path));
    else if (entry.isFile() && entry.name.endsWith('.apk')) found.push(path);
  }
  return found;
}

const apkRoot = join(root, 'src-tauri', 'gen', 'android', 'app', 'build', 'outputs', 'apk');
const apks = findApks(apkRoot)
  .map((path) => ({ path, mtime: statSync(path).mtimeMs }))
  .sort((a, b) => b.mtime - a.mtime)
  .map((x) => x.path);
const signed = apks.find((p) => !p.endsWith('-unsigned.apk'));
const apk = signed ?? apks[0];
if (!apk) {
  console.error(`build-apk: no APK found under ${apkRoot} after a successful build`);
  process.exit(1);
}

const isUnsigned = apk.endsWith('-unsigned.apk');
const requireSigned = env.SNAPFIND_REQUIRE_SIGNED_APK === '1';
if (isUnsigned && requireSigned) {
  console.error(
    'build-apk: SNAPFIND_REQUIRE_SIGNED_APK=1 but the APK is unsigned. ' +
      'Configure SNAPFIND_KEYSTORE* (see BUILD_GUIDE.md) — refusing to stage it as a release.',
  );
  process.exit(1);
}

const version = JSON.parse(readFileSync(join(root, 'package.json'), 'utf8')).version;
const releaseDir = join(resolve(root, '..'), 'Release');
mkdirSync(releaseDir, { recursive: true });
const dest = join(releaseDir, `SnapFind-v${version}-arm64.apk`);
copyFileSync(apk, dest);
const hash = createHash('sha256').update(readFileSync(dest)).digest('hex');
console.log(`build-apk: staged ${dest} (${isUnsigned ? 'UNSIGNED' : 'signed'})`);
console.log(`  source: ${apk}`);
console.log(`  sha256: ${hash}`);
