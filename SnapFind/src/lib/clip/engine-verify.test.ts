//! Real-model verification (opt-in): runs the actual CLIP tokenizer +
//! preprocessing + onnxruntime-web session against a downloaded
//! clip-vit-base-patch16 model, when one is present on disk.
//!
//! Point SNAPFIND_CLIP_MODEL at the model.onnx path (and
//! SNAPFIND_CLIP_TOKENIZER at tokenizer.json) to enable; in CI and normal
//! dev runs both are absent and the suite skips itself honestly instead
//! of pretending the 391 MB inference path was exercised.

import { describe, expect, it } from 'vitest';
import { existsSync, readFileSync } from 'node:fs';

import * as ort from 'onnxruntime-web/wasm';

import { ClipTokenizer } from './tokenizer';
import { clipTensorFromImage } from './preprocess';
import type { RgbaImage } from '@/lib/faces/align';

const MODEL_PATH = process.env.SNAPFIND_CLIP_MODEL;
const TOKENIZER_PATH = process.env.SNAPFIND_CLIP_TOKENIZER;
const hasModel = Boolean(MODEL_PATH && TOKENIZER_PATH && existsSync(MODEL_PATH) && existsSync(TOKENIZER_PATH));

describe.skipIf(!hasModel)('local CLIP real model (opt-in)', () => {
  it('embeds text and image into the shared 512-dim space', async () => {
    const tokenizer = new ClipTokenizer(
      JSON.parse(readFileSync(TOKENIZER_PATH as string, 'utf8')) as never,
    );
    const ids = tokenizer.encode('a photo of a cat');
    expect(ids).toHaveLength(77);
    expect(ids[0]).toBe(49406);
    expect(ids).toContain(49407);

    const session = await ort.InferenceSession.create(
      new Uint8Array(readFileSync(MODEL_PATH as string)),
      { executionProviders: ['wasm'] },
    );
    try {
      const textInput = session.inputNames.find((n) => n.includes('input_ids')) ??
        session.inputNames[0];
      const textOut = await session.run({
        [textInput]: new ort.Tensor(
          'int64',
          BigInt64Array.from(ids, (id) => BigInt(id)),
          [1, 77],
        ),
      });
      const textTensor = Object.values(textOut)[0];
      expect(textTensor.data).toHaveLength(512);
      const textValues = textTensor.data as Float32Array;
      expect([...textValues].every((v) => Number.isFinite(v))).toBe(true);

      // Solid-color synthetic image through the real preprocessing path.
      const image: RgbaImage = {
        width: 8,
        height: 8,
        data: new Uint8ClampedArray(8 * 8 * 4).map((_, i) => (i % 4 === 3 ? 255 : 128)),
      };
      const imageInput =
        session.inputNames.find((n) => n.includes('pixel')) ?? session.inputNames[0];
      const pixels = clipTensorFromImage(image);
      const imageOut = await session.run({
        [imageInput]: new ort.Tensor('float32', pixels, [1, 3, 224, 224]),
      });
      const imageTensor = Object.values(imageOut)[0];
      expect(imageTensor.data).toHaveLength(512);
      expect([...(imageTensor.data as Float32Array)].every((v) => Number.isFinite(v))).toBe(true);
    } finally {
      await session.release();
    }
  }, 300_000);
});
