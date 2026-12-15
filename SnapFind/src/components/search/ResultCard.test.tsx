import { describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import type { SearchResult } from '@/lib/db/types';

vi.mock('@/tauri/commands', () => ({
  getThumbnail: vi.fn().mockResolvedValue(null),
}));

import type { ReactNode } from 'react';

import { I18nProvider } from '@/lib/i18n';
import { ResultCard } from './ResultCard';

function renderCard(ui: ReactNode) {
  return render(<I18nProvider locale="en">{ui}</I18nProvider>);
}

const result: SearchResult = {
  imageId: 'img-1',
  filePath: '/photos/wifi.png',
  thumbnailPath: null,
  folder: 'Screenshots',
  source: 'screenshot',
  createdAt: Date.now() - 2 * 24 * 60 * 60 * 1000,
  engine: 'windows_ocr',
  confidence: 0.95,
  score: 120,
  snippet: 'the <mark>wifi</mark> password is hunter2',
  fullText: 'the wifi password is hunter2',
};

describe('ResultCard', () => {
  it('renders snippet with highlights and badges', () => {
    renderCard(<ResultCard result={result} />);
    expect(screen.getByRole('button', { name: /open image/i })).toBeInTheDocument();
    expect(screen.getByText('wifi').tagName).toBe('MARK');
    expect(screen.getByText('Screenshots')).toBeInTheDocument();
    expect(screen.getByText('95%')).toBeInTheDocument();
  });

  it('copies the unhighlighted text on button click', async () => {
    const writeText = vi.fn().mockResolvedValue(undefined);
    Object.defineProperty(navigator, 'clipboard', {
      value: { writeText },
      configurable: true,
    });
    renderCard(<ResultCard result={result} />);
    fireEvent.click(screen.getByRole('button', { name: /copy text/i }));
    await waitFor(() => expect(writeText).toHaveBeenCalledWith('the wifi password is hunter2'));
  });

  it('invokes onSelect when the card is clicked', () => {
    const onSelect = vi.fn();
    renderCard(<ResultCard result={result} onSelect={onSelect} />);
    fireEvent.click(screen.getByRole('button', { name: /open image/i }));
    expect(onSelect).toHaveBeenCalledWith(result);
  });
});
