//! Optional Jina AI semantic ranking.

import { invoke } from '@tauri-apps/api/core';
import type { JinaTestResult, SemanticStatus } from '@/lib/db/types';

// ---------------------------------------------------------------------------
// Semantic ranking with Jina AI (see docs/jina-semantic-search.md)
// ---------------------------------------------------------------------------

export function getSemanticStatus(): Promise<SemanticStatus> {
  return invoke<SemanticStatus>('get_semantic_status');
}

export function setJinaApiKey(key: string): Promise<SemanticStatus> {
  return invoke<SemanticStatus>('set_jina_api_key', { key });
}

export function clearJinaApiKey(): Promise<SemanticStatus> {
  return invoke<SemanticStatus>('clear_jina_api_key');
}

export function testJinaConnection(): Promise<JinaTestResult> {
  return invoke<JinaTestResult>('test_jina_connection');
}

export function startSemanticIndex(): Promise<SemanticStatus> {
  return invoke<SemanticStatus>('start_semantic_index');
}

export function pauseSemanticIndex(): Promise<SemanticStatus> {
  return invoke<SemanticStatus>('pause_semantic_index');
}

export function resumeSemanticIndex(): Promise<SemanticStatus> {
  return invoke<SemanticStatus>('resume_semantic_index');
}

export function rebuildSemanticIndex(): Promise<SemanticStatus> {
  return invoke<SemanticStatus>('rebuild_semantic_index');
}

/** Re-arm embedding jobs that exhausted their retries. */
export function retryFailedEmbeddings(): Promise<SemanticStatus> {
  return invoke<SemanticStatus>('retry_failed_embeddings');
}
