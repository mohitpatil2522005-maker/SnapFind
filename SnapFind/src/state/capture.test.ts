import { describe, expect, it, vi, beforeEach } from 'vitest';

const mockApply = vi.fn();
const mockDismiss = vi.fn();
const mockSaveSmart = vi.fn();
const mockDiscardCaptured = vi.fn();
const mockCaptureScreenNow = vi.fn();
const mockGetCaptureSettings = vi.fn();

vi.mock('@/tauri/commands', () => ({
  applyFilenameSuggestion: (...args: unknown[]) => mockApply(...args),
  dismissSuggestion: (...args: unknown[]) => mockDismiss(...args),
  saveCapturedScreenshot: (...args: unknown[]) => mockSaveSmart(...args),
  discardCaptured: (...args: unknown[]) => mockDiscardCaptured(...args),
  captureScreenNow: (...args: unknown[]) => mockCaptureScreenNow(...args),
  getCaptureSettings: (...args: unknown[]) => mockGetCaptureSettings(...args),
}));

import {
  capture$,
  enqueueSuggestion,
  removePending,
  resetCaptureState,
  apply,
  dismiss,
  saveSmart,
  discardSmart,
  captureNow,
  loadSettings,
  refreshSettings,
} from '@/state/capture';

import type { CaptureRequest, ImageRecord } from '@/lib/db/types';

const createWatchRequest = (overrides: Partial<CaptureRequest> = {}): CaptureRequest => ({
  id: 'watch-1',
  origin: 'watch',
  imagePath: '/tmp/screenshot.png',
  tempPath: null,
  previewDataUrl: 'data:image/png;base64,abc',
  width: 800,
  height: 600,
  createdAt: Date.now(),
  source: 'screenshot',
  suggestions: [
    { name: 'receipt-starbucks', reason: 'Detected text: Starbucks', score: 0.9 },
    { name: 'receipt-2026-11-20', reason: 'Date detected', score: 0.7 },
  ],
  ocrText: 'Starbucks Coffee $5.50',
  analysisStatus: 'complete',
  ...overrides,
});

const createSmartRequest = (overrides: Partial<CaptureRequest> = {}): CaptureRequest => ({
  id: 'smart-1',
  origin: 'smart',
  imagePath: null,
  tempPath: '/tmp/capture.png',
  previewDataUrl: 'data:image/png;base64,def',
  width: 1024,
  height: 768,
  createdAt: Date.now(),
  source: 'smart-capture',
  suggestions: [
    { name: 'meeting-notes', reason: 'Detected text: Meeting', score: 0.85 },
    { name: 'whiteboard-2026-11-20', reason: 'Date detected', score: 0.65 },
  ],
  ocrText: 'Meeting notes for Q4',
  analysisStatus: 'complete',
  ...overrides,
});

describe('capture store', () => {
  beforeEach(() => {
    vi.resetAllMocks();
    resetCaptureState();
  });

  describe('enqueueSuggestion', () => {
    it('routes watch-origin requests to pending', () => {
      const req = createWatchRequest();
      enqueueSuggestion(req);
      expect(capture$.pending.get()).toHaveLength(1);
      expect(capture$.pending.get()[0].id).toBe('watch-1');
      expect(capture$.smart.get()).toBeNull();
    });

    it('routes smart-origin requests to smart', () => {
      const req = createSmartRequest();
      enqueueSuggestion(req);
      expect(capture$.smart.get()).toEqual(req);
      expect(capture$.pending.get()).toHaveLength(0);
    });

    it('clears error when enqueueing', () => {
      capture$.error.set('some error');
      enqueueSuggestion(createWatchRequest());
      expect(capture$.error.get()).toBeNull();
    });

    it('keeps one toast per file even when the watcher sees it three times', () => {
      // Windows fires Create + Modify(Name) + Modify(Data) while a screenshot is
      // still being written; each event used to arrive with a fresh id.
      for (const id of ['watch-a', 'watch-b', 'watch-c']) {
        enqueueSuggestion(
          createWatchRequest({
            id,
            imagePath: '/tmp/Screenshot 2026-11-23 073436.png',
            suggestions: [{ name: `screenshot-${id}`, reason: 'x', score: 0.5 }],
          }),
        );
      }

      const pending = capture$.pending.get();
      expect(pending).toHaveLength(1);
      // The newest request wins, so Apply/Dismiss talk to the live backend id.
      expect(pending[0].id).toBe('watch-c');
    });

    it('still stacks different screenshots, capped at three', () => {
      for (const id of ['a', 'b', 'c', 'd']) {
        enqueueSuggestion(createWatchRequest({ id, imagePath: `/tmp/shot-${id}.png` }));
      }

      const pending = capture$.pending.get();
      expect(pending).toHaveLength(3);
      expect(pending.map((request) => request.id)).toEqual(['b', 'c', 'd']);
    });
  });

  describe('background analysis updates', () => {
    it('patches a watch request in place instead of adding a toast', () => {
      enqueueSuggestion(
        createWatchRequest({
          id: 'watch-patch',
          analysisStatus: 'pending',
          ocrText: null,
          suggestions: [
            { name: 'screenshot-2026-11-20', reason: 'Captured 2026-11-20', score: 0.5 },
          ],
        }),
      );
      enqueueSuggestion(
        createWatchRequest({
          id: 'watch-patch',
          analysisStatus: 'complete',
          ocrText: 'Starbucks Coffee $5.50',
        }),
      );

      const pending = capture$.pending.get();
      expect(pending).toHaveLength(1);
      expect(pending[0].analysisStatus).toBe('complete');
      expect(pending[0].suggestions[0].name).toBe('receipt-starbucks');
    });

    it('upgrades a smart request in place and keeps its preview', () => {
      enqueueSuggestion(
        createSmartRequest({
          id: 'smart-patch',
          analysisStatus: 'pending',
          previewDataUrl: 'data:image/png;base64,kept',
          ocrText: null,
        }),
      );
      enqueueSuggestion(
        createSmartRequest({
          id: 'smart-patch',
          analysisStatus: 'failed',
          previewDataUrl: null,
          ocrText: null,
          suggestions: [
            { name: 'capture-2026-11-20', reason: 'Fallback capture name', score: 0.3 },
          ],
        }),
      );

      const smart = capture$.smart.get();
      expect(smart?.analysisStatus).toBe('failed');
      expect(smart?.previewDataUrl).toBe('data:image/png;base64,kept');
      expect(capture$.pending.get()).toHaveLength(0);
    });

    it('ignores late updates for settled requests', async () => {
      const req = createWatchRequest({ id: 'watch-settled' });
      enqueueSuggestion(req);
      await dismiss('watch-settled');

      enqueueSuggestion({ ...req, analysisStatus: 'complete' });

      expect(capture$.pending.get()).toHaveLength(0);
    });

    it('ignores late smart updates after save', async () => {
      const req = createSmartRequest({ id: 'smart-settled' });
      enqueueSuggestion(req);
      mockSaveSmart.mockResolvedValue({} as ImageRecord);
      await saveSmart('smart-settled', 'name');

      enqueueSuggestion({ ...req, analysisStatus: 'complete' });

      expect(capture$.smart.get()).toBeNull();
    });
  });

  describe('removePending', () => {
    it('removes the pending item by id', () => {
      const req1 = createWatchRequest({ id: 'watch-1', imagePath: '/tmp/one.png' });
      const req2 = createWatchRequest({ id: 'watch-2', imagePath: '/tmp/two.png' });
      enqueueSuggestion(req1);
      enqueueSuggestion(req2);
      expect(capture$.pending.get()).toHaveLength(2);

      removePending('watch-1');
      const pending = capture$.pending.get();
      expect(pending).toHaveLength(1);
      expect(pending[0].id).toBe('watch-2');
    });

    it('does nothing if id not found', () => {
      enqueueSuggestion(createWatchRequest({ id: 'watch-1' }));
      removePending('nonexistent');
      expect(capture$.pending.get()).toHaveLength(1);
    });
  });

  describe('apply', () => {
    it('calls applyFilenameSuggestion and removes pending item on success', async () => {
      const req = createWatchRequest({ id: 'watch-apply' });
      enqueueSuggestion(req);

      const mockRecord: ImageRecord = {
        id: 'img-1',
        deviceId: 'test-device',
        fileHash: 'hash1',
        filePath: '/photos/test.png',
        thumbnailPath: null,
        width: 800,
        height: 600,
        mimeType: 'image/png',
        fileSize: 1000,
        createdAt: Date.now(),
        modifiedAt: Date.now(),
        importedAt: Date.now(),
        source: 'screenshot',
        folder: null,
        metadata: null,
        isDeleted: false,
        deletedAt: null,
      };
      mockApply.mockResolvedValue(mockRecord);

      const result = await apply('watch-apply', 'custom-name');

      expect(mockApply).toHaveBeenCalledWith('watch-apply', 'custom-name');
      expect(capture$.pending.get()).toHaveLength(0);
      expect(result).toEqual(mockRecord);
    });

    it('sets error and rethrows on failure', async () => {
      const req = createWatchRequest({ id: 'watch-fail' });
      enqueueSuggestion(req);

      mockApply.mockRejectedValue(new Error('backend error'));

      await expect(apply('watch-fail', 'name')).rejects.toThrow('backend error');
      expect(capture$.error.get()).toBeTruthy();
    });
  });

  describe('dismiss', () => {
    it('calls dismissSuggestion and removes pending item', async () => {
      const req = createWatchRequest({ id: 'watch-dismiss' });
      enqueueSuggestion(req);

      await dismiss('watch-dismiss');

      expect(mockDismiss).toHaveBeenCalledWith('watch-dismiss');
      expect(capture$.pending.get()).toHaveLength(0);
    });

    it('sets error on failure', async () => {
      mockDismiss.mockRejectedValue(new Error('dismiss failed'));
      await dismiss('watch-1');
      expect(capture$.error.get()).toBeTruthy();
    });
  });

  describe('saveSmart', () => {
    it('calls saveCapturedScreenshot and clears smart', async () => {
      const req = createSmartRequest({ id: 'smart-save' });
      capture$.smart.set(req);

      const mockRecord: ImageRecord = {
        id: 'img-2',
        deviceId: 'test-device',
        fileHash: 'hash2',
        filePath: '/photos/smart.png',
        thumbnailPath: null,
        width: 1024,
        height: 768,
        mimeType: 'image/png',
        fileSize: 2000,
        createdAt: Date.now(),
        modifiedAt: Date.now(),
        importedAt: Date.now(),
        source: 'smart-capture',
        folder: null,
        metadata: null,
        isDeleted: false,
        deletedAt: null,
      };
      mockSaveSmart.mockResolvedValue(mockRecord);

      const result = await saveSmart('smart-save', 'my-smart-shot');

      expect(mockSaveSmart).toHaveBeenCalledWith('smart-save', 'my-smart-shot');
      expect(capture$.smart.get()).toBeNull();
      expect(result).toEqual(mockRecord);
    });
  });

  describe('discardSmart', () => {
    it('calls discardCaptured and clears smart', async () => {
      const req = createSmartRequest({ id: 'smart-discard' });
      capture$.smart.set(req);

      await discardSmart('smart-discard');

      expect(mockDiscardCaptured).toHaveBeenCalledWith('smart-discard');
      expect(capture$.smart.get()).toBeNull();
    });
  });

  describe('captureNow', () => {
    it('calls captureScreenNow and returns request', async () => {
      const mockReq = createSmartRequest({ id: 'smart-new' });
      mockCaptureScreenNow.mockResolvedValue(mockReq);

      const result = await captureNow();

      expect(mockCaptureScreenNow).toHaveBeenCalled();
      expect(result).toEqual(mockReq);
    });
  });

  describe('loadSettings / refreshSettings', () => {
    it('loadSettings sets settings and loading state', async () => {
      const mockSettings = {
        enabled: true,
        watchEnabled: true,
        smartCaptureEnabled: true,
        hotkey: 'Ctrl+Shift+S',
        watchedFolders: [],
        maxSuggestions: 3,
      };
      mockGetCaptureSettings.mockResolvedValue(mockSettings);

      await loadSettings();

      expect(mockGetCaptureSettings).toHaveBeenCalled();
      expect(capture$.settings.get()).toEqual(mockSettings);
      expect(capture$.settingsLoading.get()).toBe(false);
    });

    it('refreshSettings delegates to loadSettings', async () => {
      const mockSettings = {
        enabled: true,
        watchEnabled: false,
        smartCaptureEnabled: true,
        hotkey: 'Ctrl+S',
        watchedFolders: ['/pics'],
        maxSuggestions: 5,
      };
      mockGetCaptureSettings.mockResolvedValue(mockSettings);

      await refreshSettings();

      expect(mockGetCaptureSettings).toHaveBeenCalled();
      expect(capture$.settings.get()).toEqual(mockSettings);
    });
  });
});
