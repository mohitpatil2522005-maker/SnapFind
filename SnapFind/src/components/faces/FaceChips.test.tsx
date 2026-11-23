import { beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';

const getImageFaces = vi.fn();

vi.mock('@/tauri/commands', () => ({
  getImageFaces: (...args: unknown[]) => getImageFaces(...args),
  getImageDataUrl: vi.fn().mockResolvedValue('data:image/jpeg;base64,AAAA'),
}));

import { I18nProvider } from '@/lib/i18n';
import type { FaceBox } from '@/lib/db/types';
import { FaceChips } from './FaceChips';
import { faceCropStyle } from './FaceThumb';

const face: FaceBox = {
  id: 'f1',
  imageId: 'img1',
  x: 0.25,
  y: 0.2,
  w: 0.2,
  h: 0.2,
  detScore: 0.91,
};

function renderChips(enabled = true) {
  const onSearchFace = vi.fn();
  render(
    <I18nProvider locale="en">
      <FaceChips
        imageId="img1"
        imageUrl="data:image/jpeg;base64,AAAA"
        enabled={enabled}
        onSearchFace={onSearchFace}
      />
    </I18nProvider>,
  );
  return { onSearchFace };
}

describe('faces in one photo', () => {
  beforeEach(() => {
    getImageFaces.mockReset();
    getImageFaces.mockResolvedValue([face]);
  });

  it('shows one chip per face and searches that face', async () => {
    const { onSearchFace } = renderChips();

    const chip = await screen.findByTestId('face-chip');
    expect(screen.getByText('Faces in this photo (1)')).toBeInTheDocument();

    fireEvent.click(chip);
    expect(onSearchFace).toHaveBeenCalledWith('f1');
  });

  it('renders nothing while face search is off', async () => {
    renderChips(false);
    await waitFor(() => expect(getImageFaces).not.toHaveBeenCalled());
    expect(screen.queryByTestId('face-chips')).not.toBeInTheDocument();
  });

  it('renders nothing when the photo has no faces', async () => {
    getImageFaces.mockResolvedValue([]);
    renderChips();
    await waitFor(() => expect(getImageFaces).toHaveBeenCalled());
    expect(screen.queryByTestId('face-chips')).not.toBeInTheDocument();
  });
});

describe('face crop preview', () => {
  it('zooms into the face box with the photo as background', () => {
    const style = faceCropStyle('data:image/png;base64,AA', {
      ...face,
      x: 0.4,
      y: 0.4,
      w: 0.2,
      h: 0.2,
    });
    // windowW = 0.2 * 1.7 = 0.34 → background 100/0.34 %
    expect(style.backgroundSize).toBe(`${100 / 0.34}% ${100 / 0.34}%`);
    expect(style.backgroundImage).toContain('data:image/png');
    // A centred face sits at 50%.
    expect(style.backgroundPosition).toBe('50% 50%');
  });

  it('clamps the window to the top-left corner for an edge face', () => {
    const style = faceCropStyle('data:image/png;base64,AA', {
      ...face,
      x: 0,
      y: 0,
      w: 0.2,
      h: 0.2,
    });
    expect(style.backgroundPosition).toBe('0% 0%');
  });

  it('shows the whole photo when the box covers everything', () => {
    const style = faceCropStyle('data:image/png;base64,AA', {
      ...face,
      x: 0,
      y: 0,
      w: 1,
      h: 1,
    });
    expect(style.backgroundSize).toBe('100% 100%');
    expect(style.backgroundPosition).toBe('50% 50%');
  });

  it('has no background while the photo is loading', () => {
    expect(faceCropStyle(null, face)).toEqual({});
  });
});
