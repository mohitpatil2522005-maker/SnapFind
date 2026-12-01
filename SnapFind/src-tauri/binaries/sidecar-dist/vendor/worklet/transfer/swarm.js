import b4a from 'b4a';
import crypto from 'hypercore-crypto';
import Hyperswarm from 'hyperswarm';
import { PeerControlChannel } from './control-channel.js';
import { PeerDrive } from './drive.js';
import { allRelaysBusy, relayConfigSummary, relayThrough, isOfficialRelayHost, isRelayHost, wantsRelay } from '../relay/config.js';
import { attachRelayDial } from '../relay/announce.js';
import { whenOfficialRelaysKnown, whenRelayConfReady } from '../relay/conf.js';
import { ConnectProgress, watchDialOpen } from './connect-progress.js';
import { remoteHostOf } from './utils.js';
function connectionTypeOf(socket) {
    const host = remoteHostOf(socket);
    if (isOfficialRelayHost(host))
        return 'relay';
    if (isRelayHost(host))
        return 'own-relay';
    return 'direct';
}
function relayUsable() {
    const summary = relayConfigSummary();
    return summary.enabled && summary.keyCount > 0;
}
export class TransferSwarm {
    swarm;
    peerSessions;
    callbacks;
    identityStore;
    driveEnabled;
    hostedTopicHex;
    joinedAny;
    progress;
    constructor(callbacks, options = {}) {
        this.identityStore = options.identityStore ?? null;
        this.driveEnabled = options.drive ?? false;
        this.callbacks = callbacks;
        this.peerSessions = new Map();
        this.hostedTopicHex = null;
        this.joinedAny = false;
        this.swarm = null;
        this.progress = new ConnectProgress((progress) => this.callbacks.onConnectProgress?.(progress), relayUsable);
    }
    ensureSwarm() {
        if (!this.swarm) {
            this.swarm = this.createSwarm();
        }
        return this.swarm;
    }
    createSwarm(keyPair) {
        const swarm = new Hyperswarm({
            ...(keyPair ? { keyPair } : {}),
            relayThrough: (force, target) => this.selectRelays(force, target)
        });
        attachRelayDial(swarm.dht, {
            onAllRelaysBusy: () => this.callbacks.onRelayBusy?.(),
            onPeerDial: (socket) => watchDialOpen(socket, (err) => this.progress.failed(err)),
            onRelayDial: () => this.progress.relaying()
        });
        swarm.on('connection', (socket, info) => {
            this.handleConnection(socket, info).catch((err) => {
                console.error('TransferSwarm: handleConnection failed', err instanceof Error ? err.message : String(err));
                try {
                    socket.destroy();
                }
                catch { }
            });
        });
        swarm.on('update', () => {
            if (swarm.connecting > 0)
                this.progress.attempting();
        });
        return swarm;
    }
    selectRelays(force, swarm) {
        const keys = relayThrough(force, swarm);
        if (keys === null && wantsRelay(force, swarm) && allRelaysBusy()) {
            this.callbacks.onRelayBusy?.();
        }
        return keys;
    }
    async handleConnection(socket, info) {
        const peerKey = b4a.toString(info.publicKey, 'hex');
        let session = null;
        const controlChannel = PeerControlChannel.create(socket, (message) => {
            if (!session)
                return;
            try {
                this.callbacks.onControlMessage(message, session);
            }
            catch (err) {
                console.error('TransferSwarm: onControlMessage handler threw', err instanceof Error ? err.message : String(err));
            }
        });
        if (!controlChannel) {
            try {
                socket.destroy();
            }
            catch { }
            return;
        }
        session = {
            socket,
            peerKey,
            controlChannel,
            handshakeHash: socket.handshakeHash ?? null,
            drive: this.driveEnabled ? PeerDrive.create(socket) : null
        };
        this.peerSessions.set(socket, session);
        this.callbacks.onPeerConnected(session);
        this.classifyConnection(socket, peerKey);
        socket.on('close', () => this.cleanupPeer(socket));
        socket.on('error', () => this.cleanupPeer(socket));
    }
    classifyConnection(socket, peerKey) {
        const report = this.callbacks.onConnectionType;
        if (!report)
            return;
        let current = connectionTypeOf(socket);
        let closed = false;
        socket.on('close', () => {
            closed = true;
        });
        report(peerKey, current);
        const reclassify = () => {
            const next = connectionTypeOf(socket);
            if (next !== current) {
                current = next;
                report(peerKey, next);
            }
            return next;
        };
        const watchUntilDirect = () => {
            let ticks = 0;
            const timer = setInterval(() => {
                if (reclassify() === 'direct' || ++ticks >= 8)
                    clearInterval(timer);
            }, 2000);
            timer.unref?.();
            socket.on('close', () => clearInterval(timer));
        };
        if (current !== 'direct') {
            watchUntilDirect();
            return;
        }
        whenOfficialRelaysKnown()
            .then(() => {
            if (closed)
                return;
            if (reclassify() !== 'direct')
                watchUntilDirect();
        })
            .catch((error) => {
            console.warn('[swarm] connection reclassify failed', error);
        });
    }
    cleanupPeer(socket) {
        const session = this.peerSessions.get(socket);
        if (!session)
            return;
        this.peerSessions.delete(socket);
        session.drive?.destroy();
        this.callbacks.onPeerDisconnected(session.peerKey, this.peerSessions.size);
    }
    joinTopic(topic) {
        const discovery = crypto.discoveryKey(topic);
        this.joinedAny = true;
        this.progress.reset();
        const swarm = this.ensureSwarm();
        swarm.join(discovery, { server: true, client: false });
        const enableDialing = () => {
            if (this.swarm !== swarm || !this.joinedAny)
                return;
            swarm.join(discovery, { server: true, client: true });
        };
        whenRelayConfReady().then(enableDialing, (err) => {
            console.warn('TransferSwarm: relay conf wait failed', err);
            enableDialing();
        });
    }
    async suspendTransport() {
        this.joinedAny = false;
        this.progress.reset();
        for (const [conn, session] of this.peerSessions) {
            session.drive?.destroy();
            try {
                conn.destroy();
            }
            catch { }
        }
        this.peerSessions.clear();
        const oldSwarm = this.swarm;
        this.swarm = null;
        if (oldSwarm) {
            try {
                await oldSwarm.destroy();
            }
            catch (err) {
                console.warn('TransferSwarm: old swarm destroy failed', err);
            }
        }
    }
    async endSession() {
        this.hostedTopicHex = null;
        await this.suspendTransport();
    }
    async join(topicHex) {
        if (this.identityStore && !this.joinedAny) {
            await this.swapKeyPair(await this.identityStore.getOrCreate(topicHex));
        }
        const topic = b4a.from(topicHex, 'hex');
        this.joinTopic(topic);
    }
    async swapKeyPair(keyPair) {
        const oldSwarm = this.swarm;
        this.swarm = this.createSwarm(keyPair);
        if (oldSwarm) {
            try {
                await oldSwarm.destroy();
            }
            catch (err) {
                console.warn('TransferSwarm: keypair swap — old swarm destroy failed', err);
            }
        }
    }
    generateKey() {
        if (this.hostedTopicHex) {
            return this.hostedTopicHex;
        }
        const topic = crypto.randomBytes(32);
        const topicHex = b4a.toString(topic, 'hex');
        this.joinTopic(topic);
        this.hostedTopicHex = topicHex;
        return topicHex;
    }
    broadcast(message) {
        for (const session of this.peerSessions.values()) {
            session.controlChannel.send(message);
        }
    }
    get sessions() {
        return Array.from(this.peerSessions.values());
    }
    getSession(peerKey) {
        for (const session of this.peerSessions.values()) {
            if (session.peerKey === peerKey)
                return session;
        }
        return null;
    }
    sendTo(peerKey, message) {
        this.getSession(peerKey)?.controlChannel.send(message);
    }
    getHandshakeHash(peerKey) {
        return this.getSession(peerKey)?.handshakeHash ?? null;
    }
    get peerCount() {
        return this.peerSessions.size;
    }
    hasConnectedPeers() {
        return this.peerSessions.size > 0;
    }
    async destroy() {
        for (const conn of this.peerSessions.keys()) {
            try {
                conn.destroy();
            }
            catch { }
        }
        if (this.swarm) {
            await this.swarm.destroy();
        }
    }
}
