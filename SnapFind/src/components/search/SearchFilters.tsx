//! Search filters: date range presets, folder, source, OCR confidence.

import type { FolderInfo, SearchFilters } from '@/lib/db/types';
import { clamp } from '@/lib/utils/format';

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

  // Compact sizing so the filters sit next to the "Visual" channel without
  // crowding it: smaller text, tighter padding, narrower controls.
  const selectClass =
    'rounded-md border border-slate-300 bg-white px-1.5 py-1 text-xs text-slate-900 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100';

  return (
    <div
      role="group"
      aria-label="Search filters"
      className="flex flex-wrap items-center gap-2 text-xs"
    >
      <label className="flex items-center gap-1 text-slate-600 dark:text-slate-300">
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

      <label className="flex items-center gap-1 text-slate-600 dark:text-slate-300">
        Folder
        <select
          aria-label="Folder filter"
          value={filters.folder ?? ''}
          onChange={(event) => onChange('folder', event.target.value || null)}
          className={selectClass}
        >
          <option value="">All folders</option>
          {folders.map((folder) => (
            <option key={folder.folder} value={folder.folder}>
              {folder.folder || '(root)'} ({folder.count})
            </option>
          ))}
        </select>
      </label>

      <label className="flex items-center gap-1 text-slate-600 dark:text-slate-300">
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

      <label className="flex items-center gap-1 text-slate-600 dark:text-slate-300">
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
          className="w-20 accent-indigo-600"
        />
      </label>
    </div>
  );
}
