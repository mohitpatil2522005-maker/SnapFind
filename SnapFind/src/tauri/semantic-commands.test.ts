import { describe, expect, it, vi, beforeEach } from 'vitest';

const invoke = vi.fn();

vi.mock('@tauri-apps/api/core', () => ({
  invoke: (...args: unknown[]) => invoke(...args),
}));

import {
  clearJinaApiKey,
  getSemanticStatus,
  pauseSemanticIndex,
  rebuildSemanticIndex,
  resumeSemanticIndex,
  retryFailedEmbeddings,
  setJinaApiKey,
  startSemanticIndex,
  testJinaConnection,
} from './commands';

describe('Jina semantic command wrappers', () => {
  beforeEach(() => {
    invoke.mockReset();
    invoke.mockResolvedValue(undefined);
  });

  it('uses the snake_case command names registered in lib.rs', async () => {
    await getSemanticStatus();
    await startSemanticIndex();
    await pauseSemanticIndex();
    await resumeSemanticIndex();
    await rebuildSemanticIndex();
    await retryFailedEmbeddings();
    await clearJinaApiKey();

    expect(invoke.mock.calls.map((call) => call[0])).toEqual([
      'get_semantic_status',
      'start_semantic_index',
      'pause_semantic_index',
      'resume_semantic_index',
      'rebuild_semantic_index',
      'retry_failed_embeddings',
      'clear_jina_api_key',
    ]);
  });

  it('forwards the API key as `key`', async () => {
    await setJinaApiKey('jina_test');
    expect(invoke).toHaveBeenCalledWith('set_jina_api_key', { key: 'jina_test' });
  });

  it('returns the validation result for a key test', async () => {
    invoke.mockResolvedValue({
      ok: true,
      latencyMs: 120,
      textDim: 256,
      imageDim: 256,
      message: 'Connected.',
    });
    await expect(testJinaConnection()).resolves.toMatchObject({
      ok: true,
      textDim: 256,
      imageDim: 256,
    });
    expect(invoke).toHaveBeenCalledWith('test_jina_connection');
  });
});
