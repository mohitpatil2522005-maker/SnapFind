//! CLIP image preprocessing: center-crop to square, resize to 224×224,
//! normalize with the CLIP mean/std — the exact input geometry OpenAI's
//! CLIP preprocessing uses.

import { sampleBilinear, type RgbaImage } from '@/lib/faces/align';

export const CLIP_IMAGE_SIZE = 224;
export const CLIP_MEAN: readonly [number, number, number] = [
  0.48145466, 0.4578275, 0.40821073,
];
export const CLIP_STD: readonly [number, number, number] = [
  0.26862954, 0.26130258, 0.2240575,
];

/**
 * RGBA pixels → planar NCHW float32 tensor (`[3, size, size]`) sampled
 * bilinearly from the center-cropped square, CLIP-normalized.
 */
export function clipTensorFromImage(
  image: RgbaImage,
  size: number = CLIP_IMAGE_SIZE,
): Float32Array {
  const side = Math.min(image.width, image.height);
  const offsetX = (image.width - side) / 2;
  const offsetY = (image.height - side) / 2;
  const step = side / size;
  const plane = size * size;
  const out = new Float32Array(plane * 3);
  for (let y = 0; y < size; y += 1) {
    const sourceY = offsetY + (y + 0.5) * step - 0.5;
    for (let x = 0; x < size; x += 1) {
      const sourceX = offsetX + (x + 0.5) * step - 0.5;
      const [r, g, b] = sampleBilinear(image, sourceX, sourceY);
      const index = y * size + x;
      out[index] = (r / 255 - CLIP_MEAN[0]) / CLIP_STD[0];
      out[plane + index] = (g / 255 - CLIP_MEAN[1]) / CLIP_STD[1];
      out[plane * 2 + index] = (b / 255 - CLIP_MEAN[2]) / CLIP_STD[2];
    }
  }
  return out;
}
