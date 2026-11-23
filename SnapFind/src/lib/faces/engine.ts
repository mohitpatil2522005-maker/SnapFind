//! Local face pipeline: YuNet detection + SFace descriptors via ONNX Runtime Web.
//!
//! Why the webview and not Rust: ONNX Runtime for Rust would add a native
//! dependency the app cannot build everywhere, while the WebAssembly build runs
//! on the WebView2/WebKit engine that already ships with Tauri. Rust only stores
//! and compares the resulting 128-number descriptors (`src-tauri/src/db/faces.rs`).
//!
//! Models (both commercial-safe, fetched once by `download_face_models`):
//!   · YuNet  — face_detection_yunet_2023mar.onnx — MIT
//!   · SFace  — face_recognition_sface_2021dec.onnx — Apache-2.0
//!
//! Nothing here talks to the network: the bytes come from the Rust side, and the
//! WASM runtime is bundled with the app.

import * as ort from 'onnxruntime-web/wasm';
// Bundled by Vite into `assets/` — no CDN, no WASM files committed to the repo.
import ortWasmUrl from 'onnxruntime-web/ort-wasm-simd-threaded.wasm?url';
import ortLoaderUrl from 'onnxruntime-web/ort-wasm-simd-threaded.mjs?url';

import { alignFace, normalizeInPlace } from './align';
import { loadImageData, resizeToNchw, rgbToNchw } from './image';
import { decodeYuNet, type RawTensor } from './yunet';

/** YuNet is exported for a 640×640 input (multiple of the 32 stride). */
export const YUNET_INPUT_SIZE = 640;
export const SFACE_INPUT_SIZE = 112;
/** Descriptor length of `face_recognition_sface_2021dec.onnx`. */
export const SFACE_DIMS = 128;
/** Below this score a detection is noise; OpenCV's own default is 0.6. */
const SCORE_THRESHOLD = 0.6;
const NMS_THRESHOLD = 0.3;
/** A photo rarely holds more useful faces than this. */
const MAX_FACES = 12;

/** One face found in a photo, ready to be stored. */
export interface DetectedFace {
  /** Normalised box (0..1). */
  x: number;
  y: number;
  w: number;
  h: number;
  detScore: number;
  /** L2-normalised 128-float SFace descriptor. */
  embedding: number[];
}

export interface FaceEngine {
  /** Detect every face and compute its descriptor. */
  analyze(dataUrl: string): Promise<DetectedFace[]>;
  dispose(): void;
}

export interface FaceModelBytes {
  yunet: ArrayBuffer;
  sface: ArrayBuffer;
}

let ortConfigured = false;

/** Point ONNX Runtime at the WASM build that Vite emitted next to the bundle. */
export function configureOrt(): void {
  if (ortConfigured) return;
  // Threads need SharedArrayBuffer (cross-origin isolation), which a Tauri
  // webview does not provide by default — one thread is the safe choice.
  ort.env.wasm.numThreads = 1;
  ort.env.wasm.proxy = false;
  // Vite hashes the emitted files, so point at them explicitly instead of a
  // folder prefix (ONNX Runtime would otherwise look for the original names).
  ort.env.wasm.wasmPaths = { wasm: ortWasmUrl, mjs: ortLoaderUrl };
  ort.env.logLevel = 'error';
  ortConfigured = true;
}

function toRawTensors(outputs: Readonly<Record<string, ort.Tensor>>): RawTensor[] {
  return Object.entries(outputs).map(([name, tensor]) => ({
    name,
    dims: tensor.dims,
    data: tensor.data as Float32Array,
  }));
}

/** Pixel landmarks of a detection in the analysed image. */
function landmarksInPixels(
  face: { landmarks: Array<[number, number]> },
  width: number,
  height: number,
): Array<[number, number]> {
  return face.landmarks.map(([x, y]) => [x * width, y * height]);
}

export async function createFaceEngine(models: FaceModelBytes): Promise<FaceEngine> {
  configureOrt();

  const yunet = await ort.InferenceSession.create(new Uint8Array(models.yunet), {
    executionProviders: ['wasm'],
    graphOptimizationLevel: 'all',
  });
  const sface = await ort.InferenceSession.create(new Uint8Array(models.sface), {
    executionProviders: ['wasm'],
    graphOptimizationLevel: 'all',
  });

  return {
    async analyze(dataUrl: string): Promise<DetectedFace[]> {
      const image = await loadImageData(dataUrl);
      const input = resizeToNchw(image, YUNET_INPUT_SIZE, YUNET_INPUT_SIZE);
      const detection = await yunet.run({
        [yunet.inputNames[0]]: new ort.Tensor('float32', input, [
          1,
          3,
          YUNET_INPUT_SIZE,
          YUNET_INPUT_SIZE,
        ]),
      });

      const faces = decodeYuNet(toRawTensors(detection), {
        inputWidth: YUNET_INPUT_SIZE,
        inputHeight: YUNET_INPUT_SIZE,
        scoreThreshold: SCORE_THRESHOLD,
        nmsThreshold: NMS_THRESHOLD,
      })
        .sort((a, b) => b.w * b.h - a.w * a.h)
        .slice(0, MAX_FACES);

      const out: DetectedFace[] = [];
      for (const face of faces) {
        if (face.landmarks.length !== 5) continue;
        const aligned = alignFace(
          image,
          landmarksInPixels(face, image.width, image.height),
          SFACE_INPUT_SIZE,
        );
        const blob = rgbToNchw(aligned, SFACE_INPUT_SIZE, SFACE_INPUT_SIZE, {
          mean: 127.5,
          scale: 1 / 128,
        });
        const result = await sface.run({
          [sface.inputNames[0]]: new ort.Tensor('float32', blob, [
            1,
            3,
            SFACE_INPUT_SIZE,
            SFACE_INPUT_SIZE,
          ]),
        });
        const descriptor = new Float32Array(Object.values(result)[0].data as Float32Array);
        if (descriptor.length !== SFACE_DIMS) {
          throw new Error(
            `SFace returned ${descriptor.length} values, expected ${SFACE_DIMS} — wrong model file?`,
          );
        }
        if (!normalizeInPlace(descriptor)) continue;
        out.push({
          x: face.x,
          y: face.y,
          w: face.w,
          h: face.h,
          detScore: face.score,
          embedding: Array.from(descriptor),
        });
      }
      return out;
    },

    dispose(): void {
      void yunet.release();
      void sface.release();
    },
  };
}
