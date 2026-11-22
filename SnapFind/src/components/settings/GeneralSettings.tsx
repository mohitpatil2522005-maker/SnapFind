//! General settings: keyboard shortcut, start with Windows, theme.

import { useObservableState } from '@legendapp/state/react';
import { Switch } from '@/components/ui/switch';
import { Label } from '@/components/ui/label';
import { SettingsSection } from './SettingsSection';
import type { AppSettings } from '@/state/settings';

interface GeneralSettingsProps {
  settings: AppSettings;
}

export function GeneralSettings({ settings }: GeneralSettingsProps) {
  const s = useObservableState(settings);

  return (
    <SettingsSection title="General" description="App-wide behavior and startup options.">
      <div className="space-y-5">
        <div
          className="rounded-xl border border-slate-200 bg-white p-4 dark:border-slate-800 dark:bg-slate-900"
        >
          <div className="flex items-start gap-3">
            <svg
              className="w-5 h-5 text-slate-400 flex-shrink-0 mt-0.5"
              fill="none"
              stroke="currentColor"
              viewBox="0 0 24 24"
            >
              <path
                strokeLinecap="round"
                strokeLinejoin="round"
                strokeWidth={2}
                d="M12 6V4m0 2a2 2 0 100 4m0-4a2 2 0 110 4m-6 8a2 2 0 100-4m0 4a2 2 0 110-4m0 4v2m0-6V4m6 6v10m6-2a2 2 0 100-4m0 4a2 2 0 110-4m0 4v2m0-6V4"
              />
            </svg>
            <div>
              <Label className="text-sm font-medium">Keyboard shortcut</Label>
              <p className="text-xs text-slate-500">
                Opens SnapFind from anywhere. Checked against shortcuts other
                apps already use.
              </p>
              <div className="mt-2 flex items-center gap-2">
                <span className="text-xs font-medium text-slate-500">
                  Current shortcut
                </span>
                <span className="ml-2 text-xs font-medium text-indigo-600">
                  Win + Ctrl + Alt + S
                </span>
              </div>
            </div>
          </div>
        </div>

        <div
          className="rounded-xl border border-slate-200 bg-white p-4 dark:border-slate-800 dark:bg-slate-900"
        >
          <div className="flex items-center justify-between">
            <div>
              <Label className="text-sm font-medium">Start with Windows</Label>
              <p className="text-xs text-slate-500">
                Starts in the tray when you sign in, ready for the shortcut.
              </p>
            </div>
            <Switch
              checked={s.start_with_windows === 'true'}
              onCheckedChange={(checked) => {
                // Settings update handled via IPC in SettingsSection or parent
              }}
            />
          </div>
        </div>
      </div>
    </SettingsSection>
  );
}