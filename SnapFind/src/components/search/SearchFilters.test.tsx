//! The filter panel is deliberately minimal: one "Filters" button that reveals
//! **Date + Folder only**. The Source dropdown (coarse origin tags) and the
//! OCR-confidence slider confused normal users and rarely changed results, so
//! they were removed from the UI even though the backend still accepts
//! `source`/`confidenceMin`. These tests pin that down: if either control comes
//! back, they fail.

import { describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, within } from '@testing-library/react';

import { I18nProvider } from '@/lib/i18n';
import type { FolderInfo, SearchFilters } from '@/lib/db/types';
import { SearchFiltersPanel } from './SearchFilters';

const FOLDERS: FolderInfo[] = [
  { folder: 'Screenshots', count: 2979 },
  { folder: 'Camera Roll', count: 1180 },
];

const EMPTY: SearchFilters = {
  dateFrom: null,
  dateTo: null,
  folder: null,
  confidenceMin: null,
  source: null,
};

function renderPanel(overrides: Partial<SearchFilters> = {}, onChange = vi.fn()) {
  const filters: SearchFilters = { ...EMPTY, ...overrides };
  render(
    <I18nProvider locale="en">
      <SearchFiltersPanel filters={filters} folders={FOLDERS} onChange={onChange} />
    </I18nProvider>,
  );
  return { onChange };
}

/** The panel starts collapsed, so controls only exist in the a11y tree once opened. */
function openFilters(): void {
  fireEvent.click(screen.getByRole('button', { name: /Filters/ }));
}

describe('SearchFiltersPanel', () => {
  it('starts collapsed and opens on the Filters button', () => {
    renderPanel();
    // jsdom does not apply the stylesheet, so `display:none` from the `hidden`
    // utility cannot be observed through roles. Assert the class contract the
    // component actually uses.
    expect(screen.getByRole('group', { name: 'Search filters' }).className).toContain('hidden');
    openFilters();
    expect(screen.getByRole('group', { name: 'Search filters' }).className).not.toContain('hidden');
  });

  it('offers only Date and Folder — no Source dropdown', () => {
    renderPanel();
    openFilters();

    // Exactly two selects: date preset + folder.
    expect(screen.getAllByRole('combobox')).toHaveLength(2);
    expect(screen.queryByLabelText('Source filter')).not.toBeInTheDocument();
    expect(screen.queryByRole('combobox', { name: 'Source filter' })).not.toBeInTheDocument();
    expect(screen.queryByText('Source')).not.toBeInTheDocument();
    expect(screen.queryByText('All sources')).not.toBeInTheDocument();
  });

  it('has no OCR-confidence slider', () => {
    const { container } = render(
      <I18nProvider locale="en">
        <SearchFiltersPanel filters={EMPTY} folders={FOLDERS} onChange={vi.fn()} />
      </I18nProvider>,
    );
    openFilters();
    expect(container.querySelector('input[type="range"]')).toBeNull();
    expect(screen.queryByLabelText(/confidence/i)).not.toBeInTheDocument();
  });

  it('shows no count badge when nothing is filtered', () => {
    renderPanel();
    const button = screen.getByRole('button', { name: /Filters/ });
    expect(within(button).queryByText('1')).not.toBeInTheDocument();
  });

  it('counts a folder filter', () => {
    renderPanel({ folder: 'Screenshots' });
    const button = screen.getByRole('button', { name: /Filters/ });
    expect(within(button).getByText('1')).toBeInTheDocument();
  });

  it('counts date + folder together', () => {
    renderPanel({ folder: 'Screenshots', dateFrom: Date.now() - 3 * 24 * 60 * 60 * 1000 });
    const button = screen.getByRole('button', { name: /Filters/ });
    expect(within(button).getByText('2')).toBeInTheDocument();
  });

  it('still reports the Date preset it maps to', () => {
    const { onChange } = renderPanel();
    openFilters();
    fireEvent.change(screen.getByRole('combobox', { name: 'Date filter' }), {
      target: { value: '7d' },
    });
    expect(onChange).toHaveBeenCalledWith('dateFrom', expect.any(Number));
  });

  it('still reports the chosen folder', () => {
    const { onChange } = renderPanel();
    openFilters();
    fireEvent.change(screen.getByRole('combobox', { name: 'Folder filter' }), {
      target: { value: 'Screenshots' },
    });
    expect(onChange).toHaveBeenCalledWith('folder', 'Screenshots');
  });
});
