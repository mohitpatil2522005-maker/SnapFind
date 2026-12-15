//! Search filters: date range presets, folder, source, OCR confidence.
//!
//! Desktop (>= md) shows the controls inline next to the search mode chips.
//! Mobile (< md) collapses them behind a "Filters" button that opens a bottom
//! sheet (design spec [13]); the controls themselves are one DOM instance
//! whose wrapper restyles between the inline row and the sheet.

import { useState, type ReactNode } from 'react';

import type { FolderInfo, SearchFilters } from '@/lib/db/types';
import { clamp } from '@/lib/utils/format';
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
        Date
        <select
          aria-label="Date filter"
          value={preset}
          onChange={(event) => applyPreset(event.target.value as DatePreset)}
          className={selectClass}
        >
          <option value="any">Any time</option>
          <option value="7d">Last 7 days</option>
          <option value="30d">Last 30 days</option>
          <option value="year">Last year</option>
        </select>
      </label>

      <label className="flex items-center gap-1.5 text-sf-secondary">
        Folder
        <select
          aria-label="Folder filter"
          value={filters.folder ?? ''}
          onChange={(event) => onChange('folder', event.target.value || null)}
          className={cn(selectClass, 'min-w-0 flex-1 md:flex-none')}
        >
          <option value="">All folders</option>
          {folders.map((folder) => (
            <option key={folder.folder} value={folder.folder}>
              {folder.folder || '(root)'} ({folder.count})
            </option>
          ))}
        </select>
      </label>

      <label className="flex items-center gap-1.5 text-sf-secondary">
        Source
        <select
          aria-label="Source filter"
          value={filters.source ?? ''}
          onChange={(event) => onChange('source', event.target.value || null)}
          className={selectClass}
        >
          <option value="">All sources</option>
          <option value="import">Import</option>
          <option value="screenshot">Screenshot</option>
          <option value="camera">Camera</option>
          <option value="download">Download</option>
        </select>
      </label>

      <label className="flex items-center gap-1.5 text-sf-secondary">
        Confidence ≥ {Math.round((filters.confidenceMin ?? 0) * 100)}%
        <input
          type="range"
          aria-label="Minimum OCR confidence"
          min={0}
          max={100}
          step={5}
          value={Math.round((filters.confidenceMin ?? 0) * 100)}
          onChange={(event) => {
            const value = clamp(Number(event.target.value), 0, 100) / 100;
            onChange('confidenceMin', value > 0 ? value : null);
          }}
          className="h-11 w-24 accent-sf-accent md:h-auto md:w-20"
        />
      </label>
    </>
  );

  return (
    <>
      {/* Mobile trigger: the inline row would crowd a 390px search header. */}
      <button
        type="button"
        aria-haspopup="dialog"
        aria-expanded={sheetOpen}
        onClick={() => setSheetOpen(true)}
        className={cn(
          'flex min-h-11 w-full items-center justify-center gap-2 rounded-lg border border-sf-line bg-sf-card',
          'px-4 text-xs font-medium text-sf-text hover:bg-sf-card-hover md:hidden',
          'focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-sf-accent',
        )}
      >
        ▽ {t('search.filters.button')}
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
        aria-label="Search filters"
        className={cn(
          sheetOpen
            ? 'fixed inset-x-0 bottom-0 z-50 flex flex-col gap-3 rounded-t-2xl border-t border-sf-line bg-sf-card p-5 pb-[max(1.25rem,env(safe-area-inset-bottom))] shadow-xl md:hidden'
            : 'hidden text-xs md:flex md:flex-wrap md:items-center md:gap-2',
        )}
      >
        {sheetOpen ? (
          <>
            <div className="mx-auto h-1 w-9 rounded-full bg-sf-muted/40" aria-hidden="true" />
            <h2 className="text-base font-semibold text-sf-text">{t('search.filters.button')}</h2>
          </>
        ) : null}
        {controls}
        {sheetOpen ? (
          <button
            type="button"
            onClick={() => setSheetOpen(false)}
            className="flex min-h-12 items-center justify-center rounded-lg bg-sf-accent px-4 text-sm font-medium text-sf-on-accent hover:bg-sf-accent-strong focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-sf-accent"
          >
            {t('search.filters.show')}
          </button>
        ) : null}
      </div>
    </>
  );
}
