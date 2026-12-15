//! Result card: thumbnail, highlighted snippet, badges, copy-text action.
//!
//! Semantics (WCAG 4.1.2): the card itself is a plain `<article>`; opening
//! is a real `<button>` wrapping the thumbnail + snippet, and Copy is a
//! sibling button in the footer. The previous shape — `role="button"` on
//! the article with a nested copy `<button>` — nested one interactive
//! control inside another, which screen readers cannot announce (axe
//! nested-interactive). Native buttons also give Enter/Space for free.

import React, { useEffect, useState } from 'react';
import { useI18n } from '@/lib/i18n';
import { loadThumbnail } from '@/lib/thumbnail-cache';
import type { SearchResult } from '@/lib/db/types';
import { formatConfidence, formatRelativeDate } from '@/lib/utils/format';
import { stripMarks } from '@/lib/utils/highlight';
import { HighlightText } from '@/components/search/HighlightText';

export interface ResultCardProps {
  result: SearchResult;
  onSelect?: (result: SearchResult) => void;
}

const ResultCardInner = ({ result, onSelect }: ResultCardProps) => {
  const { t } = useI18n();
  const [thumbnail, setThumbnail] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);
  const fileName = result.filePath.split(/[\\/]/).pop() || result.filePath;

  useEffect(() => {
    let cancelled = false;
    void loadThumbnail(result.imageId).then((dataUrl) => {
      if (!cancelled) setThumbnail(dataUrl);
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
      className="group flex flex-col overflow-hidden rounded-xl border border-slate-200 bg-white shadow-sm transition-shadow hover:shadow-md dark:border-slate-800 dark:bg-slate-900"
    >
      <button
        type="button"
        data-testid="result-card-open"
        onClick={() => onSelect?.(result)}
        aria-label={t('result.openImage', { name: fileName })}
        className="flex min-h-0 w-full flex-1 cursor-pointer flex-col text-left focus-visible:outline-2 focus-visible:outline-offset-[-2px] focus-visible:outline-indigo-600"
      >
        <span className="relative block aspect-[4/3] w-full overflow-hidden bg-slate-100 dark:bg-slate-800">
          {thumbnail ? (
            // Decorative inside the labelled button: the aria-label already
            // names the image, so alt text would just repeat it.
            <img src={thumbnail} alt="" className="h-full w-full object-cover" />
          ) : (
            <span className="flex h-full w-full items-center justify-center text-xs text-slate-400">
              {t('result.noPreview')}
            </span>
          )}
        </span>
        <span className="block px-3 pt-3">
          <HighlightText
            snippet={result.snippet}
            className="text-sm text-slate-700 dark:text-slate-200"
          />
        </span>
      </button>
      <div className="mt-auto flex flex-wrap items-center gap-1.5 p-3 pt-2 text-[11px] text-slate-500 dark:text-slate-400">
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
            {t('result.screenshotBadge')}
          </span>
        ) : null}
        <button
          type="button"
          aria-label={t('result.copyText')}
          onClick={() => void copyText()}
          className="ml-auto rounded px-1.5 py-0.5 text-slate-500 opacity-0 transition-opacity hover:bg-slate-100 group-hover:opacity-100 focus-visible:opacity-100 dark:hover:bg-slate-800"
        >
          {copied ? t('result.copied') : t('result.copy')}
        </button>
      </div>
    </article>
  );
};

export const ResultCard = React.memo(ResultCardInner);
