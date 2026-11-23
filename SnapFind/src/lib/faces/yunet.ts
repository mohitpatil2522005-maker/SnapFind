//! YuNet post-processing (Pure functions, no ONNX Runtime).
//!
//! `face_detection_yunet_2023mar.onnx` from OpenCV Zoo (MIT) is a headless
//! detector: it emits raw classification / objectness / box / landmark tensors
//! for three feature-map strides (8, 16, 32) and leaves anchors, sigmoid and NMS
//! to the caller — that is exactly what `cv2.FaceDetectorYN` does in C++. This
//! module is the TypeScript twin of that post-processing, kept pure so it can be
//! unit-tested without a model file.

/** One face in normalised coordinates (0..1 of the analysed image). */
export interface FaceDetection {
  x: number;
  y: number;
  w: number;
  h: number;
  score: number;
  /** Five landmarks: right eye, left eye, nose tip, right mouth, left mouth. */
  landmarks: Array<[number, number]>;
}

/** A tensor returned by `InferenceSession.run()`, flattened to numbers. */
export interface RawTensor {
  name: string;
  dims: readonly number[];
  data: Float32Array;
}

export interface YuNetOptions {
  /** Size the image was resized to before inference. */
  inputWidth: number;
  inputHeight: number;
  /** Below this score a candidate is thrown away (OpenCV default 0.6 → 0.9). */
  scoreThreshold?: number;
  nmsThreshold?: number;
  topK?: number;
}

const STRIDES = [8, 16, 32] as const;

function sigmoid(value: number): number {
  return 1 / (1 + Math.exp(-value));
}

/**
 * Locate the channel axis of a `cls` / `obj` / `bbox` / `kps` tensor.
 *
 * Exports differ: OpenCV Zoo ships `[1, C, H, W]`, but re-exports of the same
 * weights sometimes come out as `[1, H, W, C]` or `[C, H, W]`. Instead of
 * trusting one layout, match the axis whose size equals the channel count.
 */
function channelView(
  tensor: RawTensor,
  channels: number,
): { height: number; width: number; at: (channel: number, y: number, x: number) => number } {
  const dims = tensor.dims.map((dim) => Number(dim));
  const data = tensor.data;

  // Drop a leading batch axis of 1 when it is not a channel axis.
  const shape = dims[0] === 1 && dims.length === 4 ? dims.slice(1) : dims;
  if (shape.length === 3) {
    const [a, b, c] = shape;
    if (a === channels) {
      const plane = b * c;
      return { height: b, width: c, at: (ch, y, x) => data[ch * plane + y * c + x] };
    }
    if (c === channels) {
      return { height: a, width: b, at: (ch, y, x) => data[(y * b + x) * c + ch] };
    }
    // A single-channel map may be squeezed to [H, W].
    if (channels === 1 && a * b * c === data.length) {
      return { height: a, width: b, at: (_ch, y, x) => data[y * b + x] };
    }
  }
  if (shape.length === 2 && channels === 1) {
    const [h, w] = shape;
    return { height: h, width: w, at: (_ch, y, x) => data[y * w + x] };
  }
  // Last resort: infer the spatial shape from the flat length.
  if (channels > 0 && data.length % channels === 0) {
    const cells = data.length / channels;
    const side = Math.round(Math.sqrt(cells));
    if (side * side === cells) {
      return {
        height: side,
        width: side,
        at: (ch, y, x) => data[ch * cells + y * side + x],
      };
    }
  }
  throw new Error(
    `unexpected YuNet tensor shape [${dims.join(', ')}] for ${tensor.name} (${channels} channels)`,
  );
}

interface Group {
  stride: number;
  cls?: RawTensor;
  obj?: RawTensor;
  bbox?: RawTensor;
  kps?: RawTensor;
}

function groupOutputs(outputs: readonly RawTensor[]): Group[] {
  const groups = new Map<number, Group>();
  for (const tensor of outputs) {
    const match = /(cls|obj|bbox|kps)[_-]?(\d+)/i.exec(tensor.name);
    if (!match) continue;
    const kind = match[1].toLowerCase() as 'cls' | 'obj' | 'bbox' | 'kps';
    const stride = Number(match[2]);
    if (!STRIDES.includes(stride as (typeof STRIDES)[number])) continue;
    const group = groups.get(stride) ?? { stride };
    group[kind] = tensor;
    groups.set(stride, group);
  }
  return [...groups.values()].sort((a, b) => a.stride - b.stride);
}

interface Candidate {
  x: number;
  y: number;
  w: number;
  h: number;
  score: number;
  landmarks: Array<[number, number]>;
}

/** Greedy non-maximum suppression on pixel boxes. */
export function nms(candidates: Candidate[], iouThreshold: number): Candidate[] {
  const sorted = [...candidates].sort((a, b) => b.score - a.score);
  const kept: Candidate[] = [];
  for (const candidate of sorted) {
    const overlaps = kept.some((other) => iou(candidate, other) > iouThreshold);
    if (!overlaps) kept.push(candidate);
  }
  return kept;
}

function iou(a: Candidate, b: Candidate): number {
  const left = Math.max(a.x, b.x);
  const top = Math.max(a.y, b.y);
  const right = Math.min(a.x + a.w, b.x + b.w);
  const bottom = Math.min(a.y + a.h, b.y + b.h);
  const inter = Math.max(0, right - left) * Math.max(0, bottom - top);
  if (inter <= 0) return 0;
  const union = a.w * a.h + b.w * b.h - inter;
  return union <= 0 ? 0 : inter / union;
}

/**
 * Decode YuNet's raw tensors into normalised face boxes.
 *
 * Anchor maths (same as `cv2.FaceDetectorYN`): one anchor per cell,
 * `cx = (x + bbox[0]) * stride`, `w = exp(bbox[2]) * stride`,
 * score = √(sigmoid(cls) · sigmoid(obj)).
 */
export function decodeYuNet(outputs: readonly RawTensor[], options: YuNetOptions): FaceDetection[] {
  const scoreThreshold = options.scoreThreshold ?? 0.6;
  const nmsThreshold = options.nmsThreshold ?? 0.3;
  const topK = options.topK ?? 5000;
  const groups = groupOutputs(outputs);
  if (groups.length === 0) {
    throw new Error(
      'this ONNX file does not expose YuNet cls/obj/bbox/kps outputs — is it face_detection_yunet_2023mar.onnx?',
    );
  }

  const candidates: Candidate[] = [];
  for (const group of groups) {
    if (!group.bbox) continue;
    const score0 = group.cls ?? group.obj;
    if (!score0) continue;
    const bbox = channelView(group.bbox, 4);
    const scoreView = channelView(score0, 1);
    const objView = group.obj ? channelView(group.obj, 1) : null;
    const height = Math.min(bbox.height, scoreView.height);
    const width = Math.min(bbox.width, scoreView.width);
    const kps = group.kps ? channelView(group.kps, 10) : null;

    for (let y = 0; y < height; y += 1) {
      for (let x = 0; x < width; x += 1) {
        const cls = group.cls ? sigmoid(scoreView.at(0, y, x)) : 1;
        const obj = objView ? sigmoid(objView.at(0, y, x)) : sigmoid(scoreView.at(0, y, x));
        const score = Math.sqrt(Math.max(cls, 0) * Math.max(obj, 0));
        if (!Number.isFinite(score) || score < scoreThreshold) continue;

        const cx = (x + bbox.at(0, y, x)) * group.stride;
        const cy = (y + bbox.at(1, y, x)) * group.stride;
        const bw = Math.exp(bbox.at(2, y, x)) * group.stride;
        const bh = Math.exp(bbox.at(3, y, x)) * group.stride;
        if (!Number.isFinite(bw) || !Number.isFinite(bh) || bw <= 0 || bh <= 0) continue;

        const landmarks: Array<[number, number]> = [];
        if (kps && kps.height > y && kps.width > x) {
          for (let point = 0; point < 5; point += 1) {
            landmarks.push([
              (x + kps.at(point * 2, y, x)) * group.stride,
              (y + kps.at(point * 2 + 1, y, x)) * group.stride,
            ]);
          }
        }

        candidates.push({
          x: cx - bw / 2,
          y: cy - bh / 2,
          w: bw,
          h: bh,
          score,
          landmarks,
        });
      }
    }
  }

  const kept = nms(candidates, nmsThreshold).slice(0, topK);
  const width = options.inputWidth;
  const height = options.inputHeight;
  return kept.map((candidate) => ({
    x: clamp01(candidate.x / width),
    y: clamp01(candidate.y / height),
    w: Math.min(1, candidate.w / width),
    h: Math.min(1, candidate.h / height),
    score: candidate.score,
    landmarks: candidate.landmarks.map(
      ([px, py]) => [clamp01(px / width), clamp01(py / height)] as [number, number],
    ),
  }));
}

function clamp01(value: number): number {
  if (!Number.isFinite(value)) return 0;
  return Math.min(1, Math.max(0, value));
}
