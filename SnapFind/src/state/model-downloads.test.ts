import { beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('@tauri-apps/api/core', () => ({
  invoke: vi.fn(),
}));

import { invoke } from '@tauri-apps/api/core';
import {
  cancelModelDownload,
  modelDownloads,
  refreshModelStatus,
  startModelDownload,
} from './model-downloads';

const invokeMock = vi.mocked(invoke);

const INITIAL = { status: 'not-installed', receivedBytes: 0, totalBytes: 0 } as const;

function resetDownloads(): void {
  modelDownloads['clip-vit-base-patch16'].set({ ...INITIAL });
  modelDownloads['embeddinggemma-2-text'].set({ ...INITIAL });
}

describe('model downloads store', () => {
  beforeEach(() => {
    invokeMock.mockReset();
    resetDownloads();
  });

  it('starts every model as not-installed with zero bytes', () => {
    expect(modelDownloads['clip-vit-base-patch16'].get()).toEqual(INITIAL);
    expect(modelDownloads['embeddinggemma-2-text'].get()).toEqual(INITIAL);
  });

  it('marks a model unavailable when get_model_status is missing', async () => {
    invokeMock.mockRejectedValue(new Error('command get_model_status not found'));
    await refreshModelStatus('clip-vit-base-patch16');
    expect(modelDownloads['clip-vit-base-patch16'].get().status).toBe('unavailable');
    expect(invokeMock).toHaveBeenCalledWith('get_model_status', {
      model: 'clip-vit-base-patch16',
    });
  });

  it('maps an installed backend response', async () => {
    const totalBytes = 391 * 1024 * 1024;
    invokeMock.mockResolvedValue({ status: 'installed', receivedBytes: totalBytes, totalBytes });
    await refreshModelStatus('clip-vit-base-patch16');
    expect(modelDownloads['clip-vit-base-patch16'].get()).toEqual({
      status: 'installed',
      receivedBytes: totalBytes,
      totalBytes,
    });
  });

  it('maps a downloading backend response', async () => {
    invokeMock.mockResolvedValue({ status: 'downloading', receivedBytes: 100, totalBytes: 1000 });
    await refreshModelStatus('embeddinggemma-2-text');
    expect(modelDownloads['embeddinggemma-2-text'].get()).toEqual({
      status: 'downloading',
      receivedBytes: 100,
      totalBytes: 1000,
    });
  });

  it('treats unknown backend statuses as unavailable', async () => {
    invokeMock.mockResolvedValue({ status: 'weird' });
    await refreshModelStatus('clip-vit-base-patch16');
    expect(modelDownloads['clip-vit-base-patch16'].get().status).toBe('unavailable');
  });

  it('marks a model unavailable when download_model is missing', async () => {
    invokeMock.mockRejectedValue(new Error('command download_model not found'));
    await startModelDownload('embeddinggemma-2-text');
    expect(modelDownloads['embeddinggemma-2-text'].get().status).toBe('unavailable');
  });

  it('transitions to downloading when the download starts', async () => {
    invokeMock.mockResolvedValue(undefined);
    await startModelDownload('clip-vit-base-patch16');
    expect(modelDownloads['clip-vit-base-patch16'].get().status).toBe('downloading');
  });

  it('resets a model after a successful cancel', async () => {
    invokeMock.mockResolvedValue(undefined);
    modelDownloads['embeddinggemma-2-text'].set({
      status: 'downloading',
      receivedBytes: 50,
      totalBytes: 200,
    });
    await cancelModelDownload('embeddinggemma-2-text');
    expect(modelDownloads['embeddinggemma-2-text'].get()).toEqual(INITIAL);
  });

  it('leaves state untouched when cancel_model_download is unavailable', async () => {
    invokeMock.mockRejectedValue(new Error('command cancel_model_download not found'));
    modelDownloads['clip-vit-base-patch16'].set({
      status: 'downloading',
      receivedBytes: 50,
      totalBytes: 200,
    });
    await cancelModelDownload('clip-vit-base-patch16');
    expect(modelDownloads['clip-vit-base-patch16'].get()).toEqual({
      status: 'downloading',
      receivedBytes: 50,
      totalBytes: 200,
    });
  });
});
