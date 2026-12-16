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
    // The EmbeddingGemma repo is verified (commands/models.rs), so the
    // registry offers it for download like CLIP.
    expect(modelState(GEMMA).downloadAvailable).toBe(true);
    expect(modelState(GEMMA).totalBytes).toBe(567_874 + 308_890_624 + 20_323_312 + 1_156_830);
  });

  it('maps get_model_status onto the row state', async () => {
    invokeMock.mockResolvedValue({
      id: CLIP,
      displayName: 'CLIP ViT-B/16',
      totalBytes: 599_173_903,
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
      totalBytes: 599_173_903,
      downloadedBytes: 137_000_000,
      downloadAvailable: true,
    });
  });

  it('falls back to "unknown" when the backend command is missing', async () => {
    invokeMock.mockRejectedValue(new Error('command get_model_status not found'));
    await refreshModel(CLIP);
    expect(modelState(CLIP).status).toBe('unknown');
  });

  it('refuses to download a model the backend marks unavailable', async () => {
    // Honest "not configured" contract: when the backend registry reports no
    // verified source, no download is attempted instead of faking one.
    invokeMock.mockResolvedValue({
      id: GEMMA,
      displayName: 'EmbeddingGemma 2 (text)',
      totalBytes: 0,
      downloadedBytes: 0,
      installed: false,
      sourceUrl: null,
      downloadUrl: null,
      files: [],
      license: 'Gemma Terms of Use (Google)',
      downloadAvailable: false,
    });
    await startModelDownload(GEMMA);
    expect(modelState(GEMMA).status).toBe('unavailable');
    expect(invokeMock).not.toHaveBeenCalledWith(
      'save_model_chunk',
      expect.anything(),
      expect.anything(),
    );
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

  it('streams every file of a multi-file model in order', async () => {
    const files = [
      {
        fileName: 'model.onnx',
        downloadUrl: 'https://example.test/onnx/model.onnx',
        totalBytes: 6,
        downloadedBytes: 0,
        installed: false,
      },
      {
        fileName: 'model.onnx_data',
        downloadUrl: 'https://example.test/onnx/model.onnx_data',
        totalBytes: 4,
        downloadedBytes: 0,
        installed: false,
      },
    ];
    invokeMock.mockImplementation((cmd) =>
      cmd === 'get_model_status'
        ? Promise.resolve({
            id: GEMMA,
            displayName: 'EmbeddingGemma 2 (text)',
            totalBytes: 10,
            downloadedBytes: 0,
            installed: false,
            sourceUrl: 'https://huggingface.co/onnx-community/embeddinggemma-300m-ONNX',
            downloadUrl: files[0].downloadUrl,
            files,
            license: 'Gemma Terms of Use (Google)',
            downloadAvailable: true,
          })
        : Promise.resolve(4),
    );
    const seen: Array<{ url: string; fileName?: string }> = [];
    const bodies = new Map<string, Uint8Array[]>([
      [
        'https://example.test/onnx/model.onnx',
        [new Uint8Array([1, 2, 3]), new Uint8Array([4, 5, 6])],
      ],
      [
        'https://example.test/onnx/model.onnx_data',
        [new Uint8Array([7, 8]), new Uint8Array([9, 10])],
      ],
    ]);
    vi.stubGlobal(
      'fetch',
      vi.fn(async (url: string) => {
        seen.push({ url, fileName: undefined });
        const chunks = bodies.get(url) ?? [];
        let index = 0;
        return {
          ok: true,
          body: {
            getReader: () => ({
              read: async () =>
                index < chunks.length
                  ? { done: false, value: chunks[index++] }
                  : { done: true, value: undefined },
            }),
          },
        };
      }),
    );

    await startModelDownload(GEMMA);

    const chunksSent = invokeMock.mock.calls.filter(([cmd]) => cmd === 'save_model_chunk');
    expect(chunksSent).toHaveLength(4);
    // First file's chunks carry its name; so do the second file's.
    expect(chunksSent[0]?.[2]?.headers).toMatchObject({
      'x-model-id': GEMMA,
      'x-offset': '0',
      'x-file-name': 'model.onnx',
    });
    expect(chunksSent[2]?.[2]?.headers).toMatchObject({
      'x-offset': '0',
      'x-file-name': 'model.onnx_data',
    });
    expect(seen.map((entry) => entry.url)).toEqual([
      'https://example.test/onnx/model.onnx',
      'https://example.test/onnx/model.onnx_data',
    ]);
    expect(modelState(GEMMA).status).toBe('installed');
    expect(modelState(GEMMA).downloadedBytes).toBe(10);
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
