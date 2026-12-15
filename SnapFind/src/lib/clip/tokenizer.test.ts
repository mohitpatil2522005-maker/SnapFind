import { describe, expect, it } from 'vitest';

import { ClipTokenizer } from './tokenizer';

/** Synthetic CLIP-shaped tokenizer.json: whole-word tokens plus the merge
 *  chain that builds " photo" from byte-mapped pieces. */
function fakeTokenizerJson() {
  return {
    model: {
      vocab: {
        '<start_of_text>': 49406,
        '<end_of_text>': 49407,
        a: 10,
        'Ġphoto': 11,
        'Ġof': 12,
        'Ġa': 13,
        'Ġcat': 14,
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
      ] as Array<string | [string, string]>,
    },
  };
}

describe('ClipTokenizer', () => {
  it('encodes with SOT/EOT framing and zero padding to 77', () => {
    const tokenizer = new ClipTokenizer(fakeTokenizerJson());
    const ids = tokenizer.encode('A photo of a cat');
    expect(ids).toHaveLength(77);
    expect(ids.slice(0, 7)).toEqual([49406, 10, 11, 12, 13, 14, 49407]);
    expect(ids.slice(7).every((id) => id === 0)).toBe(true);
  });

  it('lowercases before BPE (CLIP normalizer)', () => {
    const tokenizer = new ClipTokenizer(fakeTokenizerJson());
    expect(tokenizer.encode('A PHOTO').slice(0, 3)).toEqual([49406, 10, 11]);
    expect(tokenizer.encode('A PHOTO')).toEqual(tokenizer.encode('a photo'));
  });

  it('truncates overlong input keeping EOT last', () => {
    const tokenizer = new ClipTokenizer(fakeTokenizerJson());
    const ids = tokenizer.encode('a cat '.repeat(40));
    expect(ids).toHaveLength(77);
    expect(ids[76]).toBe(49407);
    expect(ids[0]).toBe(49406);
  });

  it('merges byte pieces into whole tokens via merge ranks', () => {
    const tokenizer = new ClipTokenizer(fakeTokenizerJson());
    // " photo" byte-maps to Ġ p h o t o and must merge back to the single
    // vocab token Ġphoto (id 11), not six unknown symbols.
    expect(tokenizer.encode(' photo')[1]).toBe(11);
  });
});
