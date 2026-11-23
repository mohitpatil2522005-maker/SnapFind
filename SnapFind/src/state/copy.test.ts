import { beforeEach, describe, expect, it, vi } from 'vitest';

const copyImages = vi.fn();

vi.mock('@/tauri/commands', () => ({
  copyImages: (...args: unknown[]) => copyImages(...args),
}));

import {
  cancelSystemCopy,
  closeCopyDialog,
  confirmSystemCopy,
  copy$,
  openCopyDialog,
  runCopy,
  setCopyDestination,
  setCopyOverwrite,
} from './copy';
import type { CopyReport } from '@/lib/db/types';

const successReport: CopyReport = {
  destinationDir: '/Users/me/Pictures',
  requiresConfirmation: false,
  restrictedReason: null,
  copied: [
    {
      imageId: 'a',
      sourcePath: '/photos/a.png',
      destinationPath: '/Users/me/Pictures/a.png',
      renamed: false,
      sourceUnchanged: true,
    },
  ],
  failed: [],
  skipped: [],
};

const confirmationReport: CopyReport = {
  destinationDir: 'C:\\',
  requiresConfirmation: true,
  restrictedReason: 'drive_root',
  copied: [],
  failed: [],
  skipped: [],
};

describe('copy photos state', () => {
  beforeEach(() => {
    copyImages.mockReset();
    closeCopyDialog();
    setCopyDestination('/Users/me/Pictures');
    setCopyOverwrite(false);
    copy$.error.set(null);
  });

  it('does nothing until a destination is chosen', async () => {
    openCopyDialog(['a']);
    copy$.destination.set(null);
    await runCopy();
    expect(copyImages).not.toHaveBeenCalled();
  });

  it('stores the report of a successful copy', async () => {
    copyImages.mockResolvedValue(successReport);
    openCopyDialog(['a']);

    await runCopy();

    expect(copyImages).toHaveBeenCalledWith({
      ids: ['a'],
      destination: '/Users/me/Pictures',
      overwrite: false,
      allowSystemDirs: false,
    });
    expect(copy$.report.get()).toEqual(successReport);
    expect(copy$.needsConfirmation.get()).toBe(false);
    expect(copy$.error.get()).toBeNull();
  });

  it('asks for confirmation before writing to a drive root', async () => {
    copyImages.mockResolvedValueOnce(confirmationReport).mockResolvedValueOnce(successReport);
    openCopyDialog(['a']);
    setCopyDestination('C:\\');

    await runCopy();

    expect(copy$.needsConfirmation.get()).toBe(true);
    expect(copy$.restrictedReason.get()).toBe('drive_root');
    expect(copy$.report.get()).toBeNull();

    await confirmSystemCopy();

    expect(copyImages).toHaveBeenLastCalledWith(expect.objectContaining({ allowSystemDirs: true }));
    expect(copy$.needsConfirmation.get()).toBe(false);
    expect(copy$.report.get()).toEqual(successReport);
  });

  it('cancelling the confirmation leaves nothing copied', () => {
    copy$.needsConfirmation.set(true);
    copy$.restrictedReason.set('system_directory');

    cancelSystemCopy();

    expect(copy$.needsConfirmation.get()).toBe(false);
    expect(copy$.restrictedReason.get()).toBeNull();
    expect(copy$.report.get()).toBeNull();
  });

  it('surfaces backend failures as a localized message', async () => {
    copyImages.mockRejectedValue({ code: 'invalid_input', message: 'C: is not a folder' });
    openCopyDialog(['a']);

    await runCopy();

    expect(copy$.error.get()).toBeTruthy();
    expect(copy$.report.get()).toBeNull();
    expect(copy$.busy.get()).toBe(false);
  });

  it('opening the dialog resets a previous report', () => {
    copy$.report.set(successReport);
    copy$.needsConfirmation.set(true);

    openCopyDialog(['b', 'c']);

    expect(copy$.open.get()).toBe(true);
    expect(copy$.ids.get()).toEqual(['b', 'c']);
    expect(copy$.report.get()).toBeNull();
    expect(copy$.needsConfirmation.get()).toBe(false);
  });
});
