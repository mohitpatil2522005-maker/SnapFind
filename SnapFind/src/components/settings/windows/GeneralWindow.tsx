//! General window: global keyboard shortcut (modifier chips + key menu) and
//! start-with-Windows. Shortcut changes are persisted and handed to the backend
//! `set_search_hotkey` (optional contract — failure shows an inline warning).

import { useState } from 'react';
import { useSelector } from '@legendapp/state/react';

import { useI18n } from '@/lib/i18n';
import { useTheme } from '@/lib/use-theme';
import { settings as settingsStore, updateSetting } from '@/state/settings';
import { setSearchHotkey } from '@/tauri/commands';
import {
  disable as disableAutostart,
  enable as enableAutostart,
} from '@tauri-apps/plugin-autostart';
import { openSettingsWindow } from '@/tauri/settings-windows';
import { KeyboardIcon, MoonIcon, PowerIcon, SunIcon } from '@/components/ui/icons';
import { useFocusRequests } from '../focus';
import { FOCUS } from '../focusIds';
import { SettingsWindowShell, type SectionWindowProps } from '../SettingsWindowShell';
import { SettingRow } from '../controls/SettingRow';
import { SegmentedControl } from '../controls/SegmentedControl';
import { ToggleSwitch } from '../controls/ToggleSwitch';
import {
  ShortcutPicker,
  formatShortcut,
  parseShortcut,
  type ShortcutValue,
} from '../controls/ShortcutPicker';

type HotkeyStatus = 'idle' | 'registered' | 'conflict' | 'error';

export function GeneralWindow({ focusId, embedded, embeddedOnBack }: SectionWindowProps) {
  useFocusRequests(focusId);
  const { t } = useI18n();
  const state = useSelector(() => settingsStore.get());
  const { theme, setTheme } = useTheme();
  const [hotkeyStatus, setHotkeyStatus] = useState<HotkeyStatus>('idle');

  const shortcut = parseShortcut(state.search_hotkey || 'CmdOrCtrl+Shift+F');
  const startWithWindows = state.start_with_windows === 'true';

  const onShortcutChange = (value: ShortcutValue): void => {
    const chord = formatShortcut(value);
    void updateSetting('search_hotkey', chord);
    void setSearchHotkey(chord)
      .then(() => setHotkeyStatus('registered'))
      .catch((error: unknown) => {
        const message = error instanceof Error ? error.message : String(error);
        setHotkeyStatus(/conflict|in use|already/i.test(message) ? 'conflict' : 'error');
      });
  };

  return (
    <SettingsWindowShell
      title={t('section.general')}
      embedded={embedded}
      onBack={embeddedOnBack ?? (() => void openSettingsWindow('hub'))}
    >
      <div className="mt-8 space-y-3">
        {/* Appearance lives beside the shortcut so light/dark is settable from
            Settings too — the header button is a separate, dedicated control. */}
        <SettingRow
          as="div"
          icon={theme === 'dark' ? <MoonIcon /> : <SunIcon />}
          testId="general-appearance"
          title={t('appearance.title')}
          description={t('appearance.desc')}
          children={
            <SegmentedControl
              ariaLabel={t('appearance.title')}
              value={theme}
              onChange={setTheme}
              options={[
                { value: 'system', label: t('appearance.system') },
                { value: 'light', label: t('appearance.light') },
                { value: 'dark', label: t('appearance.dark') },
              ]}
            />
          }
        />

        <SettingRow
          as="div"
          icon={<KeyboardIcon />}
          testId={FOCUS.generalShortcut}
          title={t('general.shortcut.title')}
          description={t('general.shortcut.desc')}
          footer={
            <span className="flex flex-wrap items-center gap-x-2 gap-y-1">
              <span className="text-sf-positive">{t('general.shortcut.current')}</span>
              <bdi dir="ltr" className="text-sf-muted">
                {formatShortcut(shortcut)}
              </bdi>
              {hotkeyStatus === 'registered' ? (
                <span className="text-sf-positive">
                  · {t('general.shortcut.status.registered')}
                </span>
              ) : null}
              {hotkeyStatus === 'conflict' ? (
                <span className="text-sf-danger">· {t('general.shortcut.status.conflict')}</span>
              ) : null}
              {hotkeyStatus === 'error' ? (
                <span className="text-sf-danger">· {t('general.shortcut.status.error')}</span>
              ) : null}
            </span>
          }
          children={
            <ShortcutPicker
              value={shortcut}
              onChange={onShortcutChange}
              keyLabel={t('general.shortcut.keyLabel')}
            />
          }
        />

        <SettingRow
          as="div"
          icon={<PowerIcon />}
          testId={FOCUS.generalStartup}
          title={t('general.start.title')}
          description={t('general.start.desc')}
          children={
            <ToggleSwitch
              checked={startWithWindows}
              label={t('general.start.title')}
              statusLabel={startWithWindows ? t('common.on') : t('common.off')}
              onCheckedChange={(checked) => {
                void updateSetting('start_with_windows', String(checked));
                // Mirror the setting into the OS login item (desktop plugin;
                // failures leave the persisted intent for startup reconcile).
                void (checked ? enableAutostart() : disableAutostart()).catch(() => undefined);
              }}
            />
          }
        />
      </div>
    </SettingsWindowShell>
  );
}
