//! Local EmbeddingGemma state: model/index status plus the background
//! indexing pass over OCR text. Inference lives in
//! `src/lib/embeddinggemma/engine.ts`; this store mirrors the local-clip
//! state pattern (observable + explicit action functions).
//!
//! Nothing leaves the device: document vectors are computed here and handed
//! to the Rust storage half (`commands/local_meaning.rs`), and the search
//! query vector rides along in `SearchQuery.queryEmbedding`.

import { observable } from '@legendapp/state';

import {
  clearLocalMeaningIndex,
  getOcrResult,
  listUnindexedForMeaning,
  localMeaningStatus,
  saveLocalMeaningEmbedding,
  type LocalMeaningStatus,
} from '@/tauri/commands';
import { f32ToBytes } from '@/lib/clip/engine';
import { loadMeaningEngine } from '@/lib/embeddinggemma/engine';

export type LocalMeaningPhase = 'idle' | 'loading' | 'indexing' | 'ready' | 'error';

export interface LocalMeaningState {
  status: LocalMeaningStatus | null;
  phase: LocalMeaningPhase;
  processed: number;
  error: string | null;
}

export const localMeaning$ = observable<LocalMeaningState>({
  status: null,
  phase: 'idle',
  processed: 0,
  error: null,
});

let stopRequested = false;

async function sha256Hex(text: string): Promise<string> {
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text));
  return [...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, '0')).join('');
}

export async function refreshLocalMeaningStatus(): Promise<void> {
  try {
    const status = await localMeaningStatus();
    localMeaning$.status.set(status);
    if (localMeaning$.phase.get() === 'idle') {
      localMeaning$.phase.set(status.indexed > 0 ? 'ready' : 'idle');
    }
  } catch (cause) {
    localMeaning$.error.set(cause instanceof Error ? cause.message : String(cause));
  }
}

/** Stop the running indexing pass at the next image boundary. */
export function stopLocalMeaningIndexing(): void {
  stopRequested = true;
}

/**
 * Embed the OCR text of every not-yet-indexed image. Sequential by design:
 * the WASM session is single-threaded and one 300 MB model is already a
 * heavy neighbour. Images without OCR text are skipped (they are not in
 * the queue either). Progress lands in `localMeaning$.processed`.
 */
export async function buildLocalMeaningIndex(): Promise<void> {
  stopRequested = false;
  localMeaning$.error.set(null);
  localMeaning$.processed.set(0);
  localMeaning$.phase.set('loading');
  try {
    const engine = await loadMeaningEngine();
    const ids = await listUnindexedForMeaning();
    localMeaning$.phase.set('indexing');
    let processed = 0;
    for (const id of ids) {
      if (stopRequested) break;
      const record = await getOcrResult(id);
      const text = record?.fullText?.trim();
      if (!text) continue;
      const vector = await engine.embedDocument(text);
      await saveLocalMeaningEmbedding(id, f32ToBytes(vector), await sha256Hex(text));
      processed += 1;
      localMeaning$.processed.set(processed);
    }
    localMeaning$.phase.set('ready');
  } catch (cause) {
    localMeaning$.phase.set('error');
    localMeaning$.error.set(cause instanceof Error ? cause.message : String(cause));
  }
  await refreshLocalMeaningStatus();
}

/** Text → local EmbeddingGemma vector (query prefix applied, 256 dims). */
export async function embedMeaningQuery(text: string): Promise<Uint8Array> {
  const engine = await loadMeaningEngine();
  const vector = await engine.embedQuery(text);
  return f32ToBytes(vector);
}

export async function clearLocalMeaning(): Promise<void> {
  await clearLocalMeaningIndex();
  localMeaning$.processed.set(0);
  await refreshLocalMeaningStatus();
}
