//! Face search state (Legend-State).
//!
//! Two halves that meet in the middle:
//!  · the *indexer* walks photos the Rust side says are not analysed yet, runs
//!    InsightFace buffalo_l in the webview and stores the descriptors (`save_face_scan`),
//!  · the *browser* lists People, opens one, renames it, searches by a face.
//!
//! Face templates are biometric data, so the whole feature is opt-in
//! (`face_search_enabled`, default off) and "Delete face index" wipes it.

import { observable } from '@legendapp/state';
import * as commands from '@/tauri/commands';
import { FACE_LOAD_ENGINE_EVENT, listenFaceModelProgress } from '@/tauri/events';
import { toAppError } from '@/lib/errors';
import type {
  FaceMatch,
  FaceModelsStatus,
  FacePerson,
  FaceStatus,
  ImageRecord,
} from '@/lib/db/types';
import type { FaceEngine } from '@/lib/faces/engine';

export interface FaceModelFileState {
  installed: boolean;
  bytes: number;
  expectedBytes: number;
  license: string;
}

export interface FaceModelsState {
  /** Status has been read at least once (the UI can say "checking…" before). */
  checked: boolean;
  /** Both ONNX files are on disk, so the engine can be built. */
  ready: boolean;
  downloading: boolean;
  /** 0..1 across the two files. */
  progress: number;
  downloadedBytes: number;
  totalBytes: number;
  /** Per-file state, so Settings can show what is installed. */
  files: { detector: FaceModelFileState; recognizer: FaceModelFileState } | null;
  error: string | null;
}

export interface FacesState {
  enabled: boolean;
  status: FaceStatus | null;
  statusLoading: boolean;
  models: FaceModelsState;
  /** Webview engine is being created (sessions for both models). */
  engineLoading: boolean;
  engineReady: boolean;
  scanning: boolean;
  /** Photos analysed in this session, for the progress line. */
  sessionScanned: number;
  sessionFaces: number;
  people: FacePerson[];
  peopleLoading: boolean;
  /** Person whose photos are open. */
  openPersonId: string | null;
  openPersonName: string | null;
  personImages: ImageRecord[];
  personLoading: boolean;
  /** Face search results ("same person" photos). */
  results: FaceMatch[];
  resultsFaceId: string | null;
  resultsLoading: boolean;
  error: string | null;
  notice: string | null;
}

const MAX_SCAN_BATCH = 24;
/**
 * Photos pipelined at once. ONNX Runtime Web runs single-threaded here, so the
 * second worker only overlaps Rust-side decode + IPC with inference — the two
 * heaviest halves of a photo never queue behind each other.
 */
const SCAN_WORKERS = 2;

export const faces$ = observable<FacesState>({
  enabled: false,
  status: null,
  statusLoading: false,
  models: {
    checked: false,
    ready: false,
    downloading: false,
    progress: 0,
    downloadedBytes: 0,
    totalBytes: 0,
    files: null,
    error: null,
  },
  engineLoading: false,
  engineReady: false,
  scanning: false,
  sessionScanned: 0,
  sessionFaces: 0,
  people: [],
  peopleLoading: false,
  openPersonId: null,
  openPersonName: null,
  personImages: [],
  personLoading: false,
  results: [],
  resultsFaceId: null,
  resultsLoading: false,
  error: null,
  notice: null,
});

/** Engine is expensive to build (two ONNX sessions), so keep it around. */
let enginePromise: Promise<FaceEngine> | null = null;
/** Set by the UI to stop a running scan between photos. */
let scanCancelled = false;
/** Bytes streamed per model file during the current download. */
let downloadFileBytes: Record<string, number> = {};

function report(err: unknown): string {
  return toAppError(err).userMessage;
}

export function resetFaceEngine(): void {
  void enginePromise?.then((engine) => engine.dispose()).catch(() => undefined);
  enginePromise = null;
  faces$.engineReady.set(false);
}

/** Read the on-disk model status and mirror it into the store. */
export async function refreshFaceModels(): Promise<FaceModelsStatus | null> {
  try {
    const status = await commands.faceModelsStatus();
    applyModelsStatus(status);
    return status;
  } catch (err) {
    faces$.models.error.set(report(err));
    return null;
  }
}

function applyModelsStatus(status: FaceModelsStatus): void {
  faces$.models.checked.set(true);
  faces$.models.ready.set(status.ready);
  faces$.models.error.set(null);
  faces$.models.totalBytes.set(status.detector.expectedBytes + status.recognizer.expectedBytes);
  faces$.models.files.set({
    detector: {
      installed: status.detector.installed,
      bytes: status.detector.bytes,
      expectedBytes: status.detector.expectedBytes,
      license: status.detector.license,
    },
    recognizer: {
      installed: status.recognizer.installed,
      bytes: status.recognizer.bytes,
      expectedBytes: status.recognizer.expectedBytes,
      license: status.recognizer.license,
    },
  });
  const total = status.detector.expectedBytes + status.recognizer.expectedBytes;
  const downloaded = status.detector.bytes + status.recognizer.bytes;
  faces$.models.downloadedBytes.set(downloaded);
  // A partial/corrupt file counts as "not installed", so never show 100 % unless
  // both files match their expected size.
  faces$.models.progress.set(
    status.ready ? 1 : total > 0 ? Math.min(0.999, downloaded / total) : 0,
  );
}

/**
 * Fold a per-file download event into the two-file progress bar.
 *
 * Rust reports progress for the file it is streaming (`total` is that file's
 * size), so the bar used to run 0→100 % twice. Bytes of the file that already
 * finished are kept and the current file is added on top.
 */
function applyModelProgress(kind: string, downloaded: number, reportedTotal: number): void {
  downloadFileBytes[kind] = downloaded;
  const files = faces$.models.files.get();
  const total = faces$.models.totalBytes.get();
  if (total <= 0) {
    if (reportedTotal > 0) {
      faces$.models.progress.set(Math.min(0.999, downloaded / reportedTotal));
      faces$.models.downloadedBytes.set(downloaded);
    }
    return;
  }
  // Both halves: what this session already streamed, plus what the last status
  // snapshot says is on disk (the file that finished before this download).
  const bytesFor = (name: 'detector' | 'recognizer'): number =>
    Math.max(downloadFileBytes[name] ?? 0, files?.[name].bytes ?? 0);
  const bytes = Math.min(total, bytesFor('detector') + bytesFor('recognizer'));
  // Monotonic: a fresh event for the second file must not shrink the bar.
  const next = Math.max(faces$.models.downloadedBytes.get(), bytes);
  faces$.models.downloadedBytes.set(next);
  faces$.models.progress.set(Math.min(0.999, next / total));
}

/** Download the InsightFace buffalo_l models, streaming progress from Rust events. */
export async function downloadFaceModels(): Promise<boolean> {
  if (faces$.models.downloading.get()) return false;
  faces$.models.downloading.set(true);
  faces$.models.error.set(null);
  downloadFileBytes = {};
  let unlisten: (() => void) | undefined;
  try {
    unlisten = await listenFaceModelProgress((payload) => {
      if (payload.error) {
        faces$.models.error.set(payload.error);
        return;
      }
      applyModelProgress(payload.kind, payload.downloaded, payload.total);
    });
    const status = await commands.downloadFaceModels();
    applyModelsStatus(status);
    return status.ready;
  } catch (err) {
    faces$.models.error.set(report(err));
    return false;
  } finally {
    unlisten?.();
    faces$.models.downloading.set(false);
  }
}

/** Load both model files and build the ONNX sessions (once per session). */
export async function ensureFaceEngine(): Promise<FaceEngine> {
  if (enginePromise) return enginePromise;
  faces$.engineLoading.set(true);
  faces$.error.set(null);
  const pending = (async () => {
    const [detector, recognizer] = await Promise.all([
      commands.readFaceModel('detector'),
      commands.readFaceModel('recognizer'),
    ]);
    const { createFaceEngine } = await import('@/lib/faces/engine');
    return createFaceEngine({ detector, recognizer });
  })();
  enginePromise = pending;
  try {
    const engine = await pending;
    faces$.engineReady.set(true);
    return engine;
  } catch (err) {
    enginePromise = null;
    faces$.error.set(report(err));
    throw err;
  } finally {
    faces$.engineLoading.set(false);
  }
}

/**
 * Build the ONNX sessions for the files already on disk ("Load models").
 *
 * Purely local: no request is made. Returns false when the files are missing or
 * the sessions cannot be created; the error lands in `faces$.error`.
 */
export async function loadFaceEngine(): Promise<boolean> {
  if (faces$.engineReady.get()) return true;
  try {
    await ensureFaceEngine();
    return true;
  } catch {
    // ensureFaceEngine already published the message.
    return false;
  }
}

/** Drop the ONNX sessions and hand their memory (~40 MB) back to the app. */
export function unloadFaceEngine(): void {
  resetFaceEngine();
}

/**
 * Load a model the user already downloaded, without asking.
 *
 * Purely local: no request is made. Runs whenever the face surface opens and
 * the model files are already on disk, so a restart does not require a trip to
 * Settings before searching. Does not enable face search — it only builds the
 * ONNX sessions so they are ready when the user turns the feature on.
 */
export async function autoLoadFaceEngine(): Promise<boolean> {
  if (faces$.engineReady.get()) return true;
  // Read the switch first: it lives in the database and the user may have
  // turned face search on in the Settings window, which is a different
  // webview with its own state. Reading a stale `enabled` value left the
  // engine unloaded, so the People view could not search by face.
  await refreshFaceStatus();
  const models = await refreshFaceModels();
  if (!models?.ready) return false;
  if (!faces$.enabled.get()) return false;
  return loadFaceEngine();
}

/**
 * Ask the library window to build its face engine.
 *
 * The ONNX sessions live inside a webview, so the Settings window cannot
 * hand its own engine to the library window — each one builds its own. This
 * event is what makes "Load models" in Settings actually enable face search
 * in the People view.
 */
export async function requestFaceEngineLoad(): Promise<void> {
  try {
    const { emit } = await import('@tauri-apps/api/event');
    await emit(FACE_LOAD_ENGINE_EVENT);
  } catch {
    // Best-effort: outside Tauri there is no library window to talk to.
  }
}

export async function refreshFaceStatus(): Promise<void> {
  faces$.statusLoading.set(true);
  try {
    const status = await commands.getFaceStatus();
    faces$.status.set(status);
    faces$.enabled.set(status.enabled);
  } catch (err) {
    faces$.error.set(report(err));
  } finally {
    faces$.statusLoading.set(false);
  }
}

/** Master switch. Turning it off keeps the index; "Delete face index" wipes it. */
export async function setFaceSearchEnabled(enabled: boolean): Promise<void> {
  const previous = faces$.enabled.get();
  faces$.enabled.set(enabled);
  try {
    const status = await commands.setFaceSearchEnabled(enabled);
    faces$.status.set(status);
    if (enabled) {
      // Models already on disk? Build the sessions now so searching works
      // straight away; the files are never downloaded here.
      if (faces$.models.ready.get()) void loadFaceEngine();
    } else {
      // Off means "not using my photos": free the inference memory too.
      unloadFaceEngine();
    }
  } catch (err) {
    faces$.enabled.set(previous);
    faces$.error.set(report(err));
  }
}

export function stopFaceScan(): void {
  scanCancelled = true;
}

/**
 * Analyse photos until the index is complete (or the user stops).
 *
 * Each photo: downscaled data URL → detect → embed → store. Two photos are
 * pipelined so the Rust-side decode of the next photo overlaps the inference of
 * the current one; `analyze` itself stays serialised because ONNX Runtime Web
 * runs on one thread here.
 */
export async function startFaceScan(): Promise<void> {
  if (faces$.scanning.get()) return;
  if (!faces$.enabled.get()) {
    faces$.error.set('Enable face search first.');
    return;
  }
  scanCancelled = false;
  faces$.scanning.set(true);
  faces$.error.set(null);
  faces$.notice.set(null);
  faces$.sessionScanned.set(0);
  faces$.sessionFaces.set(0);
  try {
    if (!faces$.models.ready.get()) {
      // Never download behind the user's back: the model files are an explicit
      // choice (Settings → Face search → Download models).
      faces$.notice.set('face.modelsNeeded');
      return;
    }
    const engine = await ensureFaceEngine();

    // Inference is single-threaded, so only one analyze() may run at a time.
    let analyzeQueue: Promise<unknown> = Promise.resolve();
    const analyze = (source: string) => {
      const run = analyzeQueue.then(() => engine.analyze(source));
      analyzeQueue = run.catch(() => undefined);
      return run;
    };

    // A photo that cannot be analysed stays pending in SQLite, so remember it
    // here — otherwise the loop would pick the same broken photo forever.
    const skipped = new Set<string>();

    for (;;) {
      if (scanCancelled) break;
      const batch = (await commands.listImagesForFaceScan(MAX_SCAN_BATCH)).filter(
        (image) => !skipped.has(image.id),
      );
      if (batch.length === 0) break;
      let processed = 0;
      let cursor = 0;
      const worker = async (): Promise<void> => {
        for (;;) {
          if (scanCancelled) return;
          const index = cursor;
          cursor += 1;
          if (index >= batch.length) return;
          const image = batch[index];
          try {
            const source = await commands.getFaceScanSource(image.id);
            const found = await analyze(source);
            await commands.saveFaceScan(
              image.id,
              found.map((face) => ({
                x: face.x,
                y: face.y,
                w: face.w,
                h: face.h,
                detScore: face.detScore,
                embedding: face.embedding,
              })),
            );
            faces$.sessionFaces.set(faces$.sessionFaces.get() + found.length);
            faces$.sessionScanned.set(faces$.sessionScanned.get() + 1);
            processed += 1;
          } catch (err) {
            skipped.add(image.id);
            faces$.error.set(report(err));
          }
        }
      };
      await Promise.all(Array.from({ length: Math.min(SCAN_WORKERS, batch.length) }, worker));
      await refreshFaceStatus();
      // Nothing in this batch worked (unreadable files, or a broken engine):
      // stop instead of grinding through the same photos again.
      if (processed === 0) break;
    }

    await rebuildPeople({ quiet: true });
    faces$.notice.set(scanCancelled ? 'face.scanStopped' : 'face.scanDone');
  } catch (err) {
    faces$.error.set(report(err));
  } finally {
    faces$.scanning.set(false);
    void refreshFaceStatus();
  }
}

/** Re-cluster every stored face into People (keeps the names users gave). */
export async function rebuildPeople(options: { quiet?: boolean } = {}): Promise<void> {
  try {
    if (!faces$.enabled.get()) return;
    await commands.rebuildFacePeople();
    await loadPeople();
  } catch (err) {
    if (!options.quiet) faces$.error.set(report(err));
  }
}

export async function loadPeople(): Promise<void> {
  faces$.peopleLoading.set(true);
  try {
    const people = await commands.listFacePeople();
    faces$.people.set(people);
  } catch (err) {
    faces$.error.set(report(err));
  } finally {
    faces$.peopleLoading.set(false);
  }
}

let openPersonSeq = 0;

export async function openPerson(person: FacePerson): Promise<void> {
  const seq = ++openPersonSeq;
  faces$.openPersonId.set(person.id);
  faces$.openPersonName.set(person.name ?? '');
  faces$.personImages.set([]);
  faces$.personLoading.set(true);
  try {
    const images = await commands.getFacePersonImages(person.id, 200, 0);
    if (seq !== openPersonSeq) return;
    faces$.personImages.set(images);
  } catch (err) {
    if (seq !== openPersonSeq) return;
    faces$.error.set(report(err));
  } finally {
    if (seq === openPersonSeq) faces$.personLoading.set(false);
  }
}

export function closePerson(): void {
  openPersonSeq += 1;
  faces$.openPersonId.set(null);
  faces$.openPersonName.set(null);
  faces$.personImages.set([]);
}

export async function renamePerson(personId: string, name: string): Promise<boolean> {
  const trimmed = name.trim();
  if (trimmed.length === 0) {
    faces$.error.set('A person needs a name.');
    return false;
  }
  try {
    await commands.renameFacePerson(personId, trimmed);
    faces$.people.set(
      faces$.people
        .get()
        .map((person) => (person.id === personId ? { ...person, name: trimmed } : person)),
    );
    if (faces$.openPersonId.get() === personId) faces$.openPersonName.set(trimmed);
    return true;
  } catch (err) {
    faces$.error.set(report(err));
    return false;
  }
}

export async function deletePerson(personId: string): Promise<void> {
  try {
    await commands.deleteFacePerson(personId);
    if (faces$.openPersonId.get() === personId) closePerson();
    await loadPeople();
    await refreshFaceStatus();
  } catch (err) {
    faces$.error.set(report(err));
  }
}

/** "Show me every photo of this face." */
export async function searchByFaceId(faceId: string): Promise<void> {
  faces$.resultsLoading.set(true);
  faces$.resultsFaceId.set(faceId);
  faces$.error.set(null);
  try {
    const matches = await commands.searchByFaceId(faceId, undefined, 120);
    faces$.results.set(matches);
  } catch (err) {
    faces$.error.set(report(err));
  } finally {
    faces$.resultsLoading.set(false);
  }
}

export function clearFaceResults(): void {
  faces$.results.set([]);
  faces$.resultsFaceId.set(null);
  faces$.notice.set(null);
}

/** Wipe every face template, scan marker and person. Photos stay put. */
export async function clearFaceIndex(): Promise<void> {
  try {
    const status = await commands.clearFaceIndex();
    faces$.status.set(status);
    faces$.people.set([]);
    closePerson();
    clearFaceResults();
    faces$.sessionScanned.set(0);
    faces$.sessionFaces.set(0);
    faces$.notice.set('face.indexDeleted');
  } catch (err) {
    faces$.error.set(report(err));
  }
}
