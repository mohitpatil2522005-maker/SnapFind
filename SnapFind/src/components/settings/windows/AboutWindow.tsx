//! About window: app mark, version, short description, and access to the data
//! folder and the log file (both revealed in the OS file manager).

import { useState } from 'react';
import { open as openFileDialog } from '@tauri-apps/plugin-dialog';
import { readTextFile } from '@tauri-apps/plugin-fs';

import { useI18n } from '@/lib/i18n';
import {
  exportLibraryJsonl,
  importLibraryBackup,
  openDataFolder,
  openLog,
} from '@/tauri/commands';
import { openSettingsWindow } from '@/tauri/settings-windows';
import { MODEL_REGISTRY } from '@/state/model-downloads';
import { updateSetting } from '@/state/settings';
import { AppLogo, LayersIcon, ShieldIcon } from '@/components/ui/icons';
import { useFocusRequests } from '../focus';
import { FOCUS } from '../focusIds';
import { SettingsWindowShell, type SectionWindowProps } from '../SettingsWindowShell';
import { SettingsButton } from '../controls/SettingsButton';
import { useSettingsData } from '../useSettingsData';

export function AboutWindow({ focusId, embedded, embeddedOnBack }: SectionWindowProps) {
  useFocusRequests(focusId);
  const { t } = useI18n();
  const { version } = useSettingsData();
  const [backupStatus, setBackupStatus] = useState<string | null>(null);

  // Export My Data: metadata + OCR text as JSONL, saved locally by the user
  // (same download pattern as the diagnostics bundle in Advanced).
  const exportBackup = async (): Promise<void> => {
    try {
      const jsonl = await exportLibraryJsonl();
      const blob = new Blob([jsonl], { type: 'application/x-ndjson' });
      const url = URL.createObjectURL(blob);
      const anchor = document.createElement('a');
      anchor.href = url;
      anchor.download = 'snapfind-backup.jsonl';
      anchor.click();
      URL.revokeObjectURL(url);
      setBackupStatus(t('about.exportDone'));
    } catch {
      setBackupStatus(t('about.backupError'));
    }
  };

  const restoreBackup = async (): Promise<void> => {
    try {
      const picked = await openFileDialog({
        filters: [{ name: 'SnapFind backup', extensions: ['jsonl', 'json', 'txt'] }],
      });
      if (typeof picked !== 'string') return; // cancelled
      const jsonl = await readTextFile(picked);
      const report = await importLibraryBackup(jsonl);
      setBackupStatus(
        t('about.backupDone', {
          images: report.imagesRestored,
          ocr: report.ocrRestored,
          skipped: report.skipped,
        }),
      );
    } catch {
      setBackupStatus(t('about.backupError'));
    }
  };

  return (
    <SettingsWindowShell
      title={t('about.title')}
      embedded={embedded}
      onBack={embeddedOnBack ?? (() => void openSettingsWindow('hub'))}
    >
      <div className="mt-8 space-y-6">
        <div className="flex items-start gap-4 rounded-2xl bg-sf-card px-6 py-5">
          <AppLogo className="size-14 rounded-2xl" />
          <div className="min-w-0">
            <p className="text-[17px] font-semibold text-sf-text">
              {t('about.version', { version: version ?? '' })}
            </p>
            <p className="mt-1 text-sm leading-relaxed text-sf-muted">{t('about.desc')}</p>
          </div>
        </div>

        <div className="flex items-start gap-4 rounded-2xl bg-sf-card px-6 py-5">
          <ShieldIcon className="mt-0.5 size-5 shrink-0 text-sf-muted" aria-hidden="true" />
          <div className="min-w-0">
            <p className="text-[15px] font-semibold text-sf-text">{t('about.localTitle')}</p>
            <p className="mt-1 text-sm leading-relaxed text-sf-muted">{t('about.localDesc')}</p>
          </div>
        </div>

        <div className="flex items-start gap-4 rounded-2xl bg-sf-card px-6 py-5">
          <LayersIcon className="mt-0.5 size-5 shrink-0 text-sf-muted" aria-hidden="true" />
          <div className="min-w-0">
            <p className="text-[15px] font-semibold text-sf-text">{t('about.licensesTitle')}</p>
            <p className="mt-1 text-sm leading-relaxed text-sf-muted">
              {MODEL_REGISTRY.map((model) => `${model.displayName} · ${model.license}`).join(
                '  ·  ',
              )}
              {'  ·  '}
              {t('face.models.license')}
            </p>
          </div>
        </div>

        <div className="flex flex-wrap gap-3">
          <SettingsButton data-focus-id={FOCUS.about} onClick={() => void openDataFolder()}>
            {t('about.openData')}
          </SettingsButton>
          <SettingsButton onClick={() => void openLog()}>{t('about.openLog')}</SettingsButton>
          <SettingsButton
            data-testid="about-replay-onboarding"
            onClick={() => {
              updateSetting('onboarding_completed', 'false');
              updateSetting('onboarding_step', '0');
            }}
          >
            {t('onboarding.replay')}
          </SettingsButton>
          <SettingsButton data-testid="about-export-backup" onClick={() => void exportBackup()}>
            {t('about.exportBackup')}
          </SettingsButton>
          <SettingsButton data-testid="about-restore-backup" onClick={() => void restoreBackup()}>
            {t('about.restoreBackup')}
          </SettingsButton>
        </div>
        {backupStatus ? (
          <p role="status" className="text-xs text-sf-muted" data-testid="about-backup-status">
            {backupStatus}
          </p>
        ) : null}
      </div>
    </SettingsWindowShell>
  );
}
