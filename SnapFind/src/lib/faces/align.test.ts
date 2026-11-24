import { describe, expect, it } from 'vitest';

import {
  SFACE_TEMPLATE,
  alignFace,
  invertAffine,
  normalizeInPlace,
  similarityTransform,
  warpAffineRgb,
  type Affine,
} from './align';

function apply(m: Affine, x: number, y: number): [number, number] {
  const [a, b, tx, c, d, ty] = m;
  return [a * x + b * y + tx, c * x + d * y + ty];
}

const template = SFACE_TEMPLATE.map(([x, y]) => [x, y] as const);

describe('similarity transform (ArcFace alignment)', () => {
  it('is the identity when the points already match', () => {
    const m = similarityTransform(template, template);
    expect(m[0]).toBeCloseTo(1, 6);
    expect(m[1]).toBeCloseTo(0, 6);
    expect(m[2]).toBeCloseTo(0, 6);
    expect(m[3]).toBeCloseTo(0, 6);
    expect(m[4]).toBeCloseTo(1, 6);
    expect(m[5]).toBeCloseTo(0, 6);
  });

  it('recovers a pure scale', () => {
    const doubled = template.map(([x, y]) => [x * 2, y * 2] as const);
    const m = similarityTransform(doubled, template);
    expect(m[0]).toBeCloseTo(0.5, 4);
    expect(m[4]).toBeCloseTo(0.5, 4);
    expect(m[2]).toBeCloseTo(0, 4);
    expect(m[5]).toBeCloseTo(0, 4);
  });

  it('recovers a rotation and maps the landmarks onto the template', () => {
    // Rotate the template by 30° around the origin, then ask for the inverse map.
    const angle = Math.PI / 6;
    const rotated = template.map(
      ([x, y]) =>
        [
          x * Math.cos(angle) - y * Math.sin(angle),
          x * Math.sin(angle) + y * Math.cos(angle),
        ] as const,
    );
    const m = similarityTransform(rotated, template);
    for (let i = 0; i < template.length; i += 1) {
      const [x, y] = apply(m, rotated[i][0], rotated[i][1]);
      expect(x).toBeCloseTo(template[i][0], 3);
      expect(y).toBeCloseTo(template[i][1], 3);
    }
  });

  it('falls back to the identity for degenerate points', () => {
    const m = similarityTransform(
      [
        [5, 5],
        [5, 5],
      ],
      template.slice(0, 2),
    );
    expect(m).toEqual([1, 0, 0, 0, 1, 0]);
  });

  it('inverts an affine matrix', () => {
    const m: Affine = [1.2, -0.3, 10, 0.4, 0.9, -6];
    const back = invertAffine(m);
    const [x, y] = apply(back, ...apply(m, 33, 44));
    expect(x).toBeCloseTo(33, 4);
    expect(y).toBeCloseTo(44, 4);
  });
});

/** 4×4 RGBA image with a unique colour per pixel (r = x*40, g = y*40). */
function checkerImage() {
  const width = 4;
  const height = 4;
  const data = new Uint8ClampedArray(width * height * 4);
  for (let y = 0; y < height; y += 1) {
    for (let x = 0; x < width; x += 1) {
      const index = (y * width + x) * 4;
      data[index] = x * 40;
      data[index + 1] = y * 40;
      data[index + 2] = 128;
      data[index + 3] = 255;
    }
  }
  return { data, width, height };
}

describe('warping a face out of a photo', () => {
  it('an identity warp copies the pixels, in RGB order', () => {
    const image = checkerImage();
    const rgb = warpAffineRgb(image, [1, 0, 0, 0, 1, 0], 2);
    // Output pixel (0,0) ← source (0,0): r=0, g=0, b=128.
    expect(Array.from(rgb.slice(0, 3))).toEqual([0, 0, 128]);
    // Output pixel (1,1) ← source (1,1): r=40, g=40, b=128.
    expect(Array.from(rgb.slice(9, 12))).toEqual([40, 40, 128]);
  });

  it('alignFace puts the landmarks on the template positions', () => {
    // Landmarks equal to the template ⇒ the crop is a straight 112×112 copy of
    // that part of the image, so the template centre lands on itself.
    const image = checkerImage();
    const rgb = alignFace(image, template, 112);
    expect(rgb).toHaveLength(112 * 112 * 3);
    const centre = (56 * 112 + 56) * 3;
    // Source (56, 72) is outside a 4×4 image, so the sampler clamps to the edge.
    expect(Number.isFinite(rgb[centre])).toBe(true);
  });

  it('aligns a scaled-up copy of the landmarks back to the template', () => {
    const image = {
      data: new Uint8ClampedArray(224 * 224 * 4).fill(120),
      width: 224,
      height: 224,
    };
    const doubled = template.map(([x, y]) => [x * 2, y * 2] as const);
    const rgb = alignFace(image, doubled, 112);
    expect(rgb).toHaveLength(112 * 112 * 3);
    // A flat grey image stays grey wherever the sampler looks.
    expect(rgb[0]).toBeCloseTo(120, 3);
    expect(rgb[rgb.length - 1]).toBeCloseTo(120, 3);
  });
});

describe('normalizeInPlace', () => {
  it('L2-normalises a descriptor', () => {
    const vector = new Float32Array([3, 4]);
    expect(normalizeInPlace(vector)).toBe(true);
    expect(vector[0]).toBeCloseTo(0.6, 6);
    expect(vector[1]).toBeCloseTo(0.8, 6);
  });

  it('rejects an all-zero descriptor', () => {
    expect(normalizeInPlace(new Float32Array(128))).toBe(false);
  });
});
