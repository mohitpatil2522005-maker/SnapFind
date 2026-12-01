import { TransferSwarm } from '../transfer/swarm.js';
import { isValidHexKey } from '../transfer/utils.js';
import { RememberCoordinator } from './remember-coordinator.js';
import { createPairingPeerConnectedEvent, TRANSFER_ERROR_CODES } from '../rpc/events.js';
import { BadRequestError } from '../rpc/protocol.js';
export class PairingCoordinator {
    swarm;
    remember;
    emit;
    topic = null;
    isMine = false;
    constructor(deps) {
        this.emit = deps.emit;
        this.swarm = new TransferSwarm({
            onPeerConnected: (session) => this.onPeerConnected(session),
            onPeerDisconnected: (peerKey) => this.onPeerDisconnected(peerKey),
            onControlMessage: (message, session) => this.onControlMessage(message, session)
        }, { identityStore: deps.identityStore });
        this.remember = new RememberCoordinator({
            deviceIdentityStore: deps.deviceIdentityStore,
            rememberedStore: deps.rememberedStore,
            sendTo: (peerKey, message) => this.swarm.sendTo(peerKey, message),
            getHandshakeHash: (peerKey) => this.swarm.getHandshakeHash(peerKey),
            emit: (event) => {
                this.emit(event);
                if (event.type === 'remember-confirmed')
                    deps.onRememberConfirmed();
            }
        });
    }
    async host() {
        const topic = this.swarm.generateKey();
        this.topic = topic;
        this.isMine = false;
        return { topic };
    }
    async join(topic) {
        if (typeof topic !== 'string' || !isValidHexKey(topic)) {
            throw new BadRequestError('Invalid topic format', TRANSFER_ERROR_CODES.invalidTopic);
        }
        this.topic = topic;
        this.isMine = false;
        await this.swarm.join(topic);
        return { state: 'joined' };
    }
    async destroy() {
        this.topic = null;
        this.remember.reset();
        await this.swarm.destroy();
    }
    vote(input) {
        return this.remember.vote(input);
    }
    onPeerConnected(session) {
        this.emit(createPairingPeerConnectedEvent(session.peerKey));
        this.remember.onPeerConnected(session.peerKey);
        if (this.topic) {
            void this.remember.vote({
                transferId: this.topic,
                peerKey: session.peerKey,
                vote: 'remember',
                isMine: this.isMine
            });
        }
    }
    onPeerDisconnected(peerKey) {
        if (peerKey)
            this.remember.onPeerDisconnected(peerKey);
    }
    onControlMessage(message, session) {
        if (message.type === 'pairing-info') {
            void this.remember.handlePairingInfo(message, session);
            return;
        }
        if (message.type === 'remember-vote') {
            this.remember.handleRememberVote(message, session.peerKey);
        }
    }
}
