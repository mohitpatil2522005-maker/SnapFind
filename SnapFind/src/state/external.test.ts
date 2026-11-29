import { beforeEach, describe, expect, it, vi } from 'vitest';

const listPhotoLocations = vi.fn();
const listExternalImages = vi.fn();
const importFiles = vi.fn();
const searchByImage = vi.fn();

vi.mock('@/tauri/commands', () => ({
  listPhotoLocations: (...args: unknown[]) => listPhotoLocations(...args),
  listExternalImages: (...args: unknown[]) => listExternalImages(...args),
  importFiles: (...args: unknown[]) => importFiles(...args),
  listImages: vi.fn().mockResolvedValue([]),
  searchByImage: (...args: unknown[]) => searchByImage(...args),
}));

import {
  addFolderToLibrary,
  addSelectedToLibrary,
  browseExternal,
  browseUp,
  closeExternalBrowser,
  external$,
  openExternalBrowser,
  searchByExternalPhoto,
  selectExternalImage,
} from './external';
import type { ExternalListing, PhotoLocation } from '@/lib/db/types';

const locations: PhotoLocation[] = [
  { path: '/Volumes/USB', label: 'USB', kind: 'removable' },
  { path: '/home/me/Pictures', label: 'Pictures', kind: 'pictures' },
];

const listing: ExternalListing = {
  folder: '/Volumes/USB',
  parent: '/Volumes',
  folders: ['/Volumes/USB/Trip'],
  images: [
    { path: '/Volumes/USB/a.png', name: 'a.png', size: 10, modifiedAt: 1 },
    { path: '/Volumes/USB/b.png', name: 'b.png', size: 20, modifiedAt: 2 },
  ],
  total: 2,
};

describe('photos on this PC (pendrive browsing)', () => {
  beforeEach(() => {
    listPhotoLocations.mockReset();
    listExternalImages.mockReset();
    importFiles.mockReset();
    searchByImage.mockReset();
    listPhotoLocations.mockResolvedValue(locations);
    listExternalImages.mockResolvedValue(listing);
    importFiles.mockResolvedValue({ added: 1, duplicates: 0, skipped: 0, errors: [] });
    closeExternalBrowser();
    external$.folder.set(null);
    external$.locations.set([]);
    external$.locationsLoaded.set(false);
  });

  it('opens on the first available place and lists its photos', async () => {
    await openExternalBrowser();

    expect(external$.open.get()).toBe(true);
    expect(listPhotoLocations).toHaveBeenCalledTimes(1);
    expect(listExternalImages).toHaveBeenCalledWith('/Volumes/USB');
    expect(external$.folder.get()).toBe('/Volumes/USB');
    expect(external$.images.get()).toHaveLength(2);
    expect(external$.total.get()).toBe(2);
    expect(external$.folders.get()).toEqual(['/Volumes/USB/Trip']);
  });

  it('browses into a sub-folder and back up', async () => {
    await openExternalBrowser();
    listExternalImages.mockResolvedValue({
      folder: '/Volumes/USB/Trip',
      parent: '/Volumes/USB',
      folders: [],
      images: [listing.images[0]],
      total: 1,
    });

    await browseExternal('/Volumes/USB/Trip');
    expect(external$.folder.get()).toBe('/Volumes/USB/Trip');
    expect(external$.total.get()).toBe(1);

    listExternalImages.mockResolvedValue(listing);
    await browseUp();
    expect(external$.folder.get()).toBe('/Volumes/USB');
  });

  it('reports unreadable folders instead of crashing', async () => {
    await openExternalBrowser();
    listExternalImages.mockRejectedValue({ code: 'io', message: 'cannot read /Volumes/USB' });

    await browseExternal('/Volumes/USB');

    expect(external$.error.get()).toBeTruthy();
    expect(external$.images.get()).toEqual([]);
    expect(external$.loading.get()).toBe(false);
  });

  it('adds one previewed photo to the library', async () => {
    await openExternalBrowser();
    selectExternalImage(listing.images[0]);

    const report = await addSelectedToLibrary();

    expect(importFiles).toHaveBeenCalledWith(['/Volumes/USB/a.png'], null);
    expect(report?.added).toBe(1);
    expect(external$.importing.get()).toBe(false);
  });

  it('adds a whole folder to the library', async () => {
    await openExternalBrowser();

    await addFolderToLibrary('/Volumes/USB');

    expect(importFiles).toHaveBeenCalledWith(['/Volumes/USB'], '/Volumes/USB');
  });

  it('searches the library by a photo from the pendrive', async () => {
    await openExternalBrowser();
    searchByImage.mockResolvedValue({
      queryLabel: 'a.png',
      exactImageId: null,
      matches: [],
      searched: 0,
      unindexed: 0,
    });

    await searchByExternalPhoto(listing.images[0]);

    expect(searchByImage).toHaveBeenCalledWith('/Volumes/USB/a.png');
    expect(external$.open.get()).toBe(false);
  });
});
