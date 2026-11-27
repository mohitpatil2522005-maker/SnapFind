import { beforeEach, describe, expect, it, vi } from 'vitest';

const cmdFaceModelsStatus = vi.fn();
const cmdDownloadFaceModels = vi.fn();
const cmdReadFaceModel = vi.fn();
const cmdGetFaceStatus = vi.fn();
const cmdSetFaceSearchEnabled = vi.fn();
const cmdListImagesForFaceScan = vi.fn();
const cmdSaveFaceScan = vi.fn();
const cmdGetImageDataUrl = vi.fn();
const cmdGetFaceScanSource = vi.fn();
const cmdSearchByFaceId = vi.fn();
const cmdRebuildFacePeople = vi.fn();
const cmdListFacePeople = vi.fn();
const cmdGetFacePersonImages = vi.fn();
const cmdRenameFacePerson = vi.fn();
const cmdDeleteFacePerson = vi.fn();
const cmdClearFaceIndex = vi.fn();

vi.mock('@/tauri/commands', () => ({
  faceModelsStatus: (...args: unknown[]) => cmdFaceModelsStatus(...args),
  downloadFaceModels: (...args: unknown[]) => cmdDownloadFaceModels(...args),
  readFaceModel: (...args: unknown[]) => cmdReadFaceModel(...args),
  getFaceStatus: (...args: unknown[]) => cmdGetFaceStatus(...args),
  setFaceSearchEnabled: (...args: unknown[]) => cmdSetFaceSearchEnabled(...args),
  listImagesForFaceScan: (...args: unknown[]) => cmdListImagesForFaceScan(...args),
  saveFaceScan: (...args: unknown[]) => cmdSaveFaceScan(...args),
  getImageDataUrl: (...args: unknown[]) => cmdGetImageDataUrl(...args),
  getFaceScanSource: (...args: unknown[]) => cmdGetFaceScanSource(...args),
  searchByFaceId: (...args: unknown[]) => cmdSearchByFaceId(...args),
  rebuildFacePeople: (...args: unknown[]) => cmdRebuildFacePeople(...args),
  listFacePeople: (...args: unknown[]) => cmdListFacePeople(...args),
  getFacePersonImages: (...args: unknown[]) => cmdGetFacePersonImages(...args),
  renameFacePerson: (...args: unknown[]) => cmdRenameFacePerson(...args),
  deleteFacePerson: (...args: unknown[]) => cmdDeleteFacePerson(...args),
  clearFaceIndex: (...args: unknown[]) => cmdClearFaceIndex(...args),
}));

const progressHandler = vi.fn();
vi.mock('@/tauri/events', () => ({
  FACE_LOAD_ENGINE_EVENT: 'face://load-engine',
  listenFaceModelProgress: (handler: (payload: unknown) => void) => {
    progressHandler.mockImplementation(handler);
    return Promise.resolve(() => undefined);
  },
}));

const analyze = vi.fn();
const dispose = vi.fn();
const createFaceEngine = vi.fn();
vi.mock('@/lib/faces/engine', () => ({
  createFaceEngine: (...args: unknown[]) => createFaceEngine(...args),
}));

import {
  autoLoadFaceEngine,
  clearFaceIndex,
  deletePerson,
  downloadFaceModels,
  faces$,
  loadPeople,
  openPerson,
  refreshFaceModels,
  renamePerson,
  resetFaceEngine,
  searchByFaceId,
  setFaceSearchEnabled,
  startFaceScan,
  stopFaceScan,
} from './faces';
import type { FaceStatus, ImageRecord } from '@/lib/db/types';

function image(id: string): ImageRecord {
  return {
    id,
    deviceId: 'device',
    fileHash: `hash-${id}`,
    filePath: `/photos/${id}.jpg`,
    thumbnailPath: null,
    width: 800,
    height: 600,
    mimeType: 'image/jpeg',
    fileSize: 1234,
    createdAt: 1,
    modifiedAt: 1,
    importedAt: 1,
    source: 'folder',
    folder: '/photos',
    metadata: null,
    isDeleted: false,
    deletedAt: null,
  };
}

const baseStatus: FaceStatus = {
  enabled: true,
  threshold: 0.36,
  totalImages: 10,
  scannedImages: 4,
  pendingImages: 6,
  faces: 7,
  people: 2,
};

const modelsReady = {
  detector: {
    kind: 'detector',
    installed: true,
    bytes: 16_923_827,
    expectedBytes: 16_923_827,
    license: 'InsightFace MIT',
    sourceUrl: 'https://example.test/scrfd_10g.onnx',
  },
  recognizer: {
    kind: 'recognizer',
    installed: true,
    bytes: 174_383_860,
    expectedBytes: 174_383_860,
    license: 'InsightFace MIT',
    sourceUrl: 'https://example.test/arcface_w600k_r50.onnx',
  },
  ready: true,
};

const modelsMissing = {
  detector: { ...modelsReady.detector, installed: false, bytes: 0 },
  recognizer: { ...modelsReady.recognizer, installed: false, bytes: 0 },
  ready: false,
};

const person = {
  id: 'p1',
  name: null,
  kind: 'auto',
  faces: 3,
  images: 2,
  coverFaceId: 'f1',
  coverImageId: 'img1',
  cover: null,
};

describe('face search state', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    resetFaceEngine();
    faces$.set({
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
    createFaceEngine.mockResolvedValue({ analyze, dispose });
    analyze.mockResolvedValue([
      {
        x: 0.1,
        y: 0.2,
        w: 0.3,
        h: 0.3,
        detScore: 0.9,
        embedding: [0.1, 0.2],
      },
    ]);
    cmdGetImageDataUrl.mockResolvedValue('data:image/jpeg;base64,AAAA');
    cmdGetFaceScanSource.mockResolvedValue('data:image/jpeg;base64,AAAA');
    cmdSaveFaceScan.mockResolvedValue(['face-1']);
  });

  it('mirrors the on-disk model status into the store', async () => {
    cmdFaceModelsStatus.mockResolvedValue(modelsMissing);
    await refreshFaceModels();
    expect(faces$.models.ready.get()).toBe(false);
    expect(faces$.models.totalBytes.get()).toBe(16_923_827 + 174_383_860);
    expect(faces$.models.progress.get()).toBe(0);
  });

  it('downloads the models and reports progress from the Rust event', async () => {
    cmdDownloadFaceModels.mockImplementation(async () => {
      progressHandler({
        kind: 'recognizer',
        downloaded: 500,
        total: 1000,
        done: false,
        error: null,
      });
      progressHandler({
        kind: 'recognizer',
        downloaded: 1000,
        total: 1000,
        done: true,
        error: null,
      });
      return modelsReady;
    });

    const ok = await downloadFaceModels();

    expect(ok).toBe(true);
    expect(faces$.models.downloading.get()).toBe(false);
    expect(faces$.models.ready.get()).toBe(true);
    expect(faces$.models.progress.get()).toBe(1);
  });

  it('keeps the download error visible', async () => {
    cmdDownloadFaceModels.mockRejectedValue(new Error('network down'));
    expect(await downloadFaceModels()).toBe(false);
    expect(faces$.models.error.get()).toBeTruthy();
  });

  it('refuses to scan while face search is off', async () => {
    await startFaceScan();
    expect(faces$.error.get()).toMatch(/Enable/);
    expect(cmdListImagesForFaceScan).not.toHaveBeenCalled();
  });

  it('analyses every pending photo, stores the faces and rebuilds People', async () => {
    faces$.enabled.set(true);
    faces$.models.ready.set(true);
    cmdGetFaceStatus.mockResolvedValue({ ...baseStatus, scannedImages: 10, pendingImages: 0 });
    cmdListImagesForFaceScan.mockResolvedValueOnce([image('a'), image('b')]).mockResolvedValue([]);
    cmdRebuildFacePeople.mockResolvedValue({
      threshold: 0.36,
      people: 1,
      facesGrouped: 2,
      facesAlone: 0,
    });
    cmdListFacePeople.mockResolvedValue([person]);

    await startFaceScan();

    expect(cmdSaveFaceScan).toHaveBeenCalledTimes(2);
    expect(cmdSaveFaceScan).toHaveBeenCalledWith('a', [
      { x: 0.1, y: 0.2, w: 0.3, h: 0.3, detScore: 0.9, embedding: [0.1, 0.2] },
    ]);
    expect(faces$.sessionScanned.get()).toBe(2);
    expect(faces$.sessionFaces.get()).toBe(2);
    expect(cmdRebuildFacePeople).toHaveBeenCalledTimes(1);
    expect(faces$.people.get()).toHaveLength(1);
    expect(faces$.notice.get()).toBe('face.scanDone');
    expect(faces$.scanning.get()).toBe(false);
  });

  it("asks for the download instead of downloading behind the user's back", async () => {
    faces$.enabled.set(true);
    cmdListImagesForFaceScan.mockResolvedValue([]);
    cmdGetFaceStatus.mockResolvedValue(baseStatus);

    await startFaceScan();

    // Biometric models are an explicit choice: no automatic download, and no
    // photo is touched until the files are on disk.
    expect(cmdDownloadFaceModels).not.toHaveBeenCalled();
    expect(cmdListImagesForFaceScan).not.toHaveBeenCalled();
    expect(faces$.notice.get()).toBe('face.modelsNeeded');
  });

  it('loads a model that is already installed without downloading it', async () => {
    cmdFaceModelsStatus.mockResolvedValue(modelsReady);
    cmdGetFaceStatus.mockResolvedValue({ ...baseStatus, enabled: true });

    expect(await autoLoadFaceEngine()).toBe(true);

    expect(cmdDownloadFaceModels).not.toHaveBeenCalled();
    expect(cmdReadFaceModel).toHaveBeenCalledTimes(2);
    expect(faces$.engineReady.get()).toBe(true);
  });

  it('does not load a model while face search is off', async () => {
    cmdFaceModelsStatus.mockResolvedValue(modelsReady);
    cmdGetFaceStatus.mockResolvedValue({ ...baseStatus, enabled: false });

    expect(await autoLoadFaceEngine()).toBe(false);
    expect(cmdReadFaceModel).not.toHaveBeenCalled();
  });

  it('reports the two files in one progress bar instead of 0→100 % twice', async () => {
    cmdFaceModelsStatus.mockResolvedValue(modelsMissing);
    await refreshFaceModels();
    let halfwayProgress = 0;
    cmdDownloadFaceModels.mockImplementation(async () => {
      progressHandler({
        kind: 'detector',
        downloaded: 16_923_827,
        total: 16_923_827,
        done: true,
        error: null,
      });
      progressHandler({
        kind: 'recognizer',
        downloaded: 500,
        total: 1_000,
        done: false,
        error: null,
      });
      halfwayProgress = faces$.models.progress.get();
      return modelsReady;
    });

    await downloadFaceModels();
    // ArcFace half way carries the finished SCRFD file, so the bar does not jump
    // back to ~0 % for the second file.
    const halfway = (16_923_827 + 500) / (16_923_827 + 174_383_860);
    expect(halfwayProgress).toBeCloseTo(halfway, 3);
    expect(faces$.models.progress.get()).toBe(1);
  });

  it('skips a photo that cannot be read instead of looping forever', async () => {
    faces$.enabled.set(true);
    faces$.models.ready.set(true);
    cmdGetFaceStatus.mockResolvedValue(baseStatus);
    cmdListImagesForFaceScan.mockResolvedValue([image('broken')]);
    cmdGetFaceScanSource.mockRejectedValue(new Error('cannot read'));
    cmdRebuildFacePeople.mockResolvedValue({
      threshold: 0.36,
      people: 0,
      facesGrouped: 0,
      facesAlone: 0,
    });
    cmdListFacePeople.mockResolvedValue([]);

    await startFaceScan();

    // One batch, one failure, then the loop stops (the photo stays pending).
    expect(cmdListImagesForFaceScan).toHaveBeenCalledTimes(1);
    expect(faces$.error.get()).toBeTruthy();
    expect(faces$.scanning.get()).toBe(false);
  });

  it('stops a scan when the user presses Stop', async () => {
    faces$.enabled.set(true);
    faces$.models.ready.set(true);
    cmdGetFaceStatus.mockResolvedValue(baseStatus);
    cmdListImagesForFaceScan.mockImplementation(async () => {
      stopFaceScan();
      return [image('a')];
    });
    cmdRebuildFacePeople.mockResolvedValue({
      threshold: 0.36,
      people: 0,
      facesGrouped: 0,
      facesAlone: 0,
    });
    cmdListFacePeople.mockResolvedValue([]);

    await startFaceScan();

    expect(cmdSaveFaceScan).not.toHaveBeenCalled();
    expect(faces$.notice.get()).toBe('face.scanStopped');
  });

  it('turns the switch on, and rolls back when the backend refuses', async () => {
    cmdSetFaceSearchEnabled.mockResolvedValue({ ...baseStatus, enabled: true });
    await setFaceSearchEnabled(true);
    expect(faces$.enabled.get()).toBe(true);

    cmdSetFaceSearchEnabled.mockRejectedValue(new Error('database busy'));
    await setFaceSearchEnabled(false);
    expect(faces$.enabled.get()).toBe(true);
    expect(faces$.error.get()).toBeTruthy();
  });

  it('renames a person, trimming the text', async () => {
    cmdRenameFacePerson.mockResolvedValue(undefined);
    faces$.people.set([{ ...person }]);

    expect(await renamePerson('p1', '  Asha  ')).toBe(true);
    expect(cmdRenameFacePerson).toHaveBeenCalledWith('p1', 'Asha');
    expect(faces$.people.get()[0].name).toBe('Asha');

    expect(await renamePerson('p1', '   ')).toBe(false);
    expect(faces$.error.get()).toBeTruthy();
  });

  it('opens a person and loads their photos', async () => {
    cmdGetFacePersonImages.mockResolvedValue([image('a')]);
    await openPerson({ ...person, name: 'Asha' });

    expect(faces$.openPersonId.get()).toBe('p1');
    expect(faces$.openPersonName.get()).toBe('Asha');
    expect(faces$.personImages.get()).toHaveLength(1);
  });

  it('deletes a person and closes the open card', async () => {
    cmdDeleteFacePerson.mockResolvedValue(undefined);
    cmdListFacePeople.mockResolvedValue([]);
    cmdGetFaceStatus.mockResolvedValue(baseStatus);
    faces$.openPersonId.set('p1');

    await deletePerson('p1');

    expect(cmdDeleteFacePerson).toHaveBeenCalledWith('p1');
    expect(faces$.openPersonId.get()).toBeNull();
    expect(faces$.people.get()).toEqual([]);
  });

  it('searches the photos of one face', async () => {
    cmdSearchByFaceId.mockResolvedValue([
      { faceId: 'f2', imageId: 'img2', similarity: 0.62, image: image('img2') },
    ]);

    await searchByFaceId('f1');

    expect(faces$.results.get()).toHaveLength(1);
    expect(faces$.resultsFaceId.get()).toBe('f1');
    expect(faces$.results.get()[0].similarity).toBeCloseTo(0.62);
  });

  it('wipes the index and the local view of it', async () => {
    cmdClearFaceIndex.mockResolvedValue({ ...baseStatus, faces: 0, people: 0, scannedImages: 0 });
    faces$.people.set([{ ...person }]);
    faces$.results.set([{ faceId: 'f', imageId: 'i', similarity: 0.5, image: image('i') }]);
    faces$.openPersonId.set('p1');

    await clearFaceIndex();

    expect(faces$.people.get()).toEqual([]);
    expect(faces$.results.get()).toEqual([]);
    expect(faces$.openPersonId.get()).toBeNull();
    expect(faces$.notice.get()).toBe('face.indexDeleted');
  });

  it('loads the people list', async () => {
    cmdListFacePeople.mockResolvedValue([{ ...person }]);
    await loadPeople();
    expect(faces$.people.get()).toHaveLength(1);
  });
});
