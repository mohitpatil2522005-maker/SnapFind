import { describe, expect, it, vi, beforeEach } from 'vitest';

const invoke = vi.fn();

vi.mock('@tauri-apps/api/core', () => ({
  invoke: (...args: unknown[]) => invoke(...args),
}));

import {
  clearFaceIndex,
  copyImageGroups,
  copyImages,
  getExternalDataUrl,
  getExternalThumbnail,
  getQueueStatus,
  getThumbnail,
  importFiles,
  importFolder,
  listExternalImages,
  listPhotoLocations,
  planSimilarFolders,
  saveFaceScan,
  searchByFace,
  searchByFaceId,
  searchImages,
  setSetting,
} from './commands';

describe('tauri command wrappers', () => {
  beforeEach(() => {
    invoke.mockReset();
    invoke.mockResolvedValue(undefined);
  });

  it('importFolder passes the path', async () => {
    await importFolder('/photos');
    expect(invoke).toHaveBeenCalledWith('import_folder', { path: '/photos' });
  });

  it('searchImages forwards the query', async () => {
    const query = {
      text: 'wifi',
      filters: {
        dateFrom: null,
        dateTo: null,
        folder: null,
        confidenceMin: null,
        source: null,
        tagIds: null,
      },
      limit: 50,
      cursor: null,
    };
    await searchImages(query);
    expect(invoke).toHaveBeenCalledWith('search_images', { query });
  });

  it('getThumbnail passes the image id', async () => {
    invoke.mockResolvedValue('data:image/jpeg;base64,abc');
    await expect(getThumbnail('img-1')).resolves.toBe('data:image/jpeg;base64,abc');
    expect(invoke).toHaveBeenCalledWith('get_thumbnail', { id: 'img-1' });
  });

  it('setSetting passes key and value', async () => {
    await setSetting('theme', 'dark');
    expect(invoke).toHaveBeenCalledWith('set_setting', { key: 'theme', value: 'dark' });
  });

  it('getQueueStatus expects snake_case command name', async () => {
    await getQueueStatus();
    expect(invoke).toHaveBeenCalledWith('get_queue_status');
  });

  it('importFiles passes the picked paths and optional folder', async () => {
    await importFiles(['/photos/a.png', '/photos/b.png'], 'Camera');
    expect(invoke).toHaveBeenCalledWith('import_files', {
      paths: ['/photos/a.png', '/photos/b.png'],
      folder: 'Camera',
    });
  });

  it('copyImages forwards ids, destination and the confirmation flags', async () => {
    const request = {
      ids: ['img-1'],
      destination: 'C:\\Photos',
      overwrite: true,
      allowSystemDirs: false,
    };
    await copyImages(request);
    expect(invoke).toHaveBeenCalledWith('copy_images', request);
  });

  it('planSimilarFolders sends the match ids', async () => {
    await planSimilarFolders(['a', 'b']);
    expect(invoke).toHaveBeenCalledWith('plan_similar_folders', { imageIds: ['a', 'b'] });
  });

  it('copyImageGroups forwards groups, destination and flags', async () => {
    const request = {
      groups: [{ name: 'Group 1', imageIds: ['a'] }],
      destination: '/Users/me/Pictures',
      overwrite: false,
      allowSystemDirs: false,
    };
    await copyImageGroups(request);
    expect(invoke).toHaveBeenCalledWith('copy_image_groups', request);
  });

  it('browses places outside the library (pendrives, folders)', async () => {
    await listPhotoLocations();
    expect(invoke).toHaveBeenCalledWith('list_photo_locations');

    await listExternalImages('E:\\', 50, 100);
    expect(invoke).toHaveBeenCalledWith('list_external_images', {
      folder: 'E:\\',
      limit: 50,
      offset: 100,
    });
  });

  it('previews external photos read-only', async () => {
    invoke.mockResolvedValue('data:image/jpeg;base64,abc');
    await expect(getExternalThumbnail('E:\\a.png')).resolves.toBeTruthy();
    expect(invoke).toHaveBeenCalledWith('get_external_thumbnail', { path: 'E:\\a.png' });

    await getExternalDataUrl('E:\\a.png');
    expect(invoke).toHaveBeenCalledWith('get_external_data_url', { path: 'E:\\a.png' });
  });

  it('stores a face scan and searches by descriptor or by face id', async () => {
    await saveFaceScan('img1', [
      { x: 0.1, y: 0.1, w: 0.2, h: 0.2, detScore: 0.9, embedding: [0.1, 0.2] },
    ]);
    expect(invoke).toHaveBeenCalledWith('save_face_scan', {
      imageId: 'img1',
      faces: [{ x: 0.1, y: 0.1, w: 0.2, h: 0.2, detScore: 0.9, embedding: [0.1, 0.2] }],
    });

    await searchByFace([0.1, 0.2], 0.36, 20);
    expect(invoke).toHaveBeenCalledWith('search_by_face', {
      embedding: [0.1, 0.2],
      threshold: 0.36,
      limit: 20,
    });

    await searchByFaceId('face-1');
    expect(invoke).toHaveBeenCalledWith('search_by_face_id', {
      faceId: 'face-1',
      threshold: undefined,
      limit: 60,
    });
  });

  it('clears the face index', async () => {
    await clearFaceIndex();
    expect(invoke).toHaveBeenCalledWith('clear_face_index');
  });
});
