//! Result card: thumbnail, highlighted snippet, badges, copy-text action.

import { useEffect, useState } from 'react';
import { getThumbnail } from '@/tauri/commands';
import type { SearchResult } from '@/lib/db/types';
import { formatConfidence, formatRelativeDate } from '@/lib/utils/format';
import { stripMarks } from '@/lib/utils/highlight';
import { HighlightText } from '@/components/search/HighlightText';

export interface ResultCardProps {
  result: SearchResult;
  onSelect?: (result: SearchResult) => void;
}

export function ResultCard({ result, onSelect }: ResultCardProps) {
  const [thumbnail, setThumbnail] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    let cancelled = false;
    void getThumbnail(result.imageId)
      .then((dataUrl) => {
        if (!cancelled) setThumbnail(dataUrl);
      })
      .catch(() => {
        if (!cancelled) setThumbnail(null);
      });
    return () => {
      cancelled = true;
    };
  }, [result.imageId]);

  async function copyText() {
    try {
      await navigator.clipboard.writeText(stripMarks(result.snippet) || result.fullText);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1500);
    } catch {
      // Clipboard unavailable (permissions) — ignore silently.
    }
  }

  return (
    <article
      data-testid="result-card"
      className="group flex cursor-pointer flex-col overflow-hidden rounded-xl border border-slate-200 bg-white shadow-sm transition-shadow hover:shadow-md dark:border-slate-800 dark:bg-slate-900"
      onClick={() => onSelect?.(result)}
      onKeyDown={(event) => {
        // Keys on child controls (the copy button) are theirs: only Enter on
        // the article itself opens the image.
        if (event.target !== event.currentTarget) return;
        if (event.key === 'Enter') onSelect?.(result);
      }}
      role="button"
      tabIndex={0}
      aria-label={`Open image ${result.filePath}`}
    >
      <div className="relative aspect-[4/3] w-full overflow-hidden bg-slate-100 dark:bg-slate-800">
        {thumbnail ? (
          <img
            src={thumbnail}
            alt={`Thumbnail of ${result.filePath}`}
            className="h-full w-full object-cover"
          />
        ) : (
          <div className="flex h-full w-full items-center justify-center text-xs text-slate-400">
            No preview
          </div>
        )}
      </div>
      <div className="flex flex-1 flex-col gap-2 p-3">
        <HighlightText
          snippet={result.snippet}
          className="text-sm text-slate-700 dark:text-slate-200"
        />
        <div className="mt-auto flex flex-wrap items-center gap-1.5 text-[11px] text-slate-500 dark:text-slate-400">
          <span className="rounded bg-slate-100 px-1.5 py-0.5 dark:bg-slate-800">
            {formatRelativeDate(result.createdAt)}
          </span>
          {result.folder ? (
            <span className="rounded bg-slate-100 px-1.5 py-0.5 dark:bg-slate-800">
              {result.folder}
            </span>
          ) : null}
          <span className="rounded bg-slate-100 px-1.5 py-0.5 dark:bg-slate-800">
            {formatConfidence(result.confidence)}
          </span>
          {result.source === 'screenshot' ? (
            <span className="rounded bg-indigo-100 px-1.5 py-0.5 text-indigo-700 dark:bg-indigo-900/60 dark:text-indigo-300">
              screenshot
            </span>
          ) : null}
          <button
            type="button"
            aria-label="Copy text"
            onClick={(event) => {
              event.stopPropagation();
              void copyText();
            }}
            className="ml-auto rounded px-1.5 py-0.5 text-slate-500 opacity-0 transition-opacity hover:bg-slate-100 group-hover:opacity-100 focus-visible:opacity-100 dark:hover:bg-slate-800"
          >
            {copied ? 'Copied ✓' : 'Copy'}
          </button>{' '}
        </div>
      </div>
    </article>
  );
}
