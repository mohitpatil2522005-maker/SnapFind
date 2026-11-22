import { describe, expect, it } from 'vitest';

import type { OcrBlock } from '@/lib/db/types';
import {
  INTERSECTION_THRESHOLD,
  intersectionArea,
  normalizeRect,
  selectBlocks,
  selectionText,
} from '@/lib/utils/selection';

function block(
  text: string,
  bbox: [number, number, number, number],
  readingOrder: number,
): OcrBlock {
  return {
    text,
    bbox,
    confidence: 0.9,
    language: 'en',
    readingOrder,
  };
}

describe('intersectionArea', () => {
  it('returns 0 for disjoint rects', () => {
    expect(
      intersectionArea({ x: 0, y: 0, w: 0.2, h: 0.2 }, { x: 0.5, y: 0.5, w: 0.2, h: 0.2 }),
    ).toBe(0);
  });

  it('returns the overlap area', () => {
    expect(
      intersectionArea({ x: 0, y: 0, w: 0.5, h: 0.5 }, { x: 0.25, y: 0.25, w: 0.5, h: 0.5 }),
    ).toBeCloseTo(0.25 * 0.25);
  });

  it('returns the smaller area when one contains the other', () => {
    expect(
      intersectionArea({ x: 0, y: 0, w: 1, h: 1 }, { x: 0.4, y: 0.4, w: 0.1, h: 0.1 }),
    ).toBeCloseTo(0.01);
  });
});

describe('normalizeRect', () => {
  const bounds = { x: 10, y: 20, width: 100, height: 200 };

  it('converts client coordinates to normalized space', () => {
    const rect = normalizeRect({ x: 10, y: 20, width: 50, height: 100 }, bounds);
    expect(rect).toEqual({ x: 0, y: 0, w: 0.5, h: 0.5 });
  });

  it('handles dragging up-left (negative width/height)', () => {
    const rect = normalizeRect({ x: 60, y: 120, width: -50, height: -100 }, bounds);
    expect(rect).toEqual({ x: 0, y: 0, w: 0.5, h: 0.5 });
  });

  it('clamps to the image bounds', () => {
    const rect = normalizeRect({ x: 0, y: 0, width: 500, height: 500 }, bounds);
    expect(rect).toEqual({ x: 0, y: 0, w: 1, h: 1 });
  });

  it('maps a mid-image selection', () => {
    const rect = normalizeRect({ x: 30, y: 60, width: 50, height: 100 }, bounds);
    // w/h are computed deltas (0.7 - 0.2), so compare with float tolerance.
    expect(rect.x).toBeCloseTo(0.2);
    expect(rect.y).toBeCloseTo(0.2);
    expect(rect.w).toBeCloseTo(0.5);
    expect(rect.h).toBeCloseTo(0.5);
  });
});

describe('selectBlocks', () => {
  const blocks = [
    block('first line', [0, 0, 0.5, 0.1], 0),
    block('second line', [0, 0.15, 0.5, 0.1], 1),
    block('sidebar', [0.8, 0, 0.2, 0.9], 2),
  ];

  it('includes fully covered blocks', () => {
    const selected = selectBlocks({ x: 0, y: 0, w: 1, h: 1 }, blocks);
    expect(selected.map((b) => b.text)).toEqual(['first line', 'second line', 'sidebar']);
  });

  it('excludes blocks below the intersection threshold', () => {
    // Selection overlaps only 20% of the sidebar block's area.
    const selected = selectBlocks({ x: 0, y: 0, w: 0.9, h: 0.9 }, blocks);
    expect(selected.map((b) => b.text)).toEqual(['first line', 'second line']);
  });

  it('includes a block when at least half its area is covered', () => {
    // 50% horizontal overlap with each left block: exactly at threshold.
    const selected = selectBlocks({ x: 0, y: 0, w: 0.25, h: 1 }, blocks);
    expect(selected.map((b) => b.text)).toEqual(['first line', 'second line']);
  });

  it('sorts by reading order regardless of array order', () => {
    const shuffled = [blocks[1], blocks[2], blocks[0]];
    const selected = selectBlocks({ x: 0, y: 0, w: 1, h: 1 }, shuffled);
    expect(selected.map((b) => b.readingOrder)).toEqual([0, 1, 2]);
  });

  it('skips degenerate zero-area blocks', () => {
    const degenerate = [block('flat', [0.1, 0.1, 0.4, 0], 3)];
    expect(selectBlocks({ x: 0, y: 0, w: 1, h: 1 }, degenerate)).toEqual([]);
  });

  it('uses the exported threshold constant', () => {
    expect(INTERSECTION_THRESHOLD).toBe(0.5);
  });
});

describe('selectionText', () => {
  it('joins selected block text with newlines in reading order', () => {
    const blocks = [
      block('line two', [0, 0.2, 0.5, 0.1], 1),
      block('line one', [0, 0, 0.5, 0.1], 0),
      block('outside', [0.9, 0.9, 0.1, 0.1], 2),
    ];
    const text = selectionText({ x: 0, y: 0, w: 0.6, h: 0.5 }, blocks);
    expect(text).toBe('line one\nline two');
  });

  it('returns an empty string when nothing intersects', () => {
    expect(selectionText({ x: 0, y: 0, w: 0.1, h: 0.1 }, [])).toBe('');
  });
});
