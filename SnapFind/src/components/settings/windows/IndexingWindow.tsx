//! Indexing window: OneDrive online-only placeholders, parallel worker count,
//! live index stats with re-index/rebuild, and the thumbnail cache row.

import { useState } from 'react';
import { useSelector } from '@legendapp/state/react';

import { useI18n } from '@/lib/i18n';
import { settings as settingsStore, updateSetting } from '@/state/settings';
import { clearThumbnailCache, rebuildSearchIndex, reindexLibrary } from '@/tauri/commands';
import { clearThumbnailMemoryCache } from '@/lib/thumbnail-cache';
import { openSettingsWindow } from '@/tauri/settings-windows';
import {
  ActivityIcon,
  CloudIcon,
  FolderOpenIcon,
  ImageIcon,
  LayersIcon,
} from '@/components/ui/icons';
import { useFocusRequests } from '../focus';
import { FOCUS } from '../focusIds';
import { SettingsWindowShell, type SectionWindowProps } from '../SettingsWindowShell';
import { SettingRow } from '../controls/SettingRow';
import { ToggleSwitch } from '../controls/ToggleSwitch';
import { NumberStepper } from '../controls/NumberStepper';
import { SettingsButton } from '../controls/SettingsButton';
import { useSettingsData } from '../useSettingsData';

export function IndexingWindow({ focusId, embedded, embeddedOnBack }: SectionWindowProps) {
  useFocusRequests(focusId);
  const { t, fmt } = useI18n();
  const state = useSelector(() => settingsStore.get());
  const { stats, cache, logicalProcessors, refresh } = useSettingsData();
  const [armed, setArmed] = useState(false);
  const [busyMode, setBusyMode] = useState<'ocr' | 'rebuild' | 'full' | null>(null);
  const [statusMessage, setStatusMessage] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const oneDriveEnabled = state.one_drive_placeholders_enabled === 'true';
  const watchRecursive = state.watch_recursive === 'true';
  const workers = Number(state.parallel_workers) || 6;

  const indexSummary = [
    t('indexing.index.images', { count: stats?.totalImages ?? 0 }),
    t('indexing.index.withText', { count: stats?.ocrDone ?? 0 }),
    t('indexing.index.disk', { size: fmt.bytes(cache?.bytes ?? 0) }),
  ].join(' · ');

  const cacheDescription =
    cache && cache.files > 0
      ? t('indexing.cache.desc', {
          size: fmt.bytes(cache.bytes),
          files: cache.files,
        })
      : t('indexing.cache.empty');

  const runRebuild = (): void => {
    setError(null);
    setStatusMessage(null);
    setBusyMode('rebuild');
    void rebuildSearchIndex()
      .then(() => {
        setStatusMessage(
          'Search index rebuilt from existing OCR text (no folder re-scan or re-OCR).',
        );
        refresh();
      })
      .catch((cause: unknown) =>
        setError(
          t('common.error', {
            message: cause instanceof Error ? cause.message : String(cause),
          }),
        ),
      )
      .finally(() => setBusyMode(null));
  };

  const runMissingOcr = (): void => {
    setError(null);
    setStatusMessage(null);
    setBusyMode('ocr');
    void reindexLibrary('ocr')
      .then((report) => {
        setStatusMessage(
          `Queued ${report.ocrEnqueued} image${report.ocrEnqueued === 1 ? '' : 's'} for OCR (existing text kept).`,
        );
        refresh();
      })
      .catch((cause: unknown) =>
        setError(
          t('common.error', {
            message: cause instanceof Error ? cause.message : String(cause),
          }),
        ),
      )
      .finally(() => setBusyMode(null));
  };

  const runFullReindex = (): void => {
    setError(null);
    setStatusMessage(null);
    setBusyMode('full');
    void reindexLibrary('full')
      .then((report) => {
        setStatusMessage(
          `Full re-index complete: ${report.imagesScanned} scanned, ${report.thumbnailsRegenerated} thumbnails regenerated, ${report.ocrEnqueued} queued for OCR, search index rebuilt.`,
        );
        refresh();
      })
      .catch((cause: unknown) =>
        setError(
          t('common.error', {
            message: cause instanceof Error ? cause.message : String(cause),
          }),
        ),
      )
      .finally(() => setBusyMode(null));
  };

  const clearCache = (): void => {
    setError(null);
    void clearThumbnailCache()
      .then(() => {
        // The in-memory copies would otherwise keep showing the deleted cache.
        clearThumbnailMemoryCache();
        refresh();
      })
      .catch((cause: unknown) =>
        setError(
          t('common.error', {
            message: cause instanceof Error ? cause.message : String(cause),
          }),
        ),
      );
  };

  return (
    <SettingsWindowShell
      title={t('section.indexing')}
      embedded={embedded}
      onBack={embeddedOnBack ?? (() => void openSettingsWindow('hub'))}
    >
      {error ? (
        <p role="alert" className="mt-4 text-sm text-sf-danger">
          {error}
        </p>
      ) : null}

      <div className="mt-8 space-y-3">
        <SettingRow
          as="div"
          icon={<CloudIcon />}
          testId={FOCUS.indexingOnedrive}
          title={t('indexing.onedrive.title')}
          description={t('indexing.onedrive.desc')}
        >
          <ToggleSwitch
            checked={oneDriveEnabled}
            label={t('indexing.onedrive.title')}
            statusLabel={oneDriveEnabled ? t('common.on') : t('common.off')}
            onCheckedChange={(checked) =>
              void updateSetting('one_drive_placeholders_enabled', String(checked))
            }
          />
        </SettingRow>

        <SettingRow
          as="div"
          icon={<FolderOpenIcon />}
          title={t('indexing.watchRecursive.title')}
          description={t('indexing.watchRecursive.desc')}
        >
          <ToggleSwitch
            checked={watchRecursive}
            label={t('indexing.watchRecursive.title')}
            statusLabel={watchRecursive ? t('common.on') : t('common.off')}
            onCheckedChange={(checked) => void updateSetting('watch_recursive', String(checked))}
          />
        </SettingRow>

        <SettingRow
          as="div"
          icon={<ActivityIcon />}
          testId={FOCUS.indexingWorkers}
          title={t('indexing.workers.title')}
          description={t('indexing.workers.desc', { count: logicalProcessors })}
        >
          <NumberStepper
            value={workers}
            min={1}
            max={logicalProcessors}
            onChange={(next) => void updateSetting('parallel_workers', String(next))}
            increaseLabel={t('indexing.workers.increase')}
            decreaseLabel={t('indexing.workers.decrease')}
            summary={t('indexing.workers.summary', { count: workers })}
          />
        </SettingRow>

        <SettingRow
          as="div"
          icon={<LayersIcon />}
          testId={FOCUS.indexingIndex}
          title={t('indexing.index.title')}
          description={indexSummary}
          footer={
            <div className="space-y-1 text-xs text-sf-muted">
              <p>
                <strong>{t('indexing.index.reindex')}:</strong> queues missing OCR jobs without
                re-scanning. <strong>{t('indexing.index.rebuild')}:</strong> rebuilds the FTS5
                search index from stored text only (no re-OCR).{' '}
                <strong>{t('indexing.index.fullReindex')}:</strong> scans metadata, regenerates
                missing thumbnails, queues missing OCR, and rebuilds FTS5.
              </p>
              {statusMessage ? (
                <p
                  role="status"
                  data-testid="indexing-status"
                  className="font-medium text-sf-positive"
                >
                  {statusMessage}
                </p>
              ) : null}
            </div>
          }
        >
          {armed ? (
            <>
              <SettingsButton
                variant="danger"
                data-testid="indexing-rebuild-confirm"
                disabled={busyMode !== null}
                onClick={() => {
                  setArmed(false);
                  runRebuild();
                }}
              >
                Confirm rebuild
              </SettingsButton>
              <SettingsButton variant="ghost" onClick={() => setArmed(false)}>
                {t('common.cancel')}
              </SettingsButton>
            </>
          ) : (
            <>
              <SettingsButton
                data-testid="indexing-reindex-ocr"
                disabled={busyMode !== null}
                title="Queues images missing OCR without re-scanning folders"
                onClick={() => runMissingOcr()}
              >
                {t('indexing.index.reindex')}
              </SettingsButton>
              <SettingsButton
                data-testid="indexing-rebuild-fts"
                disabled={busyMode !== null}
                title="Rebuilds the FTS5 search index from stored OCR text only (no re-scan or re-OCR)"
                onClick={() => setArmed(true)}
              >
                {t('indexing.index.rebuild')}
              </SettingsButton>
              <SettingsButton
                data-testid="indexing-full-reindex"
                disabled={busyMode !== null}
                title="Scans metadata, regenerates missing thumbnails, queues missing OCR, and rebuilds FTS5"
                onClick={() => runFullReindex()}
              >
                {t('indexing.index.fullReindex')}
              </SettingsButton>
            </>
          )}
        </SettingRow>

        <SettingRow
          as="div"
          icon={<ImageIcon />}
          testId={FOCUS.indexingCache}
          title={t('indexing.cache.title')}
          description={cacheDescription}
        >
          <SettingsButton onClick={clearCache} disabled={!cache || cache.files === 0}>
            {t('indexing.cache.clear')}
          </SettingsButton>
        </SettingRow>
      </div>
    </SettingsWindowShell>
  );
}
