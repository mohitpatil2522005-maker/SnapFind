//! Language & region window: interface language (radio group), region select,
//! and live text-direction / preview lines for the active catalog. Persistence
//! goes through `usePersistedLocale` (the app root owns the `I18nProvider`).

import { useI18n, LOCALES, localeMeta } from '@/lib/i18n';
import { usePersistedLocale } from '@/state/i18n';
import { openSettingsWindow } from '@/tauri/settings-windows';
import { useFocusRequests } from '../focus';
import { FOCUS } from '../focusIds';
import {
  SettingsWindowShell,
  SettingsSectionHeading,
  type SectionWindowProps,
} from '../SettingsWindowShell';

const REGIONS = ['US', 'GB', 'IN', 'EG', 'DE', 'JP'];

export function LanguageWindow({ focusId }: SectionWindowProps) {
  useFocusRequests(focusId);
  const { t, fmt } = useI18n();
  const { language, region, onLanguageChange, onRegionChange } = usePersistedLocale();

  const dirLabel =
    localeMeta(language).dir === 'rtl' ? t('language.direction.rtl') : t('language.direction.ltr');

  const preview = t('language.previewValue', {
    count: 253,
    date: fmt.date(new Date()),
    size: fmt.bytes(12_345_678),
  });

  return (
    <SettingsWindowShell
      title={t('language.title')}
      subtitle={t('language.desc')}
      onBack={() => void openSettingsWindow('hub', { title: t('app.title') })}
    >
      <div className="mt-8 space-y-6">
        <section>
          <SettingsSectionHeading>{t('language.ui')}</SettingsSectionHeading>
          <div
            role="radiogroup"
            aria-label={t('language.ui')}
            data-focus-id={FOCUS.languageUi}
            className="space-y-2"
          >
            {LOCALES.map((locale) => (
              <label
                key={locale.id}
                className="flex cursor-pointer items-center gap-3 rounded-2xl bg-sf-card px-4 py-3.5 hover:bg-sf-card-hover"
              >
                <input
                  type="radio"
                  name="interface-language"
                  value={locale.id}
                  checked={language === locale.id}
                  onChange={() => onLanguageChange(locale.id)}
                  className="size-4 accent-sf-accent"
                />
                <span className="min-w-0 flex-1">
                  <span className="block text-sm font-medium text-sf-text">
                    {locale.nativeName}
                  </span>
                  <span className="block text-xs text-sf-muted">
                    {t(locale.dir === 'rtl' ? 'language.direction.rtl' : 'language.direction.ltr')}
                  </span>
                </span>
              </label>
            ))}
          </div>
        </section>

        <section>
          <SettingsSectionHeading>{t('language.region')}</SettingsSectionHeading>
          <select
            aria-label={t('language.region')}
            value={region ?? ''}
            onChange={(event) => onRegionChange(event.target.value || null)}
            className="w-full max-w-xs rounded-lg border border-sf-line bg-sf-field px-3 py-2 text-[15px] text-sf-text focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-sf-accent"
          >
            <option value="">{t('language.region.system')}</option>
            {REGIONS.map((code) => (
              <option key={code} value={code}>
                {code}
              </option>
            ))}
          </select>
        </section>

        <div className="rounded-2xl bg-sf-card px-4 py-3.5">
          <div className="flex items-center justify-between gap-3">
            <span className="text-sm font-medium text-sf-text">{t('language.direction')}</span>
            <span className="text-sm text-sf-muted">{dirLabel}</span>
          </div>
        </div>

        <div className="rounded-2xl bg-sf-card px-4 py-3.5">
          <div className="flex items-center justify-between gap-3">
            <span className="text-sm font-medium text-sf-text">{t('language.preview')}</span>
            <span className="text-sm text-sf-muted">{preview}</span>
          </div>
        </div>
      </div>
    </SettingsWindowShell>
  );
}
