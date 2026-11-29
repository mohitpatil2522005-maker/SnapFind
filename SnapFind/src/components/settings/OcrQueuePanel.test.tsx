//! The OCR queue panel shows real failure strings, not just a count.

import { describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/react';

import type { OcrFailure, QueueStatus } from '@/lib/db/types';
import { OcrQueuePanel } from './OcrQueuePanel';

const queue: QueueStatus = {
  pending: 0,
  processing: 0,
  done: 2,
  failed: 3,
  isRunning: false,
  isPaused: false,
};

const failures: OcrFailure[] = [
  {
    imageId: 'img-1',
    filePath: '/data/imports/Camera/photo.jpg',
    error: 'Failed to load image',
  },
];

describe('OcrQueuePanel', () => {
  it('shows the engine error for failed jobs', () => {
    render(
      <OcrQueuePanel
        progress={null}
        queue={queue}
        failures={failures}
        onStart={vi.fn()}
        onPause={vi.fn()}
        onResume={vi.fn()}
        onRetryFailed={vi.fn()}
        onCopyDiagnostics={vi.fn()}
      />,
    );
    expect(screen.getByTestId('ocr-failure').textContent).toContain('Failed to load image');
  });

  it('offers Copy diagnostics when failures exist', () => {
    const onCopyDiagnostics = vi.fn();
    render(
      <OcrQueuePanel
        progress={null}
        queue={queue}
        failures={failures}
        onStart={vi.fn()}
        onPause={vi.fn()}
        onResume={vi.fn()}
        onRetryFailed={vi.fn()}
        onCopyDiagnostics={onCopyDiagnostics}
      />,
    );
    fireEvent.click(screen.getByRole('button', { name: 'Copy diagnostics' }));
    expect(onCopyDiagnostics).toHaveBeenCalledOnce();
  });
});
