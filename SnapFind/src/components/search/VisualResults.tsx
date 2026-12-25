//! Results for image-as-query search: exact match first, then look-alike
//! photos ordered by visual similarity, with graceful missing-key state (Screen 2.5).

import { useEffect, useState } from 'react';

import { useI18n } from '@/lib/i18n';
import { loadThumbnail } from '@/lib/thumbnail-cache';
import type { ImageRecord, VisualMatch } from '@/lib/db/types';
import { formatRelativeDate } from '@/lib/utils/format';
import { Button } from '@/components/ui/button';
import { ShareIcon, SparklesIcon } from '@/components/ui/icons';
import { openShareChooser } from '@/state/share-chooser';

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
  /** Jump directly to AI Ranking settings when Jina key is missing. */
  onConfigureAi?: () => void;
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
    void loadThumbnail(match.imageId).then((url) => {
      if (!cancelled) setThumbnail(url);
    });
    return () => {
      cancelled = true;
    };
  }, [match.imageId]);

  const similarity = Math.round(match.similarity * 100);

  return (
    <article
      data-testid="visual-match-card"
      className="group flex cursor-pointer flex-col overflow-hidden rounded-[12px] border border-sf-line bg-sf-card transition-colors hover:bg-sf-card-hover"
      onClick={() => onSelect(match.image)}
      onKeyDown={(event) => {
        if (event.key === 'Enter') onSelect(match.image);
      }}
      role="button"
      tabIndex={0}
      aria-label={`Open ${match.image.filePath}`}
    >
      <div className="relative aspect-[4/3] w-full overflow-hidden bg-sf-elevated">
        {thumbnail ? (
          <img
            src={thumbnail}
            alt={`Thumbnail of ${match.image.filePath}`}
            loading="lazy"
            className="h-full w-full object-cover"
          />
        ) : (
          <span className="flex h-full w-full items-center justify-center text-xs text-sf-muted">
            No preview
          </span>
        )}
        <span
          className={
            match.exact
              ? 'absolute left-2 top-2 rounded-full bg-sf-positive px-2 py-0.5 text-[10px] font-semibold text-white'
              : 'absolute left-2 top-2 rounded-full bg-sf-accent px-2 py-0.5 text-[10px] font-medium text-white'
          }
        >
          {match.exact
            ? t('visual.results.exact')
            : t('visual.results.similar', { percent: similarity })}
        </span>
      </div>
      <div className="flex items-center justify-between gap-2 p-2.5 text-[11px] text-sf-muted">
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
  onConfigureAi,
}: VisualResultsProps) {
  const { t } = useI18n();
  const isMissingKey = Boolean(error && /jina|api key|not configured|missing/i.test(error));

  return (
    <div className="flex flex-col gap-4" data-testid="visual-results">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h2 className="text-sm font-semibold text-sf-text">
            {t('visual.results.title', { name: queryLabel })}
          </h2>
          <p className="text-xs text-sf-muted">
            {matches.length === 1
              ? t('visual.results.count.one', { count: matches.length })
              : t('visual.results.count.other', { count: matches.length })}
            {searched > 0 ? ` · ${t('visual.results.searched', { count: searched })}` : ''}
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          {matches.length > 0 ? (
            <Button
              size="sm"
              variant="secondary"
              data-testid="visual-share-all"
              onClick={() =>
                openShareChooser(
                  matches.map((match) => match.image.filePath),
                  queryLabel,
                )
              }
            >
              <ShareIcon className="size-3.5" />
              {t('share.title')}
            </Button>
          ) : null}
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
        matches.length > 0 && !loading ? (
          <p role="status" className="text-xs text-sf-warning">
            {error}
          </p>
        ) : isMissingKey ? (
          <div
            role="alert"
            className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-sf-warning/40 bg-sf-warning/14 p-4 text-sm text-sf-text"
          >
            <div className="flex items-start gap-3">
              <SparklesIcon className="mt-0.5 size-5 shrink-0 text-sf-warning" />
              <div className="space-y-0.5">
                <p className="font-medium">Visual &amp; semantic search needs a free Jina AI key</p>
                <p className="text-xs text-sf-secondary">{error}</p>
              </div>
            </div>
            {onConfigureAi ? (
              <Button size="sm" onClick={onConfigureAi}>
                Configure in AI Ranking
              </Button>
            ) : null}
          </div>
        ) : (
          <div
            role="alert"
            className="rounded-xl border border-sf-danger/45 bg-sf-danger/14 p-4 text-sm text-sf-danger"
          >
            {error}
          </div>
        )
      ) : null}

      {loading ? (
        <p role="status" className="p-8 text-center text-sm text-sf-muted">
          {t('visual.results.analysing')}
        </p>
      ) : !error && matches.length === 0 ? (
        <p className="p-8 text-center text-sm text-sf-muted">{t('visual.results.empty')}</p>
      ) : (
        <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-4 md:gap-4">
          {matches.map((match) => (
            <MatchCard key={match.imageId} match={match} onSelect={onSelect} />
          ))}
        </div>
      )}

      {unindexed > 0 ? (
        <p className="text-xs text-sf-warning">
          {t('visual.results.unindexed', { count: unindexed })}
        </p>
      ) : null}
    </div>
  );
}
