//! i18n tests: key parity across catalogs, LDML plural selection, interpolation,
//! Intl formatting (en-US vs ar-EG), locale negotiation, and provider wiring.

import { describe, expect, it } from 'vitest';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';

import {
  formatBytes,
  formatCount,
  formatDate,
  formatDateTime,
  formatPercent,
  formatRelative,
  resolveFormatLocale,
} from './format';
import { I18nProvider, translate, useI18n } from './index';
import { ar } from './locales/ar';
import { de } from './locales/de';
import { en, type MessageKey, type TypedCatalog } from './locales/en';
import { es } from './locales/es';
import { fr } from './locales/fr';
import { he } from './locales/he';
import { hi } from './locales/hi';
import { ja } from './locales/ja';
import { zh } from './locales/zh';
import {
  DEFAULT_LOCALE,
  isLocaleId,
  negotiateLocale,
  type LocaleId,
  type MessageParams,
  type PluralForms,
} from './types';

const CATALOGS: Record<LocaleId, TypedCatalog> = { en, hi, ar, es, fr, de, ja, zh, he };

const PLURAL_KEYS = [
  'folders.count',
  'folders.images',
  'folders.imagesIndexed',
  'indexing.workers.summary',
  'indexing.index.images',
  'library.selection.count',
  'copy.desc',
  'groupcopy.photoCount',
  'library.photoCount',
  'qr.filesReady',
  'qr.downloaded',
  'account.planTrial',
  'smart.matches',
  'android.photosCount',
  'share.photosReady',
] as const;

const AR_CATEGORIES = ['zero', 'one', 'two', 'few', 'many', 'other'] as const;

// Fixed instants so locale output is deterministic across runs.
const FIXED_DATE = new Date(2026, 9, 3, 18, 6);
const NOW = new Date(2026, 10, 22, 12, 0, 0);
const DAY_MS = 24 * 60 * 60 * 1000;

function placeholdersOf(value: string | PluralForms): string[] {
  const texts =
    typeof value === 'string' ? [value] : Object.values(value).filter((v) => typeof v === 'string');
  const found = new Set<string>();
  for (const text of texts) {
    for (const match of text.matchAll(/\{(\w+)\}/g)) found.add(match[1]);
  }
  return [...found].sort();
}

describe('catalog key parity', () => {
  it('hi covers exactly the English keys', () => {
    expect(Object.keys(hi).sort()).toEqual(Object.keys(en).sort());
  });

  it('ar covers exactly the English keys', () => {
    expect(Object.keys(ar).sort()).toEqual(Object.keys(en).sort());
  });

  it('every shipped catalog covers exactly the English keys', () => {
    const english = Object.keys(en).sort();
    for (const [id, catalog] of Object.entries(CATALOGS)) {
      expect(Object.keys(catalog).sort(), id).toEqual(english);
    }
  });

  it('every catalog preserves the English placeholders per key', () => {
    // Arabic singulars legitimately spell "one photo" without a numeral.
    const overrides: Record<string, string[]> = {
      'ar:visual.results.count.one': [],
      'ar:groups.members.one': [],
    };
    for (const [id, catalog] of Object.entries(CATALOGS)) {
      for (const key of Object.keys(en) as MessageKey[]) {
        const expected = overrides[`${id}:${key}`] ?? placeholdersOf(en[key]);
        expect(placeholdersOf(catalog[key]), `${id}:${key}`).toEqual(expected);
      }
    }
  });

  it('a pseudo-locale expansion keeps keys and placeholders intact', () => {
    // en-XA style transform: accent vowels and widen, placeholders untouched.
    const widen = (text: string) =>
      text
        .split(/(\{\w+\})/g)
        .map((segment) =>
          segment.startsWith('{')
            ? segment
            : segment.replace(
                /[aeiou]/g,
                (c) => ({ a: 'à', e: 'ë', i: 'ï', o: 'ö', u: 'ü' })[c] ?? c,
              ),
        )
        .join('') + ' [pseudo]';
    const pseudo: Record<string, string | PluralForms> = {};
    for (const [key, value] of Object.entries(en)) {
      pseudo[key] =
        typeof value === 'string'
          ? widen(value)
          : (Object.fromEntries(
              Object.entries(value).map(([form, text]) => [form, widen(text)]),
            ) as PluralForms);
    }
    const pseudoCatalog = pseudo as unknown as TypedCatalog;
    expect(Object.keys(pseudo).sort()).toEqual(Object.keys(en).sort());
    for (const key of Object.keys(en) as MessageKey[]) {
      expect(placeholdersOf(pseudo[key]), key).toEqual(placeholdersOf(en[key]));
    }
    expect(translate(pseudoCatalog, 'en-US', 'folders.images', { count: 3 })).toContain('3');
  });

  it('ar plural messages include every LDML category', () => {
    for (const key of PLURAL_KEYS) {
      expect(typeof en[key]).toBe('object');
      const forms = ar[key] as PluralForms;
      for (const category of AR_CATEGORIES) {
        expect(typeof forms[category], `${key}.${category}`).toBe('string');
      }
    }
  });

  it('every en plural key is plural in hi too', () => {
    for (const key of PLURAL_KEYS) {
      const hiForms = hi[key] as PluralForms;
      expect(typeof hiForms.one).toBe('string');
      expect(typeof hiForms.other).toBe('string');
    }
  });

  it('plain string keys stay plain strings in every catalog', () => {
    for (const key of Object.keys(en) as MessageKey[]) {
      if (PLURAL_KEYS.includes(key as (typeof PLURAL_KEYS)[number])) continue;
      expect(typeof hi[key]).toBe('string');
      expect(typeof ar[key]).toBe('string');
    }
  });
});

describe('plural selection', () => {
  it('en selects one/other and falls back to other for zero', () => {
    expect(translate(en, 'en-US', 'folders.images', { count: 1 })).toBe('1 image');
    expect(translate(en, 'en-US', 'folders.images', { count: 2 })).toBe('2 images');
    // en has no `zero` form → falls back to `other`.
    expect(translate(en, 'en-US', 'folders.images', { count: 0 })).toBe('0 images');
  });

  it('hi selects one/other', () => {
    expect(translate(hi, 'hi-IN', 'folders.images', { count: 1 })).toBe('1 छवि');
    expect(translate(hi, 'hi-IN', 'folders.images', { count: 2 })).toBe('2 छवियाँ');
  });

  it('ar selects zero/one/two/few/many/other by count', () => {
    expect(translate(ar, 'ar-EG', 'folders.images', { count: 0 })).toBe('لا صور');
    expect(translate(ar, 'ar-EG', 'folders.images', { count: 1 })).toBe('صورة واحدة');
    expect(translate(ar, 'ar-EG', 'folders.images', { count: 2 })).toBe('صورتان');
    // 3–10 → few; 11–99 → many; ≥100 → other. Numbers use Arabic-Indic digits.
    expect(translate(ar, 'ar-EG', 'folders.images', { count: 3 })).toBe('٣ صور');
    expect(translate(ar, 'ar-EG', 'folders.images', { count: 11 })).toBe('١١ صورة');
    expect(translate(ar, 'ar-EG', 'folders.images', { count: 100 })).toBe('١٠٠ صورة');
  });

  it('plural keys without a count param use the other form', () => {
    expect(translate(en, 'en-US', 'folders.images')).toBe('{count} images');
  });
});

describe('interpolation', () => {
  it('replaces {name} placeholders', () => {
    expect(translate(en, 'en-US', 'common.error', { message: 'boom' })).toBe(
      'Something went wrong: boom',
    );
    expect(translate(en, 'en-US', 'model.title', { name: 'CLIP ViT-B/16' })).toBe(
      'Model: CLIP ViT-B/16',
    );
  });

  it('formats numeric params with the locale before interpolating', () => {
    expect(translate(en, 'en-US', 'model.progress', { done: 5, total: 391 })).toBe('5 of 391');
    expect(translate(hi, 'hi-IN', 'model.progress', { done: 5, total: 391 })).toBe('391 में से 5');
    expect(translate(ar, 'ar-EG', 'model.progress', { done: 5, total: 391 })).toBe('٥ من ٣٩١');
  });

  it('interpolates mixed params in one message', () => {
    const params: MessageParams = {
      images: '10',
      withText: '8',
      visual: '2',
      byMeaning: '1',
      unreadable: '0',
      disk: '4 MB',
    };
    expect(translate(en, 'en-US', 'indexing.index.stats', params)).toBe(
      '10 · 8 · 2 · 1 · 0 · 4 MB',
    );
  });

  it('plain-string messages ignore a count param', () => {
    expect(translate(en, 'en-US', 'indexing.workers.desc', { count: 12 })).toBe(
      'How many images are read at once. More is faster but busier; this PC has 12 logical processors.',
    );
  });
});

describe('format functions', () => {
  it('formatCount uses locale digits and grouping', () => {
    expect(formatCount('en-US', 1234)).toBe('1,234');
    expect(formatCount('ar-EG', 250)).toBe('٢٥٠');
    expect(formatCount('hi-IN', 1234)).toBe('1,234');
  });

  it('formatDate is deterministic for a fixed date', () => {
    expect(formatDate('en-US', FIXED_DATE)).toBe('Oct 3, 2026');
    expect(formatDateTime('en-US', FIXED_DATE)).toBe('Oct 3, 2026, 6:06 PM');
    expect(formatDate('ar-EG', FIXED_DATE)).toContain('٢٠٢٦');
  });

  it('formatBytes uses 1024 steps and NBSP between number and unit', () => {
    expect(formatBytes('en-US', 500)).toBe('500\u00A0B');
    expect(formatBytes('en-US', 2048)).toBe('2\u00A0KB');
    expect(formatBytes('en-US', 391 * 1024 * 1024)).toBe('391\u00A0MB');
    const arLabel = (unit: string) => ar[`unit.${unit}` as MessageKey] as string;
    expect(formatBytes('ar-EG', 391 * 1024 * 1024, arLabel)).toBe('٣٩١\u00A0م.ب');
  });

  it('formatPercent clamps to [0, 1]', () => {
    expect(formatPercent('en-US', 0.95)).toBe('95%');
    expect(formatPercent('en-US', -0.5)).toBe('0%');
    expect(formatPercent('en-US', 1.5)).toBe('100%');
    expect(formatPercent('ar-EG', 0.5)).toContain('٥٠٪');
  });

  it('formatRelative picks seconds through years', () => {
    expect(formatRelative('en-US', new Date(NOW.getTime() - 30 * 1000), NOW)).toBe(
      '30 seconds ago',
    );
    expect(formatRelative('en-US', new Date(NOW.getTime() - 2 * 60 * 60 * 1000), NOW)).toBe(
      '2 hours ago',
    );
    expect(formatRelative('en-US', new Date(NOW.getTime() - 3 * DAY_MS), NOW)).toBe('3 days ago');
    expect(formatRelative('en-US', new Date(NOW.getTime() - 2 * 365 * DAY_MS), NOW)).toBe(
      '2 years ago',
    );
    expect(formatRelative('en-US', new Date(NOW.getTime() + DAY_MS), NOW)).toBe('tomorrow');
  });

  it('resolveFormatLocale joins language and region, falling back to language', () => {
    expect(resolveFormatLocale('en', 'US')).toBe('en-US');
    expect(resolveFormatLocale('hi', 'IN')).toBe('hi-IN');
    expect(resolveFormatLocale('ar', null)).toBe('ar');
    expect(resolveFormatLocale('en')).toBe('en');
    expect(resolveFormatLocale('en', '  ')).toBe('en');
    expect(resolveFormatLocale('__bad__', 'US')).toBe('__bad__');
  });
});

describe('negotiateLocale', () => {
  it('falls back to en when nothing matches', () => {
    expect(negotiateLocale(null)).toBe(DEFAULT_LOCALE);
    expect(negotiateLocale('xx', ['zz'])).toBe(DEFAULT_LOCALE);
  });

  it('prefers the saved value, then the browser languages', () => {
    expect(negotiateLocale('HI-IN')).toBe('hi');
    expect(negotiateLocale('ar-EG')).toBe('ar');
    expect(negotiateLocale('pt', ['ar'])).toBe('ar');
    expect(negotiateLocale('fr')).toBe('fr');
    expect(negotiateLocale(undefined, ['en-GB'])).toBe('en');
    expect(negotiateLocale(undefined, ['hi-IN', 'fr'])).toBe('hi');
  });

  it('only accepts known locale ids', () => {
    expect(isLocaleId('en')).toBe(true);
    expect(isLocaleId('hi')).toBe(true);
    expect(isLocaleId('ar')).toBe(true);
    expect(isLocaleId('fr')).toBe(true);
    expect(isLocaleId('he')).toBe(true);
    expect(isLocaleId('pt')).toBe(false);
  });
});

describe('I18nProvider', () => {
  function Probe() {
    const { locale, region, dir, t } = useI18n();
    return (
      <div>
        <span data-testid="locale">{locale}</span>
        <span data-testid="region">{region ?? 'null'}</span>
        <span data-testid="dir">{dir}</span>
        <span data-testid="folders">{t('folders.images', { count: 2 })}</span>
      </div>
    );
  }

  it('exposes locale, region, dir and t', async () => {
    render(
      <I18nProvider initialLocale="ar" initialRegion="EG">
        <Probe />
      </I18nProvider>,
    );
    expect(screen.getByTestId('locale').textContent).toBe('ar');
    expect(screen.getByTestId('region').textContent).toBe('EG');
    expect(screen.getByTestId('dir').textContent).toBe('rtl');
    await waitFor(() => expect(screen.getByTestId('folders').textContent).not.toBe('2 images'));
    expect(screen.getByTestId('folders').textContent).toBe('صورتان');
    expect(document.documentElement.lang).toBe('ar-EG');
    expect(document.documentElement.dir).toBe('rtl');
  });

  it('defaults to en and ltr', () => {
    render(
      <I18nProvider>
        <Probe />
      </I18nProvider>,
    );
    expect(screen.getByTestId('locale').textContent).toBe('en');
    expect(screen.getByTestId('dir').textContent).toBe('ltr');
    expect(document.documentElement.dir).toBe('ltr');
  });

  it('notifies onChange and updates the document when the language changes', () => {
    const seen: Array<{ locale: LocaleId; region: string | null }> = [];
    function Controls() {
      const { setLanguage } = useI18n();
      return (
        <button type="button" onClick={() => setLanguage('hi')}>
          switch
        </button>
      );
    }
    render(
      <I18nProvider initialLocale="en" onChange={(next) => seen.push(next)}>
        <Probe />
        <Controls />
      </I18nProvider>,
    );
    fireEvent.click(screen.getByText('switch'));
    expect(seen).toEqual([{ locale: 'hi', region: null }]);
    expect(screen.getByTestId('locale').textContent).toBe('hi');
    expect(document.documentElement.lang).toBe('hi');
  });

  it('throws outside the provider', () => {
    function OutOfProvider() {
      useI18n();
      return null;
    }
    expect(() => render(<OutOfProvider />)).toThrow(/I18nProvider/);
  });
});
