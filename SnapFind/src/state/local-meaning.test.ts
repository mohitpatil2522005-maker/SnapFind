//! Local EmbeddingGemma store: status mapping, the OCR-text indexing pass
//! (skip empty text, persist vectors, progress) and query embedding. The
//! ONNX session is mocked — the real-model path is opt-in via
//! docs/testing-plan.md, same as CLIP.

import { beforeEach, describe, expect, it, vi } from 'vitest';

const commandsMock = vi.hoisted(() => ({
  localMeaningStatus: vi.fn(),
  listUnindexedForMeaning: vi.fn(),
  saveLocalMeaningEmbedding: vi.fn(),
  getOcrResult: vi.fn(),
  clearLocalMeaningIndex: vi.fn(),
  searchLocalMeaning: vi.fn(),
  // Named imports of the real `@/lib/clip/engine` (f32ToBytes lives there).
  fetchClipTokenizer: vi.fn(),
  readModelBytes: vi.fn(),
}));

vi.mock('@/tauri/commands', () => commandsMock);

const engineMock = vi.hoisted(() => ({
  embedDocument: vi.fn(),
  embedQuery: vi.fn(),
  dispose: vi.fn(),
}));

vi.mock('@/lib/embeddinggemma/engine', () => ({
  loadMeaningEngine: vi.fn(async () => engineMock),
  meaningModelReady: vi.fn(async () => true),
}));

import {
  buildLocalMeaningIndex,
  clearLocalMeaning,
  embedMeaningQuery,
  localMeaning$,
  refreshLocalMeaningStatus,
} from './local-meaning';

function status(
  overrides: Partial<{ modelInstalled: boolean; indexed: number; total: number }> = {},
) {
  return { modelInstalled: true, indexed: 0, total: 3, ...overrides };
}

describe('local meaning store', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    localMeaning$.set({ status: null, phase: 'idle', processed: 0, error: null });
    commandsMock.localMeaningStatus.mockResolvedValue(status());
    commandsMock.listUnindexedForMeaning.mockResolvedValue([]);
    commandsMock.saveLocalMeaningEmbedding.mockResolvedValue(undefined);
    commandsMock.clearLocalMeaningIndex.mockResolvedValue(0);
    engineMock.embedDocument.mockResolvedValue(new Float32Array([1, 0, 0]));
    engineMock.embedQuery.mockResolvedValue(new Float32Array([0, 1, 0]));
  });

  it('maps the backend status and flips idle → ready when rows exist', async () => {
    commandsMock.localMeaningStatus.mockResolvedValue(status({ indexed: 5, total: 9 }));
    await refreshLocalMeaningStatus();
    expect(localMeaning$.status.get()).toMatchObject({ indexed: 5, total: 9 });
    expect(localMeaning$.phase.get()).toBe('ready');
  });

  it('embeds OCR text of unindexed images and persists little-endian f32', async () => {
    commandsMock.listUnindexedForMeaning.mockResolvedValue(['img-a', 'img-b', 'img-c']);
    commandsMock.getOcrResult.mockImplementation(async (id: string) =>
      id === 'img-b' ? null : { fullText: id === 'img-a' ? '  invoice total  ' : '   ' },
    );

    await buildLocalMeaningIndex();

    // img-a had text; img-b had no OCR record; img-c was whitespace-only.
    expect(engineMock.embedDocument).toHaveBeenCalledTimes(1);
    expect(engineMock.embedDocument).toHaveBeenCalledWith('invoice total');
    expect(commandsMock.saveLocalMeaningEmbedding).toHaveBeenCalledTimes(1);
    const [imageId, embedding, hash] = commandsMock.saveLocalMeaningEmbedding.mock.calls[0] ?? [];
    expect(imageId).toBe('img-a');
    expect(embedding).toBeInstanceOf(Uint8Array);
    // [1, 0, 0] little-endian f32: 00 00 80 3f then two zeros.
    expect(Array.from(embedding as Uint8Array)).toEqual([0, 0, 128, 63, 0, 0, 0, 0, 0, 0, 0, 0]);
    expect(hash).toMatch(/^[0-9a-f]{64}$/);
    expect(localMeaning$.processed.get()).toBe(1);
    expect(localMeaning$.phase.get()).toBe('ready');
  });

  it('reports a load failure instead of pretending the index is ready', async () => {
    const { loadMeaningEngine } = await import('@/lib/embeddinggemma/engine');
    vi.mocked(loadMeaningEngine).mockRejectedValueOnce(new Error('model missing'));
    await buildLocalMeaningIndex();
    expect(localMeaning$.phase.get()).toBe('error');
    expect(localMeaning$.error.get()).toContain('model missing');
  });

  it('embeds a search query through the same engine', async () => {
    const bytes = await embedMeaningQuery('red planet');
    expect(engineMock.embedQuery).toHaveBeenCalledWith('red planet');
    expect(bytes).toBeInstanceOf(Uint8Array);
    // [0, 1, 0] little-endian f32: zero float, 1.0 (00 00 80 3f), zero float.
    expect(Array.from(bytes)).toEqual([0, 0, 0, 0, 0, 0, 128, 63, 0, 0, 0, 0]);
  });

  it('clears the index and refreshes', async () => {
    localMeaning$.status.set(status({ indexed: 2 }));
    await clearLocalMeaning();
    expect(commandsMock.clearLocalMeaningIndex).toHaveBeenCalled();
    expect(localMeaning$.status.get()?.indexed).toBe(0);
  });
});
