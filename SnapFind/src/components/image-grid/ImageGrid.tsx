//! Image grid for the library aligned with Section 2 [09] Photo Library Grid Card.
//! Thumbnail fetches are lazy-mounted via IntersectionObserver.

import React, { useEffect, useRef, useState } from 'react';
import { loadThumbnail } from '@/lib/thumbnail-cache';
import type { ImageRecord } from '@/lib/db/types';
import { formatRelativeDate } from '@/lib/utils/format';
import { useI18n } from '@/lib/i18n';
import { cn } from '@/lib/utils/cn';

function Thumbnail({
  image,
  onOpen,
  selected,
  onToggleSelect,
}: {
  image: ImageRecord;
  onOpen: (image: ImageRecord) => void;
  selected: boolean;
  onToggleSelect?: (id: string) => void;
}) {
  const { t } = useI18n();
  const [thumbnail, setThumbnail] = useState<string | null>(null);
  const ref = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    let cancelled = false;
    const load = (): void => {
      void loadThumbnail(image.id).then((dataUrl) => {
        if (!cancelled) setThumbnail(dataUrl);
      });
    };
    const el = ref.current;
    if (!el || typeof IntersectionObserver === 'undefined') {
      load();
      return () => {
        cancelled = true;
      };
    }
    const observer = new IntersectionObserver(
      (entries) => {
        if (!entries.some((entry) => entry.isIntersecting)) return;
        load();
        observer.disconnect();
      },
      { rootMargin: '200px' },
    );
    observer.observe(el);
    return () => {
      cancelled = true;
      observer.disconnect();
    };
  }, [image.id]);

  const fileName = image.filePath.split(/[\\/]/).pop() ?? image.filePath;

  return (
    <div className="group relative">
      {onToggleSelect ? (
        <label className="absolute left-1 top-1 z-10 flex size-11 cursor-pointer items-center justify-center">
          <span
            aria-hidden="true"
            className={cn(
              'absolute size-7 rounded-full border shadow-sm transition-colors',
              selected
                ? 'border-white bg-sf-accent'
                : 'border-white/70 bg-black/55 hover:border-white',
            )}
          />
          <input
            type="checkbox"
            checked={selected}
            onChange={() => onToggleSelect(image.id)}
            aria-label={t('library.selection.selectOne', { name: fileName })}
            className="relative size-4 cursor-pointer accent-sf-accent"
          />
        </label>
      ) : null}
      <button
        ref={ref}
        type="button"
        onClick={() => onOpen(image)}
        aria-pressed={onToggleSelect ? selected : undefined}
        className={cn(
          'w-full overflow-hidden rounded-[12px] border bg-sf-card text-left transition-all hover:bg-sf-card-hover',
          selected ? 'border-sf-accent ring-2 ring-sf-accent/35' : 'border-sf-line',
        )}
      >
        <div className="relative aspect-[4/3] w-full bg-sf-elevated">
          {thumbnail ? (
            <img
              src={thumbnail}
              alt={`Thumbnail of ${image.filePath}`}
              loading="lazy"
              className="h-full w-full object-cover"
            />
          ) : (
            <div className="flex h-full w-full items-center justify-center text-xs text-sf-muted">
              No preview
            </div>
          )}
        </div>
        <div className="flex flex-col gap-0.5 px-2.5 py-2">
          <span className="truncate text-xs font-medium text-sf-text">{fileName}</span>
          <div className="flex items-center justify-between gap-2 text-[11px] text-sf-muted">
            <span className="truncate">{image.folder ?? '(root)'}</span>
            <span className="shrink-0">{formatRelativeDate(image.createdAt)}</span>
          </div>
        </div>
      </button>
    </div>
  );
}

const ThumbnailMemo = React.memo(Thumbnail);

export interface ImageGridProps {
  images: ImageRecord[];
  loading: boolean;
  onOpen: (image: ImageRecord) => void;
  /** Ids currently selected for bulk actions. */
  selectedIds?: ReadonlySet<string>;
  /** Provide together with `selectedIds` to show selection checkboxes. */
  onToggleSelect?: (id: string) => void;
  hasMore?: boolean;
  loadingMore?: boolean;
  onLoadMore?: () => void;
  /** Compact 3-column mobile density when true. */
  compact?: boolean;
}

export function ImageGrid({
  images,
  loading,
  onOpen,
  selectedIds,
  onToggleSelect,
  hasMore = false,
  loadingMore = false,
  onLoadMore,
  compact = false,
}: ImageGridProps) {
  const { t } = useI18n();

  if (loading && images.length === 0) {
    return (
      <p role="status" className="p-8 text-center text-sm text-sf-muted">
        {t('library.loadingMore')}
      </p>
    );
  }

  return (
    <div className="flex flex-col gap-4">
      <div
        className={cn(
          'grid gap-3 md:gap-4',
          compact
            ? 'grid-cols-3 sm:grid-cols-4 lg:grid-cols-5'
            : 'grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 xl:grid-cols-5',
        )}
      >
        {images.map((image) => (
          <ThumbnailMemo
            key={image.id}
            image={image}
            onOpen={onOpen}
            selected={selectedIds?.has(image.id) ?? false}
            onToggleSelect={onToggleSelect}
          />
        ))}
      </div>
      {hasMore && onLoadMore ? (
        <div className="flex justify-center pb-2">
          <button
            type="button"
            onClick={onLoadMore}
            disabled={loadingMore}
            className={cn(
              'h-10 rounded-[10px] border border-sf-line bg-sf-card px-5 text-sm font-medium text-sf-text',
              'hover:bg-sf-card-hover focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sf-focus/40',
              'disabled:cursor-not-allowed disabled:opacity-60',
            )}
          >
            {loadingMore ? t('library.loadingMore') : t('library.loadMore')}
          </button>
        </div>
      ) : null}
    </div>
  );
}
