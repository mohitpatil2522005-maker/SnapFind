//! Locale persistence: binds the i18n provider to the settings store and
//! broadcasts locale changes so every open settings window flips together.
//!
//! Language (`language`) selects the message catalog; region (`region`)
//! influences `Intl` formatting only. Both live in the settings key/value table
//! and therefore survive restarts.

import { useCallback, useEffect } from 'react';
import { emit, listen } from '@tauri-apps/api/event';
import { useSelector } from '@legendapp/state/react';

import { settings, updateSetting } from '@/state/settings';
import {
  isLocaleId,
  negotiateLocale,
  type LocaleId,
} from '@/lib/i18n';

/** Cross-window locale sync (all windows share one settings table). */
export const LOCALE_CHANGED_EVENT = 'settings://locale-changed';

export interface PersistedLocale {
  language: LocaleId;
  region: string | null;
  onLanguageChange(language: LocaleId): void;
  onRegionChange(region: string | null): void;
}

function broadcast(language: LocaleId, region: string | null): void {
  void emit(LOCALE_CHANGED_EVENT, {
    language,
    region: region ?? '',
  }).catch(() => {
    // Outside Tauri (browser/tests) there is nothing to broadcast to.
  });
}

export function usePersistedLocale(): PersistedLocale {
  const savedLanguage = useSelector(() => settings.language.get());
  const savedRegion = useSelector(() => settings.region.get());

  const language: LocaleId = isLocaleId(savedLanguage)
    ? savedLanguage
    : negotiateLocale(savedLanguage);
  const region = savedRegion.trim() === '' ? null : savedRegion;

  // Another window changed the locale → apply it here without re-persisting.
  useEffect(() => {
    let unlisten: (() => void) | undefined;
    let cancelled = false;
    try {
      void listen<{ language: string; region: string }>(
        LOCALE_CHANGED_EVENT,
        ({ payload }) => {
          if (isLocaleId(payload.language)) {
            settings.language.set(payload.language);
          }
          settings.region.set(payload.region ?? '');
        },
      )
        .then((fn) => {
          if (cancelled) fn();
          else unlisten = fn;
        })
        .catch(() => undefined);
    } catch {
      // No Tauri runtime — single-window mode, nothing to listen for.
    }
    return () => {
      cancelled = true;
      unlisten?.();
    };
  }, []);

  const onLanguageChange = useCallback((next: LocaleId) => {
    settings.language.set(next);
    void updateSetting('language', next);
    broadcast(next, settings.region.get() || null);
  }, []);

  const onRegionChange = useCallback((next: string | null) => {
    settings.region.set(next ?? '');
    void updateSetting('region', next ?? '');
    const current = settings.language.get();
    broadcast(isLocaleId(current) ? current : negotiateLocale(current), next);
  }, []);

  return { language, region, onLanguageChange, onRegionChange };
}