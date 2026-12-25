//! Photographer sharing state store (Legend-State): holds pending share paths,
//! active share mode, upload progress, and Studio Local Wi-Fi Browser Share state.

import { observable } from '@legendapp/state';
import { toAppError } from '@/lib/errors';
import {
  getLanShareStatus,
  startLanShare,
  stopLanShare,
  type GalleryUploadProgress,
  type LanShareStatus,
} from '@/tauri/share';

export type ShareMode = 'cloud' | 'lan' | 'offline';

export interface ShareState {
  mode: ShareMode;
  pendingPaths: string[];
  pendingTitle: string;
  pendingStudioName: string;
  pendingPin: string;
  uploadProgress: GalleryUploadProgress | null;
  lanStatus: LanShareStatus | null;
  lanBusy: boolean;
  lanError: string | null;
}

export const share$ = observable<ShareState>({
  mode: 'cloud',
  pendingPaths: [],
  pendingTitle: '',
  pendingStudioName: '',
  pendingPin: '',
  uploadProgress: null,
  lanStatus: null,
  lanBusy: false,
  lanError: null,
});

export function setPendingSharePaths(paths: string[], title = ''): void {
  share$.pendingPaths.set([...paths]);
  share$.pendingTitle.set(title);
}

export function clearPendingSharePaths(): void {
  share$.pendingPaths.set([]);
  share$.pendingTitle.set('');
}

export function setShareMode(mode: ShareMode): void {
  share$.mode.set(mode);
}

export async function refreshLanShareStatus(): Promise<void> {
  try {
    const status = await getLanShareStatus();
    share$.lanStatus.set(status);
  } catch {
    // Non-Tauri / mobile preview: keep current state.
  }
}

export async function launchStudioLanShare(params: {
  paths: string[];
  title: string;
  studioName?: string;
  pin?: string;
  ttlMinutes?: number;
}): Promise<LanShareStatus | null> {
  share$.lanBusy.set(true);
  share$.lanError.set(null);
  try {
    const status = await startLanShare(params);
    share$.lanStatus.set(status);
    return status;
  } catch (err) {
    share$.lanError.set(toAppError(err).userMessage);
    return null;
  } finally {
    share$.lanBusy.set(false);
  }
}

export async function haltStudioLanShare(): Promise<void> {
  share$.lanBusy.set(true);
  share$.lanError.set(null);
  try {
    await stopLanShare();
    await refreshLanShareStatus();
  } catch (err) {
    share$.lanError.set(toAppError(err).userMessage);
  } finally {
    share$.lanBusy.set(false);
  }
}
