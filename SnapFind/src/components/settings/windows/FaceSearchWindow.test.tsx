//! Face search settings window: the piece users could not find before. The model
//! files must be downloadable from Settings, an already-installed model must load
//! on its own (no trip to a "Load" button), and nothing may be downloaded without
//! an explicit click.

import { beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';

const faceModelsStatus = vi.fn();
const downloadFaceModels = vi.fn();
const readFaceModel = vi.fn();
const getFaceStatus = vi.fn();
const setFaceSearchEnabled = vi.fn();
const setSetting = vi.fn();
const listFacePeople = vi.fn();
const rebuildFacePeople = vi.fn();
const clearFaceIndex = vi.fn();
const listImagesForFaceScan = vi.fn();
const saveFaceScan = vi.fn();
const getFaceScanSource = vi.fn();

vi.mock('@/tauri/commands', () => ({
  faceModelsStatus: (...args: unknown[]) => faceModelsStatus(...args),
  downloadFaceModels: (...args: unknown[]) => downloadFaceModels(...args),
  readFaceModel: (...args: unknown[]) => readFaceModel(...args),
  getFaceStatus: (...args: unknown[]) => getFaceStatus(...args),
  setFaceSearchEnabled: (...args: unknown[]) => setFaceSearchEnabled(...args),
  setSetting: (...args: unknown[]) => setSetting(...args),
  listFacePeople: (...args: unknown[]) => listFacePeople(...args),
  rebuildFacePeople: (...args: unknown[]) => rebuildFacePeople(...args),
  clearFaceIndex: (...args: unknown[]) => clearFaceIndex(...args),
  listImagesForFaceScan: (...args: unknown[]) => listImagesForFaceScan(...args),
  saveFaceScan: (...args: unknown[]) => saveFaceScan(...args),
  getFaceScanSource: (...args: unknown[]) => getFaceScanSource(...args),
}));

vi.mock('@/tauri/events', () => ({
  FACE_LOAD_ENGINE_EVENT: 'face://load-engine',
  listenFaceModelProgress: () => Promise.resolve(() => undefined),
}));

const analyze = vi.fn();
const dispose = vi.fn();
vi.mock('@/lib/faces/engine', () => ({
  createFaceEngine: () => Promise.resolve({ analyze, dispose }),
}));

import { I18nProvider } from '@/lib/i18n';
import { faces$, resetFaceEngine } from '@/state/faces';
import { FaceSearchWindow } from './FaceSearchWindow';

const status = {
  enabled: true,
  threshold: 0.36,
  totalImages: 20,
  scannedImages: 8,
  pendingImages: 12,
  faces: 9,
  people: 3,
};

const ready = {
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

const missing = {
  detector: { ...ready.detector, installed: false, bytes: 0 },
  recognizer: { ...ready.recognizer, installed: false, bytes: 0 },
  ready: false,
};

function renderWindow() {
  return render(
    <I18nProvider locale="en">
      <FaceSearchWindow focusId={null} />
    </I18nProvider>,
  );
}

describe('face search settings window', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    resetFaceEngine();
    faceModelsStatus.mockResolvedValue(missing);
    getFaceStatus.mockResolvedValue(status);
    setFaceSearchEnabled.mockResolvedValue(status);
    setSetting.mockResolvedValue(undefined);
    readFaceModel.mockResolvedValue(new ArrayBuffer(8));
    listFacePeople.mockResolvedValue([]);
    rebuildFacePeople.mockResolvedValue({
      threshold: 0.36,
      people: 0,
      facesGrouped: 0,
      facesAlone: 0,
    });
    clearFaceIndex.mockResolvedValue({ ...status, faces: 0, people: 0, scannedImages: 0 });
    listImagesForFaceScan.mockResolvedValue([]);
    analyze.mockResolvedValue([]);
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
  });

  it('offers the download in Settings and never downloads on its own', async () => {
    renderWindow();

    const download = await screen.findByTestId('face-download-models');
    expect(downloadFaceModels).not.toHaveBeenCalled();

    fireEvent.click(download);
    await waitFor(() => expect(downloadFaceModels).toHaveBeenCalledTimes(1));
  });

  it('offers a Load button for files that are already on disk', async () => {
    faceModelsStatus.mockResolvedValue(ready);
    getFaceStatus.mockResolvedValue({ ...status, enabled: false });
    renderWindow();

    // Settings does not build a second engine on its own (the library window
    // already loaded one); it shows what is installed and lets the user load.
    const load = await screen.findByTestId('face-load-models');
    expect(screen.getByText(/Installed/)).toBeInTheDocument();
    expect(readFaceModel).not.toHaveBeenCalled();
    expect(downloadFaceModels).not.toHaveBeenCalled();

    fireEvent.click(load);

    await waitFor(() => expect(readFaceModel).toHaveBeenCalledTimes(2));
    expect(await screen.findByTestId('face-unload-models')).toBeInTheDocument();
  });

  it('loads the engine when the user turns face search on', async () => {
    faceModelsStatus.mockResolvedValue(ready);
    getFaceStatus.mockResolvedValue({ ...status, enabled: false });
    setFaceSearchEnabled.mockResolvedValue({ ...status, enabled: true });
    renderWindow();

    fireEvent.click(await screen.findByRole('switch', { name: 'Search photos by face' }));

    // The switch is the opt-in: with the files present, searching should work
    // right away instead of asking for a second click.
    await waitFor(() => expect(readFaceModel).toHaveBeenCalledTimes(2));
    expect(await screen.findByTestId('face-unload-models')).toBeInTheDocument();
  });

  it('keeps analysis disabled until both model files are present', async () => {
    renderWindow();

    const scan = await screen.findByTestId('face-scan');
    await waitFor(() => expect(scan).toBeDisabled());
    expect(screen.getByText(/Download the face models first/)).toBeInTheDocument();
  });

  it('turns the opt-in switch on', async () => {
    getFaceStatus.mockResolvedValue({ ...status, enabled: false });
    renderWindow();
    await screen.findByText('Search photos by face');

    fireEvent.click(screen.getAllByRole('switch')[0]);
    await waitFor(() => expect(setFaceSearchEnabled).toHaveBeenCalledWith(true));
  });

  it('asks twice before wiping the face index', async () => {
    renderWindow();

    const clear = await screen.findByTestId('face-clear-index');
    fireEvent.click(clear);
    expect(clearFaceIndex).not.toHaveBeenCalled();
    fireEvent.click(clear);

    await waitFor(() => expect(clearFaceIndex).toHaveBeenCalledTimes(1));
  });
});
