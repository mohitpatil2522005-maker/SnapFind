//! Advanced settings: the opt-in cloud ranking panel and the on-device model
//! setup entry point.
//!
//! Jina used to be its own top-level "AI ranking" section in the normal flow.
//! It still works exactly the same, but it is now clearly optional and lives
//! behind Advanced, next to the model downloads that make local search work
//! without any cloud key (docs/first-run-auth-and-model-setup-plan.md D2).

import { useEffect, useState } from 'react';
import { useSelector } from '@legendapp/state/react';

import { useI18n } from '@/lib/i18n';
import { openSettingsWindow } from '@/tauri/settings-windows';
import { MODEL_REGISTRY, modelDownloads, refreshModel } from '@/state/model-downloads';
import { faces$, refreshFaceModels } from '@/state/faces';
import { KeyIcon, ModelIcon } from '@/components/ui/icons';
import { ModelSetupDialog } from '@/components/setup/ModelSetupDialog';
import { JinaRankingSettings } from '../JinaRankingSettings';
import {
  SettingsSectionHeading,
  SettingsWindowShell,
  type SectionWindowProps,
} from '../SettingsWindowShell';
import { SettingRow } from '../controls/SettingRow';
import { SettingsButton } from '../controls/SettingsButton';

const CLIP_ID = MODEL_REGISTRY[0]?.id ?? 'clip-vit-base-patch16';

export function AdvancedWindow(_props: SectionWindowProps) {
  const { t } = useI18n();
  const [setupOpen, setSetupOpen] = useState(false);
  const models = useSelector(() => modelDownloads.get());
  const faceModels = useSelector(() => faces$.models.get());

  useEffect(() => {
    void refreshModel(CLIP_ID);
    void refreshFaceModels();
  }, []);

  const clipInstalled = models[CLIP_ID]?.status === 'installed';
  const installed = (clipInstalled ? 1 : 0) + (faceModels.ready ? 1 : 0);
  const total = 2;

  return (
    <SettingsWindowShell
      title={t('section.advanced')}
      subtitle={t('advanced.subtitle')}
      onBack={() => void openSettingsWindow('hub')}
    >
      <SettingsSectionHeading>{t('advanced.cloudTitle')}</SettingsSectionHeading>
      <div className="mb-3 flex flex-wrap items-center gap-2">
        <span className="inline-flex items-center gap-1.5 rounded-full bg-amber-100 px-2.5 py-1 text-xs font-medium text-amber-800 dark:bg-amber-900/40 dark:text-amber-300">
          <KeyIcon className="size-3.5" />
          {t('advanced.cloudBadge')}
        </span>
        <p className="max-w-[72ch] text-[13px] leading-relaxed text-sf-muted">
          {t('advanced.cloudDesc')}
        </p>
      </div>
      <p className="mb-4 max-w-[72ch] text-xs leading-relaxed text-sf-muted">
        {t('advanced.jinaNote')}
      </p>
      <JinaRankingSettings />

      <div className="mt-8">
        <SettingRow
          as="div"
          icon={<ModelIcon />}
          title={t('advanced.modelsTitle')}
          description={t('advanced.modelsDesc')}
          footer={
            <span className="block text-xs text-sf-muted" data-testid="advanced-models-count">
              {t('advanced.modelsReady', { installed, total })}
            </span>
          }
          trailing={
            <SettingsButton variant="accent" onClick={() => setSetupOpen(true)}>
              {t('advanced.openSetup')}
            </SettingsButton>
          }
        />
      </div>

      <ModelSetupDialog open={setupOpen} onDismiss={() => setSetupOpen(false)} />
    </SettingsWindowShell>
  );
}
