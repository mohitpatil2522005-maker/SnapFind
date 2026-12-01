import b4a from 'b4a';
import crypto from 'hypercore-crypto';
import Hyperswarm from 'hyperswarm';
import { PeerControlChannel } from '../transfer/control-channel.js';
import { createInviteReceivedEvent, createInviteResponseReceivedEvent } from '../rpc/events.js';
import { BadRequestError } from '../rpc/protocol.js';
import { relayThrough } from '../relay/config.js';
import { normalizeKey } from './normalize-key.js';
export const INVITE_WAIT_MS = 30_000;
export class DiscoveryCoordinator {
    deps;
    swarm = null;
    sessions = new Map();
    sessionWaiters = new Map();
    joinedTopics = new Set();
    knownPubkeys = new Set();
    starting = null;
    constructor(deps) {
        this.deps = deps;
    }
    start() {
        if (this.starting)
            return this.starting;
        this.starting = this.doStart().catch((err) => {
            this.starting = null;
            console.warn('DiscoveryCoordinator: start failed', err);
        });
        return this.starting;
    }
    async doStart() {
        const identity = await this.deps.deviceIdentityStore.getOrCreate();
        const peers = await this.deps.rememberedStore.list();
        for (const peer of peers)
            this.knownPubkeys.add(normalizeKey(peer.remoteDevicePubkey));
        if (this.swarm)
            return;
        const createSwarm = this.deps.createSwarm ?? ((opts) => new Hyperswarm(opts));
        this.swarm = createSwarm({
            keyPair: { publicKey: identity.publicKey, secretKey: identity.secretKey },
            firewall: (remotePublicKey) => !this.knownPubkeys.has(normalizeKey(b4a.toString(remotePublicKey, 'hex'))),
            relayThrough
        });
        this.swarm.on('connection', (socket, info) => {
            this.handleConnection(socket, info);
        });
        for (const peer of peers)
            this.joinTopic(peer.rendezvousTopic);
    }
    async refresh() {
        if (!this.swarm)
            return this.start();
        const peers = await this.deps.rememberedStore.list();
        for (const peer of peers) {
            this.knownPubkeys.add(normalizeKey(peer.remoteDevicePubkey));
            this.joinTopic(peer.rendezvousTopic);
        }
    }
    async invite(remoteDevicePubkey, topic, fileCount, textCount, totalSize) {
        if (typeof remoteDevicePubkey !== 'string' || remoteDevicePubkey.length === 0) {
            throw new BadRequestError('inviteDevice: remoteDevicePubkey required');
        }
        if (typeof topic !== 'string' || topic.length === 0) {
            throw new BadRequestError('inviteDevice: topic required');
        }
        const peer = await this.deps.rememberedStore.get(remoteDevicePubkey);
        if (!peer)
            throw new BadRequestError('inviteDevice: unknown device');
        await this.start();
        this.knownPubkeys.add(normalizeKey(peer.remoteDevicePubkey));
        this.joinTopic(peer.rendezvousTopic);
        const session = await this.waitForSession(normalizeKey(peer.remoteDevicePubkey));
        if (!session)
            return { delivered: false };
        const identity = await this.deps.deviceIdentityStore.getOrCreate();
        const message = {
            type: 'invite',
            displayName: identity.displayName,
            deviceType: identity.deviceType,
            topic,
            ...(fileCount !== undefined ? { fileCount } : {}),
            ...(textCount !== undefined ? { textCount } : {}),
            ...(totalSize !== undefined ? { totalSize } : {})
        };
        session.control.send(message);
        return { delivered: true };
    }
    async respondToInvite(remoteDevicePubkey, topic, response) {
        if (typeof remoteDevicePubkey !== 'string' || remoteDevicePubkey.length === 0) {
            throw new BadRequestError('respondToInvite: remoteDevicePubkey required');
        }
        if (typeof topic !== 'string' || topic.length === 0) {
            throw new BadRequestError('respondToInvite: topic required');
        }
        if (response !== 'declined') {
            throw new BadRequestError('respondToInvite: unsupported response');
        }
        const peer = await this.deps.rememberedStore.get(remoteDevicePubkey);
        if (!peer)
            throw new BadRequestError('respondToInvite: unknown device');
        await this.start();
        this.knownPubkeys.add(normalizeKey(peer.remoteDevicePubkey));
        this.joinTopic(peer.rendezvousTopic);
        const session = await this.waitForSession(normalizeKey(peer.remoteDevicePubkey));
        if (!session)
            return { delivered: false };
        session.control.send({ type: 'invite-response', topic, response });
        return { delivered: true };
    }
    forget(remoteDevicePubkey) {
        const key = normalizeKey(remoteDevicePubkey);
        this.knownPubkeys.delete(key);
        const session = this.sessions.get(key);
        if (!session)
            return;
        this.sessions.delete(key);
        try {
            session.socket.destroy();
        }
        catch { }
    }
    cancelWaiters() {
        for (const waiters of this.sessionWaiters.values()) {
            for (const waiter of waiters) {
                clearTimeout(waiter.timer);
                waiter.resolve(null);
            }
        }
        this.sessionWaiters.clear();
    }
    async stop() {
        this.starting = null;
        this.cancelWaiters();
        for (const { socket } of this.sessions.values()) {
            try {
                socket.destroy();
            }
            catch { }
        }
        this.sessions.clear();
        this.joinedTopics.clear();
        const swarm = this.swarm;
        this.swarm = null;
        if (swarm)
            await swarm.destroy().catch(() => { });
    }
    joinTopic(topicHex) {
        if (!this.swarm || this.joinedTopics.has(topicHex))
            return;
        this.joinedTopics.add(topicHex);
        const discovery = crypto.discoveryKey(b4a.from(topicHex, 'hex'));
        this.swarm.join(discovery, { server: true, client: true });
    }
    handleConnection(socket, info) {
        const remotePubkey = normalizeKey(b4a.toString(info.publicKey, 'hex'));
        if (!this.knownPubkeys.has(remotePubkey)) {
            try {
                socket.destroy();
            }
            catch { }
            return;
        }
        const control = PeerControlChannel.create(socket, (message) => this.onControlMessage(remotePubkey, message));
        if (!control) {
            try {
                socket.destroy();
            }
            catch { }
            return;
        }
        const previous = this.sessions.get(remotePubkey);
        if (previous && previous.socket !== socket) {
            try {
                previous.socket.destroy();
            }
            catch { }
        }
        const session = { socket, control };
        this.sessions.set(remotePubkey, session);
        this.resolveSessionWaiters(remotePubkey, session);
        void this.deps.rememberedStore.touch(remotePubkey, Date.now()).catch(() => { });
        const drop = () => {
            if (this.sessions.get(remotePubkey)?.socket === socket)
                this.sessions.delete(remotePubkey);
        };
        socket.on('close', drop);
        socket.on('error', drop);
    }
    onControlMessage(remotePubkey, message) {
        if (message.type === 'invite') {
            this.emitInviteReceived(remotePubkey, message);
            return;
        }
        if (message.type === 'invite-response') {
            this.deps.emit(createInviteResponseReceivedEvent({
                remoteDevicePubkey: remotePubkey,
                topic: message.topic,
                response: message.response
            }));
        }
    }
    emitInviteReceived(remotePubkey, message) {
        this.deps.rememberedStore
            .get(remotePubkey)
            .catch((err) => {
            console.warn('DiscoveryCoordinator: remembered peer lookup failed', err);
            return null;
        })
            .then((peer) => {
            this.deps.emit(createInviteReceivedEvent({
                remoteDevicePubkey: remotePubkey,
                displayName: peer?.displayName ?? message.displayName,
                deviceType: message.deviceType,
                topic: message.topic,
                ...(message.fileCount !== undefined ? { fileCount: message.fileCount } : {}),
                ...(message.textCount !== undefined ? { textCount: message.textCount } : {}),
                ...(message.totalSize !== undefined ? { totalSize: message.totalSize } : {})
            }));
        });
    }
    waitForSession(remotePubkey) {
        const existing = this.sessions.get(remotePubkey);
        if (existing)
            return Promise.resolve(existing);
        return new Promise((resolve) => {
            const waiters = this.sessionWaiters.get(remotePubkey) ?? new Set();
            this.sessionWaiters.set(remotePubkey, waiters);
            const waiter = {
                resolve,
                timer: setTimeout(() => {
                    waiters.delete(waiter);
                    if (waiters.size === 0)
                        this.sessionWaiters.delete(remotePubkey);
                    resolve(null);
                }, INVITE_WAIT_MS)
            };
            waiters.add(waiter);
        });
    }
    resolveSessionWaiters(remotePubkey, session) {
        const waiters = this.sessionWaiters.get(remotePubkey);
        if (!waiters)
            return;
        this.sessionWaiters.delete(remotePubkey);
        for (const waiter of waiters) {
            clearTimeout(waiter.timer);
            waiter.resolve(session);
        }
    }
}
