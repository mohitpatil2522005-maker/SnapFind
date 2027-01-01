import React from 'react';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { describe, it, vi, expect, beforeEach } from 'vitest';

const uploadGalleryPhotos = vi.fn();

vi.mock('@/tauri/share', () => ({
  uploadGalleryPhotos: (...args: unknown[]) => uploadGalleryPhotos(...args),
}));

vi.mock('@/tauri/events', () => ({
  GALLERY_UPLOAD_PROGRESS_EVENT: 'gallery-upload-progress',
  listenGalleryUploadProgress: async () => () => {},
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
    uploadGalleryPhotos.mockResolvedValue({ uploaded: 2, photos: [], failed: [] });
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

  it('waits for explicit confirmation, supports removing files, and passes GPS strip & chapter options', async () => {
    uploadGalleryPhotos.mockResolvedValue({
      uploaded: 1,
      photos: [
        {
          storage_path: 'g1/b.jpg',
          thumb_path: 'g1/thumb/b.jpg',
          filename: 'b.jpg',
          width: 100,
          height: 100,
          size_bytes: 1024,
          mime: 'image/jpeg',
        },
      ],
      failed: [],
    });

    renderUpload(
      <GalleryUpload
        galleryId="g1"
        accessToken="tok"
        shareUrl="https://demo.supabase.co/functions/v1/gallery?slug=g1"
        paths={['/a.jpg', '/b.jpg']}
        requireConfirmation
      />,
    );

    // Must NOT auto-upload before confirmation.
    expect(uploadGalleryPhotos).not.toHaveBeenCalled();
    expect(screen.getByText('Review selected photos (2)')).toBeInTheDocument();

    // Remove /a.jpg from queue.
    fireEvent.click(screen.getByRole('button', { name: 'Remove: a.jpg' }));
    expect(screen.getByText('Review selected photos (1)')).toBeInTheDocument();

    // Add chapter name and confirm upload.
    fireEvent.change(screen.getByLabelText(/Chapter name/i), {
      target: { value: 'Reception' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Upload 1 photos' }));

    await waitFor(() =>
      expect(uploadGalleryPhotos).toHaveBeenCalledWith('g1', 'tok', ['/b.jpg'], {
        stripGps: true,
        chapterName: 'Reception',
      }),
    );
    await waitFor(() => expect(screen.getByText('1 photo ready to upload')).toBeInTheDocument());
  });

  it('shows failed uploads and retries only the failed paths', async () => {
    uploadGalleryPhotos
      .mockResolvedValueOnce({
        uploaded: 1,
        photos: [],
        failed: [{ path: '/bad.raw', reason: 'timeout' }],
      })
      .mockResolvedValueOnce({
        uploaded: 1,
        photos: [],
        failed: [],
      });

    renderUpload(
      <GalleryUpload galleryId="g1" accessToken="tok" paths={['/ok.jpg', '/bad.raw']} />,
    );

    await waitFor(() => expect(screen.getByText(/bad\.raw/)).toBeInTheDocument());
    fireEvent.click(screen.getByRole('button', { name: 'Retry failed uploads' }));

    await waitFor(() => expect(uploadGalleryPhotos).toHaveBeenCalledTimes(2));
    expect(uploadGalleryPhotos).toHaveBeenLastCalledWith('g1', 'tok', ['/bad.raw']);
  });
});
