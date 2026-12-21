//! Language & region window: interface language (radio group), region select,
//! and live text-direction / preview lines for the active catalog. Persistence
//! goes through `usePersistedLocale` (the app root owns the `I18nProvider`).

import { useEffect, useMemo, useState } from 'react';
import { useSelector } from '@legendapp/state/react';

import { useI18n, LOCALES, localeMeta } from '@/lib/i18n';
import { usePersistedLocale } from '@/state/i18n';
import { settings as settingsStore, updateSetting } from '@/state/settings';
import { getOcrLanguageSuggestions } from '@/tauri/commands';
import { cn } from '@/lib/utils/cn';
import { openSettingsWindow } from '@/tauri/settings-windows';
import { useFocusRequests } from '../focus';
import { FOCUS } from '../focusIds';
import {
  SettingsWindowShell,
  SettingsSectionHeading,
  type SectionWindowProps,
} from '../SettingsWindowShell';

const REGIONS = ['US', 'GB', 'IN', 'EG', 'DE', 'JP'];

export function LanguageWindow({ focusId, embedded, embeddedOnBack }: SectionWindowProps) {
  useFocusRequests(focusId);
  const { t, fmt } = useI18n();
  const { language, region, onLanguageChange, onRegionChange } = usePersistedLocale();

  const dirLabel =
    localeMeta(language).dir === 'rtl' ? t('language.direction.rtl') : t('language.direction.ltr');

  // OCR recognition languages: the backend reads `ocr_languages` (a JSON array
  // of engine tags) when indexing. Selecting a UI locale only *suggests* tags
  // (settings-contract §4.5) — the chips show the persisted selection, falling
  // back to the suggestion for display until the user confirms by toggling.
  const persistedOcr = useSelector(() => settingsStore.ocr_languages.get());
  const [suggestions, setSuggestions] = useState<string[]>([]);

  useEffect(() => {
    let cancelled = false;
    void getOcrLanguageSuggestions(language)
      .then((tags) => {
        if (!cancelled) setSuggestions(tags);
      })
      .catch(() => {
        if (!cancelled) setSuggestions([]);
      });
    return () => {
      cancelled = true;
    };
  }, [language]);

  const persistedTags = useMemo<readonly string[] | null>(() => {
    try {
      const parsed: unknown = JSON.parse(persistedOcr || '');
      return Array.isArray(parsed) && parsed.every((tag) => typeof tag === 'string')
        ? (parsed as string[])
        : null;
    } catch {
      return null;
    }
  }, [persistedOcr]);

  const ocrOptions = useMemo(
    () => [...new Set([...suggestions, ...(persistedTags ?? [])])],
    [suggestions, persistedTags],
  );
  const ocrSelected = persistedTags ?? suggestions;

  const toggleOcrLanguage = (tag: string): void => {
    const next = ocrSelected.includes(tag)
      ? ocrSelected.filter((item) => item !== tag)
      : [...ocrSelected, tag];
    if (next.length === 0) return;
    updateSetting('ocr_languages', JSON.stringify(next));
  };

  const preview = t('language.previewValue', {
    count: 253,
    date: fmt.date(new Date()),
    size: fmt.bytes(12_345_678),
  });

  return (
    <SettingsWindowShell
      title={t('language.title')}
      subtitle={t('language.desc')}
      embedded={embedded}
      onBack={embeddedOnBack ?? (() => void openSettingsWindow('hub'))}
    >
      <div className="mt-8 space-y-6">
        <section>
          <SettingsSectionHeading>{t('language.ui')}</SettingsSectionHeading>
          <div
            role="radiogroup"
            aria-label={t('language.ui')}
            data-focus-id={FOCUS.languageUi}
            className="space-y-2.5"
          >
            {LOCALES.map((locale) => {
              const selected = language === locale.id;
              return (
                <label
                  key={locale.id}
                  className={cn(
                    'flex min-h-11 cursor-pointer items-center gap-3 rounded-xl border bg-sf-card px-5 py-3.5 shadow-xs transition-colors hover:bg-sf-card-hover dark:shadow-none',
                    selected ? 'border-sf-accent' : 'border-sf-line',
                  )}
                >
                  <input
                    type="radio"
                    name="interface-language"
                    value={locale.id}
                    checked={selected}
                    onChange={() => onLanguageChange(locale.id)}
                    className="size-4 accent-sf-accent"
                  />
                  <span className="min-w-0 flex-1">
                    <span className="block text-[15px] font-semibold text-sf-text">
                      {locale.nativeName}
                    </span>
                    <span className="block text-[13px] text-sf-muted">
                      {t(
                        locale.dir === 'rtl' ? 'language.direction.rtl' : 'language.direction.ltr',
                      )}
                    </span>
                  </span>
                </label>
              );
            })}
          </div>
        </section>

        <section>
          <SettingsSectionHeading>{t('language.region')}</SettingsSectionHeading>
          <select
            aria-label={t('language.region')}
            value={region ?? ''}
            onChange={(event) => onRegionChange(event.target.value || null)}
            className="min-h-11 w-full max-w-xs rounded-lg border border-sf-line bg-sf-field px-3 py-2 text-[15px] text-sf-text focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-sf-accent"
          >
            <option value="">{t('language.region.system')}</option>
            {REGIONS.map((code) => (
              <option key={code} value={code}>
                {code}
              </option>
            ))}
          </select>
        </section>

        <section>
          <SettingsSectionHeading>{t('language.ocr.title')}</SettingsSectionHeading>
          <div className="rounded-xl border border-sf-line bg-sf-card px-5 py-4 shadow-xs dark:shadow-none">
            <p className="text-[13px] leading-[1.45] text-sf-muted">{t('language.ocr.desc')}</p>
            {ocrOptions.length > 0 ? (
              <div
                className="mt-3 flex flex-wrap gap-2"
                role="group"
                aria-label={t('language.ocr.title')}
              >
                {ocrOptions.map((tag) => {
                  const active = ocrSelected.includes(tag);
                  return (
                    <button
                      key={tag}
                      type="button"
                      aria-pressed={active}
                      onClick={() => toggleOcrLanguage(tag)}
                      className={cn(
                        'inline-flex min-h-9 items-center rounded-full border px-3.5 text-xs font-medium transition-colors',
                        'focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-sf-accent',
                        active
                          ? 'border-transparent bg-sf-accent text-sf-on-accent'
                          : 'border-sf-line bg-sf-field text-sf-secondary hover:bg-sf-card-hover hover:text-sf-text',
                      )}
                    >
                      <span dir="ltr">{tag}</span>
                    </button>
                  );
                })}
              </div>
            ) : null}
          </div>
        </section>

        <div className="rounded-xl border border-sf-line bg-sf-card px-5 py-4 shadow-xs dark:shadow-none">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="text-[15px] font-semibold text-sf-text">
              {t('language.direction')}
            </span>
            <span className="text-[13px] text-sf-muted">{dirLabel}</span>
          </div>
        </div>

        <div className="rounded-xl border border-sf-line bg-sf-card px-5 py-4 shadow-xs dark:shadow-none">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="text-[15px] font-semibold text-sf-text">{t('language.preview')}</span>
            <span className="font-mono text-[13px] text-sf-muted">{preview}</span>
          </div>
        </div>
      </div>
    </SettingsWindowShell>
  );
}
