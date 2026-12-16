import { beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { I18nProvider } from '@/lib/i18n';
import type { SearchFilters } from '@/lib/db/types';
import { SearchFiltersPanel } from './SearchFilters';

// The panel is controlled (App owns the filter state); these tests stub
// `onChange` and the tag list backend to exercise the tag UI wiring.
const { filters, onChange } = vi.hoisted(() => ({
  filters: {
    dateFrom: null,
    dateTo: null,
    folder: null,
    confidenceMin: null,
    source: null,
    tagIds: null as string[] | null,
  },
  onChange: vi.fn(),
}));

vi.mock('@/tauri/commands', () => ({
  listTags: vi.fn(),
}));

import { listTags } from '@/tauri/commands';

function renderPanel() {
  return render(
    <I18nProvider locale="en">
      <SearchFiltersPanel filters={filters as SearchFilters} folders={[]} onChange={onChange} />
    </I18nProvider>,
  );
}

/** Open the Filters row, then the tag dropdown inside it. */
async function openTagDropdown() {
  fireEvent.click(screen.getByRole('button', { name: /Filters/ }));
  fireEvent.click(screen.getByLabelText('Tag filter'));
  await waitFor(() => expect(screen.getByLabelText('receipts')).toBeInTheDocument());
}

describe('SearchFiltersPanel tags', () => {
  beforeEach(() => {
    onChange.mockReset();
    filters.tagIds = null;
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
    renderPanel();
    await openTagDropdown();
    fireEvent.click(screen.getByLabelText('receipts'));
    expect(onChange).toHaveBeenCalledWith('tagIds', ['t1']);
  });

  it('unchecking the last selected tag clears the filter', async () => {
    filters.tagIds = ['t1'];
    renderPanel();
    await openTagDropdown();
    fireEvent.click(screen.getByLabelText('receipts'));
    expect(onChange).toHaveBeenCalledWith('tagIds', null);
  });

  it('shows the active count on the Filters button', () => {
    filters.tagIds = ['t2'];
    renderPanel();
    // One active filter (the tag) → badge with 1.
    expect(screen.getByText('1')).toBeInTheDocument();
  });
});
