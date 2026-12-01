//! QR photo-sharing state: hosts/joins a session, offers files as the sender
//! and tracks downloads as the receiver (Legend-State).
//!
//! The AlterSend sidecar runs as its own process, so the webview only ever
//! talks to it through the wrapped commands and the `qr-share-event` channel;
//! this store is the single place that keeps that state reactive.

import { observable } from '@legendapp/state';
import * as commands from '@/tauri/commands';
import { toAppError } from '@/lib/errors';
import type { QrDownloadRequest, QrOffer, QrShareEvent, QrShareSession } from '@/lib/db/types';

interface QrState {
  session: QrShareSession | null;
  /** Files offered by the local sender, when hosting. */
  offers: QrOffer[];
  /** Files advertised by a connected sender, when receiving. */
  incoming: QrOffer[];
  /** fileId -> 0..1 */
  progress: Record<string, number>;
  /** Paths that finished downloading. */
  downloaded: string[];
  busy: boolean;
  error: string | null;
  /** True once the sidecar has emitted `ready`. */
  ready: boolean;
}

export const qr$ = observable<QrState>({
  session: null,
  offers: [],
  incoming: [],
  progress: {},
  downloaded: [],
  busy: false,
  error: null,
  ready: false,
});

/** Host a new session and let the UI show its join code. */
export async function startHost(): Promise<void> {
  qr$.busy.set(true);
  qr$.error.set(null);
  try {
    qr$.session.set(await commands.qrShareHost());
  } catch (err) {
    qr$.error.set(toAppError(err).userMessage);
  } finally {
    qr$.busy.set(false);
  }
}

/** Join a session from its 64-hex-character code. */
export async function joinSession(topic: string): Promise<void> {
  if (!/^[0-9a-f]{64}$/i.test(topic)) {
    qr$.error.set('Invalid join code.');
    return;
  }
  qr$.error.set(null);
  try {
    qr$.session.set(await commands.qrShareJoin(topic));
  } catch (err) {
    qr$.error.set(toAppError(err).userMessage);
  }
}

/** Offer local files to the current session; rejected paths surface as an error. */
export async function shareFiles(paths: string[]): Promise<void> {
  qr$.error.set(null);
  try {
    const report = await commands.qrShareOffer(paths);
    if (report.rejected.length > 0) {
      qr$.error.set(report.rejected.join(', '));
    }
  } catch (err) {
    qr$.error.set(toAppError(err).userMessage);
  }
}

/** Download the selected incoming files into `targetDir`. */
export async function downloadSelected(fileIds: string[], targetDir: string): Promise<void> {
  const files: QrDownloadRequest[] = qr$.incoming
    .get()
    .filter((offer) => fileIds.includes(offer.id))
    .map((offer) => ({
      transferId: offer.transferId,
      fileId: offer.id,
      path: offer.path,
      name: offer.name,
      size: offer.size,
      targetDir,
    }));
  qr$.error.set(null);
  try {
    const report = await commands.qrShareDownload(files, targetDir);
    const saved: string[] = [];
    const failures: string[] = [];
    for (const result of report.files) {
      if (result.ok) {
        if (result.savedTo) saved.push(result.savedTo);
      } else {
        failures.push(result.message ?? result.fileName);
      }
    }
    if (saved.length > 0) {
      qr$.downloaded.set([...qr$.downloaded.get(), ...saved]);
    }
    if (failures.length > 0) {
      qr$.error.set(failures.join(', '));
    }
  } catch (err) {
    qr$.error.set(toAppError(err).userMessage);
  }
}

/** Leave the session and forget its state. */
export async function endSession(): Promise<void> {
  let failure: string | null = null;
  try {
    await commands.qrShareDisconnect();
  } catch (err) {
    failure = toAppError(err).userMessage;
  }
  resetQr();
  if (failure) qr$.error.set(failure);
}

/**
 * The sidecar's `transfer-ready` event (forwarded verbatim) announces the
 * offered files, each with its own `transferId`; the declared `QrShareEvent`
 * union does not model it yet, so it is narrowed here.
 */
interface TransferReadyOffer {
  id: string;
  transferId: string;
  name: string;
  path: string;
  size: number;
  kind: 'file' | 'text';
}

interface TransferReadyEventPayload {
  type: 'transfer-ready';
  transferId: string;
  files: TransferReadyOffer[];
}

/** Pure reducer for `qr-share-event` payloads. */
export function applyShareEvent(event: QrShareEvent): void {
  // The sidecar forwards its event kinds verbatim; `transfer-ready` (the offer
  // announcement) is not part of the declared `QrShareEvent` union yet, so it
  // is narrowed here before the known kinds are handled.
  if ((event as { type?: string }).type === 'transfer-ready') {
    const ready = event as unknown as TransferReadyEventPayload;
    const offers = ready.files.map((file) => ({
      id: file.id,
      transferId: file.transferId || ready.transferId,
      name: file.name,
      path: file.path,
      size: file.size,
      kind: file.kind,
    }));
    const byId = new Map(qr$.incoming.get().map((offer) => [offer.id, offer]));
    for (const offer of offers) byId.set(offer.id, offer);
    qr$.incoming.set([...byId.values()]);
    return;
  }
  if (event.type === 'status') {
    if (event.state === 'download-progress' && event.fileId && event.totalBytes) {
      qr$.progress[event.fileId].set(
        Math.min(1, Math.max(0, (event.bytesTransferred ?? 0) / event.totalBytes)),
      );
    }
    return;
  }
  if (event.type === 'role') {
    const session = qr$.session.get();
    if (session) qr$.session.role.set(event.role);
    return;
  }
  if (event.type === 'error') {
    qr$.error.set(event.message);
    return;
  }
  if (event.type === 'ready') {
    qr$.ready.set(true);
  }
}

/** Restore the initial defaults. */
export function resetQr(): void {
  qr$.session.set(null);
  qr$.offers.set([]);
  qr$.incoming.set([]);
  qr$.progress.set({});
  qr$.downloaded.set([]);
  qr$.busy.set(false);
  qr$.error.set(null);
  qr$.ready.set(false);
}
