import { beforeEach, describe, expect, it, vi } from 'vitest';

const planSimilarFolders = vi.fn();
const copyImageGroups = vi.fn();

vi.mock('@/tauri/commands', () => ({
  planSimilarFolders: (...args: unknown[]) => planSimilarFolders(...args),
  copyImageGroups: (...args: unknown[]) => copyImageGroups(...args),
}));

import {
  cancelGroupConfirm,
  closeGroupCopy,
  confirmGroupCopy,
  groupCopy$,
  openGroupCopy,
  runGroupCopy,
  setGroupDestination,
  setGroupOverwrite,
} from './group-copy';
import type { CopyGroupsReport, SimilarFoldersPlan } from '@/lib/db/types';

const plan: SimilarFoldersPlan = {
  folders: [
    { name: 'Group 1', imageIds: ['a', 'b'] },
    { name: 'Group 2', imageIds: ['c'] },
  ],
  threshold: 0.8,
  ungrouped: 1,
};

const report: CopyGroupsReport = {
  destinationDir: '/Users/me/Pictures',
  requiresConfirmation: false,
  restrictedReason: null,
  folders: [
    {
      name: 'Group 1',
      path: '/Users/me/Pictures/Group 1',
      copied: [
        {
          imageId: 'a',
          sourcePath: '/photos/a.png',
          destinationPath: '/Users/me/Pictures/Group 1/a.png',
          renamed: false,
          sourceUnchanged: true,
        },
      ],
      failed: [],
      skipped: [],
    },
  ],
};

const restrictedReport: CopyGroupsReport = {
  destinationDir: 'C:\\',
  requiresConfirmation: true,
  restrictedReason: 'drive_root',
  folders: [],
};

describe('group copy (one photo → folders)', () => {
  beforeEach(() => {
    planSimilarFolders.mockReset();
    copyImageGroups.mockReset();
    planSimilarFolders.mockResolvedValue(plan);
    closeGroupCopy();
    setGroupDestination('/Users/me/Pictures');
    setGroupOverwrite(false);
  });

  it('plans the folders as soon as the dialog opens', async () => {
    openGroupCopy(['a', 'b', 'c', 'd']);
    await vi.waitFor(() => expect(groupCopy$.plan.get()).toEqual(plan));

    expect(planSimilarFolders).toHaveBeenCalledWith(['a', 'b', 'c', 'd']);
    expect(groupCopy$.planning.get()).toBe(false);
  });

  it('copies every planned folder into the destination', async () => {
    copyImageGroups.mockResolvedValue(report);
    openGroupCopy(['a', 'b', 'c']);
    await vi.waitFor(() => expect(groupCopy$.plan.get()).toEqual(plan));

    await runGroupCopy();

    expect(copyImageGroups).toHaveBeenCalledWith({
      groups: plan.folders,
      destination: '/Users/me/Pictures',
      overwrite: false,
      allowSystemDirs: false,
    });
    expect(groupCopy$.report.get()).toEqual(report);
    expect(groupCopy$.error.get()).toBeNull();
  });

  it('asks for confirmation before writing into a drive root', async () => {
    copyImageGroups.mockResolvedValueOnce(restrictedReport).mockResolvedValueOnce(report);
    openGroupCopy(['a', 'b']);
    await vi.waitFor(() => expect(groupCopy$.plan.get()).toEqual(plan));
    setGroupDestination('C:\\');

    await runGroupCopy();

    expect(groupCopy$.needsConfirmation.get()).toBe(true);
    expect(groupCopy$.restrictedReason.get()).toBe('drive_root');
    expect(groupCopy$.report.get()).toBeNull();

    await confirmGroupCopy();

    expect(copyImageGroups).toHaveBeenLastCalledWith(
      expect.objectContaining({ allowSystemDirs: true }),
    );
    expect(groupCopy$.report.get()).toEqual(report);
  });

  it('cancelling the confirmation copies nothing', () => {
    groupCopy$.needsConfirmation.set(true);
    cancelGroupConfirm();
    expect(groupCopy$.needsConfirmation.get()).toBe(false);
    expect(groupCopy$.report.get()).toBeNull();
  });

  it('surfaces planning failures instead of copying', async () => {
    planSimilarFolders.mockRejectedValue({ code: 'invalid_input', message: 'no visual index' });
    openGroupCopy(['a']);
    await vi.waitFor(() => expect(groupCopy$.planError.get()).toBeTruthy());

    await runGroupCopy();
    expect(copyImageGroups).not.toHaveBeenCalled();
    expect(groupCopy$.busy.get()).toBe(false);
  });

  it('does nothing without a destination', async () => {
    openGroupCopy(['a', 'b']);
    await vi.waitFor(() => expect(groupCopy$.plan.get()).toEqual(plan));
    groupCopy$.destination.set(null);

    await runGroupCopy();
    expect(copyImageGroups).not.toHaveBeenCalled();
  });
});
