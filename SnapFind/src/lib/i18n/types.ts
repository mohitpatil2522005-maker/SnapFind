//! i18n core types. The English catalog is the source of truth: `MessageKey`
//! and `TypedCatalog` are derived from it so a missing translation in any other
//! locale is a **compile error**, never a silent English fallback.

export type PluralForms = {
  zero?: string;
  one?: string;
  two?: string;
  few?: string;
  many?: string;
  other: string;
};

export type MessageValue = string | PluralForms;

export type Catalog = Record<string, MessageValue>;

/** Interpolation values. `count` additionally drives plural selection. */
export type MessageParams = Record<string, string | number>;

export type LocaleId = 'en' | 'hi' | 'ar' | 'es' | 'fr' | 'de' | 'ja' | 'zh' | 'he';

export type TextDirection = 'ltr' | 'rtl';

export interface LocaleMeta {
  id: LocaleId;
  /** Name in the language itself — never translated. */
  nativeName: string;
  dir: TextDirection;
  /** Default BCP 47 tag used for `Intl` when no region preference is saved. */
  bcp47: string;
}

export const LOCALES: readonly LocaleMeta[] = [
  { id: 'en', nativeName: 'English', dir: 'ltr', bcp47: 'en-US' },
  { id: 'hi', nativeName: 'हिन्दी', dir: 'ltr', bcp47: 'hi-IN' },
  { id: 'ar', nativeName: 'العربية', dir: 'rtl', bcp47: 'ar-EG' },
  { id: 'es', nativeName: 'Español', dir: 'ltr', bcp47: 'es-ES' },
  { id: 'fr', nativeName: 'Français', dir: 'ltr', bcp47: 'fr-FR' },
  { id: 'de', nativeName: 'Deutsch', dir: 'ltr', bcp47: 'de-DE' },
  { id: 'ja', nativeName: '日本語', dir: 'ltr', bcp47: 'ja-JP' },
  { id: 'zh', nativeName: '中文', dir: 'ltr', bcp47: 'zh-CN' },
  { id: 'he', nativeName: 'עברית', dir: 'rtl', bcp47: 'he-IL' },
];

export const DEFAULT_LOCALE: LocaleId = 'en';

export function isLocaleId(value: string): value is LocaleId {
  return LOCALES.some((locale) => locale.id === value);
}

/** Negotiate a UI locale: saved value → browser preference → `en`. */
export function negotiateLocale(
  saved: string | null | undefined,
  navigatorLanguages: readonly string[] = [],
): LocaleId {
  for (const candidate of [saved ?? '', ...navigatorLanguages]) {
    const base = candidate.toLowerCase().split('-')[0];
    if (isLocaleId(base)) return base;
  }
  return DEFAULT_LOCALE;
}

export function localeMeta(id: LocaleId): LocaleMeta {
  return LOCALES.find((locale) => locale.id === id) ?? LOCALES[0];
}

export function directionFor(id: LocaleId): TextDirection {
  return localeMeta(id).dir;
}
