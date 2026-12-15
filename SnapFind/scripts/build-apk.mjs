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
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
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

// --- 4. Build --------------------------------------------------------------------
const args = ['run', 'tauri', '--', 'android', 'build', '--apk', '--target', 'aarch64', '--ci'];
const result =
  process.platform === 'win32'
    ? spawnSync('cmd.exe', ['/c', 'npm', ...args], { cwd: root, env, stdio: 'inherit' })
    : spawnSync('npm', args, { cwd: root, env, stdio: 'inherit' });
process.exit(result.status ?? 1);
