//! Local face pipeline: InsightFace buffalo_l SCRFD detection + ArcFace descriptors.
//!
//! Why the webview and not Rust: ONNX Runtime for Rust would add a native
//! dependency the app cannot build everywhere, while the WebAssembly build runs
//! on the WebView2/WebKit engine that already ships with Tauri. Rust only stores
//! and compares the resulting 512-number descriptors (`src-tauri/src/db/faces.rs`).
//!
//! Models (fetched once by `download_face_models`):
//!   · SCRFD-10G — scrfd_10g.onnx
//!   · ArcFace R50 — arcface_w600k_r50.onnx
//!
//! Nothing here talks to the network: the bytes come from the Rust side, and the
//! WASM runtime is bundled with the app.

import type * as Ort from 'onnxruntime-web/wasm';
import { loadOrt } from '@/lib/ort';
// Bundled by Vite into `assets/` — no CDN, no WASM files committed to the repo.
import ortWasmUrl from 'onnxruntime-web/ort-wasm-simd-threaded.wasm?url';
import ortLoaderUrl from 'onnxruntime-web/ort-wasm-simd-threaded.mjs?url';

import { alignFace, normalizeInPlace } from './align';
import { loadImageData, resizeToNchw, rgbToNchw } from './image';
import { decodeScrfd, type RawScrfdTensor } from './scrfd';

export const SCRFD_INPUT_SIZE = 640;
export const ARCFACE_INPUT_SIZE = 112;
export const ARCFACE_DIMS = 512;
const SCORE_THRESHOLD = 0.5;
const NMS_THRESHOLD = 0.4;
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
  /** L2-normalised 512-float ArcFace descriptor. */
  embedding: number[];
}

export interface FaceEngine {
  /** Detect every face and compute its descriptor. */
  analyze(dataUrl: string): Promise<DetectedFace[]>;
  dispose(): void;
}

export interface FaceModelBytes {
  detector: ArrayBuffer;
  recognizer: ArrayBuffer;
}

let ortConfigured = false;

/** Point ONNX Runtime at the WASM build that Vite emitted next to the bundle. */
export function configureOrt(ort: typeof Ort): void {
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

function toRawTensors(outputs: Readonly<Record<string, Ort.Tensor>>): RawScrfdTensor[] {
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
  const ort = await loadOrt();
  configureOrt(ort);

  const detector = await ort.InferenceSession.create(new Uint8Array(models.detector), {
    executionProviders: ['wasm'],
    graphOptimizationLevel: 'all',
  });
  const recognizer = await ort.InferenceSession.create(new Uint8Array(models.recognizer), {
    executionProviders: ['wasm'],
    graphOptimizationLevel: 'all',
  });

  return {
    async analyze(dataUrl: string): Promise<DetectedFace[]> {
      const image = await loadImageData(dataUrl);
      const input = resizeToNchw(image, SCRFD_INPUT_SIZE, SCRFD_INPUT_SIZE, {
        mean: 127.5,
        scale: 1 / 128,
      });
      const detection = await detector.run({
        [detector.inputNames[0]]: new ort.Tensor('float32', input, [
          1,
          3,
          SCRFD_INPUT_SIZE,
          SCRFD_INPUT_SIZE,
        ]),
      });

      const faces = decodeScrfd(
        toRawTensors(detection),
        SCRFD_INPUT_SIZE,
        SCRFD_INPUT_SIZE,
        SCORE_THRESHOLD,
        NMS_THRESHOLD,
      )
        .sort((a, b) => b.w * b.h - a.w * a.h)
        .slice(0, MAX_FACES);

      const out: DetectedFace[] = [];
      for (const face of faces) {
        if (face.landmarks.length !== 5) continue;
        const aligned = alignFace(
          image,
          landmarksInPixels(face, image.width, image.height),
          ARCFACE_INPUT_SIZE,
        );
        const blob = rgbToNchw(aligned, ARCFACE_INPUT_SIZE, ARCFACE_INPUT_SIZE, {
          mean: 127.5,
          scale: 1 / 128,
        });
        const result = await recognizer.run({
          [recognizer.inputNames[0]]: new ort.Tensor('float32', blob, [
            1,
            3,
            ARCFACE_INPUT_SIZE,
            ARCFACE_INPUT_SIZE,
          ]),
        });
        const descriptor = new Float32Array(Object.values(result)[0].data as Float32Array);
        if (descriptor.length !== ARCFACE_DIMS) {
          throw new Error(
            `ArcFace returned ${descriptor.length} values, expected ${ARCFACE_DIMS} — wrong model file?`,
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
      void detector.release();
      void recognizer.release();
    },
  };
}
