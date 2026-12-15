//! Search filters: date range presets and folder only.
//!
//! One "Filters" button on every size (closed by default so the search
//! header stays clean): mobile opens a bottom sheet (design spec [13]),
//! desktop expands the inline row. The controls are one DOM instance whose
//! wrapper restyles between the sheet and the inline row. Source and
//! OCR-confidence controls were removed from the UI (confusing for normal
//! users, rarely changed results); the backend still accepts those filter
//! fields when set programmatically.

import { useState, type ReactNode } from 'react';

import type { FolderInfo, SearchFilters } from '@/lib/db/types';
import { useI18n } from '@/lib/i18n';
import { cn } from '@/lib/utils/cn';

export interface SearchFiltersPanelProps {
  filters: SearchFilters;
  folders: FolderInfo[];
  onChange: <K extends keyof SearchFilters>(key: K, value: SearchFilters[K]) => void;
}

const DAY_MS = 24 * 60 * 60 * 1000;

type DatePreset = 'any' | '7d' | '30d' | 'year';

function presetFromFilters(filters: SearchFilters, nowMs: number): DatePreset {
  const { dateFrom, dateTo } = filters;
  if (dateFrom === null && dateTo === null) return 'any';
  if (dateTo === null || nowMs - dateTo < 60 * 60 * 1000) {
    if (dateFrom !== null && nowMs - dateFrom <= 8 * DAY_MS) return '7d';
    if (dateFrom !== null && nowMs - dateFrom <= 31 * DAY_MS) return '30d';
    return 'year';
  }
  return 'year';
}

export function SearchFiltersPanel({ filters, folders, onChange }: SearchFiltersPanelProps) {
  const { t } = useI18n();
  const [sheetOpen, setSheetOpen] = useState(false);
  const nowMs = Date.now();
  const preset = presetFromFilters(filters, nowMs);

  function applyPreset(next: DatePreset) {
    switch (next) {
      case 'any':
        onChange('dateFrom', null);
        onChange('dateTo', null);
        break;
      case '7d':
        onChange('dateFrom', nowMs - 7 * DAY_MS);
        onChange('dateTo', null);
        break;
      case '30d':
        onChange('dateFrom', nowMs - 30 * DAY_MS);
        onChange('dateTo', null);
        break;
      case 'year':
        onChange('dateFrom', nowMs - 365 * DAY_MS);
        onChange('dateTo', null);
        break;
    }
  }

  const selectClass =
    'min-h-11 rounded-lg border border-sf-line bg-sf-field px-2 py-1 text-xs text-sf-text md:min-h-9 ' +
    'focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-sf-accent';

  const controls: ReactNode = (
    <>
      <label className="flex items-center gap-1.5 text-sf-secondary">
        {t('search.filters.date')}
        <select
          aria-label={t('search.filters.dateAria')}
          value={preset}
          onChange={(event) => applyPreset(event.target.value as DatePreset)}
          className={selectClass}
        >
          <option value="any">{t('search.filters.anyTime')}</option>
          <option value="7d">{t('search.filters.last7d')}</option>
          <option value="30d">{t('search.filters.last30d')}</option>
          <option value="year">{t('search.filters.lastYear')}</option>
        </select>
      </label>

      <label className="flex items-center gap-1.5 text-sf-secondary">
        {t('search.filters.folder')}
        <select
          aria-label={t('search.filters.folderAria')}
          value={filters.folder ?? ''}
          onChange={(event) => onChange('folder', event.target.value || null)}
          className={cn(selectClass, 'min-w-0 flex-1 md:flex-none')}
        >
          <option value="">{t('search.filters.allFolders')}</option>
          {folders.map((folder) => (
            <option key={folder.folder} value={folder.folder}>
              {folder.folder || '(root)'} ({folder.count})
            </option>
          ))}
        </select>
      </label>
    </>
  );

  // Only Date + Folder remain as UI filters: the Source dropdown (coarse
  // origin tags) and the OCR-confidence slider confused normal users and
  // rarely changed results, so both were removed from the UI. The backend
  // still accepts `source`/`confidenceMin` filters (null = no filtering).
  const activeCount = (preset !== 'any' ? 1 : 0) + (filters.folder ? 1 : 0);

  return (
    <>
      {/* One Filters button on every size: mobile opens a bottom sheet,
          desktop expands the inline row. Closed by default so the search
          header stays clean (the common case is "no filters"). */}
      <button
        type="button"
        aria-haspopup="dialog"
        aria-expanded={sheetOpen}
        onClick={() => setSheetOpen((prev) => !prev)}
        className={cn(
          'flex min-h-11 w-full items-center justify-center gap-2 rounded-lg border border-sf-line bg-sf-card',
          'px-4 text-xs font-medium text-sf-text hover:bg-sf-card-hover md:min-h-9 md:w-auto',
          'focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-sf-accent',
        )}
      >
        ▽ {t('search.filters.button')}
        {activeCount > 0 ? (
          <span className="rounded-full bg-sf-accent px-1.5 py-0.5 text-[10px] font-bold text-sf-on-accent">
            {activeCount}
          </span>
        ) : null}
      </button>

      {sheetOpen ? (
        <button
          type="button"
          aria-label={t('search.filters.button')}
          onClick={() => setSheetOpen(false)}
          className="fixed inset-0 z-40 cursor-default bg-black/60 md:hidden"
        />
      ) : null}

      <div
        role="group"
        aria-label={t('search.filters.groupLabel')}
        className={cn(
          sheetOpen
            ? 'fixed inset-x-0 bottom-0 z-50 flex flex-col gap-3 rounded-t-2xl border-t border-sf-line bg-sf-card p-5 pb-[max(1.25rem,env(safe-area-inset-bottom))] shadow-xl md:static md:flex md:flex-wrap md:items-center md:gap-2 md:rounded-none md:border-0 md:bg-transparent md:p-0 md:pb-0 md:shadow-none'
            : 'hidden',
          'text-xs',
        )}
      >
        {sheetOpen ? (
          <>
            <div
              className="mx-auto h-1 w-9 rounded-full bg-sf-muted/40 md:hidden"
              aria-hidden="true"
            />
            <h2 className="text-base font-semibold text-sf-text md:hidden">
              {t('search.filters.button')}
            </h2>
          </>
        ) : null}
        {controls}
        {sheetOpen ? (
          <button
            type="button"
            onClick={() => setSheetOpen(false)}
            className="flex min-h-12 items-center justify-center rounded-lg bg-sf-accent px-4 text-sm font-medium text-sf-on-accent hover:bg-sf-accent-strong focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-sf-accent md:hidden"
          >
            {t('search.filters.show')}
          </button>
        ) : null}
      </div>
    </>
  );
}
