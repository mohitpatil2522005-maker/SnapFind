//! Android photo + folder import.
//!
//! Android's Storage Access Framework hands back `content://` URIs that Rust
//! `std::fs`/`walkdir` cannot open. `pickAndCopyAndroidFolder` asks the native
//! `ACTION_OPEN_DOCUMENT_TREE` picker for a whole folder, the app copies every
//! supported image into app-private storage via `DocumentsContract`, and hands
//! back absolute local paths for the normal import pipeline. Where the folder
//! picker is unavailable, `pickAndCopyAndroidImages` falls back to the
//! multi-image picker. Originals are untouched.

import { open } from '@tauri-apps/plugin-dialog';
import { readFile, writeFile, mkdir, BaseDirectory } from '@tauri-apps/plugin-fs';
import { appDataDir } from '@tauri-apps/api/path';
import { androidFreeSpace, pickAndroidFolder, importAndroidFolder } from '@/tauri/commands';
import type { FolderPick, FolderImportReport } from '@/lib/db/types';

// `isAndroid` lives in `lib/platform` so the UA test has exactly one definition;
// re-exported here because this module's callers (and its test) import it from
// this path.
export { isAndroid } from '@/lib/platform';

/** Longest edge of a copied photo before it is downscaled (px). */
export const ANDROID_IMPORT_MAX_DIMENSION = 2048;
/** JPEG quality used for downscaled copies. */
export const ANDROID_IMPORT_QUALITY = 85;

/**
 * On Android: multi-image picker (`ACTION_GET_CONTENT`), copy the selected
 * `content://` URIs into `app_data_dir/imports/`, return local paths for
 * `import_files`. Returns [] if the user cancels.
 */
export async function pickAndCopyAndroidImages(): Promise<string[]> {
  const picked = await open({
    multiple: true,
    directory: false,
    title: 'Choose photos to import',
    filters: [
      { name: 'Images', extensions: ['jpg', 'jpeg', 'png', 'webp', 'gif', 'bmp', 'tif', 'tiff'] },
    ],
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

function safeName(uri: string, index: number): string {
  const segment = uri.split('?')[0].split('/').pop() ?? '';
  // SAF document URIs encode the whole provider path in one segment
  // (`primary%3ADCIM%2Fholiday.webp`); decode it and take the real file name
  // instead of keeping the encoded `primary%3A…` blob as the file name.
  let decoded = segment;
  try {
    decoded = decodeURIComponent(segment);
  } catch {
    // Malformed escape sequence: keep the raw segment.
  }
  const last = decoded.split('/').pop() ?? decoded;
  const base = last.replace(/[^\w.-]+/g, '_').replace(/^_+|_+$/g, '');
  const hasExt = /\.[a-z0-9]+$/i.test(base);
  const stem = hasExt ? base : `${base || `photo_${index}`}.jpg`;
  return /\.(jpg|jpeg|png|webp|gif|bmp|tif|tiff)$/i.test(stem) ? stem : `${stem}.jpg`;
}

/**
 * Result of an Android folder pick.
 * - `path`: a real filesystem folder; feed it straight to `import_folder`.
 * - `localCopies`: a `content://` tree whose supported images were copied into
 *   app-private storage; feed the local paths to `import_files`.
 * - `cancelled`: the user backed out of the picker.
 */
export type AndroidFolderPick =
  | { kind: 'path'; path: string }
  | {
      kind: 'localCopies';
      paths: string[];
      folder: string;
      /** SAF tree URI of the picked folder (for rescan / removal). */
      uri: string;
      /** Display name of the picked folder (Camera, WhatsApp, …). */
      name: string;
      bytes: number;
      skipped: number;
    }
  | { kind: 'cancelled' };

/**
 * Pick a whole folder with the Android Storage Access Framework and stage its
 * images in app-private storage, ready for `import_files`.
 */
export async function pickAndCopyAndroidFolder(): Promise<AndroidFolderPick> {
  const picked: FolderPick | null = await pickAndroidFolder();
  if (!picked) return { kind: 'cancelled' };

  // Refuse a copy that is doomed to run out of space: a half-written import is
  // worse than a clear error. The Kotlin plugin downscales by default, so 100 MB
  // is a conservative floor for the staged copies. A reported 0 means the
  // platform could not measure free space, so it is not treated as "full".
  try {
    const free = await androidFreeSpace();
    if (free.availableBytes > 0 && free.availableBytes < 100 * 1024 * 1024) {
      throw new Error('Not enough free storage to import this folder.');
    }
  } catch (err) {
    if (err instanceof Error && err.message.startsWith('Not enough free storage')) throw err;
    // Older builds may not expose the plugin yet; continue without the check.
  }

  const report: FolderImportReport = await importAndroidFolder({
    uri: picked.uri,
    folderName: picked.name,
    maxDimension: ANDROID_IMPORT_MAX_DIMENSION,
    quality: ANDROID_IMPORT_QUALITY,
  });
  if (report.paths.length === 0) {
    // Not a cancel: the tree was readable but held no supported images. Say so
    // instead of silently returning to the library.
    throw new Error('No supported images found in that folder.');
  }

  return {
    kind: 'localCopies',
    paths: report.paths,
    folder: report.folder,
    name: picked.name,
    uri: picked.uri,
    bytes: report.bytes,
    skipped: report.skipped,
  };
}
