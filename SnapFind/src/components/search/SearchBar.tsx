//! Search bar: debounced-as-you-type input with Cmd/Ctrl+K focus, Escape
//! clear, Enter immediate search, a channel selector (all / written text /
//! file name / visual) and a recent-queries dropdown with per-entry delete and
//! a clear-all action. The image button next to the field starts an
//! image-as-query search ("show me photos like this one") — a different mode
//! from typing text.

import { forwardRef, useEffect, useImperativeHandle, useRef, useState } from 'react';
import type { ReactNode } from 'react';
import { useI18n } from '@/lib/i18n';
import { cn } from '@/lib/utils/cn';
import { ImageIcon, TrashIcon } from '@/components/ui/icons';
import type { SearchMode } from '@/lib/db/types';

export interface SearchBarProps {
  value: string;
  onChange: (text: string) => void;
  onSearchNow: () => void;
  onClear: () => void;
  recent?: string[];
  onSelectRecent?: (query: string) => void;
  /** Delete one recent-search entry without running it. */
  onRemoveRecent?: (query: string) => void;
  /** Delete the whole recent-search history. */
  onClearRecent?: () => void;
  /** Which channels the query uses. */
  mode?: SearchMode;
  onChangeMode?: (mode: SearchMode) => void;
  loading?: boolean;
  /** Open the file picker to search the library with an image. */
  onSearchWithImage?: () => void;
  /** Extra controls rendered on the channel row, next to "Visual". */
  children?: ReactNode;
}

const MODES: readonly SearchMode[] = ['all', 'text', 'filename', 'visual'];

export const SearchBar = forwardRef<HTMLInputElement, SearchBarProps>(function SearchBar(
  {
    value,
    onChange,
    onSearchNow,
    onClear,
    recent = [],
    onSelectRecent,
    onRemoveRecent,
    onClearRecent,
    mode = 'all',
    onChangeMode,
    loading = false,
    onSearchWithImage,
    children,
  }: SearchBarProps,
  forwardedRef,
) {
  const { t } = useI18n();
  const inputRef = useRef<HTMLInputElement>(null);
  const [showRecent, setShowRecent] = useState(false);
  useImperativeHandle(forwardedRef, () => inputRef.current as HTMLInputElement);

  useEffect(() => {
    function onKeyDown(event: KeyboardEvent) {
      if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === 'k') {
        event.preventDefault();
        inputRef.current?.focus();
        inputRef.current?.select();
      }
    }
    document.addEventListener('keydown', onKeyDown);
    return () => document.removeEventListener('keydown', onKeyDown);
  }, []);

  return (
    <div className="flex w-full flex-col gap-1.5">
      <div className="relative">
        <svg
          aria-hidden="true"
          className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400"
          viewBox="0 0 24 24"
          fill="none"
          stroke="currentColor"
          strokeWidth="2"
        >
          <circle cx="11" cy="11" r="7" />
          <path d="m21 21-4.3-4.3" />
        </svg>
        <input
          ref={inputRef}
          type="search"
          role="searchbox"
          aria-label={t('search.inputLabel')}
          placeholder={t('search.placeholder')}
          value={value}
          onChange={(event) => onChange(event.target.value)}
          onFocus={() => setShowRecent(true)}
          onBlur={() => window.setTimeout(() => setShowRecent(false), 150)}
          onKeyDown={(event) => {
            if (event.key === 'Enter') {
              event.preventDefault();
              onSearchNow();
            } else if (event.key === 'Escape') {
              event.preventDefault();
              onClear();
            }
          }}
          className={cn(
            'w-full rounded-xl border border-slate-300 bg-white py-2.5 pl-10 pr-24 text-sm text-slate-900',
            'placeholder:text-slate-400 focus:border-indigo-500 focus:outline-none focus:ring-2 focus:ring-indigo-500/40',
            'dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100',
          )}
        />
        {/* Right-hand controls live in one flex row so they can never sit on
              top of each other: the cross clears the query, the bin clears the
              whole search history, and both stay reachable while a query is
              typed (the bin used to disappear as soon as there was text). */}
        <div className="absolute right-3 top-1/2 flex -translate-y-1/2 items-center gap-1.5">
          {loading ? (
            <span
              role="status"
              aria-label={t('search.searching')}
              className="h-4 w-4 animate-spin rounded-full border-2 border-indigo-500 border-t-transparent"
            />
          ) : null}
          {recent.length > 0 && onClearRecent ? (
            <button
              type="button"
              aria-label={t('search.clearHistory')}
              title={t('search.clearHistory')}
              data-testid="search-clear-history"
              onClick={() => {
                onClearRecent?.();
                setShowRecent(false);
              }}
              className="rounded p-0.5 text-slate-400 hover:text-rose-600 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500/40 dark:hover:text-rose-400"
            >
              <TrashIcon className="size-4" />
            </button>
          ) : null}
          {value ? (
            <button
              type="button"
              aria-label={t('search.clear')}
              title={t('search.clear')}
              data-testid="search-clear"
              onClick={onClear}
              className="rounded p-0.5 text-slate-400 hover:text-slate-600 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500/40 dark:hover:text-slate-200"
            >
              ✕
            </button>
          ) : null}
          {!value && recent.length === 0 && !loading ? (
            <kbd className="hidden rounded border border-slate-200 px-1.5 py-0.5 text-[10px] text-slate-400 sm:block dark:border-slate-700">
              Ctrl K
            </kbd>
          ) : null}
        </div>

        {showRecent && recent.length > 0 && !value ? (
          <div className="absolute z-20 mt-1 w-full overflow-hidden rounded-lg border border-slate-200 bg-white shadow-lg dark:border-slate-700 dark:bg-slate-900">
            <div className="flex items-center justify-between border-b border-slate-100 px-3 py-1.5 dark:border-slate-800">
              <span className="text-[11px] font-semibold uppercase tracking-wide text-slate-400">
                {t('search.recent.title')}
              </span>
              <button
                type="button"
                data-testid="search-recent-clear"
                onMouseDown={(event) => event.preventDefault()}
                onClick={() => {
                  onClearRecent?.();
                  setShowRecent(false);
                }}
                className="rounded px-1 text-[11px] font-medium text-slate-500 hover:text-rose-600 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500/40 dark:text-slate-400 dark:hover:text-rose-400"
              >
                {t('search.recent.clear')}
              </button>
            </div>
            <ul role="listbox" aria-label={t('search.recent.title')}>
              {recent.map((query) => (
                <li
                  key={query}
                  role="option"
                  aria-selected={query === value}
                  className="flex items-center gap-1 pr-1"
                >
                  <button
                    type="button"
                    onMouseDown={(event) => event.preventDefault()}
                    onClick={() => {
                      onSelectRecent?.(query);
                      setShowRecent(false);
                    }}
                    className="min-w-0 flex-1 truncate px-3 py-1.5 text-left text-sm text-slate-700 hover:bg-slate-100 dark:text-slate-200 dark:hover:bg-slate-800"
                  >
                    {query}
                  </button>
                  {onRemoveRecent ? (
                    <button
                      type="button"
                      data-testid={`search-recent-remove-${query}`}
                      aria-label={t('search.recent.remove', { query })}
                      title={t('search.recent.remove', { query })}
                      onMouseDown={(event) => event.preventDefault()}
                      onClick={() => onRemoveRecent(query)}
                      className="rounded p-1 text-slate-400 hover:bg-slate-100 hover:text-rose-600 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500/40 dark:hover:bg-slate-800 dark:hover:text-rose-400"
                    >
                      ✕
                    </button>
                  ) : null}
                </li>
              ))}
            </ul>
          </div>
        ) : null}
      </div>

      <div className="flex flex-wrap items-center justify-between gap-2">
        <div
          role="radiogroup"
          aria-label={t('search.mode.label')}
          className="flex flex-wrap items-center gap-1"
        >
          {MODES.map((option) => {
            const active = option === mode;
            return (
              <button
                key={option}
                type="button"
                role="radio"
                aria-checked={active}
                data-testid={`search-mode-${option}`}
                title={t(`search.mode.hint.${option}`)}
                onClick={() => onChangeMode?.(option)}
                className={cn(
                  'rounded-full border px-2.5 py-1 text-[11px] font-medium transition-colors',
                  'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500/40',
                  active
                    ? 'border-indigo-500 bg-indigo-500 text-white'
                    : 'border-slate-300 text-slate-600 hover:border-indigo-400 hover:text-indigo-700 dark:border-slate-700 dark:text-slate-300 dark:hover:border-indigo-500 dark:hover:text-indigo-300',
                )}
              >
                {t(`search.mode.${option}`)}
              </button>
            );
          })}
        </div>

        {/* Filters sit next to the channel selector (e.g. "Visual"). */}
        {children}

        {onSearchWithImage ? (
          <button
            type="button"
            data-testid="search-with-image"
            onClick={onSearchWithImage}
            aria-label={t('search.withImage')}
            title={t('search.withImageHint')}
            className={cn(
              'flex size-8 shrink-0 items-center justify-center rounded-full border border-slate-300 text-slate-600',
              'hover:border-indigo-400 hover:text-indigo-700 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500/40',
              'dark:border-slate-700 dark:text-slate-300 dark:hover:border-indigo-500 dark:hover:text-indigo-300',
            )}
          >
            <ImageIcon className="size-4" />
          </button>
        ) : null}
      </div>
    </div>
  );
});
