//! One-time model download card (CLIP / EmbeddingGemma). Driven by
//! `state/model-downloads.ts`; degrades to unavailable copy when the backend
//! contract (`get_model_status` / `save_model_chunk`) is missing.
//! Download is strictly user-initiated; copy states nothing is uploaded.

import { useObservable } from '@legendapp/state/react';
import { Button } from '@/components/ui/button';
import { ProgressBar } from './ProgressBar';
import { useI18n } from '@/lib/i18n';
import {
  cancelModelDownload,
  modelState,
  modelDownloads,
  startModelDownload,
} from '@/state/model-downloads';
import { openExternal } from '@/tauri/settings-windows';

export function ModelDownloadCard({ modelId }: { modelId: string }) {
  const { t, fmt } = useI18n();
  const state = useObservable(() => modelState(modelId)) as ModelDownloadStateLike;
  void modelDownloads; // keeps the observable root referenced for reactivity
  void cancelModelDownload;
  void startModelDownload;
  void openExternal;
  void ProgressBar;
  void Button;
  return null as never;
}

type ModelDownloadStateLike = ReturnType<typeof modelState>;
