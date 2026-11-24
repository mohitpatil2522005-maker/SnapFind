import { beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';

const faceModelsStatus = vi.fn();
const downloadFaceModels = vi.fn();
const getFaceStatus = vi.fn();
const setFaceSearchEnabled = vi.fn();
const listFacePeople = vi.fn();
const getFacePersonImages = vi.fn();
const renameFacePerson = vi.fn();
const deleteFacePerson = vi.fn();
const searchByFaceId = vi.fn();
const rebuildFacePeople = vi.fn();
const clearFaceIndex = vi.fn();
const getImageDataUrl = vi.fn();

vi.mock('@/tauri/commands', () => ({
  faceModelsStatus: (...args: unknown[]) => faceModelsStatus(...args),
  downloadFaceModels: (...args: unknown[]) => downloadFaceModels(...args),
  getFaceStatus: (...args: unknown[]) => getFaceStatus(...args),
  setFaceSearchEnabled: (...args: unknown[]) => setFaceSearchEnabled(...args),
  listFacePeople: (...args: unknown[]) => listFacePeople(...args),
  getFacePersonImages: (...args: unknown[]) => getFacePersonImages(...args),
  renameFacePerson: (...args: unknown[]) => renameFacePerson(...args),
  deleteFacePerson: (...args: unknown[]) => deleteFacePerson(...args),
  searchByFaceId: (...args: unknown[]) => searchByFaceId(...args),
  rebuildFacePeople: (...args: unknown[]) => rebuildFacePeople(...args),
  clearFaceIndex: (...args: unknown[]) => clearFaceIndex(...args),
  getImageDataUrl: (...args: unknown[]) => getImageDataUrl(...args),
  getFaceScanSource: (...args: unknown[]) => getImageDataUrl(...args),
  readFaceModel: () => Promise.reject(new Error('no backend')),
  getThumbnail: () => Promise.resolve('data:image/jpeg;base64,AAAA'),
  setSetting: () => Promise.resolve(undefined),
}));

vi.mock('@/tauri/events', () => ({
  listenFaceModelProgress: () => Promise.resolve(() => undefined),
  listenFaceLoadEngine: () => Promise.resolve(() => undefined),
}));

import { I18nProvider } from '@/lib/i18n';
import type { FacePerson, ImageRecord } from '@/lib/db/types';
import { faces$ } from '@/state/faces';
import { FacesView } from './FacesView';

const status = {
  enabled: false,
  threshold: 0.36,
  totalImages: 12,
  scannedImages: 3,
  pendingImages: 9,
  faces: 5,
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

const person: FacePerson = {
  id: 'p1',
  name: null,
  kind: 'auto',
  faces: 4,
  images: 3,
  coverFaceId: 'f1',
  coverImageId: 'img1',
  cover: { id: 'f1', imageId: 'img1', x: 0.1, y: 0.1, w: 0.2, h: 0.2, detScore: 0.9 },
};

function photo(id: string): ImageRecord {
  return {
    id,
    deviceId: 'device',
    fileHash: id,
    filePath: `/photos/${id}.jpg`,
    thumbnailPath: null,
    width: 100,
    height: 100,
    mimeType: 'image/jpeg',
    fileSize: 1,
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

function renderView() {
  return render(
    <I18nProvider locale="en">
      <FacesView onOpenImage={() => undefined} />
    </I18nProvider>,
  );
}

describe('people & faces view', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    faceModelsStatus.mockResolvedValue(modelsReady);
    getFaceStatus.mockResolvedValue(status);
    setFaceSearchEnabled.mockResolvedValue({ ...status, enabled: true });
    listFacePeople.mockResolvedValue([person]);
    getFacePersonImages.mockResolvedValue([photo('a')]);
    renameFacePerson.mockResolvedValue(undefined);
    deleteFacePerson.mockResolvedValue(undefined);
    searchByFaceId.mockResolvedValue([]);
    rebuildFacePeople.mockResolvedValue({
      threshold: 0.36,
      people: 1,
      facesGrouped: 4,
      facesAlone: 0,
    });
    clearFaceIndex.mockResolvedValue({ ...status, faces: 0, people: 0 });
    getImageDataUrl.mockResolvedValue('data:image/jpeg;base64,AAAA');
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

  it('starts with the opt-in explanation while face search is off', async () => {
    renderView();
    expect(await screen.findByText('People & faces')).toBeInTheDocument();
    expect(screen.getByText(/Face search is off/)).toBeInTheDocument();
    expect(screen.queryByTestId('scan-faces')).not.toBeInTheDocument();
  });

  it('turns face search on from the switch', async () => {
    renderView();
    await screen.findByText('People & faces');
    fireEvent.click(screen.getByRole('switch', { name: 'Search photos by face' }));

    await waitFor(() => expect(setFaceSearchEnabled).toHaveBeenCalledWith(true));
    expect(await screen.findByTestId('scan-faces')).toBeInTheDocument();
    expect(screen.getByText(/3 of 12 photos analysed/)).toBeInTheDocument();
  });

  it('shows the model download button until both files are present', async () => {
    faceModelsStatus.mockResolvedValue({
      ...modelsReady,
      detector: { ...modelsReady.detector, installed: false, bytes: 0 },
      ready: false,
    });
    getFaceStatus.mockResolvedValue({ ...status, enabled: true });
    renderView();

    const download = await screen.findByTestId('download-face-models');
    expect(screen.getByText(/Download models/)).toBeInTheDocument();
    fireEvent.click(download);
    await waitFor(() => expect(downloadFaceModels).toHaveBeenCalledTimes(1));
  });

  it('lists people and opens one to show their photos', async () => {
    getFaceStatus.mockResolvedValue({ ...status, enabled: true });
    renderView();

    const card = await screen.findByTestId('person-card');
    expect(screen.getByText('Unnamed person')).toBeInTheDocument();
    expect(screen.getByText('3 photos')).toBeInTheDocument();
    fireEvent.click(card);

    await waitFor(() => expect(getFacePersonImages).toHaveBeenCalledWith('p1', 200, 0));
    expect(await screen.findByText('a.jpg')).toBeInTheDocument();
  });

  it('renames a person from their card', async () => {
    getFaceStatus.mockResolvedValue({ ...status, enabled: true });
    renderView();

    fireEvent.click(await screen.findByTestId('person-card'));
    const field = await screen.findByLabelText('Person name');
    fireEvent.change(field, { target: { value: 'Asha' } });
    fireEvent.click(screen.getByTestId('save-person-name'));

    await waitFor(() => expect(renameFacePerson).toHaveBeenCalledWith('p1', 'Asha'));
  });

  it('deletes a person', async () => {
    getFaceStatus.mockResolvedValue({ ...status, enabled: true });
    renderView();

    fireEvent.click(await screen.findByTestId('person-card'));
    fireEvent.click(await screen.findByTestId('delete-person'));

    await waitFor(() => expect(deleteFacePerson).toHaveBeenCalledWith('p1'));
  });

  it('asks twice before deleting the whole face index', async () => {
    getFaceStatus.mockResolvedValue({ ...status, enabled: true });
    renderView();

    const button = await screen.findByTestId('clear-face-index');
    fireEvent.click(button);
    expect(clearFaceIndex).not.toHaveBeenCalled();
    fireEvent.click(button);

    await waitFor(() => expect(clearFaceIndex).toHaveBeenCalledTimes(1));
  });

  it('re-groups with a stricter same-person threshold', async () => {
    getFaceStatus.mockResolvedValue({ ...status, enabled: true });
    renderView();

    const slider = await screen.findByTestId('face-threshold');
    fireEvent.change(slider, { target: { value: '0.5' } });
    fireEvent.click(screen.getByTestId('apply-threshold'));

    await waitFor(() => expect(rebuildFacePeople).toHaveBeenCalled());
  });

  it('re-reads the model state when the window regains focus', async () => {
    getFaceStatus.mockResolvedValue({ ...status, enabled: true });
    renderView();
    await screen.findByTestId('scan-faces');
    const readsBefore = faceModelsStatus.mock.calls.length;

    // The Settings window may have downloaded the models meanwhile.
    fireEvent.focus(window);

    await waitFor(() => expect(faceModelsStatus.mock.calls.length).toBeGreaterThan(readsBefore));
  });

  it('says so when a face search finds no other photos', async () => {
    getFaceStatus.mockResolvedValue({ ...status, enabled: true });
    faces$.resultsFaceId.set('f1');
    renderView();

    // An empty result used to hide the whole section, so pressing a face chip
    // looked like nothing happened.
    expect(await screen.findByText('No other photos of this face yet.')).toBeInTheDocument();
  });

  it('re-groups people from the indexer card', async () => {
    getFaceStatus.mockResolvedValue({ ...status, enabled: true });
    renderView();

    fireEvent.click(await screen.findByTestId('rebuild-people'));
    await waitFor(() => expect(rebuildFacePeople).toHaveBeenCalledTimes(1));
  });
});
