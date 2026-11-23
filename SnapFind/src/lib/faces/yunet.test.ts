import { describe, expect, it } from 'vitest';

import { decodeYuNet, nms, type RawTensor } from './yunet';

/** Re-lay a channel-major plane into cells-last (h, w, c). */
function toChannelsLast(plane: Float32Array, cells: number, channels: number): Float32Array {
  const out = new Float32Array(plane.length);
  for (let h = 0; h < cells; h += 1) {
    for (let w = 0; w < cells; w += 1) {
      for (let c = 0; c < channels; c += 1) {
        out[(h * cells + w) * channels + c] = plane[c * cells * cells + h * cells + w];
      }
    }
  }
  return out;
}

const cellScores = (plane: Float32Array, cells: number) => toChannelsLast(plane, cells, 1);
const cellBoxes = (plane: Float32Array, cells: number) => toChannelsLast(plane, cells, 4);
/** logit that yields the required probability after sigmoid. */
const logit = (probability: number) => Math.log(probability / (1 - probability));

/** Build one stride's four tensors: one cell at (0,0) with a known face. */
function strideTensors(
  stride: number,
  cells: number,
  face: {
    centre: [number, number];
    size: [number, number];
    score: number;
    offset: [number, number];
  } | null,
): RawTensor[] {
  const plane = cells * cells;
  const cls = new Float32Array(plane).fill(logit(0.001));
  const obj = new Float32Array(plane).fill(logit(0.001));
  const bbox = new Float32Array(plane * 4);
  const kps = new Float32Array(plane * 10);

  if (face) {
    const [cx, cy] = face.centre;
    // Channel-major (C, H, W) layout, like the real export: cell (0,0) is
    // index 0 of every channel plane.
    cls[0] = logit(face.score);
    obj[0] = logit(face.score);
    // bbox = [offsetX, offsetY, log w, log h], measured in cells.
    const offsets = [
      cx / stride - face.offset[0],
      cy / stride - face.offset[1],
      Math.log(face.size[0] / stride),
      Math.log(face.size[1] / stride),
    ];
    offsets.forEach((value, channel) => {
      bbox[channel * plane + 0] = value;
    });
    for (let point = 0; point < 5; point += 1) {
      kps[point * 2 * plane] = cx / stride;
      kps[(point * 2 + 1) * plane] = cy / stride;
    }
  }

  return [
    { name: `cls_${stride}`, dims: [1, 1, cells, cells], data: cls },
    { name: `obj_${stride}`, dims: [1, 1, cells, cells], data: obj },
    { name: `bbox_${stride}`, dims: [1, 4, cells, cells], data: bbox },
    { name: `kps_${stride}`, dims: [1, 10, cells, cells], data: kps },
  ];
}

describe('YuNet post-processing', () => {
  it('decodes one face from the stride-8 map into normalised coordinates', () => {
    // 640 / 8 = 80 cells. Face centred at pixel (160, 96), 64×64 pixels.
    const outputs = [
      ...strideTensors(8, 80, {
        centre: [160, 96],
        size: [64, 64],
        score: 0.93,
        offset: [0, 0],
      }),
      ...strideTensors(16, 40, null),
      ...strideTensors(32, 20, null),
    ];

    const faces = decodeYuNet(outputs, { inputWidth: 640, inputHeight: 640 });

    expect(faces).toHaveLength(1);
    expect(faces[0].x).toBeCloseTo(0.2, 3);
    expect(faces[0].y).toBeCloseTo(0.1, 3);
    expect(faces[0].w).toBeCloseTo(0.1, 3);
    expect(faces[0].h).toBeCloseTo(0.1, 3);
    expect(faces[0].score).toBeCloseTo(0.93, 2);
    expect(faces[0].landmarks).toHaveLength(5);
    expect(faces[0].landmarks[0][0]).toBeCloseTo(0.25, 3);
  });

  it('drops candidates below the score threshold', () => {
    const outputs = strideTensors(8, 80, {
      centre: [100, 100],
      size: [40, 40],
      score: 0.2,
      offset: [0, 0],
    });
    expect(decodeYuNet(outputs, { inputWidth: 640, inputHeight: 640 })).toHaveLength(0);
    // …but a lower threshold lets it through.
    expect(
      decodeYuNet(outputs, { inputWidth: 640, inputHeight: 640, scoreThreshold: 0.1 }),
    ).toHaveLength(1);
  });

  it('reads channels-last exports too', () => {
    const cells = 80;
    const plane = cells * cells;
    const cls = new Float32Array(plane).fill(logit(0.99));
    const obj = new Float32Array(plane).fill(logit(0.99));
    // Channels-last cells: 4 values per cell.
    const bbox = new Float32Array(plane * 4);
    bbox[0] = 10;
    bbox[1] = 10;
    bbox[2] = Math.log(8);
    bbox[3] = Math.log(8);

    const faces = decodeYuNet(
      [
        // Only cell (0,0) matters; every other cell repeats "no face".
        { name: 'cls_8', dims: [1, cells, cells, 1], data: cellScores(cls, cells) },
        { name: 'obj_8', dims: [1, cells, cells, 1], data: cellScores(obj, cells) },
        { name: 'bbox_8', dims: [1, cells, cells, 4], data: cellBoxes(bbox, cells) },
      ],
      { inputWidth: 640, inputHeight: 640 },
    );

    expect(faces.length).toBeGreaterThan(0);
    expect(faces[0].w).toBeCloseTo(8 / 640, 4);
  });

  it('explains itself when the file is not a YuNet export', () => {
    expect(() =>
      decodeYuNet([{ name: 'output', dims: [1, 16], data: new Float32Array(16) }], {
        inputWidth: 640,
        inputHeight: 640,
      }),
    ).toThrow(/YuNet/);
  });

  it('suppresses overlapping boxes, keeping the strongest', () => {
    const base = { w: 20, h: 20, landmarks: [] };
    const kept = nms(
      [
        { ...base, x: 0, y: 0, score: 0.9 },
        { ...base, x: 2, y: 2, score: 0.8 },
        { ...base, x: 100, y: 100, score: 0.7 },
      ],
      0.3,
    );
    expect(kept).toHaveLength(2);
    expect(kept[0].score).toBeCloseTo(0.9);
    expect(kept[1].x).toBe(100);
  });

  it('never produces NaN for a degenerate box', () => {
    const outputs = strideTensors(8, 80, {
      centre: [10, 10],
      size: [1, 1],
      score: 0.99,
      offset: [0, 0],
    });
    const faces = decodeYuNet(outputs, { inputWidth: 640, inputHeight: 640 });
    for (const face of faces) {
      expect(Number.isFinite(face.x)).toBe(true);
      expect(Number.isFinite(face.w)).toBe(true);
    }
  });
});
