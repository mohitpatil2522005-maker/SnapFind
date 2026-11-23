import { beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';

const listDrives = vi.fn();

vi.mock('@/tauri/commands', () => ({
  listDrives: (...args: unknown[]) => listDrives(...args),
}));

import { I18nProvider } from '@/lib/i18n';
import type { DriveInfo } from '@/lib/db/types';
import { PendriveBrowser } from './PendriveBrowser';

const drives: DriveInfo[] = [
  {
    path: 'E:\\',
    name: 'Pendrive',
    totalSpace: 32 * 1024 ** 3,
    availableSpace: 8 * 1024 ** 3,
    isRemovable: true,
    fileSystem: 'FAT32',
  },
  {
    path: 'C:\\',
    name: 'System',
    totalSpace: 512 * 1024 ** 3,
    availableSpace: 100 * 1024 ** 3,
    isRemovable: false,
    fileSystem: 'NTFS',
  },
];

function renderBrowser(props: Parameters<typeof PendriveBrowser>[0] = {}) {
  return render(
    <I18nProvider locale="en">
      <PendriveBrowser {...props} />
    </I18nProvider>,
  );
}

describe('PendriveBrowser', () => {
  beforeEach(() => {
    listDrives.mockReset().mockResolvedValue(drives);
  });

  it('lists every drive with the free space left on it', async () => {
    renderBrowser();

    expect(await screen.findByText('Pendrive')).toBeInTheDocument();
    expect(screen.getByText('System')).toBeInTheDocument();
    expect(screen.getAllByText(/free of/)).toHaveLength(2);
  });

  it('shows only removable drives when asked, e.g. inside the photo browser', async () => {
    renderBrowser({ showOnlyRemovable: true });

    expect(await screen.findByText('Pendrive')).toBeInTheDocument();
    expect(screen.queryByText('System')).not.toBeInTheDocument();
  });

  it('opens a drive in the app when onOpenDrive is given', async () => {
    const onOpenDrive = vi.fn();
    renderBrowser({ showOnlyRemovable: true, onOpenDrive });

    fireEvent.click(await screen.findByText('Open photos'));

    expect(onOpenDrive).toHaveBeenCalledWith('E:\\');
  });

  it('sends the drive to the copy flow when onSelectAsDestination is given', async () => {
    const onSelectAsDestination = vi.fn();
    renderBrowser({ showOnlyRemovable: true, onSelectAsDestination });

    fireEvent.click(await screen.findByText('Use for copy'));

    expect(onSelectAsDestination).toHaveBeenCalledWith('E:\\');
  });

  it('asks again when the user plugs a drive in and hits refresh', async () => {
    renderBrowser();
    await screen.findByText('Pendrive');

    fireEvent.click(screen.getByLabelText('Refresh'));

    await waitFor(() => expect(listDrives).toHaveBeenCalledTimes(2));
  });

  it('explains an error instead of showing an empty list', async () => {
    listDrives.mockRejectedValue(new Error('denied'));
    renderBrowser();

    expect(await screen.findByText(/denied/)).toBeInTheDocument();
  });
});
