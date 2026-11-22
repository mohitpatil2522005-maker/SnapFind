//! One-time model download card (CLIP / EmbeddingGemma). Presentational: state
//! comes from `state/model-downloads.ts` via props; actions are callbacks.
//! Degrades to unavailable copy when the backend contract
//! (`get_model_status` / `save_model_chunk`) is missing.
//! Download is strictly user-initiated; copy states nothing is uploaded.
//!
//! The source line is composed manually (name · license · link) because
//! `MessageParams` accepts strings/numbers only — a ReactNode would be
//! stringified by `interpolate`.

import { useI18n } from '@/lib/i18n';
import { CloudIcon, DownloadIcon } from '@/components/ui/icons';
import { SettingRow } from './SettingRow';
import { SettingsButton } from './SettingsButton';
import { ProgressBar } from './ProgressBar';
import { openExternal } from '@/tauri/settings-windows';
import type { ModelDownloadState } from '@/state/model-downloads';

export interface ModelDownloadCardProps {
  model: ModelDownloadState;
  onDownload(): void;
  onCancel(): void;
  /** Deep-link target (`data-focus-id`). */
  focusId?: string;
}

export function ModelDownloadCard({
  model,
  onDownload,
  onCancel,
  focusId,
}: ModelDownloadCardProps) {
  const { t, fmt } = useI18n();
  const { status } = model;
  const sourceUrl = model.sourceUrl;
  // Model hubs list sizes in decimal megabytes ("391 MB"), so model sizes use
  // 1000-based steps here while the thumbnail cache keeps 1024-based ones.
  const modelSize = (bytes: number): string => {
    const units = ['b', 'kb', 'mb', 'gb', 'tb'] as const;
    let value = Math.max(0, bytes);
    let index = 0;
    while (value >= 1000 && index < units.length - 1) {
      value /= 1000;
      index += 1;
    }
    const digits = index === 0 || value >= 100 ? 0 : 1;
    return `${fmt.number(value, { maximumFractionDigits: digits })}\u00A0${t(`unit.${units[index]}`)}`;
  };
  const total = model.totalBytes;
  const done = model.downloadedBytes;
  const downloading = status === 'downloading';
  const installed = status === 'installed';
  const unavailable = status === 'unavailable';
  // A failed download is retryable: the store resets the partial file on a
  // fresh stream (see `startModelDownload` in state/model-downloads.ts).
  const retry = status === 'error' && !downloading;
  const withProgress = downloading || (status === 'error' && done > 0);

  const description = (() => {
    if (downloading) return t('model.downloading');
    if (installed) return t('model.installed', { size: modelSize(total) });
    if (status === 'error') {
      return t('model.error', { message: model.error ?? '' });
    }
    if (unavailable) return t('model.unavailable');
    return t('model.notInstalled', { size: modelSize(total) });
  })();

  const progressLine = t('model.progress', {
    done: modelSize(done),
    total: modelSize(total),
  });

  return (
    <SettingRow
      as="div"
      icon={<CloudIcon />}
      testId={focusId}
      title={t('model.title', { name: model.displayName })}
      description={description}
      footer={
        <>
          {withProgress && total > 0 ? (
            <div className="max-w-[520px]">
              <ProgressBar value={done} max={total} label={progressLine} />
              <p className="mt-1 text-xs text-sf-muted">{progressLine}</p>
            </div>
          ) : null}
          {sourceUrl ? (
            <span className="block text-xs text-sf-muted">
              {model.displayName} · {model.license} ·{' '}
              <button
                type="button"
                className="text-sf-accent underline decoration-dotted focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-sf-accent"
                onClick={() => void openExternal(sourceUrl)}
              >
                {model.sourceLabel}
              </button>
            </span>
          ) : null}
        </>
      }
      children={
        downloading ? (
          <SettingsButton onClick={onCancel}>{t('model.cancel')}</SettingsButton>
        ) : installed || unavailable ? null : (
          <SettingsButton
            variant="accent"
            icon={<DownloadIcon className="size-4" />}
            onClick={onDownload}
          >
            {retry ? t('model.retry') : t('model.download')}
          </SettingsButton>
        )
      }
    />
  );
}
