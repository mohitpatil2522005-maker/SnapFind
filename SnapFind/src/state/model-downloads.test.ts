//! Model download store tests. These exercise the **verified** backend
//! contract (`commands/models.rs`): `get_model_status` takes `{ modelId }` and
//! returns a camelCase `ModelStatus`; `save_model_chunk` takes a raw
//! octet-stream body with `x-model-id` / `x-offset` headers.

import { beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('@tauri-apps/api/core', () => ({
  invoke: vi.fn(),
}));

import { invoke } from '@tauri-apps/api/core';
import {
  cancelModelDownload,
  modelDownloads,
  modelState,
  refreshModel,
  startModelDownload,
} from './model-downloads';

const invokeMock = vi.mocked(invoke);
const CLIP = 'clip-vit-base-patch16';
const GEMMA = 'embeddinggemma-2-text';

function resetDownloads(): void {
  modelDownloads.set({});
}

describe('model downloads store', () => {
  beforeEach(() => {
    invokeMock.mockReset();
    resetDownloads();
    vi.unstubAllGlobals();
  });

  it('starts from the registry defaults', () => {
    expect(modelState(CLIP).status).toBe('unknown');
    expect(modelState(CLIP).downloadedBytes).toBe(0);
    expect(modelState(GEMMA).downloadAvailable).toBe(false);
  });

  it('maps get_model_status onto the row state', async () => {
    invokeMock.mockResolvedValue({
      id: CLIP,
      displayName: 'CLIP ViT-B/16',
      totalBytes: 391_000_000,
      downloadedBytes: 137_000_000,
      installed: false,
      sourceUrl: 'https://huggingface.co/Xenova/clip-vit-base-patch16',
      downloadUrl:
        'https://huggingface.co/Xenova/clip-vit-base-patch16/resolve/main/onnx/model.onnx',
      license: 'MIT (OpenAI CLIP)',
      downloadAvailable: true,
    });
    await refreshModel(CLIP);
    expect(invokeMock).toHaveBeenCalledWith('get_model_status', {
      modelId: CLIP,
    });
    expect(modelState(CLIP)).toMatchObject({
      status: 'not-installed',
      totalBytes: 391_000_000,
      downloadedBytes: 137_000_000,
      downloadAvailable: true,
    });
  });

  it('falls back to "unknown" when the backend command is missing', async () => {
    invokeMock.mockRejectedValue(new Error('command get_model_status not found'));
    await refreshModel(CLIP);
    expect(modelState(CLIP).status).toBe('unknown');
  });

  it('refuses to download a model the registry marks unavailable', async () => {
    await startModelDownload(GEMMA);
    expect(modelState(GEMMA).status).toBe('unavailable');
    expect(invokeMock).not.toHaveBeenCalled();
  });

  it('streams chunks with raw bodies and reports real progress', async () => {
    invokeMock.mockImplementation((cmd) =>
      cmd === 'get_model_status'
        ? Promise.reject(new Error('command get_model_status not found'))
        : Promise.resolve(4),
    );
    const chunks = [new Uint8Array([1, 2, 3, 4]), new Uint8Array([5, 6])];
    let index = 0;
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => ({
        ok: true,
        body: {
          getReader: () => ({
            read: async () =>
              index < chunks.length
                ? { done: false, value: chunks[index++] }
                : { done: true, value: undefined },
          }),
        },
      })),
    );
    modelState(CLIP); // ensure defaults
    await refreshModel(CLIP).catch(() => undefined);
    // Without a backend the registry marks CLIP downloadable via fallback only
    // after refresh; force the verified URL for this test:
    modelDownloads.set({
      ...modelDownloads.get(),
      [CLIP]: {
        ...modelState(CLIP),
        downloadAvailable: true,
        downloadUrl: 'https://example.test/model.onnx',
      },
    });

    await startModelDownload(CLIP);

    expect(invokeMock).toHaveBeenCalledWith('save_model_chunk', expect.any(Uint8Array), {
      headers: { 'x-model-id': CLIP, 'x-offset': '0' },
    });
    expect(modelState(CLIP).status).toBe('installed');
    expect(modelState(CLIP).downloadedBytes).toBe(6);
  });

  it('resets to not-installed after a cancel', () => {
    modelDownloads.set({
      ...modelDownloads.get(),
      [GEMMA]: {
        ...modelState(GEMMA),
        status: 'downloading',
        downloadedBytes: 50,
      },
    });
    cancelModelDownload(GEMMA);
    expect(modelState(GEMMA).status).toBe('not-installed');
    expect(modelState(GEMMA).downloadedBytes).toBe(50); // partial kept for resume
  });
});
