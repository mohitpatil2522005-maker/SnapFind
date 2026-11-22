//! Visual search window: the "search by what images look like" toggle, the CLIP
//! model download row, and the GPU acceleration toggle.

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
import { ChipIcon, EyeIcon } from '@/components/ui/icons';
import { useFocusRequests } from '../focus';
import { FOCUS } from '../focusIds';
import {
  SettingsWindowShell,
  type SectionWindowProps,
} from '../SettingsWindowShell';
import { SettingRow } from '../controls/SettingRow';
import { ToggleSwitch } from '../controls/ToggleSwitch';
import { ModelDownloadCard } from '../controls/ModelDownloadCard';

const CLIP_MODEL_ID = MODEL_REGISTRY[0].id;

export function VisualSearchWindow({ focusId }: SectionWindowProps) {
  useFocusRequests(focusId);
  const { t } = useI18n();
  const state = useSelector(() => settingsStore.get());
  const models = useSelector(() => modelDownloads.get());

  const visualEnabled = state.visual_search_enabled === 'true';
  const gpuEnabled = state.gpu_acceleration_enabled === 'true';
  const model = models[CLIP_MODEL_ID] ?? modelState(CLIP_MODEL_ID);

  return (
    <SettingsWindowShell
      title={t('section.visual')}
      onBack={() => void openSettingsWindow('hub', { title: t('app.title') })}
    >
      <div className="mt-8 space-y-3">
        <SettingRow
          icon={<EyeIcon />}
          focusId={FOCUS.visualToggle}
          title={t('visual.toggle.title')}
          description={t('visual.toggle.desc')}
          trailing={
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

        <ModelDownloadCard
          focusId={FOCUS.visualModel}
          model={model}
          onDownload={() => void startModelDownload(CLIP_MODEL_ID)}
          onCancel={() => cancelModelDownload(CLIP_MODEL_ID)}
        />

        <SettingRow
          icon={<ChipIcon />}
          focusId={FOCUS.visualGpu}
          title={t('visual.gpu.title')}
          description={t('visual.gpu.desc')}
          trailing={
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