//! QR transfer over the AlterSend sidecar.

import { invoke } from '@tauri-apps/api/core';
import type {
  QrDownloadReport,
  QrDownloadRequest,
  QrOfferReport,
  QrShareSession,
} from '@/lib/db/types';

// ---------------------------------------------------------------------------
// QR sharing (AlterSend sidecar)
// ---------------------------------------------------------------------------

export function qrShareHost(): Promise<QrShareSession> {
  return invoke<QrShareSession>('qr_share_host');
}

export function qrShareJoin(topic: string): Promise<QrShareSession> {
  return invoke<QrShareSession>('qr_share_join', { topic });
}

export function qrShareOffer(paths: string[]): Promise<QrOfferReport> {
  return invoke<QrOfferReport>('qr_share_offer', { paths });
}

export function qrShareDownload(
  files: QrDownloadRequest[],
  targetDir: string,
): Promise<QrDownloadReport> {
  return invoke<QrDownloadReport>('qr_share_download', { files, targetDir });
}

export function qrShareDisconnect(): Promise<void> {
  return invoke<void>('qr_share_disconnect');
}

export function qrSharePause(fileId: string): Promise<void> {
  return invoke<void>('qr_share_pause', { fileId });
}

export function qrShareStatus(): Promise<QrShareSession> {
  return invoke<QrShareSession>('qr_share_status');
}
