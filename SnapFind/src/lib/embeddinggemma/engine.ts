//! Local EmbeddingGemma inference in the webview (onnxruntime-web), the
//! text-embedding counterpart to the CLIP engine in `src/lib/clip/`.
//! Pixels and text never leave the device.
//!
//! Model: onnx-community/embeddinggemma-300m-ONNX, q8 export
//! (`onnx/model_quantized.onnx` + its `model_quantized.onnx_data` sidecar —
//! ONNX protobufs cap at 2 GB, so the weights live beside the graph) plus
//! `tokenizer.json` / `tokenizer_config.json`, all downloaded through the
//! existing model registry (`read_model_bytes`) after the user explicitly
//! starts the download in Settings.
//!
//! Usage follows the model card's query/document prefixes:
//!   query:    "task: search result | query: {text}"
//!   document: "title: none | text: {text}"

import type * as Ort from 'onnxruntime-web/wasm';

import { normalizeInPlace } from '@/lib/faces/align';
import { configureOrt } from '@/lib/faces/engine';
import { loadOrt } from '@/lib/ort';
import { readModelBytes } from '@/tauri/commands';

export const EMBEDDING_MODEL_ID = 'embeddinggemma-2-text';

/** Model output dimension (EmbeddingGemma is 768 with MRL truncation). */
export const MEANING_DIMS = 768;

/**
 * Stored dimension for the local meaning index. EmbeddingGemma ships with
 * Matryoshka Representation Learning: the first 512/256/128 dims of the
 * 768-dim vector are valid embeddings when re-normalized. 256 keeps the
 * in-memory index at ~1 KB per image — the same budget the Jina channel
 * uses (see `TEXT_DIMENSIONS` in `src-tauri/src/jina/mod.rs`).
 */
export const STORED_DIMS = 256;

/** Maximum input context length of the model, in tokens. */
const MAX_TOKENS = 2048;

/** Prompt prefixes from the official EmbeddingGemma model card. */
export const MEANING_PREFIXES = {
  query: 'task: search result | query: ',
  document: 'title: none | text: ',
} as const;

export type MeaningKind = keyof typeof MEANING_PREFIXES;

export interface MeaningEngine {
  /** Query text → unit vector of `STORED_DIMS` (query prefix applied). */
  embedQuery(text: string): Promise<Float32Array>;
  /** Document text → unit vector of `STORED_DIMS` (document prefix applied). */
  embedDocument(text: string): Promise<Float32Array>;
  dispose(): void;
}

/**
 * Apply the model-card prefix, then MRL-truncate to `STORED_DIMS` and
 * re-normalize (MRL requires re-normalization after truncation). Shared by
 * queries and documents so both sides live in the same vector space.
 */
export function meaningVector(raw: Float32Array): Float32Array {
  const dims = Math.min(STORED_DIMS, raw.length);
  const out = Float32Array.from(raw.subarray(0, dims));
  if (!normalizeInPlace(out)) {
    throw new Error('EmbeddingGemma produced a zero vector');
  }
  return out;
}

/** Prefixed, token-cap text handed to the tokenizer. */
export function prefixedText(kind: MeaningKind, text: string): string {
  return MEANING_PREFIXES[kind] + text;
}

let cached: Promise<MeaningEngine> | null = null;

async function decodeText(file: string): Promise<string> {
  const bytes = await readModelBytes(EMBEDDING_MODEL_ID, file);
  return new TextDecoder().decode(bytes);
}

/**
 * Build one int64 tensor row from token ids. The graph wants `int64`
 * (BigInt64Array), same as the CLIP engine.
 */
function idsTensor(ort: typeof Ort, ids: number[]): Ort.Tensor {
  return new ort.Tensor(
    'int64',
    BigInt64Array.from(ids, (id) => BigInt(id)),
    [1, ids.length],
  );
}

/** int64 mask over zero padding (1 = real token). */
function maskTensor(ort: typeof Ort, ids: number[]): Ort.Tensor {
  return new ort.Tensor(
    'int64',
    BigInt64Array.from(ids, (id) => (id === 0 ? 0n : 1n)),
    [1, ids.length],
  );
}

/** Lazily create (once) the shared EmbeddingGemma session + tokenizer. */
export function loadMeaningEngine(): Promise<MeaningEngine> {
  cached ??= (async (): Promise<MeaningEngine> => {
    const ort = await loadOrt();
    configureOrt(ort);
    const [graphBuffer, dataBuffer, tokenizerText, tokenizerConfigText] = await Promise.all([
      readModelBytes(EMBEDDING_MODEL_ID, 'model_quantized.onnx'),
      readModelBytes(EMBEDDING_MODEL_ID, 'model_quantized.onnx_data'),
      decodeText('tokenizer.json'),
      decodeText('tokenizer_config.json'),
    ]);

    const graph = new Uint8Array(graphBuffer);
    const data = new Uint8Array(dataBuffer);
    // The `path` must match the `location` recorded inside the ONNX
    // protobuf. Hugging Face exports use the bare file name; the `./`
    // variant covers exporters that record a relative path — both point at
    // the same buffer, so whichever matches, the weights resolve.
    const externalData: Ort.InferenceSession.SessionOptions['externalData'] = [
      { path: 'model_quantized.onnx_data', data },
      { path: './model_quantized.onnx_data', data },
    ];
    const session = await ort.InferenceSession.create(graph, {
      executionProviders: ['wasm'],
      graphOptimizationLevel: 'all',
      externalData,
    });
    // The WASM heap now owns the weights; `data` and `graph` go out of scope
    // below so the webview does not hold ~310 MB twice.

    const { TokenizerLoader } = await import('@lenml/tokenizers');
    const tokenizer = TokenizerLoader.fromPreTrained({
      tokenizerJSON: JSON.parse(tokenizerText) as never,
      tokenizerConfig: JSON.parse(tokenizerConfigText) as never,
    });

    const inputIdsName =
      session.inputNames.find((name) => name.includes('input_ids')) ?? session.inputNames[0];
    const maskName = session.inputNames.find((name) => name.includes('attention_mask'));
    const preferredOutputs = ['sentence_embedding', 'sentence_embedding_output'];
    const pickOutput = (outputs: Record<string, Ort.Tensor>): Ort.Tensor => {
      for (const name of preferredOutputs) {
        if (outputs[name]) return outputs[name];
      }
      const last = session.outputNames.length
        ? outputs[session.outputNames[session.outputNames.length - 1]]
        : undefined;
      const first = last ?? Object.values(outputs)[0];
      if (!first) throw new Error('EmbeddingGemma model returned no outputs');
      return first;
    };

    const embed = async (kind: MeaningKind, text: string): Promise<Float32Array> => {
      const encoded = tokenizer._call(prefixedText(kind, text), {
        add_special_tokens: true,
        truncation: true,
        max_length: MAX_TOKENS,
      });
      // Single-string input always yields flat `number[]` (batching would
      // produce `number[][]`, which this engine never requests).
      const ids = Array.isArray(encoded.input_ids) ? (encoded.input_ids as number[]) : null;
      const mask = Array.isArray(encoded.attention_mask)
        ? (encoded.attention_mask as number[])
        : null;
      if (!ids || ids.length === 0) {
        throw new Error('EmbeddingGemma tokenizer produced no tokens');
      }
      const feeds: Record<string, Ort.Tensor> = { [inputIdsName]: idsTensor(ort, ids) };
      if (maskName && mask) feeds[maskName] = maskTensor(ort, mask);
      const outputs = await session.run(feeds);
      const tensor = pickOutput(outputs);
      const data = Float32Array.from(tensor.data as Float32Array);
      if (data.length !== MEANING_DIMS) {
        throw new Error(`EmbeddingGemma returned ${data.length} dims, expected ${MEANING_DIMS}`);
      }
      return meaningVector(data);
    };

    return {
      embedQuery: (text) => embed('query', text),
      embedDocument: (text) => embed('document', text),
      dispose(): void {
        void session.release().catch(() => undefined);
        cached = null;
      },
    };
  })();
  // A failed load must not poison every later attempt: drop the rejected
  // promise so the next call retries from scratch.
  cached.catch(() => {
    cached = null;
  });
  return cached;
}

/** True when the model files are fully downloaded (no inference yet). */
export async function meaningModelReady(): Promise<boolean> {
  try {
    const { getModelStatus } = await import('@/tauri/commands');
    const status = await getModelStatus(EMBEDDING_MODEL_ID);
    return status.installed;
  } catch {
    return false;
  }
}
