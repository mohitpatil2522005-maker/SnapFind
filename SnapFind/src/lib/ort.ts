//! Lazily loaded ONNX Runtime Web (WASM build).
//!
//! The three in-webview inference engines (faces, CLIP, EmbeddingGemma) are the
//! only consumers. Keeping the runtime behind `import()` moves ~100 kB of JS out
//! of the entry chunk: the library window boots without parsing or evaluating
//! ONNX Runtime, and the module is fetched on first inference instead.
import type * as Ort from 'onnxruntime-web/wasm';

let cached: Promise<typeof Ort> | null = null;

/** Load (once) the ONNX Runtime Web module. */
export function loadOrt(): Promise<typeof Ort> {
  cached ??= import('onnxruntime-web/wasm');
  return cached;
}
