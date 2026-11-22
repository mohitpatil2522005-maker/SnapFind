//! Model download row (visual / semantic search): status copy, licence +
//! source link, determinate progress and Download / Cancel. Progress values are
//! real — driven by `src/state/model-downloads.ts`, never faked.

import { useI18n } from '@/lib/i18n';
import type { ModelDownloadState } from '@/state/model-downloads';
import { openExternal } from '@/tauri/settings-windows';
import { DownloadIcon, ExternalLinkIcon } from '@/components/ui/icons';
import { SettingRow } from './SettingRow';
import { SettingsButton } from './SettingsButton';

export interface ModelDownloadCardProps {
  model: ModelDownloadState;
  onDownload(): void;
  onCancel(): void;
  focusId?: string;
}

export function ModelDownloadCard({
  model,
  onDownload,
  onCancel,
  focusId,
}: ModelDownloadCardProps) {
  const { t, fmt } = useI18n();
  const total = fmt.bytes(model.totalBytes);

  const statusLine = (() => {
    switch (model.status) {
      case 'installed':
        return t('model.installed', { size: total });
      case 'downloading':
        return t('model.downloading');
      case 'error':
        return t('model.error', {
          message: model.error ?? t('common.unavailable'),
        });
      case 'unavailable':
        return model.error
          ? t('common.error', { message: model.error })
          : t('model.unavailable');
      default:
        return t('model.notInstalled', { size: total });
    }
  })();

  const footer = (
    <>
      {model.sourceUrl ? (
        <button
          type="button"
          onClick={() => void openExternal(model.sourceUrl)}
          className="inline-flex items-start gap-1.5 text-start text-sf-accent hover:underline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-sf-accent"
        >
          <bdi dir="ltr" className="break-all">
            {t('model.source', {
              name: model.displayName,
              license: model.license,
              source: model.sourceLabel,
            })}
          </bdi>
          <ExternalLinkIcon className="mt-0.5 size-4 shrink-0 rtl:-scale-x-100" />
        </button>
      ) : null}
      {model.status === 'downloading' ? (
        <div>
          <progress
            className="sf-progress"
            value={model.downloadedBytes}
            max={Math.max(1, model.totalBytes)}
            aria-label={t('model.downloading')}
          />
          <div className="mt-1.5 text-sf-muted">
            {t('model.progress', {
              done: fmt.bytes(model.downloadedBytes),
              total,
            })}
          </div>
        </div>
      ) : null}
    </>
  );

  const trailing =
    model.status === 'downloading' ? (
      <SettingsButton onClick={onCancel}>{t('model.cancel')}</SettingsButton>
    ) : model.status === 'installed' ? null : (
      <SettingsButton variant="accent" onClick={onDownload}>
        {t('model.download')}
      </SettingsButton>
    );

  return (
    <SettingRow
      icon={<DownloadIcon />}
      focusId={focusId}
      title={t('model.title', { name: model.displayName })}
      description={statusLine}
      footer={footer}
      trailing={trailing}
    />
  );
}