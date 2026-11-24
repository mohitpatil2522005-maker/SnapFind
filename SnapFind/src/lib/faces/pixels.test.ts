import { describe, expect, it } from 'vitest';

import { rgbToNchw, resizeToNchw } from './image';
import { cosineSimilarity } from './similarity';

/** 2×1 image: left pixel red, right pixel blue. */
function twoPixels() {
  return {
    width: 2,
    height: 1,
    data: new Uint8ClampedArray([255, 0, 0, 255, 0, 0, 255, 255]),
  };
}

describe('ONNX input blobs', () => {
  it('lays RGB out as NCHW', () => {
    const blob = rgbToNchw(new Float32Array([10, 20, 30, 40, 50, 60]), 2, 1);
    // Plane R = [10, 40], G = [20, 50], B = [30, 60].
    expect(Array.from(blob)).toEqual([10, 40, 20, 50, 30, 60]);
  });

  it('applies ArcFace normalisation: (x - 127.5) / 128', () => {
    const blob = rgbToNchw(new Float32Array([127.5, 255, 0]), 1, 1, {
      mean: 127.5,
      scale: 1 / 128,
    });
    expect(blob[0]).toBeCloseTo(0, 6);
    expect(blob[1]).toBeCloseTo((255 - 127.5) / 128, 6);
    expect(blob[2]).toBeCloseTo(-127.5 / 128, 6);
  });

  it('leaves raw pixel values at 0..255', () => {
    const blob = resizeToNchw(twoPixels(), 2, 1);
    // Planes of two pixels each: R, G, B.
    expect(Array.from(blob)).toEqual([255, 0, 0, 0, 0, 255]);
  });

  it('downsamples with bilinear weights, not nearest neighbour', () => {
    const blob = resizeToNchw(twoPixels(), 1, 1);
    // Sample point is the image centre (0.5, 0) → half red, half blue.
    expect(blob[0]).toBeCloseTo(127.5, 0);
    expect(blob[2]).toBeCloseTo(127.5, 0);
  });

  it('produces the blob size both models expect', () => {
    const big = {
      width: 8,
      height: 8,
      data: new Uint8ClampedArray(8 * 8 * 4).fill(200),
    };
    expect(resizeToNchw(big, 640, 640)).toHaveLength(640 * 640 * 3);
    expect(resizeToNchw(big, 112, 112)).toHaveLength(112 * 112 * 3);
  });
});

describe('cosine similarity', () => {
  it('is 1 for identical descriptors and 0 for orthogonal ones', () => {
    expect(cosineSimilarity([1, 0, 0], [1, 0, 0])).toBeCloseTo(1, 6);
    expect(cosineSimilarity([1, 0, 0], [0, 1, 0])).toBeCloseTo(0, 6);
  });

  it('treats an empty descriptor as unrelated', () => {
    expect(cosineSimilarity([0, 0], [1, 1])).toBe(0);
  });
});
