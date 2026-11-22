//! About settings: app version, description, data folder, log access.

import { open as openDialog } from '@tauri-apps/plugin-dialog';
import { open as openPath } from '@tauri-apps/plugin-opener';
import { Button } from '@/components/ui/button';
import { SettingsSection } from './SettingsSection';

export function AboutSettings() {
  const openDataFolder = async () => {
    try {
      // The dialog returns a path; we open it with the OS file manager.
      const selected = await openDialog({ directory: true, multiple: false });
      if (typeof selected === 'string') {
        await openPath(selected);
      }
    } catch {
      // Ignore errors
    }
  };

  const openLog = async () => {
    try {
      // Open the app log directory (best-effort)
      await openPath('logs');
    } catch {
      // Ignore errors
    }
  };

  return (
    <SettingsSection
      title="About"
      description="SnapFind version, app data location, and logs."
    >
      <div className="space-y-5">
        <div
          className="rounded-xl border border-slate-200 bg-white p-4 dark:border-slate-800 dark:bg-slate-900"
        >
          <div className="flex items-start gap-3">
            <svg
              className="w-6 h-6 text-indigo-600 flex-shrink-0 mt-0.5 dark:text-indigo-400"
              fill="currentColor"
              viewBox="0 0 24 24"
            >
              <path d="M12 2L2 7l10 5 10-5-10-5zM2 17l10 5 10-5M2 12l10 5 10-5" />
            </svg>
            <div>
              <div className="text-sm font-medium text-slate-900 dark:text-slate-100">
                SnapFind 0.1.0
              </div>
              <p className="text-xs text-slate-500">
                Find any screenshot or image by the text in it or by what it
                looks like. Everything stays on this PC.
              </p>
            </div>
          </div>
        </div>

        <div className="flex gap-2">
          <Button size="sm" variant="secondary" onClick={openDataFolder}>
            Open data folder
          </Button>
          <Button size="sm" variant="outline" onClick={openLog}>
            Open log
          </Button>
        </div>
      </div>
    </SettingsSection>
  );
}