//! EmbeddingGemma engine helpers: prompt prefixes, MRL truncation +
//! re-normalization, and the tokenizer runtime contract this engine relies
//! on (`TokenizerLoader.fromPreTrained(...)._call(...)` returning flat id
//! arrays for a single string). The ONNX session itself needs the real
//! 330 MB download, so it is exercised only by the manual integration pass
//! (docs/testing-plan.md).

import { describe, expect, it } from 'vitest';

import { meaningVector, prefixedText, MEANING_PREFIXES, MEANING_DIMS, STORED_DIMS } from './engine';

describe('EmbeddingGemma prefixes', () => {
  it('uses the model-card query and document prompts verbatim', () => {
    expect(MEANING_PREFIXES.query).toBe('task: search result | query: ');
    expect(MEANING_PREFIXES.document).toBe('title: none | text: ');
    expect(prefixedText('query', 'red planet')).toBe('task: search result | query: red planet');
    expect(prefixedText('document', 'Mars is red')).toBe('title: none | text: Mars is red');
  });
});

describe('meaningVector (MRL truncation + normalization)', () => {
  it('truncates to STORED_DIMS and returns a unit vector', () => {
    const raw = new Float32Array(MEANING_DIMS).fill(1);
    const out = meaningVector(raw);
    expect(out.length).toBe(STORED_DIMS);
    expect(STORED_DIMS).toBeLessThan(MEANING_DIMS);
    const norm = Math.sqrt(out.reduce((sum, value) => sum + value * value, 0));
    expect(norm).toBeCloseTo(1, 5);
    // Every kept dim is the same raw value, so truncation did not distort.
    expect(out[0]).toBeCloseTo(out[STORED_DIMS - 1], 6);
  });

  it('re-normalizes after truncation (MRL requirement)', () => {
    // Vectors that only align in their first dims must compare identical
    // after truncation + renorm regardless of the tail.
    const a = new Float32Array(MEANING_DIMS);
    const b = new Float32Array(MEANING_DIMS);
    a.fill(1);
    b.fill(1);
    b[STORED_DIMS] = 1000; // tail must not survive truncation
    const va = meaningVector(a);
    const vb = meaningVector(b);
    for (let i = 0; i < STORED_DIMS; i += 1) {
      expect(vb[i]).toBeCloseTo(va[i], 6);
    }
  });

  it('rejects a zero vector instead of dividing by zero', () => {
    expect(() => meaningVector(new Float32Array(MEANING_DIMS))).toThrow(/zero vector/);
  });
});

describe('tokenizer runtime contract (@lenml/tokenizers)', () => {
  it('exposes _call with flat id arrays for a single string', async () => {
    const { TokenizerLoader } = await import('@lenml/tokenizers');
    // ByteLevel BPE fixture shaped like the real HF tokenizer.json files
    // (same pattern as the synthetic CLIP fixture in
    // src/lib/clip/tokenizer.test.ts): whole-word tokens plus the merge
    // chain that builds " photo" from byte-mapped pieces.
    const tokenizerJSON = {
      version: '1.0',
      truncation: null,
      padding: null,
      added_tokens: [
        { id: 0, content: '<start_of_text>', special: true },
        { id: 1, content: '<end_of_text>', special: true },
      ],
      normalizer: null,
      pre_tokenizer: { type: 'ByteLevel', add_prefix_space: false, use_regex: true },
      post_processor: null,
      decoder: { type: 'ByteLevel' },
      model: {
        type: 'BPE',
        vocab: {
          '<start_of_text>': 0,
          '<end_of_text>': 1,
          a: 10,
          Ġphoto: 11,
          Ġof: 12,
          Ġa: 13,
          Ġcat: 14,
          Ġ: 15,
          p: 16,
          h: 17,
          o: 18,
          t: 19,
          c: 20,
          f: 21,
        },
        merges: [
          ['Ġ', 'p'],
          ['Ġp', 'h'],
          ['Ġph', 'o'],
          ['Ġpho', 't'],
          ['Ġphot', 'o'],
          ['Ġ', 'o'],
          ['Ġo', 'f'],
          ['Ġ', 'a'],
          ['Ġ', 'c'],
          ['Ġc', 'a'],
          ['Ġca', 't'],
        ],
        unk_token: null,
      },
    };
    const tokenizer = TokenizerLoader.fromPreTrained({
      tokenizerJSON: tokenizerJSON as never,
      tokenizerConfig: {} as never,
    });
    const encoded = tokenizer._call('a photo of a cat', {
      add_special_tokens: false,
      truncation: true,
      max_length: 16,
    });
    // The engine feeds exactly these two arrays into the ONNX session, so
    // flat number[] (never batched number[][]) is the contract that matters.
    expect(encoded.input_ids).toEqual([10, 11, 12, 13, 14]);
    expect(encoded.attention_mask).toEqual([1, 1, 1, 1, 1]);
  });
});
