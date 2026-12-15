import React from 'react';
import { render, screen, waitFor } from '@testing-library/react';
import { describe, it, vi, expect, beforeEach } from 'vitest';

const uploadGalleryPhotos = vi.fn();

vi.mock('@/tauri/share', () => ({
  uploadGalleryPhotos: (...args: unknown[]) => uploadGalleryPhotos(...args),
}));

vi.mock('@/lib/supabase', () => ({
  getSupabase: async () => ({
    from: () => ({ insert: async () => ({ error: null }) }),
  }),
}));

import { I18nProvider } from '@/lib/i18n';
import { GalleryUpload } from './GalleryUpload';

function renderUpload(ui: React.ReactNode) {
  return render(<I18nProvider locale="en">{ui}</I18nProvider>);
}

describe('GalleryUpload', () => {
  beforeEach(() => {
    uploadGalleryPhotos.mockReset();
    uploadGalleryPhotos.mockResolvedValue({ photos: [], failed: [] });
  });

  // Regression: the auto-upload effect listed `busy` as a dependency, so
  // finishing an upload (busy true -> false) re-ran the effect and uploaded
  // the same files again, indefinitely. Assert exactly one call after the
  // upload settles.
  it('uploads a pre-selected path list exactly once', async () => {
    renderUpload(<GalleryUpload galleryId="g1" accessToken="tok" paths={['/a.jpg', '/b.jpg']} />);

    await waitFor(() => expect(uploadGalleryPhotos).toHaveBeenCalledTimes(1));
    expect(uploadGalleryPhotos).toHaveBeenCalledWith('g1', 'tok', ['/a.jpg', '/b.jpg']);

    // Let any queued effect flush; a re-fire would push the count above 1.
    await new Promise((resolve) => setTimeout(resolve, 50));
    expect(uploadGalleryPhotos).toHaveBeenCalledTimes(1);
  });

  it('does not upload when no paths are pre-selected', async () => {
    renderUpload(<GalleryUpload galleryId="g1" accessToken="tok" />);
    await new Promise((resolve) => setTimeout(resolve, 50));
    expect(uploadGalleryPhotos).not.toHaveBeenCalled();
    expect(screen.getByText('Upload photos')).toBeInTheDocument();
  });
});
