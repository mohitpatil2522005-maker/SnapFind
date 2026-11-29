//! Android photo import.
//!
//! Android has no folder picker (`tauri-plugin-dialog` returns
//! `FolderPickerNotImplemented`), and its image picker hands back `content://`
//! URIs that Rust `std::fs`/`walkdir` cannot open. So on Android we pick
//! multiple images, copy each into `app_data_dir/imports/`, and feed the
//! existing `import_files` command *local* paths. Originals are untouched.
//! Desktop keeps the folder-picker + `import_folder` path.

import { open } from '@tauri-apps/plugin-dialog';
import { readFile, writeFile, mkdir, BaseDirectory } from '@tauri-apps/plugin-fs';
import { appDataDir } from '@tauri-apps/api/path';

/** True on Android (Tauri WebView UA contains "Android"). */
export function isAndroid(): boolean {
  return typeof navigator !== 'undefined' && /Android/i.test(navigator.userAgent);
}

const IMAGE_EXTENSIONS = ['jpg', 'jpeg', 'png', 'webp', 'gif', 'bmp', 'tif', 'tiff'];

function safeName(uri: string, index: number): string {
  const last = uri.split('?')[0].split('/').pop() ?? '';
  const base = last.replace(/[^\w.\-]+/g, '_').replace(/^_+|_+$/g, '');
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
