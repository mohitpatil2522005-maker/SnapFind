//! Tiny byte helpers shared by the local-embedding stores.

/** Little-endian f32 bytes for IPC storage (matches db/local_clip.rs). */
export function f32ToBytes(vector: Float32Array): Uint8Array {
  return new Uint8Array(vector.buffer, vector.byteOffset, vector.byteLength);
}
