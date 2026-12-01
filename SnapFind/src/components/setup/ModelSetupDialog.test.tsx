//! Model setup dialog: it lists every model honestly, downloads only the ones
//! with a verified source, and lets the user skip the one-time offer.

import { beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';

const commandsMock = vi.hoisted(() => ({
  getModelStatus: vi.fn(),
  saveModelChunk: vi.fn(async () => 0),
  faceModelsStatus: vi.fn(),
  downloadFaceModels: vi.fn(),
}));

vi.mock('@/tauri/commands', () => commandsMock);

vi.mock('@/tauri/events', () => ({
  FACE_LOAD_ENGINE_EVENT: 'face://load-engine',
  listenFaceModelProgress: vi.fn(async () => () => {}),
}));

import { I18nProvider } from '@/lib/i18n';
import { faces$ } from '@/state/faces';
import { modelDownloads } from '@/state/model-downloads';
import { ModelSetupDialog } from './ModelSetupDialog';

const CLIP_ID = 'clip-vit-base-patch16';

function modelStatus(id: string, installed = false) {
  return {
    id,
    displayName: id,
    totalBytes: 1_000,
    downloadedBytes: installed ? 1_000 : 0,
    installed,
    sourceUrl: null,
    downloadUrl: id === CLIP_ID ? 'https://example.test/clip.onnx' : null,
    license: '',
    downloadAvailable: id === CLIP_ID,
  };
}

function faceStatus(ready = false) {
  const file = (kind: string) => ({
    kind,
    installed: ready,
    bytes: ready ? 500 : 0,
    expectedBytes: 500,
    license: '',
    sourceUrl: '',
  });
  return { detector: file('detector'), recognizer: file('recognizer'), ready };
}

function renderDialog(onDismiss = vi.fn()) {
  render(
    <I18nProvider locale="en">
      <ModelSetupDialog open onDismiss={onDismiss} />
    </I18nProvider>,
  );
  return onDismiss;
}

describe('ModelSetupDialog', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    modelDownloads.set({});
    faces$.models.set({
      checked: false,
      ready: false,
      downloading: false,
      progress: 0,
      downloadedBytes: 0,
      totalBytes: 0,
      files: null,
      error: null,
    });
    commandsMock.getModelStatus.mockImplementation(async (id: string) => modelStatus(id));
    commandsMock.faceModelsStatus.mockResolvedValue(faceStatus(false));
    commandsMock.downloadFaceModels.mockResolvedValue(faceStatus(true));
  });

  it('lists every model and marks the unavailable one honestly', async () => {
    renderDialog();

    expect(await screen.findByText('Visual search (CLIP)')).toBeInTheDocument();
    expect(screen.getByText('Search by meaning (EmbeddingGemma)')).toBeInTheDocument();
    expect(screen.getByText('Face search (InsightFace)')).toBeInTheDocument();
    expect(screen.getByText('Not available in this build')).toBeInTheDocument();
  });

  it('does not start any download until the user asks', async () => {
    renderDialog();
    await screen.findByText('Visual search (CLIP)');
    await waitFor(() => expect(commandsMock.getModelStatus).toHaveBeenCalled());
    expect(commandsMock.downloadFaceModels).not.toHaveBeenCalled();
  });

  it('downloads the available models from Download all', async () => {
    const fetchMock = vi.fn(async () => ({
      ok: true,
      body: {
        getReader: () => {
          let sent = false;
          return {
            read: async () => {
              if (sent) return { done: true, value: undefined };
              sent = true;
              return { done: false, value: new Uint8Array([1, 2, 3]) };
            },
          };
        },
      },
    }));
    vi.stubGlobal('fetch', fetchMock);

    renderDialog();
    await screen.findByText('Visual search (CLIP)');
    fireEvent.click(screen.getByRole('button', { name: 'Download all' }));

    await waitFor(() => expect(commandsMock.downloadFaceModels).toHaveBeenCalledTimes(1));
    expect(fetchMock).toHaveBeenCalledWith(
      'https://example.test/clip.onnx',
      expect.objectContaining({ signal: expect.anything() }),
    );
    expect(await screen.findByText('All available models are installed.')).toBeInTheDocument();
  });

  it('closes and reports the skip decision', async () => {
    const onDismiss = renderDialog();
    await screen.findByText('Visual search (CLIP)');
    fireEvent.click(screen.getByRole('button', { name: 'Skip for now' }));
    expect(onDismiss).toHaveBeenCalledTimes(1);
  });
});
