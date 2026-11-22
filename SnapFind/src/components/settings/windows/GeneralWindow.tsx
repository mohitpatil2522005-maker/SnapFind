//! General window: global keyboard shortcut (modifier chips + key menu) and
//! start-with-Windows. Shortcut changes are persisted and handed to the backend
//! `set_search_hotkey` (optional contract — failure shows an inline warning).

import { useState } from 'react';
import { useSelector } from '@legendapp/state/react';

import { useI18n } from '@/lib/i18n';
import { settings as settingsStore, updateSetting } from '@/state/settings';
import { setSearchHotkey } from '@/tauri/commands';
import { openSettingsWindow } from '@/tauri/settings-windows';
import { KeyboardIcon, PowerIcon } from '@/components/ui/icons';
import { useFocusRequests } from '../focus';
import { FOCUS } from '../focusIds';
import {
  SettingsWindowShell,
  type SectionWindowProps,
} from '../SettingsWindowShell';
import { SettingRow } from '../controls/SettingRow';
import { ToggleSwitch } from '../controls/ToggleSwitch';
import {
  ShortcutPicker,
  formatShortcut,
  parseShortcut,
  type ShortcutValue,
} from '../controls/ShortcutPicker';

type HotkeyStatus = 'idle' | 'registered' | 'conflict' | 'error';

export function GeneralWindow({ focusId }: SectionWindowProps) {
  useFocusRequests(focusId);
  const { t } = useI18n();
  const state = useSelector(() => settingsStore.get());
  const [hotkeyStatus, setHotkeyStatus] = useState<HotkeyStatus>('idle');

  const shortcut = parseShortcut(state.search_hotkey || 'Ctrl+Shift+S');
  const startWithWindows = state.start_with_windows === 'true';

  const onShortcutChange = (value: ShortcutValue): void => {
    const chord = formatShortcut(value);
    void updateSetting('search_hotkey', chord);
    void setSearchHotkey(chord)
      .then(() => setHotkeyStatus('registered'))
      .catch((error: unknown) => {
        const message = error instanceof Error ? error.message : String(error);
        setHotkeyStatus(
          /conflict|in use|already/i.test(message) ? 'conflict' : 'error',
        );
      });
  };

  return (
    <SettingsWindowShell
      title={t('section.general')}
      onBack={() =>
        void openSettingsWindow('hub', { title: t('app.title') })
      }
    >
      <div className="mt-8 space-y-3">
        <SettingRow
          icon={<KeyboardIcon />}
          focusId={FOCUS.generalShortcut}
          title={t('general.shortcut.title')}
          description={t('general.shortcut.desc')}
          footer={
            <span className="flex flex-wrap items-center gap-x-2 gap-y-1">
              <span className="text-sf-positive">
                {t('general.shortcut.current')}
              </span>
              <bdi dir="ltr" className="text-sf-muted">
                {formatShortcut(shortcut)}
              </bdi>
              {hotkeyStatus === 'registered' ? (
                <span className="text-sf-positive">
                  · {t('general.shortcut.status.registered')}
                </span>
              ) : null}
              {hotkeyStatus === 'conflict' ? (
                <span className="text-sf-danger">
                  · {t('general.shortcut.status.conflict')}
                </span>
              ) : null}
              {hotkeyStatus === 'error' ? (
                <span className="text-sf-danger">
                  · {t('general.shortcut.status.error')}
                </span>
              ) : null}
            </span>
          }
          trailing={
            <ShortcutPicker
              value={shortcut}
              onChange={onShortcutChange}
              keyLabel={t('general.shortcut.keyLabel')}
            />
          }
        />

        <SettingRow
          icon={<PowerIcon />}
          focusId={FOCUS.generalStartup}
          title={t('general.start.title')}
          description={t('general.start.desc')}
          trailing={
            <ToggleSwitch
              checked={startWithWindows}
              label={t('general.start.title')}
              statusLabel={startWithWindows ? t('common.on') : t('common.off')}
              onCheckedChange={(checked) =>
                void updateSetting('start_with_windows', String(checked))
              }
            />
          }
        />
      </div>
    </SettingsWindowShell>
  );
}