//! Android photo + folder import.
//!
//! Android's Storage Access Framework hands back `content://` URIs that Rust
//! `std::fs`/`walkdir` cannot open. `pickAndCopyAndroidFolder` opens a folder
//! picker: a plain filesystem path goes straight to `import_folder`; a
//! `content://` tree is enumerated recursively and every supported image is
//! copied into `app_data_dir/imports/` for `import_files`. Where no folder
//! picker exists, `pickAndCopyAndroidImages` picks multiple images and copies
//! each `content://` into `app_data_dir/imports/`. Originals are untouched.
//! Storage read permission must be granted (AndroidManifest). Desktop keeps the
//! folder-picker + `import_folder` path.

import { open } from '@tauri-apps/plugin-dialog';
import { readFile, writeFile, mkdir, readDir, BaseDirectory } from '@tauri-apps/plugin-fs';
import { appDataDir, join } from '@tauri-apps/api/path';
import { checkManageExternalStorage, requestManageExternalStorage } from '@/tauri/commands';

/** True on Android (Tauri WebView UA contains "Android"). */
export function isAndroid(): boolean {
  return typeof navigator !== 'undefined' && /Android/i.test(navigator.userAgent);
}

const IMAGE_EXTENSIONS = ['jpg', 'jpeg', 'png', 'webp', 'gif', 'bmp', 'tif', 'tiff'];

function safeName(uri: string, index: number): string {
  const last = uri.split('?')[0].split('/').pop() ?? '';
  const base = last.replace(/[^\w.-]+/g, '_').replace(/^_+|_+$/g, '');
  const hasExt = /\.[a-z0-9]+$/i.test(base);
  const stem = hasExt ? base : `${base || 'photo_' + index}.jpg`;
  // Ensure a supported extension so `import_files` won't skip it; `image::open`
  // still sniffs real content.
  return /\.(jpg|jpeg|png|webp|gif|bmp|tif|tiff)$/i.test(stem) ? stem : `${stem}.jpg`;
}

/**
 * On Android: open a multi-image picker, copy `content://` selections into
 * `app_data_dir/imports/`, and return absolute local paths ready for
 * `import_files`. Returns [] if the user cancels.
 */
export async function pickAndCopyAndroidImages(): Promise<string[]> {
  const picked = await open({
    multiple: true,
    directory: false,
    title: 'Choose photos to import',
    filters: [{ name: 'Images', extensions: IMAGE_EXTENSIONS }],
  });
  const uris = Array.isArray(picked) ? picked : typeof picked === 'string' ? [picked] : [];
  if (uris.length === 0) return [];

  await mkdir('imports', { recursive: true, baseDir: BaseDirectory.AppData });

  const root = (await appDataDir()).replace(/\/+$/, '');
  const sep = root.includes('\\') ? '\\' : '/';
  const out: string[] = [];

  for (let i = 0; i < uris.length; i++) {
    const uri = uris[i];
    const name = `${Date.now()}_${i}_${safeName(uri, i)}`;
    const rel = `imports/${name}`;
    const data = await readFile(uri);
    await writeFile(rel, data, { baseDir: BaseDirectory.AppData });
    out.push(`${root}${sep}imports${sep}${name}`);
  }

  return out;
}

/**
 * Result of an Android folder pick.
 * - `path`: a real filesystem folder (non-`content://`); feed straight to
 *   `import_folder` so the Rust `walkdir` import runs on it.
 * - `localCopies`: a `content://` tree whose supported images were copied into
 *   `app_data_dir/imports/`; feed the local paths to `import_files`.
 * - `null`: user cancelled or no folder picker / unreadable tree (caller falls
 *   back to `pickAndCopyAndroidImages`).
 */
export type AndroidFolderPick =
  { kind: 'path'; path: string } | { kind: 'localCopies'; paths: string[] } | null;

function stripFileScheme(uri: string): string {
  return uri.startsWith('file://') ? uri.slice('file://'.length) : uri;
}

function isSupportedImageName(name: string): boolean {
  return /\.(jpg|jpeg|png|webp|gif|bmp|tif|tiff)$/i.test(name);
}

async function copyContentTree(
  treeUri: string,
  appRoot: string,
  sep: string,
  out: string[],
  counter: { n: number },
): Promise<void> {
  const entries = await readDir(treeUri);
  for (const entry of entries) {
    const child = await join(treeUri, entry.name);
    if (entry.isDirectory) {
      await copyContentTree(child, appRoot, sep, out, counter);
      continue;
    }
    if (!entry.isFile || !isSupportedImageName(entry.name)) continue;
    const data = await readFile(child);
    const name = `${Date.now()}_${counter.n++}_${safeName(entry.name, counter.n)}`;
    const rel = `imports/${name}`;
    await writeFile(rel, data, { baseDir: BaseDirectory.AppData });
    out.push(`${appRoot}${sep}imports${sep}${name}`);
  }
}

/**
 * On Android: open a folder picker and import a whole folder.
 *
 * Tauri's Android dialog returns a `content://` tree URI (Storage Access
 * Framework), which Rust `walkdir` cannot read. We resolve it two ways:
 * a plain filesystem path is returned for `import_folder`; a `content://` tree
 * is enumerated recursively (`readDir`) and every supported image is copied to
 * `app_data_dir/imports/` for `import_files`. Storage read permission must be
 * granted (see AndroidManifest). Returns `null` when unsupported so the caller
 * can fall back to `pickAndCopyAndroidImages`.
 */
export async function pickAndCopyAndroidFolder(): Promise<AndroidFolderPick> {
  // On Android 14+, MANAGE_EXTERNAL_STORAGE is required to read arbitrary folders.
  if (isAndroid()) {
    try {
      const hasPermission = await checkManageExternalStorage();
      if (!hasPermission) {
        // Permission not granted - request it and return null to indicate the user needs to grant it
        await requestManageExternalStorage();
        return null;
      }
    } catch {
      // If permission check fails, continue anyway (may be older Android version)
    }
  }

  let picked: unknown;
  try {
    picked = await open({ directory: true, multiple: false, title: 'Choose a folder to import' });
  } catch {
    return null; // FolderPickerNotImplemented / dialog error -> caller falls back.
  }
  if (typeof picked !== 'string' || picked.length === 0) return null; // cancelled

  if (!picked.startsWith('content://')) {
    return { kind: 'path', path: stripFileScheme(picked) };
  }

  try {
    await mkdir('imports', { recursive: true, baseDir: BaseDirectory.AppData });
    const appRoot = (await appDataDir()).replace(/\/+$/, '');
    const sep = appRoot.includes('\\') ? '\\' : '/';
    const out: string[] = [];
    await copyContentTree(picked, appRoot, sep, out, { n: 0 });
    return { kind: 'localCopies', paths: out };
  } catch {
    return null; // unreadable tree -> caller falls back to photo picking.
  }
}
