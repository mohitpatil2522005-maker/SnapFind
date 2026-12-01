import crypto from 'hypercore-crypto';
import { createErrorEvent, createRoleEvent, createStatusEvent, TRANSFER_ERROR_CODES } from '../rpc/events.js';
import { BadRequestError } from '../rpc/protocol.js';
import { MAX_FILES_PER_TRANSFER } from './control-validation.js';
import { TOPIC_AUTH_VERSION, legacyTopicProof, topicProof } from './topic-auth.js';
import { createDownloadCompleteMessage, createDownloadFailedMessage, createDownloadProgressMessage, createDownloadRequestMessage, createDownloadStartEvent, createDownloadStatusEvent, createPeerDownloadStatusEvent, getDownloadFailureMessage } from './download-events.js';
import { PeerIdentityStore } from './peer-identity-store.js';
import { TransferSender } from './sender.js';
import { TransferReceiver } from './receiver.js';
import { PeerLostError } from './peer-lost-error.js';
import { TransferSwarm } from './swarm.js';
import { isValidHexKey } from './utils.js';
import { DeviceIdentityStore } from '../identity/device-identity-store.js';
import { RememberedPeerStore } from '../peers/store.js';
import { MAX_DISPLAY_NAME_LEN } from '../peers/remembered-peer.js';
import { RememberCoordinator } from '../peers/remember-coordinator.js';
import { RecognitionCoordinator } from '../peers/recognition-coordinator.js';
import { DiscoveryCoordinator } from '../peers/discovery.js';
import { PairingCoordinator } from '../peers/pairing-coordinator.js';
import { configureRelay, proToken, relayConfigSummary, setRelayRole } from '../relay/config.js';
import { applyCustomRelay } from '../relay/conf.js';
import { testCustomRelayConnection } from '../relay/testConnection.js';
import { checkNetwork as runNetworkCheck } from '../relay/networkCheck.js';
import { upgradeWebRelay } from '../relay/upgradeWebRelay.js';
function createTransferId() {
    return crypto.randomBytes(16).toString('hex');
}
async function tryAsync(label, op) {
    try {
        await op();
    }
    catch (err) {
        console.warn(`TransferOrchestrator: ${label} failed`, err);
    }
}
function tryAsyncWithin(label, ms, op) {
    return new Promise((resolve) => {
        const timer = setTimeout(() => {
            console.warn(`TransferOrchestrator: ${label} timed out after ${ms}ms`);
            resolve();
        }, ms);
        tryAsync(label, op).then(() => {
            clearTimeout(timer);
            resolve();
        });
    });
}
const AUTH_TIMEOUT_MS = 10000;
const LIFECYCLE_TEARDOWN_TIMEOUT_MS = 5000;
const SESSION_END_FLUSH_MS = 150;
export class TransferOrchestrator {
    emitIPC;
    sender = new TransferSender();
    receiver = new TransferReceiver();
    offerPeers = new Map();
    swarm;
    activeTransfer = null;
    activeTransferReady = null;
    pendingServes = new Map();
    pendingNonce = new Map();
    authedPeers = new Set();
    authTimers = new Map();
    role = null;
    interruptedDownloads = [];
    currentTopic = null;
    suspended = false;
    lifecycleQueue = Promise.resolve();
    inflight = new Set();
    deviceIdentityStore;
    rememberedStore;
    recognition;
    remember;
    discovery;
    pairing;
    constructor(emitIPC, identityRoot, identityDefaults = {}) {
        this.emitIPC = emitIPC;
        this.deviceIdentityStore = new DeviceIdentityStore(identityRoot, identityDefaults);
        this.rememberedStore = new RememberedPeerStore(identityRoot);
        const identityStore = new PeerIdentityStore(identityRoot);
        this.swarm = new TransferSwarm({
            onPeerConnected: (session) => {
                if (this.suspended)
                    return;
                this.onPeerConnected(session);
            },
            onPeerDisconnected: (peerKey, count) => {
                if (this.suspended)
                    return;
                this.onPeerDisconnected(peerKey, count);
            },
            onControlMessage: (message, session) => {
                if (this.suspended)
                    return;
                this.onControlMessage(message, session);
            },
            onConnectionType: (peerKey, connectionType) => {
                if (this.suspended)
                    return;
                this.sendStatus('connection-type', { peer: peerKey, connectionType });
            },
            onRelayBusy: () => {
                if (this.suspended)
                    return;
                this.sendStatus('relay-busy');
            },
            onConnectProgress: ({ stage, reason }) => {
                if (this.suspended)
                    return;
                this.sendStatus('connect-progress', { connectStage: stage, connectReason: reason });
            }
        }, { identityStore, drive: true });
        this.discovery = new DiscoveryCoordinator({
            deviceIdentityStore: this.deviceIdentityStore,
            rememberedStore: this.rememberedStore,
            emit: (event) => this.emitIPC(event)
        });
        this.recognition = new RecognitionCoordinator({
            deviceIdentityStore: this.deviceIdentityStore,
            rememberedStore: this.rememberedStore,
            sendTo: (peerKey, message) => this.swarm.sendTo(peerKey, message),
            getHandshakeHash: (peerKey) => this.swarm.getHandshakeHash(peerKey),
            emit: (event) => this.emitIPC(event)
        });
        this.remember = new RememberCoordinator({
            deviceIdentityStore: this.deviceIdentityStore,
            rememberedStore: this.rememberedStore,
            sendTo: (peerKey, message) => this.swarm.sendTo(peerKey, message),
            getHandshakeHash: (peerKey) => this.swarm.getHandshakeHash(peerKey),
            emit: (event) => {
                this.emitIPC(event);
                if (event.type === 'remember-confirmed')
                    void this.discovery.refresh();
            }
        });
        this.pairing = new PairingCoordinator({
            identityStore,
            deviceIdentityStore: this.deviceIdentityStore,
            rememberedStore: this.rememberedStore,
            emit: (event) => this.emitIPC(event),
            onRememberConfirmed: () => void this.discovery.refresh()
        });
        this.discovery.start();
    }
    hostPairing() {
        return this.pairing.host();
    }
    joinPairing(topic) {
        return this.pairing.join(topic);
    }
    onPeerConnected(session) {
        this.sendStatus('peer-connected', { peer: session.peerKey, peers: this.swarm.peerCount });
        this.recognition.onPeerConnected(session.peerKey);
        session.controlChannel.send({ type: 'pro-status', pro: proToken() !== null });
        if (!this.role)
            return;
        const nonce = crypto.randomBytes(32).toString('hex');
        this.pendingNonce.set(session.peerKey, nonce);
        session.controlChannel.send({ type: 'challenge', nonce, authVersion: TOPIC_AUTH_VERSION });
        if (this.role !== 'sender')
            return;
        this.authTimers.set(session.peerKey, setTimeout(() => {
            this.authTimers.delete(session.peerKey);
            if (this.authedPeers.has(session.peerKey))
                return;
            this.sendStatus('peer-unauthenticated', { peer: session.peerKey });
        }, AUTH_TIMEOUT_MS));
    }
    clearAuthTimer(peerKey) {
        const timer = this.authTimers.get(peerKey);
        if (timer) {
            clearTimeout(timer);
            this.authTimers.delete(peerKey);
        }
    }
    rememberVote(input) {
        return this.remember.vote(input);
    }
    peersList() {
        return this.rememberedStore.list();
    }
    async forgetPeer(pubkey) {
        await this.rememberedStore.forget(pubkey);
        this.discovery.forget(pubkey);
    }
    renamePeer(input) {
        if (!input || typeof input !== 'object')
            throw new BadRequestError('Missing rename input');
        if (!isValidHexKey(input.remoteDevicePubkey)) {
            throw new BadRequestError('Invalid remoteDevicePubkey');
        }
        if (typeof input.displayName !== 'string')
            throw new BadRequestError('Missing displayName');
        const displayName = input.displayName.trim();
        if (displayName.length === 0)
            throw new BadRequestError('Missing displayName');
        if (displayName.length > MAX_DISPLAY_NAME_LEN) {
            throw new BadRequestError('displayName is too long');
        }
        return this.rememberedStore.rename(input.remoteDevicePubkey, displayName);
    }
    async initDeviceSecret(init) {
        const secretKey = await this.deviceIdentityStore.provideSecret(init);
        return { secretKey };
    }
    inviteDevice(input) {
        return this.discovery.invite(input.remoteDevicePubkey, input.topic, input.fileCount, input.textCount, input.totalSize);
    }
    respondToInvite(input) {
        return this.discovery.respondToInvite(input.remoteDevicePubkey, input.topic, input.response);
    }
    onPeerDisconnected(peerKey, remainingCount) {
        if (peerKey) {
            this.pendingNonce.delete(peerKey);
            this.pendingServes.delete(peerKey);
            this.authedPeers.delete(peerKey);
            this.clearAuthTimer(peerKey);
            this.recognition.onPeerDisconnected(peerKey);
            this.remember.onPeerDisconnected(peerKey);
            this.sendStatus('peer-disconnected', { peer: peerKey, peers: remainingCount });
        }
        this.sendStatus(remainingCount > 0 ? 'peer-connected' : 'joined', { peers: remainingCount });
    }
    onControlMessage(message, session) {
        if (message.type === 'hello') {
            this.sendStatus('peer-client', { peer: session.peerKey, client: message.client });
            return;
        }
        if (message.type === 'challenge') {
            this.answerChallenge(message, session);
            return;
        }
        if (message.type === 'auth') {
            this.verifyAuth(message, session);
            return;
        }
        const authed = this.authedPeers.has(session.peerKey);
        if (message.type === 'web-relay') {
            if (!authed)
                return;
            upgradeWebRelay(message.cid, message.host).catch((err) => {
                console.warn('[pro] web relay upgrade rejected', err instanceof Error ? err.message : err);
            });
            return;
        }
        if (message.type === 'session-end') {
            if (authed)
                this.sendStatus('peer-session-ended', { peer: session.peerKey });
            return;
        }
        if (message.type === 'pro-status') {
            session.drive?.setPeerPro(message.pro);
            this.sendStatus('peer-pro', { peer: session.peerKey, pro: message.pro });
            return;
        }
        if (message.type === 'recognition') {
            void this.recognition.handleRecognition(message, session.peerKey);
            return;
        }
        if (message.type === 'pairing-info') {
            if (authed)
                void this.remember.handlePairingInfo(message, session);
            return;
        }
        if (message.type === 'remember-vote') {
            if (authed)
                this.remember.handleRememberVote(message, session.peerKey);
            return;
        }
        if (message.type === 'transfer-start' || message.type === 'transfer-ready') {
            if (this.role !== 'receiver') {
                console.warn(`TransferOrchestrator: dropping inbound ${message.type} in role=${this.role}`);
                return;
            }
            if (!authed) {
                console.warn(`TransferOrchestrator: dropping ${message.type} from unauthenticated peer`);
                return;
            }
            if (message.type === 'transfer-ready') {
                this.offerPeers.set(message.transferId, session.peerKey);
            }
            this.emitIPC(message.type === 'transfer-ready' ? { ...message, peer: session.peerKey } : message);
            return;
        }
        if (this.role !== 'sender') {
            console.warn(`TransferOrchestrator: dropping inbound ${message.type} in role=${this.role}`);
            return;
        }
        if (message.type === 'download-request') {
            this.serve(message, session);
            return;
        }
        if (!authed)
            return;
        switch (message.type) {
            case 'download-progress':
                this.forwardPeerDownloadStatus('peer-download-progress', message, session);
                return;
            case 'download-complete':
                this.forwardPeerDownloadStatus('peer-downloaded', message, session);
                return;
            case 'download-failed':
                this.forwardPeerDownloadStatus('peer-download-failed', message, session);
                return;
            default:
                return;
        }
    }
    serve(message, session) {
        if (!this.authedPeers.has(session.peerKey)) {
            if (!this.pendingNonce.has(session.peerKey)) {
                console.warn('TransferOrchestrator: refused download from unauthenticated peer');
                return;
            }
            const queue = this.pendingServes.get(session.peerKey) ?? [];
            if (queue.length >= MAX_FILES_PER_TRANSFER)
                return;
            queue.push(message);
            this.pendingServes.set(session.peerKey, queue);
            return;
        }
        this.forwardPeerDownloadStatus('peer-download-started', message, session);
        if (!session.drive)
            return;
        session.drive
            .serve(message.fileId, message.fileName, this.sender.localPath(message.fileId))
            .catch((err) => console.warn('TransferOrchestrator: drive send stopped', message.fileName, err instanceof Error ? err.message : String(err)));
    }
    async driveChannelFor(file) {
        const peerKey = this.offerPeers.get(file.transferId);
        const drive = peerKey ? this.swarm.getSession(peerKey)?.drive : null;
        if (!drive)
            throw new PeerLostError();
        if (!(await drive.supported.catch(() => false))) {
            throw new Error('Sender is running an older version of AlterSend and needs to update');
        }
        return drive.session(file.fileId);
    }
    setRole(role) {
        if (this.role === role)
            return;
        this.role = role;
        setRelayRole(role);
        this.emitIPC(createRoleEvent(role));
    }
    forwardPeerDownloadStatus(state, message, session) {
        this.sendStatus(state, createPeerDownloadStatusEvent(message, session));
    }
    sendStatus(state, extra = {}) {
        this.emitIPC(createStatusEvent(state, extra));
    }
    sendError(message, code = TRANSFER_ERROR_CODES.transferFailed) {
        this.emitIPC(createErrorEvent(message, code));
    }
    sendToAuthed(message) {
        for (const session of this.swarm.sessions) {
            if (this.authedPeers.has(session.peerKey))
                session.controlChannel.send(message);
        }
    }
    resetPeerAuth() {
        for (const timer of this.authTimers.values())
            clearTimeout(timer);
        this.authTimers.clear();
        this.authedPeers.clear();
        this.pendingNonce.clear();
        this.pendingServes.clear();
    }
    onDownloadStart(event) {
        this.sendStatus('downloading', createDownloadStartEvent(event));
        this.sendToAuthed(createDownloadRequestMessage(event));
    }
    onDownloadProgress(event) {
        this.sendStatus('download-progress', createDownloadStatusEvent(event));
        this.sendToAuthed(createDownloadProgressMessage(event));
    }
    onDownloadComplete(event) {
        this.sendStatus('downloaded', createDownloadStatusEvent(event));
        this.sendToAuthed(createDownloadCompleteMessage(event));
    }
    onDownloadError(event) {
        const message = getDownloadFailureMessage(event);
        this.sendStatus('download-failed', {
            ...createDownloadStatusEvent(event),
            message
        });
        this.sendToAuthed(createDownloadFailedMessage({ ...event, message }));
        if (!event.resumable && !event.cancelled) {
            this.sendError(message, TRANSFER_ERROR_CODES.downloadFailed);
        }
    }
    getDownloaderCallbacks() {
        return {
            onFileStart: (event) => this.onDownloadStart(event),
            onFileProgress: (event) => this.onDownloadProgress(event),
            onFileComplete: (event) => this.onDownloadComplete(event),
            onFileError: (event) => this.onDownloadError(event)
        };
    }
    async host() {
        const topic = this.swarm.generateKey();
        this.currentTopic = topic;
        return { topic };
    }
    async join(topic) {
        if (typeof topic !== 'string' || topic.length === 0) {
            throw new BadRequestError('Missing topic');
        }
        if (!isValidHexKey(topic)) {
            throw new BadRequestError('Invalid topic format', TRANSFER_ERROR_CODES.invalidTopic);
        }
        if (this.role === 'sender') {
            throw new BadRequestError('Cannot join a session while sharing files');
        }
        if (this.currentTopic === topic) {
            await this.swarm.join(topic);
            this.sendStatus('joined', { peers: this.swarm.peerCount });
            return { state: 'joined' };
        }
        if (this.currentTopic) {
            throw new BadRequestError('Already in a session. Disconnect first.');
        }
        this.setRole('receiver');
        this.sendStatus('joining');
        try {
            await this.swarm.join(topic);
        }
        catch (err) {
            this.setRole(null);
            this.sendStatus('disconnected');
            throw err;
        }
        this.currentTopic = topic;
        this.sendStatus('joined');
        return { state: 'joined' };
    }
    async shareFiles(requests) {
        if (!Array.isArray(requests) || requests.length === 0) {
            throw new BadRequestError('Missing items to share');
        }
        if (this.suspended) {
            throw new BadRequestError('Cannot share items while suspended');
        }
        if (this.role === 'receiver') {
            await this.disconnect();
        }
        await this.sender.reset();
        try {
            const fileRequests = requests.filter((r) => r.kind !== 'text');
            const textRequests = requests.filter((r) => r.kind === 'text');
            const { files, totalBytes, errors } = await this.sender.scanFiles(fileRequests);
            for (const error of errors)
                this.sendError(error);
            if (files.length === 0 && textRequests.length === 0) {
                this.sendError('No valid items were selected to share.');
                return { acceptedFiles: 0 };
            }
            this.setRole('sender');
            const transferId = createTransferId();
            this.activeTransfer = {
                type: 'transfer-start',
                transferId,
                totalFiles: files.length + textRequests.length,
                totalBytes
            };
            this.activeTransferReady = null;
            this.sendToAuthed(this.activeTransfer);
            this.sendStatus('sharing', { transferId });
            const offers = this.sender.buildOffers(files, transferId);
            for (const req of textRequests) {
                if (!req.content || req.content.trim() === '')
                    continue;
                const textOffer = {
                    id: createTransferId(),
                    transferId,
                    kind: 'text',
                    content: req.content
                };
                offers.push(textOffer);
            }
            this.activeTransferReady = { type: 'transfer-ready', transferId, files: offers };
            for (const session of this.swarm.sessions)
                this.offerTo(session);
            return { acceptedFiles: offers.length };
        }
        catch (err) {
            this.activeTransfer = null;
            this.activeTransferReady = null;
            this.setRole(null);
            throw err;
        }
    }
    answerChallenge(message, session) {
        if (message.authVersion !== TOPIC_AUTH_VERSION)
            return;
        if (!this.currentTopic || !session.handshakeHash)
            return;
        const role = this.role === 'receiver' ? 'receiver' : 'sender';
        session.controlChannel.send({
            type: 'auth',
            authVersion: TOPIC_AUTH_VERSION,
            proof: topicProof(this.currentTopic, message.nonce, session.handshakeHash, role)
        });
    }
    expectedProof(authVersion, nonce, session) {
        if (!this.currentTopic)
            return null;
        if (authVersion === undefined) {
            return this.role === 'sender' ? legacyTopicProof(this.currentTopic, nonce) : null;
        }
        if (authVersion !== TOPIC_AUTH_VERSION || !session.handshakeHash)
            return null;
        const prover = this.role === 'sender' ? 'receiver' : 'sender';
        return topicProof(this.currentTopic, nonce, session.handshakeHash, prover);
    }
    verifyAuth(message, session) {
        if (!this.role)
            return;
        const nonce = this.pendingNonce.get(session.peerKey);
        if (!nonce)
            return;
        const expected = this.expectedProof(message.authVersion, nonce, session);
        if (!expected)
            return;
        if (message.proof !== expected) {
            if (this.role === 'receiver')
                return;
            console.warn('TransferOrchestrator: peer failed topic auth', session.peerKey);
            this.clearAuthTimer(session.peerKey);
            session.socket.destroy();
            return;
        }
        this.pendingNonce.delete(session.peerKey);
        if (this.role === 'receiver') {
            this.authedPeers.add(session.peerKey);
            return;
        }
        this.clearAuthTimer(session.peerKey);
        this.sendStatus('peer-authenticated', { peer: session.peerKey });
        this.releaseOffers(session);
    }
    releaseOffers(session) {
        if (this.authedPeers.has(session.peerKey))
            return;
        this.authedPeers.add(session.peerKey);
        if (this.activeTransfer)
            session.controlChannel.send(this.activeTransfer);
        this.offerTo(session);
        const queued = this.pendingServes.get(session.peerKey);
        this.pendingServes.delete(session.peerKey);
        for (const request of queued ?? [])
            this.serve(request, session);
    }
    offerTo(session) {
        if (!this.authedPeers.has(session.peerKey))
            return;
        if (this.activeTransferReady)
            session.controlChannel.send(this.activeTransferReady);
    }
    async downloadFiles(files) {
        if (!Array.isArray(files) || files.length === 0) {
            throw new BadRequestError('Missing files to download');
        }
        if (this.suspended) {
            await this.resume();
        }
        const controller = new AbortController();
        this.inflight.add(controller);
        try {
            const results = await this.receiver.downloadFiles(files, this.getDownloaderCallbacks(), (file) => this.driveChannelFor(file), controller.signal);
            return { files: results };
        }
        finally {
            this.inflight.delete(controller);
        }
    }
    async pauseDownload(fileId) {
        if (typeof fileId !== 'string' || fileId.length === 0) {
            throw new BadRequestError('Missing fileId');
        }
        const active = this.receiver.activeDownloadIds();
        if (!this.receiver.pause(fileId)) {
            throw new BadRequestError(`pauseDownload: no active download for "${fileId}". Active: [${active.join(', ')}]`);
        }
    }
    abortInFlight() {
        this.discovery.cancelWaiters();
        for (const session of this.swarm.sessions)
            session.drive?.cancel();
        for (const controller of this.inflight)
            controller.abort();
    }
    async announceSessionEnd() {
        const sessions = this.swarm.sessions;
        if (sessions.length === 0)
            return;
        for (const session of sessions) {
            try {
                session.controlChannel.send({ type: 'session-end' });
            }
            catch (err) {
                console.warn('TransferOrchestrator: session-end send failed', err);
            }
        }
        await new Promise((resolve) => setTimeout(resolve, SESSION_END_FLUSH_MS));
    }
    async disconnect() {
        this.suspended = true;
        await this.announceSessionEnd();
        this.abortInFlight();
        this.recognition.reset();
        this.remember.reset();
        try {
            this.activeTransfer = null;
            this.activeTransferReady = null;
            this.currentTopic = null;
            this.offerPeers.clear();
            this.resetPeerAuth();
            this.interruptedDownloads = [];
            await this.swarm.endSession();
            await this.sender.reset();
            await this.receiver.reset();
            this.setRole(null);
            this.sendStatus('disconnected');
            return { state: 'disconnected' };
        }
        finally {
            this.suspended = false;
        }
    }
    async closePeers() {
        await this.announceSessionEnd();
        this.abortInFlight();
        this.recognition.reset();
        this.remember.reset();
        this.currentTopic = null;
        this.offerPeers.clear();
        this.resetPeerAuth();
        this.interruptedDownloads = [];
        await this.swarm.endSession();
        await this.receiver.discardPartials();
    }
    async setRelayConfig(input) {
        const wasPro = proToken() !== null;
        configureRelay({
            enabled: input.enabled,
            proToken: input.proToken,
            customFallback: input.customRelayFallback
        });
        const pro = proToken() !== null;
        if (pro !== wasPro)
            this.swarm.broadcast({ type: 'pro-status', pro });
        if (input.customRelay !== undefined)
            applyCustomRelay(input.customRelay);
        const { enabled, keyCount } = relayConfigSummary();
        return { enabled, keyCount };
    }
    testCustomRelay() {
        return testCustomRelayConnection();
    }
    checkNetwork() {
        return runNetworkCheck();
    }
    enqueueLifecycle(op) {
        const next = this.lifecycleQueue.then(op, op);
        this.lifecycleQueue = next.catch(() => { });
        return next;
    }
    suspend() {
        return this.enqueueLifecycle(async () => {
            if (this.suspended)
                return;
            this.suspended = true;
            this.interruptedDownloads = this.receiver.activeDownloadIds();
            this.abortInFlight();
            this.recognition.reset();
            this.remember.reset();
            await tryAsyncWithin('discovery.stop (suspend)', LIFECYCLE_TEARDOWN_TIMEOUT_MS, () => this.discovery.stop());
            await tryAsyncWithin('swarm.suspendTransport (suspend)', LIFECYCLE_TEARDOWN_TIMEOUT_MS, () => this.swarm.suspendTransport());
        });
    }
    resume() {
        return this.enqueueLifecycle(async () => {
            if (!this.suspended)
                return;
            this.suspended = false;
            this.discovery.start();
            const interrupted = this.interruptedDownloads;
            this.interruptedDownloads = [];
            for (const fileId of interrupted) {
                this.sendStatus('download-failed', { fileId, resumable: true, message: 'Interrupted' });
            }
            if (!this.currentTopic)
                return;
            this.sendStatus('joined', { peers: this.swarm.peerCount });
            try {
                await this.swarm.join(this.currentTopic);
            }
            catch (err) {
                console.warn('TransferOrchestrator: swarm.join (resume) failed', err);
                this.sendError(err instanceof Error ? err.message : String(err));
            }
        });
    }
    async destroy() {
        this.abortInFlight();
        this.recognition.reset();
        this.remember.reset();
        this.activeTransfer = null;
        this.activeTransferReady = null;
        this.currentTopic = null;
        this.setRole(null);
        await tryAsync('discovery.stop', () => this.discovery.stop());
        await tryAsync('swarm.endSession', () => this.swarm.endSession());
        await tryAsync('pairing.destroy', () => this.pairing.destroy());
        await tryAsync('swarm.destroy', () => this.swarm.destroy());
        await tryAsync('rememberedStore.close', () => this.rememberedStore.close());
        await tryAsync('sender.reset', () => this.sender.reset());
        await tryAsync('receiver.destroy', () => this.receiver.destroy());
    }
}
