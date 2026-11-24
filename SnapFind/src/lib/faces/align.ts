//! Face alignment for ArcFace (pure maths, no canvas, no ONNX).
//!
//! ArcFace expects a 112×112 crop whose eyes, nose and mouth corners sit at fixed
//! positions. `cv2.FaceRecognizerSF.alignCrop` estimates a *similarity* transform
//! (rotation + uniform scale + translation, no shear) between the five detected
//! landmarks and the ArcFace reference points, then warps. `similarityTransform`
//! below is the Umeyama estimator cv2 uses for that.

/** ArcFace reference landmarks for a 112×112 aligned crop. */
export const SFACE_TEMPLATE: ReadonlyArray<readonly [number, number]> = [
  [38.2946, 51.6963],
  [73.5318, 51.5014],
  [56.0252, 71.7366],
  [41.5493, 92.3655],
  [70.7299, 92.2041],
];

/** Row-major 2×3 affine matrix: [a, b, tx, c, d, ty]. */
export type Affine = [number, number, number, number, number, number];

/**
 * Least-squares similarity transform mapping `src` onto `dst` (Umeyama 1991).
 *
 * Both arrays must have the same length (≥ 2). Returns the identity when the
 * points are degenerate (all in one spot) so callers never divide by zero.
 */
export function similarityTransform(
  src: ReadonlyArray<readonly [number, number]>,
  dst: ReadonlyArray<readonly [number, number]>,
): Affine {
  const count = Math.min(src.length, dst.length);
  if (count < 2) return [1, 0, 0, 0, 1, 0];

  let srcMeanX = 0;
  let srcMeanY = 0;
  let dstMeanX = 0;
  let dstMeanY = 0;
  for (let i = 0; i < count; i += 1) {
    srcMeanX += src[i][0];
    srcMeanY += src[i][1];
    dstMeanX += dst[i][0];
    dstMeanY += dst[i][1];
  }
  srcMeanX /= count;
  srcMeanY /= count;
  dstMeanX /= count;
  dstMeanY /= count;

  // Rotation from the 2×2 cross-covariance: θ = atan2(B, A) with
  // A = Σ d·s and B = Σ (dy·sx − dx·sy).
  let srcVar = 0;
  let a = 0;
  let b = 0;
  for (let i = 0; i < count; i += 1) {
    const sx = src[i][0] - srcMeanX;
    const sy = src[i][1] - srcMeanY;
    const dx = dst[i][0] - dstMeanX;
    const dy = dst[i][1] - dstMeanY;
    srcVar += sx * sx + sy * sy;
    a += dx * sx + dy * sy;
    b += dy * sx - dx * sy;
  }
  if (srcVar <= 1e-9) return [1, 0, 0, 0, 1, 0];

  const norm = Math.hypot(a, b);
  if (!Number.isFinite(norm) || norm < 1e-12) return [1, 0, 0, 0, 1, 0];
  const scale = norm / srcVar;
  const cos = a / norm;
  const sin = b / norm;
  if (!Number.isFinite(scale) || scale <= 0) return [1, 0, 0, 0, 1, 0];

  const r00 = cos * scale;
  const r01 = -sin * scale;
  const r10 = sin * scale;
  const r11 = cos * scale;
  return [
    r00,
    r01,
    dstMeanX - (r00 * srcMeanX + r01 * srcMeanY),
    r10,
    r11,
    dstMeanY - (r10 * srcMeanX + r11 * srcMeanY),
  ];
}

/** Inverse of a 2×3 affine matrix. */
export function invertAffine(m: Affine): Affine {
  const [a, b, tx, c, d, ty] = m;
  const det = a * d - b * c;
  if (!Number.isFinite(det) || Math.abs(det) < 1e-12) return [1, 0, 0, 0, 1, 0];
  const ia = d / det;
  const ib = -b / det;
  const ic = -c / det;
  const id = a / det;
  return [ia, ib, -(ia * tx + ib * ty), ic, id, -(ic * tx + id * ty)];
}

/** RGBA pixels of a loaded image (canvas `ImageData`, channel order R,G,B,A). */
export interface RgbaImage {
  data: Uint8ClampedArray | Uint8Array;
  width: number;
  height: number;
}

/**
 * Warp an RGBA image into a `size × size` square using an affine matrix that
 * maps *output* pixels to *source* pixels (bilinear, edge-clamped).
 *
 * Output is interleaved RGB floats — the exact shape ArcFace's `[1,3,H,W]` input
 * needs after the caller applies `(x - mean) / 128`.
 */
export function warpAffineRgb(image: RgbaImage, inverse: Affine, size: number): Float32Array {
  const out = new Float32Array(size * size * 3);
  const [a, b, tx, c, d, ty] = inverse;
  for (let y = 0; y < size; y += 1) {
    for (let x = 0; x < size; x += 1) {
      const sx = a * x + b * y + tx;
      const sy = c * x + d * y + ty;
      const offset = (y * size + x) * 3;
      const [r, g, bl] = sampleBilinear(image, sx, sy);
      out[offset] = r;
      out[offset + 1] = g;
      out[offset + 2] = bl;
    }
  }
  return out;
}

export function sampleBilinear(image: RgbaImage, x: number, y: number): [number, number, number] {
  const clampedX = Math.min(image.width - 1, Math.max(0, x));
  const clampedY = Math.min(image.height - 1, Math.max(0, y));
  const x0 = Math.floor(clampedX);
  const y0 = Math.floor(clampedY);
  const x1 = Math.min(image.width - 1, x0 + 1);
  const y1 = Math.min(image.height - 1, y0 + 1);
  const fx = clampedX - x0;
  const fy = clampedY - y0;
  const at = (column: number, row: number, channel: number) =>
    image.data[(row * image.width + column) * 4 + channel] ?? 0;

  const mix = (channel: number) => {
    const top = at(x0, y0, channel) * (1 - fx) + at(x1, y0, channel) * fx;
    const bottom = at(x0, y1, channel) * (1 - fx) + at(x1, y1, channel) * fx;
    return top * (1 - fy) + bottom * fy;
  };
  return [mix(0), mix(1), mix(2)];
}

/**
 * The aligned 112×112 crop for one face, as interleaved RGB floats.
 * `landmarks` are pixel coordinates in `image`.
 */
export function alignFace(
  image: RgbaImage,
  landmarks: ReadonlyArray<readonly [number, number]>,
  size = 112,
): Float32Array {
  const forward = similarityTransform(
    landmarks,
    SFACE_TEMPLATE.map(([x, y]) => [x, y] as const),
  );
  // `warpAffineRgb` samples the source once per output pixel, so it needs the
  // inverse of the landmark → template transform.
  return warpAffineRgb(image, invertAffine(forward), size);
}

/** L2-normalise in place; returns false for a degenerate (all-zero) vector. */
export function normalizeInPlace(vector: Float32Array): boolean {
  let sum = 0;
  for (const value of vector) sum += value * value;
  const length = Math.sqrt(sum);
  if (!Number.isFinite(length) || length < 1e-9) return false;
  for (let i = 0; i < vector.length; i += 1) vector[i] /= length;
  return true;
}
