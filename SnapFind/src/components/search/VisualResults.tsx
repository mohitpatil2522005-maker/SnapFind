//! Results for image-as-query search: exact match first, then look-alike
//! photos ordered by visual similarity.

import { useEffect, useState } from 'react';

import { useI18n } from '@/lib/i18n';
import { getThumbnail } from '@/tauri/commands';
import type { ImageRecord, VisualMatch } from '@/lib/db/types';
import { formatRelativeDate } from '@/lib/utils/format';
import { Button } from '@/components/ui/button';

export interface VisualResultsProps {
  queryLabel: string;
  matches: VisualMatch[];
  loading: boolean;
  error: string | null;
  searched: number;
  unindexed: number;
  onSelect: (image: ImageRecord) => void;
  onClear: () => void;
  onPickAnother: () => void;
  /** Split the matches into look-alike folders and copy them to disk. */
  onCopyFolders?: () => void;
}

function MatchCard({
  match,
  onSelect,
}: {
  match: VisualMatch;
  onSelect: (image: ImageRecord) => void;
}) {
  const { t } = useI18n();
  const [thumbnail, setThumbnail] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    void getThumbnail(match.imageId)
      .then((url) => {
        if (!cancelled) setThumbnail(url);
      })
      .catch(() => {
        if (!cancelled) setThumbnail(null);
      });
    return () => {
      cancelled = true;
    };
  }, [match.imageId]);

  const similarity = Math.round(match.similarity * 100);

  return (
    <article
      data-testid="visual-match-card"
      className="group flex cursor-pointer flex-col overflow-hidden rounded-xl border border-slate-200 bg-white shadow-sm transition-shadow hover:shadow-md dark:border-slate-800 dark:bg-slate-900"
      onClick={() => onSelect(match.image)}
      onKeyDown={(event) => {
        if (event.key === 'Enter') onSelect(match.image);
      }}
      role="button"
      tabIndex={0}
      aria-label={`Open ${match.image.filePath}`}
    >
      <div className="relative aspect-[4/3] w-full overflow-hidden bg-slate-100 dark:bg-slate-800">
        {thumbnail ? (
          <img
            src={thumbnail}
            alt={`Thumbnail of ${match.image.filePath}`}
            loading="lazy"
            className="h-full w-full object-cover"
          />
        ) : (
          <span className="flex h-full w-full items-center justify-center text-xs text-slate-400">
            No preview
          </span>
        )}
        <span
          className={
            match.exact
              ? 'absolute left-1.5 top-1.5 rounded bg-emerald-600 px-1.5 py-0.5 text-[10px] font-semibold text-white'
              : 'absolute left-1.5 top-1.5 rounded bg-slate-900/80 px-1.5 py-0.5 text-[10px] font-medium text-white'
          }
        >
          {match.exact
            ? t('visual.results.exact')
            : t('visual.results.similar', { percent: similarity })}
        </span>
      </div>
      <div className="flex items-center justify-between gap-2 p-2.5 text-[11px] text-slate-500 dark:text-slate-400">
        <span className="truncate">{match.image.folder ?? '(root)'}</span>
        <span className="shrink-0">{formatRelativeDate(match.image.createdAt)}</span>
      </div>
    </article>
  );
}

export function VisualResults({
  queryLabel,
  matches,
  loading,
  error,
  searched,
  unindexed,
  onSelect,
  onClear,
  onPickAnother,
  onCopyFolders,
}: VisualResultsProps) {
  const { t } = useI18n();

  return (
    <div className="flex flex-col gap-4" data-testid="visual-results">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
            {t('visual.results.title', { name: queryLabel })}
          </h2>
          <p className="text-xs text-slate-500 dark:text-slate-400">
            {matches.length === 1
              ? t('visual.results.count.one', { count: matches.length })
              : t('visual.results.count.other', { count: matches.length })}
            {searched > 0 ? ` · ${t('visual.results.searched', { count: searched })}` : ''}
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          {onCopyFolders && matches.length > 0 ? (
            <Button size="sm" data-testid="visual-copy-folders" onClick={onCopyFolders}>
              {t('visual.copyFolders')}
            </Button>
          ) : null}
          <Button size="sm" variant="secondary" onClick={onPickAnother}>
            {t('visual.results.pickAnother')}
          </Button>
          <Button size="sm" variant="ghost" onClick={onClear}>
            ← {t('visual.results.clear')}
          </Button>
        </div>
      </div>

      {error ? (
        // Results on screen win: a failed attempt must not smear a red banner
        // over a list that already answers the question.
        matches.length > 0 && !loading ? (
          <p role="status" className="text-xs text-amber-700 dark:text-amber-400">
            {error}
          </p>
        ) : (
          <div
            role="alert"
            className="rounded-xl border border-rose-200 bg-rose-50 p-4 text-sm text-rose-700 dark:border-rose-900 dark:bg-rose-950/40 dark:text-rose-300"
          >
            {error}
          </div>
        )
      ) : null}

      {loading ? (
        <p role="status" className="p-8 text-center text-sm text-slate-500 dark:text-slate-400">
          {t('visual.results.analysing')}
        </p>
      ) : !error && matches.length === 0 ? (
        <p className="p-8 text-center text-sm text-slate-500 dark:text-slate-400">
          {t('visual.results.empty')}
        </p>
      ) : (
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4">
          {matches.map((match) => (
            <MatchCard key={match.imageId} match={match} onSelect={onSelect} />
          ))}
        </div>
      )}

      {unindexed > 0 ? (
        <p className="text-xs text-amber-700 dark:text-amber-400">
          {t('visual.results.unindexed', { count: unindexed })}
        </p>
      ) : null}
    </div>
  );
}
