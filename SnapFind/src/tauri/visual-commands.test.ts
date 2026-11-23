import { describe, expect, it, vi, beforeEach } from 'vitest';

const invoke = vi.fn();

vi.mock('@tauri-apps/api/core', () => ({
  invoke: (...args: unknown[]) => invoke(...args),
}));

import {
  createImageGroup,
  deleteImageGroup,
  getGroupImages,
  getGroupMembers,
  getImageGroups,
  rebuildImageGroups,
  removeImageFromGroup,
  renameImageGroup,
  searchByImage,
  searchSimilarImages,
} from './commands';

describe('visual model command wrappers', () => {
  beforeEach(() => {
    invoke.mockReset();
    invoke.mockResolvedValue(undefined);
  });

  it('searchByImage forwards the picked file', async () => {
    await searchByImage('/photos/cat.png');
    expect(invoke).toHaveBeenCalledWith('search_by_image', {
      path: '/photos/cat.png',
      limit: null,
    });
  });

  it('searchSimilarImages uses the library image id (camelCase arg)', async () => {
    await searchSimilarImages('img-1', 10);
    expect(invoke).toHaveBeenCalledWith('search_similar_images', {
      imageId: 'img-1',
      limit: 10,
    });
  });

  it('group commands map to snake_case command names', async () => {
    await getImageGroups();
    await getGroupMembers('g1');
    await getGroupImages('g1');
    await rebuildImageGroups();
    await createImageGroup('Family');
    await renameImageGroup('g1', 'Trips');
    await removeImageFromGroup('g1', 'img-1');
    await deleteImageGroup('g1');

    expect(invoke.mock.calls.map((call) => call[0])).toEqual([
      'get_image_groups',
      'get_group_members',
      'get_group_images',
      'rebuild_image_groups',
      'create_image_group',
      'rename_image_group',
      'remove_image_from_group',
      'delete_image_group',
    ]);
    expect(invoke).toHaveBeenCalledWith('rename_image_group', {
      groupId: 'g1',
      name: 'Trips',
    });
    expect(invoke).toHaveBeenCalledWith('remove_image_from_group', {
      groupId: 'g1',
      imageId: 'img-1',
    });
  });
});
