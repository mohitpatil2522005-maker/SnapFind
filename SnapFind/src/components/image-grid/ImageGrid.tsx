//! Image grid for the library. Thumbnail fetches are lazy-mounted: each card
//! starts fetching its thumbnail once it scrolls near the viewport
//! (IntersectionObserver), so a large library does not burst all IPC + data-URL
//! work at once. Cards can be selected (checkbox) for bulk actions such as
//! "copy photos", and the grid pages through the library with "Load more".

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
        // One request per tile: without this every scroll pass re-triggered the
        // callback for photos that were already loaded.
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
        <label
          className={cn(
            'absolute left-2 top-2 z-10 flex size-7 cursor-pointer items-center justify-center rounded-md border shadow-sm',
            'border-slate-300 bg-white/90 dark:border-slate-600 dark:bg-slate-900/90',
          )}
        >
          <input
            type="checkbox"
            checked={selected}
            onChange={() => onToggleSelect(image.id)}
            aria-label={t('library.selection.selectOne', { name: fileName })}
            className="size-4 cursor-pointer accent-indigo-600"
          />
        </label>
      ) : null}
      <button
        ref={ref}
        type="button"
        onClick={() => onOpen(image)}
        aria-pressed={onToggleSelect ? selected : undefined}
        className={cn(
          'w-full overflow-hidden rounded-xl border bg-white text-left shadow-sm transition-shadow hover:shadow-md',
          'dark:bg-slate-900',
          selected
            ? 'border-indigo-500 ring-2 ring-indigo-500/40 dark:border-indigo-400'
            : 'border-slate-200 dark:border-slate-800',
        )}
      >
        <div className="aspect-[4/3] w-full bg-slate-100 dark:bg-slate-800">
          {thumbnail ? (
            <img
              src={thumbnail}
              alt={`Thumbnail of ${image.filePath}`}
              loading="lazy"
              className="h-full w-full object-cover"
            />
          ) : (
            <div className="flex h-full w-full items-center justify-center text-xs text-slate-400">
              No preview
            </div>
          )}
        </div>
        <div className="flex items-center justify-between gap-2 px-2.5 py-1.5 text-[11px] text-slate-500 dark:text-slate-400">
          <span className="truncate">{image.folder ?? '(root)'}</span>
          <span className="shrink-0">{formatRelativeDate(image.createdAt)}</span>
        </div>
      </button>
    </div>
  );
};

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
}: ImageGridProps) {
  const { t } = useI18n();

  if (loading && images.length === 0) {
    return (
      <p role="status" className="p-8 text-center text-sm text-slate-500 dark:text-slate-400">
        {t('library.loadingMore')}
      </p>
    );
  }

  return (
    <div className="flex flex-col gap-4">
      <div className="grid grid-cols-2 gap-4 sm:grid-cols-3 lg:grid-cols-4 xl:grid-cols-5">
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
              'rounded-xl border border-slate-300 px-4 py-2 text-sm font-medium text-slate-700',
              'hover:border-indigo-400 hover:text-indigo-700 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500/40',
              'disabled:cursor-not-allowed disabled:opacity-60 dark:border-slate-700 dark:text-slate-200',
              'dark:hover:border-indigo-500 dark:hover:text-indigo-300',
            )}
          >
            {loadingMore ? t('library.loadingMore') : t('library.loadMore')}
          </button>
        </div>
      ) : null}
    </div>
  );
}
