//! Locale-aware display formatting built on `Intl`. No hand-rolled date/number
//! logic: every value goes through the platform formatters so regional
//! conventions (grouping separators, digit shapes, date order) follow the
//! active locale + region preference. All functions are pure and testable.

export type ByteUnit = 'b' | 'kb' | 'mb' | 'gb' | 'tb';

export const BYTE_UNITS: readonly ByteUnit[] = ['b', 'kb', 'mb', 'gb', 'tb'];

/** Localizes a byte unit symbol; the catalog owns `unit.b` … `unit.tb`. */
export type UnitLabel = (unit: ByteUnit) => string;

const DEFAULT_UNIT_LABEL: UnitLabel = (unit) => unit.toUpperCase();

/** Count with locale grouping/digit rules, e.g. `1,234` / `١٬٢٣٤`. */
export function formatCount(locale: string, value: number): string {
  return new Intl.NumberFormat(locale).format(value);
}

/**
 * Human bytes using 1024 steps and a localized unit symbol, with a no-break
 * space between value and unit so `391 MB` never wraps.
 */
export function formatBytes(
  locale: string,
  bytes: number,
  unitLabel: UnitLabel = DEFAULT_UNIT_LABEL,
): string {
  let magnitude = Math.max(0, bytes);
  let index = 0;
  while (magnitude >= 1024 && index < BYTE_UNITS.length - 1) {
    magnitude /= 1024;
    index += 1;
  }
  const digits = index === 0 || magnitude >= 100 ? 0 : 1;
  const value = new Intl.NumberFormat(locale, {
    maximumFractionDigits: digits,
  }).format(magnitude);
  // \u00A0 keeps value + unit on one line in every locale.
  return `${value}\u00A0${unitLabel(BYTE_UNITS[index])}`;
}

/** `dateStyle: 'medium'`, e.g. `Oct 3, 2026`. */
export function formatDate(locale: string, date: Date): string {
  return new Intl.DateTimeFormat(locale, { dateStyle: 'medium' }).format(date);
}

/** `dateStyle: 'medium'` + `timeStyle: 'short'`. */
export function formatDateTime(locale: string, date: Date): string {
  return new Intl.DateTimeFormat(locale, {
    dateStyle: 'medium',
    timeStyle: 'short',
  }).format(date);
}

const SECOND = 1000;
const MINUTE = 60 * SECOND;
const HOUR = 60 * MINUTE;
const DAY = 24 * HOUR;
const MONTH = 30 * DAY;
const YEAR = 365 * DAY;

/**
 * Relative time from `date` to `now` (defaults to the current instant),
 * choosing the best unit from seconds through years, e.g. `3 days ago`
 * or `tomorrow`.
 */
export function formatRelative(locale: string, date: Date, now: Date = new Date()): string {
  const diffMs = date.getTime() - now.getTime();
  const abs = Math.abs(diffMs);
  const rtf = new Intl.RelativeTimeFormat(locale, { numeric: 'auto' });
  if (abs < SECOND) return rtf.format(0, 'second');
  if (abs < MINUTE) return rtf.format(Math.round(diffMs / SECOND), 'second');
  if (abs < HOUR) return rtf.format(Math.round(diffMs / MINUTE), 'minute');
  if (abs < DAY) return rtf.format(Math.round(diffMs / HOUR), 'hour');
  if (abs < MONTH) return rtf.format(Math.round(diffMs / DAY), 'day');
  if (abs < YEAR) return rtf.format(Math.round(diffMs / MONTH), 'month');
  return rtf.format(Math.round(diffMs / YEAR), 'year');
}

/** Fraction 0–1 → localized percent, e.g. `95%` (clamped to [0, 1]). */
export function formatPercent(locale: string, fraction: number): string {
  return new Intl.NumberFormat(locale, {
    style: 'percent',
    maximumFractionDigits: 0,
  }).format(Math.min(1, Math.max(0, fraction)));
}

/**
 * Combine a UI language with a region preference into the BCP 47 tag used for
 * formatting. Region influences formats only — never the message catalog.
 * Falls back to `language` when the combination is not a valid locale.
 */
export function resolveFormatLocale(language: string, region?: string | null): string {
  const normalized = region?.trim();
  if (!normalized) return language;
  try {
    return new Intl.Locale(language, { region: normalized }).toString();
  } catch {
    return language;
  }
}

/** Backwards-compatible alias for {@link resolveFormatLocale}. */
export const formattedLocale = resolveFormatLocale;

export interface Formatters {
  /** BCP 47 tag actually used, e.g. `en-GB`, `hi-IN`, `ar-EG`. */
  readonly locale: string;
  number(value: number, options?: Intl.NumberFormatOptions): string;
  /** "391 MB" (narrow no-break space between value and unit). */
  bytes(value: number): string;
  /** `fraction` 0–1 → "95%". */
  percent(fraction: number): string;
  date(date: Date): string;
  time(date: Date): string;
  dateTime(date: Date): string;
  /** "3 days ago" / "in 2 hours". */
  relative(date: Date, now?: Date): string;
}

/**
 * Convenience facade bundling the standalone formatters for one locale.
 * `unitLabel` localizes byte unit symbols (the catalog owns `unit.mb` etc.).
 */
export function createFormatters(
  locale: string,
  unitLabel: UnitLabel = DEFAULT_UNIT_LABEL,
): Formatters {
  return {
    locale,
    number: (value, options) => new Intl.NumberFormat(locale, options).format(value),
    bytes: (value) => formatBytes(locale, value, unitLabel),
    percent: (fraction) => formatPercent(locale, fraction),
    date: (date) => formatDate(locale, date),
    time: (date) => new Intl.DateTimeFormat(locale, { timeStyle: 'short' }).format(date),
    dateTime: (date) => formatDateTime(locale, date),
    relative: (date, now) => formatRelative(locale, date, now),
  };
}
