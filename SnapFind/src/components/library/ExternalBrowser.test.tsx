import { beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';

const listPhotoLocations = vi.fn();
const listExternalImages = vi.fn();
const getExternalThumbnail = vi.fn();
const getExternalDataUrl = vi.fn();
const importFiles = vi.fn();
const searchByImage = vi.fn();
const openDialog = vi.fn();
const listDrives = vi.fn();

vi.mock('@tauri-apps/plugin-dialog', () => ({
  open: (...args: unknown[]) => openDialog(...args),
}));

vi.mock('@/tauri/commands', () => ({
  listPhotoLocations: (...args: unknown[]) => listPhotoLocations(...args),
  listExternalImages: (...args: unknown[]) => listExternalImages(...args),
  getExternalThumbnail: (...args: unknown[]) => getExternalThumbnail(...args),
  getExternalDataUrl: (...args: unknown[]) => getExternalDataUrl(...args),
  importFiles: (...args: unknown[]) => importFiles(...args),
  listImages: vi.fn().mockResolvedValue([]),
  listDrives: (...args: unknown[]) => listDrives(...args),
  searchByImage: (...args: unknown[]) => searchByImage(...args),
}));

import { I18nProvider } from '@/lib/i18n';
import type { ExternalListing, PhotoLocation } from '@/lib/db/types';
import { ExternalBrowser } from './ExternalBrowser';
import { closeExternalBrowser, external$, openExternalBrowser } from '@/state/external';

const locations: PhotoLocation[] = [
  { path: 'E:\\', label: 'E:', kind: 'drive' },
  { path: 'C:\\Users\\me\\Pictures', label: 'Pictures', kind: 'pictures' },
];

const listing: ExternalListing = {
  folder: 'E:\\',
  parent: null,
  folders: ['E:\\Trip'],
  images: [
    { path: 'E:\\beach.png', name: 'beach.png', size: 1024, modifiedAt: 1 },
    { path: 'E:\\sunset.png', name: 'sunset.png', size: 2048, modifiedAt: 2 },
  ],
  total: 12,
};

function renderBrowser() {
  return render(
    <I18nProvider locale="en">
      <ExternalBrowser />
    </I18nProvider>,
  );
}

describe('ExternalBrowser', () => {
  beforeEach(() => {
    listPhotoLocations.mockReset().mockResolvedValue(locations);
    listExternalImages.mockReset().mockResolvedValue(listing);
    getExternalThumbnail.mockReset().mockResolvedValue('data:image/jpeg;base64,thumb');
    getExternalDataUrl.mockReset().mockResolvedValue('data:image/png;base64,full');
    importFiles.mockReset().mockResolvedValue({ added: 2, duplicates: 0, skipped: 0, errors: [] });
    searchByImage.mockReset().mockResolvedValue({
      queryLabel: 'beach.png',
      exactImageId: null,
      matches: [],
      searched: 0,
      unindexed: 0,
    });
    openDialog.mockReset();
    listDrives.mockReset().mockResolvedValue([
      {
        path: 'E:\\',
        name: 'Pendrive',
        totalSpace: 32 * 1024 ** 3,
        availableSpace: 8 * 1024 ** 3,
        isRemovable: true,
        fileSystem: 'FAT32',
      },
    ]);
    closeExternalBrowser();
    external$.folder.set(null);
    external$.locationsLoaded.set(false);
  });

  it('renders nothing until it is opened', () => {
    renderBrowser();
    expect(screen.queryByTestId('external-browser')).not.toBeInTheDocument();
  });

  it('shows the drives and the photos of the first place', async () => {
    await openExternalBrowser();
    renderBrowser();

    expect(await screen.findByTestId('external-browser')).toBeInTheDocument();
    expect(screen.getByTestId('external-location-E:')).toBeInTheDocument();
    expect(screen.getByTestId('external-folder')).toHaveTextContent('E:\\');
    expect(await screen.findByText('beach.png')).toBeInTheDocument();
    expect(screen.getByText('12 photos here')).toBeInTheDocument();
    expect(screen.getByText('Showing the first 2 of 12 photos.')).toBeInTheDocument();
  });

  it('opens a photo and searches the library by it', async () => {
    await openExternalBrowser();
    renderBrowser();

    fireEvent.click(await screen.findByText('beach.png'));
    await waitFor(() => expect(screen.getByTestId('external-preview')).toBeInTheDocument());

    fireEvent.click(screen.getByTestId('external-search-photo'));

    await waitFor(() => expect(searchByImage).toHaveBeenCalledWith('E:\\beach.png'));
    expect(screen.queryByTestId('external-browser')).not.toBeInTheDocument();
  });

  it('adds the previewed photo to the library', async () => {
    await openExternalBrowser();
    renderBrowser();

    fireEvent.click(await screen.findByText('sunset.png'));
    await waitFor(() => expect(screen.getByTestId('external-preview')).toBeInTheDocument());
    fireEvent.click(screen.getByTestId('external-add-photo'));

    await waitFor(() => expect(importFiles).toHaveBeenCalledWith(['E:\\sunset.png'], null));
  });

  it('adds the whole folder to the library', async () => {
    await openExternalBrowser();
    renderBrowser();

    fireEvent.click(screen.getByTestId('external-add-folder'));

    await waitFor(() => expect(importFiles).toHaveBeenCalledWith(['E:\\'], 'E:\\'));
  });

  it('keeps the drive list and its free space inside the same dialog', async () => {
    await openExternalBrowser();
    renderBrowser();

    expect(await screen.findByTestId('external-drives-panel')).toBeInTheDocument();
    expect(await screen.findByText('Pendrive')).toBeInTheDocument();
    expect(screen.getByText(/free of/)).toBeInTheDocument();
  });

  it('opens a drive from the panel and sends it as the copy destination', async () => {
    const onUseDriveForCopy = vi.fn();
    await openExternalBrowser();
    render(
      <I18nProvider locale="en">
        <ExternalBrowser onUseDriveForCopy={onUseDriveForCopy} />
      </I18nProvider>,
    );

    fireEvent.click(await screen.findByText('Use for copy'));

    expect(onUseDriveForCopy).toHaveBeenCalledWith('E:\\');
  });

  it('navigates into a sub-folder', async () => {
    await openExternalBrowser();
    renderBrowser();
    listExternalImages.mockResolvedValue({
      folder: 'E:\\Trip',
      parent: 'E:\\',
      folders: [],
      images: [listing.images[0]],
      total: 1,
    });

    fireEvent.click(screen.getByRole('button', { name: /Trip/ }));

    await waitFor(() => expect(listExternalImages).toHaveBeenCalledWith('E:\\Trip'));
  });
});
