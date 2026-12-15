//! Minimal CLIP BPE tokenizer driven by the model's `tokenizer.json`.
//!
//! CLIP text encoding is byte-level BPE (GPT-2 byte alphabet) over a
//! regex pretokenization, wrapped in <start_of_text>/<end_of_text> and
//! padded/truncated to 77 tokens. Only the parts of the HF fast-tokenizer
//! format the Xenova CLIP export uses are supported: `model.vocab`,
//! `model.merges` (string or pair form), and added special tokens.

const SOT_DEFAULT = 49406;
const EOT_DEFAULT = 49407;
export const CLIP_TEXT_CONTEXT = 77;

/** GPT-2 byte→unicode alphabet: printable bytes map to themselves. */
function byteToUnicodeMap(): Map<number, string> {
  const direct: number[] = [];
  for (let b = 0; b < 256; b += 1) {
    if ((b >= 33 && b <= 126) || (b >= 161 && b <= 172) || (b >= 174 && b <= 255)) {
      direct.push(b);
    }
  }
  const map = new Map<number, string>();
  direct.forEach((byte) => map.set(byte, String.fromCodePoint(byte)));
  let extra = 256;
  for (let b = 0; b < 256; b += 1) {
    if (!direct.includes(b)) {
      map.set(b, String.fromCodePoint(extra));
      extra += 1;
    }
  }
  return map;
}

const BYTE_MAP = byteToUnicodeMap();
const ENCODER = new TextEncoder();

// CLIP pretokenization (OpenAI regex, unicode-aware).
const PRETOKENIZE =
  /<\|startoftext\|>|<\|endoftext\|>|'s|'t|'re|'ve|'m|'ll|'d|[^\r\n\p{L}\p{N}]?\p{L}+|\p{N}|[^\s\p{L}\p{N}]+/gu;

interface TokenizerJson {
  model?: {
    vocab?: Record<string, number>;
    merges?: Array<string | [string, string]>;
  };
  added_tokens?: Array<{ id: number; content: string }>;
}

export class ClipTokenizer {
  private readonly vocab: Map<string, number>;
  private readonly ranks: Map<string, number>;
  private readonly sot: number;
  private readonly eot: number;

  constructor(json: TokenizerJson) {
    this.vocab = new Map(Object.entries(json.model?.vocab ?? {}));
    this.ranks = new Map();
    (json.model?.merges ?? []).forEach((merge, index) => {
      const pair = Array.isArray(merge) ? merge : merge.split(' ');
      if (pair.length === 2) {
        this.ranks.set(`${pair[0]} ${pair[1]}`, index);
      }
    });
    const added = new Map((json.added_tokens ?? []).map((token) => [token.content, token.id]));
    this.sot = added.get('<start_of_text>') ?? this.vocab.get('<start_of_text>') ?? SOT_DEFAULT;
    this.eot = added.get('<end_of_text>') ?? this.vocab.get('<end_of_text>') ?? EOT_DEFAULT;
  }

  /** BPE-merge one pretoken (already byte-mapped to unicode chars). */
  private bpe(word: string): string[] {
    let symbols = [...word];
    if (symbols.length <= 1) return symbols;
    for (;;) {
      let bestIndex = -1;
      let bestRank = Number.POSITIVE_INFINITY;
      for (let i = 0; i < symbols.length - 1; i += 1) {
        const rank = this.ranks.get(`${symbols[i]} ${symbols[i + 1]}`);
        if (rank !== undefined && rank < bestRank) {
          bestRank = rank;
          bestIndex = i;
        }
      }
      if (bestIndex < 0) return symbols;
      const merged = symbols[bestIndex] + symbols[bestIndex + 1];
      symbols = [
        ...symbols.slice(0, bestIndex),
        merged,
        ...symbols.slice(bestIndex + 2),
      ];
      if (symbols.length === 1) return symbols;
    }
  }

  /** Encode text to the fixed 77-token CLIP input_ids sequence. */
  encode(text: string): number[] {
    const lowered = text.toLowerCase();
    const ids: number[] = [this.sot];
    for (const match of lowered.matchAll(PRETOKENIZE)) {
      const chunk = match[0];
      if (chunk === '<|startoftext|>' || chunk === '<|endoftext|>') continue;
      const byteMapped = [...ENCODER.encode(chunk)]
        .map((byte) => BYTE_MAP.get(byte) ?? '')
        .join('');
      for (const token of this.bpe(byteMapped)) {
        const id = this.vocab.get(token);
        if (id !== undefined) ids.push(id);
      }
    }
    ids.push(this.eot);
    const truncated =
      ids.length > CLIP_TEXT_CONTEXT
        ? [...ids.slice(0, CLIP_TEXT_CONTEXT - 1), this.eot]
        : ids;
    while (truncated.length < CLIP_TEXT_CONTEXT) truncated.push(0);
    return truncated;
  }
}
