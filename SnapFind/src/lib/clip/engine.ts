//! Local CLIP inference in the webview (onnxruntime-web), mirroring the
//! face-search engine: the Rust side stores the model file and the
//! resulting vectors; pixels and text never leave the device.
//!
//! Model: Xenova/clip-vit-base-patch16 `onnx/model.onnx` (MIT), downloaded
//! through the existing model registry (`read_model_bytes`) after the
//! user explicitly starts the download in Settings.

import * as ort from 'onnxruntime-web/wasm';

import { configureOrt } from '@/lib/faces/engine';
import { normalizeInPlace } from '@/lib/faces/align';
import { loadImageData } from '@/lib/faces/image';
import { fetchClipTokenizer, readModelBytes } from '@/tauri/commands';
import { clipTensorFromImage, CLIP_IMAGE_SIZE } from './preprocess';
import { ClipTokenizer } from './tokenizer';

export const CLIP_MODEL_ID = 'clip-vit-base-patch16';
export const CLIP_EMBEDDING_DIMS = 512;

export interface ClipEngine {
  embedImage(dataUrl: string): Promise<Float32Array>;
  embedText(text: string): Promise<Float32Array>;
  dispose(): void;
}

let cached: Promise<ClipEngine> | null = null;

function pickOutput(
  outputs: Record<string, ort.Tensor>,
  preferred: string[],
): ort.Tensor {
  for (const name of preferred) {
    if (outputs[name]) return outputs[name];
  }
  const first = Object.values(outputs)[0];
  if (!first) throw new Error('CLIP model returned no outputs');
  return first;
}

function normalized(tensor: ort.Tensor): Float32Array {
  const values = Float32Array.from(tensor.data as Float32Array);
  normalizeInPlace(values);
  return values;
}

/** Lazily create (once) the shared CLIP session + tokenizer. */
export function loadClipEngine(): Promise<ClipEngine> {
  cached ??= (async (): Promise<ClipEngine> => {
    configureOrt();
    const [modelBytes, tokenizerText] = await Promise.all([
      readModelBytes(CLIP_MODEL_ID),
      fetchClipTokenizer(),
    ]);
    const session = await ort.InferenceSession.create(new Uint8Array(modelBytes), {
      executionProviders: ['wasm'],
      graphOptimizationLevel: 'all',
    });
    const tokenizer = new ClipTokenizer(JSON.parse(tokenizerText) as never);
    const imageInput =
      session.inputNames.find((name) => name.includes('pixel')) ?? session.inputNames[0];
    const textInput =
      session.inputNames.find((name) => name.includes('input_ids')) ??
      session.inputNames.find((name) => name !== imageInput) ??
      session.inputNames[0];
    // The full CLIPModel graph requires ALL of its inputs on every run
    // (verified against the real model: a text-only run fails with
    // "input 'pixel_values' is missing in 'feeds'", and with both towers fed
    // it next demands 'attention_mask'). The unused tower gets dummy
    // tensors; its outputs are simply ignored.
    const needsBoth = session.inputNames.length >= 2 && imageInput !== textInput;
    const attentionInput = session.inputNames.find((name) =>
      name.includes('attention_mask'),
    );
    /** int64 mask over the tokenizer's zero padding (1 = real token). */
    const maskFor = (ids: number[]): ort.Tensor =>
      new ort.Tensor(
        'int64',
        BigInt64Array.from(ids, (id) => (id === 0 ? 0n : 1n)),
        [1, ids.length],
      );
    const dummyPixels = (): ort.Tensor =>
      new ort.Tensor(
        'float32',
        new Float32Array(3 * CLIP_IMAGE_SIZE * CLIP_IMAGE_SIZE),
        [1, 3, CLIP_IMAGE_SIZE, CLIP_IMAGE_SIZE],
      );
    const dummyIds = (): number[] => tokenizer.encode('');

    return {
      async embedImage(dataUrl: string): Promise<Float32Array> {
        const image = await loadImageData(dataUrl);
        const pixels = clipTensorFromImage(image, CLIP_IMAGE_SIZE);
        const feeds: Record<string, ort.Tensor> = {
          [imageInput]: new ort.Tensor('float32', pixels, [
            1,
            3,
            CLIP_IMAGE_SIZE,
            CLIP_IMAGE_SIZE,
          ]),
        };
        if (needsBoth) {
          const ids = dummyIds();
          feeds[textInput] = new ort.Tensor(
            'int64',
            BigInt64Array.from(ids, (id) => BigInt(id)),
            [1, ids.length],
          );
          if (attentionInput) feeds[attentionInput] = maskFor(ids);
        }
        const outputs = await session.run(feeds);
        return normalized(pickOutput(outputs, ['image_embeds']));
      },
      async embedText(text: string): Promise<Float32Array> {
        const ids = tokenizer.encode(text);
        const input = new ort.Tensor(
          'int64',
          BigInt64Array.from(ids, (id) => BigInt(id)),
          [1, ids.length],
        );
        const feeds: Record<string, ort.Tensor> = { [textInput]: input };
        if (attentionInput) feeds[attentionInput] = maskFor(ids);
        if (needsBoth) feeds[imageInput] = dummyPixels();
        const outputs = await session.run(feeds);
        return normalized(pickOutput(outputs, ['text_embeds']));
      },
      dispose(): void {
        void session.release().catch(() => undefined);
        cached = null;
      },
    };
  })();
  // A failed load (model not downloaded yet) must not poison the cache.
  cached.catch(() => {
    cached = null;
  });
  return cached;
}

/** Little-endian f32 bytes for IPC storage (matches db/local_clip.rs). */
export function f32ToBytes(vector: Float32Array): Uint8Array {
  return new Uint8Array(vector.buffer, vector.byteOffset, vector.byteLength);
}
