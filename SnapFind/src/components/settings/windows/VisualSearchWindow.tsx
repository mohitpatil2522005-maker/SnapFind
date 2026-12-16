//! Visual search window: the "search by what images look like" toggle, the
//! powerful visual-model options that go with it (search with an image, group
//! look-alike photos into named SnapFind-only folders), the CLIP model row and
//! the GPU toggle.

import { useEffect, useState } from 'react';
import { useSelector } from '@legendapp/state/react';

import { useI18n } from '@/lib/i18n';
import { isMobileUi } from '@/lib/platform';
import { loadThumbnail } from '@/lib/thumbnail-cache';
import {
  buildLocalIndex,
  clearLocalIndex,
  localClip$,
  refreshLocalClipStatus,
  searchLocalByText,
  stopLocalClipIndexing,
} from '@/state/local-clip';
import type { LocalClipMatch } from '@/tauri/commands';
import { settings as settingsStore, updateSetting } from '@/state/settings';
import {
  MODEL_REGISTRY,
  cancelModelDownload,
  modelDownloads,
  modelState,
  startModelDownload,
} from '@/state/model-downloads';
import { openSettingsWindow } from '@/tauri/settings-windows';
import { rebuildImageGroups } from '@/tauri/commands';
import { toAppError } from '@/lib/errors';
import { SettingsButton } from '../controls/SettingsButton';
import { ChipIcon, EyeIcon, ImageIcon, LayersIcon } from '@/components/ui/icons';
import { useFocusRequests } from '../focus';
import { FOCUS } from '../focusIds';
import { SettingsWindowShell, type SectionWindowProps } from '../SettingsWindowShell';
import { SettingRow } from '../controls/SettingRow';
import { SliderField } from '../controls/SliderField';
import { ToggleSwitch } from '../controls/ToggleSwitch';
import { ModelDownloadCard } from '../controls/ModelDownloadCard';

const CLIP_MODEL_ID = MODEL_REGISTRY[0].id;

function ClipThumb({ imageId }: { imageId: string }) {
  const [url, setUrl] = useState<string | null>(null);
  useEffect(() => {
    let alive = true;
    void loadThumbnail(imageId).then((dataUrl) => {
      if (alive) setUrl(dataUrl);
    });
    return () => {
      alive = false;
    };
  }, [imageId]);
  return url ? (
    <img src={url} alt="" className="h-16 w-16 rounded-lg object-cover" />
  ) : (
    <span className="block h-16 w-16 rounded-lg bg-sf-elevated" aria-hidden="true" />
  );
}

/**
 * On-device CLIP index (webview inference, Rust cosine ranking): the
 * offline counterpart to the Jina visual channel above. The model file
 * comes from the download card; embeddings stay in local_embeddings.
 */
function LocalClipRow() {
  const { t } = useI18n();
  const clip = useSelector(() => localClip$.get());
  const [query, setQuery] = useState('');
  const [matches, setMatches] = useState<LocalClipMatch[] | null>(null);
  const [searchBusy, setSearchBusy] = useState(false);

  useEffect(() => {
    void refreshLocalClipStatus();
  }, []);

  const status = clip.status;
  const indexing = clip.phase === 'indexing' || clip.phase === 'loading';
  const description = status?.modelInstalled
    ? t('visual.localclip.desc', {
        indexed: status.indexed,
        total: status.total,
      })
    : t('visual.localclip.needModel');

  const runSearch = (): void => {
    if (!query.trim()) return;
    setSearchBusy(true);
    void searchLocalByText(query.trim())
      .then(setMatches)
      .catch(() => setMatches([]))
      .finally(() => setSearchBusy(false));
  };

  return (
    <SettingRow
      as="div"
      icon={<EyeIcon />}
      testId="visual-local-clip"
      title={t('visual.localclip.title')}
      description={description}
      footer={
        <span className="flex w-full flex-col gap-2">
          {clip.error ? (
            <span role="alert" className="text-xs text-sf-danger">
              {clip.error}
            </span>
          ) : null}
          {indexing ? (
            <span role="status" className="text-xs text-sf-muted">
              {t('visual.localclip.building', { processed: clip.processed })}
            </span>
          ) : null}
          <span className="flex flex-wrap items-center gap-2">
            <input
              value={query}
              onChange={(event) => setQuery(event.target.value)}
              onKeyDown={(event) => {
                if (event.key === 'Enter') runSearch();
              }}
              placeholder={t('visual.localclip.searchPlaceholder')}
              aria-label={t('visual.localclip.searchPlaceholder')}
              disabled={!status?.modelInstalled || indexing}
              className="min-h-11 min-w-0 flex-1 rounded-lg border border-sf-line bg-sf-field px-3 py-2 text-sm text-sf-text placeholder:text-sf-disabled-text focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-sf-accent"
            />
            <SettingsButton
              variant="accent"
              disabled={!status?.modelInstalled || indexing || searchBusy || !query.trim()}
              onClick={runSearch}
            >
              {t('visual.localclip.search')}
            </SettingsButton>
          </span>
          {matches ? (
            matches.length > 0 ? (
              <span className="flex flex-wrap gap-2" data-testid="local-clip-results">
                {matches.map((match) => (
                  <ClipThumb key={match.imageId} imageId={match.imageId} />
                ))}
              </span>
            ) : (
              <span className="text-xs text-sf-muted">{t('visual.localclip.noMatches')}</span>
            )
          ) : null}
        </span>
      }
    >
      {indexing ? (
        <SettingsButton variant="danger" onClick={() => stopLocalClipIndexing()}>
          {t('visual.localclip.stop')}
        </SettingsButton>
      ) : (
        <span className="flex items-center gap-2">
          <SettingsButton
            variant="accent"
            data-testid="local-clip-build"
            disabled={!status?.modelInstalled}
            onClick={() => void buildLocalIndex()}
          >
            {t('visual.localclip.build')}
          </SettingsButton>
          {(status?.indexed ?? 0) > 0 ? (
            <SettingsButton variant="ghost" onClick={() => void clearLocalIndex()}>
              {t('visual.localclip.clear')}
            </SettingsButton>
          ) : null}
        </span>
      )}
    </SettingRow>
  );
}
const DEFAULT_THRESHOLD = 0.8;

function parseThreshold(value: string | undefined): number {
  const parsed = Number.parseFloat(value ?? '');
  return Number.isFinite(parsed) ? Math.min(0.99, Math.max(0.55, parsed)) : DEFAULT_THRESHOLD;
}

export function VisualSearchWindow({ focusId, embedded, embeddedOnBack }: SectionWindowProps) {
  // Host-adaptive copy only; layout adaptation stays in the breakpoints.
  const mobile = isMobileUi();
  useFocusRequests(focusId);
  const { t } = useI18n();
  const state = useSelector(() => settingsStore.get());
  const models = useSelector(() => modelDownloads.get());

  const visualEnabled = state.visual_search_enabled === 'true';
  const gpuEnabled = state.gpu_acceleration_enabled === 'true';
  const groupingEnabled = state.visual_grouping_enabled === 'true';
  const threshold = parseThreshold(state.visual_group_threshold);
  const model = models[CLIP_MODEL_ID] ?? modelState(CLIP_MODEL_ID);

  const [rebuilding, setRebuilding] = useState(false);
  const [groupStatus, setGroupStatus] = useState<string | null>(null);
  const [groupError, setGroupError] = useState<string | null>(null);

  const rebuild = (): void => {
    setRebuilding(true);
    setGroupError(null);
    setGroupStatus(null);
    void rebuildImageGroups()
      .then((report) => {
        setGroupStatus(
          t('groups.report', {
            grouped: report.imagesGrouped,
            groups: report.groupsCreated + report.groupsKept,
            skipped: report.imagesSkipped,
          }),
        );
      })
      .catch((err: unknown) => setGroupError(toAppError(err).userMessage))
      .finally(() => setRebuilding(false));
  };

  return (
    <SettingsWindowShell
      title={t('section.visual')}
      embedded={embedded}
      onBack={embeddedOnBack ?? (() => void openSettingsWindow('hub'))}
    >
      <div className="mt-8 space-y-3">
        <SettingRow
          as="div"
          icon={<EyeIcon />}
          testId={FOCUS.visualToggle}
          title={t('visual.toggle.title')}
          description={t('visual.toggle.desc')}
          footer={<span className="text-xs text-sf-muted">{t('settings.sharedToggle')}</span>}
          children={
            <ToggleSwitch
              checked={visualEnabled}
              label={t('visual.toggle.title')}
              statusLabel={visualEnabled ? t('common.on') : t('common.off')}
              onCheckedChange={(checked) =>
                void updateSetting('visual_search_enabled', String(checked))
              }
            />
          }
        />

        <SettingRow
          as="div"
          icon={<ImageIcon />}
          testId="visual-image-search"
          title={t('visual.image.title')}
          description={t('visual.image.desc')}
        />

        <SettingRow
          as="div"
          icon={<LayersIcon />}
          testId="visual-grouping-toggle"
          title={t('visual.groups.toggle.title')}
          description={t('visual.groups.toggle.desc')}
          footer={<span className="text-sf-muted">{t('visual.groups.manageHint')}</span>}
          children={
            <ToggleSwitch
              checked={groupingEnabled}
              label={t('visual.groups.toggle.title')}
              statusLabel={groupingEnabled ? t('common.on') : t('common.off')}
              onCheckedChange={(checked) => {
                void updateSetting('visual_grouping_enabled', String(checked));
                if (checked) rebuild();
              }}
            />
          }
        />

        <SettingRow
          as="div"
          icon={<LayersIcon />}
          testId="visual-grouping-threshold"
          title={t('visual.groups.threshold.title')}
          description={t('visual.groups.threshold.desc', {
            percent: Math.round(threshold * 100),
          })}
          footer={
            <SliderField
              label={t('visual.groups.threshold.title')}
              value={Math.round(threshold * 100)}
              min={55}
              max={99}
              testId="group-threshold"
              formatValue={(value) => `${value}%`}
              onChange={(value) =>
                void updateSetting('visual_group_threshold', (value / 100).toFixed(2))
              }
              action={
                <SettingsButton variant="accent" onClick={rebuild} disabled={rebuilding}>
                  {rebuilding ? t('groups.rebuilding') : t('groups.rebuild')}
                </SettingsButton>
              }
            />
          }
        />

        {groupStatus ? (
          <p role="status" className="px-1 text-xs text-sf-positive">
            {groupStatus}
          </p>
        ) : null}
        {groupError ? (
          <p role="alert" className="px-1 text-xs text-sf-danger">
            {groupError}
          </p>
        ) : null}

        <ModelDownloadCard
          focusId={FOCUS.visualModel}
          model={model}
          onDownload={() => void startModelDownload(CLIP_MODEL_ID)}
          onCancel={() => cancelModelDownload(CLIP_MODEL_ID)}
        />

        <LocalClipRow />

        {/* Desktop: DirectX 12 GPU. Mobile: the phone’s neural engine (design
            spec §4.1 / §5). Same setting, same card, different accelerator. */}
        <SettingRow
          as="div"
          icon={<ChipIcon />}
          testId={FOCUS.visualGpu}
          title={mobile ? t('visual.npu.title') : t('visual.gpu.title')}
          description={mobile ? t('visual.npu.desc') : t('visual.gpu.desc')}
          children={
            <ToggleSwitch
              checked={gpuEnabled}
              label={mobile ? t('visual.npu.title') : t('visual.gpu.title')}
              statusLabel={gpuEnabled ? t('common.on') : t('common.off')}
              onCheckedChange={(checked) =>
                void updateSetting('gpu_acceleration_enabled', String(checked))
              }
            />
          }
        />
      </div>
    </SettingsWindowShell>
  );
}
