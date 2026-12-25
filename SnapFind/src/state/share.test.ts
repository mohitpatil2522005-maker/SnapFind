import { beforeEach, describe, expect, it, vi } from 'vitest';

const startLanShare = vi.fn();
const stopLanShare = vi.fn();
const getLanShareStatus = vi.fn();

vi.mock('@/tauri/share', () => ({
  startLanShare: (...args: unknown[]) => startLanShare(...args),
  stopLanShare: (...args: unknown[]) => stopLanShare(...args),
  getLanShareStatus: (...args: unknown[]) => getLanShareStatus(...args),
}));

import {
  clearPendingSharePaths,
  haltStudioLanShare,
  launchStudioLanShare,
  setPendingSharePaths,
  setShareMode,
  share$,
} from './share';
import type { LanShareStatus } from '@/tauri/share';

describe('share state store', () => {
  beforeEach(() => {
    startLanShare.mockReset();
    stopLanShare.mockReset();
    getLanShareStatus.mockReset();
    share$.mode.set('cloud');
    share$.pendingPaths.set([]);
    share$.pendingTitle.set('');
    share$.lanStatus.set(null);
    share$.lanBusy.set(false);
    share$.lanError.set(null);
  });

  it('sets and clears pending share paths and mode', () => {
    setPendingSharePaths(['/a.jpg', '/b.cr2'], 'Wedding');
    expect(share$.pendingPaths.get()).toEqual(['/a.jpg', '/b.cr2']);
    expect(share$.pendingTitle.get()).toBe('Wedding');

    setShareMode('lan');
    expect(share$.mode.get()).toBe('lan');

    clearPendingSharePaths();
    expect(share$.pendingPaths.get()).toEqual([]);
    expect(share$.pendingTitle.get()).toBe('');
  });

  it('launches and halts Studio Local Wi-Fi share cleanly', async () => {
    const running: LanShareStatus = {
      running: true,
      url: 'http://192.168.1.12:47821/?t=tok',
      lanIp: '192.168.1.12',
      port: 47821,
      title: 'Wedding',
      studioName: 'Patil Studio',
      pinRequired: false,
      fileCount: 2,
      expiresAtMs: Date.now() + 3600_000,
      selections: [],
    };
    const stopped: LanShareStatus = {
      running: false,
      url: null,
      lanIp: null,
      port: null,
      title: '',
      studioName: null,
      pinRequired: false,
      fileCount: 0,
      expiresAtMs: null,
      selections: [],
    };

    startLanShare.mockResolvedValue(running);
    stopLanShare.mockResolvedValue(undefined);
    getLanShareStatus.mockResolvedValue(stopped);

    const res = await launchStudioLanShare({
      paths: ['/a.jpg', '/b.jpg'],
      title: 'Wedding',
      studioName: 'Patil Studio',
    });

    expect(startLanShare).toHaveBeenCalledWith({
      paths: ['/a.jpg', '/b.jpg'],
      title: 'Wedding',
      studioName: 'Patil Studio',
      pin: undefined,
      ttlMinutes: undefined,
    });
    expect(res?.running).toBe(true);
    expect(share$.lanStatus.get()?.url).toBe(running.url);
    expect(share$.lanBusy.get()).toBe(false);

    await haltStudioLanShare();
    expect(stopLanShare).toHaveBeenCalledTimes(1);
    expect(share$.lanStatus.get()?.running).toBe(false);
  });

  it('surfaces errors when LAN share fails to start', async () => {
    startLanShare.mockRejectedValue(new Error('No active Wi-Fi adapter'));

    const res = await launchStudioLanShare({ paths: ['/a.jpg'], title: 'Shoot' });
    expect(res).toBeNull();
    expect(share$.lanError.get()).toContain('No active Wi-Fi adapter');
    expect(share$.lanBusy.get()).toBe(false);
  });
});
