import { describe, expect, it } from 'vitest';

import { CLIP_MEAN, CLIP_STD, clipTensorFromImage } from './preprocess';
import type { RgbaImage } from '@/lib/faces/align';

function solidImage(width: number, height: number, [r, g, b]: [number, number, number]): RgbaImage {
  const data = new Uint8ClampedArray(width * height * 4);
  for (let i = 0; i < width * height; i += 1) {
    data[i * 4] = r;
    data[i * 4 + 1] = g;
    data[i * 4 + 2] = b;
    data[i * 4 + 3] = 255;
  }
  return { data, width, height };
}

describe('clipTensorFromImage', () => {
  it('normalizes a constant image to the CLIP mean/std per channel', () => {
    const out = clipTensorFromImage(solidImage(10, 6, [200, 100, 50]), 4);
    expect(out).toHaveLength(3 * 4 * 4);
    const expected = [200, 100, 50].map(
      (value, channel) => (value / 255 - CLIP_MEAN[channel]) / CLIP_STD[channel],
    );
    for (let channel = 0; channel < 3; channel += 1) {
      for (let i = 0; i < 16; i += 1) {
        expect(out[channel * 16 + i]).toBeCloseTo(expected[channel], 5);
      }
    }
  });

  it('center-crops wide images before resizing (edges from the crop win)', () => {
    // 4x2 image: left half black, right half white. Center crop is the
    // middle 2x2 (one black column, one white column) → resized 2x2 keeps
    // a dark left column and bright right column in the R plane.
    const image: RgbaImage = {
      width: 4,
      height: 2,
      data: new Uint8ClampedArray([
        0, 0, 0, 255, 0, 0, 0, 255, 255, 255, 255, 255, 255, 255, 255, 255,
        0, 0, 0, 255, 0, 0, 0, 255, 255, 255, 255, 255, 255, 255, 255, 255,
      ]),
    };
    const out = clipTensorFromImage(image, 2);
    const black = (0 / 255 - CLIP_MEAN[0]) / CLIP_STD[0];
    const white = (255 / 255 - CLIP_MEAN[0]) / CLIP_STD[0];
    // row-major R plane: [blended, blended; blended, blended] — left edge
    // near black, right edge near white (bilinear centers sit at the seam).
    expect(out[0]).toBeLessThan(out[1]);
    expect(out[1]).toBeGreaterThan(black);
    expect(out[0]).toBeLessThan(white);
  });
});
