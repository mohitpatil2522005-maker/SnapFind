//! Face search state (Legend-State).
//!
//! Two halves that meet in the middle:
//!  · the *indexer* walks photos the Rust side says are not analysed yet, runs
//!    YuNet + SFace in the webview and stores the descriptors (`save_face_scan`),
//!  · the *browser* lists People, opens one, renames it, searches by a face.
//!
//! Face templates are biometric data, so the whole feature is opt-in
//! (`face_search_enabled`, default off) and "Delete face index" wipes it.

import { observable } from '@legendapp/state';
import * as commands from '@/tauri/commands';
import { listenFaceModelProgress } from '@/tauri/events';
import { toAppError } from '@/lib/errors';
import type {
  FaceMatch,
  FaceModelsStatus,
  FacePerson,
  FaceStatus,
  ImageRecord,
} from '@/lib/db/types';
import type { FaceEngine } from '@/lib/faces/engine';

export interface FaceModelsState {
  /** Both ONNX files are on disk. */
  ready: boolean;
  downloading: boolean;
  /** 0..1 across the two files. */
  progress: number;
  downloadedBytes: number;
  totalBytes: number;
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

export const faces$ = observable<FacesState>({
  enabled: false,
  status: null,
  statusLoading: false,
  models: {
    ready: false,
    downloading: false,
    progress: 0,
    downloadedBytes: 0,
    totalBytes: 0,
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
  faces$.models.ready.set(status.ready);
  faces$.models.totalBytes.set(status.yunet.expectedBytes + status.sface.expectedBytes);
  faces$.models.downloadedBytes.set(status.yunet.bytes + status.sface.bytes);
  if (status.ready) {
    faces$.models.progress.set(1);
  } else {
    const total = status.yunet.expectedBytes + status.sface.expectedBytes;
    faces$.models.progress.set(total > 0 ? (status.yunet.bytes + status.sface.bytes) / total : 0);
  }
}

/** Download YuNet + SFace (≈39 MB), streaming progress from Rust events. */
export async function downloadFaceModels(): Promise<boolean> {
  if (faces$.models.downloading.get()) return false;
  faces$.models.downloading.set(true);
  faces$.models.error.set(null);
  const unlisten = await listenFaceModelProgress((payload) => {
    if (payload.error) {
      faces$.models.error.set(payload.error);
      return;
    }
    const total = payload.total > 0 ? payload.total : faces$.models.totalBytes.get();
    if (total > 0) {
      // Two files: YuNet (232 KB) then SFace (39 MB); the event is per file, so
      // show the current file's share and let the final status settle it.
      faces$.models.progress.set(Math.min(1, payload.downloaded / total));
    }
    faces$.models.downloadedBytes.set(payload.downloaded);
  });
  try {
    const status = await commands.downloadFaceModels();
    applyModelsStatus(status);
    return status.ready;
  } catch (err) {
    faces$.models.error.set(report(err));
    return false;
  } finally {
    unlisten();
    faces$.models.downloading.set(false);
  }
}

/** Load both model files and build the ONNX sessions (once per session). */
export async function ensureFaceEngine(): Promise<FaceEngine> {
  if (enginePromise) return enginePromise;
  faces$.engineLoading.set(true);
  faces$.error.set(null);
  const pending = (async () => {
    const [yunet, sface] = await Promise.all([
      commands.readFaceModel('yunet'),
      commands.readFaceModel('sface'),
    ]);
    const { createFaceEngine } = await import('@/lib/faces/engine');
    return createFaceEngine({ yunet, sface });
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
 * Each photo: data URL → detect → embed → store.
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
      const ok = await downloadFaceModels();
      if (!ok) return;
    }
    const engine = await ensureFaceEngine();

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
      for (const image of batch) {
        if (scanCancelled) break;
        try {
          const dataUrl = await commands.getImageDataUrl(image.id);
          const found = await engine.analyze(dataUrl);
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
      await refreshFaceStatus();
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

export async function openPerson(person: FacePerson): Promise<void> {
  faces$.openPersonId.set(person.id);
  faces$.openPersonName.set(person.name ?? '');
  faces$.personImages.set([]);
  faces$.personLoading.set(true);
  try {
    const images = await commands.getFacePersonImages(person.id, 200, 0);
    faces$.personImages.set(images);
  } catch (err) {
    faces$.error.set(report(err));
  } finally {
    faces$.personLoading.set(false);
  }
}

export function closePerson(): void {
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
