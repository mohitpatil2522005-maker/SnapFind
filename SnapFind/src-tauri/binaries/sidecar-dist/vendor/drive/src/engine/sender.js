import { selectChunkSize, chunkCount, chunkRange } from './chunker.js';
import { PEER_SILENCE_TIMEOUT_MS, PROGRESS_STEP_BYTES } from './constants.js';
import { Timeout } from './timeout.js';
const DEFAULT_HIGH_WATER = 8 * 1024 * 1024;
export class SenderSession {
    reader;
    channel;
    opts;
    highWater;
    done;
    settleWaiters = [];
    size = 0;
    chunkSize = 0;
    totalChunks = 0;
    started = false;
    announced = false;
    sending = false;
    settled = false;
    ackTimeout;
    settle;
    constructor(reader, channel, opts) {
        this.reader = reader;
        this.channel = channel;
        this.opts = opts;
        this.highWater = opts.highWaterMark ?? DEFAULT_HIGH_WATER;
        if (!Number.isFinite(this.highWater) || this.highWater < 0) {
            throw new RangeError('highWaterMark must be a finite non-negative number');
        }
        this.done = new Promise((resolve, reject) => {
            this.settle = { resolve, reject };
        });
        const ackMs = opts.ackTimeoutMs ?? PEER_SILENCE_TIMEOUT_MS;
        this.ackTimeout = new Timeout(ackMs, () => this.fail(new Error(`Receiver did not acknowledge within ${ackMs}ms`), { notifyPeer: false }));
        this.done.catch(() => { });
        this.channel.onMessage((message) => this.onMessage(message));
    }
    async start() {
        if (this.started)
            throw new Error('SenderSession already started');
        this.started = true;
        try {
            this.size = await this.reader.size();
            this.chunkSize = selectChunkSize(this.size);
            this.totalChunks = chunkCount(this.size, this.chunkSize);
            if (this.settled)
                return this.done;
            this.channel.send({
                type: 'start',
                transferId: this.opts.transferId,
                name: this.opts.name,
                size: this.size,
                chunkSize: this.chunkSize
            });
            this.announced = true;
        }
        catch (err) {
            this.fail(err instanceof Error ? err : new Error(String(err)));
        }
        return this.done;
    }
    onMessage(message) {
        if (message.transferId !== this.opts.transferId)
            return;
        switch (message.type) {
            case 'need':
                if (!this.announced)
                    break;
                this.sendChunks(message.indices).catch((err) => this.fail(err));
                break;
            case 'ack':
                if (this.settled)
                    break;
                this.settled = true;
                this.releaseSettleWaiters();
                this.ackTimeout.stop();
                this.settle.resolve(message.savedTo);
                break;
            case 'cancel':
                this.fail(new Error(message.reason ?? 'Transfer cancelled by receiver'), {
                    notifyPeer: false
                });
                break;
        }
    }
    hasValidIndices(indices) {
        const seen = new Set();
        for (const index of indices) {
            if (!Number.isInteger(index) || index < 0 || index >= this.totalChunks)
                return false;
            if (seen.has(index))
                return false;
            seen.add(index);
        }
        return true;
    }
    async sendChunks(indices) {
        if (this.sending)
            return;
        this.sending = true;
        try {
            if (!this.hasValidIndices(indices)) {
                this.fail(new Error('Rejected invalid chunk request'));
                return;
            }
            const step = this.opts.progressStepBytes ?? PROGRESS_STEP_BYTES;
            const pendingBytes = indices.reduce((total, index) => total + chunkRange(index, this.size, this.chunkSize).length, 0);
            let sentBytes = this.size - pendingBytes;
            let reportedBytes = sentBytes;
            for (const index of indices) {
                if (this.settled)
                    return;
                const { offset, length } = chunkRange(index, this.size, this.chunkSize);
                const data = await this.reader.read(offset, length);
                await this.pace(data.length);
                await this.drain();
                if (this.settled)
                    return;
                this.channel.sendChunk({ transferId: this.opts.transferId, index }, data);
                sentBytes += data.length;
                if (sentBytes - reportedBytes >= step || sentBytes === this.size) {
                    reportedBytes = sentBytes;
                    this.opts.onProgress?.(sentBytes, this.size);
                }
            }
            if (this.settled)
                return;
            this.channel.send({
                type: 'complete',
                transferId: this.opts.transferId
            });
            this.ackTimeout.start();
        }
        finally {
            this.sending = false;
        }
    }
    async pace(bytes) {
        const pacing = this.channel.pace?.(bytes);
        if (pacing)
            await Promise.race([pacing, this.whenSettled()]);
    }
    async drain() {
        while (!this.settled && this.channel.bufferedAmount() > this.highWater) {
            await Promise.race([this.whenWritable(), this.whenSettled()]);
        }
    }
    whenWritable() {
        return this.channel.whenWritable?.() ?? new Promise((resolve) => setTimeout(resolve, 1));
    }
    whenSettled() {
        if (this.settled)
            return Promise.resolve();
        return new Promise((resolve) => this.settleWaiters.push(resolve));
    }
    releaseSettleWaiters() {
        const waiting = this.settleWaiters.splice(0);
        for (const resolve of waiting)
            resolve();
    }
    cancel(reason = 'Transfer cancelled', options = {}) {
        this.fail(new Error(reason), options);
    }
    fail(err, { notifyPeer = true } = {}) {
        if (this.settled)
            return;
        this.settled = true;
        this.releaseSettleWaiters();
        this.ackTimeout.stop();
        if (notifyPeer) {
            try {
                this.channel.send({ type: 'cancel', transferId: this.opts.transferId });
            }
            catch { }
        }
        this.settle.reject(err);
    }
    async close() {
        await this.reader.close();
    }
}
