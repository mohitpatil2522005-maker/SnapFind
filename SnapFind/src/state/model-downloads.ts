//! On-device model state for visual / semantic search (CLIP, EmbeddingGemma).
//!
//! The settings UI is complete; the fetch/store engine is the backend contract
//! in `docs/settings-contract.md` (`get_model_status` / `save_model_chunk`).
//! Downloads are **strictly user-initiated** and nothing is uploaded — the copy
//! in the settings windows says so and this module keeps the promise. When the
//! backend contract is absent, actions resolve to `unavailable` instead of
//! faking progress.

import { observable } from '@legendapp/state';

import {
  getModelStatus,
  saveModelChunk,
  type ModelFileStatus,
  type ModelStatus,
} from '@/tauri/commands';

export type ModelStateStatus =
  'unknown' | 'not-installed' | 'downloading' | 'installed' | 'error' | 'unavailable';

export interface ModelDescriptor {
  id: string;
  displayName: string;
  license: string;
  /** Human-readable source shown in the UI (as in the reference screenshots). */
  sourceLabel: string;
  /** Source page, `null` when the repo id is not verified. */
  sourceUrl: string | null;
  /** Direct file URL, `null` when the repo id is not verified. */
  downloadUrl: string | null;
  /** Without the backend registry nothing may be downloaded. */
  downloadAvailable: boolean;
  /**
   * Reference download size from the settings design. The backend registry is
   * authoritative once `get_model_status` exists.
   */
  fallbackTotalBytes: number;
}

export interface ModelDownloadState {
  id: string;
  displayName: string;
  license: string;
  sourceLabel: string;
  sourceUrl: string | null;
  downloadUrl: string | null;
  downloadAvailable: boolean;
  totalBytes: number;
  downloadedBytes: number;
  /** Per-file state for multi-file models (empty until the backend reports it). */
  files: ModelFileStatus[];
  status: ModelStateStatus;
  error: string | null;
}

export const MODEL_REGISTRY: readonly ModelDescriptor[] = [
  {
    id: 'clip-vit-base-patch16',
    displayName: 'CLIP ViT-B/16',
    license: 'MIT (OpenAI CLIP)',
    sourceLabel: 'huggingface.co/Xenova/clip-vit-base-patch16',
    sourceUrl: 'https://huggingface.co/Xenova/clip-vit-base-patch16',
    // Verified by the backend registry (commands/models.rs).
    downloadUrl: 'https://huggingface.co/Xenova/clip-vit-base-patch16/resolve/main/onnx/model.onnx',
    downloadAvailable: true,
    // Exact size of the verified onnx/model.onnx (see commands/models.rs).
    // Model hubs list sizes in decimal megabytes — render with 1000-based
    // steps so the reference cue "599 MB" holds.
    fallbackTotalBytes: 599_173_903,
  },
  {
    id: 'embeddinggemma-2-text',
    displayName: 'EmbeddingGemma 2 (text)',
    // Gemma Terms of Use (Google) — not Apache; see commands/models.rs.
    license: 'Gemma Terms of Use (Google)',
    sourceLabel: 'huggingface.co/onnx-community/embeddinggemma-300m-ONNX',
    sourceUrl: 'https://huggingface.co/onnx-community/embeddinggemma-300m-ONNX',
    downloadUrl:
      'https://huggingface.co/onnx-community/embeddinggemma-300m-ONNX/resolve/main/onnx/model_quantized.onnx',
    downloadAvailable: true,
    // q8 graph + external-data sidecar + tokenizer + tokenizer config
    // (exact HF tree sizes; see commands/models.rs).
    fallbackTotalBytes: 567_874 + 308_890_624 + 20_323_312 + 1_156_830,
  },
];

export const modelDownloads = observable<Record<string, ModelDownloadState>>({});

const controllers = new Map<string, AbortController>();

function descriptorFor(modelId: string): ModelDescriptor {
  return (
    MODEL_REGISTRY.find((model) => model.id === modelId) ?? {
      id: modelId,
      displayName: modelId,
      license: '',
      sourceLabel: '',
      sourceUrl: null,
      downloadUrl: null,
      downloadAvailable: false,
      fallbackTotalBytes: 0,
    }
  );
}

function initialState(descriptor: ModelDescriptor): ModelDownloadState {
  return {
    id: descriptor.id,
    displayName: descriptor.displayName,
    license: descriptor.license,
    sourceLabel: descriptor.sourceLabel,
    sourceUrl: descriptor.sourceUrl,
    downloadUrl: descriptor.downloadUrl,
    downloadAvailable: descriptor.downloadAvailable,
    totalBytes: descriptor.fallbackTotalBytes,
    downloadedBytes: 0,
    files: [],
    status: 'unknown',
    error: null,
  };
}

/** Current state for a model (never throws — defaults for unknown ids). */
export function modelState(modelId: string): ModelDownloadState {
  return modelDownloads.get()[modelId] ?? initialState(descriptorFor(modelId));
}

function patch(modelId: string, changes: Partial<ModelDownloadState>): void {
  modelDownloads.set({
    ...modelDownloads.get(),
    [modelId]: { ...modelState(modelId), ...changes },
  });
}

/**
 * Ask the backend for the on-disk state. A missing command means the contract
 * is not implemented in this build: the row keeps showing `not-installed`
 * wording and downloads report `unavailable`.
 */
export async function refreshModel(modelId: string): Promise<ModelDownloadState> {
  try {
    const status: ModelStatus = await getModelStatus(modelId);
    const descriptor = descriptorFor(modelId);
    patch(modelId, {
      displayName: status.displayName || descriptor.displayName,
      license: status.license || descriptor.license,
      sourceLabel: descriptor.sourceLabel,
      sourceUrl: status.sourceUrl ?? null,
      downloadUrl: status.downloadUrl ?? null,
      downloadAvailable: status.downloadAvailable,
      totalBytes: status.totalBytes || descriptor.fallbackTotalBytes,
      downloadedBytes: status.downloadedBytes,
      files: status.files ?? [],
      status: status.installed ? 'installed' : 'not-installed',
      error: null,
    });
  } catch {
    patch(modelId, { status: 'unknown', error: null });
  }
  return modelState(modelId);
}

/**
 * Stream the model from its source and hand every chunk to the backend.
 * Progress is real (byte count from the network), cancel aborts the transfer.
 *
 * Multi-file models (EmbeddingGemma: graph + external-data sidecar +
 * tokenizer) stream their files one after another; the byte counter spans
 * the whole set so the progress bar still means "model installed".
 */
export async function startModelDownload(modelId: string): Promise<void> {
  if (controllers.has(modelId)) return;
  const controller = new AbortController();
  controllers.set(modelId, controller);

  try {
    // Ask the backend which files this model needs (and their exact sizes).
    let files: ModelFileStatus[] = [];
    try {
      const status: ModelStatus = await getModelStatus(modelId);
      files = status.files ?? [];
      patch(modelId, {
        downloadAvailable: status.downloadAvailable,
        totalBytes: status.totalBytes || modelState(modelId).totalBytes,
      });
    } catch {
      // Backend contract absent: fall through to the single-URL path below.
    }

    const current = modelState(modelId);
    if (!current.downloadAvailable && files.length === 0) {
      // No verified download in the backend registry — say so instead of faking it.
      patch(modelId, { status: 'unavailable', error: null });
      return;
    }

    // Fresh stream: always start at byte 0. The backend truncates the partial
    // file on a zero offset (see `append_chunk` in commands/models.rs), so
    // stale bytes from an earlier attempt are discarded.
    patch(modelId, { status: 'downloading', error: null, downloadedBytes: 0 });

    if (files.length > 0) {
      let done = 0;
      for (const file of files) {
        if (controller.signal.aborted) throw new DOMException('aborted', 'AbortError');
        if (!file.downloadUrl) {
          throw new Error(`no verified download URL for ${file.fileName}`);
        }
        const received = await streamFile(
          modelId,
          file.downloadUrl,
          file.fileName,
          controller,
          (bytes) => patch(modelId, { downloadedBytes: done + bytes }),
        );
        done += received;
        patch(modelId, { downloadedBytes: done });
      }
      if (controllers.get(modelId) !== controller) return; // superseded
      patch(modelId, { status: 'installed', error: null });
      return;
    }

    const downloadUrl = current.downloadUrl ?? current.sourceUrl;
    if (!downloadUrl) {
      patch(modelId, { status: 'unavailable', error: null });
      return;
    }
    const received = await streamFile(modelId, downloadUrl, undefined, controller, (bytes) => {
      patch(modelId, { downloadedBytes: bytes });
    });
    if (controllers.get(modelId) !== controller) return; // superseded
    patch(modelId, {
      status: 'installed',
      error: null,
      totalBytes: received || modelState(modelId).totalBytes,
    });
  } catch (error) {
    if (controllers.get(modelId) !== controller) return; // superseded by a newer download
    const aborted = controller.signal.aborted;
    patch(modelId, {
      // An aborted download returns to `not-installed` (deletable partial);
      // a network failure is `error` so the user can retry.
      status: aborted ? 'not-installed' : 'error',
      error: aborted ? null : error instanceof Error ? error.message : String(error),
    });
  } finally {
    if (controllers.get(modelId) === controller) controllers.delete(modelId);
  }
}

/**
 * Stream one file from `url` into the backend. `fileName` names which file
 * of a multi-file model this is (omitted for single-file models). Resolves
 * with the number of bytes received.
 */
async function streamFile(
  modelId: string,
  url: string,
  fileName: string | undefined,
  controller: AbortController,
  onProgress: (fileBytes: number) => void,
): Promise<number> {
  const response = await fetch(url, {
    signal: controller.signal,
    mode: 'cors',
  });
  if (!response.ok) throw new Error(`HTTP ${response.status}`);
  if (!response.body) throw new Error('empty response body');

  const reader = response.body.getReader();
  let offset = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    if (value && value.length > 0) {
      await saveModelChunk(modelId, offset, value, fileName);
      offset += value.length;
      onProgress(offset);
    }
  }
  return offset;
}

/** Abort an in-flight download. Partial bytes stay on disk for a resume. */
export function cancelModelDownload(modelId: string): void {
  const controller = controllers.get(modelId);
  if (controller) {
    controller.abort();
    controllers.delete(modelId);
  }
  patch(modelId, { status: 'not-installed', error: null });
}
