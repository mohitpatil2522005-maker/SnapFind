//! Search bar aligned with Section 2 [04] Smart Search Bar & [05] Mode Filter Chips.
//!
//! Rounded-14px input, Ctrl+K badge hidden on mobile (Desktop only), horizontal
//! scrollable mode chips, recent-queries dropdown, and trailing Visual Search trigger.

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
    <div className="flex w-full flex-col gap-2.5">
      <div className="relative">
        <svg
          aria-hidden="true"
          className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-sf-muted"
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
            'h-12 w-full rounded-[14px] border border-sf-line bg-sf-card pl-10 pr-28 text-sm text-sf-text',
            'placeholder:text-sf-muted focus:border-sf-focus focus:outline-none focus:ring-2 focus:ring-sf-focus/30',
          )}
        />
        <div className="absolute right-2.5 top-1/2 flex -translate-y-1/2 items-center gap-1.5">
          {loading ? (
            <span
              role="status"
              aria-label={t('search.searching')}
              className="h-4 w-4 animate-spin rounded-full border-2 border-sf-accent border-t-transparent"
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
              className="flex size-11 items-center justify-center rounded-lg text-sf-muted hover:text-sf-danger focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sf-focus/40 md:size-8"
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
              className="flex size-11 items-center justify-center rounded-lg bg-sf-elevated text-xs text-sf-muted hover:text-sf-text focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sf-focus/40 md:size-8"
            >
              ✕
            </button>
          ) : null}
          {!value && recent.length === 0 && !loading ? (
            <kbd className="hidden rounded-md border border-sf-line bg-sf-elevated px-1.5 py-0.5 font-mono text-[11px] text-sf-muted md:block">
              Ctrl K
            </kbd>
          ) : null}
          {onSearchWithImage ? (
            <button
              type="button"
              data-testid="search-with-image"
              onClick={onSearchWithImage}
              aria-label={t('search.withImage')}
              title={t('search.withImageHint')}
              className={cn(
                'flex size-11 shrink-0 items-center justify-center rounded-[10px] bg-sf-accent-soft text-sf-accent md:size-9',
                'transition-colors hover:bg-sf-accent hover:text-sf-on-accent focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sf-focus',
              )}
            >
              <ImageIcon className="size-4" />
            </button>
          ) : null}
        </div>

        {showRecent && recent.length > 0 && !value ? (
          <div className="absolute z-20 mt-1.5 w-full overflow-hidden rounded-xl border border-sf-line bg-sf-elevated shadow-lg">
            <div className="flex items-center justify-between border-b border-sf-line px-3 py-1.5">
              <span className="text-[11px] font-semibold uppercase tracking-wide text-sf-muted">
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
                className="rounded px-1.5 py-0.5 text-[11px] font-medium text-sf-muted hover:text-sf-danger focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sf-focus/40"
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
                    className="min-w-0 flex-1 truncate px-3 py-2 text-left text-sm text-sf-text hover:bg-sf-card-hover"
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
                      className="rounded p-1.5 text-sf-muted hover:bg-sf-card-hover hover:text-sf-danger focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sf-focus/40"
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
          className="flex max-w-full items-center gap-1.5 overflow-x-auto pb-0.5"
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
                  'min-h-11 shrink-0 rounded-full border px-3.5 py-1 text-xs font-medium transition-colors md:min-h-9',
                  'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sf-focus/40',
                  active
                    ? 'border-sf-accent bg-sf-accent text-sf-on-accent'
                    : 'border-sf-line bg-sf-card text-sf-secondary hover:bg-sf-card-hover hover:text-sf-text',
                )}
              >
                {t(`search.mode.${option}`)}
              </button>
            );
          })}
        </div>

        {/* Filters sit next to the channel selector (e.g. "Visual"). */}
        {children}
      </div>
    </div>
  );
});
