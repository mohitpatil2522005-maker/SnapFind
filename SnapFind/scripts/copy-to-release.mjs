#!/usr/bin/env node
/**
 * Copies built SnapFind executables to the Release folder.
 *
 * Run after `npm run build:nsis` or `npm run build:portable`.
 *
 * Usage: node scripts/copy-to-release.mjs
 */

import { existsSync, mkdirSync, copyFileSync, readdirSync, statSync } from 'fs';
import { join, dirname } from 'path';
import { fileURLToPath } from 'url';

const __dirname = dirname(fileURLToPath(import.meta.url));
const repoRoot = join(__dirname, '..');
const targetDir = join(repoRoot, 'src-tauri', 'target', 'release', 'bundle', 'nsis');
const releaseDir = join(repoRoot, '..', 'Release');

// Ensure Release directory exists
if (!existsSync(releaseDir)) {
  mkdirSync(releaseDir, { recursive: true });
  console.log(`Created Release directory: ${releaseDir}`);
}

// Find all .exe files in the NSIS bundle directory
if (!existsSync(targetDir)) {
  console.error(`Target directory not found: ${targetDir}`);
  console.error('Run `npm run build:nsis` first.');
  process.exit(1);
}

const files = readdirSync(targetDir);
const exeFiles = files.filter((f) => f.endsWith('.exe'));

if (exeFiles.length === 0) {
  console.error('No .exe files found in target directory.');
  process.exit(1);
}

let copied = 0;
for (const file of exeFiles) {
  const srcPath = join(targetDir, file);
  const destPath = join(releaseDir, file);
  try {
    copyFileSync(srcPath, destPath);
    const stats = statSync(destPath);
    console.log(`Copied: ${file} (${(stats.size / 1024 / 1024).toFixed(2)} MB)`);
    copied++;
  } catch (err) {
    console.error(`Failed to copy ${file}: ${err.message}`);
  }
}

console.log(`\nDone. ${copied} executable(s) copied to ${releaseDir}`);