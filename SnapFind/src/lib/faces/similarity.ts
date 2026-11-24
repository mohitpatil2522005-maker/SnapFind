//! Cosine similarity of two face descriptors.
//!
//! ArcFace descriptor vectors are L2-normalised, so the dot product *is* the
//! cosine. Same-person pairs sit around 0.4–0.9; unrelated pairs below ~0.3.
//! Kept in its own module so it can be tested without loading ONNX Runtime.

export function cosineSimilarity(a: ReadonlyArray<number>, b: ReadonlyArray<number>): number {
  const length = Math.min(a.length, b.length);
  let dot = 0;
  let normA = 0;
  let normB = 0;
  for (let i = 0; i < length; i += 1) {
    dot += a[i] * b[i];
    normA += a[i] * a[i];
    normB += b[i] * b[i];
  }
  if (normA <= 0 || normB <= 0) return 0;
  return dot / Math.sqrt(normA * normB);
}
