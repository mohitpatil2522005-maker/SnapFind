//! "Photos on this PC" browsing state (Legend-State): drives, pendrives and any
//! folder, read-only. Adding photos to the library is an explicit action.

import { observable } from '@legendapp/state';
import * as commands from '@/tauri/commands';
import { toAppError } from '@/lib/errors';
import { importFromFiles } from '@/state/images';
import { searchWithImageFile } from '@/state/search';
import type { ExternalImage, ImportReport, PhotoLocation } from '@/lib/db/types';

interface ExternalState {
  open: boolean;
  locations: PhotoLocation[];
  locationsLoaded: boolean;
  folder: string | null;
  parent: string | null;
  folders: string[];
  images: ExternalImage[];
  total: number;
  loading: boolean;
  error: string | null;
  /** Photo shown in the big preview. */
  selected: ExternalImage | null;
  importing: boolean;
  importingFolder: string | null;
}

export const external$ = observable<ExternalState>({
  open: false,
  locations: [],
  locationsLoaded: false,
  folder: null,
  parent: null,
  folders: [],
  images: [],
  total: 0,
  loading: false,
  error: null,
  selected: null,
  importing: false,
  importingFolder: null,
});

/** Open the browser and point it at the first available place. */
export async function openExternalBrowser(): Promise<void> {
  external$.open.set(true);
  external$.error.set(null);
  if (!external$.locationsLoaded.get()) {
    try {
      const locations = await commands.listPhotoLocations();
      external$.locations.set(locations);
      external$.locationsLoaded.set(true);
    } catch (err) {
      external$.error.set(toAppError(err).userMessage);
    }
  }
  if (!external$.folder.get()) {
    const first = external$.locations.get()[0];
    if (first) await browseExternal(first.path);
  }
}

export function closeExternalBrowser(): void {
  external$.open.set(false);
  external$.selected.set(null);
  external$.error.set(null);
  external$.importingFolder.set(null);
}

let browseSeq = 0;

/** Show the photos of one folder (drive root, pendrive folder, …). */
export async function browseExternal(folder: string): Promise<void> {
  const seq = ++browseSeq;
  external$.loading.set(true);
  external$.error.set(null);
  external$.selected.set(null);
  try {
    const listing = await commands.listExternalImages(folder);
    if (seq !== browseSeq) return;
    external$.folder.set(listing.folder);
    external$.parent.set(listing.parent);
    external$.folders.set(listing.folders);
    external$.images.set(listing.images);
    external$.total.set(listing.total);
  } catch (err) {
    if (seq !== browseSeq) return;
    external$.folder.set(folder);
    external$.folders.set([]);
    external$.images.set([]);
    external$.total.set(0);
    external$.error.set(toAppError(err).userMessage);
  } finally {
    if (seq === browseSeq) external$.loading.set(false);
  }
}

/** Go one level up (stops at the filesystem root). */
export async function browseUp(): Promise<void> {
  const parent = external$.parent.get();
  if (parent) await browseExternal(parent);
}

export function selectExternalImage(image: ExternalImage | null): void {
  external$.selected.set(image);
}

/**
 * Add the photo currently previewed to the library. The file is indexed where
 * it is on the pendrive; it is never copied or modified.
 */
export async function addSelectedToLibrary(): Promise<ImportReport | null> {
  const selected = external$.selected.get();
  if (!selected) return null;
  return addPathsToLibrary([selected.path], null);
}

/** Add a whole folder (recursively) to the library. */
export async function addFolderToLibrary(folder: string | null): Promise<ImportReport | null> {
  if (!folder) return null;
  return addPathsToLibrary([folder], folder);
}

async function addPathsToLibrary(
  paths: string[],
  folder: string | null,
): Promise<ImportReport | null> {
  external$.importing.set(true);
  external$.importingFolder.set(folder);
  external$.error.set(null);
  try {
    return await importFromFiles(paths, folder);
  } catch (err) {
    external$.error.set(toAppError(err).userMessage);
    return null;
  } finally {
    external$.importing.set(false);
    external$.importingFolder.set(null);
  }
}

/**
 * Use a photo from the pendrive as the visual query: the browser closes and the
 * normal "photos like this" results take over.
 */
export async function searchByExternalPhoto(image?: ExternalImage): Promise<void> {
  const target = image ?? external$.selected.get();
  if (!target) return;
  closeExternalBrowser();
  await searchWithImageFile(target.path);
}
