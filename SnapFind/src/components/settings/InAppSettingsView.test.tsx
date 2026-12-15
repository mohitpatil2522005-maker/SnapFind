//! In-app Settings is the mobile surface for the same spec pages as the
//! standalone settings window: the hub groups (Search & AI / Library / App /
//! Advanced) with privacy badges, and each option opens the embedded page
//! inside the main window — no second OS window.

import { describe, expect, it, vi, beforeEach } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/react';

vi.mock('@/components/auth/AuthProvider', () => ({
  useAuth: () => ({
    status: 'unlocked',
    email: 'mohit@snapfind.app',
    busy: false,
    error: null,
    notice: null,
    configMissing: false,
    signIn: vi.fn(),
    signUp: vi.fn(),
    signOut: vi.fn(),
    continueLocally: vi.fn(),
    exitLocalOnly: vi.fn(),
    resendVerification: vi.fn(),
    checkVerification: vi.fn(),
    clearError: vi.fn(),
    backToSignIn: vi.fn(),
  }),
}));

vi.mock('@/lib/use-theme', () => ({
  useTheme: () => ({ theme: 'dark', resolved: 'dark', setTheme: vi.fn(), toggleTheme: vi.fn() }),
}));

vi.mock('@/tauri/settings-windows', () => ({
  openSettingsWindow: vi.fn(async () => undefined),
}));

vi.mock('@/tauri/commands', () => ({
  getStats: vi.fn(async () => ({ totalImages: 8022, ocrDone: 8018, ocrPending: 0, ocrFailed: 4 })),
  getThumbnailCacheStats: vi.fn(async () => ({ bytes: 142000000, files: 1200 })),
  listSearchFolders: vi.fn(async () => [{ folder: 'C:/Photos/Screenshots', count: 890 }]),
  getSettings: vi.fn(async () => ({})),
  setSetting: vi.fn(async () => undefined),
  getModelStatus: vi.fn(async () => ({ downloaded: false, totalBytes: 0, downloadedBytes: 0 })),
  getOcrLanguageSuggestions: vi.fn(async () => ['en']),
  setSearchHotkey: vi.fn(async () => undefined),
  rebuildImageGroups: vi.fn(async () => ({
    imagesGrouped: 0,
    groupsCreated: 0,
    groupsKept: 0,
    imagesSkipped: 0,
  })),
  saveModelChunk: vi.fn(async () => 0),
  cancelModelDownload: vi.fn(async () => undefined),
  clearThumbnailCache: vi.fn(async () => undefined),
  rebuildSearchIndex: vi.fn(async () => undefined),
  removeWatchedFolder: vi.fn(async () => undefined),
  importFolder: vi.fn(async () => undefined),
  openDataFolder: vi.fn(async () => undefined),
  openLog: vi.fn(async () => undefined),
  getAppPaths: vi.fn(async () => ({ dataDir: 'C:/data', logFile: 'C:/data/logs/snapfind.log' })),
}));

vi.mock('@/tauri/events', () => ({
  listenEmbeddingProgress: () => Promise.resolve(() => undefined),
  listenModelDownloadProgress: () => Promise.resolve(() => undefined),
}));

// Heavy pages (ONNX engine / model-setup dialog chains) are stubbed: this
// suite proves navigation and page identity, not their internals.
vi.mock('./windows/FaceSearchWindow', () => ({
  FaceSearchWindow: () => <div>Face search settings page</div>,
}));
vi.mock('./windows/AdvancedWindow', () => ({
  AdvancedWindow: () => <div>Advanced settings page</div>,
}));

vi.mock('@tauri-apps/api/app', () => ({
  getVersion: vi.fn(async () => '0.2.0'),
}));

import { I18nProvider } from '@/lib/i18n';
import { InAppSettingsView, type InAppSettingsSection } from './InAppSettingsView';
import type { UseOcrQueue } from '@/hooks/use-ocr';

const mockOcr: UseOcrQueue = {
  progress: null,
  queue: { pending: 0, processing: 0, done: 8018, failed: 4, isRunning: false, isPaused: false },
  error: null,
  failures: [{ imageId: 'img-1', filePath: 'C:/Photos/broken.jpg', error: 'Unreadable EXIF' }],
  start: vi.fn(async () => undefined),
  pause: vi.fn(async () => undefined),
  resume: vi.fn(async () => undefined),
  retryFailed: vi.fn(async () => undefined),
  refresh: vi.fn(async () => undefined),
  refreshFailures: vi.fn(async () => undefined),
};

function renderSettings(initialSection?: InAppSettingsSection) {
  return render(
    <I18nProvider locale="en">
      <InAppSettingsView
        initialSection={initialSection}
        gridCompact={false}
        onChangeGridCompact={vi.fn()}
        ocr={mockOcr}
      />
    </I18nProvider>,
  );
}

describe('InAppSettingsView', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('renders the spec hub groups with privacy badges and grid density', async () => {
    renderSettings('hub');
    expect(screen.getByTestId('inapp-settings-hub')).toBeInTheDocument();
    expect(screen.getByTestId('badge-visual')).toHaveTextContent('On this PC');
    expect(screen.getByTestId('badge-faces')).toHaveTextContent('On this PC');
    expect(screen.getByTestId('badge-advanced')).toHaveTextContent('Optional');
    expect(screen.getAllByText('Visual search').length).toBeGreaterThan(0);
    expect(screen.getByText('Grid Density')).toBeInTheDocument();
  });

  it('opens the embedded Visual search page and returns to the hub', async () => {
    renderSettings('hub');
    fireEvent.click(screen.getAllByText('Visual search')[0]);
    expect(await screen.findByText('Search by what images look like')).toBeInTheDocument();
    expect(screen.getAllByText('Group look-alike photos').length).toBeGreaterThan(0);

    fireEvent.click(screen.getByRole('button', { name: 'All settings' }));
    expect(screen.getByTestId('inapp-settings-hub')).toBeInTheDocument();
  });

  it('renders a deep-linked section directly', async () => {
    renderSettings('faces');
    expect(await screen.findByText('Face search settings page')).toBeInTheDocument();
  });
});
