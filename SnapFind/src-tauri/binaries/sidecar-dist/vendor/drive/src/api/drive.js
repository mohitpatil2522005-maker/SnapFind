import nodePath from '../../../../port/path.js';
import { SenderSession } from '../engine/sender.js';
import { ReceiverSession } from '../engine/receiver.js';
import { DiskReader } from '../adapters/disk-reader.js';
import { DiskWriter } from '../adapters/disk-writer.js';
const { basename, join } = nodePath;
function onAbort(signal, cancel) {
    if (!signal)
        return () => { };
    if (signal.aborted) {
        cancel();
        return () => { };
    }
    signal.addEventListener('abort', cancel);
    return () => signal.removeEventListener('abort', cancel);
}
export async function sendFile(path, channel, opts = {}) {
    const reader = new DiskReader(path);
    const sender = new SenderSession(reader, channel, {
        transferId: opts.transferId ?? String(Math.random()),
        name: opts.name ?? basename(path),
        highWaterMark: opts.highWaterMark,
        onProgress: opts.onProgress
    });
    const release = onAbort(opts.signal, () => sender.cancel('Transfer cancelled', { notifyPeer: opts.notifyPeerOnCancel !== false }));
    try {
        return await sender.start();
    }
    finally {
        release();
        await reader.close();
    }
}
export function receiveFile(targetPath, channel, opts = {}) {
    const writer = new DiskWriter(targetPath, { overwrite: opts.overwrite });
    const receiver = new ReceiverSession(writer, channel, {
        transferId: opts.transferId,
        expectedSize: opts.expectedSize,
        resumeBits: opts.resumeBits,
        onProgress: opts.onProgress,
        onChunkWritten: opts.onChunkWritten
    });
    const release = onAbort(opts.signal, () => {
        receiver.cancel();
    });
    return receiver.receive().finally(release);
}
export class Drive {
    receiveDir;
    constructor(receiveDir) {
        this.receiveDir = receiveDir;
    }
    send(filePath, channel, opts = {}) {
        return sendFile(filePath, channel, opts);
    }
    receive(name, channel, opts = {}) {
        return receiveFile(join(this.receiveDir, name), channel, opts);
    }
}
