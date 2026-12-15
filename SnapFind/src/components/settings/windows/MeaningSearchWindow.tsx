//! Search by meaning window: the semantic text-search toggle and the text
//! embedding model download row.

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
import { TypeIcon } from '@/components/ui/icons';
import { useFocusRequests } from '../focus';
import { FOCUS } from '../focusIds';
import { SettingsWindowShell, type SectionWindowProps } from '../SettingsWindowShell';
import { SettingRow } from '../controls/SettingRow';
import { ToggleSwitch } from '../controls/ToggleSwitch';
import { ModelDownloadCard } from '../controls/ModelDownloadCard';

const EMBEDDING_MODEL_ID = MODEL_REGISTRY[1].id;

export function MeaningSearchWindow({ focusId, embedded, embeddedOnBack }: SectionWindowProps) {
  useFocusRequests(focusId);
  const { t } = useI18n();
  const state = useSelector(() => settingsStore.get());
  const models = useSelector(() => modelDownloads.get());

  const meaningEnabled = state.meaning_search_enabled === 'true';
  const model = models[EMBEDDING_MODEL_ID] ?? modelState(EMBEDDING_MODEL_ID);

  return (
    <SettingsWindowShell
      title={t('section.meaning')}
      embedded={embedded}
      onBack={embeddedOnBack ?? (() => void openSettingsWindow('hub'))}
    >
      <div className="mt-8 space-y-3">
        <SettingRow
          as="div"
          icon={<TypeIcon />}
          testId={FOCUS.meaningToggle}
          title={t('meaning.toggle.title')}
          description={t('meaning.toggle.desc')}
          footer={<span className="text-xs text-sf-muted">{t('settings.sharedToggle')}</span>}
          children={
            <ToggleSwitch
              checked={meaningEnabled}
              label={t('meaning.toggle.title')}
              statusLabel={meaningEnabled ? t('common.on') : t('common.off')}
              onCheckedChange={(checked) =>
                void updateSetting('meaning_search_enabled', String(checked))
              }
            />
          }
        />

        <ModelDownloadCard
          focusId={FOCUS.meaningModel}
          model={model}
          onDownload={() => void startModelDownload(EMBEDDING_MODEL_ID)}
          onCancel={() => cancelModelDownload(EMBEDDING_MODEL_ID)}
        />
      </div>
    </SettingsWindowShell>
  );
}
