import { beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';

const openDialog = vi.fn();
const copyImages = vi.fn();

vi.mock('@tauri-apps/plugin-dialog', () => ({
  open: (...args: unknown[]) => openDialog(...args),
}));

vi.mock('@/tauri/commands', () => ({
  copyImages: (...args: unknown[]) => copyImages(...args),
}));

import { I18nProvider } from '@/lib/i18n';
import type { CopyReport } from '@/lib/db/types';
import { CopyPhotosDialog } from './CopyPhotosDialog';
import {
  closeCopyDialog,
  copy$,
  openCopyDialog,
  setCopyDestination,
  setCopyOverwrite,
} from '@/state/copy';

const success: CopyReport = {
  destinationDir: '/Users/me/Pictures',
  requiresConfirmation: false,
  restrictedReason: null,
  copied: [
    {
      imageId: 'a',
      sourcePath: '/photos/a.png',
      destinationPath: '/Users/me/Pictures/a.png',
      renamed: true,
      sourceUnchanged: true,
    },
  ],
  failed: [],
  skipped: [],
};

function renderDialog() {
  return render(
    <I18nProvider locale="en">
      <CopyPhotosDialog />
    </I18nProvider>,
  );
}

describe('CopyPhotosDialog', () => {
  beforeEach(() => {
    openDialog.mockReset();
    copyImages.mockReset();
    closeCopyDialog();
    setCopyDestination('/Users/me/Pictures');
    setCopyOverwrite(false);
    copy$.error.set(null);
  });

  it('renders nothing while closed', () => {
    renderDialog();
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
  });

  it('keeps "Copy" disabled until a folder is chosen', () => {
    openCopyDialog(['a']);
    setCopyDestination('');
    copy$.destination.set(null);
    renderDialog();

    expect(screen.getByTestId('copy-start')).toBeDisabled();
  });

  it('uses the native folder picker for the destination', async () => {
    openDialog.mockResolvedValue('/Users/me/Desktop');
    openCopyDialog(['a']);
    renderDialog();

    fireEvent.click(screen.getByRole('button', { name: 'Choose folder' }));

    await waitFor(() =>
      expect(screen.getByTestId('copy-destination')).toHaveTextContent('/Users/me/Desktop'),
    );
    expect(openDialog).toHaveBeenCalledWith(
      expect.objectContaining({ directory: true, multiple: false }),
    );
  });

  it('shows the copy summary and reports copied files', async () => {
    copyImages.mockResolvedValue(success);
    const onCopied = vi.fn();
    openCopyDialog(['a']);
    render(
      <I18nProvider locale="en">
        <CopyPhotosDialog onCopied={onCopied} />
      </I18nProvider>,
    );

    fireEvent.click(screen.getByTestId('copy-start'));

    await waitFor(() => expect(screen.getByTestId('copy-report')).toBeInTheDocument());
    expect(screen.getByTestId('copy-report')).toHaveTextContent('1 copied · 0 failed · 0 skipped');
    expect(screen.getByTestId('copy-report')).toHaveTextContent(
      'Your originals were not moved or changed.',
    );

    fireEvent.click(screen.getByRole('button', { name: 'Done' }));
    expect(onCopied).toHaveBeenCalledWith(1);
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
  });

  it('asks before copying into a system folder', async () => {
    copyImages
      .mockResolvedValueOnce({
        destinationDir: 'C:\\',
        requiresConfirmation: true,
        restrictedReason: 'drive_root',
        copied: [],
        failed: [],
        skipped: [],
      })
      .mockResolvedValueOnce(success);
    openCopyDialog(['a']);
    setCopyDestination('C:\\');
    renderDialog();

    fireEvent.click(screen.getByTestId('copy-start'));

    await waitFor(() => expect(screen.getByRole('alertdialog')).toBeInTheDocument());
    expect(screen.getByRole('alertdialog')).toHaveTextContent('This is a system folder');

    fireEvent.click(screen.getByRole('button', { name: 'Copy anyway' }));

    await waitFor(() => expect(screen.getByTestId('copy-report')).toBeInTheDocument());
    expect(copyImages).toHaveBeenLastCalledWith(expect.objectContaining({ allowSystemDirs: true }));
  });

  it('lists photos that could not be copied', async () => {
    copyImages.mockResolvedValue({
      ...success,
      copied: [],
      failed: [
        {
          imageId: 'b',
          sourcePath: '/photos/missing.png',
          reason: 'missing_source',
          detail: null,
        },
      ],
    });
    openCopyDialog(['b']);
    renderDialog();

    fireEvent.click(screen.getByTestId('copy-start'));

    await waitFor(() => expect(screen.getByTestId('copy-report')).toBeInTheDocument());
    expect(screen.getByTestId('copy-report')).toHaveTextContent(
      'missing.png — The original file could not be read.',
    );
  });
});
