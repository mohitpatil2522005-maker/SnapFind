//! i18n runtime: message lookup with ICU-style `{placeholder}` interpolation and
//! LDML plural selection, plus the React provider that keeps `<html lang dir>`
//! in sync with the active locale. Pure of app state — persistence lives in the
//! settings store; the provider reports changes through `onChange`.

import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
  type ReactNode,
} from 'react';

import {
  createFormatters,
  formatCount,
  resolveFormatLocale,
  type ByteUnit,
  type Formatters,
} from './format';
import { en, type MessageKey, type TypedCatalog } from './locales/en';
import {
  directionFor,
  negotiateLocale,
  type LocaleId,
  type MessageParams,
  type MessageValue,
  type PluralForms,
  type TextDirection,
} from './types';

// English stays in the boot chunk (it is also the fallback catalog); every
// other locale is loaded on demand. This keeps ~450 kB of translations out of
// the entry chunk for users who never switch away from English.
const LOCALE_LOADERS: Record<LocaleId, () => Promise<TypedCatalog>> = {
  en: async () => en,
  hi: async () => (await import('./locales/hi')).hi,
  ar: async () => (await import('./locales/ar')).ar,
  es: async () => (await import('./locales/es')).es,
  fr: async () => (await import('./locales/fr')).fr,
  de: async () => (await import('./locales/de')).de,
  ja: async () => (await import('./locales/ja')).ja,
  zh: async () => (await import('./locales/zh')).zh,
  he: async () => (await import('./locales/he')).he,
};

const catalogCache: Partial<Record<LocaleId, TypedCatalog>> = { en };

/** Load and cache the message catalog for `locale` (English until resolved). */
export async function loadCatalog(locale: LocaleId): Promise<TypedCatalog> {
  const cached = catalogCache[locale];
  if (cached) return cached;
  const loaded = await LOCALE_LOADERS[locale]();
  catalogCache[locale] = loaded;
  return loaded;
}

function pickPlural(forms: PluralForms, tag: string, count: number): string {
  const category = new Intl.PluralRules(tag).select(count) as keyof PluralForms;
  return forms[category] ?? forms.other;
}

function interpolate(
  raw: string,
  params: MessageParams | undefined,
  formatNumber: (value: number) => string,
): string {
  return raw.replace(/\{(\w+)\}/g, (match, name: string) => {
    const value = params?.[name];
    if (value === undefined) return match;
    return typeof value === 'number' ? formatNumber(value) : String(value);
  });
}

/**
 * Translate `key` for `tag` (BCP 47). Numbers are formatted with the locale's
 * grouping rules before interpolation; `count` also selects the plural form
 * (plain-string messages ignore `count`). A missing key renders as the key
 * itself so it is visible in dev output.
 */
export function translate(
  catalog: TypedCatalog,
  tag: string,
  key: MessageKey,
  params?: MessageParams,
): string {
  const value: MessageValue | undefined = catalog[key] ?? en[key];
  if (value === undefined) return key;
  const count = typeof params?.count === 'number' ? params.count : undefined;
  const raw = typeof value === 'string' ? value : pickPlural(value, tag, count ?? 0);
  return interpolate(raw, params, (n) => formatCount(tag, n));
}

export type TFunction = (key: MessageKey, params?: MessageParams) => string;

export interface I18nValue {
  locale: LocaleId;
  /** Region preference (formats only), or `null` to follow the language. */
  region: string | null;
  /** BCP 47 tag used for `Intl`. */
  tag: string;
  dir: TextDirection;
  t: TFunction;
  fmt: Formatters;
}

export interface I18nControls extends I18nValue {
  setLanguage(language: LocaleId): void;
  setRegion(region: string | null): void;
}

const I18nContext = createContext<I18nControls | null>(null);

export interface I18nProviderProps {
  children: ReactNode;
  /** Controlled UI language (from the settings store); omit for uncontrolled. */
  locale?: LocaleId;
  /** Controlled region preference (formats only); omit for uncontrolled. */
  region?: string | null;
  /** Initial language when uncontrolled (default: negotiate from browser). */
  initialLocale?: LocaleId;
  /** Initial region when uncontrolled (default: `null` → match language). */
  initialRegion?: string | null;
  /** Fired whenever the requested locale/region changes (for persistence). */
  onChange?: (next: { locale: LocaleId; region: string | null }) => void;
}

export function I18nProvider({
  children,
  locale,
  region,
  initialLocale,
  initialRegion,
  onChange,
}: I18nProviderProps) {
  const [internalLocale, setInternalLocale] = useState<LocaleId>(
    () => initialLocale ?? negotiateLocale(undefined, navigator?.languages ?? []),
  );
  const [internalRegion, setInternalRegion] = useState<string | null>(initialRegion ?? null);

  const activeLocale = locale ?? internalLocale;
  const activeRegion = region !== undefined ? region : internalRegion;
  const tag = resolveFormatLocale(activeLocale, activeRegion);
  const dir = directionFor(activeLocale);
  const [catalog, setCatalog] = useState<TypedCatalog>(() => catalogCache[activeLocale] ?? en);

  useEffect(() => {
    const cached = catalogCache[activeLocale];
    if (cached) {
      setCatalog(cached);
      return;
    }
    let cancelled = false;
    setCatalog(en);
    void loadCatalog(activeLocale)
      .then((loaded) => {
        if (!cancelled) setCatalog(loaded);
      })
      .catch(() => {
        // Keep fallback English messages if a locale chunk fails to load.
      });
    return () => {
      cancelled = true;
    };
  }, [activeLocale]);

  const setLanguage = useCallback(
    (next: LocaleId) => {
      onChange?.({ locale: next, region: activeRegion });
      if (locale === undefined) setInternalLocale(next);
    },
    [onChange, activeRegion, locale],
  );
  const setRegion = useCallback(
    (next: string | null) => {
      onChange?.({ locale: activeLocale, region: next });
      if (region === undefined) setInternalRegion(next);
    },
    [onChange, activeLocale, region],
  );

  const value = useMemo<I18nControls>(() => {
    const t: TFunction = (key, params) => translate(catalog, tag, key, params);
    const fmt = createFormatters(tag, (unit: ByteUnit) =>
      translate(catalog, tag, `unit.${unit}` as MessageKey),
    );
    return {
      locale: activeLocale,
      region: activeRegion,
      tag,
      dir,
      t,
      fmt,
      setLanguage,
      setRegion,
    };
  }, [activeLocale, activeRegion, catalog, tag, dir, setLanguage, setRegion]);

  // Every window mounts this provider, so all of them flip together.
  useEffect(() => {
    const root = document.documentElement;
    root.lang = tag;
    root.dir = dir;
  }, [tag, dir]);

  return <I18nContext.Provider value={value}>{children}</I18nContext.Provider>;
}

/** Read the active i18n value (throws outside the provider). */
export function useI18n(): I18nControls {
  const value = useContext(I18nContext);
  if (!value) {
    throw new Error('useI18n must be used inside <I18nProvider>');
  }
  return value;
}

export {
  DEFAULT_LOCALE,
  LOCALES,
  directionFor,
  localeMeta,
  negotiateLocale,
  isLocaleId,
} from './types';
export type { LocaleId, LocaleMeta, MessageParams, TextDirection } from './types';
export type { MessageKey } from './locales/en';
export {
  createFormatters,
  formatBytes,
  formatCount,
  formatDate,
  formatDateTime,
  formatPercent,
  formatRelative,
  formattedLocale,
  resolveFormatLocale,
} from './format';
export type { ByteUnit, Formatters, UnitLabel } from './format';
