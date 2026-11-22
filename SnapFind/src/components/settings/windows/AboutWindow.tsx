//! About window: app mark, version, short description, and access to the data
//! folder and the log file (both revealed in the OS file manager).

import { useI18n } from '@/lib/i18n';
import { openDataFolder, openLog } from '@/tauri/commands';
import { openSettingsWindow } from '@/tauri/settings-windows';
import { AppLogo } from '@/components/ui/icons';
import { useFocusRequests } from '../focus';
import { FOCUS } from '../focusIds';
import { SettingsWindowShell, type SectionWindowProps } from '../SettingsWindowShell';
import { SettingsButton } from '../controls/SettingsButton';
import { useSettingsData } from '../useSettingsData';

export function AboutWindow({ focusId }: SectionWindowProps) {
  useFocusRequests(focusId);
  const { t } = useI18n();
  const { version } = useSettingsData();

  return (
    <SettingsWindowShell
      title={t('about.title')}
      onBack={() => void openSettingsWindow('hub', { title: t('app.title') })}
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

        <div className="flex flex-wrap gap-3">
          <SettingsButton data-focus-id={FOCUS.about} onClick={() => void openDataFolder()}>
            {t('about.openData')}
          </SettingsButton>
          <SettingsButton onClick={() => void openLog()}>{t('about.openLog')}</SettingsButton>
        </div>
      </div>
    </SettingsWindowShell>
  );
}
