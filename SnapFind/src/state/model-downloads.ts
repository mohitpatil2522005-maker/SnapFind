//! Model download state machine for the visual/meaning search settings sections.
//! The backend contract (`get_model_status`, `download_model`,
//! `cancel_model_download`, the `model-download-progress` event) lives in
//! `docs/settings-contract.md` (sibling work) and is not implemented yet — every
//! backend call here is guarded so the store degrades to `unavailable` without
//! crashing.

import { observable } from '@legendapp/state';
import { invoke } from '@tauri-apps/api/core';

export type ModelId = 'clip-vit-base-patch16' | 'embeddinggemma-2-text';

export interface ModelDownloadState {
  status: 'not-installed' | 'downloading' | 'installed' | 'error' | 'unavailable';
  receivedBytes: number;
  totalBytes: number;
  error?: string;
}

const INITIAL: ModelDownloadState = {
  status: 'not-installed',
  receivedBytes: 0,
  totalBytes: 0,
};

export const modelDownloads = observable<Record<ModelId, ModelDownloadState>>({
  'clip-vit-base-patch16': { ...INITIAL },
  'embeddinggemma-2-text': { ...INITIAL },
});

interface ModelStatusResponse {
  status: string;
  receivedBytes?: number;
  totalBytes?: number;
}

interface ModelDownloadProgressEvent {
  model?: ModelId;
  status?: string;
  receivedBytes?: number;
  totalBytes?: number;
  error?: string;
}

function mapStatus(status: string): ModelDownloadState['status'] {
  switch (status) {
    case 'not-installed':
    case 'downloading':
    case 'installed':
    case 'error':
      return status;
    default:
      return 'unavailable';
  }
}

function setModelStatus(id: ModelId, patch: Partial<ModelDownloadState>): void {
  const current = modelDownloads[id].get();
  modelDownloads[id].set({ ...current, ...patch });
}

const progressUnlisteners = new Map<ModelId, () => void>();

async function listenModelDownloadProgress(id: ModelId): Promise<void> {
  if (progressUnlisteners.has(id)) return;
  try {
    const { listen } = await import('@tauri-apps/api/event');
    const unlisten = await listen<ModelDownloadProgressEvent>(
      'model-download-progress',
      (event) => {
        const payload = event.payload ?? {};
        if (payload.model && payload.model !== id) return;
        if (payload.status === 'installed' || payload.status === 'completed') {
          setModelStatus(id, { status: 'installed' });
          return;
        }
        if (payload.status === 'error') {
          setModelStatus(id, {
            status: 'error',
            error: typeof payload.error === 'string' ? payload.error : 'Download failed',
          });
          return;
        }
        setModelStatus(id, {
          receivedBytes:
            typeof payload.receivedBytes === 'number' ? payload.receivedBytes : undefined,
          totalBytes: typeof payload.totalBytes === 'number' ? payload.totalBytes : undefined,
        });
      },
    );
    progressUnlisteners.set(id, unlisten);
  } catch {
    // Event listeners unavailable — downloads still complete via status polling.
  }
}

/** Refresh the download state for a model from the backend. */
export async function refreshModelStatus(id: ModelId): Promise<void> {
  let response: ModelStatusResponse;
  try {
    response = await invoke<ModelStatusResponse>('get_model_status', { model: id });
  } catch {
    setModelStatus(id, { status: 'unavailable' });
    return;
  }
  setModelStatus(id, {
    status: mapStatus(response.status),
    receivedBytes: typeof response.receivedBytes === 'number' ? response.receivedBytes : 0,
    totalBytes: typeof response.totalBytes === 'number' ? response.totalBytes : 0,
  });
}

/** Start (or resume) a model download and stream progress while it runs. */
export async function startModelDownload(id: ModelId): Promise<void> {
  try {
    await invoke('download_model', { model: id });
  } catch {
    setModelStatus(id, { status: 'unavailable' });
    return;
  }
  setModelStatus(id, { status: 'downloading', error: undefined });
  void listenModelDownloadProgress(id);
}

/** Cancel a model download; leaves state untouched if the command is unavailable. */
export async function cancelModelDownload(id: ModelId): Promise<void> {
  try {
    await invoke('cancel_model_download', { model: id });
    setModelStatus(id, { status: 'not-installed', receivedBytes: 0, totalBytes: 0 });
  } catch {
    // Command unavailable: keep current state.
  }
}
