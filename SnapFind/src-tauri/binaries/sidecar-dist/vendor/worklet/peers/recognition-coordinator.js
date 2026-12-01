import b4a from 'b4a';
import { buildRecognition, verifyRecognition } from './pairing.js';
import { createRememberConfirmedEvent } from '../rpc/events.js';
export class RecognitionCoordinator {
    deps;
    deviceIdentityReady;
    deviceIdentity = null;
    sent = new Set();
    constructor(deps) {
        this.deps = deps;
        this.deviceIdentityReady = deps.deviceIdentityStore.getOrCreate();
        this.deviceIdentityReady
            .then((identity) => {
            this.deviceIdentity = identity;
        })
            .catch((err) => console.warn('RecognitionCoordinator: device identity init failed', err));
    }
    onPeerConnected(peerKey) {
        this.deviceIdentityReady.then(() => this.sendRecognition(peerKey)).catch(() => { });
    }
    async handleRecognition(message, peerKey) {
        const handshakeHash = this.deps.getHandshakeHash(peerKey);
        if (!handshakeHash)
            return;
        try {
            const peers = await this.deps.rememberedStore.list();
            for (const peer of peers) {
                if (verifyRecognition(message, handshakeHash, b4a.from(peer.remoteDevicePubkey, 'hex'))) {
                    this.deps.emit(createRememberConfirmedEvent(peerKey, peer));
                    return;
                }
            }
        }
        catch (err) {
            console.warn('RecognitionCoordinator: handleRecognition failed', err);
        }
    }
    onPeerDisconnected(peerKey) {
        this.sent.delete(peerKey);
    }
    reset() {
        this.sent.clear();
    }
    sendRecognition(peerKey) {
        if (this.sent.has(peerKey) || !this.deviceIdentity)
            return;
        const handshakeHash = this.deps.getHandshakeHash(peerKey);
        if (!handshakeHash)
            return;
        this.deps.sendTo(peerKey, buildRecognition(this.deviceIdentity, handshakeHash));
        this.sent.add(peerKey);
    }
}
