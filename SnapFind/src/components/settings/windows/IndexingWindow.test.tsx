//! Indexing window tests: distinguish missing-OCR enqueue ("Re-index now"),
//! FTS5-only rebuild ("Rebuild…"), and full re-scan/re-OCR ("Full re-index").

import { beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';

const reindexLibrary = vi.fn();
const rebuildSearchIndex = vi.fn();
const clearThumbnailCache = vi.fn();

vi.mock('@/tauri/settings-windows', () => ({
  openSettingsWindow: vi.fn().mockResolvedValue(undefined),
}));

vi.mock('@/tauri/commands', () => ({
  getStats: vi.fn(async () => ({ totalImages: 12, ocrDone: 10, ocrPending: 2, ocrFailed: 0 })),
  getThumbnailCacheStats: vi.fn(async () => ({ bytes: 4096, files: 4 })),
  listSearchFolders: vi.fn(async () => [{ folder: 'C:/Photos', count: 12 }]),
  getSettings: vi.fn(async () => ({})),
  setSetting: vi.fn(async () => undefined),
  getModelStatus: vi.fn(async () => {
    throw new Error('no backend');
  }),
  saveModelChunk: vi.fn(async () => 0),
  reindexLibrary: (mode: string) => reindexLibrary(mode),
  rebuildSearchIndex: () => rebuildSearchIndex(),
  clearThumbnailCache: () => clearThumbnailCache(),
}));

vi.mock('@tauri-apps/api/app', () => ({
  getVersion: vi.fn(async () => '0.2.0'),
}));

import { I18nProvider } from '@/lib/i18n';
import { IndexingWindow } from './IndexingWindow';

function renderIndexing(): void {
  render(
    <I18nProvider locale="en">
      <IndexingWindow focusId={null} />
    </I18nProvider>,
  );
}

describe('IndexingWindow', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    reindexLibrary.mockResolvedValue({
      mode: 'ocr',
      imagesScanned: 12,
      thumbnailsRegenerated: 0,
      ocrEnqueued: 2,
      indexRebuilt: false,
    });
    rebuildSearchIndex.mockResolvedValue(undefined);
    clearThumbnailCache.mockResolvedValue(undefined);
  });

  it('queues missing OCR jobs when Re-index now is clicked', async () => {
    renderIndexing();
    fireEvent.click(screen.getByTestId('indexing-reindex-ocr'));

    await waitFor(() => expect(reindexLibrary).toHaveBeenCalledWith('ocr'));
    expect(await screen.findByTestId('indexing-status')).toHaveTextContent(
      'Queued 2 images for OCR',
    );
  });

  it('requires confirmation before rebuilding the FTS5 index only', async () => {
    renderIndexing();
    fireEvent.click(screen.getByTestId('indexing-rebuild-fts'));
    expect(rebuildSearchIndex).not.toHaveBeenCalled();

    fireEvent.click(screen.getByTestId('indexing-rebuild-confirm'));
    await waitFor(() => expect(rebuildSearchIndex).toHaveBeenCalledTimes(1));
    expect(await screen.findByTestId('indexing-status')).toHaveTextContent(
      'Search index rebuilt from existing OCR text',
    );
  });

  it('runs a full re-index and reports scanned/thumbnail/OCR counts', async () => {
    reindexLibrary.mockResolvedValue({
      mode: 'full',
      imagesScanned: 12,
      thumbnailsRegenerated: 3,
      ocrEnqueued: 2,
      indexRebuilt: true,
    });
    renderIndexing();
    fireEvent.click(screen.getByTestId('indexing-full-reindex'));

    await waitFor(() => expect(reindexLibrary).toHaveBeenCalledWith('full'));
    expect(await screen.findByTestId('indexing-status')).toHaveTextContent(
      '12 scanned, 3 thumbnails regenerated, 2 queued for OCR, search index rebuilt',
    );
  });
});
