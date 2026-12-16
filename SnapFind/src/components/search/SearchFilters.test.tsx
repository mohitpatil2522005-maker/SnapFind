//! SearchFiltersPanel tests: the simplified Date + Folder row (Source and
//! OCR-confidence were removed from the UI — these tests pin that down) plus
//! the tag multi-select dropdown and its filter wiring. Tags are checkboxes
//! inside a `<details>` disclosure, so they never add a third `<select>`.

import { beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';

import { I18nProvider } from '@/lib/i18n';
import type { FolderInfo, SearchFilters } from '@/lib/db/types';
import { SearchFiltersPanel } from './SearchFilters';

// The panel calls listTags() on mount; stub the backend so the real Tauri
// invoke layer is never loaded (default: no tags, overridden per suite).
vi.mock('@/tauri/commands', () => ({
  listTags: vi.fn().mockResolvedValue([]),
}));

import { listTags } from '@/tauri/commands';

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
  tagIds: null,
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

/** Open the Filters row, then the tag dropdown inside it. */
async function openTagDropdown(): Promise<void> {
  openFilters();
  fireEvent.click(screen.getByLabelText('Tag filter'));
  await waitFor(() => expect(screen.getByLabelText('receipts')).toBeInTheDocument());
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

  it('offers exactly Date and Folder selects — no Source dropdown', () => {
    renderPanel();
    openFilters();

    // Exactly two selects: date preset + folder (the tag filter is a
    // checkbox disclosure, not a select).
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

describe('SearchFiltersPanel tags', () => {
  beforeEach(() => {
    vi.mocked(listTags).mockResolvedValue([
      { id: 't1', name: 'receipts', color: null, imageCount: 0 },
      { id: 't2', name: 'wifi', color: '#00ff00', imageCount: 2 },
    ]);
  });

  it('lists the tags as checkboxes inside the filter dropdown', async () => {
    renderPanel();
    await openTagDropdown();
    expect(screen.getByLabelText('wifi')).toBeInTheDocument();
    expect(screen.getByText('2')).toBeInTheDocument(); // image count on the row
  });

  it('checking a tag adds it to the filter', async () => {
    const { onChange } = renderPanel();
    await openTagDropdown();
    fireEvent.click(screen.getByLabelText('receipts'));
    expect(onChange).toHaveBeenCalledWith('tagIds', ['t1']);
  });

  it('unchecking the last selected tag clears the filter', async () => {
    const { onChange } = renderPanel({ tagIds: ['t1'] });
    await openTagDropdown();
    fireEvent.click(screen.getByLabelText('receipts'));
    expect(onChange).toHaveBeenCalledWith('tagIds', null);
  });

  it('shows the active count on the Filters button', () => {
    renderPanel({ tagIds: ['t2'] });
    // One active filter (the tag) → badge with 1.
    expect(screen.getByText('1')).toBeInTheDocument();
  });
});
