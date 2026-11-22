//! Image grid for the library. Thumbnail fetches are lazy-mounted: each card
//! starts fetching its thumbnail once it scrolls near the viewport
//! (IntersectionObserver), so a large library does not burst all IPC + data-URL
//! work at once.

import { useEffect, useRef, useState } from 'react';
import { getThumbnail } from '@/tauri/commands';
import type { ImageRecord } from '@/lib/db/types';
import { formatRelativeDate } from '@/lib/utils/format';

function Thumbnail({
  image,
  onOpen,
}: {
  image: ImageRecord;
  onOpen: (image: ImageRecord) => void;
}) {
  const [thumbnail, setThumbnail] = useState<string | null>(null);
  const ref = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    let cancelled = false;
    const load = (): void => {
      void getThumbnail(image.id)
        .then((dataUrl) => {
          if (!cancelled) setThumbnail(dataUrl);
        })
        .catch(() => {
          if (!cancelled) setThumbnail(null);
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
        if (entries.some((entry) => entry.isIntersecting)) load();
      },
      { rootMargin: '200px' },
    );
    observer.observe(el);
    return () => {
      cancelled = true;
      observer.disconnect();
    };
  }, [image.id]);

  return (
    <button
      ref={ref}
      type="button"
      onClick={() => onOpen(image)}
      className="group overflow-hidden rounded-xl border border-slate-200 bg-white text-left shadow-sm transition-shadow hover:shadow-md dark:border-slate-800 dark:bg-slate-900"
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
      <div className="flex items-center justify-between px-2.5 py-1.5 text-[11px] text-slate-500 dark:text-slate-400">
        <span className="truncate">{image.folder ?? '(root)'}</span>
        <span>{formatRelativeDate(image.createdAt)}</span>
      </div>
    </button>
  );
}

export interface ImageGridProps {
  images: ImageRecord[];
  loading: boolean;
  onOpen: (image: ImageRecord) => void;
}

export function ImageGrid({ images, loading, onOpen }: ImageGridProps) {
  if (loading && images.length === 0) {
    return (
      <p role="status" className="p-8 text-center text-sm text-slate-500 dark:text-slate-400">
        Loading library…
      </p>
    );
  }
  return (
    <div className="grid grid-cols-2 gap-4 sm:grid-cols-3 lg:grid-cols-4 xl:grid-cols-5">
      {images.map((image) => (
        <Thumbnail key={image.id} image={image} onOpen={onOpen} />
      ))}
    </div>
  );
}
