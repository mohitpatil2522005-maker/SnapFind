//! Pixel plumbing for face search: data URL → RGBA, RGBA → ONNX input blobs.
//!
//! Everything runs in the webview (the photo is already there as a data URL), so
//! no pixels cross the IPC boundary twice.

import { sampleBilinear, type RgbaImage } from './align';

/** Decode an image (data URL or blob URL) into raw RGBA pixels. */
export async function loadImageData(url: string): Promise<RgbaImage> {
  const response = await fetch(url);
  if (!response.ok) throw new Error(`cannot read the photo (${response.status})`);
  const blob = await response.blob();
  const bitmap = await createImageBitmap(blob);
  try {
    const canvas = document.createElement('canvas');
    canvas.width = bitmap.width;
    canvas.height = bitmap.height;
    const context = canvas.getContext('2d', { willReadFrequently: true });
    if (!context) throw new Error('the canvas 2D context is not available');
    context.drawImage(bitmap, 0, 0);
    const pixels = context.getImageData(0, 0, canvas.width, canvas.height);
    return { data: pixels.data, width: canvas.width, height: canvas.height };
  } finally {
    bitmap.close();
  }
}

export interface BlobOptions {
  /** Value subtracted before scaling (SFace uses 127.5). */
  mean?: number;
  /** Multiplier after the mean (SFace uses 1/128, YuNet 1). */
  scale?: number;
}

/**
 * Interleaved RGB floats → NCHW `float32` blob, the layout both models expect.
 * Channel order stays RGB: OpenCV's models are fed with `swapRB = true`.
 */
export function rgbToNchw(
  rgb: Float32Array,
  width: number,
  height: number,
  options: BlobOptions = {},
): Float32Array {
  const mean = options.mean ?? 0;
  const scale = options.scale ?? 1;
  const plane = width * height;
  const out = new Float32Array(plane * 3);
  for (let i = 0; i < plane; i += 1) {
    out[i] = (rgb[i * 3] - mean) * scale;
    out[plane + i] = (rgb[i * 3 + 1] - mean) * scale;
    out[plane * 2 + i] = (rgb[i * 3 + 2] - mean) * scale;
  }
  return out;
}

/** Bilinear resize of an RGBA image straight into an NCHW blob. */
export function resizeToNchw(
  image: RgbaImage,
  width: number,
  height: number,
  options: BlobOptions = {},
): Float32Array {
  const mean = options.mean ?? 0;
  const scale = options.scale ?? 1;
  const plane = width * height;
  const out = new Float32Array(plane * 3);
  const stepX = image.width / width;
  const stepY = image.height / height;
  for (let y = 0; y < height; y += 1) {
    // Sample at pixel centres so the resize does not drift half a pixel.
    const sourceY = (y + 0.5) * stepY - 0.5;
    for (let x = 0; x < width; x += 1) {
      const sourceX = (x + 0.5) * stepX - 0.5;
      const [r, g, b] = sampleBilinear(image, sourceX, sourceY);
      const index = y * width + x;
      out[index] = (r - mean) * scale;
      out[plane + index] = (g - mean) * scale;
      out[plane * 2 + index] = (b - mean) * scale;
    }
  }
  return out;
}
