//! Settings store using Legend-State. Mirrors the Rust `settings` key/value
//! table. Defaults are seeded in migration `002_tags.sql`; this store holds
//! the in-memory copy and persists changes via Tauri IPC.

import { observable } from '@legendapp/state';
import { getSettings, setSetting } from '@/tauri/commands';

export interface AppSettings {
  theme: string;
  language: string;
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
  // Extensible keys added by the settings UI
  start_with_windows: string;
  visual_search_enabled: string;
  meaning_search_enabled: string;
  gpu_acceleration_enabled: string;
  one_drive_placeholders_enabled: string;
  parallel_workers: string;
  // Settings windows (shortcut + locale)
  search_hotkey: string;
  region: string;
  /** JSON map of folder path → { name, includeSubfolders }. */
  folder_options: string;
  // Jina AI semantic ranking (see docs/jina-semantic-search.md). The API key
  // itself lives in the backend only — it is never part of this store.
  jina_rerank_enabled: string;
  jina_text_model: string;
  jina_omni_model: string;
  jina_reranker_model: string;
}

const DEFAULTS: AppSettings = {
  theme: 'system',
  language: 'en',
  auto_import_enabled: 'false',
  auto_import_folders: '[]',
  ocr_languages: '["en"]',
  ocr_confidence_threshold: '0.7',
  screenshot_folder_auto_detect: 'true',
  telemetry_enabled: 'false',
  crash_reporting_enabled: 'true',
  sync_enabled: 'false',
  sync_mode: 'manual',
  max_thumbnail_size: '256',
  start_with_windows: 'false',
  visual_search_enabled: 'false',
  meaning_search_enabled: 'false',
  gpu_acceleration_enabled: 'true',
  one_drive_placeholders_enabled: 'false',
  parallel_workers: '6',
  search_hotkey: 'Ctrl+Shift+S',
  region: '',
  folder_options: '{}',
  jina_rerank_enabled: 'true',
  jina_text_model: 'jina-embeddings-v5-text-small',
  jina_omni_model: 'jina-embeddings-v5-omni-nano',
  jina_reranker_model: 'jina-reranker-v3.5',
};

export const settings = observable<AppSettings>({ ...DEFAULTS });

let loaded = false;

/** Load all settings from Rust and hydrate the store. */
export async function loadSettings(): Promise<void> {
  if (loaded) return;
  try {
    const values = await getSettings();
    for (const [key, value] of Object.entries(values)) {
      if (key in settings.get()) {
        (settings as unknown as Record<string, { set(value: string): void }>)[key].set(value);
      }
    }
    loaded = true;
  } catch {
    // Keep defaults if the backend is unavailable; the next call retries
    // (each settings window re-reads the store, so this self-heals).
  }
}

/** Persist a single setting to Rust and update the local store. */
export async function updateSetting<K extends keyof AppSettings>(
  key: K,
  value: AppSettings[K],
): Promise<void> {
  const previous = settings[key].get();
  settings[key].set(value);
  try {
    await setSetting(key, String(value));
  } catch {
    // Revert: the store must never claim a value the backend didn't store.
    settings[key].set(previous);
  }
}

/** Reset all settings to defaults. */
export function resetToDefaults(): void {
  for (const [key, value] of Object.entries(DEFAULTS)) {
    (settings as unknown as Record<string, { set(value: string): void }>)[key].set(value);
  }
}

/** Get a typed setting value. */
export function getSetting<K extends keyof AppSettings>(key: K): AppSettings[K] {
  return settings.get()[key];
}

export default settings;
