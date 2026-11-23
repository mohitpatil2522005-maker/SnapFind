import { describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/react';

vi.mock('@/tauri/commands', () => ({
  getThumbnail: vi.fn().mockResolvedValue('data:image/png;base64,abc'),
}));

import { I18nProvider } from '@/lib/i18n';
import type { ImageRecord } from '@/lib/db/types';
import { ImageGrid } from './ImageGrid';

function image(id: string, folder = 'Pictures'): ImageRecord {
  return {
    id,
    deviceId: 'dev',
    fileHash: `hash-${id}`,
    filePath: `/photos/${id}.png`,
    thumbnailPath: null,
    width: 10,
    height: 10,
    mimeType: 'image/png',
    fileSize: 1,
    createdAt: Date.UTC(2026, 0, 1),
    modifiedAt: Date.UTC(2026, 0, 1),
    importedAt: Date.UTC(2026, 0, 1),
    source: 'import',
    folder,
    metadata: null,
    isDeleted: false,
    deletedAt: null,
  };
}

function renderGrid(props: Partial<React.ComponentProps<typeof ImageGrid>> = {}) {
  return render(
    <I18nProvider locale="en">
      <ImageGrid
        images={[image('a'), image('b')]}
        loading={false}
        onOpen={() => undefined}
        {...props}
      />
    </I18nProvider>,
  );
}

describe('ImageGrid', () => {
  it('shows selection checkboxes only when selection is wired up', () => {
    const { rerender } = renderGrid();
    expect(screen.queryByRole('checkbox')).not.toBeInTheDocument();

    rerender(
      <I18nProvider locale="en">
        <ImageGrid
          images={[image('a')]}
          loading={false}
          onOpen={() => undefined}
          selectedIds={new Set<string>()}
          onToggleSelect={() => undefined}
        />
      </I18nProvider>,
    );
    expect(screen.getByRole('checkbox', { name: 'Select a.png' })).toBeInTheDocument();
  });

  it('toggles a photo from its checkbox', () => {
    const onToggleSelect = vi.fn();
    renderGrid({ selectedIds: new Set(['b']), onToggleSelect });

    expect(screen.getByRole('checkbox', { name: 'Select b.png' })).toBeChecked();
    fireEvent.click(screen.getByRole('checkbox', { name: 'Select a.png' }));
    expect(onToggleSelect).toHaveBeenCalledWith('a');
  });

  it('opens the original when the card is clicked', () => {
    const onOpen = vi.fn();
    renderGrid({ onOpen });
    // The card's accessible name comes from its caption (folder + date).
    fireEvent.click(screen.getAllByRole('button', { name: /Pictures/ })[0]);
    expect(onOpen).toHaveBeenCalledWith(expect.objectContaining({ id: 'a' }));
  });

  it('pages through the library with "Load more"', () => {
    const onLoadMore = vi.fn();
    renderGrid({ hasMore: true, loadingMore: false, onLoadMore });

    fireEvent.click(screen.getByRole('button', { name: 'Load more' }));
    expect(onLoadMore).toHaveBeenCalledTimes(1);
  });

  it('hides "Load more" when the last page is loaded', () => {
    renderGrid({ hasMore: false, onLoadMore: () => undefined });
    expect(screen.queryByRole('button', { name: 'Load more' })).not.toBeInTheDocument();
  });
});
