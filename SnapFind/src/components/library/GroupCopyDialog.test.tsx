import { beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';

const openDialog = vi.fn();
const planSimilarFolders = vi.fn();
const copyImageGroups = vi.fn();

vi.mock('@tauri-apps/plugin-dialog', () => ({
  open: (...args: unknown[]) => openDialog(...args),
}));

vi.mock('@/tauri/commands', () => ({
  planSimilarFolders: (...args: unknown[]) => planSimilarFolders(...args),
  copyImageGroups: (...args: unknown[]) => copyImageGroups(...args),
}));

import { I18nProvider } from '@/lib/i18n';
import type { CopyGroupsReport, SimilarFoldersPlan } from '@/lib/db/types';
import { GroupCopyDialog } from './GroupCopyDialog';
import { closeGroupCopy, openGroupCopy, setGroupDestination } from '@/state/group-copy';

const plan: SimilarFoldersPlan = {
  folders: [
    { name: 'Group 1', imageIds: ['a', 'b'] },
    { name: 'Group 2', imageIds: ['c'] },
    { name: 'Other photos', imageIds: ['d'] },
  ],
  threshold: 0.82,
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
        {
          imageId: 'b',
          sourcePath: '/photos/b.png',
          destinationPath: '/Users/me/Pictures/Group 1/b.png',
          renamed: false,
          sourceUnchanged: true,
        },
      ],
      failed: [],
      skipped: [],
    },
  ],
};

function renderDialog() {
  return render(
    <I18nProvider locale="en">
      <GroupCopyDialog />
    </I18nProvider>,
  );
}

describe('GroupCopyDialog', () => {
  beforeEach(() => {
    openDialog.mockReset();
    planSimilarFolders.mockReset();
    copyImageGroups.mockReset();
    planSimilarFolders.mockResolvedValue(plan);
    closeGroupCopy();
    setGroupDestination('/Users/me/Pictures');
  });

  it('renders nothing while closed', () => {
    renderDialog();
    expect(screen.queryByTestId('group-copy-dialog')).not.toBeInTheDocument();
  });

  it('previews the folders the copy would create', async () => {
    openGroupCopy(['a', 'b', 'c', 'd']);
    renderDialog();

    await waitFor(() => expect(screen.getByTestId('group-copy-plan')).toBeInTheDocument());
    expect(screen.getByTestId('group-copy-plan')).toHaveTextContent('Group 1');
    expect(screen.getByTestId('group-copy-plan')).toHaveTextContent('2 photos');
    expect(screen.getByTestId('group-copy-plan')).toHaveTextContent('Other photos');
  });

  it('uses the native folder picker for the top folder', async () => {
    openDialog.mockResolvedValue('/Users/me/Desktop');
    openGroupCopy(['a', 'b', 'c', 'd']);
    renderDialog();

    fireEvent.click(screen.getByRole('button', { name: 'Choose folder' }));

    await waitFor(() =>
      expect(screen.getByTestId('group-copy-destination')).toHaveTextContent('/Users/me/Desktop'),
    );
  });

  it('copies after planning and shows the per-folder result', async () => {
    copyImageGroups.mockResolvedValue(report);
    openGroupCopy(['a', 'b', 'c', 'd']);
    renderDialog();

    await waitFor(() => expect(screen.getByTestId('group-copy-plan')).toBeInTheDocument());
    fireEvent.click(screen.getByTestId('group-copy-start'));

    await waitFor(() => expect(screen.getByTestId('group-copy-report')).toBeInTheDocument());
    expect(screen.getByTestId('group-copy-report')).toHaveTextContent(
      '1 folders · 2 copied · 0 failed',
    );
    expect(screen.getByTestId('group-copy-report')).toHaveTextContent('/Users/me/Pictures/Group 1');
  });

  it('blocks copying until the grouping has loaded', async () => {
    openGroupCopy(['a']);
    renderDialog();
    // Before the plan resolves there is nothing to copy.
    expect(screen.getByTestId('group-copy-start')).toBeDisabled();
  });
});
