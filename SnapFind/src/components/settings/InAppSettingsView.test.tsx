import { describe, expect, it, vi, beforeEach } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/react';
import { I18nProvider } from '@/lib/i18n';
import { InAppSettingsView } from './InAppSettingsView';
import type { UseOcrQueue } from '@/hooks/use-ocr';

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

vi.mock('@/tauri/commands', () => ({
  getStats: vi.fn(async () => ({ totalImages: 8022, ocrDone: 8018, ocrPending: 0, ocrFailed: 4 })),
  getThumbnailCacheStats: vi.fn(async () => ({ bytes: 142000000, files: 1200 })),
  listSearchFolders: vi.fn(async () => [{ folder: 'C:/Photos/Screenshots', count: 890 }]),
  getSettings: vi.fn(async () => ({})),
  setSetting: vi.fn(async () => undefined),
  getModelStatus: vi.fn(async () => ({ downloaded: false, totalBytes: 0, downloadedBytes: 0 })),
  getSemanticStatus: vi.fn(async () => ({
    enabled: false,
    keyConfigured: false,
    meaningEnabled: false,
    visualEnabled: false,
    rerankEnabled: false,
    textModel: 'jina-embeddings-v5-text-small',
    imageModel: 'jina-embeddings-v5-omni-nano',
    rerankerModel: 'jina-reranker-v3.5',
    textIndexed: 0,
    imageIndexed: 0,
    pending: 0,
    failed: 0,
    isRunning: false,
    isPaused: false,
    lastError: null,
  })),
  clearThumbnailCache: vi.fn(async () => undefined),
  rebuildSearchIndex: vi.fn(async () => undefined),
  removeWatchedFolder: vi.fn(async () => undefined),
  setSearchHotkey: vi.fn(async () => undefined),
  openDataFolder: vi.fn(async () => undefined),
  openLog: vi.fn(async () => undefined),
}));

vi.mock('@/tauri/events', () => ({
  listenEmbeddingProgress: () => Promise.resolve(() => undefined),
}));

vi.mock('@tauri-apps/api/app', () => ({
  getVersion: vi.fn(async () => '0.2.0'),
}));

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

function renderSettings(initialSection?: 'hub' | 'ai' | 'ocr' | 'security') {
  return render(
    <I18nProvider locale="en">
      <InAppSettingsView
        initialSection={initialSection}
        gridCompact={false}
        onChangeGridCompact={vi.fn()}
        onImportFolder={vi.fn()}
        ocr={mockOcr}
      />
    </I18nProvider>,
  );
}

describe('InAppSettingsView', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('renders the Settings Hub profile card, grouped rows, and Sign Out CTA', async () => {
    renderSettings('hub');
    expect(screen.getByTestId('inapp-settings-hub')).toBeInTheDocument();
    expect(screen.getAllByText('mohit@snapfind.app').length).toBeGreaterThan(0);
    expect(screen.getAllByText('App Lock & Privacy').length).toBeGreaterThan(0);
    expect(screen.getAllByText('AI Ranking (Jina AI)').length).toBeGreaterThan(0);
    expect(screen.getByRole('button', { name: 'Sign Out' })).toBeInTheDocument();
  });

  it('navigates between sub-screens inside the main app without popup windows', () => {
    renderSettings('hub');
    fireEvent.click(screen.getAllByText('App Lock & Privacy')[0]);
    expect(screen.getByText('Require Login / Biometric Unlock on Open')).toBeInTheDocument();
    expect(screen.getByText('On-Device SQLite Encryption Active')).toBeInTheDocument();

    fireEvent.click(screen.getAllByText('Local OCR & Languages')[0]);
    expect(screen.getByText('Minimum OCR Confidence')).toBeInTheDocument();

    fireEvent.click(screen.getAllByText('Smart Capture, Theme & About')[0]);
    expect(screen.getByText('Detect new screenshots automatically')).toBeInTheDocument();
  });
});
