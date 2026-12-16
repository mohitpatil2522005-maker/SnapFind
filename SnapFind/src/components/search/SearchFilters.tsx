//! Search filters: date range presets, folder and tags.
//!
//! One "Filters" button on every size (closed by default so the search
//! header stays clean): mobile opens a bottom sheet (design spec [13]),
//! desktop expands the inline row. The controls are one DOM instance whose
//! wrapper restyles between the sheet and the inline row. Source and
//! OCR-confidence controls were removed from the UI (confusing for normal
//! users, rarely changed results); the backend still accepts those filter
//! fields when set programmatically.

import { useEffect, useState, type ReactNode } from 'react';

import type { FolderInfo, SearchFilters } from '@/lib/db/types';
import { useI18n } from '@/lib/i18n';
import { cn } from '@/lib/utils/cn';
import { deleteTag as deleteTagCommand, listTags, updateTag, type TagInfo } from '@/tauri/commands';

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

  // Tag filter (OR semantics across the selected tags) + the app's tag
  // manager: this dropdown is the only global view of the tag list, so it
  // also carries rename/delete. The list is tiny (user-made, bounded).
  const [tags, setTags] = useState<TagInfo[]>([]);
  const [tagError, setTagError] = useState<string | null>(null);
  const [renamingId, setRenamingId] = useState<string | null>(null);
  const [renamingName, setRenamingName] = useState('');
  const [armedDeleteId, setArmedDeleteId] = useState<string | null>(null);
  useEffect(() => {
    let alive = true;
    void listTags()
      .then((all) => {
        if (alive) setTags(all);
      })
      .catch(() => {
        if (alive) setTags([]); // no backend contract → filter stays off
      });
    return () => {
      alive = false;
    };
  }, []);
  const selectedTags = filters.tagIds ?? [];

  function toggleTag(id: string) {
    const next = selectedTags.includes(id)
      ? selectedTags.filter((tagId) => tagId !== id)
      : [...selectedTags, id];
    onChange('tagIds', next.length > 0 ? next : null);
  }

  async function refreshTags() {
    try {
      setTags(await listTags());
    } catch {
      // Keep the stale list; the next interaction surfaces the error.
    }
  }

  async function renameTag(id: string) {
    const name = renamingName.trim();
    setRenamingId(null);
    if (!name) return;
    try {
      await updateTag(id, name);
      setTagError(null);
      await refreshTags();
    } catch {
      setTagError(t('search.filters.tagError'));
    }
  }

  async function deleteTag(id: string) {
    if (armedDeleteId !== id) {
      // Two-step delete: no native confirm() in embedded webviews.
      setArmedDeleteId(id);
      window.setTimeout(() => setArmedDeleteId((cur) => (cur === id ? null : cur)), 3000);
      return;
    }
    setArmedDeleteId(null);
    try {
      await deleteTagCommand(id);
      // Dropped tags must not keep filtering results into emptiness.
      if (selectedTags.includes(id)) {
        const next = selectedTags.filter((tagId) => tagId !== id);
        onChange('tagIds', next.length > 0 ? next : null);
      }
      setTagError(null);
      await refreshTags();
    } catch {
      setTagError(t('search.filters.tagError'));
    }
  }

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

      {/* Multi-select tags: OR semantics, empty = no filter. A native
          <details> keeps it keyboard-accessible without a custom menu;
          each row doubles as the tag manager (rename / two-step delete). */}
      <details className="relative">
        <summary
          aria-label={t('search.filters.tagsAria')}
          className={cn(
            selectClass,
            'flex min-h-11 cursor-pointer list-none items-center gap-1 select-none md:min-h-9',
          )}
        >
          {selectedTags.length > 0
            ? t('search.filters.tagsSelected', { count: selectedTags.length })
            : t('search.filters.allTags')}
          <span aria-hidden="true">▾</span>
        </summary>
        <div className="absolute left-0 top-full z-30 mt-1 max-h-64 w-64 overflow-auto rounded-lg border border-sf-line bg-sf-card p-2 shadow-lg">
          {tagError ? (
            <p role="alert" className="mb-1 px-1 text-xs text-sf-danger">
              {tagError}
            </p>
          ) : null}
          {tags.length === 0 ? (
            <span className="block px-1 py-1.5 text-xs text-sf-muted">
              {t('search.filters.noTags')}
            </span>
          ) : (
            tags.map((tag) => {
              const selected = selectedTags.includes(tag.id);
              const renaming = renamingId === tag.id;
              return (
                <div
                  key={tag.id}
                  className="flex items-center gap-1 rounded px-1 py-1 text-xs text-sf-text hover:bg-sf-card-hover"
                >
                  <input
                    type="checkbox"
                    checked={selected}
                    onChange={() => toggleTag(tag.id)}
                    aria-label={tag.name}
                    className="size-4 shrink-0 accent-sf-accent"
                  />
                  {renaming ? (
                    <input
                      value={renamingName}
                      onChange={(event) => setRenamingName(event.target.value)}
                      onKeyDown={(event) => {
                        if (event.key === 'Enter') void renameTag(tag.id);
                        if (event.key === 'Escape') setRenamingId(null);
                      }}
                      autoFocus
                      aria-label={t('search.filters.tagRename')}
                      className="min-h-8 min-w-0 flex-1 rounded border border-sf-line bg-sf-field px-1.5 py-0.5 text-xs text-sf-text focus-visible:outline-2 focus-visible:outline-sf-accent"
                    />
                  ) : (
                    <span
                      className="min-w-0 flex-1 truncate"
                      style={tag.color ? { color: tag.color } : undefined}
                    >
                      {tag.name}
                    </span>
                  )}
                  <span className="text-[10px] text-sf-muted">{tag.imageCount}</span>
                  {renaming ? (
                    <button
                      type="button"
                      aria-label={t('search.filters.tagSave')}
                      className="rounded px-1 py-0.5 text-sf-accent hover:bg-sf-card-hover"
                      onClick={() => void renameTag(tag.id)}
                    >
                      ✓
                    </button>
                  ) : (
                    <button
                      type="button"
                      aria-label={t('search.filters.tagRename')}
                      className="rounded px-1 py-0.5 text-sf-muted hover:bg-sf-card-hover"
                      onClick={() => {
                        setRenamingId(tag.id);
                        setRenamingName(tag.name);
                        setArmedDeleteId(null);
                      }}
                    >
                      ✎
                    </button>
                  )}
                  <button
                    type="button"
                    aria-label={t('search.filters.tagDelete')}
                    className={cn(
                      'rounded px-1 py-0.5 hover:bg-sf-card-hover',
                      armedDeleteId === tag.id ? 'font-semibold text-sf-danger' : 'text-sf-muted',
                    )}
                    onClick={() => void deleteTag(tag.id)}
                  >
                    {armedDeleteId === tag.id ? t('search.filters.tagDeleteConfirm') : '×'}
                  </button>
                </div>
              );
            })
          )}
        </div>
      </details>
    </>
  );

  // Date + Folder + Tags are the UI filters: the Source dropdown (coarse
  // origin tags) and the OCR-confidence slider confused normal users and
  // rarely changed results, so both were removed from the UI. The backend
  // still accepts `source`/`confidenceMin` filters (null = no filtering).
  const activeCount =
    (preset !== 'any' ? 1 : 0) + (filters.folder ? 1 : 0) + (selectedTags.length > 0 ? 1 : 0);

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
