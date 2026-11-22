//! Region-selection helpers for the image detail view (plan.md Workstream I).
//!
//! OCR blocks store normalized `[x, y, w, h]` bounding boxes (0.0–1.0 relative
//! to the image). A user drag rectangle on the displayed image is converted to
//! the same normalized space, and blocks whose intersection area with the
//! rectangle covers at least `INTERSECTION_THRESHOLD` of the block area are
//! accepted, sorted by reading order, and joined with newlines.

import type { OcrBlock } from '@/lib/db/types';

/** Normalized rectangle: origin is the top-left corner, values 0.0–1.0. */
export interface NormalizedRect {
  x: number;
  y: number;
  w: number;
  h: number;
}

/** Minimum fraction of an OCR block's area that must lie inside the selection
 *  for the block to be included (plan.md: "area intersection / block area >=
 *  threshold"). */
export const INTERSECTION_THRESHOLD = 0.5;

/** Clamp a value into [0, 1]. */
function clamp01(value: number): number {
  return Math.min(1, Math.max(0, value));
}

/** Convert a client-space drag rectangle plus the displayed image bounds into
 *  a normalized rect. Handles negative widths/heights (dragging up-left) and
 *  clamps to the image bounds. */
export function normalizeRect(
  rect: { x: number; y: number; width: number; height: number },
  bounds: { x: number; y: number; width: number; height: number },
): NormalizedRect {
  const left = Math.min(rect.x, rect.x + rect.width) - bounds.x;
  const top = Math.min(rect.y, rect.y + rect.height) - bounds.y;
  const width = Math.abs(rect.width);
  const height = Math.abs(rect.height);

  const x = clamp01(left / bounds.width);
  const y = clamp01(top / bounds.height);
  const right = clamp01((left + width) / bounds.width);
  const bottom = clamp01((top + height) / bounds.height);

  return { x, y, w: Math.max(0, right - x), h: Math.max(0, bottom - y) };
}

/** Intersection area of two normalized rects (0 when disjoint). */
export function intersectionArea(a: NormalizedRect, b: NormalizedRect): number {
  const left = Math.max(a.x, b.x);
  const top = Math.max(a.y, b.y);
  const right = Math.min(a.x + a.w, b.x + b.w);
  const bottom = Math.min(a.y + a.h, b.y + b.h);
  if (right <= left || bottom <= top) return 0;
  return (right - left) * (bottom - top);
}

/** Blocks whose intersection with `selection` covers at least
 *  `INTERSECTION_THRESHOLD` of the block area, in reading order. */
export function selectBlocks(
  selection: NormalizedRect,
  blocks: OcrBlock[],
  threshold: number = INTERSECTION_THRESHOLD,
): OcrBlock[] {
  return blocks
    .filter((block) => {
      const area = block.bbox[2] * block.bbox[3];
      if (area <= 0) return false;
      const bbox: NormalizedRect = {
        x: block.bbox[0],
        y: block.bbox[1],
        w: block.bbox[2],
        h: block.bbox[3],
      };
      return intersectionArea(selection, bbox) / area >= threshold;
    })
    .sort((a, b) => a.readingOrder - b.readingOrder);
}

/** The text of the selected blocks, joined with newlines. */
export function selectionText(selection: NormalizedRect, blocks: OcrBlock[]): string {
  return selectBlocks(selection, blocks)
    .map((block) => block.text)
    .join('\n');
}
