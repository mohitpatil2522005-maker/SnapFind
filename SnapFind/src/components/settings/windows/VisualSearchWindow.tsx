//! Visual search window: the "search by what images look like" toggle, the
//! powerful visual-model options that go with it (search with an image, group
//! look-alike photos into named SnapFind-only folders), the CLIP model row and
//! the GPU toggle.

import { useState } from 'react';
import { useSelector } from '@legendapp/state/react';

import { useI18n } from '@/lib/i18n';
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
import { Button } from '@/components/ui/button';
import { ChipIcon, EyeIcon, ImageIcon, LayersIcon } from '@/components/ui/icons';
import { useFocusRequests } from '../focus';
import { FOCUS } from '../focusIds';
import { SettingsWindowShell, type SectionWindowProps } from '../SettingsWindowShell';
import { SettingRow } from '../controls/SettingRow';
import { ToggleSwitch } from '../controls/ToggleSwitch';
import { ModelDownloadCard } from '../controls/ModelDownloadCard';

const CLIP_MODEL_ID = MODEL_REGISTRY[0].id;
const DEFAULT_THRESHOLD = 0.8;

function parseThreshold(value: string | undefined): number {
  const parsed = Number.parseFloat(value ?? '');
  return Number.isFinite(parsed) ? Math.min(0.99, Math.max(0.55, parsed)) : DEFAULT_THRESHOLD;
}

export function VisualSearchWindow({ focusId }: SectionWindowProps) {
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
    <SettingsWindowShell title={t('section.visual')} onBack={() => void openSettingsWindow('hub')}>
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
            <div className="flex flex-wrap items-center gap-3">
              <input
                type="range"
                min={55}
                max={99}
                step={1}
                value={Math.round(threshold * 100)}
                aria-label={t('visual.groups.threshold.title')}
                data-testid="group-threshold"
                onChange={(event) =>
                  void updateSetting(
                    'visual_group_threshold',
                    (Number.parseInt(event.target.value, 10) / 100).toFixed(2),
                  )
                }
                className="w-56 accent-indigo-600"
              />
              <Button size="sm" onClick={rebuild} disabled={rebuilding}>
                {rebuilding ? t('groups.rebuilding') : t('groups.rebuild')}
              </Button>
            </div>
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

        <SettingRow
          as="div"
          icon={<ChipIcon />}
          testId={FOCUS.visualGpu}
          title={t('visual.gpu.title')}
          description={t('visual.gpu.desc')}
          children={
            <ToggleSwitch
              checked={gpuEnabled}
              label={t('visual.gpu.title')}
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
