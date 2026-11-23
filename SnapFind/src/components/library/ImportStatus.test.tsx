//! Library import strip: live progress while a folder import runs, and a
//! counted summary when it ends. Importing is otherwise invisible, which made a
//! working import of already-indexed photos look like a dead button.

import { describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/react';

import { I18nProvider } from '@/lib/i18n';
import { ImportStatus } from './ImportStatus';

function renderStrip(props: Partial<React.ComponentProps<typeof ImportStatus>> = {}) {
  const onDismissReport = vi.fn();
  render(
    <I18nProvider locale="en">
      <ImportStatus progress={null} report={null} onDismissReport={onDismissReport} {...props} />
    </I18nProvider>,
  );
  return { onDismissReport };
}

describe('ImportStatus', () => {
  it('renders nothing when no import is running and none finished', () => {
    renderStrip();
    expect(screen.queryByTestId('import-progress')).not.toBeInTheDocument();
    expect(screen.queryByTestId('import-report')).not.toBeInTheDocument();
  });

  it('shows processed/total while the backend walks the folder', () => {
    renderStrip({
      progress: {
        phase: 'hashing',
        processed: 12,
        total: 40,
        currentFile: 'C:/Photos/shot.png',
      },
    });

    expect(screen.getByTestId('import-progress')).toHaveTextContent('Importing 12 of 40');
    expect(screen.getByTestId('import-progress')).toHaveTextContent('C:/Photos/shot.png');
    expect(screen.getByRole('progressbar')).toHaveAttribute('value', '12');
  });

  it('summarises added, duplicate and skipped counts', () => {
    renderStrip({ report: { added: 5, duplicates: 2, skipped: 1, errors: [] } });

    const strip = screen.getByTestId('import-report');
    expect(strip).toHaveTextContent('5 added');
    expect(strip).toHaveTextContent('2 already in the library');
    expect(strip).toHaveTextContent('1 skipped');
  });

  it('explains that an empty folder produced nothing', () => {
    renderStrip({ report: { added: 0, duplicates: 0, skipped: 0, errors: [] } });
    expect(screen.getByTestId('import-report')).toHaveTextContent(
      'No supported images were found in that folder.',
    );
  });

  it('lists unreadable files and lets the user dismiss the summary', () => {
    const { onDismissReport } = renderStrip({
      report: { added: 0, duplicates: 0, skipped: 2, errors: ['a.png: bad', 'b.png: bad'] },
    });

    expect(screen.getByTestId('import-report')).toHaveTextContent('2 files could not be read');
    fireEvent.click(screen.getByRole('button', { name: 'Hide import summary' }));
    expect(onDismissReport).toHaveBeenCalledTimes(1);
  });
});
