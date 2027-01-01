//! Settings, database encryption, app lock, on-device models, diagnostics and sync readiness.

import { invoke } from '@tauri-apps/api/core';

// ---------------------------------------------------------------------------
// Settings
// ---------------------------------------------------------------------------

export function getSettings(): Promise<Record<string, string>> {
  return invoke<Record<string, string>>('get_settings');
}

export function setSetting(key: string, value: string): Promise<void> {
  return invoke('set_setting', { key, value });
}

// ---------------------------------------------------------------------------
// Local database encryption (SQLCipher builds only; see db/mod.rs).
// The passphrase itself never comes back — only availability/configured
// booleans cross the IPC boundary.
// ---------------------------------------------------------------------------

/** True only on builds compiled with `--features encrypted`. */
export function dbEncryptionAvailable(): Promise<boolean> {
  return invoke<boolean>('db_encryption_available');
}

/** True when a passphrase is stored (OS keyring or environment variable). */
export function dbPassphraseConfigured(): Promise<boolean> {
  return invoke<boolean>('db_passphrase_configured');
}

/** Re-key the database and save the passphrase in the OS keyring. */
export function setDbPassphrase(passphrase: string): Promise<void> {
  return invoke('set_db_passphrase', { passphrase });
}

/** Decrypt the database in place and delete the keyring entry. */
export function removeDbPassphrase(): Promise<void> {
  return invoke('remove_db_passphrase');
}

// ---------------------------------------------------------------------------
// App lock (PIN gate over the window; see commands/settings.rs). Only the
// configured boolean and timeout cross the IPC boundary — never the PIN
// or its hash.
// ---------------------------------------------------------------------------

export interface AppLockStatus {
  configured: boolean;
  /** Auto-lock after this many idle minutes; 0 = lock on restart only. */
  timeoutMinutes: number;
}

export function getAppLockStatus(): Promise<AppLockStatus> {
  return invoke<AppLockStatus>('get_app_lock_status');
}

export function setAppLockPin(pin: string): Promise<void> {
  return invoke('set_app_lock_pin', { pin });
}

export function verifyAppLockPin(pin: string): Promise<boolean> {
  return invoke<boolean>('verify_app_lock_pin', { pin });
}

export function clearAppLockPin(pin: string): Promise<void> {
  return invoke('clear_app_lock_pin', { pin });
}

// ---------------------------------------------------------------------------
// Settings windows / on-device models (optional backend contract —
// docs/settings-contract.md). Every wrapper may reject while the command is
// unimplemented; callers degrade instead of assuming success.
// ---------------------------------------------------------------------------

/** One file of a model (multi-file models stream each file in turn). */
export interface ModelFileStatus {
  /** On-disk file name inside the model folder. */
  fileName: string;
  /** Direct file URL to stream from, when verified. */
  downloadUrl: string | null;
  totalBytes: number;
  downloadedBytes: number;
  installed: boolean;
}

export interface ModelStatus {
  id: string;
  displayName: string;
  totalBytes: number;
  downloadedBytes: number;
  installed: boolean;
  /** Source page, when verified; `null` for models without a verified repo. */
  sourceUrl: string | null;
  /** Direct file URL of the primary file, when verified. */
  downloadUrl: string | null;
  /** Per-file state, in download order. */
  files: ModelFileStatus[];
  license: string;
  /** Whether the UI may start a download for this model. */
  downloadAvailable: boolean;
}

export function getModelStatus(modelId: string): Promise<ModelStatus> {
  return invoke<ModelStatus>('get_model_status', { modelId });
}

export function listModels(): Promise<ModelStatus[]> {
  return invoke<ModelStatus[]>('list_models');
}

export interface AppPaths {
  dataDir: string;
  logFile: string;
}

export function getAppPaths(): Promise<AppPaths> {
  return invoke<AppPaths>('get_app_paths');
}

export interface SupportedLocale {
  code: string;
  englishName: string;
  nativeName: string;
  dir: 'ltr' | 'rtl';
  intlLocale: string;
  suggestedOcrLanguages: string[];
}

export function getSupportedLocales(): Promise<SupportedLocale[]> {
  return invoke<SupportedLocale[]>('get_supported_locales');
}

/**
 * Append one downloaded chunk to the on-disk model file. Raw body upload:
 * the chunk travels as `application/octet-stream`, metadata as headers (the
 * `tauri::ipc::Request` form allows only one parameter).
 */
export function saveModelChunk(
  modelId: string,
  offset: number,
  chunk: Uint8Array,
  fileName?: string,
): Promise<number> {
  const headers: Record<string, string> = {
    'x-model-id': modelId,
    'x-offset': String(offset),
  };
  // Multi-file models (EmbeddingGemma) name which file the chunk belongs
  // to; single-file models omit it and get the primary file.
  if (fileName) headers['x-file-name'] = fileName;
  return invoke<number>('save_model_chunk', chunk, { headers });
}

export function setSearchHotkey(shortcut: string): Promise<void> {
  return invoke('set_search_hotkey', { shortcut });
}

export function openDataFolder(): Promise<void> {
  return invoke('open_data_folder');
}

export function openLog(): Promise<void> {
  return invoke('open_log');
}

/**
 * Build the opt-in diagnostics bundle (counts, redacted settings, scrubbed
 * log tail) as a JSON string. Generated locally; the caller decides whether
 * to save/share it (docs/support-plan.md).
 */
export function exportDiagnostics(): Promise<string> {
  return invoke<string>('export_diagnostics');
}

/** Device-sync readiness (docs/sync.md). The token itself is never returned. */
export interface SyncStatus {
  enabled: boolean;
  mode: string;
  endpointConfigured: boolean;
  tokenConfigured: boolean;
  configured: boolean;
}

export function getSyncStatus(): Promise<SyncStatus> {
  return invoke<SyncStatus>('get_sync_status');
}
