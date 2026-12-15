//! Search results a11y contract: polite result-count live region, arrow-key
//! navigation between cards, and an axe-core pass (docs/accessibility-plan).

import { describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/react';
import * as axe from 'axe-core';

import type { SearchResult } from '@/lib/db/types';
import { I18nProvider } from '@/lib/i18n';
import { SearchResults, nextCardIndex } from './SearchResults';

vi.mock('@/tauri/commands', () => ({
  getThumbnail: vi.fn().mockResolvedValue(null),
}));

function makeResult(id: string): SearchResult {
  return {
    imageId: id,
    filePath: `/photos/${id}.png`,
    thumbnailPath: null,
    folder: 'Screenshots',
    source: 'screenshot',
    createdAt: Date.now(),
    engine: 'windows_ocr',
    confidence: 0.9,
    score: 10,
    snippet: `text ${id}`,
    fullText: `text ${id}`,
  };
}

function renderResults(results: SearchResult[]) {
  return render(
    <I18nProvider locale="en">
      <SearchResults
        query="wifi"
        results={results}
        loading={false}
        error={null}
        searched
        hasMore={false}
        onLoadMore={vi.fn()}
        onSelect={vi.fn()}
      />
    </I18nProvider>,
  );
}

describe('nextCardIndex', () => {
  it('moves by one for left/right and clamps at both ends', () => {
    expect(nextCardIndex(0, 'ArrowLeft', 5, 4)).toBe(0);
    expect(nextCardIndex(0, 'ArrowRight', 5, 4)).toBe(1);
    expect(nextCardIndex(4, 'ArrowRight', 5, 4)).toBe(4);
  });

  it('moves by a full row for up/down', () => {
    expect(nextCardIndex(0, 'ArrowDown', 9, 4)).toBe(4);
    expect(nextCardIndex(8, 'ArrowUp', 9, 4)).toBe(4);
    expect(nextCardIndex(7, 'ArrowDown', 9, 4)).toBe(8);
  });

  it('jumps home/end and tolerates an empty grid', () => {
    expect(nextCardIndex(3, 'Home', 9, 4)).toBe(0);
    expect(nextCardIndex(3, 'End', 9, 4)).toBe(8);
    expect(nextCardIndex(0, 'ArrowRight', 0, 4)).toBe(0);
  });
});

describe('SearchResults a11y', () => {
  it('announces the result count in a polite live region', () => {
    renderResults([makeResult('a'), makeResult('b')]);
    const live = screen.getByRole('status');
    expect(live).toHaveAttribute('aria-live', 'polite');
    expect(live).toHaveTextContent('2 results');
  });

  it('moves focus with arrow keys, Home and End', () => {
    renderResults([makeResult('a'), makeResult('b'), makeResult('c')]);
    const cards = screen.getAllByTestId('result-card-open');
    cards[0].focus();
    expect(document.activeElement).toBe(cards[0]);

    fireEvent.keyDown(cards[0], { key: 'ArrowRight' });
    expect(document.activeElement).toBe(cards[1]);

    fireEvent.keyDown(cards[1], { key: 'ArrowRight' });
    expect(document.activeElement).toBe(cards[2]);

    fireEvent.keyDown(cards[2], { key: 'ArrowRight' });
    // Clamped at the last card.
    expect(document.activeElement).toBe(cards[2]);

    fireEvent.keyDown(cards[2], { key: 'Home' });
    expect(document.activeElement).toBe(cards[0]);

    fireEvent.keyDown(cards[0], { key: 'End' });
    expect(document.activeElement).toBe(cards[2]);
  });

  it('has no axe violations', async () => {
    const { container } = renderResults([makeResult('a')]);
    const results = await axe.run(container, {
      runOnly: { type: 'tag', values: ['wcag2a', 'wcag2aa'] },
      // jsdom has no layout engine: color-contrast cannot be evaluated.
      rules: { 'color-contrast': { enabled: false } },
    });
    expect(results.violations).toEqual([]);
  });
});
