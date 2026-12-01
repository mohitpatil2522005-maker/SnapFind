import Protomux from 'protomux';
import c from 'compact-encoding';
import { sendFile } from '../../drive/src/index.js';
import { DRIVE_PROTOCOL, chunkEncoding } from '../../drive/src/transport.js';
import { isOfficialRelayHost, proToken } from '../relay/config.js';
import { RateLimiter } from './rate-limiter.js';
import { remoteHostOf } from './utils.js';
export const PEER_DISCONNECTED_REASON = 'Peer disconnected';
const FREE_RELAY_BYTES_PER_SECOND = 1024 ** 2;
function cancelForDisconnect(transferId) {
    return { type: 'cancel', transferId, reason: PEER_DISCONNECTED_REASON };
}
export class PeerDrive {
    channel;
    control;
    chunk;
    sessions = new Map();
    socket;
    writable = [];
    inFlightBytes = 0;
    sends = new Map();
    destroyed = false;
    peerPro = false;
    relayLimiter;
    supported;
    constructor(channel, socket, relayLimiter) {
        this.channel = channel;
        this.socket = socket;
        this.relayLimiter = relayLimiter;
        socket.on('drain', this.onDrain);
        this.control = channel.addMessage({
            encoding: c.json,
            onmessage: (message) => {
                if (message && typeof message.transferId === 'string') {
                    this.sessions.get(message.transferId)?.onMessage?.(message);
                }
            }
        });
        this.chunk = channel.addMessage({
            encoding: chunkEncoding,
            onmessage: ({ transferId, index, data }) => {
                this.sessions.get(transferId)?.onChunk?.({ transferId, index }, data);
            }
        });
        channel.open();
        this.supported = channel.fullyOpened();
    }
    static create(socket, relayLimiter = new RateLimiter(FREE_RELAY_BYTES_PER_SECOND)) {
        const channel = Protomux.from(socket).createChannel({ protocol: DRIVE_PROTOCOL });
        return channel ? new PeerDrive(channel, socket, relayLimiter) : null;
    }
    setPeerPro(pro) {
        this.peerPro = pro;
    }
    onFreeRelay() {
        if (this.peerPro || proToken() !== null)
            return false;
        return isOfficialRelayHost(remoteHostOf(this.socket));
    }
    session(fileId) {
        const session = {};
        if (this.destroyed)
            session.pendingCancel = cancelForDisconnect(fileId);
        else
            this.sessions.set(fileId, session);
        return {
            send: (message) => this.control.send(message),
            sendChunk: (header, data) => {
                this.inFlightBytes += data.length;
                this.chunk.send({ ...header, data });
            },
            onMessage: (handler) => {
                session.onMessage = handler;
                if (session.pendingCancel)
                    handler(session.pendingCancel);
            },
            onChunk: (handler) => {
                session.onChunk = handler;
            },
            bufferedAmount: () => this.outstandingBytes(),
            whenWritable: () => this.whenWritable(),
            pace: (bytes) => (this.onFreeRelay() ? this.relayLimiter.take(bytes) : Promise.resolve()),
            close: () => {
                this.sessions.delete(fileId);
            }
        };
    }
    onDrain = () => {
        this.inFlightBytes = 0;
        this.releaseWaiters();
    };
    releaseWaiters() {
        const waiting = this.writable.splice(0);
        for (const resolve of waiting)
            resolve();
    }
    whenWritable() {
        if (this.destroyed || this.channel.drained)
            return Promise.resolve();
        return new Promise((resolve) => this.writable.push(resolve));
    }
    outstandingBytes() {
        if (this.destroyed || this.channel.drained)
            this.inFlightBytes = 0;
        return this.inFlightBytes;
    }
    async serve(fileId, name, localPath) {
        const previous = this.sends.get(fileId);
        const abort = new AbortController();
        let settle;
        const done = new Promise((resolve) => {
            settle = resolve;
        });
        this.sends.set(fileId, { abort, done });
        if (previous) {
            previous.abort.abort();
            await previous.done;
        }
        let channel = null;
        try {
            if (!(await this.supported))
                return;
            if (!localPath) {
                this.control.send({
                    type: 'cancel',
                    transferId: fileId,
                    reason: 'File is no longer readable on the sender'
                });
                return;
            }
            channel = this.session(fileId);
            await sendFile(localPath, channel, {
                transferId: fileId,
                name,
                signal: abort.signal,
                notifyPeerOnCancel: false
            });
        }
        finally {
            channel?.close();
            if (this.sends.get(fileId)?.abort === abort)
                this.sends.delete(fileId);
            settle();
        }
    }
    cancel() {
        for (const entry of this.sends.values())
            entry.abort.abort();
    }
    destroy() {
        this.destroyed = true;
        this.socket.off('drain', this.onDrain);
        this.releaseWaiters();
        this.cancel();
        for (const [transferId, session] of this.sessions) {
            const cancel = cancelForDisconnect(transferId);
            if (session.onMessage)
                session.onMessage(cancel);
            else
                session.pendingCancel = cancel;
        }
        this.sessions.clear();
        try {
            this.channel.close();
        }
        catch { }
    }
}
