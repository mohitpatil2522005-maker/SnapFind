//! Square crop of one face, rendered straight from the photo (no extra files).
//!
//! CSS does the cropping: the whole photo becomes a `background-image` scaled up
//! so that only the face box is visible. That keeps the library read-only — no
//! crop images are ever written next to the originals.

import { useEffect, useState } from 'react';
import type { CSSProperties } from 'react';

import type { FaceBox } from '@/lib/db/types';
import { loadFaceSource } from '@/lib/thumbnail-cache';
import { cn } from '@/lib/utils/cn';

export interface FaceThumbProps {
  imageId: string;
  /** Already-loaded photo; skips the extra IPC round-trip. */
  imageUrl?: string | null;
  box: FaceBox;
  className?: string;
  alt?: string;
}

/**
 * `background-size` / `background-position` for one normalised box.
 * A little padding is added so the crop shows hair and chin, not just eyes.
 */
export function faceCropStyle(url: string | null, box: FaceBox): CSSProperties {
  if (!url) return {};
  const zoom = 1.7;
  const windowW = Math.min(1, Math.max(0.04, box.w * zoom));
  const windowH = Math.min(1, Math.max(0.04, box.h * zoom));
  const centerX = Math.min(Math.max(box.x + box.w / 2, windowW / 2), 1 - windowW / 2);
  const centerY = Math.min(Math.max(box.y + box.h / 2, windowH / 2), 1 - windowH / 2);
  // With background-size S%, the visible window covers 100/S % of the photo, and
  // a position of p% puts the window's centre at p·(1 - 1/S) + 1/(2S).
  const sizeX = 100 / windowW;
  const sizeY = 100 / windowH;
  const positionX = windowW < 1 ? ((centerX - windowW / 2) / (1 - windowW)) * 100 : 50;
  const positionY = windowH < 1 ? ((centerY - windowH / 2) / (1 - windowH)) * 100 : 50;
  return {
    backgroundImage: `url(${url})`,
    backgroundSize: `${sizeX}% ${sizeY}%`,
    backgroundPosition: `${positionX}% ${positionY}%`,
  };
}

export function FaceThumb({ imageId, imageUrl, box, className, alt }: FaceThumbProps) {
  const [url, setUrl] = useState<string | null>(imageUrl ?? null);

  useEffect(() => {
    if (imageUrl) {
      setUrl(imageUrl);
      return;
    }
    let cancelled = false;
    setUrl(null);
    // Downscaled photo (≤1024 px), cached per image: the original is tens of
    // megabytes per card on a People page.
    void loadFaceSource(imageId)
      .then((dataUrl) => {
        if (!cancelled) setUrl(dataUrl);
      })
      .catch(() => {
        if (!cancelled) setUrl(null);
      });
    return () => {
      cancelled = true;
    };
  }, [imageId, imageUrl]);

  return (
    <span
      role="img"
      aria-label={alt ?? 'Face'}
      className={cn(
        'block bg-slate-200 bg-no-repeat dark:bg-slate-700',
        url ? 'bg-cover' : '',
        className,
      )}
      style={faceCropStyle(url, box)}
    />
  );
}
