import { describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/react';

vi.mock('@/tauri/commands', () => ({
  getThumbnail: vi.fn().mockResolvedValue('data:image/png;base64,abc'),
}));

import { I18nProvider } from '@/lib/i18n';
import type { ImageRecord, VisualMatch } from '@/lib/db/types';
import { VisualResults } from './VisualResults';

function image(id: string, folder = 'Pictures'): ImageRecord {
  return {
    id,
    deviceId: 'dev',
    fileHash: `hash-${id}`,
    filePath: `/photos/${id}.png`,
    thumbnailPath: null,
    width: 100,
    height: 100,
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

const baseMatch = (id: string, similarity: number, exact = false): VisualMatch => ({
  imageId: id,
  similarity,
  exact,
  image: image(id),
});

function renderResults(props: Partial<React.ComponentProps<typeof VisualResults>> = {}) {
  return render(
    <I18nProvider locale="en">
      <VisualResults
        queryLabel="cat.png"
        matches={[]}
        loading={false}
        error={null}
        searched={0}
        unindexed={0}
        onSelect={() => undefined}
        onClear={() => undefined}
        onPickAnother={() => undefined}
        {...props}
      />
    </I18nProvider>,
  );
}

describe('VisualResults', () => {
  it('shows the exact match first with its badge', () => {
    renderResults({
      matches: [baseMatch('exact', 1, true), baseMatch('similar', 0.91)],
      searched: 2,
    });
    const cards = screen.getAllByTestId('visual-match-card');
    expect(cards).toHaveLength(2);
    expect(screen.getByText('Exact match')).toBeInTheDocument();
    expect(screen.getByText('91% similar')).toBeInTheDocument();
    expect(screen.getByText('Photos like cat.png')).toBeInTheDocument();
  });

  it('explains an empty result set', () => {
    renderResults({ searched: 12 });
    expect(
      screen.getByText('No look-alike photos yet. Index more images for visual search.'),
    ).toBeInTheDocument();
  });

  it('surfaces errors instead of results', () => {
    renderResults({ error: 'Add a Jina API key first.', matches: [] });
    expect(screen.getByRole('alert')).toHaveTextContent('Add a Jina API key first.');
  });

  it('warns about images that are not indexed yet', () => {
    renderResults({ matches: [baseMatch('a', 0.9)], searched: 1, unindexed: 7 });
    expect(screen.getByText('7 photos are not indexed for visual search yet.')).toBeInTheDocument();
  });

  it('offers a way back to the library', () => {
    renderResults();
    expect(screen.getByRole('button', { name: /Back to library/ })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Pick another image' })).toBeInTheDocument();
  });

  it('offers copying the matches into look-alike folders', () => {
    const onCopyFolders = vi.fn();
    renderResults({ matches: [baseMatch('a', 0.9)], onCopyFolders });

    fireEvent.click(screen.getByTestId('visual-copy-folders'));

    expect(onCopyFolders).toHaveBeenCalledTimes(1);
  });

  it('hides the folder action when it is not wired up', () => {
    renderResults({ matches: [baseMatch('a', 0.9)] });
    expect(screen.queryByTestId('visual-copy-folders')).not.toBeInTheDocument();
  });
});
