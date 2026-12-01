import { selectChunkSize, chunkCount, chunkRange } from './chunker.js';
import { Bitmap } from './bitmap.js';
import { IntegrityError } from './errors.js';
import { PEER_SILENCE_TIMEOUT_MS, PROGRESS_INTERVAL_MS, PROGRESS_STEP_BYTES } from './constants.js';
import { Timeout } from './timeout.js';
export class ReceiverSession {
    writer;
    channel;
    opts;
    size = 0;
    chunkSize = 0;
    bitmap = null;
    receivedBytes = 0;
    reportedBytes = 0;
    reportedAt = 0;
    transferId;
    settled = false;
    cancelling = false;
    settle;
    done;
    tail = Promise.resolve();
    silence;
    constructor(writer, channel, opts) {
        this.writer = writer;
        this.channel = channel;
        this.opts = opts;
        this.transferId = opts.transferId ?? null;
        const silenceMs = opts.stallTimeoutMs ?? PEER_SILENCE_TIMEOUT_MS;
        this.silence = new Timeout(silenceMs, () => this.enqueue(() => this.fail(new Error(`No data from sender for ${silenceMs}ms`))));
        this.done = new Promise((resolve, reject) => {
            this.settle = { resolve, reject };
        });
        this.done.catch(() => { });
        this.channel.onMessage((message) => {
            this.restartSilenceTimer();
            this.onMessage(message);
        });
        this.channel.onChunk((header, data) => {
            this.restartSilenceTimer();
            this.enqueue(() => this.onChunk(header, data));
        });
        this.restartSilenceTimer();
    }
    restartSilenceTimer() {
        if (this.settled)
            return;
        this.silence.restart();
    }
    enqueue(task) {
        this.tail = this.tail.then(task).catch((err) => this.fail(err));
    }
    receive() {
        return this.done;
    }
    get received() {
        return this.bitmap;
    }
    onMessage(message) {
        if (message.type === 'start') {
            if (this.transferId === null)
                this.transferId = message.transferId;
            else if (message.transferId !== this.transferId)
                return;
            this.enqueue(() => this.onStart(message.size, message.chunkSize));
            return;
        }
        if (this.transferId === null || message.transferId !== this.transferId)
            return;
        switch (message.type) {
            case 'complete':
                this.enqueue(() => this.onComplete());
                break;
            case 'cancel':
                this.enqueue(() => this.fail(new Error(message.reason ?? 'Transfer cancelled by sender'), {
                    notifyPeer: false
                }));
                break;
        }
    }
    isValidGeometry(size, chunkSize) {
        return Number.isSafeInteger(size) && size >= 0 && chunkSize === selectChunkSize(size);
    }
    async onStart(size, chunkSize) {
        if (this.settled || this.cancelling)
            return;
        if (!this.isValidGeometry(size, chunkSize)) {
            throw new IntegrityError(`Rejected transfer geometry: size=${size} chunkSize=${chunkSize}`);
        }
        const expected = this.opts.expectedSize;
        if (expected !== undefined && size !== expected) {
            throw new IntegrityError(`Sender announced ${size} bytes, expected ${expected}`);
        }
        if (this.bitmap) {
            if (size !== this.size || chunkSize !== this.chunkSize) {
                throw new IntegrityError(`Sender re-announced ${size}/${chunkSize} mid-transfer`);
            }
            this.channel.send({
                type: 'need',
                transferId: this.transferId,
                indices: this.bitmap.missing()
            });
            return;
        }
        this.size = size;
        this.chunkSize = chunkSize;
        const total = chunkCount(size, chunkSize);
        try {
            this.bitmap = this.opts.resumeBits
                ? Bitmap.deserialize(total, this.opts.resumeBits)
                : new Bitmap(total);
        }
        catch (err) {
            throw new IntegrityError(`Resume state does not match this file: ${err instanceof Error ? err.message : String(err)}`);
        }
        for (let i = 0; i < total; i++) {
            if (this.bitmap.get(i))
                this.receivedBytes += chunkRange(i, size, chunkSize).length;
        }
        await this.writer.allocate(size);
        this.channel.send({
            type: 'need',
            transferId: this.transferId,
            indices: this.bitmap.missing()
        });
    }
    async onChunk(header, data) {
        if (this.settled || this.cancelling)
            return;
        if (header.transferId !== this.transferId)
            return;
        const bitmap = this.bitmap;
        if (!bitmap)
            return;
        if (!Number.isInteger(header.index) || header.index < 0 || header.index >= bitmap.size) {
            throw new Error(`Chunk index ${header.index} out of range`);
        }
        if (bitmap.get(header.index))
            return;
        const { offset, length } = chunkRange(header.index, this.size, this.chunkSize);
        if (data.length !== length) {
            throw new Error(`Chunk ${header.index} length ${data.length}, expected ${length}`);
        }
        await this.writer.write(offset, data);
        bitmap.set(header.index);
        this.receivedBytes += length;
        this.opts.onChunkWritten?.(bitmap);
        this.reportProgress(bitmap.allSet());
    }
    reportProgress(force) {
        if (!force && this.receivedBytes === this.reportedBytes)
            return;
        const step = this.opts.progressStepBytes ?? PROGRESS_STEP_BYTES;
        const now = Date.now();
        const interval = this.opts.progressIntervalMs ?? PROGRESS_INTERVAL_MS;
        const steppedEnough = this.receivedBytes - this.reportedBytes >= step;
        const waitedEnough = now - this.reportedAt >= interval;
        if (!force && !steppedEnough && !waitedEnough)
            return;
        this.reportedBytes = this.receivedBytes;
        this.reportedAt = now;
        this.opts.onProgress?.(this.receivedBytes, this.size);
    }
    async onComplete() {
        if (this.settled || this.cancelling)
            return;
        this.silence.stop();
        const bitmap = this.bitmap;
        if (!bitmap)
            throw new Error('Received complete before start');
        if (!bitmap.allSet()) {
            throw new Error(`Transfer incomplete: ${bitmap.count()}/${bitmap.size} chunks`);
        }
        const savedTo = await this.writer.finalize();
        this.settled = true;
        this.silence.stop();
        try {
            this.channel.send({ type: 'ack', transferId: this.transferId, savedTo });
        }
        catch { }
        this.settle.resolve(savedTo);
    }
    cancel(reason = 'Transfer cancelled') {
        if (this.settled || this.cancelling)
            return;
        this.cancelling = true;
        this.silence.stop();
        this.enqueue(() => this.fail(new Error(reason)));
    }
    async fail(err, { notifyPeer = true } = {}) {
        if (this.settled)
            return;
        this.settled = true;
        this.silence.stop();
        if (notifyPeer && this.transferId !== null) {
            try {
                this.channel.send({ type: 'cancel', transferId: this.transferId, reason: err.message });
            }
            catch { }
        }
        try {
            await this.writer.abort();
        }
        catch { }
        this.settle.reject(err);
    }
}
