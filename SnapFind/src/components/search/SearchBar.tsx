//! Search bar: debounced-as-you-type input with Cmd/Ctrl+K focus, Escape
//! clear, Enter immediate search and a recent-queries dropdown.

import { forwardRef, useEffect, useImperativeHandle, useRef, useState } from 'react';
import { cn } from '@/lib/utils/cn';

export interface SearchBarProps {
  value: string;
  onChange: (text: string) => void;
  onSearchNow: () => void;
  onClear: () => void;
  recent?: string[];
  onSelectRecent?: (query: string) => void;
  loading?: boolean;
}

export const SearchBar = forwardRef<HTMLInputElement, SearchBarProps>(function SearchBar(
  {
    value,
    onChange,
    onSearchNow,
    onClear,
    recent = [],
    onSelectRecent,
    loading = false,
  }: SearchBarProps,
  forwardedRef,
) {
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
    <div className="relative w-full">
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
          aria-label="Search text in images"
          placeholder="Search text in images… (Ctrl+K)"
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
        {value ? (
          <button
            type="button"
            aria-label="Clear search"
            onClick={onClear}
            className="absolute right-3 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600 dark:hover:text-slate-200"
          >
            ✕
          </button>
        ) : (
          <kbd className="absolute right-3 top-1/2 hidden -translate-y-1/2 rounded border border-slate-200 px-1.5 py-0.5 text-[10px] text-slate-400 sm:block dark:border-slate-700">
            Ctrl K
          </kbd>
        )}
      </div>

      {showRecent && recent.length > 0 && !value ? (
        <ul
          role="listbox"
          aria-label="Recent searches"
          className="absolute z-20 mt-1 w-full overflow-hidden rounded-lg border border-slate-200 bg-white py-1 shadow-lg dark:border-slate-700 dark:bg-slate-900"
        >
          {recent.map((query) => (
            <li key={query} role="option" aria-selected={query === value}>
              <button
                type="button"
                onMouseDown={(event) => event.preventDefault()}
                onClick={() => {
                  onSelectRecent?.(query);
                  setShowRecent(false);
                }}
                className="block w-full px-3 py-1.5 text-left text-sm text-slate-700 hover:bg-slate-100 dark:text-slate-200 dark:hover:bg-slate-800"
              >
                {query}
              </button>
            </li>
          ))}
        </ul>
      ) : null}
      {loading ? (
        <span
          role="status"
          aria-label="Searching"
          className="absolute right-12 top-1/2 h-4 w-4 -translate-y-1/2 animate-spin rounded-full border-2 border-indigo-500 border-t-transparent"
        />
      ) : null}
    </div>
  );
});
