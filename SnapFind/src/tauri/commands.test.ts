import { describe, expect, it, vi, beforeEach } from 'vitest';

const invoke = vi.fn();

vi.mock('@tauri-apps/api/core', () => ({
  invoke: (...args: unknown[]) => invoke(...args),
}));

import { getQueueStatus, getThumbnail, importFolder, searchImages, setSetting } from './commands';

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
});
