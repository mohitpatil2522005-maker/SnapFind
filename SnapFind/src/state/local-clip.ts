//! Local CLIP state: model/index status plus the background indexing pass.
//! Inference lives in `src/lib/clip/engine.ts`; this store mirrors the
//! face-scan state pattern (observable + explicit action functions).

import { observable } from '@legendapp/state';

import { loadThumbnail } from '@/lib/thumbnail-cache';
import {
  clearLocalClipIndex,
  listUnindexedForClip,
  localClipStatus,
  saveLocalEmbedding,
  searchLocalClip,
  type LocalClipMatch,
  type LocalClipStatus,
} from '@/tauri/commands';
import { f32ToBytes, loadClipEngine } from '@/lib/clip/engine';

export type LocalClipPhase = 'idle' | 'loading' | 'indexing' | 'ready' | 'error';

export interface LocalClipState {
  status: LocalClipStatus | null;
  phase: LocalClipPhase;
  processed: number;
  error: string | null;
}

export const localClip$ = observable<LocalClipState>({
  status: null,
  phase: 'idle',
  processed: 0,
  error: null,
});

let stopRequested = false;

async function sha256Hex(text: string): Promise<string> {
  const digest = await crypto.subtle.digest(
    'SHA-256',
    new TextEncoder().encode(text),
  );
  return [...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, '0')).join('');
}

export async function refreshLocalClipStatus(): Promise<void> {
  try {
    const status = await localClipStatus();
    localClip$.status.set(status);
    if (localClip$.phase.get() === 'idle') {
      localClip$.phase.set(status.indexed > 0 ? 'ready' : 'idle');
    }
  } catch (cause) {
    localClip$.error.set(cause instanceof Error ? cause.message : String(cause));
  }
}

/** Stop the running indexing pass at the next image boundary. */
export function stopLocalClipIndexing(): void {
  stopRequested = true;
}

/**
 * Embed every not-yet-indexed image from its thumbnail. Sequential by
 * design: the WASM session is single-threaded and thumbnail IPC already
 * bounds throughput. Progress lands in `localClip$.processed`.
 */
export async function buildLocalIndex(): Promise<void> {
  stopRequested = false;
  localClip$.error.set(null);
  localClip$.processed.set(0);
  localClip$.phase.set('loading');
  try {
    const engine = await loadClipEngine();
    const ids = await listUnindexedForClip();
    localClip$.phase.set('indexing');
    let processed = 0;
    for (const id of ids) {
      if (stopRequested) break;
      const thumbnail = await loadThumbnail(id);
      if (!thumbnail) continue;
      const vector = await engine.embedImage(thumbnail);
      await saveLocalEmbedding(id, f32ToBytes(vector), await sha256Hex(thumbnail));
      processed += 1;
      localClip$.processed.set(processed);
    }
    localClip$.phase.set('ready');
  } catch (cause) {
    localClip$.phase.set('error');
    localClip$.error.set(cause instanceof Error ? cause.message : String(cause));
  }
  await refreshLocalClipStatus();
}

/** Text → local CLIP cosine ranking over the on-device index. */
export async function searchLocalByText(text: string): Promise<LocalClipMatch[]> {
  const engine = await loadClipEngine();
  const vector = await engine.embedText(text);
  return searchLocalClip(f32ToBytes(vector), 24);
}

export async function clearLocalIndex(): Promise<void> {
  await clearLocalClipIndex();
  localClip$.processed.set(0);
  await refreshLocalClipStatus();
}
