export interface ScrfdDetection {
  x: number;
  y: number;
  w: number;
  h: number;
  score: number;
  landmarks: Array<[number, number]>;
}

export interface RawScrfdTensor {
  name: string;
  dims: readonly number[];
  data: Float32Array;
}

interface TensorView {
  height: number;
  width: number;
  channels: number;
  at: (channel: number, y: number, x: number) => number;
}

function tensorView(tensor: RawScrfdTensor): TensorView {
  const dims = tensor.dims.map(Number);
  const shape = dims[0] === 1 && dims.length === 4 ? dims.slice(1) : dims;
  if (shape.length === 3) {
    const [a, b, c] = shape;
    // NHWC: [H, W, C].
    if ([4, 8, 10, 20].includes(c)) {
      return {
        height: a,
        width: b,
        channels: c,
        at: (channel, y, x) => tensor.data[(y * b + x) * c + channel],
      };
    }
    // NCHW: [C, H, W].
    return {
      height: b,
      width: c,
      channels: a,
      at: (channel, y, x) => tensor.data[channel * b * c + y * c + x],
    };
  }
  if (shape.length === 2) {
    const [h, w] = shape;
    return {
      height: h,
      width: w,
      channels: 1,
      at: (_channel, y, x) => tensor.data[y * w + x],
    };
  }
  throw new Error(`unexpected SCRFD tensor shape [${dims.join(', ')}]`);
}

function sigmoid(value: number): number {
  return 1 / (1 + Math.exp(-value));
}

function iou(a: ScrfdDetection, b: ScrfdDetection): number {
  const left = Math.max(a.x, b.x);
  const top = Math.max(a.y, b.y);
  const right = Math.min(a.x + a.w, b.x + b.w);
  const bottom = Math.min(a.y + a.h, b.y + b.h);
  const inter = Math.max(0, right - left) * Math.max(0, bottom - top);
  const union = a.w * a.h + b.w * b.h - inter;
  return union <= 0 ? 0 : inter / union;
}

function nms(detections: ScrfdDetection[], threshold: number): ScrfdDetection[] {
  const kept: ScrfdDetection[] = [];
  for (const detection of [...detections].sort((a, b) => b.score - a.score)) {
    if (!kept.some((other) => iou(detection, other) > threshold)) kept.push(detection);
  }
  return kept;
}

/** Decode SCRFD-10G outputs into normalised face boxes and 5-point landmarks. */
export function decodeScrfd(
  outputs: readonly RawScrfdTensor[],
  inputWidth: number,
  inputHeight: number,
  scoreThreshold = 0.5,
  nmsThreshold = 0.4,
): ScrfdDetection[] {
  const strides = [8, 16, 32];
  const detections: ScrfdDetection[] = [];

  for (const stride of strides) {
    const score = outputs.find((tensor) =>
      new RegExp(`(?:score|cls)[_-]?${stride}(?:$|[^0-9])`, 'i').test(tensor.name),
    );
    const bbox = outputs.find((tensor) =>
      new RegExp(`bbox[_-]?${stride}(?:$|[^0-9])`, 'i').test(tensor.name),
    );
    if (!score || !bbox) continue;

    const scoreView = tensorView(score);
    const bboxView = tensorView(bbox);
    const kps = outputs.find((tensor) =>
      new RegExp(`(?:kps|landmark)[_-]?${stride}(?:$|[^0-9])`, 'i').test(tensor.name),
    );
    const kpsView = kps ? tensorView(kps) : null;
    const anchorCount = Math.max(1, Math.floor(bboxView.channels / 4));
    const height = Math.min(scoreView.height, bboxView.height);
    const width = Math.min(scoreView.width, bboxView.width);

    for (let y = 0; y < height; y += 1) {
      for (let x = 0; x < width; x += 1) {
        for (let anchor = 0; anchor < anchorCount; anchor += 1) {
          const scoreValue = sigmoid(scoreView.at(Math.min(anchor, scoreView.channels - 1), y, x));
          if (!Number.isFinite(scoreValue) || scoreValue < scoreThreshold) continue;

          const boxOffset = anchor * 4;
          const cx = (x + 0.5) * stride;
          const cy = (y + 0.5) * stride;
          const left = bboxView.at(boxOffset, y, x) * stride;
          const top = bboxView.at(boxOffset + 1, y, x) * stride;
          const right = bboxView.at(boxOffset + 2, y, x) * stride;
          const bottom = bboxView.at(boxOffset + 3, y, x) * stride;
          const px = cx - left;
          const py = cy - top;
          const pw = right + left;
          const ph = bottom + top;
          if (!Number.isFinite(pw) || !Number.isFinite(ph) || pw <= 0 || ph <= 0) continue;

          const landmarks: Array<[number, number]> = [];
          if (kpsView) {
            const kpsOffset = anchor * 10;
            for (let point = 0; point < 5; point += 1) {
              const lx = kpsView.at(kpsOffset + point * 2, y, x) * stride + cx;
              const ly = kpsView.at(kpsOffset + point * 2 + 1, y, x) * stride + cy;
              landmarks.push([
                Math.min(1, Math.max(0, lx / inputWidth)),
                Math.min(1, Math.max(0, ly / inputHeight)),
              ]);
            }
          }

          detections.push({
            x: Math.min(1, Math.max(0, px / inputWidth)),
            y: Math.min(1, Math.max(0, py / inputHeight)),
            w: Math.min(1, pw / inputWidth),
            h: Math.min(1, ph / inputHeight),
            score: scoreValue,
            landmarks,
          });
        }
      }
    }
  }

  return nms(detections, nmsThreshold);
}
