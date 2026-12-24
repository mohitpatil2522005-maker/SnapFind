//! Settings store: key/value preferences persisted in the app's settings table
//! (`get_settings` / `set_setting` Tauri commands). Degrades to safe defaults
//! when the backend is unavailable (tests, browser preview).
//!
//! Every key is a Legend-State observable atom so `settings.theme.get()` style
//! reads work in components, and `updateSetting(key, value)` writes both the
//! local store and the backend.

import { observable } from '@legendapp/state';

import { getSettings, setSetting } from '@/tauri/commands';

export interface SettingsStore {
  theme: string;
  language: string;
  region: string;
  folder_options: string;
  visual_search_enabled: string;
  gpu_acceleration_enabled: string;
  search_hotkey: string;
  start_with_windows: string;
  auto_import_enabled: string;
  auto_import_folders: string;
  ocr_languages: string;
  ocr_confidence_threshold: string;
  screenshot_folder_auto_detect: string;
  telemetry_enabled: string;
  crash_reporting_enabled: string;
  sync_enabled: string;
  sync_mode: string;
  max_thumbnail_size: string;
  one_drive_placeholders_enabled: string;
  parallel_workers: string;
  meaning_search_enabled: string;
  /** Virtual photo groups (SnapFind-only folders of look-alike photos). */
  visual_grouping_enabled: string;
  /** Cosine similarity threshold for grouping, 0.55–0.99. */
  visual_group_threshold: string;
  /** ISO timestamp when the on-device 3-day trial ends (local accounts). */
  local_trial_ends_at: string;
  /** Opt-in cloud OCR fallback (off unless the user configures an endpoint). */
  cloud_ocr_enabled: string;
  /** User's own OCR Edge Function URL for the cloud fallback. */
  cloud_ocr_endpoint: string;
  /** Watch subfolders recursively in watched folders. */
  watch_recursive: string;
  /** JSON array of folder/file paths the watcher and import scans skip. */
  excluded_paths: string;
  /** Auto-lock timeout in minutes ("0" = on restart only). PIN itself is backend-only. */
  app_lock_timeout_minutes: string;
  /** First-run onboarding completion flag ("true" once finished/skipped). */
  onboarding_completed: string;
  /** Resume position inside onboarding (step index as string). */
  onboarding_step: string;
}

const DEFAULTS: SettingsStore = {
  theme: 'system',
  language: 'en',
  region: '',
  folder_options: '{}',
  visual_search_enabled: 'false',
  gpu_acceleration_enabled: 'false',
  // Matches the backend default (capture/smart.rs DEFAULT_SEARCH_HOTKEY) so a
  // fresh install shows the shortcut that is actually registered.
  search_hotkey: 'CmdOrCtrl+Shift+F',
  start_with_windows: 'false',
  auto_import_enabled: 'false',
  auto_import_folders: '',
  ocr_languages: '',
  ocr_confidence_threshold: '',
  screenshot_folder_auto_detect: 'false',
  telemetry_enabled: 'false',
  crash_reporting_enabled: 'false',
  sync_enabled: 'false',
  sync_mode: '',
  max_thumbnail_size: '',
  one_drive_placeholders_enabled: 'false',
  parallel_workers: String(navigator?.hardwareConcurrency ?? 4),
  meaning_search_enabled: 'false',
  visual_grouping_enabled: 'false',
  visual_group_threshold: '0.8',
  local_trial_ends_at: '',
  cloud_ocr_enabled: 'false',
  cloud_ocr_endpoint: '',
  watch_recursive: 'false',
  excluded_paths: '[]',
  app_lock_timeout_minutes: '5',
  onboarding_completed: '',
  onboarding_step: '0',
};

export const settings = observable<SettingsStore>(DEFAULTS);

/** Hydrate the store from the backend settings table. Safe to call repeatedly. */
export async function loadSettings(): Promise<void> {
  try {
    const saved = await getSettings();
    if (saved && typeof saved === 'object') {
      settings.set((current) => ({ ...current, ...(saved as Record<string, string>) }));
    }
  } catch {
    // Backend unavailable — keep defaults/local values.
  }
}

/**
 * Preference keys restored by "Reset all settings" (Advanced). Deliberately
 * excludes `folder_options` (the user's `in:name` folder aliases), `theme`
 * and `language` (owned by the theme/i18n hooks, and resetting them here would
 * fight the root providers), `ocr_languages` (seeded by the DB migration) and
 * `region` (follows the language hook). Photos/index data are never settings
 * keys, so a reset cannot touch them.
 */
export const RESET_SETTING_KEYS: ReadonlyArray<keyof SettingsStore> = [
  'visual_search_enabled',
  'visual_grouping_enabled',
  'visual_group_threshold',
  'meaning_search_enabled',
  'gpu_acceleration_enabled',
  'one_drive_placeholders_enabled',
  'parallel_workers',
  'search_hotkey',
  'start_with_windows',
  'ocr_confidence_threshold',
  'screenshot_folder_auto_detect',
  'cloud_ocr_enabled',
  'app_lock_timeout_minutes',
];

/** Restore RESET_SETTING_KEYS to DEFAULTS in the store and the backend. */
export function resetSettingsToDefaults(): void {
  for (const key of RESET_SETTING_KEYS) {
    updateSetting(key, DEFAULTS[key]);
  }
}

/** Persist one setting to the local store and the backend (fire-and-forget). */
export function updateSetting(key: string, value: string): void {
  settings.set((current) => ({ ...current, [key]: value }));
  void setSetting(key, value).catch(() => undefined);
}
