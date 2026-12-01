import { getFileName } from './utils.js';
export function getDownloadFailureMessage(event) {
    return event.message ?? `Download failed for ${event.fileName}`;
}
export function createDownloadStatusEvent(event) {
    const { transferId, fileId, totalBytes, bytesTransferred, message, resumable, cancelled, pausable } = event;
    return {
        file: event.fileName,
        path: event.sourcePath,
        savedTo: event.targetPath,
        resumable,
        cancelled,
        pausable,
        transferId,
        fileId,
        totalBytes,
        bytesTransferred,
        message
    };
}
export function createDownloadStartEvent(event) {
    return {
        ...createDownloadStatusEvent(event),
        bytesTransferred: 0
    };
}
export function createPeerDownloadStatusEvent(message, session) {
    return {
        peer: session.peerKey,
        file: message.fileName,
        path: 'path' in message ? message.path : undefined,
        savedTo: 'savedTo' in message ? message.savedTo : undefined,
        transferId: message.transferId,
        fileId: message.fileId,
        totalBytes: 'totalBytes' in message ? message.totalBytes : undefined,
        bytesTransferred: 'bytesTransferred' in message ? message.bytesTransferred : undefined,
        message: 'message' in message ? message.message : undefined,
        paused: 'paused' in message ? message.paused : undefined
    };
}
export function createDownloadRequestMessage(event) {
    return {
        type: 'download-request',
        transferId: event.transferId,
        fileId: event.fileId,
        fileName: event.fileName,
        path: event.sourcePath,
        totalBytes: event.totalBytes
    };
}
export function createDownloadProgressMessage(event) {
    return {
        type: 'download-progress',
        transferId: event.transferId,
        fileId: event.fileId,
        fileName: event.fileName,
        bytesTransferred: event.bytesTransferred ?? 0,
        totalBytes: event.totalBytes
    };
}
export function createDownloadCompleteMessage(event) {
    return {
        type: 'download-complete',
        transferId: event.transferId,
        fileId: event.fileId,
        fileName: event.fileName,
        savedTo: event.targetPath
    };
}
export function createDownloadFailedMessage(event) {
    return {
        type: 'download-failed',
        transferId: event.transferId,
        fileId: event.fileId,
        fileName: event.fileName,
        message: getDownloadFailureMessage(event),
        paused: event.cancelled === true
    };
}
export class DownloadReporter {
    callbacks;
    targetPath;
    totalBytes;
    pausable;
    base;
    constructor({ file, callbacks, targetPath, totalBytes, pausable = false }) {
        this.callbacks = callbacks;
        this.targetPath = targetPath;
        this.totalBytes = totalBytes;
        this.pausable = pausable;
        this.base = {
            transferId: file.transferId,
            fileId: file.fileId,
            fileName: file.name ?? getFileName(file.path),
            sourcePath: file.path,
            targetPath,
            totalBytes
        };
    }
    started() {
        this.callbacks.onFileStart({ ...this.base, pausable: this.pausable, bytesTransferred: 0 });
    }
    progressed(bytesTransferred) {
        this.callbacks.onFileProgress({ ...this.base, bytesTransferred });
    }
    completed(savedTo = this.targetPath) {
        this.callbacks.onFileComplete({
            ...this.base,
            targetPath: savedTo,
            bytesTransferred: this.totalBytes
        });
    }
    failed(message, extra = {}) {
        this.callbacks.onFileError({ ...this.base, message, ...extra });
        return { ok: false, message, ...extra };
    }
}
